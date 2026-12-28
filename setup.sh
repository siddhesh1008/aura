#!/usr/bin/env bash
# Sets up Aura and starts it. Safe to run again: your rooms are kept.
set -u
cd "$(dirname "$0")" || exit 1
# A new Docker Desktop may not have added its command to the terminal yet.
[ "$(uname)" = Darwin ] && PATH="$PATH:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin"

if [ -t 1 ]; then B=$'\033[1m' G=$'\033[32m' R=$'\033[31m' N=$'\033[0m'; else B='' G='' R='' N=''; fi
step() { printf '\n%s%s%s\n' "$B" "$1" "$N"; }
good() { printf '  %s✓%s %s\n' "$G" "$N" "$1"; }
stop() { printf '\n  %s✗ %s%s\n' "$R" "$1" "$N"; shift; for line in "$@"; do printf '    %s\n' "$line"; done; echo; exit 1; }
yes_to() { local a; read -r -p "  $1 [y/N] " a || a=''; case "$a" in [Yy]*) return 0 ;; *) return 1 ;; esac; }
has() { command -v "$1" >/dev/null 2>&1; }
# Prints one value from .env without its quotes.
saved() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -n 1 | sed "s/^'\(.*\)'\$/\1/"; }
healthy() { curl -fsS --max-time 3 "http://127.0.0.1:$1/api/health" 2>/dev/null | grep -q '"ok":true'; }
busy() { (exec 3<>"/dev/tcp/localhost/$1") 2>/dev/null; }

printf '\n%sAura setup%s\n' "$B" "$N"
echo '  Your home as live 3D rooms. This takes a few minutes the first time.'
has curl || stop 'Aura needs curl to check that it started.' 'Install it, then run this again. On Ubuntu or Debian: sudo apt install curl'

# --- 1. what is installed ------------------------------------------------------
step '1 of 3  Checking this computer'
MODE='' DOCKER=(docker)
if has docker; then
  if ! docker info >/dev/null 2>&1; then
    if [ "$(uname)" = Darwin ]; then
      echo '  Starting Docker. This can take a minute.'
      open -a Docker 2>/dev/null
      for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
    elif has sudo; then
      echo '  Docker needs your computer password.'
      sudo docker info >/dev/null 2>&1 && DOCKER=(sudo docker)
    fi
  fi
  "${DOCKER[@]}" info >/dev/null 2>&1 || stop 'Docker is installed but isn’t running.' 'Start Docker, then run this again.'
  "${DOCKER[@]}" compose version >/dev/null 2>&1 || stop 'Docker Compose is missing.' 'Install it from https://docs.docker.com/compose/install/' 'Then run this again.'
  MODE=docker
  good 'Docker is ready'
else
  echo '  Docker isn’t installed. It keeps Aura running, even after a restart.'
  if [ "$(uname)" = Darwin ]; then echo '  Get it from https://www.docker.com/products/docker-desktop/'
  else echo '  To install it, run:  curl -fsSL https://get.docker.com | sudo sh'; fi
  NODE=$(node -p 'parseInt(process.versions.node)' 2>/dev/null || echo 0)
  if [ "$NODE" -ge 22 ] && has npm; then
    echo '  You can also try Aura without it. It then runs until you stop it or restart.'
    yes_to 'Try Aura without Docker?' || stop 'Nothing was changed.' 'Install Docker, then run this again.'
    MODE=node
    good 'Using Node.js instead'
  else
    if [ "$(uname)" = Darwin ]; then
      [ -t 1 ] && open 'https://www.docker.com/products/docker-desktop/' 2>/dev/null
      stop 'Aura can’t start yet.' 'Its download page is open in your browser. Install Docker Desktop, open it once,' 'then run this again.'
    fi
    stop 'Aura can’t start yet.' 'Install Docker, then run this again.'
  fi
fi

# --- 2. settings -----------------------------------------------------------------
step '2 of 3  Your settings'
OLD_PORT=$(saved AURA_PORT) OLD_PASSWORD=$(saved AURA_PASSWORD) PORT='' PASSWORD=''
PORT=${OLD_PORT:-8099}
running() { if [ "$MODE" = docker ]; then [ -n "$("${DOCKER[@]}" compose ps -q aura 2>/dev/null)" ]; else [ -f .aura.pid ] && ps -p "$(cat .aura.pid)" -o command= 2>/dev/null | grep -q 'dist/server/main.js'; fi; }
# Another program may already use this number. Aura itself doing so is fine.
mine() { if [ "$MODE" = docker ]; then "${DOCKER[@]}" compose port aura 8099 2>/dev/null | grep -q ":$PORT\$"; else running; fi; }
if ! mine; then
  while busy "$PORT"; do PORT=$((PORT + 1)); done
  [ "$PORT" = "${OLD_PORT:-8099}" ] || echo "  Another program uses ${OLD_PORT:-8099}, so Aura will use $PORT."
fi

if [ -n "$OLD_PASSWORD" ] && ! yes_to 'Aura already has a password. Change or remove it?'; then
  PASSWORD=$OLD_PASSWORD
else
  echo '  Anyone on your network who opens Aura can control the devices in your rooms.'
  echo '  A password prevents that. Nothing shows while you type it.'
  while :; do
    read -r -s -p '  Password (press Enter for none): ' PASSWORD || PASSWORD=''; echo
    [ -z "$PASSWORD" ] && break
    case "$PASSWORD" in *[\'\\]*) echo '  Please leave out quote marks ('"'"') and backslashes (\).'; continue ;; esac
    read -r -s -p '  Type it again: ' again || again=''; echo
    [ "$PASSWORD" = "$again" ] && break
    echo '  Those didn’t match. Try again.'
  done
fi

# Written beside the old file first. Other settings in it are kept.
umask 077
{ [ -f .env ] && grep -vE '^(AURA_PORT|AURA_PASSWORD)=' .env; printf "AURA_PORT=%s\nAURA_PASSWORD='%s'\n" "$PORT" "$PASSWORD"; } > .env.tmp && mv .env.tmp .env || stop 'The settings couldn’t be saved.' 'Check that you can write to this folder.'
umask 022
if [ -n "$PASSWORD" ]; then good 'Saved, with a password'; else good 'Saved, without a password'; fi

# --- 3. start ----------------------------------------------------------------------
step '3 of 3  Building and starting Aura'
echo '  Please wait. Details go to setup.log.'
if [ "$MODE" = docker ]; then
  "${DOCKER[@]}" compose up -d --build aura > setup.log 2>&1 || stop 'Aura couldn’t be started.' 'Here is the end of setup.log:' "$(tail -n 12 setup.log)"
else
  { npm ci --no-audit --no-fund && npm run build; } > setup.log 2>&1 || stop 'Aura couldn’t be built.' 'Here is the end of setup.log:' "$(tail -n 12 setup.log)"
  if running; then kill "$(cat .aura.pid)"; sleep 1; fi
  PORT="$PORT" nohup node --env-file=.env dist/server/main.js > aura.log 2>&1 &
  echo $! > .aura.pid
fi
for _ in $(seq 40); do healthy "$PORT" && break; sleep 1; done
if ! healthy "$PORT"; then
  if [ "$MODE" = docker ]; then why=$("${DOCKER[@]}" compose logs --tail 12 aura 2>&1); else why=$(tail -n 12 aura.log); fi
  stop 'Aura started but isn’t answering.' "$why"
fi
good 'Aura is running'

DESIGNER=''
if [ "$MODE" = docker ]; then
  # Aura works without Room Designer, so a problem here only gets a mention.
  if [ -z "$("${DOCKER[@]}" compose ps -q designer 2>/dev/null)" ] && busy 5183; then
    echo '  Another program uses 5183, so Room Designer was left out. If it is your own Room Designer, that’s fine.'
  elif "${DOCKER[@]}" compose up -d --build designer >> setup.log 2>&1; then
    DESIGNER=yes; good 'Room Designer is running'
  else
    echo '  Room Designer couldn’t be started. Aura works without it. Run this again later to retry.'
  fi
fi

if [ "$(uname)" = Darwin ]; then IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null); else IP=$(hostname -I 2>/dev/null | awk '{print $1}'); fi
printf '\n%sReady.%s Open Aura here:\n\n' "$B" "$N"
echo "  On this computer:       http://localhost:$PORT"
[ -n "${IP:-}" ] && echo "  On a phone or tablet:   http://$IP:$PORT"
[ -n "$PASSWORD" ] && printf '\n  When it asks, any username works with your password.\n'
[ -n "$DESIGNER" ] && echo '  To draw your rooms:     choose Add a room in Aura'
printf '\n  Next, connect Home Assistant and add your rooms and calendars.\n'
printf '  To stop Aura:   bash "%s/stop.sh"\n  To update it:   bash "%s/update.sh"\n\n' "$PWD" "$PWD"
if [ -t 1 ] && [ -z "${SSH_CONNECTION:-}" ]; then
  if [ "$(uname)" = Darwin ]; then open "http://localhost:$PORT"; elif [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && has xdg-open; then xdg-open "http://localhost:$PORT" >/dev/null 2>&1; fi
fi
exit 0
