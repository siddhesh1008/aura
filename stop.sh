#!/usr/bin/env bash
# Stops Aura. Your rooms and settings are kept, and setup.sh starts it again.
cd "$(dirname "$0")" || exit 1
# A new Docker Desktop may not have added its command to the terminal yet.
[ "$(uname)" = Darwin ] && PATH="$PATH:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin"
stopped=''
if [ -f .aura.pid ]; then
  pid=$(cat .aura.pid)
  # Check that it's still Aura, because old numbers get reused.
  if ps -p "$pid" -o command= 2>/dev/null | grep -q 'dist/server/main.js'; then kill "$pid" && stopped=yes; fi
  rm -f .aura.pid
fi
if command -v docker >/dev/null 2>&1; then
  D=(docker); docker info >/dev/null 2>&1 || D=(sudo docker)
  if [ -n "$("${D[@]}" compose ps -q 2>/dev/null)" ]; then "${D[@]}" compose stop && stopped=yes; fi
fi
if [ -n "$stopped" ]; then echo 'Aura has stopped. Your rooms are kept. Run bash "'"$PWD"'/setup.sh" to start it again.'; else echo 'Aura wasn’t running.'; fi
