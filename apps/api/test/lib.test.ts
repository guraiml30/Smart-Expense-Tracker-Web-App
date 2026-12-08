import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { convert, fxRate } from '../src/lib/fx';
import { NaiveBayes, keywordCategory, learnKeyword, suggestCategory } from '../src/lib/categorize';
import { dueOccurrences, isValidPattern, nextOccurrence } from '../src/lib/recurring';
import { budgetStatus, periodWindow } from '../src/lib/periods';
import { applyMapping, guessMapping, parseAmount, parseDate, readCsv } from '../src/lib/csv';
import { parseReceipt, stubOcr } from '../src/lib/receipt';

const D = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('fx', () => {
  it('converts via USD cross rates', () => {
    const rates = { USD: 1, INR: 84, EUR: 0.9 };
    assert.equal(convert(10, 'USD', 'INR', rates).amount, 840);
    assert.equal(convert(84, 'INR', 'USD', rates).amount, 1);
    assert.equal(fxRate('INR', 'INR', rates), 1);
    assert.throws(() => fxRate('XYZ', 'INR', rates));
  });
});

describe('categorize', () => {
  it('matches keyword rules by type', () => {
    assert.equal(keywordCategory('UPI/ZOMATO/Order 123'), 'Food');
    assert.equal(keywordCategory('Uber trip Bengaluru'), 'Transport');
    assert.equal(keywordCategory('ACME CORP SALARY NOV', 'INCOME'), 'Salary');
    assert.equal(keywordCategory('ACME CORP SALARY NOV', 'EXPENSE'), null);
  });
  it('user rules beat keyword rules; ML handles unknown merchants', () => {
    assert.deepEqual(suggestCategory('Swiggy dineout', 'EXPENSE', [{ keyword: 'dineout', category: 'Entertainment' }])?.category, 'Entertainment');
    const nb = new NaiveBayes().train([
      { text: 'Sharma Kirana Store', label: 'Groceries' },
      { text: 'Gupta Kirana General Store', label: 'Groceries' },
      { text: 'Kirana daily needs', label: 'Groceries' },
      { text: 'Hair salon cut', label: 'Personal Care' },
      { text: 'Looks salon', label: 'Personal Care' },
    ]);
    const s = suggestCategory('New Kirana Mart', 'EXPENSE', [], nb);
    assert.equal(s?.category, 'Groceries');
    assert.equal(s?.via, 'ml');
  });
  it('learns a distinctive keyword', () => {
    assert.equal(learnKeyword('POS 4417 SWIGGYINSTAMART BLR'), 'swiggyinstamart');
  });
});

describe('recurring patterns', () => {
  it('validates', () => {
    for (const p of ['daily', 'weekly:MON', 'monthly:1', 'monthly:31', 'monthly:last', 'yearly:03-15']) assert.ok(isValidPattern(p), p);
    for (const p of ['monthly:0', 'weekly:XYZ', '0 9 1 * *', 'yearly:13-01']) assert.ok(!isValidPattern(p), p);
  });
  it('computes next occurrences incl. month-end clamping', () => {
    assert.equal(iso(nextOccurrence('monthly:31', D('2026-01-31'))), '2026-02-28');
    assert.equal(iso(nextOccurrence('monthly:last', D('2028-02-01'))), '2028-02-29');
    assert.equal(iso(nextOccurrence('monthly:1', D('2026-03-15'))), '2026-04-01');
    assert.equal(iso(nextOccurrence('weekly:MON', D('2026-12-03'))), '2026-12-07'); // Thu → Mon
    assert.equal(iso(nextOccurrence('yearly:03-15', D('2026-03-15'))), '2027-03-15');
    assert.equal(iso(nextOccurrence('monthly:5', D('2026-03-05'), true)), '2026-03-05');
  });
  it('catches up on missed runs', () => {
    const due = dueOccurrences('monthly:1', D('2026-09-01'), D('2026-12-03'));
    assert.deepEqual(due.map(iso), ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01']);
  });
});

describe('budgets', () => {
  it('builds period windows', () => {
    assert.deepEqual(Object.values(periodWindow('monthly', D('2026-12-03'))).map(iso), ['2026-12-01', '2027-01-01']);
    assert.deepEqual(Object.values(periodWindow('weekly', D('2026-12-03'))).map(iso), ['2026-11-30', '2026-12-07']);
  });
  it('computes burn, projection and state', () => {
    const w = { start: D('2026-12-01'), end: D('2026-12-31') }; // 30 days
    const s = budgetStatus(5000, 10000, w, D('2026-12-11'), 80); // day 10
    assert.equal(s.pct, 50);
    assert.equal(s.projected, 15000);
    assert.equal(s.state, 'ok');
    assert.equal(s.dailyAllowance, 250);
    assert.equal(budgetStatus(8500, 10000, w, D('2026-12-11')).state, 'warning');
    assert.equal(budgetStatus(10001, 10000, w, D('2026-12-11')).state, 'exceeded');
  });
});

describe('csv import', () => {
  it('parses dates and amounts in common bank formats', () => {
    assert.equal(parseDate('14/03/2026'), '2026-03-14');
    assert.equal(parseDate('03/14/2026', false), '2026-03-14');
    assert.equal(parseDate('14-Mar-26'), '2026-03-14');
    assert.equal(parseDate('Mar 14, 2026'), '2026-03-14');
    assert.equal(parseDate('31/02/2026'), null);
    assert.equal(parseAmount('1,23,456.78'), 123456.78);
    assert.equal(parseAmount('₹ 450'), 450);
    assert.equal(parseAmount('(250.00)'), -250);
    assert.equal(parseAmount('120.50 Dr'), -120.5);
    assert.equal(parseAmount(''), null);
  });
  it('maps debit/credit columns and dedupes identical rows by index', () => {
    const text = 'Txn Date,Narration,Withdrawal Amt,Deposit Amt\n01/11/2026,UPI-SWIGGY,450.00,\n01/11/2026,UPI-SWIGGY,450.00,\n02/11/2026,SALARY ACME,,85000.00\nbad,row,1,\n';
    const { headers, rows } = readCsv(text);
    const m = guessMapping(headers);
    assert.equal(m.debit, 'Withdrawal Amt');
    assert.equal(m.credit, 'Deposit Amt');
    const { ok, errors } = applyMapping(rows, m);
    assert.equal(ok.length, 3);
    assert.equal(errors.length, 1);
    assert.equal(ok[2].type, 'INCOME');
    assert.notEqual(ok[0].hash, ok[1].hash); // two identical coffees are both kept
  });
  it('handles a signed amount column', () => {
    const { headers, rows } = readCsv('date,description,amount\n2026-11-03,Uber,-312.4\n2026-11-04,Refund,99\n');
    const { ok } = applyMapping(rows, guessMapping(headers));
    assert.deepEqual(ok.map((r) => [r.type, r.amount]), [['EXPENSE', 312.4], ['INCOME', 99]]);
  });
});

describe('receipt parsing', () => {
  it('extracts merchant, date, total and currency', () => {
    const r = parseReceipt(['THIRD WAVE COFFEE', 'Date: 02/12/2026 10:42', 'Cafe Latte 180.00', 'Subtotal 330.00', 'GST 5% 16.50', 'TOTAL INR 346.50']);
    assert.equal(r.merchant, 'THIRD WAVE COFFEE');
    assert.equal(r.date, '2026-12-02');
    assert.equal(r.total, 346.5);
    assert.equal(r.currency, 'INR');
    assert.ok(r.items.some((i) => i.label === 'Cafe Latte' && i.amount === 180));
  });
  it('stub OCR always yields a parseable receipt', () => {
    for (const seed of ['a.jpg', 'receipt.png', 'x']) assert.ok(parseReceipt(stubOcr(seed)).total);
  });
});
