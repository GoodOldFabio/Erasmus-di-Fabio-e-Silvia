/* ==========================================================================
   Erasmus València 2027 — Mobile-First Minimal Planner + Live UV.es Sync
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
    { key: "2027-01", label: "Gen" },
    { key: "2027-02", label: "Feb" },
    { key: "2027-03", label: "Mar" },
    { key: "2027-04", label: "Apr" },
    { key: "2027-05", label: "Mag" },
    { key: "2027-06", label: "Giu" },
    { key: "2027-07", label: "Lug" },
  ];

  const WEEKDAY_MAP = {
    monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6,
    lunes: 0, martes: 1, miércoles: 2, miercoles: 2, jueves: 3, viernes: 4, sábado: 5, sabado: 5, domingo: 6,
    dilluns: 0, dimarts: 1, dimecres: 2, dijous: 3, divendres: 4, dissabte: 5, diumenge: 6,
  };
  const WEEKDAY_IT = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];

  const DYSLEXIA_CHECKLIST = [
    { id: "uvd-email", title: "Scrivi a UVdisability (updestudiantes@uv.es)", detail: "Appena arrivi (o prima di partire) per fissare appuntamento." },
    { id: "uvd-docs", title: "Prepara certificazione dislessia (EN o ES)", detail: "Diagnosi + documento / NIF UV (M95319798)." },
    { id: "uvd-ita", title: "Richiedi l'Informe Técnico de Adaptaciones (ITA)", detail: "Tempo aggiuntivo / misure compensative ufficiali agli esami." },
    { id: "uvd-profs", title: "Presentati ai 3 docenti a inizio febbraio", detail: "Consegna l'ITA e chiedi possibilità di svolgere le prove in inglese." },
    { id: "uvd-thu", title: "Avvisa i docenti di Data Vis per il giovedì 15:00", detail: "Arrivi da Tarongers (14:30) col Tram L4: evita ansia se entri 10 min dopo." },
  ];

  const state = {
    data: null,
    dataSource: "Locale",
    activeTab: "calendar",
    listSub: "week", // week | all | exams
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

  /* -------------------- Helpers -------------------- */
  function escHtml(s) {
    return String(s == null ? "" : s)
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

  function formatIsoDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function fmtDate(iso, opts) {
    return new Intl.DateTimeFormat("it-IT", opts || { weekday: "short", day: "numeric", month: "short" }).format(parseIsoDate(iso));
  }

  function fmtTimestamp(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
  }

  function toMin(hhmm) {
    if (!hhmm || !hhmm.includes(":")) return 0;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }

  function shortCourse(code) {
    if (code === "36517") return "Sampling";
    if (code === "36412") return "Databases";
    if (code === "36425") return "Data Vis";
    return "Dig. Bus.";
  }

  function getCourseMap() {
    const map = {};
    (state.data.courses || []).forEach((c) => (map[c.code] = c));
    return map;
  }

  function isVisible(code) {
    const c = getCourseMap()[code];
    return !!c && (c.attending || state.show36510);
  }

  function visibleSessions() {
    return (state.data.sessions || []).filter((s) => isVisible(s.courseCode));
  }

  function visibleExams() {
    return (state.data.exams || []).filter((e) => isVisible(e.courseCode));
  }

  function showToast(kind, htmlMsg) {
    const el = document.getElementById("syncToast");
    if (!el) return;
    el.className = `toast show ${kind}`;
    el.innerHTML = `<span>${htmlMsg}</span><button class="toast-close" id="closeToastBtn" aria-label="Chiudi">✕</button>`;
    document.getElementById("closeToastBtn").onclick = () => el.classList.remove("show");
  }

  function updateStatusUI() {
    const dot = document.getElementById("statusDot");
    const shortEl = document.getElementById("statusShort");
    const fullEl = document.getElementById("statusFullText");
    const syncBtn = document.getElementById("liveSyncBtn");
    if (!state.data) return;

    const isLive = state.dataSource.includes("LIVE");
    dot.className = "status-dot" + (state.syncing ? " syncing" : isLive ? "" : " offline");
    shortEl.textContent = state.syncing ? "Sync..." : isLive ? "LIVE" : "UV";
    if (syncBtn) syncBtn.classList.toggle("spinning", state.syncing);
    if (fullEl) {
      fullEl.textContent = `${state.dataSource} · ${fmtTimestamp(state.data.meta && state.data.meta.generatedAt)}`;
    }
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

  function dayToIt(s) {
    const wd = WEEKDAY_MAP[(s || "").trim().toLowerCase()];
    return wd !== undefined ? WEEKDAY_IT[wd] : s;
  }

  function titleCase(s) {
    return s.toLowerCase().replace(/(^|[\s\-'])(\S)/g, (_, sep, ch) => sep + ch.toUpperCase());
  }

  function parseLiveUvPage(htmlText, cfg, noClassSet) {
    const doc = new DOMParser().parseFromString(htmlText, "text/html");
    const enrolled = new Set(cfg.subgroups);

    const profsBySg = {};
    cfg.subgroups.forEach((sg) => (profsBySg[sg] = []));
    const subTable = doc.querySelector("table.tabla-subgrupos");
    if (subTable) {
      subTable.querySelectorAll("tr").forEach((tr) => {
        const tds = Array.from(tr.querySelectorAll("td")).map((x) =>
          x.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()
        );
        if (tds.length >= 2) {
          const p = titleCase(tds[0]);
          const sg = tds[1].toUpperCase();
          if (enrolled.has(sg) && p && !profsBySg[sg].includes(p)) profsBySg[sg].push(p);
        }
      });
    }

    const classTime = { startDate: "", endDate: "" };
    const exams = [];
    doc.querySelectorAll("table.tabla-examenes").forEach((tbl) => {
      const txt = tbl.textContent || "";
      if (txt.includes("Class time")) {
        tbl.querySelectorAll("tr").forEach((tr) => {
          const tds = Array.from(tr.querySelectorAll("td")).map((x) => x.textContent.trim());
          if (tds.length >= 2 && /\d{2}\/\d{2}\/\d{4}/.test(tds[1])) {
            if (/start date/i.test(tds[0])) classTime.startDate = parseDmyIso(tds[1]);
            if (/end date/i.test(tds[0])) classTime.endDate = parseDmyIso(tds[1]);
          }
        });
      }
      if (txt.includes("Examinations") || /convocat/i.test(txt)) {
        tbl.querySelectorAll("tr").forEach((tr) => {
          const tds = Array.from(tr.querySelectorAll("td")).map((x) =>
            x.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()
          );
          if (tds.length < 3) return;
          const [callRaw, sgRaw, dtRaw] = tds;
          const sgMatch = sgRaw.match(/Subgroup\s+([A-Z0-9\-]+)/i);
          const sg = (sgMatch ? sgMatch[1] : sgRaw).toUpperCase();
          if (cfg.examSubgroup && sg !== cfg.examSubgroup) return;
          const dtm = dtRaw.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2})/);
          if (!dtm) return;
          const callNum = callRaw.toLowerCase().includes("primera") || callRaw.includes("1") ? 1 : 2;
          exams.push({
            id: `exam-${cfg.code}-c${callNum}`,
            courseCode: cfg.code,
            call: callNum,
            callLabel: callNum === 1 ? "1ª Convocatòria" : "2ª Convocatòria",
            callRaw,
            subgroup: sg,
            date: parseDmyIso(dtm[1]),
            start: dtm[2],
            end: "",
            campus: cfg.campus,
            location: cfg.campusFull,
            attending: cfg.attending,
          });
        });
      }
    });
    exams.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

    const sessions = [];
    const sgSummary = {};
    const seen = new Set();

    doc.querySelectorAll("li").forEach((li) => {
      const m = (li.className || "").match(/subgrup-([A-Za-z0-9\-]+)/i);
      if (!m) return;
      const sg = m[1].toUpperCase();
      if (!enrolled.has(sg)) return;
      const info = li.querySelector(".info-asignatura-app");
      if (!info) return;

      const spans = Array.from(info.querySelectorAll("span")).map((s) =>
        s.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim()
      );
      const langRaw = spans.find((sp) => sp && !/^(Franja|Days|Start|Finish|Place):/.test(sp)) || "";
      const [langCode, langIt] = normalizeLang(langRaw);

      const blocks = [];
      let curr = {};
      for (const sp of spans) {
        if (sp.startsWith("Franja:")) {
          if (curr.franja) { blocks.push(curr); curr = {}; }
          curr.franja = sp.slice(7).trim();
        } else if (sp.startsWith("Days:")) curr.day = sp.slice(5).trim();
        else if (sp.startsWith("Start:")) curr.start = sp.slice(6).trim();
        else if (sp.startsWith("Finish:")) curr.finish = sp.slice(7).trim();
        else if (sp.startsWith("Place:")) curr.place = sp.slice(6).trim();
      }
      if (curr.franja) blocks.push(curr);

      const rooms = new Set();
      const slots = new Set();
      let countSg = 0;

      for (const blk of blocks) {
        const room = (blk.place || "").trim();
        const dayStr = blk.day || "";
        const startT = blk.start || "";
        const endT = blk.finish || "";
        if (room) rooms.add(room);
        if (dayStr && startT && endT) slots.add(`${dayToIt(dayStr)} ${startT}–${endT}`);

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
            const pyWd = (cur.getDay() + 6) % 7;
            const iso = formatIsoDate(cur);
            if ((targetWd === undefined || pyWd === targetWd) && !noClassSet.has(iso)) {
              dates.push(new Date(cur.getTime()));
            }
            cur.setDate(cur.getDate() + 1);
          }
        }

        for (const dObj of dates) {
          const iso = formatIsoDate(dObj);
          const key = `${cfg.code}|${sg}|${iso}|${startT}|${endT}`;
          if (seen.has(key)) continue;
          seen.add(key);
          countSg += 1;
          sessions.push({
            id: `cls-${cfg.code}-${sg}-${iso}-${startT.replace(":", "")}`,
            type: "class",
            courseCode: cfg.code,
            subgroup: sg,
            subgroupLabel: (cfg.subgroupLabels && cfg.subgroupLabels[sg]) || sg,
            date: iso,
            weekday: (dObj.getDay() + 6) % 7,
            start: startT,
            end: endT,
            room: room || "Da definire",
            campus: cfg.campus,
            langCode,
            lang: langIt,
            professors: profsBySg[sg] || [],
            attending: cfg.attending,
          });
        }
      }

      sgSummary[sg] = {
        subgroup: sg,
        label: (cfg.subgroupLabels && cfg.subgroupLabels[sg]) || sg,
        langCode,
        lang: langIt,
        rooms: Array.from(rooms).sort(),
        slots: Array.from(slots).sort(),
        professors: profsBySg[sg] || [],
        sessionCount: countSg,
      };
    });

    sessions.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const allProfs = [];
    cfg.subgroups.forEach((sg) => (profsBySg[sg] || []).forEach((p) => { if (!allProfs.includes(p)) allProfs.push(p); }));
    return { classTime, exams, sessions, sgSummary, professors: allProfs };
  }

  function computeTransfers(sessions) {
    const byDay = {};
    sessions.forEach((s) => { if (s.attending) (byDay[s.date] = byDay[s.date] || []).push(s); });
    const out = [];
    Object.keys(byDay).sort().forEach((date) => {
      const evs = byDay[date].slice().sort((a, b) => a.start.localeCompare(b.start));
      for (let i = 0; i < evs.length - 1; i++) {
        const a = evs[i], b = evs[i + 1];
        if (a.campus !== b.campus) {
          const gap = toMin(b.start) - toMin(a.end);
          out.push({ date, fromCourse: a.courseCode, fromCampus: a.campus, fromEnd: a.end, toCourse: b.courseCode, toCampus: b.campus, toStart: b.start, gapMinutes: gap, severity: gap < 45 ? "tight" : "ok" });
        }
      }
    });
    return out;
  }

  function diffSnapshots(oldD, newD) {
    const ch = [];
    const oEx = {};
    (oldD.exams || []).forEach((e) => (oEx[e.id] = `${e.date} ${e.start}`));
    (newD.exams || []).forEach((e) => {
      const cur = `${e.date} ${e.start}`;
      if (oEx[e.id] && oEx[e.id] !== cur) ch.push(`Esame ${shortCourse(e.courseCode)}: ${oEx[e.id]} → ${cur}`);
    });
    const oRm = {};
    (oldD.sessions || []).forEach((s) => (oRm[s.id] = s.room));
    let rmCh = 0;
    (newD.sessions || []).forEach((s) => { if (oRm[s.id] && oRm[s.id] !== s.room) rmCh++; });
    if (rmCh) ch.push(`${rmCh} cambi aula`);
    if ((newD.sessions || []).length !== (oldD.sessions || []).length) ch.push("numero lezioni aggiornato");
    return ch;
  }

  async function syncLiveFromUV(silent) {
    if (state.syncing || !state.data) return;
    state.syncing = true;
    updateStatusUI();

    try {
      const noClassSet = new Set((state.data.holidays || []).map((h) => h.date));
      const results = await Promise.all(
        state.data.courses.map(async (cfg) => {
          const r = await fetch(cfg.uvUrl, { cache: "no-store" });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return { cfg, parsed: parseLiveUvPage(await r.text(), cfg, noClassSet) };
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

      if (newSessions.length < 40 || newExams.length < 6) throw new Error("risposta UV incompleta");

      newSessions.sort((a, b) => (a.date + a.start + a.courseCode).localeCompare(b.date + b.start + b.courseCode));
      newExams.sort((a, b) => (a.date + a.start + a.courseCode).localeCompare(b.date + b.start + b.courseCode));

      const nextData = {
        ...state.data,
        meta: { ...state.data.meta, generatedAt: new Date().toISOString(), source: "UV.es LIVE" },
        courses: newCourses,
        sessions: newSessions,
        exams: newExams,
        transfers: computeTransfers(newSessions),
      };

      const diffs = diffSnapshots(state.data, nextData);
      state.data = nextData;
      state.dataSource = "LIVE da UV.es";
      try { localStorage.setItem(STORAGE_KEYS.liveCache, JSON.stringify(nextData)); } catch (_) {}

      renderAll();
      if (!silent) {
        showToast(
          diffs.length ? "warn" : "ok",
          diffs.length
            ? `Aggiornato LIVE da UV.es: ${diffs.map(escHtml).join(" · ")}`
            : "Sincronizzato LIVE da UV.es · Tutto aggiornato."
        );
      }
    } catch (e) {
      if (!silent) showToast("err", `Sync live non riuscito (${escHtml(e.message)}). Uso lo snapshot salvato.`);
    } finally {
      state.syncing = false;
      updateStatusUI();
    }
  }

  /* -------------------- .ICS Export -------------------- */
  function icsEsc(s) {
    return String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  }

  function exportIcs() {
    const cmap = getCourseMap();
    const sess = visibleSessions();
    const exs = visibleExams();
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Fabio//Erasmus Valencia 2027//IT",
      "CALSCALE:GREGORIAN",
      "X-WR-CALNAME:València 2027 (UV)",
      "X-WR-TIMEZONE:Europe/Madrid",
    ];

    sess.forEach((s) => {
      const c = cmap[s.courseCode];
      const dt = s.date.replace(/-/g, "");
      lines.push(
        "BEGIN:VEVENT",
        `UID:${s.id}@valencia2027`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Europe/Madrid:${dt}T${s.start.replace(":", "")}00`,
        `DTEND;TZID=Europe/Madrid:${dt}T${s.end.replace(":", "")}00`,
        `SUMMARY:${icsEsc(`${c.nameEn} (${s.subgroupLabel} · ${s.langCode})`)}`,
        `LOCATION:${icsEsc(`${s.room} — ${c.address}`)}`,
        `DESCRIPTION:${icsEsc(`${c.nameIt} · Docente: ${(s.professors || []).join(", ")}`)}`,
        "END:VEVENT"
      );
    });

    exs.forEach((e) => {
      const c = cmap[e.courseCode];
      const dt = e.date.replace(/-/g, "");
      const [hh, mm] = e.start.split(":").map(Number);
      lines.push(
        "BEGIN:VEVENT",
        `UID:${e.id}@valencia2027`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Europe/Madrid:${dt}T${String(hh).padStart(2, "0")}${String(mm).padStart(2, "0")}00`,
        `DTEND;TZID=Europe/Madrid:${dt}T${String(Math.min(hh + 2, 23)).padStart(2, "0")}${String(mm).padStart(2, "0")}00`,
        `SUMMARY:${icsEsc(`ESAME ${e.callLabel}: ${c.nameEn}`)}`,
        `LOCATION:${icsEsc(`${c.campusFull} — ${c.address}`)}`,
        `DESCRIPTION:${icsEsc(`${c.nameIt} · ${c.evaluation.summary}`)}`,
        "END:VEVENT"
      );
    });

    lines.push("END:VCALENDAR");
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Erasmus_Valencia_2027.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    closeSettings();
    showToast("ok", `Calendario .ics scaricato (${sess.length} lezioni, ${exs.length} esami).`);
  }

  /* -------------------- Summary Strip -------------------- */
  function renderSummary() {
    const el = document.getElementById("summaryStrip");
    if (!el || !state.data) return;
    const cmap = getCourseMap();
    const sess = visibleSessions();
    const exs = visibleExams();
    const today = formatIsoDate(new Date());

    let mainTxt = "";
    if (today < state.data.meta.termStart) {
      const days = Math.ceil((parseIsoDate(state.data.meta.termStart) - parseIsoDate(today)) / 86400000);
      mainTxt = `Inizio tra ${days} giorni (1 Feb)`;
    } else if (today <= state.data.meta.erasmusEnd) {
      const nxt = sess.find((s) => s.date >= today) || exs.find((e) => e.date >= today);
      mainTxt = nxt ? `Prossimo: ${shortCourse(nxt.courseCode)} · ${fmtDate(nxt.date)} ${nxt.start}` : "Sessione esami";
    } else {
      mainTxt = "Erasmus 2027 completato";
    }

    const activeCourses = state.show36510 ? "4 materie · 24 ECTS" : "3 materie · 18 ECTS";
    el.innerHTML = `
      <span class="summary-main">${escHtml(mainTxt)}</span>
      <span class="summary-meta">${activeCourses} · ${sess.length} lezioni</span>
    `;
  }

  /* -------------------- Calendar Tab -------------------- */
  function matchCalSess(s) {
    if (state.calFilter === "all") return true;
    if (state.calFilter === "exams") return false;
    if (state.calFilter === "EN") return s.langCode === "EN";
    if (state.calFilter === "Tarongers" || state.calFilter === "Burjassot") return s.campus === state.calFilter;
    return s.courseCode === state.calFilter;
  }

  function matchCalExam(e) {
    if (state.calFilter === "all" || state.calFilter === "exams") return true;
    if (state.calFilter === "EN") return false;
    if (state.calFilter === "Tarongers" || state.calFilter === "Burjassot") return e.campus === state.calFilter;
    return e.courseCode === state.calFilter;
  }

  function renderCalendar() {
    const cmap = getCourseMap();

    // Month pills
    const mWrap = document.getElementById("monthPills");
    mWrap.innerHTML = MONTHS_LIST.map(
      (m) => `<button class="pill ${state.selectedMonth === m.key ? "active" : ""}" data-m="${m.key}">${m.label} 27</button>`
    ).join("");
    mWrap.querySelectorAll(".pill").forEach((b) => {
      b.onclick = () => {
        state.selectedMonth = b.dataset.m;
        const first = visibleSessions().find((s) => s.date.startsWith(state.selectedMonth))
          || visibleExams().find((e) => e.date.startsWith(state.selectedMonth));
        state.selectedDate = first ? first.date : `${state.selectedMonth}-01`;
        renderCalendar();
      };
    });

    // Course / quick filters (horizontal scroll, minimal)
    const fWrap = document.getElementById("calFilterBar");
    const chips = [
      { id: "all", label: "Tutte" },
      { id: "36517", label: "Sampling", color: "#0072B2" },
      { id: "36412", label: "Databases", color: "#009E73" },
      { id: "36425", label: "Data Vis", color: "#D55E00" },
      ...(state.show36510 ? [{ id: "36510", label: "Dig. Bus.", color: "#64748B" }] : []),
      { id: "exams", label: "Esami", color: "#BE185D" },
      { id: "EN", label: "EN" },
      { id: "Tarongers", label: "Tarongers" },
      { id: "Burjassot", label: "Burjassot" },
    ];
    fWrap.innerHTML = chips
      .map((c) => `<button class="pill ${state.calFilter === c.id ? "active" : ""}" data-f="${c.id}">${c.color ? `<i class="dot" style="background:${c.color}"></i>` : ""}${c.label}</button>`)
      .join("");
    fWrap.querySelectorAll(".pill").forEach((b) => {
      b.onclick = () => {
        state.calFilter = b.dataset.f;
        renderCalendar();
      };
    });

    const sessByDate = {};
    visibleSessions().forEach((s) => { if (matchCalSess(s)) (sessByDate[s.date] = sessByDate[s.date] || []).push(s); });
    const exByDate = {};
    visibleExams().forEach((e) => { if (matchCalExam(e)) (exByDate[e.date] = exByDate[e.date] || []).push(e); });
    const holByDate = {};
    (state.data.holidays || []).forEach((h) => (holByDate[h.date] = h));
    const msByDate = {};
    (state.data.milestones || []).forEach((m) => { if (m.category !== "exam_window") (msByDate[m.date] = msByDate[m.date] || []).push(m); });
    const tightByDate = {};
    (state.data.transfers || []).forEach((t) => { if (t.severity === "tight") tightByDate[t.date] = t; });

    const [yr, mo] = state.selectedMonth.split("-").map(Number);
    const firstOfMonth = new Date(yr, mo - 1, 1);
    const offset = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(yr, mo, 0).getDate();
    const total = Math.ceil((offset + daysInMonth) / 7) * 7;
    const today = formatIsoDate(new Date());

    let html = "";
    for (let i = 0; i < total; i++) {
      const d = new Date(yr, mo - 1, 1 - offset + i);
      const iso = formatIsoDate(d);
      const outside = d.getMonth() !== mo - 1;
      const hol = holByDate[iso];
      const dayS = sessByDate[iso] || [];
      const dayE = exByDate[iso] || [];
      const dayM = msByDate[iso] || [];
      const tight = tightByDate[iso];

      const cls = ["cal-cell"];
      if (outside) cls.push("outside");
      if (hol) cls.push("holiday");
      if (dayE.length) cls.push("exam-day");
      if (iso === state.selectedDate) cls.push("selected");

      // Mobile dots
      let dots = "";
      dayE.forEach(() => { dots += `<span class="cal-dot exam" style="background:var(--exam)"></span>`; });
      dayS.forEach((s) => {
        const c = cmap[s.courseCode];
        dots += `<span class="cal-dot" style="background:${c.color}"></span>`;
      });
      if (hol && !dayS.length && !dayE.length) dots += `<span class="cal-dot" style="background:var(--holiday)"></span>`;
      else if (dayM.length && !dayS.length && !dayE.length) dots += `<span class="cal-dot" style="background:#0284c7"></span>`;

      // Desktop pills
      let pills = "";
      if (hol) pills += `<span class="ev-pill holiday-pill">${escHtml(hol.name.split("(")[0].trim())}</span>`;
      dayM.forEach((m) => { pills += `<span class="ev-pill milestone-pill">${escHtml(m.title)}</span>`; });
      dayE.forEach((ex) => {
        pills += `<span class="ev-pill exam">${ex.start} ${shortCourse(ex.courseCode)} (${ex.call}ª)</span>`;
      });
      dayS.forEach((s) => {
        const c = cmap[s.courseCode];
        pills += `<span class="ev-pill ${!c.attending ? "nola" : ""}" style="background:${c.colorSoft};color:${c.color};border-left-color:${c.color}">${s.start} ${s.langCode === "EN" ? "EN · " : ""}${shortCourse(s.courseCode)}</span>`;
      });

      html += `
        <div class="${cls.join(" ")}" data-date="${iso}">
          ${tight && !outside && state.calFilter === "all" ? `<span class="cal-tight-dot" title="Cambio campus 30 min"></span>` : ""}
          <div class="cal-day-head">
            <span class="cal-day-num ${iso === today ? "today" : ""}">${d.getDate()}</span>
          </div>
          <div class="cal-dots">${dots}</div>
          <div class="cal-desktop-pills">${pills}</div>
        </div>
      `;
    }

    const grid = document.getElementById("calGrid");
    grid.innerHTML = html;
    grid.querySelectorAll(".cal-cell").forEach((cell) => {
      cell.onclick = () => {
        state.selectedDate = cell.dataset.date;
        const mKey = state.selectedDate.slice(0, 7);
        if (mKey !== state.selectedMonth && MONTHS_LIST.some((m) => m.key === mKey)) {
          state.selectedMonth = mKey;
        }
        renderCalendar();
      };
    });

    renderDayAgenda(state.selectedDate);
  }

  function renderDayAgenda(iso) {
    const panel = document.getElementById("dayDetailPanel");
    const cmap = getCourseMap();
    const dayS = visibleSessions().filter((s) => s.date === iso);
    const dayE = visibleExams().filter((e) => e.date === iso);
    const hol = (state.data.holidays || []).find((h) => h.date === iso);
    const dayM = (state.data.milestones || []).filter((m) => m.date === iso);
    const dayTr = (state.data.transfers || []).filter((t) => t.date === iso);

    const countLabel = dayS.length + dayE.length > 0 ? `${dayS.length + dayE.length} in programma` : "";
    let html = `<div class="agenda-head"><h2>${escHtml(fmtDate(iso, { weekday: "long", day: "numeric", month: "long" }))}</h2><span style="font-size:0.78rem;color:var(--text-soft)">${countLabel}</span></div>`;

    if (hol) {
      html += `<div class="event-item holiday">
        <div class="ev-title">${escHtml(hol.name)}</div>
        <div class="ev-sub">Nessuna lezione (calendario ufficiale UV 2026–27).</div>
      </div>`;
    }

    dayM.forEach((m) => {
      html += `<div class="event-item" style="border-left-color:#0284c7">
        <div class="ev-title">${escHtml(m.title)}</div>
        <div class="ev-sub">${escHtml(m.location)} · ${escHtml(m.notes)}</div>
      </div>`;
    });

    dayE.forEach((e) => {
      const c = cmap[e.courseCode];
      html += `<div class="event-item exam">
        <div class="ev-top">
          <span class="ev-time" style="color:var(--exam)">${escHtml(e.start)} · ${escHtml(e.callLabel)}</span>
          <span class="tag tag-exam">ESAME</span>
        </div>
        <div class="ev-title">${escHtml(c.nameEn)}</div>
        <div class="ev-sub">${escHtml(c.nameIt)} · ${escHtml(c.campus)} · <a href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Maps ↗</a></div>
      </div>`;
    });

    dayS.forEach((s) => {
      const c = cmap[s.courseCode];
      html += `<div class="event-item ${!c.attending ? "nola" : ""}" style="border-left-color:${c.color}">
        <div class="ev-top">
          <span class="ev-time" style="color:${c.color}">${escHtml(s.start)} – ${escHtml(s.end)}</span>
          <span style="font-size:0.76rem;color:var(--text-soft)">${escHtml(s.subgroup)}</span>
        </div>
        <div class="ev-title">${escHtml(c.nameEn)}</div>
        <div class="ev-sub">${escHtml(s.room)}</div>
        <div class="ev-sub">${escHtml((s.professors || []).join(", "))} · <a href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Maps ↗</a></div>
        <div class="ev-tags">
          <span class="tag ${s.campus === "Tarongers" ? "tag-t" : "tag-b"}">${escHtml(s.campus)}</span>
          <span class="tag ${s.langCode === "EN" ? "tag-en" : "tag-es"}">${s.langCode === "EN" ? "Inglese" : "Spagnolo"}</span>
          <span class="tag">${escHtml(s.subgroupLabel)}</span>
          ${!c.attending ? `<span class="tag">Solo LA</span>` : ""}
        </div>
      </div>`;
    });

    dayTr.forEach((t) => {
      html += `<div class="notice-box ${t.severity}">
        <strong>${t.severity === "tight" ? `Cambio campus stretto (${t.gapMinutes} min)` : `Cambio campus (${t.gapMinutes >= 120 ? Math.floor(t.gapMinutes / 60) + " ore" : t.gapMinutes + " min"})`}:</strong>
        ${t.fromCampus} ${t.fromEnd} → ${t.toCampus} ${t.toStart}${t.severity === "tight" ? " (Tram Linea 4)." : "."}
      </div>`;
    });

    if (!hol && !dayM.length && !dayE.length && !dayS.length) {
      const dow = (parseIsoDate(iso).getDay() + 6) % 7;
      html += `<div class="empty-state">${
        dow === 1 && iso >= "2027-02-01" && iso <= "2027-05-21"
          ? "Martedì libero: nessuna lezione in tutto il semestre."
          : "Nessuna lezione o esame in questa data."
      }</div>`;
    }

    panel.innerHTML = html;
  }

  /* -------------------- Lista Tab (Settimana | Tutte | Esami) -------------------- */
  function renderWeekly() {
    const cmap = getCourseMap();
    const mon = [];
    if (state.show36510) mon.push({ c: cmap["36510"], time: "10:30–14:30", sub: "AULA S207 · Tarongers · Solo LA", nola: true });
    mon.push({ c: cmap["36425"], time: "17:30–20:00", sub: "AULA AE 2.3 · Burjassot (solo 6 date)" });

    const days = [
      { name: "Lunedì", tag: state.show36510 ? "2 campus" : "Quasi libero", items: mon },
      { name: "Martedì", tag: "Libero", free: true },
      {
        name: "Mercoledì",
        tag: "Burjassot",
        items: [
          { c: cmap["36412"], time: "09:00–11:00", sub: "AULA AE 4.3 · Teoria/Pratica (13x)" },
          { c: cmap["36412"], time: "11:30–14:30", sub: "LAB LE 2.0.1 · Lab obbligatorio (7x)" },
        ],
      },
      {
        name: "Giovedì",
        tag: "Cambio 30m",
        warn: true,
        items: [
          { c: cmap["36517"], time: "12:30–14:30", sub: "AULA S207 · Tarongers (14x)" },
          { c: cmap["36425"], time: "15:00–17:00", sub: "AULA AE 2.3 · Burjassot (13x)" },
        ],
      },
      {
        name: "Venerdì",
        tag: "Comodo",
        items: [
          { c: cmap["36517"], time: "08:30–10:30", sub: "AULA S102 · Pratica R · Tarongers (13x)" },
          { c: cmap["36412"], time: "11:30–14:00", sub: "AULA AE 4.3 · Burjassot (6 ven. alterni)" },
          { c: cmap["36425"], time: "17:30–20:30", sub: "AULA AE 2.1.2 · Lab INGLESE (7 ven. alterni)", en: true },
        ],
      },
    ];

    document.getElementById("weeklyGrid").innerHTML = days
      .map(
        (d) => `
      <div class="week-day-card">
        <div class="week-day-head">
          <span>${d.name}</span>
          <span class="tag ${d.free ? "tag-b" : d.warn ? "tag-warn" : ""}">${d.tag}</span>
        </div>
        ${
          d.free
            ? `<div style="font-size:0.86rem;color:var(--ok);padding:6px 0">Nessuna lezione tutto il semestre.</div>`
            : d.items
                .map(
                  (it) => `
            <div class="event-item ${it.nola ? "nola" : ""}" style="border-left-color:${it.c.color};margin-top:6px;padding:9px 11px">
              <div class="ev-top">
                <span class="ev-time" style="color:${it.c.color}">${it.time}</span>
                ${it.en ? `<span class="tag tag-en">EN</span>` : ""}
              </div>
              <div class="ev-title" style="font-size:0.92rem">${escHtml(it.c.nameEn)}</div>
              <div class="ev-sub">${escHtml(it.sub)}</div>
            </div>`
                )
                .join("")
        }
      </div>`
      )
      .join("");
  }

  function renderListaTab() {
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.sub === state.listSub));
    document.getElementById("subWeekView").style.display = state.listSub === "week" ? "block" : "none";
    document.getElementById("subTimelineView").style.display = state.listSub === "week" ? "none" : "block";

    if (state.listSub === "week") {
      renderWeekly();
      return;
    }

    const cmap = getCourseMap();
    const tightSet = new Set((state.data.transfers || []).filter((t) => t.severity === "tight").map((t) => t.date));

    // Sub-filter chips when in "all" mode
    const fBar = document.getElementById("tlFilterBar");
    if (state.listSub === "exams") {
      fBar.style.display = "none";
    } else {
      fBar.style.display = "flex";
      const fList = [
        { id: "all", label: "Tutto" },
        { id: "classes", label: "Lezioni" },
        { id: "labs", label: "Laboratori" },
        { id: "en", label: "Inglese" },
        { id: "tight", label: "Giovedì 30m" },
        { id: "holidays", label: "Festività" },
      ];
      fBar.innerHTML = fList
        .map((f) => `<button class="pill ${state.tlFilter === f.id ? "active" : ""}" data-tlf="${f.id}">${f.label}</button>`)
        .join("");
      fBar.querySelectorAll(".pill").forEach((b) => {
        b.onclick = () => {
          state.tlFilter = b.dataset.tlf;
          renderListaTab();
        };
      });
    }

    const items = [];
    if (state.listSub !== "exams") {
      visibleSessions().forEach((s) => {
        const c = cmap[s.courseCode];
        items.push({
          kind: "class",
          isLab: s.subgroup.includes("-L") || s.subgroup.includes("-I"),
          date: s.date,
          time: `${s.start}–${s.end}`,
          sortKey: `${s.date}T${s.start}`,
          title: c.nameEn,
          sub: `${s.subgroupLabel} · ${s.room}`,
          color: c.color,
          campus: s.campus,
          langCode: s.langCode,
          attending: c.attending,
          tight: tightSet.has(s.date),
          q: `${c.nameEn} ${c.nameIt} ${c.code} ${s.room} ${s.campus} ${s.lang} ${(s.professors || []).join(" ")}`.toLowerCase(),
        });
      });
      (state.data.holidays || []).forEach((h) => {
        items.push({
          kind: "holiday",
          date: h.date,
          time: "Festivo",
          sortKey: `${h.date}T00:00`,
          title: h.name,
          sub: "Nessuna lezione",
          color: "#6d28d9",
          attending: true,
          q: `festivo ${h.name}`.toLowerCase(),
        });
      });
    }

    visibleExams().forEach((e) => {
      const c = cmap[e.courseCode];
      items.push({
        kind: "exam",
        date: e.date,
        time: e.start,
        sortKey: `${e.date}T${e.start}`,
        title: `${c.nameEn} — ${e.callLabel}`,
        sub: `${c.nameIt} · ${c.campus}`,
        color: "#be185d",
        campus: e.campus,
        attending: c.attending,
        q: `esame ${e.callLabel} ${c.nameEn} ${c.nameIt} ${c.campus}`.toLowerCase(),
      });
    });

    const q = state.tlQuery.trim().toLowerCase();
    const filtered = items
      .filter((it) => {
        if (state.listSub === "all") {
          if (state.tlFilter === "classes" && it.kind !== "class") return false;
          if (state.tlFilter === "labs" && !(it.kind === "class" && it.isLab)) return false;
          if (state.tlFilter === "en" && it.langCode !== "EN") return false;
          if (state.tlFilter === "tight" && !(it.kind === "class" && it.tight)) return false;
          if (state.tlFilter === "holidays" && it.kind !== "holiday") return false;
        }
        if (q && !it.q.includes(q) && !it.date.includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    const wrap = document.getElementById("timelineContainer");
    if (!filtered.length) {
      wrap.innerHTML = `<div class="card"><div class="empty-state">Nessun risultato trovato.</div></div>`;
      return;
    }

    const grouped = {};
    filtered.forEach((it) => {
      const mk = it.date.slice(0, 7);
      (grouped[mk] = grouped[mk] || []).push(it);
    });

    let html = "";
    Object.keys(grouped).sort().forEach((mk) => {
      html += `<div class="month-divider">${escHtml(fmtDate(`${mk}-01`, { month: "long", year: "numeric" }))}</div>`;
      grouped[mk].forEach((it) => {
        html += `
          <div class="event-item ${it.kind} ${!it.attending ? "nola" : ""}" style="border-left-color:${it.color}">
            <div class="ev-top">
              <span class="ev-time">${escHtml(fmtDate(it.date, { weekday: "short", day: "2-digit", month: "short" }))} · <span style="color:${it.color}">${escHtml(it.time)}</span></span>
              <span class="ev-tags" style="margin:0">
                ${it.kind === "exam" ? `<span class="tag tag-exam">ESAME</span>` : ""}
                ${it.langCode === "EN" ? `<span class="tag tag-en">EN</span>` : ""}
                ${it.tight ? `<span class="tag tag-warn">30m</span>` : ""}
                ${it.campus ? `<span class="tag ${it.campus === "Tarongers" ? "tag-t" : "tag-b"}">${it.campus}</span>` : ""}
              </span>
            </div>
            <div class="ev-title">${escHtml(it.title)}</div>
            <div class="ev-sub">${escHtml(it.sub)}</div>
          </div>`;
      });
    });
    wrap.innerHTML = html;
  }

  /* -------------------- Materie Tab (Minimal Accordions) -------------------- */
  function renderGuides() {
    const evalCols = ["#0072b2", "#009e73", "#e69f00", "#cc79a7", "#64748b"];
    const chevron = `<svg class="course-acc-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`;

    document.getElementById("courseGuidesStack").innerHTML = state.data.courses
      .map((c, idx) => {
        const hasEn = (c.subgroupDetails || []).some((s) => s.langCode === "EN");
        const firstExam = (c.exams || []).find((e) => e.call === 1);
        const evalBar = (c.evaluation.items || [])
          .map((it, i) => `<div style="width:${parseFloat(it.weight) || 0}%;background:${evalCols[i % evalCols.length]}"></div>`)
          .join("");

        return `
        <details class="course-acc ${c.attending ? "" : "nola"}" style="border-left-color:${c.color}">
          <summary>
            <div>
              <div class="ev-title" style="color:${c.color}">${escHtml(c.nameEn)}</div>
              <div class="ev-sub">${escHtml(c.nameIt)} · ${c.ects} ECTS · ${escHtml(c.code)}</div>
              <div class="ev-tags">
                <span class="tag ${c.campus === "Tarongers" ? "tag-t" : "tag-b"}">${escHtml(c.campus)}</span>
                ${hasEn ? `<span class="tag tag-en">Lab EN + Teoria ES</span>` : `<span class="tag tag-es">Spagnolo</span>`}
                ${!c.attending ? `<span class="tag">Non frequentata (solo LA)</span>` : firstExam ? `<span class="tag">Esame ${escHtml(fmtDate(firstExam.date, { day: "numeric", month: "short" }))}</span>` : ""}
              </div>
            </div>
            ${chevron}
          </summary>

          <div class="course-body">
            ${!c.attending ? `<div class="notice-box tight" style="margin-top:12px">Tenuta solo per approvare il Learning Agreement (regola 50% Facultat d'Economia). Esclusa di default dal calendario.</div>` : ""}

            <div class="sub-block">
              <h4>Dove &amp; Docenti (Live UV)</h4>
              <div><strong>${escHtml(c.campusFull)}</strong></div>
              <div style="color:var(--text-muted)">${escHtml(c.address)} · <a href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Google Maps ↗</a></div>
              <div style="margin-top:4px"><strong>Docenti:</strong> ${escHtml((c.professors || []).join(", ") || "Vedi UV")}</div>
              <div style="margin-top:4px;color:var(--text-muted)"><strong>UniPa:</strong> ${escHtml(c.unipaMatch)}</div>
            </div>

            <div class="sub-block">
              <h4>Gruppi, Aule &amp; Orari</h4>
              <div class="sg-mini">
                ${(c.subgroupDetails || [])
                  .map(
                    (sg) => `
                  <div class="sg-mini-row">
                    <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
                      <strong>${escHtml(sg.subgroup)} · ${escHtml(sg.label)}</strong>
                      <span class="tag ${sg.langCode === "EN" ? "tag-en" : "tag-es"}">${escHtml(sg.lang)}</span>
                    </div>
                    <div style="color:var(--text-muted);margin-top:2px">${escHtml((sg.rooms || []).join(" / "))}</div>
                    <div style="color:var(--text-soft);font-size:0.78rem">${escHtml((sg.slots || []).join(" · "))} (${sg.sessionCount} incontri)</div>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>

            <div class="sub-block">
              <h4>Esame &amp; Valutazione</h4>
              <div class="ev-tags" style="margin-bottom:6px">
                ${(c.exams || [])
                  .map((ex) => `<span class="tag tag-exam">${escHtml(ex.callLabel)}: ${escHtml(fmtDate(ex.date, { day: "numeric", month: "short" }))} ${escHtml(ex.start)}</span>`)
                  .join("")}
              </div>
              <div class="eval-bar">${evalBar}</div>
              <ul class="mini-list">
                ${(c.evaluation.items || []).map((it) => `<li><strong>${escHtml(it.weight)} ${escHtml(it.label)}:</strong> ${escHtml(it.detail)}</li>`).join("")}
              </ul>
              <div class="notice-box tight" style="margin-top:8px">
                <ul class="mini-list">
                  ${(c.evaluation.warnings || []).map((w) => `<li>${escHtml(w)}</li>`).join("")}
                </ul>
              </div>
            </div>

            <div class="sub-block">
              <h4>Cosa si fa</h4>
              <div class="ev-tags" style="margin-bottom:8px">
                ${(c.software || []).map((sw) => `<span class="tag">${escHtml(sw)}</span>`).join("")}
              </div>
              <ul class="mini-list">
                ${(c.syllabus || []).map((t) => `<li>${escHtml(t)}</li>`).join("")}
              </ul>
            </div>

            <div class="sub-block">
              <h4>Consigli pratici</h4>
              <ul class="mini-list">
                ${(c.tips || []).map((t) => `<li>${escHtml(t)}</li>`).join("")}
              </ul>
            </div>

            <div class="link-row">
              <a class="btn" href="${escHtml(c.uvUrl)}" target="_blank" rel="noopener">Scheda UV ↗</a>
              <a class="btn" href="${escHtml(c.guidePdf)}" target="_blank" rel="noopener">Guía PDF ↗</a>
              <a class="btn" href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Maps ↗</a>
            </div>
          </div>
        </details>`;
      })
      .join("");
  }

  /* -------------------- Info Tab -------------------- */
  function renderInfo() {
    const cmap = getCourseMap();

    // Exams list
    document.getElementById("examsSummaryList").innerHTML = visibleExams()
      .map((ex) => {
        const c = cmap[ex.courseCode];
        return `
        <div class="exam-row-card" style="${!c.attending ? "opacity:0.6" : ""}">
          <div>
            <div style="font-weight:700;color:${c.color}">${escHtml(c.nameEn)}</div>
            <div style="font-size:0.8rem;color:var(--text-muted)">${escHtml(c.nameIt)} · ${escHtml(c.campus)}</div>
          </div>
          <div style="text-align:right;white-space:nowrap">
            <div style="font-weight:700">${escHtml(fmtDate(ex.date, { day: "2-digit", month: "short" }))} · ${escHtml(ex.start)}</div>
            <span class="tag tag-exam" style="font-size:0.68rem">${ex.call}ª conv.</span>
          </div>
        </div>`;
      })
      .join("");

    // Tight Thursdays
    const tight = (state.data.transfers || []).filter((t) => t.severity === "tight");
    document.getElementById("tightCountBadge").textContent = `${tight.length} date`;
    document.getElementById("tightThursdaysList").innerHTML = tight
      .map((t) => `<span class="tag tag-warn">${escHtml(fmtDate(t.date, { day: "2-digit", month: "short" }))}</span>`)
      .join("");

    // Dyslexia checklist
    const chk = document.getElementById("dyslexiaChecklist");
    chk.innerHTML = DYSLEXIA_CHECKLIST.map((it) => {
      const done = !!state.checklistState[it.id];
      return `
        <li class="${done ? "done" : ""}">
          <input type="checkbox" id="c-${it.id}" data-chk="${it.id}" ${done ? "checked" : ""}>
          <label for="c-${it.id}" style="cursor:pointer">
            <div class="chk-t" style="font-weight:700">${escHtml(it.title)}</div>
            <div style="font-size:0.79rem;color:var(--text-muted)">${escHtml(it.detail)}</div>
          </label>
        </li>`;
    }).join("");
    chk.querySelectorAll("input").forEach((inp) => {
      inp.onchange = () => {
        state.checklistState[inp.dataset.chk] = inp.checked;
        try { localStorage.setItem(STORAGE_KEYS.checklist, JSON.stringify(state.checklistState)); } catch (_) {}
        renderInfo();
      };
    });

    // Milestones & Holidays
    const rows = [
      { date: "2027-01-25", label: "25 Gen", title: "Welcome Day Generale UV" },
      { date: "2027-01-29", label: "29 Gen", title: "Welcome Facultat d'Economia" },
      { date: "2027-02-01", label: "1–12 Feb", title: "Inizio lezioni + finestra cambi ORI" },
      { date: "2027-03-15", label: "15–20 Mar", title: "Fallas (nessuna lezione)" },
      { date: "2027-03-26", label: "26 Mar – 5 Apr", title: "Pasqua & San Vicente Ferrer (gio 25 Mar si fa lezione a Tarongers)" },
      { date: "2027-05-01", label: "1 Mag", title: "Festa dei Lavoratori" },
      { date: "2027-05-21", label: "21 Mag", title: "Fine lezioni · da 24 Mag 1ª convocatòria" },
      { date: "2027-06-24", label: "24 Giu", title: "San Juan · 25 Giu – 2 Lug 2ª convocatòria" },
    ];
    document.getElementById("milestonesList").innerHTML = rows
      .map(
        (r) => `
      <div class="exam-row-card">
        <span style="font-weight:700;white-space:nowrap;min-width:105px">${r.label}</span>
        <span style="color:var(--text-muted);text-align:right">${r.title}</span>
      </div>`
      )
      .join("");
  }

  /* -------------------- Navigation & Settings Sheet -------------------- */
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${tab}`));
    if (history && history.replaceState) history.replaceState(null, "", `#${tab}`);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openSettings() {
    const bd = document.getElementById("settingsBackdrop");
    bd.classList.add("open");
    bd.setAttribute("aria-hidden", "false");
  }

  function closeSettings() {
    const bd = document.getElementById("settingsBackdrop");
    bd.classList.remove("open");
    bd.setAttribute("aria-hidden", "true");
  }

  function renderAll() {
    updateStatusUI();
    renderSummary();
    renderCalendar();
    renderListaTab();
    renderGuides();
    renderInfo();
  }

  async function boot() {
    try {
      state.show36510 = localStorage.getItem(STORAGE_KEYS.show36510) === "1";
      state.dyslexiaMode = localStorage.getItem(STORAGE_KEYS.dyslexia) === "1";
      const chk = localStorage.getItem(STORAGE_KEYS.checklist);
      if (chk) state.checklistState = JSON.parse(chk);
    } catch (_) {}

    if (state.dyslexiaMode) document.body.classList.add("dyslexia-mode");

    if (window.UV_FALLBACK_DATA) {
      state.data = window.UV_FALLBACK_DATA;
      state.dataSource = "Snapshot locale";
    }

    try {
      const cached = JSON.parse(localStorage.getItem(STORAGE_KEYS.liveCache) || "null");
      if (cached && cached.meta && (!state.data || cached.meta.generatedAt > state.data.meta.generatedAt)) {
        state.data = cached;
        state.dataSource = "LIVE da UV.es (cache)";
      }
    } catch (_) {}

    if (location.protocol.startsWith("http")) {
      try {
        const resp = await fetch("./data/schedule.json", { cache: "no-cache" });
        if (resp.ok) {
          const j = await resp.json();
          if (j && j.meta && (!state.data || j.meta.generatedAt >= state.data.meta.generatedAt)) {
            state.data = j;
            state.dataSource = "GitHub Actions (UV.es)";
          }
        }
      } catch (_) {}
    }

    const today = formatIsoDate(new Date());
    const curM = today.slice(0, 7);
    if (MONTHS_LIST.some((m) => m.key === curM)) {
      state.selectedMonth = curM;
      state.selectedDate = today;
    } else {
      state.selectedMonth = "2027-02";
      state.selectedDate = "2027-02-01";
    }

    // Bind controls
    const t36510 = document.getElementById("toggle36510");
    t36510.checked = state.show36510;
    t36510.onchange = () => {
      state.show36510 = t36510.checked;
      if (!state.show36510 && state.calFilter === "36510") state.calFilter = "all";
      try { localStorage.setItem(STORAGE_KEYS.show36510, state.show36510 ? "1" : "0"); } catch (_) {}
      renderAll();
    };

    const tDys = document.getElementById("toggleDyslexia");
    tDys.checked = state.dyslexiaMode;
    tDys.onchange = () => {
      state.dyslexiaMode = tDys.checked;
      document.body.classList.toggle("dyslexia-mode", state.dyslexiaMode);
      try { localStorage.setItem(STORAGE_KEYS.dyslexia, state.dyslexiaMode ? "1" : "0"); } catch (_) {}
    };

    document.getElementById("liveSyncBtn").onclick = () => syncLiveFromUV(false);
    document.getElementById("sheetSyncBtn").onclick = () => { closeSettings(); syncLiveFromUV(false); };
    document.getElementById("exportIcsBtn").onclick = exportIcs;
    document.getElementById("openSettingsBtn").onclick = openSettings;
    document.getElementById("closeSettingsBtn").onclick = closeSettings;
    document.getElementById("settingsBackdrop").onclick = (e) => { if (e.target.id === "settingsBackdrop") closeSettings(); };

    document.querySelectorAll("[data-tab]").forEach((b) => {
      b.onclick = () => switchTab(b.dataset.tab);
    });

    document.querySelectorAll(".seg-btn").forEach((b) => {
      b.onclick = () => {
        state.listSub = b.dataset.sub;
        renderListaTab();
      };
    });

    document.getElementById("tlSearch").oninput = (e) => {
      state.tlQuery = e.target.value;
      renderListaTab();
    };

    renderAll();

    const hash = (location.hash || "").replace("#", "");
    if (["calendar", "timeline", "guides", "logistics"].includes(hash)) switchTab(hash);

    if (location.protocol.startsWith("http") && navigator.onLine) {
      syncLiveFromUV(true);
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
