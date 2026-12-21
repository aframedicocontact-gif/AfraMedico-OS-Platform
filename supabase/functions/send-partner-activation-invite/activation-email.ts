// Branded partner activation invite (welcome + next steps + secure link).
// Pure string building, no Deno APIs, so it can be previewed locally.

const LOGO_URL = 'https://www.aframedico.com/aframedico-logo-official.png';
const HEADER_BG = '#28190f';
const GREEN = '#0b6b57';
const GREEN_DARK = '#064635';
const RED = '#c8102e';
const INK = '#1f2a24';
const MUTED = '#5f6b66';
const LINE = '#e6ece9';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// "kifayat hussain" -> "Kifayat"; falls back to "Partner".
function firstName(name: string | null): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  if (!first) return 'Partner';
  return first.charAt(0).toUpperCase() + first.slice(1);
}

const STEPS: Array<[string, string]> = [
  ['Open your secure link', 'Use the button below. It signs you in to the AfraMedico Partner Portal. No password is needed yet.'],
  ['Create your password', 'Choose a password (at least 10 characters) so you can sign in any time.'],
  ['Complete your profile', 'Check the details from your application and add your legal name, address and preferred way for us to contact you.'],
  ['Sign the agreement and open your dashboard', 'Review and sign the partner agreement. Your dashboard is where you refer patients and follow each case.'],
];

export function buildActivationEmail(name: string | null, actionLink: string) {
  const greetingName = firstName(name);
  const safeName = escapeHtml(greetingName);
  const safeLink = escapeHtml(actionLink);
  const subject = `Welcome to the AfraMedico Partner Network, ${greetingName}`;
  const preview = 'Your application has been accepted. Activate your Partner Portal account in a few minutes.';

  const stepsHtml = STEPS.map(([title, body], i) => `
<tr>
  <td width="44" valign="top" style="padding:0 0 18px 0;">
    <div style="width:30px;height:30px;line-height:30px;border-radius:15px;background:${GREEN};color:#ffffff;font-weight:700;font-size:14px;text-align:center;">${i + 1}</div>
  </td>
  <td valign="top" style="padding:3px 0 18px 0;">
    <div style="font-weight:700;font-size:15px;color:${INK};">${title}</div>
    <div style="font-size:14px;color:${MUTED};line-height:1.55;margin-top:3px;">${body}</div>
  </td>
</tr>`).join('');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f1ec;font-family:Arial,Helvetica,sans-serif;color:${INK};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preview}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f1ec;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid ${LINE};">

  <tr><td align="center" style="background:${HEADER_BG};padding:26px 28px 22px;">
    <img src="${LOGO_URL}" width="200" alt="AfraMedico" style="display:block;width:200px;max-width:70%;height:auto;border:0;color:#ffffff;font-size:24px;font-weight:700;font-family:Georgia,serif;"/>
    <div style="color:#e9d9c9;font-size:12px;letter-spacing:2px;text-transform:uppercase;margin-top:8px;">Global Referral Partner Network</div>
  </td></tr>
  <tr><td style="height:4px;background:${RED};line-height:4px;font-size:0;">&nbsp;</td></tr>

  <tr><td style="padding:34px 34px 8px;">
    <div style="display:inline-block;background:#e7f4ef;color:${GREEN_DARK};font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;padding:6px 12px;border-radius:20px;">Application accepted</div>
    <h1 style="margin:16px 0 6px;font-size:26px;line-height:1.25;color:${INK};">Welcome to the team, ${safeName}!</h1>
    <p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:${INK};">Congratulations. We have reviewed your application and are delighted to welcome you as an <strong>AfraMedico Referral Partner</strong>.</p>
    <p style="margin:0 0 6px;font-size:15px;line-height:1.6;color:${MUTED};">Your experience and professional network can help patients reach safe, accredited care abroad, with a dedicated coordinator beside them from the first question to their follow-up at home.</p>
  </td></tr>

  <tr><td style="padding:22px 34px 4px;">
    <div style="font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${GREEN};margin-bottom:14px;">Your next steps (about 5 minutes)</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${stepsHtml}</table>
  </td></tr>

  <tr><td align="center" style="padding:6px 34px 10px;">
    <a href="${safeLink}" style="display:inline-block;background:${GREEN};color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:15px 34px;border-radius:8px;">Activate My Partner Account</a>
  </td></tr>

  <tr><td style="padding:12px 34px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7f2;border:1px solid #efe6da;border-radius:10px;">
      <tr><td style="padding:14px 16px;font-size:13px;line-height:1.55;color:${MUTED};">
        <strong style="color:${INK};">This link is personal to you.</strong> Please do not forward it. It stays valid until you complete your registration. If it does not work, simply reply to this email and we will send you a new one.
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:22px 34px 6px;">
    <div style="font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${GREEN};margin-bottom:10px;">Questions? We are here to help</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.9;color:${INK};">
      <tr><td style="padding-right:10px;color:${MUTED};">WhatsApp</td><td><a href="https://wa.me/16476433599" style="color:${GREEN};text-decoration:none;font-weight:700;">+1 647 643 3599</a></td></tr>
      <tr><td style="padding-right:10px;color:${MUTED};">Toll-free</td><td><a href="tel:+18553286065" style="color:${GREEN};text-decoration:none;font-weight:700;">+1 855 328 6065</a></td></tr>
      <tr><td style="padding-right:10px;color:${MUTED};">Email</td><td><a href="mailto:partners@aframedico.com" style="color:${GREEN};text-decoration:none;font-weight:700;">partners@aframedico.com</a></td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:22px 34px 30px;">
    <div style="border-top:1px solid ${LINE};padding-top:20px;font-size:15px;line-height:1.6;color:${INK};">
      I look forward to working with you.<br/><br/>
      <strong>Soheil Najafi Mehri</strong><br/>
      <span style="color:${MUTED};font-size:14px;">Founder and CEO, AfraMedico<br/>Nurse, 30+ years in critical care and international patient case management</span>
    </div>
  </td></tr>

  <tr><td align="center" style="background:#f7f5f1;padding:16px 28px;font-size:12px;line-height:1.6;color:#8a948f;">
    AfraMedico Partner Network &middot; <a href="https://www.aframedico.com" style="color:#8a948f;">aframedico.com</a><br/>
    You are receiving this email because your referral partner application was accepted.
  </td></tr>

</table>
</td></tr></table>
</body></html>`;

  const text = `Welcome to the team, ${greetingName}!

Congratulations. We have reviewed your application and are delighted to welcome you as an AfraMedico Referral Partner.

Your next steps (about 5 minutes):
${STEPS.map(([t, b], i) => `${i + 1}. ${t}: ${b}`).join('\n')}

Activate your partner account:
${actionLink}

This link is personal to you. Please do not forward it. It stays valid until you complete your registration. If it does not work, reply to this email and we will send you a new one.

Questions? WhatsApp +1 647 643 3599 | Toll-free +1 855 328 6065 | partners@aframedico.com

I look forward to working with you.

Soheil Najafi Mehri
Founder and CEO, AfraMedico
Nurse, 30+ years in critical care and international patient case management`;

  return { subject, html, text };
}
