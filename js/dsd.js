/* ==========================================================================
   dsd.js — Lehrkraft: DSD-Training (O-23, 22.12.2026)
   Freischalten je Kind (dsd:frei:<kind> = { frei, am }) und Stand der Übungsteile (dsd:<teil>:<kind>, schreibt die Schüler-Seite).
   Lesen und Hören werden automatisch ausgewertet und brauchen keine Bewertung; Schreiben kommt als Abgabe unter „Wartet auf dich“.
   ========================================================================== */
let dsdItems = [];   // aus ladeUebersichtsdaten()

function dsdDaten() {
  const frei = new Set(), stand = {};
  dsdItems.forEach(({ key, value }) => {
    const t = String(key).split(':'); if (t.length < 3) return;
    try { const o = JSON.parse(value); if (t[1] === 'frei') { if (o.frei === true) frei.add(t[2]); } else (stand[t[2]] = stand[t[2]] || {})[t[1]] = o; } catch (e) { /* kaputter Eintrag */ }
  });
  return { frei, stand };
}
function dsdHtml(meldung) {
  if (typeof DSD_SAETZE === 'undefined') return '';
  const { frei, stand } = dsdDaten(), alle = typeof STUDENTS !== 'undefined' ? STUDENTS : [], abc = (a, b) => a.localeCompare(b, 'de');
  const kinder = alle.filter(n => frei.has(slug(n)) || stand[slug(n)]).sort(abc), wahl = alle.filter(n => !frei.has(slug(n)) && !(typeof istPruefkonto === 'function' && istPruefkonto(n))).sort(abc);
  let h = `<div id="dsdStart"><h2 class="ub-h">DSD-Training</h2><p class="ub-legende">Modellsätze zum Deutschen Sprachdiplom I. Freigeschaltete Kinder sehen den Bereich auf ihrer Startseite.
      Er sperrt nichts und zählt nicht zum Lernpfad. Lesen und Hören werden automatisch ausgewertet; Texte aus „Schreiben“ kommen zu dir unter „Wartet auf dich“.</p>
    <div class="wb-frei-neu"><select class="wb-frei-wahl dsd-wahl" aria-label="Kind für das DSD-Training freischalten"><option value="">Kind wählen …</option>${wahl.map(n => `<option value="${escapeHtml(slug(n))}">${escapeHtml(n)}</option>`).join('')}</select>
      <button type="button" class="btn small dsd-frei-an">Freischalten</button> <span class="wb-frei-meldung" role="status">${escapeHtml(meldung || '')}</span></div>`;
  if (!kinder.length) return h + '<p class="ub-leer">Noch kein Kind freigeschaltet.</p></div>';
  DSD_SAETZE.forEach(s => {
    const teile = s.teile.filter(id => TESTS[id].kindLabel === 'dsd_auto');
    const kopf = teile.map(id => `<th title="${escapeHtml(TESTS[id].title)}">${/_lesen/.test(id) ? 'L' : 'H'}${id.slice(-1)}</th>`).join('');
    h += `<h3 class="ub-h3">${escapeHtml(s.titel)}</h3><div class="ub-tabelle-wrap"><table class="ub-tabelle dsd-tab"><thead><tr><th>Kind</th>${kopf}<th>Lesen</th><th>Hören</th><th></th></tr></thead><tbody>`;
    kinder.forEach(n => {
      const sl = slug(n), st = stand[sl] || {};
      const summe = re => { const l = teile.filter(id => re.test(id)); return l.some(id => st[id]) ? l.reduce((a, id) => a + (st[id] ? st[id].best : 0), 0) + '/' + l.reduce((a, id) => a + TESTS[id].punkte_max, 0) : ''; };
      h += `<tr data-slug="${escapeHtml(sl)}"><td>${escapeHtml(n)}</td>${teile.map(id => st[id] ? `<td title="${st[id].versuche}× geübt, zuletzt ${st[id].punkte} von ${st[id].max}">${st[id].best}/${st[id].max}</td>` : '<td></td>').join('')}
        <td>${summe(/_lesen/)}</td><td>${summe(/_hoeren/)}</td><td>${frei.has(sl) ? '<button type="button" class="btn small secondary dsd-frei-aus">Sperren</button>' : 'gesperrt'}</td></tr>`;
    });
    h += '</tbody></table></div>';
  });
  return h + '<p class="ub-legende">L = Lesen, H = Hören, Zahl = Teil. Angezeigt wird das beste Ergebnis; Anzahl der Versuche beim Zeigen auf das Feld.</p></div>';
}
async function dsdFreiSetzen(sl, frei) {
  const box = document.getElementById('dsdStart'), key = 'dsd:frei:' + sl, value = JSON.stringify({ frei, am: new Date().toISOString() });
  box.querySelectorAll('button, select').forEach(x => { x.disabled = true; });
  let meldung = '';
  try {
    await window.storage.set(key, value, true);
    const i = dsdItems.findIndex(x => x.key === key); if (i >= 0) dsdItems[i] = { key, value }; else dsdItems.push({ key, value });
    meldung = frei ? 'Freigeschaltet.' : 'Gesperrt. Die Ergebnisse bleiben erhalten.';
  } catch (e) { meldung = 'Hat nicht geklappt. Bitte nochmal versuchen.'; }
  const neu = document.getElementById('dsdStart'); if (!neu) return;
  const tmp = document.createElement('div'); tmp.innerHTML = dsdHtml(meldung); neu.replaceWith(tmp.firstElementChild);
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.dsd-frei-an, .dsd-frei-aus'); if (!b) return;
  if (b.classList.contains('dsd-frei-aus')) { dsdFreiSetzen(b.closest('tr').getAttribute('data-slug'), false); return; }
  const w = document.querySelector('.dsd-wahl');
  if (!w.value) { b.parentNode.querySelector('.wb-frei-meldung').textContent = 'Bitte erst ein Kind wählen.'; return; }
  dsdFreiSetzen(w.value, true);
});
