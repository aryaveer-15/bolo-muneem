export const DEFAULT_PUBLIC_BASE_URL = 'https://bolo-muneem.vercel.app';
export const MAX_UPI_AMOUNT = 200000;
export const MAX_SHOP_NAME_LENGTH = 40;

const UPI_ID_REGEX = /^[A-Za-z0-9._-]+@[A-Za-z]{2,64}$/;

export function isValidUpiId(id: string): boolean {
  return typeof id === 'string' && UPI_ID_REGEX.test(id);
}

export function normalizeShopName(shopName?: string): string {
  const trimmed = typeof shopName === 'string' ? shopName.trim() : '';
  if (!trimmed) return 'Dukaan';
  return trimmed.slice(0, MAX_SHOP_NAME_LENGTH);
}

export function isValidPayAmount(amount: number): boolean {
  return (
    typeof amount === 'number' &&
    Number.isFinite(amount) &&
    Number.isInteger(amount) &&
    amount > 0 &&
    amount <= MAX_UPI_AMOUNT
  );
}

export function getDefaultPublicBaseUrl(): string {
  const envUrl =
    typeof import.meta !== 'undefined'
      ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_BASE_URL
      : undefined;
  const trimmed = typeof envUrl === 'string' ? envUrl.trim() : '';
  return (trimmed || DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, '');
}

export interface UpiUriParams {
  upiId: string;
  shopName?: string;
  amount: number;
}

export function buildUpiUri({ upiId, shopName, amount }: UpiUriParams): string | null {
  if (!isValidUpiId(upiId) || !isValidPayAmount(amount)) {
    return null;
  }

  const pn = normalizeShopName(shopName);
  const am = amount.toFixed(2);
  const tn = 'Khata hisaab';

  return (
    `upi://pay?pa=${encodeURIComponent(upiId)}` +
    `&pn=${encodeURIComponent(pn)}` +
    `&am=${encodeURIComponent(am)}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(tn)}`
  );
}

export interface PayPageUrlParams {
  baseUrl?: string;
  upiId: string;
  shopName?: string;
  amount: number;
}

export function buildPayPageUrl({
  baseUrl,
  upiId,
  shopName,
  amount,
}: PayPageUrlParams): string | null {
  if (!isValidUpiId(upiId) || !isValidPayAmount(amount)) {
    return null;
  }

  const resolvedBase = (
    typeof baseUrl === 'string' && baseUrl.trim().length > 0
      ? baseUrl.trim()
      : getDefaultPublicBaseUrl()
  ).replace(/\/+$/, '');

  const pn = normalizeShopName(shopName);
  const am = amount.toFixed(2);

  return (
    `${resolvedBase}/pay.html` +
    `?pa=${encodeURIComponent(upiId)}` +
    `&pn=${encodeURIComponent(pn)}` +
    `&am=${encodeURIComponent(am)}`
  );
}
