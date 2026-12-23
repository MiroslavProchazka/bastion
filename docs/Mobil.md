# Bastion Mobile
22. prosince 2026 · testovací verze pro Android a iOS

Vlastník a kontakt se přihlašují samostatně. Na Macu běží aplikace i izolovaný Bitcoin Core. Používej pouze přezdívky a zkušební mince. Produkční peníze ani seed sem nepatří. Mobilní aplikace nesdílí sejfy s původním desktopovým testem.

## První připojení

1. **Soukromá síť.** Pro telefon potřebuješ připravenou HTTPS adresu a zapnutou VPN na Macu i na telefonu. Správa na Macu ukáže QR kód. Ten obsahuje jen adresu aplikace. Neobsahuje přihlašovací kód. Pokud správa hlásí místní náhled, telefon ještě připojený není.
2. **Instalace.** Otevři adresu z QR kódu v Chromu na Androidu. V nabídce ⋮ zvol Přidat na plochu a Nainstalovat. Na iPhonu otevři Safari, použij Sdílet a Přidat na plochu. První přihlášení proveď přímo z ikony na ploše. [Podmínky instalace PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).
3. **Vlastník.** Ve správě na Macu klepni na Vytvořit kód vlastníka. V telefonu vyber Mám párovací kód. Zadej dvanáct číslic během deseti minut a vytvoř přístupový klíč. Další přihlášení je přes Odemknout Bastion. Ověření vybírá telefon, může nabídnout i PIN. Nikdo z podpory nepotřebuje znát kód. Nesdílej snímky párovací obrazovky.
4. **První sejf.** Klepni na Vytvořit sejf, potvrď pravidla a v Obnově ulož balíček a dopis. Záloha obsahuje předem podepsanou aktivaci. Chraň ji a ověř načtením zpět. Záloha neobsahuje soukromé bitcoinové klíče.
5. **Kontakt.** Klepni na jméno u zůstatku. Vytvoř kód kontaktu. Pozvaný člověk musí mít přístup do stejné privátní sítě. Na svém telefonu otevře stejnou adresu aplikace a použije nový kód pro konkrétní sejf. Nepředávej kód vlastníka. Přístup do VPN se tím neuděluje.
6. **Oznámení.** Vlastník je může povolit přes ikonu profilu. Při přeskočení na zmeškanou kontrolu nebo automatickou aktivaci v simulaci se odešle obecná připomínka bez zůstatku a jména. Externí služba prohlížeče při tom může vidět IP serveru, čas a původ. Odběr je dobrovolný. Na iOS použij aplikaci z plochy. [Web Push](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe). Nejde o nepřetržité hlídání skutečné neaktivity.

## Zkouška s dvěma telefony

Kontakt může spustit odpočet přímo z přehledu. Vlastník přes Regtest a Ověřit stav načte změnu a posune testovací čas. Čas je pro všechny mobilní sejfy společný. Před potvrzením se zobrazí dopad na ostatní sejfy. Příjemce načítá nový stav tlačítkem Obnovit.

| Po aktivaci | Kdo schválí | Kam jde celý výstup |
| --- | --- | --- |
| Po 7 dnech | Vlastník vytvoří žádost. Kontakt ji obnoví v přehledu a potvrdí nebo odmítne. | Vlastník |
| Po 30 dnech | Vlastník může vybrat sám. | Vlastník |
| Po 365 dnech | Kontakt může vybrat sám. | Kontakt |

Žádost o společný výběr platí nejvýše deset minut skutečného času, do změny stavu sejfů nebo restartu. Kontakt se o nové žádosti dozví do deseti sekund, pokud má aplikaci otevřenou; vlastník vidí výsledek do pěti sekund. Dřívější možnosti zůstávají platné až do prvního výběru. Test všech cest vyžaduje tři různé sejfy. Vlastník může odpojit kontakt a umožnit nové párování. Odpojení neruší dříve staženou aktivační transakci.

## Provoz na Macu mini

- Požadavky jsou Apple Silicon, Node.js 22+ a sousední složka `core` s Bitcoin Core. Přiložený balíček má běhové závislosti. Zdrojový projekt používá `npm ci --ignore-scripts`. Základní postup pro Core popisuje [README](../README.md).
- **Místní náhled** spustí `Bastion Mobile.command` nebo `npm run mobile`. Správa je na [Macu](http://127.0.0.1:8795/) a [náhled](http://localhost:8794/) používá jméno localhost. Má vlastní testovací data, přístupové klíče a vypnutý push. Do telefonu ho nelze otevřít přes tyto odkazy.
- **VPN** po přípravě DNS a certifikátu spustí `Bastion VPN.command`. Správa párování je jen na [Macu](http://127.0.0.1:8797/). Mobilní HTTPS poslouchá na VPN adrese a portu 8796. Přijímá jen klienty z rozsahu 100.64.0.0/10. Neotevírat port domácího routeru. Přístup dále závisí na pravidlech VPN, DNS v telefonu a místním firewallu. Skript nic nemění v DNS, správě VPN ani firewallu.
- Pro vlastní přímé HTTPS očekává spouštěč v uživatelské složce `Library/Application Support/Bastion TLS` platné soubory `hostname`, `chain.pem` a `key.pem`. Uchovej je v soukromí mimo projekt. Server před startem ověří doménu a časovou platnost. Obnova certifikátu není automatizovaná. Po obnově vyžaduje nový start. Při chybě certifikátu spojení nepotvrzuj ani neobcházej.
- Provozní data jsou v `Library/Application Support` pod `Bastion Mobile` nebo `Bastion Mobile Preview`. Nikdy tyto složky neposílej. Přístupové klíče jsou vázané na doménu. Při změně adresy nelze předpokládat další použitelnost. Po restartu Macu spusť odpovídající příkaz znovu. Když je Mac vypnutý, objeví se při opětovném otevření jen offline obrazovka, pokud ji prohlížeč stihl uložit.

## Hranice důvěry

[SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server) kontroluje výzvu, původ stránky, identitu služby, přítomnost a ověření uživatele. Relace vyprší po 15 minutách bez aktivity, každý ověřený požadavek ji prodlouží a obnoví cookie. Po návratu z pozadí delším než minuta aplikace zahájí odhlášení. Aktivní připojení účtu je omezeno na jednu relaci. Při ztrátě telefonu může místní správce zrušit přístup vlastníka. Účet kontaktu se ruší u daného sejfu.

Přístupový klíč ověřuje účet, bitcoinové transakce podepisuje Mac. Jeden člověk může ovládat obě role. Správce Macu má přístup k datům a může změnit párování. Tato laboratoř neslouží k nezávislé úschově, k právnímu ověření dědictví ani k obnově při ztrátě celého Macu. Kontrola aktivity a běh lhůt jsou simulované. Žádné skutečné převody, veřejný testnet ani audit.

## Ověření

`npm test` spustí 46 testů včetně původních 29. Test mobilního rozhraní spustí samostatný server s dočasným TLS certifikátem vázaným jen na testovacího klienta a dvěma softwarovými autentizátory. Pokrývá registraci, odmítnutí chybného původu, opakování a vypršení výzev či relací, klouzavou 15minutovou relaci, samostatný pohled kontaktu, schválení, odmítnutí i zneplatnění společné žádosti, restart, roční výběr a odpojení. Ověřuje také bezpečnostní hlavičky včetně HSTS, gzip a cache statických souborů, férovost limitu přihlášení, obnovu aktivace z mempoolu a invarianty Taproot politiky (NUMS klíč, tři větve, jednotky BIP 68). Oznámení se testují bez skutečného doručení. Prohlížeč ověřil přihlašovací stránku ve dvou šířkách a aktivaci service workeru. Fyzický telefon, biometrická výzva, skutečné doručení a přístup z jiné sítě vyžadují samostatnou kontrolu. Kompletní audit a provedené opravy jsou v [Audit.md](Audit.md).
