// The Trading and Outreach boards: everything needed to show them, and nothing that changes them.
// The app loads this before app.js; the shared page (share.js) loads it alone.
const state = {
  view: null,
  trading: null,
  tradingFilter: "all",
  tradingShown: null,
  tradingPinned: null,
  theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
  tradingSort: "board",
  outreach: null,
  outreachFilter: "all",
  outreachCompany: "",
  outreachFindPri: "all",
  pipeline: null,
  pipelineOpen: null, // id of the card shown in the drawer
  pipelineAll: false, // the first column holds hundreds of companies; show the top of it until asked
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
  ["owe", "Act now", ["owe", "chase"]],
  ["meeting", "Meetings", ["meeting"]],
  ["move", "Your move", ["move"]],
  ["waiting", "Waiting", ["waiting", "steady", "cold"]],
];
const LEVEL_LABEL = { meeting: "Meeting", owe: "You owe", chase: "Chase", move: "Your move", waiting: "Waiting on them", steady: "Steady", cold: "Cold" };
const dayTime = (iso) => `${new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} ${hhmm(iso)}`;
const shortDate = (iso) => new Date(iso + "T00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

let tradingPoll = null;
const onBoard = () => state.tradingSort === "board";
async function loadTrading() {
  if (onBoard()) {
    [state.trading, state.outreach, state.pipeline] = await Promise.all(["trading", "outreach", "pipeline"].map((b) => api("GET", `/api/${b}`)));
    if (!state.logos) api("GET", "/api/logos").then((logos) => { state.logos = logos; renderPipeline(); });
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
function tradingCardHtml(c) {
  return `<article class="tcard lv-${c.level}${c.trading ? " trading" : ""} ${c.key === state.tradingShown ? "sel" : ""} ${c.key === state.tradingPinned ? "pin" : ""}" data-key="${esc(c.key)}" tabindex="0">
    <header>
      <div class="tname">${c.today_prio ? `<span class="prio" title="today's priority">${c.today_prio}</span>` : ""}${esc(c.name)}${badgeHtml(c)}${c.flag ? `<span class="flag">${esc(c.flag)}</span>` : ""}</div>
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
  ].join("");
  return `<div class="pane-card lv-${c.level}${c.trading ? " trading" : ""}" data-key="${esc(c.key)}">
    <div class="pane-head">
      <div><div class="pane-name">${esc(c.name)}${badgeHtml(c)}</div><div class="pane-kind">${esc(c.kind)}${c.flag ? ` <span class="flag">${esc(c.flag)}</span>` : ""}</div></div>
      <span class="lvl">${LEVEL_LABEL[c.level]}${detail ? ` · ${esc(detail)}` : ""}</span>
    </div>
    ${c.today_note ? `<div class="pane-today"><span class="prio">${c.today_prio}</span>${esc(c.today_note)}</div>` : ""}
    <div class="stagebar"><span class="steps">${steps}</span><span>${esc(c.stage)}</span></div>
    ${c.next_action ? `<div class="next"><b>Next</b><span>${esc(c.next_action)}</span>${due}${meeting}</div>` : ""}
    ${READ_ONLY ? "" : `<div class="pane-actions">
      ${c.ball_with === "us" ? `<button data-tact="sent" class="primary" title="done on our side: ball goes to them">✓ Sent, ball with them</button>` : ""}
      ${c.today_prio ? `<button data-tact="unprio" title="take off today's list">Off today's list</button>` : ""}
      <button data-tact="urgency" class="urg u${c.urgency}" title="your urgency ranking: click to raise, wraps back to none">${"▲".repeat(c.urgency) || "△"} urgency</button>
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
    : (r.running ? "Reading your email and updating the cards…"
    : r.last_error ? `Email refresh failed: ${esc(r.last_error)}`
    : r.last_run ? `Cards updated from your email ${dayTime(r.last_run)}` : "Cards not yet refreshed from email")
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
  const inGroup = (c, levels, group) => !levels || levels.includes(c.level) || (board && group === "meeting" && !!c.meeting);
  const pool = board ? state.pipeline.cards : b.cards;
  const segment = (attr, key, on, inner) => `<button ${attr}="${key}" class="${on ? "on" : ""}" aria-pressed="${on}">${inner}</button>`;
  $("#tFilter").className = "ttools";
  $("#tFilter").innerHTML =
    `<div class="seg" role="group" aria-label="Show">${TRADING_GROUPS.map(([k, label, levels]) =>
      segment("data-tfilter", k, state.tradingFilter === k,
        `${levels ? `<i class="lv-${k}"></i>` : ""}${label} <span>${pool.filter((c) => inGroup(c, levels, k)).length}</span>`)).join("")}</div>
    <span class="grow"></span><label>View</label>
    <div class="seg" role="group" aria-label="View">${[["board", "Board"], ["today", "Today"], ["priority", "Priority"], ["recent", "Recent"]].map(([k, label]) =>
      segment("data-tsort", k, state.tradingSort === k, label)).join("")}</div>`;
  const [group, , levels] = TRADING_GROUPS.find(([k]) => k === state.tradingFilter) ?? TRADING_GROUPS[0];
  $("#viewTrading .tboard").classList.toggle("hidden", !!board);
  $("#pBoard").classList.toggle("hidden", !board);
  if (board) return renderPipeline(state.pipeline.cards.filter((c) => inGroup(c, levels, group)));
  renderPipelineDrawer();
  const shown = b.cards.filter((c) => inGroup(c, levels, group));
  if (state.tradingSort === "recent") shown.sort((x, y) => (y.last_touch ?? "").localeCompare(x.last_touch ?? ""));
  // Stable sort: cards off today's list keep the server's priority order underneath.
  if (state.tradingSort === "today") shown.sort((x, y) => (x.today_prio ?? Infinity) - (y.today_prio ?? Infinity));
  if (!shown.some((c) => c.key === state.tradingPinned)) state.tradingPinned = null;
  if (!shown.some((c) => c.key === state.tradingShown)) state.tradingShown = state.tradingPinned ?? shown[0]?.key ?? null;
  const cards = (list) => list.map((c) => tradingCardHtml(c)).join("");
  const picked = shown.filter((c) => c.today_prio);
  $("#tCards").innerHTML = !shown.length ? `<div class="empty">nothing here</div>`
    : state.tradingSort === "today" && picked.length
      ? `<div class="tgroup">Today</div>${cards(picked)}<div class="tgroup">Everything else</div>${cards(shown.filter((c) => !c.today_prio))}`
      : cards(shown);
  renderTradingPane();
}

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

function pipelineCardHtml(c, i) {
  const t = tradingCard(c);
  // The meeting badge carries the time, so a card at the "meeting" level does not repeat it.
  const detail = t ? (c.level === "meeting" ? "" : levelDetail(t)) : c.detail;
  const tags = [
    c.meeting ? `<span class="pmeet">${dayTime(c.meeting)}</span>` : "",
    t?.flag ? `<span class="flag">${esc(t.flag)}</span>` : "",
    !t && c.priority ? `<span class="pri ${esc(c.priority.toLowerCase())}">${esc(c.priority)}</span>` : "",
  ].join("");
  return `<article class="pcard lv-${c.level}${t?.trading ? " trading" : ""} ${c.id === state.pipelineOpen ? "sel" : ""}" data-pcard="${esc(c.id)}" tabindex="0"
      ${t && !READ_ONLY ? `draggable="true"` : ""} style="--i:${Math.min(i, 14)}${t ? `;view-transition-name:p-${c.key}` : ""}">
    ${logoHtml(c.name)}
    <div>
      <div class="pname">${t?.today_prio ? `<span class="prio" title="today's priority">${t.today_prio}</span>` : ""}${esc(c.name)}${t ? badgeHtml(t) : ""}</div>
      <div class="pmeta"><b>${esc(t ? LEVEL_LABEL[c.level] : c.label)}</b>${detail ? ` · ${esc(detail)}` : ""}</div>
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
  el.innerHTML = state.pipeline.columns.map((column) => {
    const all = state.pipelineShown.filter((c) => c.column === column);
    const cards = state.pipelineAll ? all : all.slice(0, PIPELINE_CAP);
    return `<section class="pcol" data-pcol="${esc(column)}">
      <header><h2>${esc(column)}</h2><span>${all.length}</span></header>
      <div class="pcol-body">${cards.map(pipelineCardHtml).join("") || `<div class="empty">nothing here</div>`}
        ${all.length > cards.length ? `<button class="ghost" data-pmore>show all ${all.length}</button>` : ""}
      </div>
    </section>`;
  }).join("");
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
  const search = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${c.name} power gas trading origination`)}`;
  $("#pDrawer").innerHTML = `${close}<div class="pane-card lv-${c.level}">
    <div class="pane-head">
      <div class="phead">${logoHtml(c.name)}<div><div class="pane-name">${esc(c.name)}</div>
        <div class="pane-kind">${esc([c.kind, company?.hq].filter(Boolean).join(" · "))}</div></div></div>
      <span class="lvl">${esc(c.label)}${c.detail ? ` · ${esc(c.detail)}` : ""}</span>
    </div>
    ${company?.why_target ? `<h2>Why target</h2><p class="pane-who">${esc(company.why_target)}</p>` : ""}
    <h2>People</h2>
    ${people.length ? `<ul class="ppeople">${people.map((p) => `<li class="lv-${OUTREACH_COLOUR[p.level]}">
        <div><b>${p.linkedin_url ? `<a href="${esc(p.linkedin_url)}" target="_blank" rel="noopener">${esc(p.person)} ↗</a>` : esc(p.person)}</b><small>${esc(p.title)}</small></div>
        <span class="lvl">${OUTREACH_LABEL[p.level]}</span></li>`).join("")}</ul>`
      : `<p class="pane-who">Nobody found yet.</p>`}
    <div class="tlinks"><a href="${search}" target="_blank" rel="noopener">Search LinkedIn ↗</a>
      ${company?.website ? `<a href="${esc(company.website)}" target="_blank" rel="noopener">Website ↗</a>` : ""}</div>
  </div>`;
}
function openPipelineCard(id) {
  state.pipelineOpen = state.pipelineOpen === id ? null : id;
  renderPipelineDrawer();
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.pipelineOpen) openPipelineCard(state.pipelineOpen);
  const card = e.target.closest?.(".pcard");
  if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openPipelineCard(card.dataset.pcard); }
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
      <div class="tname">${esc(p.person)}<span class="kind">${esc(p.company)}${p.company_priority ? ` · ${esc(p.company_priority)}` : ""}</span></div>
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
    const search = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${c.name} power gas trading origination`)}`;
    const sells = [c.gb_power ? "power" : "", c.nbp_gas ? "gas" : ""].filter(Boolean).join(" + ");
    return `<li>
      <div class="n"><a href="${search}" target="_blank" rel="noopener" title="search LinkedIn for people at ${esc(c.name)}">${esc(c.name)} ↗</a>
        ${c.priority ? `<span class="pri ${esc(c.priority.toLowerCase())}">${esc(c.priority)}</span>` : ""}</div>
      <small>${esc([c.type, sells, c.hq].filter(Boolean).join(" · "))}</small>
    </li>`;
  }).join("") || `<li class="empty">no companies match</li>`;
}
$("#oFindSearch").oninput = () => state.outreach && renderOutreachFind();

function renderTheme() {
  const dark = state.theme === "dark";
  document.documentElement.classList.toggle("dark", dark);
  $("#themeToggle").textContent = dark ? "☀ Light" : "☾ Dark";
}
$("#themeToggle").onclick = () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  localStorage.setItem("week.theme", state.theme);
  renderTheme();
};
renderTheme();

document.addEventListener("click", (e) => {
  const ofindpri = e.target.closest("[data-ofindpri]");
  if (ofindpri) { state.outreachFindPri = ofindpri.dataset.ofindpri; return renderOutreachFind(); }
  const ofilter = e.target.closest("[data-ofilter]");
  if (ofilter) { state.outreachFilter = ofilter.dataset.ofilter; return renderOutreach(); }
  const filter = e.target.closest("[data-tfilter]");
  if (filter) { state.tradingFilter = filter.dataset.tfilter; return renderTrading(); }
  const sort = e.target.closest("[data-tsort]");
  if (sort) {
    const wasBoard = onBoard();
    state.tradingSort = sort.dataset.tsort;
    state.pipelineEnter = onBoard() && !wasBoard;
    // The board needs the outreach companies as well as the cards.
    return onBoard() && !state.pipeline ? loadTrading() : renderTrading();
  }
  if (e.target.closest("[data-pmore]")) { state.pipelineAll = true; return renderPipeline(); }
  if (e.target.closest("[data-pclose], #pScrim")) return openPipelineCard(state.pipelineOpen);
  const pcard = e.target.closest(".pcard");
  if (pcard) return openPipelineCard(pcard.dataset.pcard);
  const tcard = e.target.closest("#tCards .tcard");
  if (tcard && !e.target.closest("[data-tact]")) return pinTradingCard(tcard.dataset.key);
});
