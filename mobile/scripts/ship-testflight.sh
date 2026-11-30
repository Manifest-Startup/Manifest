#!/usr/bin/env bash
# Build the iOS app on EAS (cloud) and submit it to TestFlight.
#
# Run by the owner (agents are not allowed to start production builds):
#   ! bash mobile/scripts/ship-testflight.sh
#
# Signing uses the App Store Connect API key already configured for asc-mcp
# (~/.config/asc-mcp/companies.json); nothing secret is printed or stored in
# the repo. The first run creates the distribution certificate, the provisioning
# profile and, through your cached Apple session, the App Store Connect record
# "Manifest Startup". Later runs only build and submit.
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
exec expect "$here/scripts/ship-testflight.exp"
