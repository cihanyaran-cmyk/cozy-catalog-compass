import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SUPPLIER_FILTERS } from "@/lib/order-summary";

export function SupplierOrderFilter({ value, onChange, archive = false }: { value: string; onChange: (value: string) => void; archive?: boolean }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger className="w-56" aria-label="Tedarikçi sipariş durumu"><SelectValue /></SelectTrigger><SelectContent>
    {SUPPLIER_FILTERS.map(filter => <SelectItem key={filter.value} value={filter.value}>{filter.label}</SelectItem>)}
    {archive && <SelectItem value="archived">Arşiv</SelectItem>}
  </SelectContent></Select>;
}