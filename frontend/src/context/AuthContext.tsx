import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getStoredToken, setStoredToken } from "../api/client";
import type { Organisation, User } from "../types";

interface AuthContextValue {
  user: User | null;
  organisation: Organisation | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, fullName: string, password: string, role: string) => Promise<void>;
  logout: () => void;
  refreshOrg: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [organisation, setOrganisation] = useState<Organisation | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const [me, org] = await Promise.all([
        api.get<User>("/auth/me"),
        api.get<Organisation>("/organisation"),
      ]);
      setUser(me);
      setOrganisation(org);
    } catch {
      setStoredToken(null);
      setUser(null);
      setOrganisation(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const login = async (email: string, password: string) => {
    const res = await api.post<{ access_token: string; user: User }>("/auth/login", { email, password });
    setStoredToken(res.access_token);
    setUser(res.user);
    const org = await api.get<Organisation>("/organisation");
    setOrganisation(org);
  };

  const register = async (email: string, fullName: string, password: string, role: string) => {
    const res = await api.post<{ access_token: string; user: User }>("/auth/register", {
      email,
      full_name: fullName,
      password,
      role,
    });
    setStoredToken(res.access_token);
    setUser(res.user);
    const org = await api.get<Organisation>("/organisation");
    setOrganisation(org);
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
    setOrganisation(null);
  };

  const refreshOrg = async () => {
    const org = await api.get<Organisation>("/organisation");
    setOrganisation(org);
  };

  return (
    <AuthContext.Provider value={{ user, organisation, loading, login, register, logout, refreshOrg }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
