#!/bin/sh
set -eu

archive=$1
version=$2
target=$3
destination=$4
project=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/tigr-webp.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT

tar -xzf "$archive" -C "$scratch"
source="$scratch/libwebp-$version"
case "$target" in
    windows-x64)
        set -- -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_C_COMPILER=x86_64-w64-mingw32-gcc
        library=tigr_webp.dll
        ;;
    linux-x64)
        set --
        library=libtigr_webp.so
        ;;
    *) exit 2 ;;
esac

cmake -S "$project" -B "$scratch/build" "-DWEBP_SOURCE_DIR=$source" -DCMAKE_BUILD_TYPE=Release "$@" >/dev/null
cmake --build "$scratch/build" --target tigr_webp --parallel 4 >/dev/null
cp -- "$scratch/build/$library" "$destination/$library"
notice="$destination/licenses/libwebp-$version"
mkdir -p -- "$notice"
cp -- "$source/COPYING" "$source/PATENTS" "$notice/"
