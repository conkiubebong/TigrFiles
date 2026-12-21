#!/bin/sh
set -eu
action=${1-}
case "$action" in
    install|remove|set-default|restore-default|enable-reveal|disable-reveal) ;;
    *) printf '%s\n' 'Usage: sh register-launcher.sh install|remove|set-default|restore-default|enable-reveal|disable-reveal' >&2; exit 2 ;;
esac

data=${XDG_DATA_HOME:-$HOME/.local/share}
case "$data" in /*) ;; *) data="$HOME/.local/share" ;; esac
directory="$data/applications"
desktop_id=org.daomai.TigrFiles.desktop
desktop="$directory/$desktop_id"
marker='X-TigrFiles-Managed=true'
service_dir="$data/dbus-1/services"
service="$service_dir/org.freedesktop.FileManager1.service"
service_marker='# X-TigrFiles-Managed=true'

manage_reveal() (
    command=$1
    mkdir -p -- "$service_dir"
    exec 9>>"$service_dir/.tigr-files-reveal.lock"
    flock -x 9
    if [ -L "$service" ] || { [ -e "$service" ] && ! { [ -f "$service" ] && grep -Fqx -- "$service_marker" "$service"; }; }; then
        if [ "$command" = remove ]; then exit 0; fi
        printf '%s\n' "Another file manager owns $service." >&2
        exit 1
    fi
    if [ "$command" != enable ]; then
        if [ -f "$service" ]; then rm -f -- "$service"; fi
        exit 0
    fi
    bundle=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
    helper="$bundle/tigr-files-dbus"
    launcher="$bundle/tigr-files"
    if [ ! -x "$helper" ] || [ ! -x "$launcher" ]; then
        printf '%s\n' 'Run this script from the extracted Tigr Files package.' >&2
        exit 1
    fi
    if [ "$(printf %s "$bundle" | tr -d '\r\n')" != "$bundle" ]; then
        printf '%s\n' 'The package path must fit on one line.' >&2
        exit 1
    fi
    escaped_helper=$(printf %s "$helper" | sed 's/[\\"]/\\&/g')
    escaped_launcher=$(printf %s "$launcher" | sed 's/[\\"]/\\&/g')
    temporary=$(mktemp -- "$service_dir/.tigr-files-service.XXXXXX")
    trap 'rm -f -- "$temporary"' EXIT
    printf '%s\n' "$service_marker" '[D-BUS Service]' 'Name=org.freedesktop.FileManager1' \
        "Exec=\"$escaped_helper\" \"$escaped_launcher\"" > "$temporary"
    chmod 644 "$temporary"
    mv -fT -- "$temporary" "$service"
)

case "$action" in
    enable-reveal) manage_reveal enable; exit 0 ;;
    disable-reveal) manage_reveal disable; exit 0 ;;
esac

if [ -L "$desktop" ] || { [ -e "$desktop" ] && ! grep -Fqx -- "$marker" "$desktop"; }; then
    printf '%s\n' "Another registration owns $desktop." >&2
    exit 1
fi
refresh_menu() {
    if command -v update-desktop-database >/dev/null 2>&1; then
        update-desktop-database "$directory"
    fi
}

config=${XDG_CONFIG_HOME:-$HOME/.config}
case "$config" in /*) ;; *) config="$HOME/.config" ;; esac
mimeapps="$config/mimeapps.list"

update_directory_default() (
    request=$1
    if [ "$request" = restore ] && [ ! -e "$mimeapps" ] && [ ! -L "$mimeapps" ]; then
        exit 0
    fi
    mkdir -p -- "$config"
    exec 9>>"$config/.tigr-files-mime.lock"
    flock -x 9
    if [ -L "$mimeapps" ] || { [ -e "$mimeapps" ] && [ ! -f "$mimeapps" ]; }; then
        printf '%s\n' "Expected a regular file at $mimeapps." >&2
        exit 1
    fi
    snapshot=$(mktemp -- "$config/.tigr-mime-original.XXXXXX")
    temporary=
    trap 'rm -f -- "$snapshot"; if [ -n "$temporary" ]; then rm -f -- "$temporary"; fi' EXIT
    temporary=$(mktemp -- "$config/.tigr-mime-next.XXXXXX")
    exists=false
    if [ -f "$mimeapps" ]; then
        exists=true
        cat -- "$mimeapps" > "$snapshot"
        chmod --reference="$mimeapps" "$snapshot"
        chmod --reference="$mimeapps" "$temporary"
    fi
    if awk -v request="$request" -v desktop="$desktop_id" '
        function add_default() {
            if (in_defaults && !has_key && request == "enable")
                print "inode/directory=" desktop ";"
        }
        {
            line = $0
            sub(/\r$/, "", line)
            if (line ~ /^[[:blank:]]*\[/) {
                add_default()
                in_defaults = line ~ /^[[:blank:]]*\[Default Applications\][[:blank:]]*$/
                if (in_defaults && ++sections > 1) { invalid = 1; exit 1 }
            }
            if (in_defaults && line ~ /^[[:blank:]]*inode\/directory[[:blank:]]*=/) {
                if (++has_key > 1) { invalid = 1; exit 1 }
                sub(/^[^=]*=/, "", line)
                count = split(line, values, ";")
                result = request == "enable" ? desktop ";" : ""
                found = 0
                for (i = 1; i <= count; i++) {
                    id = values[i]
                    gsub(/^[[:blank:]]+|[[:blank:]]+$/, "", id)
                    if (id == desktop) found = 1
                    else if (id != "") result = result id ";"
                }
                if (request == "restore" && !found) print $0
                else {
                    changed = 1
                    if (result != "") print "inode/directory=" result
                }
            } else print $0
        }
        END {
            if (invalid) exit 1
            if (request == "restore" && !changed) exit 3
            if (!sections && request == "enable") {
                if (NR) print ""
                print "[Default Applications]"
                in_defaults = 1
            }
            add_default()
        }
    ' "$snapshot" > "$temporary"; then
        :
    else
        result=$?
        if [ "$result" -ne 3 ]; then
            printf '%s\n' "Could not update the folder association in $mimeapps." >&2
            exit 1
        fi
        exit 0
    fi
    written=false
    if ! cmp -s -- "$snapshot" "$temporary"; then
        if [ -L "$mimeapps" ] || { "$exists" && ! cmp -s -- "$snapshot" "$mimeapps"; } ||
            { ! "$exists" && [ -e "$mimeapps" ]; }; then
            printf '%s\n' 'Folder associations changed during the update. Try again.' >&2
            exit 1
        fi
        candidate=$(mktemp -- "$config/.tigr-mime-check.XXXXXX")
        trap 'rm -f -- "$snapshot" "$temporary" "$candidate"' EXIT
        cp -- "$temporary" "$candidate"
        mv -fT -- "$temporary" "$mimeapps"
        written=true
    fi
    if [ "$request" = enable ] && [ "$(xdg-mime query default inode/directory)" != "$desktop_id" ]; then
        if "$written"; then
            if [ -L "$mimeapps" ] || ! cmp -s -- "$candidate" "$mimeapps"; then
                printf '%s\n' "Folder associations changed again in $mimeapps." >&2
            elif "$exists"; then
                mv -fT -- "$snapshot" "$mimeapps"
            else
                rm -f -- "$mimeapps"
            fi
        fi
        printf '%s\n' 'The desktop did not select Tigr Files. Check its default application settings.' >&2
        exit 1
    fi
)

if [ "$action" = set-default ]; then
    test -f "$desktop" || { printf '%s\n' 'Register Tigr Files first with install.' >&2; exit 1; }
    command -v xdg-mime >/dev/null 2>&1 || { printf '%s\n' 'xdg-mime is required.' >&2; exit 1; }
    update_directory_default enable
    printf '%s\n' 'Tigr Files is the default folder opener.'
    exit 0
fi

if [ "$action" = restore-default ]; then
    update_directory_default restore
    exit 0
fi

if [ "$action" = remove ]; then
    update_directory_default restore
    if [ -e "$service" ] || [ -L "$service" ]; then manage_reveal remove; fi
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
        "Exec=/bin/sh \"$escaped\" -- %f" "Icon=$bundle/assets/tigr-files.png" 'Terminal=false' \
        'Categories=System;FileManager;' 'MimeType=inode/directory;application/zip;' "$marker"
} > "$temporary"
chmod 644 "$temporary"
mv -fT -- "$temporary" "$desktop"
refresh_menu
