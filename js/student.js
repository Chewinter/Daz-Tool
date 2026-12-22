/* ==========================================================================
   student.js — Schüler-Seite (index.html): Startseite, Tests, Übungen, Spiele, Absenden.
   Geteilte Teile: shared.js, data/*.js, tests-common.js. Lehrkraft-Ansicht: lehrkraft.html + teacher.js.
   ========================================================================== */

// Die Namensliste kommt nach der Anmeldung vom Backend — siehe starteZugang() am Ende dieser Datei.

// Die Abschlusstest-Bausteine (tests-common.js) rufen updateProgress() auf — hier die echte Fortschrittsanzeige.
let currentTestId = null;
let currentStudentName = "";
let testState = {};

// ---------------- VIEW SWITCHING ----------------
// Jeder Ansichtswechsel wird in die Browser-History eingetragen. Dadurch geht "Zurück" — der Link im Tool genauso wie
// die Zurück-Taste oder -Geste des Geräts — genau einen Schritt zurück (z. B. vom Wiederholen zum Ergebnis) statt
// immer zur Startseite bzw. ganz aus dem Tool heraus.
const SITZUNG = String(Date.now()); // nach einem Neuladen sind alte History-Einträge (Test-Ansicht ohne Inhalt) ungültig
let aktuelleView = 'view-start';
const ungueltigeViews = new Set();  // Ansichten, in die man nicht zurückspringen soll (z. B. der gerade abgegebene Test)
function zeigeViewNur(id) {
  ['view-start','view-test','view-done','view-activity','view-ergebnis'].forEach(v => {
    document.getElementById(v).classList.toggle('hidden', v !== id);
  });
  aktuelleView = id;
  window.scrollTo(0,0);
}
function showView(id, opt) {
  if (id !== aktuelleView) {
    try {
      if (opt && opt.ersetzen) history.replaceState({ view: id, sitzung: SITZUNG }, '');
      else history.pushState({ view: id, sitzung: SITZUNG }, '');
    } catch (e) { /* History nicht verfügbar — Ansicht wechselt trotzdem */ }
  }
  ungueltigeViews.delete(id);
  zeigeViewNur(id);
}
try { history.replaceState({ view: 'view-start', sitzung: SITZUNG }, ''); } catch (e) { /* egal */ }
window.addEventListener('popstate', (ev) => {
  const st = ev.state;
  const ok = st && st.sitzung === SITZUNG && st.view !== 'view-done' && !ungueltigeViews.has(st.view);
  const ziel = ok ? st.view : 'view-start';
  if (aktuelleView === 'view-test') autosaveFallsGeplant();
  if (ziel === 'view-start') refreshProgress();
  zeigeViewNur(ziel);
});
function geheZurueck() {
  const st = history.state;
  if (st && st.sitzung === SITZUNG && st.view === aktuelleView && aktuelleView !== 'view-start') history.back();
  else { refreshProgress(); zeigeViewNur('view-start'); }
}
// Nach einer Abgabe: weder in den abgegebenen Test noch in das alte Ergebnis zurückspringen.
function nachAbgabe() {
  ungueltigeViews.add('view-test'); ungueltigeViews.add('view-activity'); ungueltigeViews.add('view-ergebnis');
  // Fortschritts-Cache sofort nachziehen: Der Test gilt jetzt als abgegeben, sein alter Status (z. B. "wiederholen") ist überholt.
  const id = aktuelleView === 'view-activity' ? currentActivityId : currentTestId;
  if (id && progressCache.doneTests) { progressCache.doneTests.add(id); if (progressCache.statusInfo) delete progressCache.statusInfo[id]; }
}

// ---------------- FORTSCHRITT (gemeinsam für Übersicht + Listen) ----------------
let progressCache = { name: null, doneTests: new Set(), doneActs: new Set(), unlocked: new Set(), loaded: false };
let progressRequestId = 0;

async function refreshProgress() {
  const myRequestId = ++progressRequestId;
  const name = document.getElementById('startName').value.trim();

  if (name !== progressCache.name) {
    // Anderer Schüler ausgewählt -> Niveau/Lernfeld-Auswahl zurücksetzen, nicht vom vorherigen Schüler übernehmen
    selectedNiveau = null;
    selectedLernfeldIdx = null;
  }

  if (!name) {
    progressCache = { name: "", doneTests: new Set(), doneActs: new Set(), unlocked: new Set(), loaded: false };
    renderAll();
    return;
  }

   const sl = slug(name);
  const doneTests = new Set();
  const doneActs = new Set();
  let manualAccessUpTo = -1;
  const testApproval = {}; // testId -> 'weiter' | 'wiederholen' | 'offen'
  const statusComments = {}; // testId -> Kommentartext der Lehrkraft
  const statusInfo = {}; // testId -> komplettes Status-Objekt (u. a. reviewKey für "Ergebnis ansehen")
  const statusReviewedAt = {}; // testId -> Zeitstempel (Zahl) der letzten Lehrkraft-Bewertung
  const pausierteTests = new Set(); // testIds mit einem pausierten Entwurf (testprogress:)

  // Die vier unabhängigen Abfragen GLEICHZEITIG starten statt nacheinander — das ist der
  // entscheidende Geschwindigkeitsgewinn, weil jeder Aufruf ans Apps-Script-Backend spürbare
  // eigene Latenz hat.
  // ZWEI Anfragen statt vier: listBySuffix(":<schüler>") liefert samt Wert alles, was auf den Schüler endet — neben
  // status:/testprogress: auch activitydone:<id>:<schüler> und manualaccess:<schüler>. Jede Anfrage ans Apps Script
  // kostet 2–3 s (unter Last deutlich mehr), und alle Schüler:innen teilen sich dasselbe Backend.
  const [subRes, statusRes] = await ladeSchuelerStand(sl);
  let actRes, maRes;
  if (statusRes.status === 'fulfilled') {
    const eigene = (statusRes.value && statusRes.value.items) || [];
    const ma = eigene.find(x => x.key === `manualaccess:${sl}`);
    actRes = { status: 'fulfilled', value: { keys: eigene.map(x => x.key).filter(k => k.indexOf('activitydone:') === 0) } };
    maRes = { status: 'fulfilled', value: { value: ma ? ma.value : null } };
  } else { // Sammelabfrage gescheitert -> alter Weg mit Einzelabfragen
    [actRes, maRes] = await Promise.allSettled([window.storage.list('activitydone:', true), window.storage.get(`manualaccess:${sl}`, true)]);
  }

  const letzteAbgabeAm = {}; // testId -> Zeitstempel (Zahl) der neuesten Abgabe dieses Schülers
  if (subRes.status === 'fulfilled') {
    (subRes.value && subRes.value.keys ? subRes.value.keys : []).forEach(k => {
      const parts = k.split(':');
      if (parts.length < 3 || parts[2] !== sl) return;
      if (k.endsWith('_manuell')) return;
      doneTests.add(parts[1]);
      const ts = Number(parts[3]);
      if (!Number.isNaN(ts) && (!letzteAbgabeAm[parts[1]] || ts > letzteAbgabeAm[parts[1]])) letzteAbgabeAm[parts[1]] = ts;
    });
  }

  if (actRes.status === 'fulfilled') {
    (actRes.value && actRes.value.keys ? actRes.value.keys : []).forEach(k => {
      const parts = k.split(':');
      if (parts.length >= 3 && parts[2] === sl) doneActs.add(parts[1]);
    });
  }

  erledigteSpieleAufDemGeraet(sl).forEach(id => doneActs.add(id));   // noch unterwegs zum Backend: zählt schon (11.11.2026)

  // Manuell freigeschalteter Zugriff (Quereinstieg) — NICHT als erledigt gewertet, nur zugänglich
  if (maRes.status === 'fulfilled' && maRes.value && maRes.value.value) {
    try { manualAccessUpTo = aufloeseManualAccessIndex(JSON.parse(maRes.value.value)); } catch (e) { /* skip */ }
  }

  // Lehrkraft-Freigabestatus je Test (nur für abgegebene Tests) + Kommentare + pausierte Entwürfe
  if (statusRes.status === 'fulfilled') {
    (statusRes.value.items || []).forEach(({ key: k, value }) => {
      const parts = k.split(':');
      if (parts[0] === 'status' && parts.length >= 3 && parts[2] === sl) {
        try {
          const obj = JSON.parse(value);
          if (doneTests.has(parts[1])) testApproval[parts[1]] = obj.status || 'offen';
          if (obj.comment) statusComments[parts[1]] = obj.comment;
          statusInfo[parts[1]] = obj;
          if (obj.reviewedAt) statusReviewedAt[parts[1]] = Date.parse(obj.reviewedAt) || 0;
        } catch (e) { /* skip */ }
      } else if (parts[0] === 'testprogress' && parts.length >= 3 && parts[2] === sl && value) {
        pausierteTests.add(parts[1]);
      }
    });
  }

  // Falls inzwischen eine neuere Anfrage (z.B. durch weiteres Tippen) gestartet wurde: dieses veraltete Ergebnis verwerfen
  // Arbeitsblätter zählen erst als erledigt, wenn die Lehrkraft „Heft ok“ gesetzt hat (oder das Blatt noch auf Papier
  // gemacht wurde: der Test zu diesem Schritt ist schon abgegeben)
  CURRICULUM.forEach(lf => lf.items.forEach(id => { if (istArbeitsblatt(id) && blattZustand(id, statusInfo[id], doneTests) === 'erledigt') doneTests.add(id); }));
  // Abgaben, die noch im Postausgang auf Internet warten, zählen hier schon als abgegeben (sonst würde der Test wieder angeboten)
  postausgangIds(sl).forEach(id => { if (!istArbeitsblatt(id)) doneTests.add(id); });
  // B1-Lesetests (O-16, 17.12.2026) kamen nachträglich in den Lernpfad: Wer im selben Lernfeld schon einen späteren Schritt
  // abgegeben hat, muss den Lesetest davor nicht nachholen (gilt als erledigt, bleibt zum freiwilligen Üben offen).
  CURRICULUM.forEach(lf => lf.items.forEach((id, i) => {
    if (/_lesen\d+$/.test(id) && !doneTests.has(id) && lf.items.slice(i + 1).some(x => doneTests.has(x) || doneActs.has(x))) doneTests.add(id);
  }));

  if (myRequestId !== progressRequestId) return;
  // Weg dieses Kindes: neue Grammatik-Bausteine oder angefangene alte Blöcke (lernpfadFuer in shared.js, O-18, 22.12.2026)
  setzeLernpfad(id => !istPruefkonto(name) && (doneTests.has(id) || doneActs.has(id) || pausierteTests.has(id) || !!statusInfo[id]));

  // Freischaltung berechnen: Lernfelder sind SEQUENZIELL. Nur im aktuell aktiven Lernfeld
  // (erstes noch nicht komplett abgeschlossenes) wird der nächste Schritt freigeschaltet.
  // Bereits komplett abgeschlossene Lernfelder bleiben zur Wiederholung sichtbar.
  // Zusätzlich: manuell freigeschalteter Bereich (Quereinstieg) macht ALLE Items bis einschließlich
  // des gewählten Lernfelds zugänglich, aber ohne sie als erledigt zu markieren.
  // WICHTIG: Für die FREISCHALTUNG (welcher Schritt als Nächstes dran ist) zählt die bloße Abgabe —
  // sonst würde der ganze Kurs stocken, bis die Lehrkraft jede einzelne Abgabe durchgesehen hat.
  // Für die ANZEIGE ("erledigt" grün) zählt zusätzlich die Freigabe durch die Lehrkraft (siehe getDisplayStatus).
  const unlocked = new Set();
  let activeLernfeldFound = false;
  function isDoneLocal(id, kind) {
    if (kind === 'activity') return doneActs.has(id);
    if (!doneTests.has(id)) return false;
    const ab = ablaufStatus(statusInfo[id], id);
    if (!KORREKTUR_SPERRT_WEITER || (ab !== 'zettel_offen' && ab !== 'wiederholung_frei')) return true;
    // "Muss wiederholt werden": zählt erst wieder als erledigt (schaltet den nächsten Schritt frei),
    // wenn seit der Bewertung neu abgegeben wurde.
    return !!(letzteAbgabeAm[id] && statusReviewedAt[id] && letzteAbgabeAm[id] > statusReviewedAt[id]);
  }

  // Bestandsschutz: Wer in einem SPÄTEREN Lernfeld schon etwas abgegeben hat, ist an den früheren
  // Lernfeldern faktisch vorbeigekommen (die Reihenfolge ist sequenziell). Sonst würden Schüler, die schon
  // mitten in A2 stehen, durch neu davor eingefügte Lernfelder (z. B. die A1-Lernfelder) wieder gesperrt.
  // Solche früheren Lernfelder bleiben zum (freiwilligen) Üben sichtbar, zählen aber NICHT als erledigt.
  const lfHatFortschritt = CURRICULUM.map(lf => lf.items.some(id => isDoneLocal(id, curriculumItemInfo(id).kind)));
  const spaeterFortschritt = lfHatFortschritt.map((_, i) => lfHatFortschritt.slice(i + 1).some(Boolean));

  CURRICULUM.forEach((lf, lfIndex) => {
    const lfDoneCount = lf.items.filter(id => isDoneLocal(id, curriculumItemInfo(id).kind)).length;
    const lfComplete = lfDoneCount === lf.items.length || spaeterFortschritt[lfIndex];
    const manuellFreigeschaltet = lfIndex <= manualAccessUpTo;

    if (manuellFreigeschaltet) {
      lf.items.forEach(id => unlocked.add(id));
    }
    if (lfComplete) {
      // Ganzes Lernfeld fertig -> alles zur Wiederholung sichtbar
      lf.items.forEach(id => unlocked.add(id));
    } else if (!activeLernfeldFound) {
      // Das ist das aktuell aktive Lernfeld: erledigte Schritte + genau der nächste
      activeLernfeldFound = true;
      if (FREIE_REIHENFOLGE.indexOf(lf.id) >= 0) { lf.items.forEach(id => unlocked.add(id)); return; }   // alle Blöcke gleichzeitig offen
      let nextFound = false;
      lf.items.forEach(id => {
        const done = isDoneLocal(id, curriculumItemInfo(id).kind);
        if (done) unlocked.add(id);
        else if (!nextFound) { unlocked.add(id); nextFound = true; }
      });
    }
    // Alle Lernfelder NACH dem aktiven bleiben komplett gesperrt (nichts hinzufügen), außer manuell freigeschaltet
  });

  if (istPruefkonto(name)) CURRICULUM.forEach(lf => lf.items.forEach(id => unlocked.add(id)));   // Prüfkonto: alles offen
   progressCache = { name, doneTests, doneActs, unlocked, manualAccessUpTo, testApproval, statusComments, statusInfo, pausierteTests, loaded: true };
  renderAll();
}

function isItemDone(id, kind) {
  return kind === 'activity' ? progressCache.doneActs.has(id) : progressCache.doneTests.has(id);
}

// Vier-Zustands-Anzeige:
// 'unerledigt' (rot) — noch gar nicht wirklich abgegeben
// 'wirdgeprueft' (blau) — abgegeben, aber von der Lehrkraft noch nicht bewertet
// 'wiederholen' (gelb) — Lehrkraft hat explizit "Wiederholen nötig" gesetzt
// 'erledigt' (grün) — Lehrkraft hat explizit "Kann weitermachen" gesetzt
function getDisplayStatus(id, kind) {
  if (kind === 'blatt') {   // Heft: offen -> „Fertig“ (Lehrkraft prüft) -> erledigt; „Noch nicht ok“ wie eine Rückgabe
    const z = blattZustand(id, (progressCache.statusInfo || {})[id], progressCache.doneTests);
    return z === 'erledigt' ? 'erledigt' : z === 'heft_zeigen' ? 'wirdgeprueft' : z === 'nochmal' ? 'zettel' : 'unerledigt';
  }
  if (kind === 'activity') {
    return progressCache.doneActs.has(id) ? 'erledigt' : 'unerledigt';
  }
  if (!progressCache.doneTests.has(id)) return 'unerledigt';
  const si = (progressCache.statusInfo || {})[id];
  const ab = ablaufStatus(si, id);   // Einstufungstest seit 11.11.2026 im selben Ablauf
  return ab === 'endgueltig' ? 'erledigt' : ab === 'wiederholung_frei' ? 'wiederholen' : ab === 'zettel_offen' ? 'zettel' : 'wirdgeprueft';
}

function renderAll() {
  renderJetztDran();
  renderProgressOverview();
  renderItemBrowser();
}

document.getElementById('startName').addEventListener('change', refreshProgress);

function renderProgressOverview() {
  const el = document.getElementById('progressOverview');
  const name = document.getElementById('startName').value.trim();
  if (!name) {
    el.innerHTML = `<p class="overview-empty">Wähle deinen Namen aus, um deinen Fortschritt zu sehen.</p>`;
    return;
  }
  if (!progressCache.loaded) {
    el.innerHTML = `<p class="overview-empty">Lade Fortschritt …</p>`;
    return;
  }

  const aktivLf = CURRICULUM[findAktivesLernfeldIndex()] || CURRICULUM[0];
  const zeigNiv = selectedNiveau || aktivLf.niveau;
  let html = `<div class="overview-wrap"><p class="overview-hint">Deine Lernfelder in ${zeigNiv} · zur Seite wischen →</p><div class="overview-grid">`;
  CURRICULUM.filter(lf => lf.niveau === zeigNiv).forEach(lf => {
    html += `<div class="overview-col${lf === aktivLf ? ' overview-col-aktuell' : ''}"><div class="overview-col-title">${lf.name}</div>`;
    lf.items.forEach((id, i) => {
      const info = curriculumItemInfo(id);
      const reichbar = progressCache.unlocked.has(id);
      let cls, icon;
      if (!reichbar) {
        cls = 'gesperrt'; icon = '○';
      } else {
        const status = getDisplayStatus(id, info.kind);
        if (status === 'erledigt') { cls = 'done'; icon = '✓'; }
        else if (status === 'wiederholen') { cls = 'wiederholen'; icon = '!'; }
        else if (status === 'zettel') { cls = 'zettel'; icon = '✎'; }
        else if (status === 'wirdgeprueft') { cls = 'wirdgeprueft'; icon = '⏳'; }
        else { cls = 'unerledigt'; icon = '○'; }
      }
      const typLabel = (ACTIVITIES[id] && ACTIVITIES[id].type === 'wdhauswertung') ? 'Auswertung' : typBezeichnung(info.kind, id);
      const kurz = /_lesen\d+$/.test(id) ? info.title : info.kind === 'test-final' ? 'Lernfeld-Test' : info.kind === 'eingangstest' ? info.title : titelMitSchritt(id, info.title);
      html += `<div class="overview-item ${cls}" data-id="${id}"><span class="icon">${icon}</span><span><span class="overview-item-title">${kurz}</span><span class="overview-item-typ">${typLabel}</span></span></div>`;
    });
    html += `</div>`;
  });
  html += `</div></div>`;
  el.innerHTML = html;
  const wrap = el.querySelector('.overview-wrap'), col = el.querySelector('.overview-col-aktuell');
  if (wrap && col) wrap.scrollLeft = Math.max(0, col.offsetLeft - wrap.offsetLeft - 8);
}

// ---------------- STARTSEITE: NIVEAU/LERNFELD-NAVIGATION ----------------
let selectedNiveau = null;
let selectedLernfeldIdx = null;

function findAktivesLernfeldIndex() {
  // Das erste Lernfeld, das noch nicht komplett VON DER LEHRKRAFT FREIGEGEBEN ist (oder das letzte, falls alles fertig).
  // Wichtig: hier zählt "erledigt" im vollen Sinn (abgegeben UND freigegeben), nicht nur abgegeben —
  // sonst würde die Ansicht automatisch von einem noch zu bewertenden Test wegspringen.
  // Lernfelder, bei denen der Schüler schon in einem späteren Lernfeld etwas abgegeben hat, zählen als vorbei
  // (Bestandsschutz, siehe refreshProgress) und werden nicht als "aktives" Lernfeld vorgeschlagen.
  const hatFortschritt = CURRICULUM.map(lf => lf.items.some(id => isItemDone(id, curriculumItemInfo(id).kind)));
  let natuerlicherIndex = CURRICULUM.length - 1;
  for (let i = 0; i < CURRICULUM.length; i++) {
    const lf = CURRICULUM[i];
    const alleFreigegeben = lf.items.every(id => getDisplayStatus(id, curriculumItemInfo(id).kind) === 'erledigt');
    const spaeterFortschritt = hatFortschritt.slice(i + 1).some(Boolean);
    if (!alleFreigegeben && !spaeterFortschritt) { natuerlicherIndex = i; break; }
  }
  // Manuell freigeschalteter Bereich (Quereinstieg) hat Vorrang für die Vorauswahl,
  // falls er weiter fortgeschritten ist als der natürliche Fortschritt (noch nichts wirklich erledigt).
  const manuellIndex = (progressCache.manualAccessUpTo != null) ? progressCache.manualAccessUpTo : -1;
  return Math.max(natuerlicherIndex, manuellIndex);
}

async function renderItemBrowser() {
  const name = document.getElementById('startName').value.trim();
  const niveauSelect = document.getElementById('niveauSelect');
  const lernfeldSelect = document.getElementById('lernfeldSelect');
  const listEl = document.getElementById('itemBrowserList');

  if (!name) {
    document.getElementById('itemBrowserFilters').classList.add('hidden');
    listEl.innerHTML = `<p class="overview-empty">Wähle deinen Namen aus, um deine Lerninhalte zu sehen.</p>`;
    return;
  }
  if (!progressCache.loaded) {
    listEl.innerHTML = `<p class="overview-empty">Lade …</p>`;
    return;
  }
  document.getElementById('itemBrowserFilters').classList.remove('hidden');

  // Welche Niveaus haben für diesen Schüler überhaupt zugängliche Inhalte?
  const niveausMitZugriff = NIVEAUS.filter(niv =>
    CURRICULUM.some(lf => lf.niveau === niv && lf.items.some(id => progressCache.unlocked.has(id)))
  );

  if (!niveausMitZugriff.length) {
    niveauSelect.innerHTML = '';
    lernfeldSelect.innerHTML = '';
    listEl.innerHTML = `<p class="overview-empty">Noch nichts freigeschaltet.</p>`;
    return;
  }

  // Aktives Lernfeld bestimmen (für Vorauswahl)
  const aktivIdx = findAktivesLernfeldIndex();
  const aktivNiveau = CURRICULUM[aktivIdx].niveau;

  if (!selectedNiveau || !niveausMitZugriff.includes(selectedNiveau)) {
    selectedNiveau = niveausMitZugriff.includes(aktivNiveau) ? aktivNiveau : niveausMitZugriff[0];
  }

  niveauSelect.innerHTML = niveausMitZugriff.map(niv => `<option value="${niv}" ${niv === selectedNiveau ? 'selected' : ''}>${niv}</option>`).join('');

  const lernfelderImNiveau = CURRICULUM
    .map((lf, idx) => ({ ...lf, idx }))
    .filter(lf => lf.niveau === selectedNiveau && lf.items.some(id => progressCache.unlocked.has(id)));

  if (selectedLernfeldIdx === null || !lernfelderImNiveau.some(lf => lf.idx === selectedLernfeldIdx)) {
    const passendAktiv = lernfelderImNiveau.find(lf => lf.idx === aktivIdx);
    selectedLernfeldIdx = passendAktiv ? passendAktiv.idx : lernfelderImNiveau[0].idx;
  }

  lernfeldSelect.innerHTML = lernfelderImNiveau.map(lf => `<option value="${lf.idx}" ${lf.idx === selectedLernfeldIdx ? 'selected' : ''}>${lf.name}</option>`).join('');

  await renderLernfeldItems(selectedLernfeldIdx, name);
}

async function renderLernfeldItems(lfIdx, name) {
  const listEl = document.getElementById('itemBrowserList');
  const lf = CURRICULUM[lfIdx];
  listEl.innerHTML = '';

  for (const id of lf.items) {
    if (!progressCache.unlocked.has(id)) continue;
    const info = curriculumItemInfo(id);
    const isActivity = info.kind === 'activity';
    const isGrammatik = info.kind === 'grammatik';
    const status = getDisplayStatus(id, info.kind); // 'erledigt' | 'wiederholen' | 'unerledigt'
    const typLabel = (info.kind === 'test' || info.kind === 'activity') ? '' : typBezeichnung(info.kind, id) + ':'; // bei Test/Spiel steht die Art schon im Titel

    let kommentar = '';
    if (!isActivity && status !== 'unerledigt') {
      kommentar = progressCache.statusComments[id] || '';
    }

    let hatPausiertenFortschritt = false;
    if (!isActivity && status === 'unerledigt') {
      hatPausiertenFortschritt = progressCache.pausierteTests.has(id);
    }

    const statusBadge = info.kind === 'blatt'
      ? (status === 'erledigt' ? `<span class="status-pill gruen">✓ Heft ist ok</span>` : status === 'wirdgeprueft' ? `<span class="status-pill blau">✏️ Zeig dein Heft deiner Lehrkraft</span>`
         : status === 'zettel' ? `<span class="status-pill gelb">✏️ Überarbeite dein Heft</span>` : `<span class="status-pill rot">noch offen</span>`)
      : isActivity
      ? (status === 'erledigt' ? `<span class="status-pill gruen">✓ erledigt</span>` : `<span class="status-pill rot">noch offen</span>`)
      : status === 'erledigt'
        ? `<span class="status-pill gruen">✓ Fertig! Dieser Test ist erledigt.</span>`
        : status === 'wiederholen'
          ? `<span class="status-pill gelb">Mache nur die falschen Aufgaben noch einmal.</span>`
          : status === 'zettel'
            ? `<span class="status-pill gelb">✎ Schreibe die Korrektur in dein Heft.</span>`
            : status === 'wirdgeprueft'
              ? `<span class="status-pill blau">⏳ wird geprüft</span>`
              : hatPausiertenFortschritt
                ? `<span class="status-pill blau">⏸ pausiert</span>`
                : `<span class="status-pill rot">noch offen</span>`;

    // Knöpfe je Zustand (Ablauf Korrektur/Rückgabe): erledigt und "wird geprüft" haben keinen Knopf mehr,
    // bei der Rückgabe gibt es nur "Ergebnis ansehen", erst nach dem Haken der Lehrkraft auch "Wiederholen".
    const si = (progressCache.statusInfo || {})[id];
    const ergebnisBtnHtml = (!isActivity && si && si.reviewKey && (status === 'zettel' || status === 'wiederholen')) ? '<button type="button" class="btn small secondary ergebnis-btn" style="margin-top:8px;">Ergebnis ansehen</button>' : '';
    const hauptKnopf = info.kind === 'blatt' ? (status === 'erledigt' ? 'Ansehen' : 'Öffnen') : (ACTIVITIES[id] && ACTIVITIES[id].type === 'wdhauswertung') ? 'Ansehen' : isActivity ? (status !== 'unerledigt' ? 'Nochmal machen' : 'Üben')
      : status === 'unerledigt' ? (hatPausiertenFortschritt ? 'Fortsetzen' : 'Starten')
      : status === 'wiederholen' ? 'Wiederholen' : '';
    const card = document.createElement('div');
    card.className = 'ib-item-card';
    const sub = (isActivity || isGrammatik || info.kind === 'blatt') ? ACTIVITIES[id].sub : TESTS[id].sub;
    card.innerHTML = `
      <div class="ib-item-info">
        <div class="ib-item-typ">${typLabel}</div>
        <h3>${anzeigeTitel(id, info.title)}</h3>
        <p>${sub || ''}</p>
        ${statusBadge}
        ${kommentar ? `<div class="repeat-badge">${escapeHtml(kommentar)}</div>` : ''}
        ${ergebnisBtnHtml}${kannNochmalAnsehen(id, info.kind, status) ? '<button type="button" class="btn small secondary ansehen-btn" style="margin-top:8px;">Nochmal ansehen</button>' : ''}
      </div>
      ${hauptKnopf ? `<button class="btn small haupt-btn ${status !== 'unerledigt' ? 'secondary' : ''}">${hauptKnopf}</button>` : ''}
    `;
    const hb = card.querySelector('.haupt-btn');
    if (hb) hb.addEventListener('click', () => {
      if (isActivity || isGrammatik || info.kind === 'blatt') openActivity(id); else startTest(id, name);
    });
    const eb = card.querySelector('.ergebnis-btn'); if (eb) eb.addEventListener('click', () => zeigeErgebnis(id, name));
    const ab = card.querySelector('.ansehen-btn'); if (ab) ab.addEventListener('click', () => nochmalAnsehen(id, name, ab));
    listEl.appendChild(card);
  }
  if (!listEl.children.length) {
    listEl.innerHTML = `<p class="overview-empty">In diesem Lernfeld ist für dich noch nichts frei.</p>`;
  }
}

document.getElementById('niveauSelect').addEventListener('change', (e) => {
  selectedNiveau = e.target.value;
  selectedLernfeldIdx = null; // im neuen Niveau neu bestimmen
  renderItemBrowser();
  renderProgressOverview();   // Karte zeigt das gewählte Niveau
});
document.getElementById('lernfeldSelect').addEventListener('change', (e) => {
  selectedLernfeldIdx = parseInt(e.target.value, 10);
  renderLernfeldItems(selectedLernfeldIdx, document.getElementById('startName').value.trim());
});

document.getElementById('actBack').addEventListener('click', geheZurueck);

refreshProgress();

let currentActivityId = null;
let currentActivityName = "";

const spielGemeldet = new Set();   // activitydone-Schlüssel, die in dieser Sitzung schon gemeldet wurden
function markActivityDone(activityId) {
  const name = currentActivityName || document.getElementById('startName').value.trim();
  if (!name || !activityId) return;
  if (progressCache.name === name && progressCache.doneActs) progressCache.doneActs.add(activityId);   // sofort, ohne Internet
  const key = `activitydone:${activityId}:${slug(name)}`;
  if (spielGemeldet.has(key)) return;   // render() läuft am Ende öfter — nur einmal senden
  spielGemeldet.add(key);
  try { imHintergrundSenden([{ key, value: JSON.stringify({ timestamp: new Date().toISOString() }) }]); } catch (e) { /* Speicher nicht verfügbar */ }
}
// Wie eine Abgabe über den Postausgang (student_blatt.js), aber ohne Warten und ohne Hinweis im Abgabe-Bildschirm
function imHintergrundSenden(items) {
  const id = String(Date.now()) + Math.random().toString(36).slice(2, 6);
  const gemerkt = postausgangSetzen(postausgang().concat([{ id, items, am: Date.now() }]));
  unterwegs.add(id);
  speichereVieleMitRetry(items, 3).then(() => { if (gemerkt) postausgangSetzen(postausgang().filter(x => x.id !== id)); },
    () => nachsendenPlanen(20000)).finally(() => unterwegs.delete(id));
}
function erledigteSpieleAufDemGeraet(sl) {   // im Postausgang wartende oder in dieser Sitzung gemeldete Spiele dieses Kindes
  const ids = new Set();
  const nimm = k => { const t = String(k).split(':'); if (t[0] === 'activitydone' && t[2] === sl) ids.add(t[1]); };
  postausgang().forEach(x => x.items.forEach(it => nimm(it.key)));
  spielGemeldet.forEach(nimm);
  return ids;
}

async function openActivity(actId, ansehenAbgabe) {
  const a = ACTIVITIES[actId];
  grammatikAnsehen = (a && a.type === 'grammatikblock' && ansehenAbgabe) || null; nurAnsehenModus('view-activity', !!grammatikAnsehen);
  wiederholungsRunde = false;
  currentActivityId = actId;
  currentActivityName = document.getElementById('startName').value.trim();
  document.getElementById('actTitle').textContent = anzeigeTitel(actId, a.title);
  document.getElementById('actSub').textContent = a.sub;
  setzeKopfzeile('view-activity', actId);
  setzeBildQuelle('view-activity', actId);
  showView('view-activity');
  if (a.type !== 'arbeitsblatt') {   // Arbeitsblätter laden ihre eigenen Bilder (09.11.2026)
    if (!basisBilderDa()) { document.getElementById('actBody').innerHTML = '<p class="hint">Bilder werden geladen …</p>'; }
    await ladeSchrittBilder(actId);
  }
  if (currentActivityId !== actId) return;
  if (a.type === 'domino') buildDomino(a);
  else if (a.type === 'quartett') buildQuartett(a);
  else if (a.type === 'wortarten') buildWortarten(a);
  else if (a.type === 'brettspiel') buildBrettspiel(a);
  else if (a.type === 'quizkarten') buildQuizkarten(a);
  else if (a.type === 'schlangenbauen') buildSchlangenbauen(a);
  else if (a.type === 'memory') buildMemory(a);
  else if (a.type === 'wortbauen') buildWortbauen(a);
  else if (a.type === 'dreier' || a.type === 'vierer') buildDreier(a);
  else if (a.type === 'vierseitenpuzzle') buildVierseitenpuzzle(a);
  else if (a.type === 'lesespur') buildLesespur(a);
  else if (a.type === 'wdhauswertung') zeigeWdhAuswertung(a);
  else if (a.type === 'arbeitsblatt') zeigeArbeitsblatt(a, actId);
  else if (a.type === 'grammatikblock') {
    document.getElementById('actBody').innerHTML = '<p class="hint">Lädt …</p>';
    if (grammatikAnsehen) { buildGrammatikblock(a, { gesperrt: {}, daten: {}, hinweis: '', teilweise: false }); ansehenGrammatikFuellen(a); return; }
    const wiederholung = await ermittleGrammatikWiederholungsfilter(actId, currentActivityName, a);
    buildGrammatikblock(mitParallelsaetzen(a, actId, wiederholung), wiederholung);
    grammatikAutosaveStarten();
    if (!wiederholung.teilweise) restoreGrammatikProgressIfAny(actId, currentActivityName);
    else {
      lokalLoeschen(`testprogress:${actId}:${slug(currentActivityName)}`);
      // Bei gezielter Punkt-Wiederholung KEIN altes "später fortsetzen"-Draft laden — das würde die
      // vorausgefüllten/gesperrten Punkte wieder überschreiben. Ein evtl. alter Draft wird verworfen.
      try { await window.storage.delete(`testprogress:${actId}:${slug(currentActivityName)}`, true); } catch (e) { /* egal */ }
    }
  }
}

// Ermittelt, ob die Lehrkraft bei der letzten Kontrolle nur bestimmte Erklärungspunkte (1–9) zur
// Wiederholung markiert hat statt des ganzen Blocks. Falls ja: die übrigen Punkte werden aus der
// letzten Abgabe vorausgefüllt und gesperrt, nur die markierten Punkte bleiben editierbar — genau
// das gleiche Prinzip wie bei der Teil-Wiederholung normaler Vokabeltests.
async function ermittleGrammatikWiederholungsfilter(id, name, a) {
  const leer = { gesperrt: {}, daten: {}, hinweis: '', teilweise: false };
  try {
    const statusRes = await holeStatus(id, name);
    if (!statusRes || !statusRes.value) return leer;
    const statusObj = JSON.parse(statusRes.value);
    wiederholungsRunde = ablaufStatus(statusObj) === 'wiederholung_frei'; // merkt sich: diese Abgabe ist eine Wiederholung
    if (!wiederholungsRunde) return leer;
    const alleNummern = a.punkte.map(p => p.nr);

    if (statusObj.wiederholenGrammatik && typeof statusObj.wiederholenGrammatik === 'object') {
      const wg = statusObj.wiederholenGrammatik;
      const wrongCount = alleNummern.reduce((s, nr) => s + ((wg[nr] || []).length), 0);
      if (!wrongCount) return leer;
      const totalCount = a.punkte.reduce((s, p) => s + p.uebung.items.length, 0);
      if (wrongCount >= totalCount) return leer;

      const listRes2 = await window.storage.list(`submission:${id}:${slug(name)}:`, true);
      const keys2 = (listRes2 && listRes2.keys) || [];
      if (!keys2.length) return leer;
      const letzterKey2 = keys2.slice().sort().slice(-1)[0];
      const subRes2 = await window.storage.get(letzterKey2, true);
      if (!subRes2 || !subRes2.value) return leer;
      const sub2 = JSON.parse(subRes2.value);
      const raState2 = sub2.raState || {};

      const gesperrt2 = {}, daten2 = {};
      a.punkte.forEach(p => {
        const wrongIdx = new Set((wg[p.nr] || []).map(Number));
        daten2[p.nr] = raState2[p.nr] || [];
        if (!wrongIdx.size) { gesperrt2[p.nr] = true; return; }
        gesperrt2[p.nr] = new Set(p.uebung.items.map((_, ii) => ii).filter(ii => !wrongIdx.has(ii)));
      });
      return {
        gesperrt: gesperrt2, daten: daten2, teilweise: true, vorher: sub2.teilDetails || [],
        hinweis: `<p style="color:var(--warn); font-size:14px;">Deine Lehrkraft möchte, dass du nur die ${wrongCount} markierte${wrongCount === 1 ? '' : 'n'} Aufgabe${wrongCount === 1 ? '' : 'n'} wiederholst — der Rest ist schon eingetragen.</p>`,
      };
    }

    if (!Array.isArray(statusObj.punkteWiederholen) || !statusObj.punkteWiederholen.length) return leer;
    const ausgewaehlt = new Set(statusObj.punkteWiederholen);
    if (alleNummern.every(nr => ausgewaehlt.has(nr))) return leer;

    const listRes = await window.storage.list(`submission:${id}:${slug(name)}:`, true);
    const keys = (listRes && listRes.keys) || [];
    if (!keys.length) return leer;
    const letzterKey = keys.slice().sort().slice(-1)[0];
    const subRes = await window.storage.get(letzterKey, true);
    if (!subRes || !subRes.value) return leer;
    const sub = JSON.parse(subRes.value);
    const raState = sub.raState || {};

    const gesperrt = {}, daten = {};
    alleNummern.forEach(nr => {
      gesperrt[nr] = !ausgewaehlt.has(nr);
      daten[nr] = raState[nr] || [];
    });
    const nurDiese = alleNummern.filter(nr => ausgewaehlt.has(nr)).join(', ');
    return {
      gesperrt, daten, teilweise: true, vorher: sub.teilDetails || [],
      hinweis: `<p style="color:var(--warn); font-size:14px;">Deine Lehrkraft möchte, dass du diesmal nur Aufgabe ${nurDiese} wiederholst — der Rest ist schon eingetragen.</p>`,
    };
  } catch (e) {
    return leer;
  }
}

// ---------------- ÜBUNG: GRAMMATIKBLOCK ----------------
// Verhält sich wie ein Test: kein Sofort-Feedback pro Feld, eine Abgabe für den ganzen Block,
// Lehrkraft-Kontrolle vor Freigabe, Speichern & später fortsetzen, gezielte Punkt-Wiederholung.
let currentGrammatikGesperrt = {};
let currentGrammatikVorherigeDaten = {};

function buildGrammatikblock(a, wiederholung) {
  const body = document.getElementById('actBody');
  currentGrammatikGesperrt = wiederholung.gesperrt || {};
  currentGrammatikVorherigeDaten = wiederholung.daten || {};

  let html = a.wiederholungB1 ? `<p class="hint">Bearbeite alle Aufgaben. Am Ende schickst du den ganzen Block auf einmal ab — deine Lehrkraft bespricht ihn danach mit dir.</p>` : `<p class="hint">Lies jede Erklärung, dann bearbeite die passende Aufgabe dazu. Am Ende schickst du den ganzen Block auf einmal ab — deine Lehrkraft bespricht ihn danach mit dir.</p>`;
  html += wiederholung.hinweis || '';

  a.punkte.forEach((p, pi) => {
    const gesperrtInfo = currentGrammatikGesperrt[p.nr];
    const gesperrtGanz = gesperrtInfo === true;
    const vorherige = currentGrammatikVorherigeDaten[p.nr] || [];
    html += `
      <div class="grammatik-erklaerung">
        <div class="grammatik-nr">${p.nr}</div>
        <div class="grammatik-inhalt">
          <h3>${escapeHtml(p.titel)}</h3>
          <div class="grammatik-text">${escapeHtml(p.erklaerung).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</div>
        </div>
      </div>
      <div class="grammatik-uebung">
        <div class="grammatik-uebung-titel">✎ Aufgabe ${p.nr}${gesperrtGanz ? ' <span class="locked-tag">bereits erledigt</span>' : ''}</div>
    ` + (p.heft && !window.GRAMMATIK_HEFT_AUS ? '' : `<p class="hint auftrag">${escapeHtml(p.uebung.anleitung)}</p>`);   // Heft-Aufgabe: Anleitung steht im „Ins Heft“-Kasten
    if (p.heft && !window.GRAMMATIK_HEFT_AUS) {   // Heft-Aufgabe: Sätze ins Heft schreiben (Grammatik-Hybrid 02.11.2026; HEFT_AUS nur für ältere Prüfungen)
      const offen = p.uebung.items.map((item, ii) => ({ item, ii })).filter(x => !istGesperrt(gesperrtInfo, x.ii));
      const frei = offen.every(x => /^Satz \d+$/.test(x.item.frage));   // freie Sätze: keine Liste „Satz 1, Satz 2 …“
      html += `<div class="blatt-auftrag wo-heft gb-heft">${WO_SYMBOL.heft}<p><strong class="blatt-wo">Ins Heft:</strong> ${escapeHtml(p.uebung.anleitung)} Schreibe ${frei ? `${offen.length} ${offen.length === 1 ? 'Satz' : 'Sätze'} – ` : ''}jeden Satz ganz und mit Nummer. Deine Lehrkraft schaut sie im Heft an.</p></div>`
        + (frei ? `</div>`   // freie Sätze: keine Liste „Satz 1, Satz 2 …“
        : (opts => opts.length ? `<div class="blatt-blasen gb-heft-auswahl"><span class="blatt-blase">${opts.map(o => escapeHtml(o)).join(' • ')}</span></div>` : '')(   // Auswahl-Aufgaben: Möglichkeiten zum Abschreiben zeigen
            [...new Set(p.uebung.items.flatMap(i => i.optionen || []))])
          + `<ol class="blatt-saetze gb-heft-liste">${offen.map(x => `<li value="${x.ii + 1}">${escapeHtml(x.item.frage)}</li>`).join('')}</ol></div>`);
      return;
    }
    p.uebung.items.forEach((item, ii) => {
      const key = `gb-${pi}-${ii}`;
      if (istGesperrt(gesperrtInfo, ii)) {
        html += `
          <div class="grammatik-item">
            <div class="grammatik-frage">${escapeHtml(item.frage)}</div>
            <div style="color:var(--ink-soft); padding:8px 0;">„${escapeHtml(vorherige[ii] || '')}"</div>
          </div>
        `;
      } else {
        html += `
          <div class="grammatik-item">
            <div class="grammatik-frage">${escapeHtml(item.frage)}</div>
            ${item.woerter ? wortkartenHtml(key, item.woerter) : item.optionen ? `<select class="text-input gb-input gb-auswahl" data-key="${key}" style="width:100%;"><option value="">– bitte wählen –</option>${item.optionen.map(o => `<option value="${escAttr(o)}">${escapeHtml(o)}</option>`).join('')}</select>` : `<input type="text" class="text-input gb-input" data-key="${key}" style="width:100%;">`}
          </div>
        `;
      }
    });
    html += `</div>`;
  });

  html += `<div id="grammatikAbgabeBereich" style="margin-top:18px;"></div>`;
  body.innerHTML = html;
  renderGrammatikAbgabeBereich(a);
}

function renderGrammatikAbgabeBereich(a) {
  const bereich = document.getElementById('grammatikAbgabeBereich');
  bereich.innerHTML = `
    <button class="btn full" id="grammatikAbgebenBtn" style="font-size:16px; padding:14px;">Block abgeben</button>
    <button class="btn secondary full" id="grammatikSpaeterBtn" style="margin-top:10px;">Speichern &amp; später fortsetzen</button>
  `;
  document.getElementById('grammatikAbgebenBtn').addEventListener('click', () => submitGrammatikblock(a));
  document.getElementById('grammatikSpaeterBtn').addEventListener('click', async () => {
    const btn = document.getElementById('grammatikSpaeterBtn');
    btn.disabled = true;
    btn.textContent = 'Speichere …';
    const ok = await saveGrammatikProgressNow();
    if (ok) {
      await refreshProgress();
      showView('view-start');
    } else {
      btn.textContent = 'Fehler — nochmal versuchen';
      btn.disabled = false;
      setTimeout(() => { btn.textContent = 'Speichern & später fortsetzen'; }, 2500);
    }
  });
}

async function saveGrammatikProgressNow() {
  const payload = baueGrammatikEntwurf();
  lokalSichern(`testprogress:${currentActivityId}:${slug(currentActivityName)}`, payload);
  try {
    await window.storage.set(`testprogress:${currentActivityId}:${slug(currentActivityName)}`, JSON.stringify(payload), true);
    return true;
  } catch (e) {
    return false;
  }
}

async function restoreGrammatikProgressIfAny(id, name) {
  let res = null;
  try { res = await window.storage.get(`testprogress:${id}:${slug(name)}`, true); } catch (e) { /* kein Entwurf auf dem Server oder kein Netz */ }
  let payload = null;
  try { payload = res && res.value ? JSON.parse(res.value) : null; } catch (e) { payload = null; }
  payload = neuererEntwurf(payload, lokalLesen(`testprogress:${id}:${slug(name)}`));
  if (!payload || payload.kind !== 'grammatik' || currentActivityId !== id) return;
  Object.entries(payload.felder || {}).forEach(([key, val]) => {
    const el = document.querySelector(`#actBody .gb-input[data-key="${CSS.escape(key)}"]`);
    if (el) { el.value = val; if (el.closest && el.closest('.wo-feld')) wortkartenAusWert(el); }
  });
  const bereich = document.getElementById('grammatikAbgabeBereich');
  if (bereich) {
    bereich.insertAdjacentHTML('beforebegin', `<div class="fortschritt-geladen-hinweis">↩️ Dein bisheriger Fortschritt von ${payload.gespeichertAm ? new Date(payload.gespeichertAm).toLocaleString('de-DE') : 'deinem letzten Versuch'} wurde geladen. Mach einfach weiter!</div>`);
  }
}

async function submitGrammatikblock(a) {
  const btn = document.getElementById('grammatikAbgebenBtn');
  btn.disabled = true;
  btn.textContent = 'Wird gesendet …';

  const teilDetails = [];
  const raState = {};
  let autoCorrect = 0, autoTotal = 0;

  a.punkte.forEach((p, pi) => {
    const gesperrtInfo = currentGrammatikGesperrt[p.nr];   // true (ganze Aufgabe) oder Menge der gesperrten Teilaufgaben
    const vorherige = currentGrammatikVorherigeDaten[p.nr] || [];
    const antworten = [];
    p.uebung.items.forEach((item, ii) => {
      if (!item.manuell) autoTotal++;
      const korrektAnzeige = Array.isArray(item.antwort) ? (item.satz ? item.antwort[0] : item.antwort.join(' / ')) : item.antwort;   // Satz: ein Lösungsvorschlag
      if (istGesperrt(gesperrtInfo, ii)) {
        // Unverändert aus der letzten Abgabe übernehmen — dieser Punkt wurde nicht neu bearbeitet
        const wert = vorherige[ii] || '';
        antworten.push(wert);
        teilDetails.push({ frage: item.frage, antwort: wert, korrekt: item.manuell ? null : true, korrektAntwort: korrektAnzeige, punktNr: p.nr, itemIdx: ii });
        if (!item.manuell) autoCorrect++;
      } else if (p.heft && !window.GRAMMATIK_HEFT_AUS) {   // im Heft — die Lehrkraft bewertet beim Abhaken (korrekt: null)
        antworten.push('');
        teilDetails.push({ frage: item.frage, antwort: '(im Heft)', korrekt: null, korrektAntwort: korrektAnzeige, punktNr: p.nr, itemIdx: ii, heft: true });
      } else {
        const input = document.querySelector(`#actBody .gb-input[data-key="gb-${pi}-${ii}"]`);
        const wert = input ? input.value.trim() : '';
        antworten.push(wert);
        const korrektRoh = item.regel ? pruefeRegel(item, wert) : item.manuell ? (wert === '' ? false : null) : wert !== '' && mitLueckenKontext(input, wert, w => pruefeGrammatikItem(item, w));
        const korrekt = (item.satz && wert !== '' && korrektRoh === false) ? null : korrektRoh;   // Satz ohne passende Variante: Lehrkraft entscheidet
        if (korrekt) autoCorrect++;
        teilDetails.push({ frage: item.frage, antwort: wert || '(keine Antwort)', korrekt, korrektAntwort: korrektAnzeige, punktNr: p.nr, itemIdx: ii });
      }
    });
    raState[p.nr] = antworten;
  });

  teilDetails.forEach(d => { const p = a.punkte.find(x => x.nr === d.punktNr), it = p && p.uebung.items[d.itemIdx]; if (it && it.parallel) d.parallel = it.parallel; });
  const submission = {
    name: currentActivityName, testId: currentActivityId, testTitle: a.title,
    timestamp: new Date().toISOString(), isGrammatikblock: true, mitHeft: a.punkte.some(p => p.heft),
    autoCorrect, autoTotal, teilDetails, raState, teil3: [],
  };

  try {
    const key = `submission:${currentActivityId}:${slug(currentActivityName)}:${Date.now()}`;
    const entwurfKey = `testprogress:${currentActivityId}:${slug(currentActivityName)}`;
    await grammatikAutosaveBeenden();
    const wie = await abgabeSichernUndSenden([{ key, value: JSON.stringify(submission) }, { key: `status:${currentActivityId}:${slug(currentActivityName)}`, value: JSON.stringify(Object.assign(neuerStatusNachAbgabe(), a.punkte.some(p => p.heft) ? { heft: true } : {})) }, { key: entwurfKey, loeschen: true }], entwurfKey);
    zeigeAbgabeHinweis(wie);   // lokal geloescht wird erst nach dem Senden
    document.getElementById('doneName').textContent = currentActivityName;
    nachAbgabe(); showView('view-done', { ersetzen: true });
  } catch (e) {
    alert('Der Block konnte nicht gespeichert werden (' + (e && e.message ? e.message : 'Speicherfehler') + '). Bitte kurz warten und nochmal auf „Block abgeben" tippen — deine Antworten sind noch da.');
    btn.disabled = false;
    btn.textContent = 'Block abgeben';
  }
}

// ---------------- ÜBUNG: DOMINO-KETTE (echtes Legespiel mit 2-seitigen Steinen) ----------------
function dominoHaelfte(w) {
  return String(w).indexOf('BILD:') === 0 ? `<span class="half half-bild" data-bild="${String(w).slice(5)}"><img src="${iconSrc(String(w).slice(5))}" alt=""></span>` : `<span class="half">${w}</span>`;
}
function buildDomino(a) {
  const body = document.getElementById('actBody');
  const pairs = a.anzahl ? gemischt(a.pairs).slice(0, a.anzahl) : a.pairs; // [[wordA, wordB], ...]; anzahl: zufällige Auswahl je Spiel

  // Gegenteil-Nachschlage-Tabelle aus den Paaren aufbauen
  const oppMap = {};
  pairs.forEach(([x,y]) => { oppMap[x] = y; oppMap[y] = x; });

  // Steine bauen: START + alle Paare abwechselnd verkettet + ZIEL
  const flat = ["START", ...pairs.flat(), "ZIEL"];
  const allTiles = [];
  for (let i = 0; i < flat.length; i += 2) {
    allTiles.push({ id: i/2, a: flat[i], b: flat[i+1] });
  }

  let board = [ { a: allTiles[0].a, b: allTiles[0].b } ]; // Startstein liegt schon
  let openEnd = allTiles[0].b; // "alt"
  let pool = allTiles.slice(1).sort(() => 0.5 - Math.random());

  function resetGame() {
    board = [ { a: allTiles[0].a, b: allTiles[0].b } ];
    openEnd = allTiles[0].b;
    pool = allTiles.slice(1).sort(() => 0.5 - Math.random());
    render();
  }

  function tileHtml(t, extraClass) {
    return `<div class="domino-piece ${extraClass||''}" data-id="${t.id}">
      ${dominoHaelfte(t.a)}<span class="divider"></span>${dominoHaelfte(t.b)}
    </div>`;
  }

  function render() {
    const done = openEnd === "ZIEL";
    if (done) markActivityDone(currentActivityId);

    let boardHtml = board.map((t, i) => {
      const cls = i === 0 ? 'placed start' : 'placed';
      return `<div class="domino-piece ${cls}">${dominoHaelfte(t.a)}<span class="divider"></span>${dominoHaelfte(t.b)}</div>`;
    }).join('<span class="domino-link">→</span>');

    let html = `
      <p class="hint auftrag">Tippe einen Stein an, der mit „<strong>${done ? 'ZIEL' : openEnd}</strong>" zusammenpasst${a.passtText != null ? a.passtText : ' (Gegenteil)'}. Beide Seiten eines Steins kannst du nutzen.</p>
      <div class="domino-board"><div class="domino-track">${boardHtml}</div></div>
    `;

    if (done) {
      html += `
        <div class="domino-done">
          <div class="big-icon">🎉</div>
          <h2 style="font-family:Georgia,serif; margin:6px 0;">Ziel erreicht!</h2>
          <p style="color:var(--ink-soft);">Alle ${allTiles.length} Steine richtig angelegt.</p>
          <button class="btn" id="dominoRestart" style="margin-top:14px;">Nochmal spielen</button>
        </div>`;
    } else {
      html += `
        <div class="section-label" style="margin-top:22px;">Deine Steine (${pool.length})</div>
        <div class="domino-pool">${pool.map(t => tileHtml(t)).join('')}</div>
      `;
    }
    body.innerHTML = html;

    if (done) {
      document.getElementById('dominoRestart').addEventListener('click', resetGame);
      return;
    }

    body.querySelectorAll('.domino-pool .domino-piece').forEach(el => {
      el.addEventListener('click', () => {
        const id = parseInt(el.getAttribute('data-id'), 10);
        const tile = pool.find(t => t.id === id);
        const wantedNext = oppMap[openEnd];
        let orientedTile = null;
        if (tile.a === wantedNext) orientedTile = { a: tile.a, b: tile.b };
        else if (tile.b === wantedNext) orientedTile = { a: tile.b, b: tile.a };

        if (orientedTile) {
          el.classList.add('correct');
          setTimeout(() => {
            board.push(orientedTile);
            openEnd = orientedTile.b;
            pool = pool.filter(t => t.id !== id);
            render();
          }, 280);
        } else {
          el.classList.add('incorrect');
          setTimeout(() => el.classList.remove('incorrect'), 450);
        }
      });
    });
  }
  render();
}

// ---------------- ÜBUNG: ADJEKTIV-QUARTETT (Sammelspiel) ----------------
function buildQuartett(a) {
  const body = document.getElementById('actBody');
  const families = (a.anzahl ? gemischt(a.items).slice(0, a.anzahl) : a.items).map((it, fIdx) => ({
    fIdx,
    label: it.positiv,
    cards: [
      { word: it.positiv, role: 'Positiv' },
      { word: it.komparativ, role: 'Komparativ' },
      { word: it.superlativ, role: 'Superlativ' },
      { word: it.gegenteil, role: 'Gegenteil' },
    ],
  }));

  let allCards = [];
  families.forEach(fam => fam.cards.forEach((c, ci) => {
    allCards.push({ id: `${fam.fIdx}-${ci}`, word: c.word, family: fam.fIdx });
  }));

  let pool = [];
  let selected = [];
  let collected = []; // family indices
  let shakeIds = [];

  function resetGame() {
    pool = allCards.slice().sort(() => 0.5 - Math.random());
    selected = [];
    collected = [];
    shakeIds = [];
    render();
  }

  function render() {
    const done = collected.length === families.length;
    if (done) markActivityDone(currentActivityId);

    let collectedHtml = collected.map(fIdx => `<span class="quartett-collected-badge">✓ ${families[fIdx].label}</span>`).join('');

    let poolHtml = pool.map(c => {
      const isSel = selected.includes(c.id);
      const isShake = shakeIds.includes(c.id);
      return `<div class="quartett-card${isSel ? ' selected' : ''}${isShake ? ' incorrect' : ''}" data-id="${c.id}">${c.word}</div>`;
    }).join('');

    let html = `
      <p class="hint auftrag">Finde die 4 zusammengehörigen Karten (Positiv, Komparativ, Superlativ, Gegenteil) und sammle die Familie.</p>
      ${collected.length ? `<div class="quartett-collected-row">${collectedHtml}</div>` : ''}
    `;

    if (done) {
      html += `
        <div class="domino-done">
          <div class="big-icon">🃏</div>
          <h2 style="font-family:Georgia,serif; margin:6px 0;">Alle Quartette gesammelt!</h2>
          <p style="color:var(--ink-soft);">Du hast alle ${families.length} Familien gefunden.</p>
          <button class="btn" id="quartettRestart" style="margin-top:14px;">Nochmal spielen</button>
        </div>`;
    } else {
      html += `
        <div class="quartett-pool">${poolHtml}</div>
        <div class="check-btn-row" style="margin-top:16px;">
          <button class="btn" id="quartettCheck" ${selected.length === 4 ? '' : 'disabled'}>Familie prüfen (${selected.length}/4)</button>
          <button class="btn secondary" id="quartettClear" ${selected.length ? '' : 'disabled'}>Auswahl leeren</button>
        </div>
      `;
    }
    body.innerHTML = html;

    if (done) {
      document.getElementById('quartettRestart').addEventListener('click', resetGame);
      return;
    }

    body.querySelectorAll('.quartett-card').forEach(el => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-id');
        if (selected.includes(id)) {
          selected = selected.filter(x => x !== id);
        } else if (selected.length < 4) {
          selected.push(id);
        }
        render();
      });
    });

    const checkBtn = document.getElementById('quartettCheck');
    if (checkBtn) checkBtn.addEventListener('click', () => {
      const cards = pool.filter(c => selected.includes(c.id));
      const sameFamily = cards.every(c => c.family === cards[0].family);
      if (sameFamily) {
        const fIdx = cards[0].family;
        collected.push(fIdx);
        pool = pool.filter(c => !selected.includes(c.id));
        selected = [];
        render();
      } else {
        shakeIds = selected.slice();
        render();
        setTimeout(() => { shakeIds = []; selected = []; render(); }, 550);
      }
    });

    const clearBtn = document.getElementById('quartettClear');
    if (clearBtn) clearBtn.addEventListener('click', () => { selected = []; render(); });
  }

  resetGame();
}

// ---------------- ÜBUNG: BRETTSPIEL "Wohnung einrichten" ----------------
function possessivForm(stamm, genus) {
  // mein/dein/sein/unser -> Endung je nach Genus: der/das -> keine Endung, die -> +e
  if (genus === 'die') return stamm === 'unser' ? 'unsere' : stamm + 'e';
  return stamm;
}

function berechneSpielfeldPositionen(anzahl) {
  // Schlangenpfad in einem 5-Spalten-Raster, von unten links beginnend
  const cols = 5;
  const positionen = [];
  for (let i = 0; i <= anzahl; i++) {
    const reiheVonUnten = Math.floor(i / cols);
    const posInReihe = i % cols;
    const col = (reiheVonUnten % 2 === 0) ? posInReihe : (cols - 1 - posInReihe);
    positionen.push({ row: reiheVonUnten, col });
  }
  const maxRow = Math.max(...positionen.map(p => p.row));
  return positionen.map(p => ({ gridRow: maxRow - p.row + 1, gridColumn: p.col + 1 }));
}

function renderSpielbrett(feldAnzahl, position) {
  const positionen = berechneSpielfeldPositionen(feldAnzahl);
  const maxRow = Math.max(...positionen.map(p => p.gridRow));
  let html = `<div class="spielbrett" style="grid-template-rows: repeat(${maxRow}, 1fr);">`;
  for (let i = 0; i <= feldAnzahl; i++) {
    const pos = positionen[i];
    const isStart = i === 0, isZiel = i === feldAnzahl, isBesucht = i < position, isHier = i === position;
    let cls = 'spielfeld-zelle';
    if (isStart) cls += ' start'; else if (isZiel) cls += ' ziel'; else if (isBesucht) cls += ' besucht';
    html += `<div class="${cls}" style="grid-row:${pos.gridRow}; grid-column:${pos.gridColumn};">`;
    html += isStart ? `<span>START</span>` : isZiel ? `<span>ZIEL</span>` : `<span class="zellnummer">${i}</span>`;
    if (isHier) html += `<span class="spielfigur">🧍</span>`;
    html += `</div>`;
  }
  html += `</div>`;
  return html;
}

// Artikel der Zimmer-Namen, für die Artikel-Pflicht bei der Eingabe im Brettspiel "Wohnung einrichten"
const ZIMMER_ARTIKEL = {
  Schlafzimmer: 'das', Kinderzimmer: 'das', Wohnzimmer: 'das', Arbeitszimmer: 'das', Badezimmer: 'das',
  Küche: 'die', Flur: 'der', Garten: 'der', Keller: 'der', Balkon: 'der'
};

function buildBrettspiel(a) {
  const body = document.getElementById('actBody');
  const moebelListe = Object.keys(a.moebel_zimmer);
  const feldAnzahl = a.feld_anzahl;

  let position = 0;
  let runde = null; // { moebel, person, genus, zimmer }
  let phase = 'ziehen';

  function neueKarte() {
    const moebel = moebelListe[Math.floor(Math.random() * moebelListe.length)];
    const person = a.personen[Math.floor(Math.random() * a.personen.length)];
    const info = a.moebel_zimmer[moebel];
    runde = { moebel, person, genus: info.genus, zimmer: info.zimmer };
    phase = 'antworten';
    render();
  }

  function render() {
    const done = position >= feldAnzahl;
    if (done) markActivityDone(currentActivityId);
    let html = `<p class="hint auftrag">Ziehe eine Karte, bilde den Satz und würfle bei richtiger Antwort weiter.</p>`;
    html += renderSpielbrett(feldAnzahl, position);

    if (done) {
      html += `<div class="domino-done"><div class="big-icon">🏠</div><h2 style="font-family:Georgia,serif;">Wohnung eingerichtet!</h2><p style="color:var(--ink-soft);">Du hast das Ziel erreicht.</p><button class="btn" id="spielRestart" style="margin-top:14px;">Nochmal spielen</button></div>`;
      body.innerHTML = html;
      document.getElementById('spielRestart').addEventListener('click', () => { position = 0; phase = 'ziehen'; render(); });
      return;
    }

    if (phase === 'ziehen') {
      html += `<div style="text-align:center; padding:10px 20px 20px;"><button class="btn" id="kartezBtn" style="font-size:16px; padding:14px 28px;">🃏 Karte ziehen</button></div>`;
      body.innerHTML = html;
      document.getElementById('kartezBtn').addEventListener('click', neueKarte);
      return;
    }

    if (phase === 'antworten') {
      const richtigePoss = possessivForm(runde.person.possessiv, runde.genus);
      const possOptions = a.personen.map(p => possessivForm(p.possessiv, runde.genus)).filter((v,i,arr) => arr.indexOf(v)===i).sort(() => 0.5 - Math.random());
      html += `
        <div class="item">
          <div class="item-label">Du ziehst: <strong>${runde.genus} ${runde.moebel}</strong> (${runde.person.pronomen})</div>
          <div style="margin-bottom:12px;">Das ist <span id="possBlank" style="display:inline-block; min-width:70px; border-bottom:2px solid var(--ink-soft); text-align:center; font-weight:700;">___</span> ${runde.moebel}. In welchem Zimmer?</div>
          <div class="mc-options" style="margin-bottom:14px;">${possOptions.map(p => `<div class="mc-opt" data-poss="${p}">${p}</div>`).join('')}</div>
          <input type="text" class="text-input" id="zimmerInput" placeholder="z. B. die Küche" style="width:100%; margin-bottom:10px;">
          <button class="btn" id="pruefenBtn">Prüfen</button>
          <div class="feedback" id="spielFeedback"></div>
        </div>
      `;
      body.innerHTML = html;

      let gewaehltePoss = null;
      body.querySelectorAll('[data-poss]').forEach(el => {
        el.addEventListener('click', () => {
          body.querySelectorAll('[data-poss]').forEach(o => o.classList.remove('selected'));
          el.classList.add('selected');
          gewaehltePoss = el.getAttribute('data-poss');
          document.getElementById('possBlank').textContent = gewaehltePoss;
        });
      });

      document.getElementById('pruefenBtn').addEventListener('click', () => {
        const fb = document.getElementById('spielFeedback');
        const zimmerRoh = document.getElementById('zimmerInput').value.trim();
        const zimmerNorm = normalize(zimmerRoh);
        // Der Artikel muss mit angegeben werden (z. B. "die Küche", nicht nur "Küche").
        const treffer = runde.zimmer.find(z => normalize(`${ZIMMER_ARTIKEL[z] || ''} ${z}`) === zimmerNorm);
        const nurOhneArtikel = !treffer && runde.zimmer.some(z => normalize(z) === zimmerNorm);
        const zielString = treffer ? `${ZIMMER_ARTIKEL[treffer] || ''} ${treffer}`.trim() : null;
        const grossKleinOk = treffer ? zimmerRoh === zielString : null;
        const possOk = gewaehltePoss === richtigePoss;
        const alleZimmerMitArtikel = runde.zimmer.map(z => `${ZIMMER_ARTIKEL[z] || ''} ${z}`.trim()).join(', ');
        if (treffer && grossKleinOk && possOk) {
          fb.className = 'feedback show good'; fb.style.background = 'var(--good-bg)'; fb.style.color='var(--good)';
          fb.textContent = `✓ Richtig! Mögliche Zimmer: ${alleZimmerMitArtikel}.`;
          phase = 'wuerfeln';
          setTimeout(render, 900);
        } else {
          fb.className = 'feedback show bad'; fb.style.background='var(--bad-bg)'; fb.style.color='var(--bad)';
          let hinweis = '';
          if (nurOhneArtikel) hinweis = ' Achtung: Schreib den Artikel mit dazu (z. B. „die Küche").';
          else if (treffer && !grossKleinOk) hinweis = ` Achtung: Nomen werden großgeschrieben (richtig: „${zielString}").`;
          fb.textContent = `✗ Nicht ganz.${hinweis} Richtig wäre: Das ist ${richtigePoss} ${runde.moebel}. Mögliche Zimmer: ${alleZimmerMitArtikel}.`;
        }
      });
      return;
    }

    if (phase === 'wuerfeln') {
      html += `<div style="text-align:center; padding:10px 20px 20px;">
        <div class="wuerfel-anzeige" id="wuerfelAnzeige">🎲</div><br>
        <button class="btn" id="wuerfelBtn" style="font-size:16px; padding:14px 28px;">Würfeln</button>
      </div>`;
      body.innerHTML = html;
      document.getElementById('wuerfelBtn').addEventListener('click', () => {
        const btn = document.getElementById('wuerfelBtn');
        const anzeige = document.getElementById('wuerfelAnzeige');
        btn.disabled = true;
        anzeige.classList.add('rolling');
        let tick = 0;
        const rollInterval = setInterval(() => {
          anzeige.textContent = String(1 + Math.floor(Math.random() * 6));
          tick++;
          if (tick > 8) {
            clearInterval(rollInterval);
            anzeige.classList.remove('rolling');
            const wurf = 1 + Math.floor(Math.random() * 6);
            anzeige.textContent = wurf;
            setTimeout(() => {
              position = Math.min(feldAnzahl, position + wurf);
              phase = 'ziehen';
              render();
            }, 500);
          }
        }, 80);
      });
    }
  }
  render();
}

// ---------------- ÜBUNG: SCHLANGENBAUEN (Perfekt-Sätze aus Kartensets bilden) ----------------
function buildSchlangenbauen(a) {
  const body = document.getElementById('actBody');
  const pronomenIdxMap = { "ich":0, "du":1, "er":2, "sie":2, "es":2, "wir":3, "ihr":4, "Sie":5 };
  const lastSieIdx = a.personalpronomen.lastIndexOf('sie');
  const pronomenListe = a.personalpronomen.map((p, i) => ({ text: p, idx: (p === 'sie' && i === lastSieIdx) ? 5 : pronomenIdxMap[p] }));
  const habenForm = ["habe","hast","hat","haben","habt","haben"];
  const seinForm = ["bin","bist","ist","sind","seid","sind"];

  let gesammelt = 0;
  let versuche = 0;
  let runde = null;

  function neueRunde() {
    const pron = pronomenListe[Math.floor(Math.random() * pronomenListe.length)];
    const verb = a.verbkarten[Math.floor(Math.random() * a.verbkarten.length)];
    const ergaenzung = a.ergaenzungskarten[Math.floor(Math.random() * a.ergaenzungskarten.length)];
    const hilfsform = (verb.hilfsverb === 'haben' ? habenForm : seinForm)[pron.idx];
    const korrekt = `${pron.text.charAt(0).toUpperCase()+pron.text.slice(1)} ${hilfsform} ${ergaenzung} ${verb.partizip}.`;
    runde = { pron: pron.text, verb, ergaenzung, korrekt };
    render();
  }

  function render() {
    let html = `
      <p class="hint auftrag">Ziehe drei Karten und bilde daraus einen Perfekt-Satz.</p>
      <div class="quiz-stapel-info"><span>Richtige Sätze: ${gesammelt} 🐍</span></div>
    `;
    if (!runde) {
      html += `<div style="text-align:center; padding:10px 0 20px;">
        <button class="btn" id="ziehenBtn" style="font-size:16px; padding:14px 28px;">Karten ziehen</button>
        ${gesammelt >= 3 ? `<div style="margin-top:14px;"><button class="btn secondary" id="schlangeFertigBtn">Fertig ✓</button></div>` : ''}
      </div>`;
      body.innerHTML = html;
      document.getElementById('ziehenBtn').addEventListener('click', neueRunde);
      const fertigBtn = document.getElementById('schlangeFertigBtn');
      if (fertigBtn) fertigBtn.addEventListener('click', () => {
        markActivityDone(currentActivityId);
        fertigBtn.textContent = 'Als erledigt gespeichert ✓';
        fertigBtn.disabled = true;
      });
      return;
    }

    html += `
      <div class="domino-board">
        <div class="domino-track">
          <div class="domino-piece placed start"><span class="half">Pronomen</span><span class="divider"></span><span class="half">${runde.pron}</span></div>
          <div class="domino-piece placed"><span class="half">Verb</span><span class="divider"></span><span class="half">${runde.verb.infinitiv}</span></div>
          <div class="domino-piece placed"><span class="half">Ergänzung</span><span class="divider"></span><span class="half">${runde.ergaenzung}</span></div>
        </div>
      </div>
      <p class="hint">Schreibe den ganzen Satz im Perfekt (Hilfsverb: <strong>${runde.verb.hilfsverb}</strong>, Partizip: <strong>${runde.verb.partizip}</strong>).</p>
      <input type="text" class="text-input" id="satzInput" placeholder="z. B. Ich habe gestern gekocht." style="width:100%; margin-bottom:10px;">
      <button class="btn" id="pruefenSatzBtn">Prüfen</button>
      <div class="feedback" id="schlangeFeedback"></div>
    `;
    body.innerHTML = html;

    document.getElementById('pruefenSatzBtn').addEventListener('click', () => {
      const fb = document.getElementById('schlangeFeedback');
      const val = document.getElementById('satzInput').value;
      versuche++;
      if (checkAcceptable(val, runde.korrekt)) {
        gesammelt++;
        if (gesammelt >= 3) markActivityDone(currentActivityId);   // 3 richtige Sätze = einmal durchgespielt (11.11.2026)
        fb.className = 'feedback show good'; fb.style.background = 'var(--good-bg)'; fb.style.color = 'var(--good)';
        fb.textContent = `✓ Richtig! „${runde.korrekt}"${gesammelt === 3 ? ' Der nächste Schritt ist jetzt frei.' : ''}`;
      } else {
        fb.className = 'feedback show bad'; fb.style.background = 'var(--bad-bg)'; fb.style.color = 'var(--bad)';
        fb.textContent = `✗ Nicht ganz. Richtig wäre: „${runde.korrekt}"`;
      }
      setTimeout(() => { runde = null; render(); }, 1800);
    });
  }
  render();
}

// ---------------- ÜBUNG: KÖRPER-QUIZ (Selbstcheck-Sammelspiel) ----------------
function buildQuizkarten(a) {
  const body = document.getElementById('actBody');  let stapel = a.karten.slice().sort(() => 0.5 - Math.random());
  let gesammelt = 0;
  let zeigeAntwort = false;
  const beantwortet = new Set();   // jede Karte einmal beantwortet = durchgespielt (11.11.2026)
  function merke(karte) { beantwortet.add(karte); if (beantwortet.size >= a.karten.length) markActivityDone(currentActivityId); }

  function resetGame() {
    stapel = a.karten.slice().sort(() => 0.5 - Math.random());
    gesammelt = 0;
    zeigeAntwort = false;
    render();
  }

  function render() {
    const done = stapel.length === 0;
    if (done) markActivityDone(currentActivityId);
    let html = `<div class="quiz-stapel-info"><span>Stapel: ${stapel.length} Karten</span><span>Gesammelt: ${gesammelt} 🏆</span></div>`;
    if (!done && beantwortet.size >= a.karten.length) html += `<p class="hint quiz-durch">✓ Du hast jede Karte einmal gesehen. Der nächste Schritt ist frei. Du kannst weiterspielen, bis du alle Karten weißt.</p>`;

    if (done) {
      html += `<div class="domino-done"><div class="big-icon">🏆</div><h2 style="font-family:Georgia,serif;">Stapel geschafft!</h2><p style="color:var(--ink-soft);">Du hast ${gesammelt} von ${a.karten.length} Karten gewusst.</p><button class="btn" id="quizRestart" style="margin-top:14px;">Nochmal spielen</button></div>`;
      body.innerHTML = html;
      document.getElementById('quizRestart').addEventListener('click', resetGame);
      return;
    }

    const karte = stapel[0];
    html += `<div class="quiz-karte">
      <div class="quiz-frage">${karte.frage}</div>
      ${zeigeAntwort ? `<div class="quiz-antwort">${karte.antwort}</div>` : ''}
    </div>`;

    if (!zeigeAntwort) {
      html += `<div style="text-align:center;"><button class="btn secondary" id="antwortZeigenBtn">Antwort zeigen</button></div>`;
    } else {
      html += `<div class="quiz-buttons">
        <button class="btn danger" id="nichtGewusstBtn">Nicht gewusst</button>
        <button class="btn ok" id="gewusstBtn">Gewusst ✓</button>
      </div>`;
    }
    body.innerHTML = html;

    if (!zeigeAntwort) {
      document.getElementById('antwortZeigenBtn').addEventListener('click', () => { zeigeAntwort = true; render(); });
    } else {
      document.getElementById('gewusstBtn').addEventListener('click', () => {
        gesammelt++;
        merke(stapel.shift());
        zeigeAntwort = false;
        render();
      });
      document.getElementById('nichtGewusstBtn').addEventListener('click', () => {
        const karte = stapel.shift();
        merke(karte);
        stapel.push(karte);
        zeigeAntwort = false;
        render();
      });
    }
  }
  render();
}

function buildWortarten(a) {
  const body = document.getElementById('actBody');
  body.innerHTML = `
    <div id="wortartenSortier"></div>
    <div class="section-label">Artikel &amp; Plural</div>
    <p class="hint auftrag">Ergänze bestimmten Artikel, unbestimmten Artikel und Plural.</p>
    <div id="artikelTabelle"></div>
    <div class="section-label">Verben bestimmen</div>
    <p class="hint auftrag">Bestimme die richtige Verbform.</p>
    <div id="verbenBestimmen"></div>
    <button class="btn full" id="wortartenFertigBtn" style="margin-top:18px;">Fertig ✓</button>
  `;
  buildWortartenSortier(a);
  buildArtikelTabelle(a);
  buildVerbenBestimmen(a);
  document.getElementById('wortartenFertigBtn').addEventListener('click', () => {
    markActivityDone(currentActivityId);
    const btn = document.getElementById('wortartenFertigBtn');
    btn.textContent = 'Als erledigt gespeichert ✓';
    btn.disabled = true;
  });
}

function buildWortartenSortier(a) {
  const mount = document.getElementById('wortartenSortier');
  const placed = {};
  let selectedWord = null;
  const catClass = { 'Nomen':'nomen', 'Adjektiv':'adjektiv', 'Verb':'verb' };

  function render() {
    const remaining = a.sortierItems.filter(it => !placed[it.word]);
    let poolHtml = remaining.map(it => `<div class="wortarten-chip ${selectedWord === it.word ? 'selected' : ''}" data-word="${it.word}">${it.word}</div>`).join('');
    let bucketsHtml = a.kategorien.map(kat => {
      const items = Object.entries(placed).filter(([w,p]) => p.kategorie === kat);
      const placedHtml = items.map(([w,p]) => `<span class="${p.correct ? '' : 'wrong'}">${w}</span>`).join('');
      return `<div class="wortarten-bucket ${catClass[kat]}" data-kat="${kat}"><h4>${kat}</h4><div class="placed">${placedHtml}</div></div>`;
    }).join('');

    mount.innerHTML = `
      <p class="hint auftrag">Tippe zuerst ein Wort an, dann die passende Wortart.</p>
      <div class="wortarten-pool">${poolHtml || '<span style="color:var(--good); font-weight:600;">Alle Wörter zugeordnet! 🎉</span>'}</div>
      <div class="wortarten-buckets">${bucketsHtml}</div>
    `;
    mount.querySelectorAll('.wortarten-chip').forEach(el => {
      el.addEventListener('click', () => { selectedWord = el.getAttribute('data-word'); render(); });
    });
    mount.querySelectorAll('.wortarten-bucket').forEach(el => {
      el.addEventListener('click', () => {
        if (!selectedWord) return;
        const kat = el.getAttribute('data-kat');
        const item = a.sortierItems.find(it => it.word === selectedWord);
        placed[selectedWord] = { kategorie: kat, correct: item.kategorie === kat };
        selectedWord = null;
        render();
      });
    });
  }
  render();
}

function buildArtikelTabelle(a) {
  const mount = document.getElementById('artikelTabelle');
  a.artikelItems.forEach(item => {
    const row = document.createElement('div');
    row.className = 'steiger-row';
    row.innerHTML = `
      <div class="pos">${item.nomen}</div>
      <div class="steiger-grid">
        <div class="steiger-field"><label>bestimmter Artikel</label><input type="text" data-field="artikel"></div>
        <div class="steiger-field"><label>unbestimmter Artikel</label><input type="text" data-field="unbestimmt"></div>
        <div class="steiger-field"><label>Plural</label><input type="text" data-field="plural"></div>
      </div>
    `;
    row.querySelectorAll('input').forEach(input => {
      input.addEventListener('blur', () => {
        const field = input.getAttribute('data-field');
        const correct = gleichGross(input.value, item[field]);   // erster Buchstabe egal außer Nomen (25.11.2026)
        input.style.borderColor = input.value.trim() === '' ? 'var(--line)' : (correct ? 'var(--good)' : 'var(--bad)');
      });
    });
    mount.appendChild(row);
  });
}

function buildVerbenBestimmen(a) {
  const mount = document.getElementById('verbenBestimmen');
  a.verbenItems.forEach(item => {
    const row = document.createElement('div');
    row.className = 'mc-row';
    row.style.display = 'block';
    row.innerHTML = `
      <div style="margin-bottom:6px;">${item.frage}</div>
      <input type="text" class="text-input verb-input" style="max-width:220px;">
    `;
    const input = row.querySelector('input');
    input.addEventListener('blur', () => {
      const correct = antwortPasst(input.value, item.antwort);   // erster Buchstabe egal außer Nomen, er/sie/es (25.11.2026)
      input.style.borderColor = input.value.trim() === '' ? 'var(--line)' : (correct ? 'var(--good)' : 'var(--bad)');
    });
    mount.appendChild(row);
  });
}

document.getElementById('backToStart').addEventListener('click', () => { autosaveFallsGeplant(); geheZurueck(); });
document.getElementById('toStartAgain').addEventListener('click', () => { refreshProgress(); showView('view-start'); });

// ---------------- WIEDERHOLUNG NUR AUSGEWÄHLTER TEILE ----------------
// Prüft, ob die Lehrkraft bei der letzten Kontrolle nur bestimmte Teile (Bereiche) zur Wiederholung
// markiert hat. Falls ja: die übrigen Teile werden aus der letzten Einreichung vorausgefüllt und
// nicht nochmal abgefragt; nur die markierten Teile sind beim erneuten Öffnen aktiv/eingabefähig.
function istGesperrt(g, num) { return g === true || (g && typeof g.has === 'function' && g.has(num)); }
async function ermittleWiederholungsfilter(testId, name, t) {
  const leer = { gesperrt: { teil1: false, teil2: false, teil3: false, teil4: false }, daten: {}, hinweis: '' };
  try {
    const statusRes = await holeStatus(testId, name);
    if (!statusRes || !statusRes.value) return leer;
    const statusObj = JSON.parse(statusRes.value);
    wiederholungsRunde = ablaufStatus(statusObj) === 'wiederholung_frei'; // merkt sich: diese Abgabe ist eine Wiederholung
    if (!wiederholungsRunde) return leer;
    const vorhandeneTeile = ['teil1','teil2','teil3','teil4'].filter(tn => t[tn] && t[tn].length);

    // NEU (praezise): genau die Aufgaben, die als Kreuz markiert waren -- Rest wird automatisch gesperrt.
    if (statusObj.wiederholenVokabel && typeof statusObj.wiederholenVokabel === 'object') {
      const wv = alteNummernUmrechnen(testId, statusObj.wiederholenVokabel, statusObj);
      const wrongCount = vorhandeneTeile.reduce((s, tn) => s + ((wv[tn] || []).length), 0);
      if (!wrongCount) return leer;
      const totalCount = vorhandeneTeile.reduce((s, tn) => s + t[tn].length, 0);
      if (wrongCount >= totalCount) return leer;

      const listRes2 = await window.storage.list(`submission:${testId}:${slug(name)}:`, true);
      const keys2 = (listRes2 && listRes2.keys) || [];
      if (!keys2.length) return leer;
      const letzterKey2 = keys2.slice().sort().slice(-1)[0];
      const subRes2 = await window.storage.get(letzterKey2, true);
      if (!subRes2 || !subRes2.value) return leer;
      const sub2 = JSON.parse(subRes2.value);
      const raState2 = alteNummernUmrechnen(testId, sub2.raState || {}, sub2);

      const gesperrt2 = {}, daten2 = {};
      vorhandeneTeile.forEach(tn => {
        const wrongNums = new Set((wv[tn] || []).map(Number));
        daten2[tn] = raState2[tn] || {};
        // Nur sperren, was beim letzten Mal wirklich beantwortet wurde — leer gelassene Aufgaben bleiben offen
        // (sonst stehen sie leer und gesperrt als "bereits erledigt" da).
        gesperrt2[tn] = new Set(t[tn].map(i => i.num).filter(n => !wrongNums.has(n) && daten2[tn][n]));
      });
      if (!vorhandeneTeile.some(tn => gesperrt2[tn].size)) return leer; // nichts zum Sperren -> ganz normal neu machen
      return {
        gesperrt: gesperrt2, daten: daten2,
        hinweis: `<p style="color:var(--warn); font-size:14px;">Deine Lehrkraft möchte, dass du nur die ${wrongCount} markierte${wrongCount === 1 ? '' : 'n'} Aufgabe${wrongCount === 1 ? '' : 'n'} wiederholst — der Rest ist schon eingetragen.</p>`,
      };
    }

    // ALT (Bestandsschutz fuer bereits gespeicherte Bewertungen von vor diesem Update): ganze Teile
    if (!Array.isArray(statusObj.wiederholenTeile) || !statusObj.wiederholenTeile.length) return leer;
    const ausgewaehlt = new Set(statusObj.wiederholenTeile);
    if (vorhandeneTeile.every(tn => ausgewaehlt.has(tn))) return leer;

    const listRes = await window.storage.list(`submission:${testId}:${slug(name)}:`, true);
    const keys = (listRes && listRes.keys) || [];
    if (!keys.length) return leer;
    const letzterKey = keys.slice().sort().slice(-1)[0];
    const subRes = await window.storage.get(letzterKey, true);
    if (!subRes || !subRes.value) return leer;
    const sub = JSON.parse(subRes.value);
    const raState = sub.raState || {};

    const gesperrt = {}, daten = {};
    vorhandeneTeile.forEach(tn => {
      gesperrt[tn] = !ausgewaehlt.has(tn);
      daten[tn] = raState[tn] || {};
    });
    const teilNamen = { teil1: 'Teil 1', teil2: 'Teil 2', teil3: 'Teil 3', teil4: 'Teil 4' };
    const nurDiese = vorhandeneTeile.filter(tn => ausgewaehlt.has(tn)).map(tn => teilNamen[tn]).join(', ');
    return {
      gesperrt: { teil1: !!gesperrt.teil1, teil2: !!gesperrt.teil2, teil3: !!gesperrt.teil3, teil4: !!gesperrt.teil4 },
      daten,
      hinweis: `<p style="color:var(--warn); font-size:14px;">Deine Lehrkraft möchte, dass du diesmal nur ${nurDiese} wiederholst — der Rest ist schon eingetragen.</p>`,
    };
  } catch (e) {
    return leer;
  }
}

// ---------------- TEST STARTEN ----------------
// Standard-Hinweis eines Teils merken und pro Test ueberschreiben (z. B. Welches Bild zeigt den Buchstaben?)
function setzeTeilHinweis(secId, text) {
  const p = document.querySelector('#' + secId + ' p.hint'); if (!p) return;
  if (p.dataset.standard === undefined) p.dataset.standard = p.textContent;
  p.textContent = text || p.dataset.standard;
}
async function startTest(testId, name, ansehenAbgabe) {
  testAnsehen = ansehenAbgabe || null; nurAnsehenModus('view-test', !!testAnsehen);   // „Nochmal ansehen“
  autosaveAbbrechen(); autosaveZuletzt = 0; autosaveNutzerAktiv = false; wiederholungsRunde = false;
  currentTestId = testId;
  currentStudentName = name;
  await ladeSchrittBilder(testId);
  const t = TESTS[testId];
  document.getElementById('testTitle').textContent = anzeigeTitel(testId, t.title);
  document.getElementById('testSub').textContent = t.sub;
  setzeKopfzeile('view-test', testId);
  zeigeEinstieg(testId);   // Szene aus dem Buch über dem Test (02.11.2026)
  setzeBildQuelle('view-test', testId);   // ARASAAC-Hinweis, falls der Test solche Bilder zeigt

  const isAbschluss = istAbschlusstest(t); // alle Abschlusstest-Typen (siehe ABSCHLUSS_BUILDER in tests-common.js)
  const isEingangstest = t.type === 'eingangstest';
  document.getElementById('abschlussSec').classList.toggle('hidden', !isAbschluss && !isEingangstest);
  ['teil1sec','teil2sec','teil3sec','teil4sec'].forEach(id => document.getElementById(id).classList.toggle('hidden', isAbschluss || isEingangstest));
  document.getElementById('submitBtn').classList.toggle('hidden', isEingangstest);
  document.querySelector('.progress-bar').classList.toggle('hidden', isEingangstest);
  document.getElementById('progressRestoredNotice').innerHTML = '';
  document.getElementById('repeatNotice').innerHTML = '';
  let teilweiseGesperrt = false;

  if (isAbschluss) {
    abschlussState = { punkte: 0, felderGesamt: 0, felderBeantwortet: 0 };
    ABSCHLUSS_BUILDER[t.type](t);
    auftragsKaesten(document.getElementById('abschlussBody'));   // Aufgabenstellung im Auftrag-Kasten (Gesamt-Prüfung 5.2)
    teilweiseGesperrt = testAnsehen ? false : await wendeAbschlussWiederholungAn(t, testId, name);
  } else if (isEingangstest) {
    buildEingangstest(t);
  } else {
    testState = { teil1: {}, teil2: {}, teil3: {}, teil4: {} };
    const wiederholung = testAnsehen ? { gesperrt: { teil1: false, teil2: false, teil3: false, teil4: false }, daten: {}, hinweis: '' } : await ermittleWiederholungsfilter(testId, name, t);
    buildTeil1(t.teil1, wiederholung.gesperrt.teil1, wiederholung.daten.teil1);
    buildTeil2(t.teil2, wiederholung.gesperrt.teil2, wiederholung.daten.teil2);
    buildTeil3(t.teil3, wiederholung.gesperrt.teil3, wiederholung.daten.teil3);
    buildTeil4(t.teil4, t.teil4Label, t.teil4Hint, wiederholung.gesperrt.teil4, wiederholung.daten.teil4, !!t.teil4OhneWortbank);
    teilweiseGesperrt = !!wiederholung.hinweis;
    if (teilweiseGesperrt) zeigeWiederholungsHinweis(offeneVokabelAufgaben()); // oben im Test, nicht mehr unter dem Abschicken-Knopf
    if (teilweiseGesperrt) {
      // Bei gezielter Teil-Wiederholung KEIN altes "später fortsetzen"-Draft laden — das würde die
      // vorausgefüllten/gesperrten Teile wieder überschreiben. Ein evtl. alter Draft wird verworfen.
      lokalLoeschen(progressKeyFor(testId, name));
      try { await window.storage.delete(progressKeyFor(testId, name), true); } catch (e) { /* egal */ }
    }
  }
  setzeTeilHinweis('teil1sec', t.teil1Hint);
  setzeTeilHinweis('teil2sec', t.teil2Hint);
  baueSprungleiste();
  updateProgress();
  document.getElementById('saveLaterBtn').classList.toggle('hidden', isEingangstest);
  if (testAnsehen) ansehenTestFuellen(testId, name);
  else if (!isEingangstest && !teilweiseGesperrt) {
    restoreTestProgressIfAny(testId, name);
  }
  showView('view-test');
}

// ---------------- SPEICHERN & SPÄTER FORTSETZEN (für normale Tests und Abschlusstests) ----------------
function progressKeyFor(testId, name) {
  return `testprogress:${testId}:${slug(name)}`;
}

async function saveTestProgressNow(silent) {
  if (testAnsehen) return false;   // „Nochmal ansehen“: nie speichern
  const payload = baueTestEntwurf();
  if (!payload) return;
  const key = progressKeyFor(currentTestId, currentStudentName);
  lokalSichern(key, payload);   // auf dem Gerät: übersteht Netzabbruch und Neuladen
  try {
    await window.storage.set(key, JSON.stringify(payload), true);
    return true;
  } catch (e) {
    return false;
  }
}
function baueTestEntwurf() {
  const t = TESTS[currentTestId];
  if (!t) return null;
  const isAbschluss = t.type && t.type.startsWith('abschlusstest');
  let payload;
  if (isAbschluss) {
    const felder = {};
    document.querySelectorAll('#abschlussBody [data-key]').forEach(el => {
      if (el.value && el.value.trim()) felder[el.getAttribute('data-key')] = el.value;
    });
    payload = { kind: 'abschluss', felder, gespeichertAm: new Date().toISOString() };
  } else {
    // Teil3 zusätzlich direkt aus den Textfeldern sichern — die KI-Bewertung läuft asynchron im Hintergrund
    // und ist beim Klick auf "Speichern" möglicherweise noch nicht fertig; testState allein wäre dann unvollständig.
    const teil3Rohtext = {};
    document.querySelectorAll('#teil3items .item').forEach((itemEl, i) => {
      const ta = itemEl.querySelector('.satz-input');
      const item = (TESTS[currentTestId].teil3 || [])[i];
      if (ta && item && ta.value.trim()) teil3Rohtext[item.num] = ta.value.trim();
    });
    payload = { kind: 'normal', testVersion: TESTS[currentTestId].testVersion || 1, testState: JSON.parse(JSON.stringify(testState)), teil3Rohtext, gespeichertAm: new Date().toISOString() };
  }
  return payload;
}

async function restoreTestProgressIfAny(testId, name, vorgabe) {   // vorgabe: Antworten einer Abgabe („Nochmal ansehen“)
  let res = null;
  if (!vorgabe) try { res = await window.storage.get(progressKeyFor(testId, name), true); } catch (e) { /* kein Entwurf auf dem Server oder kein Netz */ }
  let payload = null;
  try { payload = res && res.value ? JSON.parse(res.value) : null; } catch (e) { payload = null; }
  payload = vorgabe || neuererEntwurf(payload, lokalLesen(progressKeyFor(testId, name)));
  if (!payload || currentTestId !== testId) return;

  const t = TESTS[testId];
  const noticeEl = document.getElementById('progressRestoredNotice');

  if (payload.kind === 'abschluss') {
    Object.entries(payload.felder || {}).forEach(([key, val]) => {
      const el = document.querySelector(`#abschlussBody [data-key="${CSS.escape(key)}"]`);
      if (el) { el.value = val; el.dispatchEvent(new Event('blur')); }
    });
  } else if (payload.kind === 'normal' && payload.testState) {
    testState = alteNummernUmrechnen(testId, payload.testState, payload);   // Entwurf von vor einer Neunummerierung
    if (payload.teil3Rohtext) payload.teil3Rohtext = alteNummernUmrechnen(testId, { teil3: payload.teil3Rohtext }, payload).teil3;
    // Teil1: Bild-Auswahl visuell wiederherstellen
    (t.teil1 || []).forEach((item, i) => {
      const gespeichert = testState.teil1[item.num];
      if (!gespeichert) return;
      const idx = item.icons.indexOf(gespeichert.chosen);
      const itemEl = document.querySelectorAll('#teil1items .item')[i];
      if (itemEl && idx >= 0) {
        const opt = itemEl.querySelectorAll('.img-opt')[idx];
        if (opt) opt.classList.add('selected');
      }
    });
    // Teil2: MC-Auswahl visuell wiederherstellen
    (t.teil2 || []).forEach((item, i) => {
      const gespeichert = testState.teil2[item.num];
      if (!gespeichert) return;
      const itemEl = document.querySelectorAll('#teil2items .item')[i];
      if (itemEl) {
        const opt = [...itemEl.querySelectorAll('.mc-opt')].find(o => o.textContent === gespeichert.gewaehlt);
        if (opt) opt.classList.add('selected');
      }
    });
    // Teil3: Satz-Text wiederherstellen (bevorzugt aus testState, sonst aus dem gesicherten Rohtext,
    // falls die KI-Bewertung beim Speichern noch nicht abgeschlossen war)
    (t.teil3 || []).forEach((item, i) => {
      const gespeichert = testState.teil3[item.num];
      const itemEl = document.querySelectorAll('#teil3items .item')[i];
      if (!itemEl) return;
      const textarea = itemEl.querySelector('.satz-input');
      const feedback = itemEl.querySelector('.feedback');
      if (gespeichert) {
        if (textarea) textarea.value = (gespeichert.satz || '').replace(gespeichert.pronomen + ' ', '');
      } else if (payload.teil3Rohtext && payload.teil3Rohtext[item.num]) {
        // KI-Bewertung war beim Speichern noch nicht fertig — Text trotzdem wiederherstellen,
        // die Bewertung läuft beim nächsten Verlassen des Feldes erneut.
        if (textarea) textarea.value = payload.teil3Rohtext[item.num];
      }
    });
    // Teil4: Gegenteile-Eingabe wiederherstellen
    (t.teil4 || []).forEach((item, i) => {
      const gespeichert = testState.teil4[item.num];
      if (!gespeichert) return;
      const rowEl = document.querySelectorAll('#teil4items .gegenteil-row')[i];
      if (rowEl) {
        const input = rowEl.querySelector('.gegenteil-input');
        const status = rowEl.querySelector('.status');
        if (input) { input.value = gespeichert.given || ''; input.style.borderColor = 'var(--line)'; }
      }
    });
  }

  if (!vorgabe) noticeEl.innerHTML = `<div class="fortschritt-geladen-hinweis">↩️ Dein bisheriger Fortschritt von ${payload.gespeichertAm ? new Date(payload.gespeichertAm).toLocaleString('de-DE') : 'deinem letzten Versuch'} wurde geladen. Mach einfach weiter!</div>`;
  updateProgress();
}

document.getElementById('saveLaterBtn').addEventListener('click', async () => {
  const btn = document.getElementById('saveLaterBtn');
  btn.disabled = true;
  btn.textContent = 'Speichere …';
  const ok = await saveTestProgressNow();
  if (ok) {
    await refreshProgress();
    showView('view-start');
  } else {
    btn.textContent = 'Fehler — nochmal versuchen';
    btn.disabled = false;
    setTimeout(() => { btn.textContent = 'Speichern & später fortsetzen'; }, 2500);
  }
});


function buildTeil1(items, gesperrt, vorherigeDaten) {
  const sec = document.getElementById('teil1sec');
  if (!items || !items.length) { sec.classList.add('hidden'); return; }
  sec.classList.remove('hidden');
  const wrap = document.getElementById('teil1items');
  wrap.innerHTML = "";
  const letters = ["A","B","C","D"];
  items.forEach(item => {
    const div = document.createElement('div');
    div.className = 'item';
    if (istGesperrt(gesperrt, item.num)) {
      const alt = (vorherigeDaten || {})[item.num];
      testState.teil1[item.num] = alt || null;
      div.innerHTML = `<div class="item-label"><span class="item-num">${item.num}.</span>${item.word} <span class="locked-tag">bereits erledigt</span></div>`;
      wrap.appendChild(div);
      return;
    }
    div.innerHTML = `<div class="item-label"><span class="item-num">${item.num}.</span>${item.word}</div>`;
    const optsWrap = document.createElement('div');
    optsWrap.className = 'img-options';
    item.icons.forEach((iconName, idx) => {
      const opt = document.createElement('div');
      opt.className = 'img-opt';
      opt.innerHTML = `<img src="${iconSrc(iconName)}" alt=""><div class="letter">${letters[idx]}</div>`;
      opt.addEventListener('click', () => {
        [...optsWrap.children].forEach(c => c.classList.remove('selected'));
        opt.classList.add('selected');
        const isCorrect = idx === item.correct;
        testState.teil1[item.num] = { correct: isCorrect, locked: true, word: item.word, chosen: item.icons[idx], korrektAntwort: item.icons[item.correct] };
        updateProgress();
      });
      optsWrap.appendChild(opt);
    });
    div.appendChild(optsWrap);
    wrap.appendChild(div);
  });
}

function buildTeil2(items, gesperrt, vorherigeDaten) {
  const sec = document.getElementById('teil2sec');
  if (!items || !items.length) { sec.classList.add('hidden'); return; }
  sec.classList.remove('hidden');
  const wrap = document.getElementById('teil2items');
  wrap.innerHTML = "";
  let letztesGrossbild = null;
  items.forEach(item => {
    if (item.bildGross && item.bildGross !== letztesGrossbild) {   // großes Bild mit Nummern vor seinen Fragen
      letztesGrossbild = item.bildGross;
      wrap.insertAdjacentHTML('beforeend', `<div class="teil-grossbild">${item.bildTitel ? `<h3>${escapeHtml(item.bildTitel)}</h3>` : ''}<img src="${iconSrc(item.bildGross)}" alt=""></div>`);
    }
    const div = document.createElement('div');
    div.className = 'item';
    if (istGesperrt(gesperrt, item.num)) {
      const alt = (vorherigeDaten || {})[item.num];
      testState.teil2[item.num] = alt || null;
      div.innerHTML = `<div class="mc-row"><span class="item-num">${item.num}.</span>${item.vor} <strong>${(alt && alt.gewaehlt) || '…'}</strong> ${item.nach} <span class="locked-tag">bereits erledigt</span></div>`;
      wrap.appendChild(div);
      return;
    }
    const row = document.createElement('div');
    row.className = 'mc-row';
    const sp = item.zusammen ? '' : ' '; // zusammen:true = ohne Leerzeichen (z. B. Ma_a)
    row.innerHTML = `<span class="item-num">${item.num}.</span><span>${item.vor}${sp}<span class="mc-blank" id="blank-${item.num}"${item.zusammen ? ' style="min-width:36px;"' : ''}>______</span>${sp}${item.nach}</span>`;
    div.appendChild(row);
    const optsWrap = document.createElement('div');
    optsWrap.className = 'mc-options';
    item.options.forEach((opt, idx) => {
      const btn = document.createElement('div');
      btn.className = 'mc-opt';
      btn.textContent = opt;
      btn.addEventListener('click', () => {
        [...optsWrap.children].forEach(c => c.classList.remove('selected'));
        btn.classList.add('selected');
        const isCorrect = idx === item.correct;
        testState.teil2[item.num] = { correct: isCorrect, locked: true, gewaehlt: opt, korrektAntwort: item.options[item.correct] };
        updateProgress();
      });
      optsWrap.appendChild(btn);
    });
    div.appendChild(optsWrap);
    wrap.appendChild(div);
  });
}

function buildTeil3(items, gesperrt, vorherigeDaten) {
  const sec = document.getElementById('teil3sec');
  if (!items || !items.length) { sec.classList.add('hidden'); return; }
  sec.classList.remove('hidden');
  const wrap = document.getElementById('teil3items');
  wrap.innerHTML = "";
  const GANZ = /\s*Antworte mit einem ganzen Satz\.?/;
  const sec3hint = sec.querySelector('p.hint'); if (sec3hint.dataset.standard === undefined) sec3hint.dataset.standard = sec3hint.textContent;
  sec3hint.textContent = sec3hint.dataset.standard + (items.some(i => GANZ.test(i.word)) ? ' Bei Fragen: Antworte mit einem ganzen Satz.' : '');
  const orig = {}; items.forEach(i => { orig[i.num] = i; });   // Prüfung und Abgabe mit dem Original-Wortlaut
  items = items.map(i => GANZ.test(i.word) ? Object.assign({}, i, { word: i.word.replace(GANZ, '') }) : i);
  items.forEach(item => {
    const div = document.createElement('div');
    div.className = 'item';
    if (istGesperrt(gesperrt, item.num)) {
      const alt = (vorherigeDaten || {})[item.num];
      testState.teil3[item.num] = alt || null;
      div.innerHTML = `<div class="item-label"><span class="item-num">${item.num}.</span>${item.word} <span style="font-weight:400; color:var(--ink-soft); font-size:14px;">(${item.pronomen} …)</span> <span class="locked-tag">bereits erledigt</span></div><div style="color:var(--ink-soft); font-size:14.5px;">„${escapeHtml((alt && alt.satz) || '')}"</div>`;
      wrap.appendChild(div);
      return;
    }
    div.innerHTML = `<div class="item-label"><span class="item-num">${item.num}.</span>${item.bild ? `<img class="teil4-bild" src="${iconSrc(item.bild)}" alt="">` : ''}${item.word}${item.pronomen ? ` <span style="font-weight:400; color:var(--ink-soft); font-size:14px;">(${item.pronomen} …)</span>` : ''}</div>`;

    const row = document.createElement('div');
    row.className = 'satz-row';
    const startSpan = document.createElement('div');
    startSpan.className = 'satz-start';
    startSpan.textContent = item.pronomen;
    const textarea = document.createElement('textarea');
    textarea.className = 'satz-input';
    textarea.rows = 1;
    textarea.placeholder = '… Satz vervollständigen';
    row.appendChild(startSpan);
    row.appendChild(textarea);
    div.appendChild(row);

    const feedback = document.createElement('div');
    feedback.className = 'feedback';
    div.appendChild(feedback);

    textarea.addEventListener('blur', async () => {
      const satzRest = textarea.value.trim();
      if (!satzRest) { testState.teil3[item.num] = undefined; updateProgress(); return; }
      const vollerSatz = item.pronomen ? mitVorgabe(item.pronomen, satzRest) : satzRest;   // Vorgabe nicht doppelt
      if (testState.teil3[item.num] && testState.teil3[item.num].satz === vollerSatz) return; // schon geprüft
      // Bewusst KEIN sichtbares Feedback während des Tests. Geprüft wird nach festen Regeln (pruefeTeil3): eindeutig falsch,
      // eindeutig richtig oder unklar (null) — Unklares und jedes Urteil kann die Lehrkraft in der Bewertung ändern.
      const pr = pruefeTeil3(orig[item.num] || item, vollerSatz);
      testState.teil3[item.num] = { checked: true, word: (orig[item.num] || item).word, pronomen: item.pronomen, satz: vollerSatz, korrekt: pr.korrekt, feedback: 'Automatische Prüfung: ' + pr.grund, verbesserung: '' };
      feedback.className = 'feedback';
      feedback.textContent = '';
      updateProgress();
    });

    wrap.appendChild(div);
  });
}

// Ruft die KI-Bewertung über das eigene Apps-Script-Backend auf (statt direkt Anthropic), weil ein
// Schlüsselloser Direktaufruf zu api.anthropic.com nur innerhalb der Claude-Artefakt-Umgebung
// funktioniert. Das Apps Script hält den echten API-Schlüssel serverseitig (Script-Eigenschaften)
// und macht den eigentlichen Anthropic-Aufruf; der Prompt selbst lebt dadurch auch nur noch dort.
async function bewerteSatz(pronomen, vokabel, satz, versuch) {
  versuch = versuch || 1;
  if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.indexOf('HIER_DEINE') === 0) {
    throw new Error('Speicher-Backend noch nicht eingerichtet (APPS_SCRIPT_URL fehlt).');
  }
  try {
    const data = await api({ action: 'bewerteSatz', pronomen, vokabel, satz });
    return { korrekt: !!data.korrekt, feedback: data.feedback || '', verbesserung: data.verbesserung || '' };
  } catch (err) {
    if (versuch < 3) {
      await new Promise(r => setTimeout(r, 700 * versuch));
      return bewerteSatz(pronomen, vokabel, satz, versuch + 1);
    }
    throw err;
  }
}

function buildTeil4(items, labelOverride, hintOverride, gesperrt, vorherigeDaten, ohneWortbank) {
  const sec = document.getElementById('teil4sec');
  if (!items || !items.length) { sec.classList.add('hidden'); return; }
  sec.classList.remove('hidden');
  const h2 = sec.querySelector('h2');
  const hintP = sec.querySelector('p.hint');
  if (h2) h2.textContent = 'Teil 4' + (labelOverride ? ' — ' + labelOverride : '');
  if (hintP) hintP.textContent = hintOverride || '';
  const words = items.filter(i => !i.beschrifte).map(i => i.correct);   // Beschrifte-Wörter nicht verraten
  document.getElementById('teil4wordbank').textContent = ohneWortbank ? '' : words.slice().sort(() => 0.5 - Math.random()).join("  •  ");
  const wrap = document.getElementById('teil4items');
  wrap.innerHTML = "";
  let beschrifteKopf = false;
  items.forEach(item => {
    if (item.beschrifte && !beschrifteKopf && items.some(i => !i.beschrifte)) {
      beschrifteKopf = true;
      wrap.insertAdjacentHTML('beforeend', '<p class="teil4-zwischen"><b>Beschrifte das Bild.</b> Schreibe das Wort mit Artikel (der, die, das).</p>');
    }
    const row = document.createElement('div');
    row.className = 'gegenteil-row';
    if (istGesperrt(gesperrt, item.num)) {
      const alt = (vorherigeDaten || {})[item.num];
      testState.teil4[item.num] = alt || null;
      row.innerHTML = `<span class="item-num">${item.num}.</span>${item.bild ? `<img class="teil4-bild" src="${iconSrc(item.bild)}" alt="">` : `${item.bildNeben ? `<img class="teil4-bild-neben" src="${iconSrc(item.bildNeben)}" alt="">` : ''}<span class="word">${item.word}</span>`}<span class="arrow">→</span><span style="color:var(--ink-soft);">${escapeHtml((alt && alt.given) || '')}</span><span class="locked-tag">bereits erledigt</span>`;
      wrap.appendChild(row);
      return;
    }
    row.innerHTML = `<span class="item-num">${item.num}.</span>${item.bild ? `<img class="teil4-bild" src="${iconSrc(item.bild)}" alt="">` : `${item.bildNeben ? `<img class="teil4-bild-neben" src="${iconSrc(item.bildNeben)}" alt="">` : ''}<span class="word">${item.word}</span>`}<span class="arrow">→</span>`;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'gegenteil-input';
    if (item.beschrifte) input.placeholder = 'der / die / das …';
    const status = document.createElement('span');
    status.className = 'status';
    row.appendChild(input);
    row.appendChild(status);

    function check() {
      const val = normalize(input.value);
      if (!val) { status.textContent = ''; input.style.borderColor = 'var(--line)'; testState.teil4[item.num] = undefined; updateProgress(); return; }
      // exakt:true = Groß-/Kleinschreibung und ß zählen (Schreibaufgaben in den A1-Tests)
      const korrekt = mitLueckenKontext(input, input.value, w => item.exakt ? normalizeExakt(w) === normalizeExakt(item.correct)
        : antwortPasst(w, [item.correct].concat(item.akzeptiert || []))); // akzeptiert: weitere richtige Antworten; Groß/klein zählt (erster Buchstabe nicht, außer Nomen)
      // Bewusst KEIN sichtbares Feedback (kein Häkchen, keine Farbe) während des Vokabeltests —
      // der Rand bleibt neutral, damit nichts auf richtig/falsch hindeutet.
      status.textContent = '';
      input.style.borderColor = 'var(--line)';
      testState.teil4[item.num] = { korrekt, checked: true, word: item.word, given: input.value.trim(), korrektAntwort: item.correct };
      updateProgress();
    }
    input.addEventListener('blur', check);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { check(); input.blur(); } });
    wrap.appendChild(row);
  });
}

function updateProgress() {
  const t = TESTS[currentTestId];
  if (!t) return;

  if (istAbschlusstest(t)) {
    document.getElementById('progressText').textContent = `${abschlussState.felderBeantwortet} von ${abschlussState.felderGesamt} Feldern ausgefüllt`;
    document.getElementById('progressFill').style.width = (abschlussState.felderGesamt ? abschlussState.felderBeantwortet / abschlussState.felderGesamt * 100 : 0) + '%';
    document.getElementById('progressScore').textContent = '';
    autosaveTestProgressDebounced();
    return;
  }
  if (t.type === 'eingangstest') return;
  if (!testState || !testState.teil1 || !testState.teil2 || !testState.teil3 || !testState.teil4) return;

  const totalItems = t.teil1.length + t.teil2.length + t.teil3.length + t.teil4.length;
  let done = 0, correct = 0;
  Object.values(testState.teil1).forEach(v => { if (v && v.locked) { done++; if (v.correct) correct++; } });
  Object.values(testState.teil2).forEach(v => { if (v && v.locked) { done++; if (v.correct) correct++; } });
  Object.values(testState.teil3).forEach(v => { if (v && v.checked) { done++; } });
  Object.values(testState.teil4).forEach(v => { if (v && v.checked) { done++; if (v.korrekt) correct++; } });

  document.getElementById('progressText').textContent = `${done} von ${totalItems} bearbeitet`;
  document.getElementById('progressFill').style.width = (done / totalItems * 100) + '%';
  document.getElementById('progressScore').textContent = '';
  autosaveTestProgressDebounced();
}

// Automatisches Speichern im Hintergrund nach jeder Antwort — schützt auch, wenn ein Schüler
// den Test einfach zumacht/verlässt, ohne aktiv auf "Speichern & später fortsetzen" zu klicken.
// Läuft leicht verzögert (nicht bei jedem einzelnen Tastendruck), um den Speicher nicht zu überlasten.
let autosaveTimer = null;
function autosaveTestProgressDebounced() {
  if (!currentTestId || !currentStudentName || testAnsehen) return;   // „Nochmal ansehen“: nie speichern
  if (!autosaveNutzerAktiv) return; // bloßes Öffnen eines Tests schreibt noch keinen Entwurf
  testEntwurfLokalSichern();         // sofort auf dem Gerät; ans Apps Script höchstens alle 20 s (unten)
  if (autosaveTimer) return;        // es ist schon ein Speichern geplant
  autosaveTimer = setTimeout(autosaveJetzt, Math.max(1200, AUTOSAVE_ABSTAND_MS - (Date.now() - autosaveZuletzt)));
}
// Höchstens alle AUTOSAVE_ABSTAND_MS ans Apps Script schreiben (vorher: 1,2 s nach JEDER Antwort). Bei einer ganzen
// Klasse waren das Hunderte Schreibzugriffe pro Stunde auf ein Backend, das für jede Anfrage 2–3 s braucht.
const AUTOSAVE_ABSTAND_MS = 20000;
let autosaveZuletzt = 0;
let autosaveLaufend = Promise.resolve();
let autosaveNutzerAktiv = false;
function autosaveJetzt() {
  clearTimeout(autosaveTimer); autosaveTimer = null;
  autosaveZuletzt = Date.now();
  autosaveLaufend = saveTestProgressNow(true);
  return autosaveLaufend;
}
function autosaveFallsGeplant() { if (autosaveTimer) autosaveJetzt(); }        // beim Verlassen: nichts verlieren
function autosaveAbbrechen() { clearTimeout(autosaveTimer); autosaveTimer = null; }
['click', 'input', 'change', 'keydown', 'blur'].forEach(ev => document.getElementById('view-test').addEventListener(ev, () => { autosaveNutzerAktiv = true; }, true));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autosaveFallsGeplant(); });

// ---------------- EINGANGSTEST A1 (mehrstufig, pro Bereich mit Wiederholung) ----------------
let eingangsState = null;

function shuffleArr(arr) { return arr.slice().sort(() => 0.5 - Math.random()); }

function ziehRunde(pool, anzahl) {
  const shuffled = shuffleArr(pool);
  const out = [];
  for (let i = 0; i < anzahl; i++) out.push(shuffled[i % shuffled.length]);
  return out;
}

// ---------------- EINSTUFUNGSTEST: WIEDERHOLUNG NUR DER FEHLER (Lukas 09.11.2026) ----------------
// Die Lehrkraft drückt „Wiederholen“: Das Kind bekommt nur die Fragen, die falsch waren, in ihren Bereichen. Bereiche ohne
// Fehler werden übersprungen; richtige Antworten von vorher bleiben stehen. Welche Fragen: aus dem Status (wiederholenFragen,
// von der Lehrer-Seite gespeichert) oder — bei älterem Status ohne Liste — aus der letzten eigenen Abgabe.
async function einstufungWiederholungStarten(t, name, si) {
  let alt = null;
  try {
    let keys = [];
    try { keys = (await window.storage.schuelerStand(slug(name))).abgaben || []; }   // dieselbe Anfrage wie beim Start
    catch (e) { keys = ((await window.storage.list(`submission:eingangstest_a1:${slug(name)}:`, true)) || {}).keys || []; }
    const letzte = keys.filter(k => k.indexOf(`submission:eingangstest_a1:${slug(name)}:`) === 0)
      .sort((a, b) => Number(b.split(':').pop()) - Number(a.split(':').pop()))[0];
    if (letzte) { const r = await window.storage.get(letzte, true); alt = r && r.value ? JSON.parse(r.value).bereichsErgebnisse : null; }
  } catch (e) { alt = null; }
  let fragen = si && Array.isArray(si.wiederholenFragen) ? si.wiederholenFragen : null;
  if (!fragen && alt) {
    fragen = [];
    alt.forEach((b, bi) => (b.details || []).forEach(d => { if (!d.richtig) fragen.push({ b: bi, frage: d.frage }); }));
  }
  if (!fragen || !fragen.length) {   // nichts bekannt: wie bisher der ganze Test
    return { testId: 'eingangstest_a1', name, bereichIndex: 0, ergebnisse: t.bereiche.map(() => null), runde: null };
  }
  const offen = {};
  fragen.forEach(f => { (offen[f.b] = offen[f.b] || []).push(f.frage); });
  const ergebnisse = t.bereiche.map((_, i) => offen[i] ? null : (alt && alt[i] ? { richtig: alt[i].richtig, gesamt: alt[i].gesamt, prozent: alt[i].prozent, details: alt[i].details } : { richtig: 0, gesamt: 0, prozent: 100, details: [] }));
  const st = { testId: 'eingangstest_a1', name, bereichIndex: 0, ergebnisse, runde: null, wdh: { offen, alt: alt || [] } };
  st.bereichIndex = einstufungNaechsterOffener(st, 0, t);
  return st;
}
function einstufungNaechsterOffener(st, ab, t) {
  for (let i = ab; i < t.bereiche.length; i++) if (st.wdh.offen[i]) return i;
  return t.bereiche.length;
}
function einstufungWdhRunde(t, st) {
  const bereich = t.bereiche[st.bereichIndex];
  const gesucht = st.wdh.offen[st.bereichIndex] || [];
  const alt = st.wdh.alt[st.bereichIndex];
  const schonRichtig = new Set(((alt && alt.details) || []).filter(d => d.richtig).map(d => d.frage));
  const runde = [], benutzt = new Set();
  gesucht.forEach(prompt => {
    let f = bereich.pool.find(q => q.prompt === prompt && !benutzt.has(q));
    // Frage gibt es so nicht mehr (z. B. geändert): eine andere Frage desselben Bereichs, die noch nicht richtig war
    if (!f) f = shuffleArr(bereich.pool).find(q => !benutzt.has(q) && !schonRichtig.has(q.prompt) && gesucht.indexOf(q.prompt) < 0);
    if (f) { benutzt.add(f); runde.push(f); }
  });
  return runde.length ? runde : ziehRunde(bereich.pool, 1);
}

function buildEingangstest(t) {
  const mount = document.getElementById('abschlussBody');
  const name = document.getElementById('startName') ? document.getElementById('startName').value.trim() : currentActivityName;
  const progressKey = `eingangstest_progress:${slug(name)}`;

  const brauchtNeuenState = !eingangsState || eingangsState.testId !== 'eingangstest_a1' || eingangsState.name !== name;

  if (brauchtNeuenState) {
    mount.innerHTML = `<p class="hint">Lade deinen bisherigen Fortschritt …</p>`;
    (async () => {
      let gespeichert = null;
      try {
        const res = await window.storage.get(progressKey, true);
        if (res && res.value) gespeichert = JSON.parse(res.value);
      } catch (e) { /* kein gespeicherter Fortschritt vorhanden */ }

      const si = (progressCache.statusInfo || {})['eingangstest_a1'];
      const wdhGewollt = si && ablaufStatus(si, 'eingangstest_a1') === 'wiederholung_frei';   // erst nach „Korrektur ok — Wiederholung“
      if (gespeichert && gespeichert.bereichIndex < t.bereiche.length && (!wdhGewollt || gespeichert.wdh)) {
        eingangsState = { testId: 'eingangstest_a1', name, bereichIndex: gespeichert.bereichIndex, ergebnisse: gespeichert.ergebnisse, runde: null, wdh: gespeichert.wdh || null };
      } else if (wdhGewollt) {
        eingangsState = await einstufungWiederholungStarten(t, name, si);
      } else {
        eingangsState = { testId: 'eingangstest_a1', name, bereichIndex: 0, ergebnisse: t.bereiche.map(() => null), runde: null };
      }
      neueRunde();
    })();
    return;
  }

  function neueRunde() {
    if (eingangsState.bereichIndex >= t.bereiche.length) { render(); return; }
    const bereich = t.bereiche[eingangsState.bereichIndex];
    eingangsState.runde = eingangsState.wdh ? einstufungWdhRunde(t, eingangsState) : ziehRunde(bereich.pool, t.fragenProRunde);
    render();
  }
  if (!eingangsState.runde) neueRunde();

  function render() {
    const alleFertig = eingangsState.bereichIndex >= t.bereiche.length;

    let html = `<div class="bereich-tabs">`;
    t.bereiche.forEach((b, i) => {
      let cls = 'bereich-tab';
      if (eingangsState.ergebnisse[i] !== null) cls += ' bestanden';
      else if (i === eingangsState.bereichIndex) cls += ' aktuell';
      html += `<div class="${cls}">${eingangsState.ergebnisse[i] !== null ? '✓ ' : ''}${b.name}</div>`;
    });
    html += `</div>`;

    if (alleFertig) {
      html += `<div class="et-ergebnis-box bestanden">
        <div style="font-size:40px;">✓</div>
        <h2 style="font-family:Georgia,serif; margin:8px 0;">Geschafft!</h2>
        <p style="color:var(--ink-soft);">Danke, du hast alle 5 Bereiche bearbeitet. Deine Lehrkraft schaut sich das an und bespricht es mit dir.</p>
      </div>`;
      mount.innerHTML = html;

      const name = document.getElementById('startName') ? document.getElementById('startName').value.trim() : currentActivityName;
      if (name) {
        const bereichsErgebnisse = t.bereiche.map((b, i) => ({
          name: b.name,
          richtig: eingangsState.ergebnisse[i].richtig,
          gesamt: eingangsState.ergebnisse[i].gesamt,
          prozent: eingangsState.ergebnisse[i].prozent,
          bestanden: eingangsState.ergebnisse[i].prozent >= t.schwelle,
          details: eingangsState.ergebnisse[i].details,
        }));
        try {
          const eingangsSubmission = {
            name, testId: 'eingangstest_a1', testTitle: t.title, timestamp: new Date().toISOString(),
            autoCorrect: bereichsErgebnisse.filter(b => b.bestanden).length, autoTotal: t.bereiche.length,
            isPunkteTest: false, teil3: [], bereichsErgebnisse,
          };
          if (eingangsState.wdh) eingangsSubmission.wiederholung = true;
          imHintergrundSenden([{ key: `submission:eingangstest_a1:${slug(name)}:${Date.now()}`, value: JSON.stringify(eingangsSubmission) },
            { key: `status:eingangstest_a1:${slug(name)}`, value: JSON.stringify(eingangsState.wdh ? { status: 'offen', wiederholung: true } : { status: 'offen' }) }]);
          window.storage.delete(progressKey, true).catch(() => {});
          if (progressCache.statusInfo) delete progressCache.statusInfo['eingangstest_a1'];
        } catch (e) { /* Speicher nicht verfügbar */ }
      }
      return;
    }

    const bereich = t.bereiche[eingangsState.bereichIndex];
    html += `<h2 style="font-family:Georgia,serif; font-size:19px; color:var(--teal-dark); margin-bottom:4px;">${bereich.name}</h2>
    <p class="hint">${eingangsState.wdh ? '<strong>Wiederholung:</strong> Hier stehen nur die Fragen, die beim letzten Mal noch nicht richtig waren. ' : ''}Beantworte alle Fragen so gut du kannst und klicke dann auf „Abgeben“. Es gibt kein Feedback während des Tests — deine Lehrkraft bespricht die Ergebnisse später mit dir.</p>`;

    eingangsState.runde.forEach((f, i) => {
      html += `<div class="et-frage" data-idx="${i}">`;
      html += `<div class="et-prompt">${i+1}. ${f.prompt}</div>`;
      if (f.type === 'clock') {
        html += renderClockSVG(f.hour, f.minute, 130);
        html += `<input type="text" class="text-input et-input" data-idx="${i}" placeholder="z. B. halb sieben" style="margin-top:10px; width:100%; max-width:280px;">`;
      } else if (f.type === 'mc') {
        html += `<div class="mc-options">${f.options.map((o,oi) => `<div class="mc-opt et-mcopt" data-idx="${i}" data-oi="${oi}">${o}</div>`).join('')}</div>`;
      } else {
        html += `<input type="text" class="text-input et-input" data-idx="${i}" style="width:100%; max-width:320px;">`;
      }
      html += `</div>`;
    });

    html += `<button class="btn full" id="etAbgebenBtn" style="font-size:16px; padding:14px;">Abgeben</button>`;

    mount.innerHTML = html;

    // Multiple-Choice-Auswahl (nur Markierung, kein richtig/falsch sichtbar)
    const mcAnswers = {};
    mount.querySelectorAll('.et-mcopt').forEach(el => {
      el.addEventListener('click', () => {
        const idx = el.getAttribute('data-idx');
        mount.querySelectorAll(`.et-mcopt[data-idx="${idx}"]`).forEach(o => o.classList.remove('selected'));
        el.classList.add('selected');
        mcAnswers[idx] = parseInt(el.getAttribute('data-oi'), 10);
      });
    });

    document.getElementById('etAbgebenBtn').addEventListener('click', () => {
      let richtig = 0;
      const details = [];
      eingangsState.runde.forEach((f, i) => {
        let istRichtig = false;
        let gegebeneAntwort = '';
        let moeglicherTippfehler = false;
        if (f.type === 'mc') {
          istRichtig = mcAnswers[i] === f.correct;
          gegebeneAntwort = mcAnswers[i] !== undefined ? f.options[mcAnswers[i]] : '(keine Antwort)';
        } else if (f.type === 'clock') {
          const input = mount.querySelector(`.et-input[data-idx="${i}"]`);
          gegebeneAntwort = input ? input.value.trim() : '';
          const val = normalizeGross(gegebeneAntwort);   // Groß/klein zählt (12.11.2026)
          const acc = f.acceptable || [f.answer];
          istRichtig = antwortPasst(gegebeneAntwort, acc);   // erster Buchstabe egal außer Nomen (25.11.2026)
          if (!istRichtig) moeglicherTippfehler = istWahrscheinlichTippfehler(gegebeneAntwort, acc);
        } else {
          const input = mount.querySelector(`.et-input[data-idx="${i}"]`);
          gegebeneAntwort = input ? input.value.trim() : '';
          istRichtig = mitLueckenKontext(input, gegebeneAntwort, w => checkAcceptable(w, f.answer)) || checkAcceptable(einstufungKern(f.prompt, gegebeneAntwort), f.answer);   // Frage steht nicht am Feld -> einstufungKern (13.11.)
          if (!istRichtig) moeglicherTippfehler = istWahrscheinlichTippfehler(gegebeneAntwort, f.answer);
        }
        if (istRichtig) richtig++;
        details.push({
          frage: f.prompt,
          antwort: gegebeneAntwort || '(keine Antwort)',
          korrekt: f.type === 'mc' ? f.options[f.correct] : (Array.isArray(f.answer) ? f.answer.join(' / ') : f.answer),
          richtig: istRichtig,
          moeglicherTippfehler,
        });
      });
      const gesamt = eingangsState.runde.length;
      const prozent = Math.round((richtig / gesamt) * 100);
      let erg = { richtig, gesamt, prozent, details };
      if (eingangsState.wdh) {   // Wiederholung: richtige Antworten von vorher bleiben, die neuen kommen dazu
        const alt = eingangsState.wdh.alt[eingangsState.bereichIndex];
        const alle = ((alt && alt.details) || []).filter(d => d.richtig).concat(details);
        const r = alle.filter(d => d.richtig).length;
        erg = { richtig: r, gesamt: alle.length, prozent: Math.round((r / Math.max(1, alle.length)) * 100), details: alle };
      }
      eingangsState.ergebnisse[eingangsState.bereichIndex] = erg;
      eingangsState.bereichIndex = eingangsState.wdh ? einstufungNaechsterOffener(eingangsState, eingangsState.bereichIndex + 1, t) : eingangsState.bereichIndex + 1;
      eingangsState.runde = null;
      try {
        window.storage.set(progressKey, JSON.stringify({
          bereichIndex: eingangsState.bereichIndex, ergebnisse: eingangsState.ergebnisse, wdh: eingangsState.wdh || undefined, timestamp: new Date().toISOString(),
        }), true).catch(() => {});
      } catch (e) { /* Speicher nicht verfügbar */ }
      if (eingangsState.bereichIndex < t.bereiche.length) neueRunde(); else render();
      mount.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  render();
}


// ---------------- SENDEN ----------------
document.getElementById('submitBtn').addEventListener('click', async () => {
  const btn = document.getElementById('submitBtn');
  btn.disabled = true;
  btn.textContent = 'Wird gesendet …';
  autosaveAbbrechen(); // sonst schreibt ein Nachzügler den Entwurf NACH der Abgabe wieder hin

  const t = TESTS[currentTestId];
  let submission;
  if (!doppelteAuswahlOk(t)) { btn.disabled = false; btn.textContent = 'Test abschicken'; return; }

  if (istAbschlusstest(t)) {
    // Einzelfelder mit sichern (nicht nur die Gesamtpunktzahl) — damit eine unvollständige Abgabe
    // später bei Bedarf trotzdem in einen fortsetzbaren Entwurf umgewandelt werden kann.
    const felderAntworten = {};
    document.querySelectorAll('#abschlussBody [data-key]').forEach(el => {
      if (el.value && el.value.trim()) felderAntworten[el.getAttribute('data-key')] = el.value;
    });

    // Detaillierte Aufschlüsselung pro Feld (Frage/Antwort/richtig-falsch) — genau wie bei den
    // normalen Vokabeltests, damit du auch bei Abschlusstests siehst, was konkret falsch war.
    const teileInfo = abschlussTeileInfo();
    const felderDetails = [];
    (abschlussState.fieldMeta || []).forEach(meta => {
      const gegebenerWert = felderAntworten[meta.key];
      if (gegebenerWert === undefined) return; // nicht beantwortet -> nicht in der Liste
      const vollerWert = stammWert(meta, gegebenerWert);
      const bewertung = (abschlussState.answered || {})[meta.key];
      let korrektAntwortAnzeige = meta.loesungText || meta.acceptable;
      if (Array.isArray(korrektAntwortAnzeige)) korrektAntwortAnzeige = korrektAntwortAnzeige.slice(0, 3).join(' / ') + (korrektAntwortAnzeige.length > 3 ? ' / …' : '');   // kurz halten (25.11.2026)
      let korrekt = bewertung ? (bewertung.correct === null ? null : !!bewertung.correct) : null;
      const uebernommen = !!(abschlussState.uebernommen && abschlussState.uebernommen[meta.key] !== undefined);
      if (uebernommen) korrekt = abschlussState.uebernommen[meta.key];   // gesperrter Teil: bisherige Bewertung übernehmen
      const d = { key: meta.key, teil: teileInfo.keyTeil[meta.key] || 0, punkte: meta.points, frage: meta.label || meta.key, antwort: vollerWert, korrekt, korrektAntwort: korrektAntwortAnzeige };
      if (uebernommen) d.uebernommen = true;
      felderDetails.push(d);
    });
    const punkteGesamt = Math.round((abschlussState.fieldMeta || []).reduce((s, m) => s + m.points, 0) * 100) / 100;
    const hatUebernommene = !!(abschlussState.uebernommen && Object.keys(abschlussState.uebernommen).length);
    const punkteAuto = hatUebernommene ? felderDetails.reduce((s, d) => s + (d.korrekt === true ? d.punkte : 0), 0) : abschlussState.punkte;

    submission = {
      name: currentStudentName,
      testId: currentTestId,
      testTitle: t.title,
      timestamp: new Date().toISOString(),
      autoCorrect: Math.round(punkteAuto * 10) / 10,
      autoTotal: (t.punkte_max != null ? t.punkte_max : abschlussState.punkteMax),
      punkteGesamt,
      isPunkteTest: true,
      testVersion: t.testVersion || 1,   // Fassung des Tests (Feld-Schlüssel)
      teil3: [],
      felderAntworten,
      felderDetails,
      teileInfo: teileInfo.teile,
    };
    if (JSON.stringify(submission).length > ABGABE_MAX_ZEICHEN) { submission.felderDetails.forEach(d => { delete d.frage; delete d.korrektAntwort; }); submission.detailsKurz = true; }   // Lehrkraft-Seite ergänzt sie (felderDetailsVoll)
  } else {
    const autoTotal = t.teil1.length + t.teil2.length + t.teil4.length;
    let autoCorrect = 0;
    const teilDetails = [];
    t.teil1.forEach(item => {
      const v = testState.teil1[item.num];
      if (!v) { teilDetails.push({ teil: 'teil1', num: item.num, frage: `Bildzuordnung: ${item.word}`, antwort: '(keine Antwort)', korrekt: false, korrektAntwort: item.word }); return; }
      if (v.correct) autoCorrect++;
      teilDetails.push({ teil: 'teil1', num: item.num, frage: `Bildzuordnung: ${item.word}`, antwort: v.correct ? item.word : (v.chosen || '').replace(/_/g, ' '), korrekt: v.correct, korrektAntwort: item.word });
    });
    t.teil2.forEach(item => {
      const v = testState.teil2[item.num];
      if (!v) { teilDetails.push({ teil: 'teil2', num: item.num, frage: `${item.vor} ___ ${item.nach}`, antwort: '(keine Antwort)', korrekt: false, korrektAntwort: item.options[item.correct] }); return; }
      if (v.correct) autoCorrect++;
      teilDetails.push({ teil: 'teil2', num: item.num, frage: `${item.vor} ___ ${item.nach}`, antwort: v.gewaehlt || '', korrekt: v.correct, korrektAntwort: v.korrektAntwort });
    });
    t.teil4.forEach(item => {
      const v = testState.teil4[item.num];
      if (!v) { teilDetails.push({ teil: 'teil4', num: item.num, frage: teil4FrageText(t, item), antwort: '(keine Antwort)', korrekt: false, korrektAntwort: item.correct }); return; }
      if (v.korrekt) autoCorrect++;
      teilDetails.push({ teil: 'teil4', num: item.num, frage: teil4FrageText(t, item), antwort: v.given || '', korrekt: v.korrekt, korrektAntwort: v.korrektAntwort });
    });
    // Sätze, deren KI-Bewertung beim Abschicken noch läuft, nicht verlieren: Text direkt aus dem Feld nehmen
    // (korrekt: null -> die Lehrkraft bewertet von Hand).
    t.teil3.forEach((item, i) => {
      if (testState.teil3[item.num]) return;
      const itemEl = document.querySelectorAll('#teil3items .item')[i];
      const ta = itemEl && itemEl.querySelector('.satz-input');
      if (ta && ta.value.trim()) { const vs = item.pronomen ? mitVorgabe(item.pronomen, ta.value.trim()) : ta.value.trim(); const pr = pruefeTeil3(item, vs);
        testState.teil3[item.num] = { checked: true, word: item.word, pronomen: item.pronomen, satz: vs, korrekt: pr.korrekt, feedback: 'Automatische Prüfung: ' + pr.grund, verbesserung: '' }; }
    });
    const teil3List = t.teil3.map(item => testState.teil3[item.num]
      ? { ...testState.teil3[item.num], num: item.num }
      : { num: item.num, word: item.word, pronomen: item.pronomen, satz: '(kein Satz geschrieben)', korrekt: false, feedback: '', verbesserung: '', leer: true });
    submission = {
      name: currentStudentName,
      testId: currentTestId,
      testTitle: t.title,
      timestamp: new Date().toISOString(),
      autoCorrect, autoTotal,
      testVersion: t.testVersion || 1,   // Stand der Aufgabennummern
      teil3: teil3List,
      teilDetails,
      // Rohdaten pro Teil, damit eine spätere Wiederholung mit nur ausgewählten Teilen den Rest
      // aus dieser Einreichung vorausfüllen kann (Lehreransicht: "welche Bereiche nochmal machen").
      raState: { teil1: testState.teil1, teil2: testState.teil2, teil3: testState.teil3, teil4: testState.teil4 },
    };
  }

  try {
    const key = `submission:${currentTestId}:${slug(currentStudentName)}:${Date.now()}`;
    // Mit Wiederholversuchen speichern — bei gleichzeitiger Nutzung durch viele Schüler:innen kann
    // ein einzelner Speicherversuch am gemeinsamen Ratenlimit scheitern ("Message rate limit exceeded").
    // Abgabe + Status in EINER Anfrage (setMany) statt zwei nacheinander — halbiert die Wartezeit beim Abschicken.
    const entwurfKey = progressKeyFor(currentTestId, currentStudentName);
    await autosaveLaufend.catch(() => {});   // ein gerade laufendes Autosave darf den Entwurf nicht nach dem Löschen wieder anlegen
    const wie = await abgabeSichernUndSenden([{ key, value: JSON.stringify(submission) }, { key: `status:${currentTestId}:${slug(currentStudentName)}`, value: JSON.stringify(neuerStatusNachAbgabe()) }, { key: entwurfKey, loeschen: true }], entwurfKey);
    zeigeAbgabeHinweis(wie);   // lokal geloescht wird erst nach dem Senden
    document.getElementById('doneName').textContent = currentStudentName;
    nachAbgabe(); showView('view-done', { ersetzen: true });
  } catch (e) {
    console.error('Speichern fehlgeschlagen', e);
    alert('Der Test konnte nicht gespeichert werden (' + (e && e.message ? e.message : 'Speicherfehler') + '). Bitte kurz warten und nochmal auf „Test abschicken" tippen — deine Antworten sind noch da.');
  }
  btn.disabled = false;
  btn.textContent = 'Test abschicken';
});

// ---------------- ÜBUNG: MEMORY (Paare finden) ----------------
// Daten: { type:'memory', title, sub, hinweis?, anzahl?, pairs: [[A, B], ...] }
// A und B sind Text ODER { bild: "Bildname" } (Original-Bild aus ICONS). Bei jedem Start werden `anzahl` zufällige
// Paare gezogen (Standard 8).
function buildMemory(a) {
  const body = document.getElementById('actBody');
  const anzahl = Math.min(a.anzahl || 8, a.pairs.length);
  let karten, offen, gesperrt, zuege, gefunden;

  function mischen(arr) { return arr.slice().sort(() => 0.5 - Math.random()); }
  function inhalt(x) { return (x && typeof x === 'object' && x.bild) ? `<img src="${iconSrc(x.bild)}" alt="" style="max-width:100%; max-height:84px;">` : escapeHtml(x); }
  function neuesSpiel() {
    const gezogen = mischen(a.pairs).slice(0, anzahl);
    karten = [];
    gezogen.forEach((p, i) => { karten.push({ paar: i, inhalt: p[0] }); karten.push({ paar: i, inhalt: p[1] }); });
    karten = mischen(karten).map((k, id) => ({ ...k, id, status: 'verdeckt' }));
    offen = []; gesperrt = false; zuege = 0; gefunden = 0;
    render();
  }
  function render() {
    const fertig = gefunden === anzahl;
    if (fertig) markActivityDone(currentActivityId);
    let html = `<p class="hint auftrag">${escapeHtml(a.hinweis || 'Decke zwei Karten auf. Finde alle Paare!')}</p>
      <div class="quiz-stapel-info"><span>Gefunden: ${gefunden} von ${anzahl}</span></div>`;
    if (fertig) {
      html += `<div class="domino-done"><div class="big-icon">🏆</div><h2 style="font-family:Georgia,serif;">Alle Paare gefunden!</h2><button class="btn" id="memNeu">Nochmal spielen</button></div>`;
      body.innerHTML = html;
      document.getElementById('memNeu').addEventListener('click', neuesSpiel);
      return;
    }
    html += `<div class="memory-grid">` + karten.map(k => `<div class="memory-card ${k.status}" data-id="${k.id}">${k.status === 'verdeckt' ? '?' : inhalt(k.inhalt)}</div>`).join('') + `</div>`;
    body.innerHTML = html;
    body.querySelectorAll('.memory-card').forEach(el => el.addEventListener('click', () => klick(parseInt(el.getAttribute('data-id'), 10))));
  }
  function klick(id) {
    const k = karten[id];
    if (gesperrt || k.status !== 'verdeckt') return;
    k.status = 'offen'; offen.push(k);
    if (offen.length === 2) {
      zuege++;
      if (offen[0].paar === offen[1].paar) {
        offen.forEach(x => x.status = 'gefunden'); gefunden++; offen = [];
      } else {
        gesperrt = true;
        render();
        setTimeout(() => { offen.forEach(x => x.status = 'verdeckt'); offen = []; gesperrt = false; render(); }, 1000);
        return;
      }
    }
    render();
  }
  neuesSpiel();
}

// ---------------- ÜBUNG: WÖRTER LEGEN (Buchstaben-Bilder in die richtige Reihenfolge tippen) ----------------
// Daten: { type:'wortbauen', title, sub, hinweis?, woerter: ["Mama", "Nase", ...] }
// Das Wort steht oben als Vorlage. Die Buchstaben sind die ORIGINAL-Buchstabenbilder (Bildnamen "Groß_M" / "klein_a").
// Gibt es zu einem Zeichen kein Bild, erscheint es als Text.
function buildWortbauen(a) {
  const body = document.getElementById('actBody');
  let reihe, pos, erstVersuch, gewonnen, gewaehlt, meldung, tiles, hatFehler;

  function mischen(arr) { return arr.slice().sort(() => 0.5 - Math.random()); }
  function bildName(ch) { return (ch === ch.toUpperCase() && ch !== ch.toLowerCase() ? 'Groß_' : 'klein_') + ch; }
  function tileInhalt(ch) { const n = bildName(ch); return ICONS[n] ? `<img src="${iconSrc(n)}" alt="${escapeHtml(ch)}" style="max-height:40px; max-width:44px;">` : escapeHtml(ch); }
  function neuesSpiel() { reihe = mischen(a.woerter); pos = 0; erstVersuch = 0; gewonnen = false; startWort(); }
  function startWort() {
    const w = reihe[pos], buchstaben = Array.from(w);
    let m = mischen(buchstaben.map((ch, i) => ({ ch, i, benutzt: false })));
    for (let n = 0; n < 5 && m.map(x => x.ch).join('') === w && new Set(buchstaben).size > 1; n++) m = mischen(m);
    tiles = m; gewaehlt = []; meldung = ''; hatFehler = false; render();
  }
  function render() {
    if (gewonnen) {
      markActivityDone(currentActivityId);
      body.innerHTML = `<div class="domino-done"><div class="big-icon">🏆</div><h2 style="font-family:Georgia,serif;">Geschafft!</h2><p style="color:var(--ink-soft);">${erstVersuch} von ${reihe.length} Wörtern gleich beim ersten Mal richtig.</p><button class="btn" id="wbNeu">Nochmal spielen</button></div>`;
      document.getElementById('wbNeu').addEventListener('click', neuesSpiel);
      return;
    }
    const wort = reihe[pos], laenge = Array.from(wort).length, ok = meldung.startsWith('✓');
    body.innerHTML = `<p class="hint auftrag">${escapeHtml(a.hinweis || 'Lege das Wort. Tippe die Buchstaben in der richtigen Reihenfolge.')}</p>
      <div class="quiz-stapel-info"><span>Wort ${pos + 1} von ${reihe.length}</span><span>Richtig beim 1. Mal: ${erstVersuch}</span></div>
      <div class="wb-vorlage">${escapeHtml(wort)}</div>
      <div class="wb-antwort">${Array.from({ length: laenge }, (_, i) => `<span class="wb-slot">${gewaehlt[i] ? tileInhalt(gewaehlt[i].ch) : ''}</span>`).join('')}</div>
      <div class="wb-tiles">${tiles.map((t, i) => `<button class="wb-tile ${t.benutzt ? 'benutzt' : ''}" data-i="${i}" data-ch="${escapeHtml(t.ch)}">${tileInhalt(t.ch)}</button>`).join('')}</div>
      <div style="text-align:center; margin-top:14px; min-height:26px; font-weight:600; color:${ok ? 'var(--good)' : 'var(--bad)'};">${escapeHtml(meldung)}</div>
      <div style="text-align:center; margin-top:8px;"><button class="btn secondary small" id="wbZurueck">← Zurück</button> ${ok ? '<button class="btn small" id="wbWeiter">Weiter →</button>' : ''}</div>`;
    body.querySelectorAll('.wb-tile').forEach(b => b.addEventListener('click', () => tippe(parseInt(b.getAttribute('data-i'), 10))));
    document.getElementById('wbZurueck').addEventListener('click', zurueck);
    const w = document.getElementById('wbWeiter'); if (w) w.addEventListener('click', weiter);
  }
  function tippe(i) {
    const t = tiles[i];
    if (t.benutzt || meldung.startsWith('✓')) return;
    t.benutzt = true; gewaehlt.push(t); meldung = '';
    const soll = reihe[pos];
    if (gewaehlt.length === Array.from(soll).length) {
      if (gewaehlt.map(x => x.ch).join('') === soll) { meldung = '✓ Richtig!'; if (!hatFehler) erstVersuch++; }
      else { hatFehler = true; meldung = 'Nicht ganz — versuch es nochmal.'; setTimeout(() => { tiles.forEach(x => x.benutzt = false); gewaehlt = []; meldung = ''; render(); }, 1100); }
    }
    render();
  }
  function zurueck() { if (meldung.startsWith('✓')) return; const t = gewaehlt.pop(); if (t) t.benutzt = false; meldung = ''; render(); }
  function weiter() { if (pos + 1 >= reihe.length) { gewonnen = true; render(); } else { pos++; startWort(); } }
  neuesSpiel();
}

// ---------------- SPIEL: ZUSAMMENGEHÖRENDE KARTEN (3er-Gruppen "Immer 3!" und 4er-Gruppen "Vier-Seiten-Puzzle") ----------------
// Daten: { type:'dreier', title, sub, hinweis?, runde?, saetze: [[A, B, C], ...] }  (A/B/C = Text ODER { bild: "Bildname" })
// Pro Runde werden `runde` (Standard 4) zufällige Dreiergruppen gemischt. Tippe drei Karten an, die zusammengehören.
function buildDreier(a) {
  const body = document.getElementById('actBody');
  const anzahl = Math.min(a.runde || 4, a.saetze.length);
  const gr = a.saetze[0].length; // Karten pro Gruppe (3 oder 4)
  let karten, gewaehlt, gefunden, versuche, sperre;

  function mischen(arr) { return arr.slice().sort(() => 0.5 - Math.random()); }
  function inhalt(x) { return (x && typeof x === 'object' && x.bild) ? `<img src="${iconSrc(x.bild)}" alt="" style="max-width:100%; max-height:84px;">` : escapeHtml(x); }
  function neuesSpiel() {
    karten = [];
    mischen(a.saetze).slice(0, anzahl).forEach((s, i) => s.forEach(x => karten.push({ satz: i, inhalt: x })));
    karten = mischen(karten).map((k, id) => ({ ...k, id, status: 'frei' }));
    gewaehlt = []; gefunden = 0; versuche = 0; sperre = false;
    render();
  }
  function render() {
    const fertig = gefunden === anzahl;
    if (fertig) markActivityDone(currentActivityId);
    let html = `<p class="hint auftrag">${escapeHtml(a.hinweis || ('Finde immer ' + gr + ' Karten, die zusammengehören.'))}</p>
      <div class="quiz-stapel-info"><span>Gefunden: ${gefunden} von ${anzahl}</span></div>`;
    if (fertig) {
      html += `<div class="domino-done"><div class="big-icon">🏆</div><h2 style="font-family:Georgia,serif;">Alle Gruppen gefunden!</h2><button class="btn" id="drNeu">Nochmal spielen</button></div>`;
      body.innerHTML = html;
      document.getElementById('drNeu').addEventListener('click', neuesSpiel);
      return;
    }
    html += `<div class="memory-grid">` + karten.map(k => `<div class="memory-card ${k.status === 'gewaehlt' ? 'offen' : k.status === 'gefunden' ? 'gefunden' : ''}" data-id="${k.id}">${inhalt(k.inhalt)}</div>`).join('') + `</div>`;
    body.innerHTML = html;
    body.querySelectorAll('.memory-card').forEach(el => el.addEventListener('click', () => klick(parseInt(el.getAttribute('data-id'), 10))));
  }
  function klick(id) {
    const k = karten[id];
    if (sperre || k.status === 'gefunden') return;
    if (k.status === 'gewaehlt') { k.status = 'frei'; gewaehlt = gewaehlt.filter(x => x !== k); render(); return; }
    k.status = 'gewaehlt'; gewaehlt.push(k);
    if (gewaehlt.length === gr) {
      versuche++;
      if (gewaehlt.every(x => x.satz === gewaehlt[0].satz)) {
        gewaehlt.forEach(x => x.status = 'gefunden'); gefunden++; gewaehlt = [];
      } else {
        sperre = true; render();
        setTimeout(() => { gewaehlt.forEach(x => x.status = 'frei'); gewaehlt = []; sperre = false; render(); }, 1000);
        return;
      }
    }
    render();
  }
  neuesSpiel();
}

// ---------------- SPIEL: LESESPURGESCHICHTE (Krimi-Lesespur, textbasiert statt mit Landkarte) ----------------
// a.knoten: { id: { text, choices:[{label,next}] } }  ODER  { id: { sackgasse:true, text, zurueck } }  ODER  { id: { text, ende:true } }
// Start ist a.start. Bei falscher Wahl: kurzer Sackgassen-Text + „Zurück“-Knopf zur letzten Station.
function buildLesespur(a) {
  const body = document.getElementById('actBody');
  let pfad, aktuell, fehlversuche;
  const karteHtml = a.karte ? `<div class="lesespur-karte-wrap"><img src="${iconSrc(a.karte)}" alt="Lesespurlandkarte" class="lesespur-karte"></div>` : '';
  function neuesSpiel() { pfad = [a.start]; aktuell = a.start; fehlversuche = 0; render(); }
  function render() {
    const k = a.knoten[aktuell];
    if (k.ende) {
      markActivityDone(currentActivityId);
      body.innerHTML = `<div class="lesespur-station"><p class="lesespur-text">${escapeHtml(k.text)}</p></div>
        <div class="domino-done"><div class="big-icon">🕵️</div><h2 style="font-family:Georgia,serif;">Fall gelöst!</h2>
        <p style="color:var(--ink-soft);">Du hast den richtigen Weg gefunden${fehlversuche ? ' — mit ' + fehlversuche + ' Umweg' + (fehlversuche === 1 ? '' : 'en') : ' ganz ohne Umweg'}.</p>
        <button type="button" class="btn full" id="lsNeu">Noch einmal spielen</button></div>`;
      document.getElementById('lsNeu').addEventListener('click', neuesSpiel);
      return;
    }
    if (k.sackgasse) {
      body.innerHTML = `<p class="hint auftrag">${escapeHtml(a.hinweis || '')}</p>
        <div class="lesespur-fortschritt">Station ${pfad.length}</div>
        ${karteHtml}
        <div class="lesespur-station lesespur-sackgasse"><p class="lesespur-text">${escapeHtml(k.text)}</p></div>
        <button type="button" class="btn full" id="lsZurueck">Noch einmal überlegen</button>`;
      document.getElementById('lsZurueck').addEventListener('click', () => { fehlversuche++; aktuell = k.zurueck; pfad.pop(); render(); });
      return;
    }
    body.innerHTML = `<p class="hint auftrag">${escapeHtml(a.hinweis || '')}</p>
      <div class="lesespur-fortschritt">Station ${pfad.length}</div>
      ${karteHtml}
      <div class="lesespur-station"><p class="lesespur-text">${escapeHtml(k.text)}</p></div>
      <p class="lesespur-frage">${escapeHtml(a.frage || 'Wohin geht die Spur? Wähle die richtige Ziffer.')}</p>
      <div class="lesespur-choices lesespur-choices-ziffer">${k.choices.map((c, i) => `<button type="button" class="lesespur-choice lesespur-choice-ziffer" data-i="${i}">${escapeHtml(c.ziffer)}</button>`).join('')}</div>`;
    body.querySelectorAll('.lesespur-choice').forEach(btn => btn.addEventListener('click', () => {
      const c = k.choices[parseInt(btn.getAttribute('data-i'), 10)];
      aktuell = c.next; pfad.push(aktuell); render();
      document.querySelector('.lesespur-karte-wrap')?.scrollIntoView({ block: 'nearest' });
    }));
  }
  neuesSpiel();
}

// ---------------- SPIEL: VIER-SEITEN-PUZZLE (Zeitformen, B1.1 Schritt 2, nach dem Original S. 25–27) ----------------
// Daten: { type:'vierseitenpuzzle', zeilen:6, spalten:4, karten:{ <verb>: {o,r,u,l: {zeit,text}}, Z: Beschriftungskarte },
//          loesung:[[verb|'Z'|'J', …], …], vorgelegtEinfach:[[zeile, spalte, karte], …] } — erzeugt aus puzzle_zeitformen.py
// Regel: Wo zwei Karten sich berühren, muss dieselbe Zeitform stehen. Karten dürfen gedreht werden. Der Joker passt überall.
// Bedienung (auch am Tablet): Karte im Vorrat antippen -> freies Feld antippen. "Drehen" dreht die gewählte Karte um 90°.
function buildVierseitenpuzzle(a) {
  const body = document.getElementById('actBody');
  const SEITEN = ['o', 'r', 'u', 'l'];
  const Z = a.zeilen, S = a.spalten;
  let stufe = 'einfach', feld, vorrat, gewaehlt, zuege;

  // Was liegt nach 'drehung' Vierteldrehungen (im Uhrzeigersinn) auf Seite pos? (wie seiten_von in puzzle_zeitformen.py)
  function seiteText(karte, drehung, pos) {
    if (karte === 'J') return { zeit: null, text: 'Joker' };
    const org = SEITEN[(SEITEN.indexOf(pos) - drehung + 4) % 4];
    return a.karten[karte][org];
  }
  function neuesSpiel(neueStufe) {
    if (neueStufe) stufe = neueStufe;
    feld = Array.from({ length: Z }, () => Array(S).fill(null));
    const anzahl = {};
    a.loesung.forEach(reihe => reihe.forEach(k => { anzahl[k] = (anzahl[k] || 0) + 1; }));
    if (stufe === 'einfach') a.vorgelegtEinfach.forEach(([z, s, k]) => { feld[z][s] = { karte: k, drehung: 0, fest: true }; anzahl[k]--; });
    vorrat = [];
    Object.keys(anzahl).forEach(k => {
      for (let i = 0; i < anzahl[k]; i++) vorrat.push({ karte: k, drehung: (k === 'Z' || k === 'J') ? 0 : Math.floor(Math.random() * 4) });
    });
    vorrat.sort(() => 0.5 - Math.random());
    gewaehlt = null; zuege = 0;
    render();
  }
  function nachbarFalsch(z, s, pos) {
    const d = { o: [-1, 0, 'u'], u: [1, 0, 'o'], l: [0, -1, 'r'], r: [0, 1, 'l'] }[pos];
    const zz = z + d[0], ss = s + d[1];
    if (zz < 0 || zz >= Z || ss < 0 || ss >= S || !feld[zz][ss]) return false;
    const ich = seiteText(feld[z][s].karte, feld[z][s].drehung, pos).zeit;
    const du = seiteText(feld[zz][ss].karte, feld[zz][ss].drehung, d[2]).zeit;
    return ich !== null && du !== null && ich !== du;
  }
  function karteHtml(k, opt) {
    opt = opt || {};
    const art = k.karte === 'Z' ? ' vsp-zeitform' : k.karte === 'J' ? ' vsp-joker' : '';
    return `<div class="vsp-karte${art}${k.fest ? ' vsp-fest' : ''}${opt.gewaehlt ? ' vsp-gewaehlt' : ''}">` +
      SEITEN.map(pos => `<span class="vsp-${pos}${opt.imFeld && nachbarFalsch(opt.z, opt.s, pos) ? ' vsp-falsch' : ''}">${escapeHtml(seiteText(k.karte, k.drehung, pos).text)}</span>`).join('') +
      `</div>`;
  }
  function stand() {
    let gelegt = 0, falsch = 0;
    for (let z = 0; z < Z; z++) for (let s = 0; s < S; s++) {
      if (!feld[z][s]) continue;
      gelegt++;
      if (nachbarFalsch(z, s, 'r')) falsch++;
      if (nachbarFalsch(z, s, 'u')) falsch++;
    }
    return { gelegt, falsch };
  }
  function render() {
    const st = stand();
    if (st.gelegt === Z * S && st.falsch === 0) {
      markActivityDone(currentActivityId);
      body.innerHTML = `<div class="domino-done"><div class="big-icon">🏆</div><h2 style="font-family:Georgia,serif;">Geschafft!</h2>
        <p style="color:var(--ink-soft);">Alle Seiten passen zusammen.</p>
        <button class="btn" id="vspNochmal">Nochmal spielen</button>
        <button class="btn secondary" id="vspStufe">${stufe === 'einfach' ? 'Jetzt die schwere Stufe' : 'Einfache Stufe'}</button></div>`;
      document.getElementById('vspNochmal').addEventListener('click', () => neuesSpiel());
      document.getElementById('vspStufe').addEventListener('click', () => neuesSpiel(stufe === 'einfach' ? 'schwer' : 'einfach'));
      return;
    }
    let h = `<p class="hint auftrag">${escapeHtml(a.hinweis || '')}</p>
      <div class="vsp-stufen">
        <button class="btn small ${stufe === 'einfach' ? '' : 'secondary'}" data-stufe="einfach">Einfach</button>
        <button class="btn small ${stufe === 'schwer' ? '' : 'secondary'}" data-stufe="schwer">Schwer</button></div>
      <div class="quiz-stapel-info"><span>Gelegt: ${st.gelegt} von ${Z * S}</span><span>${st.falsch ? `<strong style="color:var(--bad);">Passt nicht: ${st.falsch}</strong>` : 'Alles passt'}</span></div>
      <div class="vsp-feld" style="grid-template-columns:repeat(${S}, var(--vsp-gr));">`;
    for (let z = 0; z < Z; z++) for (let s = 0; s < S; s++) {
      const k = feld[z][s];
      const istGew = !!(gewaehlt && gewaehlt.ort === 'feld' && gewaehlt.z === z && gewaehlt.s === s);
      h += `<div class="vsp-zelle${k ? '' : ' vsp-leer'}" data-z="${z}" data-s="${s}">${k ? karteHtml(k, { imFeld: true, z, s, gewaehlt: istGew }) : ''}</div>`;
    }
    h += `</div>
      <div class="vsp-knoepfe">
        <button class="btn small" id="vspDrehen" ${gewaehlt ? '' : 'disabled'}>⟳ Drehen</button>
        <button class="btn small secondary" id="vspZurueck" ${gewaehlt && gewaehlt.ort === 'feld' ? '' : 'disabled'}>Karte zurück in den Vorrat</button></div>
      <p class="hint" style="margin-top:4px;">${gewaehlt ? 'Tippe ein freies Feld an, um die Karte hinzulegen.' : 'Tippe eine Karte an.'}</p>
      <div class="vsp-vorrat">` +
      vorrat.map((k, i) => `<div class="vsp-vorratplatz" data-i="${i}">${karteHtml(k, { gewaehlt: !!(gewaehlt && gewaehlt.ort === 'vorrat' && gewaehlt.i === i) })}</div>`).join('') +
      `</div>`;
    body.innerHTML = h;
    body.querySelectorAll('[data-stufe]').forEach(b => b.addEventListener('click', () => neuesSpiel(b.getAttribute('data-stufe'))));
    body.querySelectorAll('.vsp-vorratplatz').forEach(el => el.addEventListener('click', () => {
      const i = Number(el.getAttribute('data-i'));
      gewaehlt = (gewaehlt && gewaehlt.ort === 'vorrat' && gewaehlt.i === i) ? null : { ort: 'vorrat', i };
      render();
    }));
    body.querySelectorAll('.vsp-zelle').forEach(el => el.addEventListener('click', () => {
      const z = Number(el.getAttribute('data-z')), s = Number(el.getAttribute('data-s'));
      const k = feld[z][s];
      if (k) {                       // gelegte Karte auswählen (zum Drehen oder Umlegen); vorgelegte Karten bleiben liegen
        if (k.fest) return;
        gewaehlt = (gewaehlt && gewaehlt.ort === 'feld' && gewaehlt.z === z && gewaehlt.s === s) ? null : { ort: 'feld', z, s };
      } else if (gewaehlt) {         // freies Feld: gewählte Karte hinlegen
        if (gewaehlt.ort === 'vorrat') { feld[z][s] = vorrat[gewaehlt.i]; vorrat.splice(gewaehlt.i, 1); }
        else { feld[z][s] = feld[gewaehlt.z][gewaehlt.s]; feld[gewaehlt.z][gewaehlt.s] = null; }
        gewaehlt = null; zuege++;
      }
      render();
    }));
    document.getElementById('vspDrehen').addEventListener('click', () => {
      if (!gewaehlt) return;
      const k = gewaehlt.ort === 'vorrat' ? vorrat[gewaehlt.i] : feld[gewaehlt.z][gewaehlt.s];
      k.drehung = (k.drehung + 1) % 4;
      render();
    });
    document.getElementById('vspZurueck').addEventListener('click', () => {
      if (!gewaehlt || gewaehlt.ort !== 'feld') return;
      vorrat.push(feld[gewaehlt.z][gewaehlt.s]); feld[gewaehlt.z][gewaehlt.s] = null; gewaehlt = null;
      render();
    });
  }
  neuesSpiel('einfach');
}

// ---------------- ERGEBNIS ANSEHEN (nach der Bewertung durch die Lehrkraft) ----------------
// Der Schüler sieht hier erst NACH deiner Bewertung: Punkte/Note (Abschlusstests) bzw. „korrigiert“ (Vokabeltests,
// Grammatik), deinen Kommentar, seine falschen Antworten und was er auf Papier korrigieren oder wiederholen muss.
async function zeigeErgebnis(id, name) {
  const si = (progressCache.statusInfo || {})[id];
  if (!si || !si.reviewKey) return;
  const body = document.getElementById('ergBody');
  document.getElementById('ergTitel').textContent = 'Ergebnis';
  document.getElementById('ergSub').textContent = '';
  body.innerHTML = '<p>Wird geladen …</p>';
  setzeKopfzeile('view-ergebnis', id);
  showView('view-ergebnis');
  await ladeSchrittBilder(id);
  let rv;
  try { const r = await window.storage.get(si.reviewKey, true); rv = JSON.parse(r.value); }
  catch (e) { body.innerHTML = '<p>Das Ergebnis konnte gerade nicht geladen werden. Bitte später nochmal versuchen.</p>'; return; }

  document.getElementById('ergTitel').textContent = rv.titel || 'Ergebnis';
  document.getElementById('ergSub').textContent = rv.reviewedAt ? 'Bewertet am ' + new Date(rv.reviewedAt).toLocaleDateString('de-DE') : '';
  let h = '';
  if (rv.art === 'abschluss' && rv.max) {
    h += rv.note ? `<div class="erg-punkte"><div class="erg-note">Note ${escapeHtml(String(rv.note))}</div><div>${rv.punkte} von ${rv.max} Punkten · ${rv.prozent} %</div></div>`
      : !rv.max ? `<div class="erg-punkte"><div class="erg-note">bewertet</div></div>` : `<div class="erg-punkte"><div class="erg-note">${rv.punkte} von ${rv.max} Punkten</div>${(rv.teile || []).length > 1 ? rv.teile.map(x => `<div>${escapeHtml(x.titel || '')}: ${x.punkte} von ${x.max}</div>`).join('') : ''}</div>`;   // ohne Note (Modelltest)
  } else {
    h += `<div class="erg-punkte"><div class="erg-note">korrigiert</div><div>${rv.richtig} von ${rv.gesamt} richtig</div></div>`;
  }
  // Text je Zustand (Ablauf Korrektur/Rückgabe, Texte A8): Rückgabe -> nur auf Papier korrigieren; erst nach dem Haken
  // der Lehrkraft gibt es die digitale Wiederholung; danach "Fertig!".
  const ab = ablaufStatus(si, id);
  const hatFehler = !!((rv.fehler && rv.fehler.length) || (rv.saetze && rv.saetze.length));
  if (ab === 'zettel_offen') {   // 12.11.2026: Korrektur im Heft (vorher „auf dein Blatt“)
    h += `<div class="erg-box erg-schritte"><strong>Du hast Fehler gemacht.</strong> Schreibe die Korrektur in dein Heft. Zeige dein Heft deiner Lehrkraft.</div>`;
  } else if (ab === 'wiederholung_frei') {
    h += `<div class="erg-box erg-schritte"><strong>Mache nur diese Aufgaben noch einmal.</strong></div>`;
  } else if (ab === 'endgueltig') {
    h += `<div class="erg-box gut"><strong>Fertig! Dieser Test ist erledigt.</strong></div>`;
  } else if (!hatFehler) {
    h += `<div class="erg-box gut"><strong>Alles richtig. Gut gemacht!</strong></div>`;
  }
  if (rv.kommentar) h += `<div class="erg-kommentar"><strong>Hinweis von deiner Lehrkraft:</strong><br>${escapeHtml(rv.kommentar).replace(/\n/g, '<br>')}</div>`;
  const kkDaten = await ladeKorrektur(id).catch(() => null);   // Korrektur-Karten (12.11.2026, src-js/korrektur.js) — Phase 1: A2 LF5
  const kkHtml = korrekturListeHtml(id, rv, kkDaten, meineSprachen());
  if (kkHtml) h += kkHtml;
  if (!kkHtml && rv.fehler && rv.fehler.length) {
    h += `<h3 class="erg-h">Das war falsch</h3>`;
    let letzterTeil = null;
    const grossGezeigt = new Set();   // großes Bild (z. B. Körperfigur) nur einmal
    rv.fehler.forEach(f => {
      if (f.bildGross && ICONS[f.bildGross] && !grossGezeigt.has(f.bildGross)) { grossGezeigt.add(f.bildGross); h += `<div class="lt-bild-gross-wrap"><img class="lt-bild-gross" src="${iconSrc(f.bildGross)}" alt=""></div>`; }
      if (f.teil !== letzterTeil) { h += `<div class="erg-teil">${escapeHtml(f.teil || '')}</div>`; letzterTeil = f.teil; }
      const b = bilderFuerFehler(id, f); // ohne die Bilder ist bei Bild-Aufgaben weder die Frage noch die Lösung verständlich
      h += `<div class="erg-fehler"><div>${escapeHtml(f.frage)}</div>${b.aufgabe}<div class="erg-deine">Deine Antwort: ${b.deine || `${zitat(f.antwort)}`}</div>${(f.loesung || f.korrektAntwort) ? `<div class="erg-richtig">Richtig: ${b.richtig}${zitat(f.loesung || f.korrektAntwort)}</div>` : ''}${f.hinweis ? `<div class="erg-hinweis">Hinweis: ${escapeHtml(f.hinweis)}</div>` : ''}</div>`;
    });
  }
  if (!kkHtml && rv.saetze && rv.saetze.length) {
    h += `<h3 class="erg-h">Diese Sätze bitte verbessern</h3>`;
    rv.saetze.forEach(s => { h += `<div class="erg-fehler"><div>${escapeHtml(s.frage)}</div><div class="erg-deine">Dein Satz: ${zitat(s.satz)}</div>${(s.loesung || s.vorschlag) ? `<div class="erg-richtig">So heißt der Satz richtig: ${zitat(s.loesung || s.vorschlag)}</div>` : ''}${s.hinweis ? `<div class="erg-hinweis">Hinweis: ${escapeHtml(s.hinweis)}</div>` : ''}</div>`; });
  }
  if (ab === 'wiederholung_frei') {
    h += `<div style="margin-top:18px;"><button class="btn" id="ergWiederholen">Jetzt wiederholen</button></div>`;
  }
  body.innerHTML = h;
  const wb = document.getElementById('ergWiederholen');
  if (wb) wb.addEventListener('click', () => {
    const info = curriculumItemInfo(id);
    if (info.kind === 'grammatik') openActivity(id); else startTest(id, name || currentStudentName || document.getElementById('startName').value);
  });
}
document.getElementById('ergebnisBack').addEventListener('click', geheZurueck);

// Bilder zu einer falschen Aufgabe eines Vokabeltests: Teil 1 (Bildzuordnung) = gewähltes + richtiges Bild,
// Teil 4 mit Bild-Aufgabe = das Aufgabenbild. Neue Bewertungen bringen teilId+num mit; ältere werden über den
// Fragetext zugeordnet. Findet sich nichts, bleibt es beim reinen Text.
function bilderFuerFehler(id, f) {
  const out = { aufgabe: '', deine: '', richtig: '' };
  const t = TESTS[id];
  const img = n => (n && ICONS[n]) ? `<img class="erg-bild" src="${iconSrc(n)}" alt="">` : '';
  if (f.bild) { out.aufgabe = img(f.bild); return out; }          // Lernfeld-Test: Bild zur Aufgabe (seit Paket C2 in der Bewertung)
  if (!t || !Array.isArray(t.teil1)) return out;
  const frage4 = i => teil4FrageText(t, i);
  const perNum = (teil) => (f.teilId === teil && f.num != null) ? (t[teil] || []).find(i => i.num === f.num) : null;
  const i1 = perNum('teil1') || (f.teilId ? null : t.teil1.find(i => `Bildzuordnung: ${i.word}` === f.frage));
  if (i1) {
    out.richtig = img(i1.icons[i1.correct]);
    out.deine = img(i1.icons.find(n => n.replace(/_/g, ' ') === f.antwort));
    return out;
  }
  const i4 = perNum('teil4') || (f.teilId ? null : (t.teil4 || []).find(i => frage4(i) === f.frage));
  if (i4 && i4.bild) out.aufgabe = img(i4.bild);
  return out;
}

// ---------------- KOPFZEILE: NIVEAU · LERNFELD · SCHRITT ----------------
// "B1.1 Unterwegs", Schritt 1 -> "B1 · Lernfeld 1 · Schritt 1"; "Lernfeld 3: Körper" (A2) -> "A2 · Lernfeld 3 · Schritt 2";
// Lernfeld-Test -> "… · Lernfeld-Test"; Stufen ohne Lernfeld-Nummer (z. B. Grammatik-Training) -> "A1 · Grammatik-Training".
function lernfeldZeile(id) {
  const lf = CURRICULUM.find(s => s.items.indexOf(id) >= 0);
  if (!lf && TESTS[id] && TESTS[id].dsd) return 'DSD-Training · Modellsatz ' + TESTS[id].dsdSatz;
  if (!lf) return 'Werkstattarbeit DaZ';
  const nr = (/^[AB]\d\.(\d+)\s/.exec(lf.name) || /^Lernfeld (\d+)/.exec(lf.name) || [])[1];
  const teile = [lf.niveau, nr ? 'Lernfeld ' + nr : lf.name];
  const schritt = schrittLabel(id);
  if (schritt) teile.push(schritt);
  else if (/_lesen\d+$/.test(id)) teile.push('Lesetest');   // O-19: B1-Lesetests sind kein Lernfeld-Test
  else if (curriculumItemInfo(id).kind === 'test-final') teile.push('Lernfeld-Test');
  return teile.join(' · ');
}
function setzeKopfzeile(viewId, id) {
  const e = document.querySelector('#' + viewId + ' .eyebrow');
  if (e) { e.textContent = lernfeldZeile(id); e.classList.add('eyebrow-lernfeld'); }
}

// ---------------- ZURÜCK = EIN SCHRITT ZURÜCK ----------------
['backToStart', 'actBack', 'ergebnisBack'].forEach(bid => { document.getElementById(bid).textContent = '← Zurück'; });

// ---------------- GEZIELTE WIEDERHOLUNG EINZELNER ABSCHLUSSTEST-TEILE ----------------
// Bei „Wiederholen nötig“ mit ausgewählten Teilen: alle ANDEREN Teile werden aus der letzten Abgabe vorausgefüllt und gesperrt;
// ihre Bewertung (inkl. deiner Änderungen) wird in die neue Abgabe übernommen. Rückgabe: true, wenn Teile gesperrt wurden.
async function wendeAbschlussWiederholungAn(t, testId, name) {
  const sl = slug(name);
  let status = null;
  try { const r = await holeStatus(testId, name); status = (r && r.value) ? JSON.parse(r.value) : null; } catch (e) { return false; }
  const neuFelder = Array.isArray(status && status.wiederholenFelder) ? status.wiederholenFelder : null;
  const altTeile = Array.isArray(status && status.wiederholenTeile) ? status.wiederholenTeile : null;
  const hatAngabe = (neuFelder && neuFelder.length) || (!neuFelder && altTeile && altTeile.length);
  wiederholungsRunde = ablaufStatus(status) === 'wiederholung_frei';
  if (!status || !wiederholungsRunde || !hatAngabe) return false;
  let keys = [];
  try { const r = await window.storage.list(`submission:${testId}:${sl}:`, true); keys = (r && r.keys) || []; } catch (e) { return false; }
  if (!keys.length) return false;
  keys.sort((a, b) => Number(b.split(':')[3]) - Number(a.split(':')[3]));
  let sub = null;
  try { const r = await window.storage.get(keys[0], true); sub = JSON.parse(r.value); } catch (e) { return false; }
  if (!sub || !sub.felderAntworten) return false;
  if ((sub.testVersion || 1) !== ((TESTS[testId] && TESTS[testId].testVersion) || 1)) return false;   // Abgabe zu einer älteren Fassung des Tests -> volle Wiederholung (07.10.2026)
  let review = null;
  try { const r = await window.storage.get(status.reviewKey || `review:${testId}:${sl}:${keys[0].split(':')[3]}`, true); if (r && r.value) review = JSON.parse(r.value); } catch (e) { /* ohne Review */ }
  const eff = {};
  if (review && review.felder) review.felder.forEach(f => { eff[f.key] = !!f.korrekt; });
  else (sub.felderDetails || []).forEach(d => { if (d.key) eff[d.key] = d.korrekt === true; });

  const info = abschlussTeileInfo();
  const alleKeys = Object.keys(info.keyTeil);
  // mussWiederholen = Menge der Feld-Schlüssel, die offen bleiben (neu beantwortet werden müssen).
  let mussWiederholen;
  if (neuFelder) {
    mussWiederholen = new Set(neuFelder); // präzise: genau diese Aufgaben waren als ✗ markiert
  } else {
    const wdh = new Set(altTeile.map(Number)); // Bestandsschutz für ältere, noch teilbasierte Bewertungen
    mussWiederholen = new Set(alleKeys.filter(k => wdh.has(info.keyTeil[k])));
  }
  const gesperrtAnzahl = alleKeys.length - mussWiederholen.size;
  if (gesperrtAnzahl <= 0 || !mussWiederholen.size) return false; // nichts zu sperren -> normale volle Wiederholung
  abschlussState.uebernommen = {};
  document.querySelectorAll('#abschlussBody [data-key]').forEach(el => {
    const key = el.getAttribute('data-key');
    if (mussWiederholen.has(key)) return;                    // diese Aufgabe wird wiederholt
    const alt = sub.felderAntworten[key];
    if (alt === undefined) return;                           // beim letzten Mal leer gelassen -> bleibt offen (nicht leer sperren)
    el.value = alt; el.dispatchEvent(new Event('blur'));
    if (eff[key] !== undefined) abschlussState.uebernommen[key] = eff[key];
    el.disabled = true; el.classList.add('abschluss-gesperrt');
    const chips = el.closest('.gen-chip-gruppe'); if (chips) chips.classList.add('abschluss-gesperrt');
  });
  const offene = [...document.querySelectorAll('#abschlussBody [data-key]:not(.abschluss-gesperrt)')];
  if (!document.querySelector('#abschlussBody .abschluss-gesperrt[data-key]')) return false; // nichts gesperrt -> normale volle Wiederholung
  zeigeWiederholungsHinweis(offene.map(el => el.closest('.gen-chip-gruppe') || el), offene.length);
  return true;
}

// ---------------- WIEDERHOLUNG: HINWEIS OBEN + OFFENE AUFGABEN MARKIEREN ----------------
// Beim gezielten Wiederholen ist fast alles schon eingetragen und grau. Damit niemand denkt, es gäbe nichts zu tun:
// OBEN steht, wie viele Aufgaben neu zu machen sind, die offenen sind gelb markiert, und ein Knopf springt zur ersten.
function zeigeWiederholungsHinweis(offeneElemente, anzahl) {
  const n = anzahl === undefined ? offeneElemente.length : anzahl;
  offeneElemente.forEach(el => el.classList.add('wdh-offen'));
  document.querySelectorAll('#view-test .locked-tag').forEach(tag => { const r = tag.closest('.item, .gegenteil-row'); if (r) r.classList.add('wdh-fertig'); });
  document.getElementById('repeatNotice').innerHTML = `<div class="repeat-badge repeat-hinweis-oben"><strong>Wiederholung:</strong> Du musst nur noch ${n} Aufgabe${n === 1 ? '' : 'n'} neu machen. ${n === 1 ? 'Sie ist' : 'Sie sind'} gelb markiert.<br><span style="font-weight:400;">Alle anderen Aufgaben sind schon fertig — sie sind grau und bleiben so.</span><br><button type="button" class="btn small" id="wdhSprung" style="margin-top:8px;">Zur ersten offenen Aufgabe</button></div>`;
  document.getElementById('wdhSprung').addEventListener('click', () => { if (offeneElemente[0]) offeneElemente[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); });
}
// Offene (nicht gesperrte) Aufgaben eines Vokabeltests — ohne Reste in ausgeblendeten Teilen
function offeneVokabelAufgaben() {
  return [...document.querySelectorAll('#teil1items .item, #teil2items .item, #teil3items .item, #teil4items .gegenteil-row')]
    .filter(el => !el.querySelector('.locked-tag') && !el.closest('.teil.hidden'));
}

// ---------------- STATUS EINES TESTS BEIM ÖFFNEN ----------------
// Liefert { value: '<Status-JSON>' } wie window.storage.get — aber ohne Backend-Anfrage, wenn der gerade geladene
// Fortschritt der Startseite die Antwort schon eindeutig kennt (jede Anfrage kostet 2–3 s):
//   · Test wurde noch nie abgegeben  -> es gibt nichts zu wiederholen
//   · Wiederholung ist freigegeben  -> steht vollständig im Cache (samt der zu wiederholenden Aufgaben)
// In allen anderen Fällen (abgegeben, aber noch "offen"/"weiter") wird frisch gefragt — die Lehrkraft könnte den
// Test inzwischen auf "Wiederholen nötig" gesetzt haben.
async function holeStatus(id, name) {
  const c = progressCache;
  if (c && c.loaded && c.name === name) {
    const si = (c.statusInfo || {})[id];
    if (!si && !(c.doneTests && c.doneTests.has(id))) return null;
    if (si && ablaufStatus(si) === 'wiederholung_frei') return { value: JSON.stringify(si) };
  }
  return window.storage.get(`status:${id}:${slug(name)}`, true);
}

// ---------------- ZUGANG: KLASSEN-CODE + NAMENSLISTE VOM BACKEND ----------------
// Die Namen der Klasse stehen nicht mehr im (öffentlich abrufbaren) Seiten-Code. Sie kommen vom Apps Script — und das
// antwortet nur, wenn der Klassen-Code stimmt. Der Code wird einmal pro Gerät eingegeben und dort gespeichert; die
// zuletzt geladene Namensliste ebenfalls, damit die Auswahl beim nächsten Öffnen sofort da ist.
function zeigeNamen(namen) {
  STUDENTS = ohneTestkonten(namen, true);
  fillStudentSelect(document.getElementById('startName'));
}
function setzeNamenPlatzhalter(text) {
  const o = document.querySelector('#startName option[value=""]'); if (o) o.textContent = text;
}
async function starteZugang() {
  let cache = null;
  try { cache = JSON.parse(localStorage.getItem('daz_namen') || 'null'); } catch (e) { /* kein Cache */ }
  if (Array.isArray(cache) && cache.length) zeigeNamen(cache); else setzeNamenPlatzhalter('Namen werden geladen …');
  try {
    const d = await anmelden(ZUGANGS_CODE);
    zeigeNamen(d.namen);
    setzeNamenPlatzhalter('— Bitte wählen —');
    try { localStorage.setItem('daz_namen', JSON.stringify(d.namen || [])); } catch (e) { /* egal */ }
    zugangFertig();
  } catch (e) {
    if (e && e.message === 'zugang_verweigert') beiZugangVerweigert();
    else {
      if (!(Array.isArray(cache) && cache.length)) setzeNamenPlatzhalter('Keine Verbindung — bitte Seite neu laden');
      // ohne Netz: mit gespeicherter Sitzung weiterarbeiten (lokale Entwürfe), sonst nichts anhalten
      if (ANMELDUNG) BACKEND_API = 3;
      zugangFertig();
    }
  }
}
// Wird auch von ascAnfrage() aufgerufen, sobald IRGENDEINE Anfrage mit "zugang_verweigert" zurückkommt
// (z. B. wenn die Lehrkraft den Klassen-Code geändert hat).
function beiZugangVerweigert() {
  if (document.getElementById('codeGate')) return;
  try { localStorage.removeItem('daz_namen'); } catch (e) { /* egal */ }
  zeigeNamen([]);
  const gate = document.createElement('div');
  gate.id = 'codeGate';
  gate.innerHTML = `<div class="code-gate-box">
      <p class="eyebrow" style="color:var(--ink-soft);">Werkstattarbeit DaZ</p>
      <h2>Klassen-Code</h2>
      <p>Bitte gib den Code deiner Klasse ein. Deine Lehrkraft sagt ihn dir.</p>
      <input type="text" id="codeInput" placeholder="Klassen-Code" autocomplete="off" autocapitalize="off" spellcheck="false">
      <button class="btn full" id="codeSubmit" style="margin-top:12px;">Weiter</button>
      <p id="codeError" class="code-gate-fehler"></p>
    </div>`;
  document.body.appendChild(gate);
  const input = document.getElementById('codeInput'), btn = document.getElementById('codeSubmit'), err = document.getElementById('codeError');
  async function pruefen() {
    const code = input.value.trim();
    if (!code) return;
    btn.disabled = true; btn.textContent = 'Prüfe …'; err.textContent = '';
    try {
      const d = await anmelden(code);
      ZUGANGS_CODE = code;
      try { localStorage.setItem('daz_code', code); localStorage.setItem('daz_namen', JSON.stringify(d.namen || [])); } catch (e) { /* egal */ }
      gate.remove();
      zeigeNamen(d.namen);
      setzeNamenPlatzhalter('— Bitte wählen —');
      zugangFertig();
    } catch (e) {
      err.textContent = (e && e.message === 'zugang_verweigert') ? 'Der Code stimmt nicht. Bitte noch einmal versuchen.' : 'Keine Verbindung. Bitte noch einmal versuchen.';
      btn.disabled = false; btn.textContent = 'Weiter';
    }
  }
  btn.addEventListener('click', pruefen);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') pruefen(); });
  input.focus();
}

// ---------------- ANMELDUNG MIT PIN JE KIND (ab BACKEND_API 3, Stand 29.10.2026) ----------------
// Name wählen -> das Apps Script prüft die PIN (Tabellenblatt "Schueler", Spalte B). Kinder ohne PIN kommen ohne Abfrage
// weiter. Die Sitzung bleibt auf dem Gerät (jedes Kind hat ein eigenes), bis es auf „Abmelden“ tippt; beim nächsten
// Öffnen ist der eigene Name schon gewählt. Erst mit gültiger Sitzung wird der Stand geladen (refreshProgress).
let zugangGeprueft = false, zugangWarten = [], nameDurchlassen = false;
function zugangFertig() { zugangGeprueft = true; zugangWarten.splice(0).forEach(f => f()); sitzungWiederherstellen(); }
function nameSelect() { return document.getElementById('startName'); }
function nameWeiter() { nameDurchlassen = true; nameSelect().dispatchEvent(new Event('change')); nameDurchlassen = false; zeigeAbmelden(); }
function nameZurueck() { const s = nameSelect(); s.value = ANMELDUNG && STUDENTS.indexOf(ANMELDUNG.name) >= 0 ? ANMELDUNG.name : ''; zeigeAbmelden(); }
// Läuft vor refreshProgress (Erfassungsphase am Dokument) und hält die Auswahl an, bis die Anmeldung stimmt
document.addEventListener('change', e => {
  if (nameDurchlassen || !e.target || e.target.id !== 'startName') return;
  const name = e.target.value.trim();
  if (zugangGeprueft && (BACKEND_API < 3 || !name || (ANMELDUNG && ANMELDUNG.name === name))) { zeigeAbmelden(); return; }
  e.stopImmediatePropagation();
  if (!zugangGeprueft) { zugangWarten.push(() => { if (nameSelect().value.trim() === name) nameSelect().dispatchEvent(new Event('change')); }); return; }
  anmeldeKind(name);
}, true);
async function anmeldeKind(name) {
  try {
    const d = await schuelerAnmelden(name, '');
    setzeSitzung({ name, token: d.token }); merkeSprache(d.sprache);
    nameWeiter();
  } catch (e) {
    const f = e && e.message;
    if (f === 'pin_noetig' || f === 'pin_gesperrt') zeigePinAbfrage(name, f === 'pin_gesperrt' ? PIN_TEXTE.pin_gesperrt : '');
    else if (f !== 'zugang_verweigert') { nameZurueck(); alert('Keine Verbindung. Bitte noch einmal versuchen.'); }
  }
}
const PIN_TEXTE = {
  pin_falsch: 'Die PIN stimmt nicht. Bitte noch einmal versuchen.',
  pin_gesperrt: 'Zu viele falsche Versuche. Warte 10 Minuten oder frag deine Lehrkraft.',
  name_unbekannt: 'Diesen Namen gibt es nicht mehr. Bitte lade die Seite neu.',
};
function zeigePinAbfrage(name, fehlerText) {
  if (document.getElementById('pinGate')) return;
  const gate = document.createElement('div');
  gate.id = 'pinGate';
  gate.innerHTML = `<div class="code-gate-box">
      <p class="eyebrow" style="color:var(--ink-soft);">Anmelden</p>
      <h2>${escapeHtml(name)}</h2>
      <p>Bitte gib deine PIN ein (4 Ziffern). Deine Lehrkraft gibt sie dir.</p>
      <input type="password" id="pinInput" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="PIN" autocomplete="off">
      <button class="btn full" id="pinSubmit" style="margin-top:12px;">Weiter</button>
      <button class="btn secondary full" id="pinAbbrechen" style="margin-top:8px;">Das bin ich nicht</button>
      <p id="pinError" class="code-gate-fehler">${escapeHtml(fehlerText || '')}</p>
    </div>`;
  document.body.appendChild(gate);
  const input = document.getElementById('pinInput'), btn = document.getElementById('pinSubmit'), err = document.getElementById('pinError');
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 4); });
  async function pruefen() {
    const pin = input.value.trim();
    if (!/^\d{4}$/.test(pin)) { err.textContent = 'Die PIN hat 4 Ziffern.'; return; }
    btn.disabled = true; btn.textContent = 'Prüfe …'; err.textContent = '';
    try {
      const d = await schuelerAnmelden(name, pin);
      setzeSitzung({ name, token: d.token }); merkeSprache(d.sprache);
      gate.remove();
      nameWeiter();
    } catch (e) {
      err.textContent = PIN_TEXTE[e && e.message] || 'Keine Verbindung. Bitte noch einmal versuchen.';
      input.value = ''; btn.disabled = false; btn.textContent = 'Weiter'; input.focus();
    }
  }
  btn.addEventListener('click', pruefen);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') pruefen(); });
  document.getElementById('pinAbbrechen').addEventListener('click', () => { gate.remove(); nameZurueck(); });
  input.focus();
}
// Das Apps Script kennt die Sitzung nicht mehr (z. B. neue PIN): abmelden und für den gewählten Namen neu fragen
function beiAnmeldungNoetig() {
  const name = ANMELDUNG ? ANMELDUNG.name : nameSelect().value.trim();
  setzeSitzung(null);
  zeigeAbmelden();
  if (name && STUDENTS.indexOf(name) >= 0) zeigePinAbfrage(name, 'Bitte melde dich neu an.');
}
// Beim Öffnen: eigener Name schon gewählt, wenn das Gerät eine Sitzung hat
function sitzungWiederherstellen() {
  if (BACKEND_API < 3) return;
  const s = nameSelect();
  if (ANMELDUNG && STUDENTS.indexOf(ANMELDUNG.name) >= 0) { if (s.value !== ANMELDUNG.name) { s.value = ANMELDUNG.name; nameWeiter(); } }
  else if (ANMELDUNG && STUDENTS.length) setzeSitzung(null);
  zeigeAbmelden();
}
function zeigeAbmelden() {
  let b = document.getElementById('abmeldenKnopf');
  const an = BACKEND_API >= 3 && !!ANMELDUNG && nameSelect().value.trim() === ANMELDUNG.name;
  if (!an) { if (b) b.remove(); return; }
  if (b) return;
  b = document.createElement('button');
  b.id = 'abmeldenKnopf'; b.type = 'button'; b.className = 'btn secondary small'; b.textContent = 'Abmelden';
  b.addEventListener('click', () => {
    setzeSitzung(null);
    const s = nameSelect(); s.value = '';
    nameDurchlassen = true; s.dispatchEvent(new Event('change')); nameDurchlassen = false;
    zeigeAbmelden();
    if (typeof showView === 'function') showView('view-start');
  });
  nameSelect().insertAdjacentElement('afterend', b);
}
starteZugang();

// ---------------- ABGABE EINER WIEDERHOLUNG ----------------
// true, solange gerade die freigegebene Wiederholung eines Tests bearbeitet wird (gesetzt von den Wiederholungs-Filtern).
var wiederholungsRunde = false;
// Status nach einer Abgabe: "offen" (wird geprüft); bei einer Wiederholung mit Merker, damit die Lehrkraft
// "Endgültig erledigt" oder "Nochmal Korrektur auf Zettel" angeboten bekommt.
function neuerStatusNachAbgabe() { return wiederholungsRunde ? { status: 'offen', wiederholung: true } : { status: 'offen' }; }

// ---------------- BILDER DER SCHRITT-TESTS NACHLADEN ----------------
// data/icons-schritte-<lernfeld>.js wird erst geladen, wenn ein Test dieses Lernfelds geöffnet (oder sein Ergebnis
// angesehen) wird — so bleibt der Seitenstart schnell. SCHRITT_BILD_GRUPPEN kommt aus data/icons-schritte-gruppen.js.
const schrittBilderGeladen = {};
function schrittBildGruppe(id) {
  const m = /^(b1|a1|a2)_lf(\d)/.exec(id) || null;   // a2_lf5_blatt1 … (Heft-Arbeitsblätter A2, 03.11.); A2-Tests heißen lf5_schritt1
  if (m) return m[1] + '_lf' + m[2];
  const a2 = /^lf(\d)/.exec(id);
  return a2 ? 'a2_lf' + a2[1] : null;
}
function ladeSkript(pfad) {
  return new Promise(res => {
    const s = document.createElement('script');
    s.src = pfad + '?v=' + (typeof APP_V !== 'undefined' ? APP_V : '');
    s.onload = res; s.onerror = res;   // ohne Bilder geht es trotzdem weiter
    document.head.appendChild(s);
  });
}
function ladeSchrittBilder(id) {
  const g = schrittBildGruppe(id);
  if (!g || typeof SCHRITT_BILD_GRUPPEN === 'undefined' || SCHRITT_BILD_GRUPPEN.indexOf(g) < 0) return basisBilder(id);
  if (!schrittBilderGeladen[g]) schrittBilderGeladen[g] = ladeSkript('data/icons-schritte-' + g + '.js');
  return Promise.all([basisBilder(id), schrittBilderGeladen[g]]);
}

// Bilder je Lernfeld (31.10.2026, Lukas: Schul-WLAN schwach): Statt ALLER Bilder (~3 MB) lädt ein Test, ein Spiel oder ein
// Ergebnis nur die Bilddatei seines Lernfelds (data/icons-gruppe-<stufe>.js, erzeugt von gen_bildgruppen.js; BILD_GRUPPEN
// aus data/icons-gruppen.js). Die „Jetzt dran“-Karte lädt die Bilder der nächsten Aufgabe schon im Hintergrund vor.
// Nur für IDs außerhalb des Lernpfads gilt der alte Weg (alle Bilder).
const BASIS_BILDER = ['data/icons-a1.js', 'data/icons-a2.js', 'data/icons-lesespur.js'];
let basisBilderVersprechen = null, basisBilderFertig = false;
const gruppenBilderGeladen = {};
function basisBilder(id) {
  const st = id && typeof BILD_GRUPPEN !== 'undefined' ? (grammatikStufe(id) ? { id: grammatikStufe(id) } : CURRICULUM.find(s => s.items.indexOf(id) >= 0)) : null;   // Grammatik-Bausteine: Bilder des Grammatik-Trainings
  if (st && Object.prototype.hasOwnProperty.call(BILD_GRUPPEN, st.id)) {
    if (!BILD_GRUPPEN[st.id]) return Promise.resolve();   // dieses Lernfeld hat keine Bilder
    return gruppenBilderGeladen[st.id] || (gruppenBilderGeladen[st.id] = ladeSkript('data/icons-gruppe-' + st.id + '.js'));
  }
  if (!basisBilderVersprechen) basisBilderVersprechen = Promise.all(BASIS_BILDER.map(ladeSkript)).then(() => { basisBilderFertig = true; });
  return basisBilderVersprechen;
}
function basisBilderDa() { return basisBilderFertig; }

// ---------------- ZWISCHENSPEICHERN AUF DEM GERÄT (Auftrag 11.10.2026, H.5) ----------------
// Jede Antwort wird sofort im Browser gesichert (localStorage), zusätzlich wie bisher höchstens alle 20 s ans Apps Script.
// Bricht das Internet ab und wird die Seite neu geladen, ist nichts verloren: Beim Öffnen gilt der NEUERE Stand
// (Server oder Gerät). Nach erfolgreicher Abgabe wird die Sicherung auf dem Gerät gelöscht; Reste verfallen nach 30 Tagen.
const LOKAL_PREFIX = 'daz_entwurf:';
function lokalSichern(key, payload) {
  if (!key || !payload) return;
  try { localStorage.setItem(LOKAL_PREFIX + key, JSON.stringify(payload)); } catch (e) { /* Speicher voll/gesperrt: Server-Autosave bleibt */ }
}
function lokalLesen(key) {
  let o = null;
  try { o = JSON.parse(localStorage.getItem(LOKAL_PREFIX + key) || 'null'); } catch (e) { return null; }
  if (!o) return null;
  if (o.gespeichertAm && Date.now() - Date.parse(o.gespeichertAm) > 30 * 864e5) { lokalLoeschen(key); return null; }
  return o;
}
function lokalLoeschen(key) { try { localStorage.removeItem(LOKAL_PREFIX + key); } catch (e) { /* egal */ } }
function neuererEntwurf(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return (Date.parse(b.gespeichertAm) || 0) > (Date.parse(a.gespeichertAm) || 0) ? b : a;
}

// Tests: bei jeder ausgewerteten Antwort (über autosaveTestProgressDebounced) und beim Tippen (kurz entprellt)
function testEntwurfLokalSichern() {
  if (!currentTestId || !currentStudentName) return;
  const p = baueTestEntwurf();
  if (p) lokalSichern(progressKeyFor(currentTestId, currentStudentName), p);
}
let testTippTimer = null;
document.getElementById('view-test').addEventListener('input', () => {
  if (!autosaveNutzerAktiv) return;
  clearTimeout(testTippTimer);
  testTippTimer = setTimeout(testEntwurfLokalSichern, 400);
}, true);

// Grammatik-Blöcke: bisher nur per Knopf „Speichern & später fortsetzen“ — jetzt wie Tests: sofort lokal, alle 20 s ans Apps Script
function baueGrammatikEntwurf() {
  const felder = {};
  document.querySelectorAll('#actBody .gb-input').forEach(input => {
    if (input.value.trim()) felder[input.getAttribute('data-key')] = input.value;
  });
  return { kind: 'grammatik', felder, gespeichertAm: new Date().toISOString() };
}
let gbAutosave = { aktiv: false, id: '', name: '', timer: null, zuletzt: 0, laufend: Promise.resolve() };
function gbEntwurfKey() { return `testprogress:${gbAutosave.id}:${slug(gbAutosave.name)}`; }
function gbNochOffen() { return !grammatikAnsehen && gbAutosave.aktiv && currentActivityId === gbAutosave.id && !!document.querySelector('#actBody .gb-input'); }
function grammatikAutosaveStarten() {
  clearTimeout(gbAutosave.timer);
  gbAutosave = { aktiv: true, id: currentActivityId, name: currentActivityName, timer: null, zuletzt: 0, laufend: gbAutosave.laufend };
}
function grammatikAutosaveJetzt() {
  clearTimeout(gbAutosave.timer); gbAutosave.timer = null;
  if (!gbNochOffen()) return gbAutosave.laufend;   // Block schon verlassen: der Stand liegt lokal, nichts Falsches schreiben
  gbAutosave.zuletzt = Date.now();
  const payload = baueGrammatikEntwurf();
  lokalSichern(gbEntwurfKey(), payload);
  gbAutosave.laufend = window.storage.set(gbEntwurfKey(), JSON.stringify(payload), true).catch(() => {});
  return gbAutosave.laufend;
}
async function grammatikAutosaveBeenden() {
  clearTimeout(gbAutosave.timer); gbAutosave.timer = null; gbAutosave.aktiv = false;
  await gbAutosave.laufend.catch(() => {});
}
document.getElementById('actBody').addEventListener('input', ev => {
  if (!ev.target.classList || !ev.target.classList.contains('gb-input') || !gbNochOffen()) return;
  lokalSichern(gbEntwurfKey(), baueGrammatikEntwurf());
  if (gbAutosave.timer) return;
  gbAutosave.timer = setTimeout(grammatikAutosaveJetzt, Math.max(1200, AUTOSAVE_ABSTAND_MS - (Date.now() - gbAutosave.zuletzt)));
});
// Beim Verlassen (Zurück, Tab/App wechseln) den ausstehenden Stand sofort schicken — VOR dem Seitenwechsel (Capture)
document.getElementById('actBack').addEventListener('click', () => { if (gbAutosave.timer) grammatikAutosaveJetzt(); }, true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && gbAutosave.timer) grammatikAutosaveJetzt(); });

// ---------------- STARTSEITE: STAND EINES KINDES IN EINER ANFRAGE (Auftrag 11.10.2026, H.3) ----------------
// Liefert dasselbe wie vorher Promise.allSettled([list('submission:'), listBySuffix(':<slug>')]).
async function ladeSchuelerStand(sl) {
  if (BACKEND_API >= 2) {
    try {
      const d = await window.storage.schuelerStand(sl);
      return [{ status: 'fulfilled', value: { keys: d.abgaben } }, { status: 'fulfilled', value: { items: d.items } }];
    } catch (e) { /* alter Weg mit zwei Anfragen */ }
  }
  return Promise.allSettled([window.storage.list('submission:', true), window.storage.listBySuffix(`:${sl}`, true)]);
}


// ---------------- GRAMMATIK-WIEDERHOLUNG B1 (Paket 3, 28.10.2026) ----------------
// Stufen, deren Schritte in beliebiger Reihenfolge bearbeitet werden dürfen (alle gleichzeitig offen)
var FREIE_REIHENFOLGE = ['b1_wdh', 'b1_modelltest'];   // Modelltest: keine Sperre (Paket 4)

// Wortkarten: antippen = in den Satz legen, im Satz antippen = zurücklegen. Das versteckte Feld hält den Satz (Speichern, Abgabe).
function wortkartenHtml(key, woerter) {
  const karten = woerter.map((w, i) => `<button type="button" class="wo-karte" data-i="${i}">${escapeHtml(w)}</button>`).join('');
  return `<div class="wo-feld"><div class="wo-satz" aria-label="Dein Satz"><span class="wo-leer">Tippe die Wörter in der richtigen Reihenfolge an.</span></div>
    <div class="wo-karten">${karten}</div><input type="hidden" class="gb-input" data-key="${key}"></div>`;
}
function wortkartenWert(feld) {
  return [...feld.querySelectorAll('.wo-satz .wo-karte')].map(k => k.textContent).join(' ').replace(/\s+([,.?!])/g, '$1');
}
function wortkartenAktualisieren(feld) {
  const leer = feld.querySelector('.wo-leer');
  if (leer) leer.style.display = feld.querySelector('.wo-satz .wo-karte') ? 'none' : '';
  const inp = feld.querySelector('input.gb-input');
  inp.value = wortkartenWert(feld);
  inp.dispatchEvent(new Event('input', { bubbles: true }));
}
// Gespeicherten Satz (Entwurf) wieder in Karten legen
function wortkartenAusWert(inp) {
  const feld = inp.closest('.wo-feld'); if (!feld) return;
  const satz = feld.querySelector('.wo-satz'), ablage = feld.querySelector('.wo-karten');
  [...satz.querySelectorAll('.wo-karte')].forEach(k => ablage.appendChild(k));
  String(inp.value || '').replace(/([,.?!])/g, ' $1').split(/\s+/).filter(Boolean).forEach(w => {
    const k = [...ablage.querySelectorAll('.wo-karte')].find(x => x.textContent === w); if (k) satz.appendChild(k);
  });
  const leer = feld.querySelector('.wo-leer'); if (leer) leer.style.display = satz.querySelector('.wo-karte') ? 'none' : '';
}
document.getElementById('actBody').addEventListener('click', ev => {
  const k = ev.target.closest('.wo-karte'); if (!k) return;
  const feld = k.closest('.wo-feld');
  (k.parentElement.classList.contains('wo-satz') ? feld.querySelector('.wo-karten') : feld.querySelector('.wo-satz')).appendChild(k);
  wortkartenAktualisieren(feld);
});

// Gesamtauswertung „Das musst du wiederholen“ (Abschnitt 6 des Bauplans). Keine Note, nur Vorschlag; Lukas entscheidet.
async function zeigeWdhAuswertung(a) {
  const body = document.getElementById('actBody');
  const name = currentActivityName, sl = slug(name);
  body.innerHTML = '<p class="hint">Deine Ergebnisse werden geladen …</p>';
  let subKeys = [], werte = {};
  try {
    const res = await window.storage.list('submission:b1wdh_', true);
    subKeys = ((res && res.keys) || []).filter(k => k.split(':')[2] === sl && WDH_B1_BLOECKE.indexOf(k.split(':')[1]) >= 0);
    const si = progressCache.statusInfo || {};
    const reviewKeys = WDH_B1_BLOECKE.map(t => si[t] && si[t].reviewKey).filter(Boolean);
    werte = await holeViele(subKeys.concat(reviewKeys, ['wdhthemen:' + sl]));
  } catch (e) { body.innerHTML = '<p>Die Ergebnisse konnten gerade nicht geladen werden. Bitte später noch einmal versuchen.</p>'; return; }
  if (currentActivityId !== 'b1wdh_auswertung') return;
  let vorgaben = {}; try { vorgaben = JSON.parse(werte['wdhthemen:' + sl] || '{}') || {}; } catch (e) { /* keine */ }
  const paare = wdhPaareAus(werte, subKeys, progressCache.statusInfo || {});
  const stat = wdhStatistik(paare, vorgaben);
  const fertig = paare.length;
  let h = '<h2 class="wdh-kopf">Dein Ergebnis in der Grammatik-Wiederholung B1</h2>';
  if (fertig < WDH_B1_BLOECKE.length) h += `<p class="wdh-hinweis">Du hast erst ${fertig} von ${WDH_B1_BLOECKE.length} Blöcken gemacht. Die Auswertung ist noch nicht vollständig.</p>`;
  h += '<div class="wdh-liste">';
  WDH_B1_THEMEN.forEach(t => {
    const s = stat[t.kz];
    const zahl = s.bearbeitet ? `${s.richtig} von ${s.bearbeitet} richtig${s.offen ? ` (${s.offen} noch nicht bewertet)` : ''}` : 'noch nicht bearbeitet';
    h += `<div class="wdh-zeile"><span class="wdh-ampel wdh-${s.farbe}" title="${WDH_FARBTEXT[s.farbe]}"></span><span class="wdh-name">${escapeHtml(t.name)}</span><span class="wdh-zahl">${zahl}</span></div>`;
  });
  h += '</div>';
  const wdh = WDH_B1_THEMEN.map(t => stat[t.kz]).filter(s => s.wiederholen && s.bearbeitet)
    .sort((x, y) => (x.farbe === 'rot' ? 0 : 1) - (y.farbe === 'rot' ? 0 : 1));
  h += '<h3 class="wdh-kopf2">Das musst du wiederholen</h3>';
  if (!wdh.length && fertig) h += '<p class="wdh-gut">Du kannst alle Themen. Gut gemacht!</p>';
  else if (!wdh.length) h += '<p>Mach zuerst einen Block. Dann siehst du hier, was du wiederholen solltest.</p>';
  wdh.forEach(s => {
    h += `<div class="wdh-thema wdh-rand-${s.farbe === 'rot' ? 'rot' : 'gelb'}"><div class="wdh-thema-kopf"><span class="wdh-ampel wdh-${s.farbe}"></span><strong>${escapeHtml(s.thema.name)}</strong> <span class="wdh-seite">Buch S. ${escapeHtml(s.thema.seite)}</span></div>
      <p class="wdh-merk">${escapeHtml(s.thema.merksatz)}</p>`;
    s.fehler.slice(0, 3).forEach(f => {
      h += `<div class="wdh-fehler"><div>${escapeHtml(f.frage || '')}</div><div>Deine Antwort: <span class="wdh-falsch">${escapeHtml(f.antwort || '(keine Antwort)')}</span></div><div>Richtig: <span class="wdh-richtig">${escapeHtml(f.loesung || '')}</span></div></div>`;
    });
    h += '</div>';
  });
  h += '<p class="wdh-hinweis">Das ist ein Vorschlag. Deine Lehrkraft entscheidet, was du wiederholst.</p>';
  body.innerHTML = h;
  if (fertig >= WDH_B1_BLOECKE.length && !(progressCache.doneActs && progressCache.doneActs.has('b1wdh_auswertung'))) markActivityDone('b1wdh_auswertung');
}

// ---------------- MODELLTEST FIT B1 (Paket 4, 28.10.2026) ----------------
// Abschnitt "einmalig": jede Auswahl darf nur einmal vorkommen (Lesen Teil 3: jede Anzeige nur einmal; „0“ darf öfter).
// Nicht verbieten, nur beim Abschicken warnen.
function doppelteAuswahlOk(t) {
  if (!t || !Array.isArray(t.abschnitte)) return true;
  const doppelt = [];
  t.abschnitte.forEach((ab, ai) => {
    if (!ab.einmalig) return;
    const n = {};
    (ab.items || []).forEach((it, ii) => { const el = document.querySelector(`#abschlussBody [data-key="g${ai}-${ii}"]`); const v = el && el.value; if (v && v !== '0') n[v] = (n[v] || 0) + 1; });
    Object.entries(n).forEach(([v, k]) => { if (k > 1) doppelt.push(v); });
  });
  if (!doppelt.length) return true;
  if (t.dsd) return confirm(doppelt.map(v => `Du hast „${v}“ mehr als einmal gewählt.`).join('\n') + '\n\nJede Antwort passt nur einmal. Trotzdem auswerten?');
  return confirm(doppelt.map(v => `Anzeige ${v} kommt ${'zweimal'} vor.`).join('\n') + '\n\nJede Anzeige passt nur einmal. Trotzdem abschicken?');
}
// Wortzähler unter den Schreibfeldern (nur Anzeige, kein Zwang)
function wortzaehlerAktualisieren(ta) {
  if (!ta.matches || !ta.matches('#abschlussBody textarea.gen-lang')) return;
  let z = ta.nextElementSibling;
  if (!z || !z.classList.contains('wortzaehler')) { z = document.createElement('div'); z.className = 'wortzaehler'; ta.insertAdjacentElement('afterend', z); }
  const n = (ta.value.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  z.textContent = n + (n === 1 ? ' Wort' : ' Wörter') + (ta.dataset.ziel ? ` (circa ${ta.dataset.ziel})` : '');
}
['input', 'blur'].forEach(ev => document.addEventListener(ev, e => { if (e.target && e.target.tagName === 'TEXTAREA') wortzaehlerAktualisieren(e.target); }, true));



// ---------------- DOPPELTE EINGABE (Lukas 12.11.2026) ----------------
// Vor dem Feld steht ein Satzanfang (z. B. „Ich“ oder „Trotzdem kaufe ich manchmal im“). Schreibt das Kind ihn noch einmal
// ins Feld, darf das kein Fehler sein: dann den Text des Kindes nehmen, sonst Vorgabe + Text. Groß/klein der Vorgabe zählt
// dabei nicht (das Kind schreibt am Feldanfang oft groß), wohl aber im Rest.
function mitVorgabe(vorgabe, rest) {
  const v = String(vorgabe || '').replace(/\s*\([^)]*\)/g, '').trim(), r = String(rest || '').trim();   // „Sie (Plural)“ -> „Sie“
  if (!v) return r;
  const glatt = s => s.replace(/[„“"'.,!?…]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const gv = glatt(v), gr = glatt(r);
  if (gr === gv || gr.indexOf(gv + ' ') === 0) {
    const worte = v.split(/\s+/).length;   // die Vorgabe-Wörter des Kindes durch die Vorgabe ersetzen (Schreibweise der Vorgabe)
    return v + ' ' + r.split(/\s+/).slice(worte).join(' ');
  }
  return v + ' ' + r;
}

// Einstufungstest (13.11.2026): Lückensatz wie „Er ___ (kommen) aus Polen.“ — schreibt das Kind den ganzen Satz
// („Er kommt aus Polen.“) oder das ganze Wort bei „grün___“ („grüner“), zählt nur die Lücke. Groß/klein der Vorgabe zählt nicht,
// die Lücke selbst wird streng geprüft.
function einstufungKern(prompt, antwort) {
  const a = String(antwort || '').trim();
  const satz = String(prompt || '').split(/(?<=[.?!])\s+/).find(x => x.indexOf('___') >= 0);
  if (!satz || !a) return a;
  const teile = satz.split('___'), vorRoh = teile[0], nachRoh = teile[1] || '';
  const ohne = x => x.replace(/\([^)]*\)\s*:?/g, ' ').replace(/→/g, ' ');
  const worte = x => x.trim().split(/\s+/).filter(Boolean);
  const gl = w => String(w).replace(/[„“"'.,!?…]/g, '').toLowerCase();
  const vw = worte(ohne(vorRoh)), nw = worte(ohne(nachRoh)).filter(w => gl(w));
  const stamm = vw.length && /\S$/.test(vorRoh) ? vw.pop() : '';   // Wortteil direkt vor der Lücke („grün___“)
  let rw = worte(a.replace(/[.?!]+\s*$/, ''));
  if (vw.length && rw.length > vw.length && vw.every((w, i) => gl(w) === gl(rw[i]))) rw = rw.slice(vw.length);
  if (stamm && rw.length && rw[0].toLowerCase().indexOf(stamm.toLowerCase()) === 0 && rw[0].length > stamm.length) rw[0] = rw[0].slice(stamm.length);
  if (nw.length && rw.length > nw.length && nw.every((w, i) => gl(w) === gl(rw[rw.length - nw.length + i]))) rw = rw.slice(0, rw.length - nw.length);
  return rw.join(' ') || a;
}

// ---------------- BILDQUELLE ARASAAC (Lizenz CC BY-NC-SA, bilder_quellen.md, Lukas 12.11.2026) ----------------
// Zeigt ein Test oder Spiel ein ARASAAC-Bild, steht unten der Pflicht-Hinweis. Neue ARASAAC-Bilder hier eintragen.
const ARASAAC_BILDER = ['A15_Ort_die_Schule', 'A15_Ort_die_Turnhalle', 'A15_Ort_der_Pausenhof', 'A15_Ort_der_Sportplatz', 'A15_Ort_das_Fenster',
  'A15_Ort_die_Buecherei', 'A15_Ort_die_Aula', 'A15_Ort_die_Mensa'];
const ARASAAC_HINWEIS = 'Bilder: Piktogramm-Urheber Sergio Palao. Herkunft: ARASAAC (http://www.arasaac.org). Lizenz: CC (BY-NC-SA). Eigentümer: Regierung von Aragon (Spanien).';
function setzeBildQuelle(viewId, id) {
  const w = document.querySelector('#' + viewId + ' .wrap');
  if (!w) return;
  let p = w.querySelector('.bild-quelle');
  if (!p) { p = document.createElement('details'); p.className = 'bild-quelle'; w.appendChild(p); }   // aufklappbar (Merkliste 14.11.2026, Punkt 3)
  const daten = JSON.stringify((typeof TESTS !== 'undefined' && TESTS[id]) || (typeof ACTIVITIES !== 'undefined' && ACTIVITIES[id]) || {});
  const mit = ARASAAC_BILDER.concat(window.ARASAAC_NAMEN || []).some(n => daten.indexOf('"' + n + '"') >= 0);   // A2 seit 13.11.2026
  p.innerHTML = mit ? '<summary>Bildquelle</summary>' + escapeHtml(ARASAAC_HINWEIS) : '';
  p.classList.toggle('hidden', !mit);
}

// ---------------- PRÜFKONTO (Lukas 01.11.2026) ----------------
// „TEst“ ist Lukas' Überprüfungskonto: alles freigeschaltet (refreshProgress), jeder Schritt in der Lernpfad-Karte und
// in der Liste antippbar, Liste aufgeklappt, keine roten „noch offen“-Markierungen. Für die Kinder ändert sich nichts.
const PRUEFKONTEN = ['TEst'];
function istPruefkonto(name) { return !window.PRUEFKONTO_AUS && PRUEFKONTEN.indexOf(String(name || '').trim()) >= 0; }   // PRUEFKONTO_AUS: nur die Test-Umgebung (TEst als normales Kind)
document.getElementById('progressOverview').addEventListener('click', e => {
  const it = e.target.closest('.overview-item[data-id]');
  if (!it || !istPruefkonto(document.getElementById('startName').value)) return;
  const id = it.getAttribute('data-id'), kind = curriculumItemInfo(id).kind;
  jetztOeffnen({ id, kind });
});

// ---------------- „JETZT DRAN“: NUR DIE NÄCHSTE AUFGABE (Lukas 31.10.2026) ----------------
// Für alle Schüler und alle Inhalte: Oben bleibt die Lernpfad-Karte (wo stehe ich?), darunter steht genau eine Karte
// mit dem, was jetzt zu tun ist. Die bisherige Liste aller Lerninhalte ist nur noch über „Alle Lerninhalte ansehen“ da.
// Reihenfolge: Heft überarbeiten > Wiederholung > nächster offener Schritt > Heft zeigen > nichts zu tun.
function jetztDranBereich() {
  let el = document.getElementById('jetztDran');
  if (el) return el;
  el = document.createElement('div'); el.id = 'jetztDran';
  const liste = document.getElementById('itemBrowserList');
  const label = liste.parentNode.querySelector('.section-label');
  const alles = document.createElement('div'); alles.id = 'allesBereich';
  let offen = false; try { offen = sessionStorage.getItem('daz_alles') === '1'; } catch (e) { /* egal */ }   // gilt nur in diesem Tab
  if (!offen) alles.className = 'hidden';
  const karte = document.getElementById('progressOverview');
  karte.parentNode.insertBefore(el, karte);                 // ganz oben, direkt unter dem Namen: sofort sichtbar
  liste.parentNode.insertBefore(alles, label || liste);
  const sub = document.querySelector('#view-start header .sub');
  if (sub) sub.textContent = 'Wähle deinen Namen. Dann siehst du, was jetzt dran ist.';
  [label, document.getElementById('itemBrowserFilters'), liste].forEach(n => { if (n) alles.appendChild(n); });
  return el;
}
function jetztAufgaben() {
  const pc = progressCache, liste = [];
  CURRICULUM.forEach((lf, li) => lf.items.forEach((id, i) => {
    if (!pc.unlocked.has(id)) return;
    const kind = curriculumItemInfo(id).kind;
    liste.push({ id, lf, li, nr: i + 1, kind, st: getDisplayStatus(id, kind) });
  }));
  const aktiv = findAktivesLernfeldIndex();
  // Nächster Schritt in Lernpfad-Reihenfolge. Ein Arbeitsblatt ohne „Heft ok“ ist ein Riegel — auch wenn die Lehrkraft das
  // Lernfeld von Hand freigeschaltet hat (Quereinstieg): dahinter wird nichts als „Jetzt dran“ vorgeschlagen.
  let naechste = null;
  for (const x of liste) {
    if (x.li < aktiv) continue;
    if (x.kind === 'blatt' && x.st !== 'erledigt') { if (x.st === 'unerledigt') naechste = x; break; }
    if (x.st === 'unerledigt') { naechste = x; break; }
  }
  return {
    nochmal: liste.filter(x => x.kind === 'blatt' && x.st === 'zettel'),
    wdh: liste.filter(x => x.st === 'wiederholen'),
    naechste,
    heft: liste.filter(x => x.kind === 'blatt' && x.st === 'wirdgeprueft'),
    zettel: liste.filter(x => x.kind !== 'blatt' && x.st === 'zettel'),
  };
}
function jetztOeffnen(x) {
  const name = document.getElementById('startName').value.trim();
  if (x.kind === 'activity' || x.kind === 'grammatik' || x.kind === 'blatt') openActivity(x.id); else startTest(x.id, name);
}
// kopf = Zustand („Zeig dein Heft“ …): steht als fetter erster Satz im Text, nicht als Etikett über der Überschrift
function jetztKarteHtml(x, kopf, text, knopf) {
  const info = curriculumItemInfo(x.id);
  const zustand = kopf && kopf !== 'Jetzt dran' ? `<strong class="jetzt-zustand">${escapeHtml(kopf)}.</strong> ` : '';
  return `<section class="jetzt-karte" aria-label="Jetzt dran">
    <h2 class="jetzt-titel">${escapeHtml(anzeigeTitel(x.id, info.title))}</h2>
    <div class="jetzt-wo">${escapeHtml(x.lf.name)} · ${x.nr} von ${x.lf.items.length} · ${escapeHtml(typBezeichnung(info.kind, x.id))}</div>
    ${text || zustand ? `<p class="jetzt-text">${zustand}${text}</p>` : ''}
    ${knopf ? `<button type="button" class="btn jetzt-los">${escapeHtml(knopf)}</button>` : ''}
  </section>`;
}
function renderJetztDran() {
  const el = jetztDranBereich();
  const name = document.getElementById('startName').value.trim();
  if (!name) { el.innerHTML = ''; return; }
  if (!progressCache.loaded) { el.innerHTML = '<p class="overview-empty">Lade …</p>'; return; }
  const pruef = istPruefkonto(name);
  document.body.classList.toggle('pruefkonto', pruef);
  if (pruef) {   // Prüfkonto: kein „Jetzt dran“, sondern alles offen
    el.innerHTML = '<section class="jetzt-karte" aria-label="Prüfkonto"><h2 class="jetzt-titel">Prüfkonto: alles ist offen</h2>'
      + '<p class="jetzt-text">Tippe in der Lernpfad-Karte auf einen Schritt oder wähle unten Niveau und Lernfeld. Die Kinder sehen stattdessen nur ihre nächste Aufgabe.</p></section>';
    const alles = document.getElementById('allesBereich'); if (alles) alles.classList.remove('hidden');
    return;
  }
  const A = jetztAufgaben();
  let haupt = null, html = '';
  if (A.nochmal.length) {
    haupt = A.nochmal[0];
    const k = ((progressCache.statusInfo || {})[haupt.id] || {}).comment;
    html = jetztKarteHtml(haupt, 'Überarbeite dein Heft', (k ? `Deine Lehrkraft sagt: „${escapeHtml(k)}“<br>` : '') + 'Verbessere es im Heft und tippe dann wieder auf „Fertig“.', 'Arbeitsblatt öffnen');
  } else if (A.wdh.length) {
    haupt = A.wdh[0];
    html = jetztKarteHtml(haupt, 'Wiederholung', 'Mache nur die falschen Aufgaben noch einmal.', 'Wiederholen');
  } else if (A.naechste) {
    haupt = A.naechste;
    const p = progressCache.pausierteTests && progressCache.pausierteTests.has(haupt.id);
    const sub = haupt.kind === 'blatt' ? 'Lies und schreibe in dein Heft. Am Ende zeigst du dein Heft deiner Lehrkraft.'
      : escapeHtml(((ACTIVITIES[haupt.id] || TESTS[haupt.id] || {}).sub) || '');
    html = jetztKarteHtml(haupt, 'Jetzt dran', sub, haupt.kind === 'activity' ? 'Spielen' : haupt.kind === 'blatt' ? 'Arbeitsblatt öffnen' : p ? 'Fortsetzen' : 'Starten');
  } else if (A.heft.length) {
    haupt = A.heft[0];
    html = jetztKarteHtml(haupt, 'Zeig dein Heft', 'Geh mit deinem Heft und deinem Vokabelheft zu deiner Lehrkraft. Danach geht es weiter.', 'Arbeitsblatt noch einmal ansehen');
  } else {
    html = '<section class="jetzt-karte jetzt-leer" aria-label="Jetzt dran"><h2 class="jetzt-titel">Gerade nichts zu tun</h2><p class="jetzt-text">Deine Lehrkraft schaut sich deine Arbeit an. Danach geht es weiter.</p></section>';
  }
  // Was sonst noch offen ist, aber nicht die Hauptaufgabe: kurze Erinnerungen
  const extra = [];
  const ansehenKnopf = id => ` <button type="button" class="btn small secondary jetzt-ansehen" data-id="${id}">Nochmal ansehen</button>`;   // 11.11.2026
  A.heft.filter(x => x !== haupt).forEach(x => extra.push(`Zeig deiner Lehrkraft dein Heft: ${escapeHtml(anzeigeTitel(x.id, curriculumItemInfo(x.id).title))}${ansehenKnopf(x.id)}`));
  Object.keys(progressCache.statusInfo || {}).forEach(id => {   // Grammatik-Hybrid: abgegebener Block mit Heft-Aufgaben
    const st = progressCache.statusInfo[id];
    const stufe = (/^(a1|a2|b1)_grammatik/.exec(id) || [])[1];   // „Grammatik-Block 3“ gibt es in A1, A2 und B1 — Stufe dazuschreiben
    if (st && st.heft && !st.heftGesehen && !istArbeitsblatt(id) && ablaufStatus(st) === 'offen' && ACTIVITIES[id]) extra.push(`Zeig deiner Lehrkraft dein Heft: ${stufe ? stufe.toUpperCase() + ' ' : ''}${escapeHtml(anzeigeTitel(id, ACTIVITIES[id].title))}${ansehenKnopf(id)}`);
  });
  A.zettel.forEach(x => extra.push(`Korrigiere in deinem Heft: ${escapeHtml(anzeigeTitel(x.id, curriculumItemInfo(x.id).title))} <button type="button" class="btn small secondary jetzt-ergebnis" data-id="${x.id}">Ergebnis ansehen</button>${ansehenKnopf(x.id)}`));
  if (extra.length) html += `<div class="jetzt-extra"><div class="jetzt-extra-kopf">Außerdem noch offen</div>${extra.map(t => `<div class="jetzt-extra-zeile">${t}</div>`).join('')}</div>`;
  const wartend = postausgang().length;
  if (wartend) html = `<div class="jetzt-post">${WO_SYMBOL.post}<span>${wartend === 1 ? 'Eine Abgabe wartet' : wartend + ' Abgaben warten'} auf Internet und ${wartend === 1 ? 'wird' : 'werden'} automatisch gesendet.</span></div>` + html;
  const alles = document.getElementById('allesBereich');
  html += `<button type="button" class="jetzt-alles" id="jetztAlles">${alles && !alles.classList.contains('hidden') ? 'Liste wieder ausblenden' : 'Alle Lerninhalte ansehen'}</button>`;
  el.innerHTML = html;
  const los = el.querySelector('.jetzt-los'); if (los && haupt) los.addEventListener('click', () => jetztOeffnen(haupt));
  if (haupt) setTimeout(() => {   // nächste Aufgabe schon vorladen, solange das Kind die Karte liest (Schul-WLAN langsam)
    ladeSchrittBilder(haupt.id);
    if (haupt.kind === 'blatt') { ladeBlatt(haupt.id).catch(() => {}); ladeBlattBilder(haupt.id); }
  }, 400);
  el.querySelectorAll('.jetzt-ergebnis').forEach(b => b.addEventListener('click', () => zeigeErgebnis(b.getAttribute('data-id'), name)));
  el.querySelectorAll('.jetzt-ansehen').forEach(b => b.addEventListener('click', () => nochmalAnsehen(b.getAttribute('data-id'), name, b)));
  document.getElementById('jetztAlles').addEventListener('click', () => {
    const zu = alles.classList.toggle('hidden');
    try { sessionStorage.setItem('daz_alles', zu ? '0' : '1'); } catch (e) { /* egal */ }
    renderJetztDran();
  });
}

// ---------------- ARBEITSBLATT IM HEFT ----------------
// Inhalt: blatt:<id> vom Apps Script (nur mit Klassen-Code). Wird auf dem Gerät zwischengespeichert, damit ein Blatt
// auch bei wackligem Internet sofort wieder da ist. Seite für Seite; am Ende „Fertig“ -> Lehrkraft prüft das Heft.
const blattCache = {}, blattBilder = {};
function ladeBlattBilder(id) { return blattBilder[id] || (blattBilder[id] = ladeSkript('data/icons-blatt-' + id + '.js')); }   // 09.11.: je Blatt eine Datei
const blattLaeuft = {};   // gerade laufende Ladung (Vorladen + Antippen = nur eine Anfrage)
function ladeBlatt(id) {
  if (blattCache[id]) return Promise.resolve(blattCache[id]);
  if (!blattLaeuft[id]) blattLaeuft[id] = ladeBlattJetzt(id).finally(() => { delete blattLaeuft[id]; });
  return blattLaeuft[id];
}
async function ladeBlattJetzt(id) {
  const lk = 'daz_blatt:' + id;
  try {
    const r = await window.storage.get('blatt:' + id, true);
    if (r && r.value) { blattCache[id] = JSON.parse(r.value); try { localStorage.setItem(lk, r.value); } catch (e) { /* voll */ } return blattCache[id]; }
  } catch (e) {
    try { const v = localStorage.getItem(lk); if (v) return (blattCache[id] = JSON.parse(v)); } catch (e2) { /* nichts */ }
    if (!(e && e.message === 'not_found')) throw e;
  }
  return null;
}
function blattSeiteKey(id) { return 'daz_blattseite:' + id + ':' + slug(currentActivityName); }
function blattInline(t) {   // Text sicher machen, **fett**, *kursiv*, __unterstrichen__ (Relativsätze, Verben), [[Wort|Stichwort]] als antippbare Vokabel
  return escapeHtml(t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*\s][^*]*)\*/g, '<em>$1</em>').replace(/(^|[^_])__([^_\s](?:[^_]*[^_\s])?)__(?!_)/g, '$1<u>$2</u>')   // Lücken „________“ bleiben Lücken (03.11.)
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, (m, a, b) => `<button type="button" class="vok" data-vok="${b}">${a}</button>`);
}
function blattVokKnopf(text, stichwort) {
  const t = escapeHtml(text).replace(/\n/g, '<br>');
  return stichwort ? `<button type="button" class="vok" data-vok="${escapeHtml(stichwort)}">${t}</button>` : `<span>${t}</span>`;
}
const SYM = p => `<svg class="sym" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const WO_SYMBOL = {
  heft: SYM('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/>'),
  vokabelheft: SYM('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18"/><path d="M12.5 8h3.5M12.5 12h3.5"/>'),
  lesen: SYM('<path d="M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3z"/><path d="M21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z"/>'),
  post: SYM('<path d="M12 15V4"/><path d="M7 9l5-5 5 5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>'),
};
const WO_TEXT = { heft: 'Ins Heft', vokabelheft: 'Ins Vokabelheft', lesen: 'Lesen' };
function blattTabelleHtml(t) {
  return `<div class="blatt-tab-wrap"><table class="blatt-tab${t.leer ? ' leer' : ''}"><thead><tr>${t.kopf.map(k => `<th>${blattInline(k)}</th>`).join('')}</tr></thead>
    <tbody>${t.zeilen.map(z => `<tr>${z.map((c, i) => i ? `<td>${blattInline(c)}</td>` : `<th>${blattInline(c)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// Vokabelliste (Lukas 01.11.2026): eine Zeile je Eintrag. Links das Wort wie im Buch, rechts ein kurzer Beispielsatz — beides
// fett, das kommt ins Vokabelheft. Darunter dünn und kursiv als Hilfe: eigene Sprache, Erklärung auf Deutsch, Englisch.
function blattWortlisteHtml(b, vok) {
  const sp = meineSprachen();
  const wahl = sp.length ? '' : `<p class="blatt-hinweis">Wähle deine Sprache, dann steht die Übersetzung gleich daneben: <select class="wl-sprache"><option value="">—</option>${Object.keys(SPRACHEN).map(k => `<option value="${k}">${SPRACHEN[k]}</option>`).join('')}</select></p>`;
  return wahl + `<div class="wl">${b.woerter.map(x => {
    const v = x.stichwort && vok ? vok[x.stichwort] : null;
    const ueb = v ? sp.map(k => v.sp && v.sp[k]).filter(Boolean) : [];
    const rechts = v ? `${v.bsp ? `<div class="wl-bsp">${escapeHtml(v.bsp)}</div>` : ''}${ueb.length ? `<div class="wl-ueb" dir="auto">${ueb.map(escapeHtml).join(' · ')}</div>` : ''}<div class="wl-hinweis">${v.erkl ? escapeHtml(v.erkl) + ' · ' : ''}${escapeHtml(v.en)}</div>` : '';
    return `<div class="wl-zeile${v ? '' : ' form'}"><div class="wl-de">${blattVokKnopf(x.de, x.stichwort)}</div><div class="wl-rechts">${rechts}</div></div>`;
  }).join('')}</div>`;
}
// Grammatik-Erklärung (Lukas 08.11.2026): zusätzlich zum Buch, erst Deutsch, dann die Sprache(n) des Kindes.
function erklSpracheHtml(sp, titel, absaetze) {
  return sp.map(k => {
    const t = absaetze && absaetze[k];
    return `<div class="blatt-erkl-sp" dir="auto"><div class="blatt-erkl-sp-kopf">${escapeHtml(SPRACHEN[k])}${t ? ': ' + escapeHtml(t[0]) : ''}</div>${t
      ? (Array.isArray(t[1]) ? t[1] : [t[1]]).map(x => `<p dir="auto">${escapeHtml(x)}</p>`).join('') + uebMeldenKnopf('Erklärung: ' + titel, k, [].concat(t[1]).join(' '))
      : '<p class="vok-fehlt">Für diese Sprache gibt es die Erklärung noch nicht.</p>'}</div>`;
  }).join('');
}
let grammatikLaden = null;   // grammatik-erklaerungen.js nur einmal und erst beim ersten Arbeitsblatt laden
function ladeGrammatik() { return window.GRAMMATIK ? Promise.resolve() : (grammatikLaden || (grammatikLaden = ladeSkript('data/grammatik-erklaerungen.js'))); }
function grammatikBegriff(b, stichwort) {
  const g = b.grammatik, G = window.GRAMMATIK;
  if (G && G.begriffe && G.begriffe[stichwort]) return G.begriffe[stichwort];   // auch Fachwörter in Erklärungs-Kästen
  return (g && !Array.isArray(g) && g[stichwort]) || null;   // ältere Blätter (Texte noch im Blatt)
}
function blattErklaerungHtml(b0) {
  const R = b0.de ? b0 : ((window.GRAMMATIK || {}).regeln || {})[b0.key];
  if (!R) return '';
  const b = R, sp = meineSprachen();
  const wahl = sp.length ? '' : `<p class="blatt-hinweis">Wähle deine Sprache, dann steht die Erklärung hier auch in deiner Sprache: <select class="wl-sprache"><option value="">—</option>${Object.keys(SPRACHEN).map(k => `<option value="${k}">${SPRACHEN[k]}</option>`).join('')}</select></p>`;
  return `<div class="blatt-erkl"><div class="blatt-erkl-kopf">💡 Erklärung: ${blattInline(b.titel)}</div>
    ${b.de.map(p => `<p>${blattInline(p)}</p>`).join('')}
    ${b.bsp && b.bsp.length ? `<div class="blatt-erkl-bsp"><span class="vok-lab">Beispiele</span>${b.bsp.map(x => `<p>${escapeHtml(x)}</p>`).join('')}</div>` : ''}
    ${erklSpracheHtml(sp, b.titel, b.sp)}${wahl}</div>`;
}
function blattBlockHtml(b, vok) {
  if (b.art === 'auftrag') return `<div class="blatt-auftrag wo-${b.wo}">${WO_SYMBOL[b.wo] || ''}<p><strong class="blatt-wo">${WO_TEXT[b.wo] || ''}:</strong> ${blattInline(b.text)}</p></div>`;
  if (b.art === 'text') return `<div class="blatt-text${b.bild ? ' mit-bild' : ''}">${b.bild && iconSrc(b.bild) ? `<img class="blatt-textbild" src="${iconSrc(b.bild)}" alt="">` : ''}${b.absaetze.map(a => `<p>${blattInline(a)}</p>`).join('')}</div>`;
  if (b.art === 'blasen') return `<div class="blatt-blasen">${b.blasen.map(x => `<span class="blatt-blase">${blattInline(x)}</span>`).join('')}</div>`;
  if (b.art === 'merk') return `<div class="blatt-merk"><div class="blatt-merk-kopf">ⓘ ${blattInline(b.titel)}</div>${(b.zeilen || []).map(z => `<p>${blattInline(z)}</p>`).join('')}${(b.tabellen || []).map(blattTabelleHtml).join('')}</div>`;
  if (b.art === 'tabelle') return blattTabelleHtml(b);
  if (b.art === 'saetze') return `<ol class="blatt-saetze">${b.zeilen.map(z => `<li>${blattInline(z)}</li>`).join('')}</ol>`;
  if (b.art === 'h') return `<h3 class="blatt-h3">${blattInline(b.text)}</h3>`;
  if (b.art === 'hinweis' && /^Bilder: Piktogramm-Urheber/.test(b.text)) return `<details class="bild-quelle"><summary>Bildquelle</summary>${blattInline(b.text)}</details>`;   // Merkliste 14.11., Punkt 3
  if (b.art === 'hinweis') return `<p class="blatt-hinweis">${blattInline(b.text)}</p>`;
  if (b.art === 'checkliste') return `<ul class="blatt-check">${b.punkte.map(p => `<li>${blattInline(p)}</li>`).join('')}</ul>`;
  if (b.art === 'bildwoerter') return `${b.titel ? `<h3 class="blatt-h3">${blattInline(b.titel)}</h3>` : ''}<div class="blatt-bilder">${b.woerter.map(x =>
    `<button type="button" class="blatt-bild vok" data-vok="${escapeHtml(x.stichwort || x.de)}">${iconSrc(x.bild) ? `<img src="${iconSrc(x.bild)}" alt="">` : ''}<span>${escapeHtml(x.de)}</span></button>`).join('')}</div>`;
  if (b.art === 'bild') return `<figure class="blatt-figur${b.klein ? ' klein' : ''}">${iconSrc(b.bild) ? `<img src="${iconSrc(b.bild)}" alt="">` : '<p class="hint">Bild wird geladen …</p>'}${b.unter ? `<figcaption>${blattInline(b.unter)}</figcaption>` : ''}</figure>`;
  if (b.art === 'sprecher') return `<div class="blatt-sprecher ${b.seite === 'rechts' ? 'rechts' : ''}">${iconSrc(b.bild) ? `<img src="${iconSrc(b.bild)}" alt="">` : '<span></span>'}<div class="blatt-sprechblase">${blattInline(b.text)}</div></div>`;
  if (b.art === 'bildreihe') return `<div class="blatt-bildreihe">${b.bilder.map(x => `<figure>${iconSrc(x.bild) ? `<img src="${iconSrc(x.bild)}" alt="">` : ''}<figcaption>${escapeHtml(x.label)}</figcaption></figure>`).join('')}</div>`;
  if (b.art === 'dialog') return `<div class="blatt-dialog">${b.zeilen.map(([wer, was]) => `<div class="blatt-dialog-zeile"><span class="blatt-wer">${escapeHtml(wer)}:</span><span>${blattInline(was)}</span></div>`).join('')}</div>`;
  if (b.art === 'buchstabentexte') return `<div class="blatt-btexte">${b.texte.map((t, i) => `<div class="blatt-btext"><span class="blatt-buchstabe">${'ABCDEFGHIJ'[i]}</span><p>${blattInline(t)}</p></div>`).join('')}</div>`;
  if (b.art === 'wortliste') return blattWortlisteHtml(b, vok);
  if (b.art === 'erklaerung') return blattErklaerungHtml(b);
  if (b.art === 'bezug') return `<details class="blatt-bezug" open><summary>Zum Nachschauen: ${escapeHtml(b.titel || '')}</summary>${(b.bloecke || []).map(x => blattBlockHtml(x, vok)).join('')}</details>`;   // Merkliste 14.11., Punkt 4
  return '';
}
// ---------------- ARBEITSBLATT IN SCHRITTEN (O-26, Lukas 22.12.2026: „Ja, einbauen“) ----------------
// Je Bildschirm eine Sache: Lesen, Ins Heft schreiben, Ins Vokabelheft schreiben, Fertig. Gelb = das wird geschrieben.
// „Überschrift und Datum“ ist kein eigener Auftrag mehr, sondern steht im Heftbild der ersten Schreibaufgabe.
// Regeln, Erklärungen und Texte zum Nachschauen liegen hinter Knöpfen. Die Blattdaten bleiben unverändert (Muster: entwurf_design/).
const BS_PRON = /^(ich|du|er|sie|es|wir|ihr|man|er\/sie\/es|sie\/Sie)\b/;
const BS_TUN = { lesen: 'Lesen', schreiben: 'Ins Heft schreiben', vokabeln: 'Ins Vokabelheft schreiben', fertig: 'Fertig?' };
const BS_WO = { lesen: 'lesen', schreiben: 'heft', vokabeln: 'vokabelheft', fertig: 'heft' };
const BS_SYM = { lesen: WO_SYMBOL.lesen, schreiben: WO_SYMBOL.heft, vokabeln: WO_SYMBOL.vokabelheft, fertig: SYM('<path d="M4 13l5 5L20 6"/>') };
const bsRoh = t => String(t || '').replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, '$1').replace(/\*\*/g, '');
function blattSchritte(b) {
  const L = []; let kopf = '', erste = true;
  b.seiten.forEach((s, si) => {
    const titel = s.titel.replace(/^(Lesen und Heft|Bilder und Heft|Heft|Lesen|Bilder|Bild|Merke|Wörter): ?/, '');
    let hilfe = [], puffer = [], jetzt = null, leseText = '';
    const leseSchritt = () => {
      if (!puffer.length && !leseText) return;
      L.push({ typ: 'lesen', seite: si, titel, anw: leseText, mat: puffer, hilfe: hilfe.slice() });
      puffer.forEach(x => { if (['merk', 'text', 'dialog', 'bild', 'tabelle', 'blasen'].indexOf(x.art) >= 0) hilfe.push(x); });
      puffer = []; leseText = '';
    };
    s.bloecke.forEach(x => {
      if (x.art === 'auftrag' && x.wo === 'heft' && /oben auf die Seite/.test(x.text)) { kopf = bsRoh((x.text.match(/„(.+)“/) || [])[1] || b.titel); return; }
      if (x.art === 'auftrag' && x.wo === 'lesen') { jetzt = null; leseSchritt(); leseText = x.text; return; }
      if (x.art === 'auftrag' && x.wo === 'vokabelheft') { leseSchritt(); jetzt = { typ: 'vokabeln', mat: [] }; return; }
      if (x.art === 'wortliste') {   // Verbformen zum Verb, höchstens 6 Wörter je Bildschirm
        const w = [];
        x.woerter.forEach(y => { if (!y.stichwort && BS_PRON.test(y.de) && w.length) (w[w.length - 1].formen = w[w.length - 1].formen || []).push(y.de); else w.push(Object.assign({}, y)); });
        const n = Math.ceil(w.length / 6);
        for (let i = 0; i < n; i++) L.push({ typ: 'vokabeln', seite: si, woerter: w.slice(i * 6, i * 6 + 6), von: i * 6 + 1, bis: Math.min(w.length, i * 6 + 6), alle: w.length, mat: [], hilfe: [] });
        jetzt = null; return;
      }
      if (x.art === 'auftrag') {   // Schreibaufgabe
        const eng = [];
        while (!leseText && puffer.length && ['blasen', 'h', 'hinweis', 'bildwoerter'].indexOf(puffer[puffer.length - 1].art) >= 0) eng.unshift(puffer.pop());
        leseSchritt();
        const m = x.text.match(/^(Aufgabe \d+[a-z]?)\s*:?\s*([\s\S]*)$/);
        jetzt = { typ: 'schreiben', seite: si, titel: m ? m[1] : titel, anw: m ? m[2] : x.text, mat: eng, hilfe, kopf: erste ? kopf : '' };
        erste = false; L.push(jetzt); return;
      }
      if (x.art === 'checkliste' && si === b.seiten.length - 1) { leseSchritt(); jetzt = { typ: 'fertig', seite: si, punkte: x.punkte, mat: [], hilfe: [] }; L.push(jetzt); return; }
      if (x.art === 'erklaerung' || x.art === 'bezug') { hilfe.push(x); return; }
      if (jetzt && jetzt.mat.length && (x.art === 'merk' || x.art === 'text')) jetzt = null;
      (jetzt ? jetzt.mat : puffer).push(x);
    });
    leseSchritt();
  });
  return L;
}
// Anweisung: ein Satz = ein nummerierter Schritt, das Tun-Wort fett
const BS_VERB = /^((?:Dann |Danach )?)(Schreibe?|Zeichne|Übertrage|Ergänze|Beschrifte|Setze|Lies|Finde|Ordne|Bilde|Steigere|Bestimme|Beantworte|Antworte|Nenne|Unterstreiche|Verbinde|Male|Sieh|Suche|Markiere|Rechne|Notiere|Frage|Erzähle|Formuliere|Vergleiche|Übersetze|Berichte)(?=[\s.!])/;
function blattAnweisungHtml(t) {
  const q = String(t || '').replace(/z\. B\./g, 'z.\u00a0B.');
  const l = q.split(/(?<=[^\d\s][.?!])\s+(?=[A-ZÄÖÜ\[„])|(?<=\d\.)\s+(?=Schreibe|Zeichne|Ergänze)/).filter(x => x.trim() && !/^(Tippe (unten )?auf ein Wort|Das erste ist das Beispiel|Die erste Zeile ist das Beispiel)/.test(bsRoh(x)));
  if (!l.length) return '';
  return `<ol class="bs-anw${l.length < 2 ? ' eins' : ''}">${l.map(x => {
    const v = x.match(/^((?:Dann |Danach )?)\[\[([^|\]]+)\|[^\]]+\]\]/);
    const h = blattInline(x).replace(/(<button type="button" class="vok"[^>]*>[^<]*<\/button>)([.,:;?!)“]+)/g, '<span class="bs-nowrap">$1$2</span>');
    return `<li>${BS_VERB.test(x) ? h.replace(BS_VERB, '$1<strong>$2</strong>') : v && BS_VERB.test(v[2] + ' ') ? h.replace(/(<button type="button" class="vok".*?<\/button>)/, '<strong>$1</strong>') : h}</li>`;
  }).join('')}</ol>`;
}
function bsLueckenGelb(html) { return html.replace(/_{2,}/g, '<span class="bs-leer"></span>'); }
function blattSchrittBlock(x, vok) {   // wie blattBlockHtml, nur: Beispielzeile markiert, Lücken gelb
  if (x.art === 'saetze') {
    const l = x.zeilen.some(z => /__/.test(z));
    return `<ol class="blatt-saetze bs-saetze">${x.zeilen.map((z, i) => { const bsp = l && i === 0 && !/_{2,}/.test(z); return `<li${bsp ? ' class="bs-bsp"' : ''}>${bsp ? '<em class="bs-btag">Beispiel</em>' : ''}${bsLueckenGelb(blattInline(z))}</li>`; }).join('')}</ol>`;
  }
  return blattBlockHtml(x, vok);
}
function bsTabelleHeft(t) {
  const leer = t.zeilen.length < 2;
  return `<table><thead><tr>${t.kopf.map(k => `<th>${blattInline(k)}</th>`).join('')}</tr></thead><tbody>${t.zeilen.map(z => `<tr>${z.map(c => `<td${c ? '' : ' class="bs-leerz"'}>${blattInline(c)}</td>`).join('')}</tr>`).join('')}${leer ? `<tr>${t.kopf.map(() => '<td class="bs-leerz"></td>').join('')}</tr>` : ''}</tbody></table>`;
}
// Vokabel-Karte (Lukas 22.12.): oben gelb zum Abschreiben (Wort mit Artikel, Plural, Verbformen, Beispiel),
// darunter beschriftet: eigene Sprache(n) mit Meldeknopf, „Auf Deutsch erklärt“, Englisch.
function blattWortKarte(w, vok) {
  const v = w.stichwort && vok ? vok[w.stichwort] : null, sp = meineSprachen();
  const zeilen = String(w.de).split('\n'), m = /^(der|die|das)\b/.exec(w.stichwort || '');
  const plural = zeilen.slice(1).join(', ') || (v && v.pl) || '';
  const gen = m ? (NUR_PLURAL.indexOf(w.stichwort) >= 0 ? 'nur Plural' : GENUS[m[1]] + (plural ? '' : ' · kein Plural')) : '';
  const wort = w.stichwort ? `<button type="button" class="vok bs-wort" data-vok="${escapeHtml(w.stichwort)}"><mark>${escapeHtml(zeilen[0])}</mark></button>` : `<mark>${escapeHtml(zeilen[0])}</mark>`;
  const spr = v ? sp.map(k => { const t = v.sp && v.sp[k];
    return `<div class="bs-z"><span class="bs-lab">Auf ${escapeHtml(SPRACHEN[k])}</span>${t ? `<div class="bs-sp" dir="auto">${escapeHtml(t)}</div>${UNGEPRUEFT.indexOf(k) >= 0 ? '<span class="vok-fehlt">(noch nicht geprüft)</span> ' : ''}<button type="button" class="btn small secondary ueb-melden" data-wort="${escapeHtml(w.stichwort)}" data-sp="${k}" data-text="${escapeHtml(t)}"${uebGemeldet(w.stichwort, k) ? ' disabled>✓ Gemeldet. Danke!' : '>Übersetzung ist falsch'}</button>` : '<span class="vok-fehlt">noch keine Übersetzung</span>'}</div>`; }).join('') : '';
  return `<div class="bs-wk"><div class="bs-ab">Abschreiben</div><div class="bs-w">${wort}</div>
    ${plural ? `<div class="bs-pl"><span class="bs-klein">Plural:</span> <mark>${escapeHtml(plural)}</mark></div>` : ''}
    ${gen ? `<div class="bs-klein">${gen}</div>` : ''}
    ${w.formen ? `<div class="bs-formen">${w.formen.map(f => `<span><mark>${escapeHtml(f)}</mark></span>`).join('')}</div>` : ''}
    ${v && v.bsp ? `<div class="bs-b"><span class="bs-klein">Beispiel:</span> <mark>${escapeHtml(v.bsp)}</mark></div>` : ''}
    ${v ? `<div class="bs-info">${spr}${v.erkl ? `<div class="bs-z"><span class="bs-lab">Auf Deutsch erklärt</span><p>${escapeHtml(v.erkl)}</p></div>` : ''}${v.en ? `<div class="bs-z"><span class="bs-lab">Englisch</span><p lang="en">${escapeHtml(v.en)}</p></div>` : ''}</div>` : ''}</div>`;
}
function bsSprachWahl(wofuer) {
  return meineSprachen().length ? '' : `<p class="blatt-hinweis">Wähle deine Sprache, dann steht ${wofuer} auch in deiner Sprache: <select class="wl-sprache"><option value="">—</option>${Object.keys(SPRACHEN).map(k => `<option value="${k}">${SPRACHEN[k]}</option>`).join('')}</select></p>`;
}
function blattSchrittHtml(b, s) {
  const vok = b.vokabeln;
  let h = `<div class="blatt-auftrag bs-tun bs-${s.typ} wo-${BS_WO[s.typ]}">${BS_SYM[s.typ]}<p><strong class="blatt-wo">${BS_TUN[s.typ]}</strong>${s.typ === 'schreiben' ? `<small>${escapeHtml(s.titel)}</small>` : s.typ === 'vokabeln' && s.alle > 6 ? `<small>${s.von}–${s.bis} von ${s.alle}</small>` : ''}</p></div>`;
  if (s.typ === 'lesen') h += `<h2 class="blatt-h2">${blattInline(s.titel)}</h2>` + blattAnweisungHtml(s.anw) + s.mat.map(x => blattSchrittBlock(x, vok)).join('');
  if (s.typ === 'schreiben') {
    const tabelle = s.mat.find(x => x.art === 'tabelle' && /Tabelle|Spalte/.test(bsRoh(s.anw)));
    const bsp = s.mat.filter(x => x.art === 'hinweis' && /^Beispiele?:/.test(x.text));
    const rest = s.mat.filter(x => x !== tabelle && bsp.indexOf(x) < 0);
    h += blattAnweisungHtml(s.anw) + rest.map(x => blattSchrittBlock(x, vok)).join('');
    if (s.kopf || tabelle || bsp.length || !rest.some(x => ['saetze', 'bildreihe', 'tabelle'].indexOf(x.art) >= 0))
      h += `<p class="bs-heftkopf">So sieht es in deinem Heft aus:</p><div class="bs-heft">${s.kopf ? `<p class="bs-datum">${new Date().toLocaleDateString('de-DE')}</p><p class="bs-ueb">${escapeHtml(s.kopf)}</p>` : ''}<p><b>${escapeHtml(s.titel)}</b></p>${bsp.map(x => x.text.replace(/^Beispiele?:\s*/, '').split(' · ').map(y => `<p>${blattInline(y)}</p>`).join('')).join('')}${tabelle ? bsTabelleHeft(tabelle) : '<p><span class="bs-leer" style="width:80%"></span></p>'}</div>`;
  }
  if (s.typ === 'vokabeln') h += `<p class="bs-satz">Schreibe alles ab, was <mark>gelb</mark> ist. Darunter steht, was das Wort bedeutet.</p>${bsSprachWahl('die Übersetzung')}<div class="wl bs-wl">${(s.woerter || []).map(w => blattWortKarte(w, vok)).join('')}</div>`;
  if (s.typ === 'fertig') h += `<h2 class="blatt-h2">Hast du alles im Heft?</h2><ul class="blatt-check bs-check">${s.punkte.map(p => `<li><label><input type="checkbox"><span>${blattInline(p)}</span></label></li>`).join('')}</ul>` + s.mat.map(x => blattSchrittBlock(x, vok)).join('');
  return h;
}
function blattHilfeKnoepfe(s) {
  const e = s.hilfe || [], sp = meineSprachen();
  const regel = e.filter(x => x.art === 'merk' || x.art === 'tabelle'), erk = e.filter(x => x.art === 'erklaerung'), txt = e.filter(x => ['text', 'dialog', 'bild', 'bezug', 'blasen'].indexOf(x.art) >= 0);
  const kn = [];
  if (s.typ === 'schreiben' && regel.length) kn.push(['Regel ansehen', regel]);
  if (erk.length) kn.push(['Erklärung' + (sp.length === 1 ? ' · ' + SPRACHEN[sp[0]] : ''), erk]);
  if (s.typ === 'schreiben' && txt.length) kn.push(['Text ansehen', txt]);
  return kn;
}
function blattSheetZeigen(b, titel, bloecke, neuZeichnen) {
  let d = document.getElementById('blattSheet');
  if (!d) { d = document.createElement('div'); d.id = 'blattSheet'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); document.body.appendChild(d); }
  const male = () => {
    d.innerHTML = `<div class="bs-sheet"><header><span>${escapeHtml(titel)}</span><button type="button" class="btn secondary small bs-zu">Schließen</button></header><section>${bloecke.map(x => blattBlockHtml(x, b.vokabeln)).join('')}</section></div>`;
    d.querySelector('.bs-zu').addEventListener('click', blattSheetZu);
    d.querySelectorAll('.vok').forEach(v => v.addEventListener('click', () => zeigeVokabel(b, v.getAttribute('data-vok'), v)));
    d.querySelectorAll('.wl-sprache').forEach(x => x.addEventListener('change', () => { try { localStorage.setItem('daz_sprache', x.value); } catch (e) { /* egal */ } male(); if (neuZeichnen) neuZeichnen(); }));
  };
  male();
  d.onclick = e => { if (e.target === d) blattSheetZu(); };
  document.body.classList.add('bs-sheet-offen');
}
function blattSheetZu() { const d = document.getElementById('blattSheet'); if (d) d.remove(); document.body.classList.remove('bs-sheet-offen'); vokabelZu(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') blattSheetZu(); });
function blattSchrittKey(id) { return 'daz_blattschritt:' + id + ':' + slug(currentActivityName); }
async function zeigeArbeitsblatt(a, id) {
  const body = document.getElementById('actBody');
  body.innerHTML = '<p class="hint">Das Arbeitsblatt wird geladen …</p>';
  let b = null, fehler = false;
  try { [b] = await Promise.all([ladeBlatt(id), ladeBlattBilder(id), ladeGrammatik()]); } catch (e) { fehler = true; }   // Bilder der Blätter erst jetzt laden
  if (currentActivityId !== id) return;
  if (!b) {
    body.innerHTML = fehler ? '<p class="hint">Keine Verbindung. Bitte gleich noch einmal versuchen.</p><button type="button" class="btn" id="blattNochmal">Nochmal laden</button>'
      : '<p class="hint">Dieses Arbeitsblatt ist noch nicht da. Sag deiner Lehrkraft Bescheid.</p>';
    const n = document.getElementById('blattNochmal'); if (n) n.addEventListener('click', () => zeigeArbeitsblatt(a, id));
    return;
  }
  const L = blattSchritte(b);
  let seite = 0;
  try {
    const gem = localStorage.getItem(blattSchrittKey(id)), alt = localStorage.getItem(blattSeiteKey(id));
    if (gem !== null) seite = parseInt(gem, 10) || 0;
    else if (alt !== null) { const t = parseInt(alt, 10) || 0; seite = Math.max(0, L.findIndex(x => x.seite >= t)); }   // gemerkter Teil von vor O-26
    seite = Math.min(L.length - 1, Math.max(0, seite));
  } catch (e) { /* egal */ }
  blattSheetZu();
  const zeichne = () => {
    try { localStorage.setItem(blattSchrittKey(id), String(seite)); } catch (e) { /* egal */ }
    const s = L[seite], letzte = seite === L.length - 1;
    const st = (progressCache.statusInfo || {})[id];
    const z = blattZustand(id, st, progressCache.doneTests);
    const hinweisOben = z === 'nochmal' && st.comment ? `<div class="blatt-auftrag wo-heft bs-lk">${WO_SYMBOL.heft}<p><strong class="blatt-wo">Deine Lehrkraft:</strong> ${zitat(st.comment)}</p></div>` : '';
    let fertigHtml = '';
    if (letzte) fertigHtml = z === 'heft_zeigen' ? '<p class="blatt-status">✓ Du hast auf „Fertig“ getippt. Zeig dein Heft und dein Vokabelheft deiner Lehrkraft.</p>'
      : z === 'erledigt' ? '<p class="blatt-status">✓ Dieses Arbeitsblatt ist erledigt.</p>'
      : '<button type="button" class="btn ok" id="blattFertig">Fertig – ich zeige mein Heft</button>';
    const kn = blattHilfeKnoepfe(s);
    body.innerHTML = `${hinweisOben}
      <div class="bs-balken" aria-hidden="true"><i style="width:${(seite + 1) / L.length * 100}%"></i></div>
      <div class="blatt-seitenkopf">Teil ${seite + 1} von ${L.length}</div>
      <div class="bs-schritt bs-typ-${s.typ}">${blattSchrittHtml(b, s)}</div>
      ${kn.length ? `<div class="bs-hilfen">${kn.map((k, n) => `<button type="button" class="btn secondary bs-hilfe" data-h="${n}">${escapeHtml(k[0])}</button>`).join('')}</div>` : ''}
      <div class="blatt-nav bs-nav">
        ${seite > 0 ? '<button type="button" class="btn secondary" id="blattZurueck">← Zurück</button>' : '<span></span>'}
        ${letzte ? fertigHtml : '<button type="button" class="btn" id="blattWeiter">Weiter →</button>'}
      </div>`;
    body.querySelectorAll('.vok').forEach(v => v.addEventListener('click', () => zeigeVokabel(b, v.getAttribute('data-vok'), v)));
    body.querySelectorAll('.wl-sprache').forEach(s => s.addEventListener('change', () => { try { localStorage.setItem('daz_sprache', s.value); } catch (e) { /* egal */ } zeichne(); }));
    body.querySelectorAll('.bs-hilfe').forEach(k => k.addEventListener('click', () => { const x = kn[+k.getAttribute('data-h')]; blattSheetZeigen(b, x[0], x[1], zeichne); }));
    // Bilder groß ansehen: ein gemeinsamer Handler für alle Seiten (bildGrossZeigen in snip_shared.js, 14.11.2026)
    const zb = document.getElementById('blattZurueck'); if (zb) zb.addEventListener('click', () => { seite--; zeichne(); window.scrollTo(0, 0); });
    const wb = document.getElementById('blattWeiter'); if (wb) wb.addEventListener('click', () => { seite++; zeichne(); window.scrollTo(0, 0); });
    const fb = document.getElementById('blattFertig'); if (fb) fb.addEventListener('click', async () => {
      fb.disabled = true;
      const st2 = { status: 'offen', heft: true, am: new Date().toISOString(), runde: ((st && st.runde) || 0) + 1 };
      try {
        const wie = await abgabeSichernUndSenden([{ key: `status:${id}:${slug(currentActivityName)}`, value: JSON.stringify(st2) }], null);
        if (progressCache.statusInfo) progressCache.statusInfo[id] = st2;
        zeichne();
      } catch (e) { fb.disabled = false; alert('Das hat nicht geklappt (keine Verbindung). Bitte noch einmal auf „Fertig“ tippen.'); }
    });
  };
  zeichne();
}

const SPRACHEN = { ar: 'Arabisch', uk: 'Ukrainisch', ru: 'Russisch', tr: 'Türkisch', fa: 'Persisch', sq: 'Albanisch', bg: 'Bulgarisch', es: 'Spanisch', so: 'Somali', am: 'Amharisch', ti: 'Tigrinya', ku: 'Kurdisch (Sorani)' };
// Schreibweisen aus der Tabelle (Spalte C) -> Kürzel; Klammern werden ignoriert, kleine Tippfehler toleriert
const SPRACH_ALIAS = { somalisch: 'so', somali: 'so', kurdisch: 'ku', sorani: 'ku', amharisch: 'am', tigrinisch: 'ti', tigrinya: 'ti', persisch: 'fa', farsi: 'fa', dari: 'fa', spansich: 'es', spanisch: 'es', türkisch: 'tr', tuerkisch: 'tr' };
// Sprachen aus der Tabelle (Spalte C, kommen bei der Anmeldung mit). Mehrere mit Komma: „Ukrainisch, Russisch“
// (auch „oder“, „und“, „/“). Gespeichert als Kürzel-Liste „uk,ru“; die Vokabel-Karte zeigt alle untereinander.
function merkeSprache(text) {
  const teile = String(text || '').toLowerCase().split(/\s*(?:,|;|\/|\boder\b|\bund\b)\s*/).map(x => x.trim()).filter(Boolean);
  const codes = [];
  teile.forEach(t0 => {
    const t = t0.replace(/\(.*?\)/g, '').trim();
    const c = Object.keys(SPRACHEN).find(k => k === t || SPRACHEN[k].toLowerCase().replace(/\s*\(.*\)/, '') === t) || SPRACH_ALIAS[t];
    if (c && codes.indexOf(c) < 0) codes.push(c);
  });
  if (codes.length) { try { localStorage.setItem('daz_sprache', codes.join(',')); } catch (e) { /* egal */ } }
}
const UNGEPRUEFT = ['so', 'am', 'ku', 'ti', 'fa'];   // Übersetzungen ohne muttersprachliche Prüfung
function meineSprachen() { try { return (localStorage.getItem('daz_sprache') || '').split(',').filter(k => SPRACHEN[k]); } catch (e) { return []; } }

// Nomen wie im Duden: „Mantel, der“ — darunter Genus und Plural. Nur-Plural-Wörter kennzeichnen.
const NUR_PLURAL = ['die Ferien'];
const GENUS = { der: 'maskulin', die: 'feminin', das: 'neutral' };
function dudenKopf(stichwort, v) {
  const m = /^(der|die|das) (.+)$/.exec(stichwort);
  if (!m) return { wort: stichwort, gram: '' };
  if (NUR_PLURAL.indexOf(stichwort) >= 0) return { wort: m[2] + ', die', gram: 'nur Plural' };
  return { wort: m[2] + ', ' + m[1], gram: GENUS[m[1]] + ' · ' + (v.pl ? 'Plural: ' + v.pl : 'kein Plural') };
}

// Vokabel antippen. Reihenfolge immer gleich (Lukas 01.11.2026): Erklärung auf Deutsch, dann Englisch, dann die
// Herkunftssprache(n). Ohne Sprache aus der Tabelle wählt das Kind einmal selbst; das Gerät merkt es sich.
function zeigeVokabel(b, stichwort, anker) {
  const g = grammatikBegriff(b, stichwort);
  if (g) return zeigeGrammatik(g, stichwort, anker);
  const v = (b.vokabeln || {})[stichwort];
  if (!v) return;
  let box = document.getElementById('vokBox');
  if (!box) { box = document.createElement('div'); box.id = 'vokBox'; document.body.appendChild(box); }
  const zeichne = () => {
    const sp = meineSprachen(), kopf = dudenKopf(stichwort, v);
    const zeilen = sp.map(k => `<span dir="auto" class="vok-ueb"><span class="vok-sprache">${SPRACHEN[k]}:</span> ${v.sp && v.sp[k] ? escapeHtml(v.sp[k]) + (UNGEPRUEFT.indexOf(k) >= 0 ? ' <span class="vok-fehlt">(noch nicht geprüft)</span>' : '') : '<span class="vok-fehlt">noch keine Übersetzung</span>'}</span>`).join('');
    box.innerHTML = `<div class="vok-karte" role="dialog" aria-label="Vokabel">
      <button type="button" class="vok-zu" aria-label="Schließen">×</button>
      <div class="vok-wort">${escapeHtml(kopf.wort)}</div>${kopf.gram ? `<div class="vok-gram">${escapeHtml(kopf.gram)}</div>` : ''}
      <div class="vok-zeile"><span class="vok-lab">Auf Deutsch erklärt</span>${escapeHtml(v.erkl || '–')}</div>
      ${v.bsp ? `<div class="vok-zeile"><span class="vok-lab">Beispiel</span><strong>${escapeHtml(v.bsp)}</strong></div>` : ''}
      <div class="vok-zeile"><span class="vok-lab">Englisch</span>${escapeHtml(v.en)}</div>
      <div class="vok-zeile"><span class="vok-lab">${sp.length > 1 ? 'Meine Sprachen' : 'Meine Sprache'}</span>${zeilen}
        ${sp.filter(k => v.sp && v.sp[k]).map(k => `<button type="button" class="btn small secondary vok-melden" data-sp="${k}">${uebGemeldet(stichwort, k) ? '✓ Gemeldet. Danke!' : sp.length > 1 ? 'Wort auf ' + SPRACHEN[k] + ' ist falsch' : 'Wort in meiner Sprache ist falsch'}</button>`).join('')}
        <label class="vok-wahl">${sp.length ? 'Andere Sprache' : 'Sprache wählen'} <select id="vokSprache"><option value="">—</option>${Object.keys(SPRACHEN).map(k => `<option value="${k}" ${k === sp[0] && sp.length === 1 ? 'selected' : ''}>${SPRACHEN[k]}</option>`).join('')}</select></label></div>
    </div>`;
    box.querySelector('.vok-zu').addEventListener('click', vokabelZu);
    box.querySelectorAll('.vok-melden').forEach(k => k.addEventListener('click', () => { meldeUebersetzung(b, stichwort, k.getAttribute('data-sp'), v.sp[k.getAttribute('data-sp')]); setTimeout(() => { zeichne(); platziereVokabel(box, anker); }, 0); }));   // erst nach dem Klick neu zeichnen, sonst gilt er als „daneben“ und schließt die Karte
    box.querySelector('#vokSprache').addEventListener('change', e => { try { localStorage.setItem('daz_sprache', e.target.value); } catch (x) { /* egal */ } zeichne(); platziereVokabel(box, anker); });
  };
  zeichne();
  platziereVokabel(box, anker);
}
// Grammatik-Begriff antippen (Lukas 08.11.2026): erst die Erklärung auf Deutsch mit Beispielen, dann in der Sprache des Kindes.
function zeigeGrammatik(g, stichwort, anker) {
  let box = document.getElementById('vokBox');
  if (!box) { box = document.createElement('div'); box.id = 'vokBox'; document.body.appendChild(box); }
  const zeichne = () => {
    const sp = meineSprachen(), m = /^(der|die|das) (.+)$/.exec(stichwort);
    box.innerHTML = `<div class="vok-karte gram-karte" role="dialog" aria-label="Grammatik">
      <button type="button" class="vok-zu" aria-label="Schließen">×</button>
      <div class="vok-gram">Grammatik</div>
      <div class="vok-wort">${escapeHtml(m ? m[2] + ', ' + m[1] : stichwort)}</div>
      <div class="vok-zeile"><span class="vok-lab">Auf Deutsch erklärt</span>${escapeHtml(g.de)}</div>
      ${g.bsp && g.bsp.length ? `<div class="vok-zeile"><span class="vok-lab">Beispiele</span>${g.bsp.map(x => `<strong class="gram-bsp">${escapeHtml(x)}</strong>`).join('')}</div>` : ''}
      <div class="vok-zeile"><span class="vok-lab">${sp.length > 1 ? 'In meinen Sprachen' : 'In meiner Sprache'}</span>${erklSpracheHtml(sp, stichwort, g.sp)}
        <label class="vok-wahl">${sp.length ? 'Andere Sprache' : 'Sprache wählen'} <select id="vokSprache"><option value="">—</option>${Object.keys(SPRACHEN).map(k => `<option value="${k}" ${k === sp[0] && sp.length === 1 ? 'selected' : ''}>${SPRACHEN[k]}</option>`).join('')}</select></label></div>
    </div>`;
    box.querySelector('.vok-zu').addEventListener('click', vokabelZu);
    box.querySelector('#vokSprache').addEventListener('change', e => { try { localStorage.setItem('daz_sprache', e.target.value); } catch (x) { /* egal */ } zeichne(); platziereVokabel(box, anker); });
  };
  zeichne();
  platziereVokabel(box, anker);
}
// Die Karte steht direkt unter dem angetippten Wort (Lukas 01.11.2026), der Pfeil zeigt darauf. Passt sie nicht mehr ganz
// auf den Bildschirm, scrollt die Seite ein Stück mit. Zu: ×, Tippen daneben oder Esc.
function platziereVokabel(box, anker) {
  if (!anker || !anker.isConnected) return;
  const r = anker.getBoundingClientRect(), breite = Math.min(440, window.innerWidth - 24);
  const links = Math.max(12, Math.min(r.left + r.width / 2 - breite / 2, window.innerWidth - breite - 12));
  box.style.width = breite + 'px';
  box.style.left = (links + window.scrollX) + 'px';
  box.style.top = (r.bottom + window.scrollY + 12) + 'px';
  box.style.setProperty('--pfeil', Math.max(18, Math.min(breite - 18, r.left + r.width / 2 - links)) + 'px');
  const unten = box.getBoundingClientRect().bottom;
  if (unten > window.innerHeight - 8) window.scrollBy({ top: unten - window.innerHeight + 16, behavior: 'smooth' });
}
function vokabelZu() { const box = document.getElementById('vokBox'); if (box) box.remove(); }
document.addEventListener('click', e => {
  const box = document.getElementById('vokBox');
  if (box && !box.contains(e.target) && !e.target.closest('.vok')) vokabelZu();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') vokabelZu(); });
window.addEventListener('resize', vokabelZu);

// ---------------- POSTAUSGANG: KEINE ABGABE GEHT VERLOREN (Lukas 31.10.2026: Schul-WLAN reißt oft ab) ----------------
// Jede Abgabe (Test, Grammatik-Block, „Fertig“ beim Arbeitsblatt) liegt ZUERST auf dem Gerät (localStorage) und wird dann
// gesendet. Klappt das Senden nicht, bleibt sie im Postausgang und wird automatisch nachgeschickt: sobald das Gerät wieder
// online ist, alle 20 s und bei jedem Öffnen der Seite. Derselbe Schlüssel bei jedem Versuch -> nie doppelt gespeichert.
const POSTAUSGANG = 'daz_postausgang';
const ABGABE_MAX_ZEICHEN = 45000;   // sicher unter der Grenze einer Tabellenzelle (50 000 Zeichen)
function postausgang() { try { return JSON.parse(localStorage.getItem(POSTAUSGANG) || '[]') || []; } catch (e) { return []; } }
function postausgangSetzen(l) { try { localStorage.setItem(POSTAUSGANG, JSON.stringify(l)); return true; } catch (e) { return false; } }
function postausgangIds(sl) {   // Tests/Blätter dieses Kindes, die noch im Postausgang liegen
  const ids = new Set();
  postausgang().forEach(x => x.items.forEach(it => { const t = String(it.key).split(':'); if ((t[0] === 'submission' || t[0] === 'status') && t[2] === sl) ids.add(t[1]); }));
  return ids;
}
// Unter Last dauert das Senden bis zu ~14 s (Messung 12.10.2026). Liegt die Abgabe sicher auf dem Gerät, wartet das Kind
// höchstens ABGABE_WARTEN_MS; danach erscheint „Danke“ und das Senden läuft im Hintergrund weiter („wird gesendet …“).
const ABGABE_WARTEN_MS = 2500;
const unterwegs = new Set();   // Postausgang-Einträge, die gerade gesendet werden (nicht doppelt anstoßen)
async function abgabeSichernUndSenden(items, entwurfKey) {
  const id = String(Date.now()) + Math.random().toString(36).slice(2, 6);
  const gemerkt = postausgangSetzen(postausgang().concat([{ id, items, entwurfKey, am: Date.now() }]));
  if (!gemerkt) {                     // Gerät kann nichts speichern (z. B. privates Fenster): wie bisher warten und melden
    await speichereVieleMitRetry(items, 3);
    if (entwurfKey) lokalLoeschen(entwurfKey);
    return 'gesendet';
  }
  unterwegs.add(id);
  const senden = speichereVieleMitRetry(items, 3).then(() => {
    postausgangSetzen(postausgang().filter(x => x.id !== id));
    if (entwurfKey) lokalLoeschen(entwurfKey);
    return 'gesendet';
  }, () => { nachsendenPlanen(20000); return 'wartet'; }).finally(() => unterwegs.delete(id));
  const ergebnis = await Promise.race([senden, new Promise(r => setTimeout(() => r('unterwegs'), ABGABE_WARTEN_MS))]);
  if (ergebnis === 'unterwegs') senden.then(w => { zeigeAbgabeHinweis(w); if (typeof renderJetztDran === 'function' && aktuelleView === 'view-start') renderJetztDran(); });
  return ergebnis;
}
let nachsendenTimer = null, nachsendenLaeuft = false;
function nachsendenPlanen(ms) { clearTimeout(nachsendenTimer); if (postausgang().length) nachsendenTimer = setTimeout(nachsenden, ms); }
async function nachsenden() {
  if (nachsendenLaeuft || typeof zugangGeprueft !== 'undefined' && !zugangGeprueft) { nachsendenPlanen(5000); return; }
  nachsendenLaeuft = true;
  let geschickt = 0;
  for (const x of postausgang()) {
    if (unterwegs.has(x.id)) continue;   // wird gerade schon gesendet
    try {
      await speichereVieleMitRetry(x.items, 1);
      postausgangSetzen(postausgang().filter(y => y.id !== x.id));
      if (x.entwurfKey) lokalLoeschen(x.entwurfKey);
      geschickt++;
    } catch (e) { break; }   // immer noch kein Netz: später weiter (Reihenfolge bleibt erhalten)
  }
  nachsendenLaeuft = false;
  if (geschickt && document.getElementById('startName').value) refreshProgress();
  else if (typeof renderJetztDran === 'function') renderJetztDran();
  nachsendenPlanen(20000);
}
window.addEventListener('online', () => nachsendenPlanen(500));
if (zugangGeprueft) nachsendenPlanen(1500); else zugangWarten.push(() => nachsendenPlanen(1500));   // nach dem Seitenstart liegengebliebene Abgaben schicken
function zeigeAbgabeHinweis(wie) {
  let el = document.getElementById('doneHinweis');
  if (!el) { el = document.createElement('p'); el.id = 'doneHinweis'; document.querySelector('#view-done .summary').appendChild(el); }
  el.className = wie === 'wartet' ? 'done-wartet' : wie === 'unterwegs' ? 'done-unterwegs' : wie === 'gesendet' && el.textContent ? 'done-angekommen' : 'hidden';
  el.textContent = wie === 'wartet' ? 'Das Internet ist gerade weg. Deine Abgabe ist sicher auf diesem Gerät gespeichert und wird automatisch gesendet, sobald das Internet wieder da ist. Öffne die Seite dafür einfach später wieder.'
    : wie === 'unterwegs' ? 'Deine Abgabe ist auf diesem Gerät gespeichert und wird gerade gesendet …'
    : wie === 'gesendet' && el.textContent ? '✓ Angekommen.' : '';
}

// ---------------- EINSTIEGSBILD VOR DEM TEST (Lukas 02.11.2026) ----------------
// Die große Szene aus dem Arbeitsblatt des Buchs (EINSTIEG aus data/einstieg.js) steht über dem Test, damit der
// Zusammenhang erhalten bleibt. Antippen vergrößert das Bild.
function zeigeEinstieg(testId) {
  let el = document.getElementById('einstieg');
  if (!el) { el = document.createElement('section'); el.id = 'einstieg'; const w = document.querySelector('#view-test .wrap'); w.insertBefore(el, w.firstChild); }
  const liste = (typeof EINSTIEG !== 'undefined' && EINSTIEG[testId]) || [];
  el.className = liste.length ? 'einstieg' : 'hidden';
  el.innerHTML = liste.length ? '<h2 class="einstieg-kopf">Schau dir das Bild an</h2>' + liste.map(x =>
    `<figure class="blatt-figur">${iconSrc(x.bild) ? `<img src="${iconSrc(x.bild)}" alt="">` : ''}${x.unter ? `<figcaption>${escapeHtml(x.unter)}</figcaption>` : ''}</figure>`).join('') : '';
}

// ---------------- NOCHMAL ANSEHEN (Lukas 11.11.2026, Phase 0.2) ----------------
// Nach der Abgabe korrigiert das Kind im Heft und muss dafür die Aufgaben wieder sehen. „Nochmal ansehen“ baut den Test
// (oder Grammatik-Block) genau wie beim Bearbeiten auf, trägt die Antworten der LETZTEN Abgabe ein und sperrt alles:
// kein Abgeben, kein Autosave, keine Schreibanfrage. Arbeitsblätter werden einfach wieder geöffnet (der Zustand bleibt).
var testAnsehen = null, grammatikAnsehen = null;   // die Abgabe, die gerade nur angesehen wird (sonst null)
function kannNochmalAnsehen(id, kind, status) {
  if (kind === 'activity' || kind === 'blatt' || status === 'unerledigt') return false;
  return !(ACTIVITIES[id] && ACTIVITIES[id].type === 'wdhauswertung');
}
function nurAnsehenModus(view, an, abgabe) {
  const v = document.getElementById(view); if (!v) return;
  v.classList.toggle('nur-ansehen', !!an);
  const w = v.querySelector('.wrap');
  let b = w.querySelector('.ansehen-hinweis');
  if (an && !b) { b = document.createElement('div'); b.className = 'ansehen-hinweis'; w.insertBefore(b, w.firstChild); }
  if (!b) return;
  b.classList.toggle('hidden', !an);
  const am = abgabe && abgabe.timestamp ? new Date(abgabe.timestamp).toLocaleDateString('de-DE') : '';
  b.innerHTML = an ? `<strong>Nur ansehen.</strong> So hast du ${am ? 'am ' + am + ' ' : ''}abgegeben. Hier kannst du nichts ändern. Schreibe deine Korrektur in dein Heft.` : '';
}
// Klicks/Tippen in der gesperrten Ansicht abfangen (Bild-Auswahl, Wortkarten …). Programmatische Ereignisse beim Füllen
// (isTrusted = false) laufen durch. Erlaubt: Einstiegsbild vergrößern, Hinweis.
['view-test', 'view-activity'].forEach(vid => {
  const w = document.getElementById(vid).querySelector('.wrap');
  ['click', 'keydown', 'input', 'change'].forEach(ev => w.addEventListener(ev, e => {
    if (!e.isTrusted || !document.getElementById(vid).classList.contains('nur-ansehen')) return;
    if (e.target.closest && e.target.closest('#einstieg, .ansehen-hinweis, .dsd-frei, #leseKnopf, #leseFenster')) return;
    e.stopPropagation(); e.preventDefault();
  }, true));
});
function ansehenSperren(container) {
  document.querySelectorAll(container + ' input, ' + container + ' textarea, ' + container + ' select').forEach(el => { el.disabled = true; });
}
// Letzte Abgabe dieses Kindes: noch im Postausgang (ohne Internet abgegeben) oder vom Backend (nur lesen)
async function letzteAbgabe(id, name) {
  const sl = slug(name), pre = `submission:${id}:${sl}:`, zeit = k => Number(String(k).split(':')[3]) || 0;
  let lokal = null;
  postausgang().forEach(x => x.items.forEach(it => { if (String(it.key).indexOf(pre) === 0 && it.value && (!lokal || zeit(it.key) > zeit(lokal.key))) lokal = it; }));
  let keys = [];
  try { keys = (await window.storage.schuelerStand(sl)).abgaben || []; }
  catch (e) { try { keys = ((await window.storage.list(pre, true)) || {}).keys || []; } catch (e2) { keys = []; } }
  const neueste = keys.filter(k => k.indexOf(pre) === 0 && !k.endsWith('_manuell')).sort((a, b) => zeit(b) - zeit(a))[0];
  if (neueste && (!lokal || zeit(neueste) > zeit(lokal.key))) {
    const r = await window.storage.get(neueste, true);
    if (r && r.value) return JSON.parse(r.value);
  }
  return lokal ? JSON.parse(lokal.value) : null;
}
async function nochmalAnsehen(id, name, knopf) {
  name = name || document.getElementById('startName').value.trim();
  const info = curriculumItemInfo(id);
  if (info.kind === 'blatt') return openActivity(id);
  const alt = knopf ? knopf.textContent : '';
  if (knopf) { knopf.disabled = true; knopf.textContent = 'Lädt …'; }
  let sub = null;
  try { sub = await letzteAbgabe(id, name); } catch (e) { sub = null; }
  if (knopf) { knopf.disabled = false; knopf.textContent = alt; }
  if (!sub) { alert('Deine Abgabe konnte gerade nicht geladen werden. Bitte versuche es gleich noch einmal.'); return; }
  if (info.kind === 'grammatik') return openActivity(id, sub);
  if (TESTS[id] && TESTS[id].type === 'eingangstest') return zeigeEinstufungAnsehen(id, sub);
  return startTest(id, name, sub);
}
async function ansehenTestFuellen(testId, name) {
  const sub = testAnsehen;
  nurAnsehenModus('view-test', true, sub);
  let payload = null;
  if (sub.felderAntworten) payload = { kind: 'abschluss', felder: sub.felderAntworten };
  else if (sub.raState) {
    const ra = JSON.parse(JSON.stringify(sub.raState));
    ['teil1', 'teil2', 'teil3', 'teil4'].forEach(k => { ra[k] = ra[k] || {}; });
    const roh = {};
    (sub.teil3 || []).forEach(s => { if (s && s.num != null && !ra.teil3[s.num] && s.satz && !s.leer) roh[s.num] = s.satz; });   // ältere Abgaben
    payload = { kind: 'normal', testVersion: sub.testVersion || 1, testState: ra, teil3Rohtext: roh };
  }
  if (payload) await restoreTestProgressIfAny(testId, name, payload);
  if (testAnsehen !== sub) return;   // inzwischen etwas anderes geöffnet
  ansehenSperren('#view-test .wrap');
}
function ansehenGrammatikFuellen(a) {
  const sub = grammatikAnsehen;
  nurAnsehenModus('view-activity', true, sub);
  let ra = sub.raState;
  if (!ra) {   // ältere Abgaben: aus den Einzelergebnissen
    ra = {};
    (sub.teilDetails || []).forEach(d => { if (d.punktNr != null && d.itemIdx != null) (ra[d.punktNr] = ra[d.punktNr] || [])[d.itemIdx] = /^\((keine Antwort|im Heft)\)$/.test(d.antwort) ? '' : d.antwort; });
  }
  a.punkte.forEach((p, pi) => (ra[p.nr] || []).forEach((wert, ii) => {
    const el = document.querySelector(`#actBody .gb-input[data-key="gb-${pi}-${ii}"]`);
    if (el && wert) { el.value = wert; if (el.closest('.wo-feld')) wortkartenAusWert(el); }
  }));
  ansehenSperren('#view-activity .wrap');
}
// Einstufungstest: Fragen werden je Runde zufällig gezogen -> die abgegebenen Fragen mit den eigenen Antworten als Liste
function zeigeEinstufungAnsehen(id, sub) {
  const body = document.getElementById('ergBody');
  document.getElementById('ergTitel').textContent = TESTS[id].title || 'Einstufungstest';
  document.getElementById('ergSub').textContent = sub.timestamp ? 'Abgegeben am ' + new Date(sub.timestamp).toLocaleDateString('de-DE') : '';
  setzeKopfzeile('view-ergebnis', id);
  let h = `<div class="ansehen-hinweis"><strong>Nur ansehen.</strong> Das waren deine Fragen und deine Antworten. Hier kannst du nichts ändern.</div>`;
  (sub.bereichsErgebnisse || []).forEach(b => {
    if (!b || !(b.details || []).length) return;
    h += `<h3 class="erg-h">${escapeHtml(b.name || '')}</h3>`;
    b.details.forEach(d => { h += `<div class="erg-fehler ansehen-frage"><div>${escapeHtml(d.frage || '')}</div><div class="erg-deine">Deine Antwort: ${zitat(d.antwort || '')}</div></div>`; });
  });
  body.innerHTML = h;
  showView('view-ergebnis');
}

// ---------------- MELDEKNOPF „Wort in meiner Sprache ist falsch“ (Lukas 12.11.2026) ----------------
// Die Meldung geht still über den Postausgang (kommt auch nach, wenn das Internet weg war) als uebmeldung:<zeit>:<kind>.
// Die Lehrkraft sieht alle Meldungen gesammelt in der Klassenübersicht und prüft die Übersetzungen danach.
// Meldeknopf auch bei Erklärungen und Korrektur-Karten (Merkliste 14.11.2026, Punkt 8): ein Knopf je Sprache, Klick meldet still im Hintergrund.
function uebMeldenKnopf(wort, sp, text) {
  const schon = uebGemeldet(wort, sp);
  return `<p class="ueb-melden-zeile"><span class="vok-fehlt">Übersetzung noch nicht geprüft.</span> <button type="button" class="btn small secondary ueb-melden" data-wort="${escapeHtml(wort)}" data-sp="${sp}" data-text="${escapeHtml(String(text || '').slice(0, 300))}"${schon ? ' disabled' : ''}>${schon ? '✓ Gemeldet. Danke!' : 'Übersetzung ist falsch'}</button></p>`;
}
document.addEventListener('click', e => {
  const k = e.target && e.target.closest ? e.target.closest('.ueb-melden') : null;
  if (!k || k.disabled) return;
  meldeUebersetzung({ id: currentActivityId || currentTestId || '' }, k.getAttribute('data-wort'), k.getAttribute('data-sp'), k.getAttribute('data-text'));
  k.disabled = true; k.textContent = '✓ Gemeldet. Danke!';
});
function uebGemeldetSet() { try { return JSON.parse(localStorage.getItem('daz_uebgemeldet') || '[]'); } catch (e) { return []; } }
function uebGemeldet(wort, sp) { return uebGemeldetSet().indexOf(sp + '|' + wort) >= 0; }
function meldeUebersetzung(b, wort, sp, text) {
  if (uebGemeldet(wort, sp)) return;
  try { localStorage.setItem('daz_uebgemeldet', JSON.stringify(uebGemeldetSet().concat([sp + '|' + wort]))); } catch (e) { /* egal */ }
  const name = currentActivityName || (typeof currentStudentName !== 'undefined' && currentStudentName) || ((document.getElementById('startName') || {}).value || '').trim();   // auch in Tests/Karten (14.11.)
  try {
    imHintergrundSenden([{ key: `uebmeldung:${Date.now()}:${slug(name)}`, value: JSON.stringify({ wort, sprache: sp, spracheName: SPRACHEN[sp] || sp,
      text: text || '', blatt: (b && b.id) || '', name, am: new Date().toISOString() }) }]);
  } catch (e) { /* Speicher nicht verfügbar */ }
}

// ---- Sprungleiste (Gesamt-Prüfung 5.2, Lukas 15.11.2026) ----
function baueSprungleiste() {
  const bar = document.querySelector('#view-test .progress-bar'); if (!bar) return;
  let nav = document.getElementById('sprungLeiste');
  if (!nav) { nav = document.createElement('nav'); nav.id = 'sprungLeiste'; nav.className = 'sprung-leiste'; nav.setAttribute('aria-label', 'Zu einem Teil springen'); bar.appendChild(nav); }
  const ziele = [], abs = document.getElementById('abschlussSec');
  if (abs && !abs.classList.contains('hidden')) abs.querySelectorAll('h2.auftrag-nr').forEach((h, i) => ziele.push([String(i + 1), h]));
  else ['teil1sec', 'teil2sec', 'teil3sec', 'teil4sec'].forEach((id, i) => { const s = document.getElementById(id); if (s && !s.classList.contains('hidden')) ziele.push([String(i + 1), s]); });
  nav.innerHTML = ''; nav.hidden = ziele.length < 2;
  if (nav.hidden) return;
  nav.insertAdjacentHTML('beforeend', `<span class="sprung-wort">${abs && !abs.classList.contains('hidden') ? 'Aufgabe' : 'Teil'}</span>`);
  ziele.forEach(([t, el]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'sprung-knopf'; b.textContent = t;
    b.addEventListener('click', () => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - bar.offsetHeight - 8, behavior: 'smooth' }));
    nav.appendChild(b);
  });
}

// ---- Parallelsätze in der Grammatik-Wiederholung (15.11.2026) ----
function mitParallelsaetzen(a, id, wdh) {
  const P = (window.PARALLEL || {})[id];
  if (!P || !wdh || !wdh.teilweise) return a;
  let n = 0;
  const punkte = a.punkte.map(p => {
    const g = (wdh.gesperrt || {})[p.nr];
    if (g === true) return p;
    const items = p.uebung.items.map((it, ii) => {
      const varianten = [].concat(P[p.nr + ':' + ii] || []);
      if (!varianten.length || istGesperrt(g, ii)) return it;
      // Gestuft (15.11.2026): Original -> Parallelsatz 1 -> Parallelsatz 2 -> wieder Original. Stufe aus der letzten Abgabe.
      const alt = (wdh.vorher || []).find(d => d.punktNr === p.nr && d.itemIdx === ii);
      const vorStufe = alt && alt.parallel ? (alt.parallel === true ? 1 : Number(alt.parallel)) : 0;
      const stufe = (vorStufe + 1) % (varianten.length + 1);
      if (!stufe) return it;
      const x = varianten[stufe - 1];
      n++;
      const neu = Object.assign({}, it, { frage: x.frage, antwort: x.antwort, parallel: stufe });
      ['optionen', 'woerter', 'anfang'].forEach(k => { if (k in x) neu[k] = x[k]; });
      return neu;
    });
    return Object.assign({}, p, { uebung: Object.assign({}, p.uebung, { items }) });
  });
  if (!n) return a;
  wdh.hinweis = (wdh.hinweis || '') + `<p class="hint auftrag">Du bekommst ${n === 1 ? 'einen neuen Satz' : n + ' neue Sätze'} zur gleichen Regel. Lies die Erklärung noch einmal genau.</p>`;
  return Object.assign({}, a, { punkte });
}


// ---------------- FREITAG: „MEINE WOCHE“ (Lukas 03.12.2026) ----------------
// Jeden Freitag in Lukas' Stunde (11:50–12:50) schreibt jedes Kind ZUERST über seine Woche: erst frei in seiner Sprache,
// dann auf Deutsch noch einmal frei mit eigenen Worten (keine Übersetzung; Reihenfolge Lukas 04.12.2026). Gleiche Leitfragen für alle; die Fragen lassen sich in der Sprache des Kindes
// anzeigen. Solange der Text nicht abgegeben ist, kann das Kind nichts anderes öffnen. Nach der Stunde ist das Feld weg.
// Keine Bewertung, keine Mindestlänge. Gespeichert: wochentext:<JJJJ-MM-TT>:<kind> (Lukas holt die Texte mit
// wochentexte_abrufen.py). Entwurf: sofort auf dem Gerät + alle 5 s als wochenentwurf:<datum>:<kind> (WLAN reißt ab).
// Knopf „Mein Wochenbericht“ auf der Startseite (immer): letzter Freitag schreiben/weiterschreiben/bearbeiten (08.12.).
// Ausprobieren außerhalb der Stunde: index.html?wochetest (Lukas, Prüfkonto) — Test-Umgebung: window.WOCHE_JETZT.
const WOCHE = { tag: 5, von: [11, 50], bis: [12, 50] };   // Freitag, Stunde von Lukas (Ende 12:50 laut Lukas 15.12.2026)
const WOCHE_TEXTE = {
  de: { intro: 'Es ist Freitag. Schreibe zuerst über deine Woche. Danach geht es weiter.',
    fragen: ['Was hast du diese Woche gemacht?', 'Was hat dir Spaß gemacht?', 'Was hat dir keinen Spaß gemacht?',
      'Was hast du in deiner Freizeit gemacht? (Hobby, Sport, Musik …)', 'Wen hast du getroffen?',
      'Was war in der Schule gut? Was war schwer?', 'Worauf freust du dich am Wochenende?', 'Was nimmst du dir für die nächste Woche vor?'],
    hinweis: 'Du musst nicht alle Fragen beantworten.', deutsch: 'Schreibe jetzt auf Deutsch. Übersetze nicht: Schreibe noch einmal ganz frei mit eigenen Worten.',
    sprache: 'Schreibe in deiner Sprache, was du willst.' },
  ar: { intro: 'اليوم الجمعة. اكتب أولاً عن أسبوعك. بعد ذلك تكمل.',
    fragen: ['ماذا فعلت هذا الأسبوع؟', 'ما الذي استمتعت به؟', 'ما الذي لم تستمتع به؟', 'ماذا فعلت في وقت فراغك؟ (هواية، رياضة، موسيقى …)',
      'من قابلت؟', 'ما الذي كان جيدًا في المدرسة؟ ما الذي كان صعبًا؟', 'بماذا تتطلع في عطلة نهاية الأسبوع؟', 'ماذا تنوي أن تفعل في الأسبوع القادم؟'],
    hinweis: 'لا يجب أن تجيب عن كل الأسئلة.', deutsch: 'اكتب الآن بالألمانية. لا تترجم: اكتب مرة أخرى بحرية تامة وبكلماتك الخاصة.', sprache: 'اكتب بلغتك ما تريد.' },
  uk: { intro: 'Сьогодні п’ятниця. Спочатку напиши про свій тиждень. Потім можна працювати далі.',
    fragen: ['Що ти робив/робила цього тижня?', 'Що тобі сподобалося?', 'Що тобі не сподобалося?', 'Що ти робив/робила у вільний час? (хобі, спорт, музика …)',
      'З ким ти зустрічався/зустрічалася?', 'Що було добре в школі? Що було важко?', 'Чого ти чекаєш на вихідних?', 'Що ти плануєш на наступний тиждень?'],
    hinweis: 'Не обов’язково відповідати на всі питання.', deutsch: 'Тепер напиши німецькою. Не перекладай: напиши ще раз зовсім вільно, своїми словами.', sprache: 'Напиши своєю мовою, що хочеш.' },
  ru: { intro: 'Сегодня пятница. Сначала напиши о своей неделе. Потом можно работать дальше.',
    fragen: ['Что ты делал(а) на этой неделе?', 'Что тебе понравилось?', 'Что тебе не понравилось?', 'Что ты делал(а) в свободное время? (хобби, спорт, музыка …)',
      'С кем ты встречался (встречалась)?', 'Что было хорошо в школе? Что было трудно?', 'Чего ты ждёшь на выходных?', 'Что ты планируешь на следующую неделю?'],
    hinweis: 'Не обязательно отвечать на все вопросы.', deutsch: 'Теперь напиши по-немецки. Не переводи: напиши ещё раз совсем свободно, своими словами.', sprache: 'Напиши на своём языке, что хочешь.' },
  tr: { intro: 'Bugün cuma. Önce haftanı anlat. Sonra devam edersin.',
    fragen: ['Bu hafta ne yaptın?', 'Ne hoşuna gitti?', 'Ne hoşuna gitmedi?', 'Boş zamanında ne yaptın? (hobi, spor, müzik …)',
      'Kiminle buluştun?', 'Okulda ne iyiydi? Ne zordu?', 'Hafta sonu neyi dört gözle bekliyorsun?', 'Gelecek hafta için ne planlıyorsun?'],
    hinweis: 'Bütün sorulara cevap vermek zorunda değilsin.', deutsch: 'Şimdi Almanca yaz. Çeviri yapma: bir kez daha tamamen serbestçe, kendi kelimelerinle yaz.', sprache: 'Kendi dilinde istediğini yaz.' },
  fa: { intro: 'امروز جمعه است. اول درباره‌ی هفته‌ات بنویس. بعد ادامه می‌دهی.',
    fragen: ['این هفته چه کار کردی؟', 'از چه چیزی لذت بردی؟', 'از چه چیزی خوشت نیامد؟', 'در وقت آزادت چه کار کردی؟ (سرگرمی، ورزش، موسیقی …)',
      'چه کسی را دیدی؟', 'در مدرسه چه چیزی خوب بود؟ چه چیزی سخت بود؟', 'برای آخر هفته منتظر چه چیزی هستی؟', 'برای هفته‌ی بعد چه برنامه‌ای داری؟'],
    hinweis: 'لازم نیست به همه‌ی سؤال‌ها جواب بدهی.', deutsch: 'حالا به آلمانی بنویس. ترجمه نکن: دوباره کاملاً آزادانه و با کلمات خودت بنویس.', sprache: 'به زبان خودت هر چه می‌خواهی بنویس.' },
  sq: { intro: 'Sot është e premte. Fillimisht shkruaj për javën tënde. Pastaj vazhdon.',
    fragen: ['Çfarë bëre këtë javë?', 'Çfarë të pëlqeu?', 'Çfarë nuk të pëlqeu?', 'Çfarë bëre në kohën e lirë? (hobi, sport, muzikë …)',
      'Me kë u takove?', 'Çfarë ishte mirë në shkollë? Çfarë ishte e vështirë?', 'Çfarë pret me padurim për fundjavën?', 'Çfarë planifikon për javën e ardhshme?'],
    hinweis: 'Nuk duhet t’u përgjigjesh të gjitha pyetjeve.', deutsch: 'Tani shkruaj në gjermanisht. Mos përkthe: shkruaj përsëri krejt lirshëm, me fjalët e tua.', sprache: 'Shkruaj në gjuhën tënde çfarë të duash.' },
  bg: { intro: 'Днес е петък. Първо пиши за своята седмица. След това продължаваш.',
    fragen: ['Какво прави тази седмица?', 'Какво ти хареса?', 'Какво не ти хареса?', 'Какво прави в свободното си време? (хоби, спорт, музика …)',
      'С кого се срещна?', 'Какво беше хубаво в училище? Какво беше трудно?', 'Какво очакваш с нетърпение през уикенда?', 'Какво си планираш за следващата седмица?'],
    hinweis: 'Не е нужно да отговаряш на всички въпроси.', deutsch: 'Сега пиши на немски. Не превеждай: пиши отново съвсем свободно, със свои думи.', sprache: 'Пиши на своя език каквото искаш.' },
  es: { intro: 'Hoy es viernes. Primero escribe sobre tu semana. Después sigues.',
    fragen: ['¿Qué hiciste esta semana?', '¿Qué te gustó?', '¿Qué no te gustó?', '¿Qué hiciste en tu tiempo libre? (hobby, deporte, música …)',
      '¿Con quién te encontraste?', '¿Qué fue bien en el colegio? ¿Qué fue difícil?', '¿Qué te hace ilusión para el fin de semana?', '¿Qué te propones para la próxima semana?'],
    hinweis: 'No tienes que contestar todas las preguntas.', deutsch: 'Ahora escribe en alemán. No traduzcas: escribe otra vez libremente, con tus propias palabras.', sprache: 'Escribe en tu idioma lo que quieras.' },
  so: { intro: 'Maanta waa Jimce. Marka hore wax ka qor toddobaadkaaga. Kadib waad sii wadaysaa.',
    fragen: ['Maxaad samaysay toddobaadkan?', 'Maxaad jeclaatay?', 'Maxaadan jeclaan?', 'Maxaad samaysay waqtigaaga firaaqada ah? (hiwaayad, isboorti, muusig …)',
      'Yaad la kulantay?', 'Maxaa iskuulka ku fiicnaa? Maxaa adkaa?', 'Maxaad sugaysaa dhammaadka toddobaadka?', 'Maxaad u qorshaynaysaa toddobaadka soo socda?'],
    hinweis: 'Uma baahnid inaad dhammaan su’aalaha ka jawaabto.', deutsch: 'Hadda ku qor Jarmal. Ha turjumin: mar kale si xor ah ugu qor erayadaada.', sprache: 'Ku qor luqaddaada waxaad rabto.' },
  am: { intro: 'ዛሬ አርብ ነው። በመጀመሪያ ስለ ሳምንትህ ጻፍ። ከዚያ ትቀጥላለህ።',
    fragen: ['በዚህ ሳምንት ምን አደረግህ?', 'ምን አስደሰተህ?', 'ምን አላስደሰተህም?', 'በትርፍ ጊዜህ ምን አደረግህ? (የትርፍ ጊዜ ማሳለፊያ፣ ስፖርት፣ ሙዚቃ …)',
      'ከማን ጋር ተገናኘህ?', 'በትምህርት ቤት ምን ጥሩ ነበር? ምን ከባድ ነበር?', 'ቅዳሜና እሁድ ምን ትጠብቃለህ?', 'ለሚቀጥለው ሳምንት ምን አቅደሃል?'],
    hinweis: 'ሁሉንም ጥያቄዎች መመለስ የለብህም።', deutsch: 'አሁን በጀርመንኛ ጻፍ። አትተርጉም፤ እንደገና በነጻነት በራስህ ቃላት ጻፍ።', sprache: 'በራስህ ቋንቋ የፈለግከውን ጻፍ።' },
  ti: { intro: 'ሎሚ ዓርቢ እዩ። መጀመርታ ብዛዕባ ሰሙንካ ጽሓፍ። ድሕሪኡ ትቕጽል።',
    fragen: ['ኣብዚ ሰሙን እዚ እንታይ ገበርካ?', 'እንታይ ኣሕጎሰካ?', 'እንታይ ኣይኣሕጎሰካን?', 'ኣብ ናጻ ግዜኻ እንታይ ገበርካ? (ሆቢ፣ ስፖርት፣ ሙዚቃ …)',
      'ምስ መን ተራኺብካ?', 'ኣብ ቤት ትምህርቲ እንታይ ጽቡቕ ነይሩ? እንታይ ከቢድ ነይሩ?', 'ኣብ ቀዳመ-ሰንበት እንታይ ትጽበ?', 'ንዚመጽእ ሰሙን እንታይ መደብ ኣለካ?'],
    hinweis: 'ንኹሉ ሕቶታት ክትምልስ ኣየድልየካን።', deutsch: 'ሕጂ ብጀርመንኛ ጽሓፍ። ኣይትተርጉም፡ ደጊምካ ብናጽነት ብናትካ ቃላት ጽሓፍ።', sprache: 'ብቋንቋኻ ዝደለኻዮ ጽሓፍ።' },
  ku: { intro: 'ئەمڕۆ هەینییە. سەرەتا دەربارەی هەفتەکەت بنووسە. دواتر بەردەوام دەبیت.',
    fragen: ['ئەم هەفتەیە چیت کرد؟', 'چی دڵخۆشی کردیت؟', 'چی دڵخۆشی نەکردیت؟', 'لە کاتی بەتاڵیتدا چیت کرد؟ (خولیا، وەرزش، مۆسیقا …)',
      'کێت بینی؟', 'لە قوتابخانە چی باش بوو؟ چی قورس بوو؟', 'چاوەڕێی چی دەکەیت لە کۆتایی هەفتەدا؟', 'بۆ هەفتەی داهاتوو چی پلان دەکەیت؟'],
    hinweis: 'پێویست ناکات وەڵامی هەموو پرسیارەکان بدەیتەوە.', deutsch: 'ئێستا بە ئەڵمانی بنووسە. وەرمەگێڕە: دووبارە بە ئازادی و بە وشەکانی خۆت بنووسە.', sprache: 'بە زمانی خۆت ئەوەی دەتەوێت بنووسە.' },
};

function wocheJetzt() { return window.WOCHE_JETZT ? new Date(window.WOCHE_JETZT) : new Date(); }
function wocheTestModus() { try { return /[?&]wochetest\b/.test(location.search); } catch (e) { return false; } }
function wocheAktiv() {
  if (wocheTestModus()) return true;
  const d = wocheJetzt(), m = d.getHours() * 60 + d.getMinutes();
  return d.getDay() === WOCHE.tag && m >= WOCHE.von[0] * 60 + WOCHE.von[1] && m < WOCHE.bis[0] * 60 + WOCHE.bis[1];
}
function wocheDatum() { const d = wocheJetzt(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
// Bezugs-Freitag für den Knopf auf der Startseite: der letzte Freitag (heute, wenn heute Freitag ist). Wer am Freitag
// gefehlt hat, schreibt am Montag noch für diesen Freitag (Lukas 08.12.2026).
function wocheBezugsDatum() {
  const d = wocheJetzt(); d.setDate(d.getDate() - ((d.getDay() - WOCHE.tag + 7) % 7));
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function wocheDatumText(datum) { const t = datum.split('-'); return 'Freitag, ' + t[2] + '.' + t[1] + '.'; }
const wocheStand = { sl: '', abgegeben: new Set(), entwurf: {}, texte: {}, chats: {}, frei: false };   // aus schuelerStand: Abgaben (mit Text), Server-Entwürfe, Befreiung

// Dieselbe Anfrage wie die Startseite (schuelerStand liefert alles, was auf :<kind> endet) — keine Extra-Anfrage
const _ladeSchuelerStandOhneWoche = ladeSchuelerStand;
ladeSchuelerStand = async function (sl) {
  const r = await _ladeSchuelerStandOhneWoche(sl);
  if (r[1] && r[1].status === 'fulfilled') {
    const ab = new Set(), ent = {}, texte = {}, chats = {}; let frei = false;
    ((r[1].value && r[1].value.items) || []).forEach(({ key, value }) => {
      const t = String(key).split(':');
      if (t.length < 3 || t[2] !== sl) return;
      if (t[0] === 'wochentext') { ab.add(t[1]); try { texte[t[1]] = JSON.parse(value); } catch (e) { /* egal */ } }
      else if (t[0] === 'wochenentwurf' && value) { try { ent[t[1]] = JSON.parse(value); } catch (e) { /* egal */ } }
      else if (t[0] === 'wochefrei' && t[1] === 'immer' && value) { try { frei = JSON.parse(value).frei === true; } catch (e) { /* egal */ } }
      else if (t[0] === 'wochenchat' && value) { try { const c = JSON.parse(value); if (c && Array.isArray(c.nachrichten)) chats[t[1]] = c; } catch (e) { /* egal */ } }
    });
    wocheStand.sl = sl; wocheStand.abgegeben = ab; wocheStand.entwurf = ent; wocheStand.texte = texte; wocheStand.chats = chats; wocheStand.frei = frei;
  }
  return r;
};
function wocheFertigAufGeraet() { try { return JSON.parse(localStorage.getItem('daz_woche_fertig') || '[]'); } catch (e) { return []; } }
function wocheAbgegeben(sl, datum) {
  const key = 'wochentext:' + datum + ':' + sl;
  if (wocheStand.sl === sl && wocheStand.abgegeben.has(datum)) return true;
  if (wocheFertigAufGeraet().indexOf(key) >= 0) return true;   // schon abgeschickt (evtl. noch im Postausgang)
  return postausgang().some(x => x.items.some(it => it.key === key));
}
function wocheEntwurfKey(sl, datum) { return 'woche:' + datum + ':' + sl; }   // auf dem Gerät (lokalSichern)
// Stand eines Freitags: neuester von Gerät-Entwurf, Server-Entwurf und abgeschicktem Text
function wocheStandFuer(sl, datum) {
  const lokal = lokalLesen(wocheEntwurfKey(sl, datum)), server = wocheStand.sl === sl ? wocheStand.entwurf[datum] : null;
  const ab = wocheStand.sl === sl && wocheStand.texte[datum] ? Object.assign({ gespeichertAm: wocheStand.texte[datum].bearbeitetAm || wocheStand.texte[datum].abgegebenAm }, wocheStand.texte[datum]) : null;
  return neuererEntwurf(neuererEntwurf(lokal, server), ab);
}
// Befreit vom Freitagsbericht (Lukas 18.12.2026): wochefrei:immer:<kind> = { frei: true }, setzt die Lehrkraft unter
// „Wochenberichte“. Das Kind wird in der Stunde nicht gesperrt; schreiben kann es freiwillig über den Knopf.
function wocheBefreit(sl) { return wocheStand.sl === sl && wocheStand.frei; }
// Ist JETZT die Wochen-Aufgabe dran? (Name gewählt, Stand geladen, Stunde läuft, noch nicht abgegeben, nicht befreit)
function wocheOffen() {
  const name = document.getElementById('startName').value.trim();
  if (!name || !progressCache.loaded || progressCache.name !== name) return false;
  return wocheAktiv() && !wocheBefreit(slug(name)) && !wocheAbgegeben(slug(name), wocheDatum());
}
function wocheSperre() { return wocheOffen() && !istPruefkonto(document.getElementById('startName').value.trim()); }

// wocheManuell = Datum, wenn das Kind den Bericht über den Knopf geöffnet hat (jederzeit, nicht gesperrt)
let wocheDanke = false, wocheFormDatum = null, wocheManuell = null;
const _renderJetztDranOhneWoche = renderJetztDran;
renderJetztDran = function () {
  const name = document.getElementById('startName').value.trim();
  if (!name || !progressCache.loaded || progressCache.name !== name) { wocheManuell = null; wocheFormDatum = null; wocheChatOffen = null; return _renderJetztDranOhneWoche.apply(this, arguments); }
  const f = document.getElementById('wocheForm');   // Stunde vorbei, aber das Kind schreibt noch: Formular bleibt bis zum Abschicken
  const schreibtNoch = f && wocheFormDatum && !wocheAbgegeben(slug(name), wocheFormDatum) && [...f.querySelectorAll('textarea')].some(t => t.value.trim());
  if (wocheOffen() || (schreibtNoch && !wocheManuell)) {
    if (!istPruefkonto(name)) return renderWocheKarte(jetztDranBereich(), name, true, wocheFormDatum || wocheDatum());
    _renderJetztDranOhneWoche.apply(this, arguments);   // Prüfkonto: Karte zum Ausprobieren oben, nichts gesperrt
    const box = document.createElement('div'); jetztDranBereich().insertBefore(box, jetztDranBereich().firstChild);
    return renderWocheKarte(box, name, false, wocheDatum());
  }
  if (wocheChatOffen) return renderWocheChat(jetztDranBereich(), name, wocheChatOffen);
  if (wocheManuell) return renderWocheKarte(jetztDranBereich(), name, false, wocheManuell);
  wocheFormDatum = null;
  _renderJetztDranOhneWoche.apply(this, arguments);
  wocheKnopfEinfuegen(name);
  wocheChatsEinfuegen(name);
  if (wocheDanke) {
    wocheDanke = false;
    const el = jetztDranBereich(), d = document.createElement('div');
    d.className = 'jetzt-post woche-danke'; d.textContent = 'Danke! Dein Text über deine Woche ist gespeichert.';
    el.insertBefore(d, el.firstChild);
  }
};
// Knopf auf der Startseite (immer da, auch nach Neuladen): letzter Freitag — schreiben, weiterschreiben oder bearbeiten
function wocheKnopfEinfuegen(name) {
  if (istPruefkonto(name) && !wocheTestModus()) return;
  const el = jetztDranBereich(), sl = slug(name), datum = wocheBezugsDatum();
  const ab = wocheAbgegeben(sl, datum), st = wocheStandFuer(sl, datum);
  const angefangen = !ab && st && ((st.deutsch || '').trim() || (st.muttersprache || '').trim());
  const knopfText = ab ? 'Ansehen und bearbeiten' : angefangen ? 'Weiterschreiben' : 'Schreiben';
  const zustand = ab ? 'Abgeschickt. Du kannst ihn noch ändern.' : angefangen ? 'Angefangen, noch nicht abgeschickt.' : 'Noch nicht geschrieben.';
  const box = document.createElement('div'); box.className = 'jetzt-extra woche-knopf-box';
  box.innerHTML = `<div class="jetzt-extra-kopf">Mein Wochenbericht · ${escapeHtml(wocheDatumText(datum))}</div>
    <div class="jetzt-extra-zeile">${escapeHtml(zustand)} <button type="button" class="btn small ${ab ? 'secondary' : ''}" id="wocheOeffnen">${knopfText}</button></div>`;
  const vor = document.getElementById('jetztAlles');
  el.insertBefore(box, vor && vor.parentNode === el ? vor : null);
  box.querySelector('#wocheOeffnen').addEventListener('click', () => { wocheManuell = datum; wocheFormDatum = null; renderJetztDran(); window.scrollTo(0, 0); });
}
// Während der Stunde kann ein Kind ohne Wochentext nichts anderes öffnen (auch nicht über „Alle Lerninhalte“)
const _startTestOhneWoche = startTest, _openActivityOhneWoche = openActivity;
startTest = function () { if (wocheSperre()) { showView('view-start'); renderJetztDran(); return; } return _startTestOhneWoche.apply(this, arguments); };
openActivity = function () { if (wocheSperre()) { showView('view-start'); renderJetztDran(); return; } return _openActivityOhneWoche.apply(this, arguments); };

function renderWocheKarte(el, name, gesperrt, datum) {
  const sl = slug(name);
  // Steht das Formular schon (Kind schreibt gerade), nicht neu zeichnen — sonst springt der Cursor
  if (gesperrt) { const alles = document.getElementById('allesBereich'); if (alles) alles.classList.add('hidden'); }   // auch eine vorher aufgeklappte Liste
  if (el.querySelector && el.querySelector('#wocheForm') && wocheFormDatum === datum) return;
  wocheFormDatum = datum;
  const e = wocheStandFuer(sl, datum) || {};
  const warAb = wocheAbgegeben(sl, datum);
  const sp = meineSprachen(), D = WOCHE_TEXTE.de;
  const spWahl = e.sprache && SPRACHEN[e.sprache] ? e.sprache : sp[0] || '';
  const ueb = k => (WOCHE_TEXTE[k] ? `<span class="woche-ueb" dir="auto" lang="${k}">` : '');
  const uebZeile = (feld, i) => sp.filter(k => WOCHE_TEXTE[k]).map(k => `${ueb(k)}${escapeHtml(i == null ? WOCHE_TEXTE[k][feld] : WOCHE_TEXTE[k][feld][i])}${UNGEPRUEFT.indexOf(k) >= 0 ? ' <span class="vok-fehlt">(noch nicht geprüft)</span>' : ''}</span>`).join('');
  const intro = wocheManuell ? 'Schreibe über deine Woche bis ' + wocheDatumText(datum) + '.' : D.intro;
  el.innerHTML = `<section class="jetzt-karte woche-karte" aria-label="Meine Woche" id="wocheForm">
    <h2 class="jetzt-titel">Meine Woche</h2>
    <div class="jetzt-wo">${escapeHtml(wocheDatumText(datum))}${warAb ? ' · schon abgeschickt, du kannst ihn ändern' : ''}</div>
    <p class="jetzt-text">${escapeHtml(intro)}${wocheManuell ? '' : uebZeile('intro')}</p>
    ${sp.some(k => WOCHE_TEXTE[k]) ? '<button type="button" class="btn small secondary" id="wocheUebKnopf" aria-pressed="false">Fragen in meiner Sprache zeigen</button>'
      : '<label class="vok-wahl">Fragen in meiner Sprache: <select id="wocheSpWahl"><option value="">—</option>' + Object.keys(SPRACHEN).map(k => `<option value="${k}">${SPRACHEN[k]}</option>`).join('') + '</select></label>'}
    <ol class="woche-fragen">${D.fragen.map((f, i) => `<li><span>${escapeHtml(f)}</span>${uebZeile('fragen', i)}</li>`).join('')}</ol>
    <p class="hint">${escapeHtml(D.hinweis)}${uebZeile('hinweis')}</p>
    <label class="woche-feld"><span class="woche-lab">1. In meiner Sprache${spWahl ? ' (' + SPRACHEN[spWahl] + ')' : ''}</span><span class="woche-auftrag">${escapeHtml(D.sprache)}${uebZeile('sprache')}</span>
      <textarea id="wocheMs" rows="8" dir="auto" autocomplete="off" spellcheck="false">${escapeHtml(e.muttersprache || '')}</textarea></label>
    ${spWahl ? '' : '<label class="vok-wahl">Meine Sprache: <select id="wocheMsSprache"><option value="">—</option>' + Object.keys(SPRACHEN).map(k => `<option value="${k}">${SPRACHEN[k]}</option>`).concat('<option value="andere">andere Sprache</option>').join('') + '</select></label>'}
    <label class="woche-feld"><span class="woche-lab">2. Auf Deutsch</span><span class="woche-auftrag">${escapeHtml(D.deutsch)}${uebZeile('deutsch')}</span>
      <textarea id="wocheDe" rows="8" dir="auto" lang="de" autocomplete="off" spellcheck="false">${escapeHtml(e.deutsch || '')}</textarea></label>
    <p class="woche-gesichert" id="wocheGesichert" aria-live="polite"></p>
    <p class="woche-meldung" id="wocheMeldung" role="status"></p>
    <button type="button" class="btn jetzt-los" id="wocheSenden">${warAb ? 'Änderung abschicken' : 'Abschicken'}</button>
    ${gesperrt ? '<p class="hint">Danach kannst du mit deinen anderen Aufgaben weitermachen.</p>'
      : wocheManuell ? '<button type="button" class="btn small secondary" id="wocheZurueck">Zurück (dein Text bleibt gespeichert)</button>'
      : '<p class="hint">Prüfkonto: Die Kinder sehen nur diese Karte, bis sie abgeschickt haben.</p>'}
  </section>`;
  const form = el.querySelector('#wocheForm');
  form.dataset.gesendet = (wocheAutosaveText(form, spWahl));   // was schon gespeichert ist, nicht noch einmal senden
  const knopf = form.querySelector('#wocheUebKnopf');
  if (knopf) knopf.addEventListener('click', () => { const an = form.classList.toggle('woche-ueb-an'); knopf.setAttribute('aria-pressed', an ? 'true' : 'false'); knopf.textContent = an ? 'Fragen nur auf Deutsch' : 'Fragen in meiner Sprache zeigen'; });
  const spSel = form.querySelector('#wocheSpWahl');
  if (spSel) spSel.addEventListener('change', () => { try { localStorage.setItem('daz_sprache', spSel.value); } catch (x) { /* egal */ } wocheEntwurfSichern(sl, datum, form); wocheFormDatum = null; renderWocheKarte(el, name, gesperrt, datum); const f = el.querySelector('#wocheForm'); if (f && spSel.value) f.classList.add('woche-ueb-an'); });
  form.addEventListener('input', () => { wocheEntwurfSichern(sl, datum, form); wocheAutosavePlanen(sl, datum, form); });
  form.querySelector('#wocheSenden').addEventListener('click', () => wocheAbschicken(name, sl, datum, form, spWahl, warAb));
  const zur = form.querySelector('#wocheZurueck');
  if (zur) zur.addEventListener('click', () => { wocheAutosaveJetzt(sl, datum, form); wocheManuell = null; wocheFormDatum = null; renderJetztDran(); });
}
function wocheWerte(form, spWahl) {
  const msSel = form.querySelector('#wocheMsSprache');
  return { deutsch: form.querySelector('#wocheDe').value, muttersprache: form.querySelector('#wocheMs').value,
    sprache: spWahl || (msSel && msSel.value) || '', gespeichertAm: new Date().toISOString() };
}
function wocheAutosaveText(form, spWahl) { const w = wocheWerte(form, spWahl); return w.muttersprache + '\u0000' + w.deutsch + '\u0000' + w.sprache; }
function wocheEntwurfSichern(sl, datum, form) { lokalSichern(wocheEntwurfKey(sl, datum), wocheWerte(form, meineSprachen()[0] || '')); }
// Zwischenspeichern (Lukas 08.12.2026: „alle paar Sekunden, falls was abstürzt“): auf dem Gerät bei jedem Tastendruck,
// ans Apps Script spätestens WOCHE_AUTOSAVE_MS nach der letzten Änderung — nur wenn sich etwas geändert hat und keine
// Anfrage mehr unterwegs ist. Dazu beim Verlassen (Zurück, App wechseln, Seite schließen).
const WOCHE_AUTOSAVE_MS = 5000;
const wocheAutosave = { timer: null, laeuft: false };
function wocheAutosavePlanen(sl, datum, form) {
  if (wocheAutosave.timer) return;
  wocheAutosave.timer = setTimeout(() => { wocheAutosave.timer = null; wocheAutosaveJetzt(sl, datum, form); }, WOCHE_AUTOSAVE_MS);
}
function wocheAutosaveJetzt(sl, datum, form) {
  clearTimeout(wocheAutosave.timer); wocheAutosave.timer = null;
  if (!form.isConnected || form.dataset.abgeschickt === '1') return;
  const spWahl = meineSprachen()[0] || '', text = wocheAutosaveText(form, spWahl);
  if (text === form.dataset.gesendet) return;
  if (wocheAutosave.laeuft) { wocheAutosavePlanen(sl, datum, form); return; }   // vorige Anfrage noch unterwegs: gleich noch einmal
  const w = wocheWerte(form, spWahl);
  wocheAutosave.laeuft = true;
  window.storage.set('wochenentwurf:' + datum + ':' + sl, JSON.stringify(w)).then(() => {
    form.dataset.gesendet = text;
    if (wocheStand.sl === sl) wocheStand.entwurf[datum] = w;
    const g = form.querySelector('#wocheGesichert'); if (g) g.textContent = 'Zwischengespeichert ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
  }, () => { /* kein Netz: Gerät hat den Stand, nächster Versuch beim nächsten Tippen */ }).finally(() => { wocheAutosave.laeuft = false; });
}
function wocheFormSichernBeimVerlassen() {
  const f = document.getElementById('wocheForm'), name = document.getElementById('startName').value.trim();
  if (f && wocheFormDatum && name) wocheAutosaveJetzt(slug(name), wocheFormDatum, f);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') wocheFormSichernBeimVerlassen(); });
window.addEventListener('pagehide', wocheFormSichernBeimVerlassen);

async function wocheAbschicken(name, sl, datum, form, spWahl, warAb) {
  const w = wocheWerte(form, spWahl), meld = form.querySelector('#wocheMeldung');
  const fehlt = !w.muttersprache.trim() ? 'Schreibe bitte zuerst etwas in deiner Sprache (Feld 1).' : !w.deutsch.trim() ? 'Schreibe bitte auch etwas auf Deutsch (Feld 2).' : '';
  if (fehlt) { meld.textContent = fehlt; meld.className = 'woche-meldung bad'; return; }
  const knopf = form.querySelector('#wocheSenden'); knopf.disabled = true; meld.textContent = 'Wird gespeichert …'; meld.className = 'woche-meldung';
  clearTimeout(wocheAutosave.timer); wocheAutosave.timer = null; form.dataset.abgeschickt = '1';
  const key = 'wochentext:' + datum + ':' + sl, jetzt = new Date().toISOString();
  const vorher = wocheStand.sl === sl ? wocheStand.texte[datum] : null;
  const wert = { name, datum, deutsch: w.deutsch.trim(), muttersprache: w.muttersprache.trim(), sprache: w.sprache,
    abgegebenAm: (vorher && vorher.abgegebenAm) || jetzt };
  if (warAb || vorher) wert.bearbeitetAm = jetzt;
  if (!wocheAktiv() || datum !== wocheDatum()) wert.nachgeholt = true;   // nicht in der Freitagsstunde geschrieben
  try { localStorage.setItem('daz_woche_fertig', JSON.stringify(wocheFertigAufGeraet().filter(k => k !== key).concat([key]).slice(-30))); } catch (e) { /* egal */ }
  try {
    await abgabeSichernUndSenden([{ key, value: JSON.stringify(wert) }, { key: 'wochenentwurf:' + datum + ':' + sl, loeschen: true }], wocheEntwurfKey(sl, datum));
  } catch (e) {
    meld.textContent = 'Speichern hat nicht geklappt. Bitte noch einmal auf „Abschicken“ tippen.'; meld.className = 'woche-meldung bad'; knopf.disabled = false; form.dataset.abgeschickt = '';
    if (!warAb) try { localStorage.setItem('daz_woche_fertig', JSON.stringify(wocheFertigAufGeraet().filter(k => k !== key))); } catch (x) { /* egal */ }
    return;
  }
  if (wocheStand.sl === sl) { wocheStand.abgegeben.add(datum); wocheStand.texte[datum] = wert; delete wocheStand.entwurf[datum]; }
  wocheDanke = true; wocheFormDatum = null; wocheManuell = null;
  renderJetztDran();
  window.scrollTo(0, 0);
}
// Beginnt die Stunde, während das Kind auf der Startseite ist: Karte erscheint von selbst (alle 30 s prüfen).
// Ein offenes Formular bleibt nach 12:50 stehen, bis das Kind abschickt (nichts geht verloren).
let wocheZuletztOffen = null;
setInterval(() => {
  if (aktuelleView !== 'view-start') return;
  const offen = wocheOffen();
  if (offen !== wocheZuletztOffen) {
    wocheZuletztOffen = offen;
    const f = document.getElementById('wocheForm');
    const schreibt = f && [...f.querySelectorAll('textarea')].some(t => t.value.trim());
    if (offen || !schreibt) renderJetztDran();
  }
}, 30000);

// ---------------- ANTWORTEN DER LEHRKRAFT (Lukas 15.12.2026) ----------------
// Lukas antwortet in der Lehrkraft-Ansicht auf Deutsch; das Apps Script übersetzt mit dem Google-Übersetzer in die Sprache
// des Kindes (wochenchat:<datum>:<kind>, kommt mit schuelerStand). Das Kind sieht Deutsch + Übersetzung und antwortet frei
// (in seiner Sprache oder auf Deutsch) über die Aktion wochenNachricht. Beliebig oft hin und her.
// „Neu“ = die letzte Nachricht der Lehrkraft wurde auf diesem Gerät noch nicht geöffnet (daz_woche_gesehen).
const WOCHE_ANTWORT_HINWEIS = {
  de: 'Schreibe deine Antwort. Du kannst in deiner Sprache oder auf Deutsch schreiben.',
  ar: 'اكتب ردك. يمكنك الكتابة بلغتك أو بالألمانية.', uk: 'Напиши свою відповідь. Можна писати своєю мовою або німецькою.',
  ru: 'Напиши свой ответ. Можно писать на своём языке или по-немецки.', tr: 'Cevabını yaz. Kendi dilinde ya da Almanca yazabilirsin.',
  fa: 'پاسخت را بنویس. می‌توانی به زبان خودت یا به آلمانی بنویسی.', sq: 'Shkruaj përgjigjen tënde. Mund të shkruash në gjuhën tënde ose në gjermanisht.',
  bg: 'Напиши своя отговор. Можеш да пишеш на своя език или на немски.', es: 'Escribe tu respuesta. Puedes escribir en tu idioma o en alemán.',
  so: 'Qor jawaabtaada. Waxaad ku qori kartaa luqaddaada ama Jarmal.', am: 'መልስህን ጻፍ። በራስህ ቋንቋ ወይም በጀርመንኛ መጻፍ ትችላለህ።',
  ti: 'መልስኻ ጽሓፍ። ብቋንቋኻ ወይ ብጀርመንኛ ክትጽሕፍ ትኽእል ኢኻ።', ku: 'وەڵامەکەت بنووسە. دەتوانیت بە زمانی خۆت یان بە ئەڵمانی بنووسیت.',
};
let wocheChatOffen = null;   // Datum des geöffneten Gesprächs
function wocheGesehen() { try { return JSON.parse(localStorage.getItem('daz_woche_gesehen') || '{}') || {}; } catch (e) { return {}; } }
function wocheLetzteLk(chat) { const n = (chat && chat.nachrichten) || []; for (let i = n.length - 1; i >= 0; i--) if (n[i].von === 'lk') return n[i]; return null; }
function wocheChatNeu(sl, datum) {
  const c = wocheStand.sl === sl ? wocheStand.chats[datum] : null, lk = wocheLetzteLk(c);
  return !!lk && wocheGesehen()[sl + '|' + datum] !== lk.id;
}
function wocheAntwortEntwurfKey(sl, datum) { return 'daz_woche_antwort:' + datum + ':' + sl; }
function wocheAntwortEntwurf(sl, datum) { try { return JSON.parse(localStorage.getItem(wocheAntwortEntwurfKey(sl, datum)) || 'null'); } catch (e) { return null; } }
// Startseite: je Gespräch (neueste zuerst, höchstens 3) ein Kasten „Antwort von deiner Lehrkraft“
function wocheChatsEinfuegen(name) {
  const sl = slug(name);
  if (wocheStand.sl !== sl) return;
  const daten = Object.keys(wocheStand.chats).filter(d => wocheLetzteLk(wocheStand.chats[d])).sort().reverse().slice(0, 3);
  if (!daten.length) return;
  const el = jetztDranBereich(), vor = document.getElementById('jetztAlles');
  daten.forEach(datum => {
    const neu = wocheChatNeu(sl, datum);
    const box = document.createElement('div'); box.className = 'jetzt-extra woche-chat-box' + (neu ? ' neu' : '');
    box.innerHTML = `<div class="jetzt-extra-kopf">${neu ? '<span class="woche-chat-neu">Neu</span> ' : ''}Antwort von deiner Lehrkraft · ${escapeHtml(wocheDatumText(datum))}</div>
      <div class="jetzt-extra-zeile">${neu ? 'Deine Lehrkraft hat dir geschrieben.' : 'Euer Gespräch zu deinem Wochenbericht.'} <button type="button" class="btn small ${neu ? '' : 'secondary'} woche-chat-oeffnen" data-datum="${datum}">${neu ? 'Lesen und antworten' : 'Ansehen'}</button></div>`;
    el.insertBefore(box, vor && vor.parentNode === el ? vor : null);
    box.querySelector('.woche-chat-oeffnen').addEventListener('click', () => { wocheChatOffen = datum; renderJetztDran(); window.scrollTo(0, 0); });
  });
}
function renderWocheChat(el, name, datum) {
  const sl = slug(name), chat = (wocheStand.sl === sl && wocheStand.chats[datum]) || { nachrichten: [] };
  const bericht = wocheStand.sl === sl ? wocheStand.texte[datum] : null;
  const lk = wocheLetzteLk(chat);
  if (lk) { const g = wocheGesehen(); g[sl + '|' + datum] = lk.id; try { localStorage.setItem('daz_woche_gesehen', JSON.stringify(g)); } catch (e) { /* egal */ } }
  const sp = meineSprachen().filter(k => WOCHE_ANTWORT_HINWEIS[k]);
  const entwurf = wocheAntwortEntwurf(sl, datum);
  const zeit = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ', ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr'; };
  el.innerHTML = `<section class="jetzt-karte woche-karte woche-chat" aria-label="Gespräch zu deinem Wochenbericht" id="wocheChat">
    <h2 class="jetzt-titel">Dein Wochenbericht</h2>
    <div class="jetzt-wo">${escapeHtml(wocheDatumText(datum))}</div>
    ${bericht ? `<details class="woche-chat-bericht"><summary>Was du geschrieben hast</summary>
      ${bericht.muttersprache ? `<p dir="auto">${escapeHtml(bericht.muttersprache)}</p>` : ''}${bericht.deutsch ? `<p lang="de" dir="auto">${escapeHtml(bericht.deutsch)}</p>` : ''}</details>` : ''}
    <div class="woche-chat-verlauf">${chat.nachrichten.map(m => m.von === 'lk'
      ? `<div class="woche-msg lk"><div class="woche-msg-wer">Deine Lehrkraft · ${zeit(m.zeit)}</div><p lang="de">${escapeHtml(m.text)}</p>${m.ueb ? `<p class="woche-msg-ueb" dir="auto"${m.sprache ? ` lang="${escapeHtml(m.sprache)}"` : ''}>${escapeHtml(m.ueb)}</p>` : ''}</div>`
      : `<div class="woche-msg kind"><div class="woche-msg-wer">Du · ${zeit(m.zeit)}</div><p dir="auto">${escapeHtml(m.text)}</p></div>`).join('')}</div>
    <label class="woche-feld"><span class="woche-lab">Deine Antwort</span><span class="woche-auftrag">${escapeHtml(WOCHE_ANTWORT_HINWEIS.de)}${sp.map(k => `<span class="woche-ueb sichtbar" dir="auto" lang="${k}">${escapeHtml(WOCHE_ANTWORT_HINWEIS[k])}${UNGEPRUEFT.indexOf(k) >= 0 ? ' <span class="vok-fehlt">(noch nicht geprüft)</span>' : ''}</span>`).join('')}</span>
      <textarea id="wocheAntwort" rows="5" dir="auto" autocomplete="off" spellcheck="false">${escapeHtml((entwurf && entwurf.text) || '')}</textarea></label>
    <p class="woche-meldung" id="wocheChatMeldung" role="status"></p>
    <button type="button" class="btn jetzt-los" id="wocheAntwortSenden">Abschicken</button>
    <button type="button" class="btn small secondary" id="wocheChatZurueck">Zurück</button>
  </section>`;
  const ta = el.querySelector('#wocheAntwort');
  ta.addEventListener('input', () => {
    const alt = wocheAntwortEntwurf(sl, datum) || {};
    try { localStorage.setItem(wocheAntwortEntwurfKey(sl, datum), JSON.stringify({ text: ta.value, id: alt.id || '' })); } catch (e) { /* egal */ }
  });
  el.querySelector('#wocheChatZurueck').addEventListener('click', () => { wocheChatOffen = null; renderJetztDran(); });
  el.querySelector('#wocheAntwortSenden').addEventListener('click', () => wocheAntwortSenden(el, name, sl, datum));
}
async function wocheAntwortSenden(el, name, sl, datum) {
  const ta = el.querySelector('#wocheAntwort'), meld = el.querySelector('#wocheChatMeldung'), knopf = el.querySelector('#wocheAntwortSenden');
  const text = ta.value.trim();
  if (!text) { meld.textContent = 'Schreibe bitte zuerst etwas.'; meld.className = 'woche-meldung bad'; return; }
  // Gleiche id bei jedem neuen Versuch (Netz weg): der Server speichert die Nachricht trotzdem nur einmal
  const alt = wocheAntwortEntwurf(sl, datum) || {};
  const id = alt.id && alt.text === ta.value ? alt.id : 'k-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  try { localStorage.setItem(wocheAntwortEntwurfKey(sl, datum), JSON.stringify({ text: ta.value, id })); } catch (e) { /* egal */ }
  knopf.disabled = true; ta.disabled = true; meld.textContent = 'Wird gesendet …'; meld.className = 'woche-meldung';
  try {
    const r = await api({ action: 'wochenNachricht', datum, text, id });
    if (!r || !r.chat) throw new Error('keine Antwort');
    if (wocheStand.sl === sl) wocheStand.chats[datum] = r.chat;
    try { localStorage.removeItem(wocheAntwortEntwurfKey(sl, datum)); } catch (e) { /* egal */ }
    renderWocheChat(el, name, datum);
    const m = el.querySelector('#wocheChatMeldung'); if (m) { m.textContent = 'Danke! Deine Antwort ist gesendet.'; m.className = 'woche-meldung ok'; }
  } catch (e) {
    knopf.disabled = false; ta.disabled = false;
    meld.textContent = 'Senden hat nicht geklappt. Dein Text bleibt hier. Bitte noch einmal auf „Abschicken“ tippen.'; meld.className = 'woche-meldung bad';
  }
}


// ---------------- VOKABELKASTEN (O-15, Lukas 17.12.2026) ----------------
// Virtueller Vokabelkasten (Leitner) vor jedem Arbeitsblatt und jedem Test. Alle Wörter starten in Fach 1; richtig -> ein Fach
// weiter und erst nach dem Abstand des Fachs wieder gefragt; falsch (auch falscher Artikel, Groß/klein) -> zurück in Fach 1.
// Tippfehler: Wort bleibt im Fach und kommt beim nächsten Mal wieder. Höchstens KASTEN_MAX Wörter je Abfrage.
// Pflicht, aber ohne Bestehen: Nach dem letzten Wort geht es mit dem Blatt/Test weiter, egal wie viele richtig waren.
// Bestand: Wörter aus den Vokabelheft-Listen der erledigten Blätter (data/vokabelkasten.js, gen_vokabelkasten.py); die
// Übersetzungen kommen geschützt aus blatt:<id>. Beim ersten Mal nur Blätter aus dem aktuellen und dem letzten Lernfeld.
// Gespeichert: vokabelkasten:<niveau>:<kind> = { v, t, init, b: [aufgenommene Blätter], w: { kennung: [fach, fälligAbTag,
// richtig, falsch, zuletztMinute] }, h: [[tag, anzahl, richtig]] } — sofort auch auf dem Gerät (daz_kasten:<key>).
// Einmal am Tag (Lukas 18.12.2026): Ist der Kasten geschafft, steht im Stand d = Tag. Danach kommt er an diesem Tag nicht
// mehr, auch nicht nach Neuladen oder auf einem anderen Gerät. Abgebrochen (Neuladen mitten in der Abfrage) zählt nicht.
// Grammatik-Teil (O-14, Lukas 20.12.2026): Montags hängen drei Förderaufgaben hinten am Kasten (foerder:woche:<kind> =
// { wochen: [{ ab: 'JJJJ-MM-TT', a: [aufgaben-id, …] }] }, von foerder_hochladen.py nach der Wochenauswertung). Je eine Aufgabe
// zu einem Grammatik-Phänomen, das im Wochenbericht falsch war — ohne Bezug zum Bericht. Richtig gelöst: erledigt. Falsch:
// sie kommt als „g:<id>“ in den Kasten (Fach 1) und wandert wie ein Wort durch die Fächer. Erst Wörter, dann Grammatik.
// Stand: f = { ab: Tag } (Woche schon gezeigt), fr = [[tag, id, art]] (Ergebnisse für die Auswertung).
// Test-Umgebung: window.KASTEN_AUS (test_site.py setzt es für alle Szenarien außer scenarios_kasten.py).
const KASTEN_TAGE = [0, 1, 3, 7, 14, 30];   // Fach 1–6: so viele Tage bis zur nächsten Abfrage
const KASTEN_MAX = 10, KASTEN_G_MAX = 5, KASTEN_PAUSE_MIN = 60;   // ein gerade abgefragtes Wort kommt frühestens nach 60 Minuten wieder
let kastenLauf = null, kastenDatenLaden = null, kastenIdx = null, kastenFoerderLaden = null;
const kastenZuletzt = {};   // Lernpfad-Eintrag -> Minute der letzten Abfrage (gleicher Eintrag kurz danach erneut geöffnet: kein zweites Mal)

function kastenTag(ms) { const d = new Date(ms == null ? kastenJetzt() : ms); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); }
function kastenJetzt() { return window.KASTEN_JETZT ? new Date(window.KASTEN_JETZT).getTime() : Date.now(); }
function kastenMin() { return Math.floor(kastenJetzt() / 60000); }
function kastenLadeDaten() {
  if (window.VOKABELKASTEN) return Promise.resolve(window.VOKABELKASTEN);
  return kastenDatenLaden || (kastenDatenLaden = ladeSkript('data/vokabelkasten.js').then(() => window.VOKABELKASTEN || {}));
}
function kastenLadeFoerder() {
  if (window.FOERDER) return Promise.resolve(window.FOERDER);
  return kastenFoerderLaden || (kastenFoerderLaden = ladeSkript('data/foerder.js').then(() => window.FOERDER || null).catch(() => null));
}
function kastenGramIndex(idx, F) {
  if (!F || idx.__gram) return idx;
  Object.keys(F.strukturen).forEach(sid => F.strukturen[sid].aufgaben.forEach(a => { idx['g:' + a.id] = { gram: a, sid, wort: a.l[0] }; }));
  Object.defineProperty(idx, '__gram', { value: true });
  return idx;
}
function kastenIso() { const d = new Date(kastenJetzt() - new Date(kastenJetzt()).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 10); }
async function kastenFoerderWochen(name) {
  try { const r = await window.storage.get('foerder:woche:' + slug(name), true); const v = r && r.value ? JSON.parse(r.value) : null; return (v && v.wochen) || []; }
  catch (e) { return []; }
}
function kastenIndex(daten) {
  if (kastenIdx) return kastenIdx;
  kastenIdx = {};
  Object.keys(daten).forEach(b => daten[b].forEach(([k, wort, bild, karte, zusatz]) => { if (!kastenIdx[k]) kastenIdx[k] = { blatt: b, wort, bild, karte: karte || null, zusatz: zusatz || null }; }));
  return kastenIdx;
}
function kastenStufe(id) { return CURRICULUM.find(s => s.items.indexOf(id) >= 0) || null; }
function kastenLfStufen(niveau) { return CURRICULUM.filter(s => s.niveau === niveau && s.items.some(i => /_blatt\d+$/.test(i))); }
function kastenBlattErledigt(id) {
  const st = progressCache.statusInfo && progressCache.statusInfo[id];
  return !!((st && (st.heft || st.heftGesehen)) || (progressCache.doneActs && progressCache.doneActs.has(id)));
}
// Vor welchen Einträgen? Jedes Arbeitsblatt und jeder Test (nicht Spiele, nicht der Einstufungstest).
function kastenFuer(id) {
  if (window.KASTEN_AUS || !id || id === 'eingangstest_a1') return null;
  if (!(TESTS[id] || (typeof istArbeitsblatt === 'function' && istArbeitsblatt(id)))) return null;
  const st = kastenStufe(id);
  return st && kastenLfStufen(st.niveau).length ? st : null;
}
function kastenKey(niveau, name) { return 'vokabelkasten:' + niveau.toLowerCase() + ':' + slug(name); }
async function kastenStandLaden(key) {
  let lokal = null, server = null;
  try { lokal = JSON.parse(localStorage.getItem('daz_kasten:' + key) || 'null'); } catch (e) { /* egal */ }
  try { const r = await window.storage.get(key, true); if (r && r.value) server = JSON.parse(r.value); } catch (e) { /* noch keiner oder kein Netz */ }
  const s = [lokal, server].filter(x => x && x.w).sort((a, b) => (b.t || 0) - (a.t || 0))[0];
  return s || { v: 1, t: 0, b: [], w: {}, h: [] };
}
function kastenLokalStand(key) { try { return JSON.parse(localStorage.getItem('daz_kasten:' + key) || 'null'); } catch (e) { return null; } }
function kastenHeuteGeschafft(stand) { return !!(stand && stand.d === kastenTag()); }
function kastenLokalSichern(L) {
  L.stand.t = kastenJetzt();
  try { localStorage.setItem('daz_kasten:' + L.key, JSON.stringify(L.stand)); } catch (e) { /* voll */ }
}
// Neue erledigte Blätter aufnehmen. Erster Start: nur aktuelles + letztes Lernfeld (Lukas 17.12.2026), ältere zählen als gesehen.
function kastenAufnehmen(stand, stufe, daten) {
  const lf = kastenLfStufen(stufe.niveau);
  const erledigte = [].concat(...lf.map(s => s.items)).filter(i => daten[i] && kastenBlattErledigt(i));
  // Zusatzwörter (22.12.2026) kamen später dazu: bei schon aufgenommenen Blättern nachreichen, aber nur, wenn deren Wörter wirklich
  // im Kasten sind (ältere Lernfelder gelten als gesehen und bleiben draußen).
  stand.b.forEach(b => {
    const liste = daten[b] || [];
    if (!liste.some(([k, , , , z]) => !z && stand.w[k])) return;
    liste.forEach(([k, , , , z]) => { if (z && !stand.w[k]) stand.w[k] = [1, kastenTag(), 0, 0, 0]; });
  });
  const neu = erledigte.filter(b => stand.b.indexOf(b) < 0);
  if (!neu.length) return;
  let erlaubt = null;
  if (!stand.init) {
    let pos = lf.indexOf(stufe);
    if (pos < 0) lf.forEach((s, k) => { if (s.items.some(i => erledigte.indexOf(i) >= 0)) pos = k; });
    erlaubt = new Set([].concat(...[lf[pos], lf[pos - 1]].filter(Boolean).map(s => s.items)));
    stand.init = kastenTag();
  }
  const heute = kastenTag();
  neu.forEach(b => {
    stand.b.push(b);
    if (erlaubt && !erlaubt.has(b)) return;
    daten[b].forEach(([k]) => { if (!stand.w[k]) stand.w[k] = [1, heute, 0, 0, 0]; });
  });
}
// Auswahl: zuerst Wörter aus Fach 1, die schon einmal falsch waren, dann fällige aus den hinteren Fächern, dann neue aus Fach 1.
function kastenAuswahl(stand, idx, gram) {
  const heute = kastenTag(), jetzt = kastenMin();
  const faellig = Object.keys(stand.w).filter(k => idx[k] && (k.indexOf('g:') === 0) === !!gram).map(k => [k, stand.w[k]])
    .filter(([, w]) => w[1] <= heute && (!w[4] || jetzt - w[4] >= KASTEN_PAUSE_MIN));
  const f1 = faellig.filter(([, w]) => w[0] === 1);
  const prob = f1.filter(([, w]) => w[3] > 0).sort((a, b) => b[1][3] - a[1][3]);
  const hinten = faellig.filter(([, w]) => w[0] > 1).sort((a, b) => a[1][1] - b[1][1] || b[1][0] - a[1][0]);
  const karteZuerst = k => (idx[k].karte ? 0 : 1);   // Kernwissen-Karten (O-16) vor neuen Vokabeln
  const neu = f1.filter(([, w]) => !(w[3] > 0)).sort((a, b) => a[1][1] - b[1][1] || karteZuerst(a[0]) - karteZuerst(b[0]));
  return prob.concat(hinten, neu).slice(0, gram ? KASTEN_G_MAX : KASTEN_MAX).map(x => x[0]);
}
// Antwort prüfen. Erster Buchstabe egal, außer das Wort selbst beginnt groß (Nomen ohne Artikel) — Lukas' Regel 25.11.2026.
function kastenPruefe(eingabe, wort) {
  const sauber = s => String(s || '').replace(/[\s ]+/g, ' ').trim().replace(/[.!?]+$/, '').trim();
  const ziel = sauber(String(wort).replace(/\s*\([^)]*\)/g, ''));
  const e = sauber(eingabe);
  if (!e) return { art: 'leer' };
  const passt = (a, b) => a.length === b.length && a.slice(1) === b.slice(1) && (/[A-ZÄÖÜ]/.test(b[0]) ? a[0] === b[0] : a[0].toLowerCase() === b[0]);
  if (passt(e, ziel)) return { art: 'richtig' };
  const m = ziel.match(/^(der|die|das) (.+)$/);
  if (m) {
    const em = e.match(/^(der|die|das) (.+)$/i);
    const nomen = em ? em[2] : e;
    if (nomen === m[2]) return { art: 'artikel', fehlt: !em };
    if (nomen.toLowerCase() === m[2].toLowerCase()) return { art: 'gross' };
  } else if (e.toLowerCase() === ziel.toLowerCase()) return { art: 'gross' };
  if (typeof istWahrscheinlichTippfehler === 'function' && istWahrscheinlichTippfehler(e, ziel)) return { art: 'tipp' };
  return { art: 'falsch' };
}
// Kernwissen-Karte: jede der erlaubten Antworten zählt; das beste Ergebnis gilt (richtig > Artikel > Groß/klein > Tippfehler).
function kastenPruefeKarte(eingabe, info) {
  const rang = { richtig: 0, artikel: 1, gross: 2, tipp: 3, falsch: 4, leer: 5 };
  return [info.wort].concat(info.karte.a || []).map(z => kastenPruefe(eingabe, z)).sort((a, b) => rang[a.art] - rang[b.art])[0];
}
// Grammatik-Aufgabe: genau prüfen (Groß/klein zählt — darum geht es oft), Leerzeichen, Anführungszeichen und Satzzeichen am
// Ende egal. Kein „fast richtig“: zum/zur ist ein Buchstabe Unterschied und genau der Fehler.
function kastenPruefeGram(eingabe, loesungen) {
  const n = s => String(s || '').replace(/[„“”«»"]/g, '"').replace(/[’‘]/g, "'").replace(/[\s\u00a0]+/g, ' ').replace(/\s+([,.!?:])/g, '$1').trim().replace(/[.!?]+$/, '').trim();
  const e = n(eingabe);
  if (!e) return { art: 'leer' };
  return { art: loesungen.some(l => n(l) === e) ? 'richtig' : 'falsch' };
}
function kastenWerten(w, art) {
  const heute = kastenTag();
  if (art === 'richtig') { w[0] = Math.min(w[0] + 1, KASTEN_TAGE.length); w[1] = heute + KASTEN_TAGE[w[0] - 1]; w[2]++; }
  else if (art === 'tipp') { w[1] = heute; }
  else { w[0] = 1; w[1] = heute; w[3]++; }
  w[4] = kastenMin();
}

// Einhaken: vor dem eigentlichen Öffnen. „Meine Woche“ (Freitagssperre) geht vor.
function kastenAbfangen(id, weiter) {
  const name = document.getElementById('startName').value.trim();
  if (!name || kastenLauf || (typeof wocheSperre === 'function' && wocheSperre())) return false;
  const stufe = kastenFuer(id);
  if (!stufe || (kastenZuletzt[id] && kastenMin() - kastenZuletzt[id] < KASTEN_PAUSE_MIN)) return false;
  if (kastenHeuteGeschafft(kastenLokalStand(kastenKey(stufe.niveau, name)))) return false;   // ohne Laden: Gerät weiß es schon
  kastenStart(id, stufe, name, weiter);
  return true;
}
async function kastenStart(id, stufe, name, weiter) {
  kastenLauf = { id, name, laedt: true, weiter };
  showView('view-start'); kastenZeichnen();
  try {
    const daten = await kastenLadeDaten(), idx = kastenIndex(daten), key = kastenKey(stufe.niveau, name);
    const stand = await kastenStandLaden(key);
    if (kastenHeuteGeschafft(stand)) { kastenLauf = null; return weiter(); }   // heute schon geschafft (z. B. anderes Gerät)
    kastenAufnehmen(stand, stufe, daten);
    const woerter = kastenAuswahl(stand, idx);
    // Grammatik-Teil: fällige Aufgaben aus dem Kasten, dann die neuen Montagsaufgaben (ab dem Montag beim ersten Kasten)
    const F = await kastenLadeFoerder();
    let gram = [], neuG = [], wochen = [];
    if (F) {
      kastenGramIndex(idx, F);
      gram = kastenAuswahl(stand, idx, true);
      const heuteIso = kastenIso();
      (await kastenFoerderWochen(name)).forEach(w => {
        if (!w || !w.ab || w.ab > heuteIso || (stand.f && stand.f[w.ab])) return;
        wochen.push(w.ab);
        (w.a || []).forEach(aid => { const k = 'g:' + aid; if (idx[k] && !stand.w[k] && gram.indexOf(k) < 0 && neuG.indexOf(k) < 0) neuG.push(k); });
      });
    }
    const liste = woerter.concat(gram, neuG);
    if (!liste.length) { kastenLauf = { id, name, key, stand, weiter }; kastenLokalSichern(kastenLauf); return kastenFertig(false); }
    const blaetter = [...new Set(woerter.filter(k => !idx[k].karte && !idx[k].zusatz).map(k => idx[k].blatt))];
    const geladen = await Promise.all(blaetter.map(b => ladeBlatt(b).catch(() => null)));
    const voc = {};
    blaetter.forEach((b, i) => { const v = (geladen[i] && geladen[i].vokabeln) || {}; woerter.forEach(k => { if (idx[k].blatt === b && !idx[k].karte && v[idx[k].wort]) voc[k] = v[idx[k].wort]; }); });
    woerter.forEach(k => { const c = idx[k].karte; if (c) voc[k] = { sp: c.sp || {}, en: c.en }; });   // Kernwissen-Karte (O-16): Übersetzung der Frage
    woerter.forEach(k => { if (idx[k].zusatz) voc[k] = idx[k].zusatz; });   // Zusatzwort: bringt seine Übersetzung selbst mit
    const bilder = [...new Set(woerter.filter(k => idx[k].bild).map(k => idx[k].blatt.replace(/_blatt\d+$/, '')))];
    await Promise.all(bilder.map(lf => ladeSkript('data/icons-kasten-' + lf + '.js')));
    const neuW = {}; neuG.forEach(k => { neuW[k] = [1, kastenTag(), 0, 0, 0]; });   // erst nach einer falschen Antwort wirklich im Kasten
    kastenLauf = { id, name, key, stand, idx, voc, liste, i: 0, richtig: 0, antwort: null, weiter, F, nWoerter: woerter.length, neuW, wochen };
    kastenLokalSichern(kastenLauf);
  } catch (e) {
    kastenLauf = null; return weiter();   // Kasten darf nie den Weg zum Blatt/Test versperren (z. B. kein Netz und nichts auf dem Gerät)
  }
  kastenZeichnen();
}
// Die Übersetzung darf das deutsche Wort nicht verraten (Lukas 18.12.2026: „ኃላፊ ጊዜ (Präteritum)“). In den Vokabellisten der
// Blätter steht es oft in Klammern dabei — dort harmlos, hier die Lösung. Gleich gilt auch: Wort steckt drin oder umgekehrt
// (Deo/deodorant, Passiv/passive), ohne Umlaute, Groß/klein, Bindestriche. Nur bei Wörtern, nicht bei Kernwissen-Karten.
function kastenNorm(s) { return String(s || '').toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ''); }
function kastenWortNorm(wort) { return kastenNorm(String(wort).split('\n')[0].replace(/\s*\([^)]*\)/g, '').replace(/^(der|die|das) /i, '')); }
function kastenVerraet(teil, wort) {
  const a = kastenNorm(teil), b = kastenWortNorm(wort);
  return a.length >= 3 && b.length >= 3 && (a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0);
}
function kastenOhneDeutsch(text, wort) {
  if (!text || !wort) return text || '';
  const klammern = [...String(text).matchAll(/\(([^)]*)\)/g)].map(m => m[1]);
  const aussen = String(text).replace(/\s*\([^)]*\)/g, '').trim();
  const fremd = klammern.filter(k => !kastenVerraet(k, wort));
  // Außen genau das deutsche Wort, in Klammern die Übersetzung: „Präteritum (ሕሉፍ ግዜ)“ -> „ሕሉፍ ግዜ“
  // (nur wenn die Klammer eine echte Übersetzung ist: andere Schrift oder mehrere Wörter, nicht „legislative (branch)“)
  const erklaert = fremd.join(', '), echt = /[^\u0000-\u024f]/.test(erklaert) || /\s/.test(erklaert.trim());
  if (fremd.length && echt && kastenNorm(aussen) === kastenWortNorm(wort)) return erklaert;
  // Sonst nur Klammern weg, die das Wort verraten. Ähnlich klingende echte Übersetzungen (el teléfono, sport) bleiben.
  return klammern.length === fremd.length ? String(text) : String(text).replace(/\s*\(([^)]*)\)/g, (m, k) => (kastenVerraet(k, wort) ? '' : m)).trim();
}
function kastenSprachZeilen(v, wort) {
  const t = k => (wort ? kastenOhneDeutsch(v.sp[k], wort) : v.sp[k]);
  const sp = meineSprachen().filter(k => v.sp && v.sp[k] && t(k));
  const en = v.en && (wort ? kastenOhneDeutsch(v.en, wort) : v.en);
  const z = sp.map(k => `<div class="kasten-sp" dir="auto" lang="${k}">${escapeHtml(t(k))}<span class="kasten-spname">${escapeHtml(SPRACHEN[k])}${UNGEPRUEFT.indexOf(k) >= 0 ? ' · noch nicht geprüft' : ''}</span></div>`);
  if (en) z.push(`<div class="kasten-en" lang="en">${escapeHtml(en)}<span class="kasten-spname">Englisch</span></div>`);
  if (v.erkl) z.push(`<div class="kasten-erkl">${escapeHtml(v.erkl)}</div>`);
  return z.join('');
}
function kastenZeichnen() {
  const L = kastenLauf, el = jetztDranBereich();
  const alles = document.getElementById('allesBereich'); if (alles) alles.classList.add('hidden');
  if (L.laedt) { el.innerHTML = '<section class="jetzt-karte kasten-karte" aria-label="Vokabelkasten"><h2 class="jetzt-titel">Vokabelkasten</h2><p class="jetzt-text">Deine Wörter werden geladen …</p></section>'; return; }
  const k = L.liste[L.i], info = L.idx[k], v = L.voc[k] || {}, w = L.stand.w[k] || (L.neuW && L.neuW[k]), a = L.antwort;
  const pk = istPruefkonto(L.name);
  if (info.gram) return kastenZeichneGram(L, el, k, info, w, a, pk);
  let rueck = '';
  if (a) {
    const loes = `<strong>${escapeHtml(info.wort)}</strong>${v.pl ? ' · Plural: ' + escapeHtml(v.pl) : ''}`;
    const txt = { richtig: 'Richtig! Das Wort kommt ein Fach weiter.', artikel: a.fehlt ? 'Der Artikel fehlt.' : 'Das Wort ist richtig, aber der Artikel ist falsch.',
      gross: 'Achte auf Groß- und Kleinschreibung.', tipp: 'Fast richtig. Achte auf die Schreibweise. Das Wort kommt beim nächsten Mal wieder.',
      falsch: 'Leider falsch. Das Wort kommt zurück in Fach 1.', leer: 'Keine Antwort. Das Wort kommt zurück in Fach 1.' }[a.art].replace('Das Wort', info.karte ? 'Die Karte' : 'Das Wort');
    rueck = `<div class="kasten-rueck ${a.art === 'richtig' ? 'ok' : a.art === 'tipp' ? 'fast' : 'nein'}" role="status"><p>${escapeHtml(txt)}</p>
      <p>${a.art === 'richtig' ? '' : 'Richtig ist: '}${loes}</p>${v.bsp ? `<p class="kasten-bsp">${escapeHtml(v.bsp)}</p>` : ''}</div>`;
  }
  el.innerHTML = `<section class="jetzt-karte kasten-karte" aria-label="Vokabelkasten" id="kastenKarte">
    <h2 class="jetzt-titel">Vokabelkasten</h2>
    <div class="jetzt-wo">${L.nWoerter < L.liste.length ? 'Teil 1: Wörter · ' : ''}${info.karte ? 'Karte' : 'Wort'} ${L.i + 1} von ${L.nWoerter < L.liste.length ? L.nWoerter : L.liste.length} · Fach ${w[0]}</div>
    ${info.karte ? `<p class="kasten-frage">${escapeHtml(info.karte.f)}</p>` : '<p class="jetzt-text">Wie heißt das auf Deutsch? Bei Nomen mit Artikel (der, die, das).</p>'}
    ${info.bild && iconSrc(info.bild) ? `<img class="kasten-bild" src="${iconSrc(info.bild)}" alt="">` : ''}
    <div class="kasten-hinweise">${kastenSprachZeilen(v, info.karte ? null : info.wort)}</div>
    <input type="text" id="kastenEingabe" class="kasten-eingabe" lang="de" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      aria-label="Das Wort auf Deutsch" ${a ? 'disabled' : ''} value="${a ? escapeHtml(a.eingabe) : ''}">
    ${rueck}
    <button type="button" class="btn jetzt-los" id="kastenKnopf">${a ? (L.i + 1 < L.liste.length ? 'Weiter' : 'Fertig') : 'Prüfen'}</button>
    ${pk ? '<button type="button" class="btn small secondary" id="kastenSkip">Überspringen (nur Prüfkonto)</button>' : ''}
  </section>`;
  kastenKnoepfe(L, el, a, () => {
      const erg = info.karte ? kastenPruefeKarte(el.querySelector('#kastenEingabe').value, info) : kastenPruefe(el.querySelector('#kastenEingabe').value, info.wort);
      kastenWerten(w, erg.art);
      return erg;
  });
}
// Prüfen / Weiter / Überspringen — gemeinsam für Wörter und Grammatik. pruefen() wertet und liefert { art, … }.
function kastenKnoepfe(L, el, a, pruefen) {
  const inp = el.querySelector('#kastenEingabe'), knopf = el.querySelector('#kastenKnopf');
  const los = () => {
    if (!kastenLauf || kastenLauf !== L) return;
    if (!L.antwort) {
      const erg = pruefen();
      L.antwort = Object.assign({ eingabe: inp.value }, erg);
      if (erg.art === 'richtig') L.richtig++;
      kastenLokalSichern(L);
    } else { L.antwort = null; L.i++; if (L.i >= L.liste.length) return kastenFertig(true); }
    kastenZeichnen();
  };
  knopf.addEventListener('click', los);
  if (!a) { inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); los(); } }); setTimeout(() => inp.focus(), 0); }
  else setTimeout(() => knopf.focus(), 0);
  const skip = el.querySelector('#kastenSkip');
  if (skip) skip.addEventListener('click', () => { const weiter = L.weiter; kastenZuletzt[L.id] = kastenMin(); kastenLauf = null; weiter(); });
}
function kastenZeichneGram(L, el, k, info, w, a, pk) {
  const g = info.gram, st = L.F.strukturen[info.sid], anl = L.F.anleitung[g.t] || {}, neu = !!(L.neuW && L.neuW[k]);
  const nr = L.i - L.nWoerter + 1, von = L.liste.length - L.nWoerter;
  const sp = meineSprachen().filter(x => anl[x]).map(x => `<div class="kasten-sp" dir="auto" lang="${x}">${escapeHtml(anl[x])}<span class="kasten-spname">${escapeHtml(SPRACHEN[x])}${UNGEPRUEFT.indexOf(x) >= 0 ? ' · noch nicht geprüft' : ''}</span></div>`).join('');
  let rueck = '';
  if (a) {
    const txt = a.art === 'richtig' ? (neu ? 'Richtig!' : 'Richtig! Die Aufgabe kommt ein Fach weiter.')
      : neu ? 'Noch nicht richtig. Die Aufgabe kommt in deinen Kasten und kommt wieder.' : 'Leider falsch. Die Aufgabe kommt zurück in Fach 1.';
    rueck = `<div class="kasten-rueck ${a.art === 'richtig' ? 'ok' : 'nein'}" role="status"><p>${escapeHtml(txt)}</p>
      <p>${a.art === 'richtig' ? '' : 'Richtig ist: '}<strong>${escapeHtml(g.l[0])}</strong></p>
      <p class="kasten-bsp">${escapeHtml(st.regel)} Beispiel: ${escapeHtml(st.beispiel)}</p></div>`;
  }
  el.innerHTML = `<section class="jetzt-karte kasten-karte kasten-gram" aria-label="Vokabelkasten" id="kastenKarte">
    <h2 class="jetzt-titel">Vokabelkasten</h2>
    <div class="jetzt-wo">Teil 2: Grammatik · Aufgabe ${nr} von ${von} · ${neu ? 'neu' : 'Fach ' + w[0]}</div>
    <p class="kasten-phaenomen">${escapeHtml(st.name)}</p>
    <p class="jetzt-text">${escapeHtml(anl.de || '')}</p>
    <div class="kasten-hinweise">${sp}${anl.en ? `<div class="kasten-en" lang="en">${escapeHtml(anl.en)}<span class="kasten-spname">Englisch</span></div>` : ''}</div>
    <p class="kasten-frage" lang="de">${escapeHtml(g.a)}</p>
    <input type="text" id="kastenEingabe" class="kasten-eingabe" lang="de" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
      aria-label="Deine Antwort" ${a ? 'disabled' : ''} value="${a ? escapeHtml(a.eingabe) : ''}">
    ${rueck}
    <button type="button" class="btn jetzt-los" id="kastenKnopf">${a ? (L.i + 1 < L.liste.length ? 'Weiter' : 'Fertig') : 'Prüfen'}</button>
    ${pk ? '<button type="button" class="btn small secondary" id="kastenSkip">Überspringen (nur Prüfkonto)</button>' : ''}
  </section>`;
  kastenKnoepfe(L, el, a, () => {
    const erg = kastenPruefeGram(el.querySelector('#kastenEingabe').value, g.l);
    if (neu) { if (erg.art !== 'richtig') L.stand.w[k] = [1, kastenTag(), 0, 1, kastenMin()]; }
    else kastenWerten(L.stand.w[k], erg.art);
    L.stand.fr = (L.stand.fr || []).concat([[kastenTag(), g.id, erg.art === 'richtig' ? 1 : 0, neu ? 1 : 0]]).slice(-120);
    return erg;
  });
}
async function kastenFertig(mitAbfrage) {
  const L = kastenLauf;
  kastenZuletzt[L.id] = kastenMin();
  if (mitAbfrage) { L.stand.h = (L.stand.h || []).concat([[kastenTag(), L.liste.length, L.richtig]]).slice(-40); L.stand.d = kastenTag(); }
  if (mitAbfrage && L.wochen && L.wochen.length) { L.stand.f = L.stand.f || {}; L.wochen.forEach(ab => { L.stand.f[ab] = kastenTag(); }); }
  kastenLokalSichern(L);
  const senden = abgabeSichernUndSenden([{ key: L.key, value: JSON.stringify(L.stand) }], null).catch(() => {});
  if (!mitAbfrage) { kastenLauf = null; await senden; return L.weiter(); }
  const titel = curriculumItemInfo(L.id).title || '';
  jetztDranBereich().innerHTML = `<section class="jetzt-karte kasten-karte" aria-label="Vokabelkasten" id="kastenKarte">
    <h2 class="jetzt-titel">Vokabelkasten geschafft</h2>
    <p class="jetzt-text">${L.richtig} von ${L.liste.length} richtig.${L.richtig < L.liste.length ? ' Was falsch war, kommt beim nächsten Mal wieder.' : ''}</p>
    <button type="button" class="btn jetzt-los" id="kastenWeiter">Weiter: ${escapeHtml(typeof anzeigeTitel === 'function' ? anzeigeTitel(L.id, titel) : titel)}</button>
  </section>`;
  const b = document.getElementById('kastenWeiter');
  b.addEventListener('click', () => { kastenLauf = null; L.weiter(); });
  setTimeout(() => b.focus(), 0);
}

const _renderJetztDranOhneKasten = renderJetztDran;
renderJetztDran = function () { if (kastenLauf && kastenLauf.name === document.getElementById('startName').value.trim()) return kastenZeichnen(); kastenLauf = null; return _renderJetztDranOhneKasten.apply(this, arguments); };
const _startTestOhneKasten = startTest, _openActivityOhneKasten = openActivity;
startTest = function (testId) { const self = this, a = arguments; if (kastenAbfangen(testId, () => _startTestOhneKasten.apply(self, a))) return; return _startTestOhneKasten.apply(this, a); };
openActivity = function (actId) { const self = this, a = arguments; if (kastenAbfangen(actId, () => _openActivityOhneKasten.apply(self, a))) return; return _openActivityOhneKasten.apply(this, a); };


// ==================== DSD-TRAINING (O-23, Lukas 22.12.2026) ====================
// Eigener Bereich neben dem Lernpfad: Modellsätze des Deutschen Sprachdiploms I (data/dsd.js aus gen_dsd.py, Ton in audio/).
// Sperrt nichts und zählt nicht zum Lernpfad. Die Lehrkraft schaltet ihn je Kind frei: dsd:frei:<kind> = { frei: true|false }.
// Lesen/Hören: wird sofort ausgewertet, beliebig oft wiederholbar, keine Abgabe an die Lehrkraft. Gespeichert wird nur der Stand
// dsd:<teil>:<kind> = { am, punkte, max, best, versuche, antworten }. Schreiben: normale Abgabe (die Lehrkraft bewertet).
const dsdStand = { sl: '', frei: false, teile: {} };   // aus schuelerStand
const dsdMeine = {};                                    // in dieser Sitzung ausgewertet (Schlüssel -> Stand)
let dsdSatzOffen = null;

function istDsd(id) { return !!(TESTS[id] && TESTS[id].dsd); }
function istDsdAuto(id) { return istDsd(id) && TESTS[id].kindLabel === 'dsd_auto'; }
function dsdKey(id, sl) { return 'dsd:' + id + ':' + sl; }

const _ladeSchuelerStandOhneDsd = ladeSchuelerStand;
ladeSchuelerStand = async function (sl) {
  const r = await _ladeSchuelerStandOhneDsd(sl);
  if (r[1] && r[1].status === 'fulfilled') {
    let frei = false; const teile = {};
    ((r[1].value && r[1].value.items) || []).forEach(({ key, value }) => {
      const t = String(key).split(':');
      if (t[0] !== 'dsd' || t[2] !== sl || !value) return;
      try { const o = JSON.parse(value); if (t[1] === 'frei') frei = o.frei === true; else teile[t[1]] = o; } catch (e) { /* kaputter Eintrag */ }
    });
    dsdStand.sl = sl; dsdStand.frei = frei; dsdStand.teile = teile;
  }
  return r;
};
// Neuester Stand eines Teils: Server, diese Sitzung oder noch im Postausgang (ohne Internet ausgewertet)
function dsdTeilStand(id, sl) {
  const key = dsdKey(id, sl), l = [dsdStand.sl === sl ? dsdStand.teile[id] : null, dsdMeine[key]];
  postausgang().forEach(x => x.items.forEach(it => { if (it.key === key && it.value) try { l.push(JSON.parse(it.value)); } catch (e) { /* egal */ } }));
  return l.filter(Boolean).sort((a, b) => (Date.parse(b.am) || 0) - (Date.parse(a.am) || 0))[0] || null;
}
function dsdSichtbar(name) { return typeof DSD_SAETZE !== 'undefined' && !!name && (istPruefkonto(name) || (dsdStand.sl === slug(name) && dsdStand.frei)); }

// ---------------- KARTE AUF DER STARTSEITE ----------------
function dsdZeile(id, sl) {
  const t = TESTS[id], pausiert = progressCache.pausierteTests && progressCache.pausierteTests.has(id);
  const knopf = (was, text, zweit) => `<button type="button" class="btn small${zweit ? ' secondary' : ''}" data-dsd="${was}" data-id="${id}">${text}</button>`;
  let stand = '', knoepfe = '';
  if (istDsdAuto(id)) {
    const s = dsdTeilStand(id, sl);
    stand = s ? `<span class="dsd-stand">${s.punkte} von ${s.max} richtig${s.versuche > 1 ? ` · bestes Ergebnis: ${s.best}` : ''}</span>` : '';
    knoepfe = pausiert ? knopf('start', 'Weiter') : knopf('start', s ? 'Nochmal üben' : 'Starten', !!s);
    if (s) knoepfe += ' ' + knopf('loesung', 'Lösung', true);
  } else {
    const st = (progressCache.statusInfo || {})[id], ab = ablaufStatus(st, id);
    const abgegeben = (progressCache.doneTests && progressCache.doneTests.has(id)) || postausgangIds(sl).has(id);
    if (ab === 'wiederholung_frei') { stand = '<span class="dsd-stand">Schreibe den Text noch einmal.</span>'; knoepfe = knopf('start', 'Neu schreiben') + ' ' + knopf('ergebnis', 'Rückmeldung', true); }
    else if (st && st.reviewKey) { stand = '<span class="dsd-stand">Deine Lehrkraft hat den Text angesehen.</span>'; knoepfe = knopf('ergebnis', 'Rückmeldung'); }
    else if (abgegeben) { stand = '<span class="dsd-stand">Abgegeben. Deine Lehrkraft liest den Text.</span>'; knoepfe = knopf('ansehen', 'Nochmal ansehen', true); }
    else knoepfe = knopf('start', pausiert ? 'Weiter' : 'Starten');
  }
  return `<li class="dsd-teil"><div class="dsd-teil-text"><strong>${escapeHtml(t.title)}</strong>${stand}</div><div class="dsd-teil-knopf">${knoepfe}</div></li>`;
}
function dsdKarteHtml(name) {
  const sl = slug(name);
  let h = `<section class="dsd-karte" aria-label="DSD-Training"><h2 class="jetzt-titel">DSD-Training</h2>
    <p class="jetzt-text">Übe für das Deutsche Sprachdiplom. Du kannst jeden Teil so oft machen, wie du willst.</p>`;
  DSD_SAETZE.forEach(s => {
    const auto = s.teile.filter(istDsdAuto), fertig = auto.filter(id => dsdTeilStand(id, sl)).length;
    const gruppe = (titel, re) => `<h3 class="dsd-h">${titel}</h3><ul class="dsd-liste">${s.teile.filter(id => re.test(id)).map(id => dsdZeile(id, sl)).join('')}</ul>`;
    h += `<details class="dsd-satz" data-nr="${s.nr}"${dsdSatzOffen === s.nr ? ' open' : ''}><summary>${escapeHtml(s.titel)} <span class="dsd-zahl">${fertig} von ${auto.length} Teilen geübt</span></summary>
      ${gruppe('Lesen', /_lesen/)}${gruppe('Hören', /_hoeren/)}${gruppe('Schreiben', /_schreiben/)}</details>`;
  });
  return h + '</section>';
}
function dsdZeichnen() {
  const name = document.getElementById('startName').value.trim(), bereich = jetztDranBereich();
  let el = document.getElementById('dsdBereich');
  if (!el) { el = document.createElement('div'); el.id = 'dsdBereich'; bereich.after(el); }
  const gesperrt = (typeof wocheSperre === 'function' && wocheSperre()) || wocheManuell || wocheChatOffen || kastenLauf;   // dann ist etwas anderes offen
  el.innerHTML = progressCache.loaded && progressCache.name === name && dsdSichtbar(name) && !gesperrt ? dsdKarteHtml(name) : '';
}
const _renderJetztDranOhneDsd = renderJetztDran;
renderJetztDran = function () { const r = _renderJetztDranOhneDsd.apply(this, arguments); dsdZeichnen(); return r; };

document.addEventListener('toggle', e => {
  const d = e.target; if (!d.classList || !d.classList.contains('dsd-satz') || !d.isConnected) return;
  const nr = Number(d.dataset.nr); if (d.open) dsdSatzOffen = nr; else if (dsdSatzOffen === nr) dsdSatzOffen = null;
}, true);
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-dsd]'); if (!b) return;
  const id = b.dataset.id || currentTestId, name = document.getElementById('startName').value.trim();
  if (istDsd(id)) dsdSatzOffen = TESTS[id].dsdSatz;   // beim Zurückkommen ist derselbe Satz offen
  if (b.dataset.dsd === 'start') startTest(id, name);
  else if (b.dataset.dsd === 'loesung') dsdLoesungZeigen(id, name, false);
  else if (b.dataset.dsd === 'ergebnis') zeigeErgebnis(id, name);
  else if (b.dataset.dsd === 'ansehen') nochmalAnsehen(id, name, b);
  else if (b.dataset.dsd === 'zurueck') geheZurueck();
});

// ---------------- BILDER (Hören Teil 1) ----------------
const _basisBilderOhneDsd = basisBilder, dsdBilderGeladen = {};
basisBilder = function (id) {
  if (!istDsd(id)) return _basisBilderOhneDsd.apply(this, arguments);
  const f = TESTS[id].bilderDatei;
  if (!f || dsdBilderGeladen[f]) return Promise.resolve();
  return ladeSkript(f).then(() => { dsdBilderGeladen[f] = dsdBilderDa(id); });   // nicht geladen (kein Netz): beim nächsten Öffnen wieder versuchen
};
function dsdBilderDa(id) { return TESTS[id].abschnitte.every(a => (a.items || []).every(i => (i.bilder || []).every(n => !!iconSrc(n)))); }

// ---------------- TEST ÖFFNEN ----------------
const _startTestOhneDsd = startTest;
startTest = async function (testId, name, ansehen) {
  dsdTonStopp();
  const r = await _startTestOhneDsd.apply(this, arguments);
  const v = document.getElementById('view-test'), t = TESTS[testId], knopf = document.getElementById('submitBtn');
  if (currentTestId !== testId || v.classList.contains('hidden')) return r;
  v.classList.toggle('dsd-test', istDsd(testId)); v.classList.toggle('dsd-loesung', !!(istDsdAuto(testId) && ansehen));
  knopf.textContent = istDsdAuto(testId) ? 'Auswerten' : 'Test abschicken';
  if (!istDsd(testId)) return r;
  const body = document.getElementById('abschlussBody');
  if (t.ton) dsdTonEinbauen(t, name, body);
  if (t.bilderDatei && !dsdBilderDa(testId)) body.insertAdjacentHTML('afterbegin', '<p class="dsd-meldung">Die Bilder konnten nicht geladen werden. <button type="button" class="btn small" data-dsd="start">Nochmal versuchen</button></p>');
  if (ansehen && istDsdAuto(testId)) dsdMarkieren(t, ansehen, body);
  return r;
};

// ---------------- TON ----------------
// Lädt erst beim Tippen auf „Anhören“ (preload none). Die Stelle wird alle paar Sekunden gemerkt: Nach einem Abbruch oder
// beim nächsten Öffnen geht es dort weiter.
function dsdTonStopp() { document.querySelectorAll('#view-test audio').forEach(a => a.pause()); }
const dsdZeit = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function dsdTonEinbauen(t, name, body) {
  const key = 'daz_dsdton:' + slug(name) + ':' + t.ton.split('?')[0];
  const lesen = () => { try { return Number(localStorage.getItem(key)) || 0; } catch (e) { return 0; } };
  const merken = s => { try { if (s > 0) localStorage.setItem(key, String(Math.floor(s))); else localStorage.removeItem(key); } catch (e) { /* egal */ } };
  const box = document.createElement('div'); box.className = 'dsd-ton dsd-frei';
  box.innerHTML = `<div class="dsd-ton-knoepfe"><button type="button" class="btn dsd-ton-start">Anhören</button>
      <button type="button" class="btn secondary dsd-ton-zurueck" hidden>10 Sek. zurück</button><button type="button" class="btn secondary dsd-ton-anfang" hidden>Von vorn</button></div>
    <div class="dsd-ton-spur"><input type="range" class="dsd-ton-regler" min="0" max="${t.tonDauer}" step="1" value="0" aria-label="Stelle im Hörtext"><span class="dsd-ton-zeit"></span></div>
    <p class="dsd-ton-meldung" role="status"></p><audio preload="none" src="${escAttr(t.ton)}"></audio>`;
  const nach = body.querySelector('.beispiel-box') || body.querySelector('.auftrag');
  if (nach) nach.after(box); else body.prepend(box);
  const a = box.querySelector('audio'), q = s => box.querySelector(s), start = q('.dsd-ton-start'), regler = q('.dsd-ton-regler'), meldung = q('.dsd-ton-meldung');
  let stelle = lesen(), gemerkt = stelle, zieht = false, warten = null;
  if (stelle >= t.tonDauer - 2) stelle = 0;
  const zeichnen = () => {
    if (!zieht) regler.value = stelle;
    q('.dsd-ton-zeit').textContent = dsdZeit(zieht ? Number(regler.value) : stelle) + ' / ' + dsdZeit(t.tonDauer);
    start.textContent = !a.paused ? 'Pause' : stelle > 0 ? 'Weiter hören' : 'Anhören';
    q('.dsd-ton-zurueck').hidden = q('.dsd-ton-anfang').hidden = !(stelle > 0);
  };
  const springe = s => { stelle = Math.max(0, Math.min(t.tonDauer, s)); if (a.readyState > 0) a.currentTime = stelle; merken(stelle); zeichnen(); };
  const abbruch = () => { clearTimeout(warten); a.pause(); merken(stelle); meldung.textContent = 'Das Internet ist gerade weg. Tippe auf „Weiter hören“, wenn es wieder da ist.'; zeichnen(); start.textContent = 'Weiter hören'; };
  const spielen = () => {
    meldung.textContent = 'Wird geladen …';
    if (a.error || a.networkState === 3) a.load();   // nach einem Abbruch neu verbinden
    if (a.readyState === 0) a.addEventListener('loadedmetadata', () => { if (stelle > 0) a.currentTime = stelle; }, { once: true });
    const p = a.play(); if (p) p.catch(e => { if (e.name !== 'AbortError') abbruch(); });
  };
  start.addEventListener('click', () => { if (a.paused) spielen(); else a.pause(); });
  q('.dsd-ton-zurueck').addEventListener('click', () => springe(stelle - 10));
  q('.dsd-ton-anfang').addEventListener('click', () => springe(0));
  regler.addEventListener('input', () => { zieht = true; zeichnen(); });
  regler.addEventListener('change', () => { zieht = false; springe(Number(regler.value)); });
  a.addEventListener('timeupdate', () => { if (a.readyState === 0 || (a.currentTime === 0 && stelle > 0 && a.paused)) return; stelle = a.currentTime; if (Math.abs(stelle - gemerkt) >= 3) { gemerkt = stelle; merken(stelle); } zeichnen(); });
  a.addEventListener('playing', () => { clearTimeout(warten); meldung.textContent = ''; zeichnen(); });
  a.addEventListener('waiting', () => { clearTimeout(warten); meldung.textContent = 'Wird geladen …'; warten = setTimeout(() => { if (!a.paused) abbruch(); }, 20000); });
  a.addEventListener('pause', () => { clearTimeout(warten); if (/geladen/.test(meldung.textContent)) meldung.textContent = ''; merken(stelle); zeichnen(); });
  a.addEventListener('ended', () => { stelle = 0; gemerkt = 0; merken(0); zeichnen(); });
  a.addEventListener('error', abbruch);
  zeichnen();
}
// Ton aus, sobald eine andere Ansicht kommt (auch über die Zurück-Taste)
const _zeigeViewNurOhneDsd = zeigeViewNur;
zeigeViewNur = function (id) { if (id !== 'view-test') dsdTonStopp(); const r = _zeigeViewNurOhneDsd.apply(this, arguments); if (id === 'view-start') dsdZeichnen(); return r; };   // Startseite: Karte sofort mit neuem Stand

// ---------------- AUSWERTEN ----------------
// Vor dem normalen Abschicken abfangen (Lesen/Hören gehen nicht als Abgabe an die Lehrkraft)
document.addEventListener('click', e => {
  if (!e.target.closest || !e.target.closest('#submitBtn') || !istDsdAuto(currentTestId) || testAnsehen) return;
  e.stopPropagation(); e.preventDefault(); dsdAuswerten();
}, true);
async function dsdAuswerten() {
  const id = currentTestId, name = currentStudentName, t = TESTS[id], sl = slug(name), btn = document.getElementById('submitBtn');
  const antworten = {};
  document.querySelectorAll('#abschlussBody [data-key]').forEach(el => { if (el.value) antworten[el.getAttribute('data-key')] = el.value; });
  const meta = abschlussState.fieldMeta || [], offen = meta.filter(m => !antworten[m.key]).length;
  if (offen && !confirm((offen === 1 ? 'Eine Aufgabe ist' : offen + ' Aufgaben sind') + ' noch offen. Trotzdem auswerten?')) return;
  if (!doppelteAuswahlOk(t)) return;
  btn.disabled = true; btn.textContent = 'Wird gespeichert …'; dsdTonStopp(); autosaveAbbrechen();
  try {
    await autosaveLaufend.catch(() => {});
    const punkte = meta.filter(m => antworten[m.key] && pruefeFeld(m, antworten[m.key])).length, alt = dsdTeilStand(id, sl);
    const neu = { am: new Date().toISOString(), punkte, max: meta.length, best: Math.max(punkte, alt ? alt.best || 0 : 0), versuche: (alt ? alt.versuche || 1 : 0) + 1, antworten };
    const key = dsdKey(id, sl), entwurf = progressKeyFor(id, name);
    dsdMeine[key] = neu;
    if (progressCache.pausierteTests) progressCache.pausierteTests.delete(id);
    await abgabeSichernUndSenden([{ key, value: JSON.stringify(neu) }, { key: entwurf, loeschen: true }], entwurf);   // zuerst aufs Gerät, dann senden
    if (currentTestId === id && aktuelleView === 'view-test') await dsdLoesungZeigen(id, name, true);
  } catch (e) {
    console.error('DSD speichern', e);
    alert('Das Ergebnis konnte nicht gespeichert werden. Deine Antworten sind noch da. Bitte versuche es gleich noch einmal.');
    btn.textContent = 'Auswerten';
  }
  btn.disabled = false;
}
function dsdLoesungZeigen(id, name) {
  const s = dsdTeilStand(id, slug(name));
  if (s) return startTest(id, name, { testId: id, timestamp: s.am, felderAntworten: s.antworten || {}, dsd: s });
}
function dsdMarkieren(t, sub, body) {
  let richtig = 0; const meta = abschlussState.fieldMeta || [];
  meta.forEach(m => {
    const el = body.querySelector(`[data-key="${m.key}"]`), item = el && el.closest('.gen-item'); if (!item) return;
    const w = sub.felderAntworten[m.key], ok = !!w && pruefeFeld(m, w), soll = Array.isArray(m.acceptable) ? m.acceptable[0] : m.acceptable;
    if (ok) richtig++;
    item.classList.add(ok ? 'dsd-richtig' : 'dsd-falsch');
    item.querySelectorAll('.mc-opt').forEach(o => { const x = o.getAttribute('data-wert'); if (x === soll) o.classList.add('correct'); else if (x === w) o.classList.add('incorrect'); });
    item.insertAdjacentHTML('beforeend', `<p class="dsd-loesung-zeile">${ok ? '✓ Richtig' : (w ? '✗ Falsch.' : '✗ Keine Antwort.') + ' Richtig ist: <strong>' + escapeHtml(soll) + '</strong>'}</p>`);
  });
  const knoepfe = '<div class="dsd-ende dsd-frei"><button type="button" class="btn" data-dsd="start">Nochmal üben</button> <button type="button" class="btn secondary" data-dsd="zurueck">Zurück</button></div>';
  body.insertAdjacentHTML('afterbegin', `<div class="dsd-ergebnis dsd-frei" role="status"><strong>${richtig} von ${meta.length} richtig</strong><span>Unten siehst du bei jeder Aufgabe die Lösung.${t.hoertext ? ' Du kannst den Text noch einmal hören und dabei mitlesen.' : ''}</span></div>`);
  if (t.hoertext) {
    const h = `<details class="dsd-hoertext dsd-frei"><summary>Hörtext mitlesen</summary>${t.hoertext.map(z => /^(Szene|Aufgabe|Nummer) \d+$/.test(z) ? `<h3>${escapeHtml(z)}</h3>` : `<p>${escapeHtml(z).replace(/^([A-ZÄÖÜ][\wäöüß]*(?: [A-Z])?:) /, '<strong>$1</strong> ')}</p>`).join('')}</details>`;
    const ton = body.querySelector('.dsd-ton'); if (ton) ton.insertAdjacentHTML('afterend', h); else body.insertAdjacentHTML('beforeend', h);
  }
  body.insertAdjacentHTML('beforeend', knoepfe);
}
