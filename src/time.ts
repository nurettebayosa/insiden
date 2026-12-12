// Deadlines are legal times at the hospital, so pages and the agent show them in the hospital's own zone.

export const ZONES: Record<string, string> = { "Asia/Jakarta": "WIB", "Asia/Makassar": "WITA", "Asia/Jayapura": "WIT", UTC: "UTC" };
export const DEFAULT_ZONE = "Asia/Jakarta";

export function isZone(tz: string): boolean {
  return Object.hasOwn(ZONES, tz);
}

/** "13 Dec 2026, 20:26 WIB" */
export function stamp(d: Date, tz: string = DEFAULT_ZONE): string {
  const zone = isZone(tz) ? tz : DEFAULT_ZONE;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${parts} ${ZONES[zone]}`;
}
