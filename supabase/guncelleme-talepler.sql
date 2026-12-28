-- ============================================================================
-- Seyir — veritabanı güncellemesi: Talepler ve onay, proje bütçesi
-- ============================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 19. bölüm; testli.)
-- ÖNCE guncelleme-basvuru.sql çalıştırılmış olmalı (bildirim türleri).
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Tekrar çalıştırılabilir; veri silmez.
-- Neler gelir:
--   * talepler: harcama / satın alma talebi; onaylanınca gider bütçeye kendiliğinden yazılır.
--   * Kimse kendi talebine karar veremez; talep o arada değiştiyse onay işlenmez; talep silinmez, geri çekilir.
--   * "Görür" yetkisi: talep açar, yalnızca kendininkileri görür. "Düzenler": hepsini görür ve karar verir.
--     Rolleri kurulu takımlarda temel role "görür" eklenir; karar yetkisini yönetici verir.
--   * proje_butceleri: projenin planlanan bütçesi (yalnızca bütçeyi görebilenler okur).
-- ============================================================================

-- ---- Tablolar ----
-- Harcama / satın alma talepleri. Talebi açan, durum ve karar alanları veritabanında doldurulur;
-- istemcinin gönderdiği değerlere güvenilmez. Kayıt silinmez (iz kalsın): vazgeçen "geri çeker".
create table if not exists talepler (
  id             text primary key,
  takim_id       text not null references takimlar (id) on delete cascade,
  tur            text not null default 'harcama' check (tur in ('harcama', 'satin_alma')),
  baslik         text not null check (char_length(baslik) between 1 and 200),
  tutar          bigint not null check (tutar between 1 and 1000000000),
  kategori       text not null default 'Diğer' check (char_length(kategori) <= 60),
  proje_id       text not null default '',
  gerekli_tarih  text not null default '' check (char_length(gerekli_tarih) <= 10),
  aciklama       text not null default '' check (char_length(aciklama) <= 2000),
  durum          text not null default 'bekliyor' check (durum in ('bekliyor', 'onaylandi', 'reddedildi', 'geri_cekildi')),
  talep_eden_id  uuid references auth.users (id) on delete set null,
  talep_eden_ad  text not null default '',   -- o günkü adı (kişi ekipten ayrılsa da kayıt okunur kalsın)
  karar_veren_ad text not null default '',
  karar_notu     text not null default '',
  karar_zamani   timestamptz,
  butce_kalem_id text not null default '',   -- onaylanınca açılan bütçe gideri
  olusturma      timestamptz not null default now(),
  surum          integer not null default 1
);
create index if not exists talepler_takim on talepler (takim_id, durum);
create index if not exists talepler_eden on talepler (talep_eden_id);

-- Projenin planlanan bütçesi. Projeler tablosunda DEĞİL: orada olsaydı bütçesi gizli olan üye de okurdu.
create table if not exists proje_butceleri (
  id        text primary key,
  takim_id  text not null references takimlar (id) on delete cascade,
  proje_id  text not null,
  tutar     bigint not null default 0 check (tutar between 0 and 1000000000),   -- 0: plan yok
  olusturma timestamptz not null default now(),
  surum     integer not null default 1,
  unique (takim_id, proje_id)
);

-- Bütçe kalemi hangi projenin? (plan ile harcamayı karşılaştırmak için)
alter table butce_kalemleri add column if not exists proje_id text not null default '';

drop trigger if exists surum_artir on talepler;
create trigger surum_artir before update on talepler for each row execute function surum_artir();
drop trigger if exists surum_artir on proje_butceleri;
create trigger surum_artir before update on proje_butceleri for each row execute function surum_artir();

-- Yeni sekme: rolleri kurulu takımlarda herkes talep açabilsin. Yönetici sonradan değiştirdiyse dokunulmaz.
update takim_rolleri set yetkiler = yetkiler || '{"talepler": "gorur"}'::jsonb
where temel and not (yetkiler ? 'talepler');

-- ---- Yardımcı: hesabın bu takımda görünen adı ----
-- Kadrodaki kişiye bağlıysa o ad; değilse e-postanın @ işaretinden öncesi (adresin tamamı gösterilmez).
create or replace function hesap_adi(hedef_takim text, kim uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select k.ad from takim_uyelikleri u join uyeler k on k.id = u.uye_id and k.takim_id = u.takim_id
     where u.takim_id = hedef_takim and u.kullanici_id = kim),
    (select split_part(p.eposta, '@', 1) from profiller p where p.kullanici_id = kim),
    '');
$$;

-- ---- Tetikleyici: talep açılırken ve düzenlenirken ----
create or replace function talep_hazirla()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.baslik := btrim(new.baslik);
  if new.proje_id <> '' and not exists (select 1 from projeler where id = new.proje_id and takim_id = new.takim_id) then
    new.proje_id := '';
  end if;
  if tg_op = 'INSERT' then
    new.durum := 'bekliyor';
    new.talep_eden_id := auth.uid();
    new.talep_eden_ad := hesap_adi(new.takim_id, auth.uid());
    new.karar_veren_ad := '';
    new.karar_notu := '';
    new.karar_zamani := null;
    new.butce_kalem_id := '';
    new.olusturma := now();
    new.surum := 1;
  end if;
  return new;
end;
$$;

drop trigger if exists talep_hazirla on talepler;
create trigger talep_hazirla before insert or update of baslik, proje_id on talepler
  for each row execute function talep_hazirla();

-- ---- Karar: onayla ya da reddet ----
-- Sekmede "düzenler" yetkisi gerekir; kimse KENDİ talebine karar veremez. beklenen_surum: kararı veren
-- hangi hâlini gördü? Talep o arada değiştiyse (ör. tutar) karar işlenmez. Onay, gideri aynı anda bütçeye yazar.
create or replace function talep_karari(talep_kimligi text, karar text, karar_aciklamasi text, beklenen_surum integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t     talepler%rowtype;
  notu  text := left(btrim(coalesce(karar_aciklamasi, '')), 1000);
  kalem text := '';
begin
  select * into t from talepler where id = talep_kimligi for update;
  if not found or yetki_seviyesi(t.takim_id, 'talepler') < 2 then
    raise exception 'YETKI_YOK';
  end if;
  if t.talep_eden_id is not distinct from auth.uid() then
    raise exception 'KENDI_TALEBIN';
  end if;
  if t.durum <> 'bekliyor' then
    raise exception 'TALEP_KAPANDI';
  end if;
  if beklenen_surum is distinct from t.surum then
    raise exception 'TALEP_DEGISTI';
  end if;
  if karar is null or karar not in ('onaylandi', 'reddedildi') then
    raise exception 'KARAR_GECERSIZ';
  end if;
  if karar = 'reddedildi' and notu = '' then
    raise exception 'NEDEN_GEREKLI';
  end if;
  if karar = 'onaylandi' then
    kalem := gen_random_uuid()::text;
    insert into butce_kalemleri (id, takim_id, tur, baslik, tutar, kategori, tarih, odeyen, aciklama, proje_id)
    values (kalem, t.takim_id, 'gider', t.baslik, t.tutar, t.kategori,
            to_char(now() at time zone 'Europe/Istanbul', 'YYYY-MM-DD'), t.talep_eden_ad, '', t.proje_id);
  end if;
  update talepler
  set durum = karar, karar_notu = notu, karar_veren_ad = hesap_adi(t.takim_id, auth.uid()),
      karar_zamani = now(), butce_kalem_id = kalem
  where id = t.id;
  if t.talep_eden_id is not null then
    perform bildirim_yaz(t.talep_eden_id, t.takim_id, 'talep',
      case when karar = 'onaylandi' then 'Talebin onaylandı: ' else 'Talebin reddedildi: ' end || t.baslik, 'talepler', t.id);
  end if;
end;
$$;

-- Talebi açan, karar verilmeden geri çekebilir
create or replace function talep_geri_cek(talep_kimligi text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t talepler%rowtype;
begin
  select * into t from talepler where id = talep_kimligi for update;
  if not found or t.talep_eden_id is distinct from auth.uid() or yetki_seviyesi(t.takim_id, 'talepler') < 1 then
    raise exception 'YETKI_YOK';
  end if;
  if t.durum <> 'bekliyor' then
    raise exception 'TALEP_KAPANDI';
  end if;
  update talepler set durum = 'geri_cekildi', karar_zamani = now() where id = t.id;
end;
$$;

-- ---- Bildirim: yeni talep, karar verebilen herkese ----
alter table bildirimler drop constraint if exists bildirimler_tur_check;
alter table bildirimler add constraint bildirimler_tur_check check (tur in ('gorev', 'davet', 'rol', 'bahsetme', 'yorum', 'basvuru', 'talep'));

create or replace function talep_bildirimi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kim record;
begin
  for kim in select u.kullanici_id from takim_uyelikleri u where u.takim_id = new.takim_id
  loop
    if kullanici_seviyesi(new.takim_id, 'talepler', kim.kullanici_id) >= 2 then
      perform bildirim_yaz(kim.kullanici_id, new.takim_id, 'talep', 'Onay bekleyen talep: ' || new.baslik, 'talepler', new.id);
    end if;
  end loop;
  return null;
end;
$$;

drop trigger if exists talep_bildirimi on talepler;
create trigger talep_bildirimi after insert on talepler for each row execute function talep_bildirimi();

-- ---- İşlem geçmişi ve anlık sinyal ----
-- Taleplerin geçmişi yalnızca yöneticiye ('yonetim'): "görür" yetkisi olan başkasının talebini göremez,
-- geçmişte başlığını da görmemeli. Sinyal kişisel veri taşımaz, sekmeyi görene gider.
drop trigger if exists islem_gecmisi on talepler;
create trigger islem_gecmisi after insert or update or delete on talepler for each row execute function islem_kaydet('yonetim');
drop trigger if exists islem_gecmisi on proje_butceleri;
create trigger islem_gecmisi after insert or update or delete on proje_butceleri for each row execute function islem_kaydet('butce');
drop trigger if exists canli_sinyal on talepler;
create trigger canli_sinyal after insert or update or delete on talepler for each row execute function canli_sinyal_ver('talepler');
drop trigger if exists canli_sinyal on proje_butceleri;
create trigger canli_sinyal after insert or update or delete on proje_butceleri for each row execute function canli_sinyal_ver('butce');

-- ---- Yetkiler ----
revoke all on talepler, proje_butceleri from anon;
revoke all on talepler, proje_butceleri from authenticated;
-- Durum ve karar sütunlarına istemcinin yazma izni yok; silme izni hiç yok
grant select, insert on talepler to authenticated;
grant update (tur, baslik, tutar, kategori, proje_id, gerekli_tarih, aciklama) on talepler to authenticated;
grant select, insert on proje_butceleri to authenticated;
grant update (tutar) on proje_butceleri to authenticated;

revoke all on function hesap_adi(text, uuid) from public, anon, authenticated;
revoke all on function talep_hazirla() from public, anon, authenticated;
revoke all on function talep_bildirimi() from public, anon, authenticated;
revoke all on function talep_karari(text, text, text, integer) from public, anon;
revoke all on function talep_geri_cek(text) from public, anon;
grant execute on function talep_karari(text, text, text, integer) to authenticated;
grant execute on function talep_geri_cek(text) to authenticated;

-- ---- Satır kuralları (RLS) ----
alter table talepler        enable row level security;
alter table proje_butceleri enable row level security;

-- "görür": talep açar, yalnızca kendininkileri görür. "düzenler": hepsini görür, karar verir.
drop policy if exists talepler_oku on talepler;
create policy talepler_oku on talepler for select to authenticated
  using (yetki_seviyesi(takim_id, 'talepler') >= case when talep_eden_id = auth.uid() then 1 else 2 end);
drop policy if exists talepler_ekle on talepler;
create policy talepler_ekle on talepler for insert to authenticated
  with check (yetki_seviyesi(takim_id, 'talepler') >= 1 and talep_eden_id = auth.uid());
-- Düzenleme: yalnızca talebi açan, yalnızca karar beklerken
drop policy if exists talepler_guncelle on talepler;
create policy talepler_guncelle on talepler for update to authenticated
  using (talep_eden_id = auth.uid() and durum = 'bekliyor' and yetki_seviyesi(takim_id, 'talepler') >= 1)
  with check (talep_eden_id = auth.uid() and durum = 'bekliyor' and yetki_seviyesi(takim_id, 'talepler') >= 1);

drop policy if exists proje_butceleri_oku on proje_butceleri;
create policy proje_butceleri_oku on proje_butceleri for select to authenticated
  using (yetki_seviyesi(takim_id, 'butce') >= 1);
drop policy if exists proje_butceleri_ekle on proje_butceleri;
create policy proje_butceleri_ekle on proje_butceleri for insert to authenticated
  with check (yetki_seviyesi(takim_id, 'butce') >= 2);
drop policy if exists proje_butceleri_guncelle on proje_butceleri;
create policy proje_butceleri_guncelle on proje_butceleri for update to authenticated
  using (yetki_seviyesi(takim_id, 'butce') >= 2) with check (yetki_seviyesi(takim_id, 'butce') >= 2);
