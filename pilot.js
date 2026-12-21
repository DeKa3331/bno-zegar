// Phone side ("Pilot"): answers the tablet's QR offer, then mirrors the start list and lets you tick runners off.
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const STATE_STORE = "bno-pilot-stan";
  const MIN = 60_000;
  const pad = (n) => String(n).padStart(2, "0");
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

  let state = load();
  let offset = 0; // tablet clock minus phone clock
  let channel = null;
  let scrolled = false;

  function load() {
    try {
      return JSON.parse(localStorage.getItem(STATE_STORE));
    } catch {
      return null;
    }
  }
  const save = () => state && localStorage.setItem(STATE_STORE, JSON.stringify(state));

  function show(view) {
    for (const v of ["pair", "help", "list"]) $(`#view-${v}`).hidden = v !== view;
  }
  function setConn(text, kind) {
    $("#conn").textContent = text;
    $("#conn").dataset.kind = kind;
  }

  /* ---------------- pairing ---------------- */

  async function pair(code) {
    if (!window.bnoRtc.supported()) {
      $("#help-error").textContent = "Ta przeglądarka nie obsługuje połączenia. Otwórz kod w Chrome albo Safari.";
      show("help");
      return;
    }
    show("pair");
    setConn("Łączenie…", "wait");
    const pc = window.bnoRtc.newPeer();
    pc.ondatachannel = (e) => attach(e.channel);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected" || pc.connectionState === "closed") {
        setConn("Rozłączono", "off");
      }
    };
    try {
      await pc.setRemoteDescription(await window.bnoRtc.unpack(code));
      await pc.setLocalDescription(await pc.createAnswer());
      await window.bnoRtc.gathered(pc);
      const answer = await window.bnoRtc.pack(pc.localDescription);
      $("#answer-qr").innerHTML = window.bnoRtc.qrSvg(`BNOA:${answer}`, 8);
      $("#answer-qr").dataset.code = `BNOA:${answer}`;
    } catch (err) {
      $("#help-error").textContent = `Kod z tabletu jest nieczytelny albo nieaktualny (${err.message}). Na tablecie stuknij „Nowy kod” i zeskanuj jeszcze raz.`;
      show("help");
      setConn("Niepołączony", "off");
    }
    // the code is single-use: drop it from the address so a reload does not reuse it
    history.replaceState(null, "", location.pathname);
  }

  function attach(ch) {
    channel = ch;
    ch.onopen = () => {
      setConn("Połączono", "ok");
      ch.send(JSON.stringify({ t: "hello" }));
    };
    ch.onclose = () => setConn("Rozłączono", "off");
    ch.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === "addResult") return onAddResult(msg);
      if (msg.t !== "state") return;
      offset = msg.now - Date.now();
      state = { ...msg, savedOffset: offset };
      save();
      render();
      show("list");
    };
  }

  /* ---------------- list ---------------- */

  function toggle(id) {
    if (!state) return;
    const done = new Set(state.done);
    const on = !done.has(id);
    if (on) done.add(id);
    else done.delete(id);
    state.done = [...done];
    save();
    render();
    if (channel?.readyState === "open") channel.send(JSON.stringify({ t: "done", id, on }));
    else setConn("Rozłączono: zmiana tylko na telefonie", "off");
  }

  function currentMinute() {
    if (!state?.zero) return null;
    return Math.floor((Date.now() + offset - state.zero) / MIN);
  }

  function render() {
    if (!state) return;
    const q = $("#find").value.trim().toLocaleLowerCase("pl");
    const done = new Set(state.done);
    const byMin = new Map();
    for (const r of state.rows) {
      if (q && !`${r.name} ${r.category} ${r.club}`.toLocaleLowerCase("pl").includes(q)) continue;
      const slot = Number.isFinite(r.m) ? r.m - (((r.m % state.interval) + state.interval) % state.interval) : NaN;
      if (!byMin.has(slot)) byMin.set(slot, []);
      byMin.get(slot).push(r);
    }
    const cur = currentMinute();
    const groups = [...byMin.entries()].sort((a, b) => a[0] - b[0]);
    $("#groups").replaceChildren(
      ...groups.map(([m, rows]) => {
        const sec = document.createElement("section");
        sec.className = "group";
        sec.dataset.m = m;
        if (cur !== null && m < cur) sec.classList.add("past");
        if (cur !== null && m >= cur && m < cur + state.interval) sec.classList.add("current");
        const h = document.createElement("h2");
        const at = state.zero && Number.isFinite(m) ? ` · ${hhmm(new Date(state.zero + m * MIN))}` : "";
        h.textContent = Number.isFinite(m) ? `Minuta ${pad(m)}${at}` : "Bez minuty";
        if (Number.isFinite(m)) {
          const plus = document.createElement("button");
          plus.type = "button";
          plus.className = "plus";
          plus.textContent = "+";
          plus.setAttribute("aria-label", `Dodaj zawodnika w minucie ${pad(m)}`);
          plus.addEventListener("click", () => openAdd(m));
          h.append(plus);
        }
        const ul = document.createElement("ul");
        for (const r of rows) {
          const li = document.createElement("li");
          li.className = done.has(r.id) ? "done" : "";
          const btn = document.createElement("button");
          btn.type = "button";
          btn.innerHTML = '<span class="tick" aria-hidden="true"></span><span class="who"></span><span class="cat"></span><span class="club"></span>';
          btn.querySelector(".who").textContent = r.name;
          btn.querySelector(".cat").textContent = r.category || "";
          btn.querySelector(".club").textContent = [r.club, r.siCard && `SI ${r.siCard}`, r.yearOfBirth, r.late && "dopisany"].filter(Boolean).join(" · ");
          btn.setAttribute("aria-pressed", String(done.has(r.id)));
          btn.addEventListener("click", () => toggle(r.id));
          li.append(btn);
          ul.append(li);
        }
        sec.append(h, ul);
        return sec;
      }),
    );
    if (!scrolled) {
      scrolled = true;
      jumpToNow();
    }
  }

  function jumpToNow() {
    const target = $("#groups .group.current") || [...document.querySelectorAll("#groups .group")].find((g) => !g.classList.contains("past"));
    target?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function tickClock() {
    const cur = currentMinute();
    if (state?.zero && cur !== null) {
      const ms = Date.now() + offset - state.zero;
      const next = cur < 0 ? 0 : cur + 1;
      $("#now-label").textContent = cur < 0 ? "Pierwszy start za" : "Trwa minuta";
      $("#now-min").textContent = cur < 0 ? "" : pad(cur);
      const left = Math.max(0, (cur < 0 ? -ms : next * MIN - ms) / 1000);
      $("#now-clock").textContent = `${cur < 0 ? "−" : ""}${pad(Math.floor(Math.abs(ms) / 60000) % 1000)}:${pad(Math.floor(Math.abs(ms) / 1000) % 60)}`;
      $("#now").dataset.soon = String(left <= 10);
      // refresh past/current marks once per minute
      if (tickClock.last !== cur) {
        tickClock.last = cur;
        render();
      }
    }
    requestAnimationFrame(() => setTimeout(tickClock, 250));
  }

  /* ---------------- add a late entry ---------------- */

  const addDlg = $("#add-dlg");
  const addForm = $("#add-form");
  function openAdd(minute) {
    addForm.reset();
    $("#add-err").textContent = "";
    const cur = currentMinute();
    addForm.minute.value = minute ?? Math.max(0, (cur ?? -1) + 1);
    // suggestions from the list itself
    const uniq = (k) => [...new Set((state?.rows ?? []).map((r) => r[k]).filter(Boolean))].sort((x, y) => x.localeCompare(y, "pl"));
    $("#cats").replaceChildren(...uniq("category").map((v) => Object.assign(document.createElement("option"), { value: v })));
    $("#clubs").replaceChildren(...uniq("club").map((v) => Object.assign(document.createElement("option"), { value: v })));
    check();
    addDlg.showModal();
    addForm.firstName.focus();
  }

  /** Same rules as the clock checks: one runner per category in a minute, unique SI chip. */
  function problem() {
    const f = addForm;
    const year = Number(f.yearOfBirth.value);
    const minute = Number(f.minute.value);
    const cat = f.category.value.trim().toUpperCase();
    const chip = f.siCard.value.trim();
    if (!f.firstName.value.trim()) return "Podaj imię.";
    if (!f.lastName.value.trim()) return "Podaj nazwisko.";
    if (!Number.isInteger(year) || year < 1920 || year > new Date().getFullYear()) return "Podaj poprawny rok urodzenia.";
    if (!/^\d{4,8}$/.test(chip)) return "Numer chipa SI to 4–8 cyfr.";
    if (!cat) return "Podaj kategorię.";
    if (!Number.isInteger(minute)) return "Podaj minutę startową.";
    const rows = state?.rows ?? [];
    const sameCat = rows.find((r) => r.m === minute && String(r.category).toUpperCase() === cat);
    if (sameCat) return `W minucie ${pad(minute)} startuje już ${sameCat.name} (${cat}). Wybierz inną minutę.`;
    const sameChip = rows.find((r) => r.siCard && r.siCard === chip);
    if (sameChip) return `Chip ${chip} ma już ${sameChip.name}.`;
    return "";
  }

  /** Live hint: start time and which categories are already taken in that minute. */
  function check() {
    const m = Number(addForm.minute.value);
    const taken = (state?.rows ?? []).filter((r) => r.m === m).map((r) => r.category).filter(Boolean);
    const at = state?.zero && Number.isInteger(m) ? `Start o ${hhmm(new Date(state.zero + m * MIN))}. ` : "";
    $("#add-at").textContent = `${at}${taken.length ? `Zajęte w tej minucie: ${taken.join(", ")}.` : "W tej minucie nikt jeszcze nie startuje."}`;
    const cat = addForm.category.value.trim().toUpperCase();
    const clash = cat && taken.map((c) => c.toUpperCase()).includes(cat);
    addForm.category.setCustomValidity(clash ? "Ta kategoria jest już zajęta w tej minucie." : "");
    $("#add-err").textContent = clash ? `Kategoria ${cat} jest już zajęta w minucie ${pad(m)}.` : "";
  }
  addForm.addEventListener("input", check);
  $("#add-cancel").addEventListener("click", () => addDlg.close());

  let pendingRef = 0;
  addForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const err = problem();
    if (err) {
      $("#add-err").textContent = err;
      return;
    }
    if (channel?.readyState !== "open") {
      $("#add-err").textContent = "Brak połączenia z zegarem. Połącz się ponownie i spróbuj jeszcze raz.";
      return;
    }
    const f = addForm;
    const row = {
      firstName: f.firstName.value.trim(),
      lastName: f.lastName.value.trim(),
      yearOfBirth: Number(f.yearOfBirth.value),
      siCard: f.siCard.value.trim(),
      category: f.category.value.trim().toUpperCase(),
      minute: Number(f.minute.value),
      club: f.club.value.trim(),
      pzosLicense: f.pzosLicense.value.trim(),
    };
    pendingRef += 1;
    channel.send(JSON.stringify({ t: "add", ref: pendingRef, row }));
    f.querySelector('[type="submit"]').disabled = true;
    $("#add-err").textContent = "";
  });
  // the clock confirms (or refuses) the entry
  function onAddResult(msg) {
    addForm.querySelector('[type="submit"]').disabled = false;
    if (msg.error) $("#add-err").textContent = msg.error;
    else addDlg.close();
  }
  $("#add").addEventListener("click", () => openAdd());

  $("#find").addEventListener("input", render);
  $("#jump").addEventListener("click", () => {
    $("#find").value = "";
    render();
    jumpToNow();
  });

  /* ---------------- boot ---------------- */

  const code = new URLSearchParams(location.hash.slice(1)).get("o");
  if (code) pair(code);
  else if (state) {
    offset = state.savedOffset || 0;
    setConn("Niepołączony (ostatnia lista)", "off");
    render();
    show("list");
  } else show("help");
  tickClock();
})();
