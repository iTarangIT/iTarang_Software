import { describe, expect, it } from "vitest";
import { stockSerial } from "../serial";

describe("stockSerial", () => {
  it("treats capital and small letters, and edge spaces, as the same serial", () => {
    expect(stockSerial("tk-51105-03bz-187801")).toBe("TK-51105-03BZ-187801");
    expect(stockSerial("  Tk-51105-03Bz-187801 ")).toBe(stockSerial("TK-51105-03BZ-187801"));
  });
  it("keeps different serials different and empties empty", () => {
    expect(stockSerial("TK-1")).not.toBe(stockSerial("TK-11"));
    expect([stockSerial(null), stockSerial(undefined), stockSerial("  ")]).toEqual(["", "", ""]);
    expect(stockSerial(187801)).toBe("187801");
  });
});
