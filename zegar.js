// Zegar startowy BnO: one clock, configurable face, start interval, signals and start list.
(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const MIN = 60_000;
  const STORE = "bno-zegar-ustawienia";
  const LIST_STORE = "bno-zegar-lista";

  /* ---------------- settings ---------------- */

  const defaults = {
    face: "minuty", // "minuty" = time since zero, "godzina" = wall clock
    zero: "",       // "HH:MM"
    interval: 1,    // minutes between starts
    sound: true,
    volume: 100,    // 0–200 %; above 100 the signal is boosted through a limiter
    preBeeps: 5,    // short beeps in the last N seconds (0 = none)
    showList: true,
    correction: 0,  // seconds added to the device clock
    theme: "ciemny",
  };
  let settings = { ...defaults, ...load(STORE, {}) };
  let list = load(LIST_STORE, null); // { name, rows: [{ minute?, time?, name, category, club }] }

  // URL can preselect the face and the list (links from the old four clocks)
  const params = new URLSearchParams(location.search);
  settings.face = "minuty"; // the wall-clock face was dropped; old ?tarcza= links still work
  if (params.get("lista") === "1") settings.showList = true;
  if (params.get("lista") === "0") settings.showList = false;

  function load(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  function save() {
    localStorage.setItem(STORE, JSON.stringify(settings));
  }
  // runners ticked off as started (shared with a paired phone, see sync.js)
  const DONE_STORE = "bno-zegar-odhaczeni";
  let done = new Set(load(DONE_STORE, []));
  const listeners = new Set();
  const notify = () => listeners.forEach((fn) => fn());
  const rowId = (r) => `${r.m}|${r.name}`;
  function setDone(id, on) {
    if (on) done.add(id);
    else done.delete(id);
    localStorage.setItem(DONE_STORE, JSON.stringify([...done]));
    document.querySelectorAll(".list li[data-id]").forEach((li) => li.classList.toggle("done", done.has(li.dataset.id)));
    notify();
  }

  function saveList() {
    if (list) localStorage.setItem(LIST_STORE, JSON.stringify(list));
    else localStorage.removeItem(LIST_STORE);
  }

  /* ---------------- time helpers ---------------- */

  const now = () => Date.now() + settings.correction * 1000;
  const pad = (n) => String(n).padStart(2, "0");
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const hhmmss = (d) => `${hhmm(d)}:${pad(d.getSeconds())}`;
  const mmss = (ms) => {
    const s = Math.floor(ms / 1000);
    return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  };

  /** Zero time as a timestamp: today, or tomorrow if it is more than 12 h behind (night before an event). */
  function zeroTimestamp() {
    if (!/^\d{2}:\d{2}$/.test(settings.zero)) return null;
    const [h, m] = settings.zero.split(":").map(Number);
    const d = new Date(now());
    d.setHours(h, m, 0, 0);
    if (now() - d.getTime() > 12 * 60 * MIN) d.setDate(d.getDate() + 1);
    return d.getTime();
  }

  /** Minutes since zero for a "HH:MM" start time. */
  function minuteOfTime(time, zero) {
    const [h, m] = time.split(":").map(Number);
    const z = new Date(zero);
    let diff = h * 60 + m - (z.getHours() * 60 + z.getMinutes());
    if (diff < -12 * 60) diff += 24 * 60;
    return diff;
  }

  /* ---------------- start list (CSV) ---------------- */

  const COLS = {
    minute: ["minuta startowa", "minuta", "start minute"],
    time: ["godzina startu", "godzina", "start time"],
    name: ["imię i nazwisko", "imie i nazwisko", "zawodnik", "nazwisko", "name"],
    category: ["kategoria", "category", "kat"],
    club: ["klub", "club"],
  };

  function splitLine(line, sep) {
    const out = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = !quoted;
      } else if (ch === sep && !quoted) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  function parseCsv(text, fileName) {
    const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).filter((l) => l.trim());
    if (lines.length < 2) throw new Error("Plik nie zawiera zawodników.");
    const sep = [";", "\t", ","].find((c) => lines[0].includes(c)) ?? ";";
    const head = splitLine(lines[0], sep).map((h) => h.toLocaleLowerCase("pl"));
    const idx = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
    if (idx.name < 0) throw new Error("Brak kolumny „Imię i nazwisko”.");
    if (idx.minute < 0 && idx.time < 0) throw new Error("Brak kolumny „Minuta startowa” ani „Godzina startu”.");

    const rows = [];
    for (const [n, line] of lines.slice(1).entries()) {
      const v = splitLine(line, sep);
      const name = v[idx.name];
      if (!name) continue;
      const row = { name, category: idx.category >= 0 ? v[idx.category] ?? "" : "", club: idx.club >= 0 ? v[idx.club] ?? "" : "" };
      const minute = idx.minute >= 0 ? v[idx.minute] : "";
      const time = idx.time >= 0 ? v[idx.time] : "";
      if (minute !== "" && /^-?\d+$/.test(minute)) row.minute = Number(minute);
      else if (/^\d{1,2}:\d{2}/.test(time)) row.time = time.slice(0, 5).padStart(5, "0");
      else throw new Error(`Wiersz ${n + 2}: brak minuty startowej lub godziny startu.`);
      rows.push(row);
    }
    if (!rows.length) throw new Error("Plik nie zawiera zawodników.");
    return { name: fileName, rows };
  }

  const DEMO = `Minuta startowa;Imię i nazwisko;Kategoria;Klub
0;Hanna Wilgocka;K14;AZS UMCS Lublin
0;Igor Łanowski;M16;UKS Azymut
0;Natalia Skrzyńska;OPEN;
1;Julia Jarzębska;K21;AZS UMCS Lublin
1;Antoni Wrzosowicz;M14;KS Orientpark
2;Maja Borowa;K16;AZS UMCS Lublin
2;Kacper Leśny;M21;niezrzeszony
3;Zofia Kompasińska;K12;UKS Kompas
3;Tymon Mapowski;M45;AZS UMCS Lublin
4;Lena Polanicka;K21;LKS Roztocze
5;Oskar Gajewski;M16;UKS Azymut
5;Iga Jeżynowa;K14;AZS UMCS Lublin`;

  /** Start-list rows with their minute after zero (rows given by time are converted). */
  function rowsWithMinute(zero) {
    if (!list) return [];
    return list.rows.map((r) => ({ ...r, m: r.minute ?? (zero !== null && r.time ? minuteOfTime(r.time, zero) : NaN) }));
  }

  /* ---------------- sound ---------------- */

  let audio = null;
  let gain = null;
  function ensureAudio() {
    if (!audio) {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      gain = audio.createGain();
      // limiter: lets the volume go above 100 % without harsh digital clipping
      const limiter = audio.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.05;
      gain.connect(limiter).connect(audio.destination);
    }
    if (audio.state === "suspended") audio.resume();
  }
  function beep(at, long, short) {
    if (!settings.sound || !audio) return;
    const osc = audio.createOscillator();
    const env = audio.createGain();
    const vol = (settings.volume / 100) * 0.7; // 200 % → 1.4, squeezed by the limiter into a louder, fuller tone
    const dur = long ? 0.9 : short || 0.16;
    osc.type = "square";
    osc.frequency.value = long ? 3100 : 2700; // high piezo-like pitch, like the SportIdent start clocks
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(vol, at + 0.01);
    env.gain.setValueAtTime(vol, at + dur - 0.04);
    env.gain.linearRampToValueAtTime(0, at + dur);
    osc.connect(env).connect(gain);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }
  let lastBeep = 0; // timestamp (whole second) of the last scheduled beep

  function scheduleBeeps(t, zero, intervalMs) {
    if (!audio || audio.state !== "running" || !settings.sound) return;
    const next = Math.floor((t + 250) / 1000) * 1000; // the whole second coming within 250 ms
    if (next <= lastBeep || next < t - 60) return;
    const offset = next - zero;
    if (offset < -intervalMs) return;
    const pos = ((offset % intervalMs) + intervalMs) % intervalMs;
    const isStart = pos === 0;
    const isPre = settings.preBeeps > 0 && pos >= intervalMs - settings.preBeeps * 1000;
    // like the SportIdent clocks: a quick "pik-pik-pik" 10 seconds before the start
    const isTen = intervalMs > 10000 && pos === intervalMs - 10000;
    if (!isStart && !isPre && !isTen) return;
    lastBeep = next;
    const at = audio.currentTime + Math.max(0, next - t) / 1000;
    if (isTen) [0, 0.13, 0.26].forEach((d) => beep(at + d, false, 0.08));
    else beep(at, isStart);
  }

  /* ---------------- wake lock & fullscreen ---------------- */

  let wake = null;
  async function keepAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock && document.visibilityState === "visible") {
        wake = await navigator.wakeLock.request("screen");
        wake.addEventListener("release", () => (wake = null));
      } else if (!on && wake) {
        await wake.release();
        wake = null;
      }
    } catch {
      /* not supported or denied */
    }
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  /* ---------------- rendering ---------------- */

  const el = {
    body: document.body,
    clock: $("#clock"),
    clockLabel: $("#clock-label"),
    slot: $("#slot"),
    countdown: $("#countdown"),
    countdownLabel: $("#countdown-label"),
    bar: $("#bar"),
    flash: $("#flash"),
    next: $("#list-next"),
    nextTitle: $("#list-next-title"),
    now: $("#list-now"),
    nowTitle: $("#list-now-title"),
    nextMin: $("#list-next-min"),
    upcoming: $("#list-upcoming"),
    listPanel: $("#list-panel"),
    deviceTime: $("#device-time"),
    status: $("#status"),
  };

  let running = false;
  let lastSlot = null;
  let flashUntil = 0;
  let lastListKey = "";

  function setText(node, text) {
    if (node && node.textContent !== text) {
      node.textContent = text;
      // digits fill the column: tell CSS how many characters there are ("02:36" = 5, "101:27" = 6)
      if (node.id === "clock" && node.dataset.len !== String(text.length)) {
        node.dataset.len = String(text.length);
        fitClock();
      }
    }
  }

  // make the digits as large as the face allows: full width, and tall enough to reach the progress bar
  function fitClock() {
    const clock = document.getElementById("clock");
    const face = clock && clock.parentElement;
    if (!face || !face.clientWidth) return;
    const bar = document.getElementById("bar");
    const ref = 100;
    clock.style.transform = "none";
    clock.style.fontSize = ref + "px";
    const range = document.createRange();
    range.selectNodeContents(clock);
    const w = range.getBoundingClientRect().width || 1;
    // before zero leave a narrow left margin for the slim minus mark
    const availW = face.clientWidth * (clock.classList.contains("neg") ? 0.88 : 0.98);
    const availH = face.clientHeight - (bar ? bar.offsetHeight + 24 : 0);
    const size = Math.max(40, Math.min((ref * availW) / w, availH / 0.92));
    clock.style.fontSize = Math.floor(size) + "px";
    // stretch the digits upward to fill the whole height, bottom of the digits right above the bar
    const cs = getComputedStyle(clock);
    const ink = measureInk(clock.textContent, cs, size);
    const mark = document.createElement("span");
    mark.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
    clock.append(mark);
    // fallback check: the text's own box bottom minus the font descent is also the baseline
    let baseY = mark.getBoundingClientRect().top;
    const rng = document.createRange();
    rng.selectNodeContents(clock.firstChild || clock);
    const textBox = rng.getBoundingClientRect();
    if (baseY < textBox.top || baseY > textBox.bottom) {
      const ctx = (fitClock.ctx ||= document.createElement("canvas").getContext("2d"));
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      baseY = textBox.bottom - (ctx.measureText("0").fontBoundingBoxDescent || 0);
    }
    mark.remove();
    const top = clock.getBoundingClientRect().top;
    const faceTop = face.getBoundingClientRect().top;
    const barTop = bar ? bar.getBoundingClientRect().top : face.getBoundingClientRect().bottom;
    // ink from (baseline - above) to (baseline + below); stretch it to [faceTop + 6, barTop - 10]
    const want = barTop - 10 - (faceTop + 6);
    const k = Math.min(2.6, Math.max(1, want / (ink.above + ink.below)));
    const targetBase = barTop - 10 - ink.below * k;
    // slim minus: vertically in the middle of the digits (measured, so it works with any font)
    clock.style.setProperty("--minus-y", `${(baseY - top - ink.above / 2).toFixed(1)}px`);
    clock.style.transformOrigin = `50% ${(baseY - top).toFixed(1)}px`;
    clock.style.transform = `translateY(${(targetBase - baseY).toFixed(1)}px) scaleY(${k.toFixed(3)})`;
  }
  // every name always visible in full: pick the largest font size at which the box holds all people
  function fitBox(box, maxPx, maxCols = 1) {
    const ul = box.querySelector("ul");
    if (!ul || !box.clientHeight) return;
    const people = ul.querySelectorAll("li:not(.empty)").length || 1;
    const fits = () =>
      box.scrollHeight <= box.clientHeight + 1 &&
      box.scrollWidth <= box.clientWidth + 1 &&
      [...ul.querySelectorAll(".who")].every((n) => n.scrollWidth <= n.clientWidth + 1);
    const search = () => {
      let lo = 6, hi = maxPx;
      while (hi - lo > 0.5) {
        const mid = (lo + hi) / 2;
        ul.style.fontSize = mid + "px";
        if (fits()) lo = mid; else hi = mid;
      }
      return lo;
    };
    // try 1..maxCols columns and keep the layout that gives the biggest letters
    let best = { size: 0, cols: 1 };
    for (let cols = 1; cols <= Math.min(maxCols, people); cols++) {
      ul.style.gridTemplateColumns = `repeat(${cols}, minmax(0, max-content))`;
      const size = search();
      if (size > best.size + 0.5) best = { size, cols };
    }
    ul.style.gridTemplateColumns = `repeat(${best.cols}, minmax(0, max-content))`;
    ul.style.fontSize = Math.floor(best.size * 2) / 2 + "px";
  }
  function fitLists() {
    if (!document.body.classList.contains("has-list")) return;
    const next = document.querySelector(".group.next");
    if (next) fitBox(next, 64);
    document.querySelectorAll(".group.small").forEach((b) => fitBox(b, 64, 3));
  }
  let fitTimer = 0;
  function fitAll() {
    fitClock();
    clearTimeout(fitTimer);
    fitTimer = setTimeout(fitLists, 60);
  }
  // real ink box of the digits, measured in pixels (font metrics differ between systems)
  function measureInk(text, cs, size) {
    const key = `${text.replace(/\d/g, "0")}|${cs.fontFamily}|${cs.fontWeight}|${document.fonts?.status}`;
    const cache = (measureInk.cache ||= new Map());
    let r = cache.get(key);
    if (!r) {
      const ref = 200;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const font = `${cs.fontWeight} ${ref}px ${cs.fontFamily}`;
      ctx.font = font;
      canvas.width = Math.ceil(ctx.measureText(text).width) + 40;
      canvas.height = ref * 2;
      ctx.font = font;
      ctx.fillStyle = "#000";
      ctx.textBaseline = "alphabetic";
      const base = Math.round(ref * 1.4);
      ctx.fillText("0123456789:" + text, 0, base);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let first = -1, last = -1;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          if (data[(y * canvas.width + x) * 4 + 3] > 40) {
            if (first < 0) first = y;
            last = y;
            break;
          }
        }
      }
      r = first < 0 ? { above: 0.73, below: 0 } : { above: (base - first) / ref, below: Math.max(0, last + 1 - base) / ref };
      cache.set(key, r);
    }
    return { above: r.above * size, below: r.below * size };
  }
  if ("ResizeObserver" in window) {
    const face = document.querySelector(".face");
    if (face) new ResizeObserver(fitAll).observe(face);
  }
  addEventListener("resize", fitAll);
  // fonts arrive after the first layout: refit once they are ready, and whenever any size changed
  if (document.fonts) {
    document.fonts.ready.then(fitAll);
    document.fonts.addEventListener?.("loadingdone", fitAll);
  }
  let lastSig = "";
  setInterval(() => {
    const face = document.querySelector(".face");
    const next = document.querySelector(".group.next");
    const sig = [innerWidth, innerHeight, face?.clientWidth, face?.clientHeight, next?.clientWidth, next?.clientHeight,
      document.body.className, document.fonts?.status].join("|");
    if (sig !== lastSig) {
      lastSig = sig;
      fitAll();
    }
  }, 700);
  document.addEventListener("fullscreenchange", () => setTimeout(fitAll, 50));

  function renderPeople(container, rows) {
    container.replaceChildren(
      ...(rows.length
        ? rows.map((r) => {
            const li = document.createElement("li");
            li.dataset.id = rowId(r);
            li.classList.toggle("done", done.has(li.dataset.id));
            const name = document.createElement("span");
            name.className = "who";
            name.textContent = r.name;
            const meta = document.createElement("span");
            meta.className = "cat";
            meta.textContent = r.category || "";
            li.append(name, meta);
            if (r.club) {
              const club = document.createElement("span");
              club.className = "club";
              club.textContent = r.club;
              li.append(club);
            }
            return li;
          })
        : [Object.assign(document.createElement("li"), { className: "empty", textContent: "nikt" })]),
    );
  }

  function tick() {
    const t = now();
    const zero = zeroTimestamp();
    const intervalMs = settings.interval * MIN;
    const d = new Date(t);
    setText(el.deviceTime, hhmmss(d));

    if (!running || zero === null) {
      el.body.dataset.phase = "idle";
      setText(el.clock, settings.face === "godzina" ? hhmmss(d) : "--:--");
      setText(el.clockLabel, settings.face === "godzina" ? "Godzina" : "Czas od minuty zerowej");
      setText(el.slot, "–");
      setText(el.countdown, "–");
      setText(el.countdownLabel, "Do startu");
      el.bar.style.setProperty("--p", "0");
      requestAnimationFrame(tick);
      return;
    }

    const offset = t - zero;
    const before = offset < 0;
    const pos = before ? 0 : offset % intervalMs;
    const remaining = before ? -offset : intervalMs - pos;
    const slot = before ? null : Math.floor(offset / intervalMs) * settings.interval; // minute number of the current slot
    const nextMinute = before ? 0 : slot + settings.interval;

    // clock face
    if (settings.face === "godzina") {
      setText(el.clock, hhmmss(d));
      setText(el.clockLabel, "Godzina");
    } else {
      setText(el.clock, before ? mmss(-offset + 999) : mmss(offset));
      if (el.clock.classList.contains("neg") !== before) {
        el.clock.classList.toggle("neg", before); // minus drawn as a slim mark, not a character
        fitClock();
      }
      setText(el.clockLabel, before ? "Do minuty zerowej" : "Czas od minuty zerowej");
    }

    // start flash on every boundary
    if (!before && slot !== lastSlot) {
      if (lastSlot !== null || pos < 1500) flashUntil = t + 1500;
      lastSlot = slot;
    }
    const flashing = t < flashUntil;
    const lastSeconds = remaining <= Math.max(settings.preBeeps, 5) * 1000;
    el.body.dataset.phase = flashing ? "start" : before ? "before" : lastSeconds ? "soon" : "running";

    setText(el.slot, before ? "–" : pad(slot));
    const secs = Math.ceil(remaining / 1000);
    setText(el.countdown, lastSeconds ? String(secs) : mmss(remaining + 999));
    setText(el.countdownLabel, `Do startu minuty ${pad(nextMinute)}`);
    el.bar.style.setProperty("--p", before ? "0" : String(pos / intervalMs));

    // start list
    if (settings.showList && list) {
      const rows = rowsWithMinute(zero);
      // everyone whose minute falls in this start slot (matters when starts are every 2+ minutes)
      const at = (m) => rows.filter((r) => r.m >= m && r.m < m + settings.interval);
      const later = nextMinute + settings.interval;
      const key = `${nextMinute}|${list.rows.length}|${settings.interval}`;
      if (key !== lastListKey) {
        lastListKey = key;
        setText(el.nextMin, pad(nextMinute));
        setText(el.nextTitle, `${before ? "Pierwszy start" : "Następny start"} · ${hhmm(new Date(zero + nextMinute * MIN))}`);
        renderPeople(el.next, at(nextMinute));
        // the three slots after that, smaller
        el.upcoming.replaceChildren(
          ...[1, 2, 3].map((k) => {
            const m = nextMinute + k * settings.interval;
            const box = document.createElement("div");
            box.className = "group small";
            const h = document.createElement("h2");
            const num = Object.assign(document.createElement("span"), { className: "min", textContent: pad(m) });
            const time = Object.assign(document.createElement("span"), { className: "at", textContent: hhmm(new Date(zero + m * MIN)) });
            h.append(num, time);
            const ul = document.createElement("ul");
            renderPeople(ul, at(m));
            box.append(h, ul);
            return box;
          }),
        );
        fitLists();
      }
    }

    scheduleBeeps(t, zero, intervalMs);
    requestAnimationFrame(tick);
  }

  /* ---------------- controls ---------------- */

  const form = $("#settings-form");
  const dialog = $("#settings");

  function applyUi() {
    el.body.dataset.face = settings.face;
    el.body.dataset.theme = settings.theme;
    el.body.classList.toggle("has-list", settings.showList && !!list);
    el.body.classList.toggle("is-running", running);
    $("#btn-sound").setAttribute("aria-pressed", String(settings.sound));
    $("#btn-sound").textContent = settings.sound ? "Dźwięk: wł." : "Dźwięk: wył.";
    $("#run").textContent = running ? "Zatrzymaj zegar" : "Uruchom zegar";
    $("#list-info").textContent = list ? `${list.name} · ${list.rows.length} zawodników` : "Nie wczytano listy.";
    $("#list-clear").hidden = !list;
    lastListKey = "";
    renderSearch();
    notify();
  }

  // tap a name on the clock to tick it off (same as on the phone)
  document.addEventListener("click", (e) => {
    const li = e.target.closest?.(".list li[data-id]");
    if (li) setDone(li.dataset.id, !done.has(li.dataset.id));
  });

  // small API for sync.js (pairing with a phone)
  window.bnoZegar = {
    snapshot() {
      const zero = zeroTimestamp();
      return {
        name: list?.name ?? "",
        rows: rowsWithMinute(zero).map((r) => ({ id: rowId(r), name: r.name, category: r.category, club: r.club, m: r.m, siCard: r.siCard ?? "", yearOfBirth: r.yearOfBirth ?? null, late: !!r.late })),
        zero,
        interval: settings.interval,
        now: now(),
        done: [...done],
      };
    },
    setDone,
    // late entry added from the phone. Returns null when added, otherwise the reason (shown on the phone).
    addRow(row) {
      const str = (v, n) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, n);
      const firstName = str(row?.firstName, 60);
      const lastName = str(row?.lastName, 80);
      const category = str(row?.category, 12).toUpperCase();
      const club = str(row?.club, 80);
      const siCard = str(row?.siCard, 8);
      const pzosLicense = str(row?.pzosLicense, 40);
      const yearOfBirth = Number(row?.yearOfBirth);
      const minute = Number(row?.minute);
      if (!firstName) return "Podaj imię.";
      if (!lastName) return "Podaj nazwisko.";
      if (!Number.isInteger(yearOfBirth) || yearOfBirth < 1920 || yearOfBirth > new Date().getFullYear()) return "Podaj poprawny rok urodzenia.";
      if (!category) return "Podaj kategorię.";
      if (!/^\d{4,8}$/.test(siCard)) return "Numer chipa SI to 4–8 cyfr.";
      if (!Number.isInteger(minute) || minute < -60 || minute > 999) return "Podaj poprawną minutę startową.";
      const rows = rowsWithMinute(zeroTimestamp());
      const sameCat = rows.find((r) => r.m === minute && String(r.category).toUpperCase() === category);
      if (sameCat) return `W minucie ${pad(minute)} startuje już ${sameCat.name} w kategorii ${category}. Wybierz inną minutę.`;
      const sameChip = rows.find((r) => r.siCard && r.siCard === siCard);
      if (sameChip) return `Chip ${siCard} ma już ${sameChip.name} (minuta ${pad(sameChip.m)}).`;
      if (!list) list = { name: "Lista z telefonu", rows: [] };
      list.rows.push({ name: `${firstName} ${lastName}`, firstName, lastName, yearOfBirth, category, club, siCard, pzosLicense, minute, late: true });
      settings.showList = true;
      save();
      saveList();
      fillForm();
      applyUi();
      return null;
    },
    onChange: (fn) => listeners.add(fn),
  };

  function paintVolume() {
    const v = Number(form.volume.value);
    form.volume.style.setProperty("--fill", `${v / 2}%`);
    $("#volume-out").textContent = `${v}%`;
  }

  function fillForm() {
    form.zero.value = settings.zero;
    form.interval.value = String(settings.interval);
    form.preBeeps.value = String(settings.preBeeps);
    form.volume.value = String(settings.volume);
    form.sound.checked = settings.sound;
    form.showList.checked = settings.showList;
    form.correction.value = String(settings.correction);
    form.theme.value = settings.theme;
    paintVolume();
  }

  form.addEventListener("input", () => {
    settings = {
      ...settings,
      zero: form.zero.value,
      interval: Math.min(10, Math.max(1, Number(form.interval.value) || 1)),
      preBeeps: Number(form.preBeeps.value),
      volume: Math.min(200, Math.max(0, Number(form.volume.value))),
      sound: form.sound.checked,
      showList: form.showList.checked,
      correction: Math.max(-300, Math.min(300, Number(form.correction.value) || 0)),
      theme: form.theme.value,
    };
    save();
    applyUi();
    paintVolume();
  });

  function shiftZero(minutes) {
    const base = zeroTimestamp() ?? Math.ceil(now() / MIN) * MIN;
    settings.zero = hhmm(new Date(base + minutes * MIN));
    form.zero.value = settings.zero;
    save();
    applyUi();
  }
  $("#zero-minus").addEventListener("click", () => shiftZero(-1));
  $("#zero-plus").addEventListener("click", () => shiftZero(1));
  $("#zero-soon").addEventListener("click", () => {
    settings.zero = hhmm(new Date(Math.ceil(now() / MIN) * MIN + 2 * MIN));
    form.zero.value = settings.zero;
    save();
    applyUi();
  });

  function start() {
    if (!zeroTimestamp()) {
      $("#form-error").textContent = "Ustaw minutę zerową.";
      form.zero.focus();
      return;
    }
    $("#form-error").textContent = "";
    ensureAudio();
    running = true;
    lastSlot = null;
    lastBeep = 0;
    keepAwake(true);
    dialog.close();
    applyUi();
  }
  function stop() {
    running = false;
    keepAwake(false);
    applyUi();
  }

  $("#run").addEventListener("click", () => {
    if (!running) return start();
    stop();
    // finished: point at the summary download
    if (list) {
      const box = $("#summary");
      box.classList.add("flash");
      box.scrollIntoView({ block: "center", behavior: "smooth" });
      setTimeout(() => box.classList.remove("flash"), 2500);
    }
  });

  /* ---------------- summary after the start ---------------- */

  function summaryRows() {
    const zero = zeroTimestamp();
    return rowsWithMinute(zero)
      .map((r) => ({ ...r, started: done.has(rowId(r)) }))
      .sort((a, b) => (a.m - b.m) || a.name.localeCompare(b.name, "pl"));
  }
  function renderSummary() {
    const rows = summaryRows();
    $("#summary").hidden = !rows.length;
    if (!rows.length) return;
    const started = rows.filter((r) => r.started).length;
    const late = rows.filter((r) => r.late).length;
    $("#summary-counts").textContent =
      `Wystartowało: ${started} · Nie wystartowało: ${rows.length - started} · Dopisanych w trakcie: ${late} · Razem: ${rows.length}`;
  }
  listeners.add(renderSummary);

  $("#summary-csv").addEventListener("click", () => {
    const zero = zeroTimestamp();
    const cell = (v) => {
      const t = String(v ?? "");
      return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const split = (r) => {
      if (r.firstName || r.lastName) return [r.firstName ?? "", r.lastName ?? ""];
      const i = r.name.lastIndexOf(" ");
      return i > 0 ? [r.name.slice(0, i), r.name.slice(i + 1)] : [r.name, ""];
    };
    const head = ["Status", "Dopisany w trakcie", "Minuta startowa", "Godzina startu", "Imię i nazwisko", "Imię", "Nazwisko", "Rok urodzenia", "Kategoria", "Klub", "Numer SI", "Licencja PZOS"];
    const lines = summaryRows().map((r) => {
      const [first, last] = split(r);
      return [
        r.started ? "Wystartował" : "Nie wystartował",
        r.late ? "tak" : "nie",
        Number.isFinite(r.m) ? r.m : "",
        zero !== null && Number.isFinite(r.m) ? hhmm(new Date(zero + r.m * MIN)) : r.time ?? "",
        r.name, first, last, r.yearOfBirth ?? "", r.category ?? "", r.club ?? "", r.siCard ?? "", r.pzosLicense ?? "",
      ].map(cell).join(";");
    });
    const d = new Date(now());
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    const blob = new Blob(["\uFEFF" + [head.join(";"), ...lines].join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `podsumowanie-startu_${stamp}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#btn-settings").addEventListener("click", () => {
    fillForm();
    dialog.showModal();
  });
  $("#settings-close").addEventListener("click", () => dialog.close());
  $("#btn-fullscreen").addEventListener("click", toggleFullscreen);
  $("#btn-sound").addEventListener("click", () => {
    settings.sound = !settings.sound;
    if (settings.sound) ensureAudio();
    save();
    fillForm();
    applyUi();
  });
  $("#test-sound").addEventListener("click", () => {
    ensureAudio();
    const t0 = audio.currentTime + 0.05;
    [0, 0.13, 0.26].forEach((d) => beep(t0 + d, false, 0.08));
    [0, 1, 2].forEach((i) => beep(t0 + 1.5 + i, false));
    beep(t0 + 4.5, true);
  });

  document.addEventListener("visibilitychange", () => running && keepAwake(document.visibilityState === "visible"));
  document.addEventListener("fullscreenchange", () =>
    $("#btn-fullscreen").setAttribute("aria-pressed", String(!!document.fullscreenElement)),
  );

  // hide the toolbar while running when the mouse is still
  let idleTimer = 0;
  const wakeUi = () => {
    el.body.classList.remove("ui-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => running && !dialog.open && el.body.classList.add("ui-idle"), 3000);
  };
  ["mousemove", "pointerdown", "keydown", "touchstart"].forEach((e) => document.addEventListener(e, wakeUi, { passive: true }));

  /* ---------------- start list controls ---------------- */

  function setListError(msg) {
    $("#list-error").textContent = msg;
  }
  async function readFile(file) {
    try {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder("utf-8", { fatal: true }).decode(buf).toString();
      list = parseCsv(text, file.name);
    } catch (err) {
      if (err instanceof TypeError) {
        // not UTF-8: Excel often saves CSV in Windows-1250
        try {
          list = parseCsv(new TextDecoder("windows-1250").decode(await file.arrayBuffer()), file.name);
        } catch (e2) {
          return setListError(e2.message);
        }
      } else return setListError(err.message);
    }
    setListError("");
    settings.showList = true;
    save();
    saveList();
    fillForm();
    applyUi();
  }

  $("#list-file").addEventListener("change", (e) => e.target.files[0] && readFile(e.target.files[0]));
  // sample list: 185 runners, up to 6 per minute, never two from the same category in one minute
  $("#list-demo").addEventListener("click", async () => {
    let text = DEMO;
    try {
      const res = await fetch("przyklady/lista-startowa-przyklad.csv");
      if (res.ok) text = await res.text();
    } catch {
      /* offline without cache: fall back to the short built-in list */
    }
    list = parseCsv(text, "Przykładowa lista");
    settings.showList = true;
    setListError("");
    save();
    saveList();
    fillForm();
    applyUi();
  });
  $("#list-clear").addEventListener("click", () => {
    list = null;
    done = new Set();
    localStorage.removeItem(DONE_STORE);
    saveList();
    applyUi();
  });
  $("#list-template").addEventListener("click", () => {
    const blob = new Blob(["\uFEFFMinuta startowa;Imię i nazwisko;Kategoria;Klub\n0;Anna Kowalska;K21;AZS UMCS Lublin\n1;Jan Nowak;M21;\n"], {
      type: "text/csv;charset=utf-8",
    });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "lista-startowa-wzor.csv" });
    a.click();
    URL.revokeObjectURL(a.href);
  });

  const drop = $("#drop");
  ["dragenter", "dragover"].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add("over");
    }),
  );
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) readFile(f);
  });

  // search a runner: shows their start minute and time
  const search = $("#search");
  function renderSearch() {
    const out = $("#search-results");
    const q = search.value.trim().toLocaleLowerCase("pl");
    if (!list || q.length < 2) return out.replaceChildren();
    const zero = zeroTimestamp();
    const hits = rowsWithMinute(zero)
      .filter((r) => `${r.name} ${r.category} ${r.club}`.toLocaleLowerCase("pl").includes(q))
      .slice(0, 8);
    out.replaceChildren(
      ...(hits.length
        ? hits.map((r) => {
            const li = document.createElement("li");
            const when = Number.isNaN(r.m) ? r.time ?? "?" : `minuta ${pad(r.m)}${zero !== null ? ` · ${hhmm(new Date(zero + r.m * MIN))}` : ""}`;
            li.textContent = `${r.name} (${r.category || "—"}): ${when}`;
            return li;
          })
        : [Object.assign(document.createElement("li"), { textContent: "Brak zawodnika o takim nazwisku." })]),
    );
  }
  search.addEventListener("input", renderSearch);

  /* ---------------- boot ---------------- */

  if (!settings.zero) settings.zero = hhmm(new Date(Math.ceil(now() / MIN) * MIN + 5 * MIN));
  fillForm();
  applyUi();
  dialog.showModal();
  requestAnimationFrame(tick);
})();
