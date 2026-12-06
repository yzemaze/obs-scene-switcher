#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
target=${1:-firefox}
if [ "$#" -gt 1 ]; then
  printf 'Usage: %s [firefox|chrome|all|publish]\n' "$0" >&2
  exit 2
fi

case "$target" in
  firefox|chrome|all|publish) ;;
  *)
    printf 'Usage: %s [firefox|chrome|all|publish]\n' "$0" >&2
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
elif [ "$target" = publish ]; then
  if ! command -v gh >/dev/null 2>&1; then
    printf 'Install and authenticate the GitHub CLI (gh) to publish a release.\n' >&2
    exit 1
  fi

  version=$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$script_dir/manifest.json" | head -n 1)
  if [ -z "$version" ]; then
    printf 'Could not read the version from manifest.json.\n' >&2
    exit 1
  fi
  chrome_version=$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$script_dir/manifest.chrome.json" | head -n 1)
  if [ "$version" != "$chrome_version" ]; then
    printf 'Firefox and Chrome manifest versions do not match.\n' >&2
    exit 1
  fi

  repository=$(cd "$script_dir" && gh repo view --json nameWithOwner --jq .nameWithOwner)
  tag="v$version"
  if gh release view "$tag" --repo "$repository" >/dev/null 2>&1; then
    printf 'Release %s already exists for %s.\n' "$tag" "$repository" >&2
    exit 1
  fi

  build_one firefox
  build_one chrome
  gh release create "$tag" \
    "$script_dir/dist/obs-scene-switcher.xpi" \
    "$script_dir/dist/obs-scene-switcher-chrome.zip" \
    --repo "$repository" \
    --title "OBS Scene Switcher $version" \
    --generate-notes \
    --target "$(git -C "$script_dir" rev-parse HEAD)"
else
  build_one "$target"
fi