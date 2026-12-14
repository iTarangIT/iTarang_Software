import { describe, expect, it } from "vitest";
import { alertRecipients, DEFAULT_ALERT_EMAILS, feedOutage, offlineFor, pickNewlyOffline } from "../offline-alert-rules";

const now = new Date("2026-12-14T12:00:00Z");
const h = (n: number) => new Date(now.getTime() - n * 3_600_000);

describe("pickNewlyOffline", () => {
  it("picks only batteries quiet for more than 24 h", () => {
    const out = pickNewlyOffline(
      [
        { vehicleno: "A", last_gps_at: h(2) },
        { vehicleno: "B", last_gps_at: h(25) },
        { vehicleno: "C", last_gps_at: h(120) },
      ],
      new Map(),
      now,
    );
    expect(out.map((o) => o.vehicleno)).toEqual(["C", "B"]);
    expect(out[0].hours_offline).toBe(120);
  });

  it("alerts once per offline spell", () => {
    const states = [{ vehicleno: "B", last_gps_at: h(30) }];
    // alerted 2 h ago, after its last report → skip
    expect(pickNewlyOffline(states, new Map([["B", h(2)]]), now)).toEqual([]);
    // alerted before its last report (it came back, then went quiet again) → alert again
    expect(pickNewlyOffline(states, new Map([["B", h(40)]]), now)).toHaveLength(1);
  });

  it("alerts a never-reported battery once, sorted last", () => {
    const states = [
      { vehicleno: "N", last_gps_at: null },
      { vehicleno: "B", last_gps_at: h(26) },
    ];
    const first = pickNewlyOffline(states, new Map(), now);
    expect(first.map((o) => o.vehicleno)).toEqual(["B", "N"]);
    expect(first[1].hours_offline).toBeNull();
    expect(pickNewlyOffline(states, new Map([["N", h(500)]]), now).map((o) => o.vehicleno)).toEqual(["B"]);
  });
});

describe("feedOutage", () => {
  it("flags most of the fleet going quiet at once", () => {
    const states = Array.from({ length: 30 }, (_, i) => ({ vehicleno: `V${i}`, last_gps_at: i < 5 ? h(1) : h(30) }));
    const f = feedOutage(states, now);
    expect(f).toMatchObject({ total: 30, offline: 25, reporting: 5, likely: true });
  });
  it("does not flag a handful of dead batteries", () => {
    const states = Array.from({ length: 30 }, (_, i) => ({ vehicleno: `V${i}`, last_gps_at: i < 25 ? h(1) : h(30) }));
    expect(feedOutage(states, now).likely).toBe(false);
  });
});

describe("helpers", () => {
  it("formats offline time", () => {
    expect(offlineFor(30)).toBe("30 h");
    expect(offlineFor(120)).toBe("5 d");
    expect(offlineFor(121)).toBe("5 d 1 h");
    expect(offlineFor(null)).toBe("never reported");
  });
  it("reads recipients from env, else the default four", () => {
    expect(alertRecipients(undefined)).toEqual(DEFAULT_ALERT_EMAILS);
    expect(alertRecipients("a@x.com, B@x.com;bad")).toEqual(["a@x.com", "b@x.com"]);
  });
});
