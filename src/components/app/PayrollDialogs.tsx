/**
 * Personel/ortak işlem modalları.
 *
 * `PayrollWorkspace` bu dosyayı yalnızca kullanıcı ilgili düğmeye bastığında
 * `lazy()` + `Suspense` ile yükler; ilk açılış bu formları indirmez.
 *
 * Tüm yazma işlemleri role-checked veritabanı fonksiyonlarından geçer
 * (`save_personnel`, `add_personnel_accrual`, `create_personnel_movement`).
 */
import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ACCRUAL_KINDS,
  ACCRUAL_LABELS,
  MOVEMENT_LABELS,
  MOVEMENT_TYPES,
  PAYROLL_SCOPES,
  accrualExists,
  isCashMovement,
  periodStart,
  payrollDay,
  validPayrollAmount,
  type PayrollScope,
} from "@/lib/payroll";
import {
  addPersonnelAccrual,
  createPersonnelMovement,
  savePersonnel,
  type AccrualRecord,
  type CashAccountOption,
  type PersonnelRecord,
  type ProfileOption,
} from "@/lib/payroll-db";

const today = () => new Date().toISOString().slice(0, 10);
/** "1.250,50" / "1250.50" / "" → sayı (Türkçe ondalık ayırıcı da kabul edilir). */
const amountOf = (value: string) => {
  const text = String(value ?? "")
    .trim()
    .replace(/\s/g, "");
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  return Number(normalized);
};
const money = (value: string) => (String(value ?? "").trim() ? amountOf(value) : 0);
const twoDecimals = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 0.00001;

function usePayrollMutation<T>(run: () => Promise<T>, success: string, close: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => {
      toast.success(success);
      qc.invalidateQueries({ queryKey: ["payroll"] });
      close();
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

const emptyListValue = "none";

/** Kart ekle/düzenle. */
export function PersonnelDialog({
  scope,
  person,
  profiles,
  open,
  onOpenChange,
}: {
  scope: PayrollScope;
  person: PersonnelRecord | null;
  profiles: ProfileOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const info = PAYROLL_SCOPES[scope];
  const close = () => onOpenChange(false);
  const [name, setName] = useState(person?.full_name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [profileId, setProfileId] = useState(person?.profile_id ?? "");
  const [monthly, setMonthly] = useState(
    person && Number(person.monthly_amount) > 0 ? String(person.monthly_amount) : "",
  );
  const [share, setShare] = useState(
    person && Number(person.profit_share) > 0 ? String(person.profit_share) : "",
  );
  const [started, setStarted] = useState(payrollDay(person?.started_at) || today());
  const [ended, setEnded] = useState(payrollDay(person?.ended_at));
  const [active, setActive] = useState(person?.active ?? true);
  const [notes, setNotes] = useState(person?.notes ?? "");

  const save = usePayrollMutation(
    () =>
      savePersonnel({
        id: person?.id ?? null,
        kind: scope,
        full_name: name.trim(),
        phone: phone.trim(),
        profile_id: profileId || null,
        monthly_amount: money(monthly),
        profit_share: money(share),
        started_at: started || null,
        ended_at: ended || null,
        active,
        notes: notes.trim(),
      }),
    person ? "Kart güncellendi" : info.createLabel + " kaydedildi",
    close,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 120) {
      toast.error("Ad soyad 2-120 karakter olmalı");
      return;
    }
    const monthlyAmount = money(monthly);
    if (!Number.isFinite(monthlyAmount) || monthlyAmount < 0 || !twoDecimals(monthlyAmount)) {
      toast.error("Aylık tutar geçersiz");
      return;
    }
    const shareAmount = money(share);
    if (!Number.isFinite(shareAmount) || shareAmount < 0 || shareAmount > 100) {
      toast.error("Ortaklık payı 0-100 arasında olmalı");
      return;
    }
    if (started && ended && ended < started) {
      toast.error("Bitiş tarihi başlangıçtan önce olamaz");
      return;
    }
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {person ? info.person + " kartı düzenle (" + person.code + ")" : info.createLabel}
          </DialogTitle>
        </DialogHeader>
        <form id="payroll-person-form" className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
          <div className="space-y-2 sm:col-span-2">
            <Label>Ad Soyad *</Label>
            <Input required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Telefon</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>{scope === "partner" ? "Aylık huzur hakkı" : "Aylık ücret"}</Label>
            <Input
              inputMode="decimal"
              placeholder="0,00"
              value={monthly}
              onChange={(e) => setMonthly(e.target.value)}
            />
          </div>
          {scope === "partner" && (
            <div className="space-y-2">
              <Label>Ortaklık payı (%)</Label>
              <Input
                inputMode="decimal"
                placeholder="0"
                value={share}
                onChange={(e) => setShare(e.target.value)}
              />
            </div>
          )}
          <div className="space-y-2">
            <Label>Başlangıç</Label>
            <Input type="date" value={started} onChange={(e) => setStarted(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Bitiş (ayrılış)</Label>
            <Input type="date" value={ended} onChange={(e) => setEnded(e.target.value)} />
          </div>
          {profiles.length > 0 && (
            <div className="space-y-2 sm:col-span-2">
              <Label>Giriş hesabı</Label>
              <Select
                value={profileId || emptyListValue}
                onValueChange={(v) => setProfileId(v === emptyListValue ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Bağlantı yok" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={emptyListValue}>Bağlantı yok</SelectItem>
                  {profiles.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2 sm:col-span-2">
            <Label>Notlar</Label>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
            Aktif kart (liste ve işlem seçimlerinde görünür)
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Vazgeç
          </Button>
          <Button type="submit" form="payroll-person-form" disabled={save.isPending}>
            Kaydet
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Aylık tahakkuk (maaş, prim, huzur hakkı, kâr payı) ekler. */
export function AccrualDialog({
  person,
  accruals,
  open,
  onOpenChange,
}: {
  person: PersonnelRecord;
  accruals: AccrualRecord[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const scope = person.kind;
  const close = () => onOpenChange(false);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [kind, setKind] = useState<string>(scope === "partner" ? "dividend" : "salary");
  const [amount, setAmount] = useState(
    Number(person.monthly_amount) > 0 ? String(person.monthly_amount) : "",
  );
  const [description, setDescription] = useState(
    (scope === "partner" ? "Huzur hakkı" : "Aylık maaş") + " tahakkuku",
  );

  const save = usePayrollMutation(
    () =>
      addPersonnelAccrual({
        personnel_id: person.id,
        period_start: periodStart(month),
        entry_kind: kind,
        amount: amountOf(amount),
        description: description.trim(),
      }),
    "Tahakkuk eklendi",
    close,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const period = periodStart(month);
    if (!period) {
      toast.error("Dönem (ay) seçin");
      return;
    }
    const value = amountOf(amount);
    if (!validPayrollAmount(value)) {
      toast.error("Tutar geçersiz (kuruş altı basamak kabul edilmez)");
      return;
    }
    const note = description.trim();
    if (note.length < 3 || note.length > 500) {
      toast.error("Açıklama 3-500 karakter olmalı");
      return;
    }
    if (accrualExists(accruals, period, kind)) {
      toast.error("Bu dönem için aynı türde tahakkuk zaten var");
      return;
    }
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Tahakkuk ekle — {person.full_name}</DialogTitle>
        </DialogHeader>
        <form id="payroll-accrual-form" className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
          <div className="space-y-2">
            <Label>Dönem (ay) *</Label>
            <Input type="month" required value={month} onChange={(e) => setMonth(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Tür *</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACCRUAL_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {ACCRUAL_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Tutar *</Label>
            <Input
              inputMode="decimal"
              required
              placeholder="0,00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Açıklama *</Label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Tahakkuk kasaya yansımaz; ödeme yapıldığında kasa hareketi oluşur.
          </p>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Vazgeç
          </Button>
          <Button type="submit" form="payroll-accrual-form" disabled={save.isPending}>
            Kaydet
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
/** Ödeme / avans / kesinti / borç / tahsilat hareketi ekler. */
export function MovementDialog({
  scope,
  person,
  accounts,
  open,
  onOpenChange,
}: {
  scope: PayrollScope;
  person: PersonnelRecord;
  accounts: CashAccountOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const close = () => onOpenChange(false);
  const [entryType, setEntryType] = useState<string>("payment");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [occurredAt, setOccurredAt] = useState(today());
  const [description, setDescription] = useState("");
  const cash = isCashMovement(entryType);

  const save = usePayrollMutation(
    () =>
      createPersonnelMovement({
        personnel_id: person.id,
        entry_type: entryType,
        amount: amountOf(amount),
        account_id: cash ? accountId : null,
        occurred_at: occurredAt || today(),
        description: description.trim(),
      }),
    "Hareket kaydedildi",
    close,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = amountOf(amount);
    if (!validPayrollAmount(value)) {
      toast.error("Tutar geçersiz (kuruş altı basamak kabul edilmez)");
      return;
    }
    if (cash && !accountId) {
      toast.error("Kasa/banka hesabı seçin");
      return;
    }
    const note = description.trim();
    if (note.length < 3 || note.length > 500) {
      toast.error("Açıklama 3-500 karakter olmalı");
      return;
    }
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Hareket ekle — {person.full_name}</DialogTitle>
        </DialogHeader>
        <form id="payroll-movement-form" className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
          <div className="space-y-2">
            <Label>Tür *</Label>
            <Select
              value={entryType}
              onValueChange={(v) => {
                setEntryType(v);
                if (!isCashMovement(v)) setAccountId("");
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOVEMENT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {MOVEMENT_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Tarih *</Label>
            <Input
              type="date"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Tutar *</Label>
            <Input
              inputMode="decimal"
              required
              placeholder="0,00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          {cash && (
            <div className="space-y-2 sm:col-span-2">
              <Label>Kasa / banka hesabı *</Label>
              <Select
                value={accountId || emptyListValue}
                onValueChange={(v) => setAccountId(v === emptyListValue ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Hesap seçin" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={emptyListValue}>Hesap seçin</SelectItem>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2 sm:col-span-2">
            <Label>Açıklama *</Label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {cash
              ? "Ödeme ve avans kasa çıkışı, tahsilat kasa girişi oluşturur; hesap bakiyesi otomatik güncellenir."
              : "Kesinti ve borç kaydı kasaya yansımaz; yalnızca bakiye ve ekstre değişir."}
            {scope === "partner" && " Kasa açıklamasında ortak adı yazılmaz."}
          </p>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Vazgeç
          </Button>
          <Button type="submit" form="payroll-movement-form" disabled={save.isPending}>
            Kaydet
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** İptal onayı: kayıt silinmez, iptal edilir (varsa bağlı kasa satırı da). */
export function CancelDialog({
  open,
  onOpenChange,
  title,
  description,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{description}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
          <Button variant="destructive" disabled={pending} onClick={onConfirm}>
            İptal et
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
