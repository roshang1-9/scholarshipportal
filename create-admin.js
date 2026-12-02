// Usage: node create-admin.js <username> <password> "<Full Name>"
const bcrypt = require("bcryptjs");
const db = require("./db");
const [u, p, n] = process.argv.slice(2);
if (!u || !p || p.length < 10 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) {
  console.error('Usage: node create-admin.js <username> <password> "<Full Name>"  (password: 10+ chars, letters and digits)');
  process.exit(1);
}
try {
  db.prepare("INSERT INTO users(username,name,role,pw_hash) VALUES(?,?,?,?)")
    .run(u.toLowerCase(), n || "Administrator", "admin", bcrypt.hashSync(p, 12));
  console.log("Admin created:", u.toLowerCase());
} catch (e) { console.error("Could not create admin:", e.message); process.exit(1); }
