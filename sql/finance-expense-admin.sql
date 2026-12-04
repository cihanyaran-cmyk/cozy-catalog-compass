-- Kasa & Finans: gider başlığı ve hesap yönetimi (düzenle / sil)
-- ---------------------------------------------------------------------------
-- Lovable bu projede `supabase/migrations/` ve `drizzle/` klasörlerini yönettiği
-- için bu dosya bilerek repo kökündeki `sql/` klasöründe durur.
-- Supabase panelinde SQL Editor'e yapıştırıp BİR KEZ çalıştırın.
-- Çalıştırılmazsa: kasa ekranındaki "düzenle / sil" düğmeleri
-- "veritabanı güncellemesi gerekli" hatası verir; müşteri iadesi ve raporda
-- sorun olmaz.
-- ---------------------------------------------------------------------------

-- 1) Gider başlıkları: güncelleme ve silme izinleri + rol denetimli politikalar
GRANT UPDATE, DELETE ON public.expense_categories TO authenticated;

DROP POLICY IF EXISTS "category_update" ON public.expense_categories;
CREATE POLICY "category_update" ON public.expense_categories FOR UPDATE TO authenticated
  USING (public.can_any(ARRAY['accounting']::public.app_role[]))
  WITH CHECK (public.can_any(ARRAY['accounting']::public.app_role[]));

DROP POLICY IF EXISTS "category_delete" ON public.expense_categories;
CREATE POLICY "category_delete" ON public.expense_categories FOR DELETE TO authenticated
  USING (public.can_any(ARRAY['accounting']::public.app_role[]));

-- Ekleme kadar güncelleme / silme de denetim kaydına yazılır.
DROP TRIGGER IF EXISTS audit_expense_categories ON public.expense_categories;
CREATE TRIGGER audit_expense_categories
  AFTER INSERT OR UPDATE OR DELETE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.log_change();

-- 2) Gider başlığını yeniden adlandırır ve mevcut hareketleri yeni başlığa taşır.
CREATE OR REPLACE FUNCTION public.rename_expense_category(_old text, _new text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  old_name text := trim(coalesce(_old, ''));
  new_name text := trim(coalesce(_new, ''));
BEGIN
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  IF length(old_name) NOT BETWEEN 1 AND 80 OR length(new_name) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Gider başlığı 1-80 karakter olmalı';
  END IF;
  IF old_name = new_name THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.expense_categories WHERE name = old_name) THEN
    RAISE EXCEPTION 'Gider başlığı bulunamadı';
  END IF;
  IF EXISTS (SELECT 1 FROM public.expense_categories WHERE name = new_name) THEN
    RAISE EXCEPTION 'Bu gider başlığı zaten var';
  END IF;
  UPDATE public.expense_categories SET name = new_name WHERE name = old_name;
  -- Hareketler silinmez; yalnızca başlık adı güncellenir (bakiye etkisi yok).
  UPDATE public.cash_movements SET category = new_name WHERE category = old_name;
END $$;

-- 3) Gider başlığını siler; kullanımdaki hareketler `Diğer` başlığına taşınır.
CREATE OR REPLACE FUNCTION public.delete_expense_category(_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  target_name text := trim(coalesce(_name, ''));
BEGIN
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  IF length(target_name) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'Geçerli bir gider başlığı seçin';
  END IF;
  UPDATE public.cash_movements SET category = 'Diğer' WHERE category = target_name;
  DELETE FROM public.expense_categories WHERE name = target_name;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gider başlığı bulunamadı (varsayılan başlıklar silinemez)';
  END IF;
END $$;

-- 4) Hesabı siler; hareketi, bakiyesi veya bağlı ödemesi varsa engeller.
--    (Böyle durumlarda arayüz "Pasife al" seçeneğini kullanır.)
CREATE OR REPLACE FUNCTION public.delete_cash_account(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  acc public.cash_accounts;
  used bigint;
BEGIN
  IF NOT public.can_any(ARRAY['accounting']::public.app_role[]) THEN
    RAISE EXCEPTION 'Muhasebe yetkisi gerekli';
  END IF;
  SELECT * INTO acc FROM public.cash_accounts WHERE id = _id FOR UPDATE;
  IF acc.id IS NULL THEN
    RAISE EXCEPTION 'Hesap bulunamadı';
  END IF;
  SELECT
    (SELECT count(*) FROM public.cash_movements WHERE account_id = _id)
    + (SELECT count(*) FROM public.finance_transfers
         WHERE (source_kind = 'cash' AND source_id = _id)
            OR (target_kind = 'cash' AND target_id = _id))
    + (SELECT count(*) FROM public.payments WHERE account_id = _id)
    + (SELECT count(*) FROM public.supplier_payments WHERE account_id = _id)
  INTO used;
  IF used > 0 OR coalesce(acc.balance, 0) <> 0 THEN
    RAISE EXCEPTION 'Hareketi, bakiyesi veya bağlı ödemesi olan hesap silinemez; pasife alın';
  END IF;
  DELETE FROM public.cash_accounts WHERE id = _id;
END $$;

-- 5) Fonksiyon yetkileri: yalnızca uygulamaya giriş yapmış personel çağırabilir.
REVOKE ALL ON FUNCTION public.rename_expense_category(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_expense_category(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_cash_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_expense_category(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_expense_category(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_cash_account(uuid) TO authenticated;

-- Kontrol (isteden): aşağıdaki sorgu üç fonksiyonun da tanımlı olduğunu gösterir.
-- SELECT proname FROM pg_proc
--  WHERE proname IN ('rename_expense_category','delete_expense_category','delete_cash_account');
