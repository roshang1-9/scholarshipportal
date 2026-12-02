const $ = i => document.getElementById(i);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STAGES = ["Submitted", "Institute verified", "District verified", "State approved", "DBT disbursed"];
const TABS = { student: [["profile", "Profile"], ["schemes", "Schemes"], ["docs", "Documents"], ["apply", "Apply & Track"], ["chat", "Assistant"]], admin: [["admin", "Admin"]] };
const ALL = ["profile", "schemes", "docs", "apply", "chat", "admin"];
let me = null, mode = "login";

const API_BASE = "https://scholarshipportal-backend-usej.onrender.com";

async function api(path, method = "GET", body) {
  const r = await fetch(API_BASE + "/api" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "sts"
    },
    credentials: "include",
    body: body ? JSON.stringify(body) : undefined
  });

  const j = await r.json().catch(() => ({}));

  if (!r.ok) {
    if (r.status === 401 && me) leave();
    throw new Error(j.error || "Request failed");
  }

  return j;
}
function go(k) {
  ALL.forEach(x => $("p-" + x).classList.toggle("hide", x !== k));
  [...$("nav").children].forEach(b => b.classList.toggle("on", b.dataset.k === k));
  ({ profile: loadProfile, schemes: renderSchemes, apply: renderApply, admin: renderAdmin }[k] || (() => {}))();
}
function enter(u) {
  me = u; document.body.className = "in"; $("who").textContent = u.name + " (" + u.role + ")";
  $("nav").innerHTML = "";
  TABS[u.role].forEach(([k, t]) => { const b = document.createElement("button"); b.textContent = t; b.dataset.k = k; b.onclick = () => go(k); $("nav").appendChild(b); });
  go(TABS[u.role][0][0]);
}
function leave() { me = null; document.body.className = "out"; $("lp").value = ""; }

// ---- login / register
function setMode(reg) {
  mode = reg ? "reg" : "login";
  $("fReg").classList.toggle("hide", !reg); $("fRole").classList.toggle("hide", reg);
  $("go1").textContent = reg ? "Create account" : "Sign in";
  $("tLogin").className = reg ? "" : "p"; $("tReg").className = reg ? "p" : ""; $("lmsg").textContent = "";
}
async function submitLogin() {
  const m = $("lmsg"); m.textContent = "";
  try {
    const b = { username: $("lu").value.trim(), password: $("lp").value, remember: $("rem").checked };
    const j = mode === "reg" ? await api("/register", "POST", { ...b, name: $("rName").value }) : await api("/login", "POST", { ...b, role: $("lr").value });
    $("lp").value = ""; enter(j.user);
  } catch (e) { m.textContent = e.message; }
}
$("tLogin").onclick = () => setMode(false); $("tReg").onclick = () => setMode(true);
$("go1").onclick = submitLogin; $("lp").onkeydown = e => { if (e.key === "Enter") submitLogin(); };
$("logout").onclick = async () => { try { await api("/logout", "POST", {}); } catch (e) {} leave(); };

// ---- profile
async function loadProfile() {
  const p = await api("/profile");
  if (p.dob) $("dob").value = p.dob; if (p.aadhaar_last4) $("aad").value = p.aadhaar_last4;
  if (p.state) $("state").value = p.state; if (p.category) $("cat").value = p.category;
  if (p.income != null) $("inc").value = p.income; if (p.level) $("lvl").value = p.level; if (p.percentage != null) $("pct").value = p.percentage;
}
$("save").onclick = async () => {
  try {
    await api("/profile", "PUT", { dob: $("dob").value, aadhaar_last4: $("aad").value, state: $("state").value, category: $("cat").value, income: $("inc").value, level: $("lvl").value, percentage: $("pct").value });
    $("saved").textContent = "Saved."; setTimeout(() => go("schemes"), 400);
  } catch (e) { $("saved").textContent = e.message; }
};

// ---- schemes
async function renderSchemes() {
  try {
    const list = await api("/schemes");
    $("schemeList").innerHTML = list.map(s => `<div class="card"><b>${esc(s.name)}</b> ${s.eligible ? `<span class="tag">Eligible · match ${s.score}%</span>` : '<span class="tag e">Not eligible</span>'}<div class="mu">${esc(s.amount)} · Deadline: ${esc(s.deadline)}</div>${s.eligible ? "" : `<div class="mu">${esc(s.reasons.join("; "))}</div>`}</div>`).join("");
  } catch (e) { $("schemeList").textContent = e.message; }
}

// ---- documents
$("verify").onclick = async () => {
  try {
    const j = await api("/documents/verify", "POST", { certName: $("dName").value, certCategory: $("dCat").value, certIncome: $("dInc").value, marksName: $("dMName").value, marksPct: $("dPct").value, issueDate: $("dIss").value });
    $("docOut").innerHTML = (j.findings.length ? j.findings.map(f => `<div><span class="tag ${f.level === "error" ? "e" : "w"}">${f.level === "error" ? "Mismatch" : "Check"}</span> ${esc(f.text)}</div>`).join("") : '<span class="tag">All documents consistent</span>') + `<p class="mu">Rejection risk score: <b>${j.risk}/100</b></p>`;
  } catch (e) { $("docOut").textContent = e.message; }
};

// ---- apply and track
async function renderApply() {
  try {
    const s = (await api("/schemes")).filter(x => x.eligible);
    $("appScheme").innerHTML = s.length ? s.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("") : '<option value="">No eligible scheme</option>';
  } catch (e) { $("appScheme").innerHTML = ""; $("appMsg").textContent = e.message; }
  const mine = await api("/applications/mine");
  $("track").innerHTML = mine.map(a => `<div class="card"><b>${esc(a.ref)}</b> ${esc(a.scheme)} <span class="mu">${esc(a.created_at)}</span>${STAGES.map((s, i) => `<div class="step"><span class="dot ${i <= a.stage ? "d" : ""}"></span>${s}</div>`).join("")}</div>`).join("");
}
$("submitApp").onclick = async () => {
  try { const j = await api("/applications", "POST", { schemeId: $("appScheme").value }); $("appMsg").textContent = "Submitted. Reference " + j.ref; renderApply(); }
  catch (e) { $("appMsg").textContent = e.message; }
};

// ---- admin
async function renderAdmin() {
  const rows = await api("/admin/applications"), c = [0, 0, 0, 0, 0];
  rows.forEach(a => c[a.stage]++);
  const kp = [["Total applications", rows.length], ["Pending verification", c[0] + c[1] + c[2]], ["Disbursed", c[4]], ["High-risk flagged", rows.filter(a => a.risk >= 60).length]];
  $("kpis").innerHTML = kp.map(k => `<div class="card" style="margin:0"><div class="mu">${k[0]}</div><div style="font-size:24px;font-weight:600">${k[1]}</div></div>`).join("");
  const mx = Math.max(1, ...c);
  $("chart").innerHTML = STAGES.map((s, i) => `<div class="step"><span style="width:140px">${s}</span><div class="bar" style="width:${Math.round(c[i] / mx * 60)}%"></div> ${c[i]}</div>`).join("");
  $("tbl").innerHTML = "<tr><th>Ref</th><th>Student</th><th>State</th><th>Scheme</th><th>Stage</th><th>Risk</th><th>Action</th></tr>" + rows.map(a =>
    `<tr><td>${esc(a.ref)}</td><td>${esc(a.name)}${a.possibleDuplicate ? ' <span class="tag e">duplicate?</span>' : ""}</td><td>${esc(a.state)}</td><td>${esc(a.scheme)}</td><td>${STAGES[a.stage]}</td><td><span class="tag ${a.risk >= 60 ? "e" : a.risk >= 30 ? "w" : ""}">${a.risk}</span></td><td>${a.stage < 4 ? `<button data-id="${a.id}">Approve</button>` : "Done"}</td></tr>`).join("");
}
$("tbl").onclick = async e => { const id = e.target.dataset && e.target.dataset.id; if (id) { try { await api("/admin/applications/" + id + "/advance", "POST", {}); } catch (x) { alert(x.message); } renderAdmin(); } };

// ---- assistant (rule based)
const KB = [[/document|certificate/, "You need: caste (tribe) certificate, income certificate, marksheet, Aadhaar-linked bank passbook and institute bonafide."], [/deadline|last date/, "Deadlines vary by scheme and year, usually Sept–Oct. See the Schemes tab."], [/status|track/, "Open Apply & Track to see your stage."], [/income/, "Sample post-matric ST limit here is ₹2.5 lakh. Verify on the official portal."], [/reject|why/, "Common causes: name mismatch, outdated certificate, wrong bank details, duplicate application. Run Document check first."], [/dbt|payment|money/, "Payment comes by DBT after state approval. Your bank account must be Aadhaar-seeded."]];
function say(t, c) { const d = document.createElement("div"); d.className = "m " + c; d.textContent = t; $("chat").appendChild(d); $("chat").scrollTop = 1e9; }
function ask() { const q = $("q").value.trim(); if (!q) return; say(q, "u"); $("q").value = ""; const r = KB.find(k => k[0].test(q.toLowerCase())); say(r ? r[1] : "Sorry, I did not get that. Try documents, deadline, status, income or payment.", "b"); }
$("send").onclick = ask; $("q").onkeydown = e => { if (e.key === "Enter") ask(); };
say("Hello! I can help with documents, deadlines, status and payments.", "b");

api("/me").then(j => enter(j.user)).catch(() => {});
