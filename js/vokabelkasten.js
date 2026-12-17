/* ==========================================================================
   vokabelkasten.js — Lehrkraft: Vokabelkasten der Kinder (O-15, Lukas 17.12.2026)
   * Daten kommen mit der Sammel-Abfrage der Übersicht (vokabelkasten:<niveau>:<kind>) — keine Extra-Anfrage.
   * Je Kind: wie viele Wörter in welchem Fach, Abfragen der letzten 7 Tage, Trefferquote, und die Wörter, die immer
     wieder falsch sind (für die Heft-Kontrolle und die Wochenend-Auswertung).
   * Wörter (Kennung -> deutsches Wort) aus data/vokabelkasten.js (gen_vokabelkasten.py).
   ========================================================================== */

let kastenItems = [];   // aus ladeUebersichtsdaten()
const KASTEN_FAECHER = 6;

function kastenWortVon() {
  const m = {};
  const V = (typeof window !== 'undefined' && window.VOKABELKASTEN) || {};
  Object.keys(V).forEach(b => V[b].forEach(([k, wort]) => { if (!m[k]) m[k] = wort; }));
  return m;
}
function kastenHeute() { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); }

// [{ slug, niveau, name, faecher: [n1..n6], gesamt, abfragen7, quote, problem: [{ wort, falsch, fach }] }]
function kastenUebersicht() {
  const wort = kastenWortVon(), heute = kastenHeute(), out = [];
  kastenItems.forEach(({ key, value }) => {
    const t = String(key).split(':'); if (t.length < 3) return;
    let v = null; try { v = JSON.parse(value); } catch (e) { return; }
    if (!v || !v.w) return;
    const faecher = new Array(KASTEN_FAECHER).fill(0), problem = [];
    Object.keys(v.w).forEach(k => {
      const w = v.w[k]; faecher[Math.min(Math.max(w[0], 1), KASTEN_FAECHER) - 1]++;
      if (w[3] >= 2 || (w[0] === 1 && w[3] >= 1)) problem.push({ wort: wort[k] || k, falsch: w[3], richtig: w[2], fach: w[0] });
    });
    problem.sort((a, b) => b.falsch - a.falsch || a.fach - b.fach || a.wort.localeCompare(b.wort, 'de'));
    const h = v.h || [], letzte = h.slice(-5);
    const n = letzte.reduce((s, x) => s + x[1], 0), r = letzte.reduce((s, x) => s + x[2], 0);
    const s = (typeof STUDENTS !== 'undefined' ? STUDENTS : []).find(x => slug(x) === t[2]);
    out.push({ slug: t[2], niveau: t[1].toUpperCase(), name: s || t[2], faecher, gesamt: Object.keys(v.w).length,
      abfragen7: h.filter(x => heute - x[0] < 7).length, quote: n ? Math.round(100 * r / n) : null, problem });
  });
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.niveau.localeCompare(b.niveau));
}

function vokabelkastenHtml() {
  const l = kastenUebersicht();
  let h = `<h2 class="ub-h" id="kastenStart">Vokabelkasten</h2><p class="ub-legende">Vor jedem Blatt und Test fragt der Kasten bis zu 10 Wörter ab
    (Bild/Muttersprache → Deutsch mit Artikel). Richtig → ein Fach weiter (Fach 2 nach 1 Tag, 3 nach 3, 4 nach 7, 5 nach 14, 6 nach 30 Tagen wieder).
    Falsch → zurück in Fach 1. „Problemwörter“ = mindestens zweimal falsch oder gerade in Fach 1 nach einem Fehler: gut für die Heft-Kontrolle.</p>`;
  if (!l.length) return h + '<p class="ub-leer">Noch kein Kind hat den Vokabelkasten benutzt.</p>';
  h += `<div class="ub-tabelle-wrap"><table class="ub-tabelle kasten-tab"><thead><tr><th>Kind</th>${[1, 2, 3, 4, 5, 6].map(f => `<th title="Fach ${f}">F${f}</th>`).join('')}
    <th>Abfragen (7 Tage)</th><th>Treffer (letzte 5)</th></tr></thead><tbody>`;
  l.forEach(e => {
    h += `<tr data-slug="${escapeHtml(e.slug)}"><td>${escapeHtml(e.name)} <span class="ub-klein">${escapeHtml(e.niveau)}</span></td>${e.faecher.map(n => `<td>${n || ''}</td>`).join('')}
      <td>${e.abfragen7}</td><td>${e.quote == null ? '–' : e.quote + ' %'}</td></tr>`;
  });
  h += '</tbody></table></div>';
  l.filter(e => e.problem.length).forEach(e => {
    h += `<details class="kasten-problem" data-slug="${escapeHtml(e.slug)}"><summary>${escapeHtml(e.name)} (${escapeHtml(e.niveau)}): ${e.problem.length} Problemw${e.problem.length === 1 ? 'ort' : 'örter'}</summary>
      <ul>${e.problem.map(p => `<li><strong>${escapeHtml(p.wort)}</strong> <span class="ub-klein">${p.falsch}× falsch, ${p.richtig}× richtig, Fach ${p.fach}</span></li>`).join('')}</ul></details>`;
  });
  return h;
}
