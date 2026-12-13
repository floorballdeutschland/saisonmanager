import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { forkJoin, of, Subject, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import {
  NotificationService,
  RefereeService,
  SeasonInfo,
  SessionService,
  SettingsService,
} from '@floorball/core';
import {
  AssignmentClub,
  RefereeAssignableGame,
  RefereeAssignment,
  RefereeAssignmentAvailable,
  RefereeAssignmentStub,
  RefereePartnerHistoryEntry,
  RefereeSameDayAssignment,
  RefereeSameDayKind,
  RefereeTag,
} from '@floorball/types';
import { downloadCsv } from 'src/app/_helpers/_utils/csv-export';
import { phoneText, telHref } from 'src/app/_helpers/_utils/phone-link';

type AssignmentMode = 'referees' | 'club';
// Kennungen der Reiter, so stehen sie auch als ?reiter= in der URL.
type AssignmentTab = 'offen' | 'verlauf';
type RefereeSlot = 'referee1' | 'referee2' | 'coach';

// Herkunft eines im Verlauf angezeigten Namens: aus dem Spielbericht (wer
// wirklich gepfiffen hat), ersatzweise aus der Ansetzung oder der angesetzte
// Verein, wenn der Bericht keine Schiedsrichter nennt.
type HistoryOfficialSource = 'report' | 'assignment' | 'club';

interface HistoryOfficial {
  name: string;
  source: HistoryOfficialSource;
}

function todayIso(): string {
  return new Date().toLocaleDateString('sv-SE');
}

// Länge der Kurzliste, hinterlegte Nummer eingerechnet. Weitere Namen oben verdrängen
// nur die alphabetische Liste, ohne die Auswahl weiter zu erleichtern. Der
// Deckel greift erst nach dem Schnitt mit den Kandidaten des Spieltags: Sonst
// bliebe die Kurzliste leer, sobald die fünf häufigsten Partner alle verplant
// sind, obwohl der sechste frei wäre.
const MAX_PARTNER_SUGGESTIONS = 5;

// Gespann-Hinweis zu einem Kandidaten im Dropdown von Schiri 2, bezogen auf den
// bereits gewählten Schiri 1. `rank` ist die Position in der Kurzliste: 0 ist
// die im Profil hinterlegte Nummer, dahinter folgen die häufigsten Partner
// laut Spielbericht.
interface PartnerHint {
  rank: number;
  declared: boolean;
  gamesTotal: number;
  gamesCurrentSeason: number;
}

// Hinweis auf eine andere Ansetzung derselben Person am selben Tag (api#1050).
// `danger` = Zeiten überschneiden sich, sonst `warning`.
type SameDaySeverity = 'warning' | 'danger';

interface SameDayConflict {
  severity: SameDaySeverity;
  text: string;
}

interface SameDayBadge {
  severity: SameDaySeverity;
  label: string;
  title: string;
}

// Rückfall, falls die Liste der Spiele keine Spieldauer mitbringt; entspricht
// League::FALLBACK_GAME_DURATION_MINUTES im Backend.
const FALLBACK_GAME_DURATION_MINUTES = 60;

interface RowState {
  // Ansetzungsart: zwei Schiedsrichter ODER ein Verein (entweder/oder).
  mode: AssignmentMode;
  referee1Query: string;
  referee2Query: string;
  coachQuery: string;
  selectedReferee1Id: number | null;
  selectedReferee2Id: number | null;
  selectedCoachId: number | null;
  selectedClubId: number | null;
  showReferee1Dropdown: boolean;
  showReferee2Dropdown: boolean;
  showCoachDropdown: boolean;
  availableReferees: RefereeAssignmentAvailable[];
  availableCoaches: RefereeAssignmentAvailable[];
  // Gespannpartner von Schiri 1 unter den Kandidaten dieses Spieltags, Schlüssel
  // ist die Schiri-PK. Vorberechnet statt im Template ermittelt, weil das
  // Dropdown die Zuordnung je Zeile bei jedem Änderungslauf abfragt.
  partnerHints: Map<number, PartnerHint>;
  loadingReferees: boolean;
  loadingCoaches: boolean;
  // Zähler je Liste: Eine Antwort, die zu einem älteren Abruf gehört, wird
  // verworfen. Sonst überschriebe eine Antwort von vor einem Speichern die
  // danach angeforderte Liste.
  refereesRequest: number;
  coachesRequest: number;
  saving: boolean;
  notifying: boolean;
  publishing: boolean;
}

interface MergedGame {
  game: RefereeAssignableGame;
  assignment: RefereeAssignment | null;
}

@Component({
  templateUrl: './assignment-index.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class AssignmentIndexComponent implements OnInit, OnDestroy {
  rows: MergedGame[] = [];
  // Ansicht: offene (ansetzbare) Spiele vs. Verlauf der bereits erfolgten
  // Ansetzungen. Beide speisen sich aus demselben Ladevorgang. Den Reiter
  // fuehrt <fb-tabs> in der URL; der Startwert kommt in ngOnInit aus der URL,
  // weil Filterleiste und Export ueber der Leiste schon vom Reiter abhaengen.
  activeTab: AssignmentTab = 'offen';
  seasons: SeasonInfo[] = [];
  // Vereine, die als „angesetzter Verein" gewählt werden können (eigener LV +
  // geteilte LV). Einmalig geladen, für alle Zeilen geteilt.
  clubs: AssignmentClub[] = [];
  loading = false;
  seasonsLoading = true;

  filterSeasonId = '';
  filterDateFrom = todayIso();
  filterDateTo = '';

  // Datumsgrenzen je Tab: „Offen" blickt ab heute nach vorn, der Verlauf bis
  // heute zurück. Beim Wechsel wird die zuletzt gewählte Grenze je Tab bewahrt,
  // damit die Filterleiste in beiden Ansichten sinnvoll vorbelegt ist.
  private _tabDates: Record<AssignmentTab, { from: string; to: string }> = {
    offen: { from: todayIso(), to: '' },
    verlauf: { from: '', to: todayIso() },
  };

  // Weiche, clientseitige Vorfilter für die Schiri-Auswahl-Dropdowns. Schränken
  // nur die Anzeige ein, nie den (serverseitig verbandsgescopten) Bestand.
  filterShortNotice = false;
  selectedLicenseLevels = new Set<string>();
  selectedTagIds = new Set<number>();
  private _licenseDefaultApplied = false;

  rowStates = new Map<number, RowState>();

  // Zusätzliche Spielinformationen: je Zeile aufklappbares Textfeld. Es ist
  // immer nur eine Notiz in Bearbeitung, deshalb ein einzelner Entwurf statt
  // eines Eintrags je Zeile.
  notesOpenGameId: number | null = null;
  notesDraft = '';
  notesSavingGameId: number | null = null;

  private _assignments: RefereeAssignment[] = [];
  // Gespann-Historie je Schiri-PK, vollständig wie geliefert (der Deckel der
  // Kurzliste greift erst beim Abgleich mit der Tagesliste). Einmal je Person
  // geladen und über alle Zeilen geteilt: Der Ansetzer greift über viele Spiele
  // hinweg auf dieselben Namen zurück. Ein leerer Eintrag heißt „nichts zu
  // holen" – entweder wirklich ohne gemeinsame Einsätze oder strukturell
  // gesperrt (403/404), siehe Fehlerzweig in `_loadPartnerHistory`.
  private _partnerHistory = new Map<number, RefereePartnerHistoryEntry[]>();
  private _partnerHistoryLoading = new Set<number>();
  private _destroy$ = new Subject<void>();

  // Reduzierter Modus (Weg 3, #403): Wo ein Verband die Ansetzung außerhalb der
  // SBK erlaubt, aber nicht auf Personenebene, zeigt derselbe Menüpunkt die
  // schmale RSK-Ansicht. Der Server entscheidet das je Spielbetrieb und liefert
  // das Ergebnis als Berechtigung mit.
  clubMode = false;

  constructor(
    private _refereeService: RefereeService,
    private _notificationService: NotificationService,
    private _settingsService: SettingsService,
    private _sessionService: SessionService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef,
    private _route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    // Vor dem ersten Rendern setzen: das erste activeChange von <fb-tabs>
    // kommt erst, wenn die Filterleiste schon geprueft ist (NG0100).
    if (this._route.snapshot.queryParamMap.get('reiter') === 'verlauf') {
      this.activeTab = 'verlauf';
      this.filterDateFrom = this._tabDates.verlauf.from;
      this.filterDateTo = this._tabDates.verlauf.to;
    }
    this.clubMode =
      this._sessionService.currentUserValue?.permissions?.[
        'referee_assignment_club_mode'
      ] === true;
    // Im reduzierten Modus sind die Personen-Endpunkte gesperrt (403) – gar nicht
    // erst laden, sonst rauschen Fehlermeldungen durch, bevor die Ansicht steht.
    if (this.clubMode) return;

    this._refereeService
      .adminGetAssignmentClubs()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (clubs) => {
          this.clubs = [...clubs].sort((a, b) =>
            a.name.localeCompare(b.name, 'de')
          );
          this._cdr.markForCheck();
        },
        error: () => {
          // Vereinsliste optional – ohne sie ist nur der Modus „Verein" leer.
        },
      });

    this._settingsService
      .getSeasons()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (data) => {
          this.seasons = data.seasons;
          this.filterSeasonId = data.current_season_id.toString();
          this.seasonsLoading = false;
          this._cdr.markForCheck();
          this._load();
        },
        error: () => {
          this.seasonsLoading = false;
          this._cdr.markForCheck();
          this._load();
        },
      });
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  applyFilter(): void {
    this._load();
  }

  // CSV-Export der aktuell gefilterten Ansetzungen (Saison/Zeitraum).
  exportCsv(): void {
    if (this.rows.length === 0) return;
    const t = (key: string) => this._transloco.translate(key);
    const headers = [
      t('assignmentAdmin.index.colDate'),
      t('assignmentAdmin.index.colTime'),
      t('assignmentAdmin.index.colLeague'),
      t('assignmentAdmin.index.csvHome'),
      t('assignmentAdmin.index.csvGuest'),
      t('assignmentAdmin.index.csvArena'),
      t('assignmentAdmin.index.csvHost'),
      t('assignmentAdmin.index.colReferee1'),
      t('assignmentAdmin.index.colReferee2'),
      t('assignmentAdmin.index.colCoach'),
      t('assignmentAdmin.index.colStatus'),
    ];
    const rows = this.rows.map((r) => [
      r.game.date ?? '',
      r.game.start_time ?? '',
      r.game.league ?? '',
      r.game.home_team ?? '',
      r.game.guest_team ?? '',
      r.game.arena ?? '',
      r.game.club ?? r.assignment?.game?.club ?? '',
      this._refereeCsvName(r.assignment?.referee1),
      this._refereeCsvName(r.assignment?.referee2),
      this._refereeCsvName(r.assignment?.coach),
      this.assignmentStatusLabel(r.game.assignment_status),
    ]);

    downloadCsv('ansetzungen', headers, rows);
  }

  private _refereeCsvName(r?: RefereeAssignmentStub | null): string {
    return r ? `${r.nachname}, ${r.vorname}` : '';
  }

  // Hinweise auf andere Ansetzungen derselben Person am selben Tag (api#1050).
  // Seit #1050 sperrt ein zweiter Einsatz nicht mehr; die Ansetzung soll nur
  // sehen, worauf sie achten muss:
  //   gleiche Halle, keine Überschneidung → kein Hinweis (Turnier-Normalfall)
  //   gleiche Halle, Überschneidung       → Warnung
  //   andere/unbekannte Halle             → Hinweis, bei Überschneidung Warnung
  //
  // Zwei Quellen: Spiele, die gerade in der Liste stehen, prüft die Oberfläche
  // selbst anhand der aktuellen Auswahl, also auch ungespeichert. Für alle
  // anderen Spiele des Tages (z. B. eines anderen Ansetzers) gilt die Angabe
  // des Servers aus der Kandidatenliste.
  sameDayConflicts(row: MergedGame): SameDayConflict[] {
    const state = this.rowStates.get(row.game.id);
    if (!state) return [];

    const result: SameDayConflict[] = [];
    const visibleIds = new Set(this.rows.map((r) => r.game.id));

    for (const id of this._selectedPersonIds(row.game.id)) {
      const name = this._personName(row, state, id);

      for (const other of this.rows) {
        if (other.game.id === row.game.id) continue;
        if (other.game.date !== row.game.date) continue;
        if (!this._selectedPersonIds(other.game.id).includes(id)) continue;
        const kind = this._classifySameDay(row.game, other.game);
        if (!kind) continue;
        result.push(
          this._sameDayConflict(kind, name, this._gameDescription(other.game))
        );
      }

      // Bevorzugt die Kandidatenliste (nach jedem Speichern frisch), sonst
      // die Angabe aus der Spieleliste: Für eine gespeicherte Ansetzung ist
      // die Kandidatenliste erst nach dem Klick ins Feld geladen.
      const candidate =
        state.availableReferees.find((r) => r.id === id) ??
        state.availableCoaches.find((r) => r.id === id);
      const serverEntries =
        candidate?.same_day_assignments ??
        row.game.same_day_assignments?.[id] ??
        [];
      for (const entry of serverEntries) {
        if (entry.game_id != null && visibleIds.has(entry.game_id)) continue;
        if (entry.restricted) {
          result.push({
            severity: 'warning',
            text: this._transloco.translate(
              'assignmentAdmin.index.sameDay.restricted',
              { name }
            ),
          });
        } else if (entry.kind) {
          result.push(
            this._sameDayConflict(
              entry.kind,
              name,
              this._entryDescription(entry)
            )
          );
        }
      }
    }

    return result;
  }

  // Kurzkennzeichen im Dropdown: an welchen Anpfiffzeiten die Person an diesem
  // Tag schon eingeplant ist. Quelle ist allein die Kandidatenliste des
  // Servers; nach jedem Speichern wird sie neu geladen.
  sameDayBadge(r: RefereeAssignmentAvailable): SameDayBadge | null {
    const entries = r.same_day_assignments ?? [];
    if (entries.length === 0) return null;

    const severity: SameDaySeverity = entries.some((e) =>
      this._isOverlapKind(e.kind)
    )
      ? 'danger'
      : 'warning';
    const restricted = this._transloco.translate(
      'assignmentAdmin.index.sameDay.restrictedShort'
    );
    const label = entries
      .map((e) => (e.restricted ? restricted : (e.start_time ?? '?')))
      .join(' · ');
    const title = entries
      .map((e) => (e.restricted ? restricted : this._entryDescription(e)))
      .join('\n');
    return { severity, label, title };
  }

  private _sameDayConflict(
    kind: RefereeSameDayKind,
    name: string,
    game: string
  ): SameDayConflict {
    return {
      severity: this._isOverlapKind(kind) ? 'danger' : 'warning',
      text: this._transloco.translate(`assignmentAdmin.index.sameDay.${kind}`, {
        name,
        game,
      }),
    };
  }

  private _isOverlapKind(kind?: RefereeSameDayKind): boolean {
    return kind === 'same_arena_overlap' || kind === 'other_arena_overlap';
  }

  // Dieselbe Regel wie RefereeDayAssignments im Backend. Gleiche Halle nur,
  // wenn beide Spiele eine tragen; unbekannt zählt als anderer Ort.
  private _classifySameDay(
    a: RefereeAssignableGame,
    b: RefereeAssignableGame
  ): RefereeSameDayKind | null {
    const sameArena = a.arena_id != null && a.arena_id === b.arena_id;
    const wa = this._gameWindow(a);
    const wb = this._gameWindow(b);
    const overlap = wa && wb ? wa[0] < wb[1] && wb[0] < wa[1] : null;

    if (sameArena) {
      if (overlap === null) return 'unknown_time';
      return overlap ? 'same_arena_overlap' : null;
    }
    return overlap ? 'other_arena_overlap' : 'other_arena';
  }

  // Zeitfenster in Minuten ab Mitternacht: Anpfiff plus Spieldauer der Liga.
  private _gameWindow(g: RefereeAssignableGame): [number, number] | null {
    const m = /^(\d{1,2}):(\d{2})/.exec(g.start_time ?? '');
    if (!m) return null;
    const start = Number(m[1]) * 60 + Number(m[2]);
    const duration = g.duration_minutes ?? FALLBACK_GAME_DURATION_MINUTES;
    return [start, start + duration];
  }

  private _gameDescription(g: RefereeAssignableGame): string {
    return this._describe(
      this._gameLabel(g),
      g.start_time,
      g.arena,
      g.arena_city
    );
  }

  private _entryDescription(e: RefereeSameDayAssignment): string {
    const teams = [e.home_team, e.guest_team].filter(Boolean).join(' vs. ');
    const label = e.game_number ? `#${e.game_number} ${teams}` : teams;
    return this._describe(label, e.start_time, e.arena, e.arena_city);
  }

  private _describe(
    label: string,
    startTime?: string | null,
    arena?: string | null,
    city?: string | null
  ): string {
    // Hallennamen tragen in den Stammdaten teils Leerzeichen am Ende
    // („Kaarst-Büttgen , Kaarst"); deshalb jeden Teil trimmen.
    const clean = (parts: (string | null | undefined)[]) =>
      parts.map((p) => p?.trim()).filter((p): p is string => !!p);
    const hall = clean([arena, city]).join(', ');
    return clean([label, startTime, hall]).join(' · ');
  }

  // Name einer in dieser Zeile gewählten Person: aus den Kandidatenlisten,
  // ersatzweise aus der gespeicherten Ansetzung (Liste noch nicht geladen).
  private _personName(row: MergedGame, state: RowState, id: number): string {
    const candidate =
      state.availableReferees.find((r) => r.id === id) ??
      state.availableCoaches.find((r) => r.id === id);
    const a = row.assignment;
    const stub = [a?.referee1, a?.referee2, a?.coach].find((x) => x?.id === id);
    const person = candidate ?? stub;
    return person ? `${person.vorname} ${person.nachname}` : '';
  }

  // Befangenheits-Warnung: angesetzter Schiri/Coach ist Mitglied eines der beiden
  // Vereine, deren Mannschaften in diesem Spiel gegeneinander spielen.
  clubConflict(row: MergedGame): string | null {
    const state = this.rowStates.get(row.game.id);
    if (!state) return null;

    const clubIds = [
      row.game.home_team_club_id,
      row.game.guest_team_club_id,
    ].filter((id): id is number => id != null);
    if (clubIds.length === 0) return null;

    const names: string[] = [];
    const check = (
      refId: number | null,
      pool: RefereeAssignmentAvailable[]
    ): void => {
      if (refId == null) return;
      const ref = pool.find((r) => r.id === refId);
      if (ref?.club_id != null && clubIds.includes(ref.club_id)) {
        names.push(`${ref.vorname} ${ref.nachname}`);
      }
    };
    check(state.selectedReferee1Id, state.availableReferees);
    check(state.selectedReferee2Id, state.availableReferees);
    check(state.selectedCoachId, state.availableCoaches);

    // Vereins-Ansetzung: angesetzter Verein ist selbst einer der beiden
    // spielenden Vereine.
    if (
      state.mode === 'club' &&
      state.selectedClubId != null &&
      clubIds.includes(state.selectedClubId)
    ) {
      const c = this.clubs.find((x) => x.id === state.selectedClubId);
      if (c) names.push(c.name);
    }

    if (names.length === 0) return null;
    return this._transloco.translate('assignmentAdmin.index.clubConflict', {
      names: names.join(', '),
    });
  }

  // Vereins-Ausschlussliste: Eine gewählte Person möchte für einen der beiden
  // spielenden Vereine nicht angesetzt werden. Bewusst nur ein Hinweis, die
  // Auswahl bleibt möglich – die Begründung steht im Schiedsrichterprofil.
  exclusionConflict(row: MergedGame): string | null {
    const state = this.rowStates.get(row.game.id);
    if (!state) return null;

    const clubIds = [
      row.game.home_team_club_id,
      row.game.guest_team_club_id,
    ].filter((id): id is number => id != null);
    if (clubIds.length === 0) return null;

    const names: string[] = [];
    const check = (
      refId: number | null,
      pool: RefereeAssignmentAvailable[]
    ): void => {
      if (refId == null) return;
      const ref = pool.find((r) => r.id === refId);
      const excluded = (ref?.excluded_club_ids || []).filter(
        (id) => clubIds.includes(id) && id !== ref?.club_id
      );
      if (ref && excluded.length > 0) {
        names.push(`${ref.vorname} ${ref.nachname}`);
      }
    };
    check(state.selectedReferee1Id, state.availableReferees);
    check(state.selectedReferee2Id, state.availableReferees);
    check(state.selectedCoachId, state.availableCoaches);

    if (names.length === 0) return null;
    return this._transloco.translate(
      'assignmentAdmin.index.exclusionConflict',
      {
        names: names.join(', '),
      }
    );
  }

  // Schiri 1, Schiri 2 und Coach einer Zeile (Personen-Modus), ohne Dubletten.
  private _selectedPersonIds(gameId: number): number[] {
    const state = this.rowStates.get(gameId);
    if (!state) return [];
    const ids = [
      state.mode === 'club' ? null : state.selectedReferee1Id,
      state.mode === 'club' ? null : state.selectedReferee2Id,
      state.selectedCoachId,
    ].filter((id): id is number => id != null);
    return [...new Set(ids)];
  }

  private _gameLabel(g: RefereeAssignableGame): string {
    const teams = [g.home_team, g.guest_team].filter(Boolean).join(' vs. ');
    return g.game_number ? `#${g.game_number} ${teams}` : teams;
  }

  getState(gameId: number): RowState | undefined {
    return this.rowStates.get(gameId);
  }

  // In den Vorlagen gebraucht: Anzeigetext und bereinigtes Wählziel zur
  // Freitext-Nummer. Warum beides getrennt sein muss, steht in phone-link.ts.
  phoneText = phoneText;
  telHref = telHref;

  // Telefonnummer der aktuell in diesem Slot gewählten Person, oder null.
  //
  // Die Nummer stammt aus dem Profilabschnitt „Ansetzungsinformationen", den
  // die Schiedsrichter genau dafür ausfüllen, dass die Ansetzung sie erreicht.
  // Sie steht unter dem besetzten Feld, damit die Ansetzung die Person, die sie
  // gerade einteilt, ohne Umweg über deren Profil anrufen kann.
  //
  // Quelle ist die Auswahlliste des Spieltags, ersatzweise die gespeicherte
  // Ansetzung: Solange die Liste der Zeile nicht geladen ist (oder die Person
  // ihre Verfügbarkeit zurückgezogen hat), steht die Person dort nicht drin.
  // Bis api#1050 war das der Regelfall, weil #available tagesgleich
  // Angesetzte aus der Liste nahm.
  //
  // Der Vergleich `assigned?.id === id` ist der Riegel gegen die falsche
  // Nummer: Ohne ihn zeigte eine gewechselte Auswahl weiter die Nummer der
  // zuvor angesetzten Person. Ohne hinterlegte Nummer bleibt es bei null, damit
  // kein leerer tel:-Link entsteht.
  selectedRefereePhone(row: MergedGame, slot: RefereeSlot): string | null {
    const state = this.rowStates.get(row.game.id);
    if (!state) return null;

    const id =
      slot === 'coach'
        ? state.selectedCoachId
        : slot === 'referee2'
          ? state.selectedReferee2Id
          : state.selectedReferee1Id;
    if (id == null) return null;

    const pool =
      slot === 'coach' ? state.availableCoaches : state.availableReferees;
    const candidate = pool.find((r) => r.id === id);
    if (candidate) return phoneText(candidate.telefonnummer);

    const assignment = row.assignment;
    const assigned =
      slot === 'coach'
        ? assignment?.coach
        : slot === 'referee2'
          ? assignment?.referee2
          : assignment?.referee1;
    return assigned?.id === id ? phoneText(assigned.telefonnummer) : null;
  }

  // Umschalten zwischen „2 Schiedsrichter" und „Verein". Beim Wechsel wird die
  // jeweils andere Auswahl geleert (entweder/oder).
  setMode(gameId: number, mode: AssignmentMode): void {
    const state = this.rowStates.get(gameId);
    if (!state || state.mode === mode) return;
    state.mode = mode;
    if (mode === 'club') {
      this.clearReferee1(gameId);
      this.clearReferee2(gameId);
    } else {
      state.selectedClubId = null;
    }
    this._cdr.markForCheck();
  }

  onClubChange(): void {
    this._cdr.markForCheck();
  }

  arenaLocation(game: RefereeAssignableGame): string {
    const parts = [game.arena_postcode, game.arena_city].filter(Boolean);
    return parts.join(' ');
  }

  filteredReferees(
    gameId: number,
    query: string
  ): RefereeAssignmentAvailable[] {
    const state = this.rowStates.get(gameId);
    if (!state) return [];
    const prefiltered = state.availableReferees.filter((r) =>
      this._passesPrefilters(r)
    );
    const q = query.trim().toLowerCase();
    // Leeres Feld (z. B. beim Anklicken): vorgefilterte Liste komplett zeigen.
    if (!q) return prefiltered;
    return prefiltered.filter(
      (r) =>
        r.vorname.toLowerCase().includes(q) ||
        r.nachname.toLowerCase().includes(q)
    );
  }

  // Dropdown für Schiri 2: die Gespannpartner von Schiri 1 stehen oben, zuerst
  // die im Profil hinterlegte Nummer, dahinter die häufigsten Partner laut
  // Spielbericht. Der Rest behält die alphabetische Reihenfolge des Servers.
  // Sortiert nur um; welche Kandidaten überhaupt erscheinen, entscheidet
  // weiterhin `filteredReferees` (Vorfilter plus Suchtext) – Gespannpartner
  // sind davon nicht ausgenommen und verschwinden mit ihrer Lizenzstufe.
  partnerSortedReferees(
    gameId: number,
    query: string
  ): RefereeAssignmentAvailable[] {
    const list = this.filteredReferees(gameId, query);
    const hints = this.rowStates.get(gameId)?.partnerHints;
    if (!hints || hints.size === 0) return list;
    const pinned: RefereeAssignmentAvailable[] = [];
    const rest: RefereeAssignmentAvailable[] = [];
    list.forEach((r) => (hints.has(r.id) ? pinned : rest).push(r));
    pinned.sort(
      (a, b) => (hints.get(a.id)?.rank ?? 0) - (hints.get(b.id)?.rank ?? 0)
    );
    return [...pinned, ...rest];
  }

  // Lizenzstufen, die als Filter-Chips angeboten werden: alle in den bereits
  // geladenen Kandidatenlisten vorkommenden Stufen plus die aktuell gewählten.
  // (Bewusst aus den Daten abgeleitet, um keine zusätzliche – ggf. für Ansetzer
  // gesperrte – Lizenzstufen-API aufzurufen.)
  licenseLevelOptions(): string[] {
    const set = new Set<string>(this.selectedLicenseLevels);
    this.rowStates.forEach((s) =>
      s.availableReferees.forEach((r) => {
        if (r.lizenzstufe) set.add(r.lizenzstufe);
      })
    );
    return Array.from(set).sort();
  }

  toggleLicenseLevel(level: string): void {
    if (this.selectedLicenseLevels.has(level)) {
      this.selectedLicenseLevels.delete(level);
    } else {
      this.selectedLicenseLevels.add(level);
    }
    // Manuelle Auswahl gewinnt – beim nächsten Laden nicht wieder vorbelegen.
    this._licenseDefaultApplied = true;
    this._cdr.markForCheck();
  }

  toggleShortNotice(): void {
    this.filterShortNotice = !this.filterShortNotice;
    this._cdr.markForCheck();
  }

  // Tags, die als Filter-Chips angeboten werden: alle in den geladenen
  // Kandidatenlisten vorkommenden Tags plus die aktuell gewählten (analog zu
  // den Lizenzstufen, aus den Daten abgeleitet – kein zusätzlicher API-Call).
  tagFilterOptions(): RefereeTag[] {
    const byId = new Map<number, RefereeTag>();
    this.rowStates.forEach((s) =>
      s.availableReferees.forEach((r) =>
        (r.tags ?? []).forEach((t) => byId.set(t.id, t))
      )
    );
    return Array.from(byId.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }

  toggleTag(id: number): void {
    if (this.selectedTagIds.has(id)) {
      this.selectedTagIds.delete(id);
    } else {
      this.selectedTagIds.add(id);
    }
    this._cdr.markForCheck();
  }

  // Weiche Vorfilter (Lizenzstufe + „kurzfristig mobil"). Keine ausgewählte
  // Lizenzstufe = keine Lizenz-Einschränkung (alle anzeigen).
  private _passesPrefilters(r: RefereeAssignmentAvailable): boolean {
    if (this.filterShortNotice && !r.kurzfristig_mobil) return false;
    // Gäste tragen keine Lizenzstufe des Verbands und fielen durch jeden
    // Stufenfilter – auch durch die automatische Vorauswahl „N" an nationalen
    // Spieltagen, also genau dort, wo eine Aushilfe am ehesten gebraucht wird.
    // Sie bleiben deshalb von diesem Filter unberührt; Tags und „kurzfristig
    // mobil" sind bewusst ausgenommen, die wählt der Ansetzer selbst.
    if (this.selectedLicenseLevels.size > 0 && !r.guest) {
      // Eine gewählte Stufe matcht per Präfix: „N" trifft N1/N2/N3, „L" trifft
      // L1/L2/… – eine konkrete Stufe wie „N1" trifft weiterhin nur exakt N1.
      const level = r.lizenzstufe;
      const matches =
        !!level &&
        Array.from(this.selectedLicenseLevels).some((sel) =>
          level.startsWith(sel)
        );
      if (!matches) return false;
    }
    // Tag-Filter (ODER): mind. einer der gewählten Tags muss am Schiri hängen.
    if (this.selectedTagIds.size > 0) {
      const tagIds = (r.tags ?? []).map((t) => t.id);
      if (!tagIds.some((id) => this.selectedTagIds.has(id))) return false;
    }
    return true;
  }

  onReferee1Focus(gameId: number): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.showReferee1Dropdown = true;
    this._cdr.markForCheck();
    this._loadAvailableReferees(gameId);
  }

  onReferee2Focus(gameId: number): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.showReferee2Dropdown = true;
    this._cdr.markForCheck();
    this._loadAvailableReferees(gameId);
    // Auch ohne Klick auf Schiri 1: Eine bestehende Ansetzung bringt den Namen
    // schon mit, die Kurzliste soll auch dann oben stehen. Woher die
    // hinterlegte Nummer in diesem Fall kommt, steht in `_buildPartnerHints`.
    if (state.selectedReferee1Id != null) {
      this._loadPartnerHistory(state.selectedReferee1Id);
    }
  }

  // `force`: auch eine schon geladene oder gerade ladende Liste neu holen
  // (nach dem Speichern). Die bisherige Liste bleibt bis zur Antwort stehen,
  // damit Befangenheits- und Ausschluss-Hinweise nicht kurz verschwinden.
  private _loadAvailableReferees(gameId: number, force = false): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    if (!force && (state.loadingReferees || state.availableReferees.length > 0))
      return;
    const row = this.rows.find((r) => r.game.id === gameId);
    if (!row) return;
    state.loadingReferees = true;
    const request = ++state.refereesRequest;
    this._cdr.markForCheck();
    this._refereeService
      .adminGetAvailableReferees(row.game.date, gameId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (list) => {
          if (request !== state.refereesRequest) return;
          state.availableReferees = list;
          state.loadingReferees = false;
          // Die Zuordnung braucht die Kandidaten: Vorgezogen wird nur, wer am
          // Spieltag überhaupt zur Auswahl steht.
          state.partnerHints = this._buildPartnerHints(gameId, state);
          this._cdr.markForCheck();
        },
        error: () => {
          if (request !== state.refereesRequest) return;
          state.loadingReferees = false;
          this._cdr.markForCheck();
        },
      });
  }

  onReferee1Input(gameId: number, value: string): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.referee1Query = value;
    state.selectedReferee1Id = null;
    state.showReferee1Dropdown = true;
    // Die Auswahl ist damit verworfen, also auch der Bezugspunkt der
    // Kurzliste. Ohne das Aufräumen blieben Hervorhebung, Badge und
    // Einsatzzahlen des vorherigen Schiri 1 im Dropdown von Schiri 2 stehen.
    state.partnerHints = new Map();
    this._cdr.markForCheck();
  }

  onReferee2Input(gameId: number, value: string): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.referee2Query = value;
    state.selectedReferee2Id = null;
    state.showReferee2Dropdown = true;
    this._cdr.markForCheck();
  }

  selectReferee1(gameId: number, r: RefereeAssignmentAvailable): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.selectedReferee1Id = r.id;
    state.referee1Query = this._refereeName(r);
    state.showReferee1Dropdown = false;
    this._cdr.markForCheck();
    if (r.partner_lizenznummer && !state.selectedReferee2Id) {
      const partner = state.availableReferees.find(
        (x) => x.lizenznummer === r.partner_lizenznummer
      );
      if (partner) {
        state.selectedReferee2Id = partner.id;
        state.referee2Query = this._refereeName(partner);
        this._cdr.markForCheck();
      }
    }
    // Kurzliste für Schiri 2 vorbereiten: Die hinterlegte Nummer lässt sich
    // sofort auflösen, die Historie kommt nach.
    state.partnerHints = this._buildPartnerHints(gameId, state);
    this._loadPartnerHistory(r.id);
  }

  selectReferee2(gameId: number, r: RefereeAssignmentAvailable): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.selectedReferee2Id = r.id;
    state.referee2Query = this._refereeName(r);
    state.showReferee2Dropdown = false;
    this._cdr.markForCheck();
  }

  clearReferee1(gameId: number): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.selectedReferee1Id = null;
    state.referee1Query = '';
    state.showReferee1Dropdown = false;
    // Ohne Schiri 1 gibt es keinen Bezugspunkt für die Kurzliste.
    state.partnerHints = new Map();
    this._cdr.markForCheck();
  }

  clearReferee2(gameId: number): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.selectedReferee2Id = null;
    state.referee2Query = '';
    state.showReferee2Dropdown = false;
    this._cdr.markForCheck();
  }

  onReferee1Blur(gameId: number): void {
    setTimeout(() => {
      const state = this.rowStates.get(gameId);
      if (!state) return;
      state.showReferee1Dropdown = false;
      if (!state.selectedReferee1Id) {
        state.referee1Query = '';
      } else {
        const r = state.availableReferees.find(
          (x) => x.id === state.selectedReferee1Id
        );
        if (r) state.referee1Query = this._refereeName(r);
      }
      this._cdr.markForCheck();
    }, 200);
  }

  onReferee2Blur(gameId: number): void {
    setTimeout(() => {
      const state = this.rowStates.get(gameId);
      if (!state) return;
      state.showReferee2Dropdown = false;
      if (!state.selectedReferee2Id) {
        state.referee2Query = '';
      } else {
        const r = state.availableReferees.find(
          (x) => x.id === state.selectedReferee2Id
        );
        if (r) state.referee2Query = this._refereeName(r);
      }
      this._cdr.markForCheck();
    }, 200);
  }

  filteredCoaches(gameId: number, query: string): RefereeAssignmentAvailable[] {
    const state = this.rowStates.get(gameId);
    if (!state) return [];
    const q = query.trim().toLowerCase();
    // Leeres Feld (z. B. beim Anklicken): verfügbare Coaches komplett zeigen.
    if (!q) return state.availableCoaches;
    return state.availableCoaches.filter(
      (r) =>
        r.vorname.toLowerCase().includes(q) ||
        r.nachname.toLowerCase().includes(q)
    );
  }

  onCoachFocus(gameId: number): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.showCoachDropdown = true;
    this._cdr.markForCheck();
    this._loadAvailableCoaches(gameId);
  }

  private _loadAvailableCoaches(gameId: number, force = false): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    if (!force && (state.loadingCoaches || state.availableCoaches.length > 0))
      return;
    const row = this.rows.find((r) => r.game.id === gameId);
    if (!row) return;
    state.loadingCoaches = true;
    const request = ++state.coachesRequest;
    this._cdr.markForCheck();
    this._refereeService
      .adminGetAvailableCoaches(row.game.date, gameId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (list) => {
          if (request !== state.coachesRequest) return;
          state.availableCoaches = list;
          state.loadingCoaches = false;
          this._cdr.markForCheck();
        },
        error: () => {
          if (request !== state.coachesRequest) return;
          state.loadingCoaches = false;
          this._cdr.markForCheck();
        },
      });
  }

  onCoachInput(gameId: number, value: string): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.coachQuery = value;
    state.selectedCoachId = null;
    state.showCoachDropdown = true;
    this._cdr.markForCheck();
  }

  selectCoach(gameId: number, r: RefereeAssignmentAvailable): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.selectedCoachId = r.id;
    state.coachQuery = this._refereeName(r);
    state.showCoachDropdown = false;
    this._cdr.markForCheck();
  }

  clearCoach(gameId: number): void {
    const state = this.rowStates.get(gameId);
    if (!state) return;
    state.selectedCoachId = null;
    state.coachQuery = '';
    state.showCoachDropdown = false;
    this._cdr.markForCheck();
  }

  onCoachBlur(gameId: number): void {
    setTimeout(() => {
      const state = this.rowStates.get(gameId);
      if (!state) return;
      state.showCoachDropdown = false;
      if (!state.selectedCoachId) {
        state.coachQuery = '';
      } else {
        const r = state.availableCoaches.find(
          (x) => x.id === state.selectedCoachId
        );
        if (r) state.coachQuery = this._refereeName(r);
      }
      this._cdr.markForCheck();
    }, 200);
  }

  // Die Kandidatenlisten tragen die anderen Ansetzungen des Tages. Nach dem
  // Speichern sind sie für alle Zeilen dieses Datums veraltet. Bis #1050 lud
  // jede Zeile ihre Liste nur einmal; früher und später geöffnete Zeilen
  // widersprachen sich dann. Geladene oder gerade ladende Listen werden sofort
  // neu geholt (eine ältere Antwort verwirft der Zähler im Ladeweg), nie
  // geladene laden beim ersten Öffnen ohnehin frisch.
  private _invalidateCandidateLists(date: string): void {
    for (const r of this.rows) {
      if (r.game.date !== date) continue;
      const st = this.rowStates.get(r.game.id);
      if (!st) continue;
      if (st.availableReferees.length > 0 || st.loadingReferees) {
        this._loadAvailableReferees(r.game.id, true);
      }
      if (st.availableCoaches.length > 0 || st.loadingCoaches) {
        this._loadAvailableCoaches(r.game.id, true);
      }
    }
  }

  save(row: MergedGame): void {
    const state = this.rowStates.get(row.game.id);
    if (!state || state.saving) return;

    // Im Vereins-Modus muss ein Verein gewählt sein – sonst würde eine leere
    // Ansetzung gespeichert. Klar zurückmelden statt still zu speichern.
    if (state.mode === 'club' && state.selectedClubId == null) {
      this._notificationService.error(
        this._transloco.translate('assignmentAdmin.notifications.clubRequired'),
        { autoClose: true, keepAfterRouteChange: false }
      );
      return;
    }

    state.saving = true;
    this._cdr.markForCheck();

    const data =
      state.mode === 'club'
        ? {
            game_id: row.game.id,
            club_id: state.selectedClubId,
            referee1_id: null,
            referee2_id: null,
            coach_id: state.selectedCoachId,
          }
        : {
            game_id: row.game.id,
            referee1_id: state.selectedReferee1Id,
            referee2_id: state.selectedReferee2Id,
            club_id: null,
            coach_id: state.selectedCoachId,
          };

    const call = row.assignment
      ? this._refereeService.adminUpdateAssignment(row.assignment.id, data)
      : this._refereeService.adminCreateAssignment(data);

    call.pipe(takeUntil(this._destroy$)).subscribe({
      next: (saved) => {
        row.assignment = saved;
        row.game.assignment_id = saved.id;
        row.game.assignment_status = saved.status;
        state.saving = false;
        this._invalidateCandidateLists(row.game.date);
        this._cdr.markForCheck();
        this._notificationService.success(
          this._transloco.translate('assignmentAdmin.notifications.saved'),
          {
            autoClose: true,
            keepAfterRouteChange: false,
          }
        );
      },
      error: () => {
        state.saving = false;
        this._cdr.markForCheck();
      },
    });
  }

  notify(row: MergedGame): void {
    if (!row.assignment) return;
    const state = this.rowStates.get(row.game.id);
    if (!state || state.notifying) return;
    state.notifying = true;
    this._cdr.markForCheck();

    this._refereeService
      .adminNotifyAssignment(row.assignment.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          row.assignment = updated;
          state.notifying = false;
          this._cdr.markForCheck();
          this._notificationService.success(
            this._transloco.translate('assignmentAdmin.notifications.notified'),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: () => {
          state.notifying = false;
          this._cdr.markForCheck();
          this._notificationService.error(
            this._transloco.translate(
              'assignmentAdmin.notifications.notifyError'
            ),
            {
              autoClose: false,
              keepAfterRouteChange: false,
            }
          );
        },
      });
  }

  publish(row: MergedGame): void {
    if (!row.assignment) return;
    const state = this.rowStates.get(row.game.id);
    if (!state || state.publishing) return;
    state.publishing = true;
    this._cdr.markForCheck();

    this._refereeService
      .adminPublishAssignment(row.assignment.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (saved) => {
          row.assignment = saved;
          row.game.assignment_status = saved.status;
          state.publishing = false;
          this._cdr.markForCheck();
          this._notificationService.success(
            this._transloco.translate(
              'assignmentAdmin.notifications.published'
            ),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: () => {
          state.publishing = false;
          this._cdr.markForCheck();
          this._notificationService.error(
            this._transloco.translate(
              'assignmentAdmin.notifications.publishError'
            ),
            {
              autoClose: false,
              keepAfterRouteChange: false,
            }
          );
        },
      });
  }

  // Zusätzliche Spielinformationen für das Gespann

  hasNotes(row: MergedGame): boolean {
    return !!row.game.referee_notes?.trim();
  }

  toggleNotes(row: MergedGame): void {
    // Solange ein Speichern läuft, nicht auf eine andere Zeile umschalten: Der
    // Editor-Zustand ist zeilenübergreifend, ein dort begonnener Entwurf ginge
    // beim Eintreffen der Antwort verloren.
    if (this.notesSavingGameId != null) return;
    if (this.notesOpenGameId === row.game.id) {
      this.cancelNotes();
      return;
    }
    this.notesOpenGameId = row.game.id;
    this.notesDraft = row.game.referee_notes ?? '';
    this._cdr.markForCheck();
  }

  cancelNotes(): void {
    this.notesOpenGameId = null;
    this.notesDraft = '';
    this._cdr.markForCheck();
  }

  onNotesInput(value: string): void {
    this.notesDraft = value;
  }

  saveNotes(row: MergedGame): void {
    if (this.notesSavingGameId != null) return;
    this.notesSavingGameId = row.game.id;
    this._cdr.markForCheck();

    this._refereeService
      .adminUpdateGameRefereeNotes(row.game.id, this.notesDraft)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (saved) => {
          row.game.referee_notes = saved.referee_notes;
          row.game.referee_notes_updated_at = saved.referee_notes_updated_at;
          row.game.referee_notes_updated_by_name =
            saved.referee_notes_updated_by_name;
          this.notesSavingGameId = null;
          // Nur schließen, wenn noch dieselbe Zeile offen ist.
          if (this.notesOpenGameId === row.game.id) {
            this.notesOpenGameId = null;
            this.notesDraft = '';
          }
          this._cdr.markForCheck();
          this._notificationService.success(
            this._transloco.translate(
              'assignmentAdmin.notifications.notesSaved'
            ),
            { autoClose: true, keepAfterRouteChange: false }
          );
        },
        error: () => {
          this.notesSavingGameId = null;
          this._cdr.markForCheck();
        },
      });
  }

  assignmentStatusLabel(status?: string | null): string {
    if (!status)
      return this._transloco.translate('assignmentAdmin.index.statusOpen');
    return status === 'published'
      ? this._transloco.translate('assignmentAdmin.index.statusPublished')
      : this._transloco.translate('assignmentAdmin.index.statusDraft');
  }

  assignmentStatusClass(status?: string | null): string {
    if (!status) return 'bg-gray-100 text-gray-500';
    return status === 'published'
      ? 'bg-green-100 text-green-800'
      : 'bg-yellow-100 text-yellow-800';
  }

  // Aufgerufen von (activeChange) der Reiterleiste, auch beim ersten
  // Aufloesen; dann stimmt activeTab schon und es passiert nichts.
  setTab(id: string): void {
    const tab: AssignmentTab = id === 'verlauf' ? 'verlauf' : 'offen';
    if (tab === this.activeTab) return;

    this._tabDates[this.activeTab] = {
      from: this.filterDateFrom,
      to: this.filterDateTo,
    };
    this.activeTab = tab;
    this.filterDateFrom = this._tabDates[tab].from;
    this.filterDateTo = this._tabDates[tab].to;
    // Ein Wechsel ueber die Adresse (Link mit ?reiter=) kommt ohne
    // Template-Ereignis, das die OnPush-Ansicht markieren wuerde.
    this._cdr.markForCheck();
    this._load();
  }

  // Verlauf = alle geladenen Ansetzungen des gewählten Zeitraums, neueste
  // zuerst. Read-only; die Eingrenzung übernimmt allein der Datumsfilter, der
  // im Verlaufs-Tab standardmäßig bis heute zurückblickt.
  get historyRows(): RefereeAssignment[] {
    return this._assignments
      .filter((a) => a.game)
      .sort((x, y) => (y.game?.date ?? '').localeCompare(x.game?.date ?? ''));
  }

  // Wer das Spiel in diesem Slot geleitet hat. Vorrang hat der Spielbericht,
  // denn die tatsächliche Besetzung weicht von der Ansetzung ab, sobald jemand
  // getauscht wurde. Fehlt der Bericht (noch nicht ausgefüllt), zeigen wir die
  // Ansetzung und kennzeichnen das.
  historyOfficial(
    assignment: RefereeAssignment,
    slot: number
  ): HistoryOfficial | null {
    const official = assignment.officials?.[slot];
    if (official?.name) return { name: official.name, source: 'report' };

    const assigned = slot === 0 ? assignment.referee1 : assignment.referee2;
    if (assigned) {
      return {
        name: `${assigned.nachname}, ${assigned.vorname}`,
        source: 'assignment',
      };
    }

    // Vereinsansetzung ohne Bericht: der Verein stellt beide Schiedsrichter,
    // deshalb steht sein Name einmal im ersten Slot.
    if (slot === 0 && assignment.club) {
      return { name: assignment.club.name, source: 'club' };
    }

    return null;
  }

  assignmentRefereeName(stub?: RefereeAssignmentStub | null): string {
    return stub ? `${stub.nachname}, ${stub.vorname}` : '–';
  }

  // CSV-Export des Verlaufs, über denselben Helfer wie der Export der offenen
  // Spiele (Semikolon + UTF-8-BOM, damit Excel Umlaute korrekt darstellt).
  exportHistoryCsv(): void {
    const history = this.historyRows;
    if (history.length === 0) return;

    const t = (key: string) => this._transloco.translate(key);
    const headers = [
      t('assignmentAdmin.index.colDate'),
      t('assignmentAdmin.index.colLeague'),
      t('assignmentAdmin.index.csvHome'),
      t('assignmentAdmin.index.csvGuest'),
      t('assignmentAdmin.index.colReferee1'),
      t('assignmentAdmin.index.colReferee2'),
      t('assignmentAdmin.index.colCoach'),
      t('assignmentAdmin.index.colResult'),
    ];
    const rows = history.map((a) => [
      a.game?.date ?? '',
      a.game?.league ?? '',
      a.game?.home_team ?? '',
      a.game?.guest_team ?? '',
      this._historyCsvOfficial(a, 0),
      this._historyCsvOfficial(a, 1),
      this._refereeCsvName(a.coach),
      a.game?.result ?? '',
    ]);

    downloadCsv('ansetzungen-verlauf', headers, rows);
  }

  // Im CSV wird die Herkunft mitgeführt, sonst ließe sich eine ersatzweise
  // angezeigte Ansetzung nicht von einem echten Einsatz unterscheiden.
  private _historyCsvOfficial(
    assignment: RefereeAssignment,
    slot: number
  ): string {
    const official = this.historyOfficial(assignment, slot);
    if (!official) return '';
    if (official.source === 'report') return official.name;
    return `${official.name} (${this._transloco.translate(
      official.source === 'club'
        ? 'assignmentAdmin.index.historySourceClub'
        : 'assignmentAdmin.index.historySourceAssignment'
    )})`;
  }

  // Der Klammerzusatz ist die Lizenzstufe – ein Gast hat im Regelfall keine,
  // und ohne Zusatz wäre eine gesetzte Gast-Ansetzung im geschlossenen Feld
  // von jeder anderen nicht zu unterscheiden (das Kennzeichen der Auswahlliste
  // ist dann ja weg). Deshalb steht dort „Gast".
  //
  // Beides und nicht das eine oder das andere: „Gast trägt keine Lizenzstufe"
  // ist Konvention, keine Invariante – die Spalte ist ein freies Feld ohne
  // Kopplung an das Kennzeichen, und ein zum Gast umgestellter Altbestand
  // behält seine Stufe. Als Entweder-oder verlor genau der sein Kennzeichen.
  private _refereeName(r: {
    vorname: string;
    nachname: string;
    lizenzstufe?: string;
    guest?: boolean;
  }): string {
    const suffix = [
      r.lizenzstufe,
      r.guest
        ? this._transloco.translate('assignmentAdmin.index.guestBadge')
        : null,
    ]
      .filter(Boolean)
      .join(', ');
    return `${r.nachname}, ${r.vorname}${suffix ? ' (' + suffix + ')' : ''}`;
  }

  private _load(): void {
    this.loading = true;
    // Beide Anfragen nutzen denselben Zeitraum. Dass der Verlauf trotzdem
    // vergangene Ansetzungen findet, sorgt die Tab-abhängige Vorbelegung der
    // Datumsgrenzen (siehe _tabDates), nicht ein Sonderfall beim Laden.
    const filters = {
      season_id: this.filterSeasonId || undefined,
      date_from: this.filterDateFrom || undefined,
      date_to: this.filterDateTo || undefined,
    };

    // Der Verlauf braucht nur die Ansetzungen. Die ansetzbaren Spiele bewusst
    // NICHT nachladen: mit dem Rückblick-Zeitraum lieferte die Abfrage einen
    // anderen Spielbestand, und _buildRows würde die Zeilenzustände der offenen
    // Spiele verwerfen – samt der dort noch nicht gespeicherten Schiri-Auswahl.
    const games$ =
      this.activeTab === 'verlauf'
        ? of(null)
        : this._refereeService.adminGetAssignableGames(filters);

    forkJoin({
      games: games$,
      assignments: this._refereeService.adminGetAssignments(filters),
    })
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: ({ games, assignments }) => {
          this._assignments = assignments;
          if (games) this._buildRows(games);
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this._cdr.markForCheck();
          this._notificationService.error(
            this._transloco.translate(
              'assignmentAdmin.notifications.loadError'
            ),
            { autoClose: false, keepAfterRouteChange: false }
          );
        },
      });
  }

  private _buildRows(games: RefereeAssignableGame[]): void {
    const assignmentMap = new Map<number, RefereeAssignment>();
    this._assignments.forEach((a) => {
      if (a.game_id) assignmentMap.set(a.game_id, a);
    });

    this.rows = games.map((g) => ({
      game: g,
      assignment: assignmentMap.get(g.id) ?? null,
    }));

    // Lizenz-Vorauswahl: Sind ausschließlich Bundesspiele (FD) in der Liste,
    // auf N-Lizenz vorbelegen. Sonst keine Vorauswahl (alle Stufen). Nur einmal
    // und nur, solange der Ansetzer nicht selbst eine Auswahl getroffen hat.
    if (!this._licenseDefaultApplied && this.rows.length > 0) {
      if (this.rows.every((r) => r.game.national)) {
        this.selectedLicenseLevels = new Set(['N']);
      }
      this._licenseDefaultApplied = true;
    }

    const existingIds = new Set(this.rowStates.keys());
    this.rows.forEach((r) => {
      if (!existingIds.has(r.game.id)) {
        this.rowStates.set(r.game.id, this._createRowState(r.assignment));
      }
    });
    existingIds.forEach((id) => {
      if (!this.rows.some((r) => r.game.id === id)) {
        this.rowStates.delete(id);
      }
    });
  }

  // Gespann-Historie einer Person. Je Schiri-PK genau eine Anfrage; das Ergebnis
  // gilt für alle Zeilen und wird nach dem Eintreffen in die betroffenen
  // Zeilen übernommen.
  private _loadPartnerHistory(refereeId: number): void {
    if (
      this._partnerHistory.has(refereeId) ||
      this._partnerHistoryLoading.has(refereeId)
    ) {
      return;
    }
    this._partnerHistoryLoading.add(refereeId);
    this._refereeService
      .adminGetRefereePartners(refereeId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (data) => {
          this._partnerHistoryLoading.delete(refereeId);
          this._partnerHistory.set(refereeId, data.partners);
          this._refreshPartnerHints(refereeId);
          this._cdr.markForCheck();
        },
        error: (err: HttpErrorResponse) => {
          // Die Kurzliste ist Beiwerk: Ohne Historie bleibt die alphabetische
          // Liste stehen und die im Profil hinterlegte Nummer wird weiterhin
          // vorgezogen (sie kommt aus der Kandidatenliste bzw. der Ansetzung).
          // Gemeldet wird deshalb nichts, der ErrorInterceptor lässt diesen
          // Endpunkt eigens durch.
          this._partnerHistoryLoading.delete(refereeId);
          // Nur Status und PK in die Konsole, nicht das Fehlerobjekt: Sentry
          // legt console-Aufrufe als Wegmarken ab und serialisiert deren
          // Argumente mehrere Ebenen tief, ein HttpErrorResponse trägt in
          // .error den geparsten Antwortkörper (#230).
          console.error(
            `Gespann-Historie nicht geladen (${err.status}): Schiri ${refereeId}`
          );
          // 403/404 sind strukturell (keine Zuständigkeit für die Person bzw.
          // zusammengeführtes Profil) und ändern sich in dieser Sitzung nicht:
          // leerer Eintrag, damit kein Fokuswechsel es erneut versucht. Alles
          // andere ist vorübergehend (5xx, kein Netz) und darf nicht dauerhaft
          // gecacht werden, sonst fehlt die Kurzliste dieser Person bis zum
          // Verlassen der Ansicht. Der nächste Fokuswechsel versucht es dann
          // neu – wie beim Laden der Kandidatenliste darüber.
          if (err.status === 403 || err.status === 404) {
            this._partnerHistory.set(refereeId, []);
          }
        },
      });
  }

  // Neu eingetroffene Historie in alle Zeilen übernehmen, die diese Person als
  // Schiri 1 führen.
  private _refreshPartnerHints(refereeId: number): void {
    this.rowStates.forEach((state, gameId) => {
      if (state.selectedReferee1Id !== refereeId) return;
      state.partnerHints = this._buildPartnerHints(gameId, state);
    });
  }

  // Ordnet die Kandidaten des Spieltags den Gespannpartnern von Schiri 1 zu.
  // Zuerst die im Profil hinterlegte Nummer – sie ist die ausdrückliche Angabe
  // der Person, die Historie nur eine Beobachtung –, dahinter die häufigsten
  // Partner in der Reihenfolge des Servers (laufende Saison vor Gesamtzahl).
  private _buildPartnerHints(
    gameId: number,
    state: RowState
  ): Map<number, PartnerHint> {
    const hints = new Map<number, PartnerHint>();
    const referee1Id = state.selectedReferee1Id;
    if (referee1Id == null) return hints;

    const history = this._partnerHistory.get(referee1Id) ?? [];
    const historyById = new Map(history.map((p) => [p.referee_id, p]));
    const candidateIds = new Set(state.availableReferees.map((r) => r.id));

    // Schiri 1 steht nicht zwangsläufig in der Kandidatenliste: Der Server
    // nimmt tagesgleich schon angesetzte Personen heraus, also auch das
    // Gespann dieses Spiels selbst (Pokalspiele ausgenommen). Bei einer
    // bestehenden Ansetzung kommt die hinterlegte Nummer daher aus der
    // Ansetzung, sonst fiele die Kurzliste genau dort aus, wo sie am meisten
    // hilft.
    const referee1 =
      state.availableReferees.find((r) => r.id === referee1Id) ??
      this.rows.find((row) => row.game.id === gameId)?.assignment?.referee1;
    const declaredNumber = referee1?.partner_lizenznummer ?? null;
    const declaredId = declaredNumber
      ? (state.availableReferees.find((r) => r.lizenznummer === declaredNumber)
          ?.id ?? null)
      : null;

    let rank = 0;
    if (declaredId != null && declaredId !== referee1Id) {
      const entry = historyById.get(declaredId);
      hints.set(declaredId, {
        rank: rank++,
        declared: true,
        gamesTotal: entry?.games_total ?? 0,
        gamesCurrentSeason: entry?.games_current_season ?? 0,
      });
    }
    history.forEach((p) => {
      // Vorgezogen wird nur, wer am Spieltag überhaupt zur Auswahl steht.
      if (p.referee_id === referee1Id) return;
      if (hints.has(p.referee_id) || !candidateIds.has(p.referee_id)) return;
      if (rank >= MAX_PARTNER_SUGGESTIONS) return;
      hints.set(p.referee_id, {
        rank: rank++,
        declared: false,
        gamesTotal: p.games_total,
        gamesCurrentSeason: p.games_current_season,
      });
    });
    return hints;
  }

  private _createRowState(assignment: RefereeAssignment | null): RowState {
    const ref1 = assignment?.referee1 ?? null;
    const ref2 = assignment?.referee2 ?? null;
    const coach = assignment?.coach ?? null;
    const club = assignment?.club ?? null;
    return {
      mode: club ? 'club' : 'referees',
      referee1Query: ref1 ? this._refereeName(ref1) : '',
      referee2Query: ref2 ? this._refereeName(ref2) : '',
      coachQuery: coach ? this._refereeName(coach) : '',
      selectedReferee1Id: ref1?.id ?? null,
      selectedReferee2Id: ref2?.id ?? null,
      selectedCoachId: coach?.id ?? null,
      selectedClubId: club?.id ?? null,
      showReferee1Dropdown: false,
      showReferee2Dropdown: false,
      showCoachDropdown: false,
      availableReferees: [],
      availableCoaches: [],
      partnerHints: new Map(),
      loadingReferees: false,
      loadingCoaches: false,
      refereesRequest: 0,
      coachesRequest: 0,
      saving: false,
      notifying: false,
      publishing: false,
    };
  }
}
