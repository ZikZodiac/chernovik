#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
android_dir="$(cd -- "$script_dir/.." && pwd)"
cd "$android_dir"

dependencies="$("./gradlew" --no-daemon --console=plain :app:dependencies \
    --configuration rustoreReleaseRuntimeClasspath)"
printf '%s\n' "$dependencies"

if grep -Eiq 'com\.google\.firebase|com\.google\.android\.gms|com\.android\.billingclient' <<<"$dependencies"; then
    printf '%s\n' "Google dependency found in rustoreReleaseRuntimeClasspath." >&2
    exit 1
fi

printf '%s\n' "No Google dependencies found in rustoreReleaseRuntimeClasspath."
