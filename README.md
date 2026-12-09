# Kérdéskereső – Orvosbiológiai méréstechnika

Írj be egy szót vagy mondatot, és a találati listában (Google-szerűen) megjelennek a hozzá kapcsolódó kérdések témakörrel. Rákattintasz egy találatra, és megnyílik a válasz.

- **Keresés:** ékezet- és kisbetű-független, ragozott alakokra is talál (pl. „membránon” → „membrán”), elgépelést javasol („Úgy értetted…”), szinonimákat is ismer (pl. „tenzométer” → nyúlásmérő).
- **Javaslatok gépelés közben:** kérdések és témakörök; ↑/↓ + Enter, a `/` gomb a keresőmezőre ugrik. A legutóbbi keresések megmaradnak.
- **Szűrők:** pakli (rövid / számolás / leíró) és témakör.
- **Képletek:** valódi LaTeX-megjelenítés (KaTeX), törtekkel, indexekkel, mértékegységekkel – nincs `h_1`-szerű szöveg.
- Teljesen statikus, a böngészőben fut, nincs szerver, nincs hálózati hívás (a KaTeX CSS + betűtípusok a repóban vannak).

## Megnyitás
GitHub Pages: *Settings → Pages → Deploy from a branch → `main` / `(root)`*, a cím: `https://<felhasználó>.github.io/doddddddd/`.
Helyben: `python3 -m http.server` a mappában, majd `http://localhost:8000`.

## Szerkesztés
Az adat a `data/cards.json` (kérdés `q`, témakör `t`, válasz `a`). A válasz jelölése: `[[képlet]]` kiemelt, `{{képlet}}` sorban, `##eredmény##`, `_{index}`, `^{kitevő}`, `**félkövér**`, ` ¶ ` új bekezdés.
Módosítás után:

```
npm install
npm run build      # átírja az assets/data.js-t (LaTeX-konverzió + KaTeX-render)
```

Fájlok: `index.html`, `assets/app.js` (kereső), `assets/style.css`, `assets/data.js` (generált), `tools/build.js` (építő).

## Rajzos kérdések és automatikus frissítés

- A 31 rajzos kérdés külön forrása: `data/draw-cards.json` (válasz + `fig` útvonal), az ábrák az `assets/figs/` mappában vannak (SVG). A `tools/build.js` összefűzi őket a többi kártyával.
- A főképernyős app **hálózat-előszörös**: a `sw.js` minden megnyitáskor a legfrissebb fájlt kéri le, offline a mentett példányt adja. Emellett az app minden előtérbe lépéskor ellenőrzi a `version.json`-t, és újratölt, ha új a verzió.
- Minden módosítás után futtasd: `node tools/build.js` (ez frissíti a `version.json`-t is), majd commit + push.
