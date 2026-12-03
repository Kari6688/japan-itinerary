/* Lock In — a private 75-day tracker. Everything is stored on this device only (IndexedDB). */
"use strict";

/* ================= storage ================= */
const DB = (() => {
  let dbp;
  const open = () =>
    (dbp ||= new Promise((res, rej) => {
      const r = indexedDB.open("lockin", 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("kv");
        r.result.createObjectStore("photos");
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
  const run = async (store, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    get: (k) => run("kv", "readonly", (s) => s.get(k)),
    set: (k, v) => run("kv", "readwrite", (s) => s.put(v, k)),
    photo: (k) => run("photos", "readonly", (s) => s.get(k)),
    putPhoto: (k, blob) => run("photos", "readwrite", (s) => s.put(blob, k)),
    delPhoto: (k) => run("photos", "readwrite", (s) => s.delete(k)),
    photoKeys: () => run("photos", "readonly", (s) => s.getAllKeys()),
    clearPhotos: () => run("photos", "readwrite", (s) => s.clear()),
  };
})();

/* ================= dates ================= */
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = fromISO(s); d.setDate(d.getDate() + n); return iso(d); };
const diffDays = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);
const today = () => iso(new Date());
const fmt = (s, o = { month: "short", day: "numeric" }) => fromISO(s).toLocaleDateString("en-US", o);
const weekday = (s) => fmt(s, { weekday: "long" });
const mondayOf = (s) => { const d = fromISO(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return iso(d); };

/* ================= state ================= */
const DEFAULT_TASKS = [
  { id: "eat", label: "Eat clean (no junk food and no alcohol) 🥗" },
  { id: "water", label: "Drink ONLY water 💧" },
  { id: "steps", label: "Walk 10,000 steps a day 👟" },
  { id: "workout", label: "One 45-minute workout per day 💪", hevy: true },
  { id: "read", label: "Read any book (10 pages) or listen to a podcast (5+ min) 📖" },
];
const DEFAULTS = {
  settings: {
    start: "2026-12-03",
    end: "2027-03-11",
    tasks: DEFAULT_TASKS,
    kcal: 1800,
    protein: 120,
    unit: "kg",
    goalWeight: "",
    hevyKey: "",
    hevyMin: 45,
    morning: "08:00",
    evening: "20:30",
    badge: false,
  },
  days: {},      // "YYYY-MM-DD": { done: {taskId:true}, photos: {taskId: photoId}, hevy: {...} }
  food: {},      // "YYYY-MM-DD": [{id,name,kcal,protein,meal,photo}]
  plan: {},      // mondayISO: { "YYYY-MM-DD": {b,l,d,s}, prep: "" }
  groceries: [], // [{id,text,done}]
  weights: [],   // [{date,value}]
  progress: [],  // [{id,date,photo}]
};
const KEYS = Object.keys(DEFAULTS);
const S = {};
const UI = { tab: "today", view: null, foodTab: "log", foodDate: null, week: null, draftPhoto: null };

async function load() {
  for (const k of KEYS) {
    const v = await DB.get(k);
    S[k] = v ?? structuredClone(DEFAULTS[k]);
  }
  S.settings = { ...DEFAULTS.settings, ...S.settings };
}
const save = (...keys) => Promise.all(keys.map((k) => DB.set(k, S[k])));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ================= helpers ================= */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const $ = (sel, el = document) => el.querySelector(sel);
const app = $("#app");
const tasks = () => S.settings.tasks;
const dayRec = (d) => (S.days[d] ||= { done: {}, photos: {} });
const doneCount = (d) => tasks().filter((t) => S.days[d]?.done?.[t.id]).length;
const isFull = (d) => tasks().length > 0 && doneCount(d) === tasks().length;
const dayNum = (d) => diffDays(S.settings.start, d) + 1;
const totalDays = () => diffDays(S.settings.start, S.settings.end) + 1;
const colorFor = (n) => `c${(n - 1 + 4 * 100) % 4}`;

function streaks() {
  const t = today();
  let d = isFull(t) ? t : addDays(t, -1);
  let current = 0;
  while (d >= S.settings.start && isFull(d)) { current++; d = addDays(d, -1); }
  let best = 0, run = 0;
  const last = t < S.settings.end ? t : S.settings.end;
  for (let x = S.settings.start; x <= last; x = addDays(x, 1)) {
    run = isFull(x) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current, best };
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove("show"), 2200);
}

const ICON = {
  cam: '<svg viewBox="0 0 24 24"><path d="M9 4h6l1.6 2.2H20a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.2a2 2 0 0 1 2-2h3.4z"/><circle cx="12" cy="13" r="3.6" fill="#f2f1ef"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  sync: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 13a8 8 0 0 0 14.3 4.9L20 16M4 4v4h4M20 20v-4h-4"/></svg>',
};

/* ================= photos ================= */
const urlCache = new Map();
async function photoURL(id) {
  if (!id) return "";
  if (urlCache.has(id)) return urlCache.get(id);
  const blob = await DB.photo(id);
  if (!blob) return "";
  const u = URL.createObjectURL(blob);
  urlCache.set(id, u);
  return u;
}
async function hydratePhotos(root = document) {
  for (const img of root.querySelectorAll("img[data-photo]")) {
    const u = await photoURL(img.dataset.photo);
    if (u) img.src = u;
  }
}
const imgTag = (id, alt = "") => `<img data-photo="${esc(id)}" alt="${esc(alt)}" />`;

function pickPhoto() {
  return new Promise((resolve) => {
    const input = $("#filepick");
    input.value = "";
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return resolve(null);
      try { resolve(await storePhoto(f)); } catch { toast("Couldn't read that photo"); resolve(null); }
    };
    input.click();
  });
}
async function storePhoto(file) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const max = 1400;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
  const id = "p_" + uid();
  await DB.putPhoto(id, blob);
  return id;
}
async function removePhoto(id) {
  if (!id) return;
  await DB.delPhoto(id);
  if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
}

/* ================= rendering ================= */
function render() {
  document.querySelectorAll("#tabbar button").forEach((b) => b.classList.toggle("active", b.dataset.tab === UI.tab));
  const views = { today: viewToday, food: viewFood, progress: viewProgress, days: viewDays };
  app.innerHTML = views[UI.tab]();
  hydratePhotos(app);
  if (UI.tab === "today") updateBadge();
}

/* ----- Today ----- */
function viewToday() {
  const t = today();
  const d = UI.view || t;
  const n = dayNum(d);
  const before = d < S.settings.start;
  const rec = S.days[d] || { done: {}, photos: {} };
  const { current, best } = streaks();
  const future = d > t;

  const ticks = [];
  for (let i = -10; i <= 3; i++) {
    const x = addDays(t, i);
    let cls = "";
    if (x > t) cls = "future";
    else if (x === t && !isFull(x)) cls = "today";
    else if (isFull(x)) cls = "full";
    else if (doneCount(x) > 0) cls = "part";
    ticks.push(`<i class="${cls}"></i>`);
  }

  const rows = tasks().map((task) => {
    const on = !!rec.done?.[task.id];
    const ph = rec.photos?.[task.id];
    let sub = "";
    if (task.hevy && rec.hevy) sub = `<span class="sub">Hevy · ${esc(rec.hevy.titles.join(", "))} · ${rec.hevy.minutes} min</span>`;
    return `<div class="task ${on ? "done" : ""}">
      <button class="ph" data-act="taskphoto" data-id="${task.id}" aria-label="Add photo">${ph ? imgTag(ph) : ICON.cam}</button>
      <div class="label">${esc(task.label)}${sub}</div>
      <button class="check ${on ? "on" : ""}" data-act="toggle" data-id="${task.id}" ${future ? "disabled" : ""} aria-label="Mark done">${ICON.check}</button>
    </div>`;
  }).join("");

  let notice = "";
  const hour = new Date().getHours();
  const left = tasks().length - doneCount(d);
  if (d === t && !before) {
    const y = addDays(t, -1);
    if (isFull(t)) {
      notice = `<div class="notice sage"><b>Day ${n} done ✓</b>Every box ticked. Proud of you — see you tomorrow.</div>`;
    } else if (hour >= 19 && left > 0) {
      notice = `<div class="notice soft"><b>${left} left for today</b>There's still time. And if it doesn't happen, that's okay — tomorrow is a new day.</div>`;
    } else if (y >= S.settings.start && !isFull(y) && doneCount(t) === 0) {
      const yd = doneCount(y);
      notice = `<div class="notice pink"><b>Yesterday: ${yd}/${tasks().length}</b>That's okay. You showed up${yd ? "" : " by opening this"}. Fresh start today — one box at a time.</div>`;
    }
  }
  if (before) notice = `<div class="notice soft"><b>Starts ${fmt(S.settings.start, { weekday: "long", month: "short", day: "numeric" })}</b>Get ready — you can practise ticking things off now.</div>`;

  const topLeft = d !== t
    ? `<button class="back" data-act="gotoday">${ICON.left.replace("<svg", '<svg width="18" height="18" style="stroke:#111;fill:none;stroke-width:2"')} Today</button>`
    : `<div><div class="muted small">${fmt(d, { weekday: "long", month: "long", day: "numeric" })}</div></div>`;

  return `
    <div class="topbar">${topLeft}<button class="round" data-act="settings" aria-label="Settings">${ICON.gear}</button></div>
    <section class="hero">
      <div class="postit ${colorFor(Math.max(n, 1))}">${before ? "0" : n}</div>
      <div class="pill">${before ? "Not started" : d === t ? `Day ${n}` : `Day ${n} · ${fmt(d)}`}</div>
      <div class="streak">🔥 <b>${current}</b> day streak <span class="muted">· best ${best} · ${Math.max(0, totalDays() - Math.max(0, dayNum(t)))} days to go</span></div>
      <div class="ticks">${ticks.join("")}</div>
    </section>
    ${notice}
    <div class="sheetcard">${rows}</div>
    <div class="spacer"></div>
    <div class="row">
      ${S.settings.hevyKey ? `<button class="btn ghost grow" data-act="hevysync">${ICON.sync} Sync Hevy</button>` : ""}
      <button class="btn ghost grow" data-act="sticker" data-date="${d}">${ICON.share} Save sticker</button>
    </div>
    ${S.settings.hevyKey && S.settings.lastSync ? `<p class="help center">Hevy synced ${new Date(S.settings.lastSync).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</p>` : ""}
  `;
}

/* ----- Food ----- */
function viewFood() {
  const seg = ["log", "plan", "groceries"].map((k) =>
    `<button class="${UI.foodTab === k ? "on" : ""}" data-act="foodtab" data-k="${k}">${{ log: "Calories", plan: "Meal prep", groceries: "Groceries" }[k]}</button>`).join("");
  const body = UI.foodTab === "log" ? foodLog() : UI.foodTab === "plan" ? foodPlan() : foodGroceries();
  return `<div class="topbar"><h1>Food</h1><button class="round" data-act="settings" aria-label="Settings">${ICON.gear}</button></div>
    <div class="seg">${seg}</div>${body}`;
}

function foodLog() {
  const d = (UI.foodDate ||= today());
  const list = S.food[d] || [];
  const kcal = list.reduce((a, e) => a + (+e.kcal || 0), 0);
  const prot = list.reduce((a, e) => a + (+e.protein || 0), 0);
  const target = +S.settings.kcal || 0;
  const pct = target ? Math.min(100, (kcal / target) * 100) : 0;

  const recent = [];
  const seen = new Set();
  Object.keys(S.food).sort().reverse().forEach((k) => (S.food[k] || []).forEach((e) => {
    const key = e.name.toLowerCase();
    if (!seen.has(key) && recent.length < 10) { seen.add(key); recent.push(e); }
  }));
  recentCache = recent;

  const meals = ["Breakfast", "Lunch", "Dinner", "Snack"];
  const entries = list.length
    ? meals.map((m) => {
        const items = list.filter((e) => (e.meal || "Snack") === m);
        if (!items.length) return "";
        return `<h3 style="margin-top:10px">${m}</h3>` + items.map((e) => `
          <div class="entry">
            <button class="thumb" data-act="viewphoto" data-photo="${esc(e.photo || "")}">${e.photo ? imgTag(e.photo) : ICON.cam}</button>
            <div class="grow"><div class="name">${esc(e.name)}</div><div class="muted small">${+e.kcal || 0} kcal${e.protein ? ` · ${+e.protein}g protein` : ""}</div></div>
            <button class="x" data-act="delfood" data-id="${e.id}" aria-label="Delete">×</button>
          </div>`).join("");
      }).join("")
    : `<div class="empty">Nothing logged yet.</div>`;

  const hour = new Date().getHours();
  const defMeal = hour < 11 ? "Breakfast" : hour < 15 ? "Lunch" : hour < 21 ? "Dinner" : "Snack";

  return `
    <div class="datenav">
      <button class="round" data-act="fooddate" data-n="-1">${ICON.left}</button>
      <b>${d === today() ? "Today" : fmt(d, { weekday: "short", month: "short", day: "numeric" })}</b>
      <button class="round" data-act="fooddate" data-n="1">${ICON.right}</button>
    </div>
    <div class="card">
      <div class="row" style="align-items:flex-end"><div class="big">${kcal}</div><div class="muted" style="padding-bottom:4px">/ ${target} kcal</div></div>
      <div class="meter ${kcal > target ? "over" : ""}"><div style="width:${pct}%"></div></div>
      <div class="kv"><span>${target ? (target - kcal >= 0 ? `${target - kcal} left` : `${kcal - target} over`) : ""}</span><span>Protein ${prot} / ${+S.settings.protein || 0} g</span></div>
    </div>
    <div class="card">
      <h2>Add food</h2>
      <form id="foodform" class="stack" autocomplete="off">
        <div class="row">
          <button type="button" class="photo-add" data-act="foodphoto">${UI.draftPhoto ? imgTag(UI.draftPhoto) : ICON.cam}</button>
          <div class="grow stack">
            <input name="name" placeholder="What did you eat?" required />
            <select name="meal">${meals.map((m) => `<option ${m === defMeal ? "selected" : ""}>${m}</option>`).join("")}</select>
          </div>
        </div>
        <div class="row">
          <input name="kcal" type="number" inputmode="numeric" placeholder="kcal" min="0" />
          <input name="protein" type="number" inputmode="numeric" placeholder="protein g" min="0" />
        </div>
        <button class="btn block" type="submit">Add</button>
      </form>
      ${recent.length ? `<p class="help" style="margin:14px 0 8px">Quick add</p><div class="chips">${recent.map((e, i) => `<button class="chip" data-act="quickfood" data-i="${i}">${esc(e.name)} · ${+e.kcal || 0}</button>`).join("")}</div>` : ""}
    </div>
    <div class="card">${entries}</div>`;
}
let recentCache = [];

function foodPlan() {
  const wk = (UI.week ||= mondayOf(today()));
  const plan = S.plan[wk] || {};
  const days = Array.from({ length: 7 }, (_, i) => addDays(wk, i));
  const slots = [["b", "Breakfast"], ["l", "Lunch"], ["d", "Dinner"], ["s", "Snack"]];
  return `
    <div class="datenav">
      <button class="round" data-act="week" data-n="-7">${ICON.left}</button>
      <b>Week of ${fmt(wk)}</b>
      <button class="round" data-act="week" data-n="7">${ICON.right}</button>
    </div>
    <div class="card">
      <h2>Prep day</h2>
      <textarea data-plan="prep" placeholder="Sunday prep: chicken + rice x4, overnight oats x3, chop veggies…">${esc(plan.prep || "")}</textarea>
    </div>
    <div class="card">
      ${days.map((day) => `
        <div class="planday">
          <div class="dname">${weekday(day)}<span>${fmt(day)}${day === today() ? " · today" : ""}</span></div>
          ${slots.map(([k, name]) => `<div class="mealrow"><label>${name}</label><input data-plan="${day}.${k}" value="${esc(plan[day]?.[k] || "")}" placeholder="—" /></div>`).join("")}
        </div>`).join("")}
    </div>
    <button class="btn ghost block" data-act="copyweek">Copy last week's plan</button>`;
}

function foodGroceries() {
  const g = S.groceries;
  const open = g.filter((x) => !x.done), done = g.filter((x) => x.done);
  const item = (x) => `<div class="groc ${x.done ? "done" : ""}">
      <button class="check ${x.done ? "on" : ""}" data-act="groc" data-id="${x.id}">${ICON.check}</button>
      <div class="gtext">${esc(x.text)}</div>
      <button class="x" data-act="delgroc" data-id="${x.id}">×</button></div>`;
  return `
    <div class="card">
      <form id="grocform" class="row" autocomplete="off">
        <input name="text" class="grow" placeholder="Add item (or a few, comma separated)" />
        <button class="btn" type="submit">Add</button>
      </form>
    </div>
    <div class="card">
      ${open.length ? open.map(item).join("") : `<div class="empty">List is empty — nice.</div>`}
    </div>
    ${done.length ? `<div class="card">${done.map(item).join("")}<div class="spacer"></div><button class="btn line block" data-act="cleargroc">Clear ${done.length} checked</button></div>` : ""}`;
}

/* ----- Progress ----- */
function viewProgress() {
  const w = [...S.weights].sort((a, b) => a.date.localeCompare(b.date));
  const unit = S.settings.unit;
  const first = w[0], last = w[w.length - 1];
  const change = first && last ? (last.value - first.value).toFixed(1) : "–";
  const goal = parseFloat(S.settings.goalWeight);
  const toGoal = last && goal ? (last.value - goal).toFixed(1) : "–";

  const pics = [...S.progress].sort((a, b) => a.date.localeCompare(b.date));
  const compare = pics.length >= 2
    ? `<div class="compare">
        <figure>${imgTag(pics[0].photo)}<figcaption>Day ${dayNum(pics[0].date)} · ${fmt(pics[0].date)}</figcaption></figure>
        <figure>${imgTag(pics[pics.length - 1].photo)}<figcaption>Day ${dayNum(pics[pics.length - 1].date)} · ${fmt(pics[pics.length - 1].date)}</figcaption></figure>
      </div><div class="spacer"></div>` : "";

  return `
    <div class="topbar"><h1>Progress</h1><button class="round" data-act="settings" aria-label="Settings">${ICON.gear}</button></div>
    <div class="card">
      <h2>Weight</h2>
      <form id="weightform" class="row" autocomplete="off">
        <input name="value" type="number" step="0.1" inputmode="decimal" placeholder="Today's weight (${unit})" class="grow" required />
        <button class="btn" type="submit">Log</button>
      </form>
      ${w.length >= 2 ? chart(w, goal) : `<p class="help">Log a few weigh-ins to see your line. Same time each morning works best.</p>`}
      <div class="stats">
        <div><b>${last ? last.value : "–"}</b><span>now (${unit})</span></div>
        <div><b>${change > 0 ? "+" : ""}${change}</b><span>since start</span></div>
        <div><b>${toGoal}</b><span>to goal</span></div>
      </div>
      ${w.length ? `<div class="spacer"></div><details><summary class="muted small">All weigh-ins</summary>${[...w].reverse().map((x) => `<div class="entry"><div class="grow">${fmt(x.date, { weekday: "short", month: "short", day: "numeric" })}</div><b>${x.value}</b><button class="x" data-act="delweight" data-date="${x.date}">×</button></div>`).join("")}</details>` : ""}
    </div>
    <div class="card">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">Photos</h2><button class="btn" data-act="addprogress">${ICON.cam.replace('fill="#f2f1ef"', 'fill="#111"')} Add</button></div>
      <div class="spacer"></div>
      ${compare}
      ${pics.length ? `<div class="gallery">${[...pics].reverse().map((p) => `<button data-act="viewprogress" data-id="${p.id}">${imgTag(p.photo)}<span class="d">${fmt(p.date)}</span></button>`).join("")}</div>` : `<p class="help">Take one today — front, side, same spot, same light. You'll thank yourself in March.</p>`}
    </div>`;
}

function chart(w, goal) {
  const W = 340, H = 170, P = 14;
  const vals = w.map((x) => x.value).concat(goal ? [goal] : []);
  const min = Math.min(...vals) - 0.5, max = Math.max(...vals) + 0.5;
  const t0 = fromISO(w[0].date).getTime(), t1 = Math.max(fromISO(w[w.length - 1].date).getTime(), t0 + 86400000);
  const x = (d) => P + ((fromISO(d).getTime() - t0) / (t1 - t0)) * (W - 2 * P);
  const y = (v) => P + (1 - (v - min) / (max - min)) * (H - 2 * P);
  const pts = w.map((p) => `${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const last = w[w.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${goal ? `<line x1="${P}" x2="${W - P}" y1="${y(goal)}" y2="${y(goal)}" stroke="#6f8f5a" stroke-dasharray="4 5" stroke-width="1.5"/><text x="${W - P}" y="${y(goal) - 6}" text-anchor="end" font-size="11" fill="#6f8f5a">goal ${goal}</text>` : ""}
    <polyline points="${pts}" fill="none" stroke="#111" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${x(last.date)}" cy="${y(last.value)}" r="4.5" fill="#111"/>
  </svg>`;
}

/* ----- Days grid ----- */
function viewDays() {
  const t = today();
  const total = totalDays();
  let full = 0, past = 0;
  const cells = [];
  for (let i = 0; i < total; i++) {
    const d = addDays(S.settings.start, i);
    const n = i + 1;
    let cls = colorFor(n);
    let extra = "";
    if (d > t) cls += " future";
    else {
      past++;
      const c = doneCount(d);
      if (isFull(d)) { cls += " full"; full++; }
      else if (c > 0) { cls += " part"; extra = ` data-part="${c}/${tasks().length}"`; }
      else if (d < t) cls += " miss";
    }
    if (d === t) cls += " today";
    cells.push(`<button class="postit ${cls}"${extra} data-act="openday" data-date="${d}">${n}</button>`);
  }
  const { current, best } = streaks();
  return `
    <div class="topbar"><h1><em>day</em> by day</h1><button class="round" data-act="settings" aria-label="Settings">${ICON.gear}</button></div>
    <div class="range">${fmt(S.settings.start).toLowerCase()} → ${fmt(S.settings.end).toLowerCase()}</div>
    <div class="muted small">${full} perfect days · ${current} streak · best ${best} · ${Math.max(0, total - past)} to go</div>
    <div class="grid">${cells.join("")}</div>
    <div class="legend"><span><i></i>✓ all done</span><span><i style="opacity:.32"></i>missed</span><span><i style="opacity:.42"></i>coming up</span></div>`;
}

/* ================= sheets ================= */
function openSheet(html) {
  const s = $("#sheet");
  s.innerHTML = `<div class="panel">${html}</div>`;
  s.classList.remove("hidden");
  hydratePhotos(s);
}
function closeSheet() { $("#sheet").classList.add("hidden"); $("#sheet").innerHTML = ""; }

function settingsSheet() {
  const s = S.settings;
  const persisted = settingsSheet.persisted;
  openSheet(`
    <div class="head"><h2>Settings</h2><button class="round" data-act="close">${ICON.close}</button></div>
    <form id="settingsform" autocomplete="off">
      <div class="card">
        <h3>Challenge</h3>
        <div class="row"><div class="field grow"><label>Start</label><input type="date" name="start" value="${s.start}" /></div>
        <div class="field grow"><label>End</label><input type="date" name="end" value="${s.end}" /></div></div>
        <div class="field"><label>Daily tasks (one per line)</label>
          <textarea name="tasks" rows="6">${esc(s.tasks.map((t) => t.label).join("\n"))}</textarea>
          <p class="help">The line with “workout” in it is the one Hevy ticks off automatically.</p></div>
      </div>
      <div class="card">
        <h3>Food & body</h3>
        <div class="row"><div class="field grow"><label>Calories / day</label><input type="number" name="kcal" value="${s.kcal}" inputmode="numeric"/></div>
        <div class="field grow"><label>Protein g / day</label><input type="number" name="protein" value="${s.protein}" inputmode="numeric"/></div></div>
        <div class="row"><div class="field grow"><label>Goal weight</label><input type="number" step="0.1" name="goalWeight" value="${esc(s.goalWeight)}" inputmode="decimal"/></div>
        <div class="field grow"><label>Unit</label><select name="unit"><option ${s.unit === "kg" ? "selected" : ""}>kg</option><option ${s.unit === "lb" ? "selected" : ""}>lb</option></select></div></div>
      </div>
      <div class="card">
        <h3>Hevy</h3>
        <div class="field"><label>Hevy API key</label><input name="hevyKey" value="${esc(s.hevyKey)}" placeholder="paste key" autocapitalize="off" spellcheck="false"/>
          <p class="help">In Hevy go to Settings → Developer (needs Hevy Pro) and copy your API key. It stays on this phone. When a workout of at least the minutes below shows up for a day, that day's workout gets ticked.</p></div>
        <div class="field"><label>Minimum workout minutes</label><input type="number" name="hevyMin" value="${s.hevyMin}" inputmode="numeric"/></div>
      </div>
      <button class="btn block" type="submit">Save</button>
    </form>
    <div class="spacer"></div>
    <div class="card">
      <h3>Reminders</h3>
      <div class="row"><div class="field grow"><label>Morning</label><input type="time" id="rmorning" value="${s.morning}"/></div>
      <div class="field grow"><label>Evening check-in</label><input type="time" id="revening" value="${s.evening}"/></div></div>
      <button class="btn ghost block" data-act="reminders">Add reminders to Calendar</button>
      <p class="help">Opens a calendar file with two daily alerts until your end date — tap <b>Add All</b>. Your phone's Calendar then sends the notifications, even when this app is closed.</p>
      <div class="spacer"></div>
      <button class="btn ghost block" data-act="badge">${s.badge ? "Streak on app icon: on" : "Show streak on app icon"}</button>
      <p class="help">Puts your current streak as a little number on the home screen icon (asks for notification permission once).</p>
    </div>
    <div class="card">
      <h3>Backup</h3>
      <p class="help" style="margin:0 0 10px">Everything lives only on this phone. Export a backup now and then (save it to Files or iCloud Drive) so nothing is lost if you switch phones.</p>
      <div class="row"><button class="btn ghost grow" data-act="export">Export</button><button class="btn ghost grow" data-act="import">Import</button></div>
      <p class="help">${persisted === true ? "Storage is protected from automatic clean-up ✓" : persisted === false ? "Tip: use it from the home screen icon so iOS keeps your data." : ""}</p>
    </div>`);
}

async function stickerSheet(d) {
  const blob = await drawSticker(d);
  const url = URL.createObjectURL(blob);
  openSheet(`
    <div class="head"><h2>Sticker</h2><button class="round" data-act="close">${ICON.close}</button></div>
    <img src="${url}" style="width:100%;border-radius:24px" alt="Day sticker" />
    <div class="spacer"></div>
    <button class="btn block" data-act="sharesticker">${ICON.share} Save sticker</button>
    <p class="help center">Or press and hold the image to save it.</p>`);
  stickerSheet.blob = blob;
  stickerSheet.date = d;
}

async function drawSticker(d) {
  await document.fonts.ready;
  const n = dayNum(d);
  const rec = S.days[d] || { done: {} };
  const W = 1080;
  const cx = 90, cy = 110, cw = W - 180;
  const TF = '44px -apple-system, "Helvetica Neue", Arial, sans-serif', LH = 56;
  const m = document.createElement("canvas").getContext("2d");
  m.font = TF;
  const wrap = (ctx, text, maxW) => {
    const words = text.split(" "); const lines = []; let line = "";
    for (const w of words) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
    if (line) lines.push(line); return lines;
  };
  const wrapped = tasks().map((t) => wrap(m, t.label, cw - 260));
  const tasksH = wrapped.reduce((a, l) => a + l.length * LH + 40, 0);
  const ch = 410 + tasksH + 110;
  const H = ch + 220;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#f7f5f1"; x.fillRect(0, 0, W, H);
  x.shadowColor = "rgba(40,30,10,0.12)"; x.shadowBlur = 50; x.shadowOffsetY = 18;
  x.fillStyle = "#fff"; x.beginPath(); x.roundRect(cx, cy, cw, ch, 60); x.fill();
  x.shadowColor = "transparent";
  x.fillStyle = "#111";
  x.font = 'italic 150px "Instrument Serif", serif';
  x.fillText("day", cx + 70, cy + 210);
  const dw = x.measureText("day ").width;
  x.font = '150px "Instrument Serif", serif';
  x.fillText(String(Math.max(n, 0)), cx + 70 + dw, cy + 210);
  x.font = '44px -apple-system, "Helvetica Neue", Arial, sans-serif';
  x.fillStyle = "#333";
  x.fillText(`${fmt(S.settings.start).toLowerCase()} → ${fmt(S.settings.end).toLowerCase()}`, cx + 72, cy + 300);
  let yy = cy + 410;
  tasks().forEach((t, i) => {
    const done = !!rec.done?.[t.id];
    x.font = TF;
    const lines = wrapped[i];
    x.strokeStyle = done ? "#111" : "#cfcac2"; x.lineWidth = 11; x.lineCap = "round"; x.lineJoin = "round";
    x.beginPath(); x.moveTo(cx + 76, yy - 14); x.lineTo(cx + 96, yy + 8); x.lineTo(cx + 136, yy - 40); x.stroke();
    x.fillStyle = done ? "#111" : "#9a968e";
    lines.forEach((l, j) => x.fillText(l, cx + 180, yy + j * LH));
    yy += lines.length * LH + 40;
  });
  x.strokeStyle = "#e6e2db"; x.lineWidth = 3;
  x.beginPath(); x.moveTo(cx + 70, cy + ch - 120); x.lineTo(cx + cw - 70, cy + ch - 120); x.stroke();
  x.fillStyle = "#111"; x.font = '34px -apple-system, "Helvetica Neue", Arial, sans-serif';
  x.fillText("LOCK IN", cx + 72, cy + ch - 58);
  const st = `🔥 ${streaks().current} DAY STREAK`;
  x.fillText(st, cx + cw - 72 - x.measureText(st).width, cy + ch - 58);
  return new Promise((r) => c.toBlob(r, "image/png"));
}

/* ================= Hevy ================= */
async function syncHevy(manual) {
  const key = S.settings.hevyKey?.trim();
  if (!key) return;
  const fetchPage = async (page) => {
    try {
      const r = await fetch(`/api/hevy?page=${page}&pageSize=10`, { headers: { "x-hevy-key": key } });
      if (r.status !== 404) return r;
    } catch {}
    return fetch(`https://api.hevyapp.com/v1/workouts?page=${page}&pageSize=10`, { headers: { "api-key": key } });
  };
  try {
    const byDay = {};
    for (let page = 1; page <= 3; page++) {
      const r = await fetchPage(page);
      if (r.status === 401 || r.status === 403) throw new Error("Hevy didn't accept that API key");
      if (!r.ok) throw new Error("Hevy sync failed (" + r.status + ")");
      const j = await r.json();
      const list = j.workouts || [];
      for (const w of list) {
        const st = new Date(w.start_time), en = new Date(w.end_time || w.start_time);
        const d = iso(st);
        const mins = Math.max(0, Math.round((en - st) / 60000));
        (byDay[d] ||= { titles: [], minutes: 0 });
        byDay[d].titles.push(w.title || "Workout");
        byDay[d].minutes += mins;
      }
      const oldest = list.length ? iso(new Date(list[list.length - 1].start_time)) : null;
      if (!list.length || page >= (j.page_count || 1) || (oldest && oldest < addDays(today(), -14))) break;
    }
    const hevyTask = tasks().find((t) => t.hevy);
    let ticked = 0;
    for (const [d, info] of Object.entries(byDay)) {
      const rec = dayRec(d);
      rec.hevy = info;
      if (hevyTask && info.minutes >= (+S.settings.hevyMin || 0) && !rec.done[hevyTask.id]) {
        rec.done[hevyTask.id] = true;
        ticked++;
      }
    }
    S.settings.lastSync = Date.now();
    await save("days", "settings");
    render();
    if (manual) toast(ticked ? `Workout ticked from Hevy 💪` : "Hevy synced");
    else if (ticked) toast("Workout ticked from Hevy 💪");
  } catch (e) {
    if (manual) toast(e.message || "Couldn't reach Hevy");
  }
}

/* ================= badge ================= */
async function updateBadge() {
  if (!S.settings.badge || !("setAppBadge" in navigator)) return;
  try {
    const { current } = streaks();
    current ? await navigator.setAppBadge(current) : await navigator.clearAppBadge();
  } catch {}
}

/* ================= backup ================= */
const blobToDataURL = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
async function exportData() {
  toast("Preparing backup…");
  const photos = {};
  for (const k of await DB.photoKeys()) photos[k] = await blobToDataURL(await DB.photo(k));
  const data = { app: "lock-in", version: 1, exported: new Date().toISOString(), state: S, photos };
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const file = new File([blob], `lock-in-backup-${today()}.json`, { type: "application/json" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
}
async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "lock-in") throw new Error();
    if (!confirm("Replace everything on this phone with this backup?")) return;
    await DB.clearPhotos();
    for (const [k, u] of Object.entries(data.photos || {})) await DB.putPhoto(k, await (await fetch(u)).blob());
    for (const k of KEYS) S[k] = data.state[k] ?? structuredClone(DEFAULTS[k]);
    S.settings = { ...DEFAULTS.settings, ...S.settings };
    await save(...KEYS);
    urlCache.clear();
    closeSheet(); render(); toast("Backup restored");
  } catch { toast("That doesn't look like a Lock In backup"); }
}

/* ================= events ================= */
document.addEventListener("click", async (e) => {
  const tab = e.target.closest("#tabbar button");
  if (tab) { UI.tab = tab.dataset.tab; if (UI.tab === "today") UI.view = null; render(); scrollTo(0, 0); return; }
  if (e.target.id === "sheet") return closeSheet();
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const a = el.dataset.act;
  const d = UI.view || today();

  switch (a) {
    case "toggle": {
      const rec = dayRec(d);
      rec.done[el.dataset.id] = !rec.done[el.dataset.id];
      if (!rec.done[el.dataset.id]) delete rec.done[el.dataset.id];
      await save("days");
      if (navigator.vibrate) navigator.vibrate(10);
      const wasFull = isFull(d);
      render();
      if (wasFull && rec.done[el.dataset.id]) toast(`Day ${dayNum(d)} complete 🎉`);
      break;
    }
    case "taskphoto": {
      const rec = dayRec(d);
      const old = rec.photos[el.dataset.id];
      if (old) {
        const u = await photoURL(old);
        openSheet(`<div class="head"><h2>Photo</h2><button class="round" data-act="close">${ICON.close}</button></div>
          <div class="viewer"><img src="${u}" /></div><div class="spacer"></div>
          <div class="row"><button class="btn ghost grow" data-act="replacetaskphoto" data-id="${el.dataset.id}">Replace</button>
          <button class="btn danger grow" data-act="deltaskphoto" data-id="${el.dataset.id}">Delete</button></div>`);
        break;
      }
      const id = await pickPhoto();
      if (id) { rec.photos[el.dataset.id] = id; await save("days"); render(); }
      break;
    }
    case "replacetaskphoto": {
      const id = await pickPhoto();
      if (!id) break;
      const rec = dayRec(d);
      await removePhoto(rec.photos[el.dataset.id]);
      rec.photos[el.dataset.id] = id;
      await save("days"); closeSheet(); render();
      break;
    }
    case "deltaskphoto": {
      const rec = dayRec(d);
      await removePhoto(rec.photos[el.dataset.id]);
      delete rec.photos[el.dataset.id];
      await save("days"); closeSheet(); render();
      break;
    }
    case "gotoday": UI.view = null; render(); break;
    case "openday": {
      if (el.dataset.date > today()) { toast(`Day ${dayNum(el.dataset.date)} — ${fmt(el.dataset.date, { weekday: "long", month: "short", day: "numeric" })}`); break; }
      UI.view = el.dataset.date === today() ? null : el.dataset.date;
      UI.tab = "today"; render(); scrollTo(0, 0);
      break;
    }
    case "settings":
      settingsSheet.persisted = await navigator.storage?.persisted?.();
      settingsSheet();
      break;
    case "close": closeSheet(); break;
    case "hevysync": toast("Syncing Hevy…"); syncHevy(true); break;
    case "sticker": stickerSheet(el.dataset.date); break;
    case "sharesticker": {
      const f = new File([stickerSheet.blob], `day-${dayNum(stickerSheet.date)}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} }
      else { const l = document.createElement("a"); l.href = URL.createObjectURL(f); l.download = f.name; l.click(); }
      break;
    }

    /* food */
    case "foodtab": UI.foodTab = el.dataset.k; render(); break;
    case "fooddate": UI.foodDate = addDays(UI.foodDate || today(), +el.dataset.n); render(); break;
    case "foodphoto": {
      const id = await pickPhoto();
      if (id) { if (UI.draftPhoto) await removePhoto(UI.draftPhoto); UI.draftPhoto = id; keepForm(render); }
      break;
    }
    case "quickfood": {
      const e2 = recentCache[+el.dataset.i];
      if (!e2) break;
      const day = UI.foodDate || today();
      const meal = $("#foodform select[name=meal]")?.value || "Snack";
      (S.food[day] ||= []).push({ id: uid(), name: e2.name, kcal: e2.kcal, protein: e2.protein, meal });
      await save("food"); render(); toast(`Added ${e2.name}`);
      break;
    }
    case "delfood": {
      const day = UI.foodDate || today();
      const item = (S.food[day] || []).find((x) => x.id === el.dataset.id);
      if (item?.photo) await removePhoto(item.photo);
      S.food[day] = (S.food[day] || []).filter((x) => x.id !== el.dataset.id);
      await save("food"); render();
      break;
    }
    case "viewphoto": {
      if (!el.dataset.photo) break;
      const u = await photoURL(el.dataset.photo);
      openSheet(`<div class="head"><h2>Meal</h2><button class="round" data-act="close">${ICON.close}</button></div><div class="viewer"><img src="${u}" /></div>`);
      break;
    }
    case "week": UI.week = addDays(UI.week || mondayOf(today()), +el.dataset.n); render(); break;
    case "copyweek": {
      const wk = UI.week || mondayOf(today());
      const prev = S.plan[addDays(wk, -7)];
      if (!prev) { toast("Nothing planned last week"); break; }
      const next = { prep: prev.prep || "" };
      for (let i = 0; i < 7; i++) if (prev[addDays(wk, i - 7)]) next[addDays(wk, i)] = { ...prev[addDays(wk, i - 7)] };
      S.plan[wk] = next; await save("plan"); render(); toast("Copied last week");
      break;
    }
    case "groc": {
      const g = S.groceries.find((x) => x.id === el.dataset.id);
      if (g) g.done = !g.done;
      await save("groceries"); render();
      break;
    }
    case "delgroc": S.groceries = S.groceries.filter((x) => x.id !== el.dataset.id); await save("groceries"); render(); break;
    case "cleargroc": S.groceries = S.groceries.filter((x) => !x.done); await save("groceries"); render(); break;

    /* progress */
    case "addprogress": {
      const id = await pickPhoto();
      if (id) { S.progress.push({ id: uid(), date: today(), photo: id }); await save("progress"); render(); toast("Progress photo saved"); }
      break;
    }
    case "viewprogress": {
      const p = S.progress.find((x) => x.id === el.dataset.id);
      if (!p) break;
      const u = await photoURL(p.photo);
      openSheet(`<div class="head"><h2>Day ${dayNum(p.date)}</h2><button class="round" data-act="close">${ICON.close}</button></div>
        <p class="muted" style="margin-top:-6px">${fmt(p.date, { weekday: "long", month: "long", day: "numeric" })}</p>
        <div class="viewer"><img src="${u}" /></div><div class="spacer"></div>
        <button class="btn danger block" data-act="delprogress" data-id="${p.id}">Delete photo</button>`);
      break;
    }
    case "delprogress": {
      if (!confirm("Delete this photo?")) break;
      const p = S.progress.find((x) => x.id === el.dataset.id);
      if (p) await removePhoto(p.photo);
      S.progress = S.progress.filter((x) => x.id !== el.dataset.id);
      await save("progress"); closeSheet(); render();
      break;
    }
    case "delweight": S.weights = S.weights.filter((x) => x.date !== el.dataset.date); await save("weights"); render(); break;

    /* settings */
    case "reminders": {
      const m = $("#rmorning").value || "08:00", ev = $("#revening").value || "20:30";
      S.settings.morning = m; S.settings.evening = ev; await save("settings");
      const start = today() > S.settings.start ? today() : S.settings.start;
      const qs = new URLSearchParams({ start, until: S.settings.end, morning: m, evening: ev });
      location.href = `/api/reminders?${qs}`;
      break;
    }
    case "badge": {
      if (!("setAppBadge" in navigator)) { toast("Add this app to your home screen first"); break; }
      if (!S.settings.badge && "Notification" in window && Notification.permission !== "granted") {
        const p = await Notification.requestPermission();
        if (p !== "granted") { toast("Notifications weren't allowed"); break; }
      }
      S.settings.badge = !S.settings.badge;
      await save("settings");
      if (!S.settings.badge) navigator.clearAppBadge?.();
      updateBadge(); settingsSheet();
      break;
    }
    case "export": exportData(); break;
    case "import": {
      const input = $("#importpick");
      input.value = "";
      input.onchange = () => input.files[0] && importData(input.files[0]);
      input.click();
      break;
    }
  }
});

// keep typed values in the add-food form when re-rendering for a photo
function keepForm(fn) {
  const f = $("#foodform");
  const vals = f ? Object.fromEntries(new FormData(f)) : {};
  fn();
  const g = $("#foodform");
  if (g) for (const [k, v] of Object.entries(vals)) if (g.elements[k]) g.elements[k].value = v;
}

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const v = Object.fromEntries(new FormData(f));
  if (f.id === "foodform") {
    if (!v.name.trim()) return;
    const day = UI.foodDate || today();
    (S.food[day] ||= []).push({ id: uid(), name: v.name.trim(), kcal: +v.kcal || 0, protein: +v.protein || 0, meal: v.meal, photo: UI.draftPhoto || undefined });
    UI.draftPhoto = null;
    await save("food"); render(); toast("Logged");
  }
  if (f.id === "grocform") {
    const items = (v.text || "").split(",").map((s) => s.trim()).filter(Boolean);
    items.forEach((text) => S.groceries.push({ id: uid(), text, done: false }));
    await save("groceries"); render();
    $("#grocform input")?.focus();
  }
  if (f.id === "weightform") {
    const val = parseFloat(v.value);
    if (!val) return;
    const d = today();
    S.weights = S.weights.filter((x) => x.date !== d).concat({ date: d, value: val });
    await save("weights"); render(); toast("Weight logged");
  }
  if (f.id === "settingsform") {
    const s = S.settings;
    const oldTasks = s.tasks;
    if (v.start) s.start = v.start;
    if (v.end && v.end >= s.start) s.end = v.end;
    const lines = (v.tasks || "").split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length) {
      s.tasks = lines.map((label, i) => {
        const prev = oldTasks.find((t) => t.label === label) || oldTasks[i];
        return { id: prev?.id || "t_" + uid(), label, hevy: /work ?out|lift|gym|train/i.test(label) };
      });
      const firstHevy = s.tasks.findIndex((t) => t.hevy);
      s.tasks.forEach((t, i) => (t.hevy = i === firstHevy));
    }
    s.kcal = +v.kcal || 0;
    s.protein = +v.protein || 0;
    s.goalWeight = v.goalWeight;
    s.unit = v.unit;
    const keyChanged = (v.hevyKey || "").trim() !== s.hevyKey;
    s.hevyKey = (v.hevyKey || "").trim();
    s.hevyMin = +v.hevyMin || 0;
    await save("settings");
    closeSheet(); render(); toast("Saved");
    if (keyChanged && s.hevyKey) syncHevy(true);
  }
});

// meal plan inputs save as you type (no re-render, so the keyboard stays open)
let planTimer;
document.addEventListener("input", (e) => {
  const path = e.target.dataset?.plan;
  if (!path) return;
  const wk = UI.week || mondayOf(today());
  const plan = (S.plan[wk] ||= {});
  if (path === "prep") plan.prep = e.target.value;
  else { const [day, slot] = path.split("."); (plan[day] ||= {})[slot] = e.target.value; }
  clearTimeout(planTimer);
  planTimer = setTimeout(() => save("plan"), 400);
});

/* ================= boot ================= */
let lastDay = today();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (today() !== lastDay) { lastDay = today(); UI.view = null; UI.foodDate = null; }
  render();
  syncHevy(false);
});

(async () => {
  await load();
  navigator.storage?.persist?.();
  render();
  syncHevy(false);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
