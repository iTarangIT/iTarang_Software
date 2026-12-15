import { requireRole } from "@/lib/auth-utils";
import { PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";
import { CustomerKycProfile } from "../../_components/directory/CustomerKycProfile";

export const dynamic = "force-dynamic";

export default async function PartnerCustomerPage({ params }: { params: Promise<{ leadId: string }> }) {
    await requireRole([...PARTNER_DIRECTORY_ROLES]);
    return <CustomerKycProfile leadId={decodeURIComponent((await params).leadId)} />;
}
