import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { TransferRequestService } from '@floorball/core';
import {
  PlayerConfirmationDecision,
  PlayerConfirmationPreview,
} from '@floorball/types';

type ResultVariant = 'success' | 'info' | 'error';

type ResultCode =
  | 'approved'
  | 'rejected'
  | 'already_approved'
  | 'already_rejected'
  | 'error';

/**
 * Zustimmung der Person zu Transfer oder Spielerfreigabe, über den Link aus
 * ihrer Mail und ohne Anmeldung.
 *
 * Der Link entscheidet nichts: Mail-Scanner und Link-Vorschauen rufen Links
 * vorab ab und hätten sonst ohne Zutun der Person zugestimmt. Mit `token` und
 * `decision` in der Adresse lädt die Seite nur die Vorschau; erst ein Klick auf
 * „Zustimmen" oder „Ablehnen" schickt die Entscheidung. Das Token verlässt
 * dabei sofort die Adresszeile (Verlauf, geteilte Bildschirme) und lebt nur im
 * Zustand der Komponente weiter.
 *
 * Ohne Token zeigt die Seite wie bisher nur das Ergebnis aus `?result=…`. Das
 * ist der Weg, den die API vor der Umstellung ging, und bleibt für Altfälle.
 */
@Component({
  templateUrl: './transfer-confirmation.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class TransferConfirmationComponent implements OnInit, OnDestroy {
  private static readonly VARIANTS: Record<ResultCode, ResultVariant> = {
    approved: 'success',
    rejected: 'info',
    already_approved: 'info',
    already_rejected: 'info',
    // Sammelfall, und er trifft mehr als einen kaputten Link: Sobald ein
    // Antrag beendet ist, wird sein Bestätigungslink entwertet (Rückzug,
    // Annullierung, Fristablauf, Deaktivierung des aufnehmenden Vereins). Der
    // Text erklärt den Link deshalb nicht für ungültig und verweist nicht an
    // „deinen Verein", den es nach einer Deaktivierung nicht mehr gibt.
    error: 'error',
  };

  /** Ergebnisansicht; `null`, solange die Entscheidung aussteht. */
  result: { code: ResultCode; variant: ResultVariant } | null = null;
  loading = false;
  sending = false;
  sendFailed = false;
  /** Vorschau nicht geladen (Server, Drossel, Leitung): kein Urteil über den Link. */
  previewFailed = false;
  preview: PlayerConfirmationPreview | null = null;
  decision: PlayerConfirmationDecision | null = null;

  private _token = '';
  private _destroy$ = new Subject<void>();

  constructor(
    private _route: ActivatedRoute,
    private _router: Router,
    private _transferRequestService: TransferRequestService,
    private _meta: Meta,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    const params = this._route.snapshot.queryParamMap;
    const token = params.get('token');

    if (!token) {
      this._showResult(params.get('result'));
      return;
    }

    // Persönlicher Link: gehört in keine Suchmaschine.
    this._meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this._token = token;
    const decision = params.get('decision');
    this.decision =
      decision === 'approve' || decision === 'reject' ? decision : null;
    this._router.navigate([], {
      relativeTo: this._route,
      queryParams: { token: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this._loadPreview();
  }

  ngOnDestroy(): void {
    this._meta.removeTag("name='robots'");
    this._destroy$.next();
    this._destroy$.complete();
  }

  get variant(): ResultVariant {
    return this.result?.variant ?? 'error';
  }

  get isRelease(): boolean {
    return this.preview?.request_type === 'release';
  }

  formatDate(iso: string): string {
    const [year, month, day] = iso.split('-');
    return `${day}.${month}.${year}`;
  }

  decide(decision: PlayerConfirmationDecision): void {
    if (this.sending || !this._token) return;

    this.sending = true;
    this.sendFailed = false;
    this._transferRequestService
      .confirmByPlayer(this._token, decision)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (response) => {
          this.sending = false;
          this._showResult(response.result);
          this._cdr.markForCheck();
        },
        error: (err) => {
          this.sending = false;
          const code = err?.error?.result;
          // Ein Ergebniscode heißt: Der Server hat entschieden (unbekannter
          // Link, schon entschiedener Antrag). Ohne Code war es die Leitung
          // oder der Server selbst; dann bleiben die Knöpfe für einen zweiten
          // Versuch stehen.
          if (code) {
            this._showResult(code);
          } else {
            this.sendFailed = true;
          }
          this._cdr.markForCheck();
        },
      });
  }

  retryPreview(): void {
    if (this.loading || !this._token) return;
    this._loadPreview();
  }

  private _loadPreview(): void {
    this.loading = true;
    this.previewFailed = false;
    this._transferRequestService
      .getPlayerConfirmation(this._token)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (preview) => {
          this.loading = false;
          if (preview.state === 'pending') {
            this.preview = preview;
          } else {
            this._showResult(preview.state);
          }
          this._cdr.markForCheck();
        },
        error: (err) => {
          this.loading = false;
          // Nur ein unbekannter Link (404) oder ein Ergebniscode des Servers
          // sagt etwas über den Link. Ein 5xx, die Drossel (429) oder eine
          // abgerissene Verbindung nicht: Dann den Link nicht für ungültig
          // erklären, sondern einen neuen Versuch anbieten.
          const code = err?.error?.result;
          if (code || err?.status === 404) {
            this._showResult(code ?? 'error');
          } else {
            this.previewFailed = true;
          }
          this._cdr.markForCheck();
        },
      });
  }

  private _showResult(code: string | null): void {
    const known =
      code !== null &&
      Object.prototype.hasOwnProperty.call(
        TransferConfirmationComponent.VARIANTS,
        code
      );
    const resultCode = (known ? code : 'error') as ResultCode;
    this.preview = null;
    this.result = {
      code: resultCode,
      variant: TransferConfirmationComponent.VARIANTS[resultCode],
    };
  }
}
