import type { PublicRestaurant } from "@twiggy/shared";

const IST_OFFSET_MINUTES = 5 * 60 + 30; // Asia/Kolkata is fixed UTC+05:30 (no DST)

export interface OpenHoursOptions {
  now?: Date;
  enforceOpenHours?: boolean;
}

export function resolveEnforceOpenHours(override?: boolean): boolean {
  if (override !== undefined) return override;
  const raw = process.env.ENFORCE_OPEN_HOURS?.trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "no") return false;
  return true;
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Invalid time format "${hhmm}". Expected HH:MM.`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error(`Out-of-range time "${hhmm}".`);
  }
  return hours * 60 + minutes;
}

export function getIstMinutesOfDay(date: Date): number {
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  return (utcMinutes + IST_OFFSET_MINUTES) % (24 * 60);
}

/**
 * Checks whether a HH:MM-HH:MM window includes the given minute of day.
 * Supports overnight windows where close <= open (e.g. 18:00-02:00).
 * Close minute is exclusive (02:00 is closed).
 */
export function isWithinOpenHours(openHours: string, date: Date): boolean {
  const parts = openHours.split("-");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return false;
  }
  const openMin = parseTimeToMinutes(parts[0]);
  const closeMin = parseTimeToMinutes(parts[1]);
  const currentMin = getIstMinutesOfDay(date);

  if (closeMin === openMin) {
    // 24-hour window
    return true;
  }
  if (closeMin > openMin) {
    return currentMin >= openMin && currentMin < closeMin;
  }
  // Overnight window (e.g. 18:00-02:00)
  return currentMin >= openMin || currentMin < closeMin;
}

/**
 * Determines if a restaurant can currently accept orders.
 * `restaurant.is_open === false` ALWAYS blocks, even if ENFORCE_OPEN_HOURS is false.
 */
export function isRestaurantOpen(
  restaurant: Pick<PublicRestaurant, "is_open" | "open_hours">,
  options: OpenHoursOptions = {},
): { open: boolean; reason?: "PERMANENTLY_CLOSED" | "OUTSIDE_HOURS" } {
  if (!restaurant.is_open) {
    return { open: false, reason: "PERMANENTLY_CLOSED" };
  }

  const enforce = resolveEnforceOpenHours(options.enforceOpenHours);
  if (!enforce) {
    return { open: true };
  }

  const now = options.now ?? new Date();
  if (!isWithinOpenHours(restaurant.open_hours, now)) {
    return { open: false, reason: "OUTSIDE_HOURS" };
  }

  return { open: true };
}
