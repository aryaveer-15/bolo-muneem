import { Customer, LedgerEntry, ShopDetails } from '../types';
import {
  buildCustomerWhatsAppMessage,
  buildCustomerWhatsAppUrl,
} from './whatsappShare';

export function buildCustomerStatementMessage(
  customer: Customer,
  entries: LedgerEntry[],
  shop?: Partial<ShopDetails>,
): string {
  return buildCustomerWhatsAppMessage('statement', customer, entries, shop);
}

export function buildWhatsAppStatementUrl(
  customer: Customer,
  entries: LedgerEntry[],
  shop?: Partial<ShopDetails>,
): string {
  return buildCustomerWhatsAppUrl('statement', customer, entries, shop);
}
