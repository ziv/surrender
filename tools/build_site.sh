#!/bin/sh
# Assemble the folder that is published as the website (GitHub Pages).
#
# Usage: tools/build_site.sh [output folder]     (default: _site)
#
# The viewer is plain files, so there is nothing to compile: this copies the page, its
# code, the three.js files it imports and, for every site, the files the viewer loads.
# The raw open data (osm_raw.json, city/) stays out; it is only needed to rebuild a scene.
set -eu

cd "$(dirname "$0")/.."
OUT="${1:-_site}"
THREE=node_modules/three

if [ ! -f "$THREE/build/three.module.js" ]; then
  echo "three.js is not installed: run 'npm ci' first" >&2
  exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT/$THREE/build" "$OUT/$THREE/examples/jsm"

cp index.html "$OUT/"
cp -R src "$OUT/src"

# The paths of the import map in index.html.
cp "$THREE/build/three.module.js" "$OUT/$THREE/build/"
for dir in controls exporters utils; do
  cp -R "$THREE/examples/jsm/$dir" "$OUT/$THREE/examples/jsm/$dir"
done

for site in sites/*/; do
  name="$(basename "$site")"
  mkdir -p "$OUT/sites/$name"
  for file in site.json scene.json specs.json scenery.js; do
    [ -f "$site$file" ] && cp "$site$file" "$OUT/sites/$name/"
  done
done

echo "site ready in $OUT ($(du -sh "$OUT" | cut -f1))"
