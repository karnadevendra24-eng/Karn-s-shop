import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { testConnection } from '../lib/firebase';
import type { PublicUser } from '../shared/types';

export interface PublicSiteInfo {
  storeName: string;
  publisherName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
  announcementBanner: string;
  requireEmailVerification: boolean;
  termsContent: string;
  privacyContent: string;
  refundContent: string;
  masterAdminSetupRequired: boolean;
  paymentConfigured: boolean;
  smtpConfigured: boolean;
}

interface AuthContextValue {
  user: PublicUser | null;
  publicInfo: PublicSiteInfo | null;
  loading: boolean;
  refreshAuth: () => Promise<PublicUser | null>;
  refreshPublicInfo: () => Promise<void>;
  setUser: (user: PublicUser | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  publicInfo: null,
  loading: true,
  refreshAuth: async () => null,
  refreshPublicInfo: async () => {},
  setUser: () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [publicInfo, setPublicInfo] = useState<PublicSiteInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshPublicInfo = useCallback(async () => {
    try {
      const info = await apiFetch<PublicSiteInfo>('/api/public/info');
      setPublicInfo(info);
    } catch {
      // Keep existing info
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await apiFetch<{ authenticated: boolean; user: PublicUser | null }>('/api/auth/me');
      setUser(res.authenticated ? res.user : null);
      return res.authenticated ? res.user : null;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local state regardless
    }
    setUser(null);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await Promise.all([refreshAuth(), refreshPublicInfo()]);
      if (active) setLoading(false);
    })();
    void testConnection();
    return () => {
      active = false;
    };
  }, [refreshAuth, refreshPublicInfo]);

  return (
    <AuthContext.Provider
      value={{
        user,
        publicInfo,
        loading,
        refreshAuth,
        refreshPublicInfo,
        setUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
