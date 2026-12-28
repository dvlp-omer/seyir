-- ===========================================================================
-- Seyir — veritabanı güncellemesi: iki adımlı giriş
-- ===========================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 20. bölüm; testli.)
-- ÖNCE öbür guncelleme-*.sql dosyaları çalıştırılmış olmalı; bu dosya EN SON çalışır.
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Veri silmez; tekrar çalıştırmak zararsızdır. İki adımlı girişi açmamış kimse için bir şey değişmez.
--
-- Telefonunu da kurtarma kodlarını da kaybeden biri için son çare (e-postayı değiştir,
-- kişinin gerçekten o kişi olduğundan emin ol):
--   delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'kisi@ornek.test');

-- ---- Tablolar ----
-- Kurtarma kodu telefon doğrulamasını (auth.mfa_factors satırını) siler. Bu izin
-- yoksa telefonunu kaybeden kişi hesabına dönemez: o zaman hiçbir şey kurma, dur.
do $$
begin
  if not has_table_privilege('auth.mfa_factors', 'SELECT') or not has_table_privilege('auth.mfa_factors', 'DELETE') then
    raise exception 'Bu hesap auth.mfa_factors tablosunu okuyamıyor ya da silemiyor; iki adımlı giriş kurulmadı.';
  end if;
end;
$$;

-- Tek kullanımlık kurtarma kodları. Kodun kendisi DEĞİL, özeti durur; kimse okuyamaz.
create table if not exists kurtarma_kodlari (
  kullanici_id uuid not null references auth.users (id) on delete cascade,
  ozet         text not null,
  primary key (kullanici_id, ozet)
);

-- Yanlış kurtarma kodu denemeleri (deneme sınırı için)
create table if not exists kurtarma_denemeleri (
  kullanici_id uuid not null references auth.users (id) on delete cascade,
  zaman        timestamptz not null default now()
);
create index if not exists kurtarma_denemeleri_sira on kurtarma_denemeleri (kullanici_id, zaman);

-- ---- Kural: hesapta iki adımlı giriş açıksa kodu girilmemiş oturum hiçbir şey göremez ----
-- Supabase, kod girilince oturumun jetonuna aal = 'aal2' yazar; yalnızca şifreyle girilmişse 'aal1'.
create or replace function ikinci_adim_tamam()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;

-- 1. katman: REST'e gelen HER istekten önce çalışır (tablolar ve fonksiyonlar).
-- Tek istisna: telefonunu kaybeden kişinin kurtarma kodu.
create or replace function istek_kapisi()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or ikinci_adim_tamam() then
    return;
  end if;
  if coalesce(current_setting('request.path', true), '') ~ '(^|/)rpc/kurtarma_kodu_kullan/?$' then
    return;
  end if;
  raise exception 'IKINCI_ADIM' using errcode = '42501';
end;
$$;

-- 2. katman: tablo kuralları. REST dışındaki yolları (anlık güncelleme, dosyalar) da kapatır.
-- "restrictive": öbür kurallara EK olarak sağlanması gerekir.
do $$
declare
  tablo text;
begin
  for tablo in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    execute format('drop policy if exists ikinci_adim on public.%I', tablo);
    execute format('create policy ikinci_adim on public.%I as restrictive for all to authenticated
      using ((select ikinci_adim_tamam())) with check ((select ikinci_adim_tamam()))', tablo);
  end loop;
end;
$$;
drop policy if exists ekler_ikinci_adim on storage.objects;
create policy ekler_ikinci_adim on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'ekler' or (select ikinci_adim_tamam()))
  with check (bucket_id <> 'ekler' or (select ikinci_adim_tamam()));

-- ---- Kurtarma kodları ----
create or replace function kurtarma_ozeti(kim uuid, kod text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(kim::text || ':' || regexp_replace(lower(coalesce(kod, '')), '[^0-9a-f]', '', 'g'), 'UTF8')), 'hex');
$$;

-- 10 yeni kod üretir, eskileri geçersiz olur. Kodlar yalnızca burada, bir kez görünür.
create or replace function kurtarma_kodlari_uret()
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  kodlar text[] := '{}';
  ham    text;
begin
  if auth.uid() is null or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'IKINCI_ADIM' using errcode = '42501';
  end if;
  delete from kurtarma_kodlari where kullanici_id = auth.uid();
  for i in 1..10 loop
    ham := left(replace(gen_random_uuid()::text, '-', ''), 12); -- 48 rastgele bit
    insert into kurtarma_kodlari (kullanici_id, ozet) values (auth.uid(), kurtarma_ozeti(auth.uid(), ham));
    kodlar := kodlar || (left(ham, 4) || '-' || substr(ham, 5, 4) || '-' || right(ham, 4));
  end loop;
  return kodlar;
end;
$$;

create or replace function kurtarma_kodu_sayisi()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer from kurtarma_kodlari where kullanici_id = auth.uid();
$$;

-- Doğru kod: hesabın iki adımlı girişi KAPANIR, kalan kodlar silinir; kişi yeniden kurar.
-- Sonuç metin döner (hata fırlatılsa yanlış deneme kaydı da geri alınırdı): tamam | yanlis | cok_deneme
create or replace function kurtarma_kodu_kullan(kod text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  ben uuid := auth.uid();
begin
  if ben is null then
    raise exception 'YETKI_YOK' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('kurtarma:' || ben::text, 0)); -- aynı anda denemeler sınırı aşmasın
  delete from kurtarma_denemeleri where kullanici_id = ben and zaman < now() - interval '15 minutes';
  if (select count(*) from kurtarma_denemeleri where kullanici_id = ben) >= 5 then
    return 'cok_deneme';
  end if;
  if not exists (select 1 from kurtarma_kodlari where kullanici_id = ben and ozet = kurtarma_ozeti(ben, kod)) then
    insert into kurtarma_denemeleri (kullanici_id) values (ben);
    return 'yanlis';
  end if;
  delete from auth.mfa_factors where user_id = ben;
  delete from kurtarma_kodlari where kullanici_id = ben;
  delete from kurtarma_denemeleri where kullanici_id = ben;
  return 'tamam';
end;
$$;

-- ---- Yetkiler ----
alter table kurtarma_kodlari enable row level security;
alter table kurtarma_denemeleri enable row level security;
revoke all on kurtarma_kodlari, kurtarma_denemeleri from anon;
revoke all on kurtarma_kodlari, kurtarma_denemeleri from authenticated;
drop policy if exists kurtarma_kodlari_yok on kurtarma_kodlari;
create policy kurtarma_kodlari_yok on kurtarma_kodlari for select to authenticated using (false);
drop policy if exists kurtarma_denemeleri_yok on kurtarma_denemeleri;
create policy kurtarma_denemeleri_yok on kurtarma_denemeleri for select to authenticated using (false);

revoke all on function ikinci_adim_tamam() from public, anon;
revoke all on function kurtarma_ozeti(uuid, text) from public, anon, authenticated;
revoke all on function kurtarma_kodlari_uret() from public, anon;
revoke all on function kurtarma_kodu_sayisi() from public, anon;
revoke all on function kurtarma_kodu_kullan(text) from public, anon;
grant execute on function ikinci_adim_tamam() to authenticated;
grant execute on function kurtarma_kodlari_uret() to authenticated;
grant execute on function kurtarma_kodu_sayisi() to authenticated;
grant execute on function kurtarma_kodu_kullan(text) to authenticated;
-- Kapı her istekte çalışır; ziyaretçinin (başvuru formu) isteğinde de çağrılabilmeli. Veri döndürmez.
grant execute on function istek_kapisi() to anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function istek_kapisi() to service_role; -- gönderim fonksiyonu (19b. bölüm)
  end if;
end;
$$;

-- Kapıyı REST'e bağla (Supabase'in "pre-request" ayarı)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    alter role authenticator set pgrst.db_pre_request = 'public.istek_kapisi';
    notify pgrst, 'reload config';
  end if;
end;
$$;
notify pgrst, 'reload schema';
