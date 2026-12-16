/**
 * /api/admin/other-finance/wa-templates — Admin / Sales Head
 *   GET                       which Other/Self Finance templates are ready on this server
 *   POST { message, phone }   send that message's template, with sample values, to one phone
 */
import { z } from "zod";
import { EMI_MESSAGE_KINDS } from "@/lib/emi-messages/rules";
import { adminCaller, ofRoute, ok, readJson } from "@/lib/other-finance/api";
import { OF_WA_EVENT_KEYS } from "@/lib/other-finance/wa-config";
import { ofTemplateStatus, sendOfTemplateTest } from "@/lib/other-finance/wa-status";

export const dynamic = "force-dynamic";

export const GET = ofRoute(async () => {
  await adminCaller();
  return ok(await ofTemplateStatus());
});

export const POST = ofRoute(async (req: Request) => {
  await adminCaller();
  const b = z.object({ message: z.enum([...OF_WA_EVENT_KEYS, ...EMI_MESSAGE_KINDS]), phone: z.string().trim().min(10).max(16) }).parse(await readJson(req));
  return ok(await sendOfTemplateTest(b.message, b.phone));
});
