import Link from "next/link";

const TABS = [
  { key: "single", label: "Single item", href: "/inventory/add-item" },
  { key: "bulk", label: "Bulk upload", href: "/inventory/bulk-upload" },
] as const;

/** The dealer's two ways to add stock. */
export function StockUploadTabs({ active }: { active: "single" | "bulk" }) {
  return (
    <nav aria-label="Add stock" className="inline-flex rounded-xl border border-gray-200 bg-white p-1">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            t.key === active ? "bg-brand-600 text-white" : "text-gray-600 hover:bg-gray-50"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
