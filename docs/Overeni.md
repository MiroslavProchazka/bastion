# Bastion • protokol o ověření
22. prosince 2026 | macOS arm64 | Node.js 26.13.0 | Bitcoin Core 32.1

**Verdikt.** Zkušební aplikace na jednom Macu prošla 46 automatickými testy (22. 12. 2026, po auditu). Jde o vývojovou síť regtest, mince nemají hodnotu. Zkouška nedokládá bezpečnost úschovy skutečného majetku. Nálezy a provedené opravy popisuje [Audit.md](Audit.md).

## Rychlá reprodukce
1. Rozbal balíček pro Apple Silicon a otevři složku `bastion-app`. Sousední složka `core` obsahuje program pro ověřování bloků.
2. S Node.js 22 nebo novějším spusť `npm test`. Testy vytvoří oddělené dočasné adresáře a vlastní uzly. Potřebují volné místní porty 18787, 28753 a 38787. Skutečné sejfy uživatele do nich nevstupují. Testovací data zůstávají v dočasné složce systému.
3. Pro ruční průchod spusť `Bastion.command` nebo `npm start`. V [aplikaci](http://127.0.0.1:8786/) vytvoř tři různé sejfy. Pro samostatnou zkoušku vypni kontrolu aktivity. Každý sejf aktivuj až před jeho vlastní zkouškou. Jedním výběrem utratíš celý výstup.
4. V prvním sejfu po 7 dnech podepiš společně. Ve druhém po 30 dnech vyber jako vlastník. U třetího stáhni balíček a dopis. V režimu kontaktu načti soubor, porovnej otisk, aktivuj a vyber po 365 dnech. Na obrazovce Důkaz zkontroluj tři různé identifikátory a potvrzení konečného výstupu.
5. U výchozího vkladu 42 000 000 sat je výsledkem 41 999 000 sat. Dva poplatky činí po 500 sat. Dalších 500 sat za vytvoření vkladu hradí zkušební zdroj. V hotovém sejfu je zůstatek nula, výběr lze dohledat.

## Co kontroluje uzel

| Zkouška | Očekávaný a pozorovaný výsledek |
| --- | --- |
| Zámek obou podpisů | O jednu sekundu před dosažením 1182 jednotek času Core výběr odmítá. Na hranici oba podpisy stačí. Samotný vlastník ani samotný kontakt touto cestou neprojde. |
| Samostatný vlastník | Po 5063 jednotkách se přidá druhá cesta. První trvá. |
| Samostatný kontakt | Po 61594 jednotkách se přidá třetí cesta. První dvě trvají. |
| Zkrácená lhůta a pokus utratit výstup znovu | Core obojí odmítá. U každé větve se testuje hranice z obou stran a pravidla podpisu. |
| PSBT, předem podepsaná aktivace | Uzel načte podpisové podklady. Společně kontroluje vklad a navazující aktivaci před odesláním vkladu. Po restartu lze odvysílat připravenou aktivaci bez nového podpisu služby. |
| Neaktivita | Potvrzení obnoví interval. Bez odpovědi se po dodatečných 7 dnech aktivace odešle. Vypnutá kontrola se sama nespustí. |
| Čas více sejfů | Krátký krok o 13 s i následující sekundu dosáhne přesného cíle. Při dlouhém skoku se další sejf aktivuje po cestě. Předpověď v dialogu odpovídá výsledku. |
| Obnova po ztrátě indexu | Po oddělení indexu i klíče vlastníka jde z původního řetězce, souboru a místního klíče kontaktu obnovit neaktivní i aktivovaný výstup. Cesta vlastníka selže, kontakt po roce uspěje. |
| Poškozená data | Vadný formát, pokus podstrčit další pole, změněná síť nebo transakce neprojdou kontrolou. Neověřitelný výstup zablokuje akce jen svého sejfu. |
| Dvě karty, webová vrstva a restart | Dvě současná založení se stejnou verzí vytvoří jeden sejf. Cizí původ zápisu je odmítnut. Restart zachová ověření. Opakované načtení stavu nic nemění. |

Jednotka relativního času má 512 sekund podle [BIP 68](https://bips.dev/68/). Uzel po skoku vytváří další bloky. Kalendářní datum je orientační. Podrobnosti, odkazy ke konkurenci a požadavky na ostrou verzi obsahuje [zadání](Zadani.md).

## Ruční kontrola a iterace

- V prohlížeči na šířkách 320, 390, 1440 a 1920 px jsem ověřil různé stavy rozhraní. Na mobilním rozložení prošlo založení, načtení souboru, aktivace kontaktem, výběr po roce i samostatný průchod přes neaktivitu ke společnému výběru. Testované bylo zúžené okno prohlížeče, nikoli fyzický iPhone.
- Po testu jsem opravil zaokrouhlení dnů, odstranil opakovanou volbu importu, zvýraznil příjemce a doplnil kontakt. Při posunu o rok dialog ohlásil aktivaci jiného sejfu. Po posunu byl tento sejf 268. den od aktivace se dvěma dostupnými cestami. U utraceného výstupu se teď ukáže historie místo výzvy k záloze.
- Hermes se podílel na modulu obnovy, dopisu, náhledu dopadu času, testech a samostatné revizi protokolu. Zadané označení `nbeast/big` služba odmítla. Použitá konfigurace byla `custom:beast`, model `beast/big` s volbou `--reasoning ultra`. Volba je doložena při spuštění, vnitřní režim poskytovatele nelze nezávisle změřit.
- Revize vedla k pěti změnám. Krátké posuny ověřují přesný medián, zásoba testovacích výstupů se připraví předem, čtení přehledu nic neodesílá, chybějící klíč vyvolá srozumitelnou chybu a porucha jednoho výstupu nezastaví ostatní. Přepínač pro vlastní skripty v knihovně byl ověřen vůči místním typům. Testy používají skutečný uzel.

## Původ a hranice důvěry

SHA-256 staženého arm64 archivu Bitcoin Core byl `cd3dcdacb4ff861e862b2d7df4786ecef66472e2468dca1673a70dd761e064e7`. Shodoval se se seznamem [Bitcoin Core](https://bitcoincore.org/bin/bitcoin-core-32.1/SHA256SUMS) a seznamy sestavení [fanquake](https://github.com/bitcoin-core/guix.sigs/blob/main/32.1/fanquake/all.SHA256SUMS) a [achow101](https://github.com/bitcoin-core/guix.sigs/blob/main/32.1/achow101/all.SHA256SUMS). Podpisy PGP nebyly nezávisle ověřeny. Otisk platí pro původní archiv Core, nikoli pro ZIP aplikace.

Oba účastníky ovládá jeden uživatel Macu. Klíče nejsou hardwarově oddělené. Balíček může spustit odpočet a patří do chráněného úložiště. Neposílej ho do chatu. Ztrátu celého počítače tento scénář neřeší. Není zapojená veřejná síť Testnet4, hlavní síť, nepřetržité hlídání, e-mail, právní ověření ani externí audit. Aplikace se nehodí k uložení skutečných bitcoinů.
