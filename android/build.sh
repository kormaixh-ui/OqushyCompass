#!/bin/bash
# Builds oqushy-compass.apk without Gradle. Needs JDK 17, Android platform 35 and build-tools 35.0.0.
# Usage: JAVA_HOME=... ANDROID_HOME=... KEYSTORE=... KEYPASS_FILE=... bash build.sh <web app folder>
set -e
cd "$(dirname "$0")"
WEB="$1"; BT="$ANDROID_HOME/build-tools/35.0.0"; JAR="$ANDROID_HOME/platforms/android-35/android.jar"
rm -rf build; mkdir -p build/assets/www/icons build/assets/lib build/classes build/dex build/gen
cp "$WEB"/{index.html,styles.css,app.js,week.js,week-model.js,config.js,manifest.webmanifest} build/assets/www/
cp "$WEB"/icons/* build/assets/www/icons/
[ -f supabase.js ] || curl -sSf --max-time 60 -o supabase.js https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js
cp supabase.js build/assets/lib/
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/raw.apk --java build/gen -I "$JAR" --manifest AndroidManifest.xml build/res.zip
"$JAVA_HOME/bin/javac" -Xlint:-options -source 11 -target 11 -classpath "$JAR" -d build/classes src/kz/oqushy/compass/*.java build/gen/kz/oqushy/compass/R.java
"$JAVA_HOME/bin/java" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 24 --lib "$JAR" --output build/dex build/classes/kz/oqushy/compass/*.class
(cd build/dex && "$JAVA_HOME/bin/jar" uf ../raw.apk classes.dex)
# Not aapt2's -A: on Windows it writes the paths with \ and Android then can't find the files.
(cd build && "$JAVA_HOME/bin/jar" uf raw.apk assets)
"$JAVA_HOME/bin/jar" tf build/raw.apk | grep -x "assets/www/index.html" > /dev/null || { echo "index.html is missing from the APK"; exit 1; }
"$BT/zipalign" -f -p 4 build/raw.apk build/aligned.apk
"$JAVA_HOME/bin/java" -jar "$BT/lib/apksigner.jar" sign --ks "$KEYSTORE" --ks-pass "file:$KEYPASS_FILE" --out oqushy-compass.apk build/aligned.apk
"$JAVA_HOME/bin/java" -jar "$BT/lib/apksigner.jar" verify --verbose --print-certs oqushy-compass.apk | grep -v "^WARNING"
