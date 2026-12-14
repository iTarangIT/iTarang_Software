import { describe, expect, it } from "vitest";
import { evaluateMotion, motionGate, UNAVAILABLE, type GpsFix } from "../motion-rules";

const now = new Date("2026-12-14T10:00:00Z");
/** metres north of a fixed point, `min` minutes ago. */
const fix = (min: number, metres = 0, speed: number | null = 0): GpsFix => ({ at: new Date(now.getTime() - min * 60_000), lat: 28.6 + metres / 111_195, lon: 77.2, speed_kph: speed });
const run = (...f: GpsFix[]) => evaluateMotion(f, now);

describe("battery data must be 15 min fresh", () => {
  it("accepts exactly 15 min, refuses anything older", () => {
    expect(run(fix(15), fix(30)).status).toBe("stopped");
    expect(run(fix(15.1), fix(30.1)).status).toBe("stale");
    expect(run(fix(60 * 24 * 5)).status).toBe("stale");
  });
  it("no fixes, null island and future-stamped fixes are not data", () => {
    expect(run().status).toBe("no_data");
    expect(run({ at: now, lat: 0, lon: 0, speed_kph: 0 }).status).toBe("no_data");
    expect(run(fix(-600)).status).toBe("no_data");
    expect(run(fix(-600), fix(40)).status).toBe("stale");
  });
});

describe("vehicle must have stood still for 15 min", () => {
  it("exactly 15 min is enough, less is not", () => {
    expect(run(fix(0), fix(8), fix(15))).toMatchObject({ status: "stopped", stopped_min: 15 });
    expect(run(fix(0), fix(8), fix(14)).status).toBe("unconfirmed");
  });
  it("GPS wobble and a small non-zero speed are still standing", () => {
    expect(run(fix(1, 10, 2.4), fix(9, 45, 3), fix(18, 0, 1)).status).toBe("stopped");
  });
  it("moved within the window → running, even when speed says 0", () => {
    expect(run(fix(1), fix(9), fix(16, 600)).status).toBe("running");
  });
  it("there-and-back inside the window is not standing", () => {
    expect(run(fix(1), fix(9, 800), fix(18)).status).toBe("running");
  });
  it("just pulling away → running although still inside the radius", () => {
    expect(run(fix(0, 40, 18), fix(10), fix(20)).status).toBe("running");
  });
  it("arrived 20 min ago and parked → stopped", () => {
    expect(run(fix(1), fix(10), fix(21), fix(25, 3000, 22))).toMatchObject({ status: "stopped", stopped_min: 20 });
  });
  it("a long silence between two fixes proves nothing", () => {
    expect(run(fix(1), fix(50)).status).toBe("unconfirmed");
  });
  it("order and repeated fixes do not matter", () => {
    expect(run(fix(16), fix(0), fix(0), fix(8), fix(16)).status).toBe("stopped");
  });
});

describe("what the Sales Head may do", () => {
  const stopped = run(fix(1), fix(17));
  const running = run(fix(0, 0, 25), fix(8, 900, 20));
  const stale = run(fix(40));
  it("switch off only when stopped", () => {
    expect(motionGate("off", stopped).allowed).toBe(true);
    for (const v of [running, stale, run(), run(fix(1)), UNAVAILABLE]) expect(motionGate("off", v).allowed).toBe(false);
  });
  it("switch on is refused only while running", () => {
    expect(motionGate("on", running).allowed).toBe(false);
    for (const v of [stopped, stale, run(), run(fix(1)), UNAVAILABLE]) expect(motionGate("on", v).allowed).toBe(true);
  });
  it("says why", () => {
    expect(motionGate("off", running).message).toMatch(/running.*25 km\/h/);
    expect(motionGate("off", stale).message).toMatch(/last 15 min.*40 min ago/);
  });
});
