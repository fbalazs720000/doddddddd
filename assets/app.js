/* Kérdéskereső – teljesen a böngészőben fut, nincs szerver, nincs hálózati hívás.
 * Adat: window.DATA (assets/data.js, a tools/build.js készíti a data/cards.json-ból). */
(function () {
  "use strict";
  const D = window.DATA, $ = s => document.querySelector(s);
  const app = $("#app"), view = $("#view"), inp = $("#q"), sug = $("#sug"), clr = $("#clr"), sf = $("#sf");
  const DECK = {}; D.decks.forEach(d => (DECK[d.id] = d));
  const DECK_SHORT = { rovid: "Rövid", szamolas: "Számolás", leiro: "Leíró" };
  const BY = {}; D.cards.forEach(c => (BY[c.id] = c));

  /* ---------- szövegkezelés ---------- */
  const MARK = /[\u0001-\u0004]/g;
  function fold(s) {                      // ékezet- és kisbetű-független, hossztartó
    let o = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i], b = ch.normalize("NFD")[0] || ch;
      o += b.toLowerCase()[0];
    }
    return o;
  }
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const tokensOf = f => f.match(/[a-z0-9]+/g) || [];
  function mark2html(s) {                 // az index-jelölők → <sub>/<sup>
    return s.replace(/\u0001/g, "<sub>").replace(/\u0002/g, "</sub>").replace(/\u0003/g, "<sup>").replace(/\u0004/g, "</sup>");
  }
  function balance(s) {                   // a vágás miatt árván maradt jelölők törlése
    const open = { "\u0001": "\u0002", "\u0003": "\u0004" }, close = { "\u0002": 1, "\u0004": 1 };
    let out = "", st = [];
    for (const ch of s) {
      if (open[ch]) { st.push([ch, out.length]); out += ch; }
      else if (close[ch]) {
        if (st.length && open[st[st.length - 1][0]] === ch) { st.pop(); out += ch; }
      } else out += ch;
    }
    for (let i = st.length - 1; i >= 0; i--) out = out.slice(0, st[i][1]) + out.slice(st[i][1] + 1);
    return out;
  }

  /* ---------- index ---------- */
  const vocab = new Map();                // összes (hajtogatott) szó → {form, n}
  const SYN = [["ecg", "ekg"], ["tenzo", "nyulasmero", "gf", "gauge"], ["strain", "nyulasmero"], ["gauge", "gf"], ["doppler", "ultrahang"], ["oximet", "oximetria", "pulzoximeter"],
    ["pulsoxi", "pulzoximeter", "pulzoximetria"], ["pacemaker", "szivritmus"], ["szivritmus", "pacemaker"], ["ritmusszabalyoz", "pacemaker"], ["blood", "ver"], ["pressure", "nyomas"],
    ["defib", "defibrillator"], ["mrt", "mri"], ["rontgen", "rtg"], ["kapacit", "kondenzator"], ["ellenallas", "rezisztencia"], ["frekvencia", "hullamhossz"]];
  const synOf = t => { const o = []; SYN.forEach(r => { if (t.length >= 3 && (t === r[0] || (t.length >= 4 && r[0].startsWith(t)) || (t.length >= r[0].length && t.startsWith(r[0])))) o.push(...r.slice(1)); }); return o; };
  D.cards.forEach(c => {
    const qf = fold(c.q), tf = fold(c.t);
    const plain = c.s.replace(MARK, " ") + " " + c.s.replace(MARK, "") + " " + c.x;
    const af = fold(plain);
    c._q = qf; c._t = tf; c._a = af;
    c._qt = [...new Set(tokensOf(qf))]; c._tt = [...new Set(tokensOf(tf))]; c._at = [...new Set(tokensOf(af))];
    c._hasF = c.h.indexOf("katex") >= 0;
    const orig = (c.q + " " + c.t + " " + c.s.replace(MARK, " ")).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    orig.forEach(w => { const k = fold(w); const v = vocab.get(k); if (v) v.n++; else vocab.set(k, { form: w, n: 1 }); });
  });
  const vocabKeys = [...vocab.keys()];

  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function fuzzy(t) {                     // elgépelések: legfeljebb 1–2 betű eltérés
    if (t.length < 4) return [];
    const max = t.length >= 8 ? 2 : 1, out = [];
    for (const k of vocabKeys) if (k !== t && lev(t, k, max) <= max) out.push(k);
    return out.sort((a, b) => vocab.get(b).n - vocab.get(a).n).slice(0, 4);
  }

  /* ---------- keresés ---------- */
  function matchW(qt, list) {             // a kérdés-szó legjobb találata egy szólistában (0..1)
    let best = 0;
    for (const w of list) {
      if (w === qt) return 1;
      if (qt.length >= 2 && w.startsWith(qt)) best = Math.max(best, 0.72);
      else if (w.length >= 4 && qt.length > w.length && qt.startsWith(w)) best = Math.max(best, 0.6);
      else if (qt.length >= 5 && w.length >= 5) {
        let i = 0; while (i < qt.length && i < w.length && qt[i] === w[i]) i++;
        if (i >= 5 && i >= Math.min(qt.length, w.length) - 2) best = Math.max(best, 0.45);
      }
    }
    return best;
  }
  const W = { q: 6, t: 3, a: 1.6 };
  function parse(query) {
    const f = fold(query.trim());
    const toks = tokensOf(f);
    const alts = toks.map(t => {
      const a = [{ t, w: 1 }];
      synOf(t).forEach(s => a.push({ t: s, w: 0.8 }));
      return a;
    });
    return { f, toks, alts };
  }
  function expandFuzzy(P) {               // csak ha egy szóra semmi sem talál
    P.toks.forEach((t, i) => {
      const hit = D.cards.some(c => matchW(t, c._qt) || matchW(t, c._tt) || matchW(t, c._at));
      if (!hit) fuzzy(t).forEach(k => P.alts[i].push({ t: k, w: 0.55 }));
    });
  }
  function score(c, P, relaxed) {
    let total = 0, matched = 0;
    for (let i = 0; i < P.toks.length; i++) {
      let s = 0;
      for (const a of P.alts[i]) {
        const sq = matchW(a.t, c._qt) * W.q, st = matchW(a.t, c._tt) * W.t, sa = matchW(a.t, c._at) * W.a;
        s = Math.max(s, (sq + st + sa) * a.w);
      }
      if (s > 0) { matched++; total += s; }
    }
    if (!matched || (!relaxed && matched < P.toks.length)) return 0;
    if (P.f.length >= 3) {
      if (c._q.includes(P.f)) total += 9;
      else if (c._a.includes(P.f)) total += 3.5;
      if (c._q.startsWith(P.f)) total += 3;
    }
    if (relaxed) total *= matched / P.toks.length * 0.6;
    return total - c.q.length / 800;
  }
  function search(query, opt) {
    const P = parse(query);
    if (!P.toks.length) return { P, list: [], relaxed: false };
    expandFuzzy(P);
    let list = D.cards.map(c => ({ c, s: score(c, P, false) })).filter(x => x.s > 0);
    let relaxed = false;
    if (!list.length && P.toks.length > 1) {
      list = D.cards.map(c => ({ c, s: score(c, P, true) })).filter(x => x.s > 0); relaxed = true;
    }
    list.sort((a, b) => b.s - a.s || a.c.id - b.c.id);
    return { P, list, relaxed };
  }
  function didYouMean(query) {
    const P = parse(query); let changed = false;
    const out = P.toks.map(t => {
      const hit = D.cards.some(c => matchW(t, c._qt) || matchW(t, c._tt) || matchW(t, c._at));
      if (hit) return t;
      const f = fuzzy(t)[0];
      if (f) { changed = true; return vocab.get(f).form; }
      return t;
    });
    return changed ? out.join(" ") : "";
  }

  /* ---------- kiemelés + részlet ---------- */
  function matchers(P) {
    const m = []; P.alts.forEach(al => al.forEach(a => { if (a.t) m.push(a.t); }));
    return [...new Set(m)];
  }
  function ranges(f, ms) {                // [start,end) a hajtogatott szövegben, szóhatártól szóvégig
    const r = []; const re = /[a-z0-9]+/g; let m;
    while ((m = re.exec(f))) {
      const w = m[0];
      if (ms.some(q => w === q || (q.length >= 2 && w.startsWith(q)) || (w.length >= 4 && q.length > w.length && q.startsWith(w)))) r.push([m.index, m.index + w.length]);
    }
    return r;
  }
  function hl(text, ms) {                 // text: jelölőkkel; kimenet: biztonságos HTML
    const clean = text;
    const f = fold(clean).replace(/[\u0001-\u0004]/g, " ");
    const rs = ranges(f, ms);
    let out = "", p = 0;
    rs.forEach(([a, b]) => { out += esc(clean.slice(p, a)) + "<mark>" + esc(clean.slice(a, b)) + "</mark>"; p = b; });
    out += esc(clean.slice(p));
    return mark2html(out);
  }
  function snippet(c, ms) {
    const s = c.s, f = fold(s).replace(/[\u0001-\u0004]/g, " ");
    const rs = ranges(f, ms);
    const LEN = 210;
    let a = 0;
    if (rs.length) {
      a = Math.max(0, rs[0][0] - 55);
      while (a > 0 && /[a-z0-9\u0001-\u0004]/i.test(s[a - 1])) a--;
    }
    let b = Math.min(s.length, a + LEN);
    while (b < s.length && /[a-z0-9\u0001-\u0004]/i.test(s[b])) b++;
    let part = balance(s.slice(a, b));
    const pf = fold(part).replace(/[\u0001-\u0004]/g, " ");
    const prs = ranges(pf, ms);
    let out = "", p = 0;
    prs.forEach(([x, y]) => { out += esc(part.slice(p, x)) + "<mark>" + esc(part.slice(x, y)) + "</mark>"; p = y; });
    out += esc(part.slice(p));
    return (a > 0 ? "… " : "") + mark2html(out) + (b < s.length ? " …" : "");
  }

  /* ---------- állapot / útvonal ---------- */
  let route = { v: "home" }, shown = 10;
  function parseHash() {
    const h = location.hash.replace(/^#/, "") || "/";
    const [path, qs] = h.split("?"); const sp = new URLSearchParams(qs || "");
    let m;
    if ((m = /^\/k\/(\d+)$/.exec(path))) return { v: "card", id: +m[1], q: sp.get("q") || "" };
    if (path === "/s") return { v: "res", q: sp.get("q") || "", t: sp.get("t") || "", d: sp.get("d") || "" };
    return { v: "home" };
  }
  function resHash(q, t, d) {
    const sp = new URLSearchParams(); if (q) sp.set("q", q); if (t) sp.set("t", t); if (d) sp.set("d", d);
    return "#/s?" + sp.toString();
  }
  function go(h) { if (location.hash === h) onRoute(); else location.hash = h; }

  /* ---------- előzmények ---------- */
  const HKEY = "kk-hist";
  const getHist = () => { try { return JSON.parse(localStorage.getItem(HKEY) || "[]"); } catch (e) { return []; } };
  function pushHist(q) {
    q = q.trim(); if (!q) return;
    try { const h = getHist().filter(x => x !== q); h.unshift(q); localStorage.setItem(HKEY, JSON.stringify(h.slice(0, 8))); } catch (e) {}
  }
  function delHist(q) { try { localStorage.setItem(HKEY, JSON.stringify(getHist().filter(x => x !== q))); } catch (e) {} }

  /* ---------- nézetek ---------- */
  const icoSearch = '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const icoClock = '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const icoDoc = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M7 3h7l5 5v13H7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M14 3v5h5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const icoFolder = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M3 6h7l2 2h9v11H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

  function setView(v) { app.dataset.view = v; }
  function homeView() {
    setView("home"); inp.value = ""; clr.hidden = true;
    const tries = ["Fick-törvény", "nyúlásmérő", "defibrillátor energia", "pulzoximetria", "EKG elvezetések", "Doppler", "mikrosokk", "mintavételezés"];
    view.innerHTML =
      '<div class="home-wrap"><h2>Témakörök</h2><div class="chips">' +
      D.topics.map(t => '<a class="chip" href="' + resHash("", t.name, "") + '">' + esc(t.name) + ' <small>' + t.n + '</small></a>').join("") +
      '</div><h2>Próbáld ki</h2><div class="chips try">' +
      tries.map(t => '<a class="chip" href="' + resHash(t, "", "") + '">' + icoSearch + " " + esc(t) + "</a>").join("") + "</div></div>";
    document.title = "Kérdéskereső – Orvosbiológiai méréstechnika";
  }

  function resultsView(r) {
    setView("res"); inp.value = r.q; clr.hidden = !r.q;
    const t0 = performance.now();
    let all, P, relaxed = false;
    if (r.q.trim()) { const S = search(r.q); all = S.list; P = S.P; relaxed = S.relaxed; }
    else { all = D.cards.filter(c => !r.t || c.t === r.t).map(c => ({ c, s: 0 })); P = parse(""); }
    const ms = matchers(P);
    const byTopic = {}, byDeck = {};
    all.forEach(x => { byDeck[x.c.d] = (byDeck[x.c.d] || 0) + (!r.t || x.c.t === r.t ? 1 : 0); byTopic[x.c.t] = (byTopic[x.c.t] || 0) + (!r.d || x.c.d === r.d ? 1 : 0); });
    let list = all.filter(x => (!r.t || x.c.t === r.t) && (!r.d || x.c.d === r.d));
    if (!r.q.trim()) list.sort((a, b) => a.c.d.localeCompare(b.c.d) || a.c.id - b.c.id);
    const ms_t = Math.max(1, Math.round(performance.now() - t0)) / 1000;

    let h = '<div class="tools" role="tablist">' +
      tab("", "Mind", all.filter(x => !r.t || x.c.t === r.t).length, r) +
      D.decks.map(d => tab(d.id, d.icon + " " + (DECK_SHORT[d.id] || d.name), byDeck[d.id] || 0, r)).join("") + "</div>";
    const tl = Object.keys(byTopic).sort((a, b) => byTopic[b] - byTopic[a]);
    if (tl.length > 1 || r.t) {
      h += '<div class="topics">' + (r.t ? '<a class="chip on" href="' + resHash(r.q, "", r.d) + '">' + esc(r.t) + ' ✕</a>' :
        tl.map(t => '<a class="chip" href="' + resHash(r.q, t, r.d) + '">' + esc(t) + " <small>" + byTopic[t] + "</small></a>").join("")) + "</div>";
    }
    if (!list.length) {
      const dym = r.q.trim() ? didYouMean(r.q) : "";
      h += '<div class="empty"><h2>Nincs találat' + (r.q ? ' erre: „' + esc(r.q) + '”' : "") + "</h2>" +
        (dym ? '<p>Úgy értetted: <a href="' + resHash(dym, r.t, r.d) + '"><b>' + esc(dym) + "</b></a>?</p>" : "") +
        "<p>Próbálj rövidebb vagy általánosabb kifejezést, vagy válassz témakört.</p>" +
        '<div class="chips">' + D.topics.map(t => '<a class="chip" href="' + resHash("", t.name, "") + '">' + esc(t.name) + "</a>").join("") + "</div></div>";
    } else {
      h += '<div class="stat">' + (r.q.trim() ? "Kb. " : "") + list.length + " találat" + (r.q.trim() ? " (" + ms_t.toFixed(3).replace(".", ",") + " mp)" : "") + (r.t && !r.q.trim() ? " – " + esc(r.t) : "") + "</div>";
      if (relaxed) h += '<div class="notice">Nincs olyan kérdés, amelyben minden keresőszó szerepel – ezek a leginkább hasonlók.</div>';
      if (r.q.trim()) { const dym = didYouMean(r.q); if (dym && list.length < 3) h += '<div class="notice">Úgy értetted: <a href="' + resHash(dym, r.t, r.d) + '"><b>' + esc(dym) + "</b></a>?</div>"; }
      h += '<div id="list">' + list.slice(0, shown).map(x => item(x.c, ms, r)).join("") + "</div>";
      if (list.length > shown) h += '<button class="more" id="more">További találatok (' + (list.length - shown) + ")</button>";
    }
    view.innerHTML = h;
    const more = $("#more");
    if (more) more.onclick = () => { shown += 10; resultsView(r); };
    document.title = (r.q || r.t || "Keresés") + " – Kérdéskereső";
  }
  function tab(id, label, n, r) {
    return '<a class="tab' + (r.d === id ? " on" : "") + '" role="tab" href="' + resHash(r.q, r.t, id) + '">' + label + " <small>" + n + "</small></a>";
  }
  function item(c, ms, r) {
    const d = DECK[c.d];
    return '<a class="res-item" href="#/k/' + c.id + (r.q ? "?q=" + encodeURIComponent(r.q) : "") + '">' +
      '<div class="crumb"><span class="path">' + esc(c.t) + " › " + d.icon + " " + esc(DECK_SHORT[c.d] || d.name) + "</span>" + (c._hasF ? '<span class="tag">∑ képlet</span>' : "") + "</div>" +
      "<h3>" + hl(c.q, ms) + '</h3><div class="snip">' + snippet(c, ms) + "</div></a>";
  }

  function related(c) {
    const qs = new Set(c._qt.concat(c._tt)); const as = new Set(c._at);
    return D.cards.filter(o => o.id !== c.id).map(o => {
      let s = o.t === c.t ? 1.2 : 0;
      o._qt.forEach(w => { if (w.length > 3 && qs.has(w)) s += 2; });
      let k = 0; o._at.forEach(w => { if (w.length > 4 && as.has(w)) k++; });
      return { o, s: s + Math.min(3, k / 12) };
    }).filter(x => x.s > 1.1).sort((a, b) => b.s - a.s).slice(0, 6).map(x => x.o);
  }
  function cardView(r) {
    const c = BY[r.id];
    if (!c) return homeView();
    setView("card");
    if (r.q) { inp.value = r.q; clr.hidden = false; } else { inp.value = ""; clr.hidden = true; }
    const d = DECK[c.d], rel = related(c);
    const sameTopic = D.cards.filter(x => x.t === c.t);
    const idx = sameTopic.findIndex(x => x.id === c.id), next = sameTopic[(idx + 1) % sameTopic.length];
    view.innerHTML =
      '<article class="answer"><button class="back" id="back">← Vissza a találatokhoz</button>' +
      '<div class="crumb" style="margin-top:8px"><a class="path" href="' + resHash("", c.t, "") + '">' + esc(c.t) + "</a> › <span>" + d.icon + " " + esc(d.name) + "</span></div>" +
      "<h1>" + esc(c.q) + "</h1>" +
      '<div class="card abody">' + c.h + "</div>" +
      '<div class="acts"><button class="btn" id="cp">🔗 Link másolása</button>' +
      (next && next.id !== c.id ? '<a class="btn" href="#/k/' + next.id + '">Következő a témakörben →</a>' : "") + "</div>" +
      (rel.length ? '<section class="related"><h2>Kapcsolódó kérdések</h2>' + rel.map(o => '<a class="rel" href="#/k/' + o.id + (r.q ? "?q=" + encodeURIComponent(r.q) : "") + '">' + esc(o.q) + "<small>" + esc(o.t) + "</small></a>").join("") + "</section>" : "") +
      "</article>";
    $("#back").onclick = () => { if (backOK) history.back(); else go(resHash(r.q, r.q ? "" : c.t, "")); };
    $("#cp").onclick = e => { try { navigator.clipboard.writeText(location.href); e.target.textContent = "✓ Másolva"; setTimeout(() => (e.target.textContent = "🔗 Link másolása"), 1500); } catch (x) {} };
    document.title = c.q + " – Kérdéskereső";
    window.scrollTo(0, 0);
  }

  let backOK = false;                     // volt-e az oldalon belüli navigáció (history.back biztonságos)
  function onRoute() {
    const prev = route; route = parseHash();
    if (route.v === "res" && (prev.v !== "res" || prev.q !== route.q || prev.t !== route.t)) shown = 10;
    if (route.v === "res") resultsView(route); else if (route.v === "card") cardView(route); else homeView();
    if (route.v !== "card") window.scrollTo(0, 0);
    closeSug();
  }
  window.addEventListener("hashchange", () => { backOK = true; onRoute(); });

  /* ---------- javaslatok (automatikus kiegészítés) ---------- */
  let sugItems = [], sugOn = -1;
  function closeSug() { sug.hidden = true; sugOn = -1; sugItems = []; }
  function renderSug() {
    const q = inp.value.trim();
    let items = [], html = "";
    if (!q) {
      getHist().forEach(h => items.push({ k: "hist", q: h }));
    } else {
      const S = search(q); const P = S.P, ms = matchers(P);
      const topics = D.topics.filter(t => { const f = fold(t.name); return P.toks.every(w => f.includes(w)) || f.includes(P.f); }).slice(0, 2);
      topics.forEach(t => items.push({ k: "topic", t: t.name, n: t.n }));
      S.list.slice(0, 6).forEach(x => items.push({ k: "card", c: x.c, ms }));
      if (!S.list.length) { const dym = didYouMean(q); if (dym) items.push({ k: "dym", q: dym }); }
    }
    if (!items.length) return closeSug();
    items.forEach((it, i) => {
      if (it.k === "hist") html += (i === 0 ? '<div class="sec">Legutóbbi keresések</div>' : "") + '<div class="it" data-i="' + i + '" role="option">' + icoClock + '<span class="t">' + esc(it.q) + "</span><small data-del=\"" + i + '">törlés</small></div>';
      else if (it.k === "topic") html += (i === 0 ? '<div class="sec">Témakör</div>' : "") + '<div class="it" data-i="' + i + '" role="option">' + icoFolder + '<span class="t">' + esc(it.t) + "</span><small>" + it.n + " kérdés</small></div>";
      else if (it.k === "dym") html += '<div class="it" data-i="' + i + '" role="option">' + icoSearch + '<span class="t">Úgy értetted: <b>' + esc(it.q) + "</b>?</span></div>";
      else html += (i === 0 || items[i - 1].k !== "card" ? '<div class="sec">Kérdések</div>' : "") + '<div class="it" data-i="' + i + '" role="option">' + icoDoc + '<span class="t">' + hl(it.c.q, it.ms) + "</span><small>" + esc(it.c.t) + "</small></div>";
    });
    sugItems = items; sugOn = -1; sug.innerHTML = html; sug.hidden = false;
  }
  function pick(i) {
    const it = sugItems[i]; if (!it) return;
    if (it.k === "hist" || it.k === "dym") { inp.value = it.q; submit(); }
    else if (it.k === "topic") go(resHash("", it.t, ""));
    else { pushHist(inp.value); go("#/k/" + it.c.id + (inp.value.trim() ? "?q=" + encodeURIComponent(inp.value.trim()) : "")); }
    closeSug();
  }
  function moveSug(d) {
    if (sug.hidden || !sugItems.length) return;
    sugOn = (sugOn + d + sugItems.length) % sugItems.length;
    sug.querySelectorAll(".it").forEach((e, i) => e.classList.toggle("on", i === sugOn));
    const it = sugItems[sugOn]; if (it.k === "hist" || it.k === "dym") inp.value = it.q;
  }
  function submit() {
    const q = inp.value.trim(); closeSug();
    if (!q) return go("#/");
    pushHist(q); go(resHash(q, route.v === "res" ? route.t : "", ""));
  }

  inp.addEventListener("input", () => { clr.hidden = !inp.value; renderSug(); });
  inp.addEventListener("focus", renderSug);
  inp.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (sug.hidden) renderSug(); else moveSug(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveSug(-1); }
    else if (e.key === "Escape") { closeSug(); inp.blur(); }
    else if (e.key === "Enter" && sugOn >= 0 && !sug.hidden) { e.preventDefault(); const it = sugItems[sugOn]; if (it.k === "card" || it.k === "topic") pick(sugOn); else submit(); }
  });
  sug.addEventListener("mousedown", e => {
    e.preventDefault();
    const del = e.target.closest("[data-del]"); if (del) { delHist(sugItems[+del.dataset.del].q); renderSug(); return; }
    const it = e.target.closest(".it"); if (it) pick(+it.dataset.i);
  });
  document.addEventListener("click", e => { if (!e.target.closest(".search")) closeSug(); });
  sf.addEventListener("submit", e => { e.preventDefault(); submit(); });
  clr.addEventListener("click", () => { inp.value = ""; clr.hidden = true; inp.focus(); renderSug(); });
  $("#rnd").addEventListener("click", () => { const c = D.cards[Math.floor(Math.random() * D.cards.length)]; go("#/k/" + c.id); });
  document.addEventListener("keydown", e => {
    if (e.key === "/" && document.activeElement !== inp && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); inp.focus(); inp.select(); }
  });
  $("#theme").addEventListener("click", () => {
    const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const nx = cur === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = nx;
    try { localStorage.setItem("kk-theme", nx); } catch (e) {}
  });

  $("#foot").textContent = D.cards.length + " kérdés · " + D.topics.length + " témakör · a keresés a böngésződben fut, nincs szerver. Tipp: a „/” gomb a keresőmezőre ugrik.";
  onRoute();
  if (route.v === "home") inp.focus({ preventScroll: true });
})();
