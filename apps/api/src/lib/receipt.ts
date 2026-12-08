/**
 * Receipt parsing. The OCR engine itself is a stub (swap in Tesseract / Google Vision / Textract):
 * `stubOcr` returns believable lines; `parseReceipt` turns ANY OCR text into a draft transaction
 * (merchant, date, total, currency), so plugging in a real engine needs no other changes.
 */
import { parseAmount, parseDate } from './csv';

const SAMPLE_RECEIPTS = [
  ['THIRD WAVE COFFEE', 'Koramangala, Bengaluru', 'Date: 02/12/2026  10:42', 'Cafe Latte           180.00', 'Blueberry Muffin     150.00', 'Subtotal             330.00', 'GST 5%                16.50', 'TOTAL INR            346.50', 'Paid via UPI'],
  ['DMART AVENUE', 'Store #214 Pune', '29-11-2026', 'Toor Dal 1kg         165.00', 'Basmati Rice 5kg     649.00', 'Amul Butter 500g     285.00', 'Grand Total         1099.00', 'Card **** 4417'],
  ['UBER', 'Trip receipt', 'Nov 30, 2026', 'Trip fare            312.40', 'Booking fee           18.00', 'Total                ₹330.40'],
];

export function stubOcr(seed: string): string[] {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SAMPLE_RECEIPTS[h % SAMPLE_RECEIPTS.length];
}

export interface ReceiptDraft {
  merchant: string | null;
  date: string | null;
  total: number | null;
  currency: string | null;
  items: { label: string; amount: number }[];
}

export function parseReceipt(lines: string[]): ReceiptDraft {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  const merchant = clean.find((l) => /[A-Za-z]{3,}/.test(l) && !/date|receipt|invoice|tax|gst/i.test(l)) ?? null;

  let date: string | null = null;
  for (const l of clean) {
    const m = l.match(/(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/);
    if (m && (date = parseDate(m[1]))) break;
  }

  const money = (l: string) => {
    const m = l.match(/(-?[₹$€£]?\s?\d[\d,]*\.\d{2})\s*$/) ?? l.match(/(-?[₹$€£]?\s?\d[\d,]*)\s*$/);
    return m ? parseAmount(m[1]) : null;
  };
  const totalLine = [...clean].reverse().find((l) => /(grand\s*total|total|amount\s*due|net\s*payable)/i.test(l) && !/sub\s*total/i.test(l));
  const total = totalLine ? money(totalLine) : null;

  const text = clean.join(' ');
  const currency = /₹|\bINR\b|\bRs\.?/i.test(text) ? 'INR' : /\$|\bUSD\b/.test(text) ? 'USD' : /€|\bEUR\b/.test(text) ? 'EUR' : /£|\bGBP\b/.test(text) ? 'GBP' : null;

  const items = clean
    .filter((l) => l !== totalLine && !/total|gst|tax|vat|cgst|sgst|paid|card|change|date/i.test(l))
    .map((l) => ({ label: l.replace(/[₹$€£]?\s?\d[\d,]*(\.\d{2})?\s*$/, '').trim(), amount: money(l) }))
    .filter((i): i is { label: string; amount: number } => i.amount !== null && i.amount > 0 && i.label.length > 1);

  return { merchant, date, total: total ?? (items.length ? Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100 : null), currency, items };
}
