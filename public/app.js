const $ = (id) => document.getElementById(id);
const main = $("main"),
  modal = $("modal");
const money = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
const stamp = (t) => new Date(t).toLocaleTimeString("en-US", { hour12: false });
const batch = (id) => "Batch #" + String(id).padStart(3, "0");
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const paths = {
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M6 18 18 6",
  search: "M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM16 16l6 6",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2",
  pause: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM10 9v6m4-6v6",
  alert: "M12 3 1.8 20h20.4L12 3ZM12 9v4m0 3v.4",
  check: "m4 12 5 5L20 6",
  download: "M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6",
  back: "M18 6 6 18M6 6v12h12",
  sql: "m8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18",
  history: "M3 10a9 9 0 1 1 1 7M3 4v6h6m3-3v5l4 2",
  inspect: "M4 4h16v16H4zM12 4v16M7 9h2m6 0h2M7 14h2m6 0h2",
};
const icon = (name, cls = "") =>
  `<svg class="${cls}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
const scenarios = {
  lost: [
    "Lost confirmation",
    "The ERP connection drops while invoice 80 is being sent.",
  ],
  coding: [
    "Wrong cost code",
    "All 100 invoices arrive. One allocation differs from its approved purchase order.",
  ],
  ledger: [
    "Missing ledger account",
    "A cost class has no expense account. The ERP rejects the invoice.",
  ],
  outage: [
    "ERP unavailable",
    "The connection drops and the first verification fails.",
  ],
  normal: [
    "Clean import",
    "Send and reconcile all 100 approved invoices without a fault.",
  ],
};
const labels = {
  confirmed: "Confirmed",
  unknown: "Unverified",
  awaiting: "To confirm",
  pending: "Unsent",
  paused: "Paused",
  verified: "Ready to resume",
  rejected: "Rejected",
  review: "Needs review",
  wrong: "Mismatch",
  complete: "Reconciled",
  blocked: "Read blocked",
};
const badge = (s) =>
  `<span class="tag ${s}">${icon({ confirmed: "check", complete: "check", pending: "clock", paused: "pause", verified: "check" }[s] || "alert")}${labels[s]}</span>`;
const btn = (action, label, glyph = "", kind = "btn") =>
  `<button class="${kind}" data-act="${action}">${glyph ? icon(glyph) : ""}${label}</button>`;
const status = (x) => {
  if (x.issue === "Match" && x.status === "unknown") return "awaiting";
  if (x.issue === "Match" && x.status === "pending") return "wrong";
  if (x.issue === "Missing" && x.status === "confirmed") return "wrong";
  return x.issue && !["Missing", "Match"].includes(x.issue) ? "wrong" : x.status;
};
const flaggedRow = (x) => ["wrong", "unknown", "rejected", "awaiting"].includes(status(x));
let r,
  selected = 80,
  filter = "all",
  query = "",
  tab = "fields",
  page = "review",
  busy = false,
  timer;
function toast(message, keep = false) {
  clearTimeout(timer);
  $("notice").textContent = message;
  $("notice").hidden = false;
  if (!keep) timer = setTimeout(() => ($("notice").hidden = true), 3000);
}
async function api(path, body) {
  const res = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
function show(title, html, wide = false) {
  modal.className = wide ? "wide" : "";
  modal.innerHTML = `<div class="between"><h2 id="dialog-title">${title}</h2><button class="close" aria-label="Close" data-act="close">${icon("close")}</button></div>${html}`;
  modal.showModal();
}
function overview() {
  const flagged = r.rows.filter(flaggedRow).length;
  const matched =
    r.phase === "verified" ? r.confirmed : (r.audit?.matched ?? r.confirmed);
  const noun = r.audit && r.phase !== "verified" ? "Matched" : "Confirmed";
  return `<section class="panel overview" aria-label="Batch progress">
    <div class="between"><strong>${matched} of 100 invoices ${noun.toLowerCase()}</strong><span>Approved total <b>${money(r.total)}</b></span></div>
    <div class="bar" aria-hidden="true">${r.rows.map((x) => `<i class="${status(x)}" title="${x.invoice} · ${labels[status(x)]}"></i>`).join("")}</div>
    <div class="legend"><span><i class="confirmed"></i>${noun} <b>${matched}</b></span>${flagged ? `<span><i class="${r.phase === "review" || r.phase === "rejected" ? "wrong" : "unknown"}"></i>${r.phase === "verified" ? "To confirm" : "Needs review"} <b>${flagged}</b></span>` : ""}<span><i></i>Unsent <b>${r.pending}</b></span>
    ${btn("audit", r.audit ? "SQL results" : "SQL checks", "sql", "link")}</div></section>`;
}
function list() {
  const rows = r.rows.filter(
    (x) =>
      (filter === "all" ||
        (filter === "review"
          ? flaggedRow(x)
          : status(x) === filter)) &&
      [x.invoice, x.project, x.vendor, x.code, x.po, x.source]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  rows.sort((a, b) => Number(b.n === 80) - Number(a.n === 80) || a.n - b.n);
  if (filter !== "all" || query || r.phase === "complete")
    rows.sort((a, b) => a.n - b.n);
  $("count").textContent = rows.length + " / 100";
  $("items").innerHTML =
    rows
      .map(
        (x) =>
          `<button class="item ${selected === x.n ? "selected" : ""}" data-row="${x.n}" aria-pressed="${selected === x.n}"><b>${x.vendor}</b><span class="amount">${money(x.cents)}</span><small>${x.invoice}</small>${badge(status(x))}</button>`,
      )
      .join("") ||
    `<p class="blank">No matching invoices.<br>${btn("clear", "Clear filters", "", "plain")}</p>`;
}
function queue() {
  return `<section class="panel queue" id="queue"><div class="between"><h2>Invoices</h2><small id="count"></small></div>
  <label class="search">${icon("search")}<input type="search" id="search" aria-label="Search invoices" placeholder="Search vendor, invoice, or project" value="${esc(query)}"></label>
  <div class="tags">${Object.entries({
    all: "All",
    review: "Flagged",
    pending: "Unsent",
    confirmed: "Confirmed",
  })
    .map(
      ([k, v]) =>
        `<button data-filter="${k}" class="${filter === k ? "active" : ""}">${v}</button>`,
    )
    .join("")}</div>
  <div class="items" id="items"></div></section>`;
}
function next() {
  if (r.phase === "review" && !r.canCorrect)
    return [
      "Hold for accounting review",
      "The ERP data differs from the expected batch. Review the SQL results with accounting before making a change.",
      "audit",
      "View results",
      "bad",
    ];
  const choices = {
    paused: [
      "Confirmation missing",
      "The connection closed before the ERP replied. Check whether it saved this invoice before sending anything else.",
      "check",
      "Check ERP",
    ],
    verified: r.repaired
      ? [
          "Mapping verified",
          "The rejected invoice is absent from the ERP. Send it with the corrected account and continue the batch.",
          "resume",
          "Send " + r.pending + " invoices",
          "good",
        ]
      : [
          "One matching record found",
          `ERP #${r.rows[79].erp?.id} is unposted. Confirm the match and send only the ${r.pending} remaining invoices.`,
          "resume",
          "Confirm & resume",
          "good",
        ],
    rejected: [
      "Missing ledger account",
      "The ERP rejected this invoice before saving. Restore expense account 5130 for the concrete cost class.",
      "repair",
      "Review mapping",
      "bad",
    ],
    review: [
      "Cost code mismatch",
      "The dollar totals balance, but the ERP charged the wrong cost code. Check the approved PO before correcting the entry.",
      "correct",
      "Review correction",
      "bad",
    ],
    blocked: [
      "ERP unavailable",
      "The ledger cannot be verified. Sending is paused until a fresh read succeeds.",
      "restore",
      "Restore & check",
      "bad",
    ],
    complete: [
      "Reconciliation passed",
      "All 100 invoices match their approved records. No missing, duplicate or unexpected entries.",
      "audit",
      "View results",
      "good",
    ],
  };
  return choices[r.phase];
}
function detail() {
  const x = r.rows[selected - 1],
    e = x.erp;
  const [title, summary, action, caption, tone = ""] = next();
  const focus = selected === 80 || r.phase === "complete" || (r.phase === "review" && !r.canCorrect);
  const fields = [
    ["Source ID", "source"],
    ["Vendor", "vendor"],
    ["Project", "project"],
    ["Purchase order", "po"],
    ["Cost code", "code"],
    ["G/L account", "gl"],
    ["Invoice date", "date"],
    ["Amount", "cents"],
  ];
  const value = (obj, key) => (key === "cents" ? money(obj[key]) : obj[key]);
  const table = `<table class="compare"><thead><tr><th>Field</th><th>Project system</th><th>Accounting ERP</th></tr></thead><tbody>${fields.map(([label, k]) => `<tr><td>${label}</td><td>${value(x, k)}</td><td>${e ? `${e[k] === x[k] ? icon("check", "match") : icon("alert", "mismatch")}<span class="${e[k] !== x[k] ? "mismatch" : ""}">${value(e, k)}</span>` : `<small>${x.status === "pending" ? "Unsent" : x.status === "rejected" ? "Rejected" : "Not checked"}</small>`}</td></tr>`).join("")}</tbody></table>`;
  const own = r.log.filter((l) => l.n === x.n);
  return `<div class="between invoice"><div><div class="eyeline">${x.invoice} ${badge(status(x))}</div><h2>${x.vendor}</h2><p class="small">${x.project} · ${x.description}</p></div><div class="value">${money(x.cents)}</div></div>
  <div class="notice ${tone}">${icon(tone === "good" ? "check" : "alert")}<div><strong>${focus ? title : "Batch needs attention"}</strong><p>${focus ? summary : "Review INV-4100 to continue processing this batch."}</p></div>${focus ? btn(action, caption, "", "primary") : btn("focus", "Review INV-4100")}</div>
  <div class="between section-title"><div class="tabs">${btn("fields", "Comparison", "inspect", tab === "fields" ? "active" : "")}${btn("trace", "Trace", "history", tab === "trace" ? "active" : "")}</div><small>${e ? "ERP #" + e.id + " · " + e.state : "Record " + selected + " of 100"}</small></div>
  ${tab === "fields" ? table : `<p class="small">Expected invoice and transfer history · ${x.source}</p><pre>${esc(JSON.stringify({ approved: x.payload, events: own, destination: e }, null, 2))}</pre>`}
  <div class="foot"><span>${r.attempts} write attempts · ${r.confirmed} confirmed</span>${btn("queue", "Invoices", "", "link mobile")}${btn("activity", "Batch activity", "history", "link")}</div>`;
}
function auditReport() {
  const a = r.audit;
  return a
    ? `<p>${a.count} ERP records · ${money(a.total)} · ${money(a.delta)} vs. approved</p>
 <div class="tablewrap"><table><thead><tr><th>Check</th><th>Matched</th><th>Missing</th><th>Duplicate</th><th>Extra</th><th>Mismatch</th></tr></thead>
 <tbody>${r.history.map((v, i) => `<tr><td>#${i + 1} · ${stamp(v.time)}</td><td>${v.matched}</td><td>${v.missing}</td><td>${v.duplicate}</td><td>${v.extra}</td><td>${v.mismatch}</td></tr>`).join("")}</tbody></table></div>
 <p class="small">Missing includes unsent invoices. A successful match confirms storage, not posting or payment.</p>`
    : "<p>Check the ERP to compare the approved batch against a fresh snapshot.</p>";
}
function activity() {
  return `<section class="panel history"><div class="between"><h2>SQL reconciliation</h2>${btn("audit", "View SQL", "sql", "link")}</div>${auditReport()}</section>
 <section class="panel history"><div class="between"><h2>Event log</h2><a class="btn export" href="/api/runs/${r.id}/events.csv" download>${icon("download")}Export CSV</a></div>
 <div class="tablewrap"><table><thead><tr><th>Local time</th><th>Invoice</th><th>Action</th><th>HTTP</th><th>Detail</th></tr></thead><tbody>${r.log
   .slice()
   .reverse()
   .map(
     (l) =>
       `<tr><td>${stamp(l.time)}</td><td>${l.n ? `<button class="link" data-row="${l.n}">${r.rows[l.n - 1].invoice}</button>` : "Batch"}</td><td>${l.action}</td><td>${l.code || "—"}</td><td>${l.detail}</td></tr>`,
   )
   .join("")}</tbody></table></div></section>`;
}
function study() {
  return `<article class="panel paper"><h1>Should I resend this invoice?</h1>
 <p>100 approved invoices. 79 confirmations. One lost response. An accounting clerk has to decide whether to create another payable.</p>
 <h2>Why the answer is hard</h2>
 <p>A <a href="https://cafe.cfma.org/discussion/ap-automation-with-stampli-experience">construction controller</a> described difficulty verifying duplicate and failed imports. <a href="https://www.linkedin.com/posts/tomreno_were-making-it-a-habit-every-time-we-travel-activity-7338623617309511680-RzF9/">Agave’s CEO</a> described a customer using ChatGPT to understand technical errors. Agave already documents <a href="https://sync-docs.agaveapi.com/docs/procore-basics/errors">error tracking and resync</a>.</p>
 <h2>What to test</h2><p>A response can disappear after the ERP saves an invoice. In the <a href="https://sync-docs.agaveapi.com/docs/procore-and-foundation/ap-invoices">Procore–Foundation workflow</a>, an exported invoice can be unposted. Resending it simply because it is missing from a posted report is risky.</p>
 <p>SiteFlow checks the destination before resuming, compares approved fields and records the decision. Try the wrong cost code scenario to see why equal totals alone can mislead.</p>
 <h2>Limits of this study</h2><p>This independent simulation uses synthetic records and local services. It does not connect to Agave or any live ERP. The next research question is whether operators choose the right action more often with this comparison than with separate logs and reports.</p>
 ${btn("new", "Try a scenario", "plus", "primary")}</article>`;
}
function render() {
  main.setAttribute("aria-busy", "false");
  document.querySelectorAll("[data-page]").forEach((b) => {
    b.classList.toggle("active", b.dataset.page === page);
    b.setAttribute("aria-current", b.dataset.page === page ? "page" : "false");
  });
  if (page === "case") {
    main.innerHTML = study();
    return;
  }
  main.innerHTML = `<div class="between heading"><div><div class="row"><h1>${page === "review" ? "Invoice reconciliation" : "Batch activity"}</h1>${badge(r.phase)}</div>
 <p>${batch(r.id)} &nbsp;·&nbsp; ${scenarios[r.scenario][0]} &nbsp;·&nbsp; ${new Date(r.created).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p></div>
 <div class="row">${btn("history", "Past batches", "history")}${btn("new", "New batch", "plus", "primary")}</div></div>
 ${page === "activity" ? activity() : overview() + `<div class="work">${queue()}<section class="panel detail" id="detail">${detail()}</section></div>`}`;
  if (page === "review") {
    list();
    const el = document.querySelector(".item.selected");
    if (el)
      $("items").scrollTop = Math.max(
        0,
        el.offsetTop - $("items").offsetTop - 100,
      );
  }
}
function go(where) {
  page = where;
  render();
  window.scrollTo(0, 0);
}
function choose(n) {
  selected = n;
  tab = "fields";
  if (page !== "review" || !$("items")) go("review");
  else {
    document.querySelectorAll(".item").forEach((b) => {
      const yes = Number(b.dataset.row) === n;
      b.setAttribute("aria-pressed", yes);
      b.classList.toggle("selected", yes);
    });
    $("detail").innerHTML = detail();
  }
  if (innerWidth <= 790) $("detail").scrollIntoView({ block: "start" });
}
async function openRun(id, scenario) {
  r = id ? await api("runs/" + id) : await api("runs", { scenario });
  selected = r.scenario === "normal" ? 1 : 80;
  tab = "fields";
  filter = "all";
  query = "";
  go("review");
}
async function execute(a) {
  if (a === "close") return modal.close();
  if (a === "new")
    return show(
      "Start a new batch",
      `<p class="small">Each scenario starts with 100 synthetic invoices and an isolated local ERP. Past batches remain available.</p>${Object.entries(
        scenarios,
      )
        .map(
          ([s, [t, d]]) =>
            `<button class="option" data-act="start-${s}"><b>${t}</b><small>${d}</small></button>`,
        )
        .join("")}`,
    );
  if (a === "history") {
    const runs = await api("runs");
    return show(
      "Past batches",
      runs
        .map(
          (b) =>
            `<button class="option" data-act="open-${b.id}">${badge(b.phase)}<b>${batch(b.id)}</b><small>${scenarios[b.scenario][0]}</small></button>`,
        )
        .join(""),
    );
  }
  if (a === "audit") {
    const { sql } = await api("sql");
    return show(
      "SQL reconciliation",
      auditReport() +
        `<h3 class="section-title">Executed comparison</h3><p class="small">?1 = approved invoices · ?2 = ERP records for this batch</p><pre>${esc(sql)}</pre>${btn("check", "Run check again", "inspect")}`,
      true,
    );
  }
  if (a === "activity") return go("activity");
  if (a === "queue") return $("queue").scrollIntoView();
  if (a === "clear" || a === "focus") {
    query = "";
    filter = "all";
    if (a === "focus") selected = 80;
    return render();
  }
  if (a === "fields" || a === "trace") {
    tab = a;
    $("detail").innerHTML = detail();
    return;
  }
  if (a === "correct" || a === "repair") {
    const coding = a === "correct";
    return show(
      coding ? "Correct the unposted invoice?" : "Restore the expense mapping?",
      `<p>${coding ? "The approved purchase order PO-7830 uses 03-30, Cast-in-place concrete. Change ERP code 03-10 to 03-30 on INV-4100. The $2,500.00 total stays the same." : "In this simulation, the accounting admin restores G/L 5130 for concrete. The ERP will be checked before resuming."}</p><div class="foot">${btn("close", "Cancel")}${btn("apply-" + a, coding ? "Apply correction" : "Restore mapping", "", "primary")}</div>`,
    );
  }
  modal.close();
  if (a.startsWith("open-")) return openRun(a.slice(5));
  if (a.startsWith("start-")) {
    toast("Sending invoices to the local ERP…", true);
    await openRun(null, a.slice(6));
    $("notice").hidden = true;
    return;
  }
  toast(
    a === "resume"
      ? "Verifying and sending remaining invoices…"
      : "Checking the accounting records…",
    true,
  );
  r = await api("runs/" + r.id + "/" + a.replace("apply-", ""), {});
  query = "";
  filter = "all";
  tab = "fields";
  render();
  toast(
    r.phase === "complete"
      ? "100 invoices reconciled."
      : r.phase === "blocked"
        ? "Read failed. No invoices were sent."
        : r.audit.count + " ERP records checked.",
  );
}
document.addEventListener("click", async (ev) => {
  const b = ev.target.closest("button");
  if (busy || !b) return;
  const d = b.dataset;
  if (d.page) return r ? go(d.page) : location.reload();
  if (d.row) return choose(Number(d.row));
  if (d.filter) {
    filter = d.filter;
    document
      .querySelectorAll("[data-filter]")
      .forEach((x) => x.classList.toggle("active", x === b));
    list();
    $("items").scrollTop = 0;
    return;
  }
  if (!d.act) return;
  busy = true;
  try {
    await execute(d.act);
  } catch (e) {
    modal.close();
    toast(e.message);
    if (r) {
      r = await api("runs/" + r.id);
      render();
    }
  } finally {
    busy = false;
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    list();
  }
});
async function init() {
  try {
    busy = true;
    const runs = await api("runs");
    await openRun(runs[0]?.id, "lost");
  } catch (e) {
    main.innerHTML = `<p class="loading">Could not load the local ERP. ${esc(e.message)} <button data-page="review" class="link">Reload</button></p>`;
  } finally {
    busy = false;
  }
}
init();

