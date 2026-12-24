const EARTH_RADIUS_KM = 6371;
export const DEFAULT_TRAVEL_SPEED_KMH = 20;

export function resolveTravelSpeedKmh(override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return override;
  }
  const envVal = Number(process.env.TRAVEL_SPEED_KMH);
  if (Number.isFinite(envVal) && envVal > 0) {
    return envVal;
  }
  return DEFAULT_TRAVEL_SPEED_KMH;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function calculateTravelMinutes(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  travelSpeedKmh: number = resolveTravelSpeedKmh(),
): number {
  const km = haversineDistanceKm(from.lat, from.lng, to.lat, to.lng);
  if (km <= 0) return 0;
  return Math.ceil((km / travelSpeedKmh) * 60);
}

export function calculateEtaMinutes(
  prepMinutes: number,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  travelSpeedKmh: number = resolveTravelSpeedKmh(),
): number {
  return prepMinutes + calculateTravelMinutes(from, to, travelSpeedKmh);
}
