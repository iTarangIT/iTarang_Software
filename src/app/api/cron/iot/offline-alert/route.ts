/**
 * Cron: battery offline > 24 h alert — one email to the fixed list
 * (IOT_OFFLINE_ALERT_EMAILS, default sanchit / anirudh / care.itarang / it) and
 * one bell to every ceo, sales_head and admin. Each battery once per offline
 * spell (see src/lib/iot/offline-alert.ts). ?dry=1 computes without sending.
 *
 * VPS crontab (hourly):
 *   7 * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" \
 *     http://127.0.0.1:3002/api/cron/iot/offline-alert >> /var/log/itarang-cron.log 2>&1
 */
import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorised } from "@/lib/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function run(req: NextRequest) {
  if (!isCronAuthorised(req)) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  const url = new URL(req.url);
  const nowParam = url.searchParams.get("now");
  const now = nowParam ? new Date(nowParam) : new Date();
  if (Number.isNaN(now.getTime())) return NextResponse.json({ ok: false, error: "invalid `now`" }, { status: 400 });
  try {
    const { runBatteryOfflineAlert } = await import("@/lib/iot/offline-alert");
    const result = await runBatteryOfflineAlert({ now, dry: url.searchParams.get("dry") === "1" });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[cron/iot/offline-alert] failed:", msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
