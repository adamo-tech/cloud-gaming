#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
export CMAKE_POLICY_VERSION_MINIMUM=3.5
unset SDKROOT
if [[ "${1:-}" != android ]]; then
    printf 'Usage: %s android\n' "$0" >&2
    exit 2
fi
cargo ndk --platform 31 -t arm64-v8a -o mobile/android/app/build/jniLibs build -p adamo-play --release
cargo run -p adamo-play --release --bin uniffi-bindgen -- generate \
    --library target/aarch64-linux-android/release/libadamo_play.so \
    --language kotlin --out-dir mobile/android/app/build/generated/uniffi
