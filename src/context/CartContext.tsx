import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from './AuthContext';
import type { CartOverlap, PublicProduct } from '../shared/types';

export interface CartItemPayload {
  productId: string;
  quantity: 1;
  addedAt: string;
  product: PublicProduct;
  className: string;
  alreadyOwned: boolean;
  partiallyOwned: boolean;
  ownedIncludedIds: string[];
  ownedIncludedTitles: string[];
}

export interface CartPayload {
  items: CartItemPayload[];
  overlaps: CartOverlap[];
  subtotalInr: number;
  combinedValueInr: number;
  bundleSavingsInr: number;
  totalUniqueBookCount: number;
  hasOwnedItems: boolean;
  canCheckout: boolean;
}

const EMPTY_CART: CartPayload = {
  items: [],
  overlaps: [],
  subtotalInr: 0,
  combinedValueInr: 0,
  bundleSavingsInr: 0,
  totalUniqueBookCount: 0,
  hasOwnedItems: false,
  canCheckout: false,
};

interface AddToCartResult {
  ok: boolean;
  alreadyInCart?: boolean;
  hasOverlap?: boolean;
  message: string;
}

interface CartContextValue {
  cart: CartPayload;
  itemCount: number;
  loading: boolean;
  refreshCart: () => Promise<CartPayload>;
  addToCart: (productId: string) => Promise<AddToCartResult>;
  removeFromCart: (productId: string) => Promise<void>;
  resolveOverlap: (removeProductIds: string[]) => Promise<void>;
  clearCart: () => Promise<void>;
  isInCart: (productId: string) => boolean;
}

const CartContext = createContext<CartContextValue>({
  cart: EMPTY_CART,
  itemCount: 0,
  loading: false,
  refreshCart: async () => EMPTY_CART,
  addToCart: async () => ({ ok: false, message: 'Sign in required.' }),
  removeFromCart: async () => {},
  resolveOverlap: async () => {},
  clearCart: async () => {},
  isInCart: () => false,
});

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [cart, setCart] = useState<CartPayload>(EMPTY_CART);
  const [loading, setLoading] = useState(false);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setCart(EMPTY_CART);
      return EMPTY_CART;
    }
    setLoading(true);
    try {
      const res = await apiFetch<CartPayload>('/api/cart');
      setCart(res);
      return res;
    } catch {
      return EMPTY_CART;
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setCart(EMPTY_CART);
      return;
    }
    void refreshCart();
  }, [user, refreshCart]);

  const addToCart = useCallback(async (productId: string): Promise<AddToCartResult> => {
    try {
      const res = await apiFetch<{
        alreadyInCart: boolean;
        hasOverlap: boolean;
        message: string;
        cart: CartPayload;
      }>('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ productId }),
      });
      setCart(res.cart);
      return {
        ok: true,
        alreadyInCart: res.alreadyInCart,
        hasOverlap: res.hasOverlap,
        message: res.message,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof ApiError ? err.message : 'Could not add item to cart.',
      };
    }
  }, []);

  const removeFromCart = useCallback(async (productId: string) => {
    const res = await apiFetch<{ cart: CartPayload }>(
      `/api/cart/items/${encodeURIComponent(productId)}`,
      { method: 'DELETE' }
    );
    setCart(res.cart);
  }, []);

  const resolveOverlap = useCallback(async (removeProductIds: string[]) => {
    const res = await apiFetch<{ cart: CartPayload }>('/api/cart/resolve-overlap', {
      method: 'POST',
      body: JSON.stringify({ removeProductIds }),
    });
    setCart(res.cart);
  }, []);

  const clearCart = useCallback(async () => {
    const res = await apiFetch<{ cart: CartPayload }>('/api/cart', { method: 'DELETE' });
    setCart(res.cart);
  }, []);

  const isInCart = useCallback(
    (productId: string) => cart.items.some((i) => i.productId === productId),
    [cart.items]
  );

  return (
    <CartContext.Provider
      value={{
        cart,
        itemCount: cart.items.length,
        loading,
        refreshCart,
        addToCart,
        removeFromCart,
        resolveOverlap,
        clearCart,
        isInCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
