import { requireRole } from "@/lib/auth-utils";
import { PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";
import { CustomerKycList } from "../_components/directory/CustomerKycList";

export const dynamic = "force-dynamic";

// Every customer's KYC, view and download only.
export default async function PartnerCustomerKycPage() {
    await requireRole([...PARTNER_DIRECTORY_ROLES]);
    return <CustomerKycList />;
}
