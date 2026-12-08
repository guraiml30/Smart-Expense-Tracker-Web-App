import { Prisma, PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

// Money columns are Decimal in the DB (no float rounding errors); send them to clients as JSON numbers.
(Prisma.Decimal.prototype as unknown as { toJSON: () => number }).toJSON = function (this: Prisma.Decimal) {
  return this.toNumber();
};

export const num = (d: Prisma.Decimal | number | null | undefined) => (d == null ? 0 : typeof d === 'number' ? d : d.toNumber());
