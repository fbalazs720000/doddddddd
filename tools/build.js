#!/usr/bin/env node
/* Adatok építése: data/cards.json  ->  assets/data.js
 * A képleteket (a kártyák saját jelölése: [[...]], {{...}}, ##...##, _{..}, ^{..})
 * LaTeX-re alakítja, és KaTeX-szel HTML-lé rendereli, így a böngészőnek már csak a
 * KaTeX CSS + betűtípusok kellenek (nincs futásidejű könyvtár, nincs hálózat).
 * Használat:  npm i katex && node tools/build.js
 */
const fs = require("fs"), path = require("path");
const katex = require("katex");
const ROOT = path.join(__dirname, "..");
const src = JSON.parse(fs.readFileSync(path.join(ROOT, "data/cards.json"), "utf8"));

/* ---------- LaTeX-konverzió ---------- */
const SUB = "₀₁₂₃₄₅₆₇₈₉₊₋", SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻";
const subMap = {}, supMap = {};
"0123456789+-".split("").forEach((c, i) => { subMap[SUB[i]] = c; supMap[SUP[i]] = c; });
const GREEK = {
  "α":"\\alpha","β":"\\beta","γ":"\\gamma","δ":"\\delta","ε":"\\varepsilon","θ":"\\theta","λ":"\\lambda",
  "ν":"\\nu","π":"\\pi","ρ":"\\rho","σ":"\\sigma","τ":"\\tau","φ":"\\varphi","ω":"\\omega","ℓ":"\\ell",
  "Δ":"\\Delta","Γ":"\\Gamma","Σ":"\\Sigma","Ω":"\\Omega","Φ":"\\Phi"
};
const GREEK_NAME = { "α":"alfa","β":"béta","γ":"gamma","δ":"delta","ε":"epszilon","θ":"théta","λ":"lambda","ν":"nű","π":"pi",
  "ρ":"ró","σ":"szigma","τ":"tau","φ":"fi","ω":"omega","Δ":"delta","Γ":"gamma","Σ":"szumma","Ω":"ohm","µ":"mikro" };
const OPS = { "·":"\\cdot","×":"\\times","=":"=","+":"+","<":"<",">":">","≈":"\\approx","≫":"\\gg","≪":"\\ll","≠":"\\neq","≥":"\\geq","≤":"\\leq",
  "⇒":"\\Rightarrow","→":"\\to","‖":"\\parallel","±":"\\pm","∫":"\\int","∞":"\\infty","∝":"\\propto","≅":"\\cong","~":"\\sim" };
const FUNCS = { ln:"\\ln", lg:"\\lg", cos:"\\cos", sin:"\\sin", tan:"\\tan" };
const ITALIC_WORDS = new Set(["RT", "zF", "AB"]);       // szorzatok: dőlt betűk
const UNIT1 = new Set("VAJCWsmKFHkMnpgLl".split(""));   // szám után egyetlen betű = mértékegység
const L = "A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F";
const wordRe = new RegExp("^[" + L + "µ]+(?:-[" + L + "]+)*");

function braceEnd(s, i) {            // s[i] == '{' → a párja
  let d = 0;
  for (let j = i; j < s.length; j++) { if (s[j] === "{") d++; else if (s[j] === "}") { d--; if (!d) return j; } }
  return -1;
}
function lex(s) {
  const t = []; let i = 0, m;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { while (i < s.length && /\s/.test(s[i])) i++; t.push({ k: "sp" }); continue; }
    if (ch === "_" || ch === "^") {
      const kind = ch === "_" ? "sub" : "sup";
      if (s[i + 1] === "{") { const e = braceEnd(s, i + 1); t.push({ k: kind, inner: s.slice(i + 2, e) }); i = e + 1; continue; }
      if (ch === "_" && (m = new RegExp("^_([" + L + "0-9]+)").exec(s.slice(i)))) { t.push({ k: "sub", inner: m[1] }); i += m[0].length; continue; }
    }
    if (SUB.includes(ch)) { let j = i, v = ""; while (j < s.length && SUB.includes(s[j])) v += subMap[s[j++]]; t.push({ k: "sub", inner: v }); i = j; continue; }
    if (SUP.includes(ch)) { let j = i, v = ""; while (j < s.length && SUP.includes(s[j])) v += supMap[s[j++]]; t.push({ k: "sup", inner: v }); i = j; continue; }
    if ((m = /^\d{1,3}(?: \d{3})+(?!\d)(?:,\d+)?|^\d+(?:,\d+)?/.exec(s.slice(i)))) { t.push({ k: "num", v: m[0] }); i += m[0].length; continue; }
    if ((m = wordRe.exec(s.slice(i)))) {
      let w = m[0]; i += w.length;
      if (s[i] === "̇" && w.length === 1) { t.push({ k: "dot", v: w }); i++; continue; }
      if (w === "kb" && s[i] === ".") { w = "kb."; i++; }
      t.push({ k: "word", v: w }); continue;
    }
    t.push({ k: "sym", v: ch }); i++;
  }
  return t;
}
const isAlpha = x => /[A-Za-z]/.test(x);
function subTex(inner) {            // alsó index tartalma
  let m;
  if (/^[A-Za-z0-9]$/.test(inner)) return inner;
  if ((m = new RegExp("^([" + L + "µ]{2,})(\\d+)$").exec(inner))) return "\\text{" + m[1] + "}" + m[2];
  if (new RegExp("^[" + L + "µ]+$").test(inner)) return "\\text{" + inner + "}";
  if (/^\d+$/.test(inner)) return inner;
  return conv(inner);
}
function conv(src, display) {
  const toks = lex(src), items = [];
  const roman = /\b(II|III)\b/.test(src);                                  // EKG-elvezetések: I, II, III
  const unitMode = /\//.test(src) && !/[=≈<>+Δ]/.test(src) && new RegExp("[" + L + "]{2,}").test(src);
  let inBr = false;
  const prevItem = () => items[items.length - 1];
  let gap = false;                                  // volt-e szóköz az előző elem óta
  const push = (kind, tex, extra) => { const it = Object.assign({ kind, tex, gap }, extra); items.push(it); gap = false; return it; };
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k], p = prevItem();
    switch (tk.k) {
      case "sp": gap = true; break;
      case "num": push("num", tk.v.replace(",", "{,}").replace(/ /g, "\\,")); break;
      case "dot": push("var", "\\dot{" + tk.v + "}", { letter: tk.v }); break;
      case "sub": case "sup": {
        const inner = tk.k === "sub" ? subTex(tk.inner) : (/^[+\-−–]$/.test(tk.inner) ? "+-".includes(tk.inner) ? tk.inner.replace("–", "-") : "-" : conv(tk.inner));
        const sgn = tk.k === "sup" && /^[+\-−–]$/.test(tk.inner);
        if (!p) { items.push({ kind: "var", tex: "{}" + (tk.k === "sub" ? "_" : "^") + "{" + inner + "}" }); break; }
        if (p.letter && /^[HONe]$/.test(p.letter) && (sgn || tk.k === "sub")) p.tex = "\\mathrm{" + p.letter + "}";
        if (p.kind === "text" && sgn) { /* ion: Cl⁻ */ }
        if (p.kind === "num" && tk.k === "sup" && false) {}
        if (p.sup && tk.k === "sup") { p.tex = "{" + p.tex + "}"; }
        p.tex += (tk.k === "sub" ? "_{" : "^{") + inner + "}"; p.sup = tk.k === "sup" || p.sup;
        gap = false; break;
      }
      case "word": {
        let w = tk.v;
        const nx = (() => { for (let j = k + 1; j < toks.length; j++) if (toks[j].k !== "sp") return toks[j]; })();
        if (FUNCS[w]) { push("func", FUNCS[w]); break; }
        const afterNum = p && p.kind === "num" && gap;
        const afterDeg = p && p.kind === "deg";
        if (w === "d" && toks[k + 1] && toks[k + 1].k === "sup" && toks[k + 2] && toks[k + 2].k === "word") { push("var", "\\mathrm{d}", { letter: "d" }); break; }
        if (roman && w === "I") { push("text", "\\text{I}"); break; }
        if (w.length === 1 && isAlpha(w) && (unitMode || inBr)) { push("unit", "\\mathrm{" + w + "}"); break; }
        if (w.length === 1 && (afterNum && UNIT1.has(w) || afterDeg)) { push("unit", "\\mathrm{" + w + "}"); break; }
        if (/^d[xtCVR]$/.test(w) && !afterNum) { push("var", "\\mathrm{d}" + w[1]); break; }
        if (ITALIC_WORDS.has(w)) { push("var", w); break; }
        if (w.length === 1 && isAlpha(w)) { push("var", w, { letter: w }); break; }
        if (w.length === 1) { push("text", "\\text{" + w + "}"); break; }
        if (w[0] === "µ") { push(afterNum ? "unit" : "text", "\\mathrm{\\mu}\\text{" + w.slice(1) + "}"); break; }
        push(afterNum && w.length <= 4 ? "unit" : "text", "\\text{" + w + "}");
        break;
      }
      case "sym": {
        const c = tk.v;
        if (GREEK[c]) {
          const afterNum = p && p.kind === "num" && gap;
          push(c === "Ω" && afterNum ? "unit" : "var", GREEK[c], { letter: null }); break;
        }
        if (c === "–" || c === "−" || c === "-") {
          const pn = p, nn = toks[k + 1] && toks[k + 1].k === "num" ? toks[k + 1] : null;
          const nospace = !gap && toks[k + 1] && toks[k + 1].k !== "sp";
          if (pn && pn.kind === "num" && nospace && nn) { push("op", "\\text{–}"); break; }   // tartomány 10–100
          push("op", "-"); break;
        }
        if (c === "°") { push("deg", "{}^{\\circ}"); break; }
        if (c === "%") { push("pct", "\\%"); break; }
        if (c === "½") { push("num", "\\tfrac12"); break; }
        if (c === "∫") { push("func", "\\int"); break; }
        if (OPS[c]) { push("op", OPS[c]); break; }
        if (c === "(" || c === "[") { if (c === "[") inBr = true; push("open", c); break; }
        if (c === ")" || c === "]") { if (c === "]") inBr = false; push("close", c); break; }
        if (c === "/") { push("slash", "/"); break; }
        if (c === ",") { push("comma", ","); break; }
        if (c === "'" || c === "′") { if (p) p.tex += "'"; break; }
        if (c === "{" || c === "}") { push("op", "\\" + c); break; }
        if (c === "." || c === ":" || c === ";" || c === "!" || c === "?") { push("punct", c); break; }
        if (c === "„" || c === "”" || c === "“") { push("text", "\\text{" + c + "}"); break; }
        push("text", "\\text{" + c + "}");
      }
    }
  }
  /* összefűzés + térközök */
  if (display) { try { const t = fracRender(items); if (t) return t; } catch (e) { /* tartalék: sima összefűzés */ } }
  return joinItems(items);
}
const wordish = it => ["num", "text", "var", "unit", "close", "pct", "deg", "func"].includes(it.kind);
const startish = it => ["num", "text", "var", "unit", "open", "func"].includes(it.kind);
function sep(q, it) {                       // két szomszédos elem közti térköz
  let o = "";
  if (!q) return o;
  if (it.gap && (wordish(q) && startish(it) || q.kind === "comma" && startish(it) || q.kind === "punct" && startish(it))) {
    const thin = (it.kind === "unit" && q.kind === "num") || (!["text", "close", "punct", "comma", "pct"].includes(q.kind) && it.kind !== "text");
    o += thin ? "\\," : "\\ ";
  } else if (q.kind === "func" && ["var", "num"].includes(it.kind)) o += "\\,";
  return o;
}
function cmdGlue(out, tex) { return /\\[A-Za-z]+$/.test(out) && /^[A-Za-z0-9]/.test(tex) ? " " : ""; }
function joinItems(items) {
  let out = "";
  items.forEach((it, i) => { out += sep(items[i - 1], it) + cmdGlue(out, it.tex) + it.tex; });
  return out;
}
/* --- törtek: a ' / ' jelek a szorzat-tényezőkön belül törtvonallá válnak (csak kiemelt képleteknél) --- */
const WEAK = new Set(["=", "+", "-", "<", ">", "\\approx", "\\neq", "\\geq", "\\leq", "\\Rightarrow", "\\to", "\\parallel", "\\pm", "\\propto", "\\cong", "\\sim", "\\text{–}"]);
function fracRender(items) {
  const root = { kids: [] }, stack = [root];
  items.forEach(it => {
    const top = stack[stack.length - 1];
    if (it.kind === "open") { const g = { open: it, kids: [] }; top.kids.push(g); stack.push(g); }
    else if (it.kind === "close") { if (stack.length < 2) throw new Error("zárójel"); const g = stack.pop(); g.close = it; }
    else top.kids.push({ it });
  });
  if (stack.length !== 1) throw new Error("zárójel");
  const first = n => n.it || n.open, last = n => n.it || n.close;
  const hasFrac = t => t.includes("\\frac");
  function run(nodes, prevItem) {                 // szomszédos elemek (nincs benne műveleti jel / törtvonal)
    let out = "", prev = prevItem;
    nodes.forEach((n, i) => {
      if (n.it) { out += sep(prev, n.it) + cmdGlue(out, n.it.tex) + n.it.tex; prev = n.it; }
      else {
        const inner = seq(n.kids), big = hasFrac(inner);
        const o = big ? "\\left" + n.open.tex : n.open.tex, c = big ? "\\right" + n.close.tex : n.close.tex;
        out += sep(prev, n.open) + cmdGlue(out, o) + o + inner + c; prev = n.close;
      }
    });
    return out;
  }
  function chunk(nodes) {                         // számláló / nevező: egyetlen zárójeles csoport zárójel nélkül
    if (nodes.length === 1 && nodes[0].kids && nodes[0].close.tex === ")") return seq(nodes[0].kids);
    return run(nodes);
  }
  function factor(nodes, canDrop) {
    const parts = [[]];
    nodes.forEach(n => { if (n.it && n.it.kind === "slash") parts.push([]); else parts[parts.length - 1].push(n); });
    if (parts.length === 1) {
      const g = nodes.length === 1 && nodes[0].kids ? nodes[0] : null;
      if (g && g.close.tex === ")" && g.kids.some(n => n.it && n.it.kind === "slash") && !g.kids.some(n => n.it && n.it.kind === "op")) return seq(g.kids);
      return run(nodes);
    }
    if (parts.some(p => !p.length)) throw new Error("üres tört");
    let acc = chunk(parts[0]);
    for (let i = 1; i < parts.length; i++) acc = "\\frac{" + acc + "}{" + chunk(parts[i]) + "}";
    return acc;
  }
  function seq(nodes) {                           // = ≈ + − ... mentén tagol; azon belül · × mentén tényezők
    let out = "", cur = [], prevOp = null;
    const flushTerm = () => {
      const facs = [[]], ops = [];
      cur.forEach(n => {
        if (n.it && n.it.kind === "op" && !WEAK.has(n.it.tex)) { ops.push(n.it.tex); facs.push([]); } else facs[facs.length - 1].push(n);
      });
      facs.forEach((f, i) => { if (i) out += ops[i - 1]; const ft = factor(f, i === 0 && !out.match(/\\(?:ln|lg|cos|sin|tan)$/)); out += cmdGlue(out, ft) + ft; });
      cur = [];
    };
    nodes.forEach(n => {
      if (n.it && n.it.kind === "op" && WEAK.has(n.it.tex)) { flushTerm(); out += n.it.tex; } else cur.push(n);
    });
    flushTerm();
    return out;
  }
  return seq(root.kids);
}
function renderTex(tex, display) {
  return katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: "ignore", output: "html" });
}

/* ---------- a kártyaszöveg feldolgozása ---------- */
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function spans(a) {                       // [[..]] {{..}} ##..## szakaszok
  const out = []; let i = 0, txt = "";
  while (i < a.length) {
    if (a.startsWith("[[", i)) { const e = a.indexOf("]]", i + 2); out.push({ t: txt }); txt = ""; out.push({ f: "block", s: a.slice(i + 2, e) }); i = e + 2; continue; }
    if (a.startsWith("{{", i)) {
      let j = i + 2, d = 0;
      for (; j < a.length; j++) { if (a[j] === "{") d++; else if (a[j] === "}") { if (d === 0 && a[j + 1] === "}") break; d--; } }
      out.push({ t: txt }); txt = ""; out.push({ f: "inline", s: a.slice(i + 2, j) }); i = j + 2; continue;
    }
    if (a.startsWith("##", i)) { const e = a.indexOf("##", i + 2); out.push({ t: txt }); txt = ""; out.push({ f: "res", s: a.slice(i + 2, e) }); i = e + 2; continue; }
    txt += a[i++];
  }
  out.push({ t: txt });
  return out.filter(x => x.f || x.t);
}
const PROSE_MATH = /(?:[⁰-⁹]+[A-Z][a-z]?)|(?:[A-Za-zΑ-Ωα-ωℓ]{1,3}(?:(?:_\{[^{}]*\}|_[A-Za-z0-9]+|[₀-₉⁰-⁹⁺⁻]+)['′]?)+)/g;
const mathBuf = [];
function proseHtml(txt) {
  const keep = [];
  const hold = tex => { keep.push(renderTex(tex, false)); return "\uE000" + (keep.length - 1) + "\uE001"; };
  let s = txt;
  // 1) Δ-s arányok és mennyiségek: ΔR/R, Δρ/ρ, 2·Δℓ/ℓ, Δm/Δt
  s = s.replace(/(?:\d+·)?Δ[A-Za-zρℓ]+(?:\/Δ?[A-Za-zρℓ]+)?/g, m => hold(conv(m)));
  // 2) önálló görög betűk: ν, λ, ε, ±ε
  s = s.replace(/±?[ανλεβπρσφθ](?![A-Za-zÀ-ɏ])/g, m => hold(conv(m)));
  // 3) mértékegységek: kΩ, Ω, µV, µJ, µl, °C
  s = s.replace(/[kM]?Ω|µ[A-Za-z]{1,2}(?![A-Za-z])|°C/g, m => hold(m === "°C" ? "{}^{\\circ}\\mathrm{C}" : m.endsWith("Ω") ? (m.length > 1 ? "\\mathrm{" + m[0] + "}" : "") + "\\Omega" : "\\mathrm{\\mu}\\text{" + m.slice(1) + "}"));
  // 4) alsó/felső indexes jelölések: U_ki, R₂, SpO₂, ¹⁸F
  s = s.replace(PROSE_MATH, m => {
    const tex = /^[⁰-⁹]+[A-Z]/.test(m) ? "^{" + m.replace(/[A-Z][a-z]?$/, "").split("").map(c => supMap[c]).join("") + "}\\mathrm{" + m.match(/[A-Z][a-z]?$/)[0] + "}" : conv(m);
    return hold(tex);
  });
  s = esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\((\d+(?:[–-]\d+)?\.? dia)\)/g, '<span class="ref">($1)</span>');
  return s.replace(/(\d+)/g, (_, n) => keep[+n]);
}
const isSentence = s => (s.match(/[A-Za-zÀ-ɏ-]{4,}/g) || []).length >= 3;
function answerHtml(a) {
  let html = "";
  const parts = spans(a);
  const render = parts.map(p => {
    if (p.t !== undefined) return p.t;
    return null;
  });
  // bekezdések: ' ¶ ' a TELJES szövegen (a képletekben nincs ¶)
  let paras = [""];
  parts.forEach(p => {
    if (p.f) {
      let h;
      if (p.f === "block") h = '<div class="fb">' + renderTex(conv(p.s, true), true) + "</div>";
      else if (p.f === "inline") h = '<span class="f">' + renderTex(conv(p.s), false) + "</span>";
      else h = '<span class="res">' + (isSentence(p.s) ? proseHtml(p.s) : renderTex(conv(p.s), false)) + "</span>";
      if (p.f === "block") { paras.push({ block: h }); paras.push(""); } else paras[paras.length - 1] += h;
    } else {
      const bits = p.t.split("¶");
      bits.forEach((b, i) => { if (i) paras.push(""); paras[paras.length - 1] += proseHtml(b); });
    }
  });
  return paras.map(x => typeof x === "string" ? (x.replace(/<[^>]+>/g, "").trim() || /katex/.test(x) ? '<p>' + x.trim() + "</p>" : "") : x.block).join("");
}
function plainOf(a) {                     // keresőindex + találati részlet
  let s = spans(a).map(p => p.t !== undefined ? p.t : p.s).join("");
  s = s.replace(/\*\*/g, "").replace(/¶/g, " ")
    .replace(/_\{([^{}]*)\}/g, "\u0001$1\u0002").replace(/\^\{([^{}]*)\}/g, "\u0003$1\u0004")
    .replace(/_([A-Za-z0-9]+)/g, "\u0001$1\u0002")
    .replace(/[₀-₉₊₋]+/g, m => "\u0001" + [...m].map(c => subMap[c]).join("") + "\u0002")
    .replace(/[⁰-⁹⁺⁻]+/g, m => "\u0003" + [...m].map(c => supMap[c]).join("") + "\u0004")
    .replace(/̇/g, "").replace(/\s+/g, " ").trim();
  return s;
}
function searchExtra(s) {                 // görög betűk neve: "delta" is találjon
  const names = new Set();
  for (const ch of s) if (GREEK_NAME[ch]) names.add(GREEK_NAME[ch]);
  return [...names].join(" ");
}

/* ---------- kimenet ---------- */
const topics = {}; let fails = 0;
const BUILD = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);   // pl. 202612091530
const draw = JSON.parse(fs.readFileSync(path.join(ROOT, "data/draw-cards.json"), "utf8"));
const decks = src.decks.concat([{ id: "rajz", name: "Rajzos kérdések", icon: "✏️" }]);
const allSrc = src.cards.concat(draw);
const cards = allSrc.map(c => {
  let h;
  try { h = answerHtml(c.a); } catch (e) { fails++; console.error("HIBA #" + c.id + ": " + e.message); h = "<p>" + esc(c.a) + "</p>"; }
  const plain = plainOf(c.a);
  topics[c.t] = (topics[c.t] || 0) + 1;
  const o = { id: c.id, d: c.d, t: c.t, q: c.q, h, s: plain, x: searchExtra(c.q + " " + c.a) };
  if (c.fig) {
    o.fig = c.fig;
    o.h = '<figure class="fig"><img src="' + c.fig + '" alt="' + esc(c.q).replace(/"/g, "&quot;") + ' – ábra" loading="lazy" decoding="async"></figure>' + h;
    o.x += " rajz ábra";
  }
  return o;
});
const out = { build: BUILD, decks, topics: Object.keys(topics).map(t => ({ name: t, n: topics[t] })), cards };
fs.writeFileSync(path.join(ROOT, "version.json"), JSON.stringify({ build: BUILD }) + "\n");
fs.writeFileSync(path.join(ROOT, "assets/data.js"), "window.DATA=" + JSON.stringify(out) + ";\n");
console.log("kártya:", cards.length, "| témakör:", out.topics.length, "| hiba:", fails, "| data.js:", (fs.statSync(path.join(ROOT, "assets/data.js")).size / 1024).toFixed(0) + " KB");

if (process.argv.includes("--dump")) {          // ellenőrzéshez: minden képlet LaTeX-ben
  allSrc.forEach(c => spans(c.a).forEach(p => { if (p.f && !(p.f === "res" && isSentence(p.s))) console.log(c.id, p.f, "|", p.s, "=>", conv(p.s, p.f==="block")); }));
}
