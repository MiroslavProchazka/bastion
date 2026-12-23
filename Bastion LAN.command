#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"; then
  echo 'Bastion vyžaduje Node.js 22 nebo novější.'
  exit 1
fi
ip=""
for iface in en0 en1; do
  ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
  [[ -n "$ip" ]] && break
done
if [[ -z "$ip" ]]; then
  echo 'Nepodařilo se zjistit adresu domácí sítě.'
  exit 1
fi
if curl --fail --silent --max-time 2 "http://$ip:8786/api/state" | grep -q '"network":"regtest"'; then
  echo "Bastion už běží v domácí síti na http://$ip:8786/"
  exit 0
fi
if curl --fail --silent --max-time 2 http://127.0.0.1:8786/api/state >/dev/null 2>&1; then
  echo 'Bastion už běží jen lokálně na tomto Macu. Ukonči ho (Ctrl+C) a spusť tento příkaz znovu.'
  exit 1
fi
echo "Bastion bude dostupný v domácí síti na http://$ip:8786/"
echo 'Pozor: aplikace nemá přihlašování, takže ji může ovládat kdokoli v této síti.'
echo 'Pro ukončení stiskni Ctrl+C. Data zůstanou uložená.'
export BASTION_LAN=1
exec node server.mjs
