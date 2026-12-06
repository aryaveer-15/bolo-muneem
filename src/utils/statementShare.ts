import { Customer, LedgerEntry, ShopDetails } from '../types';
import { formatEntryDate } from './dateFormat';
import { buildPayPageUrl, isValidUpiId, normalizeShopName } from './upiLink';

function formatRupees(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

export function buildCustomerStatementMessage(
  customer: Customer,
  entries: LedgerEntry[],
  shop?: Partial<ShopDetails>,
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

  const payAmount = Math.round(customer.balance);
  if (shop?.upiId && isValidUpiId(shop.upiId) && payAmount > 0) {
    const payUrl = buildPayPageUrl({
      upiId: shop.upiId,
      shopName: normalizeShopName(shop.shopName),
      amount: payAmount,
    });
    if (payUrl) {
      lines.push(`भुगतान के लिए: ${payUrl}`);
    }
  }

  lines.push('धन्यवाद');
  return lines.join('\n');
}

export function buildWhatsAppStatementUrl(
  customer: Customer,
  entries: LedgerEntry[],
  shop?: Partial<ShopDetails>,
): string {
  const message = buildCustomerStatementMessage(customer, entries, shop);
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
