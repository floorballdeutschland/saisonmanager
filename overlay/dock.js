/*
 * Bedienfeld der Livestream-Overlays.
 *
 * Liest denselben Endpunkt wie die Bühne und schreibt den Steuerzustand
 * zurück. Der Zustand liegt auf dem Server und nicht im Browser: So überlebt
 * er das Neuladen einer Browser-Quelle mitten im Spiel, und die Regie kann
 * auch von einem zweiten Rechner aus bedienen.
 *
 * Die Uhr wird ausschließlich hier gesetzt. Die Bühne rechnet nur noch aus,
 * was im Zustand steht.
 */
(function () {
  "use strict";

  var params = new URLSearchParams(window.location.search);
  var token = params.get("token");

  var POLL_MS = 2000;
  var ERROR_BACKOFF_MAX_MS = 30000;
  var REQUEST_TIMEOUT_MS = 4000;

  var state = {
    control: {},
    // Was der Server zuletzt bestätigt hat. `control` trägt dagegen schon den
    // gedrückten, vielleicht nie gespeicherten Stand. Die Rückmeldung, was in
    // der Bühne steht, darf nur hieraus kommen: Erreichte das Dock den Server
    // nicht, zeigte es sonst „Bühne: …“, während in OBS nichts kam
    // (saisonmanager-feedback#72, das Spiel Eiche Horn gegen Bonn am 26.09.:
    // dessen Link wurde nie beschrieben).
    confirmed: {},
    // Zeitstempel des zuletzt gesehenen Zustands. Geht mit jedem Schreiben
    // mit, damit der Server einen Schreibvorgang auf altem Stand abweisen
    // kann (zwei geöffnete Docks).
    stateUpdatedAt: null,
    game: null,
    gameDay: null,
    lastVersion: null,
    clockOffset: null,
    errorDelay: 2000,
    // Solange ein eigener Schreibvorgang läuft, wird der Zustand aus einer
    // Abfrage nicht zurückgespielt: Sonst springt ein gerade gedrückter Knopf
    // kurz in den alten Zustand.
    writeInFlight: false,
    // Drücke, die während eines laufenden Schreibvorgangs anfielen.
    pendingChanges: null,
    // Bleibt stehen, bis der nächste Schreibvorgang beginnt. Eine verlorene
    // Änderung darf nicht nach zwei Sekunden hinter „Verbunden" verschwinden.
    writeError: null,
    // Endgültig abgewiesen (Token fehlt oder abgelaufen).
    terminal: false,
    // Interview: gewählte Mannschaft und Trikotnummer.
    ivSide: "home",
    ivNumber: null,
    // Spiel, zu dem die Interview-Auswahl gehört.
    ivGameId: null,
  };

  // Standardtext des Hinweises unter der Zeitanzeige. Steht hier und nicht nur
  // im dock.html, weil er nach einer Absage wiederhergestellt wird.
  var CLOCK_HINT =
    "Zeit eintippen, etwa 12:34 oder 1234, und mit der Eingabetaste " +
    "übernehmen. Esc verwirft.";

  var el = {};
  [
    "dock",
    "status",
    "game-select",
    "scoreboard-toggle",
    "score-line",
    "clock-visible",
    "clock-display",
    "clock-start",
    "clock-minus",
    "clock-plus",
    "clock-minus-fine",
    "clock-plus-fine",
    "clock-reset",
    "clock-drift",
    "pen-visible",
    "pen-empty",
    "pen-list",
    "clock-input-hint",
    "lt-goal",
    "lt-penalty",
    "lt-venue",
    "lt-off",
    "lt-text",
    "lt-text-kicker",
    "lt-text-main",
    "lt-onair",
    "sb-position",
    "sb-compact",
    "shot-period",
    "jersey-reset",
    "jersey-home-team",
    "jersey-home-name",
    "jersey-home-swatches",
    "jersey-guest-team",
    "jersey-guest-name",
    "jersey-guest-swatches",
    "col-accent",
    "col-accent-alt",
    "col-reset",
    "col-state",
    "col-warn",
    "iv-teams",
    "iv-players",
    "iv-show",
    "override-toggle",
    "override-controls",
    "override-display",
    "override-warn",
    "thumbs-link",
  ].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  // Tastenkürzel. EINE Tabelle für Wirkung und Beschriftung: `bindHotkeys`
  // löst die Taste über dieselbe Zeile aus, aus der es das Zeichen an den Knopf
  // schreibt. Eine Legende, die daneben pflegbar wäre, liefe irgendwann
  // auseinander.
  //
  // Nur einzelne Tasten ohne Zusatztaste, denn ein Stream Deck schickt genau
  // das. Ziffern für die Bauchbinde, weil sie in einer Reihe liegen; Buchstaben
  // dort, wo sie zum Wort passen.
  var HOTKEYS = [
    { key: "1", sel: "#lt-goal", badge: "1" },
    { key: "2", sel: "#lt-penalty", badge: "2" },
    { key: "3", sel: "#lt-venue", badge: "3" },
    { key: "4", sel: "#lt-text", badge: "4" },
    { key: "0", sel: "#lt-off", badge: "0" },
    { key: "5", sel: "#iv-show", badge: "5" },
    { key: "s", sel: "#scoreboard-toggle", badge: "S" },
    { key: "u", sel: "#clock-visible", badge: "U" },
    { key: " ", sel: "#clock-start", badge: "Leer" },
    { key: "-", sel: "#clock-minus", badge: "−" },
    { key: "+", sel: "#clock-plus", badge: "+" },
    // Komma und Punkt für die Sekundenschritte, wie der Einzelbildschritt in
    // jedem Schnittprogramm. Sie liegen nebeneinander und in derselben
    // Reihenfolge wie die Wirkung: links zurück, rechts vor.
    { key: ",", sel: "#clock-minus-fine", badge: "," },
    { key: ".", sel: "#clock-plus-fine", badge: "." },
    { key: "r", sel: "#clock-reset", badge: "R" },
    // Z wie Zeitstrafe. S ist die Anzeigetafel, U die Uhr.
    { key: "z", sel: "#pen-visible", badge: "Z" },
    { key: "x", sel: "#override-toggle", badge: "X" },
    { key: "q", sel: '[data-ov="home-1"]', badge: "Q" },
    { key: "w", sel: '[data-ov="home+1"]', badge: "W" },
    { key: "o", sel: '[data-ov="guest-1"]', badge: "O" },
    { key: "p", sel: '[data-ov="guest+1"]', badge: "P" },
  ];

  // Bauchbinden-Knopf zu der Art, die er einblendet. Grundlage der
  // Rückmeldung, welcher Knopf gerade in der Bühne steht.
  var LT_BUTTONS = [
    { id: "lt-goal", kind: "goal" },
    { id: "lt-penalty", kind: "penalty" },
    { id: "lt-venue", kind: "venue" },
    { id: "lt-text", kind: "text" },
    { id: "iv-show", kind: "interview" },
  ];

  if (!token) {
    setStatus(
      "Kein Token in der URL. Der Link stammt aus dem Spielbericht.",
      true
    );
    return;
  }

  // Die Thumbnail-Seite liest dasselbe Token. Relativ, damit sie von derselben
  // Herkunft kommt wie das Bedienfeld: Wappen und Ligazeichen liegen dort
  // unter /api/storage, und nur dann bleibt die Leinwand unverunreinigt.
  if (el["thumbs-link"]) {
    el["thumbs-link"].href =
      "/livestream-thumbnails?token=" + encodeURIComponent(token);
  }

  function setStatus(text, isError) {
    el.status.textContent = text;
    el.status.classList.toggle("dk-status--error", Boolean(isError));
  }

  // ── Abruf ───────────────────────────────────────────────────────────────

  // Wie auf der Bühne: Ein Abruf, der nie zurückkommt, plant auch keinen
  // nächsten ein. Beim Bedienfeld wäre das noch schlimmer, weil ein hängender
  // Schreibvorgang zusätzlich die Übernahme fremder Änderungen dauerhaft
  // blockierte, während oben weiter „Verbunden" steht.
  function fetchWithTimeout(url, options) {
    var controller =
      typeof AbortController === "function" ? new AbortController() : null;
    var opts = Object.assign(
      { credentials: "omit", cache: "no-store" },
      options || {}
    );
    if (controller) opts.signal = controller.signal;

    var timer = window.setTimeout(function () {
      if (controller) controller.abort();
    }, REQUEST_TIMEOUT_MS);

    return fetch(url, opts).then(
      function (res) {
        window.clearTimeout(timer);
        return res;
      },
      function (err) {
        window.clearTimeout(timer);
        throw err;
      }
    );
  }

  function poll() {
    var url = "/api/v2/public/overlay/live?token=" + encodeURIComponent(token);
    if (state.lastVersion !== null) {
      url += "&v=" + encodeURIComponent(state.lastVersion);
    }

    fetchWithTimeout(url)
      .then(function (res) {
        // Kein oder abgelaufenes Token: Weiterfragen bringt nichts, und
        // „HTTP 410" sagt niemandem, was zu tun ist.
        if (res.status === 400 || res.status === 410) {
          state.terminal = true;
          throw new Error(
            "Der Overlay-Zugang ist abgelaufen oder wurde zurückgezogen."
          );
        }
        // Noch nicht gültig: Der Zugang gilt ab 7 Tagen vor dem Spieltag.
        // Bewusst NICHT endgültig, das Dock fragt weiter und springt am
        // Spieltag von selbst an. Die Meldung des Servers nennt den Beginn.
        if (res.status === 403) {
          return res
            .json()
            .catch(function () {
              return {};
            })
            .then(function (body) {
              var notYet = new Error(
                body.message || "Der Overlay-Zugang gilt noch nicht."
              );
              notYet.fromServer = true;
              throw notYet;
            });
        }
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (body) {
        apply(body);
        state.errorDelay = 2000;
        // Ein gescheiterter Schreibvorgang darf nicht von der nächsten
        // erfolgreichen Abfrage überschrieben werden: Sonst blinkt der Hinweis
        // zwei Sekunden und danach steht wieder „Verbunden", obwohl der Druck
        // verloren ist.
        if (!state.writeError) setStatus("Verbunden", false);
        window.setTimeout(poll, POLL_MS);
      })
      .catch(function (err) {
        // Ein „Failed to fetch" oder „HTTP 502" allein sagt der Regie nicht,
        // dass gerade NICHTS in OBS ankommt. Genau das blieb am 26.09.
        // unbemerkt (saisonmanager-feedback#72).
        setStatus(
          state.terminal || err.fromServer
            ? err.message
            : "Keine Verbindung zum Server, Einblendungen kommen nicht an (" +
                err.message +
                ")",
          true
        );
        if (state.terminal) return;

        window.setTimeout(poll, state.errorDelay);
        state.errorDelay = Math.min(state.errorDelay * 2, ERROR_BACKOFF_MAX_MS);
      });
  }

  function apply(body) {
    trackClockOffset(body.server_time);

    // Nur übernehmen, wenn die Antwort NEUER ist als der eigene Stand. Eine
    // Abfrage, die vor dem letzten Schreibvorgang losgeschickt wurde, trüge
    // sonst den alten Zeitstempel zurück, und der nächste Druck käme vom
    // Server als veraltet zurück.
    var incoming = body.state_updated_at || null;
    var newer =
      state.stateUpdatedAt === null ||
      (incoming !== null && incoming >= state.stateUpdatedAt);

    if (!state.writeInFlight && newer) {
      state.control = body.state || {};
      state.confirmed = state.control;
      state.stateUpdatedAt = incoming;
    }

    if (body.game) {
      state.game = body.game;
      state.lastVersion = body.game_version;
    } else if (body.game_version !== state.lastVersion) {
      state.lastVersion = null;
    }

    render();
  }

  function trackClockOffset(serverTime) {
    if (typeof serverTime !== "number") return;
    var sample = serverTime - Date.now();
    state.clockOffset =
      state.clockOffset === null
        ? sample
        : state.clockOffset * 0.8 + sample * 0.2;
  }

  function serverNow() {
    return Date.now() + (state.clockOffset || 0);
  }

  // ── Schreiben ───────────────────────────────────────────────────────────

  // Immer der ganze Zustand: Die Einblendungen hängen voneinander ab, ein
  // Teilupdate müsste diese Regeln ein zweites Mal kennen.
  //
  // Es läuft immer nur EIN Schreibvorgang. Wer währenddessen weiterdrückt,
  // sammelt sich in `pendingChanges` und wird danach nachgeschickt. Ohne das
  // läsen zwei schnell aufeinanderfolgende Drücke denselben Zeitstempel, der
  // zweite käme als veraltet zurück und wäre verloren, gemeldet als fremdes
  // Bedienfeld. Betroffen wären ausgerechnet die Knöpfe, die man mehrfach
  // hintereinander drückt: die Zehn-Sekunden-Schritte und die Übersteuerung.
  function writeState(changes) {
    state.control = Object.assign({}, state.control, changes);
    render();

    if (state.writeInFlight) {
      state.pendingChanges = Object.assign(state.pendingChanges || {}, changes);
      return;
    }

    flushWrite();
  }

  function flushWrite() {
    state.writeInFlight = true;
    // Der Fehler des vorigen Versuchs gilt nicht für diesen. Sonst stünde ein
    // laufender Druck schon als „Nicht gespeichert“ da, bevor er gescheitert
    // ist.
    state.writeError = null;

    fetchWithTimeout(
      "/api/v2/public/overlay/state?token=" + encodeURIComponent(token),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state: state.control,
          state_updated_at: state.stateUpdatedAt,
        }),
      }
    )
      .then(function (res) {
        return res.json().then(function (body) {
          return { status: res.status, body: body || {} };
        });
      })
      .then(function (res) {
        if (res.status === 409) {
          // Ein zweites Bedienfeld war schneller. Dessen Stand gewinnt, damit
          // nicht zwei Regien gegeneinander schreiben.
          state.control = res.body.state || {};
          state.confirmed = state.control;
          state.stateUpdatedAt = res.body.state_updated_at || null;
          state.pendingChanges = null;
          state.writeError = "Ein anderes Bedienfeld hat den Zustand geändert.";
          setStatus(state.writeError, true);
          return;
        }
        if (res.status < 200 || res.status >= 300) {
          throw new Error(res.body.message || "HTTP " + res.status);
        }

        state.control = res.body.state || {};
        state.confirmed = state.control;
        state.stateUpdatedAt = res.body.state_updated_at || null;
        state.writeError = null;
        setStatus("Verbunden", false);
      })
      .catch(function (err) {
        state.writeError = "Nicht gespeichert: " + err.message;
        setStatus(state.writeError, true);
      })
      .then(function () {
        state.writeInFlight = false;

        if (state.pendingChanges) {
          // Die Antwort des Servers hat `control` eben durch seinen Stand
          // ersetzt, und der kennt die gesammelten Drücke noch nicht. Ohne
          // sie erneut aufzulegen, schickte das Nachsenden den Serverstand
          // zurück und der letzte Druck (Spieler 9 statt 7) wäre still weg.
          state.control = Object.assign(
            {},
            state.control,
            state.pendingChanges
          );
          state.pendingChanges = null;
          flushWrite();
        } else {
          render();
        }
      });
  }

  // ── Uhr ─────────────────────────────────────────────────────────────────

  function clockState() {
    return (
      state.control.clock || { running: false, elapsed_ms: 0, visible: true }
    );
  }

  function elapsedMs() {
    var c = clockState();
    var ms = Number(c.elapsed_ms) || 0;
    if (c.running && c.anchor_ms) {
      ms += Math.max(0, serverNow() - Number(c.anchor_ms));
    }
    return ms;
  }

  function setClock(changes) {
    writeState({ clock: Object.assign({}, clockState(), changes) });
  }

  function toggleClockRunning() {
    var c = clockState();
    if (c.running) {
      // Beim Anhalten den erreichten Stand festschreiben, sonst liefe die Uhr
      // beim nächsten Start ab dem alten Anker weiter.
      setClock({ running: false, elapsed_ms: elapsedMs(), anchor_ms: null });
    } else {
      setClock({ running: true, anchor_ms: serverNow() });
    }
  }

  function nudgeClock(deltaMs) {
    var next = Math.max(0, elapsedMs() + deltaMs);
    setClock({
      elapsed_ms: next,
      anchor_ms: clockState().running ? serverNow() : null,
    });
  }

  // Die Uhr auf einen eingetippten Stand setzen. Wie `nudgeClock`, nur absolut
  // -- und mit demselben Grund für den wandernden Anker: Bliebe er stehen,
  // rechnete `elapsedMs` den eingetippten Stand sofort wieder um die Zeit seit
  // dem alten Anker hoch, und die Korrektur wäre nach einem Wimpernschlag weg.
  function setClockTo(ms) {
    setClock({
      elapsed_ms: Math.max(0, ms),
      anchor_ms: clockState().running ? serverNow() : null,
    });
  }

  // ── Anzeige ─────────────────────────────────────────────────────────────

  function render() {
    renderGameSelect();
    renderScoreboard();
    renderClockUi();
    renderPenalties();
    renderLowerThird();
    renderColors();
    renderJerseys();
    renderInterview();
    renderOverride();
    renderShotmap();
  }

  // Zeitraum des Vollbilds „Schussbild". Das Bild selbst schaltet OBS, hier
  // steht nur, was es zeigt. Ohne Wahl das ganze Spiel (SmShotmap.periodMode).
  function renderShotmap() {
    // Siehe renderLowerThird: ältere Fassung des dock.html im Cache.
    if (!el["shot-period"]) return;

    var abschnitt = state.control.shotmap_period === "current_period";
    el["shot-period"].textContent = abschnitt
      ? "Letzter Abschnitt"
      : "Ganzes Spiel";
    el["shot-period"].classList.toggle("dk-toggle--on", abschnitt);
  }

  // Welche Einblendung steht gerade in der Bühne? Der Zustand liegt auf dem
  // Server, also weiß das Bedienfeld es auch dann, wenn eine zweite Regie
  // gedrückt hat oder dieses Fenster neu geladen wurde.
  //
  // Deshalb aus `confirmed` und nicht aus `control`: Ein Druck, den der Server
  // (noch) nicht bestätigt hat, steht nicht in der Bühne. Solange er unterwegs
  // ist, heißt es „wird gespeichert“, scheitert er, „nicht gespeichert“.
  //
  // „Bühne“ und nicht „auf Sendung“: Ob die Bühne im Programm liegt oder
  // gerade ein Vollbild darüber, entscheidet OBS. Das Bedienfeld erfährt davon
  // nichts und darf es deshalb nicht behaupten.
  function renderLowerThird() {
    // Das Bedienfeld muss auch mit einem älteren, zwischengespeicherten
    // dock.html laufen (`Cache-Control` für /overlay/ ist noch offen). Fehlt
    // ein Element, würde der Zugriff werfen -- und weil `render` aus dem Poll
    // heraus läuft, landete der Fehler in der Statuszeile und das Bedienfeld
    // rendert bis zum Neuladen NIE mehr. `bindHotkeys` hält es genauso.
    if (!el["lt-onair"] || !el["lt-off"]) return;

    var lt = state.confirmed.lower_third || null;
    var kind = lt && lt.kind;
    var wanted = state.control.lower_third || null;
    var offen = JSON.stringify(wanted) !== JSON.stringify(lt);
    var gescheitert = offen && Boolean(state.writeError);

    LT_BUTTONS.forEach(function (entry) {
      if (el[entry.id]) {
        el[entry.id].classList.toggle("dk-btn--live", kind === entry.kind);
      }
    });

    // textContent, nicht innerHTML: Der Freitext kommt aus dem Feld daneben.
    var label = lowerThirdLabel(lt);
    if (gescheitert) label = "Nicht gespeichert";
    else if (offen) label = "Wird gespeichert …";
    el["lt-onair"].textContent = label;
    el["lt-onair"].classList.toggle(
      "dk-onair--live",
      Boolean(kind) && !gescheitert
    );
    el["lt-onair"].classList.toggle("dk-onair--error", gescheitert);

    // Ohne Einblendung gibt es nichts auszublenden. Der abgeschaltete Knopf ist
    // die zweite Rückmeldung: Er zeigt auch ohne Lesen des Textes, dass dieser
    // Bereich gerade nichts in der Bühne hat. Ein ungespeicherter Druck zählt
    // mit: Ihn muss man zurücknehmen können, bevor er doch noch durchgeht.
    el["lt-off"].disabled = !kind && !(wanted && wanted.kind);
  }

  function lowerThirdLabel(lt) {
    if (!lt || !lt.kind) return "aus";

    if (lt.kind === "goal") return "Bühne: letztes Tor";
    if (lt.kind === "penalty") return "Bühne: letzte Strafe";
    if (lt.kind === "venue") return "Bühne: Paarung";
    // Der eingeblendete Text, nicht der im Feld: Wer nach dem Einblenden
    // weitertippt, soll sehen, was tatsächlich unten im Bild steht.
    if (lt.kind === "text") return "Bühne: " + (lt.main || "Freitext");

    if (lt.kind === "interview") {
      var player = rosterPlayer(lt.side, lt.number);
      // Auch ohne auflösbaren Eintrag die Nummer nennen: Zeigt die Bühne
      // gerade nichts, weil die Aufstellung nachträglich geändert wurde, ist
      // das hier die einzige Spur.
      return (
        "Bühne: Interview " + (player ? playerName(player) : "Nr. " + lt.number)
      );
    }

    return "Bühne: Einblendung";
  }

  function renderGameSelect() {
    if (!state.gameDay) return;

    if (el["game-select"].dataset.filled !== "1") fillGameSelect();

    // Abgleich bei JEDEM Rendern, nicht nur beim Füllen: Sonst zeigt die
    // Auswahl dauerhaft ein anderes Spiel als der Server, etwa wenn der
    // Spieltag vor der ersten Abfrage geladen war, ein zweites Bedienfeld
    // umschaltet oder ein 409 den eigenen Wechsel zurücknimmt.
    var active = state.control.active_game_id || (state.game && state.game.id);
    if (active && el["game-select"].value !== String(active)) {
      el["game-select"].value = String(active);
    }
  }

  function fillGameSelect() {
    state.gameDay.games.forEach(function (g) {
      var opt = document.createElement("option");
      opt.value = String(g.id);
      // textContent über die Option: Mannschaftsnamen kommen aus der Datenbank.
      opt.textContent =
        (g.start_time ? g.start_time + " " : "") +
        (g.home_team || "?") +
        " gegen " +
        (g.guest_team || "?");
      el["game-select"].appendChild(opt);
    });
    el["game-select"].dataset.filled = "1";
  }

  function renderScoreboard() {
    var on = state.control.scoreboard_visible !== false;
    el["scoreboard-toggle"].textContent = on ? "Sichtbar" : "Ausgeblendet";
    el["scoreboard-toggle"].classList.toggle("dk-toggle--on", on);

    // Ein unbekannter Wert (andere Fassung des Bedienfelds, Tippfehler) laesst
    // die Auswahl leer stehen. Dann lieber den Standard zeigen, den die Bühne
    // in dem Fall ohnehin verwendet.
    // Nicht überschreiben, während die Regie in der Liste steht: Der Abruf
    // läuft alle zwei Sekunden.
    if (document.activeElement !== el["sb-position"]) {
      el["sb-position"].value =
        state.control.scoreboard_position || "bottom-left";
      if (!el["sb-position"].value) el["sb-position"].value = "bottom-left";
    }

    // Siehe renderLowerThird: ältere Fassung des dock.html im Cache.
    if (el["sb-compact"]) {
      var kompakt = state.control.scoreboard_compact === true;
      el["sb-compact"].textContent = kompakt ? "Kompakt" : "Standard";
      el["sb-compact"].classList.toggle("dk-toggle--on", kompakt);
    }

    el["score-line"].textContent = state.game
      ? teamLabel(state.game.home) +
        " " +
        (state.game.result_string || "0:0") +
        " " +
        teamLabel(state.game.guest)
      : "–";
  }

  function renderClockUi() {
    var c = clockState();
    // Einmal rechnen und weiterreichen: Wenn Anzeige und Abweichungshinweis
    // getrennt rechnen, stehen zwei Zeiten mit einer Sekunde Unterschied
    // untereinander, und das sieht nach einem Fehler aus.
    var ms = elapsedMs();

    // NICHT während des Tippens. Die Anzeige ist zugleich das Eingabefeld und
    // wird zehnmal je Sekunde neu gesetzt: Ohne diese Ausnahme wäre jede
    // eingetippte Ziffer nach 100 ms wieder überschrieben.
    //
    // `document.hasFocus()` gehört dazu: Wer ins Feld klickt und dann zum
    // OBS-Hauptfenster wechselt, lässt den Fokus dort liegen. Ohne diese
    // Bedingung stand die Uhr im Bedienfeld danach still, und zwar ohne
    // Hinweis -- auf Sendung läuft sie weiter, sie wird hier nur angezeigt.
    var feld = el["clock-display"];
    if (!tippt(feld)) {
      // In einem älteren, zwischengespeicherten dock.html steht hier noch ein
      // `div`. `value` liefe dort ins Leere, und die Uhr stünde still, ohne
      // dass etwas darauf hindeutet.
      if (feld.tagName === "INPUT") {
        feld.value = formatClock(ms);
      } else {
        feld.textContent = formatClock(ms);
      }
      // Nur wenn etwas zurückzunehmen ist: `renderClockUi` läuft zehnmal je
      // Sekunde, der Hinweis würde sonst in jedem Durchlauf neu geschrieben.
      if (feld.classList.contains("dk-clock--invalid")) {
        feld.classList.remove("dk-clock--invalid");
        clockHint(null);
      }
    }
    el["clock-start"].textContent = c.running ? "Anhalten" : "Start";

    var visible = c.visible !== false;
    el["clock-visible"].textContent = visible ? "Sichtbar" : "Ausgeblendet";
    el["clock-visible"].classList.toggle("dk-toggle--on", visible);

    // Beim Tippen auch den Abweichungshinweis stehen lassen: Sonst stünde
    // unter der getippten Zeit ein Satz über den laufenden Stand, also zwei
    // Zeiten, die sich widersprechen.
    if (!tippt(feld)) renderDrift(ms);
  }

  // Liegt der Fokus zum Tippen in diesem Feld? Nur dann, wenn auch das Fenster
  // ihn hat -- siehe oben.
  function tippt(feld) {
    return document.activeElement === feld && document.hasFocus();
  }

  // Der Hinweis unter dem Feld. `null` stellt den Standardtext wieder her: Er
  // nennt die Form, und genau die braucht es nach einer Absage erst recht.
  function clockHint(text, fehler) {
    var hinweis = el["clock-input-hint"];
    if (!hinweis) return;

    hinweis.textContent = text || CLOCK_HINT;
    hinweis.classList.toggle("dk-hint--error", !!fehler);
  }

  // Ohne Mannschaft bleibt das Feld leer statt „null": OverlayPayload liefert
  // das Objekt auch für ein noch nicht gesetztes Team.
  function teamLabel(team) {
    return (team && (team.short_name || team.name)) || "";
  }

  function formatClock(ms) {
    var total = Math.floor(Math.max(0, ms) / 1000);
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return minutes + ":" + (seconds < 10 ? "0" : "") + seconds;
  }

  // Weicht die getippte Ereigniszeit von der Uhr ab, wird das gemeldet, aber
  // nicht selbsttätig korrigiert: Das Sekretariat tippt von Hand und kann sich
  // vertun, die Entscheidung gehört einem Menschen.
  function renderDrift(ms) {
    var goal = state.game && state.game.last_goal;
    var c = clockState();

    if (!goal || !goal.time || !c.running) {
      el["clock-drift"].classList.add("dk-hidden");
      return;
    }

    var reported = parseClock(goal.time);
    if (reported === null) {
      el["clock-drift"].classList.add("dk-hidden");
      return;
    }

    var diff = Math.abs(reported - ms);
    if (diff < 20000) {
      el["clock-drift"].classList.add("dk-hidden");
      return;
    }

    el["clock-drift"].textContent =
      "Das Sekretariat hat das letzte Tor bei " +
      goal.time +
      " eingetragen, die Uhr steht bei " +
      formatClock(ms) +
      ".";
    el["clock-drift"].classList.remove("dk-hidden");
  }

  function parseClock(text) {
    var m = /^(\d{1,3}):(\d{2})$/.exec(String(text).trim());
    if (!m) return null;
    return (Number(m[1]) * 60 + Number(m[2])) * 1000;
  }

  // Dasselbe aus der Hand der Regie, und deshalb großzügiger als `parseClock`:
  // Das dort erwartete `12:34` kommt aus der Datenbank, hier tippt ein Mensch
  // unter Zeitdruck. Ein Ziffernblock hat keinen Doppelpunkt, also gilt auch
  // eine reine Ziffernfolge -- die letzten beiden Stellen sind die Sekunden,
  // der Rest sind Minuten (`1234` -> 12:34, `45` -> 0:45).
  //
  // Sekunden ab 60 werden abgewiesen statt umgerechnet: `1:75` ist mit hoher
  // Wahrscheinlichkeit ein Vertipper, und eine stillschweigend auf 2:15
  // gestellte Uhr fiele erst auf Sendung auf.
  function parseClockInput(text) {
    var roh = String(text).trim();

    // NICHT über `parseClock`: Das liest die Zeiten des Spielberichts und
    // rechnet `1:75` stillschweigend in 2:15 um. Hier tippt ein Mensch, und
    // genau dieser Wert ist mit hoher Wahrscheinlichkeit ein Vertipper -- eine
    // stillschweigend umgerechnete Uhr fiele erst auf Sendung auf.
    var geteilt = /^(\d{1,3}):(\d{2})$/.exec(roh);
    if (geteilt) {
      var sek = Number(geteilt[2]);
      if (sek > 59) return null;
      return (Number(geteilt[1]) * 60 + sek) * 1000;
    }

    if (!/^\d{1,5}$/.test(roh)) return null;

    // `slice(-2)` nimmt bei einer ein- oder zweistelligen Eingabe alles und
    // `slice(0, -2)` bleibt leer -- „45" sind damit ohne Sonderfall 45
    // Sekunden.
    var sekunden = Number(roh.slice(-2));
    var minuten = Number(roh.slice(0, -2) || "0");
    if (sekunden > 59) return null;

    return (minuten * 60 + sekunden) * 1000;
  }

  // ── Strafen ─────────────────────────────────────────────────────────────
  //
  // Gerechnet wird in penalties.js, gemeinsam mit der Bühne: Was hier in der
  // Liste steht, steht dort im Bild.
  //
  // Der Knopf „Beendet" ist der Grund, warum es diese Karte überhaupt gibt.
  // Eine kleine Strafe endet beim Überzahltor, das rechnet die Bühne mit --
  // aber der Spielbericht hält nicht fest, wann jemand die Strafbank
  // tatsächlich verlassen hat. Wer es im Bild sieht, drückt hier.

  // Aufgebaute Zeilen je Ereigniskennung. Die Restzeit wird im Sekundentakt
  // nachgezogen, die Zeile selbst nur, wenn sich die Liste ändert: Ein Knopf,
  // der zwischen Druck und Loslassen ausgetauscht wird, verschluckt den Druck.
  var penaltyRows = {};
  var penaltyKeys = null;

  function penaltyEntries() {
    // Ein Zwischenspeicher kann ein dock.html ohne penalties.js ausliefern.
    if (!window.SmPenalties) return [];
    // Ohne eingeblendete Uhr zeigt die Bühne keine Strafen. Dann hier auch
    // keine anbieten, sonst beendet die Regie etwas, das gar nicht im Bild
    // steht.
    if (!uhrImBild()) return [];

    return window.SmPenalties.laufende(state.game, state.control, elapsedMs());
  }

  // Steht die Spielzeit im Bild? Genau die Frage, die die Bühne stellt
  // (`clockElapsedMs` in overlay.js): Sie zeigt ohne GESCHRIEBENEN Uhrzustand
  // keine Uhr und damit auch keine Strafen.
  //
  // `clockState()` fällt dagegen auf `visible: true` zurück, damit die Knöpfe
  // darüber von Anfang an bedienbar sind. An einem frisch erzeugten Link hätte
  // das Bedienfeld deshalb Strafen samt „Beendet" angeboten, die auf Sendung
  // nirgends standen.
  function uhrImBild() {
    var clock = state.control.clock;
    return !!clock && clock.visible !== false;
  }

  function renderPenalties() {
    if (!el["pen-visible"] || !el["pen-empty"] || !el["pen-list"]) return;

    var visible = state.control.penalties_visible !== false;
    el["pen-visible"].textContent = visible ? "Sichtbar" : "Ausgeblendet";
    el["pen-visible"].classList.toggle("dk-toggle--on", visible);

    var entries = penaltyEntries();
    var keys = entries
      .map(function (entry) {
        return String(entry.event_id);
      })
      .join(",");

    if (keys !== penaltyKeys) {
      penaltyKeys = keys;
      penaltyRows = {};
      el["pen-list"].textContent = "";

      entries.forEach(function (entry) {
        var row = buildPenaltyRow(entry);
        penaltyRows[String(entry.event_id)] = row;
        el["pen-list"].appendChild(row.row);
      });
    }

    entries.forEach(function (entry) {
      var row = penaltyRows[String(entry.event_id)];
      if (row) {
        row.time.textContent = window.SmPenalties.restText(entry.remaining_ms);
      }
    });

    el["pen-list"].classList.toggle("dk-hidden", entries.length === 0);
    el["pen-empty"].textContent = penaltyHint();
    el["pen-empty"].classList.toggle("dk-hidden", entries.length > 0);
  }

  function penaltyHint() {
    if (!uhrImBild()) {
      return "Ohne eingeblendete Spielzeit zeigt die Bühne keine Strafen.";
    }
    return "Keine laufende Strafe.";
  }

  function buildPenaltyRow(entry) {
    var row = document.createElement("div");
    row.className = "dk-pen";

    var label = document.createElement("span");
    label.className = "dk-pen-text";
    // textContent: Das Mannschaftskürzel kommt aus der Datenbank.
    label.textContent =
      penaltySideLabel(entry.side) + " " + window.SmPenalties.nummerText(entry);

    var time = document.createElement("span");
    time.className = "dk-pen-time";
    time.textContent = window.SmPenalties.restText(entry.remaining_ms);

    var button = document.createElement("button");
    button.type = "button";
    button.className = "dk-btn";
    button.textContent = "Beendet";
    button.setAttribute("data-pen", String(entry.event_id));

    row.appendChild(label);
    row.appendChild(time);
    row.appendChild(button);

    return { row: row, time: time };
  }

  function penaltySideLabel(side) {
    var game = state.game;
    var team = game && (side === "home" ? game.home : game.guest);
    return teamLabel(team) || (side === "home" ? "Heim" : "Gast");
  }

  // ── Trikotfarben ────────────────────────────────────────────────────────

  // Die Farbfelder. Namen auf Deutsch, weil sie die Beschriftung sind (Tooltip
  // und Bildschirmleser) und in der Zeile über den Feldern stehen. Die Werte
  // sind kräftig gewählt: Ein Trikot wirkt in der Halle heller als ein
  // Farbbalken auf dunklem Grund, und blasse Töne verschwinden nach der
  // Videokompression zuerst.
  var JERSEY_COLORS = [
    { name: "Weiß", hex: "#ffffff" },
    { name: "Schwarz", hex: "#111111" },
    { name: "Grau", hex: "#8a8f98" },
    { name: "Gelb", hex: "#ffd400" },
    { name: "Orange", hex: "#f47c20" },
    { name: "Rot", hex: "#d7263d" },
    { name: "Weinrot", hex: "#7a1f2b" },
    { name: "Pink", hex: "#e04f9a" },
    { name: "Lila", hex: "#6f3aa8" },
    { name: "Hellblau", hex: "#4fa8e0" },
    { name: "Blau", hex: "#1f5fbf" },
    { name: "Dunkelblau", hex: "#13294b" },
    { name: "Grün", hex: "#1f9d55" },
    { name: "Dunkelgrün", hex: "#0b5d3b" },
  ];

  var JERSEY_SIDES = ["home", "guest"];

  // Das Spiel, für das Trikotfarben gelten sollen. Dieselbe Quelle wie die
  // Spielauswahl: Direkt nach dem Umschalten trägt `state.game` noch das alte
  // Spiel, bis der nächste Abruf die neuen Daten bringt.
  function activeGameId() {
    var id = state.control.active_game_id || (state.game && state.game.id);
    return id ? Number(id) : null;
  }

  // Die Trikotfarben des gewählten Spiels, jede geprüft. Gehören die
  // gespeicherten zu einem anderen Spiel, gelten sie hier als leer -- genauso
  // behandelt sie die Bühne, sobald sie die Daten des Spiels hat.
  function jerseyState() {
    var jerseys = state.control.jerseys || {};
    var passt =
      activeGameId() !== null && Number(jerseys.game_id) === activeGameId();

    return {
      home: passt ? jerseyHex(jerseys.home) : null,
      guest: passt ? jerseyHex(jerseys.guest) : null,
    };
  }

  // Der GEPRÜFTE Wert als kleingeschriebene Zeichenkette, sonst null. Nicht
  // der Rohwert: `String(["#ffffff"])` besteht die Prüfung, und das Array
  // selbst liesse danach `.toLowerCase()` werfen. Weil `render` auch vor
  // jedem Schreibvorgang läuft, ginge dann JEDER Druck im Bedienfeld verloren,
  // bis jemand das Spiel wechselt. Der Steuerzustand ist frei beschreibbar.
  function jerseyHex(raw) {
    var text = String(raw);
    return HEX_COLOR.test(text) ? text.toLowerCase() : null;
  }

  // Einmal aufbauen, danach nur noch markieren. Ein Neuaufbau bei jedem
  // Abruf tauschte die Knöpfe alle zwei Sekunden aus, und ein Druck, der
  // gerade in diesen Moment fällt, ginge verloren (wie bei den Strafen).
  function buildJerseySwatches() {
    JERSEY_SIDES.forEach(function (side) {
      var box = el["jersey-" + side + "-swatches"];
      if (!box || box.dataset.filled === "1") return;

      box.appendChild(swatchButton(side, "", "keine"));
      JERSEY_COLORS.forEach(function (color) {
        box.appendChild(swatchButton(side, color.hex, color.name));
      });

      // Der freie Wähler für alles, was die Liste nicht hat. Das Farbfeld des
      // Betriebssystems, also ohne englische Farbnamen.
      var label = document.createElement("label");
      label.className = "dk-swatch dk-swatch--custom";
      label.title = "Andere Farbe";
      var input = document.createElement("input");
      input.type = "color";
      input.setAttribute("data-jersey-side", side);
      input.setAttribute("aria-label", sideWord(side) + ": andere Farbe");
      label.appendChild(input);
      box.appendChild(label);

      box.dataset.filled = "1";
    });
  }

  function swatchButton(side, hex, name) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "dk-swatch" + (hex ? "" : " dk-swatch--none");
    button.title = name;
    button.setAttribute("aria-label", sideWord(side) + ": " + name);
    button.setAttribute("data-jersey-side", side);
    button.setAttribute("data-jersey-color", hex);
    if (hex) button.style.background = hex;
    return button;
  }

  function sideWord(side) {
    return side === "home" ? "Heim" : "Gast";
  }

  function jerseyName(hex) {
    if (!hex) return "keine";
    for (var i = 0; i < JERSEY_COLORS.length; i++) {
      if (JERSEY_COLORS[i].hex === hex) {
        return JERSEY_COLORS[i].name;
      }
    }
    return "eigene Farbe";
  }

  function renderJerseys() {
    // Siehe renderLowerThird: ältere Fassung des dock.html im Cache.
    if (!el["jersey-home-swatches"] || !el["jersey-guest-swatches"]) return;

    buildJerseySwatches();
    var chosen = jerseyState();

    JERSEY_SIDES.forEach(function (side) {
      var hex = chosen[side];
      var team =
        state.game && (side === "home" ? state.game.home : state.game.guest);

      // textContent: Das Mannschaftskürzel kommt aus der Datenbank.
      el["jersey-" + side + "-team"].textContent =
        teamLabel(team) || sideWord(side);
      el["jersey-" + side + "-name"].textContent = jerseyName(hex);

      var box = el["jersey-" + side + "-swatches"];
      var istListenfarbe = false;
      box.querySelectorAll("button[data-jersey-color]").forEach(function (b) {
        var wert = b.getAttribute("data-jersey-color");
        var an = wert === (hex || "");
        if (an && wert) istListenfarbe = true;
        b.classList.toggle("dk-swatch--on", an);
        b.setAttribute("aria-pressed", an ? "true" : "false");
      });

      var input = box.querySelector("input[type=color]");
      var eigene = Boolean(hex) && !istListenfarbe;
      input.parentNode.classList.toggle("dk-swatch--on", eigene);
      // Eine eigene Farbe zeigt sich im Feld selbst, sonst der Regenbogen.
      input.parentNode.style.background = eigene ? hex : "";
      // Nicht zurückstellen, während jemand darin wählt (siehe renderColors).
      if (eigene && document.activeElement !== input) input.value = hex;
    });

    var irgendeine = Boolean(chosen.home || chosen.guest);
    el["jersey-reset"].disabled = !irgendeine;
  }

  // Beide Seiten in EINEM Wert mit der Spiel-id schreiben. Gehört der
  // gespeicherte Stand zu einem anderen Spiel, beginnt das neue leer, sonst
  // erbte die zweite Mannschaft die Farbe aus der vorigen Partie.
  function setJersey(side, hex) {
    var id = activeGameId();
    if (id === null) {
      setStatus("Trikotfarben brauchen ein gewähltes Spiel.", true);
      return;
    }

    var bisher = jerseyState();
    var neu = { game_id: id };
    JERSEY_SIDES.forEach(function (s) {
      var wert = s === side ? hex : bisher[s];
      var geprueft = jerseyHex(wert);
      if (geprueft) neu[s] = geprueft;
    });

    writeState({ jerseys: neu });
  }

  // ── Farben ──────────────────────────────────────────────────────────────

  // Die Grundfarben des Stylesheets. Nur als Startwert der Farbwähler: Welche
  // Farbwelt gerade gilt, weiß die Bühne (sie leitet sie aus Ligaklasse und
  // Wettbewerb ab), nicht das Bedienfeld. Deshalb steht darunter im Klartext,
  // ob eigene Farben aktiv sind -- ein Farbfeld allein wäre eine Behauptung.
  var DEFAULT_ACCENT = "#e94560";
  var DEFAULT_ACCENT_ALT = "#ff6b35";

  // Beide Enden des dunklen Hintergrundverlaufs. Der Akzent trägt darauf
  // kleine Versalien, gemessen wird gegen das SCHLECHTERE Ende.
  var DARK_ENDS = ["#1a1a2e", "#16213e"];
  // Der Wert des Markenrots der 1. Herren, das gegen das schlechtere Ende des
  // Verlaufs 4,15:1 erreicht und im Stylesheet ausdrücklich als Markenfarbe so
  // stehenbleibt. Gewarnt wird damit genau dann, wenn eine Farbe schlechter ist
  // als der schwächste Wert, den die Gestaltung selbst zulässt. Vorher standen
  // hier 4,0, und das Band dazwischen blieb stumm, obwohl der Kommentar etwas
  // anderes versprach -- ein plausibles Vereinsblau wie #0088cc liegt bei
  // 4,08:1. Die WCAG-Schwelle für Text dieser Größe (4,5:1) steht im Warntext,
  // damit die Zahl einordbar bleibt.
  var MIN_CONTRAST = 4.15;

  var HEX_COLOR = /^#[0-9a-f]{6}$/i;

  function colorState() {
    var colors = state.control.colors || {};
    // `String()` auch hier, wie beim Verlauf darunter: Ein einelementiges
    // Array bestünde die Prüfung, und `input.value` bekäme das Array.
    var accent = HEX_COLOR.test(String(colors.accent))
      ? String(colors.accent)
      : null;

    return {
      accent: accent,
      // Die zweite Farbe gilt auch ohne die erste: Die Bühne fällt je Feld
      // einzeln auf die Farbe des Wettbewerbs zurück, ein alleiniger Verlauf
      // ist also wirksam. Vorher verwarf das Bedienfeld ihn hier, während die
      // Bühne ihn anwandte.
      alt: HEX_COLOR.test(String(colors.accent_alt))
        ? String(colors.accent_alt)
        : null,
    };
  }

  function renderColors() {
    // Siehe renderLowerThird: ältere Fassung des dock.html im Cache.
    if (!el["col-accent"] || !el["col-accent-alt"] || !el["col-reset"]) return;

    var chosen = colorState();

    // Nur setzen, wenn nicht gerade jemand darin wählt: Ein Farbwähler, dem
    // der Abruf zwei Sekunden später den Wert zurückstellt, ist nicht
    // bedienbar.
    if (document.activeElement !== el["col-accent"]) {
      el["col-accent"].value = chosen.accent || DEFAULT_ACCENT;
    }
    if (document.activeElement !== el["col-accent-alt"]) {
      el["col-accent-alt"].value =
        chosen.alt || chosen.accent || DEFAULT_ACCENT_ALT;
    }

    // Gesperrt UND grün wäre widersprüchlich: Grün heißt bei den Umschaltern
    // „eingeschaltet", der Knopf sah damit drückbar aus und tat nichts. Was
    // gilt, steht in der Zeile darunter.
    var eigene = Boolean(chosen.accent || chosen.alt);
    el["col-reset"].disabled = !eigene;
    el["col-reset"].classList.toggle("dk-toggle--on", eigene);
    el["col-state"].textContent = eigene
      ? "Eigene Farben sind aktiv."
      : "Es gelten die Farben des Wettbewerbs.";

    renderContrastWarning(chosen);
  }

  // Kein Riegel, sondern eine Auskunft: Die Farbe eines Vereins ist gesetzt,
  // und ob sie trotz schwachem Kontrast benutzt wird, entscheidet die Regie.
  //
  // Geprüft wird NUR der Akzent. Er trägt die kleinen Versalien (Kicker,
  // Spaltentitel), und Kontrast ist ein Maßstab für Text. Die zweite Farbe
  // kommt im Stylesheet an keiner Textstelle vor, sie ist allein der zweite
  // Halt des Akzentverlaufs, also Zierfläche -- eine Warnung dafür wäre
  // Rauschen und würde die eine Zahl entwerten, auf die es ankommt.
  function renderContrastWarning(chosen) {
    if (!chosen.accent) {
      el["col-warn"].classList.add("dk-hidden");
      return;
    }

    var wert = worstContrast(chosen.accent);
    if (wert >= MIN_CONTRAST) {
      el["col-warn"].classList.add("dk-hidden");
      return;
    }

    el["col-warn"].textContent =
      "Akzent: nur " +
      wert.toFixed(2).replace(".", ",") +
      ":1 Kontrast auf dem dunklen Grund. Er trägt die kleinen Versalien," +
      " lesbar gilt ab 4,5:1, und nach der Videokompression eines Streams" +
      " verschwinden schwache Farben zuerst.";
    el["col-warn"].classList.remove("dk-hidden");
  }

  function worstContrast(hex) {
    var werte = DARK_ENDS.map(function (dark) {
      return contrastRatio(hex, dark);
    });
    return Math.min.apply(null, werte);
  }

  // WCAG 2.1: (heller + 0,05) / (dunkler + 0,05) auf Basis der relativen
  // Leuchtdichte.
  function contrastRatio(a, b) {
    var la = luminance(a);
    var lb = luminance(b);
    var hell = Math.max(la, lb);
    var dunkel = Math.min(la, lb);
    return (hell + 0.05) / (dunkel + 0.05);
  }

  function luminance(hex) {
    var anteile = [1, 3, 5].map(function (start) {
      var kanal = parseInt(hex.slice(start, start + 2), 16) / 255;
      return kanal <= 0.03928
        ? kanal / 12.92
        : Math.pow((kanal + 0.055) / 1.055, 2.4);
    });

    return 0.2126 * anteile[0] + 0.7152 * anteile[1] + 0.0722 * anteile[2];
  }

  // ── Interview ───────────────────────────────────────────────────────────

  // Knöpfe statt Auswahllisten, gefüllt aus der Aufstellung des Spiels. Vorher
  // waren es zwei `select`: Ohne geladenes Spiel blieb die Spielerliste ganz
  // leer, und eine leere Liste geht im Browser gar nicht erst auf -- gemeldet
  // als „lässt keinen Spieler wählen“ (saisonmanager#513). Auf Sendung ist
  // eine sichtbare Liste ohnehin schneller als Blättern in einem Dropdown.
  //
  // Bewusst keine Eingabe der Nummer von Hand: Eine Zahl, die in der
  // Aufstellung nicht vorkommt, ergäbe eine Bauchbinde ohne Namen, und das
  // fiele erst auf Sendung auf.
  function renderInterview() {
    // Siehe renderLowerThird: ältere Fassung des dock.html im Cache.
    if (!el["iv-teams"] || !el["iv-players"] || !el["iv-show"]) return;

    // Eine Auswahl aus einem anderen Spiel oder eine Nummer, die aus dem
    // Kader verschwunden ist, darf nicht auf Sendung gehen: Hotkey 5 schriebe
    // sonst eine Nummer, die niemand für dieses Spiel gewählt hat.
    var gameId = state.game && state.game.id;
    if (state.ivGameId !== gameId) {
      state.ivGameId = gameId;
      state.ivNumber = null;
    } else if (
      state.ivNumber &&
      !rosterFor(state.ivSide).some(function (player) {
        return String(player.trikot_number) === String(state.ivNumber);
      })
    ) {
      state.ivNumber = null;
    }

    fillInterviewTeams();
    fillInterviewPlayers();
    markInterviewButtons();

    el["iv-show"].disabled = !state.ivNumber;
  }

  function fillInterviewTeams() {
    // Neu füllen, sobald ein anderes Spiel gewählt ist: Die Namen stehen auf
    // den Knöpfen, nicht bloß „Heim" und „Gast".
    var key = state.game ? String(state.game.id) : "";
    if (el["iv-teams"].dataset.filledFor === key) return;

    el["iv-teams"].textContent = "";
    if (!state.game) {
      el["iv-teams"].dataset.filledFor = key;
      return;
    }

    [
      { side: "home", team: state.game.home, fallback: "Heim" },
      { side: "guest", team: state.game.guest, fallback: "Gast" },
    ].forEach(function (entry) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dk-toggle";
      btn.setAttribute("data-iv-side", entry.side);
      // textContent: Die Namen kommen aus der Datenbank.
      btn.textContent =
        (entry.team && (entry.team.short_name || entry.team.name)) ||
        entry.fallback;
      if (entry.team && entry.team.name) btn.title = entry.team.name;
      el["iv-teams"].appendChild(btn);
    });

    el["iv-teams"].dataset.filledFor = key;
  }

  function fillInterviewPlayers() {
    var box = el["iv-players"];

    if (!state.game) {
      if (box.dataset.filledFor !== "") {
        box.textContent = "";
        box.appendChild(
          node(
            "div",
            "dk-hint",
            "Kein Spiel geladen. Oben steht, warum; ohne Verbindung zum " +
              "Server gibt es keine Aufstellung."
          )
        );
        box.dataset.filledFor = "";
      }
      return;
    }

    var side = state.ivSide;
    var roster = rosterFor(side);
    // Die Anzahl gehört in den Schlüssel: Wird die Aufstellung erst während
    // des Spiels eingetragen, muss die Liste nachziehen, ohne dass jemand das
    // Dock neu lädt. Sonst NICHT neu bauen: Ein Knopf, der unter dem Zeiger
    // ersetzt wird, verschluckt den Klick.
    var key = state.game.id + ":" + side + ":" + roster.length;
    if (box.dataset.filledFor === key) return;

    box.textContent = "";

    if (!roster.length) {
      box.appendChild(node("div", "dk-hint", "Keine Aufstellung eingetragen"));
    } else {
      roster.forEach(function (player) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dk-btn dk-roster-btn";
        btn.setAttribute("data-iv-number", String(player.trikot_number));
        btn.appendChild(
          node("span", "dk-roster-number", String(player.trikot_number))
        );
        // textContent (über `node`): Die Namen kommen aus der Datenbank.
        btn.appendChild(
          node(
            "span",
            "dk-roster-name",
            playerName(player) +
              (player.position === "Tor" ? " (Tor)" : "") +
              // Kommt eine Nummer doppelt vor, lösen Bühne und Chip beide
              // Knöpfe auf den ersten Eintrag auf. Ohne diesen Zusatz drückt
              // die Regie den zweiten und bekommt ohne Erklärung den Namen des
              // ersten.
              (mehrfacheNummer(roster, player) ? " – Nummer doppelt" : "")
          )
        );
        box.appendChild(btn);
      });
    }

    box.dataset.filledFor = key;
  }

  // Gewählte Mannschaft, gewählter Spieler und der Knopf, der gerade in der
  // Bühne steht. Bei jedem Rendern, ohne die Knöpfe neu zu bauen.
  function markInterviewButtons() {
    var lt = state.confirmed.lower_third || null;
    var live = lt && lt.kind === "interview" ? lt : null;

    el["iv-teams"]
      .querySelectorAll("button[data-iv-side]")
      .forEach(function (btn) {
        var an = btn.getAttribute("data-iv-side") === state.ivSide;
        btn.classList.toggle("dk-toggle--on", an);
        btn.setAttribute("aria-pressed", an ? "true" : "false");
      });

    // Nur der ERSTE Knopf einer doppelt erfassten Nummer: Auf ihn lösen Bühne
    // und Chip auf, der zweite steht nicht in der Bühne.
    var gesehen = {};
    el["iv-players"]
      .querySelectorAll("button[data-iv-number]")
      .forEach(function (btn) {
        var number = btn.getAttribute("data-iv-number");
        var erster = !gesehen[number];
        gesehen[number] = true;

        btn.classList.toggle(
          "dk-roster-btn--chosen",
          erster && number === state.ivNumber
        );
        btn.classList.toggle(
          "dk-btn--live",
          erster &&
            Boolean(live) &&
            live.side === state.ivSide &&
            String(live.number) === number
        );
      });
  }

  function showInterview() {
    if (!state.ivNumber) {
      setStatus("Für das Interview ist noch niemand gewählt.", true);
      return;
    }

    writeState({
      lower_third: {
        kind: "interview",
        side: state.ivSide,
        number: Number(state.ivNumber),
      },
    });
  }

  function node(tag, className, text) {
    var n = document.createElement(tag);
    n.className = className;
    n.textContent = text;
    return n;
  }

  // Nach Trikotnummer sortiert, ohne Einträge ohne Nummer und ohne solche ohne
  // Namen.
  //
  // Nach der Nummer sucht die Regie, ein Eintrag ohne sie ist also nicht
  // ansprechbar. Und einen Eintrag ohne NAMEN blendet die Bühne bewusst nicht
  // ein (eine Bauchbinde mit leerer Namenszeile wäre schlimmer als keine),
  // deshalb gehört er auch nicht in die Auswahl -- sonst führte ein Druck auf
  // Taste 5 sichtbar zu nichts. Beide Fälle gibt es wirklich:
  // `add_player_to_lineup` schreibt `params[:trikot_number].to_i` (ohne Angabe
  // also 0) und übernimmt im Freitext-Zweig die Namen ungeprüft.
  function rosterFor(side) {
    var players = (state.game && state.game.players) || {};
    var list = players[side === "guest" ? "guest" : "home"] || [];

    return list
      .filter(function (player) {
        return player && Number(player.trikot_number) > 0 && playerName(player);
      })
      .slice()
      .sort(function (a, b) {
        return Number(a.trikot_number) - Number(b.trikot_number);
      });
  }

  function mehrfacheNummer(roster, player) {
    var treffer = 0;

    roster.forEach(function (anderer) {
      if (Number(anderer.trikot_number) === Number(player.trikot_number)) {
        treffer += 1;
      }
    });

    return treffer > 1;
  }

  // Der erste Treffer, wie auf der Bühne: Eine Aufstellung kann eine
  // Trikotnummer doppelt enthalten, und beide Einträge tragen in der
  // Auswahlliste denselben Wert. Beide Seiten müssen sich für denselben
  // entscheiden, sonst nennt der Chip einen anderen Namen als das Bild.
  function rosterPlayer(side, number) {
    var roster = rosterFor(side);

    for (var i = 0; i < roster.length; i++) {
      if (Number(roster[i].trikot_number) === Number(number)) return roster[i];
    }

    return null;
  }

  function playerName(player) {
    return [player.player_firstname, player.player_name]
      .filter(Boolean)
      .join(" ");
  }

  function renderOverride() {
    var ov = state.control.score_override;
    var on = Boolean(ov);

    el["override-toggle"].textContent = on ? "Aktiv" : "Aus";
    el["override-toggle"].classList.toggle("dk-toggle--on", on);
    el["override-controls"].classList.toggle("dk-hidden", !on);
    el["override-warn"].classList.toggle("dk-hidden", !on);

    if (on) {
      el["override-display"].textContent =
        ov.home_goals + " : " + ov.guest_goals;
    }
  }

  // ── Bedienung ───────────────────────────────────────────────────────────

  el["game-select"].addEventListener("change", function () {
    var id = Number(el["game-select"].value);
    // Spielwechsel setzt die Uhr zurück: Sie gehört zum Spiel, nicht zum Dock.
    writeState({
      active_game_id: id,
      clock: {
        running: false,
        elapsed_ms: 0,
        visible: clockState().visible !== false,
      },
      lower_third: null,
      score_override: null,
      // Die Kennungen gehören zum alten Spiel. Blieben sie stehen, wüchse der
      // Steuerzustand über den Spieltag, und im schlimmsten Fall verdeckte
      // eine Kennung aus dem ersten Spiel eine Strafe im zweiten.
      penalties_ended: [],
    });
    state.lastVersion = null;
  });

  el["scoreboard-toggle"].addEventListener("click", function () {
    writeState({
      scoreboard_visible: state.control.scoreboard_visible === false,
    });
  });

  on("sb-position", "change", function () {
    writeState({ scoreboard_position: el["sb-position"].value });
  });

  el["clock-visible"].addEventListener("click", function () {
    setClock({ visible: clockState().visible === false });
  });

  el["clock-start"].addEventListener("click", toggleClockRunning);
  el["clock-minus"].addEventListener("click", function () {
    nudgeClock(-10000);
  });
  el["clock-plus"].addEventListener("click", function () {
    nudgeClock(10000);
  });
  // Über `on`, weil es diese beiden Knöpfe in einem älteren,
  // zwischengespeicherten dock.html noch nicht gibt.
  on("clock-minus-fine", "click", function () {
    nudgeClock(-1000);
  });
  on("clock-plus-fine", "click", function () {
    nudgeClock(1000);
  });
  el["clock-reset"].addEventListener("click", function () {
    setClock({ running: false, elapsed_ms: 0, anchor_ms: null });
  });

  // Eingetippter Stand. Übernommen wird NUR mit der Eingabetaste: Wer das Feld
  // anklickt und dann woandershin, hat nichts gewollt, und ein beim Verlassen
  // übernommener Halbsatz stünde auf Sendung.
  //
  // Danach den Fokus abgeben, und zwar in JEDEM Ausgang. Ein Feld behält ihn
  // sonst, und `isTypingTarget` schaltet die Tastenkürzel ab, solange er dort
  // liegt -- die Leertaste startete die Uhr nicht mehr, ohne dass etwas darauf
  // hindeutet. Derselbe Grund wie bei `releaseSelectFocus` weiter unten.
  // Beim Hineinklicken den ganzen Stand markieren, damit die getippte Zeit ihn
  // ERSETZT. Ohne das schiebt der Browser die Ziffern an die Stelle des Cursors:
  // Aus „12:34" wurde mit „1500" ein „112:34", und das ist lesbar -- die Uhr
  // sprang auf 112 Minuten, ohne dass etwas nach einem Fehler aussah.
  on("clock-display", "focus", function () {
    el["clock-display"].select();
  });

  on("clock-display", "keydown", function (event) {
    var feld = el["clock-display"];

    if (event.key === "Escape") {
      // Der nächste Durchlauf von `renderClockUi` füllt das Feld wieder mit
      // dem laufenden Stand, sobald der Fokus weg ist.
      feld.blur();
      return;
    }

    if (event.key !== "Enter") return;
    event.preventDefault();

    var ms = parseClockInput(feld.value);
    if (ms === null) {
      // Kein Blur: Die Regie soll die Eingabe verbessern können, ohne das Feld
      // neu anzuklicken.
      feld.classList.add("dk-clock--invalid");
      clockHint(
        "So nicht lesbar. Bitte wie 12:34 oder 1234 schreiben, Sekunden bis 59.",
        true
      );
      return;
    }

    feld.classList.remove("dk-clock--invalid");
    clockHint(null);
    setClockTo(ms);
    feld.blur();
  });

  on("pen-visible", "click", function () {
    writeState({
      penalties_visible: state.control.penalties_visible === false,
    });
  });

  // EIN Zuhörer an der Liste statt einer je Knopf: Die Knöpfe entstehen und
  // vergehen mit den Strafen.
  on("pen-list", "click", function (event) {
    var ziel = event.target;
    var id = ziel && ziel.getAttribute && ziel.getAttribute("data-pen");
    if (!id) return;

    var beendet = (state.control.penalties_ended || []).slice();
    if (beendet.indexOf(id) === -1) beendet.push(id);

    writeState({ penalties_ended: beendet });
  });

  // Verlässt das Fenster den Fokus, während er im Feld liegt, gibt das Feld ihn
  // ab. Sonst behielte es ihn über den Wechsel zum OBS-Hauptfenster hinaus, und
  // `isTypingTarget` hielte danach alle Tastenkürzel still -- die Leertaste
  // startete die Uhr nicht mehr, ohne dass etwas darauf hindeutet.
  window.addEventListener("blur", function () {
    var feld = el["clock-display"];
    if (feld && document.activeElement === feld) feld.blur();
  });

  el["lt-goal"].addEventListener("click", function () {
    var goal = state.game && state.game.last_goal;
    if (!goal) {
      setStatus("Für dieses Spiel ist noch kein Tor eingetragen.", true);
      return;
    }
    writeState({ lower_third: { kind: "goal", event_id: goal.event_id } });
  });

  el["lt-penalty"].addEventListener("click", function () {
    var penalty = lastPenalty();
    if (!penalty) {
      setStatus("Für dieses Spiel ist noch keine Strafe eingetragen.", true);
      return;
    }
    writeState({
      lower_third: { kind: "penalty", event_id: penalty.event_id },
    });
  });

  el["lt-venue"].addEventListener("click", function () {
    writeState({ lower_third: { kind: "venue" } });
  });

  el["lt-text"].addEventListener("click", function () {
    var main = el["lt-text-main"].value.trim();
    if (!main) {
      setStatus("Für den Freitext fehlt die Hauptzeile.", true);
      return;
    }
    writeState({
      lower_third: {
        kind: "text",
        kicker: el["lt-text-kicker"].value.trim(),
        main: main,
      },
    });
  });

  el["lt-off"].addEventListener("click", function () {
    writeState({ lower_third: null });
  });

  // `on` statt `el[...].addEventListener`: Bei einem älteren,
  // zwischengespeicherten dock.html fehlt ein Element, und ein Zugriff hier
  // oben bräche die Einrichtung des Bedienfelds ab -- samt aller Zuhörer, die
  // danach kämen.
  function on(id, typ, fn) {
    if (el[id]) el[id].addEventListener(typ, fn);
  }

  // `change` und nicht `input`: Beim Ziehen im Farbwähler feuert `input`
  // dutzende Male, und jedes Mal ginge ein Schreibvorgang zum Server.
  //
  // Und NUR das geänderte Feld schreiben. Vorher gingen immer beide hinaus, und
  // das unberührte trug den Startwert der Felder -- das Markenrot der
  // 1. Herren. Wer in einer Damen-, Zweitliga- oder Pokalpartie nur den Verlauf
  // änderte, schrieb damit unbemerkt Rot als Akzent, und die Bühne sprang auf
  // Sendung in die Farbwelt der 1. Herren. Das Bedienfeld kennt die Farben des
  // Wettbewerbs nicht; das unberührte Feld bleibt deshalb leer, und die Bühne
  // fällt dafür je Feld einzeln auf die Ligafarbe zurück.
  ["col-accent", "col-accent-alt"].forEach(function (id) {
    on(id, "change", function () {
      var bestehend = colorState();
      var neu = {
        accent: id === "col-accent" ? el["col-accent"].value : bestehend.accent,
        accent_alt:
          id === "col-accent-alt" ? el["col-accent-alt"].value : bestehend.alt,
      };

      // Nicht gesetzte Felder gar nicht mitschicken: Der Zustand bleibt klein,
      // und die Bühne behandelt fehlend und ungültig ohnehin gleich.
      if (!neu.accent) delete neu.accent;
      if (!neu.accent_alt) delete neu.accent_alt;

      writeState({ colors: neu });
    });
  });

  on("col-reset", "click", function () {
    writeState({ colors: null });
  });

  on("shot-period", "click", function () {
    writeState({
      shotmap_period:
        state.control.shotmap_period === "current_period"
          ? "all"
          : "current_period",
    });
  });

  on("sb-compact", "click", function () {
    writeState({
      scoreboard_compact: state.control.scoreboard_compact !== true,
    });
  });

  // Ein Zuhörer je Liste statt je Feld, wie bei den Strafen.
  JERSEY_SIDES.forEach(function (side) {
    var box = "jersey-" + side + "-swatches";

    on(box, "click", function (event) {
      var ziel = event.target;
      if (!ziel || ziel.tagName !== "BUTTON") return;
      setJersey(side, ziel.getAttribute("data-jersey-color") || null);
    });

    // `change` und nicht `input`, aus demselben Grund wie bei den Akzentfarben.
    on(box, "change", function (event) {
      var ziel = event.target;
      if (!ziel || ziel.type !== "color") return;
      if (HEX_COLOR.test(ziel.value)) setJersey(side, ziel.value);
    });
  });

  on("jersey-reset", "click", function () {
    writeState({ jerseys: null });
  });

  // Mannschaft wechseln. Die Wahl des Spielers gilt nur innerhalb DERSELBEN
  // Mannschaft: Danach wäre sie entweder wirkungslos (die andere Mannschaft
  // hat die Nummer nicht) oder still falsch -- hat sie die Nummer auch, wäre
  // plötzlich ein Spieler gewählt, den niemand ausgesucht hat.
  on("iv-teams", "click", function (event) {
    var btn = event.target.closest && event.target.closest("[data-iv-side]");
    if (!btn) return;

    var side = btn.getAttribute("data-iv-side");
    if (side === state.ivSide) return;

    state.ivSide = side;
    state.ivNumber = null;
    renderInterview();
  });

  // Ein Druck auf den Spieler blendet ihn direkt ein, wie die übrigen
  // Bauchbinden-Knöpfe. Der Knopf darunter (Taste 5) holt die letzte Wahl
  // zurück, etwa nach einem Ausblenden.
  on("iv-players", "click", function (event) {
    var btn = event.target.closest && event.target.closest("[data-iv-number]");
    if (!btn) return;

    state.ivNumber = btn.getAttribute("data-iv-number");
    showInterview();
  });

  on("iv-show", "click", showInterview);

  el["override-toggle"].addEventListener("click", function () {
    if (state.control.score_override) {
      writeState({ score_override: null });
      return;
    }
    // Beim Einschalten mit dem echten Stand beginnen, damit niemand von 0:0
    // aus hochzählen muss.
    var result = (state.game && state.game.result) || {};
    writeState({
      score_override: {
        home_goals: Number(result.home_goals) || 0,
        guest_goals: Number(result.guest_goals) || 0,
      },
    });
  });

  el["override-controls"].addEventListener("click", function (event) {
    var action =
      event.target && event.target.dataset && event.target.dataset.ov;
    if (!action) return;

    var ov = state.control.score_override;
    if (!ov) return;

    var next = { home_goals: ov.home_goals, guest_goals: ov.guest_goals };
    var key = action.indexOf("home") === 0 ? "home_goals" : "guest_goals";
    next[key] = Math.max(0, next[key] + (action.indexOf("+1") > -1 ? 1 : -1));
    writeState({ score_override: next });
  });

  // ── Tastenkürzel ────────────────────────────────────────────────────────

  // Löst den bestehenden Knopf aus statt die Wirkung ein zweites Mal zu
  // beschreiben: Jede Taste ruft `click()` auf ihrem Knopf, und die Prüfungen
  // dort (kein Tor eingetragen, keine Übersteuerung aktiv, Hauptzeile fehlt)
  // gelten damit für Maus und Taste gleich.
  function bindHotkeys() {
    var lookup = {};

    HOTKEYS.forEach(function (entry) {
      var node = document.querySelector(entry.sel);
      // Ein Knopf, den es nicht gibt, darf den Rest nicht mitnehmen: Das
      // Bedienfeld läuft auch mit einem älteren, zwischengespeicherten
      // dock.html.
      if (!node) return;

      lookup[entry.key] = node;
      node.setAttribute("data-key", entry.badge);
    });

    document.addEventListener("keydown", function (event) {
      // Mit Zusatztaste gehören die Tasten dem Browser und dem Betriebssystem
      // (Neuladen, Suchen, Fenster wechseln).
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      // Eine gehaltene Taste würde sonst zwanzigmal pro Sekunde schreiben.
      if (event.repeat) return;
      // Im Freitextfeld ist eine 1 eine 1 und keine Bauchbinde.
      if (isTypingTarget(event.target)) return;

      var node = lookup[String(event.key).toLowerCase()];
      if (!node) return;

      // Muss VOR dem Auslösen kommen: Ohne das drückte die Leertaste
      // zusätzlich den Knopf, der gerade den Fokus hat, und beim Blättern
      // sprang das Dock weg.
      event.preventDefault();
      node.click();
    });

    // Ein mit der Maus gedrückter Knopf behält den Fokus. Die Leertaste hätte
    // danach ihn ausgelöst und nicht die Uhr gestartet -- also den Fokus nach
    // einem Zeigerklick wieder abgeben. `detail` ist 0, wenn `click()` aus dem
    // Code kommt (Tastenkürzel), und größer, wenn ein Zeiger dahinter steckt.
    el.dock.addEventListener("click", function (event) {
      // `closest`: Die Knöpfe der Interview-Liste tragen Nummer und Namen als
      // eigene Elemente, der Klick landet also auf einem `span`.
      var target =
        event.target && event.target.closest && event.target.closest("button");
      if (event.detail > 0 && target) {
        target.blur();
      }
    });

    releaseSelectFocus();
  }

  // DIESE FUNKTION IST DER GRUND, WARUM DIE KÜRZEL BENUTZBAR SIND.
  //
  // Eine Auswahlliste behält nach der Wahl den Fokus -- in Chromium bleibt
  // `document.activeElement` das `select`. `isTypingTarget` zählt sie
  // (richtigerweise) zu den Tippzielen, damit Pfeiltasten und Buchstaben in der
  // offenen Liste funktionieren. Zusammen ergab das eine Falle: Wer die
  // Spielauswahl benutzt, hatte danach TOTE Tastenkürzel, ohne jede
  // Rückmeldung. Nachgestellt: `activeElement` bleibt SELECT, Leertaste und
  // Ziffern wirken nicht mehr.
  //
  // Deshalb: nach einer Wahl PER ZEIGER den Fokus abgeben, wie bei den Knöpfen.
  // Nicht bei Tastaturbedienung -- dort feuert `change` schon beim Blättern mit
  // den Pfeiltasten, und ein Blur mitten darin nähme der Regie die Liste weg.
  // Gilt für Auswahllisten UND Farbfelder. Ein Textfeld ausdrücklich NICHT:
  // Dort tippt die Regie weiter, und `change` feuert dort erst beim Verlassen.
  function gibtFokusFrei(node) {
    if (!node) return false;
    if (node.tagName === "SELECT") return true;
    return node.tagName === "INPUT" && node.type === "color";
  }

  function releaseSelectFocus() {
    var zeigerWahl = false;

    el.dock.addEventListener("pointerdown", function (event) {
      if (gibtFokusFrei(event.target)) zeigerWahl = true;
    });

    el.dock.addEventListener("keydown", function (event) {
      if (gibtFokusFrei(event.target)) zeigerWahl = false;
    });

    // In der Bubble-Phase, also NACH den eigentlichen Zuhörern des Feldes: Sie
    // lesen `value` und schreiben den Zustand, das darf ein Blur nicht
    // unterbrechen.
    el.dock.addEventListener("change", function (event) {
      if (!zeigerWahl) return;
      if (!gibtFokusFrei(event.target)) return;

      zeigerWahl = false;
      event.target.blur();
    });
  }

  function isTypingTarget(node) {
    if (!node || !node.tagName) return false;

    var tag = node.tagName.toLowerCase();
    return (
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      node.isContentEditable === true
    );
  }

  function lastPenalty() {
    if (!state.game || !state.game.events) return null;

    var found = null;
    state.game.events.forEach(function (e) {
      if (e.event_type !== "penalty") return;
      if (!found || String(e.sortkey) > String(found.sortkey)) found = e;
    });
    return found;
  }

  // ── Start ───────────────────────────────────────────────────────────────

  // Die Spielliste einmal holen: Sie ändert sich während einer Übertragung
  // nicht, und das Dock soll nicht bei jedem Abruf denselben Spieltag laden.
  //
  // Scheitert das, wird nachgefragt, bis es klappt. Ein Dock, das Tage vorher
  // eingerichtet wird, bekommt bis zum Beginn des Zugangs eine 403; ohne
  // erneuten Versuch bliebe die Spielliste am Spieltag leer, bis jemand das
  // Dock in OBS neu lädt. Nur 400 und 410 sind endgültig, wie in `poll`.
  var GAME_DAY_RETRY_MS = 30000;

  function loadGameDay() {
    fetch(
      "/api/v2/public/overlay/game_day?token=" + encodeURIComponent(token),
      {
        credentials: "omit",
        cache: "no-store",
      }
    )
      .then(function (res) {
        if (res.status === 400 || res.status === 410) {
          var stop = new Error("HTTP " + res.status);
          stop.terminal = true;
          throw stop;
        }
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (body) {
        state.gameDay = body;
        render();
      })
      .catch(function (err) {
        setStatus("Spieltag nicht geladen: " + err.message, true);
        if (err.terminal || state.terminal) return;
        window.setTimeout(loadGameDay, GAME_DAY_RETRY_MS);
      });
  }

  loadGameDay();

  bindHotkeys();
  // Sofort und nicht erst mit der ersten Antwort: Kommt die nie, stünde im
  // Interview-Bereich sonst eine leere Fläche statt des Hinweises.
  renderInterview();
  poll();
  window.setInterval(function () {
    renderClockUi();
    // Im selben Takt: Die Restzeiten laufen gegen dieselbe Uhr, und eine
    // Liste, die erst mit der nächsten Abfrage nachzieht, stünde bis zu zwei
    // Sekunden falsch.
    renderPenalties();
  }, 100);
})();
