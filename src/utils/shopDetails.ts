import type { ShopDetails } from '../types';
import { isValidUpiId, MAX_SHOP_NAME_LENGTH } from './upiLink';

export const SHOP_DETAILS_KEY = 'bolo_muneem_shop_v1';

const EMPTY_SHOP_DETAILS: ShopDetails = {
  shopName: '',
  upiId: '',
};

const shopListeners = new Set<(shop: ShopDetails) => void>();

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function subscribeShopDetails(listener: (shop: ShopDetails) => void): () => void {
  shopListeners.add(listener);
  return () => {
    shopListeners.delete(listener);
  };
}

function notifyShopListeners(shop: ShopDetails): void {
  for (const listener of shopListeners) {
    listener(shop);
  }
}

export type ValidateShopResult =
  | { ok: true; shop: ShopDetails }
  | { ok: false; errorHi: string; errorRoman: string };

export function validateShopDetails(input: unknown): ValidateShopResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return {
      ok: false,
      errorHi: 'दुकान की जानकारी सही फ़ॉर्मेट में नहीं है।',
      errorRoman: 'Shop details sahi format mein nahi hain.',
    };
  }

  const record = input as Record<string, unknown>;
  const rawName = record.shopName === undefined ? '' : record.shopName;
  const rawUpi = record.upiId === undefined ? '' : record.upiId;

  if (typeof rawName !== 'string') {
    return {
      ok: false,
      errorHi: 'दुकान का नाम सही नहीं है।',
      errorRoman: 'Shop name sahi nahi hai.',
    };
  }

  const trimmedName = rawName.trim();
  if (trimmedName.length > MAX_SHOP_NAME_LENGTH) {
    return {
      ok: false,
      errorHi: `दुकान का नाम ${MAX_SHOP_NAME_LENGTH} अक्षरों से ज़्यादा नहीं हो सकता।`,
      errorRoman: `Shop name ${MAX_SHOP_NAME_LENGTH} characters se zyada nahi ho sakta.`,
    };
  }

  if (typeof rawUpi !== 'string') {
    return {
      ok: false,
      errorHi: 'UPI ID सही नहीं है।',
      errorRoman: 'UPI ID sahi nahi hai.',
    };
  }

  const trimmedUpi = rawUpi.trim();
  if (trimmedUpi.length > 0 && !isValidUpiId(trimmedUpi)) {
    return {
      ok: false,
      errorHi: 'UPI ID सही नहीं है। उदाहरण: name@upi (सिर्फ़ @ के बाद अक्षर)',
      errorRoman: 'UPI ID sahi nahi hai. Example: name@upi (letters only after @)',
    };
  }

  return {
    ok: true,
    shop: {
      shopName: trimmedName,
      upiId: trimmedUpi,
    },
  };
}

export function loadShopDetails(): ShopDetails {
  if (!hasLocalStorage()) {
    return { ...EMPTY_SHOP_DETAILS };
  }
  try {
    const raw = window.localStorage.getItem(SHOP_DETAILS_KEY);
    if (!raw) return { ...EMPTY_SHOP_DETAILS };
    const parsed: unknown = JSON.parse(raw);
    const validated = validateShopDetails(parsed);
    return validated.ok ? validated.shop : { ...EMPTY_SHOP_DETAILS };
  } catch {
    return { ...EMPTY_SHOP_DETAILS };
  }
}

export function saveShopDetails(input: ShopDetails): ValidateShopResult {
  const validated = validateShopDetails(input);
  if (!validated.ok) {
    return validated;
  }
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(SHOP_DETAILS_KEY, JSON.stringify(validated.shop));
    } catch {
      // Ignore storage errors
    }
  }
  notifyShopListeners(validated.shop);
  return validated;
}

export function clearShopDetails(): ShopDetails {
  const empty: ShopDetails = { ...EMPTY_SHOP_DETAILS };
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(SHOP_DETAILS_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  notifyShopListeners(empty);
  return empty;
}
