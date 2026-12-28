import { describe, expect, it } from "vitest";
import { getLiveStageBadge } from "./livePartnerFormat";

describe("getLiveStageBadge", () => {
  it("shows whose signature is missing", () => {
    expect(getLiveStageBadge("agreement_pending", "pending_aframedico_signature").label).toBe("Waiting for your signature");
    expect(getLiveStageBadge("agreement_pending", "pending_partner_signature").label).toBe("Waiting for partner");
  });

  it("keeps the stage label when the agreement status is unknown", () => {
    expect(getLiveStageBadge("agreement_pending", undefined).label).toBe("Agreement Pending");
  });

  it("ignores the agreement in other stages", () => {
    expect(getLiveStageBadge("active_partner", "pending_aframedico_signature").label).toBe("Active Partner");
  });
});
