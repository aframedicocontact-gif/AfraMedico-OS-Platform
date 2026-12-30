import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createUnsubscribeToken } from "../_shared/unsubscribeToken.ts";

// Prevent denomailer network errors from crashing the Deno runtime.
// Without this, an SMTP connection failure can emit an unhandled rejection
// that terminates the function worker before the try/catch can respond.
self.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  console.error("partner-prospect-invitations: unhandled rejection suppressed:", event.reason);
});

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const applicationUrl = "https://www.aframedico.com/global-referral-partner-network";
// CASL: every outreach email names the sender, gives the postal address
// published on aframedico.com, and carries a working unsubscribe link.
const postalAddress = "AfraMedico, 3760 14th Avenue, Unit 600, Markham, ON L3R 3T7, Canada";
const unsubscribePageUrl = "https://afra-medico-os-platform.vercel.app/unsubscribe";
const unsubscribeEndpoint = `${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/partner-unsubscribe`;
const sponsorshipSentence =
  "Selected and approved Referral Partners may be considered for AfraMedico-sponsored enrollment in the Cross-Border Healthcare Coordination & Medical Tourism Management course delivered by Richmond Hill College.";
const employmentDisclaimer =
  "This invitation is separate from the Indeed employment position you originally applied for and does not constitute an offer of employment.";
const applicationRequirement =
  "Participation requires submitting an application, AfraMedico review, and formal approval before any referral partner activity may begin.";

type Prospect = {
  id: string;
  organization_id: string;
  first_name: string | null;
  full_name: string;
  email: string;
  country: string | null;
  profession: string | null;
  recommended_role: string | null;
  email_campaign_group: string | null;
  personalized_email_type: string | null;
  reason_for_assignment: string | null;
  outreach_status: string;
  partner_id?: string | null;
  source?: string | null;
  follow_up_count?: number | null;
};

// Applied, approved/invited, active or declined partners never receive
// general recruitment emails again.
const PARTNER_PIPELINE_STATUSES = new Set(["applied", "approved", "active", "declined"]);

type TemplateType = "executive" | "professional" | "standard" | "talent_pool";

// Hospitals, clinics and other organisations found by Authority Discovery get
// their own invitation; the other templates are for Indeed job applicants.
// Nurses (staff, faculty, clinical instructors) get their own invitation.
// Checked before the organisation rule, because nurses found by Authority
// Discovery would otherwise get the hospital email.
function isNurseProspect(prospect: Prospect) {
  return `${prospect.personalized_email_type || ""} ${prospect.email_campaign_group || ""}`.toLowerCase().includes("nurse");
}

// Already emailed once: nurses and organisations get a short follow-up text
// instead of the first invitation. Keep in sync with partnerProspectEmailTemplates.ts.
function isFollowUp(prospect: Prospect) {
  return prospect.outreach_status === "email_sent";
}

// follow_up_count = reminders already sent. A prospect who had one gets the second text next.
const MAX_FOLLOW_UPS = 2;
function isSecondFollowUp(prospect: Prospect) {
  return isFollowUp(prospect) && (prospect.follow_up_count ?? 0) >= 1;
}

function isOrganizationProspect(prospect: Prospect) {
  const campaign = `${prospect.personalized_email_type || ""} ${prospect.email_campaign_group || ""}`.toLowerCase();
  return (prospect.source || "").toLowerCase().startsWith("authority discovery") || campaign.includes("organization");
}

// England's list is home care agencies and charities, not hospitals: they get their own first text.
function isEnglandOrganization(prospect: Prospect) {
  return isOrganizationProspect(prospect) && (prospect.country || "").trim().toLowerCase() === "england";
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeCampaignGroup(value: string | null): TemplateType {
  const normalized = (value ?? "").replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
  if (normalized.includes("talent pool") || normalized.includes("do not contact")) return "talent_pool";
  if (normalized.includes("vip") || normalized.includes("executive")) return "executive";
  if (normalized.includes("priority") || normalized.includes("professional")) return "professional";
  return "standard";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Adds UTM tags so clicks from these emails show up in Google Analytics
// (Search Console never sees email clicks; it only reports Google search).
function trackedApplicationUrl(prospect: Prospect) {
  const country = (prospect.country || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const params = new URLSearchParams({
    utm_source: "partner_invitation_email",
    utm_medium: "email",
    utm_campaign: isNurseProspect(prospect)
      ? isSecondFollowUp(prospect) ? "nurse_partner_followup_2" : isFollowUp(prospect) ? "nurse_partner_followup" : "nurse_partner_invitation"
      : isOrganizationProspect(prospect)
      ? isSecondFollowUp(prospect) ? "hospital_partner_followup_2" : isFollowUp(prospect) ? "hospital_partner_followup" : "hospital_partner_invitation"
      : "partner_invitation",
  });
  if (country) params.set("utm_content", country);
  return `${applicationUrl}?${params.toString()}`;
}

function prospectValue(prospect: Prospect, key: string) {
  const values: Record<string, string> = {
    first_name: prospect.first_name || prospect.full_name.split(" ")[0] || "there",
    full_name: prospect.full_name,
    country: prospect.country || "your community",
    profession: prospect.profession || "your professional background",
    recommended_role: prospect.recommended_role || "AfraMedico referral partner",
    reason_for_assignment:
      prospect.reason_for_assignment || "your experience and community reach stood out in our review",
    application_url: trackedApplicationUrl(prospect),
  };
  return values[key] ?? "";
}

function interpolate(template: string, prospect: Prospect, shouldEscape = true) {
  return template.replace(/{{\s*(\w+)\s*}}/g, (_, key: string) => {
    const nextValue = prospectValue(prospect, key);
    return shouldEscape ? escapeHtml(nextValue) : nextValue;
  });
}

function htmlShell(title: string, previewText: string, body: string, organization = false, linkUrl = applicationUrl) {
  return `<!doctype html><html><head><meta charset="UTF-8"/><title>${title}</title></head><body style="margin:0;background:#f6faf8;font-family:Arial,sans-serif;color:#063d31;"><div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(previewText)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6faf8;padding:24px 12px;"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#fff;border:1px solid #d8eee5;border-radius:10px;overflow:hidden;"><tr><td style="background:#064635;padding:22px 28px;color:#fff;"><div style="font-size:13px;text-transform:uppercase;color:#a7f3d0;">AfraMedico</div><div style="font-size:22px;font-weight:700;margin-top:4px;">Global Referral Partner Network</div></td></tr><tr><td style="padding:28px;line-height:1.58;font-size:15px;">${body}${organization ? "" : `<p style="margin:28px 0;"><a href="${escapeHtml(linkUrl)}" style="display:inline-block;background:#047857;color:#fff;text-decoration:none;padding:13px 18px;border-radius:7px;font-weight:700;">Apply to Join the Network</a></p><p style="font-size:13px;color:#64748b;margin-top:24px;">${sponsorshipSentence} Sponsorship is selective and is not guaranteed.</p><p style="font-size:13px;color:#64748b;margin-top:16px;">AfraMedico Partner Network</p>`}</td></tr></table></td></tr></table></body></html>`;
}

const orgHtml = `<p>Dear {{full_name}} team,</p>
<p>AfraMedico is an international patient coordination company. We help patients travel for treatment at our partner hospitals in Türkiye, Greece and Spain, and we manage the whole journey for them: a personal coordinator, visa and travel support, airport transfer, a hospital interpreter, and follow-up after the patient returns home.</p>
<p>We are inviting a small number of respected hospitals and clinics in {{country}} to join the <strong>AfraMedico Global Referral Partner Network</strong>. As a partner, {{full_name}} could:</p>
<ul>
<li>refer patients who need a procedure or second opinion that is not easily available locally, while AfraMedico coordinates every step;</li>
<li>remain the patient's home medical team: with the patient's consent, we share the treating hospital's reports with you and direct returning patients to you for follow-up care;</li>
<li>work with one named coordinator for all of your referrals.</li>
</ul>
<p>Partnership starts with a short application and a review by our team before any referral activity begins.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Learn about the partnership and apply</a>
</div>
<p>If you would prefer to talk first, simply reply to this email, or call or WhatsApp us on +1 647 643 3599 (toll-free +1 855 328 6065).</p>
<p>Kind regards,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>`;
const orgText = `Dear {{full_name}} team,

AfraMedico is an international patient coordination company. We help patients travel for treatment at our partner hospitals in Türkiye, Greece and Spain, and we manage the whole journey for them: a personal coordinator, visa and travel support, airport transfer, a hospital interpreter, and follow-up after the patient returns home.

We are inviting a small number of respected hospitals and clinics in {{country}} to join the AfraMedico Global Referral Partner Network. As a partner, {{full_name}} could:

- refer patients who need a procedure or second opinion that is not easily available locally, while AfraMedico coordinates every step;
- remain the patient's home medical team: with the patient's consent, we share the treating hospital's reports with you and direct returning patients to you for follow-up care;
- work with one named coordinator for all of your referrals.

Partnership starts with a short application and a review by our team before any referral activity begins.

Learn about the partnership and apply:
{{application_url}}

If you would prefer to talk first, simply reply to this email, or call or WhatsApp us on +1 647 643 3599 (toll-free +1 855 328 6065).

Kind regards,

Soheil Najafi Mehri
Founder and CEO, AfraMedico`;

const englandOrgHtml = `<p>Dear {{full_name}} team,</p>
<p>I am Soheil Najafi Mehri, founder and CEO of AfraMedico and a nurse with more than 30 years of experience, including 13 years in international patient case management.</p>
<p>AfraMedico is a medical case management company. When a patient considers treatment abroad, we prepare the medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, arrange the hospital interpreter, and coordinate with the care team at home. We can also help with travel arrangements.</p>
<p>I would like to invite your organisation to become our professional partner in England. Your team knows its clients and their care needs. You would guide those who ask about treatment abroad, stay involved in their case, and help plan their care when they return. We provide training, and all terms, including compensation, are agreed in writing. There is no fee to join.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Read about the partnership and apply</a>
</div>
<p>If you would prefer to talk first, simply reply to this email.</p>
<p>Kind regards,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>`;
const englandOrgText = `Dear {{full_name}} team,

I am Soheil Najafi Mehri, founder and CEO of AfraMedico and a nurse with more than 30 years of experience, including 13 years in international patient case management.

AfraMedico is a medical case management company. When a patient considers treatment abroad, we prepare the medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, arrange the hospital interpreter, and coordinate with the care team at home. We can also help with travel arrangements.

I would like to invite your organisation to become our professional partner in England. Your team knows its clients and their care needs. You would guide those who ask about treatment abroad, stay involved in their case, and help plan their care when they return. We provide training, and all terms, including compensation, are agreed in writing. There is no fee to join.

Read about the partnership and apply:
{{application_url}}

If you would prefer to talk first, simply reply to this email.

Kind regards,

Soheil Najafi Mehri
Founder and CEO, AfraMedico`;

const nurseHtml = `
<p>Dear {{full_name}},</p>
<p>I am writing to you as a fellow nurse. I have more than 30 years of experience in nursing, including 17 years in critical care units and 13 years in international patient case management and referral, and I know that patients and families come to nurses first, and trust them most.</p>
<p>Many of those patients face long waiting lists, high costs, or treatments that are not available where they live. AfraMedico helps them reach accredited hospitals and modern treatment technologies in other countries, with a coordinator beside them from the first question to their follow-up at home.</p>
<p>I would like to invite you to join our <strong>Global Referral Partner Network</strong> as a partner, alongside your current role. Whether you work at the bedside, teach, or train nursing students, you can:</p>
<ul>
<li><strong>Serve patients beyond your unit</strong>: point people who need it towards safe, accredited care and real treatment options.</li>
<li><strong>Earn additional income</strong>: partners receive compensation for successful referrals, under clear written conditions. There are no targets and no fees to join.</li>
<li><strong>Grow professionally</strong>: gain experience in international patient care and medical tourism, a growing specialty for nurses.</li>
</ul>
<p><strong>How we keep it transparent and ethical:</strong></p>
<ul>
<li>You refer only people who ask for help, and only with their knowledge and consent.</li>
<li>You never use your employer's time, patient records, or confidential information for this work.</li>
<li>You always identify yourself as an AfraMedico Referral Partner. You do not give medical advice outside your scope; our team and the treating doctors handle all clinical questions.</li>
<li>How compensation works, and the conditions for it, are set out in writing before you start.</li>
</ul>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Read about the role and apply (about 5 minutes)</a>
</div>
<p>If you have questions, simply reply to this email, or call or WhatsApp us at +1 647 643 3599 (toll-free +1 855 328 6065).</p>
<p>With respect and appreciation,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico<br>Nurse, 30+ years in critical care and international patient case management</p>
`;

const nurseText = `Dear {{full_name}},

I am writing to you as a fellow nurse. I have more than 30 years of experience in nursing, including 17 years in critical care units and 13 years in international patient case management and referral, and I know that patients and families come to nurses first, and trust them most.

Many of those patients face long waiting lists, high costs, or treatments that are not available where they live. AfraMedico helps them reach accredited hospitals and modern treatment technologies in other countries, with a coordinator beside them from the first question to their follow-up at home.

I would like to invite you to join our Global Referral Partner Network as a partner, alongside your current role. Whether you work at the bedside, teach, or train nursing students, you can:

- Serve patients beyond your unit: point people who need it towards safe, accredited care and real treatment options.
- Earn additional income: partners receive compensation for successful referrals, under clear written conditions. There are no targets and no fees to join.
- Grow professionally: gain experience in international patient care and medical tourism, a growing specialty for nurses.

How we keep it transparent and ethical:

- You refer only people who ask for help, and only with their knowledge and consent.
- You never use your employer's time, patient records, or confidential information for this work.
- You always identify yourself as an AfraMedico Referral Partner. You do not give medical advice outside your scope; our team and the treating doctors handle all clinical questions.
- How compensation works, and the conditions for it, are set out in writing before you start.

Read about the role and apply (about 5 minutes):
{{application_url}}

If you have questions, simply reply to this email, or call or WhatsApp us at +1 647 643 3599 (toll-free +1 855 328 6065).

With respect and appreciation,

Soheil Najafi Mehri
Founder and CEO, AfraMedico
Nurse, 30+ years in critical care and international patient case management`;

const nurseFollowUpHtml = `<p>Dear {{full_name}},</p>
<p>I wrote to you recently about joining AfraMedico as a Referral Partner in {{country}}. I know how full a nurse's days are, so I will be brief.</p>
<p>AfraMedico is a medical case management company. We prepare the patient's medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, and coordinate with their care team at home.</p>
<p>As a partner, you would be the professional patients turn to in your region. You would use your nursing knowledge to guide them through the process, build a recognised role of your own alongside your current work, and be paid for successful referrals under a written agreement. There is no fee to join.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Read about the role and apply (about 5 minutes)</a>
</div>
<p>If you have a question first, simply reply to this email.</p>
<p>With respect,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico<br>Nurse, 30+ years in critical care and international patient case management</p>`;
const nurseFollowUpText = `Dear {{full_name}},

I wrote to you recently about joining AfraMedico as a Referral Partner in {{country}}. I know how full a nurse's days are, so I will be brief.

AfraMedico is a medical case management company. We prepare the patient's medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, and coordinate with their care team at home.

As a partner, you would be the professional patients turn to in your region. You would use your nursing knowledge to guide them through the process, build a recognised role of your own alongside your current work, and be paid for successful referrals under a written agreement. There is no fee to join.

Read about the role and apply (about 5 minutes):
{{application_url}}

If you have a question first, simply reply to this email.

With respect,

Soheil Najafi Mehri
Founder and CEO, AfraMedico
Nurse, 30+ years in critical care and international patient case management`;

const orgFollowUpHtml = `<p>Dear {{full_name}} team,</p>
<p>I wrote to you recently about a referral partnership with AfraMedico.</p>
<p>When one of your patients needs a procedure or a second opinion that is not easily available locally, we prepare the medical file, communicate directly with an accredited hospital, and follow the patient through treatment. Your team remains the patient's home medical team: with the patient's consent, we share the treating hospital's reports with you and direct the patient back to you for follow-up care.</p>
<p>You would have one named coordinator for all of your referrals.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Learn about the partnership and apply</a>
</div>
<p>Could you tell me who in your hospital is responsible for international referrals? A one-line reply is enough, and I will contact them directly.</p>
<p>Kind regards,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>`;
const orgFollowUpText = `Dear {{full_name}} team,

I wrote to you recently about a referral partnership with AfraMedico.

When one of your patients needs a procedure or a second opinion that is not easily available locally, we prepare the medical file, communicate directly with an accredited hospital, and follow the patient through treatment. Your team remains the patient's home medical team: with the patient's consent, we share the treating hospital's reports with you and direct the patient back to you for follow-up care.

You would have one named coordinator for all of your referrals.

Learn about the partnership and apply:
{{application_url}}

Could you tell me who in your hospital is responsible for international referrals? A one-line reply is enough, and I will contact them directly.

Kind regards,

Soheil Najafi Mehri
Founder and CEO, AfraMedico`;

const nurseSecondFollowUpHtml = `<p>Dear {{full_name}},</p>
<p>This is my second reminder about my invitation to join AfraMedico's Global Referral Partner Network.</p>
<p>As a fellow nurse, I know that patients and families come to nurses first. Many of them need treatment that is not available where they live. As our Referral Partner, alongside your current role, you can:</p>
<ul>
<li><strong>Help patients</strong> reach accredited hospitals abroad, with our team coordinating their care.</li>
<li><strong>Earn additional income</strong> from successful referrals, under a clear written agreement.</li>
<li><strong>Receive training</strong> from us, so you have the knowledge you need for this role.</li>
</ul>
<p>There is no fee to join. Please open the link below to see how the partnership works and to apply. It takes about 5 minutes.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Read about the role and apply</a>
</div>
<p>If you have a question, simply reply to this email.</p>
<p>With respect,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico<br>Nurse, 30+ years in critical care and international patient case management</p>`;
const nurseSecondFollowUpText = `Dear {{full_name}},

This is my second reminder about my invitation to join AfraMedico's Global Referral Partner Network.

As a fellow nurse, I know that patients and families come to nurses first. Many of them need treatment that is not available where they live. As our Referral Partner, alongside your current role, you can:

- Help patients reach accredited hospitals abroad, with our team coordinating their care.
- Earn additional income from successful referrals, under a clear written agreement.
- Receive training from us, so you have the knowledge you need for this role.

There is no fee to join. Please open the link below to see how the partnership works and to apply. It takes about 5 minutes.

Read about the role and apply:
{{application_url}}

If you have a question, simply reply to this email.

With respect,

Soheil Najafi Mehri
Founder and CEO, AfraMedico
Nurse, 30+ years in critical care and international patient case management`;

const orgSecondFollowUpHtml = `<p>Dear {{full_name}} team,</p>
<p>This is our second reminder about our invitation to join the AfraMedico Global Referral Partner Network.</p>
<p>As our partner, your team can refer patients who need treatment that is not easily available locally. We prepare the medical file, communicate with the treating hospital, and give you one named coordinator. With the patient's consent, the medical reports come back to you for follow-up care. We will also train your team on the referral process.</p>
<p>Please open the link below to see how the partnership works and to apply.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Learn about the partnership and apply</a>
</div>
<p>Kind regards,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>`;
const orgSecondFollowUpText = `Dear {{full_name}} team,

This is our second reminder about our invitation to join the AfraMedico Global Referral Partner Network.

As our partner, your team can refer patients who need treatment that is not easily available locally. We prepare the medical file, communicate with the treating hospital, and give you one named coordinator. With the patient's consent, the medical reports come back to you for follow-up care. We will also train your team on the referral process.

Please open the link below to see how the partnership works and to apply.

Learn about the partnership and apply:
{{application_url}}

Kind regards,

Soheil Najafi Mehri
Founder and CEO, AfraMedico`;

function renderFollowUp(prospect: Prospect, subjectTemplate: string, previewText: string, html: string, text: string) {
  const subject = interpolate(subjectTemplate, prospect, false);
  return {
    subject,
    previewText,
    html: htmlShell(escapeHtml(subject), previewText, interpolate(html, prospect), true),
    text: interpolate(text, prospect, false),
  };
}

function renderEmail(prospect: Prospect) {
  if (isSecondFollowUp(prospect) && isNurseProspect(prospect)) {
    return renderFollowUp(
      prospect,
      "Second reminder: your invitation to join AfraMedico's partner network",
      "Help patients, earn additional income and receive training from us.",
      nurseSecondFollowUpHtml,
      nurseSecondFollowUpText,
    );
  }
  if (isSecondFollowUp(prospect) && !isNurseProspect(prospect) && isOrganizationProspect(prospect)) {
    return renderFollowUp(
      prospect,
      "Second reminder: our invitation to {{full_name}} to join the AfraMedico partner network",
      "See how the referral partnership works and apply.",
      orgSecondFollowUpHtml,
      orgSecondFollowUpText,
    );
  }
  if (isFollowUp(prospect) && isNurseProspect(prospect)) {
    return renderFollowUp(
      prospect,
      "A short follow-up, from one nurse to another",
      "Joining AfraMedico as a Referral Partner.",
      nurseFollowUpHtml,
      nurseFollowUpText,
    );
  }
  if (isFollowUp(prospect) && isOrganizationProspect(prospect)) {
    return renderFollowUp(
      prospect,
      "Following up: a referral partnership with {{full_name}}",
      "Who in your hospital is responsible for international referrals?",
      orgFollowUpHtml,
      orgFollowUpText,
    );
  }
  if (isNurseProspect(prospect)) {
    const subject = "From one nurse to another: an invitation to join AfraMedico's partner network";
    const previewText = "Help patients reach trusted care abroad, and earn alongside your nursing career.";
    return {
      subject,
      previewText,
      html: htmlShell(subject, previewText, interpolate(nurseHtml, prospect), true),
      text: interpolate(nurseText, prospect, false),
    };
  }
  if (isOrganizationProspect(prospect)) {
    const subject = interpolate("Partnership invitation for {{full_name}} – AfraMedico International Patient Network", prospect);
    const previewText = interpolate("An invitation for {{full_name}} to join AfraMedico's international patient referral network.", prospect);
    return {
      subject,
      previewText,
      html: htmlShell(subject, previewText, interpolate(isEnglandOrganization(prospect) ? englandOrgHtml : orgHtml, prospect), true),
      text: interpolate(isEnglandOrganization(prospect) ? englandOrgText : orgText, prospect, false),
    };
  }
  const group = normalizeCampaignGroup(prospect.personalized_email_type || prospect.email_campaign_group);
  const execHtml = `<p>Dear {{first_name}},</p>

<p>Thank you for your interest in AfraMedico.</p>

<p>The original hourly position advertised on Indeed has now been filled.</p>

<p>Following a professional review of your application, our recruitment team identified that your background, experience, and community profile appear to be well aligned with a professional partnership opportunity within the <strong>AfraMedico Global Referral Partner Network</strong>.</p>

<p><strong>This opportunity enables approved partners to build a flexible, performance-based income by referring international patients seeking trusted medical treatment abroad, while working independently within their own professional or community networks.</strong></p>

<p>Based on this assessment, we invite you to review the partnership opportunity, eligibility requirements, collaboration process, compensation structure, and application steps by visiting the link below.</p>

<p>Please note that this invitation is separate from the Indeed position you originally applied for and does <strong>not</strong> constitute an offer of employment. Referral Partners operate as independent collaborators, and participation is subject to application review, due diligence, and formal approval by AfraMedico.</p>

<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">
Review the Opportunity, Compensation &amp; Continue Your Application
</a>
</div>

<p>Selected and approved Referral Partners may also be considered for <strong>AfraMedico-sponsored enrollment</strong> in the <strong>Cross-Border Healthcare Coordination &amp; Medical Tourism Management Certificate Program</strong>, delivered by <strong>Richmond Hill College</strong>.</p>

<p>Certificate sponsorship is selective and subject to eligibility, program availability, and AfraMedico approval.</p>

<p>If you have any questions, our team will be pleased to assist you throughout the application process.</p>

<p>Kind regards,</p>

<p><strong>AfraMedico Partner Network</strong><br>
International Patient Services</p>`;
  const execText = `Dear {{first_name}},

Thank you for your interest in AfraMedico.

The original hourly position advertised on Indeed has now been filled.

Following a professional review of your application, our recruitment team identified that your background, experience, and community profile appear to be well aligned with a professional partnership opportunity within the AfraMedico Global Referral Partner Network.

This opportunity enables approved partners to build a flexible, performance-based income by referring international patients seeking trusted medical treatment abroad, while working independently within their own professional or community networks.

Based on this assessment, we invite you to review the partnership opportunity, eligibility requirements, collaboration process, compensation structure, and application steps by visiting the link below.

Please note that this invitation is separate from the Indeed position you originally applied for and does not constitute an offer of employment. Referral Partners operate as independent collaborators, and participation is subject to application review, due diligence, and formal approval by AfraMedico.

Review the Opportunity, Compensation & Continue Your Application:
{{application_url}}

Selected and approved Referral Partners may also be considered for AfraMedico-sponsored enrollment in the Cross-Border Healthcare Coordination & Medical Tourism Management Certificate Program, delivered by Richmond Hill College.

Certificate sponsorship is selective and subject to eligibility, program availability, and AfraMedico approval.

If you have any questions, our team will be pleased to assist you throughout the application process.

Kind regards,

AfraMedico Partner Network
International Patient Services`;
  const profHtml = `<p>Dear {{first_name}},</p>

<p>Thank you for your interest in AfraMedico.</p>

<p>The original hourly position advertised on Indeed has now been filled.</p>

<p>Following a professional review of your application, our recruitment team identified that your background, experience, and community profile appear to be well aligned with a professional partnership opportunity within the <strong>AfraMedico Global Referral Partner Network</strong>.</p>

<p><strong>This opportunity enables approved partners to build a flexible, performance-based income by referring international patients seeking trusted medical treatment abroad, while working independently within their own professional or community networks.</strong></p>

<p>Based on this assessment, we invite you to review the partnership opportunity, eligibility requirements, collaboration process, compensation structure, and application steps by visiting the link below.</p>

<p>Please note that this invitation is separate from the Indeed position you originally applied for and does <strong>not</strong> constitute an offer of employment. Referral Partners operate as independent collaborators, and participation is subject to application review, due diligence, and formal approval by AfraMedico.</p>

<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">
Review the Opportunity, Compensation &amp; Continue Your Application
</a>
</div>

<p>Selected and approved Referral Partners may also be considered for <strong>AfraMedico-sponsored enrollment</strong> in the <strong>Cross-Border Healthcare Coordination &amp; Medical Tourism Management Certificate Program</strong>, delivered by <strong>Richmond Hill College</strong>.</p>

<p>Certificate sponsorship is selective and subject to eligibility, program availability, and AfraMedico approval.</p>

<p>If you have any questions, our team will be pleased to assist you throughout the application process.</p>

<p>Kind regards,</p>

<p><strong>AfraMedico Partner Network</strong><br>
International Patient Services</p>`;
  const profText = `Dear {{first_name}},

Thank you for your interest in AfraMedico.

The original hourly position advertised on Indeed has now been filled.

Following a professional review of your application, our recruitment team identified that your background, experience, and community profile appear to be well aligned with a professional partnership opportunity within the AfraMedico Global Referral Partner Network.

This opportunity enables approved partners to build a flexible, performance-based income by referring international patients seeking trusted medical treatment abroad, while working independently within their own professional or community networks.

Based on this assessment, we invite you to review the partnership opportunity, eligibility requirements, collaboration process, compensation structure, and application steps by visiting the link below.

Please note that this invitation is separate from the Indeed position you originally applied for and does not constitute an offer of employment. Referral Partners operate as independent collaborators, and participation is subject to application review, due diligence, and formal approval by AfraMedico.

Review the Opportunity, Compensation & Continue Your Application:
{{application_url}}

Selected and approved Referral Partners may also be considered for AfraMedico-sponsored enrollment in the Cross-Border Healthcare Coordination & Medical Tourism Management Certificate Program, delivered by Richmond Hill College.

Certificate sponsorship is selective and subject to eligibility, program availability, and AfraMedico approval.

If you have any questions, our team will be pleased to assist you throughout the application process.

Kind regards,

AfraMedico Partner Network
International Patient Services`;
  const stdHtml = `<p>Dear {{first_name}},</p>

<p>Thank you for your interest in AfraMedico.</p>

<p>The original hourly position advertised on Indeed has now been filled.</p>

<p>Following a professional review of your application, our recruitment team identified that your background, experience, and community profile appear to be well aligned with a professional partnership opportunity within the <strong>AfraMedico Global Referral Partner Network</strong>.</p>

<p><strong>This opportunity enables approved partners to build a flexible, performance-based income by referring international patients seeking trusted medical treatment abroad, while working independently within their own professional or community networks.</strong></p>

<p>Based on this assessment, we invite you to review the partnership opportunity, eligibility requirements, collaboration process, compensation structure, and application steps by visiting the link below.</p>

<p>Please note that this invitation is separate from the Indeed position you originally applied for and does <strong>not</strong> constitute an offer of employment. Referral Partners operate as independent collaborators, and participation is subject to application review, due diligence, and formal approval by AfraMedico.</p>

<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">
Review the Opportunity, Compensation &amp; Continue Your Application
</a>
</div>

<p>Selected and approved Referral Partners may also be considered for <strong>AfraMedico-sponsored enrollment</strong> in the <strong>Cross-Border Healthcare Coordination &amp; Medical Tourism Management Certificate Program</strong>, delivered by <strong>Richmond Hill College</strong>.</p>

<p>Certificate sponsorship is selective and subject to eligibility, program availability, and AfraMedico approval.</p>

<p>If you have any questions, our team will be pleased to assist you throughout the application process.</p>

<p>Kind regards,</p>

<p><strong>AfraMedico Partner Network</strong><br>
International Patient Services</p>`;
  const stdText = `Dear {{first_name}},

Thank you for your interest in AfraMedico.

The original hourly position advertised on Indeed has now been filled.

Following a professional review of your application, our recruitment team identified that your background, experience, and community profile appear to be well aligned with a professional partnership opportunity within the AfraMedico Global Referral Partner Network.

This opportunity enables approved partners to build a flexible, performance-based income by referring international patients seeking trusted medical treatment abroad, while working independently within their own professional or community networks.

Based on this assessment, we invite you to review the partnership opportunity, eligibility requirements, collaboration process, compensation structure, and application steps by visiting the link below.

Please note that this invitation is separate from the Indeed position you originally applied for and does not constitute an offer of employment. Referral Partners operate as independent collaborators, and participation is subject to application review, due diligence, and formal approval by AfraMedico.

Review the Opportunity, Compensation & Continue Your Application:
{{application_url}}

Selected and approved Referral Partners may also be considered for AfraMedico-sponsored enrollment in the Cross-Border Healthcare Coordination & Medical Tourism Management Certificate Program, delivered by Richmond Hill College.

Certificate sponsorship is selective and subject to eligibility, program availability, and AfraMedico approval.

If you have any questions, our team will be pleased to assist you throughout the application process.

Kind regards,

AfraMedico Partner Network
International Patient Services`;
  const templates = {
    executive: {
      subject: "Professional Partnership Opportunity – AfraMedico Global Referral Partner Network",
      previewText: "An invitation to explore a separate professional opportunity with AfraMedico.",
      htmlBody: execHtml,
      textBody: execText,
    },
    professional: {
      subject: "Professional Partnership Opportunity – AfraMedico Global Referral Partner Network",
      previewText: "Your experience may be relevant to AfraMedico's Global Referral Partner Network.",
      htmlBody: profHtml,
      textBody: profText,
    },
    standard: {
      subject: "Professional Partnership Opportunity – AfraMedico Global Referral Partner Network",
      previewText: "Explore a separate commission-based collaboration opportunity with AfraMedico.",
      htmlBody: stdHtml,
      textBody: stdText,
    },
  };
  const key = group === "talent_pool" ? "standard" : group;
  const template = templates[key];
  const subject = interpolate(template.subject, prospect);
  const previewText = interpolate(template.previewText, prospect);
  return {
    subject,
    previewText,
    html: htmlShell(subject, previewText, interpolate(template.htmlBody, prospect)),
    text: interpolate(template.textBody, prospect, false),
  };
}

class SmtpFailure extends Error {
  code: string;
  status: number;
  missing?: string[];

  constructor(code: string, message: string, status = 503, missing?: string[]) {
    super(message);
    this.name = "SmtpFailure";
    this.code = code;
    this.status = status;
    this.missing = missing;
  }
}

type SmtpStage = "config" | "client_creation" | "connect" | "authenticate" | "send";

function getSecretPresence() {
  return {
    PARTNER_SMTP_HOST: Boolean(Deno.env.get("PARTNER_SMTP_HOST")),
    PARTNER_SMTP_PORT: Boolean(Deno.env.get("PARTNER_SMTP_PORT")),
    PARTNER_SMTP_USERNAME: Boolean(Deno.env.get("PARTNER_SMTP_USERNAME")),
    PARTNER_SMTP_PASSWORD: Boolean(Deno.env.get("PARTNER_SMTP_PASSWORD")),
    PARTNER_SMTP_FROM_EMAIL: Boolean(Deno.env.get("PARTNER_SMTP_FROM_EMAIL")),
    PARTNER_SMTP_FROM_NAME: Boolean(Deno.env.get("PARTNER_SMTP_FROM_NAME")),
  };
}

function redactSecretValues(value: string) {
  let redacted = value;
  for (const secret of [
    Deno.env.get("PARTNER_SMTP_USERNAME"),
    Deno.env.get("PARTNER_SMTP_PASSWORD"),
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  ]) {
    if (secret && secret.length >= 4) {
      redacted = redacted.split(secret).join("[REDACTED_SECRET]");
    }
  }
  return redacted;
}

function smtpErrorDetails(error: unknown) {
  const currentError = error as Record<string, unknown> | null;
  return {
    errorName: error instanceof Error ? error.name : typeof error,
    errorMessage: redactSecretValues(error instanceof Error ? error.message : String(error ?? "Unknown SMTP error")),
    errorCode: currentError?.code ?? null,
    smtpResponseCode: currentError?.responseCode ?? currentError?.statusCode ?? null,
    command: currentError?.command ?? null,
  };
}

function getSmtpConfig() {
  const host = Deno.env.get("PARTNER_SMTP_HOST");
  const portRaw = Deno.env.get("PARTNER_SMTP_PORT");
  const username = Deno.env.get("PARTNER_SMTP_USERNAME");
  const password = Deno.env.get("PARTNER_SMTP_PASSWORD");
  const fromEmail = Deno.env.get("PARTNER_SMTP_FROM_EMAIL");
  const fromName = Deno.env.get("PARTNER_SMTP_FROM_NAME");
  const secureRaw = Deno.env.get("PARTNER_SMTP_SECURE");
  const missing = [
    ["PARTNER_SMTP_HOST", host],
    ["PARTNER_SMTP_PORT", portRaw],
    ["PARTNER_SMTP_USERNAME", username],
    ["PARTNER_SMTP_PASSWORD", password],
    ["PARTNER_SMTP_FROM_EMAIL", fromEmail],
    ["PARTNER_SMTP_FROM_NAME", fromName],
  ].filter(([, currentValue]) => !currentValue).map(([key]) => key);
  if (missing.length > 0) {
    logSmtpDiagnostic("config", new Error(`Missing SMTP secrets: ${missing.join(", ")}`), {
      host,
      port: portRaw ? Number(portRaw) : null,
      secure: null,
    });
    throw new SmtpFailure("SMTP_CONFIG_INCOMPLETE", "SMTP configuration is incomplete.", 503, missing);
  }
  const rawPort = Number(portRaw);
  if (!Number.isFinite(rawPort)) {
    logSmtpDiagnostic("config", new Error("PARTNER_SMTP_PORT is not a valid number"), {
      host,
      port: null,
      secure: null,
    });
    throw new SmtpFailure("SMTP_CONFIG_INCOMPLETE", "SMTP port configuration is invalid.", 503, [
      "PARTNER_SMTP_PORT",
    ]);
  }
  const port = rawPort === 587 ? 465 : rawPort;
  const secure = secureRaw ? secureRaw.toLowerCase() === "true" : port === 465;
  return { host, port, username, password, fromEmail, fromName, secure };
}

function classifySmtpStage(error: unknown): SmtpStage {
  const details = smtpErrorDetails(error);
  const message = `${details.errorMessage} ${details.errorCode ?? ""} ${details.command ?? ""}`.toLowerCase();
  if (message.includes("auth") || message.includes("login") || message.includes("credential") || message.includes("535")) return "authenticate";
  if (message.includes("tls") || message.includes("ssl") || message.includes("handshake") || message.includes("certificate")) return "connect";
  if (message.includes("connect") || message.includes("timeout") || message.includes("network") || message.includes("econn") || message.includes("enotfound") || message.includes("eai_again")) return "connect";
  return "send";
}

function smtpErrorCode(error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown SMTP error";
  const lowered = message.toLowerCase();
  if (lowered.includes("not fully configured") || lowered.includes("not valid")) return "SMTP_CONFIG_INCOMPLETE";
  if (lowered.includes("auth") || lowered.includes("login") || lowered.includes("credential") || lowered.includes("535")) return "SMTP_AUTH_FAILED";
  if (lowered.includes("tls") || lowered.includes("ssl") || lowered.includes("handshake") || lowered.includes("certificate")) return "SMTP_TLS_FAILED";
  if (lowered.includes("connect") || lowered.includes("timeout") || lowered.includes("network") || lowered.includes("econn")) return "SMTP_CONNECTION_FAILED";
  return "SMTP_SEND_FAILED";
}

function safeSmtpFailureReason(error: unknown) {
  const code = error instanceof SmtpFailure ? error.code : smtpErrorCode(error);
  if (code === "SMTP_CONFIG_INCOMPLETE") return "SMTP configuration is incomplete or invalid. Check the Edge Function SMTP secrets.";
  if (code === "SMTP_AUTH_FAILED") return "SMTP authentication failed. Check username, password, and sender account permissions.";
  if (code === "SMTP_TLS_FAILED") return "SMTP TLS connection failed. Check PARTNER_SMTP_PORT and PARTNER_SMTP_SECURE.";
  if (code === "SMTP_CONNECTION_FAILED") return "SMTP connection failed. Check host, port, and provider network access.";
  return "SMTP send failed. Check Edge Function logs and SMTP provider settings.";
}

function safeClientMessage(code: string) {
  if (code === "SMTP_CONFIG_INCOMPLETE") return "SMTP configuration is incomplete.";
  if (code === "SMTP_AUTH_FAILED") return "SMTP authentication failed.";
  if (code === "SMTP_CONNECTION_FAILED") return "Could not connect to the SMTP server.";
  if (code === "SMTP_TLS_FAILED") return "SMTP TLS negotiation failed.";
  return "SMTP server rejected the message.";
}

function logSmtpDiagnostic(
  stage: SmtpStage,
  error: unknown,
  config: { host?: string | null; port?: number | null; secure?: boolean | null },
) {
  const details = smtpErrorDetails(error);
  console.error("partner prospect SMTP diagnostic", JSON.stringify({
    stage,
    ...details,
    hostname: config.host ?? null,
    port: config.port ?? null,
    secure: config.secure,
    secretsPresent: getSecretPresence(),
  }));
}

function consentReason(prospect: Prospect) {
  if (isNurseProspect(prospect)) {
    return "You are receiving this invitation because your professional contact details are publicly listed and the invitation relates to your nursing role.";
  }
  if (isOrganizationProspect(prospect)) {
    return "You are receiving this invitation because your organization's contact details are publicly listed and the invitation relates to its patient services.";
  }
  return "You are receiving this email because you applied for a position with AfraMedico.";
}

// Adds the CASL footer (reason, unsubscribe link, postal address) to both
// the HTML and the plain-text version of any outreach email.
function withComplianceFooter(email: ReturnType<typeof renderEmail>, prospect: Prospect, unsubscribeUrl: string) {
  const reason = consentReason(prospect);
  const htmlFooter = `<p style="font-size:12px;color:#64748b;margin-top:28px;border-top:1px solid #e2e8f0;padding-top:14px;">${escapeHtml(reason)} If you would prefer not to hear from us, <a href="${escapeHtml(unsubscribeUrl)}" style="color:#047857;">unsubscribe here</a> or reply "unsubscribe" and we will not contact you again.<br>${escapeHtml(postalAddress)}</p>`;
  const marker = "</td></tr></table></td></tr></table></body>";
  const html = email.html.includes(marker) ? email.html.replace(marker, `${htmlFooter}${marker}`) : `${email.html}${htmlFooter}`;
  const text = `${email.text}\n\n---\n${reason} If you would prefer not to hear from us, unsubscribe here: ${unsubscribeUrl}\nor reply "unsubscribe" and we will not contact you again.\n${postalAddress}`;
  return { ...email, html, text };
}

async function sendTestPreviewEmail(testEmail: string, prospect: Prospect) {
  // Test copies go to staff: their link must not opt the sample prospect out.
  const email = withComplianceFooter(renderEmail(prospect), prospect, `${unsubscribePageUrl}?t=test`);
  await sendPartnerEmail(testEmail, email.subject, email.text, email.html);
}

async function sendInvitationEmail(prospect: Prospect) {
  const token = await createUnsubscribeToken(prospect.id, SUPABASE_SERVICE_ROLE_KEY);
  const email = withComplianceFooter(renderEmail(prospect), prospect, `${unsubscribePageUrl}?t=${encodeURIComponent(token)}`);
  await sendPartnerEmail(prospect.email, email.subject, email.text, email.html, `${unsubscribeEndpoint}?t=${encodeURIComponent(token)}`);
}

async function sendPartnerEmail(to: string, subject: string, text: string, html: string, oneClickUnsubscribeUrl?: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) throw new SmtpFailure("EMAIL_PROVIDER_CONFIG_INCOMPLETE", "Email provider is not configured.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "AfraMedico Partner Network <notifications@partners.aframedico.com>",
      reply_to: "partners@aframedico.com",
      to: [to],
      subject,
      text,
      html,
      // Lets Gmail/Outlook show their own "Unsubscribe" button (RFC 8058).
      headers: oneClickUnsubscribeUrl
        ? {
          "List-Unsubscribe": `<${oneClickUnsubscribeUrl}>, <mailto:partners@aframedico.com?subject=unsubscribe>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
        : { "List-Unsubscribe": "<mailto:partners@aframedico.com?subject=unsubscribe>" },
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.id) {
    throw new SmtpFailure("EMAIL_PROVIDER_SEND_FAILED", `Resend rejected email (${response.status}): ${payload?.message ?? "unknown error"}`);
  }
}

type InvitationRequestBody = {
  action?: string;
  mode?: string;
  prospectIds?: unknown;
  testEmail?: unknown;
};

function parseProspectIds(body: InvitationRequestBody) {
  return Array.isArray(body.prospectIds)
    ? body.prospectIds.filter((id: unknown): id is string => typeof id === "string")
    : [];
}

// A test preview may only go to the signed-in admin's own address or to an
// AfraMedico mailbox, so the button can never be used to email arbitrary
// outside addresses from the partners sending domain.
const TEST_EMAIL_ALLOWED_DOMAINS = ["aframedico.com", "aframedico.ca", "partners.aframedico.com"];

function isAllowedTestRecipient(testEmail: string, callerEmail: string | undefined) {
  const normalized = testEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return false;
  if (callerEmail && normalized === callerEmail.trim().toLowerCase()) return true;
  const domain = normalized.split("@")[1];
  return TEST_EMAIL_ALLOWED_DOMAINS.includes(domain);
}

async function handleSendTestRequest(
  admin: ReturnType<typeof createClient>,
  organizationId: string,
  body: InvitationRequestBody,
  callerEmail: string | undefined,
) {
  const prospectIds = parseProspectIds(body);
  const testEmail = typeof body.testEmail === "string" ? body.testEmail.trim() : "";
  if (prospectIds.length === 0) return json({ error: "At least one prospect is required" }, 400);
  if (!testEmail) return json({ error: "Test email address is required" }, 400);
  if (!isAllowedTestRecipient(testEmail, callerEmail)) {
    return json({
      error: "TEST_RECIPIENT_NOT_ALLOWED",
      message: "Test emails can only be sent to your own sign-in email or an @aframedico.com / @aframedico.ca address.",
    }, 403);
  }
  const { data: prospects, error: prospectsError } = await admin
    .from("partner_prospects")
    .select("*")
    .eq("organization_id", organizationId)
    .in("id", [prospectIds[0]]);
  if (prospectsError) {
    console.error("partner prospect lookup failed:", prospectsError.message);
    return json({ error: "Unable to load selected prospect" }, 500);
  }
  const prospect = ((prospects ?? []) as Prospect[])[0];
  if (!prospect) return json({ error: "Selected prospect was not found" }, 404);
  const failedReasons = new Set<string>();
  try {
    await sendTestPreviewEmail(testEmail, prospect);
    return json({ sent: 1, failed: 0, excluded: 0, duplicateWarnings: 0, failedReasons: [], message: "Test email completed." });
  } catch (error) {
    failedReasons.add(safeSmtpFailureReason(error));
    if (error instanceof SmtpFailure) {
      return json({ error: error.code, message: error.message, missing: error.missing, sent: 0, failed: 1, excluded: 0, duplicateWarnings: 0, failedReasons: Array.from(failedReasons) }, error.status);
    }
    return json({ error: "SMTP_SEND_FAILED", message: "SMTP server rejected the message.", sent: 0, failed: 1, excluded: 0, duplicateWarnings: 0, failedReasons: Array.from(failedReasons) }, 503);
  }
}

async function handleSendInvitationsRequest(
  admin: ReturnType<typeof createClient>,
  organizationId: string,
  body: InvitationRequestBody,
) {
  const prospectIds = parseProspectIds(body);
  if (prospectIds.length === 0) return json({ error: "At least one prospect is required" }, 400);
  if (prospectIds.length > 20) return json({ error: "Bulk sends are limited to 20 recipients per action" }, 400);
  const { data: prospects, error: prospectsError } = await admin
    .from("partner_prospects")
    .select("*")
    .eq("organization_id", organizationId)
    .in("id", prospectIds);
  if (prospectsError) {
    console.error("partner prospect lookup failed:", prospectsError.message);
    return json({ error: "Unable to load selected prospects" }, 500);
  }
  // Anyone who is already a partner (transferred application) is skipped,
  // even when their prospect row was never linked or was imported later.
  const prospectEmails = Array.from(new Set(((prospects ?? []) as Prospect[])
    .flatMap((p) => [p.email.trim(), p.email.trim().toLowerCase()])));
  const partnerEmails = new Set<string>();
  if (prospectEmails.length > 0) {
    const { data: intakeRows, error: intakeError } = await admin
      .from("partner_network_intake")
      .select("email")
      .in("email", prospectEmails);
    if (intakeError) {
      console.error("partner intake lookup failed:", intakeError.message);
      return json({ error: "Unable to check existing partners" }, 500);
    }
    for (const row of intakeRows ?? []) {
      if (row.email) partnerEmails.add(String(row.email).trim().toLowerCase());
    }
  }
  let sent = 0;
  let failed = 0;
  let excluded = 0;
  let duplicateWarnings = 0;
  const failedReasons = new Set<string>();
  for (const prospect of (prospects ?? []) as Prospect[]) {
    const isTalentPool = normalizeCampaignGroup(prospect.email_campaign_group) === "talent_pool";
    const inPartnerPipeline = PARTNER_PIPELINE_STATUSES.has(prospect.outreach_status)
      || Boolean(prospect.partner_id)
      || partnerEmails.has(prospect.email.trim().toLowerCase());
    const alreadySent = isFollowUp(prospect);
    // Indeed applicants are emailed once only; follow-ups are for nurses and organisations.
    const followUpBlocked = alreadySent && !isNurseProspect(prospect) && !isOrganizationProspect(prospect);
    const followUpsDone = alreadySent && (prospect.follow_up_count ?? 0) >= MAX_FOLLOW_UPS;
    if (isTalentPool || inPartnerPipeline || followUpBlocked || followUpsDone) { excluded += 1; continue; }
    // Staff may resend on purpose as a reminder; it is counted, not blocked.
    if (alreadySent) duplicateWarnings += 1;
    try {
      await sendInvitationEmail(prospect);
      sent += 1;
      await admin
        .from("partner_prospects")
        .update({
          // A reminder never moves a prospect who has applied or joined back to "email_sent".
          ...(prospect.outreach_status === "new" || !prospect.outreach_status ? { outreach_status: "email_sent" } : {}),
          ...(alreadySent ? { follow_up_count: (prospect.follow_up_count ?? 0) + 1 } : {}),
          invitation_sent_at: new Date().toISOString(),
          last_email_status: "sent",
        })
        .eq("id", prospect.id)
        .eq("organization_id", organizationId);
    } catch (error) {
      failed += 1;
      failedReasons.add(safeSmtpFailureReason(error));
      await admin
        .from("partner_prospects")
        .update({ last_email_status: "failed" })
        .eq("id", prospect.id)
        .eq("organization_id", organizationId);
      if (error instanceof SmtpFailure) {
        return json({ error: error.code, message: error.message, missing: error.missing, sent, failed, excluded, duplicateWarnings, failedReasons: Array.from(failedReasons) }, error.status);
      }
    }
  }
  return json({ sent, failed, excluded, duplicateWarnings, failedReasons: Array.from(failedReasons), message: "Invitation send completed." });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Authentication required" }, 401);
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: caller, error: callerError } = await admin.auth.getUser(token);
    if (callerError || !caller.user) return json({ error: "Invalid session" }, 401);
    const callerAppMetadata = (caller.user.app_metadata ?? {}) as Record<string, unknown>;
    const organizationId = callerAppMetadata["organization_id"];
    if (callerAppMetadata["partner_portal"] === true) return json({ error: "Forbidden" }, 403);
    if (typeof organizationId !== "string" || !organizationId) return json({ error: "Staff organization context is required" }, 403);
    // Sending partner invitations is an organization-administrator action,
    // the same rule send-partner-activation-invite uses.
    const { data: isAdmin, error: adminCheckError } = await admin.rpc("is_active_org_admin", {
      p_auth_user_id: caller.user.id,
      p_organization_id: organizationId,
    });
    if (adminCheckError) {
      console.error("is_active_org_admin check failed:", adminCheckError.message);
      return json({ error: "Failed to verify caller authorization" }, 500);
    }
    if (isAdmin !== true) {
      return json({ error: "FORBIDDEN", message: "Only AfraMedico organization administrators can send partner invitations." }, 403);
    }
    const body = (await req.json()) as InvitationRequestBody;
    const action = body.action || (body.mode === "test" ? "send_test" : "send_invitations");
    if (action === "send_test") return await handleSendTestRequest(admin, organizationId, body, caller.user.email);
    if (action === "send_invitations") return await handleSendInvitationsRequest(admin, organizationId, body);
    return json({ error: "Unsupported invitation action" }, 400);
  } catch (error) {
    const details = smtpErrorDetails(error);
    console.error("partner-prospect-invitations failed", JSON.stringify({ ...details, secretsPresent: getSecretPresence() }));
    if (error instanceof SmtpFailure) return json({ error: error.code, message: error.message, missing: error.missing }, error.status);
    return json({ error: "EDGE_FUNCTION_RUNTIME_ERROR", message: "Partner prospect invitation action failed." }, 500);
  }
});
