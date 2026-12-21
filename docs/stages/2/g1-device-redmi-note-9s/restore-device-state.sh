#!/bin/sh
set -eu

if [ "$#" -ne 6 ]; then
    printf 'Usage: %s <accelerometer_rotation> <user_rotation> <window_animation_scale> <transition_animation_scale> <animator_duration_scale|null> <ime-component>\n' "$0" >&2
    exit 2
fi

adb=${ADB:-adb}

"$adb" shell settings put system accelerometer_rotation "$1"
"$adb" shell settings put system user_rotation "$2"
"$adb" shell settings put global window_animation_scale "$3"
"$adb" shell settings put global transition_animation_scale "$4"
if [ "$5" = "null" ]; then
    "$adb" shell settings delete global animator_duration_scale
else
    "$adb" shell settings put global animator_duration_scale "$5"
fi
"$adb" shell ime set "$6"

for path in \
    /sdcard/g1-window.xml \
    /sdcard/g1-diagnostics.xml \
    /sdcard/g1-selftest.xml \
    /sdcard/g1-events.xml \
    /sdcard/g1-clean.xml \
    /sdcard/g1-20k.xml \
    /sdcard/g1-now.xml \
    /sdcard/g1-20k-current.xml \
    /sdcard/g1-50k.xml \
    /sdcard/g1-50k-final.xml \
    /sdcard/g1-verify-50k.xml \
    /sdcard/g1-50k-final.xml \
    /sdcard/g1-20k-final.xml \
    /sdcard/g1-rotation.xml
do
    "$adb" shell rm -f "$path"
done
