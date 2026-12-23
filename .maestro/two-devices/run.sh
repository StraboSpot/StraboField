#!/bin/sh
# Two signed-in simulators, on the same account, take turns changing one project and syncing it. Stops at the first
# failure. Turn auto sync off on both first: one in the middle of a step can fail it.
# Usage: .maestro/two-devices/run.sh <phone A UDID> <phone B UDID>
set -e
cd "$(dirname "$0")"
if [ $# -ne 2 ]; then sed -n '4p' "$0"; exit 1; fi
name="E2E-$(date -u +%m%d%H%M)-2d"
phone_a="$1"
phone_b="$2"

# Runs flow $2 on phone $1, then brings the app back to the front on both: a simulator's home screen can crash as Maestro
# disconnects, which leaves the app in the background.
step() {
  maestro --device "$1" test -e NAME="$name" "$2"
  sleep 4
  xcrun simctl launch "$phone_a" org.StraboSpot2
  xcrun simctl launch "$phone_b" org.StraboSpot2
  sleep 3
}

step "$1" 1-a-send-project.yaml
step "$2" 2-b-change-spot-01.yaml
step "$1" 3-a-change-spot-02.yaml
step "$2" 4-b-get-change.yaml
echo "Both phones have both changes to $name."
step "$1" 5-a-add-datasets.yaml
step "$2" 6-b-rename-third.yaml
step "$1" 7-a-delete-datasets.yaml
step "$2" 8-b-get-delete.yaml
echo "Both phones deleted the dataset phone B left alone, and kept the one it renamed."
