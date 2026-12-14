/**
 * One spelling for a stock serial number (battery or charger).
 *
 * "tk-51105-03bz-187801" and "TK-51105-03BZ-187801" are the same battery, but
 * the unique index on inventory.serial_number compares letters exactly. So every
 * stock upload saves the serial in capitals, and looks for an existing one with
 * inventorySerialKey, which also finds older rows saved in another spelling.
 */
import { sql } from "drizzle-orm";
import { inventory } from "@/lib/db/schema";

/** The serial as it is saved and compared. Empty string when there is none. */
export function stockSerial(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase();
}

/** inventory.serial_number in the same spelling, for WHERE clauses. */
export const inventorySerialKey = sql<string>`upper(trim(${inventory.serial_number}))`;
