-- ============================================================================
-- Seyir — veritabanı güncellemesi: Herkes kendi kurumunu kursun
-- ============================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 13. bölüm; testli.)
-- ÖNCE guncelleme-roller.sql çalıştırılmış olmalı (takim_rolleri, yonetici sütunu).
-- guncelleme-roller.sql'i sonradan yeniden çalıştırırsan bu dosyayı da yeniden çalıştır.
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Tekrar çalıştırılabilir; veri silmez.
-- Neler gelir:
--   * platform_ayarlari: kayıt açık/kapalı (varsayılan KAPALI, Ayarlar > Erişim'den açılır),
--     hesap başına kurum sınırı.
--   * takim_davetleri: kurum yöneticisi e-postayla davet eder (rol ve yöneticilikle).
--   * Davet kodu yenilenebilir, kodla katılım kapatılabilir.
--   * Kurumlar tam ayrı: kurulum yöneticisi üye olduğu her takımda kendiliğinden
--     yönetici sayılmaz (var olan üyelikleri önce açıkça yönetici yapılır).
-- ============================================================================

-- ---- Tablolar ----
-- Kurulumun genel ayarları: tek satır (id hep true)
create table if not exists platform_ayarlari (
  id           boolean primary key default true check (id),
  kayit_acik   boolean not null default false,   -- true: herkes hesap açıp kendi kurumunu kurar
  takim_siniri integer not null default 20 check (takim_siniri between 1 and 1000)   -- hesap başına en çok kurum
);
insert into platform_ayarlari (id) values (true) on conflict (id) do nothing;

-- Kurumun kendi davetleri: yönetici e-postayla davet eder, davetli giriş yapınca "Katıl" der
create table if not exists takim_davetleri (
  takim_id   text not null references takimlar (id) on delete cascade,
  eposta     text not null check (eposta = lower(eposta) and eposta like '%_@_%' and char_length(eposta) <= 254),
  yonetici   boolean not null default false,
  rol_idleri text[] not null default '{}',
  ekleyen    uuid default auth.uid(),
  olusturma  timestamptz not null default now(),
  primary key (takim_id, eposta)
);
create index if not exists takim_davetleri_eposta on takim_davetleri (eposta);

-- Yönetici davet koduyla katılımı kapatabilir (kod paylaşılmasın, yalnızca e-postayla davet)
alter table takimlar add column if not exists kodla_katilim boolean not null default true;

-- ---- Kurumlar ayrı: yetki yalnızca kurumun kendisinden gelir ----
-- Eskiden kurulum yöneticisi üye olduğu her takımda yönetici sayılıyordu. Kimse yetki
-- kaybetmesin diye önce bu üyelikler açıkça "yönetici" yapılır, sonra kural daraltılır.
update takim_uyelikleri u set yonetici = true
from profiller p
where p.kullanici_id = u.kullanici_id and p.rol = 'yonetici' and not u.yonetici;

create or replace function takim_yoneticisi_mi(hedef_takim text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from takim_uyelikleri u
    where u.takim_id = hedef_takim and u.kullanici_id = auth.uid()
      and (u.yonetici
           or exists (select 1 from takimlar t where t.id = hedef_takim and t.olusturan_id = auth.uid()))
  );
$$;

create or replace function takim_hesaplari(hedef_takim text)
returns table (kullanici_id uuid, eposta text, yonetici boolean, kurucu boolean, rol_idleri text[])
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not takim_yoneticisi_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  return query
    select u.kullanici_id, coalesce(p.eposta, ''),
           (u.yonetici or t.olusturan_id = u.kullanici_id),
           t.olusturan_id = u.kullanici_id, u.rol_idleri
    from takim_uyelikleri u
    join takimlar t on t.id = u.takim_id
    left join profiller p on p.kullanici_id = u.kullanici_id
    where u.takim_id = hedef_takim
    order by p.eposta;
end;
$$;

-- Kurucu kendi kurduğu takımdan ayrılamaz (sahipsiz takım kalmasın); takımı silebilir
drop policy if exists uyelik_ayril on takim_uyelikleri;
create policy uyelik_ayril on takim_uyelikleri for delete to authenticated
  using (kullanici_id = auth.uid()
         and not exists (select 1 from takimlar t where t.id = takim_uyelikleri.takim_id and t.olusturan_id = auth.uid()));

-- ---- Kayıt kapısı (5. bölümdeki kapının yeni hâli) ----
-- Geçer: ilk hesap, kayıt açıksa herkes, kurulum davet listesindeki ya da bir kurumun davet ettiği e-posta.
create or replace function kayit_kapisi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from profiller) then
    return new;
  end if;
  if coalesce((select kayit_acik from platform_ayarlari where id), false) then
    return new;
  end if;
  if exists (select 1 from izinli_epostalar where eposta = lower(new.email)) then
    return new;
  end if;
  if exists (select 1 from takim_davetleri where eposta = lower(new.email)) then
    return new;
  end if;
  raise exception 'KAYIT_DAVETLI_DEGIL';
end;
$$;

-- ---- Davet koduyla katılma (kod kapalıysa olmaz) ----
create or replace function takima_katil(kod text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  hedef text;
  acik  boolean;
begin
  if auth.uid() is null then
    raise exception 'Giriş yapmalısın';
  end if;
  select id, kodla_katilim into hedef, acik from takimlar where davet_kodu = kod;
  if hedef is null then
    raise exception 'Davet kodu geçersiz';
  end if;
  if not acik then
    raise exception 'KOD_KAPALI';
  end if;
  insert into takim_uyelikleri (takim_id, kullanici_id)
  values (hedef, auth.uid())
  on conflict do nothing;
  return hedef;
end;
$$;

-- Yönetici davet kodunu yeniler: eski kod hemen geçersiz olur
create or replace function davet_kodunu_yenile(hedef_takim text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  yeni text;
begin
  if not takim_yoneticisi_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  yeni := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  update takimlar set davet_kodu = yeni where id = hedef_takim;
  return yeni;
end;
$$;

-- ---- E-posta davetleri ----
-- Bana gelmiş, henüz üyesi olmadığım davetler. E-posta onaylı olmalı (başkasının adresiyle açılan hesap alamasın).
create or replace function davetlerim()
returns table (takim_id text, takim_ad text, yonetici boolean, olusturma timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select d.takim_id, t.ad, d.yonetici, d.olusturma
  from takim_davetleri d
  join takimlar t on t.id = d.takim_id
  join auth.users k on k.id = auth.uid() and k.email_confirmed_at is not null and lower(k.email) = d.eposta
  where not exists (select 1 from takim_uyelikleri m where m.takim_id = d.takim_id and m.kullanici_id = auth.uid())
  order by d.olusturma desc;
$$;

-- Daveti kabul et: üyelik açılır, roller o takımın (temel olmayan) rolleriyle süzülür, davet silinir
create or replace function daveti_kabul_et(hedef_takim text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  benim text;
  davet takim_davetleri%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Giriş yapmalısın';
  end if;
  select lower(email) into benim from auth.users where id = auth.uid() and email_confirmed_at is not null;
  select * into davet from takim_davetleri where takim_id = hedef_takim and eposta = benim;
  if not found then
    raise exception 'DAVET_YOK';
  end if;
  insert into takim_uyelikleri (takim_id, kullanici_id, yonetici, rol_idleri)
  values (hedef_takim, auth.uid(), davet.yonetici,
          coalesce((select array_agg(r.id) from takim_rolleri r
                    where r.takim_id = hedef_takim and not r.temel and r.id = any (davet.rol_idleri)), '{}'))
  on conflict (takim_id, kullanici_id) do nothing;
  delete from takim_davetleri where takim_id = hedef_takim and eposta = benim;
  return hedef_takim;
end;
$$;

-- Daveti reddet: yalnızca kendi e-postama gelen davet silinir
create or replace function daveti_reddet(hedef_takim text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from takim_davetleri d
  using auth.users k
  where d.takim_id = hedef_takim and k.id = auth.uid() and lower(k.email) = d.eposta;
$$;

-- ---- Hesap başına kurum sınırı (açık kayıtta kötüye kullanım olmasın) ----
create or replace function takim_siniri_denetle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- SQL Editor (auth.uid() yok) ve kurulum yöneticisi sınırsız
  if auth.uid() is null or yonetici_mi() then
    return new;
  end if;
  if (select count(*) from takimlar where olusturan_id = new.olusturan_id)
     >= coalesce((select takim_siniri from platform_ayarlari where id), 20) then
    raise exception 'TAKIM_SINIRI';
  end if;
  return new;
end;
$$;

drop trigger if exists takim_siniri on takimlar;
create trigger takim_siniri
  before insert on takimlar
  for each row execute function takim_siniri_denetle();

-- ---- Yetkiler (GRANT) ----
revoke all on platform_ayarlari, takim_davetleri from anon;
revoke all on platform_ayarlari, takim_davetleri from authenticated;
grant select on platform_ayarlari to authenticated;
grant update (kayit_acik, takim_siniri) on platform_ayarlari to authenticated;
grant select, delete on takim_davetleri to authenticated;
grant insert (takim_id, eposta, yonetici, rol_idleri) on takim_davetleri to authenticated;
-- Takımda ad, kurum ayarları ve kodla katılım değiştirilebilir (kural: yalnızca yönetici, 8. bölüm)
grant update (ad, ayarlar, kodla_katilim) on takimlar to authenticated;

revoke all on function davet_kodunu_yenile(text) from public, anon;
revoke all on function davetlerim() from public, anon;
revoke all on function daveti_kabul_et(text) from public, anon;
revoke all on function daveti_reddet(text) from public, anon;
revoke all on function takim_siniri_denetle() from public, anon, authenticated;
grant execute on function davet_kodunu_yenile(text) to authenticated;
grant execute on function davetlerim() to authenticated;
grant execute on function daveti_kabul_et(text) to authenticated;
grant execute on function daveti_reddet(text) to authenticated;

-- ---- Satır kuralları (RLS) ----
alter table platform_ayarlari enable row level security;
alter table takim_davetleri  enable row level security;

drop policy if exists platform_oku on platform_ayarlari;
create policy platform_oku on platform_ayarlari for select to authenticated
  using (true);
drop policy if exists platform_yonet on platform_ayarlari;
create policy platform_yonet on platform_ayarlari for update to authenticated
  using (yonetici_mi()) with check (yonetici_mi());

drop policy if exists takim_davetleri_yonetici on takim_davetleri;
create policy takim_davetleri_yonetici on takim_davetleri for all to authenticated
  using (takim_yoneticisi_mi(takim_id)) with check (takim_yoneticisi_mi(takim_id));
