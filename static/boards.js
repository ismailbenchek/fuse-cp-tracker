// The Trading and Outreach boards: everything needed to show them, and nothing that changes them.
// The app loads this before app.js; the shared page (share.js) loads it alone.
const state = {
  view: null,
  trading: null,
  tradingFilter: "all",
  tradingShown: null,
  tradingPinned: null,
  theme: document.documentElement.classList.contains("newyear") ? "newyear" : document.documentElement.classList.contains("dark") ? "dark" : "light",
  meetingWhen: "all",
  outreach: null,
  outreachFilter: "all",
  outreachCompany: "",
  outreachFindPri: "all",
  pipeline: null,
  pipelineOpen: null, // id of the card shown in the drawer
  pipelineAll: false, // the first column holds hundreds of companies; show the top of it until asked
  hideNaughty: localStorage.getItem("week.hideNaughty") === "1",
  pipelineEnter: false,
  pipelineMoved: false,
  pipelineShown: [],
  logos: null,
};
// The shared page: no buttons that act on a card.
const READ_ONLY = document.documentElement.hasAttribute("data-share");
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hhmm = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) {
    const txt = await r.text();
    alert(`${method} ${path} failed: ${txt}`);
    throw new Error(txt);
  }
  return r.status === 204 ? null : r.json();
}

// ---- trading -----------------------------------------------------------------

// Five choices instead of seven: each one is a colour on the cards.
const TRADING_GROUPS = [
  ["all", "All", null],
  ["owe", "On us", ["owe"]],
  ["chase", "Chase", ["chase"]],
  ["waiting", "On them", ["waiting", "hold"]],
  ["meeting", "Meetings", ["meeting"]],
  ["dropped", "Dropped", []],
];
const OWNERS = ["Isma", "Sean", "Elli", "Manu", "Kali"];
const MARKETS = [["all", "All countries"], ["UK", "🇬🇧 UK"], ["IE", "🇮🇪 Ireland"], ["ES", "🇪🇸 Spain"]];
// Target companies carry no country yet; they are UK prospects.
const inMarket = (c, m) => m === "all" || (c.markets ?? ["UK"]).includes(m);
// A card nobody has claimed is Ismail's. Target companies (no owner yet) show only under "All".
const ownedBy = (c, who) => who === "all" || (c.source !== "outreach" && (c.owner || "Ismail").slice(0, 4) === who);
// Dropped counterparties live in their own view so the live columns keep the width.
const isDropped = (c) => c.stage === "Dropped" || c.column === "Dropped";
const PRIORITY_TITLE = { S: "S-tier: must land", A: "Priority A", B: "Priority B", C: "Priority C" };
const priorityHtml = (p) => (p ? `<span class="ctier t-${p}" title="${PRIORITY_TITLE[p]}">${p}</span>` : "");
// Purple belongs to the meeting pill alone; a card's border only ever says whose move it is.
const tone = (c) => (c.level === "meeting" ? (c.on_us ? "owe" : "waiting") : c.level);
const LEVEL_LABEL = { meeting: "Meeting", owe: "On us", chase: "Chase", waiting: "On them", hold: "✋ Hold" };
// Midnight means the day is known but not the time.
const dayTime = (iso) => `${new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${hhmm(iso) === "00:00" ? "" : ` ${hhmm(iso)}`}`;
const shortDate = (iso) => new Date(iso + "T00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

let tradingPoll = null;
const onBoard = () => true;
const MEETING_WHEN = [["all", "All"], ["past", "Past"], ["today", "Today"], ["tomorrow", "Tomorrow"], ["future", "Future"]];
// Dates come from the server as local ISO days, so the filter rolls over with the board at midnight.
const localDay = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const meetingWhen = (iso) => {
  const day = localDay(new Date(iso)), today = localDay(new Date());
  const label = day === today ? "Today" : day === localDay(new Date(Date.now() + 86400000)) ? "Tmrw" : new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
  return hhmm(iso) === "00:00" ? label : `${label} ${hhmm(iso)}`;
};
const lastMet = (c) => (c.meeting_dates ?? []).filter((d) => d <= localDay(new Date())).at(-1);
const metWhen = (c, when) => {
  const dates = c.meeting_dates ?? [], today = localDay(new Date()), tomorrow = localDay(new Date(Date.now() + 86400000));
  return when === "past" ? dates.some((d) => d < today) : when === "today" ? dates.includes(today) : when === "tomorrow" ? dates.includes(tomorrow) : when === "future" ? dates.some((d) => d >= tomorrow) : dates.length > 0;
};
async function loadTrading() {
  if (onBoard()) {
    [state.trading, state.outreach, state.pipeline] = await Promise.all(["trading", "outreach", "pipeline"].map((b) => api("GET", `/api/${b}`)));
    if (!state.logos) api("GET", "/api/logos").then((logos) => { state.logos = logos; renderPipeline(); });
    // The Status tab is this board for showing others: same cards, no terms and no red flags.
    if (state.view === "status") [state.trading.cards, state.pipeline.cards].forEach((cards) => cards.forEach((c) => { c.terms = ""; c.flag = ""; }));
  } else {
    state.trading = await api("GET", "/api/trading");
  }
  // A card that changed column glides there; an ordinary refresh just repaints.
  if (state.pipelineMoved && document.startViewTransition) document.startViewTransition(renderTrading);
  else renderTrading();
  state.pipelineMoved = false;
  clearTimeout(tradingPoll);
  if (state.trading.refresh.running) tradingPoll = setTimeout(loadTrading, 10_000);
}

function levelDetail(c) {
  if (c.level === "meeting") return dayTime(c.meeting.start);
  if (c.level === "owe") {
    if (c.days_waiting != null) return c.days_waiting === 0 ? "since today" : `${c.days_waiting}d waiting`;
    return c.days_overdue > 0 ? `${c.days_overdue}d overdue` : "due today";
  }
  if (c.level === "chase") return c.awaiting === "review" ? `docs sent ${c.days_silent}d ago` : `${c.days_silent}d no reply`;
  if (c.level === "waiting" && c.chase_on) return `${c.awaiting === "review" ? "reviewing docs" : "sent"} · chase ${shortDate(c.chase_on)}`;
  return "";
}

const badgeHtml = (c) => (c.badge ? `<span class="badge">${esc(c.badge)}</span>` : "");
const ownerHtml = (c) => (c.owner ? `<span class="owner" title="run by ${esc(c.owner)}">${esc(c.owner.slice(0, 4))}</span>` : "");
function tradingCardHtml(c) {
  return `<article class="tcard lv-${tone(c)}${c.trading ? " trading" : ""} ${c.key === state.tradingShown ? "sel" : ""} ${c.key === state.tradingPinned ? "pin" : ""}" data-key="${esc(c.key)}" tabindex="0">
    <header>
      <div class="tname">${c.today_prio ? `<span class="prio" title="today's priority">${c.today_prio}</span>` : ""}${esc(c.name)}${badgeHtml(c)}${ownerHtml(c)}${c.flag ? `<span class="flag">${esc(c.flag)}</span>` : ""}</div>
      <span class="lvl">${LEVEL_LABEL[c.level]}</span>
    </header>
    ${c.today_note ? `<div class="tnote">${esc(c.today_note)}</div>` : ""}
  </article>`;
}

// The record pane on the right: the card under the pointer, or the one clicked to hold it there.
function renderTradingPane() {
  const b = state.trading;
  const c = b.cards.find((x) => x.key === state.tradingShown);
  document.querySelectorAll("#tCards .tcard").forEach((el) => {
    el.classList.toggle("sel", el.dataset.key === state.tradingShown);
    el.classList.toggle("pin", el.dataset.key === state.tradingPinned);
  });
  const meetings = b.meetings.map((m) =>
    `<li><span class="t">${dayTime(m.start)}</span><span class="s">${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.summary)}</a>` : esc(m.summary)}
      <small>${esc(m.name)}${m.in_calendar ? "" : ` · <em>not in your calendar</em>`}</small></span></li>`).join("")
    || `<li class="empty">no counterparty meetings in the next 7 days</li>`;
  const upcoming = `<div class="pane-sec"><h2>Meetings · next 7 days</h2><ol class="tmeet">${meetings}</ol></div>`;
  $("#tPane").innerHTML = (c ? tradingRecordHtml(c) : "") + upcoming;
}

function tradingRecordHtml(c) {
  const b = state.trading;
  const detail = levelDetail(c);
  const steps = b.stages.map((_, i) => `<i class="${i <= c.stage_index ? "on" : ""}"></i>`).join("");
  const due = c.due ? `<span class="due ${c.days_overdue >= 0 ? "late" : ""}">due ${shortDate(c.due)}</span>` : "";
  const meeting = c.meeting && c.level !== "meeting" ? `<span class="due">meets ${dayTime(c.meeting.start)}</span>` : "";
  const links = [
    c.thread_url ? `<a href="${esc(c.thread_url)}" target="_blank" rel="noopener">Email ↗</a>` : "",
    c.notion_url ? `<a href="${esc(c.notion_url)}" target="_blank" rel="noopener">Notion ↗</a>` : "",
    c.meeting?.url ? `<a href="${esc(c.meeting.url)}" target="_blank" rel="noopener">Calendar ↗</a>` : "",
    ...c.calls.map((n) => `<a href="${esc(n.url)}" target="_blank" rel="noopener" title="${esc(n.title)}">Call ${shortDate(n.on)} ↗</a>`),
  ].join("");
  return `<div class="pane-card lv-${tone(c)}${c.trading ? " trading" : ""}" data-key="${esc(c.key)}">
    <div class="pane-head">
      <div><div class="pane-name">${esc(c.name)}${badgeHtml(c)}${priorityHtml(c.priority)}${ownerHtml(c)}</div><div class="pane-kind">${esc(c.kind)}${c.flag ? ` <span class="flag">${esc(c.flag)}</span>` : ""}</div>${c.terms ? `<div class="pane-terms">${esc(c.terms)}</div>` : ""}</div>
      <span class="lvl">${LEVEL_LABEL[c.level]}${detail ? ` · ${esc(detail)}` : ""}</span>
    </div>
    ${c.today_note ? `<div class="pane-today"><span class="prio">${c.today_prio}</span>${esc(c.today_note)}</div>` : ""}
    <div class="stagebar"><span class="steps">${steps}</span><span>${esc(c.stage)}</span></div>
    ${c.next_action ? `<div class="next"><b>Next</b><span>${esc(c.next_action)}</span>${due}${meeting}</div>` : ""}
    ${READ_ONLY ? "" : `<div class="pane-actions">
      ${c.ball_with === "us" ? `<button data-tact="sent" class="primary" title="done on our side: ball goes to them">✓ Sent, ball with them</button>` : ""}
      ${c.stage === "Dropped" ? `<button data-tact="restore" title="back onto the board as Responded">Restore</button>` : `<button data-tact="drop" title="move to Dropped">Drop</button>`}
      <button data-tact="priority" class="urg ${c.priority ? "u1" : ""}" title="priority: click to cycle S, A, B, C, none">${c.priority ? `priority ${c.priority}` : "set priority"}</button>
      <button data-tact="terms" title="latest terms on the table, one line">terms</button>
    </div>`}
    ${c.bullets.length ? `<h2>Where it stands</h2><ul class="bul">${c.bullets.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${c.contacts ? `<h2>People</h2><p class="pane-who">${esc(c.contacts)}</p>` : ""}
    ${links ? `<div class="tlinks">${links}</div>` : ""}
  </div>`;
}

function renderTrading() {
  const b = state.trading;
  if (!b) return;
  const r = b.refresh;
  $("#tRefresh").className = `trefresh ${r.running ? "running" : r.last_error ? "err" : ""}`;
  $("#tRefresh").innerHTML = READ_ONLY ? `Ismail's trading board, read-only${r.last_run ? ` · updated ${dayTime(r.last_run)}` : ""}`
    : (r.running ? "Refreshing from email…"
    : r.last_error ? `Email refresh failed: ${esc(r.last_error)}`
    : r.last_run ? `Last refreshed ${dayTime(r.last_run)}` : "Not yet refreshed")
    + (r.running ? "" : ` <button data-trefresh class="ghost">↻ refresh</button>`);
  const o = b.outreach;
  const live = b.pipeline.Live, onboarding = b.cards.length - live - b.pipeline.Target;
  $("#tMoreSummary").textContent = `Pipeline, meetings and outreach · ${b.meetings.length} meeting${b.meetings.length === 1 ? "" : "s"} in 7 days · ${live} live · ${onboarding} onboarding`
    + (o ? ` · ${o.contacted} outreach sent, ${o.replied} replied` : "");

  const total = b.cards.length || 1;
  $("#tPipe").innerHTML = b.stages.map((s, i) =>
    `<div class="seg-p s${i}" style="flex:${Math.max(b.pipeline[s], 0.6)}" title="${s}: ${b.pipeline[s]}"><b>${b.pipeline[s]}</b><span>${s}</span></div>`).join("");
  $("#tPipeMeta").textContent = `${b.cards.length} counterparties · ${Math.round((live / total) * 100)}% live`;

  $("#tMeetMeta").textContent = b.calendar_error ? `calendar: ${b.calendar_error}` : "";
  $("#tMeetings").innerHTML = b.meetings.map((m) =>
    `<li><span class="t">${dayTime(m.start)}</span><span class="s">${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.summary)}</a>` : esc(m.summary)}
      <small>${esc(m.name)}${m.in_calendar ? "" : ` · <em>not in your calendar</em>`}</small></span></li>`).join("")
    || `<li class="empty">no counterparty meetings in the next 7 days</li>`;

  $("#tOutMeta").textContent = o ? `${o.to_contact} still to contact` : "";
  $("#tOutreach").innerHTML = !o ? `<div class="empty">Outreach Tracker.xlsx not found</div>` :
    `<div class="obar">${Object.entries(o.by_status).map(([s, n]) => `<span class="ost" data-s="${esc(s)}"><b>${n}</b> ${esc(s)}</span>`).join("")}</div>` +
    (o.overdue.length
      ? `<div class="ochase"><b>${o.overdue.length} follow-up${o.overdue.length > 1 ? "s" : ""} due</b>${o.overdue.slice(0, 6).map((p) => `<span>${esc(p.person)} · ${esc(p.company)} · last ${shortDate(p.last_touch)}</span>`).join("")}</div>`
      : `<div class="empty">no follow-ups due</div>`);

  const board = onBoard() && state.pipeline;
  // On the board a meeting is a badge on the card, whatever else the card is waiting for.
  // Targets nobody has written to yet are a list, not work in flight: they show under All (and Dropped), never under a state.
  const inGroup = (c, levels, group) => ownedBy(c, state.tradingOwner ?? "all") && inMarket(c, state.tradingMarket ?? "all") && (group === "dropped" ? isDropped(c)
    : group === "meeting" ? !isDropped(c) && c.source !== "outreach" && metWhen(c, state.meetingWhen)
    : !isDropped(c) && (!levels || (c.source !== "outreach" && (levels.includes(c.level) || (group === "waiting" && !!c.on_them)))));
  const pool = board ? state.pipeline.cards : b.cards;
  const segment = (attr, key, on, inner) => `<button ${attr}="${key}" class="${on ? "on" : ""}" aria-pressed="${on}">${inner}</button>`;
  $("#tFilter").className = "ttools";
  $("#tFilter").innerHTML =
    `<div class="seg" role="group" aria-label="Show">${TRADING_GROUPS.map(([k, label, levels]) =>
      segment("data-tfilter", k, state.tradingFilter === k,
        `${levels ? `<i class="lv-${k}"></i>` : ""}${label} <span>${pool.filter((c) => inGroup(c, levels, k)).length}</span>`)).join("")}</div>
    <div class="seg" role="group" aria-label="Owner">${[["all", "Everyone"], ...OWNERS.map((o) => [o, o])].map(([k, label]) =>
      segment("data-towner", k, (state.tradingOwner ?? "all") === k, label)).join("")}</div>
    <div class="seg" role="group" aria-label="Country">${MARKETS.map(([k, label]) =>
      segment("data-tmarket", k, (state.tradingMarket ?? "all") === k, label)).join("")}</div>
    ${state.tradingFilter === "meeting" ? `<div class="seg" role="group" aria-label="When">${MEETING_WHEN.map(([k, label]) =>
      segment("data-twhen", k, state.meetingWhen === k, `${label} <span>${pool.filter((c) => ownedBy(c, state.tradingOwner ?? "all") && inMarket(c, state.tradingMarket ?? "all") && !isDropped(c) && c.source !== "outreach" && metWhen(c, k)).length}</span>`)).join("")}</div>` : ""}
    ${board ? `<div class="seg">${segment("data-tnaughty", "1", state.hideNaughty, "Hide Naughty List")}</div>` : ""}`;
  const [group, , levels] = TRADING_GROUPS.find(([k]) => k === state.tradingFilter) ?? TRADING_GROUPS[0];
  $("#viewTrading .tboard").classList.toggle("hidden", !!board);
  $("#pBoard").classList.toggle("hidden", !board);
  if (board) return renderPipeline(state.pipeline.cards.filter((c) => inGroup(c, levels, group)));
  renderPipelineDrawer();
  const shown = b.cards.filter((c) => inGroup(c, levels, group));
  if (!shown.some((c) => c.key === state.tradingPinned)) state.tradingPinned = null;
  if (!shown.some((c) => c.key === state.tradingShown)) state.tradingShown = state.tradingPinned ?? shown[0]?.key ?? null;
  const cards = (list) => list.map((c) => tradingCardHtml(c)).join("");
  $("#tCards").innerHTML = !shown.length ? `<div class="empty">nothing here</div>`
    : cards(shown);
  renderTradingPane();
}

// ---- NDA ---------------------------------------------------------------------

// Every counterparty past the Naughty List, by where its NDA stands. Nothing else on the card.
const NDA_COLUMNS = [["none", "No NDA yet"], ["issued", "NDA ping pong"], ["signed", "One way signed"], ["countersigned", "Signed & countersigned"]];
// In the ping pong column: ping = we sent the last draft, so it is on them; pong = they sent it back, so it is on us.
const ndaWithLabel = (c) => c.nda_with === "us" ? "On us" : "On them";
async function loadNda() {
  state.pipeline = await api("GET", "/api/pipeline");
  if (!state.logos) api("GET", "/api/logos").then((logos) => { state.logos = logos; renderNda(); });
  renderNda();
}
function renderNda() {
  if (!state.pipeline) return;
  const el = $("#nBoard");
  const cards = state.pipeline.cards.filter((c) => c.source === "trading" && c.column !== "The Naughty List" && c.column !== "Dropped");
  const scrolled = Object.fromEntries([...el.querySelectorAll(".pcol")].map((col) => [col.dataset.ncol, col.querySelector(".pcol-body").scrollTop]));
  el.innerHTML = NDA_COLUMNS.map(([key, label]) => {
    const done = key === "countersigned";
    // On us first: those are the ones to act on.
    const inCol = cards.filter((c) => c.nda === key).sort((x, y) => (x.nda_with === "us" ? 0 : 1) - (y.nda_with === "us" ? 0 : 1) || x.name.localeCompare(y.name));
    return `<section class="pcol" data-ncol="${key}">
      <header><h2>${label}</h2><span>${inCol.length}</span></header>
      <div class="pcol-body">${inCol.map((c) => `<article class="pcard ncard ${done ? "trading" : c.nda_with === "us" ? "lv-owe" : "lv-waiting"}" data-ncard="${esc(c.key)}" title="${esc(c.nda_evidence || "No evidence recorded yet")}" ${READ_ONLY ? "" : `draggable="true"`}>
        ${logoHtml(c.name)}<div><div class="pname">${esc(c.name)}</div></div>
        ${done ? "" : `<span class="nwith">${ndaWithLabel(c)}</span>`}
      </article>`).join("") || `<div class="empty">nothing here</div>`}</div>
    </section>`;
  }).join("");
  el.querySelectorAll(".pcol").forEach((col) => { col.querySelector(".pcol-body").scrollTop = scrolled[col.dataset.ncol] ?? 0; });
}
async function patchNda(key, changes) {
  await api("PATCH", `/api/trading/cards/${key}`, changes);
  loadNda();
}
let ndaDragged = null;
$("#nBoard").addEventListener("dragstart", (e) => { ndaDragged = e.target.closest("[data-ncard]")?.dataset.ncard ?? null; });
$("#nBoard").addEventListener("dragover", (e) => { if (ndaDragged && e.target.closest("[data-ncol]")) e.preventDefault(); });
$("#nBoard").addEventListener("drop", (e) => {
  const col = e.target.closest("[data-ncol]");
  if (!ndaDragged || !col) return;
  e.preventDefault();
  patchNda(ndaDragged, { nda: col.dataset.ncol });
  ndaDragged = null;
});

// Preview on hover after a short rest, so sweeping across cards on the way to the pane changes nothing.
let tradingHoverTimer = null;
$("#tCards").addEventListener("mouseover", (e) => {
  const card = e.target.closest(".tcard");
  clearTimeout(tradingHoverTimer);
  if (!card || state.tradingPinned || card.dataset.key === state.tradingShown) return;
  tradingHoverTimer = setTimeout(() => { state.tradingShown = card.dataset.key; renderTradingPane(); }, 110);
});
$("#tCards").addEventListener("mouseleave", () => clearTimeout(tradingHoverTimer));
function pinTradingCard(key) {
  state.tradingPinned = state.tradingPinned === key ? null : key;
  state.tradingShown = key;
  renderTradingPane();
}
$("#tCards").addEventListener("keydown", (e) => {
  const card = e.target.closest(".tcard");
  if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pinTradingCard(card.dataset.key); }
});

// ---- board -------------------------------------------------------------------

// Every counterparty and target company in one pipeline, left to right. Cards keep the Trading colours.
const PIPELINE_CAP = 30;
const initials = (name) => name.replace(/\(.*?\)/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const logoHtml = (name) => `<span class="plogo">${state.logos?.[name] ? `<img src="${state.logos[name]}" alt="">` : esc(initials(name))}</span>`;
const tradingCard = (c) => c.source === "trading" ? state.trading.cards.find((x) => x.key === c.key) : null;
const COMPANY_TIER_TITLE = { A: "Tier A: most likely to trade", B: "Tier B: could trade", C: "Tier C: least likely to trade" };
const PERSON_TIER_TITLE = { 1: "Tier 1: C-level or MD", 2: "Tier 2: Head or Director", 3: "Tier 3: VP or Manager", 4: "Tier 4: Associate or unknown" };
const companyTierHtml = (tier) => `<span class="ctier t-${tier}" title="${COMPANY_TIER_TITLE[tier]}">${tier}</span>`;
const personTierHtml = (tier) => `<span class="ptier t-${tier}" title="${PERSON_TIER_TITLE[tier]}">T${tier}</span>`;
const linkedinSearch = (name) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${name} power gas trading origination`)}`;

function pipelineCardHtml(c, i) {
  const t = tradingCard(c);
  // Terms on the table say more than "waiting"; the meeting badge carries the time, so a card at the "meeting" level does not repeat it.
  const detail = t ? (c.terms || levelDetail(t)) : c.detail;
  // Always the purple pill, top right — upcoming time, or "met …" for past-only cards in Meetings.
  const meetingDot = c.meeting
    ? `<span class="pdot${localDay(new Date(c.meeting)) === localDay(new Date()) ? " now" : ""}"><em>${meetingWhen(c.meeting)}</em><i></i></span>`
    : (state.tradingFilter === "meeting" && lastMet(c) ? `<span class="pdot"><em>met ${shortDate(lastMet(c))}</em><i></i></span>` : "");
  const label = t ? c.label : "";
  const corner = label || meetingDot ? `<span class="pcorner">${label ? `<span class="plabel">${esc(label)}</span>` : ""}${meetingDot}</span>` : "";
  const tags = [t?.flag ? `<span class="flag">${esc(t.flag)}</span>` : ""].join("");
  // The first column is a ranked list, not work in flight: name and grade only.
  if (c.column === "The Naughty List") return `<article class="pcard plain${c.red ? " red" : ""} ${c.id === state.pipelineOpen ? "sel" : ""}" ${state.view === "status" ? "" : `data-pcard="${esc(c.id)}"`} tabindex="0"
      ${READ_ONLY ? "" : `draggable="true"`} style="--i:${Math.min(i, 14)}">
    ${logoHtml(c.name)}<div><div class="pname">${esc(c.name)}${state.view === "status" ? "" : priorityHtml(c.priority)}</div></div>
  </article>`;
  // Status is for showing others: who, whose move (the colour) and when we speak, nothing else.
  if (state.view === "status") return `<article class="pcard lv-${tone(c)}" style="--i:${Math.min(i, 14)}">
    ${logoHtml(c.name)}${meetingDot}
    <div><div class="pname">${esc(c.name)}</div>${c.meeting ? `<div class="pwho call"><b>Call</b> ${esc(dayTime(c.meeting))}</div>` : ""}</div>
  </article>`;
  return `<article class="pcard lv-${tone(c)}${t?.trading ? " trading" : ""}${c.red ? " red" : ""} ${c.id === state.pipelineOpen ? "sel" : ""}" data-pcard="${esc(c.id)}" tabindex="0"
      ${t && !READ_ONLY ? `draggable="true"` : ""} style="--i:${Math.min(i, 14)}${t ? `;view-transition-name:p-${c.key}` : ""}">
    ${logoHtml(c.name)}${corner}
    <div>
      <div class="pname">${esc(c.name)}${priorityHtml(c.priority)}${t ? badgeHtml(t) : ""}</div>
      ${t
        ? `${c.level === "meeting" ? `<div class="pwho call"><b>Call</b> ${esc(dayTime(c.meeting))}</div>` : c.tag ? `<div class="pwho">${esc(c.tag)}</div>` : ""}${c.figure ? `<div class="pfigure">${esc(c.figure)}</div>` : ""}`
        : `<div class="pmeta"><b>${esc(LEVEL_LABEL[c.level])}</b>${detail ? ` · ${esc(detail)}` : ""}</div>`}
      ${tags ? `<div class="ptags">${tags}</div>` : ""}
    </div>
  </article>`;
}

function renderPipeline(shown = null) {
  if (!onBoard() || !state.pipeline) return;
  if (shown) state.pipelineShown = shown;
  const el = $("#pBoard");
  el.classList.toggle("enter", state.pipelineEnter);
  state.pipelineEnter = false;
  const columns = state.pipeline.columns.filter((col) => (col === "Dropped") === (state.tradingFilter === "dropped") && !(state.hideNaughty && col === "The Naughty List"));
  // Repaints happen under the reader (polls, drawer actions, drags): every column keeps its scroll position.
  const scrolled = Object.fromEntries([...el.querySelectorAll(".pcol")].map((col) => [col.dataset.pcol, col.querySelector(".pcol-body").scrollTop]));
  const across = el.scrollLeft;
  el.innerHTML = columns.map((column) => {
    const all = state.pipelineShown.filter((c) => c.column === column);
    const cards = state.pipelineAll || column !== "The Naughty List" ? all : all.slice(0, PIPELINE_CAP);
    return `<section class="pcol" data-pcol="${esc(column)}">
      <header><h2>${esc(column)}</h2><span>${all.length}</span></header>
      <div class="pcol-body">${cards.map(pipelineCardHtml).join("") || `<div class="empty">nothing here</div>`}
        ${all.length > cards.length ? `<button class="ghost" data-pmore>show all ${all.length}</button>` : ""}
      </div>
    </section>`;
  }).join("");
  el.scrollLeft = across;
  el.querySelectorAll(".pcol").forEach((col) => { col.querySelector(".pcol-body").scrollTop = scrolled[col.dataset.pcol] ?? 0; });
  renderPipelineDrawer();
}

// The record slides in over the board, so the columns keep their place.
function renderPipelineDrawer() {
  const c = onBoard() ? state.pipeline?.cards.find((x) => x.id === state.pipelineOpen) : null;
  $("#pDrawer").classList.toggle("open", !!c);
  $("#pScrim").classList.toggle("on", !!c);
  document.querySelectorAll("#pBoard .pcard").forEach((el) => el.classList.toggle("sel", el.dataset.pcard === state.pipelineOpen));
  if (!c) return;
  const close = `<button class="ghost pclose" data-pclose aria-label="close">✕</button>`;
  const t = tradingCard(c);
  if (t) return ($("#pDrawer").innerHTML = close + tradingRecordHtml(t));
  const company = state.outreach.companies.find((x) => x.name === c.name);
  const people = state.outreach.people.filter((p) => p.company === c.name);
  const search = linkedinSearch(c.name);
  $("#pDrawer").innerHTML = `${close}<div class="pane-card lv-${tone(c)}">
    <div class="pane-head">
      <div class="phead">${logoHtml(c.name)}<div><div class="pane-name">${esc(c.name)}</div>
        <div class="pane-kind">${esc([c.kind, company?.hq].filter(Boolean).join(" · "))}</div></div></div>
      <span class="lvl">${esc(LEVEL_LABEL[c.level])}${c.detail ? ` · ${esc(c.detail)}` : ""}</span>
    </div>
    ${company?.why_target ? `<h2>Why target</h2><p class="pane-who">${esc(company.why_target)}</p>` : ""}
    <h2>People</h2>
    ${people.length ? peopleListHtml(people) : `<p class="pane-who">Nobody found yet.</p>`}
    <div class="tlinks"><a href="${search}" target="_blank" rel="noopener">Search LinkedIn ↗</a>
      ${company?.website ? `<a href="${esc(company.website)}" target="_blank" rel="noopener">Website ↗</a>` : ""}
      ${READ_ONLY ? "" : `<button data-ptarget="${c.column === "Dropped" ? "restore" : "drop"}" data-tname="${esc(c.name)}">${c.column === "Dropped" ? "Restore" : "Drop"}</button>`}</div>
  </div>`;
}
function peopleListHtml(people) {
  return `<ul class="ppeople">${people.map((p) => `<li class="lv-${OUTREACH_COLOUR[p.level]}">
    <div><b>${personTierHtml(p.tier)}${p.linkedin_url ? `<a href="${esc(p.linkedin_url)}" target="_blank" rel="noopener">${esc(p.person)} ↗</a>` : esc(p.person)}</b><small>${esc(p.title)}</small></div>
    <span class="lvl">${OUTREACH_LABEL[p.level]}</span></li>`).join("")}</ul>`;
}
function openPipelineCard(id) {
  const c = state.pipeline.cards.find((x) => x.id === id);
  state.pipelineOpen = state.pipelineOpen === id ? null : id;
  renderPipelineDrawer();
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.pipelineOpen) openPipelineCard(state.pipelineOpen);
  const card = e.target.closest?.(".pcard");
  if (card && !e.target.closest("a") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPipelineCard(card.dataset.pcard); }
});

// ---- outreach ----------------------------------------------------------------

const OUTREACH_LABEL = { replied: "Replied", due: "Follow up now", todo: "To contact", waiting: "Sent", won: "In Trading", closed: "Closed" };
const OUTREACH_COLOUR = { replied: "meeting", due: "owe", todo: "move", waiting: "waiting", won: "steady", closed: "cold" };
const RATING_CLASS = { high: "hi", "medium-high": "hi", medium: "mid", "low-medium": "lo", low: "lo" };

async function loadOutreach() {
  state.outreach = await api("GET", "/api/outreach");
  renderOutreach();
}

function outreachCardHtml(p) {
  const detail = p.level === "waiting" && p.follow_up_on ? `follow up ${shortDate(p.follow_up_on)}`
    : p.level === "due" ? (p.touches_left > 0 ? `touch ${p.touches + 1} of 4` : "4 touches: park?")
    : p.level === "replied" || p.level === "closed" ? p.status.toLowerCase() : "";
  const rating = (label, v) => v ? `<span class="rate ${RATING_CLASS[v.toLowerCase()] || ""}">${label} <b>${esc(v)}</b></span>` : "";
  const acts = READ_ONLY ? [] : {
    todo: [["sent", "✓ sent"]],
    waiting: [["followed_up", "✓ followed up"], ["replied", "replied"], ["parked", "park"], ["undo_touch", "↩ undo"]],
    due: [["followed_up", "✓ followed up"], ["replied", "replied"], ["parked", "park"], ["undo_touch", "↩ undo"]],
    replied: [["call_booked", "call booked"], ["promote", "→ Trading"], ["not_interested", "not interested"]],
    won: [],
    closed: [["reopen", "reopen"]],
  }[p.level];
  return `<article class="tcard ocard lv-${OUTREACH_COLOUR[p.level]}" data-pid="${p.id}">
    <header>
      <div class="tname"><span class="oname">${personTierHtml(p.tier)}${esc(p.person)}</span><span class="kind">${esc(p.company)}${p.company_tier ? companyTierHtml(p.company_tier) : ""}</span></div>
      <span class="lvl">${OUTREACH_LABEL[p.level]}</span>
    </header>
    <div class="otitle">${esc(p.title)}</div>
    <div class="ochips">
      ${detail ? `<span class="when">${esc(detail)}</span>` : ""}
      ${p.role_type ? `<span class="role">${esc(p.role_type)}</span>` : ""}
      ${rating("useful", p.usefulness)}${rating("reply", p.reply_likelihood)}
      ${p.degree ? `<span class="rate">${esc(p.degree)}</span>` : ""}
    </div>
    ${p.hook ? `<div class="next"><b>Hook</b><span>${esc(p.hook)}</span></div>` : ""}
    <ul class="bul">
      ${p.story ? `<li>${esc(p.story)}</li>` : ""}
      ${p.shared_background ? `<li><b>In common:</b> ${esc(p.shared_background)}</li>` : ""}
      ${p.mutuals ? `<li><b>Mutual:</b> ${esc(p.mutuals)}</li>` : ""}
      ${p.last_touch ? `<li>Last touch ${shortDate(p.last_touch)} · ${p.touches} sent</li>` : ""}
      ${p.notes ? `<li class="onote">${esc(p.notes)}</li>` : ""}
    </ul>
    <footer>
      <span class="tlinks">
        ${p.linkedin_url ? `<a href="${esc(p.linkedin_url)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ""}
        ${p.trading_key ? `<a href="?view=trading">Trading card</a>` : ""}
      </span>
      <span class="tlinks">
        ${acts.map(([a, label]) => `<button data-oact="${a}"${a === "undo_touch" ? ` title="clicked by mistake: take back the last ${p.touches > 1 ? "follow-up" : "sent"}"` : ""}>${label}</button>`).join("")}
        ${READ_ONLY ? "" : `<button data-oact="note" title="add or edit a note">✎</button>`}
      </span>
    </footer>
  </article>`;
}

function renderOutreach() {
  const b = state.outreach;
  if (!b) return;
  const s = b.stats;
  const tiles = [
    ["meeting", b.levels.replied, "Replied", "answer these first"],
    ["owe", b.levels.due, "Follow up now", "2 working days since last touch"],
    ["move", b.levels.todo, "To contact", "message not sent yet"],
    ["waiting", b.levels.waiting, "Sent, waiting", ""],
    ["out", s.contacted, "People contacted", `of ${s.people} found`],
    ["out", s.reply_rate != null ? `${Math.round(s.reply_rate * 100)}%` : "–", "Reply rate", `${s.replied} replied`],
    ["steady", b.levels.won, "Promoted", "now on the Trading tab"],
    ["cold", b.companies.filter((c) => !c.people_found).length, "Companies untouched", `of ${b.companies.length} targets`],
  ];
  $("#oStats").innerHTML = tiles.map(([cls, n, label, sub]) =>
    `<div class="tile lv-${cls}"><b>${n}</b><span>${label}</span><small>${esc(sub)}</small></div>`).join("");

  const filters = [["all", "All", b.people.length], ...Object.keys(OUTREACH_LABEL).map((l) => [l, OUTREACH_LABEL[l], b.levels[l]])];
  $("#oFilter").innerHTML = filters.map(([k, label, n]) =>
    `<button data-ofilter="${k}" class="lv-${OUTREACH_COLOUR[k] || "all"} ${state.outreachFilter === k ? "on" : ""}"><i></i>${label} <span>${n}</span></button>`).join("");
  const withPeople = [...new Set(b.people.map((p) => p.company))].sort();
  $("#oCompany").innerHTML = `<option value="">all companies</option>` + withPeople.map((c) => `<option ${c === state.outreachCompany ? "selected" : ""}>${esc(c)}</option>`).join("");

  const shown = b.people.filter((p) => (state.outreachFilter === "all" || p.level === state.outreachFilter) && (!state.outreachCompany || p.company === state.outreachCompany));
  $("#oCards").innerHTML = shown.map(outreachCardHtml).join("") || `<div class="empty">nobody here</div>`;

  renderOutreachFind();

  const w = b.workbook;
  if (w) $("#oExport").title = w.open_in_excel ? "the workbook is open in Excel: close it first" : `download the shareable workbook (your full tracker is saved to ${w.path})`;
  $("#oCompMeta").textContent = `${b.companies.length} ranked · ${b.companies.filter((c) => c.people_found).length} with people found`;
  $("#oCompRows").innerHTML = b.companies.map((c) => `<tr class="${c.people_found ? "" : "none"}">
      <td>${c.rank ?? ""}</td>
      <td>${companyTierHtml(c.tier)}</td>
      <td>${c.website ? `<a href="${esc(c.website)}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}</td>
      <td><span class="pri ${esc(c.priority.toLowerCase())}">${esc(c.priority)}</span></td>
      <td>${esc(c.type)}</td>
      <td>${c.people_found ? `${c.people_contacted} / ${c.people_found}` : "–"}</td>
      <td title="${esc(c.uk_activity_evidence)}">${esc(c.why_target)}</td>
    </tr>`).join("");
}

// Right-hand list: target companies with nobody found on LinkedIn yet and no Trading card.
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };
function renderOutreachFind() {
  const waiting = state.outreach.companies.filter((c) => !c.people_found && !c.on_trading);
  const count = (p) => waiting.filter((c) => p === "all" || c.priority.toLowerCase() === p).length;
  $("#oFindPri").innerHTML = ["all", "high", "medium", "low"].map((p) =>
    `<button data-ofindpri="${p}" class="${state.outreachFindPri === p ? "on" : ""}">${p[0].toUpperCase() + p.slice(1)} <span>${count(p)}</span></button>`).join("");
  const text = $("#oFindSearch").value.trim().toLowerCase();
  const shown = waiting
    .filter((c) => state.outreachFindPri === "all" || c.priority.toLowerCase() === state.outreachFindPri)
    .filter((c) => !text || `${c.name} ${c.type} ${c.hq}`.toLowerCase().includes(text))
    .sort((x, y) => (PRIORITY_ORDER[x.priority.toLowerCase()] ?? 3) - (PRIORITY_ORDER[y.priority.toLowerCase()] ?? 3)
      || (x.rank ?? 999) - (y.rank ?? 999) || x.name.localeCompare(y.name));
  $("#oFindMeta").textContent = `${shown.length} of ${waiting.length} companies`;
  $("#oFindList").innerHTML = shown.map((c) => {
    const search = linkedinSearch(c.name);
    const sells = [c.gb_power ? "power" : "", c.nbp_gas ? "gas" : ""].filter(Boolean).join(" + ");
    return `<li>
      <div class="n"><a href="${search}" target="_blank" rel="noopener" title="search LinkedIn for people at ${esc(c.name)}">${esc(c.name)} ↗</a>
        ${c.priority ? `<span class="pri ${esc(c.priority.toLowerCase())}">${esc(c.priority)}</span>` : ""}</div>
      <small>${esc([c.type, sells, c.hq].filter(Boolean).join(" · "))}</small>
    </li>`;
  }).join("") || `<li class="empty">no companies match</li>`;
}
$("#oFindSearch").oninput = () => state.outreach && renderOutreachFind();

const THEMES = ["light", "dark", "newyear"];
// The button names the theme a click moves to.
const THEME_NEXT_LABEL = { light: "☾ Dark", dark: "🎆 New Year", newyear: "☀ Light" };
function renderTheme() {
  const root = document.documentElement;
  root.classList.toggle("dark", state.theme !== "light");
  root.classList.toggle("newyear", state.theme === "newyear");
  $("#themeToggle").textContent = THEME_NEXT_LABEL[state.theme];
  $("#nyDeco")?.remove();
  if (state.theme === "newyear") document.body.insertAdjacentHTML("beforeend", `<div id="nyDeco" aria-hidden="true">
    <span class="t t1">🥂</span><span class="yr">2027</span><span class="s s1">✨</span><span class="s s2">✨</span>
  </div>`);
}
$("#themeToggle").onclick = () => {
  state.theme = THEMES[(THEMES.indexOf(state.theme) + 1) % THEMES.length];
  localStorage.setItem("week.theme", state.theme);
  renderTheme();
};
renderTheme();

document.addEventListener("click", (e) => {
  // A click anywhere on an NDA card flips who it is with: ping to pong, on us to on them.
  const ncard = e.target.closest(".ncard");
  if (ncard) {
    const c = state.pipeline.cards.find((x) => x.key === ncard.dataset.ncard);
    return READ_ONLY || c.nda === "countersigned" ? undefined : patchNda(c.key, { nda_with: c.nda_with === "us" ? "them" : "us" });
  }
  const ofindpri = e.target.closest("[data-ofindpri]");
  if (ofindpri) { state.outreachFindPri = ofindpri.dataset.ofindpri; return renderOutreachFind(); }
  const ofilter = e.target.closest("[data-ofilter]");
  if (ofilter) { state.outreachFilter = ofilter.dataset.ofilter; return renderOutreach(); }
  const filter = e.target.closest("[data-tfilter]");
  if (filter) { state.tradingFilter = filter.dataset.tfilter; return renderTrading(); }
  if (e.target.closest("[data-tnaughty]")) {
    state.hideNaughty = !state.hideNaughty;
    localStorage.setItem("week.hideNaughty", state.hideNaughty ? "1" : "0");
    return renderTrading();
  }
  const owner = e.target.closest("[data-towner]");
  if (owner) { state.tradingOwner = owner.dataset.towner; return renderTrading(); }
  const market = e.target.closest("[data-tmarket]");
  if (market) { state.tradingMarket = market.dataset.tmarket; return renderTrading(); }
  const target = e.target.closest("[data-ptarget]");
  if (target) return api("POST", `/api/pipeline/targets/${encodeURIComponent(target.dataset.tname)}/${target.dataset.ptarget}`).then(() => { state.pipelineOpen = null; loadTrading(); });
  const when = e.target.closest("[data-twhen]");
  if (when) { state.meetingWhen = when.dataset.twhen; return renderTrading(); }
  if (e.target.closest("[data-pmore]")) { state.pipelineAll = true; return renderPipeline(); }
  if (e.target.closest("[data-pclose], #pScrim")) return openPipelineCard(state.pipelineOpen);
  const pcard = e.target.closest(".pcard");
  if (pcard && !e.target.closest("a")) return openPipelineCard(pcard.dataset.pcard);
  // The record is a side panel, not a modal: clicking another card swaps it, clicking anything else closes it.
  if (state.pipelineOpen && !e.target.closest("#pDrawer")) return openPipelineCard(state.pipelineOpen);
  const tcard = e.target.closest("#tCards .tcard");
  if (tcard && !e.target.closest("[data-tact]")) return pinTradingCard(tcard.dataset.key);
});
