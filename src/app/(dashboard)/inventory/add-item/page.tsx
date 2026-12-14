import AddInventoryItemForm from "@/components/inventory/AddInventoryItemForm";

/** A dealer adds one item to its own stock. Many at once: /inventory/bulk-upload. */
export default function DealerAddItemPage() {
  return <AddInventoryItemForm own />;
}
