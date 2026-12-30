#!/usr/bin/env bash
# Builds TinyASR (Apache-2.0) for Android with jni.c into jniLibs/<abi>/liblabib-tinyasr.so, which are committed so that
# building the app needs no Rust. Run it only to take a newer TinyASR: change COMMIT here, in the model list
# (packages/protocol/src/voiceModelFiles.ts) and in labib/packages/dictation together, as a model file belongs to the
# engine's version.
#
# Needs git, Rust with `rustup target add aarch64-linux-android x86_64-linux-android`, and the Android NDK below.
set -euo pipefail
cd "$(dirname "$0")"
COMMIT=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
NDK="${ANDROID_NDK_HOME:-${ANDROID_HOME:-$HOME/Android/Sdk}/ndk/27.1.12297006}"
SRC="${TINYASR_SRC:-}"
if [ -z "$SRC" ]; then
  SRC="$(mktemp -d)/tinyasr"
  git clone --quiet --filter=blob:none --no-checkout https://github.com/dkaraush/tinyasr "$SRC"
  git -C "$SRC" sparse-checkout set --no-cone /src /include /Cargo.toml /LICENSE
  git -C "$SRC" checkout --quiet "$COMMIT"
fi
[ "$(git -C "$SRC" rev-parse HEAD)" = "$COMMIT" ] || { echo "$SRC is not at $COMMIT"; exit 1; }
TARGETS="${CARGO_TARGET_DIR:-$SRC/target}"
BIN="$(echo "$NDK"/toolchains/llvm/prebuilt/*/bin)"

for pair in arm64-v8a:aarch64 x86_64:x86_64; do
  abi="${pair%%:*}" cpu="${pair##*:}"
  (cd "$SRC" && cargo build --quiet --release --features c-api --target "$cpu-linux-android" --target-dir "$TARGETS")
  mkdir -p "jniLibs/$abi"
  # 16 KB pages: what newer Android phones load; only the JNI functions stay visible
  "$BIN/clang" --target="$cpu-linux-android24" -shared -fPIC -O2 -Wall -Werror -Wno-unused-parameter -fvisibility=hidden \
    -I "$SRC/include" jni.c "$TARGETS/$cpu-linux-android/release/libtinyasr.a" -o "jniLibs/$abi/liblabib-tinyasr.so" \
    -Wl,-soname,liblabib-tinyasr.so -Wl,-z,max-page-size=16384 -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,--no-undefined -Wl,--strip-all -lm -ldl -llog
  echo "$abi: $(wc -c < "jniLibs/$abi/liblabib-tinyasr.so") bytes"
done
cp "$SRC/LICENSE" LICENSE
