const KIT_FIELDS = [
  'format',
  'network',
  'id',
  'fundingId',
  'activationId',
  'activationHex',
  'policy',
  'fingerprint',
]

const HEX64 = /^[0-9a-f]{64}$/
const HEX = /^[0-9a-f]+$/
const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const STAGES = {
  locked: {
    label: 'Uzamčeno',
    detail: 'Aktivace není potvrzená. Sejf čeká na odeslání předem podepsané aktivace.',
  },
  active: {
    label: 'Aktivní',
    detail: 'Aktivace je potvrzená. Lhůty pro výběr běží od potvrzení aktivace.',
  },
  spent: {
    label: 'Vybráno',
    detail: 'Výběr už proběhl. Zkontroluj částku a poplatky v historii sejfu.',
  },
}

function fail(message) {
  throw new Error(message)
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch])
}

function intOrZero(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.trunc(number) : 0
}

function formatSats(value) {
  const number = intOrZero(value)
  const sign = number < 0 ? '-' : ''
  const digits = String(Math.abs(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return sign + digits
}

export function parseKit(text) {
  if (typeof text !== 'string') fail('Balíček musí být text.')

  let data
  try {
    data = JSON.parse(text)
  } catch {
    fail('Balíček není platný JSON.')
  }

  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    fail('Balíček musí být objekt.')
  }

  const keys = Object.keys(data)
  if (keys.some((key) => !KIT_FIELDS.includes(key))) {
    fail('Balíček obsahuje nepovolené pole.')
  }
  if (keys.length !== KIT_FIELDS.length) {
    fail('Balíček nemá všechna povinná pole.')
  }
  for (const key of KIT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) {
      fail('Balíček nemá všechna povinná pole.')
    }
    if (typeof data[key] !== 'string') {
      fail('Balíček má neplatné pole ' + key + '.')
    }
  }

  if (data.format !== 'bastion-v1') fail('Nesprávný formát balíčku.')
  if (data.network !== 'regtest') fail('Balíček není pro síť regtest.')
  if (!/^[a-f0-9]{32}$/.test(data.id)) fail('Neplatné ID sejfu.')
  if (!HEX64.test(data.fundingId)) fail('Neplatné TXID vkladu.')
  if (!HEX64.test(data.activationId)) fail('Neplatné TXID aktivace.')
  if (!HEX64.test(data.fingerprint)) fail('Neplatný otisk balíčku.')

  const policy = data.policy
  if (policy.length < 100 || policy.length > 16000 || policy.length % 2 !== 0 || !HEX.test(policy)) {
    fail('Neplatná politika balíčku.')
  }

  const activationHex = data.activationHex
  if (
    activationHex.length < 100 ||
    activationHex.length > 5000 ||
    activationHex.length % 2 !== 0 ||
    !HEX.test(activationHex)
  ) {
    fail('Neplatná aktivační transakce.')
  }

  return {
    format: data.format,
    network: data.network,
    id: data.id,
    fundingId: data.fundingId,
    activationId: data.activationId,
    activationHex: data.activationHex,
    policy: data.policy,
    fingerprint: data.fingerprint,
  }
}

export function letter(v) {
  const data = v && typeof v === 'object' ? v : {}
  const id = escapeHtml(data.id)
  const name = escapeHtml(data.name || 'Sejf')
  const person = escapeHtml(data.person || 'příjemce')
  const fundingId = escapeHtml(data.fundingId)
  const activationId = escapeHtml(data.activationId)
  const fingerprint = escapeHtml(data.fingerprint)
  const sats = intOrZero(data.sats)
  const fee = intOrZero(data.fee)
  const totalFee = fee * 2
  const net = sats - totalFee
  const netShown = net > 0 ? net : 0
  const verified = data.verified === true
  const stage = Object.prototype.hasOwnProperty.call(STAGES, data.stage) ? data.stage : 'locked'
  const stageInfo = STAGES[stage]
  const netNote = net <= 0 ? '<p class="note">Vklad nestačí na oba poplatky, výběr nebude možný.</p>' : ''

  return `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bastion | Dopis pro příjemce (regtest)</title>
<style>
  :root {
    --bg: #0A0B0D;
    --panel: #14161A;
    --panel-2: #1A1D22;
    --text: #F2F0EA;
    --muted: #A9A79F;
    --soft: #C9C6BD;
    --accent: #F7B955;
    --contact: #8FB8FF;
    --shared: #B9A7FF;
    --success: #5BE3A3;
    --line: rgba(242, 240, 234, 0.09);
  }
  * { box-sizing: border-box; }
  html { background: var(--bg); }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: "Inter Tight", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 16px;
    line-height: 1.55;
    font-variant-numeric: tabular-nums;
  }
  .sheet { max-width: 900px; margin: 0 auto; padding: 36px 24px 48px; }
  .topbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
  .brand { display: flex; align-items: center; gap: 12px; font-weight: 700; letter-spacing: 0.02em; font-size: 18px; }
  .mark {
    width: 36px; height: 36px; border-radius: 12px; display: inline-block;
    background: linear-gradient(145deg, #F7B955 0%, #9A6418 100%);
    box-shadow: inset 0 0 0 3px rgba(10, 11, 13, 0.28);
  }
  .pill {
    display: inline-flex; align-items: center; gap: 8px; border-radius: 999px;
    padding: 8px 14px; font-size: 12px; font-weight: 700; letter-spacing: 0.1em;
    text-transform: uppercase; background: rgba(247, 185, 85, 0.14);
    color: var(--accent); border: 1px solid rgba(247, 185, 85, 0.42); white-space: nowrap;
  }
  .warn {
    display: flex; gap: 14px; align-items: flex-start; background: rgba(247, 185, 85, 0.1);
    border: 1px solid rgba(247, 185, 85, 0.45); border-radius: 20px; padding: 16px 18px; margin: 0 0 20px;
  }
  .warn-icon {
    flex: 0 0 auto; width: 28px; height: 28px; border-radius: 999px; background: var(--accent);
    color: #1A1D22; display: flex; align-items: center; justify-content: center; font-weight: 800;
  }
  .warn strong { display: block; color: var(--accent); margin-bottom: 2px; }
  .warn p { margin: 0; color: var(--soft); font-size: 14.5px; }
  .hero {
    background: linear-gradient(180deg, var(--panel-2) 0%, var(--panel) 100%);
    border: 1px solid var(--line); border-radius: 28px; padding: 36px; margin-bottom: 18px;
  }
  .eyebrow {
    margin: 0 0 8px; font-size: 12px; letter-spacing: 0.16em; text-transform: uppercase;
    color: var(--contact); font-weight: 700;
  }
  h1 { margin: 0; font-size: clamp(34px, 7vw, 56px); line-height: 1.05; letter-spacing: -0.02em; }
  h1 em {
    font-family: "Instrument Serif", "Iowan Old Style", Georgia, serif;
    font-style: italic; font-weight: 400; color: var(--accent);
  }
  .lead { margin: 16px 0 0; color: var(--soft); font-size: 17px; max-width: 64ch; }
  .statusgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 22px; }
  .status { background: var(--panel-2); border: 1px solid var(--line); border-radius: 20px; padding: 16px 18px; }
  .status .k {
    font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted);
    font-weight: 700; margin-bottom: 4px;
  }
  .status .v { font-size: 20px; font-weight: 700; line-height: 1.2; }
  .status .d { margin-top: 6px; font-size: 13.5px; color: var(--soft); }
  .status .v.ok { color: var(--success); }
  .status .v.wait { color: var(--accent); }
  .status .v.contact { color: var(--contact); }
  .card {
    background: var(--panel); border: 1px solid var(--line); border-radius: 24px;
    padding: 26px 28px; margin-bottom: 18px;
  }
  h2 { margin: 0 0 4px; font-size: 24px; line-height: 1.2; letter-spacing: -0.01em; }
  .sub { margin: 0 0 18px; color: var(--muted); font-size: 14px; }
  .money { border: 1px solid var(--line); border-radius: 18px; overflow: hidden; }
  .row {
    display: flex; justify-content: space-between; align-items: baseline; gap: 16px;
    padding: 12px 16px; background: var(--panel-2); border-bottom: 1px solid var(--line);
  }
  .row:last-child { border-bottom: 0; }
  .row strong { font-weight: 600; }
  .row .amount { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .row.total { background: rgba(91, 227, 163, 0.08); }
  .row.total strong { color: var(--text); }
  .row.total .amount { color: var(--success); font-size: 20px; font-weight: 700; }
  .ids { display: grid; gap: 12px; }
  .idbox { background: var(--panel-2); border: 1px solid var(--line); border-radius: 16px; padding: 12px 14px; }
  .idbox .label {
    font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted);
    font-weight: 700; margin-bottom: 4px;
  }
  .mono {
    font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px; line-height: 1.5; word-break: break-all; color: var(--text);
  }
  .idbox .mono { color: var(--contact); }
  .idbox .mono.accent { color: var(--accent); }
  .milestones { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .milestone { background: var(--panel-2); border: 1px solid var(--line); border-radius: 20px; padding: 18px; }
  .milestone .days { font-size: 28px; line-height: 1.1; font-weight: 700; letter-spacing: -0.02em; }
  .milestone.shared { border-color: rgba(185, 167, 255, 0.4); }
  .milestone.shared .days { color: var(--shared); }
  .milestone.owner { border-color: rgba(247, 185, 85, 0.35); }
  .milestone.owner .days { color: var(--accent); }
  .milestone.contact { border-color: rgba(143, 184, 255, 0.4); }
  .milestone.contact .days { color: var(--contact); }
  .milestone h3 { margin: 4px 0 6px; font-size: 15px; }
  .milestone p { margin: 0; font-size: 14px; color: var(--soft); }
  ol.steps { list-style: none; counter-reset: step; margin: 0; padding: 0; display: grid; gap: 14px; }
  ol.steps > li {
    counter-increment: step; position: relative; padding: 16px 16px 16px 58px;
    background: var(--panel-2); border: 1px solid var(--line); border-radius: 20px;
  }
  ol.steps > li::before {
    content: counter(step); position: absolute; left: 16px; top: 16px;
    width: 28px; height: 28px; border-radius: 999px; background: var(--accent);
    color: #14161A; font-weight: 800; font-size: 14px;
    display: flex; align-items: center; justify-content: center;
  }
  ol.steps h3 { margin: 0 0 4px; font-size: 16px; }
  ol.steps p { margin: 0 0 8px; color: var(--soft); font-size: 14.5px; }
  ol.steps p:last-child { margin-bottom: 0; }
  pre {
    margin: 8px 0; padding: 12px 14px; background: var(--bg);
    border: 1px solid var(--line); border-radius: 14px; overflow-x: auto;
  }
  pre code {
    font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px; line-height: 1.5; color: var(--accent); white-space: pre-wrap; word-break: break-all;
  }
  .note { margin: 12px 0 0; padding: 12px 14px; background: rgba(143, 184, 255, 0.08); border: 1px solid rgba(143, 184, 255, 0.25); border-radius: 14px; color: var(--soft); font-size: 13.5px; }
  ul.plain { margin: 8px 0 0; padding-left: 20px; color: var(--soft); }
  ul.plain li { margin-bottom: 8px; }
  ul.plain li:last-child { margin-bottom: 0; }
  .footer { margin-top: 10px; color: #8C8A83; font-size: 12.5px; text-align: center; }
  @media (max-width: 620px) {
    .sheet { padding: 20px 14px 32px; }
    .hero { padding: 24px 20px; border-radius: 24px; }
    .card { padding: 20px 18px; border-radius: 22px; }
    .statusgrid, .milestones { grid-template-columns: 1fr; }
    .topbar { align-items: flex-start; }
    h1 { font-size: 36px; }
    ol.steps > li { padding: 14px 14px 14px 52px; }
    ol.steps > li::before { left: 14px; top: 14px; }
  }
  @page { size: A4; margin: 14mm; }
  @media print {
    html, body { background: #FFFFFF !important; color: #0A0B0D !important; }
    body { font-size: 10.5pt; line-height: 1.45; }
    .sheet { max-width: none; padding: 0; }
    .hero, .card, .status, .idbox, .milestone, ol.steps > li, .money, .row, pre {
      background: #FFFFFF !important; color: #0A0B0D !important;
      border-color: #C8C2B4 !important; box-shadow: none !important;
    }
    .lead, .sub, .status .k, .idbox .label, .milestone p, ol.steps p, ul.plain, .note, .row strong, .row.total strong {
      color: #33312D !important;
    }
    .warn { background: #FFFFFF !important; border: 2px solid #0A0B0D !important; color: #0A0B0D !important; break-inside: avoid; }
    .warn strong { color: #0A0B0D !important; }
    .warn p { color: #33312D !important; }
    .warn-icon { background: #0A0B0D !important; color: #FFFFFF !important; }
    .pill { background: #FFFFFF !important; color: #0A0B0D !important; border: 2px solid #0A0B0D !important; }
    .mono, .idbox .mono, .idbox .mono.accent, pre code { color: #0A0B0D !important; }
    .row.total { background: #F4F1EA !important; }
    .row.total .amount { color: #0A0B0D !important; }
    .milestone .days, .milestone.shared .days, .milestone.owner .days, .milestone.contact .days { color: #0A0B0D !important; }
    h1 em { color: #0A0B0D !important; }
    .status .v.ok, .status .v.wait, .status .v.contact { color: #0A0B0D !important; }
    .card, .hero, .milestone, ol.steps > li, .idbox, .warn { break-inside: avoid; }
    .footer { color: #33312D !important; }
  }
</style>
</head>
<body>
<main class="sheet">
  <header class="topbar">
    <div class="brand"><span class="mark" aria-hidden="true"></span><span>Bastion</span></div>
    <span class="pill">Regtest • testovací síť</span>
  </header>

  <div class="warn" role="note">
    <div class="warn-icon" aria-hidden="true">!</div>
    <div>
      <strong>Regtest: jen zkušební síť</strong>
      <p>Tohle je testovací edice na síti regtest. Mince mají nulovou hodnotu a nejde o skutečné peníze. Nikdy nepoužívej hlavní síť a nikomu neposílej skutečné peníze. Tento dopis tiskni a ulož odděleně od balíčku.</p>
    </div>
  </div>

  <section class="hero">
    <p class="eyebrow">Dopis pro příjemce</p>
    <h1>Obnova sejfu <em>${person}</em></h1>
    <p class="lead">Ahoj, ${person}. Tohle je dopis k testovacímu sejfu <strong>${name}</strong> na síti regtest. Najdeš v něm částky, poplatky, přesné identifikátory a bezpečné kroky pro aktivaci a výběr. Dopis sám nestačí, k obnově potřebuješ soubor balíčku.</p>
    <div class="statusgrid" data-stage="${stage}" data-verified="${verified ? 'true' : 'false'}">
      <div class="status">
        <div class="k">Stav sejfu</div>
        <div class="v">${stageInfo.label}</div>
        <div class="d">${stageInfo.detail}</div>
      </div>
      <div class="status">
        <div class="k">Záloha</div>
        <div class="v ${verified ? 'ok' : 'wait'}">${verified ? 'Ověřená' : 'Neověřená'}</div>
        <div class="d">${verified ? 'Balíček odpovídá otisku.' : 'Balíček znovu načti v aplikaci a porovnej otisk.'}</div>
      </div>
      <div class="status">
        <div class="k">Síť</div>
        <div class="v contact">Regtest</div>
        <div class="d">Zkušební síť, mince mají nulovou hodnotu.</div>
      </div>
    </div>
  </section>

  <section class="card">
    <h2>Částky a poplatky</h2>
    <p class="sub">Vklad je uložený ve výstupu vkladu. Oba poplatky se odečtou z částky před výběrem.</p>
    <div class="money">
      <div class="row" data-sats="${sats}"><strong>Vklad</strong><span class="amount">${formatSats(sats)} sat</span></div>
      <div class="row" data-fee="${fee}"><strong>Poplatek za aktivaci</strong><span class="amount">${formatSats(fee)} sat</span></div>
      <div class="row"><strong>Poplatek za výběr</strong><span class="amount">${formatSats(fee)} sat</span></div>
      <div class="row" data-total-fee="${totalFee}"><strong>Poplatky celkem</strong><span class="amount">${formatSats(totalFee)} sat</span></div>
      <div class="row total" data-net="${net}"><strong>Čistá částka po obou poplatcích</strong><strong class="amount">${formatSats(netShown)} sat</strong></div>
    </div>
    ${netNote}
  </section>

  <section class="card">
    <h2>Přesné identifikátory</h2>
    <p class="sub">Porovnávej znak po znaku. ID sejfu, TXID vkladu, TXID aktivace i otisk musí sedět s aplikací a s tvým uzlem.</p>
    <div class="ids">
      <div class="idbox"><div class="label">ID sejfu</div><div class="mono">${id}</div></div>
      <div class="idbox"><div class="label">TXID vkladu (funding)</div><div class="mono">${fundingId}</div></div>
      <div class="idbox"><div class="label">TXID aktivace</div><div class="mono accent">${activationId}</div></div>
      <div class="idbox"><div class="label">Otisk balíčku (fingerprint)</div><div class="mono">${fingerprint}</div></div>
    </div>
    <p class="note">Tento dopis záměrně neobsahuje hex aktivace ani podepisovací data. Ty jsou jen v souboru balíčku.</p>
  </section>

  <section class="card">
    <h2>Kdy může kdo vybrat</h2>
    <p class="sub">Lhůty začínají až potvrzenou aktivací, ne samotným vkladem. Dřívější cesty zůstávají platné i později.</p>
    <div class="milestones">
      <article class="milestone shared">
        <div class="days">7 dní</div>
        <h3>Společný podpis</h3>
        <p>Vlastník a kontakt podepíší společně. Sám v tuto chvíli vybrat nemůžeš.</p>
      </article>
      <article class="milestone owner">
        <div class="days">30 dní</div>
        <h3>Vlastník sám</h3>
        <p>Vlastník může vybrat bez tebe. Ty jako kontakt sám ještě ne.</p>
      </article>
      <article class="milestone contact">
        <div class="days">365 dní</div>
        <h3>Kontakt sám</h3>
        <p>Ty jako kontakt můžeš vybrat sám. Dřívější cesty zůstávají v platnosti.</p>
      </article>
    </div>
    <p class="note">Relativní zámek používá jednotky 1182, 5063 a 61594 (BIP 68) a čas podle mediánu posledních 11 bloků (MTP). Žádná výplata se nespustí automaticky.</p>
  </section>

  <section class="card">
    <h2>Jak bezpečně postupovat</h2>
    <p class="sub">Konkrétní kroky pro obnovu. Nic neodesílej, dokud si nejsi jistý sítí a identifikátory.</p>
    <ol class="steps">
      <li>
        <h3>Ověř, co máš v ruce</h3>
        <p>Toto je dopis k sejfu <strong>${name}</strong> pro <strong>${person}</strong>. Síť musí být regtest. Porovnej otisk <span class="mono">${fingerprint}</span>, ID sejfu <span class="mono">${id}</span>, TXID vkladu <span class="mono">${fundingId}</span> a TXID aktivace <span class="mono">${activationId}</span> se souborem balíčku, který jsi dostal. Balíček neposílej třetím stranám a nikdy do něj nevkládej seed ani privátní klíč.</p>
      </li>
      <li>
        <h3>Načti balíček v aplikaci</h3>
        <p>V Bastionu otevři sekci Obnova a načti stažený soubor balíčku. Aplikace musí zobrazit stejný otisk a stejná TXID jako tento dopis. Nic neodesílá bez tvého výslovného potvrzení. Podvržený nebo neznámý soubor nepoužívej.</p>
      </li>
      <li>
        <h3>Ověř vklad na svém regtest uzlu</h3>
        <p>Na počítači s Bitcoin Core 32.1 v režimu regtest zkontroluj síť a vklad. Uzel nesmí být připojený k veřejné síti. Použij stejný datový adresář a RPC port jako aplikace. V uvedených příkladech je bitcoin-cli už nastavený pro tento uzel. Výchozí profil spuštěné aplikace na Macu potřebuje přepínače <code>-datadir="$HOME/Library/Application Support/Bastion Regtest/core" -rpcport=28786</code>.</p>
        <pre><code>bitcoin-cli -regtest getblockchaininfo
bitcoin-cli -regtest getrawtransaction &lt;TXID_VKLADU&gt; true</code></pre>
        <p>V odpovědi musí být řetězec regtest. Výstup vkladu musí mít hodnotu ${formatSats(sats)} sat a TXID musí být přesně <span class="mono">${fundingId}</span>. Aktivace se na uzlu objeví až po odeslání.</p>
      </li>
      <li>
        <h3>Aktivuj sejf</h3>
        <p>Aktivace je předem podepsaná transakce. Držitel balíčku ji může odeslat i bez dalšího spolupodpisu služby. Můžeš ji odeslat dvěma způsoby:</p>
        <p>V aplikaci Bastion v sekci Obnova potvrď aktivaci. Před potvrzením zkontroluj síť regtest, TXID aktivace <span class="mono">${activationId}</span> a poplatek ${formatSats(fee)} sat.</p>
        <p>Nebo z lokálního regtest uzlu příkazem s hexem aktivace z balíčku:</p>
        <pre><code>bitcoin-cli -regtest sendrawtransaction &lt;HEX_AKTIVACE_Z_BALÍČKU&gt;</code></pre>
        <p>Úhlové závorky označují zástupný údaj. Nahraď je celým hexem aktivace ze souboru balíčku, ne z tohoto dopisu. Hex aktivace se v dopise záměrně nenachází. Výsledné TXID musí přesně odpovídat <span class="mono">${activationId}</span>. Pokud uzel vrátí, že transakce už je v řetězci, ověř její TXID a nic dalšího neposílej.</p>
        <p><strong>Aktivace je nevratná: potvrzenou aktivaci nelze zastavit.</strong> Před odesláním si zkontroluj, že jsi na regtestu a že rozumíš následkům.</p>
      </li>
      <li>
        <h3>Po potvrzení aktivace hlídej lhůty</h3>
        <p>Lhůty začínají až potvrzením aktivace, ne vkladem. V aplikaci sleduj, která cesta je odemčená. Žádná automatická výplata neexistuje, výběr musí někdo vědomě připravit, podepsat a odeslat. Společný podpis znamená dva různé podpisy, vlastníka i kontaktu.</p>
      </li>
      <li>
        <h3>Při výběru zkontroluj částku a cíl</h3>
        <p>Výběr připrav v aplikaci podle otevřené cesty. Cíl musí být testovací peněženka na regtestu, nikdy ne libovolná adresa. Před odesláním zkontroluj poplatek ${formatSats(fee)} sat a čistou částku ${formatSats(netShown)} sat. Po potvrzení zkontroluj TXID výběru a částku v historii sejfu.</p>
      </li>
    </ol>
  </section>

  <section class="card">
    <h2>Omezení a co si hlídej</h2>
    <ul class="plain">
      <li>Regtest je jen zkušební síť. Mince mají nulovou hodnotu, nejde o produkční peníze a tento dopis není právní rada.</li>
      <li>Dopis sám nestačí k výběru. Potřebuješ soubor balíčku a soukromé klíče, které v dopise nejsou.</li>
      <li>Záloha veřejného plánu neobnoví chybějící soukromé klíče. Samotný seed politiku sejfu nepopisuje.</li>
      <li>Potvrzenou aktivaci nelze zastavit. Aplikace ani služba neposílají platby automaticky, neexistuje automatická výplata ani vnější doručovatel.</li>
      <li>Sejf nechrání před spoluprací vlastníka se službou. Otisk není důkaz původu, srovnej ho se známým sejfem a ověř proti uzlu.</li>
      <li>Dopis neobsahuje hex aktivace, seed, privátní klíče ani podepisovací data. Nikdy je sem nedopisuj a balíček nesdílej s třetími stranami.</li>
      <li>Časování závisí na těžbě bloků a mediánu času. Odhad v rozhraní není záruka, rozhoduje Bitcoin Core.</li>
    </ul>
  </section>

  <footer class="footer">Bastion • lokální testovací edice • REGTEST • dopis pro ${person}, sejf ${name}</footer>
</main>
</body>
</html>`
}

export function checklist(v) {
  const data = v && typeof v === 'object' ? v : {}
  const sats = Number.isInteger(data.sats) && data.sats > 0 ? data.sats : 0
  const fundingOk = typeof data.fundingId === 'string' && HEX64.test(data.fundingId)
  const activationOk = typeof data.activationId === 'string' && HEX64.test(data.activationId)
  const fingerprintOk = typeof data.fingerprint === 'string' && HEX64.test(data.fingerprint)
  const fingerprint = fingerprintOk ? data.fingerprint : 'neuvedený otisk'
  const verified = data.verified === true
  const stage = data.stage === 'active' || data.stage === 'spent' ? data.stage : 'locked'
  const vaultReady = fundingOk && activationOk && sats > 0

  const first = {
    title: 'Vklad a aktivace jsou připravené',
    detail: vaultReady
      ? `Vklad ${formatSats(sats)} sat má TXID ${data.fundingId} a předem podepsaná aktivace TXID ${data.activationId}. Ověř je na svém regtest uzlu.`
      : 'Balíček nemá platné TXID vkladu, aktivace nebo kladnou částku. Zkontroluj soubor a stav sejfu.',
    done: vaultReady,
  }

  const second = {
    title: 'Záloha je ověřená',
    detail: verified
      ? `Balíček odpovídá otisku ${fingerprint}. Ulož je odděleně mimo prohlížeč.`
      : `Načti stažený balíček v aplikaci a potvrď shodu s otiskem ${fingerprint}.`,
    done: verified,
  }

  let third
  if (stage === 'active') {
    third = {
      title: 'Aktivace je potvrzená',
      detail:
        'Lhůty pro výběr běží od potvrzení aktivace: 7 dní společný podpis, 30 dní vlastník, 365 dní kontakt.',
      done: true,
    }
  } else if (stage === 'spent') {
    third = {
      title: 'Výběr je potvrzený',
      detail: 'Sejf je vybraný. Zkontroluj částku a poplatky v historii sejfu.',
      done: true,
    }
  } else {
    third = {
      title: 'Aktivace čeká na odeslání',
      detail: 'Aktivace není potvrzená. Po odeslání předem podepsané aktivace začnou lhůty 7, 30 a 365 dní.',
      done: false,
    }
  }

  return [first, second, third]
}
