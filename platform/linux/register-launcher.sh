#!/bin/sh
set -eu
action=${1-}
case "$action" in
    install|remove) ;;
    *) printf '%s\n' 'Usage: sh register-launcher.sh install|remove' >&2; exit 2 ;;
esac

data=${XDG_DATA_HOME:-$HOME/.local/share}
case "$data" in /*) ;; *) data="$HOME/.local/share" ;; esac
directory="$data/applications"
desktop="$directory/org.daomai.TigrFiles.desktop"
marker='X-TigrFiles-Managed=true'
if [ -L "$desktop" ] || { [ -e "$desktop" ] && ! grep -Fqx -- "$marker" "$desktop"; }; then
    printf '%s\n' "Another registration owns $desktop." >&2
    exit 1
fi
refresh_menu() {
    if command -v update-desktop-database >/dev/null 2>&1; then
        update-desktop-database "$directory"
    fi
}

if [ "$action" = remove ]; then
    if [ -f "$desktop" ]; then
        rm -f -- "$desktop"
        refresh_menu
    fi
    exit 0
fi

bundle=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
launcher="$bundle/tigr-files"
test -x "$launcher"
if [ "$(printf %s "$launcher" | tr -d '\r\n')" != "$launcher" ]; then
    printf '%s\n' 'The package path must fit on one line.' >&2
    exit 1
fi
# The Exec parser and desktop string parser each apply one level of escaping.
escaped=$(printf %s "$launcher" | sed 's/\\/\\\\/g; s/["`$]/\\&/g; s/\\/\\\\/g; s/%/%%/g')
mkdir -p -- "$directory"
temporary=$(mktemp -- "$directory/.tigr-files.XXXXXX")
trap 'rm -f -- "$temporary"' EXIT
{
    printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=Tigr Files' \
        "Exec=/bin/sh \"$escaped\" -- %f" 'Icon=system-file-manager' 'Terminal=false' \
        'Categories=System;FileManager;' 'MimeType=inode/directory;application/zip;' "$marker"
} > "$temporary"
chmod 644 "$temporary"
mv -fT -- "$temporary" "$desktop"
refresh_menu
