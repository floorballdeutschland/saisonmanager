#!/bin/bash
set -e
# pipefail, weil `set -e` allein einen Abbruch in einer Pipeline verschluckt.
# Der naheliegende Aufruf beim Nachsehen ist `./build-deploy.sh 2>&1 | tee log`
# oder `| grep`, und genau dann waere der harte Abbruch des Routen-Generators
# wirkungslos gewesen.
set -o pipefail

# Prerender-Key aus gitignorierter lokaler Datei lesen.
#
# Er dient NUR dem Vorrendern auf diesem Rechner (Routen-Generator und
# Server-Rendering, siehe app.server.module.ts) und gelangt nicht mehr ins
# Bundle: Der Browser holt sich eine anonyme Sitzung (PublicSessionService).
# Bis 2026-10 stand hier der Frontend-Key, der per Platzhalter in
# environment.prod.ts landete und damit fuer jeden lesbar im ausgelieferten
# JavaScript stand.
if [ ! -f "src/environments/.api-key" ]; then
  echo "Fehler: src/environments/.api-key nicht gefunden." >&2
  echo "Datei anlegen und den Prerender-API-Key eintragen:" >&2
  echo "  echo \"<key>\" > src/environments/.api-key" >&2
  exit 1
fi
API_KEY=$(tr -d '[:space:]' < src/environments/.api-key)
if [ -z "$API_KEY" ]; then
  echo "Fehler: src/environments/.api-key ist leer." >&2
  exit 1
fi

# Kennung des Standes für Sentry, z. B. frontend@2026-12-23-bb556d2d (Datum und
# Hash des Commits). Das Präfix trennt sie von der API, die in dasselbe
# Sentry-Projekt meldet. `-dirty` macht eigene, nicht committete Änderungen
# kenntlich. Deshalb VOR dem Einsetzen der Platzhalter, und ohne
# prerender-routes.txt: Die schreibt dieses Skript bei jedem Lauf neu, sie
# bleibt danach geändert liegen.
SENTRY_DIRTY=""
git diff --quiet HEAD -- . ':(exclude)prerender-routes.txt' || SENTRY_DIRTY="-dirty"
SENTRY_RELEASE="frontend@$(git show -s --format=%cs HEAD)-$(git rev-parse --short HEAD)${SENTRY_DIRTY}"

# Backup anlegen; trap stellt die Datei nach dem Build immer wieder her
cp src/environments/environment.prod.ts src/environments/environment.prod.ts.bak
trap 'mv src/environments/environment.prod.ts.bak src/environments/environment.prod.ts' EXIT

if ! grep -q "SENTRY_RELEASE_PLACEHOLDER" src/environments/environment.prod.ts; then
  echo "Fehler: SENTRY_RELEASE_PLACEHOLDER nicht in src/environments/environment.prod.ts gefunden." >&2
  exit 1
fi
sed -i.sedbak "s|SENTRY_RELEASE_PLACEHOLDER|${SENTRY_RELEASE}|" src/environments/environment.prod.ts
rm -f src/environments/environment.prod.ts.sedbak
echo "Sentry-Release: ${SENTRY_RELEASE}"

# Sentry-DSN einsetzen, sofern hinterlegt. Anders als beim API-Key ist das
# optional: Ohne die Datei bleibt der Platzhalter stehen, und initSentry()
# startet Sentry dann nicht (statt eine kaputte Adresse zu verwenden). Der DSN
# eines Browser-SDK ist zwangsläufig öffentlich, er landet im Bundle.
if [ -f "src/environments/.sentry-dsn" ]; then
  # Nur die erste Zeile: tr -d würde einen Kommentar oder einen zweiten DSN
  # sonst zu einer scheinbar gültigen Adresse zusammenkleben.
  SENTRY_DSN=$(head -n1 src/environments/.sentry-dsn | tr -d '[:space:]')
  # Leere Datei wie beim API-Key abbrechen, statt einen Build ohne Monitoring
  # als Erfolg zu melden.
  if [ -z "$SENTRY_DSN" ]; then
    echo "Fehler: src/environments/.sentry-dsn ist leer." >&2
    exit 1
  fi
  if ! echo "$SENTRY_DSN" | grep -qE '^https://[A-Za-z0-9]+@[A-Za-z0-9.-]+/[0-9]+$'; then
    echo "Fehler: Inhalt von .sentry-dsn sieht nicht wie ein DSN aus." >&2
    echo "Erwartet: https://<key>@<host>/<projekt-id>" >&2
    exit 1
  fi
  if ! grep -q "SENTRY_DSN_PLACEHOLDER" src/environments/environment.prod.ts; then
    echo "Fehler: SENTRY_DSN_PLACEHOLDER nicht in environment.prod.ts gefunden." >&2
    exit 1
  fi
  # @ und / im DSN kollidieren mit gängigen sed-Delimitern, | kommt darin nicht vor.
  #
  # `sed -i.sedbak` statt `sed -i`: BSD-sed (macOS) verlangt hinter -i zwingend
  # eine Endung und nimmt sonst den Ausdruck dafür, danach die Datei als
  # Ausdruck. Das bricht mit "bad flag in substitute command" ab, bevor
  # irgendetwas ersetzt ist. Mit Endung verhalten sich BSD und GNU gleich.
  #
  # NICHT `.bak`: Diese Endung gehoert der Sicherung oben, die der trap nach dem
  # Build zurueckspielt. sed wuerde sie ueberschreiben und das anschliessende
  # Aufraeumen sie loeschen; der trap fände dann nichts mehr vor und liesse die
  # eingesetzten Werte in der Arbeitskopie stehen.
  sed -i.sedbak "s|SENTRY_DSN_PLACEHOLDER|${SENTRY_DSN}|" src/environments/environment.prod.ts
  rm -f src/environments/environment.prod.ts.sedbak
  echo "Sentry-DSN eingesetzt."
else
  echo "Hinweis: src/environments/.sentry-dsn fehlt – Frontend-Sentry bleibt aus."
fi

# Google-Client-Kennung einsetzen, sofern hinterlegt. Wie beim Sentry-DSN
# optional: Ohne die Datei bleibt der Platzhalter stehen, und der Streaming-
# Bereich blendet das Anlegen der Uebertragungen aus, statt in einen
# Anmeldefehler zu laufen. Die Kennung ist kein Geheimnis (sie liegt ohnehin im
# Bundle); die Datei ist nur der Weg, sie nicht ins Repository zu schreiben,
# solange sie sich noch aendern kann.
if [ -f "src/environments/.google-client-id" ]; then
  GOOGLE_CLIENT_ID=$(head -n1 src/environments/.google-client-id | tr -d '[:space:]')
  if [ -z "$GOOGLE_CLIENT_ID" ]; then
    echo "Fehler: src/environments/.google-client-id ist leer." >&2
    exit 1
  fi
  if ! echo "$GOOGLE_CLIENT_ID" | grep -qE '^[0-9]+-[A-Za-z0-9_]+\.apps\.googleusercontent\.com$'; then
    echo "Fehler: Inhalt von .google-client-id sieht nicht wie eine Client-ID aus." >&2
    echo "Erwartet: <nummer>-<kennung>.apps.googleusercontent.com" >&2
    exit 1
  fi
  if ! grep -q "GOOGLE_CLIENT_ID_PLACEHOLDER" src/environments/environment.prod.ts; then
    echo "Fehler: GOOGLE_CLIENT_ID_PLACEHOLDER nicht in src/environments/environment.prod.ts gefunden." >&2
    exit 1
  fi
  sed -i.sedbak "s|GOOGLE_CLIENT_ID_PLACEHOLDER|${GOOGLE_CLIENT_ID}|" src/environments/environment.prod.ts
  rm -f src/environments/environment.prod.ts.sedbak
  echo "Google-Client-Kennung eingesetzt."
else
  echo "Hinweis: src/environments/.google-client-id fehlt - Streams anlegen bleibt aus."
fi


# Build + Deploy
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh"

# Prerender-Routen (öffentliche FD-Ligen der laufenden Saison) frisch generieren.
# Ist die API nicht erreichbar oder hat die laufende Saison noch keine Ligen,
# bleibt die eingecheckte prerender-routes.txt erhalten (Warnung). Ein falscher
# Slug oder ein abgelehnter Key bricht dagegen ab, siehe Kopf des Skripts.
PRERENDER_API_KEY="${API_KEY}" node scripts/generate-prerender-routes.mjs

# Prerender (SSG) läuft nur hier beim Deploy – nur jetzt liegen API-Key und
# Routenliste vor. Die CI baut bewusst ohne Prerender (Config "production"),
# da ihr beides fehlt und der Render sonst an 401ern hängenbliebe.
#
# Der Key geht als Umgebungsvariable an den Build und wird nur im
# Server-Rendering gelesen (app.server.module.ts).
PRERENDER_API_KEY="${API_KEY}" ./node_modules/.bin/ng build --configuration production,prerender

# Der Key darf in keiner ausgelieferten Datei stehen, weder im JavaScript noch
# in einer vorgerenderten Seite. Diese Pruefung sichert ab, dass der Umbau auf
# die anonyme Sitzung wirksam bleibt: Ein spaeterer Import an der falschen
# Stelle faellt hier auf statt erst im Live-Bundle.
if grep -rqF "$API_KEY" dist/saisonmanager/browser; then
  echo "Fehler: Der Prerender-Key steht in der Build-Ausgabe:" >&2
  grep -rlF "$API_KEY" dist/saisonmanager/browser >&2
  echo "Nichts hochgeladen." >&2
  exit 1
fi

# Gegenprobe VOR dem Upload, zwei Stufen.
#
# Die Lehre aus dem falschen Spielbetriebs-Pfad: Der Build war zwei Monate lang
# gruen, waehrend er Seiten unter einer Adresse vorrenderte, die keine Liga
# aufloest. Die Zeile „Prerendered N static routes" sagt nur, DASS gerendert
# wurde, nicht WAS.
#
# Dass die Datei da ist, reicht dafuer ausdruecklich NICHT: Damals lagen die
# Dateien ja, sie waren nur leer. Zweite Stufe ist deshalb der Titel. Eine
# Ligaseite, die ihre Liga aufloest, tragt deren Namen darin („1. FBL Herren -
# Uebersicht | ..."); bleibt der generische Titel stehen, ist die Seite eine
# leere Huelle. Start- und Verbandsseite sind davon ausgenommen, die tragen ihn
# zu Recht.
GENERISCHER_TITEL='<title>Floorball Saisonmanager</title>'
while read -r route; do
  [ -z "$route" ] && continue
  ziel="dist/saisonmanager/browser${route%/}/index.html"
  if [ ! -f "$ziel" ]; then
    echo "Fehler: Route ${route} wurde nicht vorgerendert (${ziel} fehlt)." >&2
    echo "Nichts hochgeladen. prerender-routes.txt und die Build-Ausgabe pruefen." >&2
    exit 1
  fi
  # Nur Ligaseiten, also ab dem dritten Segment (/<slug>/<id>[/...]).
  case "$route" in
    /*/*)
      if grep -qF "$GENERISCHER_TITEL" "$ziel"; then
        echo "Fehler: ${route} wurde ohne Ligadaten vorgerendert (generischer Titel)." >&2
        echo "Meist zeigt prerender-routes.txt auf einen Spielbetriebs-Pfad, den es" >&2
        echo "nicht gibt. Nichts hochgeladen." >&2
        exit 1
      fi
      ;;
  esac
done < prerender-routes.txt

scp -r dist/saisonmanager/browser/* saisonmanager:/opt/saisonmanager/saisonmanager-frontend/
