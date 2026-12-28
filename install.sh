#!/usr/bin/env bash
# Downloads Aura into your home folder and sets it up, on a Mac or Linux.
# Run it again to update. Your rooms, calendars and settings are kept.
set -u
DIR=${AURA_DIR:-$HOME/Aura}
FROM=${AURA_ARCHIVE:-https://github.com/siddhesh1008/aura/archive/refs/heads/main.tar.gz}
stop() { printf '\n  ✗ %s\n' "$1"; shift; for line in "$@"; do printf '    %s\n' "$line"; done; echo; exit 1; }

# Everything is in one function, so a download that breaks off halfway runs nothing.
main() {
  for tool in curl tar; do command -v "$tool" >/dev/null 2>&1 || stop "Aura needs $tool." "Install it, then run this again. On Ubuntu or Debian: sudo apt install $tool"; done
  [ -d "$DIR/.git" ] && exec bash "$DIR/update.sh"
  # Never write into a folder that holds something else.
  if [ -e "$DIR" ] && [ ! -f "$DIR/compose.yaml" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then stop "$DIR already holds something else." 'Rename that folder, then run this again.'; fi

  printf '\n  Downloading Aura to %s\n' "$DIR"
  TMP=$(mktemp -d) || stop 'There is no room for a temporary folder.'
  trap 'rm -rf "$TMP"' EXIT
  curl -fsSL "$FROM" | tar xz -C "$TMP" --strip-components=1 2>/dev/null
  [ -f "$TMP/setup.sh" ] && [ -f "$TMP/compose.yaml" ] || stop 'Aura couldn’t be downloaded, so nothing was changed.' 'Check your internet connection, then run this again.'
  mkdir -p "$DIR" || stop "The folder $DIR couldn’t be made."
  # Only Aura's own code is replaced, so files removed in a new version don't stay behind.
  rm -rf "$DIR/src" "$DIR/server" "$DIR/public" "$DIR/docs"
  cp -R "$TMP/." "$DIR/" || stop "The files couldn’t be copied to $DIR."
  rm -rf "$TMP"; trap - EXIT
  exec bash "$DIR/setup.sh"
}
main
