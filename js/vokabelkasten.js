/* ==========================================================================
   vokabelkasten.js — Lehrkraft: Vokabelkasten der Kinder (O-15, Lukas 17.12.2026)
   * Daten kommen mit der Sammel-Abfrage der Übersicht (vokabelkasten:<niveau>:<kind>) — keine Extra-Anfrage.
   * Je Kind: wie viele Wörter in welchem Fach, Abfragen der letzten 7 Tage, Trefferquote, und die Wörter, die immer
     wieder falsch sind (für die Heft-Kontrolle und die Wochenend-Auswertung).
   * Wörter (Kennung -> deutsches Wort) aus data/vokabelkasten.js (gen_vokabelkasten.py).
   ========================================================================== */

let kastenItems = [], foerderItems = [];   // aus ladeUebersichtsdaten()
const KASTEN_FAECHER = 6;

function kastenWortVon() {
  const m = {};
  const V = (typeof window !== 'undefined' && window.VOKABELKASTEN) || {};
  Object.keys(V).forEach(b => V[b].forEach(([k, wort]) => { if (!m[k]) m[k] = wort; }));
  return m;
}
// Förderaufgaben (O-14, 20.12.2026): Aufgaben-id -> { a, l, sid, name }
function foerderAufgaben() {
  const m = {}, F = (typeof window !== 'undefined' && window.FOERDER) || null;
  if (F) Object.keys(F.strukturen).forEach(sid => F.strukturen[sid].aufgaben.forEach(a => { m[a.id] = Object.assign({ sid, name: F.strukturen[sid].name }, a); }));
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
      if (k.indexOf('g:') === 0) return;   // Grammatik-Teil: eigene Tabelle (foerderUebersicht)
      const w = v.w[k]; faecher[Math.min(Math.max(w[0], 1), KASTEN_FAECHER) - 1]++;
      if (w[3] >= 2 || (w[0] === 1 && w[3] >= 1)) problem.push({ wort: wort[k] || k, falsch: w[3], richtig: w[2], fach: w[0] });
    });
    problem.sort((a, b) => b.falsch - a.falsch || a.fach - b.fach || a.wort.localeCompare(b.wort, 'de'));
    const h = v.h || [], letzte = h.slice(-5);
    const n = letzte.reduce((s, x) => s + x[1], 0), r = letzte.reduce((s, x) => s + x[2], 0);
    const s = (typeof STUDENTS !== 'undefined' ? STUDENTS : []).find(x => slug(x) === t[2]);
    out.push({ slug: t[2], niveau: t[1].toUpperCase(), name: s || t[2], faecher, gesamt: Object.keys(v.w).filter(k => k.indexOf('g:') !== 0).length,
      abfragen7: h.filter(x => heute - x[0] < 7).length, quote: n ? Math.round(100 * r / n) : null, problem });
  });
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.niveau.localeCompare(b.niveau));
}

// Je Kind: Förderwoche (Phänomene), Grammatik-Aufgaben im Kasten nach Fach, Ergebnisse der letzten Woche.
function foerderUebersicht() {
  const auf = foerderAufgaben(), heute = kastenHeute(), kinder = {};
  const name = sl => ((typeof STUDENTS !== 'undefined' ? STUDENTS : []).find(x => slug(x) === sl)) || sl;
  const kind = sl => (kinder[sl] = kinder[sl] || { slug: sl, name: name(sl), woche: null, imKasten: [], ergebnisse: [] });
  foerderItems.forEach(({ key, value }) => {
    const sl = String(key).split(':')[2]; let v = null; try { v = JSON.parse(value); } catch (e) { return; }
    const w = (v && v.wochen) || []; if (w.length) kind(sl).woche = w[w.length - 1];
  });
  kastenItems.forEach(({ key, value }) => {
    const sl = String(key).split(':')[2]; let v = null; try { v = JSON.parse(value); } catch (e) { return; }
    if (!v || !v.w) return;
    Object.keys(v.w).filter(k => k.indexOf('g:') === 0).forEach(k => { const a = auf[k.slice(2)]; kind(sl).imKasten.push({ id: k.slice(2), fach: v.w[k][0], falsch: v.w[k][3], a }); });
    (v.fr || []).filter(x => heute - x[0] < 7).forEach(x => kind(sl).ergebnisse.push({ id: x[1], richtig: !!x[2], neu: !!x[3], a: auf[x[1]] }));
  });
  return Object.values(kinder).filter(k => k.woche || k.imKasten.length).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
function foerderHtml() {
  const l = foerderUebersicht();
  let h = `<h3 class="ub-h3" id="foerderStart">Grammatik-Teil (Förderaufgaben)</h3><p class="ub-legende">Nach der Wochenauswertung bekommt jedes Kind bis zu drei
    kleine Grammatik-Aufgaben zu Fehlern aus seinem Wochenbericht (ohne Bezug zum Bericht). Sie hängen montags hinten am Vokabelkasten.
    Richtig gelöst → erledigt. Falsch → die Aufgabe kommt in den Grammatik-Teil des Kastens und wandert wie ein Wort durch die Fächer.</p>`;
  if (!l.length) return h + '<p class="ub-leer">Noch keine Förderaufgaben.</p>';
  h += `<div class="ub-tabelle-wrap"><table class="ub-tabelle foerder-tab"><thead><tr><th>Kind</th><th>Aktuelle Woche</th><th>Im Kasten</th><th>Letzte 7 Tage</th></tr></thead><tbody>`;
  l.forEach(k => {
    const woche = k.woche ? `<span class="ub-klein">ab ${escapeHtml(k.woche.ab.split('-').reverse().slice(0, 2).join('.'))}.</span> ` +
      (k.woche.a || []).map(id => { const a = foerderAufgaben()[id]; return a ? escapeHtml(a.name) : escapeHtml(id); }).join(' · ') : '–';
    const faecher = [1, 2, 3, 4, 5, 6].map(f => k.imKasten.filter(x => x.fach === f).length);
    const kasten = k.imKasten.length ? `${k.imKasten.length} <span class="ub-klein">(${faecher.map((n, i) => n ? 'F' + (i + 1) + ': ' + n : '').filter(Boolean).join(', ')})</span>` : '–';
    const r = k.ergebnisse.filter(x => x.richtig).length;
    h += `<tr data-slug="${escapeHtml(k.slug)}"><td>${escapeHtml(k.name)}</td><td>${woche}</td><td>${kasten}</td><td>${k.ergebnisse.length ? r + ' von ' + k.ergebnisse.length + ' richtig' : '–'}</td></tr>`;
  });
  h += '</tbody></table></div>';
  l.filter(k => k.imKasten.length).forEach(k => {
    h += `<details class="foerder-detail" data-slug="${escapeHtml(k.slug)}"><summary>${escapeHtml(k.name)}: ${k.imKasten.length} Grammatik-Aufgabe${k.imKasten.length === 1 ? '' : 'n'} im Kasten</summary>
      <ul>${k.imKasten.sort((a, b) => a.fach - b.fach).map(x => `<li>${x.a ? `<strong>${escapeHtml(x.a.name)}:</strong> ${escapeHtml(x.a.a)} → ${escapeHtml(x.a.l[0])}` : escapeHtml(x.id)} <span class="ub-klein">Fach ${x.fach}, ${x.falsch}× falsch</span></li>`).join('')}</ul></details>`;
  });
  return h;
}

function vokabelkastenHtml() {
  const l = kastenUebersicht();
  let h = `<h2 class="ub-h" id="kastenStart">Vokabelkasten</h2><p class="ub-legende">Vor jedem Blatt und Test fragt der Kasten bis zu 10 Wörter ab
    (Bild/Muttersprache → Deutsch mit Artikel). Richtig → ein Fach weiter (Fach 2 nach 1 Tag, 3 nach 3, 4 nach 7, 5 nach 14, 6 nach 30 Tagen wieder).
    Falsch → zurück in Fach 1. „Problemwörter“ = mindestens zweimal falsch oder gerade in Fach 1 nach einem Fehler: gut für die Heft-Kontrolle.</p>`;
  if (!l.length) return h + '<p class="ub-leer">Noch kein Kind hat den Vokabelkasten benutzt.</p>' + foerderHtml();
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
  return h + foerderHtml();
}
