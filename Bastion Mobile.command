#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"; then
  echo 'Bastion Mobile vyžaduje Node.js 22 nebo novější.'
  exit 1
fi
if curl --fail --silent --max-time 2 http://127.0.0.1:8795/api/state -H 'X-Bastion: regtest' | grep -q '"paired"'; then
  echo 'Místní náhled už běží. Párování najdeš na http://127.0.0.1:8795/'
  exit 0
fi
echo 'Náhled na Macu bude na http://localhost:8794/'
exec node mobile.mjs
