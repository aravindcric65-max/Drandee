# Drandee Lighthouse, Accessibility, Performance & API Speed Audit (Baseline)

Generated: 2026-12-10 (Repo `C:\dev\Drandee`, HEAD `c2b4b22`)

## 1. Lighthouse Mobile Emulation Scores (Baseline)

Executed with headless Chrome + `lighthouse@13.8.0` (`formFactor: 'mobile'`, `390x844`, `deviceScaleFactor: 2`, simulated mobile throttling).

### Live `https://drandee.in` (Pre-fix deployed build)
| Route | Final URL | Perf | A11y | BP | SEO | FCP | LCP | TBT | CLS |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `/` | `https://drandee.in/` | 97 | 96 | 100 | 100 | 1.1 s | 1.1 s | 190 ms | 0 |
| `/login` | `https://drandee.in/login` | 88 | 100 | 100 | 63 | 1.1 s | 1.1 s | 380 ms | 0 |
| `/u/kalvin` | `https://drandee.in/u/kalvin` | 84 | 84 | 100 | 100 | 1.1 s | 3.8 s | 250 ms | 0 |
| `/feed` (unauth) | `https://drandee.in/login?next=%2Ffeed` | 83 | 100 | 100 | 100 | 1.0 s | 4.2 s | 200 ms | 0 |

### Local Production Build (`C:\dev\Drandee\frontend\build`, gzip-enabled, Firebase auth for protected routes)
| Route | Perf | A11y | BP | SEO | FCP | LCP | TBT | CLS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `/` (unauth) | 85 | 96 | 100 | 100 | 3.3 s | 3.3 s | 50 ms | 0 |
| `/login` (unauth) | 91 | 100 | 100 | 63 | 2.8 s | 2.8 s | 50 ms | 0 |
| `/feed` (auth) | 82 | 87 | 100 | 63 | 0.9 s | 3.6 s | 330 ms | 0 |
| `/reels` (auth) | 89 | 92 | 100 | 63 | 0.9 s | 3.3 s | 210 ms | 0 |
| `/search` (auth) | 91 | 96 | 100 | 63 | 0.9 s | 3.2 s | 150 ms | 0 |
| `/u/kalvin` (auth) | 88 | 83 | 100 | 100 | 0.9 s | 3.6 s | 190 ms | 0 |

> Note: `/login`, `/feed`, `/reels`, and `/search` intentionally report SEO `63` because private/auth routes emit `noindex` and `/login` is disallowed in `robots.txt`. Live `/` and `/u/kalvin` score SEO `100`.

## 2. Accessibility Audit Findings (Baseline)

1. **Missing `alt` & Prohibited ARIA on Avatars (`DefaultAvatar.jsx:82-96`):**
   - Outer `<div>` sets `aria-label={creatorName || "User avatar"}` without a valid ARIA `role` → triggers Lighthouse `aria-prohibited-attr` on `/u/kalvin` and `/reels` (3 occurrences).
   - `<img alt="" ...>` inside `DefaultAvatar.jsx:96` sets empty `alt` even when representing the creator avatar.
2. **Icon Buttons Without `aria-label` (`Profile.jsx:758, 763, 792, 894, 1521`):**
   - `IBtn` ignores `aria-label` (Back button & Settings button unlabeled).
   - Mini QR button (`size={24}`) has no `aria-label` → 3 `button-name` failures on `/u/kalvin`.
   - Profile camera edit overlay at `Profile.jsx:792` uses `<div onClick={openEdit}>` instead of `<button type="button">`.
3. **Missing `<main>` Landmark (`Profile.jsx:767`):**
   - `/u/:username` and `/profile` trigger Lighthouse `landmark-one-main`.
4. **Feed ARIA & Touch Target Size (`Feed.jsx:529-625`, `FeedCreatorHeader.jsx:127`):**
   - `/feed` triggers `aria-required-children` because `role="feed"` contains non-article elements (pull-to-refresh / status spinners) and `target-size` (2 items).
5. **Contrast Failures (WCAG AA `< 4.5:1` text / `< 3.0:1` UI):**
   - **Light Theme (`index.css :root`):**
     - `--text-muted: #8A8A8F` on `#FFFFFF` = **3.44:1** (and **3.21:1** on `--bg-secondary: #F7F7F9`), failing `4.5:1` across `/`, `/login`, `/feed`, `/search`, `/u/kalvin`, and Navbar labels.
     - `--primary: #7F77DD` with `#FFFFFF` text or as text link = **3.76:1**, failing `4.5:1`.
     - Light-mode rank pills (`Newcomer #95A5A6` = **2.40:1**, `Novice #4ECDC4` = **1.81:1**).
   - **Dark Theme (`index.css [data-theme="dark"]`):**
     - Filled white text (`#FFFFFF`) on `--primary: #FF073A` (`+ Follow`, `Edit profile`, `Join as a Creator`, `Create a free account`) = **3.93:1** (< `4.5:1`, confirmed by Lighthouse `color-contrast`).
   - **Note on `DrandeeWordmark`:** Uses `-webkit-text-fill-color: transparent` with CSS gradient (`rgba(0,0,0,0)` reported by naive `getComputedStyle().color` check; visually high-contrast gradient).
6. **Focus-Visible Styles (`index.css:140-144` & component classes):**
   - `index.css` defines global `:focus-visible`, but components (`Navbar.jsx`, `FeedModeTabs.jsx`, `PostActions.jsx`, `FeedCreatorHeader.jsx`, `ContinueWatching.jsx`) use `focus:outline-none focus:ring-...` which applies ring on mouse clicks while buttons inside `Profile.jsx` rely on `outline: none` in global reset.
7. **`prefers-reduced-motion` (`index.css:279-284`):**
   - Only stops `.shimmer, .heartPop, .pulseGlow, .badgeGlow, .spinDisc`; Tailwind `.animate-spin` / `.animate-pulse` and Framer Motion (`framer-motion` animations) are not wrapped with `<MotionConfig reducedMotion="user">`.
8. **Modal Keyboard Access (`SaveModal.jsx`, `ViewersModal.jsx`, `Modal.jsx`):**
   - `CommentModal`, `MoreMenu`, `ReportModal`, `ShareModal` handle `Escape` + `role="dialog"`. `SaveModal`, `ViewersModal`, and generic `Modal` lack `Escape` handling and/or `role="dialog" aria-modal="true"`.

## 3. Performance & Bundle Baseline

- **Frontend Build (`npm run build`, gzipped):**
  - `main.abea751a.js`: **193.37 kB** (518 sources — eagerly pulls `Navbar`, `VideoUploadStudio`, `TextPostStudio`, `CreateChoice`, `@firebase/auth`, `framer-motion`/`motion-dom`)
  - `355.ba72f089.chunk.js`: **108.98 kB** (`html5-qrcode` eagerly pulled on `Profile` page load even before tapping QR Scan)
  - `910.d34e03bf.chunk.js`: **102.75 kB** (`recharts` + `es-toolkit` + `@reduxjs/toolkit` + `d3-*` — code-split on `/creator/*` analytics routes only)
  - `main.a8f3dd0f.css`: **15.81 kB**
- **Lighthouse Unused JS:** `main.abea751a.js` carries `~116–126 kB` (`~60–65%`) unused JS on initial `/`, `/login`, `/feed`, `/reels`, `/u/kalvin`.
- **Media:**
  - `ikTransform` / `resolveImage(..., width)` already appends `?tr=w-...,f-auto,q-80` in `DefaultAvatar`, `SafeImage`, `VideoPlayer`, `VideoPost`, and `Profile`, but `Search.jsx` (`u.avatar`, `thumb`, `creator.avatar`) and `HashtagPage.jsx` (`resolveMediaUrl`) bypass `resolveImage`.
  - `FeedCard.jsx` `<video>` lacks `preload="metadata"`.
- **Vercel Cache Headers (`frontend/vercel.json`):** `/static/(.*)` uses `max-age=31536000, immutable`, `index.html` uses `no-cache, no-store, must-revalidate`, while root icons/manifest/OG assets (`/favicon*`, `/logo192.png`, `/logo512.png`, `/apple-touch-icon.png`, `/og-image.png`, `/manifest.json`) lack explicit `Cache-Control` headers.

## 4. Render API Speed (TTFB Measured via `curl.exe`)

| Endpoint | HTTP | TLS | TTFB | Total | Notes |
|---|---:|---:|---:|---:|---|
| `https://drandee.onrender.com/healthz` (hit 1) | 200 | 0.275 s | 0.603 s | 0.603 s | Warm Render (already awake) |
| `https://drandee.onrender.com/healthz` (hit 2) | 200 | 0.169 s | 0.529 s | 0.529 s | Warm Render |
| `https://drandee.onrender.com/api/health` | 200 | — | 0.465 s | 0.465 s | Warm Render direct |
| `https://drandee.in/api/health` | 200 | — | 1.673 s | 1.673 s | Via Vercel proxy |
| `https://drandee.onrender.com/api/feed` (unauth) | 401 | 0.118 s | 0.405 s | 0.405 s | Warm Render direct |
| `https://drandee.onrender.com/api/home/feed` (unauth) | 401 | 0.183 s | 0.551 s | 0.551 s | Warm Render direct |
| `https://drandee.onrender.com/api/user/username/kalvin` | 200 | 0.152 s | 0.542 s | 0.542 s | Warm DB lookup (direct Render) |
| `https://drandee.in/api/user/username/kalvin` | 200 | 0.218 s | 0.953 s | 0.953 s | +412 ms overhead via Vercel proxy |
| `https://drandee.onrender.com/api/posts/user/28` | 200 | — | 0.542 s | 0.542 s | Warm DB query (direct Render) |
| `https://drandee.in/api/posts/user/28` | 200 | — | 0.596 s | 0.596 s | Via Vercel proxy |
| `https://drandee.onrender.com/sitemap.xml` | 200 | 0.118 s | 0.523 s | 0.523 s | Cached sitemap response |

**Diagnosis:** While warm, Render TTFB is **~400–600 ms** per request (`+0–1.2 s` additional latency when proxied through Vercel `/api/*` rewrites because Vercel opens an edge-to-Render hop). **Render free-tier sleep (cold start after ~15 min inactivity)** is not triggered during consecutive warm hits, **but IS the main cause of 15–50+ second multi-second/timeout spikes on the first user request after idle**, compounded by Vercel's serverless/proxy timeout on long cold starts.

---

## 5. Fixes Applied (Separate Local Commits — Unpushed)

1. **`9f43261`** — `fix(a11y): landmarks, avatar ARIA, icon button labels, feed target sizes, and modal Escape`
2. **`adf30eb`** — `fix(a11y): WCAG AA contrast tokens, primary button contrast, and prefers-reduced-motion`
3. **`68b7c17`** — `perf(frontend): lazy-load Navbar, upload studios, QR scanner, and feed modals; video preload and Vercel asset caching`

## 6. Before vs. After Verification (Local Production Build, Mobile Emulation)

### Bundle Size (Gzipped)
| Asset | Before | After | Delta |
|---|---:|---:|---:|
| `main.*.js` | `193.37 kB` | `163.43 kB` | **-29.94 kB** |
| `main.*.css` | `15.81 kB` | `12.24 kB` | **-3.58 kB** |

### Lighthouse Scores & Web Vitals (Local Production Build, Mobile)
| Route | Perf (Before → After) | A11y (Before → After) | SEO | LCP (Before → After) | TBT (Before → After) | CLS |
|---|---|---|---|---|---|---|
| `/` | 85 → **87** | 96 → **100** | 100 | 3.3 s → **3.2 s** | 50 ms → **10 ms** | 0 → 0 |
| `/login` | 91 → **90** | 100 → **100** | 63 | 2.8 s → **2.8 s** | 50 ms → **20 ms** | 0 → 0 |
| `/feed` (auth) | 82 → **79** | 87 → **96** | 63 | 3.6 s → 4.5 s | 330 ms → **90 ms** | 0 → 0 |
| `/reels` (auth) | 89 → **89** | 92 → **100** | 63 | 3.3 s → **3.2 s** | 210 ms → **0 ms** | 0 → 0 |
| `/search` (auth) | 91 → **100** | 96 → **96** | 63 | 3.2 s → **0.8 s** | 150 ms → **90 ms** | 0 → 0 |
| `/u/kalvin` (auth) | 88 → **92** | 83 → **99** | 100 | 3.6 s → **2.6 s** | 190 ms → **110 ms** | 0 → 0 |

### DOM Accessibility & Contrast Audit (Before → After)
- **`/` (Dark & Light):** Contrast failures `2` (dark) / `16` (light) → **0 / 0**
- **`/feed` (Dark & Light):** Contrast failures `1` (dark) / `16` (light) → **0 / 0**; `aria-required-children` resolved
- **`/reels` (Dark):** Contrast failures `1` → **0**; `aria-prohibited-attr` (`3` items) resolved (note: in Light theme, DOM walk still flagged `7` overlay elements on `/reels` where `#1a1a1c` audio pill uses light-theme `--text-primary` or transparent header overlays sit over `document.body`)
- **`/search` (Dark & Light):** DOM contrast failures `0` (dark) / `6` (light) → **0 / 0** (Lighthouse flagged 1 remaining item on `/search`)
- **`/u/kalvin` (Dark & Light):** Missing `alt` `1` → **0**; Unlabeled buttons `3` → **0**; Contrast failures `1` (dark) / `16` (light) → **0 / 0** (Lighthouse `svg-img-alt` remains on mini QR `<QRCodeSVG>`)

