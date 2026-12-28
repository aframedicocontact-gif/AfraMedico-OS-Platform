// What a partner sees for the stage of a patient they referred. Staff screens
// keep their own names (see leadService); the meaning of each stage is the same.
const partnerStages: Record<string, { label: string; description: string }> = {
  new_lead: { label: "New Referral", description: "We have received your referral." },
  contact_attempted: { label: "Contacting Patient", description: "We are trying to reach the patient." },
  contacted: { label: "Patient Contacted", description: "We have spoken with the patient." },
  medical_records_pending: { label: "Medical Records Needed", description: "We are waiting for the patient's medical records." },
  qualification: { label: "Medical Records Received", description: "We have the records and are preparing the medical file." },
  clinical_review: { label: "Medical Review", description: "The medical file is being reviewed." },
  hospital_matching: { label: "Hospital Selection", description: "We are asking suitable hospitals for a treatment plan and quotation." },
  quotation_received: { label: "Quotation Received", description: "A hospital has sent its treatment plan and cost." },
  patient_decision: { label: "Patient Decision", description: "The patient is deciding about the treatment plan." },
  converted: { label: "Accepted", description: "The patient has accepted and treatment is being arranged." },
  closed: { label: "Closed", description: "This referral is closed." },
  open: { label: "In Progress", description: "We are working on this referral." },
  under_review: { label: "Under Review", description: "We are reviewing your referral." },
  documents_requested: { label: "Medical Records Needed", description: "We are waiting for the patient's medical records." },
};

export function getPartnerReferralStage(stage: string | null | undefined) {
  const key = (stage ?? "").trim().toLowerCase();
  if (!key) return { label: "In Progress", description: "We are working on this referral." };
  return (
    partnerStages[key] ?? {
      label: key.split(/[_\s]+/).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" "),
      description: "",
    }
  );
}
