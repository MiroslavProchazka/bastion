#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"; then
  echo 'Bastion vyžaduje Node.js 22 nebo novější.'
  exit 1
fi
if curl --fail --silent --max-time 2 http://127.0.0.1:8786/api/state | grep -q '"network":"regtest"'; then
  echo 'Bastion už běží na http://127.0.0.1:8786/'
  exit 0
fi
echo 'Bastion bude dostupný na http://127.0.0.1:8786/'
echo 'Pro ukončení stiskni Ctrl+C. Data zůstanou uložená.'
exec node server.mjs
