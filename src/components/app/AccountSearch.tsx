import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { normalizeTr } from "@/lib/product-search";

export function AccountSearch({ value, onChange, title, options, placeholder = "Hesap seçin", disabled, hideLabel, className = "w-full" }: { value: string; onChange: (v: string) => void; title: string; options: { key: string; label: string }[]; placeholder?: string; disabled?: boolean; hideLabel?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const current = options.find(o => o.key === value);
  return <div className={hideLabel ? className : "space-y-2"}>{!hideLabel && <Label>{title}</Label>}
    <Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild>
      <Button type="button" variant="outline" role="combobox" aria-label={title} disabled={disabled} className="w-full justify-between font-normal"><span className="truncate">{current?.label ?? placeholder}</span><ChevronsUpDown className="opacity-50" /></Button>
    </PopoverTrigger><PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
      <Command filter={(v, q) => normalizeTr(v).includes(normalizeTr(q)) ? 1 : 0}>
        <CommandInput placeholder="Ara…" /><CommandList><CommandEmpty>Sonuç bulunamadı.</CommandEmpty>
          {options.map(o => <CommandItem key={o.key} value={`${o.label} ${o.key}`} onSelect={() => { onChange(o.key); setOpen(false); }}><Check className={o.key === value ? "opacity-100" : "opacity-0"} />{o.label}</CommandItem>)}
        </CommandList></Command>
    </PopoverContent></Popover></div>;
}
