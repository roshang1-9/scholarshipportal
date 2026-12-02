# ST Scholarship Portal (backend + database)

Node.js 22.13+ (or newer) + Express + built-in SQLite (node:sqlite, no compiling). No demo accounts: the first admin is created from the command line.

## Run
    npm install
    node create-admin.js admin "YourStrongPass123" "Administrator"
    npm start              # http://localhost:3000
Production: set NODE_ENV=production and serve over HTTPS (cookie becomes Secure).

## What it does
- Passwords hashed with bcrypt (cost 12); only the hash is stored.
- Login sets a random session token in an HttpOnly, SameSite=Lax cookie; only its SHA-256 is stored in the sessions table.
- Roles enforced on the server for every route (student vs admin). Admins cannot self-register.
- Login throttling: 5 failed tries locks that IP+username for 15 minutes.
- CSRF defence: SameSite cookie plus required X-Requested-With header on all non-GET calls.
- Parameterised SQL everywhere; Aadhaar stored as last 4 digits only; audit table logs logins, applications and approvals.
- Database file: portal.db (tables: users, sessions, profiles, applications, audit).

## Not included yet
Real OCR, DigiLocker/NSP integration, email/SMS alerts, password reset, rate limiting beyond login.
