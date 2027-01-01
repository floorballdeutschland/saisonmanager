import {
  ChangeDetectorRef,
  Component,
  ErrorHandler,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  AssociationService,
  ClubService,
  NotificationService,
  PlayerChangeRequestService,
  PlayerService,
  SessionService,
} from '@floorball/core';
import {
  Club,
  CorrectionType,
  DocumentType,
  GenderKey,
  GfPairEvent,
  GfRole,
  LicenseDocument,
  Nation,
  Player,
  PlayerLicense,
  PlayerLicenseHistory,
  PlayerSuspension,
  SuspensionScopeKind,
  CompetitionGroup,
  Season,
} from '@floorball/models';
import { Subject } from 'rxjs';
import { finalize, takeUntil } from 'rxjs/operators';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { PLAYER_GENDERS } from '@floorball/types';
import {
  chronologicalLicenseHistory,
  isActiveLicenseHistory,
} from 'src/app/_helpers/_utils/license-status';
import { todayInBerlin } from 'src/app/_helpers/_utils/weekday-time';

// License::DELETED in der API. Der Endpunkt handle_license_request nimmt die
// Statusnummer entgegen; eine nackte 4 im Aufruf sagte nicht, worum es geht.
const LICENSE_STATUS_DELETED = 4;

// License::REQUESTED in der API, das Ziel des Zuruecksetzens.
const LICENSE_STATUS_REQUESTED = 2;

// Lizenzen des Spielers, nach Saison gruppiert (aktuelle Saison zuerst).
export interface LicenseSeasonGroup {
  seasonId?: string;
  name: string;
  current: boolean;
  licenses: PlayerLicense[];
}

@Component({
  templateUrl: './player-edit.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class PlayerEditComponent implements OnInit, OnDestroy {
  /** Serverseitige Obergrenze für Dokument-Uploads (LicenseDocument::MAX_FILE_SIZE). */
  static readonly MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;

  permissions: { [key: string]: boolean } = {};
  // Vereine, in denen der Account Vereinsmanager ist (permission_hash[:vm]).
  vmClubIds: number[] = [];
  /**
   * Vereine, in denen der Account anlegen darf (`manage_players` aus
   * `vm/clubs_and_teams`). `null` heißt „noch nicht geladen"; solange gilt die
   * Näherung aus `vmClubIds`, siehe createNotAllowed.
   */
  manageableClubIds: number[] | null = null;
  player?: Player;
  nations?: Nation[] = [];
  allClubs: Club[] = [];
  club_id?: number;

  // Vereine, für die eine neue Freigabe möglich ist: alles außer aktiven
  // Zweitmitgliedschaften und dem Heimatverein. Als Feld statt als Getter, weil
  // das Suchfeld sonst bei jeder Change-Detection eine neue Liste bekäme.
  assignableClubs: Club[] = [];

  additionalClubId: number | null = null;

  editMode = true;
  confirmDeactivate = false;
  deactivateReason = '';
  deactivateReasonOther = '';
  confirmHidePublicLastName = false;
  confirmShowPublicLastName = false;
  hidePublicLastNameReason = '';

  changeRequestType: CorrectionType | '' = '';
  changeRequestValue = '';
  changeRequestSent = false;
  changeRequestSubmitting = false;

  // Duplikat-Auswahl für Merge-Anträge (correction_type 'merge'): aktive
  // Spieler des eigenen Vereins ohne das gerade geöffnete Profil.
  mergeClubPlayers: Player[] = [];
  // Beschriftung „Nachname, Vorname (Geburtsdatum)" fuer das Suchfeld; wird
  // beim Laden gebildet, damit die Liste eine stabile Referenz behaelt.
  mergePlayerOptions: { id: number; label: string }[] = [];
  mergeSecondaryId: number | null = null;
  mergeLoadingPlayers = false;

  // Lizenz-Dokumente des Spielers (saisonübergreifend). Die Sichtbarkeit
  // (bundesweit vs. verbandsspezifisch) filtert bereits die API abhängig vom
  // Verbands-Scope des angemeldeten Nutzers.
  licenseDocuments: LicenseDocument[] = [];
  /** Abruf der Dokumente gescheitert (meist 403) – von „keine vorhanden" zu unterscheiden. */
  documentsFailed = false;

  /**
   * Das Profil liegt außerhalb der eigenen Zuständigkeit (403 beim Öffnen).
   * Der ErrorInterceptor leitet dafür nicht mehr auf die Startseite um, siehe
   * dort; die Absage muss deshalb hier stehen.
   */
  loadDenied = false;

  // Dokumentarten, die für diesen Spieler hochgeladen werden können: global
  // gültige plus die seines Heimat-Spielbetriebs, ohne die altersmäßig
  // erledigten. Die Auswahl kommt vom Server, nicht aus dem Katalog-Abruf, der
  // nur Admin und SBK offensteht.
  availableDocumentTypes: DocumentType[] = [];
  documentTypesFailed = false;
  uploadDocumentType = '';
  uploading = false;
  /** Meldungen der API (422) – bereits benutzerlesbar, daher unübersetzt. */
  uploadErrors: string[] = [];
  /** Eigener Fehler als Übersetzungsschlüssel (Datei zu groß, Abruf gescheitert). */
  uploadErrorKey: string | null = null;
  /** Dokument, für das die Löschbestätigung offen ist. */
  confirmDeleteDocumentId: number | null = null;

  seasons: Season[] = [];
  /** Die laufende Saison laut Backend (AssociationService#realCurrentSeasonId$). */
  currentSeasonId?: number | null;

  suspensions: PlayerSuspension[] = [];
  // Ebene 1: id der Lizenz, für die gerade das Sperr-Formular offen ist
  suspendLicenseId: string | null = null;

  // Dasselbe Muster für das Lösch-Formular: Es ist immer nur für eine Lizenz
  // offen, und der Freitext gehört genau zu dieser.
  deleteLicenseId: string | null = null;
  licenseDeleteReason = '';
  /** Lizenz, deren Löschung gerade läuft (Doppelklick-Riegel). */
  deletingLicenseId?: string;

  // Und dasselbe Muster ein drittes Mal für das Zurücksetzen auf „beantragt".
  // Eigene Felder und nicht die des Lösch-Formulars mitbenutzt: Sonst stünde
  // die Begründung für das Löschen im Formular zum Zurücksetzen.
  resetLicenseId: string | null = null;
  licenseResetReason = '';
  /** Lizenz, deren Zurücksetzen gerade läuft (Doppelklick-Riegel). */
  resettingLicenseId?: string;
  licenseSuspendUntil = '';
  licenseSuspendReason = '';
  // Dauer der Sperre: bis zu einem Datum oder über eine Anzahl von Spielen
  // (api#604). Das Datum bleibt die Vorbelegung: Die Sperren im Bestand sind
  // Einschränkungen der Spielberechtigung (Altersklasse, Mindestalter) und
  // laufen bis zu einem Termin, nie über Spiele.
  licenseSuspendMode: 'date' | 'games' = 'date';
  licenseSuspendGames: number | null = null;
  // Geltungsbereich. Vorbelegt ist die engste Stufe: Eine zu weit gefasste
  // Sperre blockiert mehr, als der Anlass hergibt.
  licenseSuspendScope: SuspensionScopeKind = 'team';
  // Wettbewerbsgruppen. Ligaspielbetrieb und DM/Endrunde sind angehakt, der
  // Pokal nicht: DM und Endrunden sind Fortführungen des Ligaspielbetriebs,
  // der Pokal ist ein eigener Wettbewerb.
  licenseSuspendGroups: Record<CompetitionGroup, boolean> = {
    liga: true,
    meisterschaft: true,
    pokal: false,
  };
  // Typisiert und nicht als Literal im Template: Ein `@for` über
  // ['liga', ...] liefert dort `string`, und der Zugriff auf
  // Record<CompetitionGroup, boolean> scheitert dann im Produktionsbau
  // (TS7053) -- was `ng test` durchlässt und erst `ng build` findet.
  readonly suspendGroupOptions: CompetitionGroup[] = [
    'liga',
    'meisterschaft',
    'pokal',
  ];
  // Zweiter Weg in DASSELBE Formular: aus dem Abschnitt „Sperren" heraus,
  // ohne von einer Lizenz auszugehen. Nötig für die spielerweite Sperre, die
  // neue Lizenzanträge verhindert -- gerade dann gibt es keine Lizenz.
  // Ersetzt die frühere Beantragungssperre, die nur ein Datumsfenster kannte.
  showSuspendForm = false;
  suspendPickedLicenseId: string | null = null;

  private _destroy$ = new Subject<boolean>();

  constructor(
    private _playerService: PlayerService,
    private _route: ActivatedRoute,
    private _cdr: ChangeDetectorRef,
    private _sessionService: SessionService,
    private _clubService: ClubService,
    private _router: Router,
    private _notificationService: NotificationService,
    private _changeRequestService: PlayerChangeRequestService,
    private _associationService: AssociationService,
    private _transloco: TranslocoService,
    private _errorHandler: ErrorHandler,
    private _metaTitle: Title
  ) {
    this._metaTitle.setTitle('Floorball Saisonmanager Spielerverwaltung');
  }

  public ngOnInit(): void {
    this._route.params.subscribe((params) => {
      this.club_id = params['clubId'];
      this.getNations();
      this.getAllClubs();

      if (params['playerId']) {
        this.getPlayer(params['playerId']);
      } else {
        this.editMode = false;
        this.newPlayer();
      }
    });

    this._sessionService.currentUser$.subscribe({
      next: (user) => {
        this.permissions = user?.permissions || {};
        this.vmClubIds = user?.club_ids ?? [];
        this._loadManageableClubs();
      },
    });

    this._associationService.seasons$
      .pipe(takeUntil(this._destroy$))
      .subscribe((seasons) => {
        this.seasons = seasons ?? [];
        this._cdr.markForCheck();
      });
    // Die LAUFENDE Saison, nicht die im Saison-Umschalter gewählte: Hier hängt
    // eine Regel daran, keine Ansicht. Gelesen wird sie im TS nur von
    // `isCurrentSeasonLicense` und `licenseSeasonGroups`; über die erste hängt
    // im Template (`@if (isCurrentSeasonLicense(license))`) der ganze Block mit
    // den Knöpfen zum Sperren, Löschen und Zurücksetzen.
    //
    // Mit `selectedSeasonId$` genügte deshalb ein Blick ins Archiv einer
    // Vorsaison, damit das Profil die Lizenz der laufenden Saison nicht mehr
    // als solche erkannte: kein Abzeichen, keine Knöpfe an der Lizenz und im
    // Sperrformular keine Lizenz zur Auswahl. Geholfen hätte, den Umschalter
    // zurückzustellen oder die Seite neu zu laden -- nur nannte die Maske
    // diesen Hebel nirgends, und genau das machte den Fehler unauffindbar.
    this._associationService.realCurrentSeasonId$
      .pipe(takeUntil(this._destroy$))
      .subscribe((id) => {
        this.currentSeasonId = id;
        this._cdr.markForCheck();
      });
  }

  ngOnDestroy(): void {
    this._destroy$.next(true);
    this._destroy$.complete();
  }

  public getPlayer(id: string): void {
    // Der Wechsel von einem Profil zum naechsten laeuft ueber dieselbe Instanz
    // (route.params), sonst stuende die Auswahl oder Fehlermeldung des vorigen
    // Spielers noch da.
    this._resetDocumentUploadState();
    this.loadDenied = false;

    // Im Profil die vollständige, saisonübergreifende Lizenzhistorie laden.
    this._playerService.getPlayer(parseInt(id), true).subscribe({
      next: (result) => {
        this.player = result;
        this.loadSuspensions();
        this.loadLicenseDocuments();
        this.loadAvailableDocumentTypes();
        this._refreshAssignableClubs();

        this._cdr.markForCheck();
      },
      // Ausschließlich der 403 wird hier ausgewertet: Er heißt „das Profil
      // gehört zu einem anderen Spielbetrieb", und weil der ErrorInterceptor
      // dafür nicht mehr umleitet (der Rauswurf nahm die Spielersuche mit),
      // muss die Maske ihn selbst zeigen.
      //
      // Jeder andere Status geht ausdrücklich an den globalen ErrorHandler.
      // Das ist kein Beiwerk: In Produktion ist das `Sentry.createErrorHandler()`
      // (app.module.ts), und der sieht sonst nichts von diesem Abruf. Vor
      // diesem error-Zweig blieb ein Fehler unbehandelt und ging genau deshalb
      // nach Sentry; ein Zweig, der alles verschluckt, hätte den 500 beim
      // Öffnen eines Profils lautlos aus dem Monitoring genommen. Der sichtbare
      // Hinweis kommt weiterhin vom Interceptor, der für 404, 4xx, 5xx und
      // status 0 eigene Zweige hat.
      error: (err) => {
        if (err?.status !== 403) {
          this._errorHandler.handleError(err);
          return;
        }

        this._handleProfileForbidden(parseInt(id));
      },
    });
  }

  // Die Absage auf den Profilabruf: als Hinweis statt der Maske, wenn dieses
  // Profil noch gar nicht offen war, sonst als Meldung.
  //
  // Verglichen wird die angefragte id, nicht bloß die Anwesenheit eines
  // Profils: Die Komponente hängt an `route.params` und überlebt einen
  // Parameterwechsel. Beim Sprung von einem erlaubten auf ein gesperrtes Profil
  // stünde sonst weiterhin das alte, vollständig und bearbeitbar, unter der
  // Adresse des neuen.
  //
  // Der zweite Zweig ist der Neuladevorgang nach einer Aktion (Freigabe,
  // Lizenzentscheidung, Sperre). Dort bleibt die gefüllte Maske stehen, die
  // Meldung muss aber sein: Der Interceptor zeigt sie in diesem einen Fall
  // nicht mehr.
  private _handleProfileForbidden(id: number): void {
    if (this.player?.id === id) {
      this._notificationService.error(
        this._transloco.translate('playerAdmin.edit.noAccess'),
        { autoClose: true, keepAfterRouteChange: false }
      );
      this._cdr.markForCheck();
      return;
    }

    this.player = undefined;
    this.loadDenied = true;
    this._cdr.markForCheck();
  }

  public loadLicenseDocuments(): void {
    if (!this.player?.id) return;

    this.documentsFailed = false;
    this._playerService.getLicenseDocuments(this.player.id).subscribe({
      next: (result) => {
        this.licenseDocuments = result;
        this._cdr.markForCheck();
      },
      // Ohne diesen Zweig bliebe die Liste leer und die Ansicht meldete „keine
      // Dokumente vorhanden" – also eine Tatsachenbehauptung, wo in Wahrheit
      // nur der Abruf gescheitert ist. Häufigster Fall ist ein 403: Der Spieler
      // ist sichtbar, seine Unterlagen aber nicht.
      error: () => {
        this.licenseDocuments = [];
        this.documentsFailed = true;
        this._cdr.markForCheck();
      },
    });
  }

  // Dokumente nach Landesverband/Spielbetrieb gruppiert; bundesweit gültige
  // Dokumentarten (game_operation_id = null) zuerst, danach alphabetisch nach
  // Verbandsname.
  public get documentGroups(): {
    gameOperationId: number | null;
    gameOperationName: string | null;
    documents: LicenseDocument[];
  }[] {
    const groups = new Map<
      string,
      {
        gameOperationId: number | null;
        gameOperationName: string | null;
        documents: LicenseDocument[];
      }
    >();

    for (const doc of this.licenseDocuments) {
      const goId = doc.game_operation_id ?? null;
      const key = goId === null ? 'global' : String(goId);
      let group = groups.get(key);
      if (!group) {
        group = {
          gameOperationId: goId,
          gameOperationName: doc.game_operation_name ?? null,
          documents: [],
        };
        groups.set(key, group);
      }
      group.documents.push(doc);
    }

    return Array.from(groups.values()).sort((a, b) => {
      if (a.gameOperationId === null) return -1;
      if (b.gameOperationId === null) return 1;
      return (a.gameOperationName || '').localeCompare(
        b.gameOperationName || ''
      );
    });
  }

  public documentLabel(doc: LicenseDocument): string {
    return doc.document_type_name || doc.document_type;
  }

  private _resetDocumentUploadState(): void {
    this.uploadDocumentType = '';
    this.uploading = false;
    this.uploadErrors = [];
    this.uploadErrorKey = null;
    this.confirmDeleteDocumentId = null;
  }

  public loadAvailableDocumentTypes(): void {
    if (!this.player?.id) return;

    this.documentTypesFailed = false;
    this._playerService
      .getAvailableDocumentTypes(this.player.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          this.availableDocumentTypes = result;
          this._cdr.markForCheck();
        },
        // Ohne Auswahlliste kein Upload. Das muss dastehen, sonst sieht der
        // Bereich aus wie einer, in dem es nichts hochzuladen gibt.
        error: () => {
          this.availableDocumentTypes = [];
          this.documentTypesFailed = true;
          this._cdr.markForCheck();
        },
      });
  }

  // Vorhandenes Dokument der gewählten Art: Ein neuer Upload ersetzt es (die API
  // löscht die Vorgänger derselben Art), das muss vorher sichtbar sein.
  public get documentToBeReplaced(): LicenseDocument | undefined {
    if (!this.uploadDocumentType) return undefined;

    return this.licenseDocuments.find(
      (doc) => doc.document_type === this.uploadDocumentType
    );
  }

  public onDocumentFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.player?.id || !this.uploadDocumentType) return;

    this.uploadErrors = [];
    this.uploadErrorKey = null;

    // Gleiche Grenze wie serverseitig (LicenseDocument::MAX_FILE_SIZE), damit
    // eine zu große Datei nicht erst nach dem Hochladen abgewiesen wird.
    if (file.size > PlayerEditComponent.MAX_DOCUMENT_SIZE) {
      this.uploadErrorKey = 'playerAdmin.edit.documentTooLarge';
      input.value = '';
      this._cdr.markForCheck();
      return;
    }

    this.uploading = true;
    this._playerService
      .uploadLicenseDocument(this.player.id, this.uploadDocumentType, file)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          input.value = '';
          this.uploading = false;
          this.uploadDocumentType = '';
          this.loadLicenseDocuments();
          this._notificationService.success('Dokument wurde hochgeladen.', {
            autoClose: true,
            keepAfterRouteChange: false,
          });
          this._cdr.markForCheck();
        },
        error: (err) => {
          input.value = '';
          this.uploading = false;
          this.uploadErrors = err?.error?.errors ?? [];
          if (!this.uploadErrors.length) {
            this.uploadErrorKey = 'playerAdmin.edit.documentUploadFailed';
          }
          this._cdr.markForCheck();
        },
      });
  }

  public deleteDocument(documentId: number): void {
    if (!this.player?.id) return;

    this.uploadErrors = [];
    this.uploadErrorKey = null;
    this._playerService
      .deleteLicenseDocument(this.player.id, documentId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          this.confirmDeleteDocumentId = null;
          this.loadLicenseDocuments();
          this._notificationService.success('Dokument wurde gelöscht.', {
            autoClose: true,
            keepAfterRouteChange: false,
          });
          this._cdr.markForCheck();
        },
        error: () => {
          this.confirmDeleteDocumentId = null;
          this.uploadErrorKey = 'playerAdmin.edit.documentDeleteFailed';
          this._cdr.markForCheck();
        },
      });
  }

  public loadSuspensions(): void {
    if (!this.player?.id || !this.can('player_suspend')) return;

    this._playerService.getSuspensions(this.player.id).subscribe({
      next: (result) => {
        this.suspensions = result;
        this._cdr.markForCheck();
      },
    });
  }

  public additionalClubs() {
    return this.player?.clubs?.filter((club) => !club.home_club) || [];
  }

  public homeClubs() {
    return this.player?.clubs?.filter((club) => club.home_club) || [];
  }

  // Fuer den Reiter Freigaben: Der laufende Hauptverein steht offen, beendete
  // Eintraege sind Historie und liegen eingeklappt darunter. Dasselbe
  // Kriterium wie die Anzeige „bis heute" (kein valid_until).
  public currentHomeClubs() {
    return this.homeClubs().filter((club) => !club.valid_until);
  }

  public pastHomeClubs() {
    return this.homeClubs().filter((club) => !!club.valid_until);
  }

  public getNations(): void {
    this._playerService.getNations().subscribe({
      next: (result) => {
        this.nations = result;

        this._cdr.markForCheck();
      },
    });
  }

  public getAllClubs(): void {
    this._clubService.getAdminClubAll().subscribe({
      next: (result) => {
        this.allClubs = result.sort((a, b) => {
          if (a.name <= b.name) {
            return -1;
          }
          if (a.name > b.name) {
            return 1;
          }

          return 0;
        });
        this._refreshAssignableClubs();

        this._cdr.markForCheck();
      },
    });
  }

  /**
   * Auswahl der Karte „Zusatzverein hinzufügen". Ein deaktivierter Verein nimmt
   * keine Spieler mehr auf und steht deshalb nicht zur Wahl (fe#318); die volle
   * Liste bleibt in `allClubs`, denn `getClubNameById()` benennt damit die
   * bestehenden Zugehörigkeiten, auch die zu deaktivierten Vereinen.
   */
  private _refreshAssignableClubs(): void {
    this.assignableClubs = this.allClubs.filter(
      (club) =>
        !club.deactivated &&
        !this.isAdditionalClubActive(club.id) &&
        !this.isHomeClub(club.id)
    );
  }

  public isAdditionalClubActive(clubId: number | undefined): boolean {
    return (
      (this.player?.clubs || []).findIndex((club) => {
        const validUntil = new Date(club.valid_until || '');
        const now = new Date(Date.now());
        // Freigaben gelten bis zum Saisonwechsel, auch über ihr Datum hinaus
        // (api#1062); die API meldet das je Eintrag.
        return (
          club.club_id === clubId &&
          (!!club.until_season_switch || validUntil >= now)
        );
      }) >= 0
    );
  }

  public isHomeClub(clubId: number | undefined): boolean {
    return (
      (this.player?.clubs || []).findIndex((club) => {
        const validUntil = new Date(club.valid_until || '');
        const now = new Date(Date.now());
        return (
          club.club_id === clubId &&
          club.home_club &&
          (!club.valid_until || validUntil >= now)
        );
      }) >= 0
    );
  }

  public getClubNameById(id: number): string {
    return this.allClubs.find((club) => club.id === id)?.name || '(unbekannt)';
  }

  /**
   * Ein deaktivierter Verein nimmt keine Spieler mehr auf (fe#318). Neben der
   * Auswahl in `assignableClubs` betrifft das „Erneut freigeben" an einer
   * abgelaufenen Zusatzmitgliedschaft: Der Knopf weist denselben Verein erneut
   * zu, geht dafür aber nicht über die Auswahl.
   */
  public isClubDeactivated(id: number | undefined): boolean {
    return this.allClubs.find((club) => club.id === id)?.deactivated === true;
  }

  public newPlayer(): void {
    this.player = {
      id: 0,
      last_name: '',
      first_name: '',
      birthdate: '',
      gender: 'M',
      nation_id: 0,
      club_id: this.club_id,
    };
  }

  public getPlayersNationString(): string {
    const player = this.player;

    if (player && this.nations) {
      const foundNations = this.nations.filter(
        (n) => n.id === player.nation_id
      );
      return foundNations && foundNations.length > 0
        ? foundNations[0].name
        : '';
    }

    return '';
  }

  public get genderKeys(): GenderKey[] {
    // we need to cast the keys to GenderKey[] because Object.keys returns string[]
    return Object.keys(PLAYER_GENDERS) as GenderKey[];
  }

  /**
   * Anlegen darf, wem der Verein es erlaubt (api: Club#user_permissions,
   * :create_player). Das ist der Vereinsmanager, und zusätzlich die
   * Teammanager*innen, wenn der Verein das in seiner Vereinsverwaltung
   * freigegeben hat. Wer über einen Direktaufruf oder einen noch offenen Tab
   * hierher kommt, soll das Formular nicht ausfüllen und erst am Speichern
   * scheitern: Der Grund steht oben, die leeren Felder stehen als Text da, der
   * Speichern-Knopf entfällt.
   *
   * Maßgeblich ist `manage_players` aus `vm/clubs_and_teams`, also dieselbe
   * Quelle wie die Prüfung beim Schreiben. Die Rollenliste im Browser kann die
   * Frage nicht beantworten: Sie kennt den Schalter des Vereins nicht, und die
   * Freigabe kann sich seit der Anmeldung geändert haben.
   *
   * `update_player` steht für „Verbandsrolle" und bleibt eine Näherung: Das
   * Flag gilt global (Admin/SBK), `Club#user_permissions` scopet SBK dagegen
   * auf den Spielbetrieb des Vereins. Eine Landes-SBK bekommt hier also unter
   * Umständen ein Formular, dessen Speichern die API ablehnt. Für sie gibt es
   * keine bessere Quelle: `vm/clubs_and_teams` antwortet ihr mit 403, es ist
   * die Vereinssicht und nicht die Verbandssicht.
   *
   * Solange die Liste nicht geladen ist, gilt die alte Näherung über
   * `vmClubIds`. Für einen Vereinsmanager stimmt sie sofort; ein Teammanager
   * eines freigegebenen Vereins sieht die Maske für die Dauer eines Abrufs
   * lesend. Andersherum wäre es schlimmer: ein ausfüllbares Formular, das sich
   * nachträglich sperrt.
   *
   * `club_id` kommt als Routenparameter, also als String.
   */
  public get createNotAllowed(): boolean {
    if (this.editMode || this.permissions['update_player']) {
      return false;
    }

    const clubId = Number(this.club_id);

    return this.manageableClubIds === null
      ? !this.vmClubIds.includes(clubId)
      : !this.manageableClubIds.includes(clubId);
  }

  /**
   * Die Vereine, in denen dieses Konto anlegen darf. Nur für die Anlage und
   * nur für Vereins- und Teammanager: Im Bearbeiten-Modus entscheidet
   * `update_player`, und einer Verbandsrolle antwortet der Endpunkt mit 403.
   *
   * Der eigene error-Zweig ist Absicht. Ohne ihn zeigte der ErrorInterceptor
   * eine Fehlermeldung für einen Abruf, den der Benutzer nie ausgelöst hat,
   * und der 403 würfe ihn aus der Maske. Scheitert der Abruf, bleibt
   * `manageableClubIds` auf `null` und es gilt die Näherung, also genau das
   * Verhalten von vorher.
   *
   * Stillgestellt wird dabei ausschließlich der 403: Er ist die erwartete
   * Antwort auf eine Verbandsrolle und keine Störung. Jeder andere Status geht
   * wie in `getPlayer` an den globalen ErrorHandler, in Produktion also an
   * Sentry. Ein Zweig, der auch 500 und `status 0` schluckt, ließe einen
   * Teammanager eines freigegebenen Vereins mit der falschen Begründung „das
   * darf nur der Vereinsmanager" vor einer lesenden Maske sitzen, ohne dass
   * irgendwo etwas davon steht.
   */
  private _loadManageableClubs(): void {
    if (this.editMode || this.permissions['update_player']) {
      return;
    }

    this._clubService.vmGetClubAndTeams().subscribe({
      next: (clubs) => {
        this.manageableClubIds = clubs
          .filter((club) => club.manage_players)
          .map((club) => club.id);
        this._cdr.markForCheck();
      },
      error: (err) => {
        this.manageableClubIds = null;
        this._cdr.markForCheck();

        if (err?.status !== 403) {
          this._errorHandler.handleError(err);
        }
      },
    });
  }

  /**
   * Das E-Mail-Feld hängt an `update_player_email` und damit an einem Recht,
   * das Team- und Vereinsmanager haben. In der Neuanlage trägt es trotzdem
   * nicht: `saveEmail()` braucht eine Spieler-id, die es erst nach dem
   * Speichern gibt. Bevor `can('player_create_update')` in der Anlage falsch
   * werden konnte, war der Fall verdeckt -- der eigene Speichern-Knopf für die
   * E-Mail erscheint nur, wenn das Formular selbst nicht speichern darf.
   */
  public get canEnterEmail(): boolean {
    return (
      this.can('player_create_update') ||
      (this.editMode && this.can('update_player_email'))
    );
  }

  public get canSaveEmailOnly(): boolean {
    return (
      this.editMode &&
      this.can('update_player_email') &&
      !this.can('player_create_update')
    );
  }

  public can(permissionString: string): boolean {
    let p = permissionString;

    if (p === 'player_create_update') {
      // Ohne das Recht am Verein bleibt die Maske lesend: Die Felder stehen
      // als Text da und der Speichern-Knopf entfällt, statt ein Formular
      // anzubieten, das erst beim Absenden abgelehnt wird.
      if (this.createNotAllowed) {
        return false;
      }

      p = this.editMode ? 'update_player' : 'create_player';
    }

    return this.permissions[p] || false;
  }

  public error(player: Player): boolean {
    return this.errorMsg(player).length > 0;
  }

  public errorMsg(player: Player): string[] {
    const msg: string[] = [];
    const fehlt = (wert: string | null | undefined) => (wert ?? '').length < 1;

    if (fehlt(player.first_name)) {
      msg.push(
        this._transloco.translate('playerAdmin.notifications.errFirstName')
      );
    }

    if (fehlt(player.last_name)) {
      msg.push(
        this._transloco.translate('playerAdmin.notifications.errLastName')
      );
    }

    if (fehlt(player.birthdate)) {
      msg.push(
        this._transloco.translate('playerAdmin.notifications.errBirthdate')
      );
    }

    // `!(x > 0)` statt `x <= 0`: faengt zusaetzlich null und undefined, und zwar
    // mit demselben Ergebnis wie vorher (`null <= 0` war in JS bereits true).
    if (!(player.nation_id > 0)) {
      msg.push(
        this._transloco.translate('playerAdmin.notifications.errNationality')
      );
    }

    return msg;
  }

  public submit(player: Player) {
    const isNewPlayer = player.id === 0;

    this._playerService
      .adminCreateOrUpdatePlayer({ ...player, club_id: this.club_id })
      .subscribe({
        next: () => {
          const message = [
            isNewPlayer
              ? 'Spieler erfolgreich hinzugefügt.'
              : 'Spieler erfolgreich geändert.',
          ].join('');
          this._notificationService.success(message, {
            autoClose: true,
            keepAfterRouteChange: true,
          });
          // Vereins-/Teammanager (ohne Admin/SBK-Zugriff) kommen über ihre
          // eigene Spielerliste hierher und dürfen die vereinsbezogene
          // Adminliste nicht betreten, daher zurück nach spieler-verein.
          if (this.permissions['menu_item_player_admin']) {
            this._router.navigate([
              '/',
              'verwaltung',
              'vereine',
              this.club_id,
              'spieler',
            ]);
          } else {
            this._router.navigate(['/', 'verwaltung', 'spieler-verein']);
          }
        },
        // Fehlermeldungen zeigt der globale ErrorInterceptor (#84).
      });
  }

  public addAdditionalClub(
    player: Player | undefined,
    clubId: number | string | null | undefined
  ) {
    this._playerService
      .adminAddAdditionalClub(player?.id || 0, String(clubId ?? '0'))
      .subscribe({
        next: () => {
          const message = 'Spieler wurde erfolgreich freigegeben.';
          this._notificationService.success(message, {
            autoClose: true,
            keepAfterRouteChange: true,
          });
          if (player?.id) {
            this.getPlayer(player.id.toString());
          }
        },
      });
  }

  public removeAdditionalClub(
    player: Player | undefined,
    clubId: string | undefined,
    valid_until: string | undefined
  ) {
    this._playerService
      .adminRemoveAdditionalClub(
        player?.id || 0,
        clubId || '0',
        valid_until || '0'
      )
      .subscribe({
        next: () => {
          const message = 'Spieler wurde erfolgreich freigegeben.';
          this._notificationService.success(message, {
            autoClose: true,
            keepAfterRouteChange: true,
          });
          if (player?.id) {
            this.getPlayer(player.id.toString());
          }
        },
      });
  }

  get isDeactivated(): boolean {
    return !!this.player?.deactivated_at;
  }

  /**
   * Darf dieses Konto dieses Profil deaktivieren?
   *
   * Maßgeblich ist `can_deactivate` aus der Antwort zum Profil, also dieselbe
   * Quelle wie die Prüfung beim Schreiben. Das Rollen-Flag `player_deactivate`
   * gilt global und kann die Freigabe an Teammanager*innen nicht abbilden: Die
   * hängt am einzelnen Verein, und wer für Mannschaften zweier Vereine
   * zuständig ist, darf im einen und im anderen nicht.
   *
   * Fehlt das Feld, ist die API älter als die Freigabe (Frontend-Deploy vor
   * API-Deploy). Dann gilt weiter das Rollen-Flag, also das Verhalten von
   * vorher.
   */
  private get mayDeactivate(): boolean {
    return this.player?.can_deactivate ?? this.can('player_deactivate');
  }

  get canDeactivate(): boolean {
    return !this.isDeactivated && this.editMode && this.mayDeactivate;
  }

  get canReactivate(): boolean {
    return this.isDeactivated && this.editMode && this.mayDeactivate;
  }

  public cancelDeactivate(): void {
    this.confirmDeactivate = false;
    this.deactivateReason = '';
    this.deactivateReasonOther = '';
  }

  public deactivatePlayer(): void {
    if (!this.player) return;
    const reason =
      this.deactivateReason === 'Sonstiges'
        ? `Sonstiges: ${this.deactivateReasonOther}`
        : this.deactivateReason;
    this._playerService
      .deactivatePlayer(this.player.id, reason)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.player = updated;
          this.cancelDeactivate();
          this._notificationService.success('Spieler wurde deaktiviert.', {
            autoClose: true,
            keepAfterRouteChange: false,
          });
          this._cdr.markForCheck();
        },
        error: () => {
          this.cancelDeactivate();
          this._cdr.markForCheck();
        },
      });
  }

  public reactivatePlayer(): void {
    if (!this.player) return;
    this._playerService
      .reactivatePlayer(this.player.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.player = updated;
          this._notificationService.success('Spieler wurde reaktiviert.', {
            autoClose: true,
            keepAfterRouteChange: false,
          });
          this._cdr.markForCheck();
        },
        error: () => {
          this._cdr.markForCheck();
        },
      });
  }

  get isPublicLastNameHidden(): boolean {
    return !!this.player?.public_last_name_hidden_at;
  }

  /**
   * Darf dieses Konto den Nachnamen aus der oeffentlichen Anzeige nehmen?
   *
   * Maßgeblich ist `can_hide_public_last_name` aus der Antwort zum Profil, also
   * dieselbe Quelle wie die Prüfung beim Schreiben. Anders als bei der
   * Deaktivierung gibt es dazu kein Rollen-Flag im Browser, auf das
   * zurückzufallen wäre: Fehlt das Feld, ist die API älter als die Funktion
   * und die Maske bietet sie nicht an.
   */
  private get mayHidePublicLastName(): boolean {
    return this.player?.can_hide_public_last_name === true;
  }

  get canHidePublicLastName(): boolean {
    return (
      !this.isPublicLastNameHidden &&
      this.editMode &&
      this.mayHidePublicLastName
    );
  }

  get canShowPublicLastName(): boolean {
    return (
      this.isPublicLastNameHidden && this.editMode && this.mayHidePublicLastName
    );
  }

  public cancelHidePublicLastName(): void {
    this.confirmHidePublicLastName = false;
    this.hidePublicLastNameReason = '';
  }

  public cancelShowPublicLastName(): void {
    this.confirmShowPublicLastName = false;
  }

  public hidePublicLastName(): void {
    if (!this.player) return;
    this._playerService
      .hidePublicLastName(this.player.id, this.hidePublicLastNameReason.trim())
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.player = updated;
          this.cancelHidePublicLastName();
          this._notificationService.success(
            this._transloco.translate(
              'playerAdmin.edit.publicLastNameHiddenDone'
            ),
            { autoClose: true, keepAfterRouteChange: false }
          );
          this._cdr.markForCheck();
        },
        // Ohne eigenen Zweig: Den Text zeigt der ErrorInterceptor, eine zweite
        // Meldung stapelte sich darüber. Die Rückfrage bleibt dabei offen und
        // der getippte Vermerk stehen, weil der Interceptor diese beiden
        // Aktionen ausdrücklich von seiner Umleitung auf die Startseite
        // ausnimmt (`publicLastNameDecision`). Ohne diese Ausnahme wäre die ganze
        // Maske nach einer Absage weg.
        error: () => {
          this._cdr.markForCheck();
        },
      });
  }

  public showPublicLastName(): void {
    if (!this.player) return;
    this._playerService
      .showPublicLastName(this.player.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.player = updated;
          this.cancelShowPublicLastName();
          this._notificationService.success(
            this._transloco.translate(
              'playerAdmin.edit.publicLastNameShownDone'
            ),
            { autoClose: true, keepAfterRouteChange: false }
          );
          this._cdr.markForCheck();
        },
        error: () => {
          this._cdr.markForCheck();
        },
      });
  }

  public saveEmail(): void {
    // Ohne Adresse ist der Knopf abgeblendet, das ist der stille Normalfall.
    if (!this.player?.email) return;
    // Ohne id gibt es nichts zu speichern (Neuanlage). Die Maske bietet den
    // Knopf dort nicht an (canSaveEmailOnly), ein Aufruf trotzdem wäre ein
    // Fehler und darf nicht als Erfolg aussehen.
    if (!this.player.id) {
      this._notificationService.error(
        'Die E-Mail-Adresse lässt sich erst nach dem Anlegen speichern.',
        { autoClose: true, keepAfterRouteChange: false }
      );
      return;
    }
    this._playerService
      .updatePlayerEmail(this.player.id, this.player.email ?? null)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          this._notificationService.success('E-Mail gespeichert.', {
            autoClose: true,
            keepAfterRouteChange: false,
          });
        },
      });
  }

  // --- Lizenz löschen -------------------------------------------------------

  // Ob überhaupt gelöscht werden darf, entscheidet die API und liefert es je
  // Lizenz als `delete_allowed` mit (License.deletable?). Hier steht nur, ob
  // dieses Konto die Fähigkeit hat.
  public canDeleteLicense(license: PlayerLicense): boolean {
    return this.can('player_delete_license') && license.delete_allowed === true;
  }

  public openLicenseDelete(license: PlayerLicense): void {
    this.deleteLicenseId = license.id;
    this.licenseDeleteReason = '';
  }

  public cancelLicenseDelete(): void {
    this.deleteLicenseId = null;
    this.licenseDeleteReason = '';
  }

  public submitLicenseDelete(license: PlayerLicense): void {
    // Getrimmt, weil die API dasselbe tut: Eine Begründung aus Leerzeichen
    // zählt dort nicht und käme als 422 zurück.
    const reason = this.licenseDeleteReason.trim();
    if (!this.player?.id || !reason) return;
    // Doppelklick-Riegel: `[disabled]` hängt nur am Freitext, zwei schnelle
    // Klicks schickten also zwei Anfragen. Die zweite trifft eine bereits
    // gelöschte Lizenz und liefert eine Absage direkt hinter der
    // Erfolgsmeldung. Vorbild: revokingLicenseId in der Lizenzübersicht.
    if (this.deletingLicenseId) return;
    this.deletingLicenseId = license.id;

    this._playerService
      .updateLicenseStatus(
        this.player.id,
        license.id,
        LICENSE_STATUS_DELETED,
        reason
      )
      .pipe(finalize(() => (this.deletingLicenseId = undefined)))
      .subscribe({
        next: () => {
          this._notificationService.success(
            this._transloco.translate('playerAdmin.edit.licenseDeleted'),
            { autoClose: true, keepAfterRouteChange: false }
          );
          this.cancelLicenseDelete();
          this.getPlayer('' + this.player?.id);
        },
      });
  }

  // --- Lizenz auf „beantragt" zurücksetzen ---------------------------------
  //
  // Der Fall: erteilt, obwohl noch etwas fehlte. Löschen wäre zu viel — der
  // Verein müsste neu und kostenpflichtig beantragen —, also geht der Antrag
  // zurück in die Entscheidungsliste der Liga.

  // Ob überhaupt zurückgesetzt werden darf, entscheidet die API und liefert es
  // je Lizenz als `reset_allowed` mit (License.resettable?, eingeschränkt auf
  // den eigenen Spielbetrieb). Hier steht nur, ob dieses Konto die Fähigkeit
  // hat.
  public canResetLicense(license: PlayerLicense): boolean {
    return this.can('player_reset_license') && license.reset_allowed === true;
  }

  public openLicenseReset(license: PlayerLicense): void {
    this.resetLicenseId = license.id;
    this.licenseResetReason = '';
  }

  public cancelLicenseReset(): void {
    this.resetLicenseId = null;
    this.licenseResetReason = '';
  }

  public submitLicenseReset(license: PlayerLicense): void {
    // Getrimmt, weil die API dasselbe tut: Eine Begründung aus Leerzeichen
    // zählt dort nicht und käme als 422 zurück.
    const reason = this.licenseResetReason.trim();
    if (!this.player?.id || !reason) return;
    // Doppelklick-Riegel wie beim Löschen: `[disabled]` hängt nur am Freitext.
    // Die zweite Anfrage träfe eine Lizenz, die schon auf „beantragt" steht,
    // und die API schreibt dafür nichts mehr — die Erfolgsmeldung erschiene
    // aber zweimal.
    if (this.resettingLicenseId) return;
    this.resettingLicenseId = license.id;

    this._playerService
      .updateLicenseStatus(
        this.player.id,
        license.id,
        LICENSE_STATUS_REQUESTED,
        reason
      )
      .pipe(finalize(() => (this.resettingLicenseId = undefined)))
      .subscribe({
        next: () => {
          this._notificationService.success(
            this._transloco.translate('playerAdmin.edit.licenseReset'),
            { autoClose: true, keepAfterRouteChange: false }
          );
          this.cancelLicenseReset();
          this.getPlayer('' + this.player?.id);
        },
        // Kein eigener error-Zweig: Der ErrorInterceptor zeigt die Meldung der
        // API schon selbst an, eine zweite stapelte sich nur darüber.
      });
  }

  // --- Saison-gruppierte Lizenzhistorie ------------------------------------

  public seasonName(seasonId: number | string | undefined): string {
    const found = this.seasons.find((s) => String(s.id) === String(seasonId));
    return found?.name ?? `${seasonId}`;
  }

  public isCurrentSeasonLicense(license: PlayerLicense): boolean {
    return (
      this.currentSeasonId != null &&
      String(license.season_id) === String(this.currentSeasonId)
    );
  }

  // Lizenzen nach Saison gruppieren: aktuelle Saison zuerst, danach absteigend;
  // Altbestand ohne season_id (Legacy-Import) ganz zuletzt.
  public licenseSeasonGroups(): LicenseSeasonGroup[] {
    const groups = new Map<string, PlayerLicense[]>();
    for (const license of this.player?.licenses ?? []) {
      const key = license.season_id == null ? '' : String(license.season_id);
      const list = groups.get(key);
      if (list) list.push(license);
      else groups.set(key, [license]);
    }

    return [...groups.entries()]
      .map(([key, licenses]) => ({
        seasonId: key || undefined,
        name: key ? this.seasonName(key) : '',
        current: !!key && key === String(this.currentSeasonId),
        licenses,
      }))
      .sort((a, b) => {
        if (a.current !== b.current) return a.current ? -1 : 1;
        if (!a.seasonId) return 1;
        if (!b.seasonId) return -1;
        return Number(b.seasonId) - Number(a.seasonId);
      });
  }

  /**
   * Typisierter Zugriff fuer die Vorlage `#licenseList`: Deren Kontextvariable
   * ist `any`, ueber diesen Umweg prueft der Compiler die Lizenzzeilen weiter.
   */
  public licensesOf(group: LicenseSeasonGroup): PlayerLicense[] {
    return group.licenses;
  }

  // --- Erst-/Zweitlizenz-Zuordnung (GF-Erwachsenenbereich) -----------------

  public isGfAdultLicense(license: PlayerLicense): boolean {
    // Die API weiß es genauer (Ligenwettbewerb GF-Erwachsene, api#891): ohne
    // Ü-Ligen, Pokal, DM und Trophy, und mit den Werten aus der Vorrunde.
    if (license.gf) return license.gf.gf_league_competition;
    const league = license.league;
    if (!league || league.field_size !== 'GF') return false;
    // Jugendligen (U19/U17/…) kennen keine Erst-/Zweitlizenz.
    return !/^U\d/.test(league.age_group ?? '');
  }

  // Aus dem jüngsten History-Eintrag, nicht aus dem letzten Array-Element
  // (#480): Nach einem Spieler-Merge ist die History unsortiert, und die
  // Maske hielt dann eine gelöschte Lizenz für aktiv, worauf setGfRole
  // Partnerlizenzen gegen sie buchte.
  public isActiveLicense(license: PlayerLicense): boolean {
    return isActiveLicenseHistory(license.history);
  }

  // Der Verlauf in zeitlicher Reihenfolge; das Array selbst ist es nicht
  // zwingend, siehe isActiveLicense.
  public licenseHistory(license: PlayerLicense): PlayerLicenseHistory[] {
    return chronologicalLicenseHistory(license.history);
  }

  // Rolle des Antrags: zuerst die Kennzeichen der Lizenz, die die API je
  // Lizenz richtig zuordnet (Staging-Fund 26), sonst die des Antrags.
  public gfRequestedRole(license: PlayerLicense): GfRole | null {
    return (
      license.gf?.gf_requested_role ??
      license.gf?.gf_request?.requested_role ??
      null
    );
  }

  // Kosten im Verlauf (Staging-Fund 22): Eine Ablehnung ist kostenpflichtig,
  // außer sie war kostenfrei; ein Rückzug (nach der Karenzzeit) ebenso.
  // In einer kostenfreien Liga (`licenses_free`) ist nichts kostenpflichtig.
  public historyCostKey(
    hist: PlayerLicenseHistory,
    license?: PlayerLicense
  ): string | null {
    const status = Number(hist.license_status_id);
    if (status === 3 && hist.free_rejection)
      return 'playerAdmin.edit.historyFree';
    if (license?.licenses_free) return null;
    if (status === 3 || status === 8) return 'playerAdmin.edit.historyCharged';
    return null;
  }

  // „Tausch per Antrag“ nur bei einem Tausch (Review zu Fund 24); andere
  // Ereignisse zeigen weiter ihren Spielbetrieb.
  public gfEventViaRequest(event: GfPairEvent): boolean {
    return !!event.via_request && event.kind === 'swap';
  }

  // Weitere aktive Lizenzen im selben GF-Erwachsenen-Wettbewerb
  // (gleiche Saison, gleiches female-Flag der Liga).
  public gfPartnerLicenses(license: PlayerLicense): PlayerLicense[] {
    return (this.player?.licenses ?? []).filter(
      (l) =>
        l.id !== license.id &&
        String(l.season_id) === String(license.season_id) &&
        this.isActiveLicense(l) &&
        this.isGfAdultLicense(l) &&
        l.league?.female === license.league?.female
    );
  }

  public gfRoleEditable(license: PlayerLicense): boolean {
    if (!this.can('player_set_gf_role')) return false;
    if (this.isLicenseCopy(license)) return false;
    // Zuständig ist der Verband der Liga, an der DIESE Lizenz hängt, und das
    // Profil zeigt alle Lizenzen der Person – auch die aus fremden
    // Spielbetrieben. `player_set_gf_role` allein reicht als Prüfung nicht: Der
    // permissions-Hash ist eine flache Ja/Nein-Liste ohne Spielbetriebe, der
    // Schlüssel heißt dort nur „ist Admin oder SBK". Die Knöpfe standen deshalb
    // an jeder GF-Erwachsenenlizenz, und auf einer fremden wies die API mit 403
    // ab – samt Umleitung auf die Startseite, siehe setGfRole().
    //
    // Nur ein ausdrückliches `false` sperrt. Fehlt das Feld, ist die API älter
    // als api#555 und liefert es überhaupt nicht; dann bleibt es beim alten
    // Verhalten, statt die Zuordnung im ganzen Bestand zu verstecken.
    if (license.gf_role_editable === false) return false;
    if (!this.isGfAdultLicense(license) || !this.isActiveLicense(license))
      return false;
    return !!license.gf_role || this.gfPartnerLicenses(license).length > 0;
  }

  // Bereits erfolgte Täusche in diesem Wettbewerb: jeder Tausch schreibt genau
  // einen 'swap'-Eintrag auf die gewechselte Lizenz (Partner erhält 'auto'),
  // die Summe über die Wettbewerbs-Lizenzen zählt also die Tausch-Vorgänge.
  public gfSwapCount(license: PlayerLicense): number {
    // Seit api#891 zählt die API über die Kombination der Saison.
    if (license.gf?.gf_swap_count != null) return license.gf.gf_swap_count;
    return [license, ...this.gfPartnerLicenses(license)].reduce(
      (sum, l) =>
        sum +
        (l.gf_role_history ?? []).filter((h) => h.source === 'swap').length,
      0
    );
  }

  // In einer Kombination: Darf dieses Konto tauschen (Zuständigkeit, Frist,
  // Zahl der Tausche)? Ohne Kombination ist es eine Erstzuordnung.
  public gfSwapBlocked(license: PlayerLicense): boolean {
    const gf = license.gf;
    if (!gf?.gf_pair_id) return false;
    return gf.gf_may_swap === false || this.gfSwapFormMissing(license);
  }

  // Eingangsdatum des Tauschformulars (api#1062 Teil B): Die Tauschfrist wird
  // daran gemessen, nicht am Tag der Buchung. Pflicht für die SBK beim Tausch.
  // Vorbelegt mit heute (deutsche Zeit); nur ändern, wenn das Formular früher
  // eingegangen ist.
  public gfSwapFormDate = todayInBerlin();

  public gfSwapFormNeeded(license: PlayerLicense): boolean {
    return !!license.gf?.gf_pair_id && !!license.gf?.gf_swap_form_required;
  }

  public gfSwapFormMissing(license: PlayerLicense): boolean {
    return this.gfSwapFormNeeded(license) && !this.gfSwapFormDate;
  }

  // Zuordnung lösen und neu vergeben nur als Admin (api#891 Abschnitt 3).
  public gfRoleReleasable(license: PlayerLicense): boolean {
    return !!license.gf_role && this.can('admin');
  }

  // Lizenz einer reinen Pokal-Mannschaft im GF-Erwachsenenbereich (FD-Pokal):
  // keine gespeicherte Rolle, im Pokal aber die maßgebliche Lizenz (§ 4.2,
  // api#891/#892). Großfeld-Pokale gibt es nur beim FD.
  public isGfCupLicense(license: PlayerLicense): boolean {
    const league = license.league;
    return (
      !!league &&
      league.league_modus === 'cup' &&
      league.field_size === 'GF' &&
      ['Herren', 'Damen'].includes(league.age_group ?? '') &&
      this.isActiveLicense(license)
    );
  }

  // Kopie in einer Fortführung (api#891 Abschnitt 7).
  public isLicenseCopy(license: PlayerLicense): boolean {
    return !!license.copied_from_license_id;
  }

  public licenseCopySource(license: PlayerLicense): PlayerLicense | undefined {
    const sourceId = license.copied_from_license_id;
    if (!sourceId) return undefined;
    return (this.player?.licenses ?? []).find((l) => l.id === sourceId);
  }

  // Abzeichen: Eine Kopie trägt die Rolle ihrer Quelle.
  public displayGfRole(license: PlayerLicense): GfRole | null | undefined {
    if (this.isLicenseCopy(license))
      return this.licenseCopySource(license)?.gf_role;
    return license.gf_role;
  }

  public setGfRole(license: PlayerLicense, role: GfRole | null): void {
    if (!this.player?.id) return;
    this._playerService
      .setGfLicenseRole(
        this.player.id,
        license.id,
        role,
        license.gf?.gf_pair_id ? this.gfSwapFormDate || null : null
      )
      .subscribe({
        next: (res) => {
          // Kontingent § 6.6 als Warnung (api#891 Abschnitt 10).
          this._notificationService.saveWarnings(res?.warnings);
          this._notificationService.success(
            'Erst-/Zweitlizenz-Zuordnung aktualisiert.',
            { autoClose: true, keepAfterRouteChange: false }
          );
          this.getPlayer('' + this.player?.id);
        },
      });
  }

  // --- Korrektur (api#1061) ---------------------------------------------------

  public gfCorrectionLicenseId: string | null = null;
  public gfCorrectionReason = '';
  // Kein Doppelklick: Je Saison ist nur eine Korrektur möglich.
  public gfCorrectionBusy = false;
  public gfReclassifyEntryId: string | null = null;
  public gfReclassifyReason = '';

  // Die Korrektur stellt die Lizenz auf die jeweils andere Rolle.
  public gfCorrectionTarget(license: PlayerLicense): GfRole {
    const current = license.gf?.gf_pair_role ?? license.gf_role;
    return current === 'erstlizenz' ? 'zweitlizenz' : 'erstlizenz';
  }

  // Verlauf nur einmal je Wettbewerb zeigen: an der Erstlizenz, nach dem
  // Auflösen (keine Rolle mehr) an der ersten Lizenz mit demselben Verlauf
  // (Review 23.12.2026).
  public showGfEvents(license: PlayerLicense): boolean {
    const first = license.gf?.gf_events?.[0]?.entry_id;
    if (!first) return false;
    if (license.gf?.gf_pair_role === 'erstlizenz') return true;
    const same = (this.player?.licenses ?? []).filter(
      (l) => l.gf?.gf_events?.[0]?.entry_id === first
    );
    if (same.some((l) => l.gf?.gf_pair_role === 'erstlizenz')) return false;
    return same[0]?.id === license.id;
  }

  // Grund eines Ereignisses lesbar, wenn er ein fester Schlüssel ist
  // (season_end, unmerge, reclassified …), sonst der Freitext.
  public gfEventReason(event: GfPairEvent): string {
    const reason = event.reason ?? '';
    const key = `playerAdmin.edit.gfEventReason.${event.kind}.${reason}`;
    const text = this._transloco.translate(key);
    return text && text !== key ? text : reason;
  }

  public openGfCorrection(license: PlayerLicense): void {
    this.gfCorrectionLicenseId = license.id;
    this.gfCorrectionReason = '';
  }

  public cancelGfCorrection(): void {
    this.gfCorrectionLicenseId = null;
    this.gfCorrectionReason = '';
  }

  public submitGfCorrection(license: PlayerLicense): void {
    const reason = this.gfCorrectionReason.trim();
    if (!this.player?.id || !reason || this.gfCorrectionBusy) return;
    this.gfCorrectionBusy = true;
    this._playerService
      .correctGfLicenseRole(
        this.player.id,
        license.id,
        this.gfCorrectionTarget(license),
        reason
      )
      .subscribe({
        next: () => {
          this.gfCorrectionBusy = false;
          this.cancelGfCorrection();
          this._notificationService.success(
            'Erst-/Zweitlizenz-Zuordnung korrigiert.',
            { autoClose: true, keepAfterRouteChange: false }
          );
          this.getPlayer('' + this.player?.id);
        },
        // Die Absage meldet der ErrorInterceptor.
        error: () => {
          this.gfCorrectionBusy = false;
          this._cdr.markForCheck();
        },
      });
  }

  public canReclassifyGfEvent(event: GfPairEvent): boolean {
    return this.can('admin') && event.kind === 'swap' && !event.reclassified_as;
  }

  public openGfReclassify(event: GfPairEvent): void {
    this.gfReclassifyEntryId = event.entry_id;
    this.gfReclassifyReason = '';
  }

  public cancelGfReclassify(): void {
    this.gfReclassifyEntryId = null;
    this.gfReclassifyReason = '';
  }

  public submitGfReclassify(event: GfPairEvent): void {
    const reason = this.gfReclassifyReason.trim();
    if (!this.player?.id || !reason) return;
    this._playerService
      .reclassifyGfEvent(this.player.id, event.entry_id, reason)
      .subscribe({
        next: () => {
          this.cancelGfReclassify();
          this._notificationService.success(
            'Tausch als Korrektur gekennzeichnet.',
            { autoClose: true, keepAfterRouteChange: false }
          );
          this.getPlayer('' + this.player?.id);
        },
      });
  }

  public onChangeRequestTypeChange(): void {
    this.changeRequestValue = '';
    this.mergeSecondaryId = null;
    if (this.changeRequestType === 'merge') this.loadMergeClubPlayers();
  }

  public get selectedMergePlayer(): Player | undefined {
    return this.mergeClubPlayers.find((p) => p.id === this.mergeSecondaryId);
  }

  private _formatBirthdate(birthdate: string | null | undefined): string {
    if (!birthdate) return '';
    const [year, month, day] = birthdate.split('-');
    return day ? `${day}.${month}.${year}` : birthdate;
  }

  private loadMergeClubPlayers(): void {
    if (!this.club_id) return;

    this.mergeLoadingPlayers = true;
    this._playerService
      .vmGetPlayers(+this.club_id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (players) => {
          this.mergeClubPlayers = players.filter(
            (p) => p.id !== this.player?.id && !p.deactivated_at
          );
          this.mergePlayerOptions = this.mergeClubPlayers.map((p) => ({
            id: p.id,
            label: `${p.last_name}, ${p.first_name} (${this._formatBirthdate(
              p.birthdate
            )})`,
          }));
          this.mergeLoadingPlayers = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.mergeLoadingPlayers = false;
          this._cdr.markForCheck();
        },
      });
  }

  public submitChangeRequest(player: Player): void {
    if (this.changeRequestSubmitting) return;
    if (!this.changeRequestType || !this.club_id || !player.id) return;
    if (this.changeRequestType === 'merge' && !this.mergeSecondaryId) return;

    const value = ['names_swapped', 'merge'].includes(this.changeRequestType)
      ? undefined
      : this.changeRequestValue;
    const secondaryId =
      this.changeRequestType === 'merge' && this.mergeSecondaryId
        ? this.mergeSecondaryId
        : undefined;

    this.changeRequestSubmitting = true;
    this._changeRequestService
      .create(
        player.id,
        +this.club_id,
        this.changeRequestType,
        value,
        secondaryId
      )
      .subscribe({
        next: () => {
          this.changeRequestSubmitting = false;
          this.changeRequestSent = true;
          this.changeRequestType = '';
          this.changeRequestValue = '';
          this.mergeSecondaryId = null;
          this._cdr.markForCheck();
        },
        error: () => {
          this.changeRequestSubmitting = false;
          // Die Fehlermeldung (inkl. errors[]-Detail) zeigt der globale
          // ErrorInterceptor — hier kein eigener Toast, sonst doppelt (#84).
          this._cdr.markForCheck();
        },
      });
  }

  // --- Spielersperren (Issue #508) ---------------------------------------

  public today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  public get activeSuspensions(): PlayerSuspension[] {
    return this.suspensions.filter((s) => s.active);
  }

  public get hasApplicationBlock(): boolean {
    return this.activeSuspensions.some((s) => s.kind === 'application_block');
  }

  /**
   * Liegt auf dieser Lizenz eine aktive Sperre?
   *
   * REINE ANZEIGE. Maßgeblich entscheidet die API je Liga (Player#suspend! und
   * League#build_license_items); hier wird dieselbe Regel nur nachgezeichnet,
   * um das Abzeichen zu setzen und den Sperr-Knopf wegzulassen. Vor api#604
   * verglich diese Stelle allein die team_id und übersah damit jede Sperre, die
   * einen ganzen Wettbewerb erfasst.
   */
  public licenseSuspension(license: PlayerLicense): PlayerSuspension | null {
    const league = license.league;

    return (
      this.activeSuspensions.find((s) => {
        if (s.scope_kind === 'all') return true;
        if (s.scope_kind === 'team') return s.team_id === license.team_id;
        if (!league) return false;
        if (s.scope_kind === 'league') return s.league_id === league.id;

        // Wettbewerb: Altersklasse, Feldgröße und Gruppe. Ein leerer Wert auf
        // einer der beiden Seiten gilt wie serverseitig als Treffer.
        const sameSeason =
          !s.season_id || String(s.season_id) === String(league.season_id);
        const sameAge =
          !s.age_group || !league.age_group || s.age_group === league.age_group;
        const sameField =
          !s.field_size ||
          !league.field_size ||
          s.field_size === league.field_size;
        // `competition_group` liefert erst api#608 im Liga-Hash. Fehlt es (noch
        // nicht ausgerolltes Backend), NICHT auf „trifft zu" zurückfallen:
        // Sonst trüge jede Lizenz derselben Altersklasse das Sperr-Abzeichen,
        // also falsch statt bloß unvollständig.
        const group = league.competition_group;
        const sameGroup = !!group && s.competition_groups.includes(group);

        // Die Spielbetriebs-Grenze gehört dazu (PlayerSuspension#
        // competition_covers?). Ohne sie behauptete das Profil eine Sperre, die
        // es nicht gibt: Eine Sperre der SBK Ost trüge sich auch an einer
        // Bundesliga-Lizenz desselben Spielers ein, während die Lizenzliste der
        // Bundesliga sie korrekt als erteilt zeigt. Zwei Ansichten, zwei
        // Antworten.
        //
        // Anders als bei Altersklasse und Feldgröße gilt hier NICHT „leer ist
        // ein Treffer": Leer an der SPERRE heißt „alle Spielbetriebe" (das darf
        // nur die Bundesadministration setzen), leer an der LIGA ist ein
        // Datenfehler und darf keine fremde Sperre einfangen.
        const sameOperation =
          s.game_operation_id == null ||
          String(s.game_operation_id) === String(league.game_operation_id);

        return sameSeason && sameAge && sameField && sameGroup && sameOperation;
      }) ?? null
    );
  }

  public isLicenseSuspended(license: PlayerLicense): boolean {
    return this.licenseSuspension(license) !== null;
  }

  public openLicenseSuspend(license: PlayerLicense): void {
    this.resetSuspendForm();
    // Von der Lizenz aus ist die engste Stufe die richtige Vorbelegung: Eine
    // zu weit gefasste Sperre blockiert mehr, als der Anlass hergibt.
    this.licenseSuspendScope = 'team';
    this.licenseSuspendGroups = this.defaultSuspendGroups(license);
    this.suspendLicenseId = license.id;
  }

  /**
   * Vorbelegung der Wettbewerbsgruppen zu einer Lizenz.
   *
   * Ligaspielbetrieb und DM/Endrunde sind die Vorgabe, weil beide
   * Fortführungen desselben Wettbewerbs sind. Kommt die Sperre aber aus einer
   * POKAL-Liga, ist genau die nicht dabei: Die Sperre erfasste dann nicht
   * einmal die Liga, aus der sie stammt — sie würde angelegt, zählte Spiele ab
   * und wirkte nirgends. Die API lehnt das seit api#627 ab; hier steht die
   * Vorbelegung, damit man gar nicht erst hineinläuft.
   *
   * Der Pokal ersetzt die Vorgabe und ergänzt sie nicht: Eine Matchstrafe im
   * Pokalspiel sperrt den Pokal, nicht zusätzlich den Ligaspielbetrieb.
   */
  private defaultSuspendGroups(
    license: PlayerLicense | null
  ): Record<CompetitionGroup, boolean> {
    if (license?.league?.competition_group === 'pokal') {
      return { liga: false, meisterschaft: false, pokal: true };
    }

    return { liga: true, meisterschaft: true, pokal: false };
  }

  /**
   * Dasselbe Formular aus dem Abschnitt „Sperren" heraus.
   *
   * Vorbelegt ist hier „alle Wettbewerbe": Das ist der Geltungsbereich, für
   * den es diesen Weg gibt, und der einzige, der ohne Lizenz auskommt. Wer
   * eine Mannschaft oder einen Wettbewerb sperren will, wählt darunter die
   * Lizenz -- oder nimmt gleich den Knopf an der Lizenz.
   */
  public openSuspendForm(): void {
    this.resetSuspendForm();
    this.licenseSuspendScope = 'all';
    this.showSuspendForm = true;
  }

  public cancelLicenseSuspend(): void {
    this.suspendLicenseId = null;
    this.licenseSuspendUntil = '';
    this.licenseSuspendReason = '';
    this.licenseSuspendGames = null;
  }

  /** Schließt das Formular, egal über welchen Weg es offen ist. */
  public cancelSuspendForm(): void {
    this.cancelLicenseSuspend();
    this.showSuspendForm = false;
    this.suspendPickedLicenseId = null;
  }

  // Beide Wege zeigen dieselbe Maske. Sie darf nur einmal offen sein, sonst
  // stünden zwei Formulare auf denselben Feldern und das zweite überschriebe
  // stillschweigend die Eingaben im ersten.
  private resetSuspendForm(): void {
    this.suspendLicenseId = null;
    this.showSuspendForm = false;
    this.suspendPickedLicenseId = null;
    this.licenseSuspendUntil = '';
    this.licenseSuspendReason = '';
    this.licenseSuspendMode = 'date';
    this.licenseSuspendGames = null;
    this.licenseSuspendGroups = this.defaultSuspendGroups(null);
  }

  /**
   * Lizenzen, auf die sich eine Sperre stützen kann: laufende Saison und noch
   * nicht gesperrt. Eine ältere Saison taugt nicht als Vorlage -- der
   * Geltungsbereich einer Wettbewerbssperre trägt die Saison der Liga.
   */
  public get suspendableLicenses(): PlayerLicense[] {
    return (this.player?.licenses ?? []).filter(
      (l) => this.isCurrentSeasonLicense(l) && !this.isLicenseSuspended(l)
    );
  }

  /**
   * Gibt es überhaupt eine Lizenz der laufenden Saison?
   *
   * Trennt die beiden Lagen, in denen die Auswahl leer bleibt: kein
   * Lizenzantrag der Saison, oder alle vorhandenen schon von einer Sperre
   * erfasst. Der frühere Sammeltext behauptete das Erste auch im Zweiten --
   * und die Lizenz stand mit ihrem Abzeichen sichtbar weiter oben.
   */
  public get hasCurrentSeasonLicense(): boolean {
    return (this.player?.licenses ?? []).some((l) =>
      this.isCurrentSeasonLicense(l)
    );
  }

  /** Die im Abschnittsformular gewählte Lizenz -- oder keine. */
  public get suspendFormLicense(): PlayerLicense | null {
    if (!this.suspendPickedLicenseId) return null;

    return (
      this.suspendableLicenses.find(
        (l) => l.id === this.suspendPickedLicenseId
      ) ?? null
    );
  }

  /**
   * Ohne Lizenz ist „alle Wettbewerbe" der einzige mögliche Geltungsbereich,
   * und die Auswahl der engeren ist gesperrt. Wird die Lizenz wieder
   * abgewählt, muss der Geltungsbereich mitgehen -- sonst bliebe eine
   * Auswahl stehen, die das Formular selbst nicht mehr anbietet, und der
   * Knopf wäre ohne sichtbaren Grund aus.
   */
  public onSuspendLicensePicked(): void {
    if (!this.suspendPickedLicenseId && this.licenseSuspendScope !== 'all') {
      this.licenseSuspendScope = 'all';
    }
    // Die gewählte Lizenz bestimmt, welcher Wettbewerb überhaupt gemeint sein
    // kann -- siehe defaultSuspendGroups.
    this.licenseSuspendGroups = this.defaultSuspendGroups(
      this.suspendFormLicense
    );
  }

  public toggleSuspendGroup(group: CompetitionGroup): void {
    this.licenseSuspendGroups[group] = !this.licenseSuspendGroups[group];
  }

  public get selectedSuspendGroups(): CompetitionGroup[] {
    return (['liga', 'meisterschaft', 'pokal'] as CompetitionGroup[]).filter(
      (g) => this.licenseSuspendGroups[g]
    );
  }

  /**
   * Der Geltungsbereich im Klartext.
   *
   * Ohne diesen Satz ist die Auswahl nicht bedienbar: „Wettbewerb" allein sagt
   * nicht, dass damit auch die Playoffs erfasst sind und der Pokal nicht.
   */
  public suspendScopeSummary(license: PlayerLicense | null): string {
    const league = license?.league;

    if (this.licenseSuspendScope === 'team') {
      return this._transloco.translate('playerAdmin.edit.scopeSummaryTeam', {
        team: license?.team?.name ?? '',
      });
    }
    if (this.licenseSuspendScope === 'league') {
      return this._transloco.translate('playerAdmin.edit.scopeSummaryLeague', {
        league: league?.name ?? '',
      });
    }
    if (this.licenseSuspendScope === 'all') {
      return this._transloco.translate('playerAdmin.edit.scopeSummaryAll');
    }

    const groups = this.selectedSuspendGroups
      .map((g) => this._transloco.translate('playerAdmin.edit.group_' + g))
      .join(', ');
    // Der Spielbetrieb gehört in den Satz: Bundesliga und Regionalliga sind
    // beide „Herren Großfeld, Ligaspielbetrieb", und die Sperre endet an der
    // Grenze des Spielbetriebs, aus dem sie stammt (Weisungsbefugnis der
    // Spielkommission).
    return this._transloco.translate(
      'playerAdmin.edit.scopeSummaryCompetition',
      {
        ageGroup: league?.age_group ?? '?',
        fieldSize: league?.field_size ?? '?',
        groups: groups || '–',
        gameOperation: league?.game_operation_name ?? '?',
      }
    );
  }

  /** Fehlt etwas, das die API ablehnen würde? */
  public licenseSuspendBlocked(license: PlayerLicense | null): boolean {
    if (this.licenseSuspendMode === 'date' && !this.licenseSuspendUntil) {
      return true;
    }
    if (
      this.licenseSuspendMode === 'games' &&
      !(this.licenseSuspendGames && this.licenseSuspendGames > 0)
    ) {
      return true;
    }
    // Ohne Lizenz gibt es keine Mannschaft und keine Liga, auf die sich ein
    // engerer Geltungsbereich stützen könnte. Die API lehnt das ab; der Knopf
    // bleibt deshalb schon hier aus.
    if (this.licenseSuspendScope !== 'all' && !license) return true;

    if (this.licenseSuspendScope === 'competition') {
      // Alles abgewählt lehnt die API ab, statt still die Vorbelegung zu
      // nehmen. Der Knopf bleibt deshalb schon hier aus.
      if (!this.selectedSuspendGroups.length) return true;
      if (!license?.league) return true;
    }
    if (this.licenseSuspendScope === 'league' && !license?.league) return true;

    return false;
  }

  public submitLicenseSuspend(license: PlayerLicense | null): void {
    if (!this.player?.id || this.licenseSuspendBlocked(license)) return;

    const scope = this.licenseSuspendScope;
    this._playerService
      .createSuspension(this.player.id, {
        team_id: license?.team_id ?? null,
        scope_kind: scope,
        league_id: license?.league?.id ?? null,
        competition_groups:
          scope === 'competition' ? this.selectedSuspendGroups : undefined,
        valid_until:
          this.licenseSuspendMode === 'date' ? this.licenseSuspendUntil : null,
        games_total:
          this.licenseSuspendMode === 'games' ? this.licenseSuspendGames : null,
        reason: this.licenseSuspendReason || null,
      })
      .subscribe({
        next: () => {
          this._notificationService.success(
            scope === 'all'
              ? 'Sperre wurde eingerichtet. Alle aktiven Lizenzen wurden gesperrt, neue Lizenzanträge sind nicht möglich.'
              : 'Sperre wurde eingerichtet.',
            { autoClose: true, keepAfterRouteChange: false }
          );
          this.cancelSuspendForm();
          this.getPlayer('' + this.player?.id);
        },
        error: (err) => {
          // 422 zeigt der globale ErrorInterceptor nicht an – die Absage der
          // API (fehlende Dauer, leere Wettbewerbsauswahl, kein Recht) bliebe
          // sonst unsichtbar.
          this._notificationService.error(
            err?.error?.message ?? 'Die Sperre konnte nicht angelegt werden.',
            { autoClose: false, keepAfterRouteChange: false }
          );
        },
      });
  }

  public liftSuspension(suspension: PlayerSuspension): void {
    if (!this.player?.id) return;

    this._playerService
      .liftSuspension(this.player.id, suspension.id)
      .subscribe({
        next: () => {
          this._notificationService.success('Sperre wurde aufgehoben.', {
            autoClose: true,
            keepAfterRouteChange: false,
          });
          this.getPlayer('' + this.player?.id);
        },
        error: (err) => {
          // fe#708: Wie beim Anlegen zeigt der ErrorInterceptor 403 und 422
          // für die Sperren-Routen nicht an, die Maske tut es selbst. Sonst
          // bliebe die Sperre einfach stehen, ohne Grund (etwa ein SBK, der
          // eine Sperre außerhalb seines Bereichs aufheben will).
          this._notificationService.error(
            err?.error?.message ?? 'Die Sperre konnte nicht aufgehoben werden.',
            { autoClose: false, keepAfterRouteChange: false }
          );
        },
      });
  }
}
