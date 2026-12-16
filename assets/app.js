/* ==========================================================================
   Erasmus València 2027 — Boscaino-Inspired Minimal Mobile PWA
   Live UV.es API Sync + Live Shared Visits (GitHub Issues) + Printable Grid
   ========================================================================== */
(function () {
  "use strict";

  const GITHUB_REPO = "GoodOldFabio/Erasmus-di-Fabio-e-Silvia";
  const PUBLIC_APP_URL = "https://goodoldfabio.github.io/Erasmus-di-Fabio-e-Silvia/";
  const FIRST_MONDAY_ISO = "2027-02-01";
  const TOTAL_WEEKS = 22; // 2027-02-01 .. 2027-07-04
  const HOUR_START = 8;
  const HOUR_END = 21;
  const PX_PER_HOUR = 40;

  const STORAGE = {
    liveCache: "uv27_live_cache_v2",
    localEvents: "uv27_local_events_v1",
    show36510: "uv27_show_36510_v1",
    dyslexia: "uv27_dyslexia_v1",
    checklist: "uv27_checklist_v1",
  };

  const MONTHS_LIST = [
    { key: "2027-01", label: "Gen 27" },
    { key: "2027-02", label: "Feb 27" },
    { key: "2027-03", label: "Mar 27" },
    { key: "2027-04", label: "Apr 27" },
    { key: "2027-05", label: "Mag 27" },
    { key: "2027-06", label: "Giu 27" },
    { key: "2027-07", label: "Lug 27" },
  ];

  const CATEGORY_META = {
    fidanzata: { label: "Silvia / Fidanzata", color: "#be185d", soft: "#fdf2f8" },
    amici: { label: "Amici", color: "#7c3aed", soft: "#f5f3ff" },
    famiglia: { label: "Famiglia", color: "#0369a1", soft: "#f0f9ff" },
    viaggio: { label: "Viaggio mio", color: "#047857", soft: "#ecfdf5" },
    altro: { label: "Altro", color: "#4b5563", soft: "#f3f4f6" },
  };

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
    { id: "uvd-profs", title: "Presentati ai 3 docenti a inizio febbraio", detail: "Consegna l'ITA e chiedi possibilità di rispondere in inglese agli esami." },
    { id: "uvd-thu", title: "Avvisa i docenti di Data Vis per il giovedì 15:00", detail: "Arrivi da Tarongers (14:30) col Tram L4: evita ansia se entri 10 min dopo." },
  ];

  const state = {
    data: null,
    dataSource: "Locale",
    sharedEvents: [],
    localEvents: [],
    activeTab: "home",
    orariMode: "weekly", // weekly | monthly
    esploraSub: "mappa", // mappa | esami | docenti | schede | dsa
    dayPreviewMode: "auto", // auto | thu | fri
    weekIndex: 0,
    selectedMonth: "2027-02",
    selectedDate: "2027-02-01",
    visiteFilter: "all",
    show36510: false,
    dyslexiaMode: false,
    syncing: false,
    checklistState: {},
    deferredInstallPrompt: null,
  };

  /* -------------------- Date / Time Utilities (Europe/Madrid) -------------------- */
  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parseIso(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function fmtIso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function addDays(iso, delta) {
    const d = parseIso(iso);
    d.setDate(d.getDate() + delta);
    return fmtIso(d);
  }

  function fmtDateIt(iso, opts) {
    return new Intl.DateTimeFormat("it-IT", opts || { weekday: "short", day: "numeric", month: "short" }).format(parseIso(iso));
  }

  function fmtTimestamp(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d);
  }

  function getValenciaNow() {
    try {
      const now = new Date();
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Madrid",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false,
      }).formatToParts(now);
      const get = (t) => (parts.find((p) => p.type === t) || {}).value || "00";
      const iso = `${get("year")}-${get("month")}-${get("day")}`;
      const hh = Number(get("hour")) % 24;
      const mm = Number(get("minute"));
      return { iso, hh, mm, hhmm: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`, mins: hh * 60 + mm };
    } catch (_) {
      const now = new Date();
      return {
        iso: fmtIso(now),
        hh: now.getHours(),
        mm: now.getMinutes(),
        hhmm: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
        mins: now.getHours() * 60 + now.getMinutes(),
      };
    }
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

  function allVisits() {
    const list = [...state.sharedEvents, ...state.localEvents];
    list.sort((a, b) => (a.startDate + (a.startTime || "")).localeCompare(b.startDate + (b.startTime || "")));
    return list;
  }

  function visitsOnDate(iso) {
    return allVisits().filter((v) => iso >= v.startDate && iso <= (v.endDate || v.startDate));
  }

  function findRoomInfo(roomName, campusFallback) {
    const rooms = state.data.rooms || [];
    const exact = rooms.find((r) => r.room.toUpperCase() === (roomName || "").toUpperCase());
    if (exact) return exact;
    return rooms.find((r) => r.campus === campusFallback) || rooms[0];
  }

  function getNextLesson() {
    const now = getValenciaNow();
    const sess = visibleSessions();
    const upcoming = sess.find((s) => s.date > now.iso || (s.date === now.iso && s.end > now.hhmm));
    if (upcoming) return { kind: "class", item: upcoming };
    const nextExam = visibleExams().find((e) => e.date >= now.iso);
    if (nextExam) return { kind: "exam", item: nextExam };
    return sess[0] ? { kind: "class", item: sess[0] } : null;
  }

  function showToast(kind, htmlMsg) {
    const el = document.getElementById("syncToast");
    if (!el) return;
    el.className = `toast show ${kind}`;
    el.innerHTML = `<span>${htmlMsg}</span><button class="toast-close" id="closeToastBtn" aria-label="Chiudi">✕</button>`;
    document.getElementById("closeToastBtn").onclick = () => el.classList.remove("show");
  }

  function updateGreetingAndStatus() {
    const now = getValenciaNow();
    const g = now.hh < 13 ? "Buongiorno" : now.hh < 18 ? "Buon pomeriggio" : "Buonasera";
    document.getElementById("greetingTitle").textContent = `${g}, Fabio`;

    const dot = document.getElementById("statusDot");
    const shortEl = document.getElementById("statusShort");
    const fullEl = document.getElementById("statusFullText");
    const btn = document.getElementById("liveSyncBtn");
    const isLive = state.dataSource.includes("LIVE");

    dot.className = "status-dot" + (state.syncing ? " syncing" : isLive ? "" : " offline");
    shortEl.textContent = state.syncing ? "Sync..." : isLive ? "LIVE" : "UV";
    if (btn) btn.classList.toggle("spinning", state.syncing);
    if (fullEl && state.data) {
      fullEl.textContent = `${state.dataSource} · ${fmtTimestamp(state.data.meta && state.data.meta.generatedAt)} · ${state.sharedEvents.length} eventi condivisi`;
    }
  }

  /* -------------------- Live UV.es + GitHub Issues Sync -------------------- */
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
    const ceSgs = new Set(cfg.continuousEvalSubgroups || []);

    const profsBySg = {};
    cfg.subgroups.forEach((sg) => (profsBySg[sg] = []));
    const subTable = doc.querySelector("table.tabla-subgrupos");
    if (subTable) {
      subTable.querySelectorAll("tr").forEach((tr) => {
        const tds = Array.from(tr.querySelectorAll("td")).map((x) => x.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim());
        if (tds.length >= 2) {
          const p = titleCase(tds[0]);
          const sg = tds[1].toUpperCase();
          if (enrolled.has(sg) && p && !profsBySg[sg].includes(p)) profsBySg[sg].push(p);
        }
      });
    }

    const exams = [];
    doc.querySelectorAll("table.tabla-examenes").forEach((tbl) => {
      const txt = tbl.textContent || "";
      if (txt.includes("Examinations") || /convocat/i.test(txt)) {
        tbl.querySelectorAll("tr").forEach((tr) => {
          const tds = Array.from(tr.querySelectorAll("td")).map((x) => x.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim());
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

      const spans = Array.from(info.querySelectorAll("span")).map((s) => s.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim());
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
        const dStart = parseIso(parseDmyIso(fm[1]));
        const dEnd = parseIso(parseDmyIso(fm[2]));
        const dates = [];

        if (dStart.getTime() === dEnd.getTime()) {
          dates.push(dStart);
        } else {
          const targetWd = WEEKDAY_MAP[dayStr.toLowerCase()];
          const cur = new Date(dStart.getTime());
          while (cur <= dEnd) {
            const pyWd = (cur.getDay() + 6) % 7;
            const iso = fmtIso(cur);
            if ((targetWd === undefined || pyWd === targetWd) && !noClassSet.has(iso)) dates.push(new Date(cur.getTime()));
            cur.setDate(cur.getDate() + 1);
          }
        }

        for (const dObj of dates) {
          const iso = fmtIso(dObj);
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
            isContinuousEval: ceSgs.has(sg),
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
        isContinuousEval: ceSgs.has(sg),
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
    return { exams, sessions, sgSummary, professors: allProfs };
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

  function parseGithubEventIssue(issue) {
    if (!issue || issue.pull_request) return null;
    const rawTitle = (issue.title || "").trim();
    const labels = (issue.labels || []).map((l) => (l.name || "").toLowerCase());
    if (!rawTitle.toUpperCase().startsWith("[EVENTO]") && !labels.includes("evento")) return null;

    const body = issue.body || "";
    const field = (name) => {
      const m = body.match(new RegExp(`^${name}\\s*:\\s*(.+)$`, "mi"));
      return m ? m[1].trim() : "";
    };
    const cleanTitle = rawTitle.replace(/^\[EVENTO\]\s*/i, "").trim();
    let startDate = field("start") || field("data");
    let endDate = field("end") || field("fine") || startDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      const m = (rawTitle + " " + body).match(/(\d{4}-\d{2}-\d{2})/);
      if (!m) return null;
      startDate = m[1];
      endDate = startDate;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) endDate = startDate;
    const catRaw = (field("category") || "amici").toLowerCase();
    const category = CATEGORY_META[catRaw] ? catRaw : "altro";

    return {
      id: `gh-${issue.number}`,
      issueNumber: issue.number,
      issueUrl: issue.html_url || "",
      title: field("title") || cleanTitle,
      category,
      who: field("who") || (issue.user && issue.user.login) || "",
      startDate,
      endDate,
      startTime: field("startTime") || "",
      endTime: field("endTime") || "",
      location: field("location") || "",
      notes: field("notes") || "",
      source: "github",
    };
  }

  async function fetchSharedEventsLive() {
    try {
      const resp = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/issues?state=open&per_page=100`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`GH ${resp.status}`);
      const issues = await resp.json();
      const parsed = issues.map(parseGithubEventIssue).filter(Boolean);
      state.sharedEvents = parsed;
      return true;
    } catch (_) {
      // Fallback to data/events.json cached by GitHub Actions
      if (location.protocol.startsWith("http")) {
        try {
          const r = await fetch("./data/events.json", { cache: "no-cache" });
          if (r.ok) state.sharedEvents = await r.json();
        } catch (_) {}
      }
      return false;
    }
  }

  async function syncAllLive(silent) {
    if (state.syncing || !state.data) return;
    state.syncing = true;
    updateGreetingAndStatus();

    const ghPromise = fetchSharedEventsLive();
    try {
      const noClassSet = new Set((state.data.holidays || []).map((h) => h.date));
      const results = await Promise.all(
        state.data.courses.map(async (cfg) => {
          const r = await fetch(cfg.uvUrl, { cache: "no-store" });
          if (!r.ok) throw new Error(`UV HTTP ${r.status}`);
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
          professors: parsed.professors.length ? parsed.professors : cfg.professors,
          subgroupDetails: cfg.subgroups.map((sg) => parsed.sgSummary[sg]).filter(Boolean),
          sessionCount: parsed.sessions.length,
          exams: parsed.exams.length ? parsed.exams : cfg.exams,
        };
      });

      if (newSessions.length >= 40 && newExams.length >= 6) {
        newSessions.sort((a, b) => (a.date + a.start + a.courseCode).localeCompare(b.date + b.start + b.courseCode));
        newExams.sort((a, b) => (a.date + a.start + a.courseCode).localeCompare(b.date + b.start + b.courseCode));
        state.data = {
          ...state.data,
          meta: { ...state.data.meta, generatedAt: new Date().toISOString() },
          courses: newCourses,
          sessions: newSessions,
          exams: newExams,
          transfers: computeTransfers(newSessions),
        };
        state.dataSource = "LIVE da UV.es";
        try { localStorage.setItem(STORAGE.liveCache, JSON.stringify(state.data)); } catch (_) {}
      }
      await ghPromise;
      renderAll();
      if (!silent) showToast("ok", `Sincronizzato LIVE da UV.es (${state.sharedEvents.length} eventi condivisi caricati).`);
    } catch (err) {
      await ghPromise;
      renderAll();
      if (!silent) showToast("warn", `Sync UV non riuscito (${escHtml(err.message)}). Uso lo snapshot verificato.`);
    } finally {
      state.syncing = false;
      updateGreetingAndStatus();
    }
  }

  /* -------------------- TAB 1: HOME -------------------- */
  function renderHome() {
    const cmap = getCourseMap();
    const nxt = getNextLesson();
    const heroEl = document.getElementById("heroNextLesson");

    if (nxt && nxt.kind === "class") {
      const s = nxt.item;
      const c = cmap[s.courseCode];
      const now = getValenciaNow();
      const dayLabel = s.date === now.iso ? "OGGI" : s.date === addDays(now.iso, 1) ? "DOMANI" : fmtDateIt(s.date, { weekday: "short", day: "numeric", month: "short" }).toUpperCase();
      heroEl.innerHTML = `
        <div class="hero-card" id="heroCardBtn" style="background:linear-gradient(135deg, ${c.color} 0%, #0b3c5d 100%)">
          <div class="hero-top">
            <span>PROSSIMA LEZIONE · ${escHtml(dayLabel)}</span>
            <span>Mappa →</span>
          </div>
          <h2 class="hero-title">${escHtml(c.nameEn)}</h2>
          <div class="hero-it">${escHtml(c.nameIt)} · ${escHtml(s.subgroupLabel)}</div>
          <div class="hero-pills">
            <span class="hero-pill">🕒 ${escHtml(s.start)}–${escHtml(s.end)}</span>
            <span class="hero-pill">📍 ${escHtml(findRoomInfo(s.room, s.campus).shortRoom)}</span>
            <span class="hero-pill">🏫 ${escHtml(s.campus)}</span>
            <span class="hero-pill">${s.langCode === "EN" ? "🇬🇧 Inglese" : "🇪🇸 Spagnolo"}</span>
          </div>
          <div class="hero-desc">
            <strong>Cosa si fa:</strong> ${escHtml(c.shortDesc)}<br>
            <span style="opacity:0.85">Docente: ${escHtml((s.professors || []).join(", "))}</span>
          </div>
        </div>`;
      document.getElementById("heroCardBtn").onclick = () => jumpTo("esplora", "mappa");
    } else if (nxt && nxt.kind === "exam") {
      const e = nxt.item;
      const c = cmap[e.courseCode];
      heroEl.innerHTML = `
        <div class="hero-card" id="heroCardBtn" style="background:linear-gradient(135deg, #be185d 0%, #831843 100%)">
          <div class="hero-top"><span>PROSSIMO ESAME · ${escHtml(e.callLabel)}</span><span>Esami →</span></div>
          <h2 class="hero-title">${escHtml(c.nameEn)}</h2>
          <div class="hero-it">${escHtml(c.nameIt)}</div>
          <div class="hero-pills">
            <span class="hero-pill">📅 ${escHtml(fmtDateIt(e.date))} · ${escHtml(e.start)}</span>
            <span class="hero-pill">🏫 ${escHtml(e.campus)}</span>
          </div>
        </div>`;
      document.getElementById("heroCardBtn").onclick = () => jumpTo("esplora", "esami");
    }

    renderDayProgress();
    renderHomeVisitsPreview();
  }

  function renderDayProgress() {
    const cmap = getCourseMap();
    const now = getValenciaNow();
    const sess = visibleSessions();

    let targetDate = now.iso;
    let modeLabel = "Oggi";

    if (state.dayPreviewMode === "thu") {
      targetDate = "2027-02-04";
      modeLabel = "Giovedì tipo (4 Feb)";
    } else if (state.dayPreviewMode === "fri") {
      targetDate = "2027-02-05";
      modeLabel = "Venerdì tipo (5 Feb)";
    } else {
      const todayHas = sess.some((s) => s.date === now.iso);
      if (!todayHas) {
        const nextS = sess.find((s) => s.date >= now.iso) || sess[0];
        if (nextS) {
          targetDate = nextS.date;
          modeLabel = `Prossima giornata · ${fmtDateIt(targetDate, { weekday: "short", day: "numeric", month: "short" })}`;
        }
      }
    }

    document.querySelectorAll("#dayPreviewPills .mini-pill-btn").forEach((b) =>
      b.classList.toggle("active", b.dataset.daymode === state.dayPreviewMode)
    );
    document.getElementById("dayProgressHeading").textContent = modeLabel;

    const dayList = sess.filter((s) => s.date === targetDate).sort((a, b) => a.start.localeCompare(b.start));
    const body = document.getElementById("dayProgressBody");

    if (!dayList.length) {
      body.innerHTML = `<div style="font-size:0.86rem;color:var(--text-muted)">Nessuna lezione in programma in questa data.</div>`;
      return;
    }

    const firstStart = toMin(dayList[0].start);
    const lastEnd = toMin(dayList[dayList.length - 1].end);
    const isToday = targetDate === now.iso;
    let pct = 0;
    let statusTxt = `Dalle ${dayList[0].start} alle ${dayList[dayList.length - 1].end}`;

    if (isToday) {
      if (now.mins <= firstStart) {
        pct = 0;
        statusTxt = `Inizia tra ${firstStart - now.mins} min`;
      } else if (now.mins >= lastEnd) {
        pct = 100;
        statusTxt = "Giornata completata (100%)";
      } else {
        pct = Math.round(((now.mins - firstStart) / Math.max(1, lastEnd - firstStart)) * 100);
        statusTxt = `Avanzamento giornata: ${pct}%`;
      }
    } else {
      statusTxt = `${dayList.length} ${dayList.length === 1 ? "lezione" : "lezioni"} · ${dayList[0].start} → ${dayList[dayList.length - 1].end}`;
    }

    let stepsHtml = "";
    dayList.forEach((s, idx) => {
      const c = cmap[s.courseCode];
      const roomObj = findRoomInfo(s.room, s.campus);
      const sMin = toMin(s.start), eMin = toMin(s.end);
      const clsState = isToday ? (now.mins >= eMin ? "done" : now.mins >= sMin ? "now" : "") : "";

      stepsHtml += `
        <div class="day-step ${clsState}" style="border-left-color:${c.color}" data-sid="${s.id}">
          <div class="day-step-left">
            <div class="day-step-title">${escHtml(c.nameEn)}</div>
            <div class="day-step-meta">${escHtml(roomObj.shortRoom)} · <strong>${escHtml(s.campus)}</strong></div>
          </div>
          <div class="day-step-right">
            <span style="font-weight:700;font-size:0.82rem;color:${c.color}">${s.start}–${s.end}</span>
            <span class="tag ${s.langCode === "EN" ? "tag-en" : "tag-es"}">${s.langCode === "EN" ? "EN" : "ES"}</span>
          </div>
        </div>`;

      // Campus transfer connector between consecutive classes
      if (idx < dayList.length - 1) {
        const nxtS = dayList[idx + 1];
        const gap = toMin(nxtS.start) - eMin;
        if (s.campus !== nxtS.campus) {
          const tight = gap < 45;
          const gapLabel = gap >= 120 ? `${Math.floor(gap / 60)}h libere` : `${gap} min`;
          stepsHtml += `
            <div class="transit-connector ${tight ? "tight" : "ok"}">
              <span>🚊 ${s.campus} → ${nxtS.campus} · Tram L4 (~30–35m)</span>
              <span>${tight ? `⚠️ ${gapLabel}` : `✓ ${gapLabel}`}</span>
            </div>`;
        } else if (gap > 0) {
          stepsHtml += `
            <div class="transit-connector ok" style="background:var(--surface-muted);border-color:var(--border-strong);color:var(--text-muted)">
              <span>Stesso campus (${s.campus}) · pausa ${gap} min</span>
              <span>✓ 0m</span>
            </div>`;
        }
      }
    });

    body.innerHTML = `
      <div class="progress-header">
        <span>${escHtml(statusTxt)}</span>
        <span>${isToday ? `${pct}%` : "In programma"}</span>
      </div>
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      <div class="day-steps">${stepsHtml}</div>
    `;

    body.querySelectorAll(".day-step").forEach((el) => {
      el.onclick = () => {
        const found = dayList.find((x) => x.id === el.dataset.sid);
        if (found) openSessionDetail(found);
      };
    });
  }

  function renderHomeVisitsPreview() {
    const el = document.getElementById("homeVisitsPreview");
    const today = getValenciaNow().iso;
    const upcoming = allVisits().filter((v) => (v.endDate || v.startDate) >= today).slice(0, 3);
    if (!upcoming.length) {
      el.innerHTML = `<div style="font-size:0.84rem;color:var(--text-muted)">Nessuna visita ancora in calendario. Tocca <strong>+ Visita</strong> per segnare quando arrivano Silvia, amici o famiglia!</div>`;
      return;
    }
    el.innerHTML = upcoming
      .map((v) => {
        const meta = CATEGORY_META[v.category] || CATEGORY_META.altro;
        const range = v.endDate && v.endDate !== v.startDate
          ? `${fmtDateIt(v.startDate, { day: "numeric", month: "short" })} – ${fmtDateIt(v.endDate, { day: "numeric", month: "short" })}`
          : fmtDateIt(v.startDate, { day: "numeric", month: "short" });
        return `
          <div class="row-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px">
            <div>
              <div style="font-weight:700;font-size:0.9rem">${escHtml(v.title)}</div>
              <div style="font-size:0.78rem;color:var(--text-muted)">${escHtml(range)}${v.who ? ` · ${escHtml(v.who)}` : ""}</div>
            </div>
            <span class="tag" style="background:${meta.soft};color:${meta.color}">${escHtml(meta.label)}</span>
          </div>`;
      })
      .join("");
  }

  /* -------------------- TAB 2: ORARI (Printable Weekly Grid ↔ Monthly) -------------------- */
  function renderOrari() {
    document.querySelectorAll("[data-orari]").forEach((b) =>
      b.classList.toggle("active", b.dataset.orari === state.orariMode)
    );
    document.getElementById("orariWeeklyView").style.display = state.orariMode === "weekly" ? "block" : "none";
    document.getElementById("orariMonthlyView").style.display = state.orariMode === "monthly" ? "block" : "none";

    if (state.orariMode === "weekly") renderWeeklyTimetable();
    else renderMonthlyCalendar();
  }

  function renderWeeklyTimetable() {
    const cmap = getCourseMap();
    const monIso = addDays(FIRST_MONDAY_ISO, state.weekIndex * 7);
    const sunIso = addDays(monIso, 6);
    const days5 = [0, 1, 2, 3, 4].map((d) => addDays(monIso, d));
    const satIso = addDays(monIso, 5);
    const todayIso = getValenciaNow().iso;

    document.getElementById("weekSlider").value = String(state.weekIndex);
    document.getElementById("weekRangeTitle").textContent = `Settimana ${state.weekIndex + 1} di ${TOTAL_WEEKS}`;
    document.getElementById("weekRangeSub").textContent = `${fmtDateIt(monIso, { day: "numeric", month: "short" })} – ${fmtDateIt(sunIso, { day: "numeric", month: "short", year: "numeric" })}`;

    // Weekend shared visits banner
    const wkndVisits = [...visitsOnDate(satIso), ...visitsOnDate(sunIso)];
    const uniqueWknd = Array.from(new Map(wkndVisits.map((v) => [v.id, v])).values());
    const wkndBox = document.getElementById("weekWeekendBox");
    if (uniqueWknd.length) {
      wkndBox.innerHTML = `<div class="card" style="padding:10px 14px;background:var(--visit-soft);border-color:var(--visit-border)">
        <div style="font-size:0.78rem;font-weight:700;color:var(--visit);margin-bottom:4px">Weekend (${fmtDateIt(satIso, { day: "numeric", month: "short" })} – ${fmtDateIt(sunIso, { day: "numeric", month: "short" })})</div>
        ${uniqueWknd.map((v) => `<div style="font-size:0.84rem;font-weight:700">• ${escHtml(v.title)}${v.who ? ` (${escHtml(v.who)})` : ""}</div>`).join("")}
      </div>`;
    } else {
      wkndBox.innerHTML = "";
    }

    const holMap = {};
    (state.data.holidays || []).forEach((h) => (holMap[h.date] = h));

    // Header row (Lun..Ven)
    const dayShort = ["Lun", "Mar", "Mer", "Gio", "Ven"];
    let headerHtml = `<div class="tt-header"><div></div>`;
    days5.forEach((iso, i) => {
      headerHtml += `<div class="tt-head-cell ${iso === todayIso ? "today" : ""}">${dayShort[i]}<span class="tt-head-date">${fmtDateIt(iso, { day: "2-digit", month: "short" })}</span></div>`;
    });
    headerHtml += `</div>`;

    // All-day row (Holidays & Visits)
    let alldayHtml = `<div class="tt-allday"><div style="font-size:0.62rem;color:var(--text-soft);padding:5px 4px;text-align:right">Giorno</div>`;
    days5.forEach((iso) => {
      const hol = holMap[iso];
      const vis = visitsOnDate(iso).filter((v) => !v.startTime);
      alldayHtml += `<div class="tt-allday-cell">`;
      if (hol) alldayHtml += `<span class="tt-banner holiday" title="${escHtml(hol.name)}">${escHtml(hol.name.split("(")[0].trim())}</span>`;
      vis.forEach((v) => {
        alldayHtml += `<span class="tt-banner visit" data-vid="${v.id}" title="${escHtml(v.title)}">${escHtml(v.title)}</span>`;
      });
      alldayHtml += `</div>`;
    });
    alldayHtml += `</div>`;

    // Body: Hours axis + 5 day columns
    let hoursCol = `<div class="tt-hours">`;
    for (let h = HOUR_START; h < HOUR_END; h++) {
      hoursCol += `<div class="tt-hour-lbl">${String(h).padStart(2, "0")}</div>`;
    }
    hoursCol += `</div>`;

    const sessAll = visibleSessions();
    const examsAll = visibleExams();
    const tightMap = {};
    (state.data.transfers || []).forEach((t) => { if (t.severity === "tight") tightMap[t.date] = t; });

    let colsHtml = "";
    days5.forEach((iso) => {
      const isHol = !!holMap[iso];
      const daySess = sessAll.filter((s) => s.date === iso);
      const dayExams = examsAll.filter((e) => e.date === iso);
      const timedVisits = visitsOnDate(iso).filter((v) => v.startTime);

      colsHtml += `<div class="tt-col ${isHol ? "holiday-col" : ""}">`;

      // Class blocks
      daySess.forEach((s) => {
        const c = cmap[s.courseCode];
        const top = ((toMin(s.start) - HOUR_START * 60) / 60) * PX_PER_HOUR;
        const height = Math.max(26, ((toMin(s.end) - toMin(s.start)) / 60) * PX_PER_HOUR - 2);
        const roomShort = findRoomInfo(s.room, s.campus).shortRoom;
        colsHtml += `
          <div class="tt-block ${!c.attending ? "nola" : ""}" data-sid="${s.id}"
               style="top:${top}px;height:${height}px;background:${c.colorSoft};color:${c.color};border-left-color:${c.color}">
            <div class="tt-block-time">${s.start}–${s.end} ${s.langCode === "EN" ? "· EN" : ""}</div>
            <div class="tt-block-title">${escHtml(shortCourse(s.courseCode))}</div>
            <div class="tt-block-room">${escHtml(roomShort)} · ${s.campus === "Tarongers" ? "Tar." : "Burj."}</div>
          </div>`;
      });

      // Tight transit marker between 14:30 and 15:00
      if (tightMap[iso]) {
        const t = tightMap[iso];
        const top = ((toMin(t.fromEnd) - HOUR_START * 60) / 60) * PX_PER_HOUR + 1;
        colsHtml += `<div class="tt-transit-chip" style="top:${top}px">L4 · ${t.gapMinutes}m</div>`;
      }

      // Exam blocks (2h display height)
      dayExams.forEach((e) => {
        const c = cmap[e.courseCode];
        const top = ((toMin(e.start) - HOUR_START * 60) / 60) * PX_PER_HOUR;
        const height = 2 * PX_PER_HOUR - 2;
        colsHtml += `
          <div class="tt-block exam-block" data-eid="${e.id}" style="top:${top}px;height:${height}px">
            <div class="tt-block-time">${e.start} · ${e.call}ª conv.</div>
            <div class="tt-block-title">ESAME ${escHtml(shortCourse(e.courseCode))}</div>
            <div class="tt-block-room">${escHtml(e.campus)}</div>
          </div>`;
      });

      // Timed shared visits
      timedVisits.forEach((v) => {
        const st = toMin(v.startTime);
        const en = v.endTime ? toMin(v.endTime) : st + 90;
        const top = Math.max(0, ((st - HOUR_START * 60) / 60) * PX_PER_HOUR);
        const height = Math.max(26, ((en - st) / 60) * PX_PER_HOUR - 2);
        colsHtml += `
          <div class="tt-block visit-block" data-vid="${v.id}" style="top:${top}px;height:${height}px">
            <div class="tt-block-time">${v.startTime}${v.endTime ? `–${v.endTime}` : ""}</div>
            <div class="tt-block-title">${escHtml(v.title)}</div>
          </div>`;
      });

      colsHtml += `</div>`;
    });

    const container = document.getElementById("weeklyTimetableGrid");
    container.innerHTML = `${headerHtml}${alldayHtml}<div class="tt-body">${hoursCol}${colsHtml}</div>`;

    container.querySelectorAll("[data-sid]").forEach((el) => {
      el.onclick = () => {
        const found = sessAll.find((x) => x.id === el.dataset.sid);
        if (found) openSessionDetail(found);
      };
    });
    container.querySelectorAll("[data-eid]").forEach((el) => {
      el.onclick = () => {
        const found = examsAll.find((x) => x.id === el.dataset.eid);
        if (found) openExamDetail(found);
      };
    });
    container.querySelectorAll("[data-vid]").forEach((el) => {
      el.onclick = () => {
        const found = allVisits().find((x) => x.id === el.dataset.vid);
        if (found) openVisitDetail(found);
      };
    });
  }

  function renderMonthlyCalendar() {
    const cmap = getCourseMap();
    const mWrap = document.getElementById("monthPills");
    mWrap.innerHTML = MONTHS_LIST.map(
      (m) => `<button class="pill ${state.selectedMonth === m.key ? "active" : ""}" data-m="${m.key}">${m.label}</button>`
    ).join("");
    mWrap.querySelectorAll(".pill").forEach((b) => {
      b.onclick = () => {
        state.selectedMonth = b.dataset.m;
        state.selectedDate = `${state.selectedMonth}-01`;
        renderMonthlyCalendar();
      };
    });

    const sessByD = {};
    visibleSessions().forEach((s) => (sessByD[s.date] = sessByD[s.date] || []).push(s));
    const exByD = {};
    visibleExams().forEach((e) => (exByD[e.date] = exByD[e.date] || []).push(e));
    const holByD = {};
    (state.data.holidays || []).forEach((h) => (holByD[h.date] = h));

    const [yr, mo] = state.selectedMonth.split("-").map(Number);
    const first = new Date(yr, mo - 1, 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMo = new Date(yr, mo, 0).getDate();
    const total = Math.ceil((offset + daysInMo) / 7) * 7;

    let html = "";
    for (let i = 0; i < total; i++) {
      const d = new Date(yr, mo - 1, 1 - offset + i);
      const iso = fmtIso(d);
      const out = d.getMonth() !== mo - 1;
      const dayS = sessByD[iso] || [];
      const dayE = exByD[iso] || [];
      const dayV = visitsOnDate(iso);
      const hol = holByD[iso];

      let dots = "";
      dayE.forEach(() => (dots += `<span class="cal-dot" style="background:var(--exam)"></span>`));
      dayV.forEach(() => (dots += `<span class="cal-dot" style="background:var(--visit)"></span>`));
      dayS.forEach((s) => (dots += `<span class="cal-dot" style="background:${cmap[s.courseCode].color}"></span>`));

      html += `
        <div class="cal-cell ${out ? "outside" : ""} ${hol ? "holiday" : ""} ${dayE.length ? "exam-day" : ""} ${iso === state.selectedDate ? "selected" : ""}" data-date="${iso}">
          <span class="cal-num">${d.getDate()}</span>
          <div class="cal-dots">${dots}</div>
        </div>`;
    }

    const grid = document.getElementById("calGrid");
    grid.innerHTML = html;
    grid.querySelectorAll(".cal-cell").forEach((c) => {
      c.onclick = () => {
        state.selectedDate = c.dataset.date;
        renderMonthlyCalendar();
      };
    });

    // Selected day agenda below
    const iso = state.selectedDate;
    const dayS = sessByD[iso] || [];
    const dayE = exByD[iso] || [];
    const dayV = visitsOnDate(iso);
    const hol = holByD[iso];
    let ag = `<div class="card-head"><h2>${escHtml(fmtDateIt(iso, { weekday: "long", day: "numeric", month: "long" }))}</h2><button class="btn btn-sm" id="monthAddEvBtn">+ Evento</button></div>`;

    if (hol) ag += `<div class="row-item"><strong style="color:var(--visit)">${escHtml(hol.name)}</strong></div>`;
    dayV.forEach((v) => {
      ag += `<div class="row-item"><span class="tag tag-visit">Visita / Evento</span> <strong>${escHtml(v.title)}</strong>${v.who ? ` · ${escHtml(v.who)}` : ""}</div>`;
    });
    dayE.forEach((e) => {
      const c = cmap[e.courseCode];
      ag += `<div class="row-item"><span class="tag tag-exam">ESAME ${e.call}ª</span> <strong>${escHtml(c.nameEn)}</strong> ore ${e.start} (${c.campus})</div>`;
    });
    dayS.forEach((s) => {
      const c = cmap[s.courseCode];
      ag += `<div class="row-item" style="display:flex;justify-content:space-between;gap:8px">
        <div><strong style="color:${c.color}">${escHtml(c.nameEn)}</strong><div style="font-size:0.8rem;color:var(--text-muted)">${escHtml(s.room)}</div></div>
        <div style="text-align:right;white-space:nowrap"><strong>${s.start}–${s.end}</strong><div><span class="tag ${s.langCode === "EN" ? "tag-en" : "tag-es"}">${s.langCode}</span></div></div>
      </div>`;
    });
    if (!hol && !dayV.length && !dayE.length && !dayS.length) {
      ag += `<div style="font-size:0.85rem;color:var(--text-muted)">Nessuna lezione o evento in questa data.</div>`;
    }
    document.getElementById("monthDayAgenda").innerHTML = ag;
    const addBtn = document.getElementById("monthAddEvBtn");
    if (addBtn) addBtn.onclick = () => openEventModal(null, iso);
  }

  /* -------------------- TAB 3: ESPLORA -------------------- */
  function renderEsplora() {
    document.querySelectorAll("[data-esplora]").forEach((b) =>
      b.classList.toggle("active", b.dataset.esplora === state.esploraSub)
    );
    const wrap = document.getElementById("esploraContent");
    if (state.esploraSub === "mappa") renderEsploraMappa(wrap);
    else if (state.esploraSub === "esami") renderEsploraEsami(wrap);
    else if (state.esploraSub === "docenti") renderEsploraDocenti(wrap);
    else if (state.esploraSub === "schede") renderEsploraSchede(wrap);
    else renderEsploraDsa(wrap);
  }

  function gmapsEmbedUrl(roomObj) {
    const q = roomObj.campus === "Tarongers"
      ? "Aulari Sud, Universitat de Valencia, València"
      : "ETSE, Universitat de Valencia, Burjassot";
    return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
  }

  function renderEsploraMappa(wrap) {
    const cmap = getCourseMap();
    const nxt = getNextLesson();
    let defaultRoom = (state.data.rooms || [])[0];
    let nextHeader = "Prossima aula in programma";

    if (nxt && nxt.kind === "class") {
      const s = nxt.item;
      const c = cmap[s.courseCode];
      defaultRoom = findRoomInfo(s.room, s.campus);
      nextHeader = `Prossima lezione: ${c.nameEn} (${fmtDateIt(s.date)} · ${s.start})`;
    }

    const tight = (state.data.transfers || []).filter((t) => t.severity === "tight");

    wrap.innerHTML = `
      <section class="card" style="border-left:4px solid var(--primary)">
        <div style="font-size:0.74rem;font-weight:700;text-transform:uppercase;color:var(--primary);margin-bottom:4px">Come arrivare alla prossima aula</div>
        <h2 style="margin:0 0 4px">${escHtml(defaultRoom.shortRoom)} — ${escHtml(defaultRoom.campus)}</h2>
        <div style="font-size:0.84rem;color:var(--text-muted)">${escHtml(nextHeader)}</div>
        <div style="font-size:0.84rem;margin-top:6px">
          <strong>Edificio:</strong> ${escHtml(defaultRoom.building)} (${escHtml(defaultRoom.floor)})<br>
          <strong>Indirizzo:</strong> ${escHtml(defaultRoom.address)}<br>
          <strong>Mezzi:</strong> ${escHtml(defaultRoom.transit)}
        </div>
        <iframe class="map-frame" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Mappa ${escHtml(defaultRoom.campus)}" src="${gmapsEmbedUrl(defaultRoom)}"></iframe>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <a class="btn btn-primary" href="${escHtml(defaultRoom.directionsUrl)}" target="_blank" rel="noopener">Naviga con Google Maps ↗</a>
          <a class="btn" href="${escHtml(defaultRoom.mapsUrl)}" target="_blank" rel="noopener">Vedi sede su Maps ↗</a>
        </div>
      </section>

      <section class="card">
        <h2 style="margin:0 0 8px">Tutte le tue aule UV</h2>
        ${(state.data.rooms || [])
          .map((r) => {
            const cNames = (r.courses || []).filter(isVisible).map(shortCourse).join(", ");
            if (!cNames) return "";
            return `
              <div class="row-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px">
                <div>
                  <div style="font-weight:700">${escHtml(r.shortRoom)} <span class="tag ${r.campus === "Tarongers" ? "tag-t" : "tag-b"}">${r.campus}</span></div>
                  <div style="font-size:0.8rem;color:var(--text-muted)">${escHtml(r.building)} · ${escHtml(r.floor)}</div>
                  <div style="font-size:0.78rem;color:var(--text-soft)">Materie: ${escHtml(cNames)}</div>
                </div>
                <a class="btn btn-sm" href="${escHtml(r.directionsUrl)}" target="_blank" rel="noopener">Maps ↗</a>
              </div>`;
          })
          .join("")}
      </section>

      <section class="card">
        <h2 style="margin:0 0 6px">Spostamento Tarongers ↔ Burjassot</h2>
        <p class="card-lead">Tram <strong>Linea 4</strong> (<em>Tarongers – Ernest Lluch</em> ↔ <em>Vicent Andrés Estellés / TVV</em>, ~30–35 min) oppure Bus <strong>EMT 63</strong>.</p>
        <div class="transit-connector tight" style="margin:0 0 8px;display:block">
          <strong>⚠️ ${tight.length} Giovedì con transito stretto (14:30 → 15:00):</strong>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">
            ${tight.map((t) => `<span class="tag tag-warn">${fmtDateIt(t.date, { day: "2-digit", month: "short" })}</span>`).join("")}
          </div>
        </div>
        <a class="btn btn-sm" href="https://www.google.com/maps/dir/Aulari+Sud+Universitat+de+Valencia/ETSE+Universitat+de+Valencia+Burjassot/" target="_blank" rel="noopener">Percorso Tarongers → ETSE su Maps ↗</a>
      </section>
    `;
  }

  function renderEsploraEsami(wrap) {
    const cmap = getCourseMap();
    const activeCourses = state.data.courses.filter((c) => c.attending || state.show36510);

    // 1. Exam dates per course
    const examCards = activeCourses
      .map((c) => {
        const exs = c.exams || [];
        return `
          <div class="row-item">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
              <div>
                <div style="font-weight:700;color:${c.color}">${escHtml(c.nameEn)}</div>
                <div style="font-size:0.8rem;color:var(--text-muted)">${escHtml(c.unipaMatch)}</div>
              </div>
              <span class="tag ${c.campus === "Tarongers" ? "tag-t" : "tag-b"}">${c.campus}</span>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:7px">
              ${exs.map((e) => `<span class="tag tag-exam">${e.call}ª conv.: ${fmtDateIt(e.date, { weekday: "short", day: "numeric", month: "short" })} · ${e.start}</span>`).join("")}
            </div>
            <div style="font-size:0.79rem;color:var(--text-muted);margin-top:5px">${escHtml(c.evaluation.summary)}</div>
          </div>`;
      })
      .join("");

    // 2. Continuous evaluation practice/lab calendar
    const ceSessions = visibleSessions().filter((s) => s.isContinuousEval);
    const ceByCourse = activeCourses
      .filter((c) => (c.continuousEvalSubgroups || []).length > 0)
      .map((c) => {
        const list = ceSessions.filter((s) => s.courseCode === c.code);
        return `
          <div class="row-item">
            <div style="font-weight:700;color:${c.color}">${escHtml(c.nameEn)} · ${list.length} sessioni pratiche</div>
            <div style="font-size:0.8rem;color:var(--text-muted);margin:3px 0 7px">${escHtml(c.continuousEvalNote)}</div>
            <div style="display:flex;flex-wrap:wrap;gap:5px">
              ${list
                .map((s) => `<span class="tag" style="background:${c.colorSoft};color:${c.color}">${fmtDateIt(s.date, { weekday: "short", day: "2-digit", month: "short" })} ${s.start} (${s.subgroup})</span>`)
                .join("")}
            </div>
          </div>`;
      })
      .join("");

    wrap.innerHTML = `
      <section class="card">
        <h2 style="margin:0 0 6px">Calendario Appelli d'Esame (per materia)</h2>
        <p class="card-lead">Date ufficiali 1ª e 2ª convocatòria sincronizzate live dalle schede UV.</p>
        ${examCards}
      </section>
      <section class="card">
        <h2 style="margin:0 0 6px">Valutazione Continua &amp; Pratiche Obbligatorie</h2>
        <p class="card-lead">Tutte le giornate di laboratorio/pratica dove accumuli il voto durante il semestre.</p>
        ${ceByCourse}
      </section>
    `;
  }

  function renderEsploraDocenti(wrap) {
    const courses = state.data.courses;
    let html = "";
    courses.forEach((c) => {
      const profs = c.professorContacts || [];
      profs.forEach((p) => {
        html += `
          <article class="prof-card" style="border-left-color:${c.color};${!c.attending ? "opacity:0.7;border-left-style:dashed" : ""}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
              <div>
                <div style="font-weight:700;font-size:1rem">${escHtml(p.name)}</div>
                <div style="font-size:0.84rem;font-weight:700;color:${c.color}">${escHtml(c.nameEn)} (${escHtml(c.nameIt)})</div>
              </div>
              <span class="tag">${escHtml((p.subgroups || []).join(", "))}</span>
            </div>
            <div class="prof-meta">
              ${p.email ? `<span>📧 <a href="mailto:${escHtml(p.email)}">${escHtml(p.email)}</a></span>` : ""}
              ${p.phone ? `<span>📞 <a href="tel:${escHtml(p.phone.replace(/\s+/g, ""))}">${escHtml(p.phone)}</a></span>` : ""}
              <span>🚪 <strong>Ufficio:</strong> ${escHtml(p.office)}</span>
              <span>🏛️ <strong>Dipartimento:</strong> ${escHtml(p.department)}</span>
              <span>🕒 <strong>Ricevimento (Tutorías):</strong> ${escHtml(p.tutoring)}</span>
              ${!c.attending ? `<span class="tag" style="width:fit-content;margin-top:4px">Materia solo per LA (non frequentata)</span>` : ""}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
              ${p.email ? `<a class="btn btn-sm btn-primary" href="mailto:${escHtml(p.email)}?subject=Erasmus%202026-27%20-%20${encodeURIComponent(c.nameEn)}">Scrivi Email</a>` : ""}
              <a class="btn btn-sm" href="${escHtml(c.uvUrl)}" target="_blank" rel="noopener">Scheda UV ↗</a>
              <a class="btn btn-sm" href="${escHtml(p.directoryUrl)}" target="_blank" rel="noopener">Directory UV ↗</a>
            </div>
          </article>`;
      });
    });
    wrap.innerHTML = html;
  }

  function renderEsploraSchede(wrap) {
    const evalCols = ["#0072b2", "#009e73", "#e69f00", "#cc79a7", "#64748b"];
    wrap.innerHTML = state.data.courses
      .map((c) => {
        const hasEn = (c.subgroupDetails || []).some((s) => s.langCode === "EN");
        const evalBar = (c.evaluation.items || [])
          .map((it, i) => `<div style="width:${parseFloat(it.weight) || 0}%;background:${evalCols[i % evalCols.length]}"></div>`)
          .join("");
        const unipaHtml = (c.unipaSchede || [])
          .map(
            (u) => `
            <div style="background:var(--surface-muted);border-radius:10px;padding:10px 12px;margin-top:8px">
              <div style="font-weight:700">${escHtml(u.code)} — ${escHtml(u.title)} (${u.cfu} CFU)</div>
              <div style="font-size:0.78rem;color:var(--text-muted)">${escHtml(u.prof)}</div>
              <div style="font-size:0.82rem;margin:5px 0 8px">${escHtml(u.summary)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                <a class="btn btn-sm" href="${escHtml(u.pageUrl)}" target="_blank" rel="noopener">Pagina UniPa ↗</a>
                <a class="btn btn-sm" href="${escHtml(u.pdfUrl)}" target="_blank" rel="noopener">Scheda Trasparenza PDF ↗</a>
              </div>
            </div>`
          )
          .join("");

        return `
          <details class="course-acc" style="border-left-color:${c.color};${!c.attending ? "border-left-style:dashed;opacity:0.85" : ""}">
            <summary>
              <div>
                <div style="font-weight:700;color:${c.color}">${escHtml(c.nameEn)} — ${escHtml(c.nameIt)}</div>
                <div style="font-size:0.8rem;color:var(--text-muted)">Codice UV ${c.code} · ${c.ects} ECTS · ${escHtml(c.campus)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px">
                  <span class="tag ${hasEn ? "tag-en" : "tag-es"}">${hasEn ? "Lab EN + Teoria ES" : "Spagnolo"}</span>
                  ${!c.attending ? `<span class="tag">Solo LA (non frequentata)</span>` : `<span class="tag">${escHtml(c.priority)}</span>`}
                </div>
              </div>
              <span style="color:var(--text-soft)">▾</span>
            </summary>
            <div class="course-body">
              <h4 style="margin:12px 0 4px;font-size:0.78rem;text-transform:uppercase;color:var(--text-soft)">Guía Docente UV 2026–27 (Cosa si fa)</h4>
              <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:6px">
                ${(c.software || []).map((sw) => `<span class="tag">${escHtml(sw)}</span>`).join("")}
              </div>
              <ul class="mini-list">${(c.syllabus || []).map((t) => `<li>${escHtml(t)}</li>`).join("")}</ul>

              <h4 style="margin:12px 0 4px;font-size:0.78rem;text-transform:uppercase;color:var(--text-soft)">Valutazione UV</h4>
              <div class="eval-bar">${evalBar}</div>
              <ul class="mini-list">${(c.evaluation.items || []).map((it) => `<li><strong>${it.weight} ${escHtml(it.label)}:</strong> ${escHtml(it.detail)}</li>`).join("")}</ul>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">
                <a class="btn btn-sm btn-primary" href="${escHtml(c.guidePdf)}" target="_blank" rel="noopener">Guía Docente UV PDF ↗</a>
                <a class="btn btn-sm" href="${escHtml(c.uvUrl)}" target="_blank" rel="noopener">Scheda LIVE UV ↗</a>
              </div>

              <h4 style="margin:14px 0 4px;font-size:0.78rem;text-transform:uppercase;color:var(--text-soft)">Scheda di Trasparenza UniPa corrispondente</h4>
              ${unipaHtml}
            </div>
          </details>`;
      })
      .join("");
  }

  function renderEsploraDsa(wrap) {
    const chkHtml = DYSLEXIA_CHECKLIST.map((it) => {
      const done = !!state.checklistState[it.id];
      return `
        <li class="${done ? "done" : ""}">
          <input type="checkbox" id="chk-${it.id}" data-chk="${it.id}" ${done ? "checked" : ""}>
          <label for="chk-${it.id}" style="cursor:pointer">
            <div class="chk-t" style="font-weight:700">${escHtml(it.title)}</div>
            <div style="font-size:0.78rem;color:var(--text-muted)">${escHtml(it.detail)}</div>
          </label>
        </li>`;
    }).join("");

    const rows = [
      { d: "25 Gen 2027", t: "Welcome Day Generale UV" },
      { d: "29 Gen 2027", t: "Welcome Session Facultat d'Economia" },
      { d: "1–12 Feb 2027", t: "Inizio lezioni + finestra cambi ORI" },
      { d: "15–20 Mar 2027", t: "Fallas — Festivo UV (no lezioni)" },
      { d: "26 Mar – 5 Apr", t: "Pasqua & San Vicente Ferrer (gio 25 Mar si fa lezione a Tarongers)" },
      { d: "1 Mag 2027", t: "Festa dei Lavoratori" },
      { d: "21 Mag 2027", t: "Ultimo giorno di lezioni · dal 24 Mag 1ª convocatòria" },
      { d: "24 Giu 2027", t: "San Juan · 25 Giu – 2 Lug 2ª convocatòria" },
    ];

    wrap.innerHTML = `
      <section class="card">
        <h2 style="margin:0 0 6px">Supporto Dislessia — UVdisability</h2>
        <p class="card-lead">
          Email: <a href="mailto:updestudiantes@uv.es">updestudiantes@uv.es</a> ·
          Portale: <a href="https://www.uv.es/uvdisability" target="_blank" rel="noopener">uv.es/uvdisability ↗</a>
        </p>
        <ul class="checklist" id="dsaChecklistEl">${chkHtml}</ul>
      </section>
      <section class="card">
        <h2 style="margin:0 0 6px">Festività &amp; Scadenze UV 2026–27</h2>
        ${rows.map((r) => `<div class="row-item" style="display:flex;justify-content:space-between;gap:10px"><strong>${r.d}</strong><span style="color:var(--text-muted);text-align:right">${r.t}</span></div>`).join("")}
      </section>`;

    wrap.querySelectorAll("input[data-chk]").forEach((inp) => {
      inp.onchange = () => {
        state.checklistState[inp.dataset.chk] = inp.checked;
        try { localStorage.setItem(STORAGE.checklist, JSON.stringify(state.checklistState)); } catch (_) {}
        renderEsploraDsa(wrap);
      };
    });
  }

  /* -------------------- TAB 4: VISITE & EVENTI CONDIVISI -------------------- */
  function renderVisite() {
    const fWrap = document.getElementById("visiteFilterBar");
    const cats = [
      { id: "all", label: "Tutti" },
      { id: "fidanzata", label: "Silvia" },
      { id: "amici", label: "Amici" },
      { id: "famiglia", label: "Famiglia" },
      { id: "viaggio", label: "Viaggi miei" },
      { id: "altro", label: "Altro" },
    ];
    fWrap.innerHTML = cats
      .map((c) => `<button class="pill ${state.visiteFilter === c.id ? "active" : ""}" data-vf="${c.id}">${c.label}</button>`)
      .join("");
    fWrap.querySelectorAll(".pill").forEach((b) => {
      b.onclick = () => {
        state.visiteFilter = b.dataset.vf;
        renderVisite();
      };
    });

    const list = allVisits().filter((v) => state.visiteFilter === "all" || v.category === state.visiteFilter);
    const wrap = document.getElementById("visiteListContainer");

    if (!list.length) {
      wrap.innerHTML = `
        <div class="card" style="text-align:center;padding:24px 16px">
          <div style="font-weight:700;margin-bottom:4px">Nessun evento in questa categoria</div>
          <div style="font-size:0.84rem;color:var(--text-muted);margin-bottom:12px">
            Tocca <strong>+ Aggiungi</strong> per fissare una visita o mandare una proposta a Fabio!
          </div>
          <button class="btn btn-primary" id="emptyAddVisitBtn" type="button">+ Aggiungi visita o evento</button>
        </div>`;
      document.getElementById("emptyAddVisitBtn").onclick = () => openEventModal();
      return;
    }

    wrap.innerHTML = list
      .map((v) => {
        const meta = CATEGORY_META[v.category] || CATEGORY_META.altro;
        const range = v.endDate && v.endDate !== v.startDate
          ? `${fmtDateIt(v.startDate, { weekday: "short", day: "numeric", month: "short" })} → ${fmtDateIt(v.endDate, { weekday: "short", day: "numeric", month: "short" })}`
          : fmtDateIt(v.startDate, { weekday: "short", day: "numeric", month: "short" });
        const timeStr = v.startTime ? ` · ${v.startTime}${v.endTime ? `–${v.endTime}` : ""}` : "";

        return `
          <article class="visit-card" style="border-left-color:${meta.color}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
              <div>
                <div style="font-weight:700;font-size:1rem">${escHtml(v.title)}</div>
                <div style="font-size:0.83rem;color:var(--text-muted)">${escHtml(range)}${escHtml(timeStr)}</div>
              </div>
              <span class="tag" style="background:${meta.soft};color:${meta.color}">${escHtml(meta.label)}</span>
            </div>
            <div style="font-size:0.82rem;color:var(--text-muted);margin-top:6px">
              ${v.who ? `👤 ${escHtml(v.who)} · ` : ""}
              ${v.location ? `📍 ${escHtml(v.location)} · ` : ""}
              <span class="tag">${v.source === "github" ? "Condiviso con tutti" : "Solo questo telefono"}</span>
            </div>
            ${v.notes ? `<div style="font-size:0.83rem;margin-top:6px">${escHtml(v.notes)}</div>` : ""}
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
              ${
                v.source === "github"
                  ? `<a class="btn btn-sm" href="${escHtml(v.issueUrl)}" target="_blank" rel="noopener">Modifica / Elimina su GitHub ↗</a>`
                  : `<button class="btn btn-sm" data-edit-local="${v.id}" type="button">Modifica</button>
                     <button class="btn btn-sm btn-primary" data-pub-local="${v.id}" type="button">Pubblica per tutti ↗</button>
                     <button class="btn btn-sm" data-del-local="${v.id}" type="button" style="color:#b91c1c">Elimina</button>`
              }
            </div>
          </article>`;
      })
      .join("");

    wrap.querySelectorAll("[data-edit-local]").forEach((b) => {
      b.onclick = () => {
        const ev = state.localEvents.find((x) => x.id === b.dataset.editLocal);
        if (ev) openEventModal(ev);
      };
    });
    wrap.querySelectorAll("[data-del-local]").forEach((b) => {
      b.onclick = () => {
        state.localEvents = state.localEvents.filter((x) => x.id !== b.dataset.delLocal);
        saveLocalEvents();
        renderAll();
        showToast("ok", "Evento rimosso da questo telefono.");
      };
    });
    wrap.querySelectorAll("[data-pub-local]").forEach((b) => {
      b.onclick = () => {
        const ev = state.localEvents.find((x) => x.id === b.dataset.pubLocal);
        if (ev) window.open(buildGithubIssueUrl(ev), "_blank", "noopener");
      };
    });
  }

  /* -------------------- Shared Event Modal & Publishing -------------------- */
  function saveLocalEvents() {
    try { localStorage.setItem(STORAGE.localEvents, JSON.stringify(state.localEvents)); } catch (_) {}
  }

  function readEventForm() {
    const title = document.getElementById("evTitle").value.trim();
    const startDate = document.getElementById("evStartDate").value;
    const endDate = document.getElementById("evEndDate").value || startDate;
    return {
      id: document.getElementById("evEditLocalId").value || `loc-${Date.now()}`,
      title,
      category: document.getElementById("evCategory").value,
      who: document.getElementById("evWho").value.trim(),
      startDate,
      endDate: endDate < startDate ? startDate : endDate,
      startTime: document.getElementById("evStartTime").value,
      endTime: document.getElementById("evEndTime").value,
      location: document.getElementById("evLocation").value.trim(),
      notes: document.getElementById("evNotes").value.trim(),
      source: "local",
    };
  }

  function buildGithubIssueUrl(ev) {
    const dateSpan = ev.endDate && ev.endDate !== ev.startDate ? `${ev.startDate} -> ${ev.endDate}` : ev.startDate;
    const issueTitle = `[EVENTO] ${ev.title} (${dateSpan})`;
    const bodyLines = [
      `title: ${ev.title}`,
      `category: ${ev.category}`,
      `who: ${ev.who || "Amico/Famiglia"}`,
      `start: ${ev.startDate}`,
      `end: ${ev.endDate || ev.startDate}`,
      ...(ev.startTime ? [`startTime: ${ev.startTime}`] : []),
      ...(ev.endTime ? [`endTime: ${ev.endTime}`] : []),
      ...(ev.location ? [`location: ${ev.location}`] : []),
      ...(ev.notes ? [`notes: ${ev.notes}`] : []),
      "",
      "---",
      "Per modificare l'evento cambia le righe sopra. Per eliminarlo dal calendario di tutti clicca 'Close issue'.",
    ].join("\n");
    return `https://github.com/${GITHUB_REPO}/issues/new?title=${encodeURIComponent(issueTitle)}&body=${encodeURIComponent(bodyLines)}`;
  }

  function encodeProposal(ev) {
    const json = JSON.stringify({
      title: ev.title, category: ev.category, who: ev.who,
      startDate: ev.startDate, endDate: ev.endDate,
      startTime: ev.startTime, endTime: ev.endTime,
      location: ev.location, notes: ev.notes,
    });
    return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeProposal(token) {
    try {
      const b64 = token.replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(decodeURIComponent(escape(atob(b64))));
    } catch (_) {
      return null;
    }
  }

  function openEventModal(ev, defaultDate) {
    document.getElementById("eventModalTitle").textContent = ev ? "Modifica / Approva evento" : "Aggiungi visita o evento";
    document.getElementById("evEditLocalId").value = ev && ev.source === "local" ? ev.id : "";
    document.getElementById("evTitle").value = ev ? ev.title || "" : "";
    document.getElementById("evCategory").value = ev ? ev.category || "amici" : "fidanzata";
    document.getElementById("evWho").value = ev ? ev.who || "" : "";
    const d0 = (ev && ev.startDate) || defaultDate || "2027-02-19";
    document.getElementById("evStartDate").value = d0;
    document.getElementById("evEndDate").value = (ev && ev.endDate) || d0;
    document.getElementById("evStartTime").value = (ev && ev.startTime) || "";
    document.getElementById("evEndTime").value = (ev && ev.endTime) || "";
    document.getElementById("evLocation").value = (ev && ev.location) || "";
    document.getElementById("evNotes").value = (ev && ev.notes) || "";

    const bd = document.getElementById("eventModalBackdrop");
    bd.classList.add("open");
    bd.setAttribute("aria-hidden", "false");
  }

  function closeEventModal() {
    const bd = document.getElementById("eventModalBackdrop");
    bd.classList.remove("open");
    bd.setAttribute("aria-hidden", "true");
  }

  /* -------------------- Detail Bottom Sheets -------------------- */
  function openDetailSheet(title, bodyHtml) {
    document.getElementById("detailModalTitle").textContent = title;
    document.getElementById("detailModalBody").innerHTML = bodyHtml;
    const bd = document.getElementById("detailModalBackdrop");
    bd.classList.add("open");
    bd.setAttribute("aria-hidden", "false");
  }

  function closeDetailSheet() {
    const bd = document.getElementById("detailModalBackdrop");
    bd.classList.remove("open");
    bd.setAttribute("aria-hidden", "true");
  }

  function openSessionDetail(s) {
    const c = getCourseMap()[s.courseCode];
    const r = findRoomInfo(s.room, s.campus);
    openDetailSheet(
      c.nameEn,
      `
      <div style="font-size:0.86rem;color:var(--text-muted);margin-bottom:10px">${escHtml(c.nameIt)} · ${escHtml(s.subgroupLabel)} (${escHtml(s.subgroup)})</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">
        <span class="tag ${s.campus === "Tarongers" ? "tag-t" : "tag-b"}">${s.campus}</span>
        <span class="tag ${s.langCode === "EN" ? "tag-en" : "tag-es"}">${s.langCode === "EN" ? "Inglese" : "Spagnolo"}</span>
        ${s.isContinuousEval ? `<span class="tag tag-warn">Valutazione Continua</span>` : ""}
      </div>
      <div style="font-size:0.88rem;display:flex;flex-direction:column;gap:5px;margin-bottom:12px">
        <div><strong>Quando:</strong> ${escHtml(fmtDateIt(s.date, { weekday: "long", day: "numeric", month: "long" }))} · ${s.start}–${s.end}</div>
        <div><strong>Aula:</strong> ${escHtml(s.room)}</div>
        <div><strong>Docente:</strong> ${escHtml((s.professors || []).join(", "))}</div>
        <div><strong>Cosa si fa:</strong> ${escHtml(c.shortDesc)}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn btn-primary" href="${escHtml(r.directionsUrl)}" target="_blank" rel="noopener">Naviga con Maps ↗</a>
        <button class="btn" id="detOpenMapBtn" type="button">Apri Mappa UV</button>
        <button class="btn" id="detOpenGuideBtn" type="button">Scheda Trasparenza</button>
      </div>`
    );
    document.getElementById("detOpenMapBtn").onclick = () => { closeDetailSheet(); jumpTo("esplora", "mappa"); };
    document.getElementById("detOpenGuideBtn").onclick = () => { closeDetailSheet(); jumpTo("esplora", "schede"); };
  }

  function openExamDetail(e) {
    const c = getCourseMap()[e.courseCode];
    openDetailSheet(
      `ESAME · ${c.nameEn}`,
      `
      <div style="font-size:0.88rem;display:flex;flex-direction:column;gap:6px;margin-bottom:12px">
        <div><span class="tag tag-exam">${escHtml(e.callLabel)}</span></div>
        <div><strong>Data e ora:</strong> ${escHtml(fmtDateIt(e.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))} ore ${e.start}</div>
        <div><strong>Sede:</strong> ${escHtml(c.campusFull)}</div>
        <div><strong>Valutazione:</strong> ${escHtml(c.evaluation.summary)}</div>
        <div><strong>UniPa:</strong> ${escHtml(c.unipaMatch)}</div>
      </div>
      <a class="btn btn-primary" href="${escHtml(c.mapsUrl)}" target="_blank" rel="noopener">Apri sede su Maps ↗</a>`
    );
  }

  function openVisitDetail(v) {
    const meta = CATEGORY_META[v.category] || CATEGORY_META.altro;
    openDetailSheet(
      v.title,
      `
      <div style="display:flex;flex-direction:column;gap:6px;font-size:0.88rem;margin-bottom:12px">
        <div><span class="tag" style="background:${meta.soft};color:${meta.color}">${escHtml(meta.label)}</span></div>
        <div><strong>Date:</strong> ${fmtDateIt(v.startDate)} ${v.endDate && v.endDate !== v.startDate ? `→ ${fmtDateIt(v.endDate)}` : ""} ${v.startTime ? `(${v.startTime})` : ""}</div>
        ${v.who ? `<div><strong>Chi:</strong> ${escHtml(v.who)}</div>` : ""}
        ${v.location ? `<div><strong>Luogo:</strong> ${escHtml(v.location)}</div>` : ""}
        ${v.notes ? `<div><strong>Note:</strong> ${escHtml(v.notes)}</div>` : ""}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${v.source === "github"
          ? `<a class="btn btn-primary" href="${escHtml(v.issueUrl)}" target="_blank" rel="noopener">Modifica / Elimina su GitHub ↗</a>`
          : `<button class="btn btn-primary" id="vDetEdit" type="button">Modifica</button>`}
      </div>`
    );
    const ed = document.getElementById("vDetEdit");
    if (ed) ed.onclick = () => { closeDetailSheet(); openEventModal(v); };
  }

  /* -------------------- .ICS Calendar Export -------------------- */
  function icsEsc(s) {
    return String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  }

  function exportIcs() {
    const cmap = getCourseMap();
    const sess = visibleSessions();
    const exs = visibleExams();
    const vis = allVisits();
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

    const lines = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fabio//Erasmus Valencia 2027//IT",
      "CALSCALE:GREGORIAN", "X-WR-CALNAME:València 2027 (UV)", "X-WR-TIMEZONE:Europe/Madrid",
    ];

    sess.forEach((s) => {
      const c = cmap[s.courseCode];
      const dt = s.date.replace(/-/g, "");
      lines.push(
        "BEGIN:VEVENT", `UID:${s.id}@valencia2027`, `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Europe/Madrid:${dt}T${s.start.replace(":", "")}00`,
        `DTEND;TZID=Europe/Madrid:${dt}T${s.end.replace(":", "")}00`,
        `SUMMARY:${icsEsc(`${c.nameEn} (${s.subgroupLabel} · ${s.langCode})`)}`,
        `LOCATION:${icsEsc(`${s.room} — ${c.address}`)}`,
        `DESCRIPTION:${icsEsc(`${c.nameIt} · ${(s.professors || []).join(", ")}`)}`,
        "END:VEVENT"
      );
    });

    exs.forEach((e) => {
      const c = cmap[e.courseCode];
      const dt = e.date.replace(/-/g, "");
      const [hh, mm] = e.start.split(":").map(Number);
      lines.push(
        "BEGIN:VEVENT", `UID:${e.id}@valencia2027`, `DTSTAMP:${stamp}`,
        `DTSTART;TZID=Europe/Madrid:${dt}T${String(hh).padStart(2, "0")}${String(mm).padStart(2, "0")}00`,
        `DTEND;TZID=Europe/Madrid:${dt}T${String(Math.min(hh + 2, 23)).padStart(2, "0")}${String(mm).padStart(2, "0")}00`,
        `SUMMARY:${icsEsc(`ESAME ${e.callLabel}: ${c.nameEn}`)}`,
        `LOCATION:${icsEsc(`${c.campusFull} — ${c.address}`)}`,
        "END:VEVENT"
      );
    });

    vis.forEach((v) => {
      const d1 = v.startDate.replace(/-/g, "");
      const d2 = addDays(v.endDate || v.startDate, 1).replace(/-/g, "");
      lines.push(
        "BEGIN:VEVENT", `UID:${v.id}@valencia2027`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${d1}`, `DTEND;VALUE=DATE:${d2}`,
        `SUMMARY:${icsEsc(`Visita: ${v.title}`)}`,
        `LOCATION:${icsEsc(v.location || "València")}`,
        `DESCRIPTION:${icsEsc(v.notes || "")}`,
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
    showToast("ok", `Esportato .ics (${sess.length} lezioni, ${exs.length} esami, ${vis.length} visite).`);
  }

  /* -------------------- Navigation & Boot -------------------- */
  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${tab}`));
    if (history && history.replaceState) history.replaceState(null, "", `#${tab}`);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function jumpTo(tab, sub) {
    if (tab === "esplora" && sub) state.esploraSub = sub;
    switchTab(tab);
    renderAll();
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
    updateGreetingAndStatus();
    renderHome();
    renderOrari();
    renderEsplora();
    renderVisite();
  }

  async function boot() {
    // Load prefs & local events
    try {
      state.show36510 = localStorage.getItem(STORAGE.show36510) === "1";
      state.dyslexiaMode = localStorage.getItem(STORAGE.dyslexia) === "1";
      state.checklistState = JSON.parse(localStorage.getItem(STORAGE.checklist) || "{}");
      state.localEvents = JSON.parse(localStorage.getItem(STORAGE.localEvents) || "[]");
    } catch (_) {}

    if (state.dyslexiaMode) document.body.classList.add("dyslexia-mode");

    if (window.UV_FALLBACK_DATA) {
      state.data = window.UV_FALLBACK_DATA;
      state.sharedEvents = state.data.sharedEvents || [];
      state.dataSource = "Snapshot locale";
    }

    try {
      const cached = JSON.parse(localStorage.getItem(STORAGE.liveCache) || "null");
      if (cached && cached.meta && (!state.data || cached.meta.generatedAt > state.data.meta.generatedAt)) {
        state.data = { ...state.data, ...cached, rooms: state.data.rooms || cached.rooms };
        state.dataSource = "LIVE da UV.es (cache)";
      }
    } catch (_) {}

    if (location.protocol.startsWith("http")) {
      try {
        const r = await fetch("./data/schedule.json", { cache: "no-cache" });
        if (r.ok) {
          const j = await r.json();
          if (j && j.meta && (!state.data || j.meta.generatedAt >= state.data.meta.generatedAt)) {
            state.data = j;
            state.sharedEvents = j.sharedEvents || [];
            state.dataSource = "GitHub Actions";
          }
        }
      } catch (_) {}
    }

    // Default week index based on current date if inside Erasmus
    const today = getValenciaNow().iso;
    const diffDays = Math.floor((parseIso(today) - parseIso(FIRST_MONDAY_ISO)) / 86400000);
    if (diffDays >= 0 && diffDays < TOTAL_WEEKS * 7) {
      state.weekIndex = Math.floor(diffDays / 7);
    } else {
      state.weekIndex = 0;
    }

    // Capture Android PWA install prompt
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
    });

    // Bind navigation
    document.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));
    document.querySelectorAll("[data-jump]").forEach((b) => {
      b.onclick = () => {
        const [t, s] = b.dataset.jump.split(":");
        jumpTo(t, s);
      };
    });
    document.querySelectorAll("[data-orari]").forEach((b) => {
      b.onclick = () => {
        state.orariMode = b.dataset.orari;
        renderOrari();
      };
    });
    document.querySelectorAll("[data-esplora]").forEach((b) => {
      b.onclick = () => {
        state.esploraSub = b.dataset.esplora;
        renderEsplora();
      };
    });
    document.querySelectorAll("#dayPreviewPills .mini-pill-btn").forEach((b) => {
      b.onclick = () => {
        state.dayPreviewMode = b.dataset.daymode;
        renderDayProgress();
      };
    });

    // Week slider & arrows
    document.getElementById("weekSlider").oninput = (e) => {
      state.weekIndex = Number(e.target.value);
      renderWeeklyTimetable();
    };
    document.getElementById("prevWeekBtn").onclick = () => {
      if (state.weekIndex > 0) { state.weekIndex--; renderWeeklyTimetable(); }
    };
    document.getElementById("nextWeekBtn").onclick = () => {
      if (state.weekIndex < TOTAL_WEEKS - 1) { state.weekIndex++; renderWeeklyTimetable(); }
    };
    document.getElementById("printTimetableBtn").onclick = () => window.print();

    // Settings controls
    const t36510 = document.getElementById("toggle36510");
    t36510.checked = state.show36510;
    t36510.onchange = () => {
      state.show36510 = t36510.checked;
      try { localStorage.setItem(STORAGE.show36510, state.show36510 ? "1" : "0"); } catch (_) {}
      renderAll();
    };
    const tDys = document.getElementById("toggleDyslexia");
    tDys.checked = state.dyslexiaMode;
    tDys.onchange = () => {
      state.dyslexiaMode = tDys.checked;
      document.body.classList.toggle("dyslexia-mode", state.dyslexiaMode);
      try { localStorage.setItem(STORAGE.dyslexia, state.dyslexiaMode ? "1" : "0"); } catch (_) {}
    };

    document.getElementById("liveSyncBtn").onclick = () => syncAllLive(false);
    document.getElementById("sheetSyncBtn").onclick = () => { closeSettings(); syncAllLive(false); };
    document.getElementById("exportIcsBtn").onclick = exportIcs;
    document.getElementById("openSettingsBtn").onclick = openSettings;
    document.getElementById("closeSettingsBtn").onclick = closeSettings;
    document.getElementById("settingsBackdrop").onclick = (e) => { if (e.target.id === "settingsBackdrop") closeSettings(); };

    // Detail modal close
    document.getElementById("closeDetailModalBtn").onclick = closeDetailSheet;
    document.getElementById("detailModalBackdrop").onclick = (e) => { if (e.target.id === "detailModalBackdrop") closeDetailSheet(); };

    // Shared Event Modal triggers & actions
    ["quickAddEventBtn", "orariAddEventBtn", "visiteAddBtn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = () => openEventModal();
    });
    document.getElementById("closeEventModalBtn").onclick = closeEventModal;
    document.getElementById("eventModalBackdrop").onclick = (e) => { if (e.target.id === "eventModalBackdrop") closeEventModal(); };

    document.getElementById("publishGithubBtn").onclick = () => {
      const ev = readEventForm();
      if (!ev.title || !ev.startDate) { showToast("warn", "Inserisci almeno titolo e data!"); return; }
      window.open(buildGithubIssueUrl(ev), "_blank", "noopener");
      closeEventModal();
      showToast("ok", "Modulo GitHub aperto! Clicca 'Create' e poi premi ↻ qui per vederlo subito nell'orario di tutti.");
    };

    document.getElementById("shareWhatsappBtn").onclick = () => {
      const ev = readEventForm();
      if (!ev.title || !ev.startDate) { showToast("warn", "Inserisci almeno titolo e data!"); return; }
      const link = `${PUBLIC_APP_URL}#propose=${encodeProposal(ev)}`;
      const msg = `Ciao Fabio! Ti propongo questo evento per l'orario Erasmus: "${ev.title}" (${ev.startDate}${ev.endDate !== ev.startDate ? ` → ${ev.endDate}` : ""}). Aprimi per pubblicarlo per tutti: ${link}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      closeEventModal();
      showToast("ok", "Link proposta pronto su WhatsApp!");
    };

    document.getElementById("eventForm").onsubmit = (e) => {
      e.preventDefault();
      const ev = readEventForm();
      if (!ev.title || !ev.startDate) return;
      const idx = state.localEvents.findIndex((x) => x.id === ev.id);
      if (idx >= 0) state.localEvents[idx] = ev;
      else state.localEvents.push(ev);
      saveLocalEvents();
      closeEventModal();
      renderAll();
      showToast("ok", `"${escHtml(ev.title)}" salvato subito su questo telefono!`);
    };

    // Install PWA button
    document.getElementById("installAppBtn").onclick = async () => {
      if (state.deferredInstallPrompt) {
        state.deferredInstallPrompt.prompt();
        await state.deferredInstallPrompt.userChoice;
        state.deferredInstallPrompt = null;
      } else {
        openDetailSheet(
          "Installa l'app sul telefono",
          `<div style="font-size:0.88rem;display:flex;flex-direction:column;gap:10px">
            <div><strong>Android (Chrome):</strong> tocca i tre puntini <code>⋮</code> in alto a destra → <strong>Aggiungi a schermata Home</strong> → <strong>Installa</strong>.</div>
            <div><strong>iPhone (Safari):</strong> tocca l'icona Condividi (quadrato con freccia ↑ in basso) → scorri e tocca <strong>Aggiungi alla schermata Home</strong>.</div>
          </div>`
        );
      }
    };

    renderAll();

    // Handle hash deep links (#orari, #esplora:docenti, #propose=<b64>)
    const rawHash = (location.hash || "").slice(1);
    if (rawHash.startsWith("propose=")) {
      const prop = decodeProposal(rawHash.slice(8));
      if (prop) {
        switchTab("visite");
        openEventModal(prop);
        showToast("ok", `Proposta ricevuta${prop.who ? ` da ${escHtml(prop.who)}` : ""}! Controlla e clicca "Pubblica per TUTTI".`);
      }
    } else if (rawHash.includes(":")) {
      const [t, sub] = rawHash.split(":");
      if (["home", "orari", "esplora", "visite"].includes(t)) jumpTo(t, sub);
    } else if (["home", "orari", "esplora", "visite"].includes(rawHash)) {
      switchTab(rawHash);
    }

    // Live background sync when online over HTTP/HTTPS
    if (location.protocol.startsWith("http") && navigator.onLine) {
      syncAllLive(true);
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
