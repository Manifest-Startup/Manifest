#!/usr/bin/env bash
# Build the iOS app on EAS (cloud) and submit it to TestFlight.
#
# Run by the owner (agents are not allowed to start production builds):
#   ! bash mobile/scripts/ship-testflight.sh
#
# Signing uses the App Store Connect API key already configured for asc-mcp
# (~/.config/asc-mcp/companies.json); nothing secret is printed or stored in
# the repo. Normal runs build and auto-submit non-interactively. If that fails
# (for example, no credentials yet), it falls back to ship-testflight.exp, which
# creates the certificate, profile and App Store Connect record interactively.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"

# EAS needs Node 22+.
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.nvm/nvm.sh" >/dev/null
  nvm use 24 >/dev/null 2>&1 || nvm use --lts >/dev/null
fi

cfg="$HOME/.config/asc-mcp/companies.json"
read_cfg() { python3 -c "import json,sys;print(json.load(open('$cfg'))['companies'][0]['$1'])"; }
export EXPO_ASC_API_KEY_PATH="$(read_cfg key_path)"
export EXPO_ASC_KEY_ID="$(read_cfg key_id)"
export EXPO_ASC_ISSUER_ID="$(read_cfg issuer_id)"
export EXPO_APPLE_TEAM_ID="${EXPO_APPLE_TEAM_ID:-RWUG6FUV62}"
export EXPO_APPLE_TEAM_TYPE="${EXPO_APPLE_TEAM_TYPE:-INDIVIDUAL}"
export EAS_BUILD_NO_EXPO_GO_WARNING=true

echo "▸ Checks"
npx tsc --noEmit
npx expo lint
npx jest --silent

echo "▸ Build (EAS cloud) and submit to TestFlight"
# Credentials and the App Store Connect app exist after the first run, so this
# is non-interactive. Expo's API sometimes fails transiently; retry once.
ship() { npx eas-cli@latest build --platform ios --profile production --non-interactive --auto-submit --wait; }
if ship || { echo "▸ Retrying once"; sleep 20; ship; }; then
  echo "Submitted. Apple processes the build in 5-15 minutes, then it appears in TestFlight."
  exit 0
fi
# First run on a new machine or after credentials were revoked: set them up interactively.
echo "▸ Non-interactive build failed; running interactive credential setup"
exec expect "$here/scripts/ship-testflight.exp"
