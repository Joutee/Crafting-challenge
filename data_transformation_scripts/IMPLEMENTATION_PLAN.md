# Příprava Minecraft 1.21.4 — implementační plán

Historický plán první datové přípravy. Aktuální schéma s `REQUIRES.positions` popisuje [README](README.md).

Specifikace: zadání uživatele v této relaci a kořenový `AGENTS.md`.
Implementace probíhá přímo v dodaném pracovním adresáři, bez commitů a bez
zásahů do existujících dat uživatele. Výstupem jsou soubory, nikoli běžící DB.

Architektura: samostatné Python CLI pro stažení, transformaci a nezávislou
kontrolu CSV; společné definice cest a schémat. Pouze Pillow jako závislost.

- [x] Stažení: `download_data.py`, `common.py`. Zachovat pět originálních souborů,
  ověřovat manifest, bezpečně rozbalovat ZIP, kontrolovat verzi. Ověření:
  skutečné stažení a opakované použití cache, test odmítnutí poškozené cache.
- [x] Transformace: `transform_data.py`. Nejdříve testy `test_pipeline.py`
  pro množství shaped/shapeless, alternativy, vnořené tagy a chybné vstupy;
  pak implementace. Tagy jsou samostatné skupiny; syntetická ID jsou SHA-256
  množiny členů dle zadání. JSON uchovává pattern a komponenty.
- [x] Validace: `validate_data.py`. Kontrola skutečně zapsaných CSV vůči raw
  zdrojům, referencí, množství, tagů, PNG, očekávaných počtů a čtyř receptů.
  Testy poškozených CSV a podporovaného receptu ověří nenulový návratový kód.
- [x] Orchestrace a dokumentace: `run_pipeline.py`, `requirements.txt`,
  `README.md`, opakovatelně vytvářený `import_guide.md`; aktualizovat `AGENTS.md`.
- [x] Spustit celou pipeline dvakrát, porovnat hashe CSV a ikon, spustit testy,
  prohlédnout změny a report. Neo4j nespouštět ani se k němu nepřipojovat.

Rizikové případy: vnější/alternativní seznam, mezery a `#` v patternu,
cyklické/chybějící tagy, bool místo integer, poškozená či prázdná PNG,
neplatný podporovaný recept nesmí přejít do skipped reportu.

## Záznam ověření

- Kompletní pipeline skutečně stažena, transformována a validována.
  Všechna očekávaná čísla souhlasí; 22 validačních kontrol, žádná chyba.
- `python -m unittest discover -s data_transformation_scripts -v`: 13 testů
  prošlo, včetně izolovaných CLI testů poškozených dat.
- `python data_transformation_scripts/verify_repeatability.py`: dva běhy,
  všech 1395 sledovaných souborů shodných, provenience stažení nezměněna.
- Nezávislá read-only code review našla porovnávání JSON ignorující rozdíl
  `1` / `true`. Regresní test obou JSON sloupců nejprve selhal, po opravě
  kanonického porovnání je zelený; reviewer opravu znovu ověřil.
- Neo4j nebylo spuštěno, importní příkazy nebyly provedeny proti databázi.
  Zůstávají hranice modelu popsané v README a návodu.
