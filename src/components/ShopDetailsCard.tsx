import React, { useEffect, useState } from 'react';
import { Check, Store, Trash2 } from 'lucide-react';
import { MAX_SHOP_NAME_LENGTH } from '../utils/upiLink';
import {
  clearShopDetails,
  loadShopDetails,
  saveShopDetails,
  subscribeShopDetails,
} from '../utils/shopDetails';

export const ShopDetailsCard: React.FC = () => {
  const initial = loadShopDetails();
  const [shopName, setShopName] = useState(initial.shopName);
  const [upiId, setUpiId] = useState(initial.upiId);
  const [error, setError] = useState<{ hi: string; roman: string } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ hi: string; roman: string } | null>(null);

  useEffect(() => {
    return subscribeShopDetails((next) => {
      setShopName(next.shopName);
      setUpiId(next.upiId);
      setError(null);
    });
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    const res = saveShopDetails({ shopName, upiId });
    if (!res.ok) {
      setError({ hi: res.errorHi, roman: res.errorRoman });
      return;
    }
    setShopName(res.shop.shopName);
    setUpiId(res.shop.upiId);
    setStatusMsg({ hi: 'सहेज दिया', roman: 'Saved' });
  };

  const handleClear = () => {
    setError(null);
    const cleared = clearShopDetails();
    setShopName(cleared.shopName);
    setUpiId(cleared.upiId);
    setStatusMsg({ hi: 'साफ़ किया', roman: 'Cleared' });
  };

  return (
    <section className="shop-details-card" aria-label="Shop details">
      <div className="shop-details-header">
        <Store size={18} color="#075e54" />
        <div>
          <div style={{ fontSize: 15.5, fontWeight: 700 }}>दुकान की जानकारी</div>
          <div style={{ fontSize: 12, color: 'var(--wa-subtext)' }}>Shop details</div>
        </div>
      </div>

      <form onSubmit={handleSave} className="shop-details-form">
        <label className="shop-field">
          <span className="shop-field-label">
            <strong>दुकान का नाम</strong>
            <span>Shop name (optional, default: Dukaan)</span>
          </span>
          <input
            type="text"
            className="shop-input"
            maxLength={MAX_SHOP_NAME_LENGTH}
            value={shopName}
            onChange={(e) => {
              setShopName(e.target.value);
              setError(null);
              setStatusMsg(null);
            }}
            placeholder="Dukaan"
          />
        </label>

        <label className="shop-field">
          <span className="shop-field-label">
            <strong>UPI ID (वैकल्पिक)</strong>
            <span>UPI ID (optional, e.g. name@upi)</span>
          </span>
          <input
            type="text"
            className="shop-input"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={upiId}
            onChange={(e) => {
              setUpiId(e.target.value);
              setError(null);
              setStatusMsg(null);
            }}
            placeholder="name@upi"
          />
        </label>

        {error && (
          <div className="shop-error" role="alert">
            <div style={{ fontWeight: 700 }}>{error.hi}</div>
            <div style={{ fontSize: 12 }}>{error.roman}</div>
          </div>
        )}

        {statusMsg && (
          <div className="shop-saved" role="status">
            <Check size={16} />
            <span>
              {statusMsg.hi} / {statusMsg.roman}
            </span>
          </div>
        )}

        <div className="shop-actions-row">
          <button
            type="submit"
            className="action-btn confirm"
            style={{ flex: 1, minHeight: 48 }}
          >
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.25 }}>सहेजें</div>
              <div style={{ fontSize: 11, fontWeight: 500, opacity: 0.9, lineHeight: 1.25 }}>
                Save
              </div>
            </div>
          </button>
          <button
            type="button"
            className="action-btn secondary"
            style={{ flex: 1, minHeight: 48 }}
            onClick={handleClear}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <Trash2 size={16} style={{ flexShrink: 0 }} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.25 }}>साफ़ करें</div>
                <div style={{ fontSize: 11, fontWeight: 500, opacity: 0.85, lineHeight: 1.25 }}>
                  Clear
                </div>
              </div>
            </div>
          </button>
        </div>
      </form>

      <div className="shop-honesty-note">
        भुगतान आने पर &apos;ने ... दिए&apos; बोलकर खाते में लिखें / When payment arrives, record it by
        voice.
      </div>
    </section>
  );
};
