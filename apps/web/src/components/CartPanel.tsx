"use client";

import type { CartData } from "../lib/api";
import { VegDot } from "./VegDot";

interface CartPanelProps {
  cart: CartData | null;
  busy: boolean;
  open?: boolean;
  onClose?: () => void;
  onSetQuantity: (dishId: string, quantity: number) => void;
  onPreviewRequest: () => void;
}

export function CartPanel({
  cart,
  busy,
  open = false,
  onClose,
  onSetQuantity,
  onPreviewRequest,
}: CartPanelProps) {
  const items = cart?.items ?? [];

  return (
    <aside
      className={`chat-cart-panel ${open ? "is-open" : ""}`}
      aria-label="Live cart"
    >
      <div className="cart-panel-header">
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <h2 style={{ fontSize: "1.08rem" }}>Your cart</h2>
          {cart && cart.eta_minutes !== null && (
            <span className="badge badge-orange">ETA {cart.eta_minutes} min</span>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            className="btn btn-outline btn-sm cart-close-btn"
            onClick={onClose}
            aria-label="Close cart"
          >
            Close
          </button>
        )}
      </div>

      <div className="cart-panel-meta">
        {cart?.restaurant && (
          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            From <strong>{cart.restaurant.name}</strong> ({cart.restaurant.cuisine})
          </p>
        )}

        {cart && cart.excluded_allergens.length > 0 && (
          <div className="alert-warning" style={{ fontSize: "0.8rem", padding: "0.55rem 0.7rem" }}>
            Avoiding in this cart: {cart.excluded_allergens.join(", ")}
          </div>
        )}
      </div>

      <div className="cart-panel-body">
        {items.length === 0 ? (
          <div className="cart-empty">
            <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
              Your cart is empty. Ask Genie for something tasty!
            </p>
          </div>
        ) : (
          <ul
            style={{
              listStyle: "none",
              padding: 0,
              margin: 0,
              display: "grid",
              gap: "0.7rem",
            }}
          >
            {items.map((item) => (
              <li
                key={item.dish_id}
                style={{
                  borderBottom: "1px solid var(--border)",
                  paddingBottom: "0.65rem",
                  display: "grid",
                  gap: "0.35rem",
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
                  <span style={{ fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
                    <VegDot vegType={item.veg_type} />
                    <span>{item.name}</span>
                  </span>
                  <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                    ₹{item.line_total}
                  </span>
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
        )}
      </div>

      <div className="cart-panel-footer">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontWeight: 700,
            fontSize: "1.02rem",
          }}
        >
          <span>Total</span>
          <span>₹{cart?.total ?? 0}</span>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          style={{ width: "100%" }}
          disabled={busy || items.length === 0}
          onClick={onPreviewRequest}
        >
          Ask Genie to preview order
        </button>
      </div>
    </aside>
  );
}
