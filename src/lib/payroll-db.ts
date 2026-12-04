/**
 * Personel & ortak takibi veri erişimi.
 *
 * `personnel*` tabloları üretilen Supabase tiplerinde (`src/integrations/supabase/types.ts`)
 * olmadığı için sorgular tek noktadan ve tipli sarmalayıcılarla yapılır. Yazma
 * işlemleri yalnızca role-checked veritabanı fonksiyonlarından geçer; bu dosya
 * doğrudan insert/update yapmaz.
 */
import { supabase } from "@/integrations/supabase/client";
import { readAllRows } from "./order-summary";
import {
  payrollError,
  payrollSearchTerm,
  type PayrollAccrual,
  type PayrollMovement,
  type PayrollScope,
} from "./payroll";

/** Yeni tablolar üretilen tiplerde yok: tek satırlık, belgelenmiş tip gevşetmesi. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const api = supabase as any;

export type PersonnelRecord = {
  id: string;
  kind: PayrollScope;
  code: string;
  full_name: string;
  phone: string | null;
  profile_id: string | null;
  monthly_amount: number;
  profit_share: number;
  started_at: string | null;
  ended_at: string | null;
  active: boolean;
  notes: string | null;
  balance: number;
};

export type AccrualRecord = PayrollAccrual & { personnel_id: string; created_at: string };
export type MovementRecord = PayrollMovement & {
  personnel_id: string;
  account_id: string | null;
  cash_movement_id: string | null;
};

export type CashAccountOption = { id: string; name: string; kind: string; balance: number };
export type ProfileOption = { id: string; full_name: string };

const PERSONNEL_COLUMNS =
  "id,kind,code,full_name,phone,profile_id,monthly_amount,profit_share,started_at,ended_at,active,notes,balance";
const ACCRUAL_COLUMNS =
  "id,personnel_id,period_start,entry_kind,amount,description,created_at,cancelled_at";
const MOVEMENT_COLUMNS =
  "id,personnel_id,entry_type,amount,account_id,cash_movement_id,occurred_at,description,created_at,cancelled_at";

export type PersonnelStatus = "active" | "passive" | "all";

/** Kişi listesi: sunucu taraflı arama + süzgeç + sayfalama (sayfa başına 50). */
export async function listPersonnel({
  scope,
  search = "",
  status = "active",
  page = 0,
  pageSize = 50,
}: {
  scope: PayrollScope;
  search?: string;
  status?: PersonnelStatus;
  page?: number;
  pageSize?: number;
}): Promise<{ rows: PersonnelRecord[]; count: number }> {
  const from = page * pageSize;
  let query = api
    .from("personnel")
    .select(PERSONNEL_COLUMNS, { count: "exact" })
    .eq("kind", scope)
    .order("full_name", { ascending: true })
    .order("code", { ascending: true })
    .range(from, from + pageSize - 1);
  if (status === "active") query = query.eq("active", true);
  if (status === "passive") query = query.eq("active", false);
  const term = payrollSearchTerm(search);
  if (term) {
    query = query.or(`full_name.ilike.%${term}%,code.ilike.%${term}%,phone.ilike.%${term}%`);
  }
  const { data, error, count } = await query;
  if (error) throw new Error(payrollError(error.message));
  return { rows: (data ?? []) as PersonnelRecord[], count: Number(count ?? 0) };
}

/**
 * Tüm personel / ortak bakiyeleri (bilanço kalemi için). Yalnızca bakiye sütunu
 * okunur, sayfa sayfa; kişi kartları ve hareketler çekilmez.
 */
export function listPersonnelBalances(): Promise<number[]> {
  return readAllRows<{ balance: number | string | null }>((start, end) =>
    api.from("personnel").select("balance").order("id").range(start, end),
  ).then((rows) => rows.map((row) => Number(row.balance ?? 0)));
}

/** Seçilen kişinin tüm tahakkukları (kişi başına okuma, talep üzerine). */
export function listAccruals(personnelId: string) {

  return readAllRows<AccrualRecord>((start, end) =>
    api
      .from("personnel_accruals")
      .select(ACCRUAL_COLUMNS)
      .eq("personnel_id", personnelId)
      .order("id")
      .range(start, end),
  );
}

/** Seçilen kişinin tüm hareketleri (kişi başına okuma, talep üzerine). */
export function listMovements(personnelId: string) {
  return readAllRows<MovementRecord>((start, end) =>
    api
      .from("personnel_movements")
      .select(MOVEMENT_COLUMNS)
      .eq("personnel_id", personnelId)
      .order("id")
      .range(start, end),
  );
}

/**
 * Seçilen kişinin ekstresi.
 *
 * Tahakkuk ve hareket okumaları ardışık değil `Promise.all` ile PARALEL çalışır;
 * ekran iki tur beklemek yerine tek turda dolar. Her iki okuma da kişi başına
 * sayfalanır (limitsiz okuma yok).
 */
export async function listPersonnelLedger(personnelId: string) {
  const [accruals, movements] = await Promise.all([
    listAccruals(personnelId),
    listMovements(personnelId),
  ]);
  return { accruals, movements };
}

/** Kasa/banka hesap seçenekleri (nakit türü hareketler için). */
export async function listCashAccounts(): Promise<CashAccountOption[]> {
  const { data, error } = await supabase
    .from("cash_accounts")
    .select("id,name,kind,balance")
    .eq("active", true)
    .order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as CashAccountOption[];
}

/** Giriş hesabı eşleştirmesi için profil listesi (yalnızca yönetici ekranında). */
export async function listProfiles(): Promise<ProfileOption[]> {
  const { data, error } = await supabase.from("profiles").select("id,full_name").order("full_name");
  if (error) throw new Error(error.message);
  return (data ?? []) as ProfileOption[];
}

export type PersonnelInput = {
  id?: string | null;
  kind: PayrollScope;
  full_name: string;
  phone?: string;
  profile_id?: string | null;
  monthly_amount: number;
  profit_share?: number;
  started_at?: string | null;
  ended_at?: string | null;
  active?: boolean;
  notes?: string;
};

async function callRpc<T>(fn: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await api.rpc(fn, params);
  if (error) throw new Error(payrollError(error.message));
  return data as T;
}

export function savePersonnel(input: PersonnelInput) {
  return callRpc<string>("save_personnel", {
    _id: input.id ?? null,
    _kind: input.kind,
    _full_name: input.full_name,
    _phone: input.phone ?? null,
    _profile: input.profile_id ?? null,
    _monthly: input.monthly_amount,
    _share: input.profit_share ?? 0,
    _started: input.started_at || null,
    _ended: input.ended_at || null,
    _active: input.active ?? true,
    _notes: input.notes ?? null,
  });
}

export function addPersonnelAccrual(input: {
  personnel_id: string;
  period_start: string;
  entry_kind: string;
  amount: number;
  description: string;
}) {
  return callRpc<string>("add_personnel_accrual", {
    _personnel: input.personnel_id,
    _period: input.period_start,
    _kind: input.entry_kind,
    _amount: input.amount,
    _description: input.description,
  });
}

export function createPersonnelMovement(input: {
  personnel_id: string;
  entry_type: string;
  amount: number;
  account_id?: string | null;
  occurred_at: string;
  description: string;
}) {
  return callRpc<string>("create_personnel_movement", {
    _personnel: input.personnel_id,
    _type: input.entry_type,
    _amount: input.amount,
    _account: input.account_id || null,
    _date: input.occurred_at,
    _description: input.description,
  });
}

export function cancelPersonnelMovement(id: string) {
  return callRpc<null>("cancel_personnel_movement", { _id: id });
}

export function cancelPersonnelAccrual(id: string) {
  return callRpc<null>("cancel_personnel_accrual", { _id: id });
}

/**
 * Kartı siler (`delete_personnel`).
 *
 * Kartta iptal edilmemiş tahakkuk veya hareket varsa sunucu silmeyi reddeder ve
 * anlaşılır bir mesaj döner; kartı silmek yerine iptal/pasif işlemi gerekir.
 */
export function deletePersonnel(id: string) {
  return callRpc<null>("delete_personnel", { _id: id });
}
