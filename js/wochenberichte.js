/* ==========================================================================
   wochenberichte.js — Lehrkraft: Freitagstexte lesen und beantworten (Lukas 15.12.2026)
   * Daten kommen mit der Sammel-Abfrage der Übersicht (wochentext:, wochenchat:, wochenlk:) — keine Extra-Anfrage.
   * Antwort: Lukas schreibt Deutsch -> Apps Script (Aktion wochenNachricht) übersetzt mit dem Google-Übersetzer in die
     Sprache des Kindes und hängt die Nachricht an wochenchat:<datum>:<kind> an. Das Kind sieht Deutsch + Übersetzung,
     antwortet frei; seine Antwort kommt hier mit deutscher Übersetzung an. Beliebig oft hin und her.
   * wochenlk:<datum>:<kind> = { gelesenBis: <id> } — „Neue Antwort“ verschwindet, sobald Lukas das Gespräch öffnet.
   * Drei Abschnitte je Bericht (Lukas 15.12.2026): 1. Muttersprache, 2. deren deutsche Übersetzung (Google-Übersetzer,
     Aktion wochenUebersetzung, einmal übersetzt und in wochenueb:<datum>:<kind> gemerkt), 3. der deutsche Text des Kindes.
   ========================================================================== */

let wochenItems = [];          // aus ladeUebersichtsdaten()
const wochenOffen = new Set(); // aufgeklappte Gespräche (datum|slug), bleiben beim Neuzeichnen offen
const WB_ALT_AB = 3;           // ab dem 4. Freitag eingeklappt

function wbSprachName(k) { return (typeof KK_SPRACHEN !== 'undefined' && KK_SPRACHEN[k]) || k || ''; }
function wbZeit(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}
function wbFreitag(datum) { const t = String(datum).split('-'); return 'Freitag, ' + t[2] + '.' + t[1] + '.'; }

// { datum: { slug: { bericht, chat, gelesenBis } } }
function wochenDaten() {
  const d = {};
  const fach = (datum, sl) => ((d[datum] = d[datum] || {})[sl] = d[datum][sl] || { slug: sl, datum, bericht: null, chat: { nachrichten: [] }, gelesenBis: '', ueb: null });
  wochenItems.forEach(({ key, value }) => {
    const t = String(key).split(':'); if (t.length < 3) return;
    let v = null; try { v = JSON.parse(value); } catch (e) { return; }
    if (!v) return;
    if (t[0] === 'wochentext') fach(t[1], t[2]).bericht = v;
    else if (t[0] === 'wochenchat' && Array.isArray(v.nachrichten)) fach(t[1], t[2]).chat = v;
    else if (t[0] === 'wochenlk') fach(t[1], t[2]).gelesenBis = v.gelesenBis || '';
    else if (t[0] === 'wochenueb') fach(t[1], t[2]).ueb = v;
  });
  return d;
}
function wbZustand(e) {
  const n = e.chat.nachrichten, letzte = n[n.length - 1];
  if (!letzte) return 'offen';
  if (letzte.von === 'kind') return e.gelesenBis === letzte.id ? 'gelesen' : 'neu';
  return 'beantwortet';
}
function wbName(e) {
  if (e.bericht && e.bericht.name) return e.bericht.name;
  const s = (typeof STUDENTS !== 'undefined' ? STUDENTS : []).find(n => slug(n) === e.slug);
  return s || e.slug;
}
function wochenNeuAnzahl() {
  const d = wochenDaten(); let n = 0;
  Object.values(d).forEach(f => Object.values(f).forEach(e => { if (wbZustand(e) === 'neu') n++; }));
  return n;
}

function wochenberichteHtml() {
  const d = wochenDaten(), daten = Object.keys(d).sort().reverse();
  let h = `<h2 class="ub-h" id="wbStart">Wochenberichte</h2><p class="ub-legende">Die Freitagstexte der Kinder. Du antwortest auf Deutsch; das Kind sieht deine Antwort
    zusätzlich in seiner Sprache (Google-Übersetzer, kann holpern). Antworten der Kinder kommen mit deutscher Übersetzung.</p>`;
  h += wbFreiHtml();
  if (!daten.length) return h + '<p class="ub-leer">Noch keine Wochenberichte.</p>';
  const neu = wochenNeuAnzahl();
  if (neu) h += `<p class="wb-neu-hinweis"><strong>${neu}</strong> neue Antwort${neu === 1 ? '' : 'en'} von Kindern</p>`;
  daten.forEach((datum, i) => {
    const eintraege = Object.values(d[datum]).sort((a, b) => (wbZustand(a) === 'neu' ? 0 : 1) - (wbZustand(b) === 'neu' ? 0 : 1) || wbName(a).localeCompare(wbName(b), 'de'));
    const neuHier = eintraege.filter(e => wbZustand(e) === 'neu').length;
    const zu = i >= WB_ALT_AB && !neuHier && !eintraege.some(e => wochenOffen.has(datum + '|' + e.slug));
    h += `<details class="wb-freitag"${zu ? '' : ' open'}><summary class="ub-h3">${wbFreitag(datum)} · ${eintraege.length} Bericht${eintraege.length === 1 ? '' : 'e'}${neuHier ? ` · <span class="wb-neu">${neuHier} neu</span>` : ''}</summary>`;
    h += eintraege.map(e => wbZeileHtml(e)).join('');
    h += '</details>';
  });
  return h;
}
function wbZeileHtml(e) {
  const z = wbZustand(e), name = wbName(e), kurz = typeof kurzName === 'function' ? kurzName(name) : name;
  const text = { neu: `<span class="wb-neu">Neue Antwort von ${escapeHtml(kurz)}</span>`, gelesen: 'Antwort gelesen', beantwortet: `Du hast geantwortet · wartet auf ${escapeHtml(kurz)}`,
    offen: e.bericht ? 'noch nicht beantwortet' : '' }[z];
  const extra = e.bericht ? [e.bericht.nachgeholt ? 'nachgeholt' : '', e.bericht.bearbeitetAm ? 'nachträglich geändert' : ''].filter(Boolean).join(' · ') : '';
  const offen = wochenOffen.has(e.datum + '|' + e.slug);
  return `<div class="wb-eintrag" data-datum="${e.datum}" data-slug="${escapeHtml(e.slug)}">
    <div class="ub-zeile"><div class="ub-info"><strong>${escapeHtml(name)}</strong> · ${text}${extra ? `<div class="ub-komm">${escapeHtml(extra)}</div>` : ''}</div>
      <div class="ub-knopf"><button type="button" class="btn small ${z === 'neu' ? '' : 'secondary'} wb-oeffnen" aria-expanded="${offen}">${offen ? 'Zuklappen' : z === 'neu' ? 'Lesen und antworten' : 'Öffnen'}</button></div></div>
    ${offen ? wbPanelHtml(e) : ''}</div>`;
}
function wbPanelHtml(e) {
  const b = e.bericht, sp = b && b.sprache ? wbSprachName(b.sprache) : '';
  let h = '<div class="wb-panel">';
  if (b) {
    h += `<div class="wb-bericht"><div class="wb-lab">1. In seiner Sprache${sp ? ' (' + escapeHtml(sp) + ')' : ''}:</div><p dir="auto">${escapeHtml(b.muttersprache || '–')}</p>
      <div class="wb-lab">2. Übersetzung ins Deutsche <span class="wb-klein">(Google-Übersetzer, kann holpern)</span>:</div>${wbUebHtml(e)}
      <div class="wb-lab">3. Auf Deutsch (selbst geschrieben):</div><p dir="auto" lang="de">${escapeHtml(b.deutsch || '–')}</p></div>`;
  }
  const n = e.chat.nachrichten;
  if (n.length) {
    h += '<div class="wb-chat">' + n.map(m => m.von === 'lk'
      ? `<div class="wb-msg wb-lk"><div class="wb-wer">Du · ${wbZeit(m.zeit)}</div><p lang="de">${escapeHtml(m.text)}</p>
          ${m.ueb ? `<div class="wb-ueb"><span class="wb-lab">${escapeHtml(wbSprachName(m.sprache))}:</span> <span dir="auto">${escapeHtml(m.ueb)}</span></div>` : '<div class="wb-ueb wb-ohne">ohne Übersetzung (Sprache des Kindes unbekannt oder Übersetzer nicht erreichbar)</div>'}</div>`
      : `<div class="wb-msg wb-kind"><div class="wb-wer">${escapeHtml(wbName(e))} · ${wbZeit(m.zeit)}</div><p dir="auto">${escapeHtml(m.text)}</p>
          ${m.ueb ? `<div class="wb-ueb"><span class="wb-lab">Übersetzung:</span> <span lang="de">${escapeHtml(m.ueb)}</span></div>` : ''}</div>`).join('') + '</div>';
  }
  h += `<label class="wb-antwort"><span class="wb-lab">Deine Antwort (auf Deutsch):</span><textarea rows="4" class="wb-text" lang="de">${escapeHtml(wbEntwurf(e))}</textarea></label>
    <div class="wb-knoepfe"><button type="button" class="btn small wb-senden">Abschicken</button> <span class="wb-meldung" role="status"></span></div></div>`;
  return h;
}
// ---- 2. Abschnitt: Übersetzung des Muttersprache-Textes ----
const wbUebLaeuft = new Set(), wbUebFehler = {};
function wbUebAktuell(e) { const b = e.bericht; return !!(b && e.ueb && e.ueb.ueb && e.ueb.quelle === String(b.muttersprache || '').slice(0, 8000)); }
function wbUebHtml(e) {
  const b = e.bericht, k = e.datum + '|' + e.slug;
  if (!b || !String(b.muttersprache || '').trim()) return '<p class="wb-ueb-text wb-ohne">–</p>';
  if (wbUebAktuell(e)) return `<p class="wb-ueb-text" lang="de">${escapeHtml(e.ueb.ueb)}</p>`;
  if (wbUebFehler[k]) return `<p class="wb-ueb-text wb-ohne">${escapeHtml(wbUebFehler[k])} <button type="button" class="btn small secondary wb-ueb-nochmal">Nochmal übersetzen</button></p>`;
  return '<p class="wb-ueb-text wb-ohne">Wird übersetzt …</p>';
}
async function wbUebersetzen(e) {
  const k = e.datum + '|' + e.slug;
  if (!e.bericht || !String(e.bericht.muttersprache || '').trim() || wbUebAktuell(e) || wbUebLaeuft.has(k)) return;
  wbUebLaeuft.add(k); delete wbUebFehler[k];
  try {
    const r = await api({ action: 'wochenUebersetzung', datum: e.datum, slug: e.slug });
    if (!r || !r.wert) throw new Error((r && r.error) || 'keine Antwort');
    wbItemSetzen(`wochenueb:${e.datum}:${e.slug}`, r.wert);
    // Kind hat seinen Text inzwischen geändert (Seite war offen): den neueren Text vom Server übernehmen
    if (r.wert.quelle !== String(e.bericht.muttersprache || '').slice(0, 8000)) {
      const it = wochenItems.find(x => x.key === `wochentext:${e.datum}:${e.slug}`);
      if (it) { try { const v = JSON.parse(it.value); v.muttersprache = r.wert.quelle; it.value = JSON.stringify(v); } catch (y) { /* bleibt */ } }
      const box0 = document.querySelector(`.wb-eintrag[data-datum="${e.datum}"][data-slug="${e.slug}"]`);
      const neu0 = wochenDaten()[e.datum][e.slug];
      if (box0 && neu0) { wbNeuZeichnen(box0, neu0); return; }
    }
  } catch (x) {
    const m = String(x && x.message);
    wbUebFehler[k] = /unknown_action/.test(m) ? 'Das Apps Script kennt die Übersetzung noch nicht: bitte die neue Code.gs einspielen.'
      : /uebersetzer/.test(m) ? 'Der Google-Übersetzer hat gerade nicht geantwortet.' : 'Übersetzung hat nicht geklappt.';
  } finally { wbUebLaeuft.delete(k); }
  const box = document.querySelector(`.wb-eintrag[data-datum="${e.datum}"][data-slug="${e.slug}"]`);
  const neu = wochenDaten()[e.datum] && wochenDaten()[e.datum][e.slug];
  const ziel = box && box.querySelector('.wb-ueb-text');
  if (ziel && neu) { const tmp = document.createElement('div'); tmp.innerHTML = wbUebHtml(neu); ziel.replaceWith(tmp.firstElementChild); }
}

// ---- Befreiung vom Freitagsbericht (Lukas 18.12.2026) ----
// wochefrei:immer:<kind> = { frei: true|false, am }. Befreite Kinder werden freitags in der Stunde nicht gesperrt;
// den Bericht können sie trotzdem freiwillig über „Mein Wochenbericht“ schreiben. Aufheben = frei: false.
function wbBefreite() {
  const s = new Set();
  wochenItems.forEach(({ key, value }) => {
    const t = String(key).split(':'); if (t.length < 3 || t[0] !== 'wochefrei' || t[1] !== 'immer') return;
    try { if (JSON.parse(value).frei === true) s.add(t[2]); } catch (e) { /* egal */ }
  });
  return s;
}
function wbFreiHtml(meldung) {
  const frei = wbBefreite(), alle = (typeof STUDENTS !== 'undefined' ? STUDENTS : []).filter(n => !(typeof istPruefkonto === 'function' && istPruefkonto(n)));
  const name = sl => alle.find(n => slug(n) === sl) || sl;
  const liste = [...frei].sort((a, b) => name(a).localeCompare(name(b), 'de'));
  const wahl = alle.filter(n => !frei.has(slug(n))).sort((a, b) => a.localeCompare(b, 'de'));
  return `<div class="wb-frei"><div class="wb-lab">Vom Freitagsbericht befreit</div>
    <p class="ub-legende">Befreite Kinder werden freitags in deiner Stunde nicht gesperrt. Den Bericht können sie freiwillig schreiben.</p>
    <div class="wb-frei-liste">${liste.length ? liste.map(sl => `<span class="wb-frei-kind">${escapeHtml(name(sl))} <button type="button" class="btn small secondary wb-frei-weg" data-slug="${escapeHtml(sl)}">Aufheben</button></span>`).join(' ') : '<span class="wb-klein">niemand</span>'}</div>
    <div class="wb-frei-neu"><select class="wb-frei-wahl" aria-label="Kind befreien"><option value="">Kind wählen …</option>${wahl.map(n => `<option value="${escapeHtml(slug(n))}">${escapeHtml(n)}</option>`).join('')}</select>
      <button type="button" class="btn small wb-frei-setzen">Befreien</button> <span class="wb-frei-meldung" role="status">${escapeHtml(meldung || '')}</span></div></div>`;
}
async function wbFreiSetzen(sl, frei) {
  const alt = document.querySelector('.wb-frei'), key = 'wochefrei:immer:' + sl, wert = { frei, am: new Date().toISOString() };
  alt.querySelectorAll('button, select').forEach(x => { x.disabled = true; });
  let meldung = '';
  try { await window.storage.set(key, JSON.stringify(wert), true); wbItemSetzen(key, wert); meldung = frei ? 'Befreit.' : 'Befreiung aufgehoben.'; }
  catch (x) { meldung = 'Hat nicht geklappt. Bitte nochmal versuchen.'; }
  const box = document.querySelector('.wb-frei'); if (!box) return;
  const tmp = document.createElement('div'); tmp.innerHTML = wbFreiHtml(meldung); box.replaceWith(tmp.firstElementChild);
}
document.addEventListener('click', ev => {
  const t = ev.target.closest && ev.target.closest('.wb-frei-setzen, .wb-frei-weg'); if (!t) return;
  if (t.classList.contains('wb-frei-weg')) { wbFreiSetzen(t.getAttribute('data-slug'), false); return; }
  const w = t.parentNode.querySelector('.wb-frei-wahl');
  if (!w.value) { t.parentNode.querySelector('.wb-frei-meldung').textContent = 'Bitte erst ein Kind wählen.'; return; }
  wbFreiSetzen(w.value, true);
});

// Angefangene Antwort bleibt beim Neuzeichnen (Übersicht lädt im Hintergrund nach) erhalten
const wbEntwuerfe = {};
function wbEntwurf(e) { return wbEntwuerfe[e.datum + '|' + e.slug] || ''; }

function wbEintrag(el) {
  const box = el.closest('.wb-eintrag'); if (!box) return null;
  const d = wochenDaten(), datum = box.getAttribute('data-datum'), sl = box.getAttribute('data-slug');
  return { box, e: d[datum] && d[datum][sl] };
}
function wbNeuZeichnen(box, e) {
  const tmp = document.createElement('div'); tmp.innerHTML = wbZeileHtml(e);
  box.replaceWith(tmp.firstElementChild);
}
// Eintrag in wochenItems ersetzen/ergänzen (nach dem Schreiben, ohne die ganze Übersicht neu zu laden)
function wbItemSetzen(key, wert) {
  const v = JSON.stringify(wert), i = wochenItems.findIndex(x => x.key === key);
  if (i >= 0) wochenItems[i] = { key, value: v }; else wochenItems.push({ key, value: v });
}
async function wbGelesen(e) {
  const n = e.chat.nachrichten, letzte = n[n.length - 1];
  if (!letzte || letzte.von !== 'kind' || e.gelesenBis === letzte.id) return;
  const key = `wochenlk:${e.datum}:${e.slug}`;
  wbItemSetzen(key, { gelesenBis: letzte.id });
  try { await window.storage.set(key, JSON.stringify({ gelesenBis: letzte.id, am: new Date().toISOString() }), true); } catch (x) { /* nächstes Öffnen versucht es wieder */ }
}
async function wbSenden(box, e) {
  const ta = box.querySelector('.wb-text'), meld = box.querySelector('.wb-meldung'), knopf = box.querySelector('.wb-senden');
  const text = ta.value.trim();
  if (!text) { meld.textContent = 'Bitte erst etwas schreiben.'; return; }
  knopf.disabled = true; ta.disabled = true; meld.textContent = 'Wird übersetzt und gespeichert …';
  const id = 'lk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  try {
    const r = await api({ action: 'wochenNachricht', datum: e.datum, slug: e.slug, text, id });
    if (!r || !r.chat) throw new Error('keine Antwort');
    wbItemSetzen(`wochenchat:${e.datum}:${e.slug}`, r.chat);
    delete wbEntwuerfe[e.datum + '|' + e.slug];
    const neu = wochenDaten()[e.datum][e.slug];
    wbNeuZeichnen(box, neu);
    const m = document.querySelector(`.wb-eintrag[data-datum="${e.datum}"][data-slug="${e.slug}"] .wb-meldung`);
    if (m) m.textContent = 'Gesendet.';
  } catch (x) {
    knopf.disabled = false; ta.disabled = false;
    meld.textContent = /nicht_erlaubt|zugang/.test(String(x && x.message)) ? 'Nicht erlaubt — bist du als Lehrkraft angemeldet?' :
      /unknown_action/.test(String(x && x.message)) ? 'Das Apps Script kennt die Antworten noch nicht: bitte die neue Code.gs einspielen.' : 'Hat nicht geklappt. Bitte nochmal auf „Abschicken“ tippen.';
  }
}
// Delegiert (ein Handler für alles), damit es auch nach wbNeuZeichnen() und nach jedem Neuzeichnen der Übersicht greift
document.addEventListener('click', ev => {
  const t = ev.target.closest && ev.target.closest('.wb-senden, .wb-oeffnen, .wb-ueb-nochmal');
  if (!t) return;
  const x = wbEintrag(t); if (!x || !x.e) return;
  if (t.classList.contains('wb-senden')) { wbSenden(x.box, x.e); return; }
  if (t.classList.contains('wb-ueb-nochmal')) { delete wbUebFehler[x.e.datum + '|' + x.e.slug]; const z = x.box.querySelector('.wb-ueb-text'); if (z) z.textContent = 'Wird übersetzt …'; wbUebersetzen(x.e); return; }
  const k = x.e.datum + '|' + x.e.slug;
  if (wochenOffen.has(k)) wochenOffen.delete(k); else { wochenOffen.add(k); wbGelesen(x.e); }
  wbNeuZeichnen(x.box, wochenDaten()[x.e.datum][x.e.slug]);
  if (wochenOffen.has(k)) wbUebersetzen(wochenDaten()[x.e.datum][x.e.slug]);
});
document.addEventListener('input', e => {
  if (!e.target.classList || !e.target.classList.contains('wb-text')) return;
  const box = e.target.closest('.wb-eintrag');
  if (box) wbEntwuerfe[box.getAttribute('data-datum') + '|' + box.getAttribute('data-slug')] = e.target.value;
});
