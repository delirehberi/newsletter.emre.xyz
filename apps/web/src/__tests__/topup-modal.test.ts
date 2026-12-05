import { describe, it, expect } from 'vitest';
import { CREDIT_PACKAGES, resolveCreditPurchase } from '@nostr-newsletter/core';
import { TOP_UP_PACKAGES, DEFAULT_TOP_UP_PACKAGE_ID } from '../components/billing/TopUpModal';

describe('TopUpModal credit packages alignment (NOS-9)', () => {
  it('matches CREDIT_PACKAGES ids, names, credits, sats prices, and popular flags', () => {
    expect(TOP_UP_PACKAGES).toHaveLength(CREDIT_PACKAGES.length);
    for (let i = 0; i < CREDIT_PACKAGES.length; i++) {
      const corePkg = CREDIT_PACKAGES[i]!;
      const modalPkg = TOP_UP_PACKAGES[i]!;
      expect(modalPkg.id).toBe(corePkg.id);
      expect(modalPkg.name).toBe(corePkg.name);
      expect(modalPkg.credits).toBe(corePkg.credits);
      expect(modalPkg.sats).toBe(corePkg.priceSats);
      expect(modalPkg.discountPercentage).toBe(corePkg.discountPercentage);
      expect(modalPkg.popular).toBe(corePkg.popular);
    }
  });

  it('defaults to the popular package and every package resolves via resolveCreditPurchase', () => {
    const popular = CREDIT_PACKAGES.find((pkg) => pkg.popular)!;
    expect(DEFAULT_TOP_UP_PACKAGE_ID).toBe(popular.id);

    for (const pkg of TOP_UP_PACKAGES) {
      const resolved = resolveCreditPurchase({ packageId: pkg.id });
      expect(resolved).toEqual({
        packageId: pkg.id,
        credits: pkg.credits,
        priceSats: pkg.sats,
      });
    }
  });
});

