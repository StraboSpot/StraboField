#!/bin/sh
# Two signed-in simulators, on the same account, take turns changing one project and syncing it. Stops at the first
# failure.
# Usage: .maestro/two-devices/run.sh <phone A UDID> <phone B UDID>
set -e
cd "$(dirname "$0")"
if [ $# -ne 2 ]; then sed -n '4p' "$0"; exit 1; fi
name="E2E-$(date -u +%m%d%H%M)-2d"
maestro --device "$1" test -e NAME="$name" 1-a-send-project.yaml
maestro --device "$2" test -e NAME="$name" 2-b-change-spot-01.yaml
maestro --device "$1" test 3-a-change-spot-02.yaml
maestro --device "$2" test 4-b-get-change.yaml
echo "Both phones have both changes to $name."
maestro --device "$1" test 5-a-add-datasets.yaml
maestro --device "$2" test 6-b-rename-third.yaml
maestro --device "$1" test 7-a-delete-datasets.yaml
maestro --device "$2" test 8-b-get-delete.yaml
echo "Both phones deleted the dataset phone B left alone, and kept the one it renamed."
