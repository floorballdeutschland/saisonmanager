import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { Subject, takeUntil } from 'rxjs';
import {
  AssociationService,
  RefereeService,
  SessionService,
} from '@floorball/core';
import {
  RefereeAdmin,
  RefereeQualificationEntry,
  REFEREE_SORT_COLUMNS,
  RefereeSortColumn,
  RefereeStatusFilter,
  StateAssociation,
} from '@floorball/types';
import { downloadCsv } from 'src/app/_helpers/_utils/csv-export';

@Component({
  templateUrl: './referee-index.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class RefereeIndexComponent implements OnInit, OnDestroy {
  referees: RefereeAdmin[] = [];
  stateAssociations: StateAssociation[] = [];
  loading = false;
  canCreate = false;
  canManageAccounts = false;
  isRestricted = false;

  searchQuery = '';
  filterLandesverband = '';
  filterLizenzstufe = '';
  // Leer = Standard der API: alles außer Karriere beendet. Die Beendeten sind
  // das Register alter Lizenznummern und im Alltag nur Rauschen; über diese
  // Auswahl und über die Suche nach der Lizenznummer bleiben sie erreichbar.
  filterStatus: RefereeStatusFilter = '';
  readonly statusOptions: RefereeStatusFilter[] = [
    '',
    'aktiv',
    'abgelaufen',
    'beendet',
    'ohne_nachweis',
    'alle',
  ];
  sortBy: RefereeSortColumn = 'name';
  sortDir: 'asc' | 'desc' = 'asc';
  // Die Spalten der Kopfzeile, in der Reihenfolge der Tabelle. Sie MUSS der
  // Reihenfolge der <td> im Template entsprechen – die Zellen sind von Hand
  // geschrieben, weil jede eigene Auszeichnung traegt (Gast-Marke, Konto-Badge,
  // Qualifikationsliste, Karriere-Ende). Ein Spec haelt die Reihenfolge fest,
  // damit ein Umsortieren hier nicht lautlos jede Ueberschrift verschiebt.
  //
  // Sortiert wird auf dem Server: Die Einsatzzahl der Saison zaehlt er ohnehin
  // selbst, und zwei Sortierwege (halb hier, halb dort) waeren zwei
  // Reihenfolgen.
  readonly sortableColumns = REFEREE_SORT_COLUMNS.map((key) => ({
    key,
    labelKey: RefereeIndexComponent.COLUMN_LABEL_KEYS[key],
  }));
  // Als Record ueber den Spaltentyp: Eine neue Spalte ohne Beschriftung ist ein
  // Compilerfehler und keine leere Ueberschrift.
  private static readonly COLUMN_LABEL_KEYS: Record<RefereeSortColumn, string> =
    {
      lizenznummer: 'refereeAdmin.index.colLicenseNumber',
      name: 'refereeAdmin.index.colName',
      lizenzstufe: 'refereeAdmin.index.colLevel',
      qualifikationen: 'refereeAdmin.index.colQualifications',
      landesverband: 'refereeAdmin.index.colRegion',
      gueltigkeit: 'refereeAdmin.index.colValidity',
      verein: 'refereeAdmin.index.colClub',
      spiele: 'refereeAdmin.index.colSeasonGames',
    };

  private _destroy$ = new Subject<void>();
  private _latestRequest = 0;

  constructor(
    private _refereeService: RefereeService,
    private _associationService: AssociationService,
    private _sessionService: SessionService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef,
    private _route: ActivatedRoute,
    private _router: Router
  ) {}

  ngOnInit(): void {
    this.restoreFromUrl();
    this._sessionService.currentUser$
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (user) => {
          this.isRestricted = !!user?.permissions['referee_edit_restricted'];
          this.canCreate = !!user?.permissions['referee_can_create'];
          this.canManageAccounts = !!user?.permissions['referee_account_tools'];
          this._cdr.markForCheck();
        },
      });

    this._associationService.stateAssociations$
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          this.stateAssociations = result;
          this._cdr.markForCheck();
        },
      });
    this.load();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  toggleSort(col: RefereeSortColumn): void {
    if (this.sortBy === col) {
      this.load(col, this.sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      // Die Einsatzzahl der Saison ist die einzige Spalte, nach der man
      // absteigend sucht: Die Frage lautet „wer pfeift viel?", nicht „wer gar
      // nicht?". Alle anderen beginnen aufsteigend.
      this.load(col, col === 'spiele' ? 'desc' : 'asc');
    }
  }

  sortIndicator(col: RefereeSortColumn): string {
    if (this.sortBy !== col) return '\u2195';

    return this.sortDir === 'asc' ? '\u2191' : '\u2193';
  }

  // Screenreader lesen die Sortierung aus dem Tabellenkopf, nicht aus dem Pfeil
  // daneben – der ist fuer sie ausgeblendet.
  ariaSort(col: RefereeSortColumn): 'ascending' | 'descending' | 'none' {
    if (this.sortBy !== col) return 'none';

    return this.sortDir === 'asc' ? 'ascending' : 'descending';
  }

  // Die gewuenschte Sortierung wird erst uebernommen, wenn die passende Antwort
  // da ist. Sonst behauptete der Kopf – seit dem aria-sort auch gegenueber
  // Screenreadern – eine Reihenfolge, die die angezeigte Liste nicht hat: nach
  // einem Fehlschlag dauerhaft, und bei zwei schnellen Klicks auf verschiedene
  // Spalten auch ohne jeden Fehler, weil die Antworten sich ueberholen koennen.
  // Deshalb zaehlt jede Anfrage mit; nur die zuletzt gestellte darf schreiben.
  load(
    sort: RefereeSortColumn = this.sortBy,
    sortDir: 'asc' | 'desc' = this.sortDir
  ): void {
    this.loading = true;
    const request = ++this._latestRequest;
    const filters = {
      q: this.searchQuery || undefined,
      landesverband: this.filterLandesverband || undefined,
      lizenzstufe: this.filterLizenzstufe || undefined,
      status: this.filterStatus || undefined,
    };
    this._refereeService
      .adminGetAll({ ...filters, sort, sort_dir: sortDir })
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          if (request !== this._latestRequest) return;
          this.referees = result;
          this.sortBy = sort;
          this.sortDir = sortDir;
          this.writeToUrl(filters, sort, sortDir);
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          if (request !== this._latestRequest) return;
          this.loading = false;
          this._cdr.markForCheck();
        },
      });
  }

  // Filter und Sortierung stehen in der URL, damit der Zurueck-Knopf aus
  // einem Schiri-Profil dieselbe Liste wiederherstellt. Gelesen wird nur beim
  // Start; danach ist die Komponente die Quelle und die URL ihr Abbild.
  // Unbekannte Werte (alte Lesezeichen, Handeingaben) fallen auf den
  // Standard zurueck, statt eine Anfrage zu stellen, die die API mit 422
  // abweist.
  private restoreFromUrl(): void {
    const params = this._route.snapshot.queryParamMap;
    this.searchQuery = params.get('q') ?? '';
    this.filterLandesverband = params.get('landesverband') ?? '';
    this.filterLizenzstufe = params.get('lizenzstufe') ?? '';
    const status = params.get('status') as RefereeStatusFilter | null;
    this.filterStatus =
      status && this.statusOptions.includes(status) ? status : '';
    const sort = params.get('sort') as RefereeSortColumn | null;
    if (sort && REFEREE_SORT_COLUMNS.includes(sort)) this.sortBy = sort;
    const dir = params.get('richtung');
    if (dir === 'asc' || dir === 'desc') this.sortDir = dir;
  }

  // Erst nach der Antwort und mit den Werten der Anfrage geschrieben: Die URL
  // beschreibt die angezeigte Liste, nicht einen getippten, noch nicht
  // abgeschickten Suchbegriff. replaceUrl, damit nicht jeder Klick auf einen
  // Spaltenkopf einen eigenen Verlaufsschritt anlegt, den der Zurueck-Knopf
  // erst abarbeiten muesste. Standardwerte bleiben draussen.
  private writeToUrl(
    filters: Record<string, string | undefined>,
    sort: RefereeSortColumn,
    sortDir: 'asc' | 'desc'
  ): void {
    const isDefaultSort = sort === 'name' && sortDir === 'asc';
    const queryParams: Params = {
      ...filters,
      sort: isDefaultSort ? undefined : sort,
      richtung: isDefaultSort ? undefined : sortDir,
    };
    const current = this._route.snapshot.queryParamMap;
    const unchanged = Object.entries(queryParams).every(
      ([key, value]) => (current.get(key) ?? undefined) === value
    );
    if (unchanged) return;

    this._router.navigate([], {
      relativeTo: this._route,
      queryParams,
      replaceUrl: true,
    });
  }

  onSearch(): void {
    this.load();
  }

  // CSV-Export der aktuell gefilterten Liste – dieselben Spalten wie in der
  // Tabelle, ergänzt um die E-Mail-Adresse (liefert die API nur an Rollen mit
  // Zugriff auf Kontaktdaten, sonst bleibt die Spalte leer).
  exportCsv(): void {
    if (this.referees.length === 0) return;
    const t = (key: string) => this._transloco.translate(key);
    const headers = [
      t('refereeAdmin.index.colLicenseNumber'),
      t('refereeAdmin.index.csvLastName'),
      t('refereeAdmin.index.csvFirstName'),
      t('refereeAdmin.index.colLevel'),
      t('refereeAdmin.index.qualifications'),
      t('refereeAdmin.index.colRegion'),
      t('refereeAdmin.index.colValidity'),
      t('refereeAdmin.index.csvStatus'),
      t('refereeAdmin.index.colClub'),
      t('refereeAdmin.index.csvEmail'),
      t('refereeAdmin.index.colSeasonGames'),
    ];
    const rows = this.referees.map((r) => [
      r.lizenznummer_display || r.lizenznummer,
      r.nachname,
      r.vorname,
      r.lizenzstufe,
      (r.qualifications ?? []).map((q) => this.qualificationCsv(q)).join(', '),
      r.landesverband,
      r.gueltigkeit,
      r.guest ? t('refereeAdmin.index.csvGuest') : t(this.statusLabelKey(r)),
      r.club_name,
      r.email,
      r.season_game_count ?? 0,
    ]);

    downloadCsv('schiedsrichter', headers, rows);
  }

  // Titel der Qualifikations-Marke neben der Stufe. Das Kürzel allein sagt
  // niemandem etwas, der es nicht ohnehin kennt.
  qualificationTitle(qualification: RefereeQualificationEntry): string {
    const name = qualification.qualification_type_name ?? '';
    if (!qualification.valid_until) {
      return this._transloco.translate(
        'refereeAdmin.index.colQualificationsTitle',
        { name }
      );
    }

    return this._transloco.translate(
      qualification.expired
        ? 'refereeAdmin.index.colQualificationsExpiredAt'
        : 'refereeAdmin.index.colQualificationsValidUntil',
      { name, date: qualification.valid_until }
    );
  }

  // Der Stufenfilter findet bewusst auch abgelaufene Zusatzqualifikationen –
  // die Frage „wer ist Beobachter?" meint den Bestand. Dann muss die Zeile aber
  // zeigen, dass ihr Treffer aus dem Altbestand kommt, sonst liest sich eine
  // 2024er Qualifikation wie eine laufende. Gleiche Farbgebung wie bei der
  // Lizenzgültigkeit daneben (statusClass), damit die Spalten eine Sprache
  // sprechen.
  qualificationClass(qualification: RefereeQualificationEntry): string {
    return qualification.expired ? 'text-fb-gray-400' : '';
  }

  qualificationValidityClass(qualification: RefereeQualificationEntry): string {
    return qualification.expired
      ? 'text-red-500 text-xs font-medium'
      : 'text-fb-gray-500 text-xs';
  }

  // Der CSV-Export beantwortet dieselbe Frage wie die Liste und darf den
  // Altbestand deshalb ebenso wenig verschweigen. Farbe gibt es dort nicht,
  // also steht es im Text.
  qualificationCsv(qualification: RefereeQualificationEntry): string {
    const name = qualification.qualification_type_name ?? '';
    return qualification.expired
      ? this._transloco.translate(
          'refereeAdmin.index.csvQualificationExpired',
          {
            name,
            date: qualification.valid_until,
          }
        )
      : name;
  }

  // Fällt die API-Angabe aus (ältere Antwort), bleibt das alte active-Flag die
  // Grundlage, damit die Spalte nie leer bleibt.
  statusLabelKey(referee: RefereeAdmin): string {
    const status =
      referee.license_status ?? (referee.active ? 'active' : 'lapsed');
    return `refereeAdmin.index.status.${status}`;
  }

  statusClass(referee: RefereeAdmin): string {
    switch (referee.license_status ?? (referee.active ? 'active' : 'lapsed')) {
      case 'active':
        return 'text-green-600 font-medium';
      case 'career_ended':
        return 'text-fb-gray-500';
      case 'unknown':
        return 'text-fb-gray-500';
      default:
        return 'text-red-500';
    }
  }

  clearFilters(): void {
    this.searchQuery = '';
    this.filterLandesverband = '';
    this.filterLizenzstufe = '';
    this.filterStatus = '';
    this.load('name', 'asc');
  }
}
