type PurchaseItem = { id?: string; quantity: number; products: { name: string } | null };
type ProductionLine = {
  id: string;
  procurement_quantity: number;
  specifications: string;
  sale_items: { description: string | null; products: { name: string } | null } | null;
};

export function SupplierOrderItems({ items, productionLines = [] }: {
  items: PurchaseItem[];
  productionLines?: ProductionLine[];
}) {
  if (!productionLines.length) return <>{items.map((item, index) => <div key={item.id ?? index}>{item.products?.name} × {item.quantity}</div>)}</>;

  return <div className="space-y-2">{productionLines.map((line) => {
    const description = line.sale_items?.description;
    return <div key={line.id}>
      <div className="font-medium">{line.sale_items?.products?.name} × {line.procurement_quantity}</div>
      {description && <div className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{description}</div>}
      {line.specifications && line.specifications !== description && <div className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{line.specifications}</div>}
    </div>;
  })}</div>;
}