"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ALLERGENS,
  CITIES,
  CITY_BOUNDS,
  apiFetch,
  dietFromFoodTypes,
  foodTypesFromDiet,
  type ApiTokenMeta,
  type CityName,
  type FoodType,
  type Profile,
} from "../../lib/api";
import { FoodTypeSelector } from "../../components/FoodTypeSelector";
import { useSession } from "../../lib/session";

const LocationPicker = dynamic(
  () => import("../../components/LocationPicker").then((m) => m.LocationPicker),
  { ssr: false },
);

export default function ProfilePage() {
  const router = useRouter();
  const { ready, token, profile, refreshProfile } = useSession();

  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [pinLat, setPinLat] = useState<number | null>(null);
  const [pinLng, setPinLng] = useState<number | null>(null);
  const [foodTypes, setFoodTypes] = useState<FoodType[]>(["veg"]);
  const [allergens, setAllergens] = useState<string[]>([]);
  const [dislikesText, setDislikesText] = useState("");
  const [budget, setBudget] = useState("");
  const [suggestionsEnabled, setSuggestionsEnabled] = useState(true);

  const [tokens, setTokens] = useState<ApiTokenMeta[]>([]);
  const [newMcpToken, setNewMcpToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (ready && !token) {
      router.replace("/login");
    }
  }, [ready, token, router]);

  useEffect(() => {
    if (!profile) return;
    setCity(profile.city);
    setAddress(profile.address);
    setPinLat(profile.lat);
    setPinLng(profile.lng);
    setFoodTypes(
      profile.food_types && profile.food_types.length > 0
        ? profile.food_types
        : foodTypesFromDiet(profile.diet),
    );
    setAllergens(profile.allergens);
    setDislikesText(profile.dislikes.join(", "));
    setBudget(
      profile.default_budget !== null ? String(profile.default_budget) : "",
    );
    setSuggestionsEnabled(profile.suggestions_enabled);
  }, [profile]);

  const loadTokens = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ tokens: ApiTokenMeta[] }>(
        "/api/auth/tokens",
        { token },
      );
      setTokens(res.tokens);
    } catch {
      // ignore
    }
  }, [token]);

  useEffect(() => {
    if (token) void loadTokens();
  }, [token, loadTokens]);

  function toggleAllergen(a: string) {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a],
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setStatusMsg(null);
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

      const dislikes = dislikesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      await apiFetch<{ profile: Profile }>("/api/profile", {
        method: "PATCH",
        token,
        body: JSON.stringify({
          city,
          address,
          ...(pinLat !== null && pinLng !== null
            ? { lat: pinLat, lng: pinLng }
            : {}),
          diet: dietFromFoodTypes(foodTypes),
          food_types: foodTypes,
          allergens,
          dislikes,
          default_budget: parsedBudget,
          suggestions_enabled: suggestionsEnabled,
        }),
      });
      await refreshProfile();
      setStatusMsg("Profile saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateToken() {
    if (!token) return;
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string }>("/api/auth/tokens", {
        method: "POST",
        token,
        body: JSON.stringify({ expires_in_hours: 24 * 30 }),
      });
      setNewMcpToken(res.token);
      await loadTokens();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create MCP token.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeToken(id: string) {
    if (!token) return;
    setError(null);
    try {
      await apiFetch(`/api/auth/tokens/${id}`, {
        method: "DELETE",
        token,
      });
      await loadTokens();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not revoke token.",
      );
    }
  }

  if (!ready || !token || !profile) {
    return (
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>
          Loading profile...
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: "1rem", maxWidth: 720, margin: "0 auto" }}>
      <h1 style={{ fontSize: "1.55rem" }}>Your profile</h1>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}
      {statusMsg && <div className="alert-success">{statusMsg}</div>}

      <form
        onSubmit={handleSave}
        className="card"
        style={{ display: "grid", gap: "0.9rem" }}
      >
        <div className="field">
          <label htmlFor="profile-city">City</label>
          <select
            id="profile-city"
            className="select"
            value={city}
            onChange={(e) => {
              const nextCity = e.target.value;
              setCity(nextCity);
              const b = CITY_BOUNDS[nextCity as CityName];
              if (b) {
                setPinLat(b.centerLat);
                setPinLng(b.centerLng);
              }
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
          <label htmlFor="profile-address">Delivery address</label>
          <input
            id="profile-address"
            type="text"
            className="input"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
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
          <label htmlFor="profile-dislikes">Dislikes (comma-separated)</label>
          <input
            id="profile-dislikes"
            type="text"
            className="input"
            value={dislikesText}
            onChange={(e) => setDislikesText(e.target.value)}
            placeholder="e.g. mushroom, bitter gourd"
          />
        </div>

        <div className="field">
          <label htmlFor="profile-budget">Default budget (₹, optional)</label>
          <input
            id="profile-budget"
            type="number"
            min={1}
            className="input"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            placeholder="Leave empty for no default limit"
          />
        </div>

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            fontSize: "0.9rem",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={suggestionsEnabled}
            onChange={(e) => setSuggestionsEnabled(e.target.checked)}
          />
          Show weather-based suggestions when opening chat
        </label>

        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy}
          style={{ width: "fit-content" }}
        >
          {busy ? "Saving..." : "Save profile"}
        </button>
      </form>

      <section className="card" style={{ display: "grid", gap: "0.75rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
          }}
        >
          <div>
            <h2 style={{ fontSize: "1.15rem" }}>MCP bearer tokens</h2>
            <p className="muted" style={{ margin: "0.15rem 0 0", fontSize: "0.84rem" }}>
              Use a token in Claude Desktop, Cursor, or MCP Inspector at /mcp.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={busy}
            onClick={handleCreateToken}
          >
            Generate new token
          </button>
        </div>

        {newMcpToken && (
          <div className="alert-warning" style={{ display: "grid", gap: "0.4rem" }}>
            <strong>Copy your new MCP token now (shown only once):</strong>
            <code
              style={{
                wordBreak: "break-all",
                background: "var(--surface)",
                padding: "0.45rem 0.6rem",
                borderRadius: 6,
                border: "1px solid var(--border)",
              }}
            >
              {newMcpToken}
            </code>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ width: "fit-content" }}
              onClick={() => void navigator.clipboard?.writeText(newMcpToken)}
            >
              Copy token
            </button>
          </div>
        )}

        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.45rem" }}>
          {tokens.map((t) => (
            <li
              key={t.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.5rem 0.65rem",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: "0.84rem",
              }}
            >
              <span>
                Created {new Date(t.created_at).toLocaleDateString()}
                {t.expires_at
                  ? ` · expires ${new Date(t.expires_at).toLocaleDateString()}`
                  : ""}
              </span>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void handleRevokeToken(t.id)}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
