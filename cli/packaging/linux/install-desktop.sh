#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
BIN_DIR="$HOME/.local/bin"
DATA_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}
ICON_DIR="$DATA_HOME/icons/hicolor/256x256/apps"
APPLICATIONS_DIR="$DATA_HOME/applications"
BIN_PATH="$BIN_DIR/PlaylistOut"

mkdir -p "$BIN_DIR" "$ICON_DIR" "$APPLICATIONS_DIR"
install -m 755 "$SCRIPT_DIR/PlaylistOut" "$BIN_PATH"
install -m 644 "$SCRIPT_DIR/playlistout.png" "$ICON_DIR/playlistout.png"

# Quote and escape the absolute path according to Desktop Entry Exec syntax.
DESKTOP_EXEC_PATH=$(printf '%s' "$BIN_PATH" | sed 's/\\/\\\\/g; s/"/\\"/g; s/%/%%/g')
cat > "$APPLICATIONS_DIR/playlistout.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Playlist Out CLI
Comment=Run Playlist Out in a terminal
Exec="$DESKTOP_EXEC_PATH" --help
Icon=playlistout
Terminal=true
Categories=AudioVideo;Audio;Utility;
StartupNotify=false
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$APPLICATIONS_DIR" >/dev/null 2>&1 || true
fi

printf 'Installed Playlist Out CLI and desktop icon.\n'
printf 'Command: %s\n' "$BIN_PATH"
printf 'Application menu entry: %s\n' "$APPLICATIONS_DIR/playlistout.desktop"
