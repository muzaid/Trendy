/** Minimal, accessible transactional email templates (plain-text first, simple HTML second). */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Plain-text footer: keep link targets ("Label: URL"), drop other tags, undo escaping. */
const footerText = (f: string) => f
  .replace(/<a href="([^"]+)">([^<]+)<\/a>/g, (_m, url: string, label: string) => `${label}: ${url}`)
  .replace(/<[^>]+>/g, "")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function layout(base: string, title: string, paragraphs: string[], cta: { label: string; url: string } | null, footer: string[]) {
  const text = [title, "", ...paragraphs, ...(cta ? ["", `${cta.label}: ${cta.url}`] : []), "", "—", ...footer.map(footerText)].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5fa;font-family:Inter,Segoe UI,Arial,sans-serif;color:#161931">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;padding:32px">
<tr><td style="font-weight:800;font-size:18px;letter-spacing:-0.02em">VYBE <span style="font-size:10px;letter-spacing:.2em;color:#6b7194">BUSINESS</span></td></tr>
<tr><td style="padding-top:24px;font-size:22px;font-weight:700;line-height:1.3">${esc(title)}</td></tr>
${paragraphs.map((p) => `<tr><td style="padding-top:12px;font-size:15px;line-height:1.55;color:#3a3f5c">${esc(p)}</td></tr>`).join("")}
${cta ? `<tr><td style="padding-top:24px"><a href="${esc(cta.url)}" style="display:inline-block;background:#c8ff3c;color:#0e1024;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:999px">${esc(cta.label)}</a></td></tr>` : ""}
<tr><td style="padding-top:28px;font-size:12px;line-height:1.5;color:#8a8fad">${footer.join("<br>")}</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html, base };
}

export function notificationEmail(base: string, n: { title: string; body: string; link: string | null }) {
  const settings = `${base}/me/settings/notifications`;
  return {
    subject: n.title,
    ...layout(base, n.title, n.body ? [n.body] : [], n.link ? { label: "Open in VYBE", url: `${base}${n.link}` } : null, [
      `You're getting this because of your VYBE notification settings. <a href="${esc(settings)}">Change what we email you</a>.`,
    ]),
  };
}

export function broadcastEmail(base: string, b: { businessName: string; title: string; body: string; link: string | null; unsubscribeUrl: string }) {
  return {
    subject: `${b.businessName}: ${b.title}`,
    ...layout(base, b.title, [b.body, `— ${b.businessName}`], b.link ? { label: "See it on VYBE", url: `${base}${b.link}` } : null, [
      `You subscribed to updates from ${esc(b.businessName)} on VYBE.`,
      `<a href="${esc(b.unsubscribeUrl)}">Unsubscribe from ${esc(b.businessName)}</a> · <a href="${esc(`${base}/me/settings/notifications`)}">Notification settings</a>`,
    ]),
  };
}

export function verifyEmail(base: string, token: string) {
  const url = `${base}/verify-email?token=${encodeURIComponent(token)}`;
  return {
    subject: "Confirm your email for VYBE",
    ...layout(base, "Confirm your email", ["Confirm this address so we can send you prize, security and message updates. The link works for 48 hours."], { label: "Confirm email", url }, [
      "If you didn't create a VYBE account, ignore this email.",
    ]),
  };
}

export function resetPasswordEmail(base: string, token: string) {
  const url = `${base}/reset-password?token=${encodeURIComponent(token)}`;
  return {
    subject: "Reset your VYBE password",
    ...layout(base, "Reset your password", ["Someone asked to reset the password for this account. The link works once, for 30 minutes. Resetting signs you out everywhere."], { label: "Choose a new password", url }, [
      "If this wasn't you, ignore this email — your password won't change.",
    ]),
  };
}
