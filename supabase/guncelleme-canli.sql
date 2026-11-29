-- ============================================================================
-- Seyir — veritabanı güncellemesi: Anlık güncelleme ve bildirimler
-- ============================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 15. bölüm; testli.)
-- ÖNCE guncelleme-kurumlar.sql ve guncelleme-gecmis.sql çalıştırılmış olmalı.
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Tekrar çalıştırılabilir; veri silmez.
-- Neler gelir:
--   * canli_sinyal: takıma bağlı her tablo değişince sayaç artar; Supabase Realtime bunu o sekmeyi
--     görebilen herkese iletir, açık ekran kendiliğinden yenilenir. Kişisel veri taşımaz.
--   * bildirimler: sana görev verilince, bir kurum seni davet edince, yetkilerin değişince.
--     Yalnızca sen görürsün; satırları veritabanı yazar.
--   * takim_uyelikleri.uye_id: hesabını kadrodaki kişine bağla ("Kadroda hangisi sensin?").
--   * Supabase panelinde Realtime ayrıca açmak gerekmez: tablolar supabase_realtime yayınına eklenir.
-- ============================================================================

-- ---- Tablolar ----
-- Hesap ile kadrodaki kişi arasındaki bağ ("Kadroda hangisi sensin?"). Görev bildirimi buna gider.
alter table takim_uyelikleri add column if not exists uye_id text not null default '';

-- Anlık güncelleme sinyali: her takım ve tablo için bir satır; her değişiklikte sayaç artar.
-- Kişisel veri taşımaz (yalnızca tablo adı ve sayaç). Supabase Realtime bu satırı izleyenlere iletir.
create table if not exists canli_sinyal (
  takim_id      text not null references takimlar (id) on delete cascade,
  tablo         text not null,
  sekme         text not null,
  sayac         bigint not null default 1,
  son_kullanici uuid,                     -- değişikliği yapan (uygulama kendi değişikliğini atlar)
  zaman         timestamptz not null default now(),
  primary key (takim_id, tablo)
);

-- Kişiye bildirimler. Satırları yalnızca veritabanı tetikleyicileri yazar; kişi yalnızca kendininkini görür.
create table if not exists bildirimler (
  id           bigint generated always as identity primary key,
  kullanici_id uuid not null references auth.users (id) on delete cascade,
  takim_id     text not null references takimlar (id) on delete cascade,
  tur          text not null check (tur in ('gorev', 'davet', 'rol', 'bahsetme')),
  baslik       text not null check (char_length(baslik) <= 240),
  ekran        text not null default '',
  kayit_id     text not null default '',
  okundu       boolean not null default false,
  zaman        timestamptz not null default now()
);
create index if not exists bildirimler_kullanici on bildirimler (kullanici_id, id desc);

-- ---- Yardımcılar ----
-- Başka bir hesabın bu takımda bu sekmedeki seviyesi (yetki_seviyesi'nin hesap parametreli hâli; yalnızca tetikleyiciler kullanır)
create or replace function kullanici_seviyesi(hedef_takim text, hedef_sekme text, kim uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  roller   text[];
  yonetici boolean;
  seviye   integer;
begin
  select u.rol_idleri, (u.yonetici or exists (select 1 from takimlar t where t.id = hedef_takim and t.olusturan_id = kim))
    into roller, yonetici
  from takim_uyelikleri u where u.takim_id = hedef_takim and u.kullanici_id = kim;
  if not found then return 0; end if;
  if yonetici then return 2; end if;
  if not exists (select 1 from takim_rolleri where takim_id = hedef_takim and temel) then return 2; end if;
  select coalesce(max(case yetkiler ->> hedef_sekme when 'duzenler' then 2 when 'gorur' then 1 else 0 end), 0)
    into seviye
  from takim_rolleri
  where takim_id = hedef_takim and (temel or id = any (roller));
  return seviye;
end;
$$;

-- Bildirim yaz: kendine bildirim yok; SQL Editor'dan yapılan toplu işlerde (auth.uid() yok) bildirim yok
create or replace function bildirim_yaz(b_alici uuid, b_takim text, b_tur text, b_baslik text, b_ekran text, b_kayit text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or b_alici is null or b_alici = auth.uid() then
    return;
  end if;
  insert into bildirimler (kullanici_id, takim_id, tur, baslik, ekran, kayit_id)
  values (b_alici, b_takim, b_tur, left(b_baslik, 240), coalesce(b_ekran, ''), coalesce(b_kayit, ''));
  -- Ara sıra 60 günden eski bildirimleri temizle
  if random() < 0.02 then
    delete from bildirimler where kullanici_id = b_alici and zaman < now() - interval '60 days';
  end if;
end;
$$;

-- Kendimi kadrodaki kişiye bağla ('' verilirse bağ kalkar). Yalnızca kendi üyeliğim.
create or replace function kendimi_bagla(hedef_takim text, hedef_uye text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not uye_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  if coalesce(hedef_uye, '') <> '' and not exists (select 1 from uyeler where id = hedef_uye and takim_id = hedef_takim) then
    raise exception 'UYE_YOK';
  end if;
  update takim_uyelikleri set uye_id = coalesce(hedef_uye, '')
  where takim_id = hedef_takim and kullanici_id = auth.uid();
end;
$$;

-- ---- Tetikleyiciler: anlık sinyal ----
create or replace function canli_sinyal_ver()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  takim text;
begin
  if tg_op = 'DELETE' then takim := old.takim_id; else takim := new.takim_id; end if;
  -- Takımın kendisi siliniyorsa (zincirleme silme) sinyal yok
  if not exists (select 1 from takimlar where id = takim) then
    return null;
  end if;
  insert into canli_sinyal (takim_id, tablo, sekme, son_kullanici)
  values (takim, tg_table_name, tg_argv[0], auth.uid())
  on conflict (takim_id, tablo) do update
    set sayac = canli_sinyal.sayac + 1, son_kullanici = excluded.son_kullanici, zaman = now();
  return null;
end;
$$;

-- Sekme eşlemesi 14. bölümdeki geçmiş tetikleyicileriyle (ve js/yetki.js > TABLO_SEKMESI ile) aynıdır (testli).
do $$
declare
  kayit record;
begin
  for kayit in
    select * from (values
      ('uyeler', 'takim'), ('gorevler', 'gorevler'), ('son_tarihler', 'tarihler'), ('toplantilar', 'toplantilar'),
      ('etkinlikler', 'etkinlikler'), ('tutanaklar', 'tutanaklar'), ('kisiler', 'kisiler'),
      ('sablonlar', 'mesajlar'), ('kampanyalar', 'mesajlar'), ('paydaslar', 'paydaslar'),
      ('butce_kalemleri', 'butce'), ('malzemeler', 'malzemeler'), ('projeler', 'projeler'), ('takim_rolleri', 'yonetim')
    ) as v (tablo, sekme)
  loop
    execute format('drop trigger if exists canli_sinyal on %I', kayit.tablo);
    execute format('create trigger canli_sinyal after insert or update or delete on %I for each row execute function canli_sinyal_ver(%L)',
      kayit.tablo, kayit.sekme);
  end loop;
end
$$;

-- ---- Tetikleyiciler: bildirimler ----
-- Görev birine verildi: o kişiye bağlı hesaplara (görevleri görebiliyorlarsa)
create or replace function gorev_bildirimi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kim record;
begin
  if coalesce(new.sorumlu_id, '') = '' or (tg_op = 'UPDATE' and new.sorumlu_id is not distinct from old.sorumlu_id) then
    return null;
  end if;
  for kim in
    select u.kullanici_id from takim_uyelikleri u where u.takim_id = new.takim_id and u.uye_id = new.sorumlu_id
  loop
    if kullanici_seviyesi(new.takim_id, 'gorevler', kim.kullanici_id) >= 1 then
      perform bildirim_yaz(kim.kullanici_id, new.takim_id, 'gorev', 'Sana görev verildi: ' || new.baslik, 'gorevler', new.id);
    end if;
  end loop;
  return null;
end;
$$;

drop trigger if exists gorev_bildirimi on gorevler;
create trigger gorev_bildirimi
  after insert or update of sorumlu_id on gorevler
  for each row execute function gorev_bildirimi();

-- Bir kurum e-postamı davet etti (hesabım zaten varsa)
create or replace function davet_bildirimi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  alici uuid;
begin
  select k.id into alici from auth.users k where lower(k.email) = new.eposta;
  if alici is not null then
    perform bildirim_yaz(alici, new.takim_id, 'davet',
      '“' || (select t.ad from takimlar t where t.id = new.takim_id) || '” seni davet etti', 'takim', '');
  end if;
  return null;
end;
$$;

drop trigger if exists davet_bildirimi on takim_davetleri;
create trigger davet_bildirimi
  after insert on takim_davetleri
  for each row execute function davet_bildirimi();

-- Yönetici rollerimi ya da yöneticiliğimi değiştirdi
create or replace function rol_bildirimi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.yonetici is not distinct from old.yonetici and new.rol_idleri is not distinct from old.rol_idleri then
    return null;
  end if;
  perform bildirim_yaz(new.kullanici_id, new.takim_id, 'rol',
    case when new.yonetici and not old.yonetici then '“' || (select t.ad from takimlar t where t.id = new.takim_id) || '” içinde yönetici yapıldın'
         else '“' || (select t.ad from takimlar t where t.id = new.takim_id) || '” içinde yetkilerin değişti' end,
    'ayarlar', '');
  return null;
end;
$$;

drop trigger if exists rol_bildirimi on takim_uyelikleri;
create trigger rol_bildirimi
  after update of yonetici, rol_idleri on takim_uyelikleri
  for each row execute function rol_bildirimi();

-- ---- Supabase Realtime: bu iki tablonun değişiklikleri iletilsin (yayın yoksa, ör. yerel deneme, atlanır) ----
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'canli_sinyal') then
      alter publication supabase_realtime add table canli_sinyal;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bildirimler') then
      alter publication supabase_realtime add table bildirimler;
    end if;
  end if;
end
$$;

-- ---- Yetkiler ----
revoke all on canli_sinyal, bildirimler from anon;
revoke all on canli_sinyal, bildirimler from authenticated;
grant select on canli_sinyal to authenticated;
grant select, delete on bildirimler to authenticated;
grant update (okundu) on bildirimler to authenticated;

revoke all on function kullanici_seviyesi(text, text, uuid) from public, anon, authenticated;
revoke all on function bildirim_yaz(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function canli_sinyal_ver() from public, anon, authenticated;
revoke all on function gorev_bildirimi() from public, anon, authenticated;
revoke all on function davet_bildirimi() from public, anon, authenticated;
revoke all on function rol_bildirimi() from public, anon, authenticated;
revoke all on function kendimi_bagla(text, text) from public, anon;
grant execute on function kendimi_bagla(text, text) to authenticated;

-- ---- Satır kuralları (RLS) ----
alter table canli_sinyal enable row level security;
alter table bildirimler  enable row level security;

-- Sinyali yalnızca o sekmeyi görebilen alır (yönetim rolleri: yönetici)
drop policy if exists canli_sinyal_oku on canli_sinyal;
create policy canli_sinyal_oku on canli_sinyal for select to authenticated
  using (gecmis_seviyesi(takim_id, sekme) >= 1);

drop policy if exists bildirim_oku on bildirimler;
create policy bildirim_oku on bildirimler for select to authenticated
  using (kullanici_id = auth.uid());
drop policy if exists bildirim_okundu on bildirimler;
create policy bildirim_okundu on bildirimler for update to authenticated
  using (kullanici_id = auth.uid()) with check (kullanici_id = auth.uid());
drop policy if exists bildirim_sil on bildirimler;
create policy bildirim_sil on bildirimler for delete to authenticated
  using (kullanici_id = auth.uid());
