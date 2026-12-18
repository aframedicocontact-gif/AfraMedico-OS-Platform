import { AlertTriangle } from "lucide-react";
import type { SampleDataLevel } from "../../app/sampleData";

export function SampleDataBanner({ level }: { level: SampleDataLevel }) {
  if (!level) return null;

  const full = level === "full";
  return (
    <div
      role="status"
      data-sample-data={level}
      className="mb-4 flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      <p>
        <span className="font-semibold">{full ? "Sample data." : "Partly sample data."}</span>{" "}
        {full
          ? "Everything on this page is demonstration data, not real patients, partners, or money. Changes here are not saved to the database."
          : "Some figures on this page are demonstration data. Only records loaded from the database are real."}
      </p>
    </div>
  );
}
