#!/usr/bin/env bash
# Gets the newest Aura and restarts it. Your rooms and settings are kept.
cd "$(dirname "$0")" || exit 1
if [ -d .git ] && git remote 2>/dev/null | grep -q .; then
  echo 'Getting the newest version.'
  git pull --ff-only || { echo 'The update couldn’t be downloaded, so nothing was changed.'; exit 1; }
else
  # install.sh replaces itself too, so it is read whole before it runs.
  AURA_DIR=$PWD exec bash -c "$(cat install.sh)"
fi
exec bash ./setup.sh
