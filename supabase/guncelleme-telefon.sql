-- ===========================================================================
-- Seyir — veritabanı güncellemesi: telefona bildirim
-- ===========================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 19b. bölüm; testli.)
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Sonra gönderim fonksiyonu kurulur: SUPABASE_KURULUM.md > Telefona bildirim.
-- Veri silmez; tekrar çalıştırmak zararsızdır. Fonksiyon kurulana kadar hiçbir şey gönderilmez.

-- ---- Tablolar ----
-- Gönderim yalnızca oturumu açık cihazlara yapılır; oturum tablosu okunamıyorsa kurma, dur.
do $$
begin
  if not has_table_privilege('auth.sessions', 'SELECT') then
    raise exception 'Bu hesap auth.sessions tablosunu okuyamıyor; telefona bildirim kurulmadı.';
  end if;
  -- İkisi de Supabase'in ücretsiz planında var (yerel denemede yoksa atlanır)
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
  end if;
end;
$$;

-- Bildirim açılan cihazlar. İstemci bu tabloya doğrudan erişemez (yalnızca aşağıdaki fonksiyonlar).
create table if not exists push_aboneleri (
  uc           text primary key check (char_length(uc) <= 1000 and uc ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'),
  kullanici_id uuid not null references auth.users (id) on delete cascade,
  oturum_id    uuid not null,
  p256dh       text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth         text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  dil          text not null default 'tr' check (dil in ('tr', 'en')),
  gunluk       boolean not null default true,
  son_deneme   timestamptz,
  olusturma    timestamptz not null default now()
);
create index if not exists push_aboneleri_kullanici on push_aboneleri (kullanici_id);

-- Tek satır. Anahtarları ve adresi gönderim fonksiyonu ilk çalıştığında kendisi yazar (push_kur).
create table if not exists push_ayar (
  tek          boolean primary key default true check (tek),
  gizli        text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  url          text not null default '',
  apikey       text not null default '',
  acik_anahtar text not null default '',
  ozel_anahtar jsonb,
  son_gunluk   date
);
insert into push_ayar (tek) values (true) on conflict do nothing;

-- ---- Cihazım ----
create or replace function push_abone_ol(p_uc text, p_p256dh text, p_auth text, p_dil text, p_gunluk boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  oturum uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
begin
  if auth.uid() is null or oturum is null then
    raise exception 'YETKI_YOK';
  end if;
  -- Aynı cihazda başka hesap açıldıysa cihaz ona geçer. p_gunluk boşsa eski tercih kalır.
  insert into push_aboneleri as a (uc, kullanici_id, oturum_id, p256dh, auth, dil, gunluk)
  values (p_uc, auth.uid(), oturum, p_p256dh, p_auth, case when p_dil = 'en' then 'en' else 'tr' end, coalesce(p_gunluk, true))
  on conflict (uc) do update set kullanici_id = excluded.kullanici_id, oturum_id = excluded.oturum_id,
    p256dh = excluded.p256dh, auth = excluded.auth, dil = excluded.dil,
    gunluk = case when p_gunluk is null and a.kullanici_id = excluded.kullanici_id then a.gunluk else excluded.gunluk end;
  -- Hesap başına en çok 10 cihaz: en eskiler düşer
  delete from push_aboneleri where uc in (
    select uc from push_aboneleri where kullanici_id = auth.uid() and uc <> p_uc order by olusturma desc offset 9);
end;
$$;

create or replace function push_abone_sil(p_uc text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from push_aboneleri where uc = p_uc and kullanici_id = auth.uid();
$$;

-- Bu cihazın durumu: null (kayıtlı değil) ya da { gunluk }
create or replace function push_durumu(p_uc text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('gunluk', gunluk) from push_aboneleri where uc = p_uc and kullanici_id = auth.uid();
$$;

-- ---- Gönderim ----
-- Kişinin oturumu açık cihazlarına yollar; kaç cihaz olduğunu döndürür. Çıkış yapılan (ya da başka yerden
-- kapatılan) oturumun cihazına gitmez. Hata olursa asıl işlemi (görev kaydı vb.) ASLA bozmaz.
create or replace function push_gonder(kim uuid, mesaj jsonb, yalniz_gunluk boolean default false)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  ayar push_ayar;
  hedef jsonb;
begin
  select * into ayar from push_ayar;
  if coalesce(ayar.url, '') = '' then
    return 0; -- gönderim fonksiyonu henüz kurulmamış
  end if;
  select jsonb_agg(jsonb_build_object('uc', a.uc, 'p256dh', a.p256dh, 'auth', a.auth, 'dil', a.dil)) into hedef
  from push_aboneleri a
  where a.kullanici_id = kim and (a.gunluk or not yalniz_gunluk)
    and exists (select 1 from auth.sessions s where s.id = a.oturum_id and s.user_id = kim);
  if hedef is null then
    return 0;
  end if;
  perform net.http_post(
    url := ayar.url || '/functions/v1/bildirim-gonder',
    body := jsonb_build_object('mesaj', mesaj, 'aboneler', hedef),
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', ayar.apikey, 'x-push-gizli', ayar.gizli),
    timeout_milliseconds := 15000);
  return jsonb_array_length(hedef);
exception when others then
  raise warning 'push_gonder: %', sqlerrm;
  return 0;
end;
$$;

-- Zildeki her yeni bildirim telefona da gider
create or replace function bildirim_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform push_gonder(new.kullanici_id, jsonb_build_object(
    'baslik', (select ad from takimlar where id = new.takim_id), 'govde', new.baslik, 'ekran', new.ekran, 'bildirim_id', new.id));
  return null;
end;
$$;
drop trigger if exists bildirim_push on bildirimler;
create trigger bildirim_push after insert on bildirimler for each row execute function bildirim_push();

-- Ayarlar'daki "Deneme gönder" (20 saniyede bir)
create or replace function push_deneme()
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  update push_aboneleri set son_deneme = now()
  where kullanici_id = auth.uid() and (son_deneme is null or son_deneme < now() - interval '20 seconds');
  if not found then
    return -1;
  end if;
  return push_gonder(auth.uid(), jsonb_build_object('baslik', 'Seyir', 'govde', 'Deneme bildirimi: telefonun hazır.', 'ekran', 'ayarlar'));
end;
$$;

-- Her sabah tek özet: gecikenler ve bugünkü işler. Görmeye yetkisi olmayan sekme sayılmaz; iş yoksa bildirim yok.
create or replace function push_gunluk(gun date default (now() at time zone 'Europe/Istanbul')::date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  kim uuid;
  geciken integer;
  teslim integer;
  toplanti integer;
  son_tarih integer;
  ozet text;
  toplam integer := 0;
begin
  update push_ayar set son_gunluk = gun where son_gunluk is distinct from gun;
  if not found then
    return 0; -- bugün zaten gönderildi
  end if;
  for kim in select distinct kullanici_id from push_aboneleri where gunluk loop
    select count(*) filter (where g.bitis_tarihi < gun::text), count(*) filter (where g.bitis_tarihi = gun::text)
      into geciken, teslim
    from takim_uyelikleri u join gorevler g on g.takim_id = u.takim_id and g.sorumlu_id = u.uye_id
    where u.kullanici_id = kim and u.uye_id <> '' and g.durum <> 'bitti' and g.bitis_tarihi <> ''
      and kullanici_seviyesi(u.takim_id, 'gorevler', kim) >= 1;
    select count(*) into toplanti
    from takim_uyelikleri u join toplantilar t on t.takim_id = u.takim_id
    where u.kullanici_id = kim and t.tarih = gun::text and (t.katilimci_idler = '[]'::jsonb or (u.uye_id <> '' and t.katilimci_idler ? u.uye_id))
      and kullanici_seviyesi(u.takim_id, 'toplantilar', kim) >= 1;
    select count(*) into son_tarih
    from takim_uyelikleri u join son_tarihler s on s.takim_id = u.takim_id
    where u.kullanici_id = kim and s.tarih = gun::text and not s.tamamlandi
      and kullanici_seviyesi(u.takim_id, 'tarihler', kim) >= 1;
    ozet := concat_ws(' · ',
      case when geciken > 0 then geciken || ' gecikmiş görev' end,
      case when teslim > 0 then 'bugün ' || teslim || ' görev teslimi' end,
      case when toplanti > 0 then 'bugün ' || toplanti || ' toplantı' end,
      case when son_tarih > 0 then 'bugün ' || son_tarih || ' son tarih' end);
    if ozet <> '' then
      toplam := toplam + push_gonder(kim, jsonb_build_object('baslik', 'Bugünün özeti', 'govde', ozet, 'ekran', 'ozet', 'gunluk', true), true);
    end if;
  end loop;
  return toplam;
end;
$$;

-- ---- Gönderim fonksiyonunun kullandıkları (yalnızca sunucu anahtarı) ----
create or replace function push_kur(p_url text, p_apikey text, p_acik text, p_ozel jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update push_ayar set url = p_url, apikey = p_apikey where (url, apikey) is distinct from (p_url, p_apikey);
  -- Anahtar bir kez yazılır; değişirse bütün cihazların aboneliği boşa düşerdi
  if p_acik is not null and p_ozel is not null then
    update push_ayar set acik_anahtar = p_acik, ozel_anahtar = p_ozel where acik_anahtar = '';
  end if;
  return (select to_jsonb(a) - 'tek' - 'son_gunluk' from push_ayar a);
end;
$$;

create or replace function push_olu_sil(p_uclar text[])
returns void
language sql
security definer
set search_path = public
as $$
  delete from push_aboneleri where uc = any (p_uclar);
$$;

-- ---- Yetkiler ----
alter table push_aboneleri enable row level security;
alter table push_ayar enable row level security;
revoke all on push_aboneleri, push_ayar from anon;
revoke all on push_aboneleri, push_ayar from authenticated;
drop policy if exists push_aboneleri_yok on push_aboneleri;
create policy push_aboneleri_yok on push_aboneleri for select to authenticated using (false);
drop policy if exists push_ayar_yok on push_ayar;
create policy push_ayar_yok on push_ayar for select to authenticated using (false);

revoke all on function push_gonder(uuid, jsonb, boolean) from public, anon, authenticated;
revoke all on function bildirim_push() from public, anon, authenticated;
revoke all on function push_gunluk(date) from public, anon, authenticated;
revoke all on function push_kur(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function push_olu_sil(text[]) from public, anon, authenticated;
revoke all on function push_abone_ol(text, text, text, text, boolean) from public, anon;
revoke all on function push_abone_sil(text) from public, anon;
revoke all on function push_durumu(text) from public, anon;
revoke all on function push_deneme() from public, anon;
grant execute on function push_abone_ol(text, text, text, text, boolean) to authenticated;
grant execute on function push_abone_sil(text) to authenticated;
grant execute on function push_durumu(text) to authenticated;
grant execute on function push_deneme() to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function push_kur(text, text, text, jsonb) to service_role;
    grant execute on function push_olu_sil(text[]) to service_role;
  end if;
  -- Her gün 05.00 UTC = Türkiye'de 08.00. Aynı adla yeniden kurmak eskisinin yerine geçer.
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('seyir-gunluk-hatirlatma', '0 5 * * *', 'select public.push_gunluk()');
  end if;
end;
$$;
notify pgrst, 'reload schema';
