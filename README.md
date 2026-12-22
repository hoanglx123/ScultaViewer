# Sculta Viewer for Android

An offline-first 3D model viewer for Android. A small Java Android host embeds
a local web app; [Three.js](https://threejs.org/) renders models using WebGL 2,
and the Sculta-Pipe editor runs the Sculta WebAssembly engine on-device.
There is no required account, cloud service, or application backend.

**Optional AI specialist:** open **Sculta → AI specialist** to generate, explain
or repair a script with GitHub Copilot or OpenAI. This requires a trusted
[self-hosted AI server](ai-server/README.md). Review the proposed code, lint
report and 3D preview before applying. **Build model** updates the main viewer.

## Screenshots

![ESP32-S3 enclosure in the viewer, with dimensions enabled](docs/images/viewer-dimensions.png)

*Main viewer: bundled enclosure preview and example X/Y/Z dimensions.*

![Model inspection controls: camera views, appearance, explosion, and measurements](docs/images/viewer-inspect.png)

*Inspect panel: camera views, mesh display, assembly separation, dimension options, and measurement.*

![Viewer appearance settings for background, ground, and grid](docs/images/viewer-appearance.png)

*Appearance panel: background and optional ground/grid settings.*

These UI captures use the bundled static enclosure preview. A device with
WebGL 2 renders the model interactively; the main-view dimension annotations
illustrate the labels drawn over an interactive model.

> **Licensing:** this repository's own code is offered under MIT, but the
> bundled `sculta-3d` 0.4.6 dependency declares GPL-3.0-or-later. MIT does not
> override that license. See [LICENSE](LICENSE) and
> [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Review the GPL obligations
> before redistributing the APK. The demo assets' original rights also need
> confirmation before redistributing those assets.

## Features

- Open GLB, binary or ASCII STL, OBJ, 3MF, and Sculta-Pipe (`.sculta`) files
  from Android's document picker. Model files are limited to 32 MiB; 3MF
  expanded model data is limited to 64 MiB.
- Rotate, zoom, and pan models; fit the view and select standard camera angles.
- Hide individual mesh parts; adjust exploded spacing, direction, and guide
  lines.
- Show X/Y/Z dimension overlays; select assembled/current/part bounds, units,
  and decimal precision. Dimension overlays also appear in shared screenshots.
- Change the viewport background and optional ground/grid colors. Appearance
  preferences are saved in local app storage.
- Inspect wireframe, transparency, and a horizontal clipping plane; measure
  distances between two tapped model points.
- Browse HTTP(S) HTML directory listings on user-entered model servers.
  Successful server addresses are saved locally until forgotten.
- Edit and build Sculta-Pipe scripts locally. Share a viewport screenshot with
  Android's share sheet.
- Bundle an ESP32-S3 LCD enclosure example that opens when the app starts.

## Supported formats and units

| Format | Handling |
| --- | --- |
| GLB / glTF binary | Geometry and textures must be embedded; source glTF metres are converted to viewer millimetres. |
| STL | Binary and ASCII are accepted; coordinates are interpreted as millimetres, with the source Z-up orientation converted for display. |
| OBJ | Geometry is supported; external material and texture files are not loaded. Coordinates are interpreted as millimetres. |
| 3MF | Model objects and the units defined in the archive are supported; ZIP/model expansion is capped at 64 MiB. |
| Sculta-Pipe | Open a `.sculta` script in the editor and build it to an in-memory GLB. |

Units in STL and OBJ do not have a standard, reliable unit declaration and are
therefore assumed to be millimetres. Cross-section, dimension display, and
measurements use the viewer's millimetre coordinates; dimension labels may be
displayed in millimetres, centimetres, or inches.

## Model servers

Tap **Servers**, enter a folder URL, and tap **Connect**. Browse into folders or
tap a supported model to download it for viewing. A plain HTML directory
listing with direct links is required; for example:

```sh
python3 -m http.server 8000 --bind 0.0.0.0 --directory /path/to/models
```

Enter `http://<device-LAN-IP>:8000/` in Sculta Viewer. Keep the server on a
trusted network and expose only files intended to be shared. Listings are
limited to 2 MiB and models to 32 MiB. The app rejects redirects, login pages,
external listing links, URL credentials, and query/fragment URLs. HTTP is
limited in the UI and native proxy to localhost and private IPv4 addresses;
use HTTPS for remote servers. The app does not execute server-provided HTML,
scripts, or model URLs in the page. Viewing remote models necessarily sends a
request to the server you enter.

## Build

The repository provides a direct APK build script rather than a Gradle project.
The build uses:

- Linux or Termux, Bash, Java/JDK (with `javac`, `jar`, and `keytool`)
- Node.js 18 or later and npm
- Android API 34 `android.jar`
- Android `aapt2`, R8/D8, `zip`, `zipalign`, and `apksigner`

Install the Android API 34 platform and build tools for your operating system.
The APK build needs `android34.jar`, `r8.jar`, `aapt2`, `zip`, `zipalign`,
`apksigner`, and the JDK commands `java`, `javac`, `jar`, and `keytool`.
`aapt2`, `zip`, `zipalign`, `apksigner`, and JDK commands must be on `PATH`.
Place `android34.jar` and `r8.jar` in `.tools/` at the project root, or set
`ANDROID_TOOLS` to a directory containing them. If `apksigner` is not on
`PATH`, put `apksigner.jar` in that same tools directory.

From the repository root:

```sh
npm ci
bash build.sh
```

`build.sh` also runs `npm ci` automatically if Vite is not installed locally.
The signed APK is written to `output/ScultaViewer.apk`. Install it on Android
8 (API 26) or later, using an Android System WebView with WebGL 2 support.
Without WebGL 2, the bundled enclosure preview is shown instead of an
interactive model.

Optional build environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ANDROID_TOOLS` | `.tools` | Directory containing `android34.jar` and `r8.jar` |
| `SCULTA_DEMO` | `demo/esp32-case.glb` | Replacement bundled demonstration GLB |
| `SCULTA_PREVIEW` | `demo/esp32-preview.png` | Replacement fallback preview |
| `SCULTA_KEY` | `$HOME/.sculta-viewer/debug.jks` | APK signing keystore path |
| `SCULTA_PASS` | `android` | APK signing keystore/key password |

The default signing key/password are for local development only. Do not publish
or reuse the default debug key for a production release. Keep a release
keystore private and backed up; set `SCULTA_KEY` and `SCULTA_PASS` in the build
environment. APKs signed with different keys cannot update each other.

## Project map

```text
AndroidManifest.xml      Android permissions, activity and screenshot provider
src/Viewer.java          WebView host, local assets, document picker, share bridge
src/AiBridge.java        HTTPS requests and streaming assistant events
ai-server/               Optional specialist, AI providers and Sculta MCP workers
web/ai/                  Chat, proposal review and isolated preview
web/sculta-engine.js     Local script validation and GLB export
src/ServerFiles.java     Bounded server-fetch proxy for listing/model downloads
src/PreviewProvider.java Temporary read-only content URIs for shared screenshots
index.html               Viewer, model-server and inspection dialogs
web/viewer.js            Three.js scene, camera, inspection and UI interactions
web/models.js            GLB/glTF, STL, OBJ, and 3MF parsing and cleanup
web/servers.js           Saved servers, safe listing parsing, and bounded downloads
web/appearance.js        Background, ground, grid and local preferences
web/explosion.js         Component explosion direction calculation
web/dimensions.js        Viewport-projected dimension annotations
web/viewer.css           Responsive dark mobile interface
docs/images/             Viewer UI screenshots in this README
demo/                    Bundled enclosure GLB and static fallback preview
build.sh                 Vite bundle, APK package, compile, align and sign
```

## Privacy and security

- The Android shell serves the bundled application from a fixed synthetic
  HTTPS origin and rejects other page resources/navigation.
- No broad storage permission is requested. The system document picker grants
  access to a selected local file; screenshot shares use temporary cache files.
- Appearance settings and saved server addresses are stored in WebView
  `localStorage`. No usage analytics or app account is included.
- AI requests share the prompt, recent conversation and optionally the editor
  script and diagnostics with the configured server and provider. Use **Clear
  chat** before changing projects. The server token stays in the editor's
  memory for the app session. Use **Sign out** to disconnect GitHub on the server.
- A server chosen by the user receives requests when browsing or downloading
  from it. Do not connect to an untrusted server.
- The Sculta WebAssembly and model parsers process files locally; avoid opening
  files you do not trust.

## License

Original project code is licensed under the MIT License; see [LICENSE](LICENSE).
Third-party software and other included material keep their respective terms;
see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). In particular, the
GPL-3.0-or-later Sculta dependency means a permissive MIT-only license claim
does not apply to the complete bundled application. Get licensing advice and
provide the required corresponding source if you distribute a covered build.
The `LICENSE` copyright line currently names “Sculta Viewer contributors”;
replace it with the copyright holder or holders you have authority to represent
before publishing.
