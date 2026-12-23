# Bastion Mobile • audit a provedené opravy
22. prosince 2026 | Side Apps | výchozí stav: commit `440edc2` + mobilní server na Macu mini

## 1. Shrnutí

Bastion Mobile je lokální testovací aplikace pro bitcoinové dědictví na síti regtest. Prošel jsem celý kód (server, knihovny, frontend, testy, dokumentaci), běžící instanci i vykreslené obrazovky. Paralelně běžely čtyři nezávislé read-only audity: krypto a protokol, bezpečnost, technická kvalita, UX/UI a design.

**Výsledek:** nenašla se žádná kritická zranitelnost ani chyba v bitcoinové politice. Našlo se několik středně a nízce závažných problémů, především v UX prvního spuštění, v časování relace, v přístupu k limitům přihlášení a v drobných chybách zobrazení. Níže uvedené opravy jsou implementované, ověřené testy a připravené v pracovní kopii. Body označené jako doporučení jsou mimo rozsah této testovací verze.

| Oblast | Stav před auditem | Stav po auditu |
| --- | --- | --- |
| Krypto a protokol | Správná Taproot politika, ověřená Bitcoin Core | Potvrzeno, doplněny invariantní testy a validace klíčů |
| Bezpečnost | Dobrý základ (WebAuthn, CSP, VPN bind) | Doplněny hlavičky, klouzavá relace, férový rate limit, práva složky |
| Technika a spolehlivost | Funkční, 41 testů | Opraveny formátování, čas, cache a gzip, chybové hlášky, 46 testů |
| UX/UI a design | Silný vizuál, matoucí první krok | Opraveno první spuštění, hlášky relace, dlaždice 365 dní, terminologie |
| Dokumentace | Zadání a protokol | Doplněn audit, aktualizované počty testů a chování relace |

## 2. Metoda a rozsah

- Přečten celý zdrojový kód: `server.mjs`, `mobile.mjs`, `lib/*.mjs`, `public/*`, `tests/*`, `docs/*`, `README.md`.
- Před změnami: `npm test` 41/41 prošlo. Po změnách: `npm test` 46/46 prošlo.
- Zkontrolována běžící instance: náhled na portech 8794/8795, produkční VPN server na 8796/8797, desktop na 8786, Bitcoin Core na 28794/28796.
- Ověřeno vykreslení v prohlížeči na šířce 390 px (simulovaný telefon) včetně přihlášení virtuálním WebAuthn autentizátorem.
- Mimo rozsah: fyzický telefon Samsung Fold, doručení skutečného Web Push, mainnet, právní posouzení. Tyto body zůstávají k samostatné kontrole.

## 3. Krypto a protokol

### 3.1 Ověřená konstrukce (bez nálezu)

- **Vklad** je P2TR výstup se skriptem `<owner> CHECKSIGVERIFY <service> CHECKSIG`. Klíč služby se po podpisu aktivace vynuluje a nikam neukládá.
- **Aktivace** je předem podepsaná transakce, která utrácí vklad na P2TR výstup se stromem tří Taproot listů. Interní klíč je NUMS bod `50929b74c1a04954b78b4b6035e97a5e078a5a0f28ec96d547bfee9ace803ac0`, takže neexistuje použitelná key-path cesta.
- **Výběrové větve**: 7 dní CSV + vlastník i kontakt, 30 dní CSV + vlastník, 365 dní CSV + kontakt. Hodnoty jsou 1182, 5063 a 61594 jednotek po 512 sekundách (BIP 68), časový bit 22 je zapnutý, vypínací bit 31 vypnutý. Bitcoin Core v testech odmítá předčasné výběry i jejich hranice z obou stran.
- **Cíle výběru** jsou pevně dané: společný a vlastnický výběr jde na klíč vlastníka, roční výběr na klíč kontaktu. Libovolnou cílovou adresu aplikace nepřijímá.
- **Obnova** z balíčku ověřuje otisk, vklad v řetězci, navazující aktivaci i přítomnost místního klíče kontaktu. Poškozený nebo podstrčený balíček neprojde.

### 3.2 Nálezy a změny

| ID | Závažnost | Nález | Stav |
| --- | --- | --- | --- |
| K1 | Nízká | `contracts()` přijímal jakýkoli řetězec a spoléhal na pozdější chybu knihovny | **Opraveno**: validace 64 hex znaků u všech tří klíčů |
| K2 | Nízká | Invarianty politiky nebyly v testech přímo vidět, jen nepřímo přes Core | **Opraveno**: `tests/crypto.test.mjs` ověřuje NUMS klíč, tři listy, nepřítomnost klíče služby po aktivaci, cíle a částky výběrů, pravidla a otisk |
| K3 | Střední (mimo rozsah POC) | Všechny klíče jsou na jednom Macu v souborech s právy 0600 a server podepisuje obě role | **Doporučení**: před skutečnými penězi oddělené hardwarové podpisy, registrace politiky na displeji peněženky, nezávislý audit; aplikace to sama neřeší |
| K4 | Nízká (mimo rozsah POC) | Poplatek je pevně 500 sat; u minimálního vkladu 10 000 sat tvoří oba poplatky 10 % | **Dokumentováno**: UI částku i poplatky ukazuje; před mainnetem dynamický odhad poplatku a vyšší minimum |
| K5 | Nízká | Obnova vyžaduje původní řetězec a klíč kontaktu na stejném Macu; ztráta celého Macu znamená ztrátu testovacího sejfu | **Dokumentováno**: v README i Mobil.md; před produkcí záložní a obnovovací scénář bez poskytovatele |
| K6 | Střední (provozní riziko) | Předem podepsaná aktivace je jediná cesta k utracení vkladu. Klíč služby se po podpisu vynuluje, takže aktivaci nelze znovu podepsat. Při ztrátě dat i balíčku zůstane vklad zamčený | **Doporučeno**: po založení hned stáhnout a ověřit balíček (UI k tomu vede); před produkcí redundantní úschova aktivace a nacvičená obnova |
| K7 | Nízká (kompatibilita) | Obnova čte z politiky jen klíče a částku, poplatek bere z aktuální konstanty. Změna poplatku v budoucí verzi by zneplatnila starší balíčky | **Doporučeno**: verzovat politiku a poplatek brát z balíčku. V této verzi s jedním poplatkem 500 sat se problém neprojeví |
| K8 | Střední | Obnova odmítala sejf, jehož aktivace byla jen v mempoolu (např. po ručním `sendrawtransaction` z dopisu) | **Opraveno**: `recover` mempoolovou aktivaci rozpozná a následný `sync` ji potvrdí stejnou idempotentní cestou. Test `Obnova rozpozná aktivaci v mempoolu` |
| K9 | Střední | `recover` nastavoval `verified: true` na základě vlastního otisku balíčku, který si kdokoli přepočítá | **Opraveno**: obnovený sejf má `verified: false`; potvrzení otisku proti dopisu zůstává na uživateli |
| K10 | Nízká | Každý restart uzlu zvýšil uložený testovací čas nejméně o sekundu | **Opraveno**: čas se uloží beze změny, pokud není za časem řetězce |

## 4. Bezpečnost

### 4.1 Co bylo v pořádku

- Silné WebAuthn: povinné ověření uživatele, kontrola původu a RP ID, jednorázové výzvy s limitem 2 minut, jednání kódu 10 minut, 12 číslic, zrušení starších kódů a jedna aktivní relace na účet.
- Session cookie `__Host-` s `Secure`, `HttpOnly`, `SameSite=Strict`; kontrola `Host` a `Origin`; vlastní hlavička `X-Bastion`; CSP bez inline skriptů; statické soubory jen z `public/`.
- Server poslouchá jen na Tailscale adrese z rozsahu 100.64.0.0/10 a odmítá klienty mimo VPN; TLS certifikát se při startu ověřuje na domény a platnost. Administrace párování je jen na `127.0.0.1`.
- Push endpointy mají striktní allowlist tří služeb, bez portů a parametrů, s validací klíčů; payload neobsahuje data sejfu. Revokace vlastníka odstraní i odběry.
- XSS: všechna data ze serveru procházejí escapováním nebo `textContent`; jména jsou omezena na písmena, číslice a několik znaků.

### 4.2 Nálezy a změny

| ID | Závažnost | Nález | Stav |
| --- | --- | --- | --- |
| S1 | Střední | Jeden limit 40 požadavků za minutu na `/api/options` platil pro všechny dohromady. Kdokoli v tailnetu mohl limit vyčerpat a zablokovat přihlášení vlastníka | **Opraveno**: limit 20/min na klienta (počítadlo podle adresy soketu) + globální strop 200/min + strop 100 čekajících výzev. Test ověřuje oddělená počítadla klientů A a B |
| S2 | Střední (UX/bezpečnost) | Relace měla pevných 15 minut od přihlášení a cookie se neobnovovala. Uprostřed práce uživatele odhlásila | **Opraveno**: klouzavá lhůta 15 minut bez aktivity. Server relaci prodlouží, obnoví cookie a pošle `X-Bastion-Valid-For`; klient podle toho resetuje časovač. Nečinná relace vyprší stejně jako dřív. Test pokrývá prodloužení i vypršení |
| S3 | Nízká | Chybělo HSTS a `Cross-Origin-Opener-Policy`; desktop neměl `X-Frame-Options` ani širší `Permissions-Policy` | **Opraveno**: HTTPS mobilní server posílá `Strict-Transport-Security: max-age=604800` (týden kvůli ruční obnově certifikátu, jen na TLS listeneru, ne na admin HTTP), oba servery `Cross-Origin-Opener-Policy: same-origin`, `X-Frame-Options: DENY` a `Permissions-Policy` včetně payment a usb. Test ověřuje CSP, HSTS, COOP, XFO, gzip a cache na mobilním serveru; hlavičky desktopu ověřeny curl |
| S4 | Nízká | Práva datové složky se při startu neověřovala; existující složka mohla být čitelná pro skupinu | **Opraveno**: oba servery odmítnou start, pokud datová složka není jen pro vlastníka (0700). Stávající složky mají 0700 |
| S5 | Nízká | Schválení společné žádosti kontaktem se z paměti mazalo ještě před provedením transakce. Výpadek uzlu tak žádost zneplatnil | **Opraveno**: žádost se maže až po úspěšném `lab.act`. Mapa žádostí žije mimo instanci `Lab`, takže přežije i reload po neočekávané chybě; změna revize ji správně zneplatní |
| S6 | Nízká | Administrace párování používala blokující `confirm()` a po prvním klepnutí rovnou odpojovala | **Opraveno**: dvoukrokové potvrzení přímo na stránce |
| S7 | Nízká | Obecná chyba přihlášení u telefonu bez přístupového klíče neříkala, co dělat | **Opraveno**: hláška navede na párovací kód; nápověda vysvětluje VPN, instalaci i kód |
| S8 | Nízká | Chyba při odběru oznámení (např. limit čtyř zařízení) se maskovala obecnou hláškou | **Opraveno**: server předává konkrétní českou hlášku od `push.mjs` |
| S9 | Nízká | Statické soubory se posílaly bez cache a komprese. Každé načtení přeneslo přes VPN asi 250 až 315 KB | **Opraveno**: fonty a obrázky mají cache 1 hodinu, textové assety gzip s respektováním `q=0`. HTML, JS, CSS, manifest a API zůstávají `no-store`. Cache se týká jen veřejných statických souborů |
| S10 | Informace | Administrace na `127.0.0.1:8797` nemá další přihlášení. Místní uživatel Macu však stejně čte datové soubory a může podepsat cokoli | **Doporučení**: před produkcí jednorázový token při startu nebo unixový socket s právy 0600. Pro testovací laboratoř na jednom Macu odpovídá deklarované hranici důvěry |
| S11 | Nízká | Práva `access.json`, `vaults.json` a souborů v `signers/` se neověřovala | **Opraveno**: přístup se odmítne, pokud soubory nemají jen práva vlastníka (0600) nebo složka podpisů 0700. Testovací i provozní složky to splňují |
| S12 | Informace | Nezávislý audit označil odemčení po návratu z pozadí za nefunkční kvůli chybějící hlavičce `X-View` u odhlášení | **Nepotvrzeno**: `/api/logout` se vyřizuje ještě před kontrolou `X-View` a relaci maže. Doplněn test odhlášení bez `X-View`, po kterém je relace neplatná |

## 5. Technika a spolehlivost

| ID | Závažnost | Nález | Stav |
| --- | --- | --- | --- |
| T1 | Střední (zobrazení) | `btc()` odstraňoval nejvýše čtyři koncové nuly, takže 42 000 000 sat se zobrazovalo jako „0,4200 BTC“ | **Opraveno**: „0,42 BTC“; ověřeno na screenshotu i výpočtem pro 0, 1 a 0,42 BTC |
| T2 | Nízká | Výpis zbývajícího času po hodině zahazoval minuty (65 minut ukázalo „1 h“) | **Opraveno**: „1 h 5 min“; dny zůstávají bez minut |
| T3 | Nízká | Chyba sítě v mobilním režimu hlásila „Místní aplikace je nedostupná“, i když jde o telefon | **Opraveno**: na mobilu „Zkontroluj připojení k Macu a Tailscale.“ |
| T4 | Nízká | Historie používala datum v UTC, ostatní časy místně. Událost po půlnoci se zobrazila o den dřív | **Opraveno**: všechna data i časy (historie, milníky, platnost kódů a žádostí) jsou jednotně Europe/Prague |
| T5 | Nízká | Přehled sejfu neměl `h1`, panely používaly `h3` (čtečka začínala až na třetí úrovni) | **Opraveno**: skrytý `h1` s názvem sejfu a stavem, nadpisy panelů `h2` se stejným vzhledem. Krátké chybové stavy nedostupnosti zůstávají bez `h1` |
| T6 | Nízká | Akce dělaly několik celých průchodů `lab.view()` a pro každý sejf sériový RPC dotaz | **Doporučení**: při desítkách sejfů zvážit dávkový RPC nebo cache v rámci požadavku. Pro testovací počet sejfů je výkon dostačující |
| T7 | Provozní | Certifikát Let's Encrypt platí do 22. 3. 2027, obnova není automatická. Po restartu Macu je potřeba znovu spustit `Bastion VPN.command` (a případně `Bastion.command`) | **Doporučení**: obnova certifikátu a LaunchAgenty. `launchctl` v gatewayi je blokovaný, instalaci musí provést uživatel z Terminálu |
| T8 | Nízká | Duplicitní pomocné funkce `esc`, `api`, `icon` v `app.js` a `mobile.js` | **Poznámka**: vědomě ponechané kvůli velikosti; při dalších změnách hrozí drobný drift |
| T9 | Nízká | Vypnutí uzlu nemělo časový limit, pokud `bitcoind` nereagoval na SIGTERM | **Opraveno**: po 15 sekundách následuje SIGKILL |
| T10 | Nízká | Mobilní chyba 503 se v owner režimu zobrazila jen jako toast místo offline stavu | **Opraveno**: větev offline chytá i hlášku „Příkaz nelze ověřit“ |
| T11 | Nízká | Odhady 400/404 vracely text o chybějícím oprávnění | **Opraveno**: `Denied` má výchozí texty podle stavu (400, 404, 413) |
| T12 | Nízká | Klient četl hlavičku `X-Bastion-Valid-For` až po kontrole chyby, takže po 409/403 server relaci prodloužil, ale časovač zůstal starý | **Opraveno**: hlavička se čte před kontrolou `res.ok` |

## 6. UX/UI a design

Silné stránky: konzistentní tmavý vizuál s akcenty Bastionu, lokální písma Inter Tight, Instrument Serif a JetBrains Mono, kontrasty 6:1 až 11,8:1, dotykové cíle nad 44 px, spodní navigace na mobilu, `prefers-reduced-motion`, viditelný fokus, české texty s tykáním a bez dlouhé pomlčky.

| ID | Priorita | Nález | Stav |
| --- | --- | --- | --- |
| U1 | P1 | Nový telefon viděl jako hlavní zlaté „Odemknout Bastion“, což spustilo WebAuthn bez klíče a skončilo chybou. „Mám párovací kód“ byla až druhá volba | **Opraveno**: po úspěšném spárování se stav pamatuje v `localStorage` a hlavní volbou je „Odemknout Bastion“; do té doby je hlavní „Mám párovací kód“. Chyba při odemknutí navede na párovací kód |
| U2 | P2 | Vypršení relace nebo zamknutí po návratu z pozadí přesměrovalo na bránu bez vysvětlení | **Opraveno**: hláška „Relace vypršela…“ nebo „Aplikace se po návratu do pozadí zamkla…“ |
| U3 | P2 | Klepnutí na otevřenou dlaždici 365 dní na mobilu otevřelo správu přístupu kontaktu místo vysvětlení | **Opraveno**: modal vysvětlí roční cestu a nabídne tlačítko Správa kontaktu |
| U4 | P2 | Dvě bílá primární tlačítka vedle sebe (Aktivovat a Jsem tady) a anglický nadpis „Heartbeat“ | **Opraveno**: „Jsem tady“ je sekundární styl, nadpis je česky „Kontrola aktivity“ |
| U5 | P2 | Nápověda „Jsem tu poprvé“ neřešila VPN ani instalaci na plochu | **Opraveno**: kroky pro Mac, Tailscale, Android Chrome i iPhone Safari |
| U6 | P3 | Ikona stavu Zamčeno byla stejný štít jako Obnova | **Opraveno**: přidána ikona zámku (`#lock`) pro stav Zamčeno |
| U7 | P3 | Dlaždice pod spodní navigací se při scrollu překrývají s lištou | **Poznámka**: jde o běžné plovoucí navigační lišty; obsah lze doscrollovat nad ni, odsazení patičky to drží |
| U8 | P3 | Statická grafika trezoru na uzamčené obrazovce zabírá půl displeje a skrývá osoby | **Doporučení**: zvážit menší grafiku nebo zobrazení osob; nejde o chybu |
| U9 | Nízká | Kontakt v profilu nemá zmínku o oznámeních, dostává je jen vlastník | **Potvrzeno**: text o oznámeních se kontaktu nezobrazuje |
| U10 | P1 | „Zkontrolovat spojení“ u pozvánky zavřelo dialog a ztratilo zobrazený kód | **Opraveno**: `checkInvite` jen aktualizuje stav, kód zůstává vidět do spárování, vypršení nebo zrušení |
| U11 | P1 | Kontakt se o společné žádosti (10 minut) dozvěděl jen ručním reloadem | **Opraveno**: kontakt polluje stav každých 10 s a okamžitě zobrazí žádost; tlačítko Obnovit posílá skutečný POST refresh (kontakt ho smí). Owner vidí výsledek žádosti díky pollingu každých 5 s |
| U12 | P1 | Na rozloženém Fold 8 (860×832) přetékala uzamčená obrazovka a navigace byla nahoře | **Opraveno**: hranice mobilního rozložení 900 px (spodní navigace i na rozloženém telefonu), kompaktnější výška pro nižší displeje. Ověřeno: `scrollHeight` 832 při 860×832 |
| U13 | P2 | Zůstatek na kartě a částka při výběru se lišily o 500 sat bez vysvětlení; jedna částka byla napevno 1000 | **Opraveno**: popisky rozlišují poplatek za aktivaci a za výběr, souhrn poplatků je 2 × 500 sat, napevno zadaná hodnota nahrazena `2 * v.fee` |
| U14 | P2 | Po přechodu v dialogu fokus spadl na tělo, chyběl `aria-busy` na obsahu a při reduced motion zmizel ukazatel načítání | **Opraveno**: fokus na nadpis dialogu (`tabindex="-1"`), `aria-busy` na `main`, statický pruh při reduced motion, `interactive-widget=resizes-content` pro klávesnici |
| U15 | P3 | Ikona skeneru u ručního kódu, 38px oko, offline text bez Tailscale, mrtvé tlačítko Regtest | **Opraveno**: ikona tiketu, oko 44 px, offline text zmiňuje Mac a Tailscale, Regtest má v kontaktu vlastní dialog a na bráně je vypnutý |

## 7. Testy a dokumentace

- Přidán `tests/crypto.test.mjs` (4 testy): NUMS interní klíč a tři větve, jednotky BIP 68 a validace klíčů, cíle a částky výběrů, plán a otisk balíčku.
- Rozšířen `tests/mobile.test.mjs`: klouzavá relace a její vypršení, hlavičky HSTS/COOP/XFO/CSP, gzip a cache, obnovení cookie a `X-Bastion-Valid-For`, férovost rate limitu.
- Aktualizovány `docs/Mobil.md`, `docs/Overeni.md` a tento audit. Počet testů je 46.
- Původní testy zůstaly beze změny významu; všechny procházejí.

## 8. Ověření po změnách

- `npm test`: 46 testů, 46 prošlo, 0 selhalo (Node.js 26.13.0, Bitcoin Core 32.1).
- Ověřeno v prohlížeči na 390×844 a 860×832: přihlášení virtuálním autentizátorem, přehled se zůstatkem 0,42 BTC, Aktivita, Obnova, Průvodce, profil, první krok bez spárování, pozvánkový kód a jeho kontrola i stav po odhlášení.
- Produkční server na VPN a desktop server po restartu odpovídají na správných portech; ověřeno curl požadavkem a hlavičkami.
- Balíček `Bastion-Mobile-Mac.zip` byl přebalen s aktuálním kódem; jeho testy prošly 46/46.
- Preview data obsahují jeden testovací sejf vzniklý při auditu. Produkční data zůstala prázdná a nespárovaná.

## 9. Co zbývá před skutečným nasazením

1. Fyzický telefon: passkey, instalace PWA, doručení Web Push, VPN přístup.
2. Oddělené podepisovací prostředky a klíče mimo jeden Mac, nejlépe hardwarová peněženka s ověřením politiky na displeji.
3. Nezávislý bezpečnostní a kryptografický audit, právní posouzení dědického postupu.
4. Dynamický poplatek, vyšší minimální vklad, dávkový výkon při mnoha sejfech.
5. Automatická obnova certifikátu, start po restartu Macu, monitoring dostupnosti.
6. Záloha a obnova dat mimo Mac, scénář ztráty zařízení nebo klíče.

## 10. Nezávislá kontrola

Závěrečný read-only review celého diffu proběhl po první sadě oprav. Nenašel blokující chybu ani bezpečnostní díru, verdikt byl „schválit s výhradami“. Připomínky byly zapracované:

- mapa společných žádostí je mimo instanci `Lab`, takže přežije reload po neočekávané chybě (S5),
- HSTS zkráceno na týden a posílá se jen na TLS listeneru, ne admin HTTP (S3),
- `access.get()` používá jeden výpočet času, takže `validFor` je vždy přesně 900000 ms,
- klient čte hlavičku prodloužení relace i z chybových odpovědí (T12),
- průchod chyb oznámení je omezený na známé hlášky `push.mjs`,
- Cache-Control statických souborů je 1 hodina, gzip respektuje `q=0`,
- časové zobrazení je jednotné v Europe/Prague, texty auditu zpřesněné.

Po těchto úpravách prošlo 46/46 testů; živé servery byly znovu restartované a hlavičky ověřené curl.
