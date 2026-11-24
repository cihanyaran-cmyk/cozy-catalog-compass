import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { filterProducts, type SearchableProduct } from "@/lib/product-search";

type Props<T extends SearchableProduct> = {
  products: readonly T[];
  onPick: (id: string) => void;
  placeholder?: string;
  className?: string;
  contentClassName?: string;
  /** Seçili ürünün adı; boşsa tetikleyicide placeholder görünür. */
  selectedLabel?: string | null;
  /** Satırda gösterilecek fiyat yazısı. */
  priceLabel?: (p: T) => string | null | undefined;
};

export function ProductPicker<T extends SearchableProduct>({
  products,
  onPick,
  placeholder = "Ürün ekle",
  className,
  contentClassName,
  selectedLabel,
  priceLabel,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const results = filterProducts(products, q);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={placeholder}
          className={cn("justify-between gap-2 font-normal", className)}
        >
          <span className="truncate">{selectedLabel || placeholder}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn("w-(--radix-popover-trigger-width) min-w-[26rem] max-w-[36rem] overflow-hidden p-0", contentClassName)}
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={q}
            onValueChange={setQ}
            placeholder="Ürün adı veya kod yazın…"
          />
          <CommandList className="max-h-72">
            <CommandEmpty>{q.trim() ? "Ürün bulunamadı." : "Ürün yok."}</CommandEmpty>
            <CommandGroup>
              {results.map((p) => {
                const price = priceLabel?.(p);
                const meta = [p.code, p.barcode].filter(Boolean).join(" · ");
                return (
                  <CommandItem
                    key={p.id}
                    value={p.id}
                    className="flex-col items-stretch gap-0.5 py-2"
                    onSelect={() => { onPick(p.id); setQ(""); setOpen(false); }}
                  >
                    <span className="w-full truncate text-sm">{p.name}</span>
                    <span className="flex w-full items-center justify-between gap-3 text-xs text-muted-foreground">
                      <span className="truncate">{meta || "\u00a0"}</span>
                      {price ? <span className="shrink-0">{price}</span> : null}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
