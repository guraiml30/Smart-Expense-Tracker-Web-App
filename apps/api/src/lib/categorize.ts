/**
 * Auto-categorisation, in priority order:
 *  1. the user's learned rules (created when they re-categorise a transaction),
 *  2. built-in keyword rules for common Indian + global merchants,
 *  3. a tiny multinomial Naive Bayes trained on the user's own categorised history (the "ML" layer).
 * Returns a category *name* (+ how it was decided); the caller maps it to the user's category id.
 */
export interface Suggestion {
  category: string;
  via: 'user-rule' | 'keyword' | 'ml';
  confidence: number;
}

export const KEYWORD_RULES: { kw: string[]; cat: string; type?: 'INCOME' }[] = [
  { kw: ['salary', 'payroll', 'sal credit'], cat: 'Salary', type: 'INCOME' },
  { kw: ['freelance', 'upwork', 'fiverr', 'invoice'], cat: 'Freelance', type: 'INCOME' },
  { kw: ['interest', 'int.pd', 'dividend'], cat: 'Interest', type: 'INCOME' },
  { kw: ['refund', 'cashback', 'reversal'], cat: 'Refunds', type: 'INCOME' },
  { kw: ['uber', 'ola', 'rapido', 'metro', 'irctc', 'petrol', 'fuel', 'hpcl', 'iocl', 'bpcl', 'parking', 'fastag'], cat: 'Transport' },
  { kw: ['zomato', 'swiggy', 'cafe', 'café', 'restaurant', 'starbucks', 'domino', 'mcdonald', 'kfc', 'pizza', 'chai', 'eatsure'], cat: 'Food' },
  { kw: ['bigbasket', 'blinkit', 'zepto', 'dmart', 'grocer', 'instamart', 'more supermarket', 'jiomart'], cat: 'Groceries' },
  { kw: ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'decathlon', 'croma'], cat: 'Shopping' },
  { kw: ['rent', 'landlord', 'maintenance', 'society'], cat: 'Housing' },
  { kw: ['electricity', 'bescom', 'tata power', 'adani elec', 'water bill', 'gas bill', 'airtel', 'jio', 'vodafone', 'vi ', 'broadband', 'recharge', 'dth'], cat: 'Bills & Utilities' },
  { kw: ['netflix', 'spotify', 'prime video', 'hotstar', 'youtube premium', 'icloud', 'google one', 'chatgpt', 'notion'], cat: 'Subscriptions' },
  { kw: ['bookmyshow', 'pvr', 'inox', 'steam', 'playstation', 'concert'], cat: 'Entertainment' },
  { kw: ['pharmacy', 'apollo', 'medplus', '1mg', 'pharmeasy', 'hospital', 'clinic', 'doctor', 'gym', 'cult.fit', 'cultfit'], cat: 'Health' },
  { kw: ['udemy', 'coursera', 'college', 'tuition', 'books', 'exam fee', 'leetcode'], cat: 'Education' },
  { kw: ['makemytrip', 'goibibo', 'indigo', 'air india', 'vistara', 'oyo', 'airbnb', 'hotel', 'booking.com'], cat: 'Travel' },
  { kw: ['aws', 'digitalocean', 'github', 'vercel', 'godaddy', 'namecheap'], cat: 'Software & Cloud' },
];

const STOP = new Set(['upi', 'pos', 'neft', 'imps', 'ref', 'txn', 'payment', 'to', 'from', 'the', 'and', 'of', 'in', 'at', 'pvt', 'ltd', 'india', 'com', 'www']);

export function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t));
}

export function keywordCategory(desc: string, type: 'EXPENSE' | 'INCOME' = 'EXPENSE'): string | null {
  const d = ` ${(desc || '').toLowerCase()} `;
  for (const r of KEYWORD_RULES) {
    if ((r.type ?? 'EXPENSE') !== type) continue;
    if (r.kw.some((k) => d.includes(k))) return r.cat;
  }
  return null;
}

/** Multinomial Naive Bayes with Laplace smoothing over description tokens. */
export class NaiveBayes {
  private docs = new Map<string, number>();
  private tokenCounts = new Map<string, Map<string, number>>();
  private totals = new Map<string, number>();
  private vocab = new Set<string>();
  private n = 0;

  train(examples: { text: string; label: string }[]) {
    for (const { text, label } of examples) {
      const toks = tokenize(text);
      if (!toks.length) continue;
      this.n++;
      this.docs.set(label, (this.docs.get(label) ?? 0) + 1);
      const counts = this.tokenCounts.get(label) ?? new Map<string, number>();
      for (const t of toks) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
        this.totals.set(label, (this.totals.get(label) ?? 0) + 1);
        this.vocab.add(t);
      }
      this.tokenCounts.set(label, counts);
    }
    return this;
  }

  predict(text: string): { label: string; confidence: number } | null {
    const toks = tokenize(text).filter((t) => this.vocab.has(t));
    if (!toks.length || this.docs.size < 2) return null;
    const V = this.vocab.size;
    const scores: [string, number][] = [];
    for (const [label, d] of this.docs) {
      const counts = this.tokenCounts.get(label)!;
      const total = this.totals.get(label) ?? 0;
      let s = Math.log(d / this.n);
      for (const t of toks) s += Math.log(((counts.get(t) ?? 0) + 1) / (total + V));
      scores.push([label, s]);
    }
    // softmax over log-scores → confidence of the best label
    const max = Math.max(...scores.map(([, s]) => s));
    const exp = scores.map(([l, s]) => [l, Math.exp(s - max)] as const);
    const z = exp.reduce((a, [, e]) => a + e, 0);
    const [label, e] = exp.reduce((best, cur) => (cur[1] > best[1] ? cur : best));
    return { label, confidence: e / z };
  }
}

export function suggestCategory(
  desc: string,
  type: 'EXPENSE' | 'INCOME',
  userRules: { keyword: string; category: string }[] = [],
  model?: NaiveBayes,
  minConfidence = 0.6,
): Suggestion | null {
  const d = (desc || '').toLowerCase();
  const rule = userRules.find((r) => d.includes(r.keyword.toLowerCase()));
  if (rule) return { category: rule.category, via: 'user-rule', confidence: 1 };
  const kw = keywordCategory(desc, type);
  if (kw) return { category: kw, via: 'keyword', confidence: 0.9 };
  const ml = model?.predict(desc);
  if (ml && ml.confidence >= minConfidence) return { category: ml.label, via: 'ml', confidence: Math.round(ml.confidence * 100) / 100 };
  return null;
}

/** Best keyword to remember when a user re-categorises: the most distinctive token of the description. */
export function learnKeyword(desc: string): string | null {
  const toks = tokenize(desc);
  return toks.sort((a, b) => b.length - a.length)[0] ?? null;
}
