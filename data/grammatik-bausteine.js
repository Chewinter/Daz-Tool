/* Grammatik-Bausteine (O-18, 22.12.2026) — erzeugt von gen_bausteine.py aus lernpfad_bausteine.py, hier nicht von Hand ändern.
   Ein Baustein = ein Thema im Lernpfad. Die Sätze kommen aus den alten Grammatik-Blöcken [Block, Aufgabe, (nur diese Sätze)];
   die alten Blöcke bleiben, weil Abgaben daran hängen und laufende Kinder sie zu Ende machen (lernpfadFuer in shared.js). */
const GRAMMATIK_BAUSTEINE = {
 "a1_gb_saetze":{"titel":"Sätze und Fragen","teile":[["a1_grammatik_block1",1],["a1_grammatik_block1",2],["a1_grammatik_block1",3],["a1_grammatik_block1",5]]},
 "a1_gb_verben":{"titel":"Verben: ich, du, er, sie","teile":[["a1_grammatik_block1",1,[2,3]],["a1_grammatik_block1",4],["a1_grammatik_block2",1],["a1_grammatik_block2",2],["a1_grammatik_block5",5]]},
 "a1_gb_familie":{"titel":"mein, meine, haben","teile":[["a1_grammatik_block1",4,[2,3]],["a1_grammatik_block3",2],["a1_grammatik_block3",4]]},
 "a1_gb_moegen":{"titel":"mögen, gern, nicht","teile":[["a1_grammatik_block3",2,[2,3]],["a1_grammatik_block1",6],["a1_grammatik_block2",6],["a1_grammatik_block2",5],["a1_grammatik_block2",3],["a1_grammatik_block2",4]]},
 "a1_gb_modal":{"titel":"können, müssen, wollen","teile":[["a1_grammatik_block1",6,[2,3]],["a1_grammatik_block5",3],["a1_grammatik_block6",4]]},
 "a1_gb_tagesablauf":{"titel":"Uhrzeit und Tagesablauf","teile":[["a1_grammatik_block5",3,[2,3]],["a1_grammatik_block4",4],["a1_grammatik_block4",5],"neu:tagesablauf","neu:zeitvorne"]},
 "a1_gb_gestern":{"titel":"Gestern: war, hatte, Perfekt","teile":[["a1_grammatik_block4",4,[2,3]],["a1_grammatik_block6",5],["a1_grammatik_block7",2],"neu:perfekt8"]},
 "a1_gb_artikel":{"titel":"ein, eine, Plural, es gibt","teile":[["a1_grammatik_block6",5,[2,3]],["a1_grammatik_block3",3],["a1_grammatik_block3",1],["a1_grammatik_block4",3]]},
 "a1_gb_akkusativ":{"titel":"Akkusativ und kein","teile":[["a1_grammatik_block3",3,[2,3]],["a1_grammatik_block4",1],["a1_grammatik_block4",2],["a1_grammatik_block4",6]]},
 "a1_gb_wo":{"titel":"Wo ist das Heft?","teile":[["a1_grammatik_block4",1,[2,3]],["a1_grammatik_block6",2],["a1_grammatik_block9",1]]},
 "a1_gb_bestellen":{"titel":"Bitten und bestellen","teile":[["a1_grammatik_block6",2,[2,3]],["a1_grammatik_block5",1],["a1_grammatik_block5",4],["a1_grammatik_block7",5],["a1_grammatik_block7",1]]},
 "a1_gb_mich":{"titel":"mich, dich, ihn","teile":[["a1_grammatik_block5",1,[2,3]],["a1_grammatik_block6",3]]},
 "a1_gb_mir":{"titel":"mir, dir, ihm","teile":[["a1_grammatik_block6",3,[2,3]],["a1_grammatik_block6",1],["a1_grammatik_block7",4],["a1_grammatik_block8",3],["a1_grammatik_block8",4]]},
 "a1_gb_aber":{"titel":"aber, denn, größer als","teile":[["a1_grammatik_block6",1,[2,3]],["a1_grammatik_block5",2],["a1_grammatik_block7",3],["a1_grammatik_block8",2]]},
 "a2_gb_verbzwei":{"titel":"Am Samstag spiele ich …","teile":[["a2_grammatik_block1",1]]},
 "a2_gb_perfekt":{"titel":"Was hast du gemacht? Perfekt","teile":[["a2_grammatik_block1",1,[2,3]],["a2_grammatik_block3",1],"neu:perfektsein",["a2_grammatik_block12",4],["a2_grammatik_block7",1]]},
 "a2_gb_vergleichen":{"titel":"Vergleichen","teile":[["a2_grammatik_block3",1,[2,3]],["a2_grammatik_block4",1],["a2_grammatik_block4",3],["a2_grammatik_block4",4]]},
 "a2_gb_weil":{"titel":"Nebensatz mit weil","teile":[["a2_grammatik_block4",1,[2,3]],["a1_grammatik_block9",3],["a2_grammatik_block9",1]]},
 "a2_gb_praepdativ":{"titel":"in, auf, neben, bei: Dativ","teile":[["a1_grammatik_block9",3,[2,3]],["a2_grammatik_block10",1],["a2_grammatik_block10",2],["a2_grammatik_block4",6]]},
 "a2_gb_trennbar":{"titel":"Trennbare Verben","teile":[["a2_grammatik_block10",1,[3,4]],["a2_grammatik_block1",2],["a2_grammatik_block12",1],["a2_grammatik_block12",3],["a2_grammatik_block2",4],["a2_grammatik_block12",2]]},
 "a2_gb_reflexiv":{"titel":"Reflexive Verben","teile":[["a2_grammatik_block1",2,[2,3]],["a2_grammatik_block1",3],["a2_grammatik_block2",2],["a2_grammatik_block2",3]]},
 "a2_gb_ratschlag":{"titel":"Ratschläge geben","teile":[["a2_grammatik_block1",3,[2,3]],["a2_grammatik_block1",4],["a2_grammatik_block3",2],["a2_grammatik_block3",3],["a2_grammatik_block6",3]]},
 "a2_gb_dass":{"titel":"deshalb und dass","teile":[["a2_grammatik_block1",4,[2,3]],["a2_grammatik_block9",2],["a2_grammatik_block3",4]]},
 "a2_gb_war":{"titel":"war, hatte, konnte","teile":[["a2_grammatik_block9",2,[2,3]],["a2_grammatik_block8",2],["a2_grammatik_block2",5]]},
 "a2_gb_wenn":{"titel":"Sätze mit wenn","teile":[["a2_grammatik_block8",2,[3,4]],["a2_grammatik_block5",3],["a2_grammatik_block6",1]]},
 "a2_gb_wohin":{"titel":"Wohin gehst du?","teile":[["a2_grammatik_block5",3,[2,3]],["a1_grammatik_block9",2]]},
 "a2_gb_hoeflich":{"titel":"Höflich: hätte, würde","teile":[["a1_grammatik_block9",2,[2,3]],["a2_grammatik_block6",2],["a2_grammatik_block7",2],["a2_grammatik_block1",5]]},
 "a2_gb_adjektiv":{"titel":"Welche Jacke? Adjektivendungen","teile":[["a2_grammatik_block6",2,[2,3]],["a2_grammatik_block5",2],["a1_grammatik_block9",4],["a1_grammatik_block8",1],["a2_grammatik_block6",4]]},
 "a2_gb_grossklein":{"titel":"Groß und klein","teile":[["a2_grammatik_block5",2,[2,3]],["a2_grammatik_block11",1],["a2_grammatik_block11",2],["a2_grammatik_block2",1],["a2_grammatik_block11",3],["a2_grammatik_block11",4]]},
 "a2_gb_umzu":{"titel":"um … zu, damit, indirekte Fragen","teile":[["a2_grammatik_block11",1,[2,3]],["a2_grammatik_block5",4],["a2_grammatik_block7",5],["a2_grammatik_block9",3]]},
 "a2_gb_relativ":{"titel":"Relativsätze, Präteritum, Konnektoren","teile":[["a2_grammatik_block5",4,[2,3]],["a2_grammatik_block8",1],["a2_grammatik_block8",3],["a2_grammatik_block8",4]]},
 "a2_gb_werden":{"titel":"werden, wer, wo-, da-","teile":[["a2_grammatik_block8",1,[2,3]],["a2_grammatik_block5",1],["a2_grammatik_block7",3],["a2_grammatik_block7",4],["a2_grammatik_block4",5]]},
 "a2_gb_praepakk":{"titel":"Präpositionen mit Akkusativ und Genitiv","teile":[["a2_grammatik_block5",1,[3,4]],["a2_grammatik_block10",3],["a2_grammatik_block10",4],["a2_grammatik_block4",2]]},
 "b1_gb_zukunft":{"titel":"Zukunft mit werden, Was für …?","teile":[["b1_grammatik_block1",6],["b1_grammatik_block1",5]]},
 "b1_gb_genitiv":{"titel":"Genitiv","teile":[["b1_grammatik_block1",6,[3,4]],["b1_grammatik_block2",1],["b1_grammatik_block2",2],["b1_grammatik_block2",8]]},
 "b1_gb_superlativ":{"titel":"Superlativ","teile":[["b1_grammatik_block2",1,[6,7]],["b1_grammatik_block1",1],["b1_grammatik_block1",2]]},
 "b1_gb_passiv":{"titel":"Passiv","teile":[["b1_grammatik_block1",1,[4,5]],["b1_grammatik_block1",7]]},
 "b1_gb_praeteritum":{"titel":"Präteritum und als","teile":[["b1_grammatik_block1",7,[2,3]],["b1_grammatik_block6",1],["b1_grammatik_block6",2],["b1_grammatik_block6",7],["b1_grammatik_block6",6],["b1_grammatik_block6",3],["b1_grammatik_block6",4],["b1_grammatik_block6",5]]},
 "b1_gb_zeitangaben":{"titel":"Zeitangaben, während, Passiv früher","teile":[["b1_grammatik_block6",2,[2,3]],["b1_grammatik_block3",1],["b1_grammatik_block3",2],["b1_grammatik_block3",3],["b1_grammatik_block3",4],["b1_grammatik_block6",8]]},
 "b1_gb_relativ":{"titel":"Relativsätze","teile":[["b1_grammatik_block3",1,[8,9]],["b1_grammatik_block2",5],["b1_grammatik_block2",6],["b1_grammatik_block2",7]]},
 "b1_gb_deshalb":{"titel":"deshalb, um … zu, wozu","teile":[["b1_grammatik_block2",5,[2,3]],["b1_grammatik_block2",3],["b1_grammatik_block2",4],["b1_grammatik_block1",3],["b1_grammatik_block1",4]]},
 "b1_gb_indirekt":{"titel":"Indirekte Fragen","teile":[["b1_grammatik_block2",3,[6,7]],["b1_grammatik_block4",6],["b1_grammatik_block4",7]]},
 "b1_gb_saetze":{"titel":"zwar … aber, so … dass, da, wer, wenn","teile":[["b1_grammatik_block4",6,[3,4]],["b1_grammatik_block3",5],["b1_grammatik_block4",1],["b1_grammatik_block4",2],["b1_grammatik_block4",3],["b1_grammatik_block4",4],["b1_grammatik_block4",5]]},
 "b1_gb_infinitiv":{"titel":"zu + Infinitiv, Konjunktiv II","teile":[["b1_grammatik_block3",5,[2,3]],["b1_grammatik_block5",1],["b1_grammatik_block5",2],["b1_grammatik_block5",3],["b1_grammatik_block5",4]]},
 "b1_gb_adjektiv":{"titel":"Adjektive, wer/was/wo","teile":[["b1_grammatik_block5",2,[3,4]],["b1_grammatik_block5",5],["b1_grammatik_block5",6],["b1_grammatik_block5",7],["b1_grammatik_block5",8]]}};
const GRAMMATIK_NEU = {
 "tagesablauf": {
  "titel": "Trennbare Verben im Tagesablauf",
  "erklaerung": "Manche Verben haben zwei Teile: auf + räumen, an + fangen, mit + kommen.\nDas Verb steht auf Position 2. Der kleine Teil steht am Satzende.\nBeispiel: Der Film **fängt** um 18 Uhr **an**.",
  "uebung": {
   "typ": "text",
   "anleitung": "Schreib den ganzen Satz. Der kleine Teil steht am Ende.",
   "items": [
    {
     "frage": "ich / um 7 Uhr / aufstehen",
     "antwort": "Ich stehe um 7 Uhr auf."
    },
    {
     "frage": "Tom / am Samstag / einkaufen",
     "antwort": "Tom kauft am Samstag ein."
    },
    {
     "frage": "wir / am Abend / fernsehen",
     "antwort": "Wir sehen am Abend fern."
    },
    {
     "frage": "ich / Oma / anrufen",
     "antwort": "Ich rufe Oma an."
    }
   ]
  },
  "heft": true,
  "parallel": [
   [
    {
     "frage": "ich / um 6 Uhr / aufstehen",
     "antwort": "Ich stehe um 6 Uhr auf."
    },
    {
     "frage": "wir / um 8 Uhr / aufstehen",
     "antwort": "Wir stehen um 8 Uhr auf."
    }
   ],
   [
    {
     "frage": "Lea / am Freitag / einkaufen",
     "antwort": "Lea kauft am Freitag ein."
    },
    {
     "frage": "ich / am Montag / einkaufen",
     "antwort": "Ich kaufe am Montag ein."
    }
   ],
   [
    {
     "frage": "ich / am Abend / fernsehen",
     "antwort": "Ich sehe am Abend fern."
    },
    {
     "frage": "wir / am Sonntag / fernsehen",
     "antwort": "Wir sehen am Sonntag fern."
    }
   ],
   [
    {
     "frage": "wir / Opa / anrufen",
     "antwort": "Wir rufen Opa an."
    },
    {
     "frage": "Ali / Tom / anrufen",
     "antwort": "Ali ruft Tom an."
    }
   ]
  ]
 },
 "zeitvorne": {
  "titel": "Zuerst die Zeit: Um 7 Uhr …",
  "erklaerung": "Ein Satz kann mit der Zeit beginnen. Das Verb bleibt auf Position 2. Danach kommt das Subjekt (ich, du, er …).\nBeispiel: Ich spiele am Montag Fußball. → Am Montag **spiele ich** Fußball.",
  "uebung": {
   "typ": "text",
   "anleitung": "Schreib den Satz neu. Beginne mit der Zeit.",
   "items": [
    {
     "frage": "Ich stehe um 6 Uhr auf.",
     "antwort": "Um 6 Uhr stehe ich auf."
    },
    {
     "frage": "Wir essen am Mittag Suppe.",
     "antwort": "Am Mittag essen wir Suppe."
    },
    {
     "frage": "Ali lernt am Abend Deutsch.",
     "antwort": "Am Abend lernt Ali Deutsch."
    },
    {
     "frage": "Ich gehe jetzt nach Hause.",
     "antwort": "Jetzt gehe ich nach Hause."
    }
   ]
  },
  "heft": true,
  "parallel": [
   [
    {
     "frage": "Wir stehen um 7 Uhr auf.",
     "antwort": "Um 7 Uhr stehen wir auf."
    },
    {
     "frage": "Er steht um 9 Uhr auf.",
     "antwort": "Um 9 Uhr steht er auf."
    }
   ],
   [
    {
     "frage": "Ich esse am Abend Brot.",
     "antwort": "Am Abend esse ich Brot."
    },
    {
     "frage": "Sie isst am Morgen Obst.",
     "antwort": "Am Morgen isst sie Obst."
    }
   ],
   [
    {
     "frage": "Lea lernt am Montag Mathe.",
     "antwort": "Am Montag lernt Lea Mathe."
    },
    {
     "frage": "Tom lernt am Dienstag Englisch.",
     "antwort": "Am Dienstag lernt Tom Englisch."
    }
   ],
   [
    {
     "frage": "Wir gehen heute ins Kino.",
     "antwort": "Heute gehen wir ins Kino."
    },
    {
     "frage": "Er geht morgen zum Arzt.",
     "antwort": "Morgen geht er zum Arzt."
    }
   ]
  ]
 },
 "perfekt8": {
  "titel": "Acht wichtige Verben im Perfekt",
  "erklaerung": "haben oder sein steht auf Position 2, das Partizip am Satzende.\nOft: ge + Stamm + t (tanzen → getanzt).\nManche Partizipien enden auf -en. Lerne sie auswendig (finden → gefunden, laufen → gelaufen).",
  "uebung": {
   "typ": "text",
   "anleitung": "Ergänze das Partizip.",
   "items": [
    {
     "frage": "Ich habe Deutsch ___. (lernen)",
     "antwort": "gelernt"
    },
    {
     "frage": "Wir haben Musik ___. (hören)",
     "antwort": "gehört"
    },
    {
     "frage": "Er hat ein Heft ___. (kaufen)",
     "antwort": "gekauft"
    },
    {
     "frage": "Mama hat Suppe ___. (kochen)",
     "antwort": "gekocht"
    },
    {
     "frage": "Sie hat ein Buch ___. (lesen)",
     "antwort": "gelesen"
    },
    {
     "frage": "Ich habe Wasser ___. (trinken)",
     "antwort": "getrunken"
    },
    {
     "frage": "Tom hat einen Brief ___. (schreiben)",
     "antwort": "geschrieben"
    },
    {
     "frage": "Sie ist nach Hause ___. (kommen)",
     "antwort": "gekommen"
    }
   ]
  },
  "heft": true,
  "parallel": [
   [
    {
     "frage": "Wir haben Mathe ___. (lernen)",
     "antwort": "gelernt"
    },
    {
     "frage": "Er hat Englisch ___. (lernen)",
     "antwort": "gelernt"
    }
   ],
   [
    {
     "frage": "Ich habe ein Lied ___. (hören)",
     "antwort": "gehört"
    },
    {
     "frage": "Sie hat Radio ___. (hören)",
     "antwort": "gehört"
    }
   ],
   [
    {
     "frage": "Ich habe Brot ___. (kaufen)",
     "antwort": "gekauft"
    },
    {
     "frage": "Wir haben Obst ___. (kaufen)",
     "antwort": "gekauft"
    }
   ],
   [
    {
     "frage": "Papa hat Reis ___. (kochen)",
     "antwort": "gekocht"
    },
    {
     "frage": "Ich habe Tee ___. (kochen)",
     "antwort": "gekocht"
    }
   ],
   [
    {
     "frage": "Ich habe einen Text ___. (lesen)",
     "antwort": "gelesen"
    },
    {
     "frage": "Wir haben die Regeln ___. (lesen)",
     "antwort": "gelesen"
    }
   ],
   [
    {
     "frage": "Er hat Milch ___. (trinken)",
     "antwort": "getrunken"
    },
    {
     "frage": "Wir haben Saft ___. (trinken)",
     "antwort": "getrunken"
    }
   ],
   [
    {
     "frage": "Ich habe eine Karte ___. (schreiben)",
     "antwort": "geschrieben"
    },
    {
     "frage": "Lea hat einen Test ___. (schreiben)",
     "antwort": "geschrieben"
    }
   ],
   [
    {
     "frage": "Er ist zu spät ___. (kommen)",
     "antwort": "gekommen"
    },
    {
     "frage": "Ich bin um 8 Uhr ___. (kommen)",
     "antwort": "gekommen"
    }
   ]
  ]
 },
 "perfektsein": {
  "titel": "Perfekt mit haben oder sein",
  "erklaerung": "Bewegung von A nach B oder eine Veränderung → **sein**: Sie ist geschwommen. Das Baby ist eingeschlafen.\nDie meisten anderen Verben → **haben**: Sie hat getanzt.",
  "uebung": {
   "typ": "text",
   "anleitung": "Ergänze die richtige Form von haben oder sein.",
   "items": [
    {
     "frage": "Ich ___ nach Berlin gefahren.",
     "antwort": "bin"
    },
    {
     "frage": "Er ___ einen Film gesehen.",
     "antwort": "hat"
    },
    {
     "frage": "Wir ___ nach Hause gelaufen.",
     "antwort": "sind"
    },
    {
     "frage": "___ du heute früh aufgestanden?",
     "antwort": "Bist"
    }
   ]
  },
  "heft": true,
  "parallel": [
   [
    {
     "frage": "Ich ___ nach Köln geflogen.",
     "antwort": "bin"
    },
    {
     "frage": "Ich ___ in die Schule gerannt.",
     "antwort": "bin"
    }
   ],
   [
    {
     "frage": "Sie ___ einen Hund gesehen. (eine Person)",
     "antwort": "hat"
    },
    {
     "frage": "Ali ___ seine Freunde gesehen.",
     "antwort": "hat"
    }
   ],
   [
    {
     "frage": "Wir ___ in den Park gelaufen.",
     "antwort": "sind"
    },
    {
     "frage": "Wir ___ zum Bus gelaufen.",
     "antwort": "sind"
    }
   ],
   [
    {
     "frage": "___ du am Sonntag spät aufgestanden?",
     "antwort": "Bist"
    },
    {
     "frage": "___ du schon aufgestanden?",
     "antwort": "Bist"
    }
   ]
  ]
 }
};
(function () {
  const P = window.PARALLEL || (window.PARALLEL = {}), neu = {};
  Object.keys(GRAMMATIK_BAUSTEINE).forEach(id => {
    const b = GRAMMATIK_BAUSTEINE[id], punkte = [], par = {};
    b.teile.forEach((t, k) => {
      const nr = k + 1;
      if (typeof t === 'string') {
        const n = GRAMMATIK_NEU[t.slice(4)], p = Object.assign({ nr }, n); delete p.parallel; punkte.push(p);
        n.parallel.forEach((v, i) => { par[nr + ':' + i] = v; });
        return;
      }
      const alt = ACTIVITIES[t[0]].punkte.find(p => p.nr === t[1]), p = Object.assign({}, alt, { nr });
      p.titel = p.titel.replace(/^Wiederholung: /, '');
      if (t[2]) { p.titel = 'Kurze Wiederholung: ' + p.titel; p.uebung = Object.assign({}, alt.uebung, { items: t[2].map(i => alt.uebung.items[i]) }); }
      (t[2] || alt.uebung.items.map((_, i) => i)).forEach((alt_i, i) => { const v = (P[t[0]] || {})[t[1] + ':' + alt_i]; if (v) par[nr + ':' + i] = v; });
      punkte.push(p);
    });
    neu[id] = { title: 'Grammatik: ' + b.titel, sub: punkte.filter(p => !/^Kurze Wiederholung/.test(p.titel)).map(p => p.titel).join(', '), type: 'grammatikblock', punkte };
    P[id] = par;
  });
  registerActivities(neu);
})();
