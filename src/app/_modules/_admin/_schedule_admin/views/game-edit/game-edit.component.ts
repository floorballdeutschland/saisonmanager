import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnInit,
  Output,
  ChangeDetectionStrategy,
  ElementRef,
  ViewChild,
} from '@angular/core';
import {
  Arena,
  Club,
  Game,
  GamedayWithGames,
  GameInput,
  Team,
} from '@floorball/types';
import {
  GameAfterKickoffAttrs,
  GameSchedulingConflict,
  GameService,
  NotificationService,
} from '@floorball/core';
import { TranslocoService } from '@jsverse/transloco';

@Component({
  selector: 'fb-game-edit',
  templateUrl: './game-edit.component.html',
  styleUrls: ['./game-edit.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class GameEditComponent implements OnInit, OnChanges {
  @Input()
  first!: boolean;

  @Input()
  existingGame?: Game;

  @Input()
  allGameDays?: GamedayWithGames[];

  @Input()
  teams!: Team[];

  gameDayOptions: { id: number | undefined; label: string }[] = [];
  dependencyGameOptions: { id: number | undefined; label: string }[] = [];

  @Input()
  gameDayId!: number;

  @Input()
  clubs!: Club[];

  @Input()
  arenas!: Arena[];

  // Steuert, ob die Option „durch Ansetzer*in" angeboten wird (Personenebene des
  // LV bzw. national/FD immer aktiv). Default aus, damit ohne Kontext nichts
  // angeboten wird.
  @Input()
  refereeAssignmentEnabled = false;

  // Verbandsoption „Standardmäßig durch Ansetzer*in" – Vorbelegung für neue Spiele.
  @Input()
  personLevelAssignmentDefault = false;

  @Output()
  refreshSchedule = new EventEmitter<void>();

  game!: GameInput;
  hasNotice = false;

  // Von der SBK festgesetztes Ergebnis der kampflosen Wertung. `null` heisst
  // „nicht festgesetzt" und damit Liga-Vorgabe -- deshalb nicht 0, das waere
  // ein ausdrueckliches 0:0. Die Felder haengen nicht an `game`, weil sie ueber
  // einen eigenen Weg gespeichert werden und nicht am Formular-Absenden
  // mitfahren sollen.
  forfaitHomeGoals: number | null = null;
  forfaitGuestGoals: number | null = null;
  hasGameDependencies = false;
  hasMoveGameDay = false;
  // Aktionsmenue der Zeile (Wertung, Loeschen, Spieltag, Playoff). Frueher ein
  // Checkbox-Trick ohne Zustand; jetzt hier, damit jeder Eintrag es schliesst.
  menuOpen = false;
  @ViewChild('menuToggle') menuToggle?: ElementRef<HTMLButtonElement>;
  processing = false;
  conflicts: GameSchedulingConflict[] = [];

  // Die Markierung stand bis August 2026 als fester Text im Freitextfeld und
  // schloss damit einen echten Freitext aus. Seit #403 ist sie ein eigenes Feld,
  // beide Angaben stehen nebeneinander.
  get isPersonLevelAssignment(): boolean {
    return this.game?.person_level_assignment ?? false;
  }

  togglePersonLevelAssignment(): void {
    this.game.person_level_assignment = !this.isPersonLevelAssignment;
    this._personLevelTouched = true;
    this._cdr.markForCheck();
  }

  // Sobald die Markierung von Hand gesetzt wurde, darf die Verbands-
  // Voreinstellung sie nicht mehr überschreiben.
  private _personLevelTouched = false;

  constructor(
    private _gameService: GameService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {
    this.newGame();
  }

  ngOnInit(): void {
    if (this.existingGame) {
      this.resetGame();
    }
    this._refreshSelectOptions();
  }

  ngOnChanges(): void {
    this._refreshSelectOptions();
    this._applyPersonLevelDefault();
  }

  // Die Verbandsoption „Standardmäßig durch Ansetzer*in" kann erst greifen, wenn
  // der Input da ist: newGame() läuft im Konstruktor, die Ligadaten kommen
  // asynchron aus additional_references. Ohne diesen Nachzug bliebe die
  // Markierung an einem neuen Spiel immer aus – und weil die Maske das Feld
  // beim Speichern trotzdem mitschickt, käme auch die serverseitige
  // Voreinstellung nicht mehr zum Zug.
  //
  // Nur für ein noch nicht angelegtes Spiel und nur, solange niemand den Knopf
  // angefasst hat: eine bewusst entfernte Markierung darf nicht zurückkehren.
  private _applyPersonLevelDefault(): void {
    if (this.existingGame || this._personLevelTouched) return;

    this.game.person_level_assignment = this.personLevelAssignmentDefault;
  }

  // Spieltage und Bezugsspiele tragen zusammengesetzte Beschriftungen, die das
  // Suchfeld nicht selbst bilden kann. Einmal je Eingabe-Aenderung berechnet,
  // nicht als Getter: ein neues Array pro Change-Detection wuerde die
  // Trefferliste bei jedem Durchlauf neu aufbauen.
  private _refreshSelectOptions(): void {
    const dayLabel = this._transloco.translate(
      'scheduleAdmin.gameEdit.gameDay'
    );
    this.gameDayOptions = (this.allGameDays ?? []).map((day) => ({
      id: day.id,
      label: day.date
        ? `${dayLabel} ${day.number} – ${day.date}`
        : `${dayLabel} ${day.number}`,
    }));

    const gameLabel = this._transloco.translate(
      'scheduleAdmin.gameEdit.gameFallback'
    );
    this.dependencyGameOptions = (this.allGameDays ?? [])
      .flatMap((day) => day.games ?? [])
      .filter((g) => g.id !== this.game.id)
      .map((g) => {
        const series = g.series_title || gameLabel;
        const number =
          g.series_title && g.series_number ? ` ${g.series_number}` : '';
        return {
          id: g.id,
          label:
            `${series}${number} Nr.${g.game_number}, ` +
            `(${g.home_team_name} - ${g.guest_team_name}), #${g.id}`,
        };
      });
  }

  public resetGame() {
    if (this.existingGame) {
      this.game.id = this.existingGame.id;
      this.game.game_day_id = this.gameDayId;
      this.game.game_number = this.existingGame.game_number;
      this.game.forfait = this.existingGame.forfait;
      this.forfaitHomeGoals = this.existingGame.forfait_home_goals ?? null;
      this.forfaitGuestGoals = this.existingGame.forfait_guest_goals ?? null;
      this.game.start_time = this.existingGame.start_time;
      this.game.home_team_id = this.existingGame.home_team_id;
      this.game.guest_team_id = this.existingGame.guest_team_id;
      this.game.nominated_referee_string = this.existingGame.nominated_referees;
      this.game.person_level_assignment =
        this.existingGame.person_level_assignment ?? false;
      this.game.notice_type = this.existingGame.notice_type;
      this.game.notice_string = this.existingGame.notice_string;

      this.hasNotice = !(
        this.game.notice_type === '' || this.game.notice_type === null
      );

      this.game.group_identifier = this.existingGame.group_identifier;
      this.game.series_title = this.existingGame.series_title;
      this.game.series_number = this.existingGame.series_number;
      this.game.decides_place = this.existingGame.decides_place ?? null;
      this.game.home_team_filling_rule =
        this.existingGame.home_team_filling_rule;
      this.game.home_team_filling_parameter =
        this.existingGame.home_team_filling_parameter;
      this.game.guest_team_filling_rule =
        this.existingGame.guest_team_filling_rule;
      this.game.guest_team_filling_parameter =
        this.existingGame.guest_team_filling_parameter;

      this.hasGameDependencies = !(
        this.game.series_title === null &&
        this.game.series_number === null &&
        this.game.decides_place === null &&
        this.game.group_identifier === null &&
        this.game.home_team_filling_rule === null &&
        this.game.home_team_filling_parameter === null &&
        this.game.guest_team_filling_rule === null &&
        this.game.guest_team_filling_parameter === null
      );
    }

    this.hasMoveGameDay = false;
    this.processing = false;
    // Alte Konfliktwarnung verwerfen, damit sie nach erfolgreichem Speichern/
    // Zurücksetzen nicht fälschlich stehen bleibt.
    this.conflicts = [];
    this._cdr.markForCheck();
  }

  // --- Platzierungsspiel (api#998) ---------------------------------------
  //
  // „Entscheidet Platz" gibt es nur bei Spielen ohne Gruppe. Die Gruppen-
  // Auswahl lieferte für „ohne Gruppe" früher den Text "null" (api#1044).
  public get isGroupGame(): boolean {
    const group = this.game?.group_identifier;
    return !!group && group !== 'null';
  }

  // Vorschlag aus dem Rundentitel. Gespeichert wird er nie von selbst, nur
  // wenn ihn jemand übernimmt.
  public get decidesPlaceSuggestion(): number | null {
    return GameEditComponent.placeFromSeriesTitle(this.game?.series_title);
  }

  public static placeFromSeriesTitle(title?: string | null): number | null {
    const text = (title ?? '').trim();
    if (!text) return null;
    if (/^(das\s+)?finale$/i.test(text) || /^endspiel$/i.test(text)) return 1;
    if (/^kleines\s+finale$/i.test(text)) return 3;
    const match = /platz\s*(\d{1,2})/i.exec(text);
    if (match) {
      const place = Number(match[1]);
      return place > 0 ? place : null;
    }
    return null;
  }

  public applyDecidesPlaceSuggestion(): void {
    const suggestion = this.decidesPlaceSuggestion;
    if (suggestion) this.game.decides_place = suggestion;
  }

  // Ein leeres Feld, 0 oder ein Gruppenspiel heißen „keiner"; die API lehnt
  // einen Platz bei einem Gruppenspiel ab.
  private decidesPlaceForSave(): number | null {
    if (this.isGroupGame) return null;
    return GameEditComponent.normalizePlace(this.game.decides_place);
  }

  public static normalizePlace(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const place = Number(value);
    return Number.isInteger(place) && place > 0 ? place : null;
  }

  public newGame() {
    // Frisches Formular: die Verbands-Voreinstellung darf wieder greifen.
    this._personLevelTouched = false;
    this.game = {
      game_day_id: this.gameDayId,
      game_number: '',
      start_time: '',
      home_team_id: 0,
      guest_team_id: 0,
      forfait: 0,
      nominated_referee_string: '',
      // Verbandsoption „Standardmäßig durch Ansetzer*in": neue Spiele kommen
      // bereits markiert in die Maske, damit sichtbar ist, was gespeichert wird.
      // Der Server setzt dieselbe Voreinstellung noch einmal für Wege, die das
      // Feld gar nicht mitschicken (Spielplan-Import).
      person_level_assignment: this.personLevelAssignmentDefault,
      notice_type: '',
      notice_string: '',
      group_identifier: null,
      series_title: null,
      series_number: null,
      decides_place: null,
      home_team_filling_rule: null,
      home_team_filling_parameter: null,
      guest_team_filling_rule: null,
      guest_team_filling_parameter: null,
    };

    this._cdr.markForCheck();
  }

  public hasChanges() {
    if (!this.existingGame) {
      return false;
    }

    return (
      this._otherFieldsChanged() ||
      this._decidesPlaceChanged() ||
      this._groupChanged() ||
      this._seriesChanged()
    );
  }

  // Speichern ist bei angepfiffenen Spielen gesperrt: Anpfiff, Teams und
  // Autobelegung eines gespielten Spiels ändert die Maske nicht (die
  // Autobelegung wirkt ohnehin nur vor dem Anpfiff). Ausnahmen sind
  // „Entscheidet Platz", der oft erst nach dem Turnier nachgetragen wird
  // (fe#714), die Gruppe, weil eine falsche Gruppe die Gruppentabelle
  // verfälscht und oft erst nach dem Spiel auffällt, sowie Serien-Titel und
  // Nummer der Serie: Erst wenn alle Spiele einer Best-of-Serie sie tragen,
  // erkennt die API die Serie (fe#734).
  public get canSave(): boolean {
    if (!this.existingGame || !this.hasChanges()) return false;
    if (!this.existingGame.started) return true;
    return !this._otherFieldsChanged();
  }

  private _decidesPlaceChanged(): boolean {
    return (
      GameEditComponent.normalizePlace(this.game.decides_place) !==
      GameEditComponent.normalizePlace(this.existingGame?.decides_place)
    );
  }

  // Leere Eingabe und fehlender Wert gelten als gleich.
  public static normalizeText(value: unknown): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    return text === '' ? null : text;
  }

  private _seriesTitleChanged(): boolean {
    return (
      GameEditComponent.normalizeText(this.game.series_title) !==
      GameEditComponent.normalizeText(this.existingGame?.series_title)
    );
  }

  private _seriesNumberChanged(): boolean {
    return (
      GameEditComponent.normalizeText(this.game.series_number) !==
      GameEditComponent.normalizeText(this.existingGame?.series_number)
    );
  }

  // Die Option „ohne Gruppe“ war mit [value] gebunden und lieferte den Text
  // "null" (api#1044); seit sie [ngValue] nutzt, kommt echtes null. Altdaten
  // können den Text noch tragen: Leer, null und "null" heißen alle: keine Gruppe.
  public static normalizeGroup(value: unknown): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    return text === '' || text === 'null' ? null : text;
  }

  private _groupChanged(): boolean {
    return (
      GameEditComponent.normalizeGroup(this.game.group_identifier) !==
      GameEditComponent.normalizeGroup(this.existingGame?.group_identifier)
    );
  }

  private _seriesChanged(): boolean {
    return this._seriesTitleChanged() || this._seriesNumberChanged();
  }

  private _otherFieldsChanged(): boolean {
    if (!this.existingGame) {
      return false;
    }

    return (
      this.game.game_day_id !== this.gameDayId ||
      this.game.forfait !== this.existingGame.forfait ||
      this.game.game_number !== this.existingGame.game_number ||
      this.game.start_time !== this.existingGame.start_time ||
      this.game.home_team_id !== this.existingGame.home_team_id ||
      this.game.guest_team_id !== this.existingGame.guest_team_id ||
      this.game.notice_type !== this.existingGame.notice_type ||
      this.game.notice_string !== this.existingGame.notice_string ||
      this.game.nominated_referee_string !==
        this.existingGame.nominated_referees ||
      this.game.person_level_assignment !==
        (this.existingGame.person_level_assignment ?? false) ||
      this.game.home_team_filling_rule !==
        this.existingGame.home_team_filling_rule ||
      this.game.home_team_filling_parameter !==
        this.existingGame.home_team_filling_parameter ||
      this.game.guest_team_filling_rule !==
        this.existingGame.guest_team_filling_rule ||
      this.game.guest_team_filling_parameter !==
        this.existingGame.guest_team_filling_parameter
    );
  }

  public createGame() {
    // Zweite Sicherung gegen Doppelanlage (#577): ein weiterer Aufruf, solange
    // die Anlage laeuft, wuerde ein zweites Spiel erzeugen.
    if (this.processing) {
      return;
    }

    this.processing = true;
    this._cdr.markForCheck();

    const game = {
      ...this.game,
      game_day_id: this.gameDayId,
      decides_place: this.decidesPlaceForSave(),
    };
    delete game.id;

    this._gameService.createGame(game).subscribe({
      next: (response) => {
        // Die Anlegezeile bleibt dieselbe Instanz, die Liste laedt nur neu.
        // Ohne Zuruecksetzen stuende sie mit Spinner und den alten Werten da,
        // und ein weiteres Spiel liesse sich erst nach Neuladen anlegen.
        this.newGame();
        this.hasNotice = false;
        this.hasGameDependencies = false;
        this.conflicts = [];
        this.processing = false;
        this._cdr.markForCheck();
        this.refreshSchedule.emit();
        this._notificationService.success('Spiel erfolgreich erstellt', {
          autoClose: true,
          keepAfterRouteChange: true,
        });
        this._notificationService.saveWarnings(response?.warnings);
      },
      error: () => {
        this.processing = false;
        this._cdr.markForCheck();
      },
    });
  }

  // Bei angepfiffenen Spielen gehen nur „Entscheidet Platz", die Gruppe und
  // die Serienangaben an die API, und nur die geänderten: Ein Speichern darf an
  // einem gewerteten Spiel nichts anderes verändern. Hat sich noch etwas
  // anderes geändert, wird nichts gespeichert (die Maske bietet dann auch
  // keinen Knopf an).
  private _updateAfterKickoff() {
    const gameId = this.existingGame?.id;
    if (!gameId || this._otherFieldsChanged()) {
      return;
    }

    const attrs: GameAfterKickoffAttrs = {};
    if (this._decidesPlaceChanged()) {
      attrs.decides_place = this.decidesPlaceForSave();
    }
    if (this._groupChanged()) {
      attrs.group_identifier = GameEditComponent.normalizeGroup(
        this.game.group_identifier
      );
    }
    if (this._seriesTitleChanged()) {
      attrs.series_title = GameEditComponent.normalizeText(
        this.game.series_title
      );
    }
    if (this._seriesNumberChanged()) {
      attrs.series_number = GameEditComponent.normalizeText(
        this.game.series_number
      );
    }

    this.processing = true;
    this._cdr.markForCheck();

    this._gameService.updateGameAfterKickoff(gameId, attrs).subscribe({
      next: () => {
        this._notificationService.success('Spiel erfolgreich gespeichert', {
          autoClose: true,
          keepAfterRouteChange: true,
        });
        Object.assign(this.existingGame!, attrs);
        this.resetGame();
      },
      error: () => {
        this.processing = false;
        this._cdr.markForCheck();
      },
    });
  }

  public updateGame() {
    if (!this.hasChanges()) {
      return;
    }

    if (this.existingGame?.started) {
      this._updateAfterKickoff();
      return;
    }

    this.processing = true;
    this._cdr.markForCheck();

    const gameDayChanged = this.game.game_day_id !== this.gameDayId;

    this.game.decides_place = this.decidesPlaceForSave();
    this._gameService.updateGame(this.game).subscribe({
      next: (response) => {
        this._notificationService.success('Spiel erfolgreich gespeichert', {
          autoClose: true,
          keepAfterRouteChange: true,
        });
        this._notificationService.saveWarnings(response?.warnings);
        if (gameDayChanged) {
          this.refreshSchedule.emit();
        } else {
          // Update existingGame in place so other rows keep their pending changes
          Object.assign(this.existingGame!, {
            game_number: this.game.game_number,
            forfait: this.game.forfait,
            start_time: this.game.start_time,
            home_team_id: this.game.home_team_id,
            guest_team_id: this.game.guest_team_id,
            nominated_referees: this.game.nominated_referee_string,
            person_level_assignment: this.game.person_level_assignment,
            notice_type: this.game.notice_type,
            notice_string: this.game.notice_string,
            group_identifier: this.game.group_identifier,
            series_title: this.game.series_title,
            series_number: this.game.series_number,
            decides_place: this.game.decides_place,
            home_team_filling_rule: this.game.home_team_filling_rule,
            home_team_filling_parameter: this.game.home_team_filling_parameter,
            guest_team_filling_rule: this.game.guest_team_filling_rule,
            guest_team_filling_parameter:
              this.game.guest_team_filling_parameter,
          });
          this.resetGame();
        }
      },
      error: () => {
        this.processing = false;
        this.hasMoveGameDay = false;
        this.game.game_day_id = this.gameDayId;
        this._notificationService.error(
          'Spiel konnte nicht gespeichert werden',
          { autoClose: false }
        );
        this._cdr.markForCheck();
      },
    });
  }

  public deleteGame() {
    this.processing = true;
    this._cdr.markForCheck();

    this._gameService.deleteGame(this.game).subscribe({
      next: () => {
        this.refreshSchedule.emit();
        this._notificationService.success('Spiel erfolgreich gelöscht', {
          autoClose: true,
          keepAfterRouteChange: true,
        });
      },
      error: () => {
        this.processing = false;
        this._cdr.markForCheck();
      },
    });
  }

  // Torzahl, die ohne Festsetzung gewertet wuerde -- Liga-Vorgabe, bei
  // beidseitiger Wertung negativ. Dient nur der Anzeige, damit sichtbar ist,
  // wovon eine Eingabe abweicht. Ohne das Feld (aelterer API-Stand) bleibt der
  // Hinweis weg, statt eine falsche Zahl zu behaupten.
  public get forfaitDefaultResult(): string | null {
    const goals = this.existingGame?.forfait_default_goals;
    const forfait = this.existingGame?.forfait ?? 0;
    if (goals === null || goals === undefined || !forfait) {
      return null;
    }

    if (forfait === 1) return `0:${goals}`;
    if (forfait === 2) return `${goals}:0`;
    return `${-goals}:${-goals}`;
  }

  public get hasForfaitResultChanges(): boolean {
    return (
      this.forfaitHomeGoals !==
        (this.existingGame?.forfait_home_goals ?? null) ||
      this.forfaitGuestGoals !==
        (this.existingGame?.forfait_guest_goals ?? null)
    );
  }

  // Ein halbes Ergebnis waere kein Ergebnis: die fehlende Seite kaeme aus der
  // Liga-Vorgabe und ergaebe eine Mischung, die niemand festgesetzt hat. Die
  // API weist das ab, die Maske sagt es vorher.
  public get forfaitResultIncomplete(): boolean {
    return (
      (this.forfaitHomeGoals === null) !== (this.forfaitGuestGoals === null)
    );
  }

  public saveForfaitResult() {
    if (this.forfaitResultIncomplete) {
      this._notificationService.error(
        this._transloco.translate(
          'scheduleAdmin.gameEdit.forfaitResultIncomplete'
        )
      );
      return;
    }

    this.processing = true;
    this._gameService
      .updateGameForfaitResult(
        this.existingGame?.id || 0,
        this.forfaitHomeGoals,
        this.forfaitGuestGoals
      )
      .subscribe({
        next: () => {
          this.processing = false;
          this.refreshSchedule.emit();
          this._notificationService.success(
            this._transloco.translate(
              this.forfaitHomeGoals === null
                ? 'scheduleAdmin.gameEdit.forfaitResultCleared'
                : 'scheduleAdmin.gameEdit.forfaitResultSaved'
            ),
            { autoClose: true, keepAfterRouteChange: true }
          );
        },
        error: () => {
          this.processing = false;
          this._cdr.markForCheck();
        },
      });
  }

  public clearForfaitResult() {
    this.forfaitHomeGoals = null;
    this.forfaitGuestGoals = null;
    this.saveForfaitResult();
  }

  public setRatingMode(ratingString: string) {
    this.processing = true;
    let message = '';
    switch (ratingString) {
      case 'forfait-home':
        this.game.forfait = 1;
        message = 'Forfait Heim gespeichert';
        break;
      case 'forfait-guest':
        this.game.forfait = 2;
        message = 'Forfait Gast gespeichert';
        break;
      case 'forfait-both':
        this.game.forfait = 3;
        message = 'Forfait beide gespeichert';
        break;
      default:
        this.game.forfait = 0;
        message = 'Reguläre-Wertung gespeichert';
        break;
    }

    // Die API raeumt das festgesetzte Ergebnis mit der Wertung ab. Lokal
    // nachziehen, damit die Felder nicht bis zum Neuladen der Liste einen Wert
    // zeigen, den es serverseitig nicht mehr gibt.
    if (this.game.forfait === 0) {
      this.forfaitHomeGoals = null;
      this.forfaitGuestGoals = null;
    }

    // Die Spielmarken started/ended setzt die API mit der Wertung selbst. Sie
    // hier vorab ueber set_flag zu schicken, scheiterte immer: an started haengt
    // dort die Startpruefung des Spielberichts, also Aufstellung beider
    // Mannschaften und Schiedsrichter 1 -- beides hat ein kampflos gewertetes
    // Spiel nie (api#738).
    this._gameService
      .updateGameRating(this.game.id || 0, this.game.forfait || 0)
      .subscribe({
        next: () => {
          this.processing = false;
          this.refreshSchedule.emit();
          this._notificationService.success(message, {
            autoClose: true,
            keepAfterRouteChange: true,
          });
        },
        error: () => {
          this.processing = false;
          this._cdr.markForCheck();
        },
      });
  }

  // Nicht-blockierende Hallenbelegungs-Prüfung: warnt, wenn ein anderes Spiel in
  // derselben Halle am selben Tag zeitlich kollidiert. Speichern bleibt erlaubt.
  public checkConflicts() {
    const gameDayId = this.game.game_day_id || this.gameDayId;
    if (!this.game.start_time || !gameDayId) {
      this.conflicts = [];
      this._cdr.markForCheck();
      return;
    }

    this._gameService
      .getSchedulingConflicts({
        gameDayId,
        startTime: this.game.start_time,
        gameId: this.game.id,
      })
      .subscribe({
        next: (result) => {
          this.conflicts = result.conflicts;
          this._cdr.markForCheck();
        },
        error: () => {
          // Konfliktprüfung ist optional; Fehler nicht aufdringlich melden.
          this.conflicts = [];
          this._cdr.markForCheck();
        },
      });
  }

  public toggleMenu() {
    this.menuOpen = !this.menuOpen;
    this._cdr.markForCheck();
  }

  public closeMenu() {
    this.menuOpen = false;
    this._cdr.markForCheck();
  }

  // Escape sitzt am umschliessenden Element, nicht am Menue: nach dem Oeffnen
  // liegt der Fokus noch auf dem Knopf daneben. Danach Fokus zurueck auf den
  // Knopf, damit er nicht im entfernten Menue verloren geht.
  public closeMenuByEscape() {
    if (!this.menuOpen) {
      return;
    }
    this.closeMenu();
    this.menuToggle?.nativeElement.focus();
  }

  public toggleNotice() {
    if (this.hasNotice) {
      this.game.notice_type = null;
      this.game.notice_string = null;
    }

    this.hasNotice = !this.hasNotice;
  }

  public toggleMoveGameDay() {
    this.hasMoveGameDay = !this.hasMoveGameDay;
    if (!this.hasMoveGameDay) {
      this.game.game_day_id = this.gameDayId;
    }
    this._cdr.markForCheck();
  }

  // Bei begonnenen Spielen blendet der Menüpunkt den Bereich nur ein und aus:
  // Leeren hieße dort, Gruppe und Autobelegung eines gespielten Spiels zu
  // ändern, und die Autobelegung lässt sich danach nicht mehr speichern.
  public toggleGameDependencies() {
    if (this.hasGameDependencies && !this.existingGame?.started) {
      this.game.group_identifier = null;
      this.game.home_team_filling_rule = null;
      this.game.home_team_filling_parameter = null;
      this.game.guest_team_filling_rule = null;
      this.game.guest_team_filling_parameter = null;
    }

    this.hasGameDependencies = !this.hasGameDependencies;

    this._cdr.markForCheck();
  }
}
