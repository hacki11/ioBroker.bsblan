#!/bin/sh
set -eu

# Resolve paths relative to this script so target switching also works outside the repo root.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$SCRIPT_DIR/../../tools/bsblan-simulator/configure-target.js" "$@"
