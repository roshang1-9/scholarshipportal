const express = require("express"), crypto = require("crypto"), bcrypt = require("bcryptjs"), path = require("path");
const db = require("./db");
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "50kb" }));
const PROD = process.env.NODE_ENV === "production", TTL = 7 * 864e5, SHORT = 8 * 36e5, COOKIE = "sts_sid";

app.use((q, r, n) => {
  r.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'" });
  // CSRF defence: SameSite cookie + custom header required on every state-changing call
  if (q.method !== "GET" && q.get("X-Requested-With") !== "sts") return r.status(403).json({ error: "Bad request" });
  n();
});

const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const cookies = q => { const o = {}; (q.headers.cookie || "").split(";").forEach(p => { const i = p.indexOf("="); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; };
const audit = (uid, action, detail) => db.prepare("INSERT INTO audit(user_id,action,detail) VALUES(?,?,?)").run(uid, action, detail || "");

function startSession(res, uid, remember) {
  const t = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(sha(t), uid, Date.now() + (remember ? TTL : SHORT));
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: "lax", secure: PROD, path: "/", maxAge: remember ? TTL : undefined });
}
function auth(q, r, n) {
  const t = cookies(q)[COOKIE];
  if (t) {
    const row = db.prepare("SELECT u.id,u.username,u.name,u.role,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?").get(sha(t));
    if (row && row.expires_at > Date.now()) { q.user = row; return n(); }
  }
  r.status(401).json({ error: "Not signed in" });
}
const need = role => (q, r, n) => q.user.role === role ? n() : r.status(403).json({ error: "Forbidden" });

// ---- login throttling (per IP + username)
const tries = new Map();
const locked = k => (tries.get(k) || { until: 0 }).until > Date.now();
const failed = k => { const t = tries.get(k) || { n: 0, until: 0 }; if (++t.n >= 5) { t.until = Date.now() + 15 * 60e3; t.n = 0; } tries.set(k, t); };
const DUMMY = bcrypt.hashSync("not-a-real-password", 12);

// ---- auth routes
app.post("/api/register", (q, r) => {
  const { name, username, password } = q.body || {}, u = String(username || "").toLowerCase();
  if (!/^[a-z0-9_.]{3,30}$/.test(u)) return r.status(400).json({ error: "Username: 3-30 letters, digits, _ or ." });
  if (String(name || "").trim().length < 2 || String(name).length > 80) return r.status(400).json({ error: "Enter your full name" });
  if (typeof password !== "string" || password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) return r.status(400).json({ error: "Password: 8+ characters with letters and digits" });
  if (db.prepare("SELECT 1 FROM users WHERE username=?").get(u)) return r.status(409).json({ error: "Username already taken" });
  const id = db.prepare("INSERT INTO users(username,name,role,pw_hash) VALUES(?,?,'student',?)").run(u, name.trim(), bcrypt.hashSync(password, 12)).lastInsertRowid;
  db.prepare("INSERT INTO profiles(user_id) VALUES(?)").run(id);
  audit(id, "register");
  startSession(r, id, true);
  r.json({ user: { username: u, name: name.trim(), role: "student" } });
});
app.post("/api/login", (q, r) => {
  const { username, password, role, remember } = q.body || {}, u = String(username || "").toLowerCase(), key = q.ip + "|" + u;
  if (locked(key)) return r.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  const row = db.prepare("SELECT * FROM users WHERE username=?").get(u);
  const ok = bcrypt.compareSync(String(password || ""), row ? row.pw_hash : DUMMY) && row && row.role === role;
  if (!ok) { failed(key); audit(row ? row.id : null, "login_failed", u); return r.status(401).json({ error: "Invalid credentials or role" }); }
  tries.delete(key);
  startSession(r, row.id, !!remember);
  audit(row.id, "login");
  r.json({ user: { username: row.username, name: row.name, role: row.role } });
});
app.post("/api/logout", (q, r) => {
  const t = cookies(q)[COOKIE];
  if (t) db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha(t));
  r.clearCookie(COOKIE, { path: "/" }); r.json({ ok: true });
});
app.get("/api/me", auth, (q, r) => r.json({ user: { username: q.user.username, name: q.user.name, role: q.user.role } }));

// ---- schemes (sample rules: verify on scholarships.gov.in)
const SCHEMES = [
  { id: "pre", name: "Pre-Matric Scholarship for ST", lvl: ["pre"], cap: 250000, min: 0, cat: ["ST"], amount: "₹2,250–5,000 per year", deadline: "31 Oct" },
  { id: "post", name: "Post-Matric Scholarship for ST", lvl: ["post"], cap: 250000, min: 0, cat: ["ST"], amount: "Course fees + maintenance allowance", deadline: "31 Oct" },
  { id: "top", name: "Top Class Education for ST", lvl: ["post"], cap: 800000, min: 60, cat: ["ST"], amount: "Full tuition + living allowance", deadline: "30 Sep" },
  { id: "nfst", name: "National Fellowship for ST (NFST)", lvl: ["phd"], cap: 600000, min: 55, cat: ["ST"], amount: "Monthly fellowship + contingency", deadline: "Notified yearly" },
  { id: "nos", name: "National Overseas Scholarship for ST", lvl: ["abroad"], cap: 800000, min: 60, cat: ["ST"], amount: "Tuition + maintenance abroad", deadline: "Notified yearly" }
];
function elig(p, s) {
  const why = [];
  if (!s.cat.includes(p.category)) why.push("Category " + p.category + " not covered");
  if (!s.lvl.includes(p.level)) why.push("Course level mismatch");
  if (p.income > s.cap) why.push("Income above ₹" + s.cap.toLocaleString("en-IN"));
  if (p.percentage < s.min) why.push("Needs " + s.min + "%+ marks");
  const ok = !why.length;
  return { ok, why, score: ok ? Math.min(99, 60 + Math.round((s.cap - p.income) / s.cap * 20) + Math.round((p.percentage - s.min) / 5)) : 0 };
}
const complete = p => p && p.category && p.level && p.income != null && p.percentage != null;
const getProfile = id => db.prepare("SELECT * FROM profiles WHERE user_id=?").get(id);

// ---- student routes
app.get("/api/profile", auth, need("student"), (q, r) => r.json(getProfile(q.user.id)));
app.put("/api/profile", auth, need("student"), (q, r) => {
  const b = q.body || {}, inc = Number(b.income), pct = Number(b.percentage);
  if (!/^\d{4}$/.test(String(b.aadhaar_last4))) return r.status(400).json({ error: "Aadhaar: last 4 digits only" });
  if (!["ST", "SC", "OBC", "General"].includes(b.category)) return r.status(400).json({ error: "Invalid category" });
  if (!["pre", "post", "phd", "abroad"].includes(b.level)) return r.status(400).json({ error: "Invalid course level" });
  if (!Number.isInteger(inc) || inc < 0 || inc > 1e8) return r.status(400).json({ error: "Invalid income" });
  if (!(pct >= 0 && pct <= 100)) return r.status(400).json({ error: "Percentage must be 0-100" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.dob))) return r.status(400).json({ error: "Invalid date of birth" });
  db.prepare("UPDATE profiles SET dob=?,aadhaar_last4=?,state=?,category=?,income=?,level=?,percentage=? WHERE user_id=?")
    .run(b.dob, String(b.aadhaar_last4), String(b.state || "").slice(0, 40), b.category, inc, b.level, pct, q.user.id);
  audit(q.user.id, "profile_update"); r.json({ ok: true });
});
app.get("/api/schemes", auth, need("student"), (q, r) => {
  const p = getProfile(q.user.id);
  if (!complete(p)) return r.status(400).json({ error: "Save your profile first" });
  r.json(SCHEMES.map(s => { const e = elig(p, s); return { id: s.id, name: s.name, amount: s.amount, deadline: s.deadline, eligible: e.ok, score: e.score, reasons: e.why }; }).sort((a, b) => b.score - a.score));
});
function lev(a, b) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}
const nm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
app.post("/api/documents/verify", auth, need("student"), (q, r) => {
  const p = getProfile(q.user.id), b = q.body || {}, f = [];
  if (!complete(p)) return r.status(400).json({ error: "Save your profile first" });
  const d1 = lev(nm(q.user.name), nm(b.certName)), d2 = lev(nm(q.user.name), nm(b.marksName));
  if (d1) f.push({ level: d1 <= 2 ? "warn" : "error", text: "Name differs on caste certificate (edit distance " + d1 + ")" });
  if (d2) f.push({ level: d2 <= 2 ? "warn" : "error", text: "Name differs on marksheet (edit distance " + d2 + ")" });
  if (b.certCategory !== p.category) f.push({ level: "error", text: "Category on certificate differs from profile" });
  if (Number(b.certIncome) !== p.income) f.push({ level: "error", text: "Income on certificate differs from profile" });
  if (Math.abs(Number(b.marksPct) - p.percentage) > 0.5) f.push({ level: "error", text: "Marksheet percentage differs from profile" });
  const iss = new Date(b.issueDate);
  if (!isNaN(iss) && (Date.now() - iss) / 864e5 > 365) f.push({ level: "warn", text: "Certificate is older than 1 year" });
  const risk = Math.min(100, f.reduce((a, x) => a + (x.level === "error" ? 30 : 12), 0));
  db.prepare("UPDATE profiles SET risk=? WHERE user_id=?").run(risk, q.user.id);
  r.json({ findings: f, risk });
});
app.post("/api/applications", auth, need("student"), (q, r) => {
  const p = getProfile(q.user.id), s = SCHEMES.find(x => x.id === (q.body || {}).schemeId);
  if (!s) return r.status(400).json({ error: "Unknown scheme" });
  if (!complete(p)) return r.status(400).json({ error: "Save your profile first" });
  if (!elig(p, s).ok) return r.status(403).json({ error: "Not eligible for this scheme" });
  try {
    const id = db.prepare("INSERT INTO applications(user_id,scheme_id,risk) VALUES(?,?,?)").run(q.user.id, s.id, p.risk || 0).lastInsertRowid;
    const ref = "STS" + (1000 + Number(id));
    db.prepare("UPDATE applications SET ref=? WHERE id=?").run(ref, id);
    audit(q.user.id, "apply", s.id); r.json({ ref });
  } catch (e) { r.status(409).json({ error: "You have already applied for this scheme" }); }
});
app.get("/api/applications/mine", auth, need("student"), (q, r) =>
  r.json(db.prepare("SELECT ref,scheme_id,stage,risk,created_at FROM applications WHERE user_id=? ORDER BY id DESC").all(q.user.id)
    .map(a => ({ ...a, scheme: (SCHEMES.find(s => s.id === a.scheme_id) || {}).name }))));

// ---- admin routes
app.get("/api/admin/applications", auth, need("admin"), (q, r) => {
  const rows = db.prepare(`SELECT a.id,a.ref,a.scheme_id,a.stage,a.risk,a.created_at,u.name,p.state,p.aadhaar_last4,p.dob
    FROM applications a JOIN users u ON u.id=a.user_id LEFT JOIN profiles p ON p.user_id=a.user_id ORDER BY a.id DESC`).all();
  r.json(rows.map(x => ({ ...x, scheme: (SCHEMES.find(s => s.id === x.scheme_id) || {}).name,
    possibleDuplicate: x.aadhaar_last4 && rows.some(o => o.id !== x.id && o.name !== x.name && o.aadhaar_last4 === x.aadhaar_last4 && o.dob === x.dob) })));
});
app.post("/api/admin/applications/:id/advance", auth, need("admin"), (q, r) => {
  const res = db.prepare("UPDATE applications SET stage=stage+1 WHERE id=? AND stage<4").run(Number(q.params.id));
  if (!res.changes) return r.status(400).json({ error: "Cannot advance" });
  audit(q.user.id, "advance", q.params.id); r.json({ ok: true });
});

app.use(express.static(path.join(__dirname, "public")));
setInterval(() => db.prepare("DELETE FROM sessions WHERE expires_at<?").run(Date.now()), 36e5).unref();
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Portal running on http://localhost:" + PORT));
