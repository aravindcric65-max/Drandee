# Drandee SEO Submission Checklist (Owner Action Required)

> Automated code, sitemap, robots.txt, and canonical validation can be completed locally, but **Google Search Console** and **Bing Webmaster Tools** ownership verification and sitemap submission require your signed-in domain owner accounts.

---

## 1. Google Search Console

1. Sign in to [Google Search Console](https://search.google.com/search-console) with your site owner Google account.
2. Add a **Domain property** for `drandee.in` (do not limit to URL-prefix alone so subdomains and root HTTPS are covered cleanly):
   - Copy the **TXT** verification record (`google-site-verification=...`).
   - Add the TXT record at the root (`@`) in your DNS provider (Cloudflare / registrar).
   - Wait for DNS propagation and click **Verify** in Search Console.
3. Submit the sitemap:
   - Open **Indexing → Sitemaps**.
   - Enter `https://drandee.in/sitemap.xml` and click **Submit**.
   - Note: Because the Render free tier can take ~1–2s on a cold hit, if the very first fetch shows `Couldn't fetch`, click **Resubmit** once or warm `https://drandee.in/sitemap.xml` first.
4. Request indexing for key landing and post URLs using **URL Inspection**:
   - Inspect `https://drandee.in/` → click **Test Live URL** → click **Request Indexing**.
   - Inspect `https://drandee.in/about` → click **Test Live URL** → click **Request Indexing**.
   - Inspect one public post URL from `sitemap.xml` (e.g. `https://drandee.in/v/33`) → click **Test Live URL** → click **Request Indexing**.

---

## 2. Bing Webmaster Tools

1. Sign in to [Bing Webmaster Tools](https://www.bing.com/webmasters).
2. Choose **Import from Google Search Console** (fastest after Step 1 above), or add `https://drandee.in` manually and verify via DNS CNAME / XML file / `msvalidate.01` meta tag in `frontend/public/index.html`.
3. Submit the sitemap:
   - Open **Sitemaps → Submit sitemap**.
   - Submit `https://drandee.in/sitemap.xml`.
4. Optionally submit `https://drandee.in/`, `https://drandee.in/about`, and a public `/v/:id` URL under **URL Submission**.

---

## 3. Where to Read Status & Timeline Expectations

- **Sitemaps report** (Google Search Console → *Sitemaps* / Bing → *Sitemaps*):
  - Check **Status** (`Success` vs `Couldn't fetch`) and **Discovered URLs** (should match the public URLs in `https://drandee.in/sitemap.xml`).
- **Indexing / Pages report** (Google Search Console → *Indexing → Pages*, and *URL Inspection*):
  - Shows which URLs are **Indexed** vs **Discovered – currently not indexed** or **Crawled – currently not indexed**.
- **Timeline note:** Crawling and full indexing by Google and Bing typically take **several days to a few weeks** after submission. Submitting the sitemap today queues discovery, so `"indexed"` status cannot be confirmed immediately on submission day.
