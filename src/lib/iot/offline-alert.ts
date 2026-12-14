/**
 * Battery offline > 24 h alert (asked 14 Dec 2026, after every battery sat
 * "offline" for 5 days because the IoT pollers had stalled and nobody knew).
 *
 *   • reads every battery's last report from the IoT DB (vehicle_state)
 *   • picks the ones quiet > 24 h that were not alerted for this spell
 *   • ONE email listing them → DEFAULT_ALERT_EMAILS (or IOT_OFFLINE_ALERT_EMAILS)
 *   • ONE bell → every ceo / sales_head / admin login (type iot.battery_offline)
 *
 * The bell rows are also the memory: each carries data.vehicles, and a battery
 * already in a bell written after its last report is not alerted again. When
 * most of the fleet goes quiet at once the alert says so — that is a stalled
 * feed, and the email names the two restarts that fix it.
 *
 * Run hourly from cron (/api/cron/iot/offline-alert). ?dry=1 computes only.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email/mailer";
import { emit } from "@/lib/notifications/emit";
import { SYSTEM_PARTY } from "@/lib/notifications/provenance";
import {
  alertRecipients,
  BELL_ROLES,
  feedOutage,
  offlineFor,
  OFFLINE_HOURS,
  pickNewlyOffline,
  type OfflineBattery,
  type VehicleSeen,
} from "./offline-alert-rules";

export const OFFLINE_ALERT_TYPE = "iot.battery_offline";
const EMAIL_ROW_CAP = 150;

interface Owner {
  dealer: string | null;
  customer: string | null;
  file_no: string | null;
  place: string | null;
}

const rowsOf = <T,>(r: unknown): T[] => (Array.isArray(r) ? (r as T[]) : ((r as { rows?: T[] })?.rows ?? []));

async function lastReports(): Promise<VehicleSeen[]> {
  const { getIotSql } = await import("@/lib/db/iot");
  const iot = getIotSql();
  const rows = await iot<Array<{ vehicleno: string; last_gps_at: string | Date | null }>>`
    SELECT vehicleno, last_gps_at FROM vehicle_state WHERE vehicleno IS NOT NULL
  `;
  return rows.map((r) => ({ vehicleno: r.vehicleno, last_gps_at: r.last_gps_at ? new Date(r.last_gps_at) : null }));
}

/** When each battery was last included in an offline bell (the dedupe memory). */
async function alertedAt(): Promise<Map<string, Date>> {
  const res = await db.execute(sql`
    SELECT v, MAX(n.created_at) AS at
    FROM notifications n, jsonb_array_elements_text(COALESCE(n.data->'vehicles', '[]'::jsonb)) AS v
    WHERE n.type = ${OFFLINE_ALERT_TYPE} AND n.created_at > now() - interval '400 days'
    GROUP BY v
  `);
  const out = new Map<string, Date>();
  for (const r of rowsOf<{ v: string; at: string | Date }>(res)) out.set(r.v, new Date(r.at));
  return out;
}

/** Dealer / customer / Other Finance file for each battery, from the CRM DB. Best-effort. */
async function owners(serials: string[]): Promise<Map<string, Owner>> {
  const out = new Map<string, Owner>();
  if (!serials.length) return out;
  const list = sql.join(serials.map((s) => sql`${s}`), sql`, `);
  try {
    const dbm = await db.execute(sql`
      SELECT COALESCE(m.battery_serial, m.vehicle_number) AS k, m.customer_name, m.city, m.state,
             COALESCE(a.business_entity_name, m.dealer_id) AS dealer
      FROM device_battery_map m LEFT JOIN accounts a ON a.id = m.dealer_id
      WHERE m.battery_serial IN (${list}) OR m.vehicle_number IN (${list})
    `);
    for (const r of rowsOf<{ k: string; customer_name: string | null; city: string | null; state: string | null; dealer: string | null }>(dbm)) {
      out.set(r.k, { dealer: r.dealer, customer: r.customer_name, file_no: null, place: [r.city, r.state].filter(Boolean).join(", ") || null });
    }
  } catch (e) {
    console.warn("[iot/offline-alert] device_battery_map lookup failed:", e instanceof Error ? e.message : e);
  }
  try {
    const of = await db.execute(sql`
      SELECT p.battery_serial AS k, p.file_no, COALESCE(l.full_name, l.owner_name) AS customer,
             COALESCE(a.business_entity_name, p.dealer_code) AS dealer
      FROM other_finance_plans p
      LEFT JOIN leads l ON l.id = p.lead_id
      LEFT JOIN accounts a ON a.id = p.dealer_code
      WHERE p.battery_serial IN (${list}) AND p.status NOT IN ('cancelled', 'rejected')
    `);
    for (const r of rowsOf<{ k: string; file_no: string; customer: string | null; dealer: string | null }>(of)) {
      const prev = out.get(r.k);
      out.set(r.k, { dealer: r.dealer ?? prev?.dealer ?? null, customer: r.customer ?? prev?.customer ?? null, file_no: r.file_no, place: prev?.place ?? null });
    }
  } catch (e) {
    console.warn("[iot/offline-alert] other_finance_plans lookup failed:", e instanceof Error ? e.message : e);
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const ist = (d: Date | null) =>
  d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

function buildEmail(fresh: OfflineBattery[], own: Map<string, Owner>, outage: ReturnType<typeof feedOutage>, appUrl: string) {
  const subject = outage.likely
    ? `IoT feed problem: ${outage.offline} of ${outage.total} batteries offline > ${OFFLINE_HOURS} h`
    : `${fresh.length} ${fresh.length === 1 ? "battery" : "batteries"} offline for more than ${OFFLINE_HOURS} hours`;
  const outageNote = outage.likely
    ? `<p style="background:#fff4e5;border:1px solid #f5c98b;padding:10px;border-radius:6px">
<b>Most of the fleet has gone quiet at once (${outage.offline} of ${outage.total}; last report from any battery ${esc(ist(outage.last_any))} IST).</b>
That is almost always the data feed, not the batteries. Fix: AWS console → ECS (Mumbai) → cluster <b>itarang-iot</b> → service <b>poller</b> → Update ▸ <b>Force new deployment</b>;
and on the VPS <code>docker restart itarang_poller</code>.</p>`
    : "";
  const shown = fresh.slice(0, EMAIL_ROW_CAP);
  const rows = shown
    .map((b) => {
      const o = own.get(b.vehicleno);
      return `<tr><td>${esc(b.vehicleno)}</td><td>${esc(o?.customer ?? "—")}</td><td>${esc(o?.dealer ?? "—")}</td><td>${esc(o?.file_no ?? "—")}</td><td>${esc(o?.place ?? "—")}</td><td>${esc(ist(b.last_gps_at))}</td><td>${esc(offlineFor(b.hours_offline))}</td></tr>`;
    })
    .join("");
  const more = fresh.length > shown.length ? `<p>… and ${fresh.length - shown.length} more (see the Fleet page).</p>` : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">
<p>These batteries have not reported for more than ${OFFLINE_HOURS} hours. Each battery is listed once per offline spell; it is listed again only if it comes back and goes quiet again.</p>
${outageNote}
<table cellpadding="6" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#ddd;font-size:13px">
<tr style="background:#f3f4f6"><th align="left">Battery</th><th align="left">Customer</th><th align="left">Dealer</th><th align="left">OF file</th><th align="left">Place</th><th align="left">Last report (IST)</th><th align="left">Offline for</th></tr>
${rows}</table>${more}
<p>Fleet now: ${outage.reporting} of ${outage.total} batteries reported in the last ${OFFLINE_HOURS} h.
<a href="${appUrl}/ceo/intellicar?tab=fleet">Open the Fleet page</a></p>
<p style="color:#666;font-size:12px">Automatic alert from iTarang CRM.</p></div>`;
  const text = [
    `These batteries have not reported for more than ${OFFLINE_HOURS} hours.`,
    outage.likely ? `FEED PROBLEM LIKELY: ${outage.offline} of ${outage.total} offline. Restart ECS itarang-iot/poller (Force new deployment) and VPS itarang_poller.` : "",
    ...shown.map((b) => {
      const o = own.get(b.vehicleno);
      return `- ${b.vehicleno} | ${o?.customer ?? "—"} | ${o?.dealer ?? "—"} | last ${ist(b.last_gps_at)} | ${offlineFor(b.hours_offline)}`;
    }),
    fresh.length > shown.length ? `… and ${fresh.length - shown.length} more.` : "",
    `${appUrl}/ceo/intellicar?tab=fleet`,
  ]
    .filter(Boolean)
    .join("\n");
  return { subject, html, text };
}

export async function runBatteryOfflineAlert(opts: { now?: Date; dry?: boolean } = {}) {
  const now = opts.now ?? new Date();
  const states = await lastReports();
  const outage = feedOutage(states, now);
  const fresh = pickNewlyOffline(states, await alertedAt(), now);
  const recipients = alertRecipients();
  const summary = {
    checked: states.length,
    offline_total: outage.offline,
    feed_outage: outage.likely,
    new_offline: fresh.length,
    recipients,
    sample: fresh.slice(0, 10).map((b) => `${b.vehicleno} (${offlineFor(b.hours_offline)})`),
  };
  if (!fresh.length || opts.dry) return { ...summary, sent: false, dry: !!opts.dry };

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://crm.itarang.com").replace(/\/$/, "");
  const own = await owners(fresh.map((b) => b.vehicleno));

  // Bell first: its rows are what stop the next hourly run repeating these batteries.
  const title = outage.likely
    ? `IoT feed problem — ${outage.offline} of ${outage.total} batteries offline`
    : `${fresh.length} ${fresh.length === 1 ? "battery" : "batteries"} offline > ${OFFLINE_HOURS} h`;
  const names = fresh.slice(0, 5).map((b) => own.get(b.vehicleno)?.customer || b.vehicleno);
  const message = outage.likely
    ? `Most batteries stopped reporting at once (last report ${ist(outage.last_any)} IST) — the IoT poller has probably stalled. Restart ECS itarang-iot/poller and the VPS poller.`
    : `No report for more than ${OFFLINE_HOURS} hours: ${names.join(", ")}${fresh.length > names.length ? ` and ${fresh.length - names.length} more` : ""}. Details sent by email.`;
  await emit({
    type: OFFLINE_ALERT_TYPE,
    title,
    message,
    stage: "Battery telemetry",
    from: SYSTEM_PARTY,
    email: false, // the email goes once to the fixed list below
    data: { vehicles: fresh.map((b) => b.vehicleno), count: fresh.length, feed_outage: outage.likely },
    to: BELL_ROLES.map((role) => ({
      audience: { kind: "roles" as const, roles: [role] },
      as: SYSTEM_PARTY,
      href: role === "ceo" ? "/ceo/intellicar?tab=fleet" : null,
    })),
  });

  let emailed = false;
  let email_error: string | null = null;
  try {
    const mail = buildEmail(fresh, own, outage, appUrl);
    await sendEmail({ to: recipients, subject: mail.subject, html: mail.html, text: mail.text });
    emailed = true;
  } catch (e) {
    email_error = e instanceof Error ? e.message : String(e);
    console.error("[iot/offline-alert] email failed:", email_error);
  }
  return { ...summary, sent: true, emailed, email_error };
}
