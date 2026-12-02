#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

version=1.1.2
checksum=c27c8a95a44d9f5116c3731fff4d852164990e16a8d2c4d75045e662f74ef3d8
destination="Generated/Adamo-$version"
if [[ -f "$destination/Adamo/Package.swift" ]]; then
    exit 0
fi

mkdir -p Generated
staging=$(mktemp -d Generated/.adamo-sdk.XXXXXX)
trap 'rm -rf "$staging"' EXIT
archive="adamo-ios-$version.zip"
gh release download "v$version" --repo adamo-tech/adamo --pattern "$archive" --dir "$staging"
(cd "$staging" && printf '%s  %s\n' "$checksum" "$archive" | shasum -a 256 -c)
ditto -x -k "$staging/$archive" "$staging/Adamo-$version"
test -f "$staging/Adamo-$version/Adamo/Package.swift"
mv -n "$staging/Adamo-$version" Generated/
test -f "$destination/Adamo/Package.swift"
