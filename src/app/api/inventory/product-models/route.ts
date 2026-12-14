import { eq } from "drizzle-orm";
import { requireAuth } from "@/lib/auth-utils";
import { errorResponse, successResponse, withErrorHandler } from "@/lib/api-utils";
import { db } from "@/lib/db";
import {
  productMasterBatteries,
  productMasterChargers,
  productMasterParaphernalia,
} from "@/lib/db/schema";
import { stockUploadMode } from "@/lib/inventory/stockUploadRules";

/**
 * Active Product Master models for the Add item form, for anyone who may add
 * stock (a dealer included). Only the columns the form shows: the admin Product
 * Master lists also carry the base price, which a dealer must not see.
 */
export const GET = withErrorHandler(async (req: Request) => {
  const user = await requireAuth();
  if (stockUploadMode(user.role) === "none") {
    return errorResponse("You cannot add stock.", 403);
  }

  const assetType = new URL(req.url).searchParams.get("assetType");

  if (assetType === "battery") {
    const t = productMasterBatteries;
    const items = await db
      .select({
        model_id: t.model_id,
        model_name: t.model_name,
        compatible_categories: t.compatible_categories,
        compatible_sub_categories: t.compatible_sub_categories,
        voltage_v: t.voltage_v,
        capacity_ah: t.capacity_ah,
        battery_chemistry: t.battery_chemistry,
        warranty_months: t.warranty_months,
        iot_compatible: t.iot_compatible,
        status: t.status,
      })
      .from(t)
      .where(eq(t.status, "active"))
      .orderBy(t.model_id);
    return successResponse({ items });
  }
  if (assetType === "charger") {
    const t = productMasterChargers;
    const items = await db
      .select({
        model_id: t.model_id,
        model_name: t.model_name,
        output_voltage_v: t.output_voltage_v,
        output_current_a: t.output_current_a,
        charging_type: t.charging_type,
        compatible_battery_models: t.compatible_battery_models,
        warranty_months: t.warranty_months,
        status: t.status,
      })
      .from(t)
      .where(eq(t.status, "active"))
      .orderBy(t.model_id);
    return successResponse({ items });
  }
  if (assetType === "paraphernalia") {
    const t = productMasterParaphernalia;
    const items = await db
      .select({
        item_type_code: t.item_type_code,
        display_label: t.display_label,
        compatible_categories: t.compatible_categories,
        status: t.status,
      })
      .from(t)
      .where(eq(t.status, "active"))
      .orderBy(t.item_type_code);
    return successResponse({ items });
  }
  return errorResponse("assetType must be battery, charger or paraphernalia", 400);
});
