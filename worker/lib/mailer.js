import { escapeHtml } from "./security.js";

function parseAdminEmails(env) {
  const list = new Set();
  if (env?.ADMIN_NOTIFY_EMAIL) {
    list.add(env.ADMIN_NOTIFY_EMAIL.trim().toLowerCase());
  }
  if (env?.ADMIN_EMAILS) {
    for (const raw of env.ADMIN_EMAILS.split(",")) {
      const cleaned = raw.trim().toLowerCase();
      if (cleaned) list.add(cleaned);
    }
  }
  if (list.size === 0) {
    list.add("ops@clearlineexpress.com");
  }
  return Array.from(list);
}

function buildEmailHtml({ appName, headline, trackingNo, suiteId, userName, statusLabel, detailsRows, actionNote }) {
  const rowsHtml = detailsRows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#64748b;font-family:monospace;text-transform:uppercase;width:36%;">${escapeHtml(label)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0b1320;font-weight:600;">${escapeHtml(value)}</td>
        </tr>`
    )
    .join("");

  return `
  <div style="background:#f4f5f7;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0b1320;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0b1320;padding:18px 24px;border-bottom:3px solid #ffb000;">
        <div style="font-family:monospace;font-size:11px;letter-spacing:0.15em;text-transform:uppercase;color:#ffb000;font-weight:700;">
          ${escapeHtml(appName)} · China → UK Corridor
        </div>
        <h1 style="margin:6px 0 0;font-size:18px;color:#ffffff;font-weight:700;">${escapeHtml(headline)}</h1>
      </div>
      <div style="padding:20px 24px;">
        <p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:#334155;">
          Client: <strong>${escapeHtml(userName)}</strong> (${escapeHtml(suiteId)})<br/>
          Tracking Reference: <strong style="font-family:monospace;">${escapeHtml(trackingNo)}</strong><br/>
          Current Stage: <strong style="color:#f45b0b;">${escapeHtml(statusLabel)}</strong>
        </p>
        <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin:16px 0;">
          ${rowsHtml}
        </table>
        ${
          actionNote
            ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:12px 14px;font-size:13px;color:#78350f;line-height:1.45;">${escapeHtml(actionNote)}</div>`
            : ""
        }
      </div>
      <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;font-family:monospace;">
        Consistent Dispatch &amp; Tracking Alert · Sent simultaneously to Client &amp; Operations Admin
      </div>
    </div>
  </div>`;
}

/**
 * Sends the exact same consistent notification to both the user and admin operations.
 * Uses Resend HTTP API if RESEND_API_KEY is configured, and always writes an audit entry to MongoDB `emailLogs`.
 */
export async function sendConsistentNotification(
  env,
  db,
  {
    userEmail,
    userName,
    suiteId,
    packageId,
    trackingNo,
    eventType,
    subject,
    headline,
    statusLabel,
    detailsRows = [],
    actionNote = "",
  }
) {
  const appName = env?.APP_NAME || "ClearLine Express";
  const fromAddress = env?.EMAIL_FROM || `${appName} <ops@clearlineexpress.com>`;
  const adminRecipients = parseAdminEmails(env);
  const cleanUserEmail = String(userEmail || "").trim().toLowerCase();

  const html = buildEmailHtml({
    appName,
    headline,
    trackingNo,
    suiteId,
    userName,
    statusLabel,
    detailsRows,
    actionNote,
  });

  const text = [
    `${appName} — ${headline}`,
    `Client: ${userName} (${suiteId})`,
    `Tracking: ${trackingNo}`,
    `Stage: ${statusLabel}`,
    ...detailsRows.map(([k, v]) => `${k}: ${v}`),
    actionNote ? `Note: ${actionNote}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const recipients = Array.from(new Set([cleanUserEmail, ...adminRecipients].filter(Boolean)));
  let provider = "logged_only";
  let providerIds = [];
  let status = "logged";
  let errorMsg = null;

  if (env?.RESEND_API_KEY && recipients.length > 0) {
    provider = "resend";
    try {
      // Send individual emails so client and admin each receive an identical copy cleanly without exposing admin distribution list
      const results = await Promise.all(
        recipients.map(async (to) => {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.RESEND_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: fromAddress,
              to: [to],
              subject: `[${trackingNo}] ${subject}`,
              html,
              text,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.message || `Resend HTTP ${res.status}`);
          }
          return data?.id || "sent";
        })
      );
      providerIds = results;
      status = "sent";
    } catch (err) {
      status = "failed";
      errorMsg = err?.message || "Failed to send via Resend";
    }
  }

  const logDoc = {
    packageId: String(packageId),
    trackingNo,
    suiteId,
    eventType,
    subject: `[${trackingNo}] ${subject}`,
    headline,
    statusLabel,
    userRecipient: cleanUserEmail,
    adminRecipients,
    text,
    provider,
    providerIds,
    status,
    error: errorMsg,
    createdAt: new Date(),
  };

  if (db) {
    await db.collection("emailLogs").insertOne(logDoc);
  }

  return logDoc;
}
