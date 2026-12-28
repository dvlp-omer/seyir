-- ===========================================================================
-- Seyir — veritabanı güncellemesi: verilerimi indir, hesabımı sil
-- ===========================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 21. bölüm; testli.)
-- ÖNCE öbür guncelleme-*.sql dosyaları çalıştırılmış olmalı.
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Yalnızca fonksiyon ekler; çalıştırmak hiçbir hesabı ya da kaydı silmez. Tekrar çalıştırmak zararsızdır.

-- ---- Yardımcılar ----
-- Hesabı veritabanından silme izni yoksa kurma, dur (yarım çalışan bir "hesabımı sil" düğmesi olmasın).
do $$
begin
  if not has_table_privilege('auth.users', 'DELETE') then
    raise exception 'Bu hesap auth.users tablosundan silemiyor; hesap silme kurulmadı.';
  end if;
end;
$$;

-- Bu hesap silinirse takımlarına ne olur?
--   silinecek : başka üyesi yok; takım ve içindeki her şey silinir
--   devredilecek : kurucusu bu hesap; kurucu, en eski öbür yönetici olur
--   engel     : üyeleri var ama başka yöneticisi yok; önce biri yönetici yapılmalı
--   kalir     : yalnızca üyelik silinir
create or replace function hesap_takimlari(kim uuid)
returns table (takim_id text, ad text, sonuc text, yeni_kurucu uuid)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.ad,
         case when not exists (select 1 from takim_uyelikleri o where o.takim_id = t.id and o.kullanici_id <> kim) then 'silinecek'
              when t.olusturan_id = kim then case when y.kullanici_id is null then 'engel' else 'devredilecek' end
              when b.yonetici and y.kullanici_id is null then 'engel'
              else 'kalir' end,
         y.kullanici_id
  from takimlar t
  left join takim_uyelikleri b on b.takim_id = t.id and b.kullanici_id = kim
  left join lateral (
    select o.kullanici_id from takim_uyelikleri o
    where o.takim_id = t.id and o.kullanici_id <> kim and (o.yonetici or o.kullanici_id = t.olusturan_id)
    order by o.olusturma, o.kullanici_id limit 1
  ) y on true
  where t.olusturan_id = kim or b.kullanici_id is not null;
$$;

-- ---- Hesabımı sil ----
-- Pencerede gösterilir: { takimlar: [{ id, ad, sonuc }], kurulum_yoneticisi: true = önce başka bir kurulum yöneticisi gerekir }
create or replace function hesap_silme_ozeti()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'takimlar', coalesce((select jsonb_agg(jsonb_build_object('id', h.takim_id, 'ad', h.ad, 'sonuc', h.sonuc) order by h.ad)
                          from hesap_takimlari(auth.uid()) h), '[]'::jsonb),
    'kurulum_yoneticisi', yonetici_mi()
      and not exists (select 1 from profiller where rol = 'yonetici' and kullanici_id <> auth.uid()));
$$;

-- silinecek_takimlar: kullanıcıya gösterilip onaylanan liste. Arada değiştiyse hiçbir şey silinmez.
create or replace function hesabimi_sil(silinecek_takimlar text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ben    uuid := auth.uid();
  posta  text;
  giris  bigint;
begin
  if ben is null then
    raise exception 'YETKI_YOK' using errcode = '42501';
  end if;
  -- Açık kalmış bir ekrandan silinmesin: son 10 dakikada şifre (ya da kod) girilmiş olmalı.
  -- "amr": Supabase'in jetona yazdığı giriş yöntemleri ve saatleri; jeton yenilenince değişmez.
  select max((e ->> 'timestamp')::bigint) into giris
  from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) e
  where jsonb_typeof(e) = 'object';
  if giris is null or giris < extract(epoch from now()) - 600 then
    raise exception 'TAZE_GIRIS';
  end if;

  -- Takımları kilitle: bu sırada biri katılamasın ya da takım değişmesin
  perform 1 from takimlar t
  where t.olusturan_id = ben or exists (select 1 from takim_uyelikleri u where u.takim_id = t.id and u.kullanici_id = ben)
  order by t.id for update;
  -- Son iki kurulum yöneticisi aynı anda silinmesin
  perform 1 from profiller where rol = 'yonetici' order by kullanici_id for update;

  if (hesap_silme_ozeti() ->> 'kurulum_yoneticisi')::boolean then
    raise exception 'TEK_KURULUM_YONETICISI';
  end if;
  if exists (select 1 from hesap_takimlari(ben) where sonuc = 'engel') then
    raise exception 'TEK_YONETICI';
  end if;
  if exists (select takim_id from hesap_takimlari(ben) where sonuc = 'silinecek'
             except select unnest(coalesce(silinecek_takimlar, '{}')))
     or exists (select unnest(coalesce(silinecek_takimlar, '{}'))
                except select takim_id from hesap_takimlari(ben) where sonuc = 'silinecek') then
    raise exception 'TAKIMLAR_DEGISTI';
  end if;

  update takimlar t set olusturan_id = h.yeni_kurucu
  from hesap_takimlari(ben) h where h.takim_id = t.id and h.sonuc = 'devredilecek';
  delete from takimlar where id = any (coalesce(silinecek_takimlar, '{}'));

  select lower(email) into posta from auth.users where id = ben;
  delete from izinli_epostalar where lower(eposta) = posta;
  delete from takim_davetleri where lower(eposta) = posta;
  -- Üyelikler, profil, bildirimler, kurtarma kodları ve oturumlar hesapla birlikte silinir
  delete from auth.users where id = ben;
end;
$$;

-- ---- Verilerimi indir ----
-- Hesaba bağlı kayıtlar. Başkalarının verisi ve gizli sekmelerin içeriği girmez.
create or replace function verilerim()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'hesap', (select jsonb_build_object('eposta', k.email, 'hesap_acilis', k.created_at, 'kurulum_yoneticisi', yonetici_mi())
              from auth.users k where k.id = auth.uid()),
    'takimlar', coalesce((select jsonb_agg(jsonb_build_object(
                    'takim', t.ad, 'katilma', u.olusturma, 'kurucu', t.olusturan_id = auth.uid(), 'yonetici', u.yonetici,
                    'kadrodaki_ad', m.ad, 'kadrodaki_rol', m.rol,
                    'roller', (select coalesce(jsonb_agg(r.ad order by r.ad), '[]'::jsonb) from takim_rolleri r where r.takim_id = t.id and r.id = any (u.rol_idleri))) order by t.ad)
                  from takim_uyelikleri u join takimlar t on t.id = u.takim_id
                  left join uyeler m on m.id = u.uye_id and m.takim_id = u.takim_id
                  where u.kullanici_id = auth.uid()), '[]'::jsonb),
    'gorevlerim', coalesce((select jsonb_agg(jsonb_build_object('takim', t.ad, 'baslik', g.baslik, 'aciklama', g.aciklama, 'durum', g.durum, 'bitis_tarihi', g.bitis_tarihi) order by g.olusturma)
                  from takim_uyelikleri u join takimlar t on t.id = u.takim_id
                  join gorevler g on g.takim_id = u.takim_id and g.sorumlu_id = u.uye_id
                  where u.kullanici_id = auth.uid() and u.uye_id <> '' and yetki_seviyesi(u.takim_id, 'gorevler') >= 1), '[]'::jsonb),
    'taleplerim', coalesce((select jsonb_agg(jsonb_build_object('takim', t.ad, 'tur', x.tur, 'baslik', x.baslik, 'tutar', x.tutar, 'aciklama', x.aciklama,
                    'izin_turu', x.izin_turu, 'izin_baslangic', x.izin_baslangic, 'izin_bitis', x.izin_bitis, 'durum', x.durum, 'karar_notu', x.karar_notu, 'olusturma', x.olusturma) order by x.olusturma)
                  from talepler x join takimlar t on t.id = x.takim_id where x.talep_eden_id = auth.uid()), '[]'::jsonb),
    'yorumlarim', coalesce((select jsonb_agg(jsonb_build_object('takim', t.ad, 'metin', y.metin, 'olusturma', y.olusturma) order by y.olusturma)
                  from yorumlar y join takimlar t on t.id = y.takim_id where y.yazan_id = auth.uid()), '[]'::jsonb),
    'yukledigim_dosyalar', coalesce((select jsonb_agg(jsonb_build_object('takim', t.ad, 'dosya', e.ad, 'boyut', e.boyut, 'olusturma', e.olusturma) order by e.olusturma)
                  from ekler e join takimlar t on t.id = e.takim_id where e.yukleyen_id = auth.uid()), '[]'::jsonb),
    'bildirimlerim', coalesce((select jsonb_agg(jsonb_build_object('baslik', b.baslik, 'okundu', b.okundu, 'zaman', b.zaman) order by b.zaman)
                  from bildirimler b where b.kullanici_id = auth.uid()), '[]'::jsonb),
    -- Kaydın içeriği değil, yalnızca ne zaman ne yaptığım (içerik artık göremediğim bir sekmeden olabilir)
    'islemlerim', coalesce((select jsonb_agg(jsonb_build_object('takim', t.ad, 'bolum', i.tablo, 'islem', i.islem, 'zaman', i.zaman) order by i.zaman)
                  from islem_gecmisi i join takimlar t on t.id = i.takim_id where i.kullanici_id = auth.uid()), '[]'::jsonb));
$$;

-- ---- Yetkiler ----
revoke all on function hesap_takimlari(uuid) from public, anon, authenticated;
revoke all on function hesap_silme_ozeti() from public, anon;
revoke all on function hesabimi_sil(text[]) from public, anon;
revoke all on function verilerim() from public, anon;
grant execute on function hesap_silme_ozeti() to authenticated;
grant execute on function hesabimi_sil(text[]) to authenticated;
grant execute on function verilerim() to authenticated;
notify pgrst, 'reload schema';
