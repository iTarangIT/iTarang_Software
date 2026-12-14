/**
 * Battery offline alert — the pure rules (no I/O), so they can be unit-tested.
 *
 * A battery is "offline" when its last GPS report in the IoT DB
 * (vehicle_state.last_gps_at) is older than OFFLINE_HOURS. Each battery is
 * alerted ONCE per offline spell: it is alerted again only after it has come
 * back (a report newer than the last alert) and then gone quiet for 24 h again.
 */

export const OFFLINE_HOURS = 24;

/** Fixed list asked for on 14 Dec 2026. Override with IOT_OFFLINE_ALERT_EMAILS (comma-separated). */
export const DEFAULT_ALERT_EMAILS = [
  "sanchit@itarang.com",
  "anirudh@itarang.com",
  "care.itarang@gmail.com",
  "it@itarang.com",
];

export const BELL_ROLES = ["ceo", "sales_head", "admin"] as const;

export interface VehicleSeen {
  vehicleno: string;
  last_gps_at: Date | null;
}

export interface OfflineBattery {
  vehicleno: string;
  last_gps_at: Date | null;
  /** Whole hours since the last report; null when the battery never reported. */
  hours_offline: number | null;
}

export function alertRecipients(env: string | undefined = process.env.IOT_OFFLINE_ALERT_EMAILS): string[] {
  const list = (env ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
  return list.length ? [...new Set(list)] : DEFAULT_ALERT_EMAILS;
}

/**
 * Batteries offline > OFFLINE_HOURS that have not been alerted for this spell.
 * `alertedAt` = when each battery was last included in an alert.
 */
export function pickNewlyOffline(
  states: VehicleSeen[],
  alertedAt: Map<string, Date>,
  now: Date,
  hours = OFFLINE_HOURS,
): OfflineBattery[] {
  const cutoff = now.getTime() - hours * 3_600_000;
  const out: OfflineBattery[] = [];
  for (const s of states) {
    if (!s.vehicleno) continue;
    const seen = s.last_gps_at ? s.last_gps_at.getTime() : null;
    if (seen != null && seen >= cutoff) continue; // online
    const alerted = alertedAt.get(s.vehicleno);
    // Already told about this spell: alerted after its last report (or ever, if it never reported).
    if (alerted && (seen == null || alerted.getTime() > seen)) continue;
    out.push({
      vehicleno: s.vehicleno,
      last_gps_at: s.last_gps_at,
      hours_offline: seen == null ? null : Math.floor((now.getTime() - seen) / 3_600_000),
    });
  }
  // Longest offline first; never-reported last.
  return out.sort((a, b) => (b.hours_offline ?? -1) - (a.hours_offline ?? -1));
}

/**
 * Most of the fleet going quiet at once is a data-feed problem (the poller
 * stalled, as on 9 Dec 2026), not hundreds of dead batteries.
 */
export function feedOutage(states: VehicleSeen[], now: Date, hours = OFFLINE_HOURS) {
  const cutoff = now.getTime() - hours * 3_600_000;
  const reporting = states.filter((s) => s.last_gps_at && s.last_gps_at.getTime() >= cutoff).length;
  const total = states.length;
  const offline = total - reporting;
  const lastAny = states.reduce<Date | null>((m, s) => (s.last_gps_at && (!m || s.last_gps_at > m) ? s.last_gps_at : m), null);
  return { total, offline, reporting, last_any: lastAny, likely: total >= 20 && offline / total >= 0.5 };
}

export function offlineFor(hours: number | null): string {
  if (hours == null) return "never reported";
  if (hours < 48) return `${hours} h`;
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  return h ? `${d} d ${h} h` : `${d} d`;
}
