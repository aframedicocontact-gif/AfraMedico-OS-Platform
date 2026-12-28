import { PDFDocument, PDFFont, StandardFonts, rgb } from "https://esm.sh/pdf-lib@1.17.1";
import type { StatementInput } from "./partnerEarnings.ts";

const WIDTH = 612;
const HEIGHT = 792;
const MARGIN = 54;
const RIGHT = WIDTH - MARGIN;
const INK = rgb(0.1, 0.12, 0.18);
const MUTED = rgb(0.4, 0.43, 0.5);
const LINE = rgb(0.82, 0.84, 0.88);

/** The built-in PDF fonts cover Latin letters only. */
function plain(text: string) {
  return text.replace(/ı/g, "i").replace(/ł/g, "l").replace(/Ł/g, "L").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7e\xa1-\xff]/g, (char) => {
      const base = char.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
      return /^[\x20-\x7e]+$/.test(base) ? base : "?";
    }).trim();
}

function wrap(font: PDFFont, text: string, size: number, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (let word of plain(text).split(" ")) {
    while (font.widthOfTextAtSize(word, size) > maxWidth) {
      let end = word.length - 1;
      while (end > 1 && font.widthOfTextAtSize(word.slice(0, end), size) > maxWidth) end--;
      if (line) { lines.push(line); line = ""; }
      lines.push(word.slice(0, end));
      word = word.slice(end);
    }
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export async function renderCommissionStatement(input: StatementInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Commission Statement ${input.statementNumber}`);
  doc.setAuthor("AfraMedico");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([WIDTH, HEIGHT]);
  let y = HEIGHT - MARGIN;

  const room = (height: number) => {
    if (y - height > MARGIN) return;
    page = doc.addPage([WIDTH, HEIGHT]);
    y = HEIGHT - MARGIN;
  };
  const text = (value: string, x: number, size: number, useFont = font, color = INK, width = RIGHT - x) => {
    for (const line of wrap(useFont, value, size, width)) {
      room(size * 1.4);
      page.drawText(line, { x, y, size, font: useFont, color });
      y -= size * 1.4;
    }
  };
  const rule = () => {
    page.drawLine({ start: { x: MARGIN, y }, end: { x: RIGHT, y }, thickness: 0.8, color: LINE });
    y -= 18;
  };
  const fact = (label: string, value: string) => {
    room(16);
    page.drawText(label, { x: MARGIN, y, size: 10, font, color: MUTED });
    text(value, MARGIN + 150, 10, bold);
    y -= 3;
  };
  const money = (value: number) => {
    const amount = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${value < 0 ? "-" : ""}${input.currency} ${amount}`;
  };
  const amountRow = (label: string, value: string, strong = false) => {
    const size = strong ? 12 : 10;
    const useFont = strong ? bold : font;
    room(size * 2);
    page.drawText(value, { x: RIGHT - useFont.widthOfTextAtSize(value, size), y, size, font: useFont, color: INK });
    text(label, MARGIN, size, useFont, INK, 340);
    y -= 5;
  };

  text("AfraMedico", MARGIN, 20, bold);
  text("Afra Virtual Medical Tourism Inc., operating as AfraMedico", MARGIN, 9, font, MUTED);
  text("3760 14th Avenue, Unit 600, Markham, ON L3R 3T7, Canada", MARGIN, 9, font, MUTED);
  y -= 16;
  text("Commission Statement", MARGIN, 16, bold);
  y -= 2;
  rule();

  fact("Statement number", input.statementNumber);
  fact("Issue date", input.issuedOn || "-");
  fact("Status", input.status);
  fact("Partner", `${input.partnerName} (${input.partnerCode})`);
  if (input.partnerAddress) fact("Partner address", input.partnerAddress);
  fact("Patient code", input.patientCode);
  if (input.treatment) fact("Treatment", input.treatment);
  if (input.receivedOn) fact("Payment received on", input.receivedOn);
  if (input.correctsStatement) fact("Corrects statement", input.correctsStatement);
  if (input.correctionReason) fact("Reason for correction", input.correctionReason);
  y -= 8;
  rule();

  amountRow("Amount received by AfraMedico", money(input.gross));
  for (const item of input.deductions) amountRow(`Less: ${item.label}`, money(-item.amount));
  y -= 2;
  rule();
  amountRow("Net Referral Revenue", money(input.net), true);
  amountRow("Partner commission rate", `${input.rate}%`);
  y -= 2;
  rule();
  amountRow(input.commission < 0 ? "Amount to deduct from your next payment" : "Your commission", money(input.commission), true);
  y -= 12;

  const notes = input.commission < 0
    ? ["No invoice is needed for this correction."]
    : [
      "If you agree with this calculation, send AfraMedico an invoice for the same amount through the partner portal. Payment is due within 15 business days after AfraMedico receives and verifies the invoice.",
      "If you think the calculation is wrong, open a dispute in the partner portal before you send the invoice.",
      "The commission shown does not include GST, HST, VAT or any withholding tax that may apply.",
    ];
  for (const note of [...notes, "This statement is a calculation of your commission. It is not an invoice."]) {
    text(note, MARGIN, 9, font, MUTED);
    y -= 5;
  }
  return await doc.save();
}
