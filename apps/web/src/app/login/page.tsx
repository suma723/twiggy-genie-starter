"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PasswordInput } from "../../components/PasswordInput";
import { apiFetch, type AuthUser, type Profile } from "../../lib/api";
import { useSession } from "../../lib/session";

export default function LoginPage() {
  const router = useRouter();
  const { setAuth } = useSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address (for example, name@example.com).");
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch<{
        user: AuthUser;
        profile: Profile;
        token: string;
      }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: trimmedEmail, password }),
      });
      setAuth(res.token, res.user, res.profile);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="card" style={{ display: "grid", gap: "1rem" }}>
        <div>
          <h1 style={{ fontSize: "1.5rem" }}>Welcome back</h1>
          <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.9rem" }}>
            Log in to order safely with Twiggy Genie.
          </p>
        </div>

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        <form
          method="post"
          onSubmit={handleSubmit}
          style={{ display: "grid", gap: "0.85rem" }}
          noValidate
        >
          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              className="input"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="you@example.com"
            />
          </div>

          <div className="field">
            <label htmlFor="login-password">Password</label>
            <PasswordInput
              id="login-password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(val) => {
                setPassword(val);
                if (error) setError(null);
              }}
              placeholder="Your password"
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Logging in..." : "Log in"}
          </button>
        </form>

        <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
          New to Twiggy Genie?{" "}
          <Link href="/signup" style={{ color: "var(--accent)", fontWeight: 600 }}>
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
