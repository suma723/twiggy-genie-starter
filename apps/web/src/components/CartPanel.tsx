"use client";

import type { CartData } from "../lib/api";

interface CartPanelProps {
  cart: CartData | null;
  busy: boolean;
  onSetQuantity: (dishId: string, quantity: number) => void;
  onPreviewRequest: () => void;
}

export function CartPanel({
  cart,
  busy,
  onSetQuantity,
  onPreviewRequest,
}: CartPanelProps) {
  const items = cart?.items ?? [];

  return (
    <aside className="card" aria-label="Live cart">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "0.75rem",
        }}
      >
        <h2 style={{ fontSize: "1.1rem" }}>Your cart</h2>
        {cart && cart.eta_minutes !== null && (
          <span className="badge badge-orange">ETA {cart.eta_minutes} min</span>
        )}
      </div>

      {cart?.restaurant && (
        <p className="muted" style={{ margin: "0 0 0.65rem", fontSize: "0.86rem" }}>
          From <strong>{cart.restaurant.name}</strong> ({cart.restaurant.cuisine})
        </p>
      )}

      {cart && cart.excluded_allergens.length > 0 && (
        <div
          className="alert-warning"
          style={{ marginBottom: "0.75rem", fontSize: "0.8rem" }}
        >
          Avoiding in this cart: {cart.excluded_allergens.join(", ")}
        </div>
      )}

      {items.length === 0 ? (
        <p className="muted" style={{ margin: "0.5rem 0 0", fontSize: "0.9rem" }}>
          Your cart is empty. Ask Genie for something tasty!
        </p>
      ) : (
        <>
          <ul
            style={{
              listStyle: "none",
              padding: 0,
              margin: "0 0 0.85rem",
              display: "grid",
              gap: "0.6rem",
            }}
          >
            {items.map((item) => (
              <li
                key={item.dish_id}
                style={{
                  borderBottom: "1px solid var(--border)",
                  paddingBottom: "0.55rem",
                  display: "grid",
                  gap: "0.3rem",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "0.5rem",
                    fontSize: "0.9rem",
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{item.name}</span>
                  <span>₹{item.line_total}</span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: "0.8rem",
                  }}
                >
                  <span className="muted">₹{item.unit_price} each</span>
                  <div style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busy}
                      onClick={() =>
                        onSetQuantity(item.dish_id, Math.max(0, item.quantity - 1))
                      }
                      aria-label={`Decrease quantity of ${item.name}`}
                    >
                      −
                    </button>
                    <span style={{ minWidth: 20, textAlign: "center" }}>
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busy || item.quantity >= 50}
                      onClick={() =>
                        onSetQuantity(item.dish_id, Math.min(50, item.quantity + 1))
                      }
                      aria-label={`Increase quantity of ${item.name}`}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busy}
                      onClick={() => onSetQuantity(item.dish_id, 0)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontWeight: 700,
              fontSize: "1rem",
              marginBottom: "0.75rem",
            }}
          >
            <span>Total</span>
            <span>₹{cart?.total ?? 0}</span>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: "100%" }}
            disabled={busy}
            onClick={onPreviewRequest}
          >
            Ask Genie to preview order
          </button>
        </>
      )}
    </aside>
  );
}
