import { Customer, LedgerEntry, ShopDetails } from '../types';
import { formatEntryDate } from './dateFormat';
import { loadShopDetails } from './shopDetails';
import {
  buildPayPageUrl,
  isValidUpiId,
  MAX_SHOP_NAME_LENGTH,
  normalizeShopName,
} from './upiLink';

export type WhatsAppShareKind = 'reminder' | 'statement';

function formatRupees(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

function buildPayLinkForCustomer(
  customer: Customer,
  shop: Partial<ShopDetails>,
): string | null {
  const payAmount = Math.round(customer.balance);
  if (shop.upiId && isValidUpiId(shop.upiId) && payAmount > 0) {
    return buildPayPageUrl({
      upiId: shop.upiId,
      shopName: normalizeShopName(shop.shopName),
      amount: payAmount,
    });
  }
  return null;
}

function buildReminderMessage(
  customer: Customer,
  shop: Partial<ShopDetails>,
): string {
  const customerName = customer.nameHi || customer.name;
  const amount = Math.round(customer.balance);
  const savedShopName =
    typeof shop.shopName === 'string'
      ? shop.shopName.trim().slice(0, MAX_SHOP_NAME_LENGTH)
      : '';

  const line1 = `नमस्ते ${customerName},`;
  const line2 = savedShopName
    ? `${savedShopName} में आपका ₹${amount} बाकी है। जब सुविधा हो, कृपया चुका दीजिए।`
    : `आपका ₹${amount} बाकी है। जब सुविधा हो, कृपया चुका दीजिए।`;

  const lines = [line1, line2];

  const payUrl = buildPayLinkForCustomer(customer, shop);
  if (payUrl) {
    lines.push(`भुगतान के लिए: ${payUrl}`);
  }

  lines.push('धन्यवाद 🙏');
  return lines.join('\n');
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
  const payUrl = buildPayLinkForCustomer(customer, shop);
  return payUrl ? `${baseMessage}\nभुगतान के लिए: ${payUrl}` : baseMessage;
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
  if (kind === 'reminder') {
    return buildReminderMessage(customer, shop);
  }
  const baseMessage = buildStatementBaseMessage(customer, entries);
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
