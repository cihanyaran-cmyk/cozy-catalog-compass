-- Personel & Ortak Takibi (maaş, hakediş, avans, kesinti, borç)
-- ---------------------------------------------------------------------------
-- ÇALIŞTIRMA: Bu betik Supabase SQL Editor'de BİR KEZ çalıştırılmalıdır.
--
-- Lovable bu projede `supabase/migrations/` ve `drizzle/` klasörlerini yönettiği
-- için bu dosya bilerek repo kökündeki `sql/` klasöründe durur.
--
-- Çalıştırılmazsa: /personel-takip ve /ortaklar ekranları "veritabanı
-- güncellemesi gerekli" uyarısı verir; kasa, cari, stok ve raporlar etkilenmez.
--
-- Betik tekrar çalıştırılabilir (IF NOT EXISTS / CREATE OR REPLACE /
-- DROP POLICY IF EXISTS). Veri silmez.
--
-- Gizlilik kuralı: `personnel` tablosundaki `kind = 'partner'` satırlarına ve
-- bunlara bağlı hareketlere yalnızca `admin` rolü erişir. Kasa hareketlerinde
-- ortak adı YAZILMAZ; kişi bağlantısı yalnız `personnel_movements` içinde durur.
-- ---------------------------------------------------------------------------

-- 1) Kartlar -----------------------------------------------------------------
-- Personel ve ortaklar müşteri/tedarikçi carilerinden AYRI tutulur; böylece
-- "Müşteriler" listesi kirlenmez ve cari bakiye toplamları değişmez.
CREATE TABLE IF NOT EXISTS public.personnel (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('staff','partner')),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 3 AND 20),
  full_name text NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 2 AND 120),
  phone text,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  monthly_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (monthly_amount >= 0),
  profit_share numeric(5,2) NOT NULL DEFAULT 0 CHECK (profit_share >= 0 AND profit_share <= 100),
  started_at date,
  ended_at date,
  active boolean NOT NULL DEFAULT true,
  -- Türetilmiş bakiye: (+) işletme bu kişiye borçlu, (-) kişi işletmeye borçlu.
  -- Yalnızca aşağıdaki trigger fonksiyonları yazar.
  balance numeric(14,2) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS personnel_kind_active_idx ON public.personnel (kind, active);
CREATE UNIQUE INDEX IF NOT EXISTS personnel_profile_unique_idx ON public.personnel (profile_id) WHERE profile_id IS NOT NULL;

CREATE SEQUENCE IF NOT EXISTS public.personnel_staff_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.personnel_partner_code_seq START 1;

-- 2) Tahakkuklar (maaş / prim / huzur hakkı / kâr payı) ----------------------
CREATE TABLE IF NOT EXISTS public.personnel_accruals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personnel_id uuid NOT NULL REFERENCES public.personnel(id) ON DELETE CASCADE,
  -- Dönem: her zaman ayın ilk günü (YYYY-MM-01).
  period_start date NOT NULL CHECK (period_start = date_trunc('month', period_start)::date),
  entry_kind text NOT NULL CHECK (entry_kind IN ('salary','overtime','bonus','allowance','dividend','other')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  description text NOT NULL CHECK (char_length(description) BETWEEN 3 AND 500),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
-- Ekstre/sorgu hızı: kişi başına dönem sıralı okuma tek indeksten karşılanır.
CREATE INDEX IF NOT EXISTS personnel_accruals_person_idx ON public.personnel_accruals (personnel_id, period_start);
-- Aynı kişi + aynı dönem + aynı tür için mükerrer tahakkuk engellenir.
CREATE UNIQUE INDEX IF NOT EXISTS personnel_accruals_unique_idx
  ON public.personnel_accruals (personnel_id, period_start, entry_kind) WHERE cancelled_at IS NULL;

-- 3) Hareketler (ödeme / avans / kesinti / borç / tahsil) --------------------
CREATE TABLE IF NOT EXISTS public.personnel_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personnel_id uuid NOT NULL REFERENCES public.personnel(id) ON DELETE CASCADE,
  entry_type text NOT NULL CHECK (entry_type IN ('payment','advance','deduction','debt','repayment')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  account_id uuid REFERENCES public.cash_accounts(id),
  -- Bu hareket için üretilen kasa satırı (tek yönlü izlenebilirlik).
  cash_movement_id uuid REFERENCES public.cash_movements(id) ON DELETE SET NULL,
  occurred_at date NOT NULL DEFAULT current_date,
  description text NOT NULL CHECK (char_length(description) BETWEEN 3 AND 500),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  CONSTRAINT personnel_movements_account_check CHECK (
    (entry_type IN ('payment','advance','repayment') AND account_id IS NOT NULL)
    OR (entry_type IN ('deduction','debt') AND account_id IS NULL)
  )
);
-- Ekstre/sorgu hızı: kişi başına tarih sıralı okuma tek indeksten karşılanır.
CREATE INDEX IF NOT EXISTS personnel_movements_person_idx ON public.personnel_movements (personnel_id, occurred_at);
CREATE INDEX IF NOT EXISTS personnel_movements_cash_idx ON public.personnel_movements (cash_movement_id);

-- 4) Yetkiler ve satır düzeyi güvenlik (RLS) ---------------------------------
-- Yazma izni VERİLMEZ: ekleme / düzeltme / iptal yalnızca aşağıdaki rol
-- denetimli fonksiyonlardan geçer (tek işlem, denetim kaydı, bakiye kilidi).
GRANT SELECT ON public.personnel, public.personnel_accruals, public.personnel_movements TO authenticated;
GRANT ALL ON public.personnel, public.personnel_accruals, public.personnel_movements TO service_role;
REVOKE INSERT, UPDATE, DELETE ON public.personnel, public.personnel_accruals, public.personnel_movements FROM anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.personnel_staff_code_seq, public.personnel_partner_code_seq TO service_role;

ALTER TABLE public.personnel ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personnel_accruals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personnel_movements ENABLE ROW LEVEL SECURITY;

-- Personel kartı: personel kayıtlarını muhasebe (ve yönetici), ortak
-- kayıtlarını YALNIZCA yönetici okur. `can_any` yöneticiyi zaten kapsar.
DROP POLICY IF EXISTS "personnel_read" ON public.personnel;
CREATE POLICY "personnel_read" ON public.personnel FOR SELECT TO authenticated
  USING (
    (kind = 'staff' AND public.can_any(ARRAY['accounting']::public.app_role[]))
    OR public.has_role(auth.uid(), 'admin')
  );

-- Kart erişim kontrolü: fonksiyonlar ve alt tablo politikaları aynı kuralı kullanır.
CREATE OR REPLACE FUNCTION public.can_reach_personnel(_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.personnel p
     WHERE p.id = _id
       AND (
         (p.kind = 'staff' AND public.can_any(ARRAY['accounting']::public.app_role[]))
         OR public.has_role(auth.uid(), 'admin')
       )
  )
$$;
REVOKE ALL ON FUNCTION public.can_reach_personnel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_reach_personnel(uuid) TO authenticated;

-- Tahakkuk ve hareketler kartın görünürlüğünü izler: ortağa ait satırlar
-- hiçbir yetkisiz sorguda dönmez (menü/rota korumasından bağımsız ikinci katman).
DROP POLICY IF EXISTS "personnel_accruals_read" ON public.personnel_accruals;
CREATE POLICY "personnel_accruals_read" ON public.personnel_accruals FOR SELECT TO authenticated
  USING (public.can_reach_personnel(personnel_id));

DROP POLICY IF EXISTS "personnel_movements_read" ON public.personnel_movements;
CREATE POLICY "personnel_movements_read" ON public.personnel_movements FOR SELECT TO authenticated
  USING (public.can_reach_personnel(personnel_id));

-- 5) Bakiye: tek kaynak, sıfırdan hesap --------------------------------------
-- Bakiye = (iptal edilmemiş tahakkuklar) - (ödeme + avans + kesinti + borç)
--          + (tahsil / geri ödeme). Kayma olmaması için her seferinde toptan
-- yeniden hesaplanır (supplier_balance_adjustments deseniyle aynı yaklaşım).
CREATE OR REPLACE FUNCTION public.refresh_personnel_balance(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.personnel p
     SET balance = COALESCE((
           SELECT sum(a.amount) FROM public.personnel_accruals a
            WHERE a.personnel_id = _id AND a.cancelled_at IS NULL
         ), 0)
         - COALESCE((
           SELECT sum(CASE WHEN m.entry_type = 'repayment' THEN -m.amount ELSE m.amount END)
             FROM public.personnel_movements m
            WHERE m.personnel_id = _id AND m.cancelled_at IS NULL
         ), 0)
   WHERE p.id = _id;
END $$;
REVOKE ALL ON FUNCTION public.refresh_personnel_balance(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.personnel_balance_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  target uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target := OLD.personnel_id;
  ELSE
    target := NEW.personnel_id;
  END IF;
  PERFORM public.refresh_personnel_balance(target);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.personnel_balance_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS personnel_accruals_balance ON public.personnel_accruals;
CREATE TRIGGER personnel_accruals_balance
  AFTER INSERT OR UPDATE OR DELETE ON public.personnel_accruals
  FOR EACH ROW EXECUTE FUNCTION public.personnel_balance_sync();

DROP TRIGGER IF EXISTS personnel_movements_balance ON public.personnel_movements;
CREATE TRIGGER personnel_movements_balance
  AFTER INSERT OR UPDATE OR DELETE ON public.personnel_movements
  FOR EACH ROW EXECUTE FUNCTION public.personnel_balance_sync();

-- Her işlem denetim kaydına yazılır (proje kuralı: tüm iş tabloları).
DROP TRIGGER IF EXISTS audit_personnel ON public.personnel;
CREATE TRIGGER audit_personnel AFTER INSERT OR UPDATE OR DELETE ON public.personnel
  FOR EACH ROW EXECUTE FUNCTION public.log_change();

DROP TRIGGER IF EXISTS audit_personnel_accruals ON public.personnel_accruals;
CREATE TRIGGER audit_personnel_accruals AFTER INSERT OR UPDATE OR DELETE ON public.personnel_accruals
  FOR EACH ROW EXECUTE FUNCTION public.log_change();

DROP TRIGGER IF EXISTS audit_personnel_movements ON public.personnel_movements;
CREATE TRIGGER audit_personnel_movements AFTER INSERT OR UPDATE OR DELETE ON public.personnel_movements
  FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- 6) Kart kaydet / güncelle -------------------------------------------------
-- Kod otomatik üretilir (personel: P-001, ortak: O-001). Ortak kartlarında
-- yalnızca yönetici işlem yapabilir.
CREATE OR REPLACE FUNCTION public.save_personnel(
  _id uuid DEFAULT NULL,
  _kind text DEFAULT 'staff',
  _full_name text DEFAULT NULL,
  _phone text DEFAULT NULL,
  _profile uuid DEFAULT NULL,
  _monthly numeric DEFAULT 0,
  _share numeric DEFAULT 0,
  _started date DEFAULT NULL,
  _ended date DEFAULT NULL,
  _active boolean DEFAULT true,
  _notes text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_row public.personnel;
  new_id uuid;
  clean_kind text := coalesce(nullif(trim(coalesce(_kind, '')), ''), 'staff');
  clean_name text := trim(coalesce(_full_name, ''));
  clean_phone text := nullif(trim(coalesce(_phone, '')), '');
  clean_notes text := nullif(trim(coalesce(_notes, '')), '');
  monthly numeric := coalesce(_monthly, 0);
  share numeric := coalesce(_share, 0);
  next_code text;
BEGIN
  IF clean_kind NOT IN ('staff', 'partner') THEN
    RAISE EXCEPTION 'Kayıt türü geçersiz (personel veya ortak)';
  END IF;
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  IF clean_kind = 'partner' AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Ortak kayıtlarını yalnızca yönetici düzenleyebilir';
  END IF;
  IF length(clean_name) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Ad soyad 2-120 karakter olmalı';
  END IF;
  IF monthly < 0 OR monthly <> round(monthly, 2) OR monthly::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Aylık tutar geçersiz';
  END IF;
  IF share < 0 OR share > 100 THEN
    RAISE EXCEPTION 'Ortaklık payı 0-100 arasında olmalı';
  END IF;
  IF _profile IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _profile) THEN
      RAISE EXCEPTION 'Giriş hesabı bulunamadı';
    END IF;
    IF EXISTS (SELECT 1 FROM public.personnel WHERE profile_id = _profile AND id IS DISTINCT FROM _id) THEN
      RAISE EXCEPTION 'Bu giriş hesabı başka bir karta bağlı';
    END IF;
  END IF;

  IF _id IS NULL THEN
    IF clean_kind = 'staff' THEN
      next_code := 'P-' || lpad(nextval('public.personnel_staff_code_seq')::text, 3, '0');
    ELSE
      next_code := 'O-' || lpad(nextval('public.personnel_partner_code_seq')::text, 3, '0');
    END IF;
    INSERT INTO public.personnel(
      kind, code, full_name, phone, profile_id, monthly_amount, profit_share,
      started_at, ended_at, active, notes, created_by
    ) VALUES (
      clean_kind, next_code, clean_name, clean_phone, _profile, monthly, share,
      coalesce(_started, current_date), _ended, coalesce(_active, true), clean_notes, auth.uid()
    ) RETURNING id INTO new_id;
    RETURN new_id;
  END IF;

  SELECT * INTO current_row FROM public.personnel WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kayıt bulunamadı';
  END IF;
  IF NOT public.can_reach_personnel(_id) THEN
    RAISE EXCEPTION 'Bu kayda erişim yetkiniz yok';
  END IF;
  IF current_row.kind <> clean_kind THEN
    RAISE EXCEPTION 'Kayıt türü (personel/ortak) sonradan değiştirilemez';
  END IF;

  UPDATE public.personnel
     SET full_name = clean_name,
         phone = clean_phone,
         profile_id = _profile,
         monthly_amount = monthly,
         profit_share = share,
         started_at = coalesce(_started, started_at),
         ended_at = _ended,
         active = coalesce(_active, active),
         notes = clean_notes
   WHERE id = _id;
  RETURN _id;
END $$;

-- 7) Tahakkuk ekle ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_personnel_accrual(
  _personnel uuid,
  _period date DEFAULT NULL,
  _kind text DEFAULT 'salary',
  _amount numeric DEFAULT 0,
  _description text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  new_id uuid;
  clean_kind text := coalesce(nullif(trim(coalesce(_kind, '')), ''), 'other');
  clean_desc text := trim(coalesce(_description, ''));
  period_date date := date_trunc('month', coalesce(_period, current_date))::date;
BEGIN
  IF _personnel IS NULL THEN
    RAISE EXCEPTION 'Personel/ortak seçin';
  END IF;
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  IF NOT public.can_reach_personnel(_personnel) THEN
    RAISE EXCEPTION 'Bu kayda erişim yetkiniz yok';
  END IF;
  IF clean_kind NOT IN ('salary', 'overtime', 'bonus', 'allowance', 'dividend', 'other') THEN
    RAISE EXCEPTION 'Tahakkuk türü geçersiz';
  END IF;
  IF _amount IS NULL OR _amount <= 0 OR _amount <> round(_amount, 2)
     OR _amount::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Tutar geçersiz';
  END IF;
  IF length(clean_desc) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Açıklama 3-500 karakter olmalı';
  END IF;

  BEGIN
    INSERT INTO public.personnel_accruals(personnel_id, period_start, entry_kind, amount, description, created_by)
    VALUES (_personnel, period_date, clean_kind, _amount, clean_desc, auth.uid())
    RETURNING id INTO new_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Bu dönem için aynı türde tahakkuk zaten var';
  END;
  RETURN new_id;
END $$;

-- 8) Hareket ekle (ödeme / avans / kesinti / borç / tahsil) ------------------
-- Tek işlem: personel hareketi + (nakit türlerinde) kasa hareketi.
-- Kasa bakiyesi mevcut `apply_cash_movement` trigger'ı ile atomik güncellenir.
CREATE OR REPLACE FUNCTION public.create_personnel_movement(
  _personnel uuid,
  _type text DEFAULT 'payment',
  _amount numeric DEFAULT 0,
  _account uuid DEFAULT NULL,
  _date date DEFAULT NULL,
  _description text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  card public.personnel;
  new_id uuid := gen_random_uuid();
  cash_id uuid;
  clean_type text := coalesce(nullif(trim(coalesce(_type, '')), ''), 'payment');
  clean_desc text := trim(coalesce(_description, ''));
  moved_on date := coalesce(_date, current_date);
  is_cash boolean;
  cash_direction text;
  cash_category text;
  cash_ref text;
  cash_desc text;
BEGIN
  IF _personnel IS NULL THEN
    RAISE EXCEPTION 'Personel/ortak seçin';
  END IF;
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  SELECT * INTO card FROM public.personnel WHERE id = _personnel FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kayıt bulunamadı';
  END IF;
  IF NOT public.can_reach_personnel(_personnel) THEN
    RAISE EXCEPTION 'Bu kayda erişim yetkiniz yok';
  END IF;
  IF card.kind = 'partner' AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Ortak hareketlerini yalnızca yönetici girebilir';
  END IF;
  IF clean_type NOT IN ('payment', 'advance', 'deduction', 'debt', 'repayment') THEN
    RAISE EXCEPTION 'Hareket türü geçersiz';
  END IF;
  IF _amount IS NULL OR _amount <= 0 OR _amount <> round(_amount, 2)
     OR _amount::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Tutar geçersiz';
  END IF;
  IF length(clean_desc) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Açıklama 3-500 karakter olmalı';
  END IF;

  is_cash := clean_type IN ('payment', 'advance', 'repayment');
  IF is_cash THEN
    IF _account IS NULL THEN
      RAISE EXCEPTION 'Kasa/banka hesabı seçin';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = _account AND active) THEN
      RAISE EXCEPTION 'Hesap bulunamadı veya pasif';
    END IF;
    cash_direction := CASE WHEN clean_type = 'repayment' THEN 'in' ELSE 'out' END;
  ELSIF _account IS NOT NULL THEN
    RAISE EXCEPTION 'Kesinti ve borç kaydı kasa hesabı kullanmaz';
  END IF;

  cash_category := CASE WHEN card.kind = 'partner' THEN 'Ortak Ödemeleri' ELSE 'Personel Giderleri' END;
  cash_ref := CASE WHEN card.kind = 'partner' THEN 'partner_payment' ELSE 'personnel_payment' END;
  -- GİZLİLİK: ortak adı kasa açıklamasına YAZILMAZ. Kişi bağlantısı yalnızca
  -- admin'in okuyabildiği `personnel_movements` satırında tutulur.
  cash_desc := CASE
    WHEN card.kind = 'partner' THEN
      CASE WHEN clean_type = 'repayment' THEN 'Ortak tahsilatı' ELSE 'Ortak ödemesi' END
    ELSE
      (CASE
         WHEN clean_type = 'repayment' THEN 'Personel tahsilatı'
         WHEN clean_type = 'advance' THEN 'Personel avansı'
         ELSE 'Personel ödemesi'
       END) || ' — ' || card.full_name
  END;

  INSERT INTO public.personnel_movements(
    id, personnel_id, entry_type, amount, account_id, occurred_at, description, created_by
  ) VALUES (
    new_id, _personnel, clean_type, _amount,
    CASE WHEN is_cash THEN _account ELSE NULL END,
    moved_on, clean_desc, auth.uid()
  );

  IF is_cash THEN
    INSERT INTO public.cash_movements(account_id, direction, amount, category, description, ref_type, ref_id, created_by)
    VALUES (_account, cash_direction, _amount, cash_category, cash_desc, cash_ref, new_id, auth.uid())
    RETURNING id INTO cash_id;
    UPDATE public.personnel_movements SET cash_movement_id = cash_id WHERE id = new_id;
  END IF;

  RETURN new_id;
END $$;

-- 9) İptal (soft cancel) ----------------------------------------------------
-- Kayıt silinmez; iptal edilir ve varsa bağlı kasa hareketi de iptal edilir
-- (kasa bakiyesi mevcut kasa iptal trigger'ı ile geri alınır).
CREATE OR REPLACE FUNCTION public.cancel_personnel_movement(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  row_data public.personnel_movements;
  card public.personnel;
BEGIN
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  SELECT * INTO row_data FROM public.personnel_movements WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Hareket bulunamadı';
  END IF;
  IF row_data.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Hareket zaten iptal edilmiş';
  END IF;
  SELECT * INTO card FROM public.personnel WHERE id = row_data.personnel_id;
  IF card.kind = 'partner' AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Ortak hareketlerini yalnızca yönetici iptal edebilir';
  END IF;
  IF row_data.cash_movement_id IS NOT NULL THEN
    UPDATE public.cash_movements SET cancelled_at = now()
     WHERE id = row_data.cash_movement_id AND cancelled_at IS NULL;
  END IF;
  UPDATE public.personnel_movements SET cancelled_at = now() WHERE id = row_data.id;
END $$;

CREATE OR REPLACE FUNCTION public.cancel_personnel_accrual(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  row_data public.personnel_accruals;
  card public.personnel;
BEGIN
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  SELECT * INTO row_data FROM public.personnel_accruals WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tahakkuk bulunamadı';
  END IF;
  IF row_data.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Tahakkuk zaten iptal edilmiş';
  END IF;
  SELECT * INTO card FROM public.personnel WHERE id = row_data.personnel_id;
  IF card.kind = 'partner' AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Ortak tahakkuklarını yalnızca yönetici iptal edebilir';
  END IF;
  UPDATE public.personnel_accruals SET cancelled_at = now() WHERE id = row_data.id;
END $$;

-- 10) Kart sil (yalnızca hareketi kalmamış kartlar) --------------------------
-- Bakiye ve ekstre geçmişi kaybolmasın diye iptal edilmemiş (aktif) tahakkuk
-- veya hareket varsa silme REDDEDİLİR: kullanıcı önce hareketleri iptal etmeli
-- ya da kartı pasif yapmalıdır. Aktif satır yoksa kart, varsa iptal edilmiş
-- tahakkuk/hareket satırlarıyla (ON DELETE CASCADE) birlikte silinir; her satır
-- `audit_personnel`, `audit_personnel_accruals`, `audit_personnel_movements`
-- trigger'ları üzerinden audit_log'a yazılır.
-- Yetki: kartın türüne göre — ortak kartı yalnızca `admin`, personel kartı
-- `accounting` (yönetici de dahil).
CREATE OR REPLACE FUNCTION public.delete_personnel(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  card public.personnel;
BEGIN
  IF _id IS NULL THEN
    RAISE EXCEPTION 'Silinecek personel/ortak kartı seçin';
  END IF;
  SELECT * INTO card FROM public.personnel WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kayıt bulunamadı';
  END IF;
  IF card.kind = 'partner' THEN
    IF NOT public.has_role(auth.uid(), 'admin') THEN
      RAISE EXCEPTION 'Ortak kayıtlarını yalnızca yönetici silebilir';
    END IF;
  ELSIF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  IF EXISTS (
       SELECT 1 FROM public.personnel_accruals a
        WHERE a.personnel_id = _id AND a.cancelled_at IS NULL
     )
     OR EXISTS (
       SELECT 1 FROM public.personnel_movements m
        WHERE m.personnel_id = _id AND m.cancelled_at IS NULL
     ) THEN
    RAISE EXCEPTION 'Aktif tahakkuk veya ödeme hareketi bulunan kayıt silinemez; önce hareketleri iptal edin veya kaydı Pasif yapın.';
  END IF;
  -- Alt satırlar kaskad ile silinir; denetim kayıtları trigger'lardan yazılır.
  DELETE FROM public.personnel WHERE id = _id;
END $$;

-- 11) Fonksiyon yetkileri ---------------------------------------------------
REVOKE ALL ON FUNCTION public.save_personnel(uuid, text, text, text, uuid, numeric, numeric, date, date, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_personnel_accrual(uuid, date, text, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_personnel_movement(uuid, text, numeric, uuid, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_personnel_movement(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_personnel_accrual(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_personnel(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.save_personnel(uuid, text, text, text, uuid, numeric, numeric, date, date, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_personnel_accrual(uuid, date, text, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_personnel_movement(uuid, text, numeric, uuid, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_personnel_movement(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_personnel_accrual(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_personnel(uuid) TO authenticated;

-- 12) Gider başlıkları ------------------------------------------------------
-- Kasa çıkışları mevcut Gider Özeti / Gelir Gider Raporu'na bu başlıklarla
-- düşer. Başlıklar gider kategorisi yönetiminden yeniden adlandırılabilir.
INSERT INTO public.expense_categories(name) VALUES ('Personel Giderleri'), ('Ortak Ödemeleri')
ON CONFLICT (name) DO NOTHING;

-- Kontrol (isteden): aşağıdaki sorgular kurulumun tamamlandığını gösterir.
-- SELECT proname FROM pg_proc
--  WHERE proname IN ('save_personnel','add_personnel_accrual','create_personnel_movement',
--                    'cancel_personnel_movement','cancel_personnel_accrual','delete_personnel','can_reach_personnel');
-- SELECT relname, relrowsecurity FROM pg_class
--  WHERE relname IN ('personnel','personnel_accruals','personnel_movements');
