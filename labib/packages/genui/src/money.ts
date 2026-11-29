import type { InvoiceProps } from './schema';

/** An invoice's sums, worked out here so the bot can't get them wrong: subtotal, less the discount, plus tax on that. */
export function invoiceTotals(p: Pick<InvoiceProps, 'lines' | 'discount' | 'taxRate'>): { subtotal: number; discount: number; tax: number; total: number } {
  const round = (n: number) => Math.round(n * 100) / 100;
  const subtotal = round(p.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0));
  const discount = round(Math.min(p.discount ?? 0, Math.max(0, subtotal)));
  const tax = round(((subtotal - discount) * (p.taxRate ?? 0)) / 100);
  return { subtotal, discount, tax, total: round(subtotal - discount + tax) };
}
