// Prefilled WhatsApp messages for the live partner profile. The link only opens
// WhatsApp; staff review and send. Activation links are personal and must never
// be included in these texts.

export type PartnerWhatsappStage =
  | "not_invited"
  | "invited"
  | "activated_unsigned"
  | "awaiting_countersignature"
  | "active";

type StageInput = {
  partnerStatus: string | null | undefined;
  lifecycleStage: string | null | undefined;
  authLinkStatus: string | null | undefined;
  agreementStatus: string | null | undefined;
};

export function getPartnerWhatsappStage(input: StageInput): PartnerWhatsappStage {
  if (
    input.agreementStatus === "fully_executed" ||
    input.partnerStatus === "active" ||
    input.lifecycleStage === "active_partner"
  ) {
    return "active";
  }
  if (input.agreementStatus === "pending_aframedico_signature") return "awaiting_countersignature";
  if (input.authLinkStatus === "active") return "activated_unsigned";
  if (input.authLinkStatus === "invited") return "invited";
  return "not_invited";
}

export const PARTNER_WHATSAPP_LABELS: Record<PartnerWhatsappStage, string> = {
  not_invited: "WhatsApp",
  invited: "WhatsApp: activation reminder",
  activated_unsigned: "WhatsApp: signature reminder",
  awaiting_countersignature: "WhatsApp",
  active: "WhatsApp: welcome",
};

const MESSAGES: Record<PartnerWhatsappStage, string> = {
  not_invited: "I hope you are well.",
  invited:
    "Your application to the Global Referral Partner Network has been accepted, and we sent you an activation email. " +
    "Please open it to activate your partner portal, then review and sign the partnership agreement online. " +
    "If you cannot find the email, please check your spam folder or reply here and I will help you.",
  activated_unsigned:
    "Thank you for activating your partner portal. The remaining step is to complete your registration and " +
    "review and sign the partnership agreement in the portal. " +
    "If you have any questions about the agreement, please reply here and I will help you.",
  awaiting_countersignature:
    "Thank you for signing the partnership agreement. We will countersign it and email you the final copy.",
  active:
    "Welcome to our Partner Network, and thank you for signing the agreement. " +
    "It is now fully signed, and your final copy has been sent to your email.\n\n" +
    "You are now our professional partner in your region. Your professional knowledge is what makes this role valuable: " +
    "you identify patients who need treatment abroad and stay a trusted contact for them, while our team builds the medical file, " +
    "communicates directly with the hospitals and follows the patient before and during treatment.\n\n" +
    "When you have your first patient, please get their consent and register them in your partner portal. " +
    "If you would like to go through the first case together, message me here and we will do it step by step.",
};

// Phones are stored as "+<dial code> <number>" and often keep the local leading
// 0, which wa.me rejects. Italy (+39) is the exception: its 0 is part of the number.
export function toWhatsappNumber(phone: string | null | undefined): string | null {
  const value = (phone ?? "").trim();
  const match = value.match(/^(?:\+|00)(\d{1,4})[\s\-.(]+(.+)$/);
  let digits: string;
  if (match) {
    const local = match[2].replace(/\D/g, "");
    digits = match[1] + (match[1] === "39" ? local : local.replace(/^0+/, ""));
  } else if (/^(?:\+|00)/.test(value)) {
    digits = value.replace(/\D/g, "").replace(/^00/, "");
  } else {
    // No country code: any link would risk reaching a stranger.
    return null;
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function buildPartnerWhatsappLink(
  phone: string | null | undefined,
  fullName: string,
  stage: PartnerWhatsappStage,
): string | null {
  const number = toWhatsappNumber(phone);
  if (!number) return null;
  const text = `Hello ${fullName.trim()}, this is Soheil, founder and CEO of AfraMedico. ${MESSAGES[stage]}`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

const COURSE_URL =
  "https://www.rhcglobalbridge.com/courses/international-medical-tourism-partnership-patient-referral-training/";

// Only for partners with a fully signed agreement: the text carries the
// partner coupon. Keep it in step with the send-partner-course-invite email.
export function buildCourseWhatsappLink(phone: string | null | undefined, fullName: string): string | null {
  const number = toWhatsappNumber(phone);
  if (!number) return null;
  const text = [
    `Hello ${fullName.trim()}, this is Soheil Najafi Mehri, founder and CEO of AfraMedico.`,
    "We have prepared a professional training program for our partners, and AfraMedico is sponsoring your place. " +
      "The regular fee is CAD 1,290, and you pay nothing.",
    "It is 40 hours online, at your own pace. When you complete it and your final project is approved, you receive a certificate " +
      "from Richmond Hill College of Healthcare and Technology Management in Ontario, Canada.",
    "You do not need to wait: you can start your work as a partner today and take the course at the same time. " +
      "It will make your work more professional.",
    "1. First, register and log in here: https://www.rhcglobalbridge.com\n" +
      `2. Then enrol in the course here: ${COURSE_URL}\n` +
      '3. At checkout, open "Add coupons" and enter AfraPartners100. The total becomes CAD $0.00.',
    "Please do not share this code. If you need help enrolling, just reply here.",
  ].join("\n\n");
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
