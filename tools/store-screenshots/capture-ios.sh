#!/usr/bin/env bash
# Captures the raw App Store screenshots on one iOS Simulator (macOS only).
#
#   capture-ios.sh <set: 6.9|6.3|duo-inner|duo-outer> <path to Sightroute.app> <out dir>
#
# The app must be a screenshot-mode build (EXPO_PUBLIC_SCREENSHOT_MODE=1, see
# store/screenshots.md). Each shot launches the app afresh with the scene's
# `sightroute://screenshot/<scene>` link as a launch argument and waits for the real screen to load. Options come from the environment:
#
#   SHOT_LANG         en (default) or es
#   HOME_POINT        lat,lon where the phone is (default: Civic Center, San Francisco)
#   DESTINATION       lat,lon of the route and navigation shots' public destination
#   DESTINATION_NAME  its name
#   SEARCH_QUERY      what the search shot types
#   DRIVE_PATH        space-separated lat,lon points of the Drive shot's simulated drive
#   DRIVE_SPEED       meters a second (default 11, about 25 mph)
#   SETTLE            seconds to wait for a screen (default 20)
#   ONLY              space-separated scenes to retake, such as "search" (default: all of them)
set -euo pipefail

set_name=${1:?set name (6.9, 6.3, duo-inner or duo-outer)}
app=${2:?path to the .app}
out=${3:?output dir}

SHOT_LANG=${SHOT_LANG:-en}
HOME_POINT=${HOME_POINT:-37.7765,-122.4172}
DESTINATION=${DESTINATION:-37.8029,-122.4484}
DESTINATION_NAME=${DESTINATION_NAME:-Palace of Fine Arts}
SEARCH_QUERY=${SEARCH_QUERY:-library}
# Van Ness Avenue (US 101), southbound lanes, toward the plate reader north of Market Street (it
# faces north, so it sees this traffic) about 1.1 km in. The points follow the street's own shape
# in OpenStreetMap: the speed limit is only found when the simulated car is on a road.
DRIVE_PATH=${DRIVE_PATH:-"37.78862,-122.42208 37.78763,-122.42191 37.785,-122.42135 37.78374,-122.4211 37.78281,-122.42092 37.78017,-122.42041 37.77824,-122.42 37.7773,-122.41979 37.77504,-122.41933 37.77317,-122.41878"}
DRIVE_SPEED=${DRIVE_SPEED:-11}
SETTLE=${SETTLE:-20}
ONLY=${ONLY:-}

here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out/$set_name"
log() { echo "[$set_name] $*"; }

urlencode() { node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$1"; }

# ---- Simulator --------------------------------------------------------------------------------
list="$(mktemp)"
xcrun simctl list devicetypes runtimes -j > "$list"
read -r device_type runtime device_name < <(npx tsx "$here/src/simulators.ts" "$list" "$set_name")
log "Simulator: $device_name ($runtime)"
udid=$(xcrun simctl create "Sightroute shots $set_name" "$device_type" "$runtime")
cleanup() {
  xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
  xcrun simctl delete "$udid" >/dev/null 2>&1 || true
}
trap cleanup EXIT

xcrun simctl boot "$udid"
xcrun simctl bootstatus "$udid" -b
# The app sets its own look per shot; the system follows so system sheets match.
xcrun simctl ui "$udid" appearance light
xcrun simctl status_bar "$udid" override --time "9:41" --dataNetwork wifi --wifiMode active \
  --wifiBars 3 --cellularMode active --cellularBars 4 --operatorName "" \
  --batteryState charged --batteryLevel 100

bundle_id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
xcrun simctl install "$udid" "$app"
# Before the first launch, so no permission prompt covers a shot.
xcrun simctl privacy "$udid" grant location-always "$bundle_id"
xcrun simctl location "$udid" set "$HOME_POINT"

# iPhone Duo has two displays, and simctl must be told which one. It starts folded.
display=()
case "$set_name" in
  duo-inner) display=(--display=primary-1) ;;
  duo-outer) display=(--display=primary) ;;
esac

# simctl has no command to unfold iPhone Duo; Apple's Device Hub has a button for it. Record its
# window and controls next to the screenshots.
unfold() {
  local dir="$out/displays" apps
  mkdir -p "$dir"
  apps="$(xcode-select -p)/Applications"
  ls "$apps" "$(dirname "$(xcode-select -p)")/Applications" 2>/dev/null || true
  open -a DeviceHub --args -CurrentDeviceUDID "$udid" || open -a "Device Hub" || true
  sleep 25
  screencapture -x "$dir/device-hub.png" || true
  osascript <<'APPLESCRIPT' > "$dir/device-hub.txt" 2>&1 || true
with timeout of 60 seconds
  tell application "System Events"
    set names to name of every process whose background only is false
    set out to (names as text) & linefeed
    repeat with p in (every process whose name contains "Hub" or name contains "Simulator")
      set out to out & "== " & (name of p) & linefeed
      repeat with m in menu bar items of menu bar 1 of p
        try
          set out to out & (name of m) & ": " & ((name of every menu item of menu 1 of m) as text) & linefeed
        end try
      end repeat
      repeat with w in windows of p
        repeat with e in (entire contents of w)
          try
            set out to out & (role of e) & " | " & (name of e) & " | " & (description of e) & " | " & (help of e) & linefeed
          end try
        end repeat
      end repeat
    end repeat
    return out
  end tell
end timeout
APPLESCRIPT
}

# ---- Shots ------------------------------------------------------------------------------------
# open_scene <scene> [extra query]: a fresh launch straight into the scene.
open_scene() {
  local scene=$1 extra=${2:-}
  xcrun simctl terminate "$udid" "$bundle_id" >/dev/null 2>&1 || true
  sleep 2
  # A launch argument, not `simctl openurl`: that makes iOS ask "Open in Sightroute?" first
  # (apps/mobile/src/screenshot/launchLink.ts reads it).
  xcrun simctl launch "$udid" "$bundle_id" \
    -screenshotLink "sightroute://screenshot/$scene?lang=$SHOT_LANG$extra"
}

# capture <file name>
capture() {
  xcrun simctl io "$udid" screenshot --type=png ${display[@]+"${display[@]}"} "$out/$set_name/$1"
  log "Captured $1 ($(sips -g pixelWidth -g pixelHeight "$out/$set_name/$1" | awk '/pixel/ {printf "%s ", $2}'))"
  check_blank "$1"
}

# A PNG this small is one flat color: the app is stuck. Record what it is doing, for the artifact.
BLANK_BYTES=120000
check_blank() {
  local file="$out/$set_name/$1" pid
  [ "$(stat -f %z "$file")" -lt "$BLANK_BYTES" ] || return 0
  echo "::warning::[$set_name] $1 is blank."
  pid=$(pgrep -f "$udid.*Sightroute.app/Sightroute" | head -n 1 || true)
  if [ -n "$pid" ]; then sample "$pid" 3 -file "$out/$set_name/${1%.png}-stuck.txt" >/dev/null 2>&1 || true; fi
}

# wanted <scene>: whether this run takes it.
wanted() { [ -z "$ONLY" ] || [[ " $ONLY " == *" $1 "* ]]; }

# shot <file name> <scene> [extra query] [wait]
shot() {
  wanted "$2" || return 0
  open_scene "$2" "${3:-}"
  sleep "${4:-$SETTLE}"
  capture "$1"
}

destination="&to=$(urlencode "$DESTINATION")&name=$(urlencode "$DESTINATION_NAME")"

# Warm up: the first launch reads the camera data and fills the tile cache. Not kept.
open_scene map
sleep 40
if [ "${#display[@]}" -gt 0 ]; then
  if [ "$set_name" = duo-inner ]; then unfold; fi
  # Both displays, to see which one the app is on.
  mkdir -p "$out/displays"
  for d in primary primary-1; do
    xcrun simctl io "$udid" screenshot --type=png --display="$d" "$out/displays/$set_name-$d.png" || true
  done
  capture warm-up.png
  if [ "$(stat -f %z "$out/$set_name/warm-up.png")" -lt "$BLANK_BYTES" ]; then
    echo "::error::[$set_name] The app is not on this display."
    exit 1
  fi
fi

shot 01-map.png map
shot 02-camera.png camera "" $((SETTLE + 5))
shot 03-search.png search "&q=$(urlencode "$SEARCH_QUERY")"
# Planning a Privacy route takes several relay requests.
shot 04-route.png route "$destination" $((SETTLE + 20))
shot 05-navigate.png navigate "$destination" $((SETTLE + 30))

# Drive: start at the first point of the path, then drive it. The speed limit sign needs a few
# seconds of driving and an answer from the relay (asked again 20 to 60 s later if there was none),
# and the camera alert shows from 500 m before the reader (about 60 s in). So the frames start late
# and spread out; 06-drive.png is the middle one. Check that it shows both, or use a spare.
if wanted drive; then
  read -r -a drive_points <<< "$DRIVE_PATH"
  xcrun simctl location "$udid" set "${drive_points[0]}"
  open_scene drive
  sleep 12
  xcrun simctl location "$udid" start --speed="$DRIVE_SPEED" --interval=1 "${drive_points[@]}"
  drive_started=$SECONDS
  # drive_frame <seconds into the drive> <file name>
  drive_frame() {
    local wait=$((drive_started + $1 - SECONDS))
    if [ "$wait" -gt 0 ]; then sleep "$wait"; fi
    capture "$2"
  }
  drive_frame 45 drive-a.png
  drive_frame 55 drive-b.png
  drive_frame 65 06-drive.png
  drive_frame 75 drive-c.png
  drive_frame 90 drive-d.png
  xcrun simctl location "$udid" clear
  xcrun simctl location "$udid" set "$HOME_POINT"
fi

shot 07-heatmap.png heatmap "" $((SETTLE + 10))
shot 08-privacy.png privacy "" 8

xcrun simctl status_bar "$udid" clear

# Identical shots mean the app never opened its scenes (a system prompt or a crash, say).
same=$(cd "$out/$set_name" && shasum -a 256 0*.png | sort | awk '{print $1}' | uniq -d | wc -l | tr -d ' ')
if [ "$same" -gt 0 ]; then
  echo "::error::[$set_name] Some shots are identical: the app did not open its scenes. Look at the raw screenshots."
  exit 1
fi
log "Done: $(find "$out/$set_name" -name '*.png' | wc -l | tr -d ' ') files in $out/$set_name"
