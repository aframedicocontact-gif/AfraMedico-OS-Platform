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
  active: "WhatsApp",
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
  active: "I hope you are well.",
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
