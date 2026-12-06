#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
target=${1:-firefox}
if [ "$#" -gt 1 ]; then
  printf 'Usage: %s [firefox|chrome|all]\n' "$0" >&2
  exit 2
fi

case "$target" in
  firefox|chrome|all) ;;
  *)
    printf 'Usage: %s [firefox|chrome|all]\n' "$0" >&2
    exit 2
    ;;
esac

if ! command -v zip >/dev/null 2>&1 && ! command -v 7z >/dev/null 2>&1; then
  printf 'Install zip or 7z to build extension packages.\n' >&2
  exit 1
fi

work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT HUP INT TERM

build_one() {
  browser=$1
  stage="$work_dir/$browser"
  mkdir -p "$stage/icons" "$script_dir/dist"

  if [ "$browser" = firefox ]; then
    manifest=manifest.json
    output="$script_dir/dist/obs-scene-switcher.xpi"
  else
    manifest=manifest.chrome.json
    output="$script_dir/dist/obs-scene-switcher-chrome.zip"
  fi

  files="background.js options.html options.js icons/icon-48.png icons/icon-96.png"
  for file in $files; do
    if [ ! -f "$script_dir/$file" ]; then
      printf 'Missing extension file: %s\n' "$file" >&2
      return 1
    fi
    mkdir -p "$stage/$(dirname "$file")"
    cp "$script_dir/$file" "$stage/$file"
  done

  if [ ! -f "$script_dir/$manifest" ]; then
    printf 'Missing manifest: %s\n' "$manifest" >&2
    return 1
  fi
  cp "$script_dir/$manifest" "$stage/manifest.json"

  temp=$(mktemp "${output}.tmp.XXXXXX")
  rm -f "$temp"
  if command -v zip >/dev/null 2>&1; then
    (cd "$stage" && zip -X -q "$temp" manifest.json $files)
  else
    (cd "$stage" && 7z a -tzip -bd -y "$temp" manifest.json $files >/dev/null)
  fi
  mv -f "$temp" "$output"
  printf 'Built %s\n' "$output"
}

if [ "$target" = all ]; then
  build_one firefox
  build_one chrome
else
  build_one "$target"
fi