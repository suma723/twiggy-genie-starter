"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  ALLERGENS,
  CITIES,
  DIETS,
  apiFetch,
  type AuthUser,
  type Diet,
  type Profile,
} from "../../lib/api";
import { useSession } from "../../lib/session";

export default function SignupPage() {
  const router = useRouter();
  const { setAuth } = useSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a],
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const parsedBudget =
        budget.trim() === "" ? null : Number(budget.trim());
      if (
        parsedBudget !== null &&
        (!Number.isInteger(parsedBudget) || parsedBudget <= 0)
      ) {
        throw new Error("Default budget must be a positive whole number.");
      }

      const res = await apiFetch<{
        user: AuthUser;
        profile: Profile;
        token: string;
      }>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          city,
          address,
          diet,
          allergens,
          default_budget: parsedBudget,
        }),
      });
      setAuth(res.token, res.user, res.profile);
      router.push("/");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create account.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="card" style={{ display: "grid", gap: "1rem" }}>
        <div>
          <h1 style={{ fontSize: "1.5rem" }}>Create your account</h1>
          <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.9rem" }}>
            Your diet, allergies, and budget are enforced on every order.
          </p>
        </div>

        {error && (
          <div role="alert" className="alert-error">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "0.85rem" }}>
          <div className="field">
            <label htmlFor="signup-email">Email</label>
            <input
              id="signup-email"
              type="email"
              className="input"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="signup-password">Password (min 8 characters)</label>
            <input
              id="signup-password"
              type="password"
              className="input"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <div className="field">
              <label htmlFor="signup-city">City</label>
              <select
                id="signup-city"
                className="select"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="signup-diet">Diet</label>
              <select
                id="signup-diet"
                className="select"
                value={diet}
                onChange={(e) => setDiet(e.target.value as Diet)}
              >
                {DIETS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="signup-address">Delivery address</label>
            <input
              id="signup-address"
              type="text"
              className="input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Flat, street, landmark"
            />
          </div>

          <div className="field">
            <label>Allergens</label>
            <div className="chip-group">
              {ALLERGENS.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`chip ${allergens.includes(a) ? "selected" : ""}`}
                  onClick={() => toggleAllergen(a)}
                >
                  {a.replace("_", " ")}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="signup-budget">Default budget (₹, optional)</label>
            <input
              id="signup-budget"
              type="number"
              min={1}
              className="input"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="e.g. 500"
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Creating account..." : "Sign up"}
          </button>
        </form>

        <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
          Already have an account?{" "}
          <Link href="/login" style={{ color: "var(--accent)", fontWeight: 600 }}>
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
