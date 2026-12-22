# Third-party notices

This file records the licenses identified for dependencies bundled into the
application by `build.sh`. It is not a substitute for reviewing each
dependency's complete license and distribution requirements. License files
are copied into the generated APK assets under `assets/`.

## sculta-3d 0.4.6

- Package: `sculta-3d` 0.4.6
- Declared license: GNU General Public License, version 3 or (at your option)
  any later version (`GPL-3.0-or-later`).
- Used for: Sculta-Pipe script evaluation and GLB export, including its
  WebAssembly engine and JavaScript loader.
- License text: `node_modules/sculta-3d/LICENSE`, included in the APK as
  `assets/sculta-LICENSE.txt`.
- Package metadata: `node_modules/sculta-3d/package.json`.

The `sculta-3d` package is loaded into the viewer application. Distributing the
APK or a combined/modified viewer that includes this component may trigger GPL
requirements for the combined distribution. The MIT license in this repository
does not replace, supersede, or grant exceptions to the Sculta license. Review
the exact use and applicable obligations with a qualified licensing adviser
before publishing binaries or offering a proprietary derivative. For a viewer
whose complete distribution is intended to be MIT-only, replace or remove the
GPL component and the Sculta editor/integration.

## three.js 0.170.0

- Package: `three` 0.170.0.
- Declared license: MIT.
- License text: `node_modules/three/LICENSE`, included in the APK as
  `assets/three-LICENSE.txt`.

## Vite 6.4.6

- Package: `vite` 6.4.6 (build-time development dependency).
- Declared license: MIT.
- Vite is used to bundle the web application and is not shipped as an app
  runtime.

## Build-time transitive npm dependencies

Exact dependency versions and registry integrity hashes are recorded in
`package-lock.json`. Consult each installed package's metadata and license
before redistributing a modified dependency bundle. The locked build toolchain
also includes `picocolors` 1.1.1 (ISC) and `source-map-js` 1.3.0 (BSD-3-Clause);
their notices are in `node_modules/picocolors/LICENSE` and
`node_modules/source-map-js/LICENSE`. They are used by build tooling, not
directly imported as viewer runtime packages. The bundled Sculta dependency is
the copyleft component described above.

## Demonstration assets

`demo/esp32-case.glb` and `demo/esp32-preview.png` are bundled project sample
assets. Confirm provenance and permissions for both files before redistributing
the assets, particularly in an APK or a separate model pack.

## Optional AI server

The separately deployed service uses `sculta-3d` 0.4.6 (GPL-3.0-or-later),
`@microsoft/copilot-sdk` (MIT package metadata), `@modelcontextprotocol/sdk`
(MIT), `openai` (Apache-2.0) and `tsx` (MIT). See `ai-server/package-lock.json`
for exact dependencies. Review the bundled Copilot runtime's terms, provider
terms and corresponding source obligations before redistributing an image.
The APK build does not package `ai-server/`.
