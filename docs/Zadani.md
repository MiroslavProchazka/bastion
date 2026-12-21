# Bastion • zadání aplikace pro bitcoinové dědictví
21. prosince 2026 | česká lokální testovací edice | Side Apps

## 1. Rozhodnutí a rozsah
Cílem je odzkoušet dědictví na skutečných transakcích, včetně selhání služby, bez svěřování peněz. Úspěch znamená, že člověk s prázdným prohlížečem dojde od vytvoření sejfu přes ověřenou zálohu k potvrzenému výběru jednou ze tří cest. Kontrolu oprávnění musí nezávisle provést Bitcoin Core. Pouhé přepsání stavu v prohlížeči nestačí.

Primární síť je [regtest](https://developer.bitcoin.org/examples/testing.html). Izolovaný uzel má vlastní bloky, čas i bezcenné mince. Vedlejší výstup je návrh veřejné politiky pro [Testnet4](https://bips.dev/94/), bez příjmu vkladů, podpisu nebo přenosu dat na veřejnou síť. Prefix tb1 není důkaz sítě. Produkční peníze, účty, analytika, poskytování právních rad, sdílení s třetí stranou a automatické rozesílání jsou mimo rozsah. Původní online simulátor zůstává samostatný.

## 2. Výzkum a volby
| Zdroj | Pozorování | Co využijeme a proč |
| --- | --- | --- |
| [Bastion](https://bastion-flax.vercel.app/) | Předem podepsaná aktivace, po ní tři časy, služba bez klíče pro výběr | Oddělit vklad, aktivaci a výběr. Ukázat identifikátory a důkaz přijetí. |
| [Linky](https://linky.fit/) | Síť lidí, zprávy, rychlý výběr kontaktu | Jméno a portrét před technickou adresou, jedna hlavní akce, nabídka v kontextu, mobilní spodní panel. |
| [Liana](https://github.com/wizardsardine/liana) a [Wizardsardine](https://wizardsardine.com/blog/bitcoin-encrypted-descriptor/) | Časované náhradní cesty, samotný seed nepopisuje politiku | Exportovat veřejnou politiku včetně přesného pořadí skriptů, ověřit obnovu. Na rozdíl od obnovování výstupů v Lianě začínají zde lhůty až potvrzenou aktivací. |
| [Casa](https://casa.io/inheritance) a [postup příjemce](https://support.casa.io/knowledge/inheritance-recipient-how-to-request-access) | Příjemce má vlastní kroky a žádost | Režim kontaktu s vlastním vysvětlením, upozornění před nezvratnou aktivací, možnost reagovat v ochranné lhůtě před ní. Kontakt s transakcí může aktivovat přímo. |
| [Keeper](https://www.bitcoinkeeper.app/features) | Kontroly dostupnosti klíčů a obnovy | Zkouška čitelnosti balíčku, kontrola stavu výstupu, konkrétní důvod chyb. |
| [Unchained](https://help.unchained.com/unchained-inheritance-materials) | Pokyny k obnově pro zástupce | Tisknutelný dopis zvlášť od transakce. Bez seedu, hesel a odkazů s tajemstvím. |
| [Bitcoin Optech](https://bitcoinops.org/en/topics/vaults/) | Předpodpisy a omezení alternativní útraty | Nepřisuzovat samotnému 2 ze 2 vlastnost vynucené cílové adresy. Navrhnout zničení jednorázového podpisového materiálu a nezávislé ověření. |

## 3. Produkt a průchody
1. Vlastník vstoupí do přehledu. Vidí označení testu, zda komunikuje uzel, co může udělat a co zbývá. Bez skutečného výstupu nemá aplikace hlásit chráněný zůstatek.
2. Průvodce se zeptá na název, přezdívku kontaktu, částku v satoshi a kontrolu aktivity po 30, 90, 180 dnech nebo vypnutí. Výchozí hodnoty slouží ke zkoušce. Před vytvořením ukáže pravidla, poplatky, čistou částku a zkušební povahu obou rolí. Validace probíhá i na serveru. Každý vklad zakládá samostatný výstup a vlastní zálohu. Změna dědice vyžaduje nový sejf.
3. Po potvrzení aplikace vytvoří a ověří podepsanou aktivaci ještě před odvysíláním vkladu. Uchová ji mimo webový prohlížeč. Vlastník stáhne balíček a dopis. Uživatel zkontroluje shodu načtením souboru. Podvržená či neznámá data nesmějí spustit žádnou transakci.
4. Vlastník potvrzuje, že je tady. Chybějící potvrzení vyvolá lokální připomínku. Po 7 dnech navíc služba automaticky použije stejnou aktivaci. Je to volba testu. Vypnutá kontrola nesmí nic spustit. V laboratoři se čas posunuje ručně. Neexistuje vnější doručovatel ani důkaz úmrtí.
5. Držitel balíčku může aktivovat i bez dalšího spolupodpisu služby. Potvrzenou aktivaci nelze zastavit. Role kontaktu vidí co dělat dnes, kdy se přidá další možnost a že neexistuje automatická výplata. Rozhraní rozlišuje společný a výhradní podpis. Role na jednom počítači nejsou bezpečnostní hranicí.
6. Přehled po aktivaci zobrazí čas podle řetězce, odemčené cesty a nejbližší krok. Zkušební posun času ovlivňuje všechny sejfy, proto musí být výslovně označen. Na konci se ukáže původní částka, cena obou kroků a ověřitelný výstup. Opakování vytvoří nový sejf a zachová historii.
7. Chybové stavy zahrnují slabou nebo přerušenou dostupnost uzlu, nedostatek prostředků, podvržený soubor, již utracený výstup, opakovaný klik, nevhodnou síť a nedostupný podpis. Zobrazit konkrétní příčinu, zachovat poslední ověřený stav, nehlásit úspěch před potvrzením. Nikdy automaticky nevytvořit druhý vklad jako opravu chyby.

## 4. Design
Převzít z Bastionu tmavé pozadí #0A0B0D, panely #14161A a #1A1D22, text #F2F0EA, akcent #F7B955, kontakt #8FB8FF, společný podpis #B9A7FF a úspěch #5BE3A3. Výstraha má popisek i ikonu. Lokální Inter Tight pro UI, Instrument Serif kurzívou pro osobní oslovení nebo důraz, JetBrains Mono pro identifikátory. Titulek 44–80 px, podnadpis 26–40 px, hlavní text 16–18 px, číslice se stejnou šířkou. Vzdušné rozestupy v násobcích 4 a 8, zaoblení 20–32 px, akce do kapsle. Vlastní vektorová kompozice propojuje osoby se sejfem. Žádné smyšlené grafy zůstatku.
- Desktop do šířky 1160 px. Nahoře značka, přehled, obnova, aktivita a stav sítě. Vlevo hlavní rozhodnutí, vpravo živá vizualizace. Pod nimi odemčení, kontrola aktivity a stav zálohy.
- Mobil 320–480 px. Jediný sloupec, vždy dosažitelná navigace, dotyková plocha alespoň 44 px pro akce, žádné ořezané částky. Dialogy na spodní hraně s vlastním posuvem. Přirozená klávesnice, Escape, návrat fokusu, popisky polí, snížený pohyb, potvrzení akcí, oznamování výsledků čtečce.
- Psaní česky, tykání, krátká konkrétní slovesa. Technické detaily skryté v rozbalovacím důkazu. Ve všech stavech označit regtest, včetně tisku. Při ztrátě spojení zamknout mutace.

## 5. Protokol
Použít Bitcoin Core 32.1 v odděleném datovém adresáři, bez připojení k peerům. Node 22+ obslouží lokální uživatelské rozhraní a frontu příkazů. Neprovozovat podepisující server na Vercelu. Privátní testovací klíče vlastníka a kontaktu jsou náhodné, pouze v uživatelském datovém prostoru s omezenými oprávněními. Služba má pro každý vklad jednorázový klíč, který po podpisu již není potřeba. Záloha veřejného plánu neobnovuje chybějící soukromé klíče.

| Výstup | Podmínka útraty | Význam |
| --- | --- | --- |
| Vklad V | Taproot skript se dvěma podpisy vlastníka a služby | Výstup financuje místní testovací peněženka. Zafixovat TXID a index, nepoužívat měnitelné vstupy legacy. |
| Aktivace A | Předem podepsaná útrata V do Taproot stromu s interním bodem NUMS | Bez použitelné přímé cesty přes interní klíč. Vždy ověřit výstup, hodnotu a poplatek. |
| Výběr W | Na listu A nejprve CSV, potom podpisy | 7 dní oba, 30 vlastník, 365 kontakt. Dřívější listy zůstávají platné. Nový výstup do příslušné zkušební peněženky. |

Transakce verze 2. Relativní zámek má časový bit 22, bit 31 vypnutý a dolních 16 bitů = ceil(dny × 86400 / 512). Pro 7, 30, 365 dní vychází 1182, 5063, 61594 jednotek. Rozhoduje medián časů posledních 11 bloků, pro počátek medián bloku před potvrzením A. Rozhraní nesmí odhad vydávat za záruku. Regtest přesune hodiny uzlu a vytěží bloky, neobchází konsenzus. Každou cestu ověřit před i po hranici přes testmempoolaccept. Pro výběr vytvořit PSBT s příslušným listem a kontrolní cestou, podepsat, finalizovat a znovu prověřit v Core. Použít zavedené knihovny, žádná vlastní implementace podpisu.

[Pravidla relativních zámků BIP 68](https://bips.dev/68/) • [CSV BIP 112](https://bips.dev/112/) • [MTP BIP 113](https://bips.dev/113/) • [Taproot BIP 341](https://bips.dev/341/) • [Tapscript BIP 342](https://bips.dev/342/) • [PSBT BIP 174](https://bips.dev/174/) • [Taproot PSBT BIP 371](https://bips.dev/371/) • [Core testmempoolaccept](https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/testmempoolaccept/) • [scure-btc-signer](https://github.com/paulmillr/scure-btc-signer)

## 6. Rozhraní, soukromí a odolnost
Povolit pouze loopback se správným Host a Origin. Žádné obecné RPC, zadávání privátních klíčů, hlavní síť ani libovolná cílová adresa. Statické soubory omezené na veřejný adresář, CSP bez vzdálených zdrojů. GET čte veřejný stav. POST přijímá omezené akce s ID sejfu, verzí stavu a explicitní volbou. Mutace serializovat. Oddělit přípravu, trvalé uložení a odeslání. Po pádu znovu dohledat známé TXID. Odeslat znovu jen stejnou transakci. Žádná citlivá data v logu. Export chránit jako citlivý, i když neobsahuje klíče. Kontrolní součet není důkaz původu. Srovnávat se známým sejfem a ověřit proti uzlu.

## 7. Přejímka a rizika
- Core odmítne předčasné výběry, nesprávné podpisy a dvojí útratu. Potvrdí každou oprávněnou cestu ve vlastním scénáři. Výše výstupu souhlasí po odečtení poplatků. Ověřit i výběr obou po roce.
- Ověřit restart, neaktivitu, vypnutí heartbeat, přepínání sejfů, špatnou zálohu, import, práci bez klíče služby a režim kontaktu. V prohlížeči ověřit založení až po výběr, historii, mobil a desktop.
- Produktové metriky pro uživatelské testy jsou čas do ověřené zálohy, počet chybných výběrů a dokončení obnovy bez podpory. Nesbírat vzdálenou telemetrii.
- Před reálným provozem musí vzniknout samostatné klientské podpisy, fyzicky oddělená zařízení, ověřitelná registrace politiky na displeji peněženky, autentizovaný přenos záloh, nacvičená obnova bez poskytovatele, potvrzení doručení před vkladem, monitoring reorganizací a konfliktů, dlouhodobý plán poplatků, řešení ztracené zálohy a zrušení dědického plánu. Nutný nezávislý audit, test s konkrétním firmwarem a právní posouzení. [Dokumentace Trezoru](https://docs.trezor.io/trezor-firmware/common/bitcoin-signing.html) sama nedokládá podporu těchto listů. Nikdy neslibovat obnovu pouze ze seedu nebo ochranu před spoluprací vlastníka se službou.

## 8. Druhá iterace po vyzkoušení
[Apple HIG pro tlačítka](https://developer.apple.com/design/human-interface-guidelines/buttons) a [rozvržení](https://developer.apple.com/design/human-interface-guidelines/layout) vedly k větším cílům, oddělení potvrzení od zrušení a přepracování mobilních panelů. Z [domovské obrazovky Revolutu](https://www.revolut.com/blog/post/discover-rev-9-0/) vycházejí rychlé akce pod zůstatkem. Přepínač sejfu zůstává na stejném místě i v historii. Částka se na žádost skryje v přehledu. Klepnutí na kontakt otevírá přímý přechod do jeho role. Barva nikdy sama neurčuje přístup.

Test na 390 px odhalil zdvojený ovladač importu a zavádějící zaokrouhlení prvního milníku na osm dní. Úprava ukazuje dny, hodiny či minuty a ponechává rozhodnutí na uzlu. Potvrzení výběru obsahuje příjemce, čistý výstup a způsob podpisu. Po ztrátě indexu jde obnovit neutracený sejf z balíčku na stejném řetězci s původním klíčem kontaktu. Automatická aktivace se při rekonstrukci záměrně nezapíná bez znalosti poslední kontroly.

## 9. Společný čas a dokončení plánu
Před posunem ukázat nové testovací datum a seznam ostatních dotčených sejfů. Rozlišit připomínku, automatickou aktivaci, nově otevřené podpisy a nedostupný stav. Při dlouhém skoku proběhne aktivace průběžně, takže v cíli může být výběr jiného sejfu už otevřený. Konečný stav určuje uzel. Čas se nemá posouvat při pouhém otevření dialogu. Výchozí jméno dalšího sejfu doplnit pořadovým číslem a při shodě názvu ve výběru ukázat začátek identifikátoru. Po výběru nahradit výzvu k záloze potvrzením a historií.
