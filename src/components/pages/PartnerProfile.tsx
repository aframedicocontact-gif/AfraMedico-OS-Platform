import { ArrowLeft, ExternalLink, Mail, GraduationCap, MessageCircle, Phone, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { isLivePartnerId, formatLiveDate, formatLiveLifecycle, formatLiveSource, formatLiveStatus } from "../../lib/livePartnerFormat";
import { PARTNER_WHATSAPP_LABELS, buildCourseWhatsappLink, buildPartnerWhatsappLink, getPartnerWhatsappStage } from "../../lib/partnerWhatsapp";
import {
  getLivePartnerById,
  getPartnerAuthLinkByPartnerId,
  getPartnerNetworkIntakeByPartnerId,
  sendPartnerActivationInvite,
  sendPartnerCourseInvite,
} from "../../services/partnerService";
import {
  countersignPartnerAgreement,
  generateCorrectedAgreementPdf,
  getCompanySignatureAssets,
  saveCompanySignatureAssets,
  type CompanySignatureAssets,
  getPartnerAgreementAdminDownloadUrl,
  getPartnerAgreementForAdmin,
  resendPartnerAgreementEmail,
  sendCorrectedAgreementPdf,
  type PartnerAgreementAdminAgreement,
} from "../../services/partnerAgreementAdminService";
import type { LiveNetworkIntake, LivePartner, PartnerAuthLink } from "../../types/partnerRecord";
import type { ReferralPartner } from "../../types/referralPartner";
import {
  AgreementStatusBadge,
  ReferralPartnerNav,
  ReferralStatusBadge,
  formatCurrency,
} from "../referrals/referralUi";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { SignaturePad, type SignaturePadHandle } from "../ui/SignaturePad";

type PartnerProfileProps = {
  partners: ReferralPartner[];
};

export function PartnerProfile({ partners }: PartnerProfileProps) {
  const { partnerId } = useParams<{ partnerId: string }>();

  if (!partnerId) {
    return <PartnerNotFound />;
  }

  if (isLivePartnerId(partnerId)) {
    return <LivePartnerProfile partnerId={partnerId} />;
  }

  const partner = partners.find((item) => item.id === partnerId);
  if (!partner) {
    return <PartnerNotFound />;
  }

  return <PrototypePartnerProfile partner={partner} />;
}

function BackActions() {
  const navigate = useNavigate();

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" className="-ml-3" type="button" onClick={() => navigate("/referrals/pipeline")}>
        <ArrowLeft className="h-4 w-4" />
        Back to Pipeline
      </Button>
      <Button variant="ghost" type="button" onClick={() => navigate("/referrals/directory")}>
        <ArrowLeft className="h-4 w-4" />
        Back to Directory
      </Button>
    </div>
  );
}

function PartnerNotFound() {
  return (
    <div className="space-y-5">
      <ReferralPartnerNav current="directory" />
      <BackActions />
      <Card>
        <CardContent className="space-y-2 p-8 text-center">
          <p className="text-lg font-semibold text-emerald-950">Partner not found</p>
          <p className="text-sm text-muted-foreground">
            This partner profile doesn't exist or you don't have access to it.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

// Edge Function error codes that need manual admin resolution get a plain-
// language explanation here; everything else falls back to the raw code.
const INVITE_ERROR_MESSAGES: Record<string, string> = {
  email_belongs_to_internal_account:
    "This partner's email belongs to an internal staff account and cannot be used for a partner invite. Confirm the correct email with the partner and update their application record.",
  email_already_linked_to_different_partner:
    "This partner's email is already linked to a different partner record. This needs manual resolution — check the Directory for a duplicate before resending.",
  not_eligible: "This partner is not currently eligible for an activation invite.",
  already_activated: "This partner has already signed in and activated the portal.",
  no_transferred_email: "No transferred application email was found for this partner.",
  rate_limited: "Please wait before resending this invite.",
};

// Mirrors ELIGIBLE_LIFECYCLE_STAGES in the send-partner-activation-invite
// edge function -- the button stays available through profile_completed
// (final registration, i.e. the agreement/dashboard step) and disappears
// only once the partner has actually activated the portal.
const ACTIVATION_INVITE_ELIGIBLE_STAGES = new Set([
  "approved_activation_pending",
  "invitation_sent",
  "registration_started",
  "profile_completed",
]);

function describeInviteError(code: string): string {
  return INVITE_ERROR_MESSAGES[code] ?? code;
}

function agreementStatusLabel(status: string): string {
  if (status === "fully_executed") return "Fully Executed";
  if (status === "pending_aframedico_signature") return "Awaiting AfraMedico Countersignature";
  if (status === "pending_partner_signature") return "Awaiting Partner Signature";
  if (status === "signed") return "Signed (v1)";
  if (status === "void") return "Void";
  return "Signature Required";
}

function LivePartnerProfile({ partnerId }: { partnerId: string }) {
  const [partner, setPartner] = useState<LivePartner | null>(null);
  const [intake, setIntake] = useState<LiveNetworkIntake | null>(null);
  const [authLink, setAuthLink] = useState<PartnerAuthLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [isSendingCourseInvite, setIsSendingCourseInvite] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [agreement, setAgreement] = useState<PartnerAgreementAdminAgreement | null>(null);
  const [adminFullName, setAdminFullName] = useState<string | null>(null);
  const [showCountersign, setShowCountersign] = useState(false);
  const [signerTitle, setSignerTitle] = useState("");
  const [padEmpty, setPadEmpty] = useState(true);
  const padRef = useRef<SignaturePadHandle>(null);
  const [isCountersigning, setIsCountersigning] = useState(false);
  const [signatureAssets, setSignatureAssets] = useState<CompanySignatureAssets | null>(null);
  const [signatureMode, setSignatureMode] = useState<"saved_image" | "drawn">("saved_image");
  const [isSavingAssets, setIsSavingAssets] = useState(false);
  const [assetsMessage, setAssetsMessage] = useState<string | null>(null);
  const [assetsError, setAssetsError] = useState<string | null>(null);
  const [countersignMessage, setCountersignMessage] = useState<string | null>(null);
  const [countersignError, setCountersignError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [isGeneratingCorrectedPdf, setIsGeneratingCorrectedPdf] = useState(false);
  const [isSendingCorrectedPdf, setIsSendingCorrectedPdf] = useState(false);

  async function loadAgreement() {
    const result = await getPartnerAgreementForAdmin(partnerId);
    if (result.error) {
      if (!result.error.toLowerCase().includes("no agreement found")) {
        setCountersignError(result.error);
      }
      setAgreement(null);
      setAdminFullName(null);
      return;
    }
    setAgreement(result.data?.agreement ?? null);
    setAdminFullName(result.data?.admin_full_name ?? null);
  }

  async function load(signal: { cancelled: boolean }) {
    setLoading(true);
    const [partnerResult, intakeResult, authLinkResult] = await Promise.all([
      getLivePartnerById(partnerId),
      getPartnerNetworkIntakeByPartnerId(partnerId),
      getPartnerAuthLinkByPartnerId(partnerId),
      loadAgreement(),
    ]);
    if (signal.cancelled) return;

    setPartner(partnerResult.data);
    setIntake(intakeResult.data);
    setAuthLink(authLinkResult.data);
    setError(partnerResult.error);
    setLoading(false);
  }

  async function loadSignatureAssets() {
    const result = await getCompanySignatureAssets();
    if (result.error) {
      setAssetsError(result.error);
      return;
    }
    setSignatureAssets(result.data);
    setSignatureMode(result.data?.has_signature ? "saved_image" : "drawn");
    if (result.data?.default_signer_title) {
      setSignerTitle((current) => current || result.data?.default_signer_title || "");
    }
  }

  useEffect(() => {
    if (showCountersign && !signatureAssets) void loadSignatureAssets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCountersign]);

  function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function handleAssetUpload(kind: "signature" | "stamp", file: File | undefined) {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setAssetsError("Use a PNG or JPG image under 2 MB.");
      return;
    }
    setIsSavingAssets(true);
    setAssetsError(null);
    setAssetsMessage(null);
    const dataUrl = await readFileAsDataUrl(file);
    const result = await saveCompanySignatureAssets(
      kind === "signature" ? { signature_image_base64: dataUrl } : { stamp_image_base64: dataUrl },
    );
    setIsSavingAssets(false);
    if (result.error) {
      setAssetsError(result.error);
      return;
    }
    setSignatureAssets(result.data);
    if (result.data?.has_signature) setSignatureMode("saved_image");
    setAssetsMessage(kind === "signature" ? "Signature saved." : "Stamp saved.");
  }

  const canUseSavedSignature = signatureMode === "saved_image" && Boolean(signatureAssets?.has_signature);
  const countersignReady = Boolean(signerTitle.trim()) && (canUseSavedSignature || (signatureMode === "drawn" && !padEmpty));

  async function handleCountersign() {
    if (!countersignReady) return;
    if (signatureMode === "drawn" && (!padRef.current || padRef.current.isEmpty())) return;
    setIsCountersigning(true);
    setCountersignMessage(null);
    setCountersignError(null);
    const result = await countersignPartnerAgreement(
      signatureMode === "saved_image"
        ? { partner_id: partnerId, signer_title: signerTitle.trim(), signature_mode: "saved_image" }
        : {
            partner_id: partnerId,
            signer_title: signerTitle.trim(),
            signature_mode: "drawn",
            signature_strokes: padRef.current?.getStrokes() ?? [],
          },
    );
    setIsCountersigning(false);
    if (result.error) {
      setCountersignError(result.error);
      return;
    }
    if (signerTitle.trim() !== (signatureAssets?.default_signer_title ?? "")) {
      void saveCompanySignatureAssets({ default_signer_title: signerTitle.trim() }).then((saved) => {
        if (saved.data) setSignatureAssets(saved.data);
      });
    }
    setCountersignMessage("Agreement countersigned and fully executed.");
    setShowCountersign(false);
    setSignerTitle("");
    padRef.current?.clear();
    setPadEmpty(true);
    await loadAgreement();
  }

  async function handleDownload() {
    setIsDownloading(true);
    setCountersignError(null);
    const result = await getPartnerAgreementAdminDownloadUrl(partnerId);
    setIsDownloading(false);
    if (result.error || !result.data) {
      setCountersignError(result.error ?? "Unable to generate a download link.");
      return;
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer");
  }

  async function handleResendEmail() {
    setIsResendingEmail(true);
    setCountersignError(null);
    setCountersignMessage(null);
    const result = await resendPartnerAgreementEmail(partnerId);
    setIsResendingEmail(false);
    if (result.error) {
      setCountersignError(result.error);
      return;
    }
    setCountersignMessage(
      result.data?.email_status === "sent" ? "Signed agreement emailed to the partner." : "Email delivery attempted; check status shortly.",
    );
    await loadAgreement();
  }

  async function handleGenerateCorrectedPdf() {
    setIsGeneratingCorrectedPdf(true);
    setCountersignError(null);
    setCountersignMessage(null);
    const result = await generateCorrectedAgreementPdf(partnerId);
    setIsGeneratingCorrectedPdf(false);
    if (result.error) {
      setCountersignError(result.error);
      return;
    }
    setCountersignMessage("Corrected PDF generated. The prior executed PDF is retained for audit and marked superseded.");
    await loadAgreement();
  }

  async function handleSendCorrectedPdf() {
    setIsSendingCorrectedPdf(true);
    setCountersignError(null);
    setCountersignMessage(null);
    const result = await sendCorrectedAgreementPdf(partnerId);
    setIsSendingCorrectedPdf(false);
    if (result.error) {
      setCountersignError(result.error);
      return;
    }
    setCountersignMessage(
      result.data?.email_status === "sent" ? "Corrected agreement emailed to the partner." : "Email delivery attempted; check status shortly.",
    );
    await loadAgreement();
  }

  useEffect(() => {
    const signal = { cancelled: false };
    load(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [partnerId]);

  async function handleSendActivationInvite() {
    setIsSendingInvite(true);
    setInviteMessage(null);
    setInviteError(null);

    const result = await sendPartnerActivationInvite(partnerId);

    setIsSendingInvite(false);

    if (result.error) {
      setInviteError(describeInviteError(result.error));
      return;
    }

    setInviteMessage(result.data?.message ?? "Activation invite sent.");
    await load({ cancelled: false });
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <ReferralPartnerNav current="directory" />
        <BackActions />
        <p className="text-sm text-muted-foreground">Loading partner profile…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <ReferralPartnerNav current="directory" />
        <BackActions />
        <Card>
          <CardContent className="p-8 text-center text-sm text-rose-700">{error}</CardContent>
        </Card>
      </div>
    );
  }

  if (!partner) {
    return <PartnerNotFound />;
  }

  const agreementSigned = agreement?.status === "fully_executed";
  const partnerFullName = intake?.full_name ?? partner.name;
  const canEmailCourse = agreementSigned && Boolean(intake?.email);
  const courseWhatsappLink = agreementSigned ? buildCourseWhatsappLink(intake?.phone, partnerFullName) : null;

  async function handleSendCourseInvite() {
    const lastSent = partner?.course_invited_at
      ? ` It was already sent on ${formatLiveDate(partner.course_invited_at)}.`
      : "";
    if (!window.confirm(`Send the course invitation email to ${partnerFullName}?${lastSent}`)) return;
    setIsSendingCourseInvite(true);
    setInviteMessage(null);
    setInviteError(null);
    const result = await sendPartnerCourseInvite(partnerId);
    setIsSendingCourseInvite(false);
    if (result.error) {
      setInviteError(`The course invitation was not sent: ${result.error}`);
      return;
    }
    const sentAt = result.data?.sent_at;
    if (sentAt) setPartner((current) => (current ? { ...current, course_invited_at: sentAt } : current));
    setInviteMessage(
      sentAt
        ? `Course invitation emailed to ${partnerFullName}.`
        : `Course invitation emailed to ${partnerFullName}, but the date could not be saved.`,
    );
  }

  const canSendInvite =
    partner.lifecycle_stage != null && ACTIVATION_INVITE_ELIGIBLE_STAGES.has(partner.lifecycle_stage);
  const whatsappStage = getPartnerWhatsappStage({
    partnerStatus: partner.status,
    lifecycleStage: partner.lifecycle_stage,
    authLinkStatus: authLink?.status,
    agreementStatus: agreement?.status,
  });
  const whatsappLink = buildPartnerWhatsappLink(intake?.phone, intake?.full_name ?? partner.name, whatsappStage);

  return (
    <div className="space-y-5">
      <ReferralPartnerNav current="directory" />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <BackActions />
          <div className="mt-2 flex items-center gap-2">
            <p className="text-sm font-medium text-primary">Partner Profile</p>
            <Badge tone="success">Live</Badge>
          </div>
          <h2 className="mt-1 text-2xl font-semibold sm:text-3xl">{partner.name}</h2>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            {partner.type ?? "—"} partner in {partner.country ?? "—"}.
          </p>
        </div>

        {canSendInvite || whatsappLink || canEmailCourse ? (
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {whatsappLink ? (
                <Button asChild variant="secondary">
                  <a href={whatsappLink} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    {PARTNER_WHATSAPP_LABELS[whatsappStage]}
                  </a>
                </Button>
              ) : null}
              {courseWhatsappLink ? (
                <Button asChild variant="secondary">
                  <a href={courseWhatsappLink} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                    WhatsApp: course reminder
                  </a>
                </Button>
              ) : null}
              {canEmailCourse ? (
                <Button type="button" disabled={isSendingCourseInvite} onClick={() => void handleSendCourseInvite()}>
                  <GraduationCap className="h-4 w-4" aria-hidden="true" />
                  {isSendingCourseInvite ? "Sending…" : "Email: course invitation"}
                </Button>
              ) : null}
              {canSendInvite ? (
                <Button type="button" disabled={isSendingInvite} onClick={() => void handleSendActivationInvite()}>
                  {isSendingInvite
                    ? "Sending…"
                    : partner.lifecycle_stage === "profile_completed"
                      ? "Resend Final Registration Invitation"
                      : authLink
                        ? "Resend Activation Invite"
                        : "Send Activation Invite"}
                </Button>
              ) : null}
            </div>
            {canSendInvite && authLink ? (
              <p className="text-xs text-muted-foreground">
                Invite {authLink.status} {formatLiveDate(authLink.invited_at)}.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {inviteMessage ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {inviteMessage}
        </div>
      ) : null}
      {inviteError ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{inviteError}</div>
      ) : null}
      {countersignMessage ? (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {countersignMessage}
        </div>
      ) : null}
      {countersignError ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{countersignError}</div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Partner Overview</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <Field label="Partner Code" value={partner.partner_code} />
          <Field label="Name" value={partner.name} />
          <Field label="Country" value={partner.country ?? "—"} />
          <Field label="Type" value={partner.type ?? "—"} />
          <Field label="Status" value={formatLiveStatus(partner.status)} />
          <Field label="Source" value={formatLiveSource(partner.acquisition_source)} />
          <Field label="Lifecycle" value={formatLiveLifecycle(partner.lifecycle_stage)} />
          <Field label="Created" value={formatLiveDate(partner.created_at)} />
          {agreementSigned ? (
            <Field
              label="Course Invitation Sent"
              value={partner.course_invited_at ? formatLiveDate(partner.course_invited_at) : "Not sent yet"}
            />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Partner Agreement</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!agreement ? (
            <p className="text-sm text-muted-foreground">The partner has not started their Partner Agreement yet.</p>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Status" value={agreementStatusLabel(agreement.status)} />
                <Field label="Version" value={agreement.template_version} />
                <Field label="Commission" value={`${Number(agreement.commission_rate)}%`} />
                <Field
                  label="Partner Signature"
                  value={agreement.partner_signed_at ? `${agreement.signer_name ?? "—"} on ${formatLiveDate(agreement.partner_signed_at)}` : "Not yet signed"}
                />
                {agreement.status === "fully_executed" ? (
                  <Field
                    label="AfraMedico Countersignature"
                    value={`${agreement.company_signer_name ?? "—"} (${agreement.company_signer_title ?? "—"}) on ${agreement.company_signed_at ? formatLiveDate(agreement.company_signed_at) : "—"}`}
                  />
                ) : null}
                {agreement.status === "fully_executed" ? (
                  <Field label="Email Delivery" value={agreement.final_pdf_email_status.replaceAll("_", " ")} />
                ) : null}
              </div>

              {agreement.status === "pending_aframedico_signature" ? (
                <Button type="button" onClick={() => setShowCountersign((value) => !value)}>
                  {showCountersign ? "Hide Countersign Form" : "Review and Countersign Agreement"}
                </Button>
              ) : null}

              {showCountersign && agreement.status === "pending_aframedico_signature" ? (
                <div className="space-y-4 rounded-md border bg-white p-4">
                  <div className="max-h-[28rem] overflow-y-auto whitespace-pre-wrap rounded-md border p-4 text-sm leading-6">
                    {agreement.agreement_text}
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase text-muted-foreground">Countersigning as</p>
                    <p className="text-sm font-semibold text-emerald-950">{adminFullName ?? "—"}</p>
                  </div>
                  <Input
                    aria-label="Your title"
                    placeholder="Your title (e.g. Managing Director)"
                    value={signerTitle}
                    onChange={(event) => setSignerTitle(event.target.value)}
                    required
                  />
                  <div className="space-y-3 rounded-md border p-3">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant={signatureMode === "saved_image" ? "primary" : "secondary"}
                        onClick={() => setSignatureMode("saved_image")}
                      >
                        Use saved signature &amp; stamp
                      </Button>
                      <Button
                        type="button"
                        variant={signatureMode === "drawn" ? "primary" : "secondary"}
                        onClick={() => setSignatureMode("drawn")}
                      >
                        Draw signature
                      </Button>
                    </div>

                    {signatureMode === "saved_image" ? (
                      <div className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-2">
                            <p className="text-xs font-medium uppercase text-muted-foreground">Signature</p>
                            <div className="flex h-24 items-center justify-center rounded-md border bg-white">
                              {signatureAssets?.signature_url ? (
                                <img src={signatureAssets.signature_url} alt="Saved signature" className="max-h-20 max-w-full object-contain" />
                              ) : (
                                <span className="text-xs text-muted-foreground">No saved signature</span>
                              )}
                            </div>
                            <label className="block text-xs font-medium text-emerald-900">
                              {signatureAssets?.has_signature ? "Replace signature image" : "Upload signature image"}
                              <input
                                type="file"
                                accept="image/png,image/jpeg"
                                className="mt-1 block w-full text-xs"
                                disabled={isSavingAssets}
                                onChange={(event) => {
                                  void handleAssetUpload("signature", event.target.files?.[0]);
                                  event.target.value = "";
                                }}
                              />
                            </label>
                          </div>
                          <div className="space-y-2">
                            <p className="text-xs font-medium uppercase text-muted-foreground">Company stamp</p>
                            <div className="flex h-24 items-center justify-center rounded-md border bg-white">
                              {signatureAssets?.stamp_url ? (
                                <img src={signatureAssets.stamp_url} alt="Saved company stamp" className="max-h-20 max-w-full object-contain" />
                              ) : (
                                <span className="text-xs text-muted-foreground">No saved stamp</span>
                              )}
                            </div>
                            <label className="block text-xs font-medium text-emerald-900">
                              {signatureAssets?.has_stamp ? "Replace stamp image" : "Upload stamp image"}
                              <input
                                type="file"
                                accept="image/png,image/jpeg"
                                className="mt-1 block w-full text-xs"
                                disabled={isSavingAssets}
                                onChange={(event) => {
                                  void handleAssetUpload("stamp", event.target.files?.[0]);
                                  event.target.value = "";
                                }}
                              />
                            </label>
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Saved once and reused. The signature and stamp are placed in the AfraMedico signature box of the executed PDF.
                        </p>
                        {isSavingAssets ? <p className="text-xs text-muted-foreground">Saving…</p> : null}
                        {assetsMessage ? <p className="text-xs text-emerald-700">{assetsMessage}</p> : null}
                        {assetsError ? <p className="text-xs text-red-700">{assetsError}</p> : null}
                      </div>
                    ) : (
                      <SignaturePad ref={padRef} label="Your signature" onChange={setPadEmpty} />
                    )}
                  </div>
                  <Button
                    type="button"
                    disabled={isCountersigning || !countersignReady}
                    onClick={() => void handleCountersign()}
                  >
                    {isCountersigning ? "Countersigning…" : "Countersign Agreement"}
                  </Button>
                </div>
              ) : null}

              {agreement.has_final_pdf ? (
                <div className="flex flex-wrap gap-3">
                  <Button type="button" variant="secondary" disabled={isDownloading} onClick={() => void handleDownload()}>
                    {isDownloading ? "Preparing…" : "View / Download Signed Agreement"}
                  </Button>
                  <Button type="button" variant="secondary" disabled={isResendingEmail} onClick={() => void handleResendEmail()}>
                    {isResendingEmail ? "Sending…" : agreement.final_pdf_email_status === "sent" ? "Resend Email" : "Send Email"}
                  </Button>
                </div>
              ) : null}

              {agreement.status === "fully_executed" ? (
                <div className="space-y-2 rounded-md border border-dashed p-4">
                  <p className="text-xs font-medium uppercase text-muted-foreground">PDF Correction (admin only)</p>
                  <p className="text-xs text-muted-foreground">
                    Re-renders the executed PDF from the same immutable agreement and signature data using the current
                    layout/typography fixes. The original PDF, hashes, and signatures are retained for audit and marked
                    superseded. No email is sent automatically.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Button type="button" variant="secondary" disabled={isGeneratingCorrectedPdf} onClick={() => void handleGenerateCorrectedPdf()}>
                      {isGeneratingCorrectedPdf ? "Generating…" : "Generate Corrected PDF"}
                    </Button>
                    <Button type="button" variant="secondary" disabled={isSendingCorrectedPdf} onClick={() => void handleSendCorrectedPdf()}>
                      {isSendingCorrectedPdf ? "Sending…" : "Send Corrected Executed PDF"}
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Transferred Application Details</CardTitle>
        </CardHeader>
        <CardContent>
          {intake ? (
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Applicant Name" value={intake.full_name} />
              <Field label="Email" value={intake.email} />
              <Field label="Phone" value={intake.phone ?? "—"} />
              <Field label="Country" value={intake.country ?? "—"} />
              <Field label="City" value={intake.city ?? "—"} />
              <Field label="Organization" value={intake.organization_name ?? "—"} />
              <Field label="Professional Title" value={intake.professional_title ?? "—"} />
              <Field label="Applicant Category" value={intake.applicant_category ?? "—"} />
              <Field label="Years of Experience" value={intake.years_experience ?? "—"} />
              <Field label="Languages" value={intake.languages?.join(", ") || "—"} />
              <Field label="Target Countries" value={intake.target_countries?.join(", ") || "—"} />
              <Field label="LinkedIn" value={intake.linkedin ?? "—"} />
              <Field label="Application Date" value={intake.application_date ? formatLiveDate(intake.application_date) : "—"} />
              <Field label="Network Description" value={intake.network_description ?? "—"} wide />
              <Field label="Relevant Experience" value={intake.relevant_experience ?? "—"} wide />
              <Field label="Motivation" value={intake.motivation ?? "—"} wide />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No transferred application record for this partner.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PrototypePartnerProfile({ partner }: { partner: ReferralPartner }) {
  const navigate = useNavigate();

  return (
    <div className="space-y-5">
      <ReferralPartnerNav current="directory" />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <BackActions />
          <div className="mt-2 flex items-center gap-2">
            <p className="text-sm font-medium text-primary">Partner Profile</p>
            <Badge tone="muted">Prototype</Badge>
          </div>
          <h2 className="mt-1 text-2xl font-semibold sm:text-3xl">{partner.organizationName}</h2>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            {partner.partnerType} partner in {partner.city}, {partner.country}.
          </p>
        </div>
        <Button variant="secondary" type="button" onClick={() => navigate("/referrals/pipeline")}>
          View Pipeline
        </Button>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Partner Overview</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-3">
              <Field label="Country" value={partner.country} />
              <Field label="City" value={partner.city} />
              <Field label="Partner Type" value={partner.partnerType} />
              <Field label="Referral Status" value={<ReferralStatusBadge status={partner.referralStatus} />} />
              <Field label="Agreement Status" value={<AgreementStatusBadge status={partner.agreementStatus} />} />
              <Field label="Commission Model" value={partner.commissionModel} />
              <Field label="Specialties" value={partner.specialties.join(", ")} wide />
              <Field label="Treatments Referred" value={partner.treatmentsReferred.join(", ")} wide />
              <Field label="Notes" value={partner.notes} wide />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Referral Performance</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-4">
              <Performance label="Patients Referred" value={partner.patientsReferred} />
              <Performance label="New Referrals" value={partner.newReferrals} />
              <Performance label="Estimated Revenue" value={formatCurrency(partner.estimatedRevenue)} />
              <Performance label="Next Follow-up" value={partner.nextFollowUp} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Activity Timeline</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {partner.activity.map((item) => (
                <div key={`${item.date}-${item.title}`} className="relative pl-6">
                  <span className="absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full bg-emerald-600 ring-4 ring-emerald-100" />
                  <div className="rounded-md border bg-white p-3">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                      <p className="font-medium">{item.title}</p>
                      <p className="text-xs text-muted-foreground">{item.date}</p>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{item.detail}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Contact Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <ContactLine icon={<UserRound className="h-4 w-4" />} label="Contact Person" value={partner.contactPerson} />
              <ContactLine icon={<Phone className="h-4 w-4" />} label="Phone" value={partner.phone} />
              <ContactLine icon={<Mail className="h-4 w-4" />} label="Email" value={partner.email} />
              <ContactLine icon={<MessageCircle className="h-4 w-4" />} label="WhatsApp" value={partner.whatsapp} />
              <ContactLine icon={<ExternalLink className="h-4 w-4" />} label="Website" value={partner.website} />
            </CardContent>
          </Card>

          <Card className="border-yellow-200 bg-yellow-50/60">
            <CardHeader>
              <CardTitle>Commercial Signal</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Estimated Revenue</p>
                  <p className="mt-2 text-4xl font-semibold text-emerald-950">
                    {formatCurrency(partner.estimatedRevenue)}
                  </p>
                </div>
                <Badge tone="gold">{partner.commissionModel}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">Last contact: {partner.lastContact}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "md:col-span-3" : undefined}>
      <p className="text-xs font-medium uppercase text-muted-foreground">{label}</p>
      <div className="mt-1 text-sm">{value}</div>
    </div>
  );
}

function Performance({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-md border bg-white p-3">
      <p className="text-xs font-medium uppercase text-muted-foreground">{label}</p>
      <p className="mt-2 text-lg font-semibold text-emerald-950">{value}</p>
    </div>
  );
}

function ContactLine({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <p className="flex items-center gap-2 text-xs font-medium uppercase text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-2 break-words text-sm text-emerald-900">{value}</p>
    </div>
  );
}
