# Bastion • testovací aplikace pro Mac

Bastion vytváří a utrácí skutečné bitcoinové transakce výhradně v oddělené lokální síti regtest. Mince nemají hodnotu. Aplikace nepřijímá skutečné vklady, nepodporuje mainnet a nevyžaduje seed. Všechny role může ovládat člověk s přístupem k tomuto počítači. Použij jen přezdívky. Nikdy sem nedávej skutečné údaje o majetku.

## Mobilní verze
Pro párování, oddělené přístupy a mobilní režim použij [návod Bastion Mobile](docs/Mobil.md). Následující postup popisuje původní lokální edici, ve které přepínáš role na Macu.

## Spuštění
Na původním Macu mini je vše připravené. Otevři [Bastion](http://127.0.0.1:8786/). Pokud server po restartu neběží, ve složce `bastion-app` spusť `Bastion.command` nebo v ní proveď `npm start`. Počkej na hlášení Bastion · regtest a otevři stejnou adresu. Pro ukončení ručně spuštěné aplikace použij Ctrl+C. Pokud systém spuštění nedovolí, nepřeskakuj systémovou kontrolu.

Pro otevření z MacBook Airu nebo jiného zařízení v domácí síti spusť `Bastion LAN.command` (nebo `BASTION_LAN=1 npm start`). Aplikace pak poslouchá na portu 8786 na všech místních IPv4 adresách, například `http://192.168.0.4:8786/`, a přijímá jen hlavičky s adresou tohoto počítače. Desktop nemá přihlašování: kdokoli v domácí síti může sejfy ovládat. Zapínej ho jen v síti, které věříš, a po skončení ho ukonči. `Bastion.command` zůstává dostupný jen na tomto Macu.

Přiložený balíček pro Apple Silicon vyžaduje Node.js 22 nebo vyšší. Rozbal celou složku. Složky `core` a `bastion-app` musí zůstat vedle sebe. Balíček obsahuje produkční závislosti a lokální verzi Bitcoin Core pro arm64. Pro práci s čistým zdrojovým kódem spusť `npm ci --ignore-scripts` a nastav `BASTION_CORE` na absolutní cestu k ověřenému programu bitcoind 32.1. Pro testy použij `npm test`. Další příkazy v rámci aplikace se provádějí jen proti jejímu vlastnímu uzlu.

## První průchod
1. Zvol **Vytvořit sejf** a zkontroluj kontakt, zkušební vklad a kontrolu aktivity. Každý sejf má jeden výstup. Další vklad založ jako další sejf.
2. V části **Obnova** stáhni balíček a dopis. Otevři dopis a porovnej otisk. Balíček si zkus nahrát přes **Načíst a ověřit balíček**. Kdo má tento soubor, může aktivovat odpočet. Soubor neobsahuje klíče.
3. Přepni se na **Kontakt**. Soubor musíš mít načtený. Použij **Aktivovat z balíčku**. Druhou možností je na přehledu **Aktivovat**. Třetí je **Vynechat kontrolu** a potom **Nechat vypršet**. Před vypršením můžeš použít **Jsem tady**.
4. Od potvrzené aktivace posouvej čas po milnících 7, 30 a 365 dní. Zkouška času ovlivňuje všechny sejfy na témže uzlu. Skutečné hodiny Macu se nemění. Kontrola nepoužívá běžný kalendář ani odesílání zpráv.
5. Otevři **Vybrat**. U společného podpisu se platí vlastníkovi. U samostatného podpisu se platí podepisující roli. Jeden výběr utratí celý výstup. Chceš-li ověřit všechny tři cesty skutečným výběrem, vytvoř tři různé sejfy. Při zkoušce dlouhých lhůt můžeš u ostatních vybrat vypnutou kontrolu.
6. V **Důkaz** najdeš identifikátory a aktuální výstup. Export obsahuje transakce, pravidla a dostupné podpisové podklady PSBT. Návrh pro Testnet4 je pouze veřejný popis skriptů, není to adresa pro vklad ani síťová integrace.

## Co znamená obnova
Při ztrátě indexu vybíráš **Obnova** a načteš stejný balíček. Potřebuješ původní řetězec s neutraceným výstupem a odpovídající klíč kontaktu na stejném Macu. Aplikace ověří skutečný vklad a obsah aktivační transakce. Po rekonstrukci mají sejf a kontakt obecný název, historie před obnovou není dostupná a kontrola aktivity je vypnutá. Import klíče zvenčí není podporovaný. Dopis není dědická smlouva ani záloha privátního klíče. Klíče a smluvní dokumenty patří odděleně.

## Technický provoz
- Ve výchozím režimu aplikace poslouchá pouze na lokálním rozhraní počítače. Režim domácí sítě (`BASTION_LAN=1`) poslouchá na všech místních IPv4 adresách a přijímá jen hlavičky s adresou tohoto počítače. Výchozí port je 8786, pro Core je to o 20 000 více. Spuštění v odděleném testovacím adresáři je možné přes `BASTION_HOME` a s jinou dvojicí portů přes `BASTION_PORT`. Neměň síť uzlu.
- Data jsou ve složce `~/Library/Application Support/Bastion Regtest` mimo zdrojové soubory. Obsahuje lokální řetězec, čas, index transakcí, zásobu testovacích výstupů a testovací podepisovací klíče. **Složku nikdy nezveřejňuj ani neposílej.** Klíče jsou soubory omezené právy uživatele, nejsou chráněny hardwarovou peněženkou. Server neověřuje identitu lokálního uživatele. Nepoužívej na sdíleném nechráněném stroji.
- Zásoba stačí na 100 sejfů po 10 000 až 100 000 000 sat. První spuštění těží počáteční bloky. Poplatek každé transakce je 500 sat. První poplatek hradí testovací zdroj, ostatní dva odečítá sejf. Nejde o odhad tržního poplatku.
- Při konfliktu dvou karet se druhá změna odmítne. Při výpadku zkontroluj po restartu **Aktivita** a **Důkaz**. Uzel může dokončit již připravenou operaci se stejným identifikátorem. Nezakládej stejný vklad naslepo.
- Původní online PoC je nezávislý a nevidí lokální data. Aplikace nemá vzdálenou správu, skutečné doručování zpráv, nepřetržité měření neaktivity, fyzicky oddělené podepisující osoby, veřejné síťové peněženky ani bezpečnostní audit. Společný podpis není důkaz souhlasu dvou lidí.
- Ověřená implementace, výzkum a hranice přenosu do produkce jsou v [zadání](docs/Zadani.md) a [protokolu](docs/Overeni.md). Audit a provedené opravy z 22. 12. 2026 jsou v [Audit.md](docs/Audit.md).

## Původ
Vychází z [Bastionu](https://bastion-flax.vercel.app/), odkud pocházejí značka, ikona a dvě ukázkové fotografie. Vzhled vychází také z [Linky](https://linky.fit/). Samostatná lokální testovací implementace. Před veřejnou distribucí ověř oprávnění k původním grafickým podkladům. Písma a ikony mají přiložené licence. [Bitcoin Core](https://bitcoincore.org/en/download/) a [scure-btc-signer](https://github.com/paulmillr/scure-btc-signer) zajišťují validační a podpisové funkce.
