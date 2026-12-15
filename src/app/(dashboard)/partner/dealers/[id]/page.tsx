import { requireRole } from "@/lib/auth-utils";
import { PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";
import { DealerProfile } from "../../_components/directory/DealerProfile";

export const dynamic = "force-dynamic";

export default async function PartnerDealerPage({ params }: { params: Promise<{ id: string }> }) {
    await requireRole([...PARTNER_DIRECTORY_ROLES]);
    return <DealerProfile id={decodeURIComponent((await params).id)} />;
}
