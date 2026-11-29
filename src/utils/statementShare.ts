import { Customer, LedgerEntry } from '../types';
import { formatEntryDate } from './dateFormat';

function formatRupees(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

export function buildCustomerStatementMessage(
  customer: Customer,
  entries: LedgerEntry[],
): string {
  const name = customer.nameHi || customer.name;
  const balanceLine =
    customer.balance < 0
      ? `एडवांस ₹${formatRupees(Math.abs(customer.balance))}`
      : `कुल बाकी: ₹${formatRupees(customer.balance)}`;

  const recentEntries = entries
    .filter((e) => e.customerId === customer.id)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  const lines = [`नमस्ते ${name}, आपका हिसाब:`, balanceLine];

  if (recentEntries.length > 0) {
    lines.push('पिछली 5 एंट्री:');
    for (const entry of recentEntries) {
      const dateStr = formatEntryDate(entry.timestamp).hi;
      const noteSuffix = entry.note?.trim() ? ` (${entry.note.trim()})` : '';
      lines.push(
        `${dateStr} – सामान ₹${formatRupees(entry.goodsAmount)}, दिए ₹${formatRupees(
          entry.paidAmount,
        )}${noteSuffix}`,
      );
    }
  }

  lines.push('धन्यवाद');
  return lines.join('\n');
}

export function buildWhatsAppStatementUrl(
  customer: Customer,
  entries: LedgerEntry[],
): string {
  const message = buildCustomerStatementMessage(customer, entries);
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
