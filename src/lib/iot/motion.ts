/**
 * Reads the GPS fixes behind the 15-minute battery rule (motion-rules.ts) from
 * the IoT DB. Never throws: a missing URL, timeout or query error comes back as
 * "unavailable", which refuses a switch-off.
 */
import { evaluateMotion, UNAVAILABLE, type GpsFix, type MotionVerdict } from "./motion-rules";

const HISTORY_HOURS = 3;
const TIMEOUT_MS = 10_000;

const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

type Row = { vehicleno: string; at: string | Date | null; lat: unknown; lon: unknown; speed_kph: unknown; now: string | Date };

async function readFixes(keys: string[]): Promise<{ byVehicle: Map<string, GpsFix[]>; now: Date }> {
  const { getIotSql } = await import("@/lib/db/iot");
  const iot = getIotSql();
  // The DB clock, not this server's: the 15 min must not move with clock skew.
  const rows = await iot<Row[]>`
    SELECT vehicleno, last_gps_at AS at, lat, lon, speed_kph, now() AS now
    FROM vehicle_state WHERE vehicleno = ANY(${keys})
    UNION ALL
    SELECT vehicleno, time AS at, lat, lon, speed_kph, now() AS now
    FROM telemetry_gps
    WHERE vehicleno = ANY(${keys}) AND time > now() - ${`${HISTORY_HOURS} hours`}::interval
  `;
  const byVehicle = new Map<string, GpsFix[]>();
  for (const r of rows) {
    const list = byVehicle.get(r.vehicleno) ?? [];
    if (r.at) list.push({ at: new Date(r.at), lat: num(r.lat), lon: num(r.lon), speed_kph: num(r.speed_kph) });
    byVehicle.set(r.vehicleno, list);
  }
  return { byVehicle, now: rows[0] ? new Date(rows[0].now) : new Date() };
}

/**
 * One verdict per battery. Each battery is given as its possible IoT names in
 * order of trust (serial, vehicle number, device id); the first one the IoT DB
 * knows is used.
 */
export async function readMotion(batteries: Array<Array<string | null | undefined>>): Promise<MotionVerdict[]> {
  const names = batteries.map((b) => b.map((k) => k?.trim()).filter((k): k is string => !!k));
  const keys = [...new Set(names.flat())];
  if (!keys.length) return names.map(() => evaluateMotion([], new Date()));
  if (!process.env.IOT_DATABASE_URL) return names.map(() => UNAVAILABLE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { byVehicle, now } = await Promise.race([
      readFixes(keys),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
      }),
    ]);
    return names.map((ks) => {
      const key = ks.find((k) => byVehicle.has(k));
      return evaluateMotion(key ? byVehicle.get(key)! : [], now);
    });
  } catch (err) {
    console.warn("[iot/motion] telemetry read failed:", err instanceof Error ? err.message : err);
    return names.map(() => UNAVAILABLE);
  } finally {
    clearTimeout(timer);
  }
}
