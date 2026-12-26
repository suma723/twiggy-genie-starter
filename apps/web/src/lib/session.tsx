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
import { clearChatState, getBrowserSessionStorage } from "./chat-storage";

const TOKEN_STORAGE_KEY = "twiggy_token";
const PROFILE_STORAGE_KEY = "twiggy_profile";
const THEME_STORAGE_KEY = "twiggy_theme";

export type Theme = "light" | "dark";

interface SessionContextValue {
  ready: boolean;
  token: string | null;
  profile: Profile | null;
  sessionError: string | null;
  theme: Theme;
  toggleTheme: () => void;
  setAuth: (token: string, user: AuthUser | null, profile: Profile) => void;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function readCachedProfile(): Profile | null {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Profile;
    return parsed && typeof parsed.user_id === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(profile: Profile | null): void {
  try {
    if (profile) {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } else {
      window.localStorage.removeItem(PROFILE_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>("light");

  const clearSession = useCallback(() => {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    writeCachedProfile(null);
    clearChatState(getBrowserSessionStorage());
    setToken(null);
    setProfile(null);
    setSessionError(null);
  }, []);

  const hydrateFromStorage = useCallback(async () => {
    const savedToken = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!savedToken) {
      setToken(null);
      setProfile(null);
      setSessionError(null);
      setReady(true);
      return;
    }

    // Keep the user logged in immediately using the cached profile while re-validating.
    setToken(savedToken);
    const cached = readCachedProfile();
    if (cached) {
      setProfile(cached);
    }

    try {
      const res = await apiFetch<{ profile: Profile }>("/api/profile", {
        token: savedToken,
      });
      setToken(savedToken);
      setProfile(res.profile);
      writeCachedProfile(res.profile);
      setSessionError(null);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        // Only clear the session on explicit unauthorized/expired token.
        clearSession();
      } else {
        // Transient network / cold-start / 5xx error: keep token & cached profile.
        setSessionError(
          "Could not reach the server to refresh your profile. You are still signed in.",
        );
      }
    } finally {
      setReady(true);
    }
  }, [clearSession]);

  useEffect(() => {
    const savedTheme =
      window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
        ? "dark"
        : "light";
    setTheme(savedTheme);
    document.documentElement.setAttribute("data-theme", savedTheme);

    void hydrateFromStorage();

    // Handle browser back/forward cache (bfcache) restoration without dropping login.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void hydrateFromStorage();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [hydrateFromStorage]);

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
      writeCachedProfile(nextProfile);
      setToken(nextToken);
      setProfile(nextProfile);
      setSessionError(null);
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
      writeCachedProfile(res.profile);
      setSessionError(null);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        clearSession();
      }
    }
  }, [token, clearSession]);

  const logout = useCallback(async () => {
    const current = token;
    if (current) {
      await apiFetch("/api/auth/logout", {
        method: "POST",
        token: current,
      }).catch(() => {});
    }
    clearSession();
  }, [token, clearSession]);

  return (
    <SessionContext.Provider
      value={{
        ready,
        token,
        profile,
        sessionError,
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
