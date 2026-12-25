export type Point = { id: string; captured_at: string; lat: number; lng: number; accuracy_m: number };

export const validPoint = (value: unknown, now = Date.now()): value is Point => {
  if (!value || typeof value !== "object") return false;
  const point = value as Partial<Point>;
  if (typeof point.id !== "string" || typeof point.captured_at !== "string") return false;
  const time = Date.parse(point.captured_at);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(point.id) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(point.captured_at) &&
    Number.isFinite(time) && time >= now - 31 * 86_400_000 && time <= now + 300_000 &&
    typeof point.lat === "number" && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90 &&
    typeof point.lng === "number" && Number.isFinite(point.lng) && Math.abs(point.lng) <= 180 &&
    typeof point.accuracy_m === "number" && Number.isFinite(point.accuracy_m) &&
    point.accuracy_m >= 0 && point.accuracy_m <= 1000;
};
