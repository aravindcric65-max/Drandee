'use strict';
/**
 * reportNotify BullMQ job handler
 *
 * Sends a brief admin-only notification for new reports.
 * NEVER includes reporter identity or free-text in the email.
 * Provider selected via MAIL_PROVIDER env var ('resend' or 'gmail').
 *
 * This file is a stub that logs and returns if the env vars are not set.
 * Actual sending is wired after the operator sets MAIL_PROVIDER + MAIL_API_KEY.
 */

const { logger } = require('../../utils/logger');

// Strip line-break chars to prevent header injection
function safeHeaderValue(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\r\n\t]/g, ' ').trim().slice(0, 200);
}

// HTML-escape for body content
function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function reportNotifyHandler(jobData) {
  const { reportId, type, target_type, reason_code, status, created_at } = jobData;

  const to   = process.env.REPORT_NOTIFY_TO;
  const from = process.env.MAIL_FROM;
  const provider = (process.env.MAIL_PROVIDER || '').toLowerCase();
  const apiKey   = process.env.MAIL_API_KEY;

  // If not configured, log and exit cleanly (non-fatal)
  if (!to || !from || !provider || !apiKey) {
    logger.info(
      { reportId, reason: 'mail_not_configured' },
      '[reportNotify] Mail vars not set — skipping email for report'
    );
    return;
  }

  const subject = safeHeaderValue(
    `[Drandee] New ${type} report #${reportId} — ${reason_code}`
  );

  const reviewLink = `${process.env.VITE_SITE_URL || process.env.SITE_URL || process.env.REACT_APP_SITE_URL || 'https://drandee.in'}/admin/reports`;

  const htmlBody = `
<!DOCTYPE html><html><body style="font-family:sans-serif;color:#222;max-width:480px;margin:auto">
  <h2 style="color:#7F77DD">New report received</h2>
  <table style="border-collapse:collapse;width:100%">
    <tr><td style="padding:6px 12px;font-weight:bold;background:#f4f4f8">Report ID</td>
        <td style="padding:6px 12px">#${esc(reportId)}</td></tr>
    <tr><td style="padding:6px 12px;font-weight:bold;background:#f4f4f8">Type</td>
        <td style="padding:6px 12px">${esc(type)}</td></tr>
    <tr><td style="padding:6px 12px;font-weight:bold;background:#f4f4f8">Target</td>
        <td style="padding:6px 12px">${esc(target_type)}</td></tr>
    <tr><td style="padding:6px 12px;font-weight:bold;background:#f4f4f8">Reason</td>
        <td style="padding:6px 12px">${esc(reason_code)}</td></tr>
    <tr><td style="padding:6px 12px;font-weight:bold;background:#f4f4f8">Status</td>
        <td style="padding:6px 12px">${esc(status)}</td></tr>
    <tr><td style="padding:6px 12px;font-weight:bold;background:#f4f4f8">Received</td>
        <td style="padding:6px 12px">${esc(created_at)}</td></tr>
  </table>
  <p style="margin-top:20px">
    <a href="${esc(reviewLink)}" style="color:#7F77DD">Review reports &rarr;</a>
  </p>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e0e0e0"/>
  <p style="font-size:12px;color:#888">
    This notification contains no personal data. Report details are only visible in the admin console.
  </p>
</body></html>`.trim();

  if (provider === 'resend') {
    // Resend HTTP API — no additional npm package needed; uses built-in fetch
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: safeHeaderValue(from),
        to:   [safeHeaderValue(to)],
        subject,
        html: htmlBody,
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Resend API error ${response.status}: ${body.slice(0, 200)}`);
    }
    logger.info({ reportId, provider: 'resend' }, '[reportNotify] Email sent');

  } else if (provider === 'gmail') {
    // Gmail via nodemailer (requires MAIL_PROVIDER=gmail and nodemailer in package.json)
    // Stub — will be activated when nodemailer is approved and installed
    logger.warn({ reportId }, '[reportNotify] Gmail provider selected but nodemailer not yet wired — skipping');

  } else {
    logger.warn({ provider, reportId }, '[reportNotify] Unknown MAIL_PROVIDER — skipping');
  }
}

module.exports = reportNotifyHandler;
