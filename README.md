# OBS Scene Switcher

OBS Scene Switcher changes the OBS program scene according to the active tab in the focused browser window. Configure multiple site filters; every matching filter selects the same target scene, and all other URLs select the default scene.

## Requirements

- OBS with the obs-websocket server enabled
- Firefox 109 or newer, or Chrome 122 or newer
- `zip` or `7z` to build browser packages

## Configure OBS

In OBS, open **Tools > WebSocket Server Settings**, enable the WebSocket server, and note its port and password. The default port is `4455`.

## Configure the extension

Open the extension's settings and:

1. Enter one site filter per line.
2. Set the OBS host, port, and WebSocket password.
3. Test the connection and refresh the scene list.
4. Choose the target scene and the default scene, then save.

Hosts match their subdomains. A path limits a filter to that path and its subpaths; `*` can match part of a path. Schemes such as `https://` are optional and ignored. Blank lines are ignored.

```text
example.com
example.net/meetings
video.example.org/watch/*
```

For example, `example.net/meetings` matches `/meetings` and `/meetings/weekly`, but not `/meetings-old`. Every matching line selects the configured target scene.

## Build

Build Firefox by default, or select a browser explicitly:

```sh
./build.sh
./build.sh firefox
./build.sh chrome
./build.sh all
```

The Firefox XPI is written to `dist/obs-scene-switcher.xpi`; the Chrome package is `dist/obs-scene-switcher-chrome.zip`.

To publish both packages as assets in a GitHub Release, install and authenticate the GitHub CLI (`gh`), then run:

```sh
./build.sh publish
```

The release tag is generated from the version in both manifests (for example, `v0.2.0`). The command refuses to overwrite an existing release with that tag. Commit and push the source changes before publishing so the release points at the intended commit.

## Install

### Firefox

For local testing, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select the XPI. Temporary add-ons are removed when Firefox exits. To install persistently, use a signed XPI; Firefox may reject locally built unsigned packages depending on its signing configuration.

### Chrome

Extract `dist/obs-scene-switcher-chrome.zip` to a folder. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the extracted folder.

## Build artifacts

The Firefox manifest is `manifest.json`; the Chrome Manifest V3 source is `manifest.chrome.json`. Both packages use the same extension code and version.