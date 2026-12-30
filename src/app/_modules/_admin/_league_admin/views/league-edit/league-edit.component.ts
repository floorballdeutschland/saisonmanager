import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
  ChangeDetectionStrategy,
  ElementRef,
  ViewChild,
} from '@angular/core';
import {
  AssociationService,
  DocumentTypeService,
  LeagueService,
  NotificationService,
  SessionService,
} from '@floorball/core';
import {
  CONTINUATION_TYPES,
  CONTINUATION_TYPES_WITH_SOURCES,
  DocumentType,
  GameOperation,
  GameOperationWithLeagues,
  League,
  LeagueGroup,
  LeagueQualification,
  LeagueQualificationType,
} from '@floorball/types';
import {
  IMAGE_UPLOAD_ACCEPT,
  isAllowedImageType,
} from 'src/app/_helpers/_utils/image-upload';
import {
  map,
  Observable,
  of,
  share,
  Subject,
  take,
  takeUntil,
  tap,
} from 'rxjs';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';

// Ligaklassen, die der bundesweiten Zustaendigkeit vorbehalten sind. Gleiche
// Liste wie BUNDESLIGA_CLASSES in leagues_controller.rb.
const BUNDESLIGA_CLASSES = ['1fbl', '2fbl'];

// Reiter der Ansicht, in denen Pflichtfelder stehen (siehe tabInvalid).
type LeagueEditTab = 'liga' | 'regeln';

import { shortLabelInGroup } from 'src/app/_helpers/_utils/league-navigation-tree';
@Component({
  templateUrl: './league-edit.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class LeagueEditComponent implements OnInit, OnDestroy {
  associations$: Observable<GameOperation[]>;

  leagueId?: number;
  league$?: Observable<League>;
  editMode = true;

  loading$?: Observable<boolean>;
  permittedGameOperations: GameOperationWithLeagues[] = [];
  allLeagues: League[] = [];
  // Auswahlliste der Referenzligen: alphabetisch und ohne die Liga, die gerade
  // bearbeitet wird (die konnte man vorher zwar sehen, aber nicht wählen).
  otherLeagues: League[] = [];
  private _currentLeagueId: number | null = null;
  // Die gespeicherte Ligaklasse, nicht die im Formular. Die API prueft die
  // gespeicherte Spalte; wer im Formular die Klasse umstellt, ohne zu speichern,
  // bekaeme sonst Hochladen angeboten und darauf den 403.
  private _persistedLeagueClassId = '';
  isBuliPermitted = false;
  // „Lizenzen kostenfrei“ (api#1005) sehen und setzen nur bundesweite Admins,
  // damit keine Anfragen nach kostenfreien Ligen kommen. Die API verwirft den
  // Wert von allen anderen ohnehin.
  isFederalAdmin = false;

  private _destroy$ = new Subject<boolean>();

  deletingBanner = false;
  deletingLogo = false;

  // Dateiauswahl-Filter fuers Template, eine Quelle mit der Pruefung unten.
  readonly acceptImageTypes = IMAGE_UPLOAD_ACCEPT;
  private readonly _maxBannerSize = 500 * 1024;
  // Grosszuegiger als das Banner, wie serverseitig auch (LOGO_MAX_SIZE):
  // Ein Ligazeichen wird gross eingeblendet, etwa im Livestream.
  private readonly _maxLogoSize = 3 * 1024 * 1024;

  onBannerSelected(league: League, input: HTMLInputElement): void {
    if (!input.files?.length || !league.id) return;
    const file = input.files[0];

    if (!isAllowedImageType(file)) {
      this._notificationService.error(
        this._transloco.translate('leagueAdmin.notifications.invalidImageType'),
        {
          autoClose: false,
        }
      );
      input.value = '';
      return;
    }
    if (file.size > this._maxBannerSize) {
      this._notificationService.error(
        this._transloco.translate('leagueAdmin.notifications.fileTooLarge'),
        {
          autoClose: false,
        }
      );
      input.value = '';
      return;
    }

    this._leagueService
      .adminUploadBanner(league.id, file)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          input.value = '';
          league.banner_url = result.banner_url;
          this._notificationService.success(
            this._transloco.translate(
              'leagueAdmin.notifications.bannerUploaded'
            ),
            {
              autoClose: true,
            }
          );
          this._cdr.markForCheck();
        },
        error: (err) => {
          input.value = '';
          const msg: string =
            err?.error?.message ??
            this._transloco.translate(
              'leagueAdmin.notifications.bannerUploadFailed'
            );
          this._notificationService.error(msg, { autoClose: false });
        },
      });
  }

  // Bundesligen darf nur pflegen, wer bundesweit zustaendig ist. Die API prueft
  // dasselbe (`buli_ok?` in leagues_controller.rb) und antwortet sonst mit 403 --
  // der schickt ueber den ErrorInterceptor auf die Startseite und nimmt die
  // ungespeicherten Formulareingaben mit. Deshalb hier gar nicht erst anbieten.
  //
  // Massgeblich ist die GESPEICHERTE Ligaklasse, nicht die im Formular: Das
  // Auswahlfeld haengt am selben `league`-Objekt, und wer die Klasse einer
  // Bundesliga umstellt, ohne zu speichern, bekaeme das Hochladen sonst wieder
  // angeboten -- und liefe genau in den 403, der dieses Formular leert.
  canManageLogo(): boolean {
    if (!BUNDESLIGA_CLASSES.includes(this._persistedLeagueClassId)) return true;

    return this.isBuliPermitted;
  }

  onLogoSelected(league: League, input: HTMLInputElement): void {
    if (!input.files?.length || !league.id) return;
    const file = input.files[0];

    if (!isAllowedImageType(file)) {
      this._notificationService.error(
        this._transloco.translate('leagueAdmin.notifications.invalidImageType'),
        { autoClose: false }
      );
      input.value = '';
      return;
    }
    if (file.size > this._maxLogoSize) {
      this._notificationService.error(
        this._transloco.translate('leagueAdmin.notifications.logoTooLarge'),
        { autoClose: false }
      );
      input.value = '';
      return;
    }

    this._leagueService
      .adminUploadLogo(league.id, file)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          input.value = '';
          // Die Antwort nennt Adresse und Herkunft, genau wie beim Löschen.
          // Die Herkunft hier selbst zu setzen hieße, dieselbe Regel ein
          // zweites Mal zu behaupten, an einer Stelle, an der sie niemand
          // nachpflegen würde.
          league.logo_url = result.logo_url;
          league.logo_source =
            (result.logo_source as League['logo_source']) ?? 'league';
          this._notificationService.success(
            this._transloco.translate('leagueAdmin.notifications.logoUploaded'),
            { autoClose: true }
          );
          this._cdr.markForCheck();
        },
        // Keine eigene Fehlermeldung: Der ErrorInterceptor zeigt die
        // Server-Nachricht bereits an. Ein zweiter Toast mit demselben Text
        // stünde nur daneben und schließt sich, wie der erste, nicht von
        // selbst.
        error: () => {
          input.value = '';
        },
      });
  }

  deleteLogo(league: League): void {
    if (!league.id || this.deletingLogo) return;
    if (
      !confirm(
        this._transloco.translate('leagueAdmin.notifications.confirmDeleteLogo')
      )
    )
      return;

    this.deletingLogo = true;
    this._leagueService
      .adminDeleteLogo(league.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (resolved) => {
          // Die Antwort nennt, was jetzt gilt: in aller Regel das Logo des
          // Landesverbands. Deshalb nicht einfach auf null setzen.
          league.logo_url = resolved?.logo_url ?? null;
          league.logo_source =
            (resolved?.logo_source as League['logo_source']) ?? null;
          this.deletingLogo = false;
          this._cdr.markForCheck();
        },
        // Wie beim Hochladen: Die Meldung kommt vom ErrorInterceptor.
        error: () => {
          this.deletingLogo = false;
          this._cdr.markForCheck();
        },
      });
  }

  deleteBanner(league: League): void {
    if (!league.id || this.deletingBanner) return;
    if (
      !confirm(
        this._transloco.translate(
          'leagueAdmin.notifications.confirmDeleteBanner'
        )
      )
    )
      return;
    this.deletingBanner = true;
    this._leagueService
      .adminDeleteBanner(league.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          league.banner_url = null;
          this.deletingBanner = false;
          this._cdr.markForCheck();
        },
        error: (err) => {
          this.deletingBanner = false;
          const msg: string =
            err?.error?.message ??
            this._transloco.translate(
              'leagueAdmin.notifications.bannerDeleteFailed'
            );
          this._notificationService.error(msg, { autoClose: false });
          this._cdr.markForCheck();
        },
      });
  }

  constructor(
    private _associationService: AssociationService,
    private _documentTypeService: DocumentTypeService,
    private _leagueService: LeagueService,
    private _router: Router,
    private _notificationService: NotificationService,
    private _route: ActivatedRoute,
    private _cdr: ChangeDetectorRef,
    private _metaTitle: Title,
    private _transloco: TranslocoService,
    private _sessionService: SessionService
  ) {
    this.associations$ = this._associationService.associations$;
    this._metaTitle.setTitle('Floorball Saisonmanager');
  }

  private static readonly _femaleAgeGroups = new Set([
    'Damen',
    'U19 Juniorinnen',
    'U17 Juniorinnen',
    'U15 Juniorinnen',
    'U13 Juniorinnen',
    'U11 Juniorinnen',
    'U9 Juniorinnen',
    'U7 Juniorinnen',
    'U5 Juniorinnen',
  ]);

  // Vorgabe der API ohne allgemeine Einstellung (League#effective_game_
  // duration_minutes): mehr als 2 Abschnitte 120 Minuten, sonst 60. Ist
  // allgemein etwas gepflegt, gilt das; der Hinweis unter dem Feld sagt es.
  public fallbackGameDuration(league: League): number {
    return Number(league.periods) > 2 ? 120 : 60;
  }

  public femaleFromAgeGroup(ageGroup: string): boolean {
    return LeagueEditComponent._femaleAgeGroups.has(ageGroup);
  }

  public onLeagueModusChange(league: League, modus: string): void {
    // Ein Playoff setzt eine Liga fort und trägt deren Ligaklasse (auf Prod
    // durchgängig rl/vl/1fbl/2fbl). Beim Wechsel darauf bleibt die Klasse
    // deshalb stehen, statt geleert zu werden; Pflicht ist sie weiterhin nur
    // beim Modus "Liga".
    if (modus === 'playoff') return;
    if (modus === 'league') {
      league.league_class_id = league.league_class_id || 'll';
      return;
    }
    league.league_class_id = '';
  }

  public ngOnInit(): void {
    this._sessionService.currentUser$
      .pipe(takeUntil(this._destroy$))
      .subscribe((user) => {
        this.isFederalAdmin =
          !!user?.permissions?.['menu_item_game_operation_admin'];
        this.canEditDivisionKey = !!user?.permissions?.['league_division_key'];
        this._cdr.markForCheck();
      });

    // Dokumentarten-Katalog für die Pflichtdokument-Auswahl (admin/SBK).
    this._documentTypeService
      .adminGetDocumentTypes()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          this.documentTypes = result;
          this._cdr.markForCheck();
        },
        error: () => {
          // Ohne Katalog wäre die Auswahl still leer – sichtbar machen
          // (der ErrorInterceptor zeigt nicht jeden Fehlerstatus an).
          this._notificationService.error(
            this._transloco.translate('leagueAdmin.edit.docTypesLoadError'),
            { autoClose: true, keepAfterRouteChange: false }
          );
          this._cdr.markForCheck();
        },
      });

    this._leagueService.getAdminLeagues().subscribe({
      next: (result) => {
        // this is the case, when we have enough permissions
        this.permittedGameOperations = result;
        this.allLeagues = result.flatMap((go) => go.leagues ?? []);

        // only if we have FD permission we should be able to create/change a Buli
        const iBP = this.permittedGameOperations
          .map((go) => go.id)
          .reduce((acc, goId) => acc || goId === 1, false);
        this.isBuliPermitted = iBP; // hack to trick the compiler ;-)

        this.allLeagues = this.permittedGameOperations.flatMap(
          (go) => go.leagues ?? []
        );
        this._refreshOtherLeagues();

        this._route.params.subscribe((params) => {
          if (params['leagueId']) {
            this.getLeague(params['leagueId']);
          } else {
            this.editMode = false;
            this.newLeague();
          }
        });
      },
      error: (error) => {
        console.log(error);
        const errorMessage = this._transloco.translate(
          'leagueAdmin.notifications.noAccess'
        );
        this._notificationService.error(errorMessage);
        this._router.navigate(['/'], { state: { error: errorMessage } });
      },
    });
  }

  ngOnDestroy(): void {
    this._destroy$.next(true);
    this._destroy$.complete();
  }

  private _refreshOtherLeagues(): void {
    this.otherLeagues = this.allLeagues
      .filter((l) => l.id !== this._currentLeagueId)
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    this._availablePreroundCache = null;
  }

  // Vorrunden-Ligen. Eine Liga kann mehrere haben (Bayern: Staffel A und B vor
  // der Zwischenrunde). Ältere API-Stände liefern nur `league_id_preround`,
  // daher der Rückfall darauf.
  public readonly continuationTypes = CONTINUATION_TYPES;

  // Playoff, Platzierungsrunde, Relegation und RL-Meisterschaft brauchen
  // Quellligen (api#1065); die API lehnt das Speichern sonst ab.
  public continuationNeedsSources(league: League): boolean {
    return (
      !!league.continuation_type &&
      CONTINUATION_TYPES_WITH_SOURCES.includes(league.continuation_type) &&
      this.preroundIds(league).length === 0
    );
  }

  // Feldgröße ist Pflicht, wo die API sie verlangt (api#1077 Teil 2): Liga mit
  // Modus, keine Altliga, keine Quellligen. Fortführungen übernehmen sie aus
  // der Vorrunde (League#competition_fields_present und
  // #inherit_competition_fields_from_preround), dort darf das Feld leer bleiben.
  public fieldSizeRequired(league: League): boolean {
    return (
      !!league.league_modus &&
      !league.legacy_league &&
      this.preroundIds(league).length === 0
    );
  }

  // Liga-Kennung: Admin und SBK FD (api#891 Abschnitt 6).
  public canEditDivisionKey = false;

  // § 6.8 gilt bei Relegation und Meisterschaft (api#891 Abschnitt 9).
  public section68Applicable(league: League): boolean {
    return (
      league.continuation_type === 'relegation' ||
      league.continuation_type === 'league_championship' ||
      (league.gf_6_8_league_ids ?? []).length > 0
    );
  }

  public section68Ids(league: League): number[] {
    return league.gf_6_8_league_ids ?? [];
  }

  public section68Available(league: League): League[] {
    const ids = this.section68Ids(league);
    return this.otherLeagues.filter((l) => !ids.includes(l.id));
  }

  public addSection68League(league: League, id: number | string | null): void {
    if (id === null || id === undefined || id === '') return;
    const numeric = Number(id);
    if (this.section68Ids(league).includes(numeric)) return;
    league.gf_6_8_league_ids = [...this.section68Ids(league), numeric];
  }

  public removeSection68League(league: League, id: number): void {
    league.gf_6_8_league_ids = this.section68Ids(league).filter(
      (i) => i !== id
    );
  }

  // Vorschlag: die Vorrunden-Ligen. Die SBK wählt ausdrücklich (die
  // Relegation 1./2. FBL betrifft die ganze 1. FBL, nicht nur die Playdowns).
  public section68FromPrerounds(league: League): void {
    league.gf_6_8_league_ids = [
      ...new Set([...this.section68Ids(league), ...this.preroundIds(league)]),
    ];
  }

  public preroundIds(league: League): number[] {
    if (league.league_ids_preround) return league.league_ids_preround;
    return league.league_id_preround ? [league.league_id_preround] : [];
  }

  public preroundLeagueLabel(id: number): string {
    const found = this.otherLeagues.find((l) => l.id === id);
    if (!found) return `#${id}`;
    return found.game_operation_name
      ? `${found.name} (${found.game_operation_name})`
      : found.name;
  }

  // Zwischengespeichert, weil fb-select-search bei jeder neuen Liste
  // (ngOnChanges) neu filtert; eine pro Durchlauf neu gebaute Liste löste das
  // bei jeder Änderungsprüfung aus.
  private _availablePreroundCache: { key: string; items: League[] } | null =
    null;

  public availablePreroundLeagues(league: League): League[] {
    const ids = this.preroundIds(league);
    const key = ids.join(',');
    if (this._availablePreroundCache?.key !== key) {
      this._availablePreroundCache = {
        key,
        items: this.otherLeagues.filter((l) => !ids.includes(l.id)),
      };
    }
    return this._availablePreroundCache.items;
  }

  public addPreroundLeague(league: League, id: number | string | null): void {
    if (id === null || id === undefined || id === '') return;
    const numeric = Number(id);
    const ids = this.preroundIds(league);
    if (ids.includes(numeric)) return;
    this._setPreroundIds(league, [...ids, numeric]);
  }

  public removePreroundLeague(league: League, id: number): void {
    this._setPreroundIds(
      league,
      this.preroundIds(league).filter((i) => i !== id)
    );
  }

  // `league_id_preround` folgt der ersten Vorrunde, wie in der API. Ohne
  // Vorrunde gibt es auch nichts zu übernehmen.
  private _setPreroundIds(league: League, ids: number[]): void {
    league.league_ids_preround = ids;
    league.league_id_preround = ids[0] ?? null;
    if (!ids.length) {
      league.preround_point_modus = null;
      league.preround_transfer_scope = null;
    }
  }

  // Was der Browser im Mindestalter-Feld nicht als Zahl lesen kann, kommt hier
  // gar nicht an: Angular schreibt dann still null ins Modell
  // (NumberValueAccessor: `value == '' ? null : parseFloat(value)`), waehrend
  // der getippte Text sichtbar im Feld stehen bleibt. Bei den uebrigen
  // Zahlenfeldern faengt die Pflichtpruefung diesen null-Fall ab; beim
  // Mindestalter ist leer ein gueltiger Wert und hiesse "keine Untergrenze" --
  // der Editor wuerde also genau das Gegenteil dessen speichern, was da steht.
  // Deshalb die native Auskunft des Feldes (validity.badInput) mitfuehren.
  minimumAgeBadInput = false;

  public onMinimumAgeInput(input: HTMLInputElement): void {
    this.minimumAgeBadInput = input.validity.badInput;
    this._cdr.markForCheck();
  }

  // Steht das Feld noch im DOM (Reiter Spielregeln offen), wird auch der
  // unlesbare Text darin geleert. Sonst stuende er sichtbar da, waehrend
  // "keine Untergrenze" gespeichert wird.
  public discardMinimumAgeInput(league: League): void {
    league.minimum_age = null;
    this.minimumAgeBadInput = false;
    const input = this._minimumAgeInput?.nativeElement;
    if (input) input.value = '';
    this._cdr.markForCheck();
  }

  // Overage-Regel fuer Spielerinnen: ein oder zwei Jahre decken die bekannten
  // Regelungen ab; die API liesse bis 9 zu.
  readonly femaleOverageOptions = [1, 2];

  // Grenzen kommen aus der Altersklasse (api#1064) und sind ohne Ausnahme
  // nicht editierbar.
  ageLimitsLocked(league: League): boolean {
    return !!league.age_limits_from_class && !league.age_limit_override;
  }

  @ViewChild('minimumAgeInput')
  private _minimumAgeInput?: ElementRef<HTMLInputElement>;

  public getLeague(id: string) {
    this.league$ = this._leagueService.getSingleLeague(parseInt(id)).pipe(
      map((league) => this.withAdminOnlyFields(league)),
      share()
    );

    this.league$
      .pipe(
        tap((league) => {
          if (!league) {
            return;
          }
          this.minimumAgeBadInput = false;
          this._currentLeagueId = league.id ?? null;
          this._persistedLeagueClassId = league.league_class_id ?? '';
          this._refreshOtherLeagues();
        }),
        take(1),
        takeUntil(this._destroy$)
      )
      .subscribe();
    this._cdr.markForCheck();
  }

  // Die öffentliche Liga-Antwort, aus der das Formular lädt, enthält
  // `license_fee_exempt` nicht. Den Wert liefert nur die Verwaltungsliste, und
  // die nur bundesweiten Admins.
  public withAdminOnlyFields(league: League): League {
    if (!league) return league;
    const adminLeague = this.allLeagues.find((l) => l.id === league.id);
    if (adminLeague?.license_fee_exempt !== undefined) {
      league.license_fee_exempt = adminLeague.license_fee_exempt;
    }
    return league;
  }

  public newLeague() {
    const league: League = {
      id: 0,
      game_operation_id:
        this.permittedGameOperations.length === 1
          ? this.permittedGameOperations[0].id
          : 0,
      game_operation_name: '',
      league_category_id: '',
      league_class_id: 'll',
      league_system_id: '',
      name: '',
      female: false,
      age_group: '',
      enable_scorer: true,
      short_name: '',
      season_id: '0',
      order_key: '1',
      league_type: 'league',
      game_day_numbers: [],
      game_day_titles: [],

      legacy_league: false,
      field_size: 'GF',
      league_modus: 'league',
      has_preround: false,

      table_modus: 'classic',
      periods: 3,
      period_length: 20,
      overtime_length: 10,
      direct_comparison: false,
      final_standing_tiebreak: 'shared',
      parental_consent_required: false,
      referee_feedback_enabled: false,
    };

    this.minimumAgeBadInput = false;
    this.league$ = of(league);
    this._cdr.markForCheck();
  }

  public error(league: League): boolean {
    return this.errorMsg(league).length > 0;
  }

  public errorMsg(league: League): string[] {
    return this._errors(league).map((e) =>
      this._transloco.translate(`leagueAdmin.notifications.${e.key}`)
    );
  }

  // Markiert den Reiter, in dem ein Fehler aus errorMsg steckt. Die Meldungen
  // stehen unter der Leiste beim Speichern; ohne die Markierung muesste man
  // die verborgenen Reiter absuchen.
  public tabInvalid(league: League, tab: LeagueEditTab): boolean {
    return this._errors(league).some((e) => e.tab === tab);
  }

  private _errors(
    league: League
  ): { key: string; tab: LeagueEditTab | null }[] {
    const errors: { key: string; tab: LeagueEditTab | null }[] = [];
    const add = (key: string, tab: LeagueEditTab | null) =>
      errors.push({ key, tab });

    if (league.name.length < 1) add('errNameRequired', 'liga');
    if (league.short_name.length < 1) add('errShortNameRequired', 'liga');
    if (league.game_operation_id < 1) add('errAssociation', 'liga');

    const regexpNum = new RegExp(/^\d+$/);
    if (!league.order_key || !regexpNum.test(league.order_key)) {
      add('errOrderKey', 'liga');
    }

    if (!league.periods || !(league.periods > 0)) add('errPeriods', 'regeln');
    if (!league.period_length || !(league.period_length > 0)) {
      add('errPeriodLength', 'regeln');
    }
    if (!league.overtime_length || !(league.overtime_length > 0)) {
      add('errOvertimeLength', 'regeln');
    }

    // Spieldauer ist optional (leer = Vorgabe). Ist sie gesetzt, muss sie als
    // Zeitfenster taugen: 0 hieße „belegt die Halle gar nicht“, und die
    // Konfliktwarnung schwiege.
    const duration = league.game_duration_minutes;
    if (
      duration !== null &&
      duration !== undefined &&
      (!Number.isInteger(duration) || duration < 15 || duration > 600)
    ) {
      add('errGameDuration', 'regeln');
    }

    if (!league.age_group) add('errAgeGroup', 'liga');
    if (this.fieldSizeRequired(league) && !league.field_size) {
      add('errFieldSize', 'liga');
    }

    if (league.league_modus === 'league' && !league.league_class_id) {
      add('errLeagueClass', 'liga');
    }

    // Das Mindestalter ist optional. Ist es gesetzt, gelten dieselben Grenzen
    // wie in der API-Validierung (1..99); ein leeres Feld liefert null und
    // bedeutet "keine Untergrenze".
    //
    // Eine unlesbare Eingabe sperrt das Speichern, bis das Feld neu befuellt
    // oder geleert wird, auch nach einem Reiterwechsel: Der zerstoert das Feld
    // samt Text, das Modell bliebe null und wuerde sonst still als "keine
    // Untergrenze" gespeichert. Eigene Meldung, weil das Feld danach leer
    // aussieht.
    const minimumAge = league.minimum_age;
    if (this.minimumAgeBadInput) {
      add('errMinimumAgeBadInput', 'regeln');
    } else if (
      minimumAge !== null &&
      minimumAge !== undefined &&
      (!Number.isInteger(minimumAge) || minimumAge < 1 || minimumAge > 99)
    ) {
      add('errMinimumAge', 'regeln');
    }

    // Ausnahme von der Altersklasse nur mit Begründung (api#1064).
    if (
      league.age_limit_override &&
      !(league.age_limit_override_reason ?? '').trim()
    ) {
      add('errAgeLimitOverrideReason', 'regeln');
    }

    // Die Overage-Regel lockert nur einen Stichtag "geboren ab"; bei "geboren
    // bis" oder ohne Stichtag lehnt die API sie ab (gleiche Bedingung wie
    // League#female_overage_needs_born_from_deadline).
    if (
      league.female_overage_years &&
      (league.before_deadline || !league.deadline)
    ) {
      add('errFemaleOverage', 'regeln');
    }

    // Altliga: kein Feld, das man korrigieren koennte, also kein Reiter.
    if (league.legacy_league) add('errLegacy', null);

    return errors;
  }

  documentTypes: DocumentType[] = [];
  selectedDocTypeKey = '';

  newQual: {
    rank_from: number | null;
    rank_to: number | null;
    qualification_type: LeagueQualificationType;
    target_league_id: number | null;
    label: string;
  } = {
    rank_from: null,
    rank_to: null,
    qualification_type: 'promotion',
    target_league_id: null,
    label: '',
  };

  public addQualification(league: League): void {
    if (!league.id || !this.newQual.rank_from || !this.newQual.rank_to) return;
    this._leagueService
      .createQualification(league.id, {
        rank_from: this.newQual.rank_from,
        rank_to: this.newQual.rank_to,
        qualification_type: this.newQual.qualification_type,
        target_league_id: this.newQual.target_league_id,
        label: this.newQual.label || null,
      })
      .pipe(take(1), takeUntil(this._destroy$))
      .subscribe({
        next: (qual) => {
          league.qualifications = [...(league.qualifications ?? []), qual];
          this.newQual = {
            rank_from: null,
            rank_to: null,
            qualification_type: 'promotion',
            target_league_id: null,
            label: '',
          };
          this._cdr.markForCheck();
        },
        // Fehlermeldungen zeigt der globale ErrorInterceptor (#84).
      });
  }

  public deleteQualification(league: League, qual: LeagueQualification): void {
    if (!league.id) return;
    this._leagueService
      .deleteQualification(league.id, qual.id)
      .pipe(take(1), takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          league.qualifications = (league.qualifications ?? []).filter(
            (q) => q.id !== qual.id
          );
          this._cdr.markForCheck();
        },
        error: () => {
          this._notificationService.error(
            this._transloco.translate(
              'leagueAdmin.notifications.qualificationDeleteError'
            ),
            {
              autoClose: false,
            }
          );
        },
      });
  }

  readonly qualificationColors: Record<string, string> = {
    promotion: '#22c55e',
    playoff: '#60a5fa',
    playdown: '#f97316',
    relegation: '#ef4444',
    championship: '#8b5cf6',
    cup: '#a855f7',
  };

  readonly qualificationTypeLabelKeys: Record<string, string> = {
    promotion: 'leagueAdmin.edit.typePromotion',
    playoff: 'leagueAdmin.edit.typePlayoff',
    playdown: 'leagueAdmin.edit.typePlaydown',
    relegation: 'leagueAdmin.edit.typeRelegation',
    championship: 'leagueAdmin.edit.typeChampionship',
    cup: 'leagueAdmin.edit.typeCup',
  };

  qualificationColor(type: string): string {
    return this.qualificationColors[type] ?? '#6b7280';
  }

  qualificationTypeLabel(type: string): string {
    const key = this.qualificationTypeLabelKeys[type];
    return key ? this._transloco.translate(key) : type;
  }

  public docTypeLabel(docType: string): string {
    return this.documentTypes.find((dt) => dt.key === docType)?.name ?? docType;
  }

  // Katalog-Einträge, die dieser Liga zur Auswahl stehen: global oder aus dem
  // Verband der Liga, und noch nicht ausgewählt.
  public availableDocumentTypes(league: League): DocumentType[] {
    return this.documentTypes.filter(
      (dt) =>
        (dt.game_operation_id === null ||
          dt.game_operation_id === league.game_operation_id) &&
        !league.required_documents?.includes(dt.key)
    );
  }

  // Anzeige-Hinweis je Option, z.B. „Sportärztliches Attest (bis U16, einmalig)"
  // oder „… (ab Jg. 2012, je Saison)". Die beiden Formen der Altersregel
  // schließen sich aus, es kann also nur eine der Angaben greifen.
  public docTypeOptionLabel(documentType: DocumentType): string {
    const hints: string[] = [];
    if (documentType.required_below_age) {
      hints.push(
        this._transloco.translate('leagueAdmin.edit.docBelowAge', {
          age: documentType.required_below_age,
        })
      );
    }
    if (documentType.required_from_birth_year) {
      hints.push(
        this._transloco.translate('leagueAdmin.edit.docFromBirthYear', {
          year: documentType.required_from_birth_year,
        })
      );
    }
    hints.push(
      this._transloco.translate(
        documentType.validity === 'per_season'
          ? 'leagueAdmin.edit.docValidityPerSeason'
          : 'leagueAdmin.edit.docValidityOnce'
      )
    );
    return `${documentType.name} (${hints.join(', ')})`;
  }

  public addSelectedDocumentType(league: League): void {
    const key = this.selectedDocTypeKey;
    if (!key || league.required_documents?.includes(key)) return;
    league.required_documents = [...(league.required_documents ?? []), key];
    this.selectedDocTypeKey = '';
  }

  public removeRequiredDocument(league: League, index: number): void {
    league.required_documents = (league.required_documents ?? []).filter(
      (_, i) => i !== index
    );
  }

  public submit(league: League) {
    this._leagueService.adminCreateLeagues(league).subscribe({
      next: () => {
        const message = this._transloco.translate(
          'leagueAdmin.notifications.leagueSaved',
          { name: league.name, id: league.id }
        );
        this._notificationService.success(message, {
          autoClose: true,
          keepAfterRouteChange: true,
        });
        this._router.navigate(['verwaltung', 'ligen']);
      },
      error: (error) => {
        this._notificationService.error(
          error?.error?.message ?? 'Fehler beim Speichern.',
          {
            autoClose: false,
            keepAfterRouteChange: false,
          }
        );
      },
    });
  }

  // Ligagruppen des gewählten Spielbetriebs für das Auswahlfeld (fe#724,
  // api#1012). Die Admin-Ligenliste liefert sie je Spielbetrieb mit.
  public leagueGroupOptions(league: League): LeagueGroup[] {
    const goId = Number(league.game_operation_id);
    return (
      this.permittedGameOperations.find((go) => go.id === goId)
        ?.league_groups ?? []
    );
  }

  // Vorschau der automatischen Bezeichnung in der Gruppe (fe#724): So sieht
  // die Liga in der Navigation aus, solange das Feld leer bleibt.
  public groupLabelPlaceholder(league: League): string {
    const group = this.leagueGroupOptions(league).find(
      (g) => g.id === league.league_group_id
    );
    const auto = shortLabelInGroup(
      { name: league.name, group_label: null },
      group?.name
    );
    return auto.mainRound
      ? this._transloco.translate('nav.mainRound')
      : auto.label;
  }

  // Eine Gruppe gehört zu genau einem Spielbetrieb. Nach dem Wechsel stünde
  // sonst eine fremde Gruppe in der Liga, die die API ablehnt.
  public onGameOperationChange(league: League): void {
    const groupId = league.league_group_id;
    if (
      groupId != null &&
      !this.leagueGroupOptions(league).some((group) => group.id === groupId)
    ) {
      league.league_group_id = null;
    }
  }
}
