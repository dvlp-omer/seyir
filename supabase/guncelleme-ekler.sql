-- ============================================================================
-- Seyir — veritabanı güncellemesi: Dosya ve fiş ekleri
-- ============================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 17. bölüm; testli.)
-- ÖNCE guncelleme-canli.sql çalıştırılmış olmalı (canli_sinyal).
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Tekrar çalıştırılabilir; veri silmez.
-- Neler gelir:
--   * Storage'da gizli "ekler" alanı (en çok 10 MB; resim, PDF, Office, metin). Panelden ayrıca açmak gerekmez.
--   * ekler tablosu: dosyanın hangi göreve / bütçe kalemine (fiş) / malzemeye / projeye / toplantıya / sponsora ait olduğu.
--   * Görmek ve indirmek: o sekmede en az "görür"; yüklemek ve silmek: "düzenler". Kurallar Storage'da da aynı.
--   * Türü ve boyutu Storage'ın kendi kaydından alınır; yol kaydın klasöründe olmak zorunda.
-- Bilinen sınır: kayıt ya da takım silinince Storage'daki dosya kalır (Storage dosyası SQL ile silinemez);
-- uygulama kayıt silinirken eklerini de siler.
-- ============================================================================

-- ---- Depolama alanı (Supabase Storage) ----
-- Gizli alan: dosyalar herkese açık bağlantıyla açılmaz; yalnızca giriş yapmış ve o sekmeyi görebilen indirir.
-- En çok 10 MB; yalnızca resim, PDF, Office belgeleri ve düz metin. Sınırları Storage da uygular.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ekler', 'ekler', false, 10485760, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---- Tablo ----
-- Dosyanın hangi kayda ait olduğu. Dosyanın kendisi Storage'da: ekler/<takim_id>/<tablo>/<kayit_id>/<dosya>
create table if not exists ekler (
  id              bigint generated always as identity primary key,
  takim_id        text not null references takimlar (id) on delete cascade,
  tablo           text not null check (tablo in ('gorevler', 'projeler', 'toplantilar', 'paydaslar', 'butce_kalemleri', 'malzemeler')),
  kayit_id        text not null,
  sekme           text not null default '',
  yol             text not null unique check (char_length(yol) <= 400),
  ad              text not null check (char_length(ad) between 1 and 200),   -- yüklenen dosyanın özgün adı
  tur             text not null default '',
  boyut           bigint not null default 0 check (boyut between 0 and 10485760),
  yukleyen_id     uuid default auth.uid(),
  yukleyen_uye_id text not null default '',
  olusturma       timestamptz not null default now()
);
create index if not exists ekler_kayit on ekler (takim_id, tablo, kayit_id);

-- ---- Yardımcılar ----
-- Tablonun sekmesi (js/yetki.js > TABLO_SEKMESI ile aynı)
create or replace function ek_sekmesi(hedef_tablo text)
returns text
language sql
immutable
set search_path = public
as $$
  select case hedef_tablo
    when 'gorevler' then 'gorevler' when 'projeler' then 'projeler' when 'toplantilar' then 'toplantilar'
    when 'paydaslar' then 'paydaslar' when 'butce_kalemleri' then 'butce' when 'malzemeler' then 'malzemeler' else '' end;
$$;

-- Storage yolundan bu hesabın seviyesi: "<takim>/<tablo>/<kayit>/<dosya>" (eksik ya da yabancı yol: 0)
create or replace function ek_yolu_seviyesi(yol text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  parca text[] := string_to_array(yol, '/');
begin
  if coalesce(array_length(parca, 1), 0) <> 4 or ek_sekmesi(parca[2]) = '' or coalesce(parca[4], '') = '' then
    return 0;
  end if;
  return yetki_seviyesi(parca[1], ek_sekmesi(parca[2]));
end;
$$;

-- ---- Ekleme öncesi: alanları veritabanı doldurur; yol, kayıt ve dosya denetlenir ----
create or replace function ek_hazirla()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  var_mi boolean;
begin
  new.sekme := ek_sekmesi(new.tablo);
  new.yukleyen_id := auth.uid();
  new.olusturma := now();
  new.yukleyen_uye_id := coalesce((select u.uye_id from takim_uyelikleri u
                                   where u.takim_id = new.takim_id and u.kullanici_id = auth.uid()), '');
  -- Yol kaydın klasöründe olmalı (başka kaydın ya da takımın dosyası bağlanamaz)
  if new.yol not like new.takim_id || '/' || new.tablo || '/' || new.kayit_id || '/%' or new.yol like '%/../%' then
    raise exception 'EK_YOLU_GECERSIZ';
  end if;
  execute format('select exists (select 1 from %I where id = $1 and takim_id = $2)', new.tablo)
    into var_mi using new.kayit_id, new.takim_id;
  if not var_mi then
    raise exception 'KAYIT_YOK';
  end if;
  -- Dosya gerçekten yüklenmiş olmalı; tür ve boyut Storage'ın kaydından alınır (istemciye güvenilmez)
  select coalesce(o.metadata ->> 'mimetype', ''), coalesce((o.metadata ->> 'size')::bigint, 0)
    into new.tur, new.boyut
  from storage.objects o where o.bucket_id = 'ekler' and o.name = new.yol;
  if not found then
    raise exception 'DOSYA_YOK';
  end if;
  return new;
end;
$$;

drop trigger if exists ek_hazirla on ekler;
create trigger ek_hazirla
  before insert on ekler
  for each row execute function ek_hazirla();

-- Anlık sinyal: ekler değişince "ek:<tablo>" (açık ek penceresi ve kart sayıları yenilenir)
create or replace function ek_sinyali()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  e ekler%rowtype;
begin
  if tg_op = 'DELETE' then e := old; else e := new; end if;
  if not exists (select 1 from takimlar where id = e.takim_id) then
    return null;
  end if;
  insert into canli_sinyal (takim_id, tablo, sekme, son_kullanici)
  values (e.takim_id, 'ek:' || e.tablo, e.sekme, auth.uid())
  on conflict (takim_id, tablo) do update
    set sayac = canli_sinyal.sayac + 1, son_kullanici = excluded.son_kullanici, zaman = now();
  return null;
end;
$$;

drop trigger if exists ek_sinyali on ekler;
create trigger ek_sinyali
  after insert or delete on ekler
  for each row execute function ek_sinyali();

-- ---- Yetkiler ----
revoke all on ekler from anon;
revoke all on ekler from authenticated;
grant select, delete on ekler to authenticated;
grant insert (takim_id, tablo, kayit_id, yol, ad) on ekler to authenticated;

revoke all on function ek_sekmesi(text) from public, anon;
grant execute on function ek_sekmesi(text) to authenticated;
revoke all on function ek_yolu_seviyesi(text) from public, anon;
grant execute on function ek_yolu_seviyesi(text) to authenticated;
revoke all on function ek_hazirla() from public, anon, authenticated;
revoke all on function ek_sinyali() from public, anon, authenticated;

-- ---- Satır kuralları (RLS) ----
-- Görmek ve indirmek: sekmede en az "görür". Yüklemek ve silmek: "düzenler".
alter table ekler enable row level security;

drop policy if exists ekler_oku on ekler;
create policy ekler_oku on ekler for select to authenticated
  using (gecmis_seviyesi(takim_id, sekme) >= 1);
drop policy if exists ekler_ekle on ekler;
create policy ekler_ekle on ekler for insert to authenticated
  with check (yukleyen_id = auth.uid() and gecmis_seviyesi(takim_id, sekme) >= 2);
drop policy if exists ekler_sil on ekler;
create policy ekler_sil on ekler for delete to authenticated
  using (gecmis_seviyesi(takim_id, sekme) >= 2);

-- Storage'daki dosyalar: aynı kurallar, yoldan (ekler/<takim>/<tablo>/...) hesaplanır
drop policy if exists ekler_dosya_oku on storage.objects;
create policy ekler_dosya_oku on storage.objects for select to authenticated
  using (bucket_id = 'ekler' and ek_yolu_seviyesi(name) >= 1);
drop policy if exists ekler_dosya_yukle on storage.objects;
create policy ekler_dosya_yukle on storage.objects for insert to authenticated
  with check (bucket_id = 'ekler' and ek_yolu_seviyesi(name) >= 2);
drop policy if exists ekler_dosya_sil on storage.objects;
create policy ekler_dosya_sil on storage.objects for delete to authenticated
  using (bucket_id = 'ekler' and ek_yolu_seviyesi(name) >= 2);
