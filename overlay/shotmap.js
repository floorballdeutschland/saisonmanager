/*
 * Schussbild der Drittelpause: Rechenteil.
 *
 * Getrennt von overlay.js wie penalties.js, damit sich Zeitraum, Spiegelung
 * und Summen ohne Browser pruefen lassen. Die Zeichnung macht overlay.js.
 *
 * Die Schuesse kommen aus `public/overlay/shots` (api, Tabletmodus) und sind
 * auf die Angriffsrichtung des schiessenden Teams normiert: x = 0 eigene
 * Bande, x = 1 gegnerische Bande, y = 0 links aus Sicht des Angreifers. Die
 * Feldmasse sind dieselben wie in src/app/_helpers/_utils/field-geometry.ts
 * (Spielregeln, Sollmasse); dort steht die Herleitung.
 */
(function (global, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    global.SmShotmap = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var FIELDS = {
    GF: {
      size: "GF",
      length: 40,
      width: 20,
      goalLine: 3.5,
      goalAreaBack: 2.85,
      goalAreaDepth: 4,
      goalAreaWidth: 5,
      goalkeeperAreaDepth: 1,
      goalkeeperAreaWidth: 2.5,
      goalWidth: 1.6,
      goalDepth: 0.65,
      faceoffInset: 1.5,
      cornerRadius: 1,
    },
    KF: {
      size: "KF",
      length: 28,
      width: 16,
      goalLine: 3,
      goalAreaBack: 2.35,
      goalAreaDepth: 3,
      goalAreaWidth: 4.5,
      goalkeeperAreaDepth: 1,
      goalkeeperAreaWidth: 2.5,
      goalWidth: 1.6,
      goalDepth: 0.65,
      faceoffInset: 1,
      cornerRadius: 1,
    },
  };

  // Werte des Steuerzustands (`shotmap_period`) und des URL-Parameters
  // `zeitraum`. Teil der Schnittstelle zum Dock und zu verteilten
  // OBS-Adressen, also nicht umbenennen.
  var PERIOD_ALL = "all";
  var PERIOD_CURRENT = "current_period";

  function field(size) {
    return size === "KF" ? FIELDS.KF : FIELDS.GF;
  }

  // Dock vor Adresse: Das Lesetoken eines Vereins hat keinen Steuerzustand
  // (der gehoert dem Ausrichter), dort waehlt die Adresse. Alles Unbekannte
  // ist das ganze Spiel, denn das ist nie falsch, hoechstens mehr.
  function periodMode(controlValue, urlValue) {
    if (controlValue === PERIOD_CURRENT || controlValue === PERIOD_ALL) {
      return controlValue;
    }
    return urlValue === "abschnitt" ? PERIOD_CURRENT : PERIOD_ALL;
  }

  // Der Abschnitt, der zuletzt gespielt wurde oder gerade laeuft. In der Pause
  // nach dem ersten Drittel steht `current_period_title.period` auf 1.5, die
  // Pause gehoert also zum Drittel davor. Ohne laufenden Abschnitt (vor dem
  // Anpfiff, nach dem Schlusspfiff) null: Dann gibt es keinen „letzten
  // Abschnitt", und das Bild zeigt das ganze Spiel.
  function currentPeriod(game) {
    var title = game && game.current_period_title;
    if (!title || typeof title.period !== "number") return null;
    var period = Math.floor(title.period);
    return period >= 1 ? period : null;
  }

  // Titel eines Abschnitts aus `period_titles` (z. B. „2. Drittel").
  function periodTitle(game, period) {
    var titles = (game && game.period_titles) || [];
    for (var i = 0; i < titles.length; i++) {
      if (titles[i].period === period) {
        return titles[i].title || titles[i].short_title || "";
      }
    }
    return period + ". Abschnitt";
  }

  // Die Auswahl fuer das Bild: Zeitraum, Schuesse darin, Summen je Team und
  // die Punkte auf dem Feld.
  //
  // Heim links, Gast rechts wie in der Anzeigetafel. Ein Heimschuss gehoert
  // also auf die LINKE Haelfte, aufs Tor des Gastes, und wird dafuer um den
  // Mittelpunkt gedreht (x UND y gespiegelt). Nur x zu spiegeln setzte einen
  // Schuss von links auf die rechte Seite, siehe toFieldPoint im Frontend.
  function build(shots, game, mode, fieldSize) {
    var geometry = field(fieldSize);
    var period = mode === PERIOD_CURRENT ? currentPeriod(game) : null;
    var selected = (shots || []).filter(function (shot) {
      return period === null || shot.period === period;
    });

    var teams = { home: emptySums(), guest: emptySums() };
    var points = [];

    selected.forEach(function (shot) {
      var sums = teams[shot.team];
      if (!sums) return;

      sums.shots += 1;
      if (shot.result === "goal" || shot.result === "saved") sums.on_goal += 1;
      if (shot.result === "goal") sums.goals += 1;
      if (shot.result === "blocked") sums.blocked += 1;

      // Paraden aus dem Schnellzaehler haben keine Feldposition: Sie zaehlen
      // mit, gehoeren aber nicht aufs Feld.
      if (typeof shot.x !== "number" || typeof shot.y !== "number") return;

      var home = shot.team === "home";
      var x = home ? 1 - shot.x : shot.x;
      var y = home ? 1 - shot.y : shot.y;
      points.push({
        team: shot.team,
        result: shot.result,
        penalty_shot: shot.from_penalty_shot === true,
        cx: clamp(x, 0, 1) * geometry.length,
        cy: clamp(y, 0, 1) * geometry.width,
      });
    });

    // Tore zuletzt, damit sie ueber den uebrigen Punkten liegen.
    points.sort(function (a, b) {
      return Number(a.result === "goal") - Number(b.result === "goal");
    });

    return {
      mode: period === null ? PERIOD_ALL : PERIOD_CURRENT,
      period: period,
      periodTitle: period === null ? "" : periodTitle(game, period),
      field: geometry,
      teams: teams,
      points: points,
    };
  }

  function emptySums() {
    return { shots: 0, on_goal: 0, goals: 0, blocked: 0 };
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  // Linien und Punkte beider Seiten in Metern, wie fieldMarkings im Frontend.
  function markings(geometry) {
    var length = geometry.length;
    var middle = geometry.width / 2;

    function bothSides(left) {
      return [
        left,
        {
          x: length - left.x - left.width,
          y: left.y,
          width: left.width,
          height: left.height,
        },
      ];
    }

    var spots = [];
    [geometry.goalLine, length / 2, length - geometry.goalLine].forEach(
      function (x) {
        spots.push({ x: x, y: geometry.faceoffInset });
        spots.push({ x: x, y: geometry.width - geometry.faceoffInset });
      }
    );

    return {
      center: { x: length / 2, y: middle },
      goalAreas: bothSides({
        x: geometry.goalAreaBack,
        y: middle - geometry.goalAreaWidth / 2,
        width: geometry.goalAreaDepth,
        height: geometry.goalAreaWidth,
      }),
      goalkeeperAreas: bothSides({
        x: geometry.goalLine,
        y: middle - geometry.goalkeeperAreaWidth / 2,
        width: geometry.goalkeeperAreaDepth,
        height: geometry.goalkeeperAreaWidth,
      }),
      goals: bothSides({
        x: geometry.goalLine - geometry.goalDepth,
        y: middle - geometry.goalWidth / 2,
        width: geometry.goalDepth,
        height: geometry.goalWidth,
      }),
      faceoffSpots: spots,
    };
  }

  return {
    PERIOD_ALL: PERIOD_ALL,
    PERIOD_CURRENT: PERIOD_CURRENT,
    field: field,
    periodMode: periodMode,
    currentPeriod: currentPeriod,
    build: build,
    markings: markings,
  };
});
