import crypto from "node:crypto";

export interface CartHashItem {
  dish_id: string;
  quantity: number;
  unit_price: number;
}

export function computeCartHash(
  restaurantId: string,
  items: CartHashItem[],
): string {
  const canonical = [...items]
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((item) => `${item.dish_id}:${item.quantity}:${item.unit_price}`)
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${restaurantId}::${canonical}`)
    .digest("hex");
}
