#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
TLS="$HOME/Library/Application Support/Bastion TLS"
if [[ ! -f "$TLS/hostname" || ! -f "$TLS/chain.pem" || ! -f "$TLS/key.pem" ]]; then
 echo 'Nejdřív je nutné připravit doménu s certifikátem pro VPN. Pro místní náhled použij Bastion Mobile.command.'
 exit 1
fi
if curl --fail --silent --max-time 2 http://127.0.0.1:8797/api/state -H 'X-Bastion: regtest' | grep -q '"paired"'; then
  echo 'Párování mobilní aplikace už běží na http://127.0.0.1:8797/'
  exit 0
fi
ip="$(/Applications/Tailscale.app/Contents/MacOS/Tailscale ip -4)"
[[ -n "$ip" ]] || exit 1
export MOBILE_PORT=8796
export MOBILE_ORIGIN="https://$(cat "$TLS/hostname"):$MOBILE_PORT"
export MOBILE_BIND="$ip"
exec node mobile.mjs
