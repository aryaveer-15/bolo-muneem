import { Customer, LedgerEntry, ShopDetails } from '../types';
import { formatEntryDate } from './dateFormat';
import { loadShopDetails } from './shopDetails';
import { buildPayPageUrl, isValidUpiId, normalizeShopName } from './upiLink';

export type WhatsAppShareKind = 'reminder' | 'statement';

function formatRupees(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

function buildReminderBaseMessage(customer: Customer, shopName?: string): string {
  const cleanShop = normalizeShopName(shopName);
  const amount = Math.round(customer.balance);
  return `Namaste, aapka ${cleanShop} mein ${amount} rupaye baaki hai. Jab suvidha ho, de dijiye. Dhanyavaad.`;
}

function buildStatementBaseMessage(customer: Customer, entries: LedgerEntry[]): string {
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

export function appendPayLinkLine(
  baseMessage: string,
  customer: Customer,
  shop: Partial<ShopDetails>,
): string {
  const payAmount = Math.round(customer.balance);
  if (shop.upiId && isValidUpiId(shop.upiId) && payAmount > 0) {
    const payUrl = buildPayPageUrl({
      upiId: shop.upiId,
      shopName: normalizeShopName(shop.shopName),
      amount: payAmount,
    });
    if (payUrl) {
      return `${baseMessage}\nभुगतान के लिए: ${payUrl}`;
    }
  }
  return baseMessage;
}

/**
 * Shared WhatsApp message builder used by all Reminder and Statement call sites.
 * Reads the saved shop details from localStorage on each call unless overridden.
 */
export function buildCustomerWhatsAppMessage(
  kind: WhatsAppShareKind,
  customer: Customer,
  entries: LedgerEntry[] = [],
  shopOverride?: Partial<ShopDetails>,
): string {
  const shop = shopOverride ?? loadShopDetails();
  const baseMessage =
    kind === 'reminder'
      ? buildReminderBaseMessage(customer, shop.shopName)
      : buildStatementBaseMessage(customer, entries);
  return appendPayLinkLine(baseMessage, customer, shop);
}

/**
 * Shared WhatsApp wa.me URL builder used by all Reminder and Statement call sites.
 * Reads the saved shop details from localStorage at invocation time.
 */
export function buildCustomerWhatsAppUrl(
  kind: WhatsAppShareKind,
  customer: Customer,
  entries: LedgerEntry[] = [],
  shopOverride?: Partial<ShopDetails>,
): string {
  const message = buildCustomerWhatsAppMessage(kind, customer, entries, shopOverride);
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
