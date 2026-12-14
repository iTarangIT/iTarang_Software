/**
 * 15-minute battery rule for switching a battery off / on. PURE — no I/O.
 *
 *   switch OFF (immobilise): only when the battery reported within the last
 *     15 min AND the vehicle has been standing still for 15 min or more. No
 *     data, old data or an unreadable feed → the command must not go out.
 *   switch ON (mobilise): refused only while the vehicle is known to be moving.
 *     Missing data does not refuse it — a customer who has paid must not stay
 *     switched off because the tracker is quiet.
 *
 * "Standing still" is decided by POSITION, not by speed = 0: this fleet's
 * trackers almost never report a clean zero (see lib/telemetry/geo-math.ts), so
 * the same 100 m parked radius is used here. Fixes are stored every ~8–14 min,
 * so a gap of up to 30 min between two fixes at one place counts as standing;
 * anything longer proves nothing.
 */
import { DWELL_RADIUS_M, haversineM } from "@/lib/telemetry/geo-math";

export const DATA_MAX_AGE_MIN = 15;
export const STOPPED_MIN = 15;
export const MAX_FIX_GAP_MIN = 30;
/** A newest fix at this speed or more = driving, even if still inside the parked radius. */
export const RUNNING_SPEED_KPH = 10;
/** A fix stamped further ahead than this is a bad device clock, not a fresh report. */
const MAX_FUTURE_MIN = 2;

export interface GpsFix {
  at: Date;
  lat: number | null;
  lon: number | null;
  speed_kph: number | null;
}

export type MotionStatus =
  | "stopped" // fresh, and still for 15 min or more
  | "running" // fresh, and moving now or moved within the last 15 min
  | "unconfirmed" // fresh, but too few fixes to prove 15 min of standing
  | "stale" // last report older than 15 min
  | "no_data" // never reported / not found
  | "unavailable"; // the telemetry feed could not be read

export interface MotionVerdict {
  status: MotionStatus;
  last_report_at: string | null;
  data_age_min: number | null;
  stopped_min: number | null;
  speed_kph: number | null;
}

const MIN = 60_000;
const none = (status: MotionStatus): MotionVerdict => ({ status, last_report_at: null, data_age_min: null, stopped_min: null, speed_kph: null });
export const UNAVAILABLE: MotionVerdict = none("unavailable");

const placed = (f: GpsFix): f is GpsFix & { lat: number; lon: number } =>
  f.lat != null && f.lon != null && Number.isFinite(f.lat) && Number.isFinite(f.lon) && !(f.lat === 0 && f.lon === 0) && Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180;

export function evaluateMotion(fixes: GpsFix[], now: Date): MotionVerdict {
  const rows = fixes
    .filter(placed)
    .filter((f) => Number.isFinite(f.at.getTime()) && f.at.getTime() <= now.getTime() + MAX_FUTURE_MIN * MIN)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const last = rows[0];
  if (!last) return none("no_data");
  const ageMs = Math.max(0, now.getTime() - last.at.getTime());
  const base = { last_report_at: last.at.toISOString(), data_age_min: Math.floor(ageMs / MIN), speed_kph: last.speed_kph };
  if (ageMs > DATA_MAX_AGE_MIN * MIN) return { ...base, status: "stale", stopped_min: null };
  if (last.speed_kph != null && last.speed_kph >= RUNNING_SPEED_KPH) return { ...base, status: "running", stopped_min: 0 };

  // Walk back while every fix stays at the newest fix's place.
  let since = last.at.getTime();
  let moved = false;
  for (const f of rows.slice(1)) {
    if (since - f.at.getTime() > MAX_FIX_GAP_MIN * MIN) break;
    if (haversineM(last.lat, last.lon, f.lat, f.lon) >= DWELL_RADIUS_M) {
      moved = true;
      break;
    }
    since = f.at.getTime();
  }
  const stillMs = last.at.getTime() - since;
  const stopped_min = Math.floor(stillMs / MIN);
  if (stillMs >= STOPPED_MIN * MIN) return { ...base, status: "stopped", stopped_min };
  return { ...base, status: moved ? "running" : "unconfirmed", stopped_min };
}

export interface MotionGate {
  allowed: boolean;
  /** Why it is refused, or what was checked when it is allowed. */
  message: string;
}

const ago = (min: number | null) => (min == null ? "unknown" : min < 60 ? `${min} min ago` : min < 2880 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} days ago`);

export function motionGate(type: "off" | "on", v: MotionVerdict): MotionGate {
  if (v.status === "running") {
    const why = v.speed_kph != null && v.speed_kph >= RUNNING_SPEED_KPH ? `moving at ${Math.round(v.speed_kph)} km/h` : `moved within the last ${STOPPED_MIN} min`;
    return { allowed: false, message: `The vehicle is running (${why}). The battery cannot be switched ${type} until it has been stopped for ${STOPPED_MIN} min.` };
  }
  if (v.status === "stopped") return { allowed: true, message: `Vehicle stopped for ${v.stopped_min} min or more; last report ${ago(v.data_age_min)}.` };
  if (type === "on") return { allowed: true, message: "The vehicle is not reported as running." };
  switch (v.status) {
    case "stale":
      return { allowed: false, message: `No battery data in the last ${DATA_MAX_AGE_MIN} min (last report ${ago(v.data_age_min)}). The battery cannot be switched off on old data.` };
    case "unconfirmed":
      return { allowed: false, message: `The vehicle is not yet confirmed as stopped for ${STOPPED_MIN} min. Try again in a few minutes.` };
    case "no_data":
      return { allowed: false, message: "No live data is received for this battery, so it cannot be switched off." };
    default:
      return { allowed: false, message: "Live battery data could not be read, so the battery cannot be switched off. Try again in a few minutes." };
  }
}
