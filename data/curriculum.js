/* ==========================================================================
   curriculum.js — LERNPFAD: welche Tests/Übungen es gibt und in welcher Reihenfolge.

   Reihenfolge = Freischalt-Reihenfolge (sequenziell). Jede Stufe hat:
     id     — stabile Kennung (NIE ändern; wird bei "Zugriff manuell freischalten" gespeichert)
     name   — Anzeigename
     niveau — "A1" | "A2" | "B1" (bestimmt die Niveau-Auswahl auf der Startseite)
     items  — IDs der Tests/Übungen in dieser Reihenfolge (die IDs kommen aus data/*.js)
   …_gb_… = Grammatik-Bausteine (22.12.2026). Kinder, die schon alte Grammatik-Blöcke begonnen haben, machen
   dort weiter: lernpfadFuer() in shared.js bestimmt den Weg je Kind.

   Neues Lernfeld: Inhalte in data/<datei>.js anlegen, Datei im Lader der beiden HTML-Dateien
   eintragen und hier eine neue Stufe ergänzen (am passenden Platz in der Liste).
   ========================================================================== */

const CURRICULUM = [
  // ---- A1: Lernfelder aus der Werkstattarbeit (vor dem Grammatik-Training) ----
  { id: "a1_lf1", name: "A1.1 Grundschrift", niveau: "A1", items: ["a1_lf1_schritt1", "a1_lf1_schritt2", "a1_lf1_memory", "a1_lf1_schritt3", "a1_lf1_schritt4", "a1_lf1_schritt5", "a1_lf1_wortbauen", "a1_lf1_abschlusstest"] },
  { id: "a1_lf2", name: "A1.2 Begrüßung", niveau: "A1", items: ["a1_lf2_blatt1", "a1_lf2_schritt1", "a1_lf2_blatt2", "a1_lf2_schritt2", "a1_gb_saetze", "a1_lf2_blatt3", "a1_lf2_schritt3", "a1_lf2_zahlenmemory", "a1_lf2_abschlusstest"] },
  { id: "a1_lf3", name: "A1.3 Personen", niveau: "A1", items: ["a1_lf3_blatt1", "a1_lf3_schritt1", "a1_lf3_blatt2", "a1_lf3_schritt2", "a1_lf3_blatt3", "a1_lf3_schritt3", "a1_lf3_blatt4", "a1_lf3_schritt4", "a1_gb_verben", "a1_lf3_blatt5", "a1_lf3_schritt5", "a1_gb_familie", "a1_lf3_memory", "a1_lf3_abschlusstest"] },
  { id: "a1_lf4", name: "A1.4 Zahlen und Zeiten", niveau: "A1", items: ["a1_lf4_blatt1", "a1_lf4_schritt1", "a1_lf4_blatt2", "a1_lf4_schritt2", "a1_gb_moegen", "a1_lf4_blatt3", "a1_lf4_schritt3", "a1_gb_modal", "a1_lf4_blatt4", "a1_lf4_schritt4", "a1_lf4_blatt5", "a1_lf4_schritt5", "a1_gb_tagesablauf", "a1_lf4_immer3", "a1_lf4_blatt6", "a1_lf4_schritt7", "a1_gb_gestern", "a1_lf4_abschlusstest"] },
  { id: "a1_lf5", name: "A1.5 Schule", niveau: "A1", items: ["a1_lf5_blatt1", "a1_lf5_schritt1", "a1_gb_artikel", "a1_lf5_blatt2", "a1_lf5_schritt2", "a1_gb_akkusativ", "a1_lf5_memory", "a1_lf5_blatt3", "a1_lf5_schritt3", "a1_lf5_blatt4", "a1_lf5_schritt4", "a1_gb_wo", "a1_lf5_domino", "a1_lf5_abschlusstest"] },
  // ---- A1: Grammatik-Training + Einstufung ----
  { id: "a1_grammatik", name: "Grammatik-Training", niveau: "A1", items: ["a1_gb_bestellen", "a1_gb_mich", "a1_gb_mir", "a1_gb_aber"] },
  { id: "a1_check", name: "Einstufungstest A1", niveau: "A1", items: ["eingangstest_a1"] },
  // ---- A2 ----
  { id: "a2_lf1", name: "Lernfeld 1: Freizeit", niveau: "A2", items: ["a2_lf1_blatt1", "lf1_schritt1", "a2_gb_verbzwei", "a2_lf1_blatt2", "lf1_schritt2", "a2_gb_perfekt", "lf1_schritt3_domino", "lf1_schritt4_steigern", "a2_gb_vergleichen", "a2_lf1_blatt3", "lf1_schritt5_wortarten", "a2_gb_weil", "lf1_abschlusstest"] },
  { id: "a2_lf2", name: "Lernfeld 2: Wohnen", niveau: "A2", items: ["a2_lf2_blatt1", "lf2_schritt1", "a2_lf2_blatt2", "lf2_schritt2", "a2_lf2_blatt3", "lf2_schritt3", "a2_lf2_blatt4", "lf2_schritt4", "a2_gb_praepdativ", "a2_lf2_blatt5", "lf2_schritt5", "a2_gb_trennbar", "lf2_schritt6_brettspiel", "lf2_abschlusstest"] },
  { id: "a2_lf3", name: "Lernfeld 3: Körper", niveau: "A2", items: ["a2_lf3_blatt1", "lf3_schritt1", "a2_lf3_blatt2", "lf3_schritt2", "a2_lf3_blatt3", "lf3_schritt3", "a2_lf3_blatt4", "lf3_schritt4", "a2_gb_reflexiv", "a2_lf3_blatt5", "lf3_schritt5", "a2_gb_ratschlag", "a2_lf3_blatt6", "lf3_schritt6", "a2_lf3_blatt7", "lf3_schritt7", "a2_gb_dass", "lf3_schritt8_quiz", "lf3_abschlusstest"] },
  { id: "a2_lf4", name: "Lernfeld 4: Essen", niveau: "A2", items: ["a2_lf4_blatt1", "lf4_schritt1", "a2_lf4_blatt2", "lf4_schritt2", "a2_lf4_blatt3", "lf4_schritt3", "a2_gb_war", "a2_lf4_blatt4", "lf4_schritt4", "a2_gb_wenn", "lf4_schritt5_schlange", "lf4_abschlusstest"] },
  { id: "a2_lf5", name: "Lernfeld 5: Einkaufen", niveau: "A2", items: ["a2_lf5_blatt1", "lf5_schritt1", "a2_gb_wohin", "a2_lf5_blatt2", "lf5_schritt2", "a2_gb_hoeflich", "a2_lf5_blatt3", "lf5_schritt3", "lf5_abschlusstest"] },
  // ---- A2: Grammatik-Training ----
  { id: "a2_grammatik", name: "Grammatik-Training", niveau: "A2", items: ["a2_gb_adjektiv", "a2_gb_grossklein", "a2_gb_umzu", "a2_gb_relativ", "a2_gb_werden", "a2_gb_praepakk"] },
  // ---- A2: Schreibanlässe (E-Mails und Brief) ----
  { id: "a2_schreiben", name: "Schreibanlässe (E-Mails & Brief)", niveau: "A2", items: ["a2_schreiben_fahrrad", "a2_schreiben_restaurant", "a2_schreiben_ausflug", "a2_schreiben_bibliothek", "a2_schreiben_absage", "a2_schreiben_umzug", "a2_schreiben_feier", "a2_schreiben_weihnachtsmann"] },
  // ---- B1 (Fortgeschrittenenkurs) ----
  { id: "b1_lf1", name: "B1.1 Unterwegs", niveau: "B1", items: ["b1_lf1_blatt1", "b1_lf1_lesen1", "b1_lf1_schritt1", "b1_gb_zukunft", "b1_lf1_puzzle", "b1_lf1_blatt3", "b1_lf1_lesen3", "b1_lf1_schritt3", "b1_lf1_blatt4", "b1_lf1_schritt4", "b1_lf1_blatt5", "b1_lf1_lesen5", "b1_lf1_schritt5", "b1_lf1_blatt6", "b1_lf1_lesen6", "b1_lf1_schritt6", "b1_gb_genitiv", "b1_lf1_abschlusstest"] },
  { id: "b1_lf2", name: "B1.2 Die Erde", niveau: "B1", items: ["b1_lf2_blatt1", "b1_lf2_lesen1", "b1_lf2_schritt1", "b1_gb_superlativ", "b1_lf2_blatt2", "b1_lf2_lesen2", "b1_lf2_schritt2", "b1_lf2_blatt3", "b1_lf2_lesen3", "b1_lf2_schritt3", "b1_gb_passiv", "b1_lf2_blatt4", "b1_lf2_lesen4", "b1_lf2_schritt4", "b1_lf2_blatt5", "b1_lf2_schritt5", "b1_lf2_abschlusstest"] },
  { id: "b1_lf3", name: "B1.3 Feste", niveau: "B1", items: ["b1_lf3_blatt1", "b1_lf3_lesen1", "b1_lf3_schritt1", "b1_lf3_blatt2", "b1_lf3_lesen2", "b1_lf3_schritt2", "b1_lf3_blatt3", "b1_lf3_schritt3", "b1_lf3_blatt4", "b1_lf3_lesen4", "b1_lf3_schritt4", "b1_gb_praeteritum", "b1_lf3_blatt5", "b1_lf3_lesen5", "b1_lf3_schritt5", "b1_lf3_redelegen", "b1_lf3_abschlusstest"] },
  { id: "b1_lf4", name: "B1.4 Geschichte", niveau: "B1", items: ["b1_lf4_blatt1", "b1_lf4_lesen1", "b1_lf4_schritt1", "b1_lf4_blatt2", "b1_lf4_lesen2", "b1_lf4_schritt2", "b1_gb_zeitangaben", "b1_lf4_blatt3", "b1_lf4_lesen3", "b1_lf4_schritt3", "b1_gb_relativ", "b1_lf4_abschlusstest"] },
  { id: "b1_lf5", name: "B1.5 Politik und Religion", niveau: "B1", items: ["b1_lf5_blatt1", "b1_lf5_lesen1", "b1_lf5_schritt1", "b1_gb_deshalb", "b1_lf5_blatt2", "b1_lf5_lesen2", "b1_lf5_schritt2", "b1_gb_indirekt", "b1_lf5_blatt3", "b1_lf5_lesen3", "b1_lf5_schritt3", "b1_lf5_abschlusstest"] },
  // ---- B1: Grammatik-Training (Gramma-Tipps L1–L6, Paket 2 vom 11.10.2026) ----
  { id: "b1_grammatik", name: "Grammatik-Training", niveau: "B1", items: ["b1_gb_saetze", "b1_gb_infinitiv", "b1_gb_adjektiv"] },
  // ---- B1: Grammatik-Wiederholung (Abschlusstest Nachschlageteil, Paket 3) ----
  { id: "b1_wdh", name: "Grammatik-Wiederholung B1", niveau: "B1", items: ["b1wdh_a", "b1wdh_b", "b1wdh_c", "b1wdh_d", "b1wdh_e", "b1wdh_f", "b1wdh_g", "b1wdh_h", "b1wdh_i", "b1wdh_j", "b1wdh_auswertung"] },
  // ---- B1: Modelltest Fit B1, Lesen und Schreiben (Paket 4) ----
  { id: "b1_modelltest", name: "Modelltest Fit B1", niveau: "B1", items: ["modelltest_lesen1", "modelltest_lesen2", "modelltest_lesen3", "modelltest_lesen4", "modelltest_lesen5", "modelltest_schreiben1", "modelltest_schreiben2", "modelltest_schreiben3"] },
  // ---- Lesen (nach B1) ----
  { id: "a2_lesen", name: "Lesen: Geschichten aus dem Alltag", niveau: "A2", items: ["a2_lesen_breakdance", "a2_lesen_cosplayer", "a2_lesen_burka", "a2_lesen_alim", "a2_lesen_praktikum", "a2_lesen_sprayer", "a2_lesen_amidou"] },
  // ---- Lesespurgeschichten (nach B1) ----
  { id: "a2_lesespur", name: "Lesespurgeschichten", niveau: "A2", items: ["a2_lesespur_bank"] },
];
const NIVEAUS = ["A1", "A2", "B1"]; // B1 aktuell ohne Inhalte, aber schon vorgesehen
