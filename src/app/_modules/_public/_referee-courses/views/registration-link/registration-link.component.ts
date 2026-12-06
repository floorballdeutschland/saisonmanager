import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { RefereeCourseSignupService } from '@floorball/core';
import {
  PublicRegistrationLinkInfo,
  RegistrationLinkKind,
} from '@floorball/types';

/**
 * Bestätigen, Abmelden oder (Link an die hinterlegte Adresse eines Schiris)
 * die Anmeldung dem eigenen Profil zuordnen, jeweils über den Link aus der
 * Mail. Das Laden ändert nichts, weil Mailprogramme Links vorab abrufen; erst
 * der Knopf handelt.
 */
@Component({
  templateUrl: './registration-link.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class RegistrationLinkComponent implements OnInit, OnDestroy {
  kind: RegistrationLinkKind = 'confirm';
  info: PublicRegistrationLinkInfo | null = null;
  state:
    | 'loading'
    | 'open'
    | 'done'
    | 'invalid'
    | 'maybeDone'
    | 'failed'
    | 'rejected' = 'loading';
  /** Begründung des Servers, wenn er die Zuordnung ablehnt (422). */
  rejectedMessage: string | null = null;
  failedSubmit = false;
  resultStatus: string | null = null;
  lateCancellation = false;
  busy = false;

  private _token = '';
  private _destroy$ = new Subject<void>();

  constructor(
    private _service: RefereeCourseSignupService,
    private _route: ActivatedRoute,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    const kind = this._route.snapshot.data['kind'];
    this.kind = kind === 'cancel' || kind === 'claim' ? kind : 'confirm';
    this._token = this._route.snapshot.paramMap.get('token') ?? '';
    this._service
      .registrationLink(this.kind, this._token)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (info) => {
          this.info = info;
          this.state = 'open';
          this._cdr.markForCheck();
        },
        error: (err: { status?: number }) => {
          this.state = isInvalidLink(err) ? 'invalid' : 'failed';
          this._cdr.markForCheck();
        },
      });
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  /** Antwort auf eine Zusatzfrage als Text (Mehrfachauswahl, Ja/Nein). */
  answerText(value: unknown): string {
    if (Array.isArray(value)) return value.join(', ');
    if (value === true) return '✓';
    return value == null ? '' : String(value);
  }

  submit(): void {
    if (this.busy) return;
    this.busy = true;
    this._service
      .submitRegistrationLink(this.kind, this._token)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.busy = false;
          this.resultStatus = res.status;
          this.lateCancellation = !!res.late_cancellation;
          this.state = 'done';
          this._cdr.markForCheck();
        },
        // Nur 404/422 heißt „Link ungültig“; sonst bleibt der Knopf zum
        // erneuten Versuch stehen. Kommt „ungültig“ erst beim erneuten
        // Versuch, ging der erste womöglich durch und nur die Antwort verloren.
        error: (err: { status?: number; error?: { error?: string } }) => {
          this.busy = false;
          // Die Zuordnung lehnt der Server mit 422 und eigener Begründung ab
          // (z. B. schon angemeldet); ein ungültiger Link ist dort eine 404.
          if (this.kind === 'claim' && err?.status === 422) {
            this.rejectedMessage = err.error?.error ?? null;
            this.state = 'rejected';
          } else if (isInvalidLink(err))
            this.state = this.failedSubmit ? 'maybeDone' : 'invalid';
          else this.failedSubmit = true;
          this._cdr.markForCheck();
        },
      });
  }
}

function isInvalidLink(err: { status?: number }): boolean {
  return err?.status === 404 || err?.status === 422 || err?.status === 410;
}
