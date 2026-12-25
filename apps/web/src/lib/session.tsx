"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { apiFetch, type AuthUser, type Profile } from "./api";

const TOKEN_STORAGE_KEY = "twiggy_token";
const THEME_STORAGE_KEY = "twiggy_theme";

export type Theme = "light" | "dark";

interface SessionContextValue {
  ready: boolean;
  token: string | null;
  profile: Profile | null;
  theme: Theme;
  toggleTheme: () => void;
  setAuth: (token: string, user: AuthUser | null, profile: Profile) => void;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const savedTheme =
      window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
        ? "dark"
        : "light";
    setTheme(savedTheme);
    document.documentElement.setAttribute("data-theme", savedTheme);

    const savedToken = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!savedToken) {
      setReady(true);
      return;
    }

    apiFetch<{ profile: Profile }>("/api/profile", { token: savedToken })
      .then((res) => {
        setToken(savedToken);
        setProfile(res.profile);
      })
      .catch(() => {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken(null);
        setProfile(null);
      })
      .finally(() => setReady(true));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === "light" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", next);
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const setAuth = useCallback(
    (nextToken: string, _user: AuthUser | null, nextProfile: Profile) => {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
      setToken(nextToken);
      setProfile(nextProfile);
    },
    [],
  );

  const refreshProfile = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ profile: Profile }>("/api/profile", {
        token,
      });
      setProfile(res.profile);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken(null);
        setProfile(null);
      }
    }
  }, [token]);

  const logout = useCallback(async () => {
    const current = token;
    if (current) {
      await apiFetch("/api/auth/logout", {
        method: "POST",
        token: current,
      }).catch(() => {});
    }
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setProfile(null);
  }, [token]);

  return (
    <SessionContext.Provider
      value={{
        ready,
        token,
        profile,
        theme,
        toggleTheme,
        setAuth,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used inside SessionProvider.");
  }
  return ctx;
}
