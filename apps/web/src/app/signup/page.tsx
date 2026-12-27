"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FoodTypeSelector } from "../../components/FoodTypeSelector";
import { PasswordInput } from "../../components/PasswordInput";
import {
  ALLERGENS,
  CITIES,
  apiFetch,
  dietFromFoodTypes,
  type AuthUser,
  type FoodType,
  type Profile,
} from "../../lib/api";
import { isStrictValidEmail, suggestEmailTypo } from "../../lib/email";
import { useSession } from "../../lib/session";

const LocationPicker = dynamic(
  () => import("../../components/LocationPicker").then((m) => m.LocationPicker),
  { ssr: false },
);

function getPasswordRequirementStatus(password: string) {
  return [
    { id: "length", label: "At least 8 characters", met: password.length >= 8 },
    { id: "uppercase", label: "An uppercase letter", met: /\p{Lu}/u.test(password) },
    { id: "lowercase", label: "A lowercase letter", met: /\p{Ll}/u.test(password) },
    { id: "number", label: "A number", met: /\p{N}/u.test(password) },
    { id: "special", label: "A special character", met: /[^\p{L}\p{N}\s]/u.test(password) },
  ] as const;
}

export default function SignupPage() {
  const router = useRouter();
  const { setAuth } = useSession();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [pinLat, setPinLat] = useState<number | null>(null);
  const [pinLng, setPinLng] = useState<number | null>(null);
  const [foodTypes, setFoodTypes] = useState<FoodType[]>(["veg"]);
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const passwordRequirements = getPasswordRequirementStatus(password);
  const passwordIsValid = passwordRequirements.every((requirement) => requirement.met);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a],
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setEmailError(null);
    setEmailSuggestion(null);
    setPasswordError(null);

    const trimmedEmail = email.trim();
    if (!isStrictValidEmail(trimmedEmail)) {
      setEmailError(
        "Please enter a valid email address (for example, name@example.com).",
      );
      return;
    }

    const typo = suggestEmailTypo(trimmedEmail);
    if (typo) {
      setEmailSuggestion(typo);
    }

    if (!passwordIsValid) {
      setPasswordError("Meet all password requirements before continuing.");
      return;
    }

    if (password !== confirmPassword) {
      setPasswordError("Passwords do not match. Please re-enter them.");
      return;
    }

    const parsedBudget = budget.trim() === "" ? null : Number(budget.trim());
    if (
      parsedBudget !== null &&
      (!Number.isInteger(parsedBudget) || parsedBudget <= 0)
    ) {
      setError("Default budget must be a positive whole number.");
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch<{
        user: AuthUser;
        profile: Profile;
        token: string;
      }>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          email: trimmedEmail,
          password,
          city,
          address,
          ...(pinLat !== null && pinLng !== null
            ? { lat: pinLat, lng: pinLng }
            : {}),
          diet: dietFromFoodTypes(foodTypes),
          food_types: foodTypes,
          allergens,
          default_budget: parsedBudget,
        }),
      });
      setAuth(res.token, res.user, res.profile);
      router.push("/");
    } catch (err) {
      const typed = err as Error & {
        status?: number;
        code?: string;
        suggestion?: string;
      };
      if (typed.code === "EMAIL_EXISTS" || typed.status === 409) {
        setEmailError(
          "An account with this email already exists. Try logging in instead.",
        );
      } else if (typed.code === "INVALID_EMAIL_DOMAIN") {
        setEmailError(
          typed.message || "That email domain cannot receive mail.",
        );
        if (typed.suggestion) {
          setEmailSuggestion(typed.suggestion);
        }
      } else if (
        typed.code === "VALIDATION_ERROR" &&
        typed.message?.toLowerCase().includes("password")
      ) {
        setPasswordError(typed.message);
      } else if (
        typed.message &&
        typed.message.toLowerCase().includes("email")
      ) {
        setEmailError(typed.message);
      } else {
        setError(typed.message || "Could not create account.");
      }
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

        <form
          method="post"
          onSubmit={handleSubmit}
          style={{ display: "grid", gap: "0.85rem" }}
          noValidate
        >
          <div className="field">
            <label htmlFor="signup-email">Email</label>
            <input
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              className="input"
              required
              aria-invalid={Boolean(emailError)}
              value={email}
              onChange={(e) => {
                const next = e.target.value;
                setEmail(next);
                if (emailError) setEmailError(null);
                setEmailSuggestion(suggestEmailTypo(next));
              }}
              onBlur={() => {
                setEmailSuggestion(suggestEmailTypo(email));
              }}
              placeholder="you@example.com"
            />
            {emailSuggestion && (
              <div className="email-typo-hint" role="status">
                <span>Did you mean {emailSuggestion}?</span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setEmail(emailSuggestion);
                    setEmailSuggestion(null);
                    setEmailError(null);
                  }}
                >
                  Use this
                </button>
              </div>
            )}
            {emailError && (
              <span role="alert" className="field-error">
                {emailError}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="signup-password">Password</label>
            <PasswordInput
              id="signup-password"
              name="password"
              autoComplete="new-password"
              minLength={8}
              ariaDescribedBy="signup-password-requirements"
              invalid={Boolean(passwordError)}
              value={password}
              onChange={(val) => {
                setPassword(val);
                if (passwordError) setPasswordError(null);
              }}
              placeholder="Create a strong password"
            />
            <ul id="signup-password-requirements" className="password-requirements" aria-label="Password requirements" aria-live="polite">
              {passwordRequirements.map((requirement) => (
                <li className={`password-requirement ${requirement.met ? "is-met" : ""}`} key={requirement.id}>
                  <span aria-hidden="true">{requirement.met ? "✓" : "○"}</span>
                  {requirement.label}
                </li>
              ))}
            </ul>
          </div>

          <div className="field">
            <label htmlFor="signup-confirm-password">Confirm password</label>
            <PasswordInput
              id="signup-confirm-password"
              name="confirmPassword"
              autoComplete="new-password"
              minLength={8}
              value={confirmPassword}
              onChange={(val) => {
                setConfirmPassword(val);
                if (passwordError) setPasswordError(null);
              }}
              placeholder="Re-enter your password"
            />
            {passwordError && (
              <span role="alert" className="field-error">
                {passwordError}
              </span>
            )}
          </div>

          <div className="field">
            <label htmlFor="signup-city">City</label>
            <select
              id="signup-city"
              name="city"
              className="select"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setPinLat(null);
                setPinLng(null);
              }}
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <FoodTypeSelector value={foodTypes} onChange={setFoodTypes} />

          <div className="field">
            <label htmlFor="signup-address">Delivery address</label>
            <input
              id="signup-address"
              name="street-address"
              type="text"
              autoComplete="street-address"
              className="input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Flat, street, landmark"
            />
          </div>

          <LocationPicker
            city={city}
            lat={pinLat}
            lng={pinLng}
            onChange={({ lat, lng }) => {
              setPinLat(lat);
              setPinLng(lng);
            }}
          />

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
              name="defaultBudget"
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
