#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tools="${ANDROID_TOOLS:-../android-aquarium/.tools}"
sdk="$tools/android34.jar"
signer=(apksigner)
[[ ! -f "$tools/apksigner.jar" ]] || signer=(java -jar "$tools/apksigner.jar")

mkdir -p build/classes output
if [[ ! -x node_modules/.bin/vite ]]; then
    npm ci
fi
node_modules/.bin/vite build
cp "${SCULTA_DEMO:-demo/esp32-case.glb}" build/web/esp32-case.glb
cp "${SCULTA_PREVIEW:-demo/esp32-preview.png}" build/web/esp32-preview.png
cp node_modules/three/LICENSE build/web/three-LICENSE.txt
cp node_modules/sculta-3d/LICENSE build/web/sculta-LICENSE.txt

aapt2 link -I "$sdk" -A build/web --manifest AndroidManifest.xml -o build/base.apk
javac --release 8 -encoding UTF-8 -classpath "$sdk" -d build/classes src/*.java
jar cf build/compiled.jar -C build/classes .
java -Xmx512m -cp "$tools/r8.jar" com.android.tools.r8.D8 --min-api 26 --lib "$sdk" \
    --output build build/compiled.jar
zip -jq build/base.apk build/classes.dex
zipalign -f 4 build/base.apk build/aligned.apk
key="${SCULTA_KEY:-$HOME/.sculta-viewer/debug.jks}"
export SCULTA_PASS="${SCULTA_PASS:-android}"
if [[ ! -f "$key" ]]; then
    mkdir -p "$(dirname "$key")"
    keytool -genkeypair -keystore "$key" -alias sculta -keyalg RSA -keysize 2048 \
        -validity 10000 -storepass:env SCULTA_PASS -keypass:env SCULTA_PASS -dname "CN=Sculta Viewer"
    chmod 600 "$key"
fi
"${signer[@]}" sign --ks "$key" --ks-pass env:SCULTA_PASS --out output/ScultaViewer.apk build/aligned.apk
"${signer[@]}" verify --verbose output/ScultaViewer.apk
