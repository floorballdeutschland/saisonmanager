import {
  ChangeDetectorRef,
  Component,
  OnInit,
  ViewEncapsulation,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  GameOperation,
  LicenseDocument,
  LicenseHash,
  Player,
  PlayerWithLicense,
} from '@floorball/types';
import {
  AssociationService,
  ClubService,
  GfLicenseRequestService,
  GfQuotaPerson,
  GfQuotaSummary,
  GfRole,
  GfSecondLicenseCheck,
  LicenseRequestResponse,
  NotificationService,
  PlayerService,
  SessionService,
} from '@floorball/core';
import { Observable, take } from 'rxjs';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { licenseStatusBadgeClass } from 'src/app/_helpers/_utils/license-status';

@Component({
  templateUrl: './license-team-detail.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class LicenseTeamDetailComponent implements OnInit {
  associations$: Observable<GameOperation[]>;

  licenseHash!: LicenseHash;

  // Dieselbe Farbregel wie in den Verbandsansichten (api#605): `gesperrt` fiel
  // hier in den grauen Rest und war von „zurueckgezogen" nicht zu
  // unterscheiden.
  public statusBadgeClass = licenseStatusBadgeClass;
  teamId = 0;
  playerId = 0;
  expressLicense = false;
  minorConsent = false;
  guardianEmail = '';

  // Zweitlizenz-Antrag im SM (api#1063): Vorabprüfung zur gewählten Person,
  // Rolle der neuen Lizenz (Pflicht) und Kontingent des Teams.
  gfCheck: GfSecondLicenseCheck | null = null;
  // Vorabprüfung läuft bzw. ist fehlgeschlagen (Review 23.12.2026): Solange
  // ist offen, ob ein Zweitlizenz-Antrag mit Rolle nötig ist.
  gfCheckPending = false;
  gfCheckFailed = false;
  gfRole: GfRole | '' = '';
  gfQuota: GfQuotaSummary | null = null;
  gfSwapBusy: string | null = null;
  // Begründung, mit der der Admin die Sperren übergeht (api#1063).
  gfOverrideReason = '';
  // Zustimmung der Person (Staging-Fund 3): Adresse oder Datei.
  gfPersonEmail = '';
  gfPersonFile: File | null = null;
  // Admin: Bei einer dritten GF-Lizenz bleibt ein normaler Antrag möglich,
  // die Ausnahme entscheidet er beim Erteilen (Staging-Fund 27).
  isAdmin = false;
  /** Lizenzen, deren „erneut beantragen“ gerade läuft (kein Doppelklick). */
  reapplying = new Set<string>();
  // Erneut beantragen als Zweitlizenz-Antrag ohne früheren Antrag: Der Verein
  // wählt die Rolle (api#1077).
  gfReapply: {
    playerId: number;
    licenseId: string;
    express: boolean;
    role: GfRole | '';
  } | null = null;

  // Dokumente gelten pro Spieler (saisonübergreifend), nicht mehr pro Lizenz;
  // per_season-Dokumentarten zählen nur mit Upload aus der laufenden Saison.
  documents: Record<number, LicenseDocument[]> = {};
  /**
   * Die laufende Saison laut Backend, `null` solange sie nicht feststeht --
   * `realCurrentSeasonId$` antwortet erst mit `init.json`. Beide Bedeutungen
   * fallen hier zusammen, deshalb behandelt #getDoc die offene Frage
   * ausdrücklich wie „kein Dokument".
   */
  currentSeasonId: number | null = null;
  uploadError: string | null = null;

  constructor(
    private _associationService: AssociationService,
    private _clubService: ClubService,
    private _playerService: PlayerService,
    private _route: ActivatedRoute,
    private _cdr: ChangeDetectorRef,
    private _metaTitle: Title,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _gfRequests: GfLicenseRequestService,
    private _sessionService: SessionService
  ) {
    this.associations$ = this._associationService.associations$;
  }

  public ngOnInit(): void {
    // Titel erst setzen, wenn der lazy geladene Scope 'admin/license' verfügbar
    // ist – im Konstruktor liefert translate() sonst nur den rohen Key-Pfad.
    // selectTranslate() lädt scope-korrekt und emittiert erst nach dem Laden;
    // selectTranslation('admin/license') fehlinterpretiert den zweistufigen Pfad.
    this._transloco
      .selectTranslate('teamDetail.metaTitle', {}, 'admin/license')
      .pipe(take(1))
      .subscribe(() =>
        this._metaTitle.setTitle(
          this._transloco.translate('licenseAdmin.teamDetail.metaTitle')
        )
      );

    // Die laufende Saison, nicht die im Umschalter gewählte: Sie entscheidet
    // hier, ob ein `per_season`-Dokument als vorliegend gilt (siehe #getDoc,
    // dort steht auch, warum es die laufende sein muss).
    this._associationService.realCurrentSeasonId$.subscribe((seasonId) => {
      this.currentSeasonId = seasonId;
      this._cdr.markForCheck();
    });

    this._sessionService.currentUser$.pipe(take(1)).subscribe((user) => {
      this.isAdmin = !!user?.permissions?.['admin'];
    });

    this._route.params.subscribe((params) => {
      if (params['teamId']) {
        this.teamId = params['teamId'];
        this.loadUserLicenses();
      }
    });
  }

  public loadUserLicenses() {
    this._clubService.userGetTeamLicenses(this.teamId).subscribe({
      next: (result) => {
        this.licenseHash = result;
        this.loadGfQuota();
        this.documents = {};
        result.current_requests.forEach((p) => {
          this.loadDocuments(p.id);
        });
        this._cdr.markForCheck();
      },
    });
  }

  public loadDocuments(playerId: number) {
    this._playerService.getLicenseDocuments(playerId).subscribe({
      next: (docs) => {
        this.documents[playerId] = docs;
        this._cdr.markForCheck();
      },
      error: () => {
        this.uploadError = this._transloco.translate(
          'licenseAdmin.notifications.documentsLoadError'
        );
        this._cdr.markForCheck();
      },
    });
  }

  public getDoc(playerId: number, type: string): LicenseDocument | undefined {
    const docs = this.documents[playerId] ?? [];
    const documentType = this.licenseHash?.document_types?.find(
      (dt) => dt.key === type
    );
    // per_season: nur Uploads aus der laufenden Saison gelten. Maßgeblich ist
    // sie, weil der Upload von hier aus mit genau ihr gestempelt wird
    // (Admin::LicenseDocumentsController#create: `season_id:
    // Setting.current_season_id`) -- diese Maske beantragt Lizenzen für die
    // laufende Saison, und das Dokument gehört zu dem Antrag, der gleich
    // gestellt wird.
    //
    // NICHT zu verwechseln mit der Darstellung der API: LicenseDocument-
    // Presentation#current_document filtert gegen die Saison der LIGA der
    // jeweiligen Lizenz, nicht gegen die laufende. Für eine Mannschaft der
    // laufenden Saison -- der Fall dieser Maske -- ist das dasselbe.
    if (documentType?.validity === 'per_season') {
      // Solange die laufende Saison nicht feststeht, gilt kein Dokument als
      // vorliegend. Ohne diesen Riegel fiele die Prüfung auf den Zweig ohne
      // Saison zurück und meldete ein Pflichtdokument als vorhanden, obwohl
      // nur eines aus einer Vorsaison vorliegt -- bei der Elternzustimmung
      // die schlechtere der beiden Fehlerrichtungen. Die Frage ist hier nicht
      // theoretisch: Beantwortet `init.json` gar nicht, bleibt das Feld
      // dauerhaft leer, und der falsche Zustand wäre kein Fenster, sondern
      // der Dauerzustand der Seite.
      if (this.currentSeasonId === null) return undefined;

      return docs.find(
        (d) =>
          d.document_type === type &&
          Number(d.season_id) === Number(this.currentSeasonId)
      );
    }
    return docs.find((d) => d.document_type === type);
  }

  // Elternzustimmung anzeigen, wenn die Liga sie fordert: Die API löst Liga-Flag
  // und eingetragene Dokumentarten zum Antragsdatum auf. Ohne aufgelöste Liste
  // bleibt das Liga-Flag zusammen mit dem Alter von heute. Vorher genügte die
  // Minderjährigkeit allein, weshalb der Upload auch in Ligen ohne diese Pflicht
  // eingefordert wurde.
  public needsConsentFor(p: PlayerWithLicense): boolean {
    if (p.required_documents) {
      return p.required_documents.includes('parental_consent');
    }
    return (
      !!this.licenseHash?.parental_consent_required && this.isMinor(p.birthdate)
    );
  }

  // Für diesen Spieler tatsächlich erforderliche Dokumentarten (serverseitig
  // aufgelöst); Elternzustimmung hat einen eigenen Block für Minderjährige.
  public requiredDocsFor(p: PlayerWithLicense): string[] {
    return (
      p.required_documents ??
      this.licenseHash?.required_documents ??
      []
    ).filter((docType) => docType !== 'parental_consent');
  }

  public docLabel(docType: string): string {
    return (
      this.licenseHash?.document_types?.find((dt) => dt.key === docType)
        ?.name ?? docType
    );
  }

  public docTemplateUrl(docType: string): string | null {
    return (
      this.licenseHash?.document_types?.find((dt) => dt.key === docType)
        ?.template_url ?? null
    );
  }

  public onFileSelected(event: Event, playerId: number, documentType: string) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.uploadError = null;

    if (file.size > 5 * 1024 * 1024) {
      this.uploadError = this._transloco.translate(
        'licenseAdmin.notifications.fileTooLarge'
      );
      input.value = '';
      this._cdr.markForCheck();
      return;
    }

    this._playerService
      .uploadLicenseDocument(playerId, documentType, file)
      .subscribe({
        next: () => {
          input.value = '';
          this.loadDocuments(playerId);
        },
        error: (err) => {
          input.value = '';
          this.uploadError =
            err?.error?.errors?.join(', ') ??
            this._transloco.translate(
              'licenseAdmin.notifications.uploadFailed'
            );
          this._cdr.markForCheck();
        },
      });
  }

  public deleteDocument(playerId: number, documentId: number) {
    this._playerService.deleteLicenseDocument(playerId, documentId).subscribe({
      next: () => this.loadDocuments(playerId),
      error: () => {
        this.uploadError = this._transloco.translate(
          'licenseAdmin.notifications.documentDeleteError'
        );
        this._cdr.markForCheck();
      },
    });
  }

  public isMinor(birthdate: string | null): boolean {
    if (!birthdate) return false;
    const dob = new Date(birthdate);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    if (
      today.getMonth() < dob.getMonth() ||
      (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate())
    ) {
      age--;
    }
    return age < 18;
  }

  get selectedPlayer(): Player | undefined {
    return this.licenseHash?.other_players?.find(
      (p) => p.id === +this.playerId
    );
  }

  // Der Antrag reaktiviert eine Lizenz „ungültig wg. Transfer" derselben
  // Mannschaft (Freigabe zurück). Kostenfrei, deshalb ohne Expressoption: Die
  // API weist eine Reaktivierung als Expresslizenz ab.
  get selectedIsReactivation(): boolean {
    return this.selectedPlayer?.reactivation === true;
  }

  get needsMinorConsent(): boolean {
    const sp = this.selectedPlayer;
    return !!(
      this.licenseHash?.parental_consent_required &&
      sp &&
      this.isMinor(sp.birthdate)
    );
  }

  // Name der Liga, die die Zustimmung verlangt – oder null, solange die API sie
  // nicht mitliefert. Dann bleibt der Hinweis ohne Ligazeile stehen, statt eine
  // Lücke im Satz zu hinterlassen.
  get parentalConsentLeagueName(): string | null {
    return this.licenseHash?.parental_consent_league?.name ?? null;
  }

  // Name der Liga, wegen der die Expresslizenz möglich ist – oder null, solange
  // die API sie nicht mitliefert. Dann bleibt der Hinweis wie bisher ohne
  // Ligazeile stehen.
  get expressLicenseLeagueName(): string | null {
    return this.licenseHash?.express_license_league?.name ?? null;
  }

  /**
   * Abgelehnten oder zurückgezogenen Antrag als Expresslizenz wieder
   * einstellen. Nicht für Anträge, die schon Express sind, und nicht für
   * Reaktivierungen nach Transfer (die sind kostenfrei und nie Express).
   * Ob die Lizenz schon einmal erteilt war, prüft die API.
   */
  public canReapplyAsExpress(p: PlayerWithLicense): boolean {
    const status = p.current_status?.license_status_id;
    return (
      !!this.licenseHash?.express_license_enabled &&
      (status === 3 || status === 8) &&
      !p.team_license?.express &&
      !p.reactivation &&
      // Nach dem Express-Schluss weist die API das ab (Admin ausgenommen).
      !this.expressClosed
    );
  }

  get reapplyExpressContent(): string {
    const hint = this._transloco.translate(
      'licenseAdmin.teamDetail.reapplyExpressContent'
    );
    const league = this.expressLicenseLeagueName;
    return league
      ? hint +
          ' ' +
          this._transloco.translate(
            'licenseAdmin.teamDetail.expressLeagueHint',
            { league }
          )
      : hint;
  }

  get submitDisabled(): boolean {
    if (this.gfCheckPending || this.gfCheckFailed) return true;
    // Dritte GF-Lizenz: gesperrt, nur der Admin stellt einen normalen Antrag.
    if (this.gfThirdLicense && !this.isAdmin) return true;
    if (this.gfSecondLicense && (!this.gfRole || this.gfBlockedForUser))
      return true;
    if (this.gfPersonConsentMissing) return true;
    if (!this.needsMinorConsent) return false;
    return !this.minorConsent || !this.guardianEmail.trim();
  }

  // Ein Zweitlizenz-Antrag mit Rolle und Zustimmungen entsteht. Nicht bei der
  // dritten GF-Lizenz (Staging-Fund 27): Dort gibt es keinen Antrag.
  get gfSecondLicense(): boolean {
    return !!this.gfCheck?.second_license && !this.gfThirdLicense;
  }

  get gfThirdLicense(): boolean {
    return !!this.gfCheck?.third_license;
  }

  // Ohne hinterlegte Adresse braucht der Antrag eine Adresse der Person
  // (bei Minderjährigen der Erziehungsberechtigten) oder die Datei
  // (Staging-Fund 3). Nur bei ausdrücklichem `false`: Eine ältere API kennt
  // das Feld nicht.
  get gfPersonConsentMissing(): boolean {
    if (!this.gfSecondLicense) return false;
    if (this.gfCheck?.person_email_on_file !== false) return false;
    if (this.gfPersonEmail.trim() || this.gfPersonFile) return false;
    return !(this.needsMinorConsent && this.guardianEmail.trim());
  }

  // Adresse und Datei schließen sich aus (Review zu Fund 3): Mit der Datei
  // legt die API die Zustimmung ohne Adresse an und schickt keine Mail.
  public onGfPersonFile(event: Event): void {
    this.gfPersonFile = (event.target as HTMLInputElement).files?.[0] ?? null;
    if (this.gfPersonFile) this.gfPersonEmail = '';
  }

  public onGfPersonEmailChange(value: string, fileInput?: HTMLInputElement) {
    this.gfPersonEmail = value ?? '';
    if (this.gfPersonEmail.trim() && this.gfPersonFile)
      this.clearGfPersonFile(fileInput);
  }

  public clearGfPersonFile(fileInput?: HTMLInputElement) {
    this.gfPersonFile = null;
    if (fileInput) fileInput.value = '';
  }

  // Gesperrt, außer der Admin übergeht die Sperre mit Begründung.
  get gfBlockedForUser(): boolean {
    if (!this.gfBlocked) return false;
    return !(this.gfCheck?.override_allowed && this.gfOverrideReason.trim());
  }

  get gfBlocked(): boolean {
    return (this.gfCheck?.blocked?.length ?? 0) > 0;
  }

  public onPlayerChange() {
    if (this.selectedIsReactivation) this.expressLicense = false;
    this.minorConsent = false;
    this.guardianEmail = '';
    this.gfCheck = null;
    this.gfCheckPending = false;
    this.gfCheckFailed = false;
    this.gfRole = '';
    this.gfOverrideReason = '';
    this.gfPersonEmail = '';
    this.gfPersonFile = null;
    if (!this.licenseHash?.gf_requests_enabled || !this.playerId) return;

    const playerId = +this.playerId;
    this.gfCheckPending = true;
    this._gfRequests.secondLicenseCheck(playerId, +this.teamId).subscribe({
      next: (check) => {
        if (+this.playerId !== playerId) return;
        this.gfCheck = check;
        this.gfCheckPending = false;
        this._cdr.markForCheck();
      },
      error: () => {
        if (+this.playerId !== playerId) return;
        this.gfCheck = null;
        this.gfCheckPending = false;
        this.gfCheckFailed = true;
        this._cdr.markForCheck();
      },
    });
  }

  // Kontingent-Tabelle (Staging-Fund 18): Erst- und Zweitlizenz je Person,
  // die Lizenz hier und die andere mit Liga und Spielbetrieb. Ohne bekannte
  // Rollen bleibt die Zuordnung offen (null).
  public gfQuotaRow(
    person: GfQuotaPerson
  ): { erst: string; zweit: string } | null {
    const team = this.licenseHash?.team;
    const here = team
      ? this._teamLabel(
          team.name,
          // Voller Liganame wie bei der anderen Lizenz (Review, Optik).
          team.league_name ?? team.league_short_name,
          team.game_operation_short_name
        )
      : '';
    const other = this._teamLabel(
      person.other_team_name,
      person.other_league_name,
      person.other_game_operation
    );
    if (
      person.role_here === 'erstlizenz' ||
      person.other_role === 'zweitlizenz'
    )
      return { erst: here, zweit: other };
    if (
      person.role_here === 'zweitlizenz' ||
      person.other_role === 'erstlizenz'
    )
      return { erst: other, zweit: here };
    return null;
  }

  public gfOtherLabel(person: {
    other_team_name: string | null;
    other_league_name?: string | null;
    other_game_operation?: string | null;
  }): string {
    return this._teamLabel(
      person.other_team_name,
      person.other_league_name,
      person.other_game_operation
    );
  }

  private _teamLabel(
    name: string | null | undefined,
    league: string | null | undefined,
    gameOperation: string | null | undefined
  ): string {
    const extra = [league, gameOperation].filter((x) => !!x).join(', ');
    return extra ? `${name ?? ''} (${extra})` : (name ?? '');
  }

  public loadGfQuota() {
    if (!this.licenseHash?.gf_requests_enabled) {
      this.gfQuota = null;
      return;
    }
    this._gfRequests.teamQuota(+this.teamId).subscribe({
      next: (quota) => {
        this.gfQuota = quota?.may_view === false ? null : quota;
        this._cdr.markForCheck();
      },
      error: () => {
        this.gfQuota = null;
        this._cdr.markForCheck();
      },
    });
  }

  // Tauschantrag (api#1063): Der Verein einer der beiden Mannschaften stellt
  // ihn, Zustimmungen und SBK-Entscheidung folgen unter „Zweitlizenz-Anträge“.
  public requestSwap(playerId: number, licenseId: string) {
    if (this.gfSwapBusy) return;
    if (!confirm(this._transloco.translate('licenseAdmin.gf.confirmSwap')))
      return;
    this.gfSwapBusy = licenseId;
    this._gfRequests.createSwap(playerId, licenseId, +this.teamId).subscribe({
      next: () => {
        this.gfSwapBusy = null;
        this._notificationService.success(
          this._transloco.translate('licenseAdmin.gf.swapRequested'),
          { autoClose: true }
        );
        this.loadUserLicenses();
      },
      // Die Absage meldet der ErrorInterceptor (4xx), kein zweiter Hinweis.
      error: () => {
        this.gfSwapBusy = null;
        this._cdr.markForCheck();
      },
    });
  }

  // Express-Schluss vor dem nächsten Spiel vorbei (api#1062 Teil B): Der
  // Haken ist gesperrt, ein normaler Antrag geht weiter. Für den Admin nicht
  // (`express_locked`, API nimmt ihn von der Absage aus).
  get expressClosed(): boolean {
    const rc = this.licenseHash?.license_request_cutoff;
    return !!(rc?.express_locked ?? rc?.after_express_cutoff);
  }

  public createLicenseRequest() {
    this._clubService
      .userCreateLicenseRequest(
        this.playerId,
        this.teamId,
        this.expressLicense &&
          !this.selectedIsReactivation &&
          !this.expressClosed,
        this.needsMinorConsent ? this.guardianEmail : undefined,
        this.needsMinorConsent ? new Date().toISOString() : undefined,
        this.gfSecondLicense && this.gfRole ? this.gfRole : undefined,
        this.gfSecondLicense && this.gfBlocked && this.gfCheck?.override_allowed
          ? this.gfOverrideReason.trim() || undefined
          : undefined,
        this.gfSecondLicense
          ? {
              email: this.gfPersonFile
                ? undefined
                : this.gfPersonEmail.trim() || undefined,
              consentUpload: !!this.gfPersonFile,
            }
          : undefined
      )
      .subscribe({
        next: (res) => {
          const file = this.gfSecondLicense ? this.gfPersonFile : null;
          this.expressLicense = false;
          this.minorConsent = false;
          this.guardianEmail = '';
          this.gfCheck = null;
          this.gfRole = '';
          this.gfOverrideReason = '';
          this.gfPersonEmail = '';
          this.gfPersonFile = null;
          if (file) this._uploadPersonConsent(res, file);
          this.loadUserLicenses();
        },
        // Die Absage (4xx mit Text der API, 5xx) meldet der ErrorInterceptor.
        error: () => this._cdr.markForCheck(),
      });
  }

  // Nach der Anlage die Zustimmung der Person über den bestehenden
  // Upload-Endpunkt nachreichen (Staging-Fund 3, Entscheidung 1).
  private _uploadPersonConsent(res: LicenseRequestResponse, file: File) {
    const consent = res?.gf_license_request?.consents?.find(
      (c) => c.party === 'person'
    );
    if (!consent) {
      this._notificationService.error(
        this._transloco.translate('licenseAdmin.gf.personUploadLater'),
        { autoClose: true }
      );
      return;
    }
    this._gfRequests.uploadPersonConsent(consent.id, file).subscribe({
      next: () =>
        this._notificationService.success(
          this._transloco.translate('licenseAdmin.gf.personUploaded'),
          { autoClose: true }
        ),
      // Die Absage meldet der ErrorInterceptor; der Antrag steht, die Datei
      // lässt sich unter „Zweitlizenz-Anträge“ erneut hochladen.
      error: () =>
        this._notificationService.error(
          this._transloco.translate('licenseAdmin.gf.personUploadLater'),
          { autoClose: true }
        ),
    });
  }

  public recreateLicenseRequest(
    playerId: number,
    licenseId: string,
    express = false
  ) {
    if (this.reapplying.has(licenseId)) return;
    if (!this.licenseHash?.gf_requests_enabled) {
      this._reenable(playerId, licenseId, express);
      return;
    }
    // Hat die Person im Wettbewerb schon eine weitere Ligalizenz, entsteht
    // ein Zweitlizenz-Antrag mit Zustimmungen (api#1063): vorher fragen.
    // Nicht für den Admin (ohne Antrag) und nicht, wenn schon einer an der
    // Lizenz hängt.
    this.reapplying.add(licenseId);
    this._cdr.markForCheck();
    this._gfRequests
      .secondLicenseCheck(playerId, +this.teamId, licenseId)
      .subscribe({
        next: (check) => {
          // Dritte GF-Lizenz: nicht absenden, Sperrtext zeigen (Review zu
          // Fund 27). Der Admin stellt einen normalen Antrag.
          if (check.third_license && !this.isAdmin) {
            this._notificationService.error(
              check.blocked?.length
                ? check.blocked.join(' ')
                : this._transloco.translate(
                    'licenseAdmin.gf.thirdLicenseTitle'
                  ),
              { autoClose: true }
            );
            this.reapplying.delete(licenseId);
            this._cdr.markForCheck();
            return;
          }
          const createsRequest =
            check.second_license &&
            // Dritte GF-Lizenz: kein Antrag, die API sagt ab (Fund 27).
            !check.third_license &&
            !check.override_allowed &&
            !check.request_exists;
          if (
            createsRequest &&
            !check.role_required &&
            !confirm(
              this._transloco.translate('licenseAdmin.gf.confirmReapply')
            )
          ) {
            this.reapplying.delete(licenseId);
            this._cdr.markForCheck();
            return;
          }
          if (createsRequest && check.role_required) {
            this.gfReapply = { playerId, licenseId, express, role: '' };
            this.reapplying.delete(licenseId);
            this._cdr.markForCheck();
            return;
          }
          this._reenable(playerId, licenseId, express);
        },
        error: () => {
          this.reapplying.delete(licenseId);
          this._cdr.markForCheck();
        },
      });
  }

  // Erneut beantragen mit der gewählten Rolle.
  public submitGfReapply(): void {
    const r = this.gfReapply;
    if (!r?.role || this.reapplying.has(r.licenseId)) return;
    this._reenable(r.playerId, r.licenseId, r.express, r.role);
  }

  private _reenable(
    playerId: number,
    licenseId: string,
    express: boolean,
    role?: GfRole
  ) {
    this.reapplying.add(licenseId);
    this._playerService
      .reenableLicenseRequest(playerId, licenseId, express, role)
      .subscribe({
        next: () => {
          this.reapplying.delete(licenseId);
          this.gfReapply = null;
          // reload user licenses
          this.loadUserLicenses();
        },
        // Die Absage (4xx mit Text der API, 5xx) meldet der ErrorInterceptor.
        error: () => {
          this.reapplying.delete(licenseId);
          this._cdr.markForCheck();
        },
      });
  }

  public withdrawRequest(playerId: number, licenseId: string) {
    this._clubService
      .userWithdrawLicenseRequest(playerId, licenseId)
      .subscribe({
        next: () => {
          this.loadUserLicenses();
        },
        // Die Absage (4xx mit Text der API, 5xx) meldet der ErrorInterceptor.
        error: () => this._cdr.markForCheck(),
      });
  }

  public isInGracePeriod(p: PlayerWithLicense): boolean {
    if (!p.grace_period_ends_at) return false;
    return new Date(p.grace_period_ends_at) > new Date();
  }

  public gracePeriodLabel(p: PlayerWithLicense): string {
    if (!p.grace_period_ends_at) return '';
    return (
      new Intl.DateTimeFormat('de-DE', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Berlin',
      }).format(new Date(p.grace_period_ends_at)) + ' Uhr'
    );
  }
}
