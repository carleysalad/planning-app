(function () {
  "use strict";

  const STORAGE_KEY = "intent-planner-v2";
  const LEGACY_KEY = "intent-planner-v1"; // first version; its days are carried over
  const MODE_KEY = "intent-view"; // "intent-mode" was written on every load, so it is ignored
  const THEME_KEY = "intent-theme";
  const FOCUS_MINUTES = 25;
  const BREAK_MINUTES = 5;
  const MAX_PRIORITIES = 3;
  const WATER_GOAL = 8;
  const WATER_MAX = 12;
  const MODES = ["all", "plan", "focus", "reflect"];
  const RATING_LABEL = { yes: "Lived it", partly: "Partly", no: "Not really" };

  // Simple lists on the Daily page. Each stores an array of { id, text, done } on the day.
  // checkable: false means a plain list with no tick boxes (gratitude, highlights).
  const CHECKLISTS = [
    { field: "routines", form: "routines-form", input: "routines-input", list: "routines-list", empty: "No routines yet.", checkable: true },
    { field: "chores", form: "chores-form", input: "chores-input", list: "chores-list", empty: "Nothing on the list.", checkable: true },
    { field: "gratitude", form: "gratitude-form", input: "gratitude-input", list: "gratitude-list", empty: "What are you grateful for today?", checkable: false },
    { field: "highlights", form: "highlights-form", input: "highlights-input", list: "highlights-list", empty: "No highlights yet.", checkable: false },
  ];

  const $ = (id) => document.getElementById(id);
  const on = (id, evt, fn) => $(id).addEventListener(evt, fn);

  // ---------- DOM helper: h(tag, props, ...children). Text is always set as text. ----------

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
    kids.flat().forEach((c) => {
      if (c === undefined || c === null || c === false) return;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    });
    return el;
  }

  // ---------- dates ----------

  const pad = (n) => String(n).padStart(2, "0");
  const dk = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const mk = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const startOfWeek = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7)); // Monday
  const sameDay = (a, b) => dk(a) === dk(b);
  const weekDays = (start) => Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const fmt = (d, opts) => d.toLocaleDateString(undefined, opts);

  // ---------- state ----------

  const emptyState = () => ({ days: {}, weeks: {}, months: {}, years: {} });

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return Object.assign(emptyState(), JSON.parse(raw));
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) return Object.assign(emptyState(), { days: JSON.parse(legacy).days || {} });
    } catch (e) {
      console.warn("Could not read saved data", e);
    }
    return emptyState();
  }

  let state = load();
  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

  // "get or create" for things being edited
  function entry(bucket, k, init) {
    if (!state[bucket][k]) state[bucket][k] = init();
    return state[bucket][k];
  }

  const DAY_DEFAULTS = () => ({
    intention: "",
    priorities: [],        // [{ text, done, subtasks: [{ id, text, done }] }]
    appointments: [],      // [{ id, time, text }]
    routines: [],          // checklist
    chores: [],            // checklist
    gratitude: [],         // plain list
    highlights: [],        // plain list
    brainDump: "",
    fuel: { water: 0, moved: false, meals: "" },
    sessions: 0,
    focusMinutes: 0,
    reflection: null,
  });

  // Creates a day if needed and fills in fields that older saves don't have.
  function dayOf(k) {
    const d = entry("days", k, DAY_DEFAULTS);
    for (const [key, val] of Object.entries(DAY_DEFAULTS())) {
      if (d[key] === undefined) d[key] = val;
    }
    // v1 "parking lot" notes become the brain dump, once
    if (d.parking && d.parking.length && !d.migrated) {
      d.brainDump = [d.brainDump, ...d.parking.map((p) => "• " + p.text)].filter(Boolean).join("\n");
      d.migrated = true;
    }
    return d;
  }

  const weekOf = (k) => entry("weeks", k, () => ({ theme: "", review: "" }));
  const monthOf = (k) => entry("months", k, () => ({ goals: [], review: "" }));
  const yearOf = (k) => entry("years", k, () => ({ goals: [] }));

  // read-only lookups that don't create anything
  const peekDay = (k) => state.days[k] || null;
  const peekGoals = (y) => (state.years[y] && state.years[y].goals) || [];

  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------- view state ----------

  const now = new Date();
  let page = "daily";
  let viewDate = startOfDay(now);
  let viewWeek = startOfWeek(now);
  let viewMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  let viewYear = now.getFullYear();

  // ---------- menu + navigation ----------

  const app = document.querySelector(".app");

  function setMenu(open) {
    app.classList.toggle("menu-open", open);
    $("menu-btn").setAttribute("aria-expanded", String(open));
  }

  function go(p) {
    page = p;
    document.querySelectorAll(".page").forEach((s) => (s.hidden = s.id !== "page-" + p));
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.page === p));
    setMenu(false);
    renderPage();
  }

  function renderPage() {
    ({ daily: renderDaily, weekly: renderWeekly, monthly: renderMonthly, yearly: renderYearly })[page]();
  }

  on("menu-btn", "click", () => setMenu(!app.classList.contains("menu-open")));
  on("overlay", "click", () => setMenu(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
  document.querySelectorAll(".nav-item").forEach((b) => b.addEventListener("click", () => go(b.dataset.page)));

  // ---------- theme (light / dark) ----------

  function applyTheme(t) {
    const theme = t === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll(".theme-btn").forEach((b) => {
      b.textContent = theme === "dark" ? "☀ Light mode" : "🌙 Dark mode";
      b.setAttribute("aria-pressed", String(theme === "dark"));
    });
  }

  document.querySelectorAll(".theme-btn").forEach((b) =>
    b.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(next);
      // Saved only on click, so the system setting is followed until then
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* storage unavailable */ }
    })
  );

  // ---------- modes (all / plan / focus / reflect) ----------

  function setMode(m) {
    if (!MODES.includes(m)) m = "all";
    document.documentElement.dataset.mode = m;
    document.querySelectorAll(".mode-btn").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.mode === m))
    );
  }

  document.querySelectorAll(".mode-btn").forEach((b) =>
    b.addEventListener("click", () => {
      setMode(b.dataset.mode);
      try { localStorage.setItem(MODE_KEY, b.dataset.mode); } catch (e) { /* storage unavailable */ }
    })
  );

  // ---------- DAILY ----------

  function renderDaily() {
    const k = dk(viewDate);
    $("day-label").textContent =
      fmt(viewDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) +
      (sameDay(viewDate, new Date()) ? " · Today" : "");

    const d = dayOf(k);
    $("intention-input").value = d.intention;
    $("intention-display").textContent = d.intention ? `“${d.intention}”` : "";
    $("brain-dump").value = d.brainDump;

    renderGlance();
    renderAppointments(k);
    renderPriorities(k);
    CHECKLISTS.forEach(renderChecklist);
    renderFuel(k);
    renderReflection(k);
    renderTimer();
  }

  on("day-prev", "click", () => { viewDate = addDays(viewDate, -1); renderDaily(); });
  on("day-next", "click", () => { viewDate = addDays(viewDate, 1); renderDaily(); });
  on("day-today", "click", () => { viewDate = startOfDay(new Date()); renderDaily(); });

  // Enter sets the intention; Shift+Enter starts a new line
  on("intention-input", "keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("intention-form").requestSubmit();
    }
  });

  on("intention-form", "submit", (e) => {
    e.preventDefault();
    const text = $("intention-input").value.trim();
    if (!text) return;
    dayOf(dk(viewDate)).intention = text;
    save();
    renderDaily();
  });

  // "Where you're at" strip: this week at a glance
  function renderGlance() {
    const days = weekDays(startOfWeek(new Date())).map((d) => peekDay(dk(d))).filter(Boolean);
    const reflected = days.filter((d) => d.reflection);
    const lived = reflected.filter((d) => d.reflection.rating === "yes").length;
    const prios = days.flatMap((d) => d.priorities);
    const done = prios.filter((p) => p.done).length;
    const focusHours = days.reduce((s, d) => s + (d.focusMinutes || 0), 0) / 60;
    const goals = peekGoals(String(new Date().getFullYear()));
    const avg = goals.length ? Math.round(goals.reduce((s, g) => s + g.progress, 0) / goals.length) + "%" : "—";

    const tiles = [
      [`${lived}/${reflected.length}`, "Reflections that lived up to intent (this week)"],
      [`${done}/${prios.length}`, "Priorities done (this week)"],
      [`${focusHours.toFixed(1)} hrs`, "Focus hours (this week)"],
      [avg, "Yearly goals, average progress"],
    ];
    $("glance").replaceChildren(
      ...tiles.map(([v, label]) => h("div", { class: "tile" }, h("div", { class: "tile-value" }, v), h("div", { class: "tile-label" }, label)))
    );
  }

  // Schedule: appointments listed at the top, times optional
  function renderAppointments(k) {
    const items = dayOf(k).appointments.map((a) =>
      h("li", {},
        h("span", { class: "appt-time" }, a.time || "—"),
        h("span", { class: "item-text" }, a.text),
        h("button", {
          class: "remove", type: "button", title: "Remove",
          onclick: () => {
            dayOf(k).appointments = dayOf(k).appointments.filter((x) => x.id !== a.id);
            save();
            renderAppointments(k);
          },
        }, "×")
      )
    );
    if (items.length === 0) items.push(h("li", { class: "empty" }, "Nothing scheduled. Let the day flow."));
    $("appt-list").replaceChildren(...items);
  }

  on("appt-form", "submit", (e) => {
    e.preventDefault();
    const k = dk(viewDate);
    const text = $("appt-input").value.trim();
    if (!text) return;
    const time = $("appt-time").value.trim();
    dayOf(k).appointments.push({ id: uid(), time, text });
    $("appt-input").value = "";
    $("appt-time").value = "";
    save();
    renderAppointments(k);
  });

  // Top 3 priorities, each with optional subtasks
  function renderPriorities(k) {
    const d = dayOf(k);
    const inputs = [];
    const checks = [];

    const commit = () => {
      const current = dayOf(k).priorities;
      dayOf(k).priorities = inputs
        .map((inp, i) => ({
          text: inp.value.trim(),
          done: checks[i].checked,
          subtasks: (current[i] && current[i].subtasks) || [],
        }))
        .filter((p) => p.text);
      save();
      renderPriorities(k);
      renderGlance();
    };

    const rows = [];
    for (let i = 0; i < MAX_PRIORITIES; i++) {
      const item = d.priorities[i] || { text: "", done: false, subtasks: [] };

      const input = h("input", {
        type: "text", class: "text", maxLength: 140,
        placeholder: i === 0 ? "The one thing that matters most" : "Add a priority",
        value: item.text, onchange: commit,
      });
      const check = h("input", {
        type: "checkbox", class: "check", title: "Mark done",
        checked: item.done, disabled: !item.text, onchange: commit,
      });
      inputs.push(input);
      checks.push(check);

      let subWrap = null;
      if (item.text) {
        const subs = (item.subtasks || []).map((s) =>
          h("li", { class: s.done ? "sub done" : "sub" },
            h("input", {
              type: "checkbox", class: "check small", title: "Mark done", checked: s.done,
              onchange: (e) => { s.done = e.target.checked; save(); renderPriorities(k); },
            }),
            h("span", { class: "item-text" }, s.text),
            h("button", {
              class: "remove", type: "button", title: "Remove",
              onclick: () => {
                dayOf(k).priorities[i].subtasks = dayOf(k).priorities[i].subtasks.filter((x) => x.id !== s.id);
                save();
                renderPriorities(k);
              },
            }, "×")
          )
        );
        const subInput = h("input", { type: "text", maxLength: 120, placeholder: "Add a subtask", "aria-label": "Subtask" });
        const subForm = h("form", {
          class: "sub-form",
          onsubmit: (e) => {
            e.preventDefault();
            const t = subInput.value.trim();
            if (!t) return;
            const target = dayOf(k).priorities[i];
            target.subtasks = (target.subtasks || []).concat({ id: uid(), text: t, done: false });
            save();
            renderPriorities(k);
          },
        }, subInput, h("button", { type: "submit", class: "small" }, "+"));
        subWrap = h("div", { class: "subwrap" }, subs.length ? h("ul", { class: "subtasks" }, subs) : null, subForm);
      }

      rows.push(h("li", { class: item.done ? "done prio" : "prio" },
        h("div", { class: "prio-main" }, h("span", { class: "num" }, String(i + 1)), input, check),
        subWrap
      ));
    }
    $("priorities").replaceChildren(...rows);
  }

  // Routines, chores, gratitude and highlights: one list per day
  function renderChecklist(cfg) {
    const k = dk(viewDate);
    const items = dayOf(k)[cfg.field].map((item) =>
      h("li", { class: item.done ? "done" : "" },
        cfg.checkable
          ? h("input", {
              type: "checkbox", class: "check", title: "Mark done", checked: item.done,
              onchange: (e) => {
                const cur = dayOf(k)[cfg.field].find((x) => x.id === item.id);
                if (cur) cur.done = e.target.checked;
                save();
                renderChecklist(cfg);
              },
            })
          : null,
        h("span", { class: "item-text" }, item.text),
        h("button", {
          class: "remove", type: "button", title: "Remove",
          onclick: () => {
            dayOf(k)[cfg.field] = dayOf(k)[cfg.field].filter((x) => x.id !== item.id);
            save();
            renderChecklist(cfg);
          },
        }, "×")
      )
    );
    if (items.length === 0) items.push(h("li", { class: "empty" }, cfg.empty));
    const list = $(cfg.list);
    list.classList.toggle("plain", !cfg.checkable);
    list.replaceChildren(...items);
  }

  CHECKLISTS.forEach((cfg) => {
    on(cfg.form, "submit", (e) => {
      e.preventDefault();
      const input = $(cfg.input);
      const text = input.value.trim();
      if (!text) return;
      dayOf(dk(viewDate))[cfg.field].push({ id: uid(), text, done: false });
      input.value = "";
      save();
      renderChecklist(cfg);
    });
  });

  // Fuel & movement
  function renderFuel(k) {
    const f = dayOf(k).fuel;
    $("water-count").textContent = `${f.water} / ${WATER_GOAL} glasses`;
    $("moved-check").checked = f.moved;
    $("meals").value = f.meals;
  }

  function changeWater(delta) {
    const f = dayOf(dk(viewDate)).fuel;
    f.water = Math.min(WATER_MAX, Math.max(0, f.water + delta));
    save();
    renderFuel(dk(viewDate));
  }

  on("water-minus", "click", () => changeWater(-1));
  on("water-plus", "click", () => changeWater(1));
  on("moved-check", "change", (e) => { dayOf(dk(viewDate)).fuel.moved = e.target.checked; save(); });
  on("meals", "input", (e) => { dayOf(dk(viewDate)).fuel.meals = e.target.value.trim(); save(); });

  // Brain dump
  on("brain-dump", "input", (e) => { dayOf(dk(viewDate)).brainDump = e.target.value; save(); });

  // reflection
  let pendingRating = null;

  function markRating() {
    document.querySelectorAll("#reflection-choices button").forEach((b) =>
      b.classList.toggle("selected", b.dataset.value === pendingRating)
    );
  }

  function renderReflection(k) {
    const r = dayOf(k).reflection;
    pendingRating = r ? r.rating : null;
    $("reflection-note").value = r ? r.note : "";
    markRating();
  }

  on("reflection-choices", "click", (e) => {
    const b = e.target.closest("button[data-value]");
    if (!b) return;
    pendingRating = b.dataset.value;
    markRating();
  });

  on("reflection-save", "click", () => {
    const btn = $("reflection-save");
    if (!pendingRating) {
      btn.textContent = "Pick a rating first";
      setTimeout(() => (btn.textContent = "Save reflection"), 1500);
      return;
    }
    dayOf(dk(viewDate)).reflection = {
      rating: pendingRating,
      note: $("reflection-note").value.trim(),
      savedAt: new Date().toISOString(),
    };
    save();
    renderGlance();
    btn.textContent = "Saved ✓";
    setTimeout(() => (btn.textContent = "Save reflection"), 1500);
  });

  // ---------- focus blocks (timer). Counts toward today, whatever day is being viewed. ----------

  const timer = {
    mode: "focus",
    remaining: FOCUS_MINUTES * 60,
    running: false,
    endAt: 0,
    tick: null,
  };

  const fmtClock = (sec) => `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;

  function renderTimer() {
    const today = peekDay(dk(new Date())) || { sessions: 0, focusMinutes: 0 };
    $("timer-display").textContent = fmtClock(timer.remaining);
    $("timer-mode").textContent = timer.mode === "focus" ? "Focus" : "Break";
    $("timer-toggle").textContent = timer.running ? "Pause" : "Start";
    $("sessions-count").textContent = today.sessions || 0;
    $("focus-today").textContent = `${((today.focusMinutes || 0) / 60).toFixed(1)} hrs`;
    $("timer-card").classList.toggle("running", timer.running);
    document.title = timer.running ? `${fmtClock(timer.remaining)} · Intent` : "Intent — daily focus planner";
  }

  function startTimer() {
    timer.running = true;
    timer.endAt = Date.now() + timer.remaining * 1000;
    timer.tick = setInterval(onTick, 250);
    renderTimer();
  }

  function pauseTimer() {
    timer.running = false;
    clearInterval(timer.tick);
    timer.remaining = Math.max(0, Math.round((timer.endAt - Date.now()) / 1000));
    renderTimer();
  }

  function onTick() {
    timer.remaining = Math.max(0, Math.round((timer.endAt - Date.now()) / 1000));
    if (timer.remaining <= 0) {
      pauseTimer();
      finishPhase(true);
      return;
    }
    renderTimer();
  }

  function finishPhase(completed) {
    if (timer.mode === "focus") {
      if (completed) {
        const today = dayOf(dk(new Date()));
        today.sessions += 1;
        today.focusMinutes += FOCUS_MINUTES;
        save();
      }
      timer.mode = "break";
      timer.remaining = BREAK_MINUTES * 60;
    } else {
      timer.mode = "focus";
      timer.remaining = FOCUS_MINUTES * 60;
    }
    renderTimer();
    renderGlance();
  }

  on("timer-toggle", "click", () => (timer.running ? pauseTimer() : startTimer()));
  on("timer-reset", "click", () => {
    pauseTimer();
    timer.remaining = (timer.mode === "focus" ? FOCUS_MINUTES : BREAK_MINUTES) * 60;
    renderTimer();
  });
  on("timer-skip", "click", () => {
    pauseTimer();
    finishPhase(false);
  });

  // ---------- highlights panel (shared by Weekly and Monthly) ----------

  // entries: [{ date, data }] where data may be null
  function highlightsSection(title, entries) {
    const items = [];
    entries.forEach(({ date, data }) => {
      ((data && data.highlights) || []).forEach((x) =>
        items.push(h("li", {},
          h("span", { class: "appt-time" }, fmt(date, { weekday: "short", day: "numeric" })),
          h("span", { class: "item-text" }, x.text)
        ))
      );
    });
    return h("section", { class: "card" },
      h("h2", {}, title),
      h("p", { class: "hint" }, "The moments that stood out, pulled from each day."),
      h("ul", { class: "list plain" }, items.length ? items : h("li", { class: "empty" }, "No highlights recorded yet."))
    );
  }

  // ---------- WEEKLY ----------

  function renderWeekly() {
    const start = viewWeek;
    const end = addDays(start, 6);
    const isThis = sameDay(startOfWeek(new Date()), start);
    $("week-label").textContent =
      `${fmt(start, { month: "short", day: "numeric" })} – ${fmt(end, { month: "short", day: "numeric", year: "numeric" })}` +
      (isThis ? " · This week" : "");

    const entries = weekDays(start).map((date) => ({ date, data: peekDay(dk(date)) }));
    const withData = entries.filter((e) => e.data).map((e) => e.data);
    const reflected = withData.filter((d) => d.reflection);
    const lived = reflected.filter((d) => d.reflection.rating === "yes").length;
    const prios = withData.flatMap((d) => d.priorities);
    const sessions = withData.reduce((s, d) => s + d.sessions, 0);
    const focusHours = withData.reduce((s, d) => s + (d.focusMinutes || 0), 0) / 60;
    const w = weekOf(dk(start));

    const tiles = [
      [`${reflected.length}/7`, "Days reflected"],
      [lived, "Lived it"],
      [`${prios.filter((p) => p.done).length}/${prios.length}`, "Priorities done"],
      [`${focusHours.toFixed(1)} hrs`, `Focus hours · ${sessions} blocks`],
    ];

    const rows = entries.map(({ date, data }) =>
      h("button", { class: "day-row", type: "button", onclick: () => { viewDate = date; go("daily"); } },
        h("div", { class: "d" }, fmt(date, { weekday: "short", day: "numeric" })),
        h("div", {},
          h("div", { class: "i" }, data && data.intention ? `“${data.intention}”` : "No intention set"),
          data && data.priorities.length
            ? h("div", { class: "n" }, `${data.priorities.filter((p) => p.done).length}/${data.priorities.length} priorities done · ${data.sessions} focus blocks`)
            : null
        ),
        data && data.reflection
          ? h("span", { class: `badge ${data.reflection.rating}` }, RATING_LABEL[data.reflection.rating])
          : h("span", { class: "badge none" }, "—")
      )
    );

    $("weekly-body").replaceChildren(
      h("div", { class: "stats" }, tiles.map(([v, l]) =>
        h("div", { class: "tile" }, h("div", { class: "tile-value" }, v), h("div", { class: "tile-label" }, l)))),
      h("div", { class: "grid two" },
        h("section", { class: "card" },
          h("h2", {}, "Theme for the week"),
          h("p", { class: "hint" }, "One word or phrase to steer the week."),
          h("input", {
            type: "text", class: "full", maxLength: 120, placeholder: "e.g. Quiet momentum", value: w.theme,
            onchange: (e) => { w.theme = e.target.value.trim(); save(); },
          }),
          h("h2", { class: "mt" }, "Weekly review"),
          h("textarea", {
            rows: 5, placeholder: "What worked, what didn't, what will you change next week?", value: w.review,
            onchange: (e) => { w.review = e.target.value; save(); },
          })
        ),
        h("section", { class: "card" },
          h("h2", {}, "The days"),
          h("p", { class: "hint" }, "Tap a day to open it."),
          h("div", { class: "day-list" }, rows)
        )
      ),
      h("div", { style: "margin-top:16px" }, highlightsSection("Highlights this week", entries))
    );
  }

  on("week-prev", "click", () => { viewWeek = addDays(viewWeek, -7); renderWeekly(); });
  on("week-next", "click", () => { viewWeek = addDays(viewWeek, 7); renderWeekly(); });
  on("week-today", "click", () => { viewWeek = startOfWeek(new Date()); renderWeekly(); });

  // ---------- MONTHLY ----------

  function renderMonthly() {
    const first = viewMonth;
    const y = first.getFullYear();
    const m = first.getMonth();
    const key = mk(first);
    const isThis = key === mk(new Date());
    $("month-label").textContent = fmt(first, { month: "long", year: "numeric" }) + (isThis ? " · This month" : "");

    const count = new Date(y, m + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;
    const today = new Date();
    const cells = [];
    const entries = [];

    for (let i = 0; i < lead; i++) cells.push(h("div", { class: "cell blank" }));

    for (let n = 1; n <= count; n++) {
      const date = new Date(y, m, n);
      const d = peekDay(dk(date));
      entries.push({ date, data: d });
      const classes = ["cell"];
      if (d && d.reflection) classes.push(d.reflection.rating);
      if (sameDay(date, today)) classes.push("today");
      cells.push(h("button", {
        class: classes.join(" "), type: "button",
        title: d && d.intention ? d.intention : "",
        onclick: () => { viewDate = date; go("daily"); },
      },
        h("span", {}, n),
        d && d.sessions ? h("span", { class: "cell-sub" }, `${d.sessions}×`) : null
      ));
    }

    const monthData = entries.map((e) => e.data).filter(Boolean);
    const reflected = monthData.filter((d) => d.reflection);
    const lived = reflected.filter((d) => d.reflection.rating === "yes").length;
    const intentions = monthData.filter((d) => d.intention).length;
    const prios = monthData.flatMap((d) => d.priorities);
    const sessions = monthData.reduce((s, d) => s + d.sessions, 0);
    const focusHours = monthData.reduce((s, d) => s + (d.focusMinutes || 0), 0) / 60;

    const mo = monthOf(key);
    const goalRows = mo.goals.map((g) =>
      h("li", { class: g.done ? "done" : "" },
        h("input", {
          type: "checkbox", class: "check", title: "Mark done", checked: g.done,
          onchange: (e) => { g.done = e.target.checked; save(); renderMonthly(); },
        }),
        h("input", {
          type: "text", class: "goal-text", maxLength: 140, value: g.text,
          onchange: (e) => {
            const t = e.target.value.trim();
            if (t) g.text = t;
            else mo.goals = mo.goals.filter((x) => x.id !== g.id);
            save();
            renderMonthly();
          },
        }),
        h("button", {
          class: "remove", type: "button", title: "Remove",
          onclick: () => { mo.goals = mo.goals.filter((x) => x.id !== g.id); save(); renderMonthly(); },
        }, "×")
      )
    );

    const addInput = h("input", { type: "text", maxLength: 140, placeholder: "Add a goal" });
    const addForm = h("form", {
      onsubmit: (e) => {
        e.preventDefault();
        const t = addInput.value.trim();
        if (!t) return;
        mo.goals.push({ id: uid(), text: t, done: false });
        save();
        renderMonthly();
      },
    }, addInput, h("button", { type: "submit" }, "Add"));

    const legend = [["yes", "Lived it"], ["partly", "Partly"], ["no", "Not really"]].map(([c, l]) =>
      h("span", { class: "legend-item" }, h("i", { class: `swatch ${c}` }), l));

    $("monthly-body").replaceChildren(
      // Calendar comes first so it leads on small screens; CSS puts it in the middle on wide ones
      h("div", { class: "month-layout" },
        h("section", { class: "card month-calendar" },
          h("div", { class: "weekdays" }, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => h("div", { class: "wd" }, w))),
          h("div", { class: "calendar" }, cells),
          h("div", { class: "legend" }, legend, h("span", {}, "Tap a day to open it."))
        ),
        h("section", { class: "card month-goals" },
          h("h2", {}, "Monthly goals"),
          h("p", { class: "hint" }, "A few things to move forward this month."),
          addForm,
          h("ul", { class: "list" }, goalRows.length ? goalRows : h("li", { class: "empty" }, "No goals yet."))
        ),
        h("div", { class: "month-side" },
          h("section", { class: "card" },
            h("h2", {}, "Monthly review"),
            h("textarea", {
              class: "mid-textarea", placeholder: "How did the month go? What do you want to carry forward?", value: mo.review,
              onchange: (e) => { mo.review = e.target.value; save(); },
            })
          ),
          highlightsSection("Highlights this month", entries)
        )
      ),
      h("div", { class: "stats" },
        [
          [`${reflected.length}/${count}`, "Days reflected"],
          [lived, "Lived it"],
          [intentions, "Intentions set"],
          [`${prios.filter((p) => p.done).length}/${prios.length}`, "Priorities done"],
          [`${focusHours.toFixed(1)} hrs`, `Focus hours · ${sessions} blocks`],
        ].map(([v, l]) => h("div", { class: "tile" }, h("div", { class: "tile-value" }, v), h("div", { class: "tile-label" }, l)))
      )
    );
  }

  on("month-prev", "click", () => { viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1); renderMonthly(); });
  on("month-next", "click", () => { viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1); renderMonthly(); });
  on("month-today", "click", () => { const t = new Date(); viewMonth = new Date(t.getFullYear(), t.getMonth(), 1); renderMonthly(); });

  // ---------- YEARLY ----------

  function renderYearly() {
    const y = viewYear;
    const yk = String(y);
    $("year-label").textContent = `${y}` + (y === new Date().getFullYear() ? " · This year" : "");

    const yr = yearOf(yk);
    const goals = yr.goals;
    const avg = goals.length ? Math.round(goals.reduce((s, g) => s + g.progress, 0) / goals.length) : 0;
    const completed = goals.filter((g) => g.progress >= 100).length;

    const goalCards = goals.map((g) => {
      const out = h("output", {}, `${g.progress}%`);
      return h("article", { class: "goal" },
        h("div", { class: "row" },
          h("input", {
            type: "text", class: "goal-title", maxLength: 140, value: g.title,
            onchange: (e) => {
              const t = e.target.value.trim();
              if (t) g.title = t;
              else yr.goals = yr.goals.filter((x) => x.id !== g.id);
              save();
              renderYearly();
            },
          }),
          h("button", {
            class: "remove", type: "button", title: "Delete goal",
            onclick: () => { yr.goals = yr.goals.filter((x) => x.id !== g.id); save(); renderYearly(); },
          }, "×")
        ),
        h("div", { class: "row" },
          h("input", {
            type: "range", class: "range", min: 0, max: 100, step: 5, value: g.progress,
            oninput: (e) => { out.textContent = `${e.target.value}%`; },
            onchange: (e) => { g.progress = Number(e.target.value); save(); renderYearly(); },
          }),
          out
        ),
        h("textarea", {
          rows: 2, placeholder: "Notes, milestones, next step…", value: g.notes || "",
          onchange: (e) => { g.notes = e.target.value; save(); },
        })
      );
    });

    const addInput = h("input", { type: "text", maxLength: 140, placeholder: `A goal for ${y}` });
    const addForm = h("form", {
      class: "add-goal",
      onsubmit: (e) => {
        e.preventDefault();
        const t = addInput.value.trim();
        if (!t) return;
        yr.goals.push({ id: uid(), title: t, progress: 0, notes: "" });
        save();
        renderYearly();
      },
    }, addInput, h("button", { type: "submit" }, "Add goal"));

    $("yearly-body").replaceChildren(
      h("div", { class: "stats" },
        [
          [goals.length, "Goals"],
          [`${avg}%`, "Average progress"],
          [completed, "Completed"],
        ].map(([v, l]) => h("div", { class: "tile" }, h("div", { class: "tile-value" }, v), h("div", { class: "tile-label" }, l)))
      ),
      h("section", { class: "card" },
        h("h2", {}, "Goals for the year"),
        h("p", { class: "hint" }, "A handful of goals is enough. Move the slider as you make progress."),
        goals.length ? goalCards : h("p", { class: "empty" }, "No goals yet. Add your first one below."),
        addForm
      )
    );
  }

  on("year-prev", "click", () => { viewYear -= 1; renderYearly(); });
  on("year-next", "click", () => { viewYear += 1; renderYearly(); });
  on("year-today", "click", () => { viewYear = new Date().getFullYear(); renderYearly(); });

  // ---------- export ----------

  on("export-btn", "click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: `intent-export-${dk(new Date())}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  // ---------- init ----------

  $("today-label").textContent = fmt(new Date(), { weekday: "long", month: "long", day: "numeric" });
  let savedTheme = null;
  try { savedTheme = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
  applyTheme(savedTheme || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  let savedMode = "all";
  try { savedMode = localStorage.getItem(MODE_KEY) || "all"; } catch (e) { /* ignore */ }
  setMode(savedMode);
  go("daily");
})();
