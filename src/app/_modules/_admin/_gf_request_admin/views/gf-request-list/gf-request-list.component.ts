import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import {
  Observable,
  Subject,
  forkJoin,
  of,
  catchError,
  take,
  takeUntil,
} from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import {
  GfLicenseConsent,
  GfLicenseRequest,
  GfLicenseRequestService,
  NotificationService,
  SessionService,
} from '@floorball/core';

// Zweitlizenz- und Tauschanträge (api#1063). Vereine sehen ihre Anträge und
// die Zustimmungen, die bei ihnen ausstehen; SBK und Admin die Anträge ihres
// Spielbetriebs mit den Entscheidungen der SBK. Wer beides ist, sieht beide
// Listen.
@Component({
  templateUrl: './gf-request-list.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GfRequestListComponent implements OnInit, OnDestroy {
  loading = true;
  showAll = false;
  clubRequests: GfLicenseRequest[] = [];
  sbkRequests: GfLicenseRequest[] | null = null;
  busy: number | null = null;
  isSbk = false;
  // Eine andere Adresse beim „Erneut senden“ gibt nur der Admin ein.
  isAdmin = false;
  // Grund der Ablehnung bzw. des Abbruchs je Zustimmung / Antrag.
  reasons: Record<string, string> = {};
  // Kostenfrei ablehnen bzw. beenden (SBK nur bei vollem Kontingent, Admin immer).
  freeOfCharge: Record<string, boolean> = {};
  // Abweichende Adresse für „Erneut senden“ (SBK-Liste: Schlüssel s<id>) bzw.
  // neue Adresse der Person (Vereinsliste: Schlüssel p<id>).
  resendEmails: Record<string, string> = {};

  private _destroy$ = new Subject<void>();

  constructor(
    private _service: GfLicenseRequestService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _sessionService: SessionService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    // Die SBK-Liste nur mit SBK-/Admin-Recht abfragen: Für Vereine antwortet
    // sie mit 403, und das meldet der ErrorInterceptor als Fehler.
    this._sessionService.currentUser$.pipe(take(1)).subscribe((user) => {
      this.isSbk = !!user?.permissions?.['menu_item_transfer_requests_sbk'];
      this.isAdmin = !!user?.permissions?.['admin'];
      this.load();
    });
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  load(): void {
    this.loading = true;
    forkJoin({
      club: this._service
        .userRequests(this.showAll)
        .pipe(catchError(() => of([] as GfLicenseRequest[]))),
      sbk: this.isSbk
        ? this._service
            .adminRequests(this.showAll)
            .pipe(catchError(() => of(null)))
        : of(null),
    })
      .pipe(takeUntil(this._destroy$))
      .subscribe(({ club, sbk }) => {
        this.clubRequests = club;
        this.sbkRequests = sbk;
        this.loading = false;
        this._cdr.markForCheck();
      });
  }

  toggleAll(): void {
    this.showAll = !this.showAll;
    this.load();
  }

  decideClub(consent: GfLicenseConsent, given: boolean): void {
    this._run(
      consent.id,
      this._service.decideClubConsent(
        consent.id,
        given,
        this.reasons['c' + consent.id]
      )
    );
  }

  decideSbk(consent: GfLicenseConsent, given: boolean): void {
    if (!given && !(this.reasons['c' + consent.id] ?? '').trim()) {
      this._notificationService.error(
        this._transloco.translate('gfRequest.reasonRequired'),
        { autoClose: true }
      );
      return;
    }
    this._run(
      consent.id,
      this._service.decideSbkConsent(
        consent.id,
        given,
        this.reasons['c' + consent.id],
        !given && !!this.freeOfCharge['c' + consent.id]
      )
    );
  }

  upload(consent: GfLicenseConsent, event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this._run(consent.id, this._service.uploadPersonConsent(consent.id, file));
  }

  withdraw(request: GfLicenseRequest): void {
    if (!confirm(this._transloco.translate('gfRequest.confirmWithdraw')))
      return;
    this._run(request.id, this._service.withdraw(request.id));
  }

  // Hochgeladene Zustimmung der Person herunterladen (api#1063). Als Download
  // mit Dateinamen statt in einem neuen Fenster: Ein Fenster aus dem
  // asynchronen Callback blockieren Browser oft still.
  openDocument(consent: GfLicenseConsent): void {
    this._service
      .consentDocument(consent.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (response) => {
          if (!response.body) return;
          const url = URL.createObjectURL(response.body);
          const link = document.createElement('a');
          link.href = url;
          link.download = this._filename(
            response.headers.get('Content-Disposition'),
            response.body.type
          );
          // Wie die übrigen Downloads: Ein Anker außerhalb des DOM ignorieren
          // manche Browser.
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        },
        // Der ErrorInterceptor lässt diesen Download aus: Die Fehlerantwort
        // ist ein Blob, der API-Text steht darin als JSON.
        error: (err) => {
          this._blobErrorMessage(err?.error).then((message) => {
            this._notificationService.error(
              message ?? this._transloco.translate('gfRequest.documentError'),
              { autoClose: true }
            );
            this._cdr.markForCheck();
          });
        },
      });
  }

  private async _blobErrorMessage(body: unknown): Promise<string | null> {
    if (!(body instanceof Blob)) return null;
    try {
      const parsed = JSON.parse(await body.text()) as { message?: unknown };
      return typeof parsed.message === 'string' ? parsed.message : null;
    } catch {
      return null;
    }
  }

  // Antragstellender Verein: Anfrage an die Person an eine neue Adresse.
  resendPerson(consent: GfLicenseConsent): void {
    const email = (this.resendEmails['p' + consent.id] ?? '').trim();
    // Ohne neue Adresse an die hinterlegte oder die aus dem Profil; fehlt
    // beides, meldet die API das (Review 23.12.2026).
    this._run(
      consent.id,
      this._service.resendPersonConsent(consent.id, email || undefined),
      () => {
        this.resendEmails['p' + consent.id] = '';
        this._notificationService.success(
          this._transloco.translate('gfRequest.resent'),
          { autoClose: true }
        );
      }
    );
  }

  // Vereinsbereich: für Vereine immer, für SBK/Admin nur mit eigenen Einträgen
  // (eine SBK stellt keine Anträge, Festlegung 23.12.2026).
  get showClubSection(): boolean {
    return !this.isSbk || this.clubRequests.length > 0;
  }

  close(request: GfLicenseRequest): void {
    const reason = (this.reasons['r' + request.id] ?? '').trim();
    if (!reason) {
      this._notificationService.error(
        this._transloco.translate('gfRequest.reasonRequired'),
        { autoClose: true }
      );
      return;
    }
    this._run(
      request.id,
      this._service.close(
        request.id,
        reason,
        !!this.freeOfCharge['r' + request.id]
      )
    );
  }

  // Anfrage erneut senden (Admin, erteilende SBK); ohne Adresse an die
  // hinterlegte bzw. aktuelle aus dem Profil. Eine andere nur der Admin.
  resend(consent: GfLicenseConsent): void {
    const email = this.isAdmin
      ? (this.resendEmails['s' + consent.id] ?? '').trim() || undefined
      : undefined;
    this._run(consent.id, this._service.resend(consent.id, email), () => {
      this.resendEmails['s' + consent.id] = '';
      this._notificationService.success(
        this._transloco.translate('gfRequest.resent'),
        { autoClose: true }
      );
    });
  }

  consentClass(consent: GfLicenseConsent): string {
    if (consent.status === 'given') return 'text-emerald-800';
    if (consent.status === 'refused') return 'text-red-800';
    return 'text-amber-900';
  }

  private _filename(disposition: string | null, type = ''): string {
    const utf8 = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    if (utf8) return decodeURIComponent(utf8);
    const plain = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
    if (plain) return plain;
    // Ohne lesbaren Header die Endung aus dem Dateityp.
    const ext: Record<string, string> = {
      'application/pdf': '.pdf',
      'image/png': '.png',
      'image/jpeg': '.jpg',
    };
    return 'zustimmung' + (ext[type] ?? '');
  }

  private _run(
    id: number,
    call: Observable<GfLicenseRequest>,
    done?: () => void
  ): void {
    if (this.busy) return;
    this.busy = id;
    call.pipe(takeUntil(this._destroy$)).subscribe({
      next: () => {
        this.busy = null;
        done?.();
        this.load();
      },
      // Die Absage meldet der ErrorInterceptor (4xx/5xx), kein zweiter Hinweis.
      error: () => {
        this.busy = null;
        this._cdr.markForCheck();
      },
    });
  }
}
