/* ==========================================================================
   Erasmus València 2026–27 — Interactive Planner + Live UV.es API Sync
   ========================================================================== */
(function () {
  "use strict";

  const STORAGE_KEYS = {
    liveCache: "erasmus_uv_live_cache_v1",
    show36510: "erasmus_uv_show_36510_v1",
    dyslexia: "erasmus_uv_dyslexia_v1",
    checklist: "erasmus_uv_checklist_v1",
  };

  const MONTHS_LIST = [
    { key: "2027-01", label: "Gen 2027", short: "Gen" },
    { key: "2027-02", label: "Feb 2027", short: "Feb" },
    { key: "2027-03", label: "Mar 2027", short: "Mar" },
    { key: "2027-04", label: "Apr 2027", short: "Apr" },
    { key: "2027-05", label: "Mag 2027", short: "Mag" },
    { key: "2027-06", label: "Giu 2027", short: "Giu" },
    { key: "2027-07", label: "Lug 2027", short: "Lug" },
  ];

  const WEEKDAY_MAP = {
    monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6,
    lunes: 0, martes: 1, miércoles: 2, miercoles: 2, jueves: 3, viernes: 4, sábado: 5, sabado: 5, domingo: 6,
    dilluns: 0, dimarts: 1, dimecres: 2, dijous: 3, divendres: 4, dissabte: 5, diumenge: 6,
  };

  const DYSLEXIA_CHECKLIST_ITEMS = [
    {
      id: "uvd-email",
      title: "Scrivi subito a UVdisability (updestudiantes@uv.es)",
      detail: "Appena arrivi a gennaio 2027 (o anche prima di partire), invia email per fissare un appuntamento e aprire la pratica come studente Erasmus incoming.",
    },
    {
      id: "uvd-docs",
      title: "Prepara la certificazione di dislessia tradotta (EN o ES)",
      detail: "Porta la diagnosi ufficiale (anche tradotta in inglese o spagnolo) e il documento di identità / NIF UV (M95319798).",
    },
    {
      id: "uvd-ita",
      title: "Ottieni l'Informe Técnico de Adaptaciones (ITA)",
      detail: "È il documento ufficiale UV che autorizza misure compensative agli esami (es. +25% tempo aggiuntivo, uso PC/calcolatrice, formato leggibile).",
    },
    {
      id: "uvd-profs",
      title: "Presentati ai 3 docenti nella prima settimana di febbraio",
      detail: "Prof. Joaquín Díaz Boils (Sampling), Prof.ssa Ariadna Fuertes Seder (Databases), Prof.ssa Cristina Portalés / Prof. Fernando Mateo (Data Vis): consegna l'ITA e chiedi se puoi rispondere agli esami in inglese.",
    },
    {
      id: "uvd-thu",
      title: "Avvisa i docenti di Data Visualisation del giovedì alle 15:00",
      detail: "Spiega che arrivi da Tarongers (Sampling & Surveys finisce alle 14:30) col Tram L4: sapere in anticipo che potresti entrare 10 min dopo evita qualsiasi tensione.",
    },
  ];

  const state = {
    data: null,
    dataSource: "Snapshot offline locale",
    activeTab: "calendar",
    show36510: false,
    dyslexiaMode: false,
    selectedMonth: "2027-02",
    selectedDate: "2027-02-01",
    calFilter: "all",
    tlFilter: "all",
    tlQuery: "",
    syncing: false,
    checklistState: {},
  };

  /* -------------------- Utilities -------------------- */
  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parseIsoDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function formatIsoDate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function formatDateIt(iso, opts) {
    const d = parseIsoDate(iso);
    return new Intl.DateTimeFormat("it-IT", opts || {
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(d);
  }

  function formatDateLongIt(iso) {
    return formatDateIt(iso, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  function formatTimestampIt(isoStr) {
    if (!isoStr) return "—";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return new Intl.DateTimeFormat("it-IT", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  }

  function toMinutes(hhmm) {
    if (!hhmm || !hhmm.includes(":")) return 0;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }

  function getCourseMap() {
    const map = {};
    (state.data.courses || []).forEach((c) => {
      map[c.code] = c;
    });
    return map;
  }

  function isCourseVisible(code) {
    const cmap = getCourseMap();
    const c = cmap[code];
    if (!c) return false;
    return c.attending || state.show36510;
  }

  function getVisibleSessions() {
    return (state.data.sessions || []).filter((s) => isCourseVisible(s.courseCode));
  }

  function getVisibleExams() {
    return (state.data.exams || []).filter((e) => isCourseVisible(e.courseCode));
  }

  function showToast(kind, htmlMsg) {
    const el = document.getElementById("syncToast");
    if (!el) return;
    el.className = `toast show ${kind}`;
    el.innerHTML = `<div>${htmlMsg}</div><button class="btn btn-secondary" style="padding:4px 9px;font-size:0.78rem" id="closeToastBtn">Chiudi</button>`;
    const btn = document.getElementById("closeToastBtn");
    if (btn) btn.onclick = () => el.classList.remove("show");
  }

  function updateSyncStatusBar() {
    const dot = document.getElementById("statusDot");
    const txt = document.getElementById("statusText");
    if (!dot || !txt || !state.data) return;
    dot.className = "status-dot" + (state.syncing ? " syncing" : state.dataSource.includes("offline") ? " offline" : "");
    const ts = formatTimestampIt(state.data.meta && state.data.meta.generatedAt);
    txt.innerHTML = `<strong>${escHtml(state.dataSource)}</strong> · Ultimo aggiornamento: <strong>${escHtml(ts)}</strong>`;
  }

  /* -------------------- Live Browser UV.es API Parser -------------------- */
  function normalizeLang(raw) {
    const low = (raw || "").toLowerCase();
    if (low.includes("angl") || low.includes("engl") || low.includes("ingl")) return ["EN", "Inglese"];
    if (low.includes("castell") || low.includes("span") || low.includes("espa")) return ["ES", "Spagnolo"];
    if (low.includes("valenc") || low.includes("catal")) return ["VAL", "Valenciano"];
    return ["ES", raw || "Spagnolo"];
  }

  function parseDmyIso(dmy) {
    const [d, m, y] = dmy.trim().split("/").map(Number);
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  const WEEKDAY_IT = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
  function dayToIt(dayStr) {
    const wd = WEEKDAY_MAP[(dayStr || "").trim().toLowerCase()];
    return wd !== undefined ? WEEKDAY_IT[wd] : dayStr;
  }

  function titleCaseName(name) {
    return name
      .toLowerCase()
      .replace(/(^|[\s\-'])(\S)/g, (_, sep, ch) => sep + ch.toUpperCase());
  }

  function parseLiveUvPage(htmlText, courseCfg, noClassSet) {
    const doc = new DOMParser().parseFromString(htmlText, "text/html");
    const enrolled = new Set(courseCfg.subgroups);

    // 1. Professors from table.tabla-subgrupos
    const profsBySg = {};
    courseCfg.subgroups.forEach((sg) => (profsBySg[sg] = []));
    const subTable = doc.querySelector("table.tabla-subgrupos");
    if (subTable) {
      subTable.querySelectorAll("tr").forEach((tr) => {
        const tds = Array.from(tr.querySelectorAll("td")).map((td) =>
          td.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()
        );
        if (tds.length >= 2) {
          const prof = titleCaseName(tds[0]);
          const sg = tds[1].toUpperCase();
          if (enrolled.has(sg) && prof && !profsBySg[sg].includes(prof)) {
            profsBySg[sg].push(prof);
          }
        }
      });
    }

    // 2. Class time & Examinations from table.tabla-examenes
    const classTime = { startDate: "", endDate: "" };
    const exams = [];
    doc.querySelectorAll("table.tabla-examenes").forEach((tbl) => {
      const fullText = tbl.textContent || "";
      if (fullText.includes("Class time")) {
        tbl.querySelectorAll("tr").forEach((tr) => {
          const tds = Array.from(tr.querySelectorAll("td")).map((x) => x.textContent.trim());
          if (tds.length >= 2) {
            if (/start date/i.test(tds[0]) && /\d{2}\/\d{2}\/\d{4}/.test(tds[1])) {
              classTime.startDate = parseDmyIso(tds[1]);
            }
            if (/end date/i.test(tds[0]) && /\d{2}\/\d{2}\/\d{4}/.test(tds[1])) {
              classTime.endDate = parseDmyIso(tds[1]);
            }
          }
        });
      }
      if (fullText.includes("Examinations") || /convocat/i.test(fullText)) {
        tbl.querySelectorAll("tr").forEach((tr) => {
          const tds = Array.from(tr.querySelectorAll("td")).map((x) =>
            x.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()
          );
          if (tds.length < 3) return;
          const [callRaw, sgRaw, dtRaw] = tds;
          const sgMatch = sgRaw.match(/Subgroup\s+([A-Z0-9\-]+)/i);
          const sg = (sgMatch ? sgMatch[1] : sgRaw).toUpperCase();
          if (courseCfg.examSubgroup && sg !== courseCfg.examSubgroup) return;
          const dtm = dtRaw.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})/);
          if (!dtm) return;
          const isFirst = callRaw.toLowerCase().includes("primera") || callRaw.includes("1");
          const callNum = isFirst ? 1 : 2;
          exams.push({
            id: `exam-${courseCfg.code}-c${callNum}`,
            courseCode: courseCfg.code,
            call: callNum,
            callLabel: callNum === 1 ? "1ª Convocatòria" : "2ª Convocatòria",
            callRaw,
            subgroup: sg,
            date: parseDmyIso(dtm[1]),
            start: dtm[2],
            end: "",
            campus: courseCfg.campus,
            location: courseCfg.campusFull,
            attending: courseCfg.attending,
          });
        });
      }
    });
    exams.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

    // 3. Sessions from li.subgrup-<SG>
    const sessions = [];
    const sgSummary = {};
    const seen = new Set();

    doc.querySelectorAll("li").forEach((li) => {
      const clsMatch = (li.className || "").match(/subgrup-([A-Za-z0-9\-]+)/i);
      if (!clsMatch) return;
      const sg = clsMatch[1].toUpperCase();
      if (!enrolled.has(sg)) return;
      const infoDiv = li.querySelector(".info-asignatura-app");
      if (!infoDiv) return;

      const spans = Array.from(infoDiv.querySelectorAll("span")).map((s) =>
        s.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()
      );

      let langRaw = "";
      for (const sp of spans) {
        if (sp && !/^(Franja|Days|Start|Finish|Place):/.test(sp)) {
          langRaw = sp;
          break;
        }
      }
      const [langCode, langIt] = normalizeLang(langRaw);

      const blocks = [];
      let curr = {};
      for (const sp of spans) {
        if (sp.startsWith("Franja:")) {
          if (curr.franja) {
            blocks.push(curr);
            curr = {};
          }
          curr.franja = sp.slice(7).trim();
        } else if (sp.startsWith("Days:")) {
          curr.day = sp.slice(5).trim();
        } else if (sp.startsWith("Start:")) {
          curr.start = sp.slice(6).trim();
        } else if (sp.startsWith("Finish:")) {
          curr.finish = sp.slice(7).trim();
        } else if (sp.startsWith("Place:")) {
          curr.place = sp.slice(6).trim();
        }
      }
      if (curr.franja) blocks.push(curr);

      const roomsSet = new Set();
      const slotsSet = new Set();
      let countSg = 0;

      for (const blk of blocks) {
        const room = (blk.place || "").trim();
        const dayStr = blk.day || "";
        const startT = blk.start || "";
        const endT = blk.finish || "";
        if (room) roomsSet.add(room);
        if (dayStr && startT && endT) slotsSet.add(`${dayToIt(dayStr)} ${startT}–${endT}`);

        const fm = (blk.franja || "").match(/(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})/);
        if (!fm) continue;
        const dStart = parseIsoDate(parseDmyIso(fm[1]));
        const dEnd = parseIsoDate(parseDmyIso(fm[2]));
        const dates = [];

        if (dStart.getTime() === dEnd.getTime()) {
          dates.push(dStart);
        } else {
          const targetWd = WEEKDAY_MAP[dayStr.toLowerCase()];
          const cur = new Date(dStart.getTime());
          while (cur <= dEnd) {
            const pyWd = (cur.getDay() + 6) % 7; // Mon=0..Sun=6
            const iso = formatIsoDate(cur);
            if ((targetWd === undefined || pyWd === targetWd) && !noClassSet.has(iso)) {
              dates.push(new Date(cur.getTime()));
            }
            cur.setDate(cur.getDate() + 1);
          }
        }

        for (const dObj of dates) {
          const iso = formatIsoDate(dObj);
          const key = `${courseCfg.code}|${sg}|${iso}|${startT}|${endT}`;
          if (seen.has(key)) continue;
          seen.add(key);
          countSg += 1;
          sessions.push({
            id: `cls-${courseCfg.code}-${sg}-${iso}-${startT.replace(":", "")}`,
            type: "class",
            courseCode: courseCfg.code,
            subgroup: sg,
            subgroupLabel: (courseCfg.subgroupLabels && courseCfg.subgroupLabels[sg]) || sg,
            date: iso,
            weekday: (dObj.getDay() + 6) % 7,
            start: startT,
            end: endT,
            room: room || "Da definire su UV",
            campus: courseCfg.campus,
            langCode,
            lang: langIt,
            professors: profsBySg[sg] || [],
            attending: courseCfg.attending,
          });
        }
      }

      sgSummary[sg] = {
        subgroup: sg,
        label: (courseCfg.subgroupLabels && courseCfg.subgroupLabels[sg]) || sg,
        langCode,
        lang: langIt,
        rooms: Array.from(roomsSet).sort(),
        slots: Array.from(slotsSet).sort(),
        professors: profsBySg[sg] || [],
        sessionCount: countSg,
      };
    });

    sessions.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const allProfs = [];
    courseCfg.subgroups.forEach((sg) => {
      (profsBySg[sg] || []).forEach((p) => {
        if (!allProfs.includes(p)) allProfs.push(p);
      });
    });

    return { classTime, exams, sessions, sgSummary, professors: allProfs };
  }

  function computeTransfers(sessions) {
    const byDay = {};
    sessions.forEach((s) => {
      if (!s.attending) return;
      if (!byDay[s.date]) byDay[s.date] = [];
      byDay[s.date].push(s);
    });
    const out = [];
    Object.keys(byDay)
      .sort()
      .forEach((date) => {
        const evs = byDay[date].slice().sort((a, b) => a.start.localeCompare(b.start));
        for (let i = 0; i < evs.length - 1; i++) {
          const a = evs[i];
          const b = evs[i + 1];
          if (a.campus !== b.campus) {
            const gap = toMinutes(b.start) - toMinutes(a.end);
            out.push({
              date,
              fromCourse: a.courseCode,
              fromCampus: a.campus,
              fromEnd: a.end,
              toCourse: b.courseCode,
              toCampus: b.campus,
              toStart: b.start,
              gapMinutes: gap,
              severity: gap < 45 ? "tight" : "ok",
            });
          }
        }
      });
    return out;
  }

  function diffSnapshots(oldData, newData) {
    const changes = [];
    const oldExMap = {};
    (oldData.exams || []).forEach((e) => (oldExMap[e.id] = `${e.date} ${e.start}`));
    (newData.exams || []).forEach((e) => {
      const cur = `${e.date} ${e.start}`;
      if (oldExMap[e.id] && oldExMap[e.id] !== cur) {
        changes.push(`Esame ${e.courseCode} (${e.callLabel}): ${oldExMap[e.id]} → ${cur}`);
      }
    });

    const oldRooms = {};
    (oldData.sessions || []).forEach((s) => (oldRooms[s.id] = s.room));
    let roomChanges = 0;
    (newData.sessions || []).forEach((s) => {
      if (oldRooms[s.id] && oldRooms[s.id] !== s.room) roomChanges++;
    });
    if (roomChanges > 0) changes.push(`${roomChanges} variazioni di aula rilevate`);

    const deltaSess = (newData.sessions || []).length - (oldData.sessions || []).length;
    if (deltaSess !== 0) {
      changes.push(`Numero lezioni cambiato (${(oldData.sessions || []).length} → ${(newData.sessions || []).length})`);
    }
    return changes;
  }

  async function syncLiveFromUV(silent) {
    if (state.syncing || !state.data) return;
    state.syncing = true;
    const syncBtn = document.getElementById("liveSyncBtn");
    if (syncBtn) {
      syncBtn.disabled = true;
      syncBtn.textContent = "↻ Sincronizzazione UV.es...";
    }
    updateSyncStatusBar();

    try {
      const noClassSet = new Set((state.data.holidays || []).map((h) => h.date));
      const baseCourses = state.data.courses;

      const results = await Promise.all(
        baseCourses.map(async (cfg) => {
          const resp = await fetch(cfg.uvUrl, { cache: "no-store" });
          if (!resp.ok) throw new Error(`HTTP ${resp.status} su ${cfg.code}`);
          const htmlText = await resp.text();
          return { cfg, parsed: parseLiveUvPage(htmlText, cfg, noClassSet) };
        })
      );

      const newSessions = [];
      const newExams = [];
      const newCourses = results.map(({ cfg, parsed }) => {
        newSessions.push(...parsed.sessions);
        newExams.push(...parsed.exams);
        return {
          ...cfg,
          classTime: parsed.classTime.startDate ? parsed.classTime : cfg.classTime,
          professors: parsed.professors.length ? parsed.professors : cfg.professors,
          subgroupDetails: cfg.subgroups.map((sg) => parsed.sgSummary[sg]).filter(Boolean),
          sessionCount: parsed.sessions.length,
          exams: parsed.exams.length ? parsed.exams : cfg.exams,
        };
      });

      if (newSessions.length < 40 || newExams.length < 6) {
        throw new Error("Struttura HTML UV inattesa — mantenuto lo snapshot verificato.");
      }

      newSessions.sort((a, b) => (a.date + a.start + a.courseCode).localeCompare(b.date + b.start + b.courseCode));
      newExams.sort((a, b) => (a.date + a.start + a.courseCode).localeCompare(b.date + b.start + b.courseCode));

      const updatedPayload = {
        ...state.data,
        meta: {
          ...state.data.meta,
          generatedAt: new Date().toISOString(),
          source: "Universitat de València — LIVE API (Browser)",
        },
        courses: newCourses,
        sessions: newSessions,
        exams: newExams,
        transfers: computeTransfers(newSessions),
      };

      const diffs = diffSnapshots(state.data, updatedPayload);
      state.data = updatedPayload;
      state.dataSource = "LIVE da www.uv.es (tempo reale)";
      try {
        localStorage.setItem(STORAGE_KEYS.liveCache, JSON.stringify(updatedPayload));
      } catch (_) {}

      renderAll();
      if (!silent) {
        if (diffs.length === 0) {
          showToast(
            "ok",
            `<strong>✓ Sincronizzato LIVE da www.uv.es!</strong> Tutte le 4 schede ufficiali verificate: aule, docenti, date lezioni ed esami sono aggiornati (nessuna variazione rilevata).`
          );
        } else {
          showToast(
            "warn",
            `<strong>⚠️ Aggiornamento LIVE da www.uv.es completato!</strong> Rilevate variazioni: ${diffs.map(escHtml).join(" · ")}`
          );
        }
      }
    } catch (err) {
      if (!silent) {
        showToast(
          "err",
          `<strong>Sincronizzazione LIVE non riuscita</strong> (${escHtml(err.message)}). Stai vedendo comunque lo snapshot verificato più recente.`
        );
      }
    } finally {
      state.syncing = false;
      if (syncBtn) {
        syncBtn.disabled = false;
        syncBtn.textContent = "↻ Aggiorna LIVE da UV.es";
      }
      updateSyncStatusBar();
    }
  }

  /* -------------------- .ICS Calendar Export -------------------- */
  function icsEscape(s) {
    return String(s || "")
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");
  }

  function exportIcs() {
    const cmap = getCourseMap();
    const sessions = getVisibleSessions();
    const exams = getVisibleExams();
    const nowStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Fabio Andreassi//Erasmus Valencia 2026-27//IT",
      "CALSCALE:GREGORIAN",
      "X-WR-CALNAME:Erasmus Valencia 2027 (UV)",
      "X-WR-TIMEZONE:Europe/Madrid",
    ];

    sessions.forEach((s) => {
      const c = cmap[s.courseCode];
      const dtBase = s.date.replace(/-/g, "");
      const tStart = s.start.replace(":", "") + "00";
      const tEnd = s.end.replace(":", "") + "00";
      const summary = `${c.nameEn} (${s.subgroupLabel} · ${s.langCode})`;
      const desc = `Materia: ${c.nameEn} / ${c.nameIt} (${c.code})\\nGruppo: ${s.subgroup} (${s.subgroupLabel})\\nLingua: ${s.lang}\\nDocente: ${(s.professors || []).join(", ")}\\nCampus: ${c.campusFull}`;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${s.id}@erasmus-uv-2027`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART;TZID=Europe/Madrid:${dtBase}T${tStart}`,
        `DTEND;TZID=Europe/Madrid:${dtBase}T${tEnd}`,
        `SUMMARY:${icsEscape(summary)}`,
        `LOCATION:${icsEscape(s.room + " — " + c.address)}`,
        `DESCRIPTION:${icsEscape(desc)}`,
        "END:VEVENT"
      );
    });

    exams.forEach((e) => {
      const c = cmap[e.courseCode];
      const dtBase = e.date.replace(/-/g, "");
      const [hh, mm] = e.start.split(":").map(Number);
      const endH = String(Math.min(hh + 2, 23)).padStart(2, "0");
      const tStart = `${String(hh).padStart(2, "0")}${String(mm).padStart(2, "0")}00`;
      const tEnd = `${endH}${String(mm).padStart(2, "0")}00`;
      const summary = `ESAME ${e.callLabel}: ${c.nameEn} (${c.nameIt})`;
      const desc = `${e.callRaw}\\nSubgroup: ${e.subgroup}\\nValutazione: ${c.evaluation.summary}`;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${e.id}@erasmus-uv-2027`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART;TZID=Europe/Madrid:${dtBase}T${tStart}`,
        `DTEND;TZID=Europe/Madrid:${dtBase}T${tEnd}`,
        `SUMMARY:${icsEscape(summary)}`,
        `LOCATION:${icsEscape(c.campusFull + " — " + c.address)}`,
        `DESCRIPTION:${icsEscape(desc)}`,
        "END:VEVENT"
      );
    });

    lines.push("END:VCALENDAR");
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = state.show36510 ? "Erasmus_Valencia_2027_con_36510.ics" : "Erasmus_Valencia_2027.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(
      "ok",
      `<strong>✓ File calendario scaricato!</strong> Contiene <strong>${sessions.length} lezioni/lab</strong> e <strong>${exams.length} esami</strong>${state.show36510 ? " (inclusa 36510)" : " (esclusa 36510 non frequentata)"}. Puoi importarlo subito in Google Calendar o Apple Calendar.`
    );
  }

  /* -------------------- Render KPIs -------------------- */
  function renderKpis() {
    const grid = document.getElementById("kpiGrid");
    if (!grid || !state.data) return;

    const cmap = getCourseMap();
    const sessions = getVisibleSessions();
    const exams = getVisibleExams();
    const enCount = sessions.filter((s) => s.langCode === "EN").length;
    const labCount = sessions.filter((s) => s.subgroup.includes("-L") || s.subgroup.includes("-I")).length;

    const todayIso = formatIsoDate(new Date());
    const startIso = state.data.meta.termStart;
    const endIso = state.data.meta.erasmusEnd;
    let countdownVal = "";
    let countdownSub = "";

    if (todayIso < startIso) {
      const diffDays = Math.ceil((parseIsoDate(startIso) - parseIsoDate(todayIso)) / 86400000);
      countdownVal = `-${diffDays} giorni`;
      countdownSub = "all'inizio lezioni (1 Feb 2027)";
    } else if (todayIso <= endIso) {
      const nextEv = sessions.find((s) => s.date >= todayIso) || exams.find((e) => e.date >= todayIso);
      if (nextEv) {
        const c = cmap[nextEv.courseCode];
        countdownVal = formatDateIt(nextEv.date);
        countdownSub = `Prossimo: ${c.nameEn} (${nextEv.start})`;
      } else {
        countdownVal = "Sessione Esami";
        countdownSub = "Fine Erasmus: 2 Luglio 2027";
      }
    } else {
      countdownVal = "Completato";
      countdownSub = "Erasmus Spring 2027 concluso";
    }

    const firstCallExams = exams.filter((e) => e.call === 1);
    const shortCourseName = (code) =>
      code === "36425" ? "Data Vis" : code === "36412" ? "Databases" : code === "36517" ? "Sampling" : "Dig. Bus.";
    const examShortList = firstCallExams
      .map((e) => `${formatDateIt(e.date, { day: "numeric", month: "short" })} ${shortCourseName(e.courseCode)}`)
      .join(" · ");

    const tightCount = (state.data.transfers || []).filter((t) => t.severity === "tight").length;

    grid.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Stato Erasmus</div>
        <div class="kpi-value">${escHtml(countdownVal)}</div>
        <div class="kpi-sub">${escHtml(countdownSub)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Materie &amp; Crediti</div>
        <div class="kpi-value">${state.show36510 ? "4 (24 ECTS)" : "3 seguite (18 ECTS)"}</div>
        <div class="kpi-sub">${state.show36510 ? "Inclusa Digital Business (solo LA)" : "+ 6 ECTS Digital Business (solo LA, nascosta)"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Lezioni &amp; Laboratori</div>
        <div class="kpi-value">${sessions.length} sessioni</div>
        <div class="kpi-sub">${labCount} lab informatici · <strong>${enCount} in Inglese</strong> · ${tightCount} gio. stretti</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Esami 1ª Convocatòria</div>
        <div class="kpi-value">${firstCallExams.length} appelli</div>
        <div class="kpi-sub">${escHtml(examShortList)} (+ 2ª conv. 28 Giu–2 Lug)</div>
      </div>
    `;
  }

  /* -------------------- Render Calendar Tab -------------------- */
  function sessionMatchesCalFilter(s) {
    if (state.calFilter === "all") return true;
    if (state.calFilter === "exams") return false;
    if (state.calFilter === "Tarongers" || state.calFilter === "Burjassot") return s.campus === state.calFilter;
    if (state.calFilter === "EN") return s.langCode === "EN";
    return s.courseCode === state.calFilter;
  }

  function examMatchesCalFilter(e) {
    if (state.calFilter === "all" || state.calFilter === "exams") return true;
    if (state.calFilter === "Tarongers" || state.calFilter === "Burjassot") return e.campus === state.calFilter;
    if (state.calFilter === "EN") return false;
    return e.courseCode === state.calFilter;
  }

  function renderCalendarTab() {
    const cmap = getCourseMap();

    // Month selector buttons
    const monthBar = document.getElementById("monthPills");
    monthBar.innerHTML = MONTHS_LIST.map(
      (m) =>
        `<button class="month-pill ${state.selectedMonth === m.key ? "active" : ""}" data-month="${m.key}">${m.label}</button>`
    ).join("");
    monthBar.querySelectorAll(".month-pill").forEach((btn) => {
      btn.onclick = () => {
        state.selectedMonth = btn.dataset.month;
        // Pick first day in that month that has an event, or 1st of month
        const firstEv = getVisibleSessions().find((s) => s.date.startsWith(state.selectedMonth))
          || getVisibleExams().find((e) => e.date.startsWith(state.selectedMonth));
        state.selectedDate = firstEv ? firstEv.date : `${state.selectedMonth}-01`;
        renderCalendarTab();
      };
    });

    // Filter chips
    const filterBar = document.getElementById("calFilterBar");
    const chips = [
      { id: "all", label: "Tutte" },
      { id: "36517", label: "Sampling & Surveys", color: "#0072B2" },
      { id: "36412", label: "Databases", color: "#009E73" },
      { id: "36425", label: "Data Visualisation", color: "#D55E00" },
      ...(state.show36510 ? [{ id: "36510", label: "Digital Business (solo LA)", color: "#64748B" }] : []),
      { id: "exams", label: "Solo Esami", color: "#B91C52" },
      { id: "Tarongers", label: "Solo Tarongers" },
      { id: "Burjassot", label: "Solo Burjassot" },
      { id: "EN", label: "🇬🇧 Solo Inglese" },
    ];
    filterBar.innerHTML = chips
      .map(
        (ch) =>
          `<button class="chip ${state.calFilter === ch.id ? "active" : ""}" data-filter="${ch.id}">
            ${ch.color ? `<span class="chip-dot" style="background:${ch.color}"></span>` : ""}
            ${escHtml(ch.label)}
          </button>`
      )
      .join("");
    filterBar.querySelectorAll(".chip").forEach((btn) => {
      btn.onclick = () => {
        state.calFilter = btn.dataset.filter;
        renderCalendarTab();
      };
    });

    // Build indexes by date
    const sessionsByDate = {};
    getVisibleSessions().forEach((s) => {
      if (!sessionMatchesCalFilter(s)) return;
      (sessionsByDate[s.date] = sessionsByDate[s.date] || []).push(s);
    });
    const examsByDate = {};
    getVisibleExams().forEach((e) => {
      if (!examMatchesCalFilter(e)) return;
      (examsByDate[e.date] = examsByDate[e.date] || []).push(e);
    });
    const holidayByDate = {};
    (state.data.holidays || []).forEach((h) => (holidayByDate[h.date] = h));
    const milestoneByDate = {};
    (state.data.milestones || []).forEach((m) => {
      if (m.category !== "exam_window") {
        (milestoneByDate[m.date] = milestoneByDate[m.date] || []).push(m);
      }
    });
    const tightTransferByDate = {};
    (state.data.transfers || []).forEach((t) => {
      if (t.severity === "tight") tightTransferByDate[t.date] = t;
    });

    // Month grid calculation (Monday-first)
    const [yr, mo] = state.selectedMonth.split("-").map(Number);
    const firstOfMonth = new Date(yr, mo - 1, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
    const daysInMonth = new Date(yr, mo, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const todayIso = formatIsoDate(new Date());

    let gridHtml = "";
    for (let idx = 0; idx < totalCells; idx++) {
      const cellDate = new Date(yr, mo - 1, 1 - startOffset + idx);
      const iso = formatIsoDate(cellDate);
      const isOutside = cellDate.getMonth() !== mo - 1;
      const dow = (cellDate.getDay() + 6) % 7;
      const isWeekend = dow >= 5;
      const hol = holidayByDate[iso];
      const daySess = sessionsByDate[iso] || [];
      const dayEx = examsByDate[iso] || [];
      const dayMs = milestoneByDate[iso] || [];
      const tight = tightTransferByDate[iso];

      const classes = ["cal-cell"];
      if (isOutside) classes.push("outside");
      if (isWeekend) classes.push("weekend");
      if (hol) classes.push("holiday");
      if (dayEx.length) classes.push("exam-day");
      if (iso === state.selectedDate) classes.push("selected");

      let pills = "";
      if (hol) {
        pills += `<span class="ev-pill holiday-pill" title="${escHtml(hol.name)}">🎉 ${escHtml(hol.name.split("(")[0].trim())}</span>`;
      }
      dayMs.forEach((ms) => {
        pills += `<span class="ev-pill milestone-pill" title="${escHtml(ms.title)}">★ ${escHtml(ms.title)}</span>`;
      });
      dayEx.forEach((ex) => {
        const c = cmap[ex.courseCode];
        const exShort = c.code === "36425" ? "Data Vis" : c.code === "36412" ? "Databases" : c.code === "36517" ? "Sampling" : "Dig. Bus.";
        pills += `<span class="ev-pill exam" title="ESAME ${escHtml(c.nameEn)} ${ex.start}">🎓 ${ex.start} ${escHtml(exShort)} (${ex.call}ª)</span>`;
      });
      daySess.forEach((s) => {
        const c = cmap[s.courseCode];
        const shortName = c.code === "36517" ? "Sampling" : c.code === "36412" ? "Databases" : c.code === "36425" ? "Data Vis" : "Dig. Bus.";
        const enFlag = s.langCode === "EN" ? "🇬🇧 " : "";
        pills += `<span class="ev-pill ${!c.attending ? "nola" : ""}" style="background:${c.colorSoft};color:${c.color};border-left-color:${c.color}" title="${escHtml(c.nameEn)} ${s.start}-${s.end} · ${escHtml(s.room)}">${s.start} ${enFlag}${shortName}</span>`;
      });

      gridHtml += `
        <div class="${classes.join(" ")}" data-date="${iso}">
          <div class="cal-day-head">
            <span class="cal-day-num ${iso === todayIso ? "today" : ""}">${cellDate.getDate()}</span>
            ${tight && !isOutside && state.calFilter === "all" ? `<span class="cal-transfer-flag" title="Transito stretto Tarongers → Burjassot (${tight.gapMinutes} min)">⚠️ ${tight.gapMinutes}m</span>` : ""}
          </div>
          ${pills}
        </div>
      `;
    }

    const calGrid = document.getElementById("calGrid");
    calGrid.innerHTML = gridHtml;
    calGrid.querySelectorAll(".cal-cell").forEach((cell) => {
      cell.onclick = () => {
        state.selectedDate = cell.dataset.date;
        if (!state.selectedDate.startsWith(state.selectedMonth)) {
          const targetMonth = state.selectedDate.slice(0, 7);
          if (MONTHS_LIST.some((m) => m.key === targetMonth)) {
            state.selectedMonth = targetMonth;
          }
        }
        renderCalendarTab();
      };
    });

    renderDayDetailPanel(state.selectedDate);
  }

  function renderDayDetailPanel(iso) {
    const panel = document.getElementById("dayDetailPanel");
    if (!panel) return;
    const cmap = getCourseMap();

    const daySess = getVisibleSessions().filter((s) => s.date === iso);
    const dayEx = getVisibleExams().filter((e) => e.date === iso);
    const hol = (state.data.holidays || []).find((h) => h.date === iso);
    const dayMs = (state.data.milestones || []).filter((m) => m.date === iso);
    const dayTransfers = (state.data.transfers || []).filter((t) => t.date === iso);

    let html = `<h3>${escHtml(formatDateLongIt(iso))}</h3>`;

    if (hol) {
      html += `<div class="detail-event" style="border-left-color:var(--holiday);background:var(--holiday-soft)">
        <div class="detail-event-title">🎉 ${escHtml(hol.name)}</div>
        <div class="detail-meta">Nessuna lezione secondo il calendario accademico UV 2026–27.</div>
      </div>`;
    }

    dayMs.forEach((ms) => {
      html += `<div class="detail-event" style="border-left-color:#0284c7;background:#f0f9ff">
        <div class="detail-event-title">★ ${escHtml(ms.title)}</div>
        <div class="detail-meta">
          <span>📍 ${escHtml(ms.location)}</span>
          <span>${escHtml(ms.notes)}</span>
        </div>
      </div>`;
    });

    dayEx.forEach((ex) => {
      const c = cmap[ex.courseCode];
      html += `<div class="detail-event" style="border-left-color:var(--exam);background:var(--exam-soft)">
        <div class="detail-event-time" style="color:var(--exam)">🎓 ESAME · ${escHtml(ex.start)} (${escHtml(ex.callLabel)})</div>
        <div class="detail-event-title">${escHtml(c.nameEn)} <span style="font-weight:500;color:var(--text-muted)">(${escHtml(c.nameIt)})</span></div>
        <div class="detail-meta">
          <span>🏫 ${escHtml(c.campusFull)}</span>
          <span>Gruppo esame: <strong>${escHtml(ex.subgroup)}</strong> · Valutazione: ${escHtml(c.evaluation.summary)}</span>
          <a href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Apri sede su Google Maps ↗</a>
        </div>
      </div>`;
    });

    daySess.forEach((s) => {
      const c = cmap[s.courseCode];
      const langBadge =
        s.langCode === "EN"
          ? `<span class="badge badge-lang-en">🇬🇧 Inglese</span>`
          : `<span class="badge badge-lang-es">🇪🇸 Spagnolo</span>`;
      const campusBadge =
        s.campus === "Tarongers"
          ? `<span class="badge badge-campus-t">Tarongers</span>`
          : `<span class="badge badge-campus-b">Burjassot (ETSE)</span>`;

      html += `<div class="detail-event" style="border-left-color:${c.color};${!c.attending ? "border-style:dashed;opacity:0.82" : ""}">
        <div class="detail-event-time" style="color:${c.color}">${escHtml(s.start)} – ${escHtml(s.end)} · ${escHtml(s.subgroupLabel)} (${escHtml(s.subgroup)})</div>
        <div class="detail-event-title">${escHtml(c.nameEn)} <span style="font-weight:500;color:var(--text-muted)">(${escHtml(c.nameIt)})</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:5px;margin:5px 0">
          ${campusBadge} ${langBadge}
          ${!c.attending ? `<span class="badge badge-nola">Solo LA — Non frequentata</span>` : ""}
        </div>
        <div class="detail-meta">
          <span>🚪 <strong>Aula:</strong> ${escHtml(s.room)}</span>
          <span>👩‍🏫 <strong>Docente:</strong> ${escHtml((s.professors || []).join(", ") || "Vedi scheda UV")}</span>
          <span>📍 ${escHtml(c.address)} · <a href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Maps ↗</a></span>
        </div>
      </div>`;
    });

    dayTransfers.forEach((t) => {
      if (t.severity === "tight") {
        html += `<div class="transfer-box tight">
          <strong>⚠️ Cambio campus stretto (${t.gapMinutes} min):</strong>
          finisci alle <strong>${t.fromEnd}</strong> a ${t.fromCampus} e inizi alle <strong>${t.toStart}</strong> a ${t.toCampus}.
          Prendi subito il <strong>Tram L4</strong> (Tarongers → Vicent Andrés Estellés) o esci 10 min prima.
        </div>`;
      } else {
        html += `<div class="transfer-box ok">
          <strong>✓ Cambio campus comodo (${t.gapMinutes >= 120 ? Math.floor(t.gapMinutes / 60) + " ore" : t.gapMinutes + " min"}):</strong>
          ${t.fromCampus} (${t.fromEnd}) → ${t.toCampus} (${t.toStart}). Tempo più che sufficiente per Tram L4 o pausa pranzo!
        </div>`;
      }
    });

    if (!hol && !dayMs.length && !dayEx.length && !daySess.length) {
      const dow = (parseIsoDate(iso).getDay() + 6) % 7;
      html += `<div class="detail-empty">
        ${dow === 1 && iso >= "2027-02-01" && iso <= "2027-05-21"
          ? "🎉 <strong>Martedì libero!</strong> Non hai nessuna lezione di martedì in tutto il semestre: giorno perfetto per studiare, fare esercizi in R/SQL o goderti València."
          : "Nessuna lezione o esame in programma per questa data (con i filtri attuali)."}
      </div>`;
    }

    panel.innerHTML = html;
  }

  /* -------------------- Render Timeline & Weekly Planner Tab -------------------- */
  function renderWeeklyPlanner() {
    const wrap = document.getElementById("weeklyGrid");
    if (!wrap) return;
    const cmap = getCourseMap();

    const monSlots = [];
    if (state.show36510) {
      monSlots.push({
        c: cmap["36510"],
        time: "10:30 – 14:30",
        sub: "BI-I + BI-T (13 lunedì) · AULA S207",
        extra: "⚠️ NON FREQUENTATA — Solo LA",
        nola: true,
      });
    }
    monSlots.push({
      c: cmap["36425"],
      time: "17:30 – 20:00",
      sub: "Teoria/Pratica (solo 6 lunedì mirati) · AULA AE 2.3 · Burjassot",
      extra: "🇪🇸 Spagnolo · Altri lunedì liberi!",
    });

    const days = [
      { name: "Lunedì", badge: state.show36510 ? "Tarongers + ETSE" : "Quasi libero", slots: monSlots },
      { name: "Martedì", badge: "100% LIBERO", free: true, freeText: "Nessuna lezione in tutto il semestre! Giornata studio / riposo." },
      {
        name: "Mercoledì",
        badge: "Solo Burjassot",
        slots: [
          { c: cmap["36412"], time: "09:00 – 11:00", sub: "Teoria/Pratica (13 merc.) · AULA AE 4.3", extra: "🇪🇸 Spagnolo" },
          { c: cmap["36412"], time: "11:30 – 14:30", sub: "Laboratorio A-L5 (7 merc. obblig.) · LAB LE 2.0.1", extra: "🇪🇸 Spagnolo · Stesso campus!" },
        ],
      },
      {
        name: "Giovedì",
        badge: "⚠️ 2 Campus (30m)",
        slots: [
          { c: cmap["36517"], time: "12:30 – 14:30", sub: "Teoria BI-T (14 giov.) · AULA S207 · Tarongers", extra: "🇪🇸 Spagnolo" },
          { c: cmap["36425"], time: "15:00 – 17:00", sub: "Teoria/Pratica (13 giov.) · AULA AE 2.3 · Burjassot", extra: "⚠️ 30 min di transito Tram L4!" },
        ],
      },
      {
        name: "Venerdì",
        badge: "2 Campus (comodo)",
        slots: [
          { c: cmap["36517"], time: "08:30 – 10:30", sub: "Pratica R BI-I1 (13 ven.) · AULA S102 · Tarongers", extra: "🇪🇸 Spagnolo · Coding R" },
          { c: cmap["36412"], time: "11:30 – 14:00", sub: "Teoria/Pratica (6 ven. alterni) · AULA AE 4.3 · Burjassot", extra: "✓ 60 min di margine · 🇪🇸 ES" },
          { c: cmap["36425"], time: "17:30 – 20:30", sub: "Lab A-L1 (7 ven. alterni) · AULA AE 2.1.2 · Burjassot", extra: "🇬🇧 INGLESE · 7 ore libere prima!" },
        ],
      },
    ];

    wrap.innerHTML = days
      .map(
        (d) => `
      <div class="week-col">
        <div class="week-col-head">
          <span>${d.name}</span>
          <span class="badge ${d.free ? "badge-campus-b" : d.badge.includes("⚠️") ? "badge-warn" : "badge-campus-t"}">${d.badge}</span>
        </div>
        ${
          d.free
            ? `<div class="week-free">🎉 ${d.freeText}</div>`
            : d.slots
                .map(
                  (sl) => `
            <div class="week-slot" style="border-left-color:${sl.c.color};${sl.nola ? "border-style:dashed;opacity:0.75" : ""}">
              <div style="font-weight:800;color:${sl.c.color}">${sl.time}</div>
              <div style="font-weight:800;margin:2px 0">${escHtml(sl.c.nameEn)}</div>
              <div style="color:var(--text-muted);font-size:0.79rem">${escHtml(sl.sub)}</div>
              <div style="margin-top:4px;font-size:0.76rem;font-weight:700">${escHtml(sl.extra)}</div>
            </div>`
                )
                .join("")
        }
      </div>`
      )
      .join("");
  }

  function renderTimelineTab() {
    renderWeeklyPlanner();
    const cmap = getCourseMap();

    // Filter chips for timeline
    const tlBar = document.getElementById("tlFilterBar");
    const tlFilters = [
      { id: "all", label: "Tutto (Lezioni + Esami + Festività)" },
      { id: "classes", label: "Solo Lezioni & Lab" },
      { id: "labs", label: "Solo Laboratori / Pratiche R" },
      { id: "exams", label: "Solo Esami (1ª e 2ª conv.)" },
      { id: "en", label: "🇬🇧 Solo Inglese" },
      { id: "tight", label: "⚠️ Solo Giovedì Stretti (30m)" },
      { id: "holidays", label: "Festività & Scadenze" },
    ];
    tlBar.innerHTML = tlFilters
      .map(
        (f) => `<button class="chip ${state.tlFilter === f.id ? "active" : ""}" data-tlf="${f.id}">${escHtml(f.label)}</button>`
      )
      .join("");
    tlBar.querySelectorAll(".chip").forEach((btn) => {
      btn.onclick = () => {
        state.tlFilter = btn.dataset.tlf;
        renderTimelineTab();
      };
    });

    const tightDates = new Set(
      (state.data.transfers || []).filter((t) => t.severity === "tight").map((t) => t.date)
    );

    const items = [];
    getVisibleSessions().forEach((s) => {
      const c = cmap[s.courseCode];
      const isLab = s.subgroup.includes("-L") || s.subgroup.includes("-I");
      items.push({
        kind: "class",
        isLab,
        date: s.date,
        time: `${s.start}–${s.end}`,
        sortKey: `${s.date}T${s.start}`,
        title: `${c.nameEn} (${c.nameIt})`,
        sub: `${s.subgroupLabel} [${s.subgroup}] · ${s.room} · ${s.professors.join(", ")}`,
        color: c.color,
        campus: s.campus,
        langCode: s.langCode,
        attending: c.attending,
        tight: tightDates.has(s.date),
        searchText: `${c.nameEn} ${c.nameIt} ${c.code} ${s.subgroup} ${s.room} ${s.campus} ${s.lang} ${s.professors.join(" ")}`.toLowerCase(),
      });
    });

    getVisibleExams().forEach((e) => {
      const c = cmap[e.courseCode];
      items.push({
        kind: "exam",
        date: e.date,
        time: e.start,
        sortKey: `${e.date}T${e.start}`,
        title: `ESAME ${e.callLabel}: ${c.nameEn} (${c.nameIt})`,
        sub: `${c.campusFull} · Gruppo ${e.subgroup} · ${c.evaluation.summary}`,
        color: "#b91c52",
        campus: e.campus,
        langCode: "",
        attending: c.attending,
        tight: false,
        searchText: `esame exam ${e.callLabel} ${c.nameEn} ${c.nameIt} ${c.code} ${e.campus}`.toLowerCase(),
      });
    });

    (state.data.holidays || []).forEach((h) => {
      items.push({
        kind: "holiday",
        date: h.date,
        time: "Tutto il giorno",
        sortKey: `${h.date}T00:00`,
        title: `🎉 ${h.name}`,
        sub: "Calendario accademico ufficiale UV 2026–27 (nessuna lezione)",
        color: "#7c3aed",
        campus: "",
        langCode: "",
        attending: true,
        tight: false,
        searchText: `festivo holiday ${h.name}`.toLowerCase(),
      });
    });

    (state.data.milestones || []).forEach((m) => {
      if (m.category === "exam_window") return;
      items.push({
        kind: "milestone",
        date: m.date,
        time: "Scadenza",
        sortKey: `${m.date}T00:01`,
        title: `★ ${m.title}`,
        sub: `${m.location} — ${m.notes}`,
        color: "#0284c7",
        campus: "",
        langCode: "",
        attending: true,
        tight: false,
        searchText: `${m.title} ${m.location} ${m.notes}`.toLowerCase(),
      });
    });

    const q = state.tlQuery.trim().toLowerCase();
    const filtered = items
      .filter((it) => {
        if (state.tlFilter === "classes" && it.kind !== "class") return false;
        if (state.tlFilter === "labs" && !(it.kind === "class" && it.isLab)) return false;
        if (state.tlFilter === "exams" && it.kind !== "exam") return false;
        if (state.tlFilter === "en" && it.langCode !== "EN") return false;
        if (state.tlFilter === "tight" && !(it.kind === "class" && it.tight)) return false;
        if (state.tlFilter === "holidays" && it.kind !== "holiday" && it.kind !== "milestone") return false;
        if (q && !it.searchText.includes(q) && !it.date.includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    const container = document.getElementById("timelineContainer");
    document.getElementById("tlCount").textContent = `${filtered.length} elementi mostrati`;

    if (!filtered.length) {
      container.innerHTML = `<div class="section-card"><p class="section-lead" style="margin:0">Nessun evento corrisponde ai filtri selezionati.</p></div>`;
      return;
    }

    // Group by YYYY-MM
    const grouped = {};
    filtered.forEach((it) => {
      const mKey = it.date.slice(0, 7);
      (grouped[mKey] = grouped[mKey] || []).push(it);
    });

    let html = "";
    Object.keys(grouped)
      .sort()
      .forEach((mKey) => {
        const monthLabel = formatDateIt(`${mKey}-01`, { month: "long", year: "numeric" });
        const list = grouped[mKey];
        html += `<div class="timeline-month-head"><span>${escHtml(monthLabel)}</span><span style="font-size:0.82rem;color:var(--text-muted)">${list.length} eventi</span></div>`;
        html += `<div class="timeline-list">`;
        list.forEach((it) => {
          const badges = [];
          if (it.kind === "exam") badges.push(`<span class="badge badge-exam">ESAME</span>`);
          if (it.campus === "Tarongers") badges.push(`<span class="badge badge-campus-t">Tarongers</span>`);
          if (it.campus === "Burjassot") badges.push(`<span class="badge badge-campus-b">Burjassot</span>`);
          if (it.langCode === "EN") badges.push(`<span class="badge badge-lang-en">🇬🇧 Inglese</span>`);
          if (it.langCode === "ES") badges.push(`<span class="badge badge-lang-es">🇪🇸 Spagnolo</span>`);
          if (it.tight && it.kind === "class") badges.push(`<span class="badge badge-warn">⚠️ Transito 30m</span>`);
          if (!it.attending) badges.push(`<span class="badge badge-nola">Solo LA</span>`);

          html += `
            <div class="tl-item ${it.kind} ${!it.attending ? "nola" : ""}" style="border-left-color:${it.color}">
              <div class="tl-date">${escHtml(formatDateIt(it.date, { weekday: "short", day: "2-digit", month: "short" }))}</div>
              <div class="tl-time">${escHtml(it.time)}</div>
              <div>
                <div class="tl-title">${escHtml(it.title)}</div>
                <div class="tl-sub">${escHtml(it.sub)}</div>
              </div>
              <div class="tl-badges">${badges.join("")}</div>
            </div>`;
        });
        html += `</div>`;
      });

    container.innerHTML = html;
  }

  /* -------------------- Render Course Guides Tab -------------------- */
  function renderGuidesTab() {
    const stack = document.getElementById("courseGuidesStack");
    if (!stack || !state.data) return;

    const evalColors = ["#0072b2", "#009e73", "#e69f00", "#cc79a7", "#64748b"];

    stack.innerHTML = state.data.courses
      .map((c) => {
        const sgRows = (c.subgroupDetails || [])
          .map(
            (sg) => `
          <tr>
            <td><strong>${escHtml(sg.subgroup)}</strong><br><span style="font-size:0.78rem;color:var(--text-muted)">${escHtml(sg.label)}</span></td>
            <td>${sg.langCode === "EN" ? `<span class="badge badge-lang-en">🇬🇧 Inglese</span>` : `<span class="badge badge-lang-es">🇪🇸 Spagnolo</span>`}</td>
            <td>${escHtml((sg.rooms || []).join(" / ") || "Vedi UV")}</td>
            <td>${escHtml((sg.slots || []).join(" · "))}<br><span style="font-size:0.78rem;color:var(--text-muted)">${sg.sessionCount} incontri</span></td>
          </tr>`
          )
          .join("");

        const evalBarSegments = (c.evaluation.items || [])
          .map((item, idx) => {
            const pct = parseFloat(item.weight) || 0;
            return `<div style="width:${pct}%;background:${evalColors[idx % evalColors.length]}" title="${escHtml(item.label)}: ${escHtml(item.weight)}"></div>`;
          })
          .join("");

        const examBadges = (c.exams || [])
          .map(
            (ex) =>
              `<span class="badge badge-exam" style="margin-right:6px;margin-bottom:4px">🎓 ${escHtml(ex.callLabel)}: ${escHtml(formatDateIt(ex.date, { weekday: "short", day: "numeric", month: "long" }))} ore ${escHtml(ex.start)}</span>`
          )
          .join("");

        return `
        <article class="course-card ${c.attending ? "" : "not-attending"}" style="border-top-color:${c.color}">
          ${
            !c.attending
              ? `<div class="not-attending-banner">🚫 MATERIA NON FREQUENTATA — Inserita in matricola solo per l'approvazione del Learning Agreement (regola 50% Facultat d'Economia). Nascosta di default dal calendario e dall'export .ics.</div>`
              : ""
          }
          <div class="course-head">
            <div>
              <h3 class="course-title" style="color:${c.color}">${escHtml(c.nameEn)} <span style="font-weight:500;color:var(--text)">— ${escHtml(c.nameIt)}</span></h3>
              <p class="course-subtitle">
                Nome UV: <em>${escHtml(c.nameEs)}</em> · Codice <code>${escHtml(c.code)}</code> · ${c.ects} ECTS · ${escHtml(c.degree)}
              </p>
              <p class="course-subtitle" style="margin-top:5px">
                <strong>Riconoscimento UniPa:</strong> ${escHtml(c.unipaMatch)}
              </p>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
              <span class="badge ${c.campus === "Tarongers" ? "badge-campus-t" : "badge-campus-b"}">📍 ${escHtml(c.campus)}</span>
              <span class="badge" style="background:${c.colorSoft};color:${c.color};border:1px solid ${c.colorBorder}">${escHtml(c.priority)}</span>
            </div>
          </div>

          <div class="course-grid">
            <div class="info-box">
              <h4>📍 Posizione, Aule, Lingua &amp; Docenti (Live UV)</h4>
              <p style="margin:0 0 8px;font-size:0.88rem">
                <strong>Sede:</strong> ${escHtml(c.campusFull)}<br>
                <strong>Indirizzo:</strong> ${escHtml(c.address)} · <a href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Apri su Google Maps ↗</a><br>
                <strong>Docenti 2026–27:</strong> ${escHtml((c.professors || []).join(", ") || "Vedi scheda UV")}
              </p>
              <table class="sg-table">
                <thead><tr><th>Gruppo</th><th>Lingua</th><th>Aula</th><th>Orario</th></tr></thead>
                <tbody>${sgRows}</tbody>
              </table>
            </div>

            <div class="info-box">
              <h4>🎯 Esame &amp; Come si supera</h4>
              <div style="margin-bottom:8px">${examBadges}</div>
              <div class="eval-bar">${evalBarSegments}</div>
              ${(c.evaluation.items || [])
                .map(
                  (it, i) => `
                <div class="eval-row">
                  <span class="eval-pct" style="color:${evalColors[i % evalColors.length]}">${escHtml(it.weight)}</span>
                  <div><strong>${escHtml(it.label)}:</strong> ${escHtml(it.detail)}</div>
                </div>`
                )
                .join("")}
              <ul class="warn-list">
                ${(c.evaluation.warnings || []).map((w) => `<li>${escHtml(w)}</li>`).join("")}
              </ul>
            </div>

            <div class="info-box" style="grid-column:1 / -1">
              <h4>📖 Cosa si fa (Programma ufficiale 2026–27)</h4>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
                <strong style="font-size:0.84rem;margin-right:4px">Software / Strumenti:</strong>
                ${(c.software || []).map((sw) => `<span class="badge" style="background:#fff;border:1px solid var(--border-strong);color:var(--text)">💻 ${escHtml(sw)}</span>`).join("")}
              </div>
              <ul class="clean-list">
                ${(c.syllabus || []).map((topic) => `<li>${escHtml(topic)}</li>`).join("")}
              </ul>
            </div>
          </div>

          <div class="tip-box">
            <strong>💡 Indicazioni pratiche per Fabio:</strong>
            <ul class="clean-list" style="margin-top:6px">
              ${(c.tips || []).map((tip) => `<li>${escHtml(tip)}</li>`).join("")}
            </ul>
          </div>

          <div class="course-links">
            <a class="btn btn-secondary" href="${escHtml(c.uvUrl)}" target="_blank" rel="noopener">🌐 Scheda ufficiale LIVE su UV.es ↗</a>
            <a class="btn btn-secondary" href="${escHtml(c.guidePdf)}" target="_blank" rel="noopener">📄 Guía Docente 2026–27 (PDF) ↗</a>
            <a class="btn btn-secondary" href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">🗺️ Indicazioni Google Maps ↗</a>
          </div>
        </article>`;
      })
      .join("");
  }

  /* -------------------- Render Logistics, Exams & Dyslexia Tab -------------------- */
  function renderLogisticsTab() {
    const cmap = getCourseMap();

    // 1. Exam summary table
    const examBody = document.getElementById("examsSummaryBody");
    const exams = getVisibleExams();
    examBody.innerHTML = exams
      .map((ex, idx) => {
        const c = cmap[ex.courseCode];
        let gapTxt = "—";
        if (idx > 0) {
          const prev = exams[idx - 1];
          const diff = Math.round((parseIsoDate(ex.date) - parseIsoDate(prev.date)) / 86400000);
          gapTxt = `+${diff} gg dal precedente`;
        }
        return `
        <tr style="${!c.attending ? "opacity:0.65" : ""}">
          <td><strong>${escHtml(formatDateIt(ex.date, { weekday: "short", day: "2-digit", month: "long", year: "numeric" }))}</strong><br><span style="color:var(--text-muted);font-size:0.82rem">Ore ${escHtml(ex.start)}</span></td>
          <td><span class="badge badge-exam">${escHtml(ex.callLabel)}</span></td>
          <td><strong style="color:${c.color}">${escHtml(c.nameEn)}</strong> (${escHtml(c.nameIt)}) ${!c.attending ? `<span class="badge badge-nola">Solo LA</span>` : ""}<br><span style="font-size:0.82rem;color:var(--text-muted)">${escHtml(c.unipaMatch)}</span></td>
          <td>${escHtml(c.campus)} <a href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">↗</a></td>
          <td style="font-size:0.84rem;color:var(--text-muted)">${escHtml(gapTxt)}</td>
        </tr>`;
      })
      .join("");

    // 2. Tight Thursdays list
    const tightList = document.getElementById("tightThursdaysList");
    const tightDays = (state.data.transfers || []).filter((t) => t.severity === "tight");
    document.getElementById("tightCountBadge").textContent = `${tightDays.length} giovedì`;
    tightList.innerHTML = tightDays
      .map(
        (t) =>
          `<span class="badge badge-warn" style="padding:5px 10px;font-size:0.82rem">${escHtml(formatDateIt(t.date, { day: "2-digit", month: "short" }))} (${t.fromEnd} → ${t.toStart})</span>`
      )
      .join(" ");

    // 3. Dyslexia checklist (saved in localStorage)
    const chkEl = document.getElementById("dyslexiaChecklist");
    chkEl.innerHTML = DYSLEXIA_CHECKLIST_ITEMS.map((item) => {
      const done = !!state.checklistState[item.id];
      return `
        <li class="${done ? "done" : ""}">
          <input type="checkbox" id="chk-${item.id}" data-chk="${item.id}" ${done ? "checked" : ""}>
          <label for="chk-${item.id}" style="cursor:pointer">
            <div class="chk-title" style="font-weight:800">${escHtml(item.title)}</div>
            <div style="font-size:0.84rem;color:var(--text-muted);margin-top:2px">${escHtml(item.detail)}</div>
          </label>
        </li>`;
    }).join("");
    chkEl.querySelectorAll("input[type='checkbox']").forEach((inp) => {
      inp.onchange = () => {
        state.checklistState[inp.dataset.chk] = inp.checked;
        try {
          localStorage.setItem(STORAGE_KEYS.checklist, JSON.stringify(state.checklistState));
        } catch (_) {}
        renderLogisticsTab();
      };
    });

    // 4. Milestones & Holidays table
    const msBody = document.getElementById("milestonesBody");
    const rows = [
      ...(state.data.milestones || []).map((m) => ({
        date: m.date,
        range: m.endDate && m.endDate !== m.date ? `${formatDateIt(m.date, { day: "2-digit", month: "short" })} – ${formatDateIt(m.endDate, { day: "2-digit", month: "short", year: "numeric" })}` : formatDateIt(m.date, { weekday: "short", day: "2-digit", month: "long", year: "numeric" }),
        title: m.title,
        notes: `${m.location} · ${m.notes}`,
      })),
      { date: "2027-03-15", range: "15 – 20 Mar 2027", title: "🎉 Vacanze di Fallas (Festivo UV)", notes: "Tutte le lezioni sospese per la settimana di Fallas." },
      { date: "2027-03-26", range: "26 Mar – 5 Apr 2027", title: "🎉 Vacanze di Pasqua & San Vicente Ferrer", notes: "Nessuna lezione dal 26 marzo al 5 aprile inclusi (si riprende martedì 6 aprile). Nota: giovedì 25 marzo c'è lezione a Tarongers!" },
      { date: "2027-05-01", range: "1 Mag 2027 (Sab)", title: "🎉 Festa dei Lavoratori", notes: "Festivo nazionale." },
      { date: "2027-06-24", range: "24 Giu 2027 (Gio)", title: "🎉 San Juan / Sant Joan", notes: "Festivo regionale prima della 2ª convocatòria." },
    ].sort((a, b) => a.date.localeCompare(b.date));

    msBody.innerHTML = rows
      .map(
        (r) => `
      <tr>
        <td style="white-space:nowrap"><strong>${escHtml(r.range)}</strong></td>
        <td><strong>${escHtml(r.title)}</strong></td>
        <td style="color:var(--text-muted);font-size:0.86rem">${escHtml(r.notes)}</td>
      </tr>`
      )
      .join("");
  }

  /* -------------------- Master Render & Navigation -------------------- */
  function renderAll() {
    updateSyncStatusBar();
    renderKpis();
    renderCalendarTab();
    renderTimelineTab();
    renderGuidesTab();
    renderLogisticsTab();
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${tabId}`));
    if (history && history.replaceState) {
      history.replaceState(null, "", `#${tabId}`);
    }
  }

  async function boot() {
    // Restore user prefs
    try {
      state.show36510 = localStorage.getItem(STORAGE_KEYS.show36510) === "1";
      state.dyslexiaMode = localStorage.getItem(STORAGE_KEYS.dyslexia) === "1";
      const savedChk = localStorage.getItem(STORAGE_KEYS.checklist);
      if (savedChk) state.checklistState = JSON.parse(savedChk);
    } catch (_) {}

    if (state.dyslexiaMode) document.body.classList.add("dyslexia-mode");

    // 1. Instant boot from embedded offline fallback snapshot
    if (window.UV_FALLBACK_DATA) {
      state.data = window.UV_FALLBACK_DATA;
      state.dataSource = "Snapshot verificato locale";
    }

    // 2. If cached live browser sync exists and is newer, use it
    try {
      const cachedRaw = localStorage.getItem(STORAGE_KEYS.liveCache);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && cached.meta && (!state.data || cached.meta.generatedAt > state.data.meta.generatedAt)) {
          state.data = cached;
          state.dataSource = "Cache LIVE UV.es (browser)";
        }
      }
    } catch (_) {}

    // 3. If hosted on GitHub Pages / HTTP server, fetch latest data/schedule.json generated by GitHub Actions
    if (location.protocol.startsWith("http")) {
      try {
        const resp = await fetch("./data/schedule.json", { cache: "no-cache" });
        if (resp.ok) {
          const remoteJson = await resp.json();
          if (remoteJson && remoteJson.meta && (!state.data || remoteJson.meta.generatedAt >= state.data.meta.generatedAt)) {
            state.data = remoteJson;
            state.dataSource = "Snapshot GitHub Actions (UV.es)";
          }
        }
      } catch (_) {}
    }

    // Default calendar month: current month if inside Jan–Jul 2027, else Feb 2027
    const todayIso = formatIsoDate(new Date());
    const curMonth = todayIso.slice(0, 7);
    if (MONTHS_LIST.some((m) => m.key === curMonth)) {
      state.selectedMonth = curMonth;
      state.selectedDate = todayIso;
    } else {
      state.selectedMonth = "2027-02";
      state.selectedDate = "2027-02-01";
    }

    // Bind top controls
    const toggle36510 = document.getElementById("toggle36510");
    const pill36510 = document.getElementById("pill36510");
    toggle36510.checked = state.show36510;
    pill36510.classList.toggle("active", state.show36510);
    toggle36510.onchange = () => {
      state.show36510 = toggle36510.checked;
      pill36510.classList.toggle("active", state.show36510);
      if (!state.show36510 && state.calFilter === "36510") state.calFilter = "all";
      try {
        localStorage.setItem(STORAGE_KEYS.show36510, state.show36510 ? "1" : "0");
      } catch (_) {}
      renderAll();
    };

    const toggleDys = document.getElementById("toggleDyslexia");
    const pillDys = document.getElementById("pillDyslexia");
    toggleDys.checked = state.dyslexiaMode;
    pillDys.classList.toggle("active", state.dyslexiaMode);
    toggleDys.onchange = () => {
      state.dyslexiaMode = toggleDys.checked;
      document.body.classList.toggle("dyslexia-mode", state.dyslexiaMode);
      pillDys.classList.toggle("active", state.dyslexiaMode);
      try {
        localStorage.setItem(STORAGE_KEYS.dyslexia, state.dyslexiaMode ? "1" : "0");
      } catch (_) {}
    };

    document.getElementById("liveSyncBtn").onclick = () => syncLiveFromUV(false);
    document.getElementById("exportIcsBtn").onclick = exportIcs;

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });

    const tlSearch = document.getElementById("tlSearch");
    tlSearch.oninput = () => {
      state.tlQuery = tlSearch.value;
      renderTimelineTab();
    };

    renderAll();

    // Support direct URL hash navigation (#calendar, #timeline, #guides, #logistics)
    const initialHash = (location.hash || "").replace("#", "");
    if (["calendar", "timeline", "guides", "logistics"].includes(initialHash)) {
      switchTab(initialHash);
    }

    // When hosted over HTTP/HTTPS (GitHub Pages), perform a quiet background real-time check against www.uv.es!
    if (location.protocol.startsWith("http") && navigator.onLine) {
      syncLiveFromUV(true);
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
