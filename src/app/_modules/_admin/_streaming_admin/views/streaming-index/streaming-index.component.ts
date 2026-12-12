import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, finalize, firstValueFrom, of } from 'rxjs';
import * as Sentry from '@sentry/angular';
import {
  LeagueService,
  NotificationService,
  StreamingService,
  YoutubeCancelledError,
  YoutubeOrphanError,
  YoutubeService,
  YoutubeStatusError,
} from '@floorball/core';
import {
  League,
  StreamingGame,
  StreamingHost,
  StreamingTeam,
  StreamingTemplates,
  StreamingYoutubeStatus,
} from '@floorball/types';
import {
  filenameSlug,
  renderThumbnailPng,
  saveBlob,
} from 'src/app/_helpers/_utils/stream-thumbnail';
import {
  ThumbnailBatchItem,
  renderThumbnailBatch,
  thumbnailInput,
} from 'src/app/_helpers/_utils/thumbnail-batch';
import {
  STREAM_PLACEHOLDERS,
  STREAM_TITLE_MAX,
  applyStreamTemplate,
  sanitizeStreamTitle,
} from 'src/app/_helpers/_utils/stream-template';
import { buildZip } from 'src/app/_helpers/_utils/zip-store';

type Mode = 'range' | 'matchday';

/**
 * Gründe, nach denen jeder weitere Versuch genauso scheitert -- Zustände, keine
 * Einzelereignisse. Der leere Grund steht für eine 403 ohne erkennbaren Grund:
 * Auch die wiederholt sich.
 */
const ABBRUCH_GRUENDE = [
  'quotaExceeded',
  'rateLimitExceeded',
  'forbidden',
  'insufficientPermissions',
  'authError',
  'liveStreamingNotEnabled',
  '',
];

/** Was aus einem Anlauf je Spiel geworden ist. */
export interface CreationResult {
  level: 'success' | 'warning' | 'error';
  text: string;
}

interface LeagueOption {
  id: number;
  name: string;
}

/**
 * Der Streaming-Bereich: die Spiele, für die Übertragungen eingerichtet werden.
 *
 * WOFÜR: Bisher lief das über eine Excel-Datei der Spielbetriebskommission --
 * ein Blatt je Saison, aus dem eine Formel die Titel baute, die dann als CSV in
 * ein Python-Skript ging. Diese Ansicht ersetzt die beiden Blätter „Übersicht"
 * und „Erstellung und Kontrolle": Was ansteht, worüber es gesendet wird, und was
 * schon eingerichtet ist.
 *
 * ZWEI ZUSCHNITTE, WEIL SO GEARBEITET WIRD:
 *
 *   * Zeitraum -- ein Wochenende quer über alle Ligen, nach Anwurf sortiert.
 *     Genau so ist die Vorlage aufgebaut: 1. FBL Herren, FD-Pokal und 2. FBL
 *     stehen dort gemischt untereinander, weil sie nacheinander eingerichtet
 *     werden.
 *   * Spieltag einer Liga -- „Spieltag 1" vollständig. Im Datenmodell ist ein
 *     Spieltag ein Spieltags*ORT* (Halle plus Ausrichter), und ein Spieltag 1
 *     besteht aus mehreren davon. Der Knopf im Ligaspielplan hängt an einem
 *     einzelnen Ort, hier stehen sie zusammen.
 *
 * ÜBERSETZT, anders als die übrige Streaming-Familie (`fb-stream-graphics`,
 * `fb-overlay-links`): Jene sind einzelne Knöpfe, die in fremden Ansichten
 * sitzen; dies hier ist ein eigener Verwaltungsbereich mit Route und
 * Menüeintrag, und für die gilt im Haus ein Scope je Modul.
 */
@Component({
  selector: 'fb-streaming-index',
  templateUrl: './streaming-index.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class StreamingIndexComponent implements OnInit, OnDestroy {
  public mode: Mode = 'range';
  public from = '';
  public to = '';
  public leagueId: number | null = null;
  public gameDayNumber = 1;

  public leagues: LeagueOption[] = [];
  public games: StreamingGame[] = [];
  public selected = new Set<number>();

  public loading = false;
  /** Der Abruf ist gescheitert -- NICHT dasselbe wie „nichts gefunden". */
  public loadError = false;
  public loaded = false;

  public busy = false;
  public done = 0;

  public templates: StreamingTemplates | null = null;
  public titleTemplate = '';
  public descriptionTemplate = '';
  public privacy: 'public' | 'unlisted' = 'public';

  /** Pflegeliste der Zusagen; erst beim Aufklappen geladen. */
  public hosts: StreamingHost[] = [];
  public hostsOpen = false;
  public hostsLoading = false;
  public hostsError = false;
  /** Vereine, deren Zusage gerade gespeichert wird -- sperrt den zweiten Klick. */
  public hostsBusy = new Set<number>();
  public templatesOpen = false;
  public savingTemplates = false;

  /** Woran der Waechter haengt; erst beim Aufklappen geladen. */
  public youtubeStatus: StreamingYoutubeStatus | null = null;
  public youtubeOpen = false;
  public youtubeLoading = false;
  public youtubeError = false;
  public connecting = false;

  /** Pflegeliste der Streamschlüssel; erst beim Aufklappen geladen. */
  public keys: StreamingTeam[] = [];
  public keysOpen = false;
  public keysLoading = false;
  public keysError = false;
  /** Mannschaften, deren Schlüssel gerade gespeichert wird -- sperrt den zweiten Klick. */
  public keysBusy = new Set<number>();
  /** Einmal erfolgreich geladen -- `keys` darf leer und trotzdem geladen sein. */
  public keysLoaded = false;
  /**
   * Was gerade im Feld steht, je Mannschaft.
   *
   * Getrennt von der Liste, weil die Liste den gespeicherten Wert nicht kennt:
   * Der Server gibt nur die letzten vier Zeichen zurück. Ein gebundenes Feld
   * am Datensatz zeigte sonst den Hinweis als Eingabe und schriebe ihn beim
   * nächsten Speichern als vollständigen Schlüssel zurück.
   */
  public keyDrafts = new Map<number, string>();
  /** Zusätzlich eingeblendete Liga -- eine, die noch keinen Schlüssel trägt. */
  public keysLeagueId: number | null = null;

  public creating = false;
  public createdDone = 0;
  /**
   * Wie viele Spiele der laufende Durchgang umfasst.
   *
   * Eingefroren, weil `creatable` während des Laufs schrumpft (`_angelegt`
   * wächst mit) -- die Anzeige lief sonst „1 / 3", „2 / 2", „3 / 1", „4 / 0".
   */
  public createdTotal = 0;
  public results = new Map<number, CreationResult>();
  /** Der Vorlagenabruf ist gescheitert -- ohne Vorlage wird nichts angelegt. */
  public templatesFailed = false;

  /**
   * Spiele, für die in dieser Sitzung schon eine Übertragung bei YouTube
   * entstanden ist.
   *
   * Zweiter Riegel neben `game.broadcast`: Scheitert die Meldung an den
   * Saisonmanager, weiß die neu geladene Liste nichts von der Übertragung, und
   * ein zweiter Klick legte eine weitere an -- auf demselben Schlüssel, mit
   * verbrauchtem Kontingent.
   */
  private _angelegt = new Set<number>();
  /** Warum im Spielplan kein Link steht, je Spiel -- vom Server begründet. */
  private _linkHinweise = new Map<number, string>();
  /** Die Kennung hängt schon an einem anderen Spiel (409). */
  private _konflikte = new Map<number, string>();

  public readonly placeholders = STREAM_PLACEHOLDERS;
  public readonly titleMax = STREAM_TITLE_MAX;

  private _leagueCache = new Map<number, League | null>();
  private _playlistCache = new Map<string, string>();
  /**
   * Ligen, deren Abruf in DIESEM Durchgang gescheitert ist.
   *
   * Ein Fehlschlag wird nicht dauerhaft behalten (ein zweiter Klick soll es
   * erneut versuchen), aber innerhalb eines Stapels auch nicht je Spiel
   * wiederholt -- sonst feuert ein Wochenende über sechs Partien sechs
   * Ligaabrufe und sechs Sentry-Ereignisse für dieselbe Störung.
   */
  private _leagueFailed = new Set<number>();
  private _destroyed = false;

  constructor(
    private _streamingService: StreamingService,
    private _youtubeService: YoutubeService,
    private _leagueService: LeagueService,
    private _notificationService: NotificationService,
    private _cdr: ChangeDetectorRef
  ) {}

  public ngOnInit(): void {
    const [von, bis] = kommendesWochenende();
    this.from = von;
    this.to = bis;
    this._loadLeagues();
    this._loadTemplates();
    this.load();
  }

  public ngOnDestroy(): void {
    this._destroyed = true;
  }

  public get selectedGames(): StreamingGame[] {
    return this.games.filter((game) => this.selected.has(game.id));
  }

  public get allSelected(): boolean {
    return this.games.length > 0 && this.selected.size === this.games.length;
  }

  /** Wie viele der ausgewählten Spiele überhaupt einen Schlüssel haben. */
  public get selectedStreamable(): number {
    return this.selectedGames.filter((game) => game.streamable).length;
  }

  /**
   * `keepSelection`: nach einer Schlüsselwahl (api#877) dieselbe Liste neu laden,
   * ohne die Auswahl zu verlieren. Bei einem Wechsel des Zuschnitts dagegen nicht.
   */
  public load(keepSelection = false): void {
    if (this.mode === 'matchday' && !this.leagueId) return;

    this.loading = true;
    this.loadError = false;
    this._cdr.markForCheck();

    const filter =
      this.mode === 'range'
        ? { from: this.from, to: this.to }
        : { leagueId: this.leagueId!, gameDayNumber: this.gameDayNumber };

    this._streamingService.getGames(filter).subscribe({
      next: (games) => {
        this.games = games;
        // Auswahl nicht über einen Wechsel des Zuschnitts retten: Sie bezöge
        // sich auf Spiele, die niemand mehr sieht, und die Sammelaktion liefe
        // über etwas anderes als das Angezeigte.
        if (keepSelection) {
          const ids = new Set(games.map((game) => game.id));
          for (const id of [...this.selected]) {
            if (!ids.has(id)) this.selected.delete(id);
          }
        } else {
          this.selected.clear();
        }
        this.loading = false;
        this.loaded = true;
        this._cdr.markForCheck();
      },
      error: (error) => {
        // „Keine Spiele gefunden" wäre hier eine Tatsachenbehauptung, die
        // niemand geprüft hat -- und ausgerechnet die Aussage, wegen der die
        // Seite geöffnet wurde.
        this._capture(error);
        this.games = [];
        this.loading = false;
        this.loadError = true;
        this._cdr.markForCheck();
      },
    });
  }

  public setMode(mode: Mode): void {
    if (this.mode === mode) return;

    this.mode = mode;
    this.games = [];
    this.selected.clear();
    this.loaded = false;
    this._cdr.markForCheck();
    if (mode === 'range' || this.leagueId) this.load();
  }

  public toggle(game: StreamingGame): void {
    if (this.selected.has(game.id)) this.selected.delete(game.id);
    else this.selected.add(game.id);
    this._cdr.markForCheck();
  }

  public toggleAll(): void {
    if (this.allSelected) this.selected.clear();
    else this.games.forEach((game) => this.selected.add(game.id));
    this._cdr.markForCheck();
  }

  /**
   * Die Thumbnails der Auswahl als ein Archiv.
   *
   * Der Knopf im Ligaspielplan kann das nur je Spieltagsort -- bei sechs Hallen
   * sechs Archive. Hier ist es eine Datei, sortiert wie die Liste, mit einem
   * Ordner je Spieltag darin.
   */
  public async downloadThumbnails(): Promise<void> {
    const auswahl = this.selectedGames;
    if (this.busy || this.creating || !auswahl.length) return;

    this.busy = true;
    this.done = 0;
    this._leagueFailed.clear();
    this._cdr.markForCheck();

    try {
      // Ohne Spieltag fehlen Datum und Halle, und beides steht im Bild. Das
      // kommt nur bei kaputten Daten vor, ist aber kein Grund, den ganzen
      // Stapel abzubrechen -- verschwiegen werden dürfen sie trotzdem nicht:
      // Sie zählen im Nenner der Meldung mit, und „4 von 5" ohne Begründung
      // lässt den Benutzer fünf Dateien durchsehen, um die eine zu finden.
      const brauchbar = auswahl.filter((game) => !!game.game_day);
      const ohneSpieltag = auswahl.length - brauchbar.length;
      const items: ThumbnailBatchItem[] = brauchbar.map((game) => ({
        game,
        gameDay: game.game_day!,
      }));

      const { entries, report, aborted } = await renderThumbnailBatch(items, {
        league: (leagueId) => this._league(leagueId),
        progress: (done) => {
          this.done = done;
          this._cdr.markForCheck();
        },
        capture: (error) => this._capture(error),
        cancelled: () => this._destroyed,
      });

      if (aborted) return;

      if (!entries.length) {
        this._notificationService.error(
          `Es ließ sich kein einziges Thumbnail erzeugen. ${report.problems()}`.trim(),
          { keepAfterRouteChange: true }
        );
        return;
      }

      saveBlob(buildZip(entries), this._zipName());
      const { level, text } = report.result(entries.length, auswahl.length);
      const nachtrag = ohneSpieltag
        ? ` ${ohneSpieltag} Spiel(e) ohne Spieltag übersprungen.`
        : '';
      this._notificationService[nachtrag ? 'warning' : level](
        `${text}${nachtrag}`,
        { keepAfterRouteChange: true }
      );
    } catch (error) {
      this._capture(error);
      this._notificationService.error(
        `Die Bilder ließen sich nicht als Archiv speichern. ${
          error instanceof Error ? error.message : ''
        }`.trim(),
        { keepAfterRouteChange: true }
      );
    } finally {
      this.busy = false;
      this._cdr.markForCheck();
    }
  }

  // --- Vorlagen ------------------------------------------------------------

  public get youtubeReady(): boolean {
    return this._youtubeService.configured;
  }

  /** Der Titel, wie er am ersten ausgewählten Spiel aussähe. */
  public get titlePreview(): string {
    const beispiel = this.selectedGames[0] ?? this.games[0];
    if (!beispiel) return '';

    return sanitizeStreamTitle(
      applyStreamTemplate(this.titleTemplate, beispiel)
    );
  }

  public get descriptionPreview(): string {
    const beispiel = this.selectedGames[0] ?? this.games[0];
    if (!beispiel) return '';

    return applyStreamTemplate(this.descriptionTemplate, beispiel);
  }

  public get titleTooLong(): boolean {
    return this.titlePreview.length >= STREAM_TITLE_MAX;
  }

  public resetTemplates(): void {
    if (!this.templates) return;

    this.titleTemplate = this.templates.default_title;
    this.descriptionTemplate = this.templates.default_description;
  }

  public saveTemplates(): void {
    this.savingTemplates = true;
    this._cdr.markForCheck();

    this._streamingService
      .saveTemplates({
        title: this.titleTemplate,
        description: this.descriptionTemplate,
      })
      .subscribe({
        next: (templates) => {
          this._applyTemplates(templates);
          this.savingTemplates = false;
          this._notificationService.success('Vorlagen gespeichert.');
          this._cdr.markForCheck();
        },
        error: (error) => {
          this._capture(error);
          this.savingTemplates = false;
          this._notificationService.error(
            'Die Vorlagen ließen sich nicht speichern.'
          );
          this._cdr.markForCheck();
        },
      });
  }

  // --- Schlüssel je Spiel (api#877) ------------------------------------------

  /** Läuft gerade eine Schlüsselwahl? Sperrt das Auswahlfeld dieses Spiels. */
  public keyChoiceBusy = new Set<number>();

  /**
   * Wählt den Schlüssel eines Pokalspiels, wenn der Verein mehrere hat. Danach
   * wird die Liste neu geladen: Die Wahl verschiebt auch die Überschneidungen
   * der übrigen Spiele, und die rechnet der Server.
   */
  public chooseStreamKey(game: StreamingGame, value: string): void {
    const teamId = value ? Number(value) : null;
    this.keyChoiceBusy.add(game.id);
    this._streamingService
      .setStreamKeyTeam(game.id, teamId)
      .pipe(
        finalize(() => {
          this.keyChoiceBusy.delete(game.id);
          this._cdr.markForCheck();
        })
      )
      .subscribe({
        next: () => this.load(true),
        // Die Meldung zeigt der ErrorInterceptor. Neu laden, damit das Feld
        // nicht den abgelehnten Wert stehen lässt.
        error: () => this.load(true),
      });
  }

  /** Die Paarungen der Spiele, mit denen sich der Schlüssel überschneidet. */
  public conflictLabel(ids: number[] | undefined): string {
    return (ids ?? [])
      .map((id) => this.games.find((game) => game.id === id))
      .filter((game): game is StreamingGame => !!game)
      .map(
        (game) =>
          `${game.start_time} ${game.home_team_name} – ${game.guest_team_name}`
      )
      .join(', ');
  }

  /** Spiele der Auswahl, deren Schlüssel sich mit einem anderen überschneidet. */
  public get creatableWithConflicts(): StreamingGame[] {
    return this.creatable.filter(
      (game) => (game.stream_key_conflicts ?? []).length > 0
    );
  }

  // --- Übertragungen anlegen -----------------------------------------------

  /** Die Spiele, für die ein Anlauf überhaupt etwas täte. */
  public get creatable(): StreamingGame[] {
    return this.selectedGames.filter(
      (game) =>
        game.streamable && !game.broadcast && !this._angelegt.has(game.id)
    );
  }

  /**
   * Die Sichtbarkeit, mit der dieses Spiel angelegt wird.
   *
   * Die Zusage des Ausrichters schlägt die Einstellung oben, aber nur in EINE
   * Richtung: Sie kann ein Spiel nicht gelistet machen, nie öffentlich. Wer den
   * Schalter auf „nicht gelistet" stellt, meint den ganzen Lauf; wer ihn auf
   * „öffentlich" stellt, meint die Spiele ohne Zusage -- eine Zusage stillschweigend
   * zu überfahren wäre der eine Fehler, der sich nicht zurücknehmen lässt.
   *
   * Soll ein Zusage-Ausrichter ausnahmsweise doch öffentlich senden, wird die
   * Zusage in der Pflegeliste abgewählt, angelegt und wieder gesetzt. Ein zweiter
   * Schalter „Zusagen übergehen" wäre ein Knopf, den man versehentlich gedrückt
   * lässt.
   */
  public privacyFor(
    game: StreamingGame,
    fallback: 'public' | 'unlisted' = this.privacy
  ): 'public' | 'unlisted' {
    return game.privacy_default === 'unlisted' ? 'unlisted' : fallback;
  }

  /** Wie viele der anzulegenden Spiele nicht gelistet laufen. */
  public get unlistedCount(): number {
    return this.creatable.filter((game) => this.privacyFor(game) === 'unlisted')
      .length;
  }

  /**
   * Der Zustand der YouTube-Verbindung, beim ersten Aufklappen geladen.
   *
   * Nicht beim Seitenaufbau: Er ändert sich fast nie, und jeder Abruf beim
   * Laden verzögert die Liste, um die es hier eigentlich geht.
   */
  public async toggleYoutube(): Promise<void> {
    this.youtubeOpen = !this.youtubeOpen;
    if (!this.youtubeOpen || this.youtubeStatus || this.youtubeLoading) return;

    await this.reloadYoutubeStatus();
  }

  public async reloadYoutubeStatus(): Promise<void> {
    if (this.youtubeLoading) return;

    this.youtubeLoading = true;
    this.youtubeError = false;
    this._cdr.markForCheck();

    const status = await firstValueFrom(
      this._streamingService.getYoutubeStatus().pipe(
        catchError((error) => {
          this._capture(error);
          return of(null);
        })
      )
    );

    this.youtubeLoading = false;
    // Kein stilles „nicht verbunden": Das wäre von einem fehlgeschlagenen
    // Abruf nicht zu unterscheiden, und wer daraufhin neu verbindet, ersetzt
    // einen Zugang, der in Ordnung war.
    if (status === null) this.youtubeError = true;
    else this.youtubeStatus = status;
    this._cdr.markForCheck();
  }

  /**
   * Verbindet den Wächter mit einem Google-Konto.
   *
   * Zwei Fehlerquellen, zwei Wege: Der Anmeldedialog von Google läuft an jedem
   * Interceptor vorbei und braucht eine eigene Meldung. Was der Server zum
   * eingelösten Code sagt, zeigt der ErrorInterceptor -- und das ist die
   * eigentliche Auskunft, etwa dass der gewählte Kanal nicht senden darf.
   */
  public async connectYoutube(): Promise<void> {
    const kennung = this.youtubeStatus?.client_id;
    if (this.connecting || !kennung) return;

    this.connecting = true;
    this._cdr.markForCheck();

    let anmeldung: { code: string; redirectUri: string };
    try {
      anmeldung = await this._youtubeService.requestAuthCode(kennung);
    } catch (error) {
      // Ein geschlossenes Anmeldefenster ist kein Fehler, sondern eine
      // Entscheidung. Frontend und API teilen sich ein Sentry-Projekt samt
      // Kontingent -- eine Einrichtungssitzung mit drei Fehlgriffen erzeugte
      // sonst drei Meldungen, die nichts bedeuten. An der KLASSE erkannt und
      // nicht am Text: „abgebrochen" steht auch in der Meldung eines
      // blockierten Aufklappfensters, und das ist sehr wohl eine Störung.
      if (!(error instanceof YoutubeCancelledError)) this._capture(error);
      this._notificationService.error(
        error instanceof Error
          ? error.message
          : 'Die Google-Anmeldung wurde nicht abgeschlossen.'
      );
      this.connecting = false;
      this._cdr.markForCheck();
      return;
    }

    const status = await firstValueFrom(
      this._streamingService
        .connectYoutube(anmeldung.code, anmeldung.redirectUri)
        .pipe(
          catchError((error) => {
            this._captureUnerwartet(error);
            return of(null);
          })
        )
    );

    this.connecting = false;
    if (status) {
      this.youtubeStatus = status;
      this._notificationService.success(
        `Der Wächter ist jetzt mit „${
          status.channel_title ?? 'dem Kanal'
        }" verbunden.`
      );
    }
    this._cdr.markForCheck();
  }

  /**
   * Trennt den gespeicherten Zugang und widerruft ihn bei Google.
   *
   * Die Rückfrage steht in der Vorlage (`fb-confirmation`): Danach beendet
   * niemand mehr die Übertragungen nach dem Spiel, und das fällt erst auf,
   * wenn eine Stunden später noch läuft.
   */
  public async disconnectYoutube(): Promise<void> {
    if (this.connecting) return;

    this.connecting = true;
    this._cdr.markForCheck();

    const status = await firstValueFrom(
      this._streamingService.disconnectYoutube().pipe(
        catchError((error) => {
          this._capture(error);
          return of(null);
        })
      )
    );

    this.connecting = false;
    if (status) this.youtubeStatus = status;
    this._cdr.markForCheck();
  }

  /**
   * Die Pflegeliste der Zusagen, beim ersten Aufklappen geladen.
   *
   * Nicht beim Seitenaufbau: Sie wird selten gebraucht -- eine Zusage entsteht
   * einmal und gilt dann die Saison über --, und jeder Abruf beim Laden der
   * Seite verzögert die Liste, um die es hier eigentlich geht.
   */
  public async toggleHosts(): Promise<void> {
    this.hostsOpen = !this.hostsOpen;
    if (!this.hostsOpen || this.hosts.length || this.hostsLoading) return;

    await this.reloadHosts();
  }

  public async reloadHosts(): Promise<void> {
    if (this.hostsLoading) return;

    this.hostsLoading = true;
    this.hostsError = false;
    this._cdr.markForCheck();

    const hosts = await firstValueFrom(
      this._streamingService.getHosts().pipe(
        catchError((error) => {
          // Wie überall sonst in diesem Bauteil: Der Benutzer sieht den
          // Fehlschlag, der Betrieb erfährt sonst nie davon -- und ausgerechnet
          // diese Liste trägt die Zusagen.
          this._capture(error);
          return of(null);
        })
      )
    );

    this.hostsLoading = false;
    if (hosts === null) {
      // Kein stilles „keine Vereine": Die leere Liste wäre von einem
      // fehlgeschlagenen Abruf nicht zu unterscheiden, und wer daraufhin eine
      // Zusage für nicht gesetzt hält, legt öffentlich an.
      this.hostsError = true;
    } else {
      this.hosts = hosts;
    }
    this._cdr.markForCheck();
  }

  /**
   * Setzt oder entfernt die Zusage eines Vereins.
   *
   * Die Spieleliste wird danach neu geladen: Ihre Sichtbarkeitsspalte stammt aus
   * derselben Angabe, und eine Liste, die noch „öffentlich" zeigt, während die
   * Zusage bereits steht, ist schlimmer als eine, die kurz lädt.
   */
  public async setHost(host: StreamingHost, unlisted: boolean): Promise<void> {
    if (this.hostsBusy.has(host.id)) return;

    // Den Wert SOFORT setzen und bei einem Fehlschlag zurückdrehen. Der Browser
    // hat das Kästchen bereits selbst umgeschaltet; bliebe der gebundene Wert
    // unverändert, schriebe Angular nichts zurück, und die Liste zeigte einen
    // Haken, den der Server nicht hat. Wer sich darauf verlässt, legt
    // öffentlich an -- der eine Fehler, der sich nicht zurücknehmen lässt.
    const vorher = host.stream_default_unlisted;
    host.stream_default_unlisted = unlisted;
    this.hostsBusy.add(host.id);
    this._cdr.markForCheck();

    const antwort = await firstValueFrom(
      this._streamingService.updateHost(host.id, unlisted).pipe(
        catchError((error) => {
          this._capture(error);
          return of(null);
        })
      )
    );

    this.hostsBusy.delete(host.id);

    if (antwort === null) {
      host.stream_default_unlisted = vorher;
      this._notificationService.error(
        `Die Zusage für ${host.name} konnte nicht gespeichert werden.`
      );
      this._cdr.markForCheck();
      return;
    }

    host.stream_default_unlisted = antwort.stream_default_unlisted;
    this._cdr.markForCheck();
    if (this.loaded) this.load();
  }

  public async toggleKeys(): Promise<void> {
    this.keysOpen = !this.keysOpen;
    // Eigener Marker statt `keys.length`: Eine Liga ohne jede Mannschaft
    // liefert eine leere Liste, und die laese sich von „noch nicht geladen"
    // nicht unterscheiden -- jedes Aufklappen holte sie erneut. Nach einem
    // Fehlschlag ist `keysLoaded` falsch geblieben, also versucht es das
    // naechste Aufklappen wieder, statt den alten Fehler stehenzulassen.
    if (!this.keysOpen || this.keysLoaded || this.keysLoading) return;

    await this.reloadKeys();
  }

  public async reloadKeys(): Promise<void> {
    if (this.keysLoading) return;

    this.keysLoading = true;
    this.keysError = false;
    this._cdr.markForCheck();

    const teams = await firstValueFrom(
      this._streamingService.getTeams(this.keysLeagueId).pipe(
        catchError((error) => {
          this._capture(error);
          return of(null);
        })
      )
    );

    this.keysLoading = false;
    this.keysLoaded = teams !== null;
    if (teams === null) {
      // Kein stilles „keine Mannschaften": Eine leere Liste wäre von einem
      // fehlgeschlagenen Abruf nicht zu unterscheiden, und wer daraufhin einen
      // Schlüssel für nicht gesetzt hält, trägt einen zweiten ein.
      this.keysError = true;
    } else {
      this.keys = teams;
      // Entwürfe gehören zur alten Liste. Bliebe einer stehen, zeigte das Feld
      // einer Mannschaft den Schlüssel einer anderen.
      this.keyDrafts.clear();
    }
    this._cdr.markForCheck();
  }

  public keyDraft(team: StreamingTeam): string {
    return this.keyDrafts.get(team.id) ?? '';
  }

  public setKeyDraft(team: StreamingTeam, wert: string): void {
    this.keyDrafts.set(team.id, wert);
  }

  /**
   * Trägt den eingetippten Schlüssel ein.
   *
   * Ohne eigene Fehlermeldung: Der globale ErrorInterceptor zeigt die Antwort
   * des Servers an, und die ist hier die eigentliche Auskunft -- an welcher
   * Mannschaft der Schlüssel schon hängt oder dass er ein Leerzeichen trägt.
   * Eine zweite Meldung daneben stapelte sich nur.
   */
  public async saveKey(team: StreamingTeam): Promise<void> {
    if (this.keysBusy.has(team.id)) return;

    const wert = this.keyDraft(team).trim();
    if (!wert) return;

    await this._writeKey(team, wert);
  }

  /**
   * Entfernt den Schlüssel.
   *
   * Die Rückfrage steht in der Vorlage (`fb-confirmation`) und nicht hier:
   * Danach ist kein Spiel dieser Mannschaft mehr streambar, und ein
   * verrutschter Klick in einer Liste aus 38 Zeilen nähme einem Ausrichter am
   * Spieltag die Übertragung.
   */
  public async clearKey(team: StreamingTeam): Promise<void> {
    if (this.keysBusy.has(team.id)) return;

    await this._writeKey(team, '');
  }

  private async _writeKey(team: StreamingTeam, wert: string): Promise<void> {
    this.keysBusy.add(team.id);
    this._cdr.markForCheck();

    const antwort = await firstValueFrom(
      this._streamingService.updateTeamKey(team.id, wert).pipe(
        catchError((error) => {
          this._captureUnerwartet(error);
          return of(null);
        })
      )
    );

    this.keysBusy.delete(team.id);

    if (antwort === null) {
      this._cdr.markForCheck();
      return;
    }

    // Die Zeile NEU SUCHEN: Waehrend des Speicherns kann „Liste laden" die
    // Liste ersetzt haben. Beschriebe man die festgehaltene Zeile, zeigte die
    // sichtbare weiter „nicht gesetzt", waehrend die Meldung Erfolg meldet.
    const zeile = this.keys.find((eintrag) => eintrag.id === antwort.id);
    if (zeile) {
      zeile.has_stream_key = antwort.has_stream_key;
      zeile.stream_key_hint = antwort.stream_key_hint;
    }
    this.keyDrafts.delete(antwort.id);
    this._notificationService.success(
      wert
        ? `Streamschlüssel für ${team.name} gespeichert.`
        : `Streamschlüssel für ${team.name} entfernt.`
    );
    this._cdr.markForCheck();

    // Dieselbe Angabe steht in der Spalte „streambar" der Spieleliste. Eine
    // Liste, die noch das Gegenteil zeigt, ist schlimmer als eine, die lädt.
    if (this.loaded) this.load();
  }

  /** Ohne Vorlage entstünden titellose Übertragungen auf dem Verbandskanal. */
  public get canCreate(): boolean {
    return (
      this.youtubeReady && !this.templatesFailed && !!this.titleTemplate.trim()
    );
  }

  /**
   * Legt für die Auswahl die Übertragungen bei YouTube an.
   *
   * REIHENFOLGE JE SPIEL: anlegen, **beim Saisonmanager melden**, an den Stream
   * binden, Thumbnail, Playlist. Das Melden steht direkt hinter dem Anlegen:
   * Ab da existiert die Übertragung, und ginge die Meldung später raus, wäre sie
   * nach einem Fehlschlag beim Binden verloren -- der Wächter kennte die
   * Übertragung nicht, und der nächste Klick legte eine zweite an. Thumbnail und
   * Playlist sind Beiwerk und werden als Warnung gemeldet, nicht als Fehlschlag.
   *
   * Nacheinander und nicht parallel: YouTube zählt jeden Aufruf gegen ein
   * Tageskontingent, und bei einem Fehlschlag soll erkennbar bleiben, welches
   * Spiel ihn ausgelöst hat.
   */
  public async createStreams(): Promise<void> {
    const auswahl = this.creatable;
    // Auch nicht, solange eine Schlüsselwahl läuft: Angelegt würde sonst mit
    // dem Schlüssel von vor der Wahl (api#877, zweites Review).
    if (
      this.creating ||
      this.busy ||
      this.keyChoiceBusy.size ||
      !auswahl.length
    )
      return;

    if (!this.canCreate) {
      this._notificationService.error(
        'Ohne geladene Titelvorlage werden keine Übertragungen angelegt. Bitte die Seite neu laden.'
      );
      return;
    }

    // Ein Schlüssel trägt nur ein Signal (api#877). Überschneiden sich zwei
    // Spiele über denselben Schlüssel, liefe eines ins Leere -- deshalb vor dem
    // Anlegen ausdrücklich bestätigen lassen.
    const konflikte = this.creatableWithConflicts;
    if (
      konflikte.length &&
      !confirm(
        'Achtung: Ein Streamschlüssel trägt immer nur ein Signal. Bei diesen Spielen ' +
          'überschneidet sich der Schlüssel zeitlich mit einem anderen Spiel: ' +
          konflikte
            .map((game) => `${game.home_team_name} – ${game.guest_team_name}`)
            .join(', ') +
          '. Trotzdem anlegen?'
      )
    ) {
      return;
    }

    // Die Einstellungen des Laufs werden EINMAL festgehalten. Vorlagen- und
    // Sichtbarkeitsfeld sind während des Laufs bedienbar; wer mitten im Stapel
    // von „nicht gelistet" auf „öffentlich" umstellt, meldete dem Server sonst
    // `public` für eine tatsächlich ungelistete Übertragung -- und der schreibt
    // ihren Link dann in den öffentlichen Spielplan, wo er tot ist.
    const lauf = {
      titel: this.titleTemplate,
      beschreibung: this.descriptionTemplate,
      privacy: this.privacy,
    };

    this.creating = true;
    this.createdDone = 0;
    this.createdTotal = auswahl.length;
    this.results.clear();
    this._leagueFailed.clear();
    this._linkHinweise.clear();
    this._konflikte.clear();
    this._cdr.markForCheck();

    try {
      await this._youtubeService.signIn();
      const streams = await this._youtubeService.streamsByKey();

      if (this._youtubeService.keineStreamsVorhanden(streams)) {
        // Sonst bekäme jedes Spiel „Streamschlüssel ist auf dem Kanal nicht
        // vorhanden" -- eine Meldung, die die Vereinsdaten beschuldigt, obwohl
        // die Ursache der Kanalzugang ist.
        this._notificationService.error(
          'Auf dem angemeldeten Kanal ist kein einziger Streamschlüssel hinterlegt. ' +
            'Vermutlich ist das falsche Google-Konto angemeldet.',
          { keepAfterRouteChange: true }
        );
        return;
      }

      for (const game of auswahl) {
        if (this._destroyed) return;

        const weiter = await this._createOne(game, streams, lauf);
        this.createdDone += 1;
        this._cdr.markForCheck();

        if (!weiter) {
          // Ein erschöpftes Kontingent ist ein Zustand, kein Einzelereignis:
          // Ab hier scheitert alles Weitere. Weiterzulaufen erzeugte nur N
          // identische Sentry-Ereignisse und verschleierte die Ursache.
          const offen = auswahl.length - this.createdDone;
          this._notificationService.error(
            `Abgebrochen. ${offen} Spiel(e) wurden nicht mehr versucht.`,
            { keepAfterRouteChange: true }
          );
          break;
        }
      }

      if (this._destroyed) return;

      // Gezählt wird, was bei YouTube WIRKLICH entstanden ist -- auch das, was
      // sich nicht vermerken ließ. Sonst widerspricht die Summenzeile („0 von 1
      // angelegt") der Zeile darüber, die „Angelegt, aber …" sagt.
      const stufen = [...this.results.values()].map((result) => result.level);
      const fehler = stufen.filter((level) => level === 'error').length;
      const angelegt = this._angelegt.size;
      const versucht = this.results.size;
      const einschraenkungen = stufen.filter(
        (level) => level !== 'success'
      ).length;

      const stufe = fehler ? 'error' : einschraenkungen ? 'warning' : 'success';
      const zusatz = einschraenkungen
        ? ` ${einschraenkungen} mit Einschränkung -- bitte die Zeilen prüfen.`
        : '';
      this._notificationService[stufe](
        `${angelegt} von ${versucht} Übertragungen angelegt.${zusatz}`,
        { keepAfterRouteChange: true }
      );

      // Neu laden, damit die angelegten Übertragungen mit Link in der Liste
      // stehen. Der Riegel gegen ein zweites Anlegen hängt aber nicht daran:
      // `_angelegt` merkt sie sich auch dann, wenn die Meldung scheiterte.
      this.load();
    } catch (error) {
      this._capture(error);
      this._notificationService.error(
        error instanceof Error
          ? error.message
          : 'Das Anlegen ist unerwartet abgebrochen.',
        { keepAfterRouteChange: true }
      );
    } finally {
      this.creating = false;
      this._cdr.markForCheck();
    }
  }

  /**
   * Legt die Übertragung für ein Spiel an.
   *
   * Gibt `false` zurück, wenn der Stapel abgebrochen werden muss (Kontingent
   * erschöpft, Anmeldung endgültig weg) -- alles Weitere scheiterte sonst
   * genauso, nur lauter.
   *
   * REIHENFOLGE: anlegen -> **melden** -> binden -> Thumbnail -> Playlist.
   * Gemeldet wird direkt nach dem Anlegen und VOR dem Binden: Ab dem Anlegen
   * existiert die Übertragung, und scheitert das Binden, wäre sie ohne die
   * Meldung eine Waise -- der Wächter kennte sie nicht, der Benutzer läse
   * „Anlegen fehlgeschlagen" und schlösse daraus das Gegenteil dessen, was
   * passiert ist.
   */
  private async _createOne(
    game: StreamingGame,
    streams: Map<string, { id: string }>,
    lauf: {
      titel: string;
      beschreibung: string;
      privacy: 'public' | 'unlisted';
    }
  ): Promise<boolean> {
    const stream = game.stream_key ? streams.get(game.stream_key) : undefined;
    if (!stream) {
      // Der Schlüssel steht am Verein, aber auf dem Kanal gibt es ihn nicht --
      // meist ein Tippfehler beim Eintragen oder ein bei YouTube gelöschter
      // Stream. Ohne diesen Riegel entstünde eine Übertragung, die an nichts
      // gebunden ist und auf die niemand senden kann.
      this._result(
        game,
        'error',
        'Streamschlüssel ist auf dem Kanal nicht vorhanden.'
      );
      return true;
    }
    if (!game.start_at) {
      this._result(
        game,
        'error',
        'Ohne Anwurfzeit lässt sich kein Termin setzen.'
      );
      return true;
    }

    const sichtbarkeit = this.privacyFor(game, lauf.privacy);
    const titel = sanitizeStreamTitle(applyStreamTemplate(lauf.titel, game));
    let broadcastId: string;
    try {
      broadcastId = await this._youtubeService.createBroadcast({
        title: titel,
        description: applyStreamTemplate(lauf.beschreibung, game),
        scheduledStartTime: game.start_at,
        privacyStatus: sichtbarkeit,
      });
    } catch (error) {
      this._capture(error);

      // Die Übertragung EXISTIERT, nur ihre Kennung ist verloren. Ein zweiter
      // Anlauf legte eine zweite auf demselben Schlüssel an -- deshalb sperrt
      // dieser Fall das Spiel genauso wie ein Erfolg, und die Zeile sagt, dass
      // von Hand nachgesehen werden muss.
      if (error instanceof YoutubeOrphanError) {
        this._angelegt.add(game.id);
        this._result(
          game,
          'error',
          `${this._fehlertext(error, 'Anlegen unklar.')} Bitte auf dem Kanal nachsehen, bevor erneut angelegt wird.`
        );
        return true;
      }

      this._result(
        game,
        'error',
        this._fehlertext(error, 'Anlegen fehlgeschlagen.')
      );
      return !this._abbruchwuerdig(error);
    }

    // Ab hier existiert die Übertragung. Sie darf in keinem Fall mehr aus dem
    // Blick geraten.
    this._angelegt.add(game.id);
    // Erste Meldung: nur registrieren, damit der Wächter sie kennt. Der Link
    // für den öffentlichen Spielplan kommt erst nach dem Binden.
    let gemeldet = await this._report(
      game,
      broadcastId,
      stream.id,
      titel,
      sichtbarkeit,
      false
    );

    const hinweise: string[] = [];

    let gebunden = true;
    try {
      await this._youtubeService.bind(broadcastId, stream.id);
    } catch (error) {
      this._capture(error);
      gebunden = false;
      hinweise.push('nicht an den Stream gebunden -- sie empfängt kein Signal');
    }

    if (gebunden) {
      // Zweite Meldung: jetzt darf der Link in den Spielplan.
      const veroeffentlicht = await this._report(
        game,
        broadcastId,
        stream.id,
        titel,
        sichtbarkeit,
        true
      );
      gemeldet = gemeldet && veroeffentlicht;

      const thumbnail = await this._thumbnail(game, broadcastId);
      if (thumbnail !== true) hinweise.push(thumbnail);
      if (!(await this._playlist(game, broadcastId))) {
        hinweise.push('nicht in die Playlist eingetragen');
      }
    }

    const konflikt = this._konflikte.get(game.id);
    if (konflikt) {
      // Der Satz IST vermerkt, nur am falschen Spiel. „Nicht vermerkt" wäre
      // hier eine Falschaussage, und die eigentliche Ursache (kopierte Kennung)
      // bliebe verborgen.
      hinweise.push(`${konflikt} (Kennung ${broadcastId})`);
    } else if (!gemeldet) {
      hinweise.push(
        `im Saisonmanager nicht vermerkt (Kennung ${broadcastId}) -- der Wächter kennt sie nicht`
      );
    }

    const linkHinweis = this._linkHinweise.get(game.id);
    if (linkHinweis) hinweise.push(`kein Link im Spielplan: ${linkHinweis}`);

    // Zwei Lagen sind schlechter als eine nicht angelegte Übertragung, weil
    // etwas existiert, das niemand mehr einfängt: die nicht gemeldete (der
    // Wächter kennt sie nicht) und die ungebundene (sie empfängt nie Signal und
    // wird deshalb vom Wächter übersprungen). Beides ist ein Fehler.
    const stufe: CreationResult['level'] =
      gemeldet && gebunden ? 'warning' : 'error';
    if (hinweise.length)
      this._result(game, stufe, `Angelegt, aber ${hinweise.join('; ')}.`);
    else this._result(game, 'success', 'Angelegt.');

    return true;
  }

  /**
   * Fehler, nach denen jeder weitere Versuch genauso scheitert.
   *
   * Ein erschöpftes Tageskontingent oder eine widerrufene Anmeldung sind
   * Zustände, keine Einzelereignisse.
   */
  private _abbruchwuerdig(error: unknown): boolean {
    // Die Anmeldung ist weg: `_headers()` wirft ab jetzt für JEDES Folgespiel,
    // und zwar einen schlichten YoutubeError ohne Status. Ohne diesen Zweig
    // liefe der Stapel mit N identischen Fehlzeilen weiter.
    if (!this._youtubeService.signedIn) return true;
    if (!(error instanceof YoutubeStatusError)) return false;

    // Auf den ROHEN Grund prüfen, nicht auf die übersetzte Meldung: Ein Text
    // wie „Dieses Konto darf auf dem Kanal nichts anlegen." enthält keines der
    // früher gesuchten Schlüsselwörter und liefe als Einzelfehler durch,
    // obwohl er den Dauerzustand „falsches Konto" beschreibt.
    return (
      error.status === 429 ||
      error.status === 401 ||
      (error.status === 403 && ABBRUCH_GRUENDE.includes(error.reason))
    );
  }

  private _fehlertext(error: unknown, rueckfall: string): string {
    return error instanceof Error && error.message ? error.message : rueckfall;
  }

  /**
   * Meldet die Übertragung beim Saisonmanager.
   *
   * Der Rückgabewert wird ausgewertet: Scheitert die Meldung, existiert die
   * Übertragung trotzdem, aber der Wächter kennt sie nicht und beendet sie nie.
   * Das steht als Fehler in der Zeile, mit der YouTube-Kennung zum Nachtragen.
   */
  /**
   * Meldet die Übertragung beim Saisonmanager.
   *
   * Der Rückgabewert sagt, ob der Server sie kennt -- scheitert das, existiert
   * die Übertragung trotzdem, aber der Wächter beendet sie nie. Das steht als
   * Fehler in der Zeile, mit der YouTube-Kennung zum Nachtragen.
   *
   * ZWEI ANTWORTEN BRAUCHEN EIGENE WORTE, sonst ebnet die Oberfläche wieder ein,
   * was der Server sauber trennt:
   *   * 409 -- die Kennung hängt schon an einem ANDEREN Spiel. Der Satz ist
   *     vermerkt, nur am falschen Ort; „nicht vermerkt" wäre schlicht falsch.
   *   * `link_skipped_reason` -- der Grund, warum im Spielplan kein Link steht.
   *     Ohne ihn ist die Frage von außen nicht zu beantworten.
   */
  private async _report(
    game: StreamingGame,
    broadcastId: string,
    streamId: string,
    titel: string,
    privacy: 'public' | 'unlisted',
    bound: boolean
  ): Promise<boolean> {
    try {
      const antwort = await firstValueFrom(
        this._streamingService.recordBroadcast(game.id, {
          broadcast_id: broadcastId,
          privacy_status: privacy,
          title: titel,
          stream_id: streamId,
          bound,
          // Die Mannschaft, deren Schlüssel gebunden wurde (api#877): Der Server
          // hält genau diese fest, auch wenn jemand die Auswahl inzwischen
          // geändert hat.
          stream_key_team_id: game.stream_key_team?.team_id ?? null,
        })
      );

      // Nur beim abschließenden Aufruf: Vorher ist „noch nicht gebunden" die
      // erwartete Antwort und kein Hinweis wert.
      if (
        bound &&
        antwort.link_written === false &&
        antwort.link_skipped_reason
      ) {
        this._linkHinweise.set(game.id, antwort.link_skipped_reason);
      }
      return true;
    } catch (error) {
      this._capture(error);
      if (error instanceof HttpErrorResponse && error.status === 409) {
        this._konflikte.set(
          game.id,
          error.error?.error ??
            'Diese Übertragung ist bereits einem anderen Spiel zugeordnet.'
        );
      }
      return false;
    }
  }

  private async _thumbnail(
    game: StreamingGame,
    broadcastId: string
  ): Promise<true | string> {
    if (!game.game_day) {
      this._capture(
        new Error(`Spiel ${game.id} ohne Spieltag -- kein Thumbnail`)
      );
      return 'ohne Thumbnail (dem Spiel fehlt der Spieltag)';
    }

    try {
      const league = await this._league(game.game_day.league_id);
      const { blob, result } = await renderThumbnailPng(
        thumbnailInput({ game, gameDay: game.game_day }, league)
      );
      await this._youtubeService.uploadThumbnail(broadcastId, blob);

      if (!league) {
        return 'Thumbnail ohne Liganamen und Ligazeichen (Ligadaten nicht ladbar)';
      }
      // Das Partnerlogo ist eine Zusage an den Partner: Fehlt es, muss das in
      // der Zeile stehen, sonst geht ein Bild ohne Logo still zu YouTube.
      // `loadImage` wirft nicht, also erfährt auch Sentry nichts davon.
      return result.missing.includes('partner')
        ? 'Thumbnail ohne Partnerlogo hochgeladen (Logo nicht ladbar)'
        : true;
    } catch (error) {
      this._capture(error);
      return `Thumbnail nicht hochgeladen (${this._fehlertext(error, 'unbekannter Grund')})`;
    }
  }

  private async _playlist(
    game: StreamingGame,
    broadcastId: string
  ): Promise<boolean> {
    const name = game.league?.stream_playlist?.trim();
    // Keine Playlist gepflegt heißt "gehört in keine" -- genau die Zeilen, die
    // in der alten Vorlage "KEINE PLAYLIST" trugen. Das ist kein Fehlschlag.
    if (!name) return true;

    try {
      let playlistId = this._playlistCache.get(name);
      if (!playlistId) {
        playlistId = await this._youtubeService.ensurePlaylist(name);
        this._playlistCache.set(name, playlistId);
      }
      await this._youtubeService.addToPlaylist(playlistId, broadcastId);
      return true;
    } catch (error) {
      this._capture(error);
      return false;
    }
  }

  private _result(
    game: StreamingGame,
    level: CreationResult['level'],
    text: string
  ): void {
    this.results.set(game.id, { level, text });
    this._cdr.markForCheck();
  }

  /**
   * Die Vorlagen für Titel und Beschreibung.
   *
   * EIN FEHLSCHLAG DARF HIER NICHT STILL SEIN. Ohne Vorlage bleiben die Felder
   * leer, der Vorlagenblock ist zugeklappt, und niemand sieht es -- der nächste
   * Stapel ginge mit leeren Titeln an YouTube. Deshalb Meldung, Sentry und ein
   * Riegel vor dem Anlegen.
   */
  private _loadTemplates(): void {
    this._streamingService.getTemplates().subscribe({
      next: (templates) => {
        this.templatesFailed = false;
        this._applyTemplates(templates);
        this._cdr.markForCheck();
      },
      error: (error) => {
        this._capture(error);
        this.templatesFailed = true;
        this._notificationService.error(
          'Die Vorlagen für Titel und Beschreibung ließen sich nicht laden. ' +
            'Vor dem Anlegen von Übertragungen bitte die Seite neu laden.'
        );
        this._cdr.markForCheck();
      },
    });
  }

  private _applyTemplates(templates: StreamingTemplates): void {
    this.templates = templates;
    this.titleTemplate = templates.title;
    this.descriptionTemplate = templates.description;
  }

  /**
   * Die Liga, je Kennung einmal geholt.
   *
   * Ein Stapel über ein Wochenende umfasst mehrere Ligen; ohne diesen
   * Zwischenspeicher liefe je Spiel ein eigener Abruf. Ein Fehlschlag wird NICHT
   * behalten, sonst lieferte ein zweiter Klick nach einem kurzen Netzproblem
   * stillschweigend wieder Bilder ohne Wortmarke.
   */
  private async _league(leagueId: number): Promise<League | null> {
    const gemerkt = this._leagueCache.get(leagueId);
    if (gemerkt) return gemerkt;
    // Innerhalb eines Durchgangs nicht je Spiel wiederholen.
    if (this._leagueFailed.has(leagueId)) return null;

    const league = await firstValueFrom(
      this._leagueService.getSingleLeague(leagueId).pipe(
        catchError((error) => {
          this._capture(error);
          return of(null);
        })
      )
    );

    if (league) this._leagueCache.set(leagueId, league);
    else this._leagueFailed.add(leagueId);
    return league;
  }

  private _loadLeagues(): void {
    this._leagueService.getAdminLeagues().subscribe({
      next: (operations) => {
        this.leagues = (operations ?? [])
          .flatMap((operation) => operation.leagues ?? [])
          .map((league) => ({ id: league.id, name: league.name }))
          .sort((a, b) => a.name.localeCompare(b.name, 'de'));
        this._cdr.markForCheck();
      },
      error: (error) => {
        // Ohne Meldung sähe der Zuschnitt „Spieltag einer Liga" aus, als gäbe
        // es für diese Person keine Ligen: leeres Auswahlfeld, dauerhaft
        // ausgegrauter Knopf, kein Grund irgendwo.
        this._capture(error);
        this._notificationService.error(
          'Die Ligen ließen sich nicht laden. Der Zuschnitt nach Spieltag steht deshalb nicht zur Verfügung.'
        );
        this._cdr.markForCheck();
      },
    });
  }

  private _zipName(): string {
    if (this.mode === 'matchday') {
      const liga = this.leagues.find((entry) => entry.id === this.leagueId);
      return `thumbnails-${filenameSlug(liga?.name || 'liga')}-spieltag-${
        this.gameDayNumber
      }.zip`;
    }

    return `thumbnails-${filenameSlug(this.from)}-bis-${filenameSlug(
      this.to
    )}.zip`;
  }

  /**
   * Meldet nur, was NICHT die geplante Antwort des Servers ist.
   *
   * Eine 4xx ist hier die Auskunft und keine Störung: „dieser Schlüssel hängt
   * schon an jener Mannschaft", „der Kanal darf nicht senden", „Google hat
   * keinen dauerhaften Zugang geliefert". Der ErrorInterceptor zeigt sie dem
   * Anwender an; in Sentry wäre sie Rauschen auf einem Kontingent, das sich
   * Frontend und API teilen.
   */
  private _captureUnerwartet(error: unknown): void {
    const status = error instanceof HttpErrorResponse ? error.status : 0;
    if (status >= 400 && status < 500) return;

    this._capture(error);
  }

  private _capture(error: unknown): void {
    Sentry.captureException(error, {
      tags: { feature: 'streaming-admin' },
      extra: {
        mode: this.mode,
        from: this.from,
        to: this.to,
        leagueId: this.leagueId,
        gameDayNumber: this.gameDayNumber,
      },
    });
  }
}

/**
 * Freitag bis Sonntag der kommenden Runde als Vorbelegung.
 *
 * Gespielt wird am Wochenende, und eingerichtet wird in der Woche davor. Ein
 * Vorschlag „heute bis heute" wäre an fast jedem Tag leer und sähe aus, als
 * gäbe es nichts einzurichten. Ab Freitag zeigt das laufende Wochenende, davor
 * das kommende.
 */
export function kommendesWochenende(heute = new Date()): [string, string] {
  const freitag = new Date(heute);
  // 0 = Sonntag … 5 = Freitag, 6 = Samstag.
  const tag = freitag.getDay();
  const bisFreitag = tag === 0 ? -2 : tag <= 5 ? 5 - tag : -1;
  freitag.setDate(freitag.getDate() + bisFreitag);

  const sonntag = new Date(freitag);
  sonntag.setDate(sonntag.getDate() + 2);

  return [isoDate(freitag), isoDate(sonntag)];
}

function isoDate(date: Date): string {
  // Nicht `toISOString`: Das rechnet nach UTC um und liefert in der deutschen
  // Sommerzeit vor 2 Uhr den Vortag.
  const monat = String(date.getMonth() + 1).padStart(2, '0');
  const tag = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${monat}-${tag}`;
}
