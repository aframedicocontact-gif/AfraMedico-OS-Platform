import type {
  PartnerProspect,
  PartnerProspectEmailRender,
  PartnerProspectEmailTemplateType,
} from "../types/partnerProspect";

const applicationUrl = "https://www.aframedico.com/global-referral-partner-network";
const sponsorshipSentence =
  "Selected and approved Referral Partners may be considered for AfraMedico-sponsored enrollment in the Cross-Border Healthcare Coordination & Medical Tourism Management course delivered by Richmond Hill College.";
const employmentDisclaimer =
  "This invitation is separate from the Indeed employment position you originally applied for and does not constitute an offer of employment.";
const applicationRequirement =
  "Participation requires submitting an application, AfraMedico review, and formal approval before any referral partner activity may begin.";

type TemplateDefinition = {
  subject: string;
  previewText: string;
  htmlBody: string;
  textBody: string;
  variablesUsed: string[];
};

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
function trackedApplicationUrl(prospect: PartnerProspect) {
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

function prospectValue(prospect: PartnerProspect, key: string) {
  const values: Record<string, string> = {
    first_name: prospect.first_name || prospect.full_name.split(" ")[0] || "there",
    full_name: prospect.full_name,
    country: prospect.country || "your community",
    profession: prospect.profession || "your professional background",
    recommended_role: prospect.recommended_role || "AfraMedico referral partner",
    reason_for_assignment: prospect.reason_for_assignment || "your experience and community reach stood out in our review",
    application_url: trackedApplicationUrl(prospect),
  };

  return values[key] ?? "";
}

function interpolate(template: string, prospect: PartnerProspect, escape = true) {
  return template.replace(/{{\s*(\w+)\s*}}/g, (_, key: string) => {
    const value = prospectValue(prospect, key);
    return escape ? escapeHtml(value) : value;
  });
}

function htmlShell(title: string, previewText: string, body: string, organization = false, linkUrl = applicationUrl) {
  return `
<!doctype html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <title>${title}</title>
  </head>
  <body style="margin:0;background:#f6faf8;font-family:Arial,sans-serif;color:#063d31;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(previewText)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6faf8;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #d8eee5;border-radius:10px;overflow:hidden;">
            <tr>
              <td style="background:#064635;padding:22px 28px;color:#ffffff;">
                <div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#a7f3d0;">AfraMedico</div>
                <div style="font-size:22px;font-weight:700;margin-top:4px;">Global Referral Partner Network</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;line-height:1.58;font-size:15px;">
                ${body}
                ${organization ? "" : `<p style="margin:28px 0;">
                  <a href="${escapeHtml(linkUrl)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;padding:13px 18px;border-radius:7px;font-weight:700;">Apply to Join the Network</a>
                </p>
                <p style="font-size:13px;color:#64748b;margin-top:24px;">${sponsorshipSentence} Sponsorship is selective and is not guaranteed.</p>
                <p style="font-size:13px;color:#64748b;margin-top:16px;">AfraMedico Partner Network</p>`}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();
}

const templates: Record<PartnerProspectEmailTemplateType, TemplateDefinition> = {
  nurse: {
    subject: "From one nurse to another: an invitation to join AfraMedico's partner network",
    previewText: "Help patients reach trusted care abroad, and earn alongside your nursing career.",
    variablesUsed: ["full_name"],
    htmlBody: `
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
<p style="font-size:12px;color:#64748b;margin-top:28px;">You are receiving this invitation because your professional contact details are publicly listed and the invitation relates to your nursing role. If you would prefer not to hear from us, reply "unsubscribe" and we will not contact you again.</p>
    `,
    textBody: `
Dear {{full_name}},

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
Nurse, 30+ years in critical care and international patient case management

You are receiving this invitation because your professional contact details are publicly listed and the invitation relates to your nursing role. If you would prefer not to hear from us, reply "unsubscribe" and we will not contact you again.
    `.trim(),
  },
  // Hospitals, clinics and other organisations found by Authority Discovery.
  organization_england: {
    subject: "Partnership invitation for {{full_name}} – AfraMedico International Patient Network",
    previewText: "An invitation for {{full_name}} to join AfraMedico's international patient referral network.",
    variablesUsed: ["full_name"],
    htmlBody: `
<p>Dear {{full_name}} team,</p>
<p>I am Soheil Najafi Mehri, founder and CEO of AfraMedico and a nurse with more than 30 years of experience, including 13 years in international patient case management.</p>
<p>AfraMedico is a medical case management company. When a patient considers treatment abroad, we prepare the medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, arrange the hospital interpreter, and coordinate with the care team at home. We can also help with travel arrangements.</p>
<p>I would like to invite your organisation to become our professional partner in England. Your team knows its clients and their care needs. You would guide those who ask about treatment abroad, stay involved in their case, and help plan their care when they return. We provide training, and all terms, including compensation, are agreed in writing. There is no fee to join.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Read about the partnership and apply</a>
</div>
<p>If you would prefer to talk first, simply reply to this email.</p>
<p>Kind regards,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>
    `.trim(),
    textBody: `
Dear {{full_name}} team,

I am Soheil Najafi Mehri, founder and CEO of AfraMedico and a nurse with more than 30 years of experience, including 13 years in international patient case management.

AfraMedico is a medical case management company. When a patient considers treatment abroad, we prepare the medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, arrange the hospital interpreter, and coordinate with the care team at home. We can also help with travel arrangements.

I would like to invite your organisation to become our professional partner in England. Your team knows its clients and their care needs. You would guide those who ask about treatment abroad, stay involved in their case, and help plan their care when they return. We provide training, and all terms, including compensation, are agreed in writing. There is no fee to join.

Read about the partnership and apply:
{{application_url}}

If you would prefer to talk first, simply reply to this email.

Kind regards,

Soheil Najafi Mehri
Founder and CEO, AfraMedico
    `.trim(),
  },
  // The other templates are written for Indeed job applicants and must never
  // reach an organisation.
  organization: {
    subject: "Partnership invitation for {{full_name}} – AfraMedico International Patient Network",
    previewText: "An invitation for {{full_name}} to join AfraMedico's international patient referral network.",
    variablesUsed: ["full_name", "country"],
    htmlBody: `
<p>Dear {{full_name}} team,</p>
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
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>
    `,
    textBody: `
Dear {{full_name}} team,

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
Founder and CEO, AfraMedico
    `.trim(),
  },
  // Sent when the prospect was already emailed once. Indeed applicants get no follow-up.
  nurse_follow_up: {
    subject: "A short follow-up, from one nurse to another",
    previewText: "Joining AfraMedico as a Referral Partner.",
    variablesUsed: ["full_name", "country"],
    htmlBody: `
<p>Dear {{full_name}},</p>
<p>I wrote to you recently about joining AfraMedico as a Referral Partner in {{country}}. I know how full a nurse's days are, so I will be brief.</p>
<p>AfraMedico is a medical case management company. We prepare the patient's medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, and coordinate with their care team at home.</p>
<p>As a partner, you would be the professional patients turn to in your region. You would use your nursing knowledge to guide them through the process, build a recognised role of your own alongside your current work, and be paid for successful referrals under a written agreement. There is no fee to join.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Read about the role and apply (about 5 minutes)</a>
</div>
<p>If you have a question first, simply reply to this email.</p>
<p>With respect,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico<br>Nurse, 30+ years in critical care and international patient case management</p>
<p style="font-size:12px;color:#64748b;margin-top:28px;">You are receiving this invitation because your professional contact details are publicly listed and the invitation relates to your nursing role. If you would prefer not to hear from us, reply "unsubscribe" and we will not contact you again.</p>
    `,
    textBody: `
Dear {{full_name}},

I wrote to you recently about joining AfraMedico as a Referral Partner in {{country}}. I know how full a nurse's days are, so I will be brief.

AfraMedico is a medical case management company. We prepare the patient's medical file, communicate directly with accredited hospitals, follow the patient before treatment and during the hospital stay, and coordinate with their care team at home.

As a partner, you would be the professional patients turn to in your region. You would use your nursing knowledge to guide them through the process, build a recognised role of your own alongside your current work, and be paid for successful referrals under a written agreement. There is no fee to join.

Read about the role and apply (about 5 minutes):
{{application_url}}

If you have a question first, simply reply to this email.

With respect,

Soheil Najafi Mehri
Founder and CEO, AfraMedico
Nurse, 30+ years in critical care and international patient case management

You are receiving this invitation because your professional contact details are publicly listed and the invitation relates to your nursing role. If you would prefer not to hear from us, reply "unsubscribe" and we will not contact you again.
    `.trim(),
  },
  // Second reminder: sent when follow_up_count is already 1.
  nurse_follow_up_2: {
    subject: "Second reminder: your invitation to join AfraMedico's partner network",
    previewText: "Help patients, earn additional income and receive training from us.",
    variablesUsed: ["full_name"],
    htmlBody: `
<p>Dear {{full_name}},</p>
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
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico<br>Nurse, 30+ years in critical care and international patient case management</p>
<p style="font-size:12px;color:#64748b;margin-top:28px;">You are receiving this invitation because your professional contact details are publicly listed and the invitation relates to your nursing role. If you would prefer not to hear from us, reply "unsubscribe" and we will not contact you again.</p>
    `,
    textBody: `
Dear {{full_name}},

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
Nurse, 30+ years in critical care and international patient case management

You are receiving this invitation because your professional contact details are publicly listed and the invitation relates to your nursing role. If you would prefer not to hear from us, reply "unsubscribe" and we will not contact you again.
    `.trim(),
  },
  organization_follow_up_2: {
    subject: "Second reminder: our invitation to {{full_name}} to join the AfraMedico partner network",
    previewText: "See how the referral partnership works and apply.",
    variablesUsed: ["full_name"],
    htmlBody: `
<p>Dear {{full_name}} team,</p>
<p>This is our second reminder about our invitation to join the AfraMedico Global Referral Partner Network.</p>
<p>As our partner, your team can refer patients who need treatment that is not easily available locally. We prepare the medical file, communicate with the treating hospital, and give you one named coordinator. With the patient's consent, the medical reports come back to you for follow-up care. We will also train your team on the referral process.</p>
<p>Please open the link below to see how the partnership works and to apply.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Learn about the partnership and apply</a>
</div>
<p>Kind regards,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>
    `,
    textBody: `
Dear {{full_name}} team,

This is our second reminder about our invitation to join the AfraMedico Global Referral Partner Network.

As our partner, your team can refer patients who need treatment that is not easily available locally. We prepare the medical file, communicate with the treating hospital, and give you one named coordinator. With the patient's consent, the medical reports come back to you for follow-up care. We will also train your team on the referral process.

Please open the link below to see how the partnership works and to apply.

Learn about the partnership and apply:
{{application_url}}

Kind regards,

Soheil Najafi Mehri
Founder and CEO, AfraMedico
    `.trim(),
  },
  organization_follow_up: {
    subject: "Following up: a referral partnership with {{full_name}}",
    previewText: "Who in your hospital is responsible for international referrals?",
    variablesUsed: ["full_name"],
    htmlBody: `
<p>Dear {{full_name}} team,</p>
<p>I wrote to you recently about a referral partnership with AfraMedico.</p>
<p>When one of your patients needs a procedure or a second opinion that is not easily available locally, we prepare the medical file, communicate directly with an accredited hospital, and follow the patient through treatment. Your team remains the patient's home medical team: with the patient's consent, we share the treating hospital's reports with you and direct the patient back to you for follow-up care.</p>
<p>You would have one named coordinator for all of your referrals.</p>
<div style="text-align:center; margin:30px 0;">
<a href="{{application_url}}" style="background:#0b6b57;color:#ffffff;padding:14px 28px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Learn about the partnership and apply</a>
</div>
<p>Could you tell me who in your hospital is responsible for international referrals? A one-line reply is enough, and I will contact them directly.</p>
<p>Kind regards,</p>
<p><strong>Soheil Najafi Mehri</strong><br>Founder and CEO, AfraMedico</p>
    `,
    textBody: `
Dear {{full_name}} team,

I wrote to you recently about a referral partnership with AfraMedico.

When one of your patients needs a procedure or a second opinion that is not easily available locally, we prepare the medical file, communicate directly with an accredited hospital, and follow the patient through treatment. Your team remains the patient's home medical team: with the patient's consent, we share the treating hospital's reports with you and direct the patient back to you for follow-up care.

You would have one named coordinator for all of your referrals.

Learn about the partnership and apply:
{{application_url}}

Could you tell me who in your hospital is responsible for international referrals? A one-line reply is enough, and I will contact them directly.

Kind regards,

Soheil Najafi Mehri
Founder and CEO, AfraMedico
    `.trim(),
  },
  executive: {
    subject: "Professional Partnership Opportunity – AfraMedico Global Referral Partner Network",
    previewText: "An invitation to explore a separate professional opportunity with AfraMedico.",
    variablesUsed: ["first_name", "reason_for_assignment", "recommended_role"],
    htmlBody: `
      <p>Dear {{first_name}},</p>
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
      <p><strong>AfraMedico Partner Network</strong><br>International Patient Services</p>
    `,
    textBody: `
Dear {{first_name}},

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
International Patient Services
    `.trim(),
  },
  professional: {
    subject: "Professional Partnership Opportunity – AfraMedico Global Referral Partner Network",
    previewText: "Your experience may be relevant to AfraMedico’s Global Referral Partner Network.",
    variablesUsed: ["first_name", "profession", "country"],
    htmlBody: `
      <p>Dear {{first_name}},</p>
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
      <p><strong>AfraMedico Partner Network</strong><br>International Patient Services</p>
    `,
    textBody: `
Dear {{first_name}},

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
International Patient Services
    `.trim(),
  },
  standard: {
    subject: "Professional Partnership Opportunity – AfraMedico Global Referral Partner Network",
    previewText: "Explore a separate commission-based collaboration opportunity with AfraMedico.",
    variablesUsed: ["first_name"],
    htmlBody: `
      <p>Dear {{first_name}},</p>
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
      <p><strong>AfraMedico Partner Network</strong><br>International Patient Services</p>
    `,
    textBody: `
Dear {{first_name}},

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
International Patient Services
    `.trim(),
  },
};

export function getTemplateType(
  prospect: Pick<PartnerProspect, "personalized_email_type" | "email_campaign_group" | "source" | "outreach_status" | "follow_up_count" | "country">,
): PartnerProspectEmailTemplateType {
  if (isNurseProspect(prospect)) return isSecondFollowUp(prospect) ? "nurse_follow_up_2" : isFollowUp(prospect) ? "nurse_follow_up" : "nurse";
  if (isOrganizationProspect(prospect)) return isSecondFollowUp(prospect) ? "organization_follow_up_2" : isFollowUp(prospect) ? "organization_follow_up" : isEnglandOrganization(prospect) ? "organization_england" : "organization";
  const campaign = `${prospect.personalized_email_type || prospect.email_campaign_group || ""}`.toLowerCase();
  if (campaign.includes("executive")) return "executive";
  if (campaign.includes("professional")) return "professional";
  return "standard";
}

export function isFollowUp(prospect: Pick<PartnerProspect, "outreach_status">) {
  return prospect.outreach_status === "email_sent";
}

export function isSecondFollowUp(prospect: Pick<PartnerProspect, "outreach_status" | "follow_up_count">) {
  return isFollowUp(prospect) && (prospect.follow_up_count ?? 0) >= 1;
}

// Nurses (staff, faculty, clinical instructors) get their own invitation.
// Checked before the organisation rule, because nurses found by Authority
// Discovery would otherwise get the hospital email.
export function isNurseProspect(
  prospect: Pick<PartnerProspect, "personalized_email_type" | "email_campaign_group">,
) {
  return `${prospect.personalized_email_type || ""} ${prospect.email_campaign_group || ""}`.toLowerCase().includes("nurse");
}

export function isOrganizationProspect(
  prospect: Pick<PartnerProspect, "personalized_email_type" | "email_campaign_group" | "source">,
) {
  const campaign = `${prospect.personalized_email_type || ""} ${prospect.email_campaign_group || ""}`.toLowerCase();
  return (prospect.source || "").toLowerCase().startsWith("authority discovery") || campaign.includes("organization");
}

// England's list is home care agencies and charities, not hospitals: they get their own first text.
export function isEnglandOrganization(prospect: Pick<PartnerProspect, "personalized_email_type" | "email_campaign_group" | "source" | "country">) {
  return isOrganizationProspect(prospect) && (prospect.country || "").trim().toLowerCase() === "england";
}

export function renderPartnerProspectEmail(prospect: PartnerProspect): PartnerProspectEmailRender {
  const type = getTemplateType(prospect);
  const template = templates[type];
  const body = interpolate(template.htmlBody, prospect);
  const subject = interpolate(template.subject, prospect);
  const previewText = interpolate(template.previewText, prospect);

  return {
    subject,
    previewText,
    html: htmlShell(subject, previewText, body, type.startsWith("organization") || type.startsWith("nurse")),
    text: interpolate(template.textBody, prospect, false),
    variablesUsed: template.variablesUsed,
  };
}
