import { requireRole } from "@/lib/auth-utils";
import { PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";
import { DealerDirectory } from "../_components/directory/DealerDirectory";

export const dynamic = "force-dynamic";

// Every dealer, view and download only.
export default async function PartnerDealersPage() {
    await requireRole([...PARTNER_DIRECTORY_ROLES]);
    return <DealerDirectory />;
}
