"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  apiFetch,
  shortOrderNumber,
  type OrderSummary,
} from "../../lib/api";
import { useSession } from "../../lib/session";

function statusBadgeClass(status: OrderSummary["status"]): string {
  switch (status) {
    case "DELIVERED":
      return "badge badge-green";
    case "CANCELLED":
      return "badge badge-red";
    case "PLACED":
    case "ACCEPTED":
      return "badge badge-orange";
    default:
      return "badge badge-yellow";
  }
}

export default function OrdersPage() {
  const router = useRouter();
  const { ready, token } = useSession();

  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (ready && !token) {
      router.replace("/login");
    }
  }, [ready, token, router]);

  const loadOrders = useCallback(async () => {
    if (!token) return;
    try {
      const res = await apiFetch<{ orders: OrderSummary[] }>("/api/orders", {
        token,
      });
      setOrders(res.orders);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load orders.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void loadOrders();
    const id = window.setInterval(() => void loadOrders(), 15_000);
    return () => window.clearInterval(id);
  }, [token, loadOrders]);

  async function handleCancel(orderId: string) {
    if (!token) return;
    setBusyId(orderId);
    setError(null);
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        token,
      });
      await loadOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order.");
    } finally {
      setBusyId(null);
    }
  }

  if (!ready || !token) {
    return (
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>
          Loading orders...
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: "1rem", maxWidth: 820, margin: "0 auto" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem",
        }}
      >
        <h1 style={{ fontSize: "1.55rem" }}>Your orders</h1>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => void loadOrders()}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Fetching your orders...
          </p>
        </div>
      ) : orders.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No orders yet. Start a chat with Genie to place your first order!
          </p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "0.85rem" }}>
          {orders.map((order) => {
            const canCancel =
              order.status === "PLACED" || order.status === "ACCEPTED";
            return (
              <article
                key={order.order_id}
                className="card"
                style={{ display: "grid", gap: "0.5rem" }}
              >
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
                    <h2 style={{ fontSize: "1.08rem" }}>
                      {shortOrderNumber(order.order_id)} — {order.restaurant_name}
                    </h2>
                    <span className="muted" style={{ fontSize: "0.8rem" }}>
                      {new Date(order.placed_at).toLocaleString()} · ETA{" "}
                      {order.eta_minutes} min
                    </span>
                  </div>
                  <span className={statusBadgeClass(order.status)}>
                    {order.status.replace(/_/g, " ")}
                  </span>
                </div>

                <ul style={{ margin: "0.2rem 0", paddingLeft: "1.15rem", fontSize: "0.9rem" }}>
                  {order.items.map((item) => (
                    <li key={item.dish_id}>
                      {item.quantity} × {item.name} — ₹{item.line_total}
                    </li>
                  ))}
                </ul>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingTop: "0.4rem",
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <strong>Total: ₹{order.total}</strong>
                  {canCancel && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === order.order_id}
                      onClick={() => void handleCancel(order.order_id)}
                    >
                      {busyId === order.order_id ? "Cancelling..." : "Cancel order"}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
