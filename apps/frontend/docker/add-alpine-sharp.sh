#!/usr/bin/env bash
# next build runs on glibc and the image on Alpine (musl), so the standalone output needs the musl build of sharp.
# Requires `bun install --libc='*'`, which installs both.
set -euo pipefail

root=$(cd "$(dirname "$0")/../../.." && pwd)
source=$root/node_modules/.bun
standalone=$root/apps/frontend/.next/standalone
target=$standalone/node_modules/.bun

mkdir -p "$target/node_modules" "$standalone/apps/frontend/node_modules"
rm -rf "$target"/sharp@* "$target"/@img+* "$target/node_modules/sharp" "$standalone/apps/frontend/node_modules/sharp"
cp -a "$source"/sharp@* "$source"/@img+colour@* "$source"/@img+sharp-linuxmusl-* "$source"/@img+sharp-libvips-linuxmusl-* \
    "$source"/detect-libc@* "$source"/semver@* "$target/"
cp -a "$source/node_modules/sharp" "$target/node_modules/"
ln -s ../../../node_modules/.bun/node_modules/sharp "$standalone/apps/frontend/node_modules/sharp"
