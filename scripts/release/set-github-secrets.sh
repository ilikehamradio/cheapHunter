#!/usr/bin/env bash
# Uploads the release signing key to the repo's GitHub Actions secrets.
# Run once (and again only if you rotate the key — which breaks updates for installed apps).
#   bash scripts/release/set-github-secrets.sh [owner/repo]
set -euo pipefail
REPO="${1:-ilikehamradio/cheapHunter}"
DIR="${CHEAPHUNTER_KEY_DIR:-$HOME/.config/cheaphunter-release}"
[ -f "$DIR/cheaphunter-release.jks" ] && [ -f "$DIR/credentials.env" ] || { echo "Missing $DIR/cheaphunter-release.jks or credentials.env"; exit 1; }

base64 -w0 "$DIR/cheaphunter-release.jks" | gh secret set ANDROID_KEYSTORE_BASE64 -R "$REPO"
while IFS='=' read -r key value; do
  [ -n "$key" ] && printf '%s' "$value" | gh secret set "$key" -R "$REPO"
done < "$DIR/credentials.env"
gh secret list -R "$REPO"
