import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../db';
import { HttpError, h } from '../lib/http';
import { CURRENCIES } from '../lib/fx';
import { applyMapping, guessMapping, Mapping, readCsv } from '../lib/csv';
import { parseReceipt, stubOcr } from '../lib/receipt';
import { categorize, categoryIdByName, checkBudgets, getRates, notify } from '../services';
import { convert } from '../lib/fx';

const r = Router();
// in-memory uploads: nothing is written to disk
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const imgUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/|application\/pdf/.test(file.mimetype)),
});

const MappingSchema = z.object({
  date: z.string(),
  description: z.string(),
  amount: z.string().optional(),
  debit: z.string().optional(),
  credit: z.string().optional(),
  type: z.string().optional(),
  currency: z.string().optional(),
  category: z.string().optional(),
  dayFirst: z.boolean().optional(),
});

function fileText(file?: Express.Multer.File) {
  if (!file) throw new HttpError(400, 'Choose a CSV file');
  return file.buffer.toString('utf8');
}

/** Step 1: headers, a guessed column mapping and a preview of the first rows. */
r.post('/csv/preview', csvUpload.single('file'), h(async (req) => {
  const { headers, rows } = readCsv(fileText(req.file));
  if (!rows.length) throw new HttpError(400, 'The file has no data rows');
  const mapping = guessMapping(headers);
  const { ok, errors } = applyMapping(rows.slice(0, 50), mapping);
  return { headers, mapping, totalRows: rows.length, sample: rows.slice(0, 5), preview: ok.slice(0, 8), previewErrors: errors.slice(0, 5) };
}));

/** Step 2: import with the (possibly edited) mapping. Re-importing the same statement is safe: duplicates are skipped. */
r.post('/csv', csvUpload.single('file'), h(async (req) => {
  const userId = req.user.id;
  const mapping = MappingSchema.parse(JSON.parse(req.body.mapping ?? '{}')) as Mapping;
  const defaultCurrency = z.enum(CURRENCIES).default('INR').parse(req.body.currency || undefined);
  const { rows } = readCsv(fileText(req.file));
  const { ok, errors } = applyMapping(rows, mapping);
  const [user, rates] = await Promise.all([prisma.user.findUniqueOrThrow({ where: { id: userId } }), getRates()]);

  const data = [];
  let autoCategorised = 0;
  for (const row of ok) {
    const currency = row.currency && rates[row.currency] ? row.currency : defaultCurrency;
    const fx = convert(row.amount, currency, user.currency, rates);
    let categoryId = row.category ? await categoryIdByName(userId, row.category, row.type) : null;
    let auto = false;
    if (!categoryId) {
      const s = await categorize(userId, row.description, row.type);
      if (s) { categoryId = s.categoryId; auto = true; autoCategorised++; }
    }
    data.push({
      userId, type: row.type, amount: row.amount, currency, fxRate: fx.rate, amountBase: fx.amount,
      description: row.description, categoryId, autoCategory: auto, date: new Date(`${row.date}T00:00:00Z`),
      source: 'csv' as const, importHash: row.hash,
    });
  }
  const { count } = await prisma.transaction.createMany({ data, skipDuplicates: true });
  const result = { imported: count, duplicates: ok.length - count, failed: errors.length, autoCategorised, errors: errors.slice(0, 20) };
  if (count) {
    await notify(userId, { kind: 'import', title: `Imported ${count} transactions`, body: `${result.duplicates} duplicates skipped, ${autoCategorised} auto-categorised, ${errors.length} rows could not be read.` });
    checkBudgets(userId).catch(() => undefined);
  }
  return result;
}));

async function receiptResponse(userId: string, lines: string[]) {
  const draft = parseReceipt(lines);
  const suggestion = await categorize(userId, `${draft.merchant ?? ''} ${draft.items.map((i) => i.label).join(' ')}`, 'EXPENSE');
  return { lines, draft, suggestion };
}

/** Receipt OCR (stub engine): upload an image → extracted lines + a draft transaction to confirm. */
r.post('/receipt', imgUpload.single('image'), h(async (req) => {
  if (!req.file) throw new HttpError(400, 'Upload a receipt image (JPG/PNG/PDF)');
  const lines = stubOcr(`${req.file.originalname}:${req.file.size}`);
  return { engine: 'stub', ...(await receiptResponse(req.user.id, lines)) };
}));

/** Same parser for text from any real OCR engine (or typed by hand). */
r.post('/receipt/text', h(async (req) => {
  const { text } = z.object({ text: z.string().min(3).max(20_000) }).parse(req.body);
  return { engine: 'text', ...(await receiptResponse(req.user.id, text.split(/\r?\n/))) };
}));

export default r;
