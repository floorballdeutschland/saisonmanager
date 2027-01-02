import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  Observable,
  Subject,
  of,
  catchError,
  map,
  switchMap,
  take,
  takeUntil,
} from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import {
  AssociationService,
  GfConsentFormUpload,
  GfLicenseConsent,
  GfLicenseRequest,
  GfLicenseRequestEnvelope,
  GfLicenseRequestService,
  NotificationService,
  SessionService,
} from '@floorball/core';
import { Season } from '@floorball/models';
import { GfCorrection } from '../gf-correction-form/gf-correction-form.component';

// Erste Saison mit Zweitlizenz-Anträgen im SM (api#1063, 2026/2027).
const FIRST_GF_REQUEST_SEASON_ID = 18;

// Zweitlizenz- und Tauschanträge (api#1063). Vereine sehen ihre Anträge und
// die Zustimmungen, die bei ihnen ausstehen; SBK und Admin die Anträge ihres
// Spielbetriebs mit den Entscheidungen der SBK. Eine SBK, die zugleich
// Vereinskonto ist, sieht beide Listen; der Admin nur die eine Liste, deren
// Einträge die Vereins-Knöpfe mittragen (Staging-Fund 6).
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
  // Abweichende Adresse für „Erneut senden“ (SBK-Liste: Schlüssel s<id>) bzw.
  // neue Adresse der Person (Vereinsliste: Schlüssel p<id>).
  resendEmails: Record<string, string> = {};
  // Saisonauswahl (Staging-Fund 31): null = laufende und kommende Saison wie
  // bisher, sonst genau diese Saison (z. B. die Vorsaison nach dem Wechsel).
  seasons: Season[] = [];
  seasonId: number | null = null;
  search = '';

  private _preselectPlayerId = 0;
  private _destroy$ = new Subject<void>();
  // Jeder Ladeanstoß (Start, Saison, „alle“, nach einer Aktion) läuft über
  // diesen Strom; switchMap verwirft ältere Antworten, damit eine langsame
  // Antwort nicht die der neueren Auswahl überschreibt.
  private _load$ = new Subject<void>();

  constructor(
    private _service: GfLicenseRequestService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _sessionService: SessionService,
    private _associationService: AssociationService,
    private _cdr: ChangeDetectorRef,
    private _route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this._preselectPlayerId = Number(
      this._route.snapshot.queryParamMap.get('spieler')
    );
    this._load$
      .pipe(
        switchMap(() => this._fetch()),
        takeUntil(this._destroy$)
      )
      .subscribe(({ club, sbk }) => {
        this.clubRequests = club;
        this.sbkRequests = sbk;
        this._preselect();
        this.loading = false;
        this._cdr.markForCheck();
      });
    this._associationService.seasons$
      .pipe(
        take(1),
        catchError(() => of([] as Season[])),
        takeUntil(this._destroy$)
      )
      .subscribe((seasons) => {
        // Anträge gibt es erst seit Saison 18; neueste zuerst. Nach Zahl
        // verglichen: Saison-IDs kommen teils als String.
        this.seasons = (seasons ?? [])
          .filter((s) => Number(s.id) >= FIRST_GF_REQUEST_SEASON_ID)
          .sort((x, y) => Number(y.id) - Number(x.id));
        this._cdr.markForCheck();
      });
    // Welche Abschnitte erscheinen, sagt die API (Staging-Fund 12): Die
    // Rechte im localStorage können veraltet sein, dann fehlte der
    // SBK-Abschnitt oder es kam ein 403-Hinweis. Sie gelten nur noch als
    // Rückfall für eine API, die `envelope` noch nicht kennt.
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

  // Von der Teamseite (`?spieler=`): den Antrag dieser Person vorauswählen,
  // einmal nach dem ersten Laden. Die Suche lässt sich danach leeren.
  private _preselect(): void {
    const playerId = this._preselectPlayerId;
    this._preselectPlayerId = 0;
    if (!playerId) return;
    // Ein abgelehnter Antrag, der auf die Korrektur wartet, geht vor.
    const requests = [...this.clubRequests, ...(this.sbkRequests ?? [])].filter(
      (r) => r.player_id === playerId
    );
    const request =
      requests.find((r) => r.awaiting_correction) ??
      requests.find((r) => r.open !== false);
    if (request) this.search = request.number ?? request.player_name;
  }

  load(): void {
    this.loading = true;
    this._cdr.markForCheck();
    this._load$.next();
  }

  private _fetch(): Observable<{
    club: GfLicenseRequest[];
    sbk: GfLicenseRequest[] | null;
  }> {
    return this._service
      .adminRequestsEnvelope(this.showAll, this.seasonId)
      .pipe(
        map((res) => this._envelope(res)),
        // Die Hülle antwortet immer mit 200; ein Fehler (Netz, 5xx) meldet
        // der ErrorInterceptor, die Vereinsliste soll trotzdem kommen.
        catchError(() =>
          of<GfLicenseRequestEnvelope>({
            sbk: false,
            admin: false,
            requests: [],
          })
        ),
        switchMap((env) => {
          this.isAdmin = env.admin;
          this.isSbk = env.sbk || env.admin;
          const sbk = this.isSbk ? env.requests : null;
          // Der Admin stellt keine eigenen Anträge; seine Liste trägt die
          // Vereins-Knöpfe schon mit, eine zweite wäre doppelt (Fund 6).
          if (env.admin) return of({ club: [] as GfLicenseRequest[], sbk });
          return this._service.userRequests(this.showAll, this.seasonId).pipe(
            catchError(() => of([] as GfLicenseRequest[])),
            map((club) => ({ club, sbk }))
          );
        })
      );
  }

  // Ältere API ohne `envelope`: blanke Liste, Rollen dann wie bisher aus den
  // gespeicherten Rechten.
  private _envelope(
    res: GfLicenseRequestEnvelope | GfLicenseRequest[]
  ): GfLicenseRequestEnvelope {
    if (Array.isArray(res))
      return { sbk: this.isSbk, admin: this.isAdmin, requests: res };
    return {
      sbk: !!res?.sbk,
      admin: !!res?.admin,
      requests: res?.requests ?? [],
    };
  }

  toggleAll(): void {
    this.showAll = !this.showAll;
    this.load();
  }

  changeSeason(seasonId: number | string | null): void {
    this.seasonId =
      seasonId === null || seasonId === '' ? null : Number(seasonId);
    this.load();
  }

  // Zustimmen/Ablehnen nur an offenen Anträgen (Staging-Fund 14). Die API
  // setzt `may_decide` inzwischen selbst nur bei offenem Antrag; `open`
  // fehlt bei einer älteren API, dann zählt allein `may_decide`.
  mayDecide(request: GfLicenseRequest, consent: GfLicenseConsent): boolean {
    return request.open !== false && !!consent.may_decide;
  }

  // Admin-Liste: Vereins-Zustimmungen entscheidet der Admin wie der Verein
  // (Review zu Fund 6), über den Vereins-Endpunkt.
  mayDecideClub(request: GfLicenseRequest, consent: GfLicenseConsent): boolean {
    return request.open !== false && !!consent.may_decide_club;
  }

  // Anzeige-Status einer Zustimmung: „entfällt“ bei beendetem Antrag.
  consentStatus(consent: GfLicenseConsent): string {
    return consent.effective_status ?? consent.status;
  }

  // Die SBKs sind erst nach Person und Vereinen dran; vorher kein
  // „ausstehend“, das nach einer offenen Aufgabe aussieht (Staging-Test).
  consentStatusKey(
    request: GfLicenseRequest,
    consent: GfLicenseConsent
  ): string {
    const status = this.consentStatus(consent);
    const waits =
      status === 'pending' &&
      consent.party === 'game_operation' &&
      request.consents.some(
        (c) => c.party !== 'game_operation' && c.status !== 'given'
      );
    return waits ? 'waiting' : status;
  }

  // „bereit zur Entscheidung“: Weg in die Lizenzverwaltung der Liga, dort
  // wird die Lizenz erteilt (Staging-Fund 15).
  showLicenseLink(request: GfLicenseRequest): boolean {
    return request.status === 'ready' && !!request.league_id;
  }

  // Nachtest-Fund 35: „Abgelehnt am 30.12.2026 00:21 durch SBK FD“. Den Namen
  // der Person liefert die API nur SBK und Admin; Vereine sehen die Stelle.
  decisionLine(request: GfLicenseRequest): string | null {
    if (request.open || !request.decided_at) return null;

    const label = request.status_label ?? '';
    const status = label.charAt(0).toUpperCase() + label.slice(1);
    const at = this.berlinDateTime(request.decided_at);
    const by = [
      request.decided_by_label,
      request.decided_by_name ? `(${request.decided_by_name})` : null,
    ]
      .filter(Boolean)
      .join(' ');
    return by
      ? this._transloco.translate('gfRequest.decidedAtBy', { status, at, by })
      : this._transloco.translate('gfRequest.decidedAt', { status, at });
  }

  private berlinDateTime(iso: string): string {
    const parts = new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(iso));
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? '';
    return `${get('day')}.${get('month')}.${get('year')} ${get('hour')}:${get('minute')}`;
  }

  decideClub(
    request: GfLicenseRequest,
    consent: GfLicenseConsent,
    given: boolean
  ): void {
    if (!given && !this._confirmRefusal(request, consent)) return;
    this._run(
      consent.id,
      this._service.decideClubConsent(
        consent.id,
        given,
        this.reasons['c' + consent.id]
      )
    );
  }

  // Ablehnen beendet den Antrag, der Lizenzantrag bleibt beantragt: nur mit
  // Grund und nach Rückfrage.
  private _confirmRefusal(
    request: GfLicenseRequest,
    consent: GfLicenseConsent
  ): boolean {
    if (!(this.reasons['c' + consent.id] ?? '').trim()) {
      this._notificationService.error(
        this._transloco.translate('gfRequest.reasonRequired'),
        { autoClose: true }
      );
      return false;
    }
    const key = request.kind === 'swap' ? 'confirmRefuseSwap' : 'confirmRefuse';
    return confirm(this._transloco.translate('gfRequest.' + key));
  }

  decideSbk(
    request: GfLicenseRequest,
    consent: GfLicenseConsent,
    given: boolean
  ): void {
    if (!given && !this._confirmRefusal(request, consent)) return;
    this._run(
      consent.id,
      this._service.decideSbkConsent(
        consent.id,
        given,
        this.reasons['c' + consent.id]
      )
    );
  }

  // Formular als Notweg (api#1087): Der Upload gilt noch nicht als
  // Zustimmung, erst die Bestätigung durch die SBK.
  upload(consent: GfLicenseConsent, form: GfConsentFormUpload): void {
    this._run(
      consent.id,
      this._service.uploadPersonConsent(consent.id, form),
      () =>
        this._notificationService.success(
          this._transloco.translate('gfRequest.form.uploaded'),
          { autoClose: true }
        )
    );
  }

  // Tote Adresse oder zweite Person ohne Mail (api#1087): Der bisherige Link
  // und eine schon gegebene erste Zustimmung verfallen, deshalb die Rückfrage.
  useForm(consent: GfLicenseConsent): void {
    if (!confirm(this._transloco.translate('gfRequest.form.confirmSwitch')))
      return;
    this._run(consent.id, this._service.useConsentForm(consent.id), () =>
      this._notificationService.success(
        this._transloco.translate('gfRequest.form.switched'),
        { autoClose: true }
      )
    );
  }

  reviewForm(
    consent: GfLicenseConsent,
    accept: boolean,
    reason?: string,
    withSwap = false
  ): void {
    this._run(
      consent.id,
      this._service.reviewForm(
        consent.id,
        accept,
        consent.document_uploaded_at,
        reason,
        withSwap
      )
    );
  }

  hasForm(consent: GfLicenseConsent): boolean {
    return !!(
      consent.may_upload ||
      consent.may_print_form ||
      consent.may_review_form ||
      (this.consentStatus(consent) === 'given' && consent.custody) ||
      (this.consentStatus(consent) === 'pending' &&
        (consent.document_status === 'pending' ||
          consent.document_status === 'rejected'))
    );
  }

  // Zustimmung der Person ohne Adresse: Der Verein hat das Formular gewählt.
  // Erneut senden dann nur mit einer ausdrücklich eingetragenen Adresse.
  resendNeedsAddress(consent: GfLicenseConsent, key: string): boolean {
    return (
      this.isPerson(consent) &&
      !consent.email_present &&
      !(this.resendEmails[key] ?? '').trim()
    );
  }

  isPerson(consent: GfLicenseConsent): boolean {
    return consent.party === 'person' || consent.party === 'second_guardian';
  }

  // Grund einer Ablehnung durch die Person; am Antrag steht nur, dass die
  // Zustimmung fehlt (api#1087).
  personReason(consent: GfLicenseConsent): string | null {
    return this.isPerson(consent) && consent.status === 'refused'
      ? consent.reason || null
      : null;
  }

  // „am 03.01.2027 14:05 durch Kim Muster (Sorgeberechtigte/r), per Mail“.
  // Nach der Löschfrist fehlen die Namen, Datum und Weg bleiben.
  signerLine(consent: GfLicenseConsent): string | null {
    if (!this.isPerson(consent)) return null;
    if (consent.status !== 'given' || !consent.decided_at) return null;
    const names = [consent.signer_name, consent.second_signer_name]
      .filter(Boolean)
      .join(', ');
    const by = names
      ? this._transloco.translate(
          consent.signed_by_guardian
            ? 'gfRequest.signedByGuardian'
            : 'gfRequest.signedBy',
          { names }
        )
      : '';
    const via =
      consent.via === 'link' || consent.via === 'upload'
        ? ', ' + this._transloco.translate('gfRequest.via.' + consent.via)
        : '';
    return (
      this._transloco.translate('gfRequest.signedAt', {
        at: this.berlinDateTime(consent.decided_at),
      }) +
      by +
      via
    );
  }

  withdraw(request: GfLicenseRequest): void {
    const key =
      request.kind === 'swap' ? 'confirmWithdrawSwap' : 'confirmWithdraw';
    if (!confirm(this._transloco.translate('gfRequest.' + key))) return;
    this._run(request.id, this._service.withdraw(request.id));
  }

  // Korrigierter Zweitlizenz-Antrag: gleicher Lizenzantrag, neue Zustimmungen.
  correct(request: GfLicenseRequest, correction: GfCorrection): void {
    this._run(
      request.id,
      this._service.correct(request.id, correction.role, correction.person),
      (created) => {
        // Der neue Antrag hat eine neue Nummer; eine Suche nach der alten
        // ließe ihn verschwunden aussehen.
        if (this.search.trim()) {
          this.search = created?.number ?? request.player_name;
        }
        this._notificationService.success(
          this._transloco.translate('gfRequest.correction.sent'),
          { autoClose: true }
        );
      }
    );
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
  /**
   * Suche nach Antragsnummer oder Name in der geladenen Liste. Nur Ziffern
   * meinen die laufende Nummer am Ende, mit oder ohne führende Nullen.
   */
  found(requests: GfLicenseRequest[]): GfLicenseRequest[] {
    const term = this.search.trim().toLowerCase();
    if (!term) return requests;
    if (/^\d+$/.test(term))
      return requests.filter((r) => r.id === Number(term));
    return requests.filter((r) =>
      [r.number, r.player_name].some((v) => v?.toLowerCase().includes(term))
    );
  }

  get noneKey(): string {
    if (!this.search.trim()) return 'gfRequest.none';
    return this.showAll ? 'gfRequest.noneFound' : 'gfRequest.noneFoundOpen';
  }

  get showClubSection(): boolean {
    if (this.isAdmin) return false;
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
    this._run(request.id, this._service.close(request.id, reason));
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
    const status = this.consentStatus(consent);
    if (status === 'given') return 'text-emerald-800';
    if (status === 'refused') return 'text-red-800';
    if (status === 'void') return 'text-fb-gray-500';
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
    done?: (request: GfLicenseRequest) => void
  ): void {
    if (this.busy) return;
    this.busy = id;
    call.pipe(takeUntil(this._destroy$)).subscribe({
      next: (request) => {
        this.busy = null;
        done?.(request);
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
