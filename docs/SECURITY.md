# Drandee Security Architecture & Threat Model

**Baseline:** OWASP Top 10:2025 & OWASP ASVS Level 2  
**Security Contact:** `security@drandee.in` (Acknowledge <= 48h, Triage <= 5 business days, Critical remediation SLA <= 24h)

---

## 1. Assets & Data Classification
| Asset | Sensitivity | Storage / Transport |
|---|---|---|
| User Accounts & Credentials (`users`, `auth_sessions`, `refresh_tokens`, `password_reset_tokens`) | Critical / PII | Neon PostgreSQL (bcrypt + SHA-256 token hashes), Firebase Auth, `HttpOnly; Secure; SameSite=Lax` cookies |
| Personal Data & Compliance (`email`, `phone`, `data_export_jobs`, `account_deletion_requests`, `user_consents`) | High / DPDP PII | Neon PostgreSQL, ephemeral signed exports (`no-store`, `attachment`, `nosniff`), redacted from Pino logs |
| Creator Content & Media (`posts`, `drafts`, `media`, `upload_sessions`, `comments`) | Medium–High | Neon PostgreSQL + Supabase Storage (`drandee_media`), magic-byte + container validation, quarantine gate |
| Discovery & Engagement (`saved_searches`, `notifications`, `bookmarks`, `respects`) | Medium | Neon PostgreSQL, per-user scoped APIs |
| Secrets, Admin & Operations (`admin_audit_logs`, signing keys, service credentials) | Critical | Environment variables only (zero repo/client exposure), mandatory DB-verified ADMIN + TOTP |

---

## 2. Threat Actors & Trust Boundaries
- **Actors:** Anonymous visitor, authenticated user, creator, moderator (`MODERATOR`), admin (`ADMIN`), automated scraper/bot, malicious insider/compromised dependency.
- **Trust Boundaries:**
  1. **Browser -> Vercel CDN / Frontend:** Untrusted client input; enforced HTTPS/HSTS, strict CSP (`object-src 'none'`, `frame-ancestors 'none'`), DOM-safe rendering.
  2. **Vercel CDN -> Express API (`backend/app.js`):** Untrusted HTTP; CORS allowlist, per-IP + per-user rate limiters, strict schema validation, CSRF/cookie protections.
  3. **Express API -> Firebase Auth / Neon PostgreSQL / Upstash Redis:** Parameterized SQL only (`$1..$N`), DB-verified account status/role/`token_version`, `privacy_settings` cache invalidation.
  4. **Express API -> Supabase Storage:** Magic-byte + header/dimension verification, no SVG/polyglot execution, moderation quarantine before public CDN URL exposure.

---

## 3. Top 10 Abuse Cases & Controls
| # | Abuse Case | Control | OWASP Top 10:2025 / ASVS L2 |
|---|---|---|---|
| 1 | Enumerate users / scrape protected profiles & search results | Keyset/capped pagination (`limit <= 50`), protected shell redaction (`visibility.js`), per-IP/user search rate limits (`30/min`), unauth throttling | A01 Broken Access Control / V4.1, V4.2 |
| 2 | Account takeover via password reset or credential stuffing | `5/15m` per-account+IP lockout + exponential backoff, 15m single-use SHA-256 reset tokens, generic reset response, top-10k password blocklist, TOTP 2FA | A07 Auth Failures / V2.1, V2.2, V2.5, V2.8 |
| 3 | IDOR on posts, drafts, saved searches, notifications, bookmark collections, exports | Central authz (`backend/utils/authz.js`) enforcing owner/visibility checks, returning `404` for private/unowned resources (`test_idor_matrix.js`) | A01 Broken Access Control / V4.1, V4.2 |
| 4 | Upload SVG/HTML/polyglot payload for stored XSS or RCE | Reject `image/svg+xml` & dangerous prefixes, inspect magic bytes + MP4/WebM/PNG/JPEG/WebP structure, strip EXIF, serve downloads `nosniff` + `attachment` | A05 Injection & A08 Integrity / V12.1–V12.5 |
| 5 | Abuse upload API for free storage or quota exhaustion | Chunk checksums + size caps, per-user rate limits (`3/min`, `5/day`, max 2 open sessions), orphan cleanup job, MIME + duration/dimension bounds | A06 Insecure Design / V12.1, V13.2 |
| 6 | Stolen JWT / refresh token replay or privilege persistence after demotion | `httpOnly` rotating refresh tokens with reuse detection, `users.token_version` bumped on password change/logout-all, DB role re-check (`role.js`) | A07 Auth Failures / V3.2, V3.3, V4.3 |
| 7 | SQL / NoSQL / Redirect / URL injection | `$1..$N` parameterized SQL + CI interpolation guard (`check_sql_injection.js`), strict schema stripping unknown keys, `http/https` URL & relative-path checks | A05 Injection / V5.1–V5.3 |
| 8 | Stale public cache leaking newly private posts/profiles | `clearPublicCaches()` + `users.is_protected` sync on every privacy toggle (`privacy.js`, `settings.js`), `Cache-Control: no-store` on private/auth responses | A01 Broken Access Control / V4.1, V8.2 |
| 9 | Unaudited admin privilege abuse or leaked secrets in logs/bundle | DB-verified `ADMIN` + TOTP requirement, immutable `admin_audit_logs` on sensitive mutations, Pino PII redaction (emails/phones/tokens), CI secret scans | A09 Logging & A02 Misconfig / V7.1, V7.4, V14.2 |
| 10 | Automated abuse (comment/like/follow spam) or dependency supply-chain compromise | Dual IP+user limiters + `429` anomaly monitoring, `npm audit --omit=dev` gate, Dependabot + `.github/workflows/security.yml` | A03 Supply Chain & A06 Design / V14.2, V13.2 |

---

## 4. Incident Response, Backup & Break-Glass Policy
- **Incident Response Runbook:**
  1. **Detect:** Anomaly alerts (`401/403/429` spikes, `5xx > 1%`, repeated failed logins, upload magic-byte rejections) + `/api/health/deep` failures.
  2. **Contain:** Revoke compromised sessions (`DELETE /api/security/sessions/all`, bump `token_version`), block offending IP/actor, disable affected feature flag or quarantine media.
  3. **Rotate Secrets:** Immediately rotate `SUPABASE_SECRET_KEY`, `EXPORT_SECRET`, JWT/cookie signing keys, and Firebase admin credentials in Render/Vercel env; verify zero leaked literals in repo.
  4. **Notify:** Follow DPDP Act timelines and internal escalation; inform affected users when PII exposure occurs and coordinate `security@drandee.in` advisories.
  5. **Post-Mortem:** Root cause within 72h, regression test added to `test_security_hardening.js` / `test_idor_matrix.js`.
- **Backup & Restore SLA:** Neon PostgreSQL PITR / daily automated snapshots (RPO <= 24h, RTO <= 4h). Monthly dry-run restore test into isolated branch DB verifying `users`, `posts`, and `admin_audit_logs` row counts and schema parity.
- **Break-Glass Admin Policy:** All `ADMIN` mutations require DB-verified `role = 'ADMIN'`, verified `account_status = 'ACTIVE'`, TOTP verification when enabled (`ADMIN` mandatory in prod), and write an immutable row to `admin_audit_logs` (`admin_id`, `action`, `target_type`, `target_id`, `metadata`, `ip_address`).
