/**
 * Bank / card statement parsing. Handles the common export shapes:
 *  - single signed "Amount" column (negative = expense), optional "Type" (debit/credit, Dr/Cr)
 *  - separate "Debit"/"Withdrawal" and "Credit"/"Deposit" columns (most Indian banks)
 *  - dates like 2026-03-14, 14/03/2026, 14-03-26, 14 Mar 2026, 03/14/2026 (with dayFirst=false)
 *  - amounts like "1,23,456.78", "₹ 450", "(250.00)", "450 Cr"
 */
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';

export interface Mapping {
  date: string;
  description: string;
  amount?: string; // signed single column
  debit?: string;
  credit?: string;
  type?: string; // "debit"/"credit" indicator column
  currency?: string;
  category?: string;
  dayFirst?: boolean;
}

export interface ParsedRow {
  row: number;
  date: string; // ISO yyyy-mm-dd
  description: string;
  type: 'EXPENSE' | 'INCOME';
  amount: number;
  currency?: string;
  category?: string;
  hash: string;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

export function parseDate(raw: string, dayFirst = true): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (r) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    const a = +r[1], b = +r[2];
    y = +r[3] < 100 ? 2000 + +r[3] : +r[3];
    // unambiguous when one part > 12
    [d, m] = a > 12 ? [a, b] : b > 12 ? [b, a] : dayFirst ? [a, b] : [b, a];
  } else if ((r = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,4})[a-z]*[\s,-]+(\d{2,4})/))) {
    d = +r[1];
    m = MONTHS[r[2].toLowerCase()];
    y = +r[3] < 100 ? 2000 + +r[3] : +r[3];
  } else if ((r = s.match(/^([A-Za-z]{3,4})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/))) {
    m = MONTHS[r[1].toLowerCase()];
    d = +r[2];
    y = +r[3];
  } else return null;
  if (!m || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // e.g. 31 Feb
  return dt.toISOString().slice(0, 10);
}

/** Returns a signed number, or null for blanks. Brackets / trailing "Dr" mean negative, "Cr" positive. */
export function parseAmount(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  let s = String(raw).trim();
  if (!s || s === '-') return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  if (/\bdr\.?$/i.test(s)) { sign = -1; s = s.replace(/\bdr\.?$/i, ''); }
  s = s.replace(/\bcr\.?$/i, '');
  s = s.replace(/[^\d.\-]/g, '');
  if (s.startsWith('-')) { sign *= -1; s = s.slice(1); }
  const n = parseFloat(s);
  return Number.isFinite(n) ? sign * n : null;
}

export function readCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const rows = parse(text.replace(/^﻿/, ''), { columns: true, skip_empty_lines: true, trim: true, relax_column_count: true }) as Record<string, string>[];
  return { headers: rows.length ? Object.keys(rows[0]) : [], rows };
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, '');

/** Guess the column mapping from header names. */
export function guessMapping(headers: string[]): Mapping {
  const find = (...cands: string[]) => headers.find((h) => cands.some((c) => norm(h) === c)) ?? headers.find((h) => cands.some((c) => norm(h).includes(c)));
  const debit = find('debit', 'withdrawal', 'withdrawalamt', 'debitamount', 'dr');
  const credit = find('credit', 'deposit', 'depositamt', 'creditamount', 'cr');
  return {
    date: find('date', 'txndate', 'transactiondate', 'valuedate', 'postingdate') ?? headers[0],
    description: find('description', 'narration', 'particulars', 'details', 'memo', 'remarks', 'merchant', 'payee') ?? headers[1],
    amount: debit && credit ? undefined : find('amount', 'amt', 'value'),
    debit: debit && credit ? debit : undefined,
    credit: debit && credit ? credit : undefined,
    type: find('type', 'drcr', 'crdr', 'transactiontype'),
    currency: find('currency', 'ccy'),
    category: find('category'),
    dayFirst: true,
  };
}

export function rowHash(date: string, description: string, amount: number, type: string, n: number) {
  return createHash('sha1').update(`${date}|${description.trim().toLowerCase()}|${amount.toFixed(2)}|${type}|${n}`).digest('hex').slice(0, 24);
}

export function applyMapping(rows: Record<string, string>[], m: Mapping): { ok: ParsedRow[]; errors: { row: number; error: string }[] } {
  const ok: ParsedRow[] = [];
  const errors: { row: number; error: string }[] = [];
  const seen = new Map<string, number>(); // identical rows on the same day are legit (two coffees) → index them
  rows.forEach((r, i) => {
    const rowNo = i + 2; // header is row 1
    const date = parseDate(r[m.date], m.dayFirst ?? true);
    if (!date) return errors.push({ row: rowNo, error: `bad date "${r[m.date] ?? ''}"` });
    let signed: number | null = null;
    if (m.debit || m.credit) {
      const dr = parseAmount(m.debit ? r[m.debit] : undefined);
      const cr = parseAmount(m.credit ? r[m.credit] : undefined);
      if (dr) signed = -Math.abs(dr);
      else if (cr) signed = Math.abs(cr);
    } else if (m.amount) {
      signed = parseAmount(r[m.amount]);
      const t = m.type ? (r[m.type] || '').toLowerCase() : '';
      if (signed !== null && t) signed = /^(cr|credit|deposit|income|in)/.test(t) ? Math.abs(signed) : /^(dr|debit|withdrawal|expense|out)/.test(t) ? -Math.abs(signed) : signed;
    }
    if (signed === null || signed === 0) return errors.push({ row: rowNo, error: 'missing amount' });
    const description = (r[m.description] || '').trim() || '(no description)';
    const type = signed < 0 ? 'EXPENSE' : 'INCOME';
    const amount = Math.round(Math.abs(signed) * 100) / 100;
    const key = `${date}|${description}|${amount}|${type}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    ok.push({
      row: rowNo,
      date,
      description,
      type,
      amount,
      currency: m.currency ? (r[m.currency] || '').toUpperCase().trim() || undefined : undefined,
      category: m.category ? r[m.category]?.trim() || undefined : undefined,
      hash: rowHash(date, description, amount, type, n),
    });
  });
  return { ok, errors };
}
