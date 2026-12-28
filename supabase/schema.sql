-- ============================================================================
-- Seyir (takım asistanı) — Supabase şeması (tablolar + satır düzeyinde güvenlik)
-- ============================================================================
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyanın TAMAMINI
-- yapıştır > Run. Adım adım anlatım: SUPABASE_KURULUM.md
-- Dosya tekrar çalıştırılabilir; var olan veriyi silmez.
--
-- TEMEL FİKİR
--   "Kullanıcı yalnızca kendi takımının verisini görsün."
--   Bunu uygulama kodu DEĞİL, veritabanı sağlar (Row Level Security, RLS).
--   Tarayıcıdaki kod değiştirilse bile başka takımın satırları dönmez.
--
--   Kim hangi takımda?  ->  takim_uyelikleri tablosu (hesap <-> takım)
--   Her tabloda kural   ->  "bu satırın takim_id'si benim üye olduğum bir takım mı?"
--
-- İKİ FARKLI "ÜYE" KAVRAMI (karıştırma!)
--   uyeler           : takımın kadrosu. Sadece ad + rol. Hesabı olmayabilir.
--   takim_uyelikleri : uygulamaya GİRİŞ YAPAN hesaplar ve erişebildikleri takımlar.
--
-- KİŞİSEL VERİ
--   kisiler tablosunda TELEFON NUMARASI vardır. Bu yüzden:
--     * giriş yapmamış ziyaretçi (anon) hiçbir tabloyu göremez (bölüm 3),
--     * giriş yapan da yalnızca üyesi olduğu takımın satırlarını görür (bölüm 4),
--     * kayıt varsayılan olarak davetlidir; kurulum yöneticisi herkese açabilir (bölüm 5 ve 13),
--     * her kurum (takım / şirket) ayrıdır: yetki yalnızca kurumun kendisinden gelir (bölüm 13).
--   Giriş e-postası Supabase'in auth.users tablosunda durur; davet listesi ve
--   profil tablosunda da e-posta vardır, onları yalnızca yöneticiler görür.
--
-- Sütun adları uygulamadaki alan adlarıyla birebir aynıdır (js/yedek.js >
-- YEDEK_SEMASI); bu yüzden js/veri.js içinde ad çevirisi yapılmaz.
--   * id'leri uygulama üretir (crypto.randomUUID), o yüzden tür "text".
--   * Tarihler "YYYY-AA-GG" metnidir; boş bırakılabilen alanlarda "" olur.
--   * Listeler (gündem, kararlar, katılımcılar) jsonb sütunlarındadır.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1) TABLOLAR
-- ---------------------------------------------------------------------------

create table if not exists takimlar (
  id           text primary key,
  ad           text not null check (char_length(ad) between 1 and 200),
  -- Takımı oluşturan hesap. İstemci göndermez; veritabanı kendisi doldurur.
  -- (Bilerek yabancı anahtar değil: hesap silinse de takım diğer üyelerde kalsın.)
  olusturan_id uuid not null default auth.uid(),
  -- Başkalarının takıma katılması için paylaşılan kod (rastgele, 12 karakter).
  davet_kodu   text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  -- Kurum ayarları: tür (takim / sirket), logo, ana renk, tutanak bilgileri, kapalı sekmeler.
  -- Uygulama her okumada temizler (js/kurum.js > kurumAyarlari); boyut sınırı kaydı şişirmesin diye.
  ayarlar      jsonb not null default '{}'::jsonb check (jsonb_typeof(ayarlar) = 'object' and pg_column_size(ayarlar) < 150000),
  olusturma    timestamptz not null default now()
);

-- Hangi hesap hangi takıma erişebilir?
create table if not exists takim_uyelikleri (
  takim_id     text not null references takimlar (id) on delete cascade,
  kullanici_id uuid not null references auth.users (id) on delete cascade,
  olusturma    timestamptz not null default now(),
  primary key (takim_id, kullanici_id)
);

create table if not exists uyeler (
  id         text primary key,
  takim_id   text not null references takimlar (id) on delete cascade,
  ad         text not null check (char_length(ad) between 1 and 200),
  rol        text not null default 'uye' check (rol in ('kaptan', 'uye')),
  olusturma  timestamptz not null default now()
);

create table if not exists gorevler (
  id            text primary key,
  takim_id      text not null references takimlar (id) on delete cascade,
  baslik        text not null check (char_length(baslik) between 1 and 200),
  aciklama      text not null default '',
  durum         text not null default 'yapilacak' check (durum in ('yapilacak', 'yapiliyor', 'bitti')),
  sorumlu_id    text not null default '',
  bitis_tarihi  text not null default '',
  toplanti_id   text not null default '',
  olusturma     timestamptz not null default now()
);

create table if not exists son_tarihler (
  id          text primary key,
  takim_id    text not null references takimlar (id) on delete cascade,
  baslik      text not null check (char_length(baslik) between 1 and 200),
  tur         text not null default 'diger' check (tur in ('rapor', 'izin', 'etkinlik', 'diger')),
  tarih       text not null,
  aciklama    text not null default '',
  tamamlandi  boolean not null default false,
  olusturma   timestamptz not null default now()
);

create table if not exists toplantilar (
  id               text primary key,
  takim_id         text not null references takimlar (id) on delete cascade,
  baslik           text not null check (char_length(baslik) between 1 and 200),
  tarih            text not null,
  saat             text not null default '',
  yer              text not null default '',
  katilimci_idler  jsonb not null default '[]',
  yazan_id         text not null default '',
  gundem           jsonb not null default '[]',
  kararlar         jsonb not null default '[]',
  notlar           text not null default '',
  olusturma        timestamptz not null default now()
);

create table if not exists etkinlikler (
  id               text primary key,
  takim_id         text not null references takimlar (id) on delete cascade,
  ad               text not null check (char_length(ad) between 1 and 200),
  tarih            text not null,
  yer              text not null default '',
  katilimci_sayisi integer not null default 0 check (katilimci_sayisi >= 0),
  katilimci_idler  jsonb not null default '[]',
  aciklama         text not null default '',
  olusturma        timestamptz not null default now()
);

-- Resmî toplantı tutanağı (js/tutanak.js)
create table if not exists tutanaklar (
  id               text primary key,
  takim_id         text not null references takimlar (id) on delete cascade,
  kurum            text not null default '',
  alt_baslik       text not null default '',
  numara           text not null default '',
  toplanti_tarihi  text not null,
  tutanak_tarihi   text not null default '',
  sonraki_toplanti text not null default '',
  ek_etiket        text not null default '',
  ek_deger         text not null default '',
  katilimcilar     jsonb not null default '[]',   -- ["Ad Soyad", ...]
  devreden_giris   text not null default '',
  devreden         jsonb not null default '[]',   -- [{ "metin": "...", "atif": "..." }]
  kararlar         jsonb not null default '[]',
  gorevler         jsonb not null default '[]',
  alt_bilgi        text not null default '',
  sayfa_altligi    text not null default '',
  olusturma        timestamptz not null default now()
);

-- Kişi rehberi (js/kisiler.js). TELEFON KİŞİSEL VERİDİR: bu tabloyu yalnızca
-- takım üyeleri görür (aşağıdaki RLS kuralı), giriş yapmamış kimse göremez.
create table if not exists kisiler (
  id        text primary key,
  takim_id  text not null references takimlar (id) on delete cascade,
  ad        text not null,
  ilk_ad    text not null default '',
  telefon   text not null check (telefon ~ '^90[0-9]{10}$'),   -- 905XXXXXXXXX
  etiket    text not null default '',
  aciklama  text not null default '',
  olusturma timestamptz not null default now()
);

-- WhatsApp mesaj şablonları
create table if not exists sablonlar (
  id        text primary key,
  takim_id  text not null references takimlar (id) on delete cascade,
  ad        text not null,
  tur       text not null default 'duyuru' check (tur in ('duyuru', 'kabul', 'davet', 'hatirlatma')),
  metin     text not null,
  olusturma timestamptz not null default now()
);

-- Gönderim listeleri: alıcılar o anki hâlleriyle kopyalanır, kim gönderildi işaretlenir
create table if not exists kampanyalar (
  id        text primary key,
  takim_id  text not null references takimlar (id) on delete cascade,
  ad        text not null,
  sablon_id text not null default '',
  mesaj     text not null,
  alicilar  jsonb not null default '[]',  -- [{ kisi_id, ad, ilk_ad, telefon, gonderildi, zaman }]
  olusturma timestamptz not null default now()
);

-- Listeler hep "takim_id'ye göre" çekilir; bu dizinler o sorguları hızlandırır.
create index if not exists uyeler_takim       on uyeler (takim_id);
create index if not exists gorevler_takim     on gorevler (takim_id);
create index if not exists son_tarihler_takim on son_tarihler (takim_id);
create index if not exists toplantilar_takim  on toplantilar (takim_id);
create index if not exists etkinlikler_takim  on etkinlikler (takim_id);
create index if not exists tutanaklar_takim   on tutanaklar (takim_id);
create index if not exists kisiler_takim      on kisiler (takim_id);
create index if not exists sablonlar_takim    on sablonlar (takim_id);
create index if not exists kampanyalar_takim  on kampanyalar (takim_id);
create index if not exists uyelikler_kullanici on takim_uyelikleri (kullanici_id);


-- ---------------------------------------------------------------------------
-- 2) YARDIMCI FONKSİYONLAR
-- ---------------------------------------------------------------------------

-- "İstek atan hesap bu takımın üyesi mi?" Bütün kurallar bunu kullanır.
-- security definer: fonksiyon, üyelik tablosunu KENDİ yetkisiyle okur. Böyle
-- olmasa üyelik tablosunun kendi kuralı devreye girer ve kurallar birbirini
-- çağırıp sonsuz döngüye girerdi.
create or replace function uye_mi(hedef_takim text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from takim_uyelikleri
    where takim_id = hedef_takim and kullanici_id = auth.uid()
  );
$$;

-- Takım oluşturulunca, oluşturan hesabı o takımın üyesi yap.
create or replace function takim_kurucusunu_ekle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into takim_uyelikleri (takim_id, kullanici_id)
  values (new.id, new.olusturan_id)
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists takim_kurucusu on takimlar;
create trigger takim_kurucusu
  after insert on takimlar
  for each row execute function takim_kurucusunu_ekle();

-- Davet koduyla takıma katılma. Uygulama bunu /rest/v1/rpc/takima_katil
-- adresinden çağırır (js/oturum.js). Kod doğruysa istek atan hesap üye yapılır
-- ve takımın kimliği döner. Üyelik tablosuna doğrudan yazma izni YOKTUR;
-- tek yol bu fonksiyondur, o da kodu bilmeyi gerektirir.
create or replace function takima_katil(kod text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  hedef text;
begin
  if auth.uid() is null then
    raise exception 'Giriş yapmalısın';
  end if;

  select id into hedef from takimlar where davet_kodu = kod;
  if hedef is null then
    raise exception 'Davet kodu geçersiz';
  end if;

  insert into takim_uyelikleri (takim_id, kullanici_id)
  values (hedef, auth.uid())
  on conflict do nothing;

  return hedef;
end;
$$;


-- ---------------------------------------------------------------------------
-- 3) YETKİLER (hangi rol hangi tabloya dokunabilir)
-- ---------------------------------------------------------------------------
-- anon          : giriş yapmamış ziyaretçi -> HİÇBİR ŞEY
-- authenticated : giriş yapmış hesap       -> aşağıdaki kurallar kadar

revoke all on takimlar, takim_uyelikleri, uyeler, gorevler, son_tarihler, toplantilar, etkinlikler, tutanaklar,
  kisiler, sablonlar, kampanyalar from anon;

grant select, insert, update, delete on uyeler, gorevler, son_tarihler, toplantilar, etkinlikler, tutanaklar,
  kisiler, sablonlar, kampanyalar to authenticated;

-- Takımda yalnızca AD değiştirilebilir. olusturan_id ve davet_kodu
-- sütunlarını istemci değiştiremez (sütun düzeyinde yetki).
revoke all on takimlar from authenticated;
grant select, insert, delete on takimlar to authenticated;
grant update (ad) on takimlar to authenticated;

-- Üyelik tablosu: kendi üyeliklerini gör, takımdan ayrıl. Ekleme yok
-- (ekleme yalnızca yukarıdaki iki fonksiyonla olur).
revoke all on takim_uyelikleri from authenticated;
grant select, delete on takim_uyelikleri to authenticated;

revoke all on function uye_mi(text) from public, anon;
revoke all on function takima_katil(text) from public, anon;
revoke all on function takim_kurucusunu_ekle() from public, anon, authenticated;
grant execute on function uye_mi(text) to authenticated;
grant execute on function takima_katil(text) to authenticated;


-- ---------------------------------------------------------------------------
-- 4) SATIR DÜZEYİNDE GÜVENLİK (RLS)
-- ---------------------------------------------------------------------------
-- RLS açıkken, bir kural izin vermedikçe HİÇBİR satır görünmez/değişmez.
--   using      : hangi var olan satırlara dokunabilirim (oku, güncelle, sil)
--   with check : yazdığım yeni satır hangi koşulu sağlamalı (ekle, güncelle)

alter table takimlar         enable row level security;
alter table takim_uyelikleri enable row level security;
alter table uyeler           enable row level security;
alter table gorevler         enable row level security;
alter table son_tarihler     enable row level security;
alter table toplantilar      enable row level security;
alter table etkinlikler      enable row level security;
alter table tutanaklar       enable row level security;
alter table kisiler          enable row level security;
alter table sablonlar        enable row level security;
alter table kampanyalar      enable row level security;

-- v1'in "herkese açık" kuralları kaldırılır (eski şemayı çalıştırmış olanlar için).
drop policy if exists "v1: herkese acik" on takimlar;
drop policy if exists "v1: herkese acik" on uyeler;
drop policy if exists "v1: herkese acik" on gorevler;
drop policy if exists "v1: herkese acik" on son_tarihler;
drop policy if exists "v1: herkese acik" on toplantilar;

-- ---- takimlar ----
-- Okuma kuralındaki "olusturan_id = auth.uid()" kısmı şunun için var: takım
-- EKLENDİĞİ anda üyelik satırı henüz yazılmamıştır (tetikleyici satırdan
-- sonra çalışır). Bu koşul olmasa, eklenen takım istemciye geri dönemezdi.
drop policy if exists takim_oku on takimlar;
create policy takim_oku on takimlar for select to authenticated
  using (olusturan_id = auth.uid() or uye_mi(id));

drop policy if exists takim_ekle on takimlar;
create policy takim_ekle on takimlar for insert to authenticated
  with check (olusturan_id = auth.uid());

-- Takımı güncelleme ve silme kuralları 8. bölümde (yalnızca takım yöneticisi).

-- ---- takim_uyelikleri ----
drop policy if exists uyelik_oku on takim_uyelikleri;
create policy uyelik_oku on takim_uyelikleri for select to authenticated
  using (kullanici_id = auth.uid());

drop policy if exists uyelik_ayril on takim_uyelikleri;
create policy uyelik_ayril on takim_uyelikleri for delete to authenticated
  using (kullanici_id = auth.uid());

-- ---- takıma bağlı tablolar ----
-- Kurallar 8. bölümde: okumak için sekmede en az "görür", yazmak için "düzenler" yetkisi.
-- with check sayesinde kimse başka takımın kimliğiyle satır ekleyemez ya da bir satırı başka takıma taşıyamaz.


-- ---------------------------------------------------------------------------
-- 5) KAYIT YALNIZCA DAVETLE (herkes hesap açamasın)
-- ---------------------------------------------------------------------------
-- 13. bölüm bu kapıyı genişletir: kayıt açıksa herkes, bir kurumun davet ettiği e-posta da geçer.
-- Sorun: Supabase'de kayıt varsayılan olarak herkese açıktır. Rehberde telefon
-- numaraları olduğu için "isteyen hesap açsın" kabul edilemez.
-- Çözüm:
--   * İLK hesap kendiliğinden YÖNETİCİ olur (kurulumu yapan kişi).
--   * Sonrakiler yalnızca davet listesindeki (izinli_epostalar) e-postayla
--     hesap açabilir. Listeye yalnızca yöneticiler ekler (Ayarlar > Erişim).
--   * Davette takım da seçildiyse hesap açılınca o takıma kendiliğinden üye olur.
-- Kontrol veritabanında, auth.users tablosuna eklenen tetikleyiciyle yapılır:
-- uygulamanın kodu değiştirilse ya da doğrudan Supabase'e istek atılsa bile
-- listede olmayan e-posta için hesap OLUŞMAZ.

-- Uygulama hesapları: rol burada tutulur (yonetici / uye)
create table if not exists profiller (
  kullanici_id uuid primary key references auth.users (id) on delete cascade,
  eposta       text not null,
  rol          text not null default 'uye' check (rol in ('yonetici', 'uye')),
  olusturma    timestamptz not null default now()
);

-- Davet listesi: bu e-postalar hesap açabilir
create table if not exists izinli_epostalar (
  eposta     text primary key check (eposta = lower(eposta) and eposta like '%_@_%'),
  takim_id   text references takimlar (id) on delete set null,   -- isteğe bağlı: hesap açınca bu takıma üye yap
  ekleyen    uuid default auth.uid(),
  kullanildi boolean not null default false,                       -- bu e-postayla hesap açıldı mı
  olusturma  timestamptz not null default now()
);

-- "İstek atan hesap yönetici mi?" (uye_mi ile aynı mantık: security definer)
create or replace function yonetici_mi()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from profiller where kullanici_id = auth.uid() and rol = 'yonetici');
$$;

-- Uygulama giriş yapan hesabın rolünü buradan öğrenir (Ayarlar > Erişim)
create or replace function rolum()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select rol from profiller where kullanici_id = auth.uid()), 'uye');
$$;

-- Kayıt kapısı: hesap OLUŞMADAN ÖNCE çalışır. İzin yoksa hata verir ve
-- Supabase hesabı oluşturmaz (uygulama "davet listesinde yok" mesajı gösterir).
create or replace function kayit_kapisi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Henüz hiç hesap yoksa bu ilk hesaptır: izin ver (yönetici olacak)
  if not exists (select 1 from profiller) then
    return new;
  end if;
  if exists (select 1 from izinli_epostalar where eposta = lower(new.email)) then
    return new;
  end if;
  raise exception 'KAYIT_DAVETLI_DEGIL';
end;
$$;

drop trigger if exists kayit_kapisi on auth.users;
create trigger kayit_kapisi
  before insert on auth.users
  for each row execute function kayit_kapisi();

-- Hesap oluştuktan SONRA: profili yaz; ilk hesap yönetici; davette takım varsa üye yap
create or replace function yeni_hesap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  davet izinli_epostalar%rowtype;
begin
  insert into profiller (kullanici_id, eposta, rol)
  values (new.id, lower(new.email),
          case when exists (select 1 from profiller) then 'uye' else 'yonetici' end)
  on conflict (kullanici_id) do nothing;

  select * into davet from izinli_epostalar where eposta = lower(new.email);
  if found then
    update izinli_epostalar set kullanildi = true where eposta = davet.eposta;
    if davet.takim_id is not null then
      insert into takim_uyelikleri (takim_id, kullanici_id)
      values (davet.takim_id, new.id)
      on conflict do nothing;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists yeni_hesap on auth.users;
create trigger yeni_hesap
  after insert on auth.users
  for each row execute function yeni_hesap();

-- Bu şema, hesapları zaten olan bir projede çalıştırılırsa: var olan hesaplara
-- profil aç; hiç yönetici yoksa EN ESKİ hesabı yönetici yap. (Tekrar çalışınca bir şey değişmez.)
insert into profiller (kullanici_id, eposta, rol)
select id, lower(coalesce(email, '')), 'uye' from auth.users
on conflict (kullanici_id) do nothing;

update profiller set rol = 'yonetici'
where kullanici_id = (select id from auth.users order by created_at limit 1)
  and not exists (select 1 from profiller where rol = 'yonetici');

-- Yetkiler: ziyaretçi hiçbir şey; hesap kendi profilini, yönetici hepsini görür.
revoke all on profiller, izinli_epostalar from anon;
revoke all on profiller, izinli_epostalar from authenticated;
grant select on profiller to authenticated;                         -- rol değişikliği yalnızca SQL Editor'dan
grant select, insert, delete on izinli_epostalar to authenticated;

alter table profiller        enable row level security;
alter table izinli_epostalar enable row level security;

drop policy if exists profil_oku on profiller;
create policy profil_oku on profiller for select to authenticated
  using (kullanici_id = auth.uid() or yonetici_mi());

drop policy if exists davet_yonetici on izinli_epostalar;
create policy davet_yonetici on izinli_epostalar for all to authenticated
  using (yonetici_mi()) with check (yonetici_mi());

revoke all on function yonetici_mi() from public, anon;
revoke all on function rolum() from public, anon;
grant execute on function rolum() to authenticated;
revoke all on function kayit_kapisi() from public, anon, authenticated;
revoke all on function yeni_hesap() from public, anon, authenticated;
grant execute on function yonetici_mi() to authenticated;

-- Bundan sonra eklenecek tablo ve fonksiyonlar da ziyaretçiye KAPALI başlasın
-- (Supabase varsayılanı açıktır; unutulan bir tablo sızıntı olmasın).
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon, public;


-- ---------------------------------------------------------------------------
-- 6) AYNI ANDA DÜZENLEME: SÜRÜM NUMARASI
-- ---------------------------------------------------------------------------
-- İki kişi aynı kaydı aynı anda düzenlerse sonradan kaydeden, öbürünün
-- değişikliğini fark etmeden silmesin diye her satırda bir "surum" vardır.
-- Satır her güncellendiğinde veritabanı bunu 1 artırır (aşağıdaki tetikleyici;
-- tarayıcı bu sayıyı değiştiremez). Uygulama güncellerken "sürüm hâlâ benim
-- gördüğüm sayı mı?" koşulunu ekler (js/veri.js > guncelle):
--   PATCH /rest/v1/gorevler?id=eq.abc&surum=eq.3
-- Arada başka biri kaydettiyse sürüm 4 olmuştur, koşul tutmaz, hiçbir satır
-- değişmez; uygulama kullanıcıyı uyarır. Koşul ve güncelleme tek komut
-- olduğu için iki kişi aynı anda kaydetse bile ikisi birden geçemez.
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-surum.sql
create or replace function surum_artir()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.surum := coalesce(old.surum, 0) + 1;
  return new;
end;
$$;

revoke all on function surum_artir() from public, anon, authenticated;

do $$
declare
  tablo text;
begin
  foreach tablo in array array['takimlar', 'uyeler', 'gorevler', 'son_tarihler', 'toplantilar',
                               'etkinlikler', 'tutanaklar', 'kisiler', 'sablonlar', 'kampanyalar']
  loop
    execute format('alter table %I add column if not exists surum integer not null default 1', tablo);
    execute format('drop trigger if exists surum_artir on %I', tablo);
    execute format('create trigger surum_artir before update on %I for each row execute function surum_artir()', tablo);
  end loop;
end
$$;


-- ---------------------------------------------------------------------------
-- 7) BİLİNEN SINIRLAR (bilerek basit bırakıldı)
-- ---------------------------------------------------------------------------
-- * Roller kurulmamış takımda her üye her şeyi yapabilir (silme dahil). Roller
--   kurulunca yetkiler sekme sekme uygulanır (8. bölüm). Takım ekranındaki
--   "Kaptan" etiketi yalnızca kadroda görünür; yetki hesaptaki roldür.
-- * Davet kodu sızarsa yönetici kodu yeniler ya da kodla katılımı kapatır (13. bölüm).
-- * Kuralların doğruluğunu sınamak için: SUPABASE_KURULUM.md > "Güvenliği dene".
-- * Kurulum yöneticisi kayıt ayarını ve davet listesini yönetir; takımlarda yetkisi
--   yalnızca o takımın verdiği kadardır (13. bölüm); üyesi olmadığı takımları göremez.
-- * Rol değiştirmek (birini yönetici yapmak) yalnızca SQL Editor'dan:
--     update profiller set rol = 'yonetici' where eposta = 'ornek@ornek.com';
-- * Davet listesinden silmek, açılmış hesabı silmez; hesap Supabase panelinden
--   (Authentication > Users) silinir.


-- ---------------------------------------------------------------------------
-- 8) ROLLER VE YETKİLER
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-roller.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- ROLLER-BLOGU-BASI
-- ---- Tablolar ----
alter table takim_uyelikleri add column if not exists yonetici boolean not null default false;
alter table takim_uyelikleri add column if not exists rol_idleri text[] not null default '{}';

create table if not exists takim_rolleri (
  id        text primary key,
  takim_id  text not null references takimlar (id) on delete cascade,
  ad        text not null check (char_length(ad) between 1 and 60),
  temel     boolean not null default false,   -- herkesin aldığı rol; takımda en fazla bir tane
  yetkiler  jsonb not null default '{}'::jsonb check (jsonb_typeof(yetkiler) = 'object' and pg_column_size(yetkiler) < 4000),
  olusturma timestamptz not null default now(),
  surum     integer not null default 1
);
create unique index if not exists takim_rolleri_tek_temel on takim_rolleri (takim_id) where temel;
create index if not exists takim_rolleri_takim on takim_rolleri (takim_id);

drop trigger if exists surum_artir on takim_rolleri;
create trigger surum_artir before update on takim_rolleri for each row execute function surum_artir();

-- ---- Yardımcı fonksiyonlar ----
-- Takım yöneticisi mi? (üye olmak şart; kurucu, kurulum yöneticisi ya da yönetici yapılmış)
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
           or exists (select 1 from takimlar t where t.id = hedef_takim and t.olusturan_id = auth.uid())
           or exists (select 1 from profiller p where p.kullanici_id = auth.uid() and p.rol = 'yonetici'))
  );
$$;

-- İstek atan hesabın bu takımda bu sekmedeki seviyesi: 0 gizli, 1 görür, 2 düzenler
create or replace function yetki_seviyesi(hedef_takim text, sekme text)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  roller text[];
  seviye integer;
begin
  select rol_idleri into roller from takim_uyelikleri
  where takim_id = hedef_takim and kullanici_id = auth.uid();
  if not found then return 0; end if;
  if takim_yoneticisi_mi(hedef_takim) then return 2; end if;
  -- Roller kurulmamış takım: herkes her şeyi düzenler (eski davranış)
  if not exists (select 1 from takim_rolleri where takim_id = hedef_takim and temel) then return 2; end if;
  select coalesce(max(case yetkiler ->> sekme when 'duzenler' then 2 when 'gorur' then 1 else 0 end), 0)
    into seviye
  from takim_rolleri
  where takim_id = hedef_takim and (temel or id = any (roller));
  return seviye;
end;
$$;

-- Uygulamanın ekranı için: { "yonetici": true/false, "rol_idleri": ["rol-kimliği", ...] }
-- Seviyeleri uygulama, rollerle birlikte js/yetki.js > yetkilerimiHesapla ile hesaplar.
create or replace function yetkilerim(hedef_takim text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'yonetici', takim_yoneticisi_mi(hedef_takim),
    'rol_idleri', coalesce((select to_jsonb(rol_idleri) from takim_uyelikleri
                            where takim_id = hedef_takim and kullanici_id = auth.uid()), '[]'::jsonb)
  );
$$;

-- Yönetim paneli: takımdaki hesaplar (e-posta, yönetici mi, rolleri). Yalnızca yönetici.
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
           (u.yonetici or t.olusturan_id = u.kullanici_id or coalesce(p.rol, '') = 'yonetici'),
           t.olusturan_id = u.kullanici_id, u.rol_idleri
    from takim_uyelikleri u
    join takimlar t on t.id = u.takim_id
    left join profiller p on p.kullanici_id = u.kullanici_id
    where u.takim_id = hedef_takim
    order by p.eposta;
end;
$$;

-- Yönetim paneli: bir hesabın yöneticiliğini ve rollerini değiştirir. Yalnızca yönetici.
-- Takımda olmayan rol kimlikleri atılır. Kurucunun yöneticiliği kaldırılamaz (zaten kurucu).
create or replace function uyelik_guncelle(hedef_takim text, hedef_kullanici uuid, yeni_yonetici boolean, yeni_roller text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not takim_yoneticisi_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  update takim_uyelikleri
  set yonetici = coalesce(yeni_yonetici, false),
      rol_idleri = coalesce((select array_agg(r.id) from takim_rolleri r
                             where r.takim_id = hedef_takim and not r.temel and r.id = any (coalesce(yeni_roller, '{}'))), '{}')
  where takim_id = hedef_takim and kullanici_id = hedef_kullanici;
end;
$$;

-- Yönetim paneli: bir hesabı takımdan çıkarır. Yalnızca yönetici; kurucu ve kendisi çıkarılamaz.
create or replace function uyeligi_kaldir(hedef_takim text, hedef_kullanici uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not takim_yoneticisi_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  if hedef_kullanici = auth.uid() or exists (select 1 from takimlar where id = hedef_takim and olusturan_id = hedef_kullanici) then
    raise exception 'KURUCU_YA_DA_KENDIN';
  end if;
  delete from takim_uyelikleri where takim_id = hedef_takim and kullanici_id = hedef_kullanici;
end;
$$;

-- ---- Yetkiler (GRANT) ----
revoke all on takim_rolleri from anon;
grant select, insert, update, delete on takim_rolleri to authenticated;
-- Takımda ad ve kurum ayarları değiştirilebilir (kural: yalnızca yönetici, aşağıda)
grant update (ad, ayarlar) on takimlar to authenticated;

revoke all on function takim_yoneticisi_mi(text) from public, anon;
revoke all on function yetki_seviyesi(text, text) from public, anon;
revoke all on function yetkilerim(text) from public, anon;
revoke all on function takim_hesaplari(text) from public, anon;
revoke all on function uyelik_guncelle(text, uuid, boolean, text[]) from public, anon;
revoke all on function uyeligi_kaldir(text, uuid) from public, anon;
grant execute on function takim_yoneticisi_mi(text) to authenticated;
grant execute on function yetki_seviyesi(text, text) to authenticated;
grant execute on function yetkilerim(text) to authenticated;
grant execute on function takim_hesaplari(text) to authenticated;
grant execute on function uyelik_guncelle(text, uuid, boolean, text[]) to authenticated;
grant execute on function uyeligi_kaldir(text, uuid) to authenticated;

-- ---- Satır kuralları (RLS) ----
alter table takim_rolleri enable row level security;

drop policy if exists roller_oku on takim_rolleri;
create policy roller_oku on takim_rolleri for select to authenticated
  using (uye_mi(takim_id));
drop policy if exists roller_yonet on takim_rolleri;
create policy roller_yonet on takim_rolleri for all to authenticated
  using (takim_yoneticisi_mi(takim_id)) with check (takim_yoneticisi_mi(takim_id));

-- Takım: adı ve ayarları yalnızca yönetici değiştirir, takımı yalnızca yönetici siler
drop policy if exists takim_guncelle on takimlar;
create policy takim_guncelle on takimlar for update to authenticated
  using (takim_yoneticisi_mi(id)) with check (takim_yoneticisi_mi(id));
drop policy if exists takim_sil on takimlar;
create policy takim_sil on takimlar for delete to authenticated
  using (takim_yoneticisi_mi(id));

-- Takıma bağlı tablolar: okumak için en az "görür", yazmak için "düzenler".
-- Eşleme (tablo, sekme) js/yetki.js > TABLO_SEKMESI ile aynıdır (testli).
-- İstisna: üye listesini (uyeler) takımın her üyesi okur; görevlerde sorumlu adı gerekir.
do $$
declare
  esleme record;
begin
  for esleme in
    select * from (values
      ('uyeler', 'takim'), ('gorevler', 'gorevler'), ('son_tarihler', 'tarihler'), ('toplantilar', 'toplantilar'),
      ('etkinlikler', 'etkinlikler'), ('tutanaklar', 'tutanaklar'), ('kisiler', 'kisiler'),
      ('sablonlar', 'mesajlar'), ('kampanyalar', 'mesajlar')
    ) as v (tablo, sekme)
  loop
    execute format('drop policy if exists %I on %I', esleme.tablo || '_takim_uyesi', esleme.tablo);
    execute format('drop policy if exists %I on %I', esleme.tablo || '_oku', esleme.tablo);
    execute format('drop policy if exists %I on %I', esleme.tablo || '_ekle', esleme.tablo);
    execute format('drop policy if exists %I on %I', esleme.tablo || '_guncelle', esleme.tablo);
    execute format('drop policy if exists %I on %I', esleme.tablo || '_sil', esleme.tablo);
    if esleme.tablo = 'uyeler' then
      execute format('create policy %I on %I for select to authenticated using (uye_mi(takim_id))',
        esleme.tablo || '_oku', esleme.tablo);
    else
      execute format('create policy %I on %I for select to authenticated using (yetki_seviyesi(takim_id, %L) >= 1)',
        esleme.tablo || '_oku', esleme.tablo, esleme.sekme);
    end if;
    execute format('create policy %I on %I for insert to authenticated with check (yetki_seviyesi(takim_id, %L) >= 2)',
      esleme.tablo || '_ekle', esleme.tablo, esleme.sekme);
    execute format('create policy %I on %I for update to authenticated using (yetki_seviyesi(takim_id, %L) >= 2) with check (yetki_seviyesi(takim_id, %L) >= 2)',
      esleme.tablo || '_guncelle', esleme.tablo, esleme.sekme, esleme.sekme);
    execute format('create policy %I on %I for delete to authenticated using (yetki_seviyesi(takim_id, %L) >= 2)',
      esleme.tablo || '_sil', esleme.tablo, esleme.sekme);
  end loop;
end
$$;
-- ROLLER-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 9) SPONSORLAR / MÜŞTERİLER
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-paydaslar.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- PAYDASLAR-BLOGU-BASI
-- ---- Tablo ----
create table if not exists paydaslar (
  id            text primary key,
  takim_id      text not null references takimlar (id) on delete cascade,
  ad            text not null check (char_length(ad) between 1 and 200),   -- kurum / firma adı
  ilgili        text not null default '',                                   -- görüşülen kişi
  iletisim      text not null default '',                                   -- e-posta ya da telefon (isteğe bağlı)
  asama         text not null default 'aday' check (asama in ('aday', 'iletisimde', 'gorusme', 'anlasildi', 'olmadi')),
  tutar         bigint not null default 0 check (tutar between 0 and 1000000000),
  sonraki_adim  text not null default '',
  sonraki_tarih text not null default '',
  notlar        text not null default '',
  olusturma     timestamptz not null default now(),
  surum         integer not null default 1
);
create index if not exists paydaslar_takim on paydaslar (takim_id);

drop trigger if exists surum_artir on paydaslar;
create trigger surum_artir before update on paydaslar for each row execute function surum_artir();

-- ---- Yetkiler ----
revoke all on paydaslar from anon;
grant select, insert, update, delete on paydaslar to authenticated;
alter table paydaslar enable row level security;

drop policy if exists paydaslar_oku on paydaslar;
create policy paydaslar_oku on paydaslar for select to authenticated
  using (yetki_seviyesi(takim_id, 'paydaslar') >= 1);
drop policy if exists paydaslar_ekle on paydaslar;
create policy paydaslar_ekle on paydaslar for insert to authenticated
  with check (yetki_seviyesi(takim_id, 'paydaslar') >= 2);
drop policy if exists paydaslar_guncelle on paydaslar;
create policy paydaslar_guncelle on paydaslar for update to authenticated
  using (yetki_seviyesi(takim_id, 'paydaslar') >= 2) with check (yetki_seviyesi(takim_id, 'paydaslar') >= 2);
drop policy if exists paydaslar_sil on paydaslar;
create policy paydaslar_sil on paydaslar for delete to authenticated
  using (yetki_seviyesi(takim_id, 'paydaslar') >= 2);
-- PAYDASLAR-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 10) BÜTÇE
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-butce.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- BUTCE-BLOGU-BASI
-- ---- Tablo ----
create table if not exists butce_kalemleri (
  id         text primary key,
  takim_id   text not null references takimlar (id) on delete cascade,
  tur        text not null default 'gider' check (tur in ('gelir', 'gider')),
  baslik     text not null check (char_length(baslik) between 1 and 200),
  tutar      bigint not null default 0 check (tutar between 0 and 1000000000),
  kategori   text not null default 'Diğer' check (char_length(kategori) <= 60),
  tarih      text not null default '',
  odeyen     text not null default '',   -- kim ödedi / fiş kimde (isteğe bağlı)
  aciklama   text not null default '',
  paydas_id  text not null default '',
  olusturma  timestamptz not null default now(),
  surum      integer not null default 1
);
create index if not exists butce_kalemleri_takim on butce_kalemleri (takim_id);

drop trigger if exists surum_artir on butce_kalemleri;
create trigger surum_artir before update on butce_kalemleri for each row execute function surum_artir();

-- ---- Yetkiler ----
revoke all on butce_kalemleri from anon;
grant select, insert, update, delete on butce_kalemleri to authenticated;
alter table butce_kalemleri enable row level security;

drop policy if exists butce_kalemleri_oku on butce_kalemleri;
create policy butce_kalemleri_oku on butce_kalemleri for select to authenticated
  using (yetki_seviyesi(takim_id, 'butce') >= 1);
drop policy if exists butce_kalemleri_ekle on butce_kalemleri;
create policy butce_kalemleri_ekle on butce_kalemleri for insert to authenticated
  with check (yetki_seviyesi(takim_id, 'butce') >= 2);
drop policy if exists butce_kalemleri_guncelle on butce_kalemleri;
create policy butce_kalemleri_guncelle on butce_kalemleri for update to authenticated
  using (yetki_seviyesi(takim_id, 'butce') >= 2) with check (yetki_seviyesi(takim_id, 'butce') >= 2);
drop policy if exists butce_kalemleri_sil on butce_kalemleri;
create policy butce_kalemleri_sil on butce_kalemleri for delete to authenticated
  using (yetki_seviyesi(takim_id, 'butce') >= 2);
-- BUTCE-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 11) MALZEME / ENVANTER
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-malzeme.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- MALZEME-BLOGU-BASI
-- ---- Tablo ----
create table if not exists malzemeler (
  id             text primary key,
  takim_id       text not null references takimlar (id) on delete cascade,
  ad             text not null check (char_length(ad) between 1 and 200),
  adet           integer not null default 1 check (adet between 0 and 100000),
  birim_fiyat    bigint not null default 0 check (birim_fiyat between 0 and 1000000000),
  durum          text not null default 'lazim' check (durum in ('lazim', 'siparis', 'yolda', 'geldi', 'kullanimda', 'arizali')),
  tedarikci      text not null default '',
  sorumlu_id     text not null default '',   -- kimde (uyeler.id) ya da boş
  konum          text not null default '',   -- nerede duruyor
  siparis_tarihi text not null default '',
  beklenen_tarih text not null default '',
  aciklama       text not null default '',
  olusturma      timestamptz not null default now(),
  surum          integer not null default 1
);
create index if not exists malzemeler_takim on malzemeler (takim_id);

drop trigger if exists surum_artir on malzemeler;
create trigger surum_artir before update on malzemeler for each row execute function surum_artir();

alter table butce_kalemleri add column if not exists malzeme_id text not null default '';

-- ---- Yetkiler ----
revoke all on malzemeler from anon;
grant select, insert, update, delete on malzemeler to authenticated;
alter table malzemeler enable row level security;

drop policy if exists malzemeler_oku on malzemeler;
create policy malzemeler_oku on malzemeler for select to authenticated
  using (yetki_seviyesi(takim_id, 'malzemeler') >= 1);
drop policy if exists malzemeler_ekle on malzemeler;
create policy malzemeler_ekle on malzemeler for insert to authenticated
  with check (yetki_seviyesi(takim_id, 'malzemeler') >= 2);
drop policy if exists malzemeler_guncelle on malzemeler;
create policy malzemeler_guncelle on malzemeler for update to authenticated
  using (yetki_seviyesi(takim_id, 'malzemeler') >= 2) with check (yetki_seviyesi(takim_id, 'malzemeler') >= 2);
drop policy if exists malzemeler_sil on malzemeler;
create policy malzemeler_sil on malzemeler for delete to authenticated
  using (yetki_seviyesi(takim_id, 'malzemeler') >= 2);
-- MALZEME-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 12) PROJELER
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-projeler.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- PROJELER-BLOGU-BASI
-- ---- Tablo ----
create table if not exists projeler (
  id         text primary key,
  takim_id   text not null references takimlar (id) on delete cascade,
  ad         text not null check (char_length(ad) between 1 and 200),
  paydas_id  text not null default '',   -- müşteri / sponsor (paydaslar.id) ya da boş
  durum      text not null default 'planlama' check (durum in ('planlama', 'devam', 'beklemede', 'tamamlandi', 'iptal')),
  baslangic  text not null default '',
  bitis      text not null default '',   -- teslim tarihi
  aciklama   text not null default '',
  olusturma  timestamptz not null default now(),
  surum      integer not null default 1
);
create index if not exists projeler_takim on projeler (takim_id);

drop trigger if exists surum_artir on projeler;
create trigger surum_artir before update on projeler for each row execute function surum_artir();

alter table gorevler add column if not exists proje_id text not null default '';

-- ---- Yetkiler ----
revoke all on projeler from anon;
grant select, insert, update, delete on projeler to authenticated;
alter table projeler enable row level security;

drop policy if exists projeler_oku on projeler;
create policy projeler_oku on projeler for select to authenticated
  using (yetki_seviyesi(takim_id, 'projeler') >= 1);
drop policy if exists projeler_ekle on projeler;
create policy projeler_ekle on projeler for insert to authenticated
  with check (yetki_seviyesi(takim_id, 'projeler') >= 2);
drop policy if exists projeler_guncelle on projeler;
create policy projeler_guncelle on projeler for update to authenticated
  using (yetki_seviyesi(takim_id, 'projeler') >= 2) with check (yetki_seviyesi(takim_id, 'projeler') >= 2);
drop policy if exists projeler_sil on projeler;
create policy projeler_sil on projeler for delete to authenticated
  using (yetki_seviyesi(takim_id, 'projeler') >= 2);
-- PROJELER-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 13) HERKES KENDİ KURUMUNU KURSUN (açık kayıt, kurum davetleri, tam ayrım)
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-kurumlar.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- 5. ve 8. bölümdeki kayit_kapisi, takima_katil, takim_yoneticisi_mi ve takim_hesaplari
-- burada yeni hâlleriyle yeniden tanımlanır (dosya baştan sona çalıştığı için son tanım geçerlidir).
-- KURUMLAR-BLOGU-BASI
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
-- KURUMLAR-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 14) İŞLEM GEÇMİŞİ VE SİLİNENİ GERİ ALMA
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-gecmis.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- GECMIS-BLOGU-BASI
-- ---- Tablo ----
-- Kim ne zaman neyi ekledi, değiştirdi, sildi. Satırları YALNIZCA veritabanı tetikleyicisi yazar;
-- istemcinin yazma izni yoktur, okuma da yalnızca islem_gecmisi_listele() fonksiyonuyla olur.
create table if not exists islem_gecmisi (
  id           bigint generated always as identity primary key,
  takim_id     text not null references takimlar (id) on delete cascade,
  kullanici_id uuid default auth.uid(),
  tablo        text not null,
  sekme        text not null,                      -- yetki için: bu kaydı hangi sekme yönetir ('yonetim': roller)
  kayit_id     text not null,
  islem        text not null check (islem in ('ekle', 'guncelle', 'sil')),
  ozet         text not null default '',           -- kaydın adı / başlığı (listede gösterilir)
  degisen      text[] not null default '{}',       -- güncellemede değişen alanlar
  eski         jsonb,                              -- yalnızca silmede: geri almak için satırın tamamı
  geri_alindi  boolean not null default false,
  zaman        timestamptz not null default now()
);
create index if not exists islem_gecmisi_takim on islem_gecmisi (takim_id, id desc);

-- ---- Yardımcı: geçmişteki bir kaydı görebilir / geri alabilir miyim? ----
-- Kaydın sekmesinde en az "görür" (geri almak için "düzenler"); roller için takım yöneticisi.
create or replace function gecmis_seviyesi(hedef_takim text, hedef_sekme text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case when hedef_sekme = 'yonetim'
              then (case when takim_yoneticisi_mi(hedef_takim) then 2 else 0 end)
              else yetki_seviyesi(hedef_takim, hedef_sekme) end;
$$;

-- ---- Tetikleyici: her ekleme, değişiklik ve silme bir satır ----
create or replace function islem_kaydet()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  satir   jsonb;
  takim   text;
  alanlar text[] := '{}';
begin
  if tg_op = 'DELETE' then satir := to_jsonb(old); else satir := to_jsonb(new); end if;
  takim := satir ->> 'takim_id';
  -- Takımın kendisi siliniyorsa (zincirleme silme) geçmiş de silinecek: yazma
  if not exists (select 1 from takimlar where id = takim) then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(y.key order by y.key), '{}') into alanlar
    from jsonb_each(satir) y
    where y.key not in ('surum', 'olusturma') and y.value is distinct from (to_jsonb(old) -> y.key);
    if cardinality(alanlar) = 0 then
      return null;   -- gerçekte bir şey değişmedi
    end if;
  end if;
  insert into islem_gecmisi (takim_id, tablo, sekme, kayit_id, islem, ozet, degisen, eski)
  values (takim, tg_table_name, tg_argv[0], satir ->> 'id',
          case tg_op when 'INSERT' then 'ekle' when 'UPDATE' then 'guncelle' else 'sil' end,
          left(coalesce(nullif(satir ->> 'baslik', ''), nullif(satir ->> 'ad', ''), nullif(satir ->> 'numara', ''),
                        nullif(satir ->> 'toplanti_tarihi', ''), ''), 120),
          alanlar,
          case when tg_op = 'DELETE' then satir end);
  -- Ara sıra 180 günden eski satırları temizle (tablo sonsuz büyümesin)
  if random() < 0.01 then
    delete from islem_gecmisi where takim_id = takim and zaman < now() - interval '180 days';
  end if;
  return null;
end;
$$;

-- Takıma bağlı her tabloya tetikleyici. Sekme eşlemesi js/yetki.js > TABLO_SEKMESI ile aynıdır (testli).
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
    execute format('drop trigger if exists islem_gecmisi on %I', kayit.tablo);
    execute format('create trigger islem_gecmisi after insert or update or delete on %I for each row execute function islem_kaydet(%L)',
      kayit.tablo, kayit.sekme);
  end loop;
end
$$;

-- ---- Okuma: yalnızca görebildiğim sekmelerin geçmişi ----
-- "kim": takım yöneticisine e-posta; diğer üyelere boş (uygulama "bir üye" yazar). Kendi işlemim: benim = true.
-- Sayfalama: oncekiId verilirse ondan eski satırlar.
create or replace function islem_gecmisi_listele(hedef_takim text, onceki_id bigint default null, adet integer default 100)
returns table (id bigint, tablo text, sekme text, kayit_id text, islem text, ozet text, degisen text[],
               kim text, benim boolean, geri_alindi boolean, geri_alinabilir boolean, zaman timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  yonetici boolean;
begin
  if not uye_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  yonetici := takim_yoneticisi_mi(hedef_takim);
  return query
    select g.id, g.tablo, g.sekme, g.kayit_id, g.islem, g.ozet, g.degisen,
           case when yonetici and g.kullanici_id is distinct from auth.uid() then coalesce(p.eposta, '') else '' end,
           g.kullanici_id is not distinct from auth.uid(),
           g.geri_alindi,
           g.islem = 'sil' and not g.geri_alindi and gecmis_seviyesi(hedef_takim, g.sekme) >= 2,
           g.zaman
    from islem_gecmisi g
    left join profiller p on p.kullanici_id = g.kullanici_id
    where g.takim_id = hedef_takim
      and (onceki_id is null or g.id < onceki_id)
      and gecmis_seviyesi(hedef_takim, g.sekme) >= 1
    order by g.id desc
    limit least(greatest(coalesce(adet, 100), 1), 200);
end;
$$;

-- ---- Silineni geri al ----
-- Sekmede "düzenler" yetkisi gerekir. Satır, silindiği hâliyle geri yazılır (bugün tabloda olan sütunlarla).
create or replace function geri_al(gecmis_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  g        islem_gecmisi%rowtype;
  sutunlar text;
begin
  select * into g from islem_gecmisi where islem_gecmisi.id = gecmis_id for update;
  if not found or g.islem <> 'sil' or g.eski is null then
    raise exception 'GERI_ALINAMAZ';
  end if;
  if gecmis_seviyesi(g.takim_id, g.sekme) < 2 then
    raise exception 'YETKI_YOK';
  end if;
  if g.geri_alindi then
    raise exception 'ZATEN_GERI_ALINDI';
  end if;
  if g.tablo not in ('uyeler', 'gorevler', 'son_tarihler', 'toplantilar', 'etkinlikler', 'tutanaklar', 'kisiler',
                     'sablonlar', 'kampanyalar', 'paydaslar', 'butce_kalemleri', 'malzemeler', 'projeler', 'takim_rolleri') then
    raise exception 'GERI_ALINAMAZ';
  end if;
  select string_agg(quote_ident(c.column_name), ', ') into sutunlar
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = g.tablo and g.eski ? c.column_name;
  begin
    execute format('insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1)', g.tablo, sutunlar, sutunlar, g.tablo)
      using g.eski;
  exception when unique_violation then
    raise exception 'KAYIT_ZATEN_VAR';
  end;
  update islem_gecmisi set geri_alindi = true where islem_gecmisi.id = gecmis_id;
  return g.kayit_id;
end;
$$;

-- ---- Yetkiler ----
-- Tabloya doğrudan erişim yok: okuma islem_gecmisi_listele, geri alma geri_al ile
revoke all on islem_gecmisi from anon;
revoke all on islem_gecmisi from authenticated;
alter table islem_gecmisi enable row level security;
-- Kural yine de yazılır (ileride okuma izni verilirse güvenli başlasın)
drop policy if exists islem_gecmisi_oku on islem_gecmisi;
create policy islem_gecmisi_oku on islem_gecmisi for select to authenticated
  using (gecmis_seviyesi(takim_id, sekme) >= 1);

revoke all on function islem_kaydet() from public, anon, authenticated;
revoke all on function gecmis_seviyesi(text, text) from public, anon;
revoke all on function islem_gecmisi_listele(text, bigint, integer) from public, anon;
revoke all on function geri_al(bigint) from public, anon;
grant execute on function gecmis_seviyesi(text, text) to authenticated;
grant execute on function islem_gecmisi_listele(text, bigint, integer) to authenticated;
grant execute on function geri_al(bigint) to authenticated;
-- GECMIS-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 15) ANLIK GÜNCELLEME VE BİLDİRİMLER
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-canli.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- CANLI-BLOGU-BASI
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
-- CANLI-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 16) YORUMLAR VE @BAHSETME
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-yorumlar.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- YORUMLAR-BLOGU-BASI
-- ---- Tablo ----
-- Kayıtlara yorum (görev, proje, toplantı, sponsor/müşteri, malzeme). Yazan, sekme ve geçerli
-- bahsetmeler veritabanında doldurulur; istemcinin gönderdiği değerlere güvenilmez.
create table if not exists yorumlar (
  id           bigint generated always as identity primary key,
  takim_id     text not null references takimlar (id) on delete cascade,
  tablo        text not null check (tablo in ('gorevler', 'projeler', 'toplantilar', 'paydaslar', 'malzemeler')),
  kayit_id     text not null,
  sekme        text not null default '',
  yazan_id     uuid default auth.uid(),
  yazan_uye_id text not null default '',          -- yazanın kadrodaki karşılığı (adı göstermek için; e-posta gösterilmez)
  metin        text not null check (char_length(metin) between 1 and 2000),
  bahsedilen   text[] not null default '{}',      -- @ ile anılan kadro kişileri (uyeler.id)
  olusturma    timestamptz not null default now(),
  duzenleme    timestamptz
);
create index if not exists yorumlar_kayit on yorumlar (takim_id, tablo, kayit_id, id);

-- Bildirim türlerine "yorum" (görevine yorum yazıldı) eklenir
alter table bildirimler drop constraint if exists bildirimler_tur_check;
alter table bildirimler add constraint bildirimler_tur_check check (tur in ('gorev', 'davet', 'rol', 'bahsetme', 'yorum'));

-- ---- Yardımcı: tablonun sekmesi (js/yetki.js > TABLO_SEKMESI ile aynı) ----
create or replace function yorum_sekmesi(hedef_tablo text)
returns text
language sql
immutable
set search_path = public
as $$
  select case hedef_tablo
    when 'gorevler' then 'gorevler' when 'projeler' then 'projeler' when 'toplantilar' then 'toplantilar'
    when 'paydaslar' then 'paydaslar' when 'malzemeler' then 'malzemeler' else '' end;
$$;

-- ---- Ekleme öncesi: alanları veritabanı doldurur, kaydın o takımda olduğu denetlenir ----
create or replace function yorum_hazirla()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  var_mi boolean;
begin
  new.sekme := yorum_sekmesi(new.tablo);
  new.yazan_id := auth.uid();
  new.olusturma := now();
  new.duzenleme := null;
  new.yazan_uye_id := coalesce((select u.uye_id from takim_uyelikleri u
                                where u.takim_id = new.takim_id and u.kullanici_id = auth.uid()), '');
  execute format('select exists (select 1 from %I where id = $1 and takim_id = $2)', new.tablo)
    into var_mi using new.kayit_id, new.takim_id;
  if not var_mi then
    raise exception 'KAYIT_YOK';
  end if;
  -- Yalnızca bu takımın kadrosundaki kişiler, tekrarsız, en çok 20
  new.bahsedilen := coalesce((select array_agg(distinct x.id) from (
      select m.id from uyeler m
      where m.takim_id = new.takim_id and m.id = any (coalesce(new.bahsedilen, '{}'))
      limit 20) x), '{}');
  return new;
end;
$$;

drop trigger if exists yorum_hazirla on yorumlar;
create trigger yorum_hazirla
  before insert on yorumlar
  for each row execute function yorum_hazirla();

-- Düzenlemede yalnızca metin değişir (sütun izni de öyle); zamanı veritabanı yazar
create or replace function yorum_duzenlendi()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.duzenleme := now();
  return new;
end;
$$;

drop trigger if exists yorum_duzenlendi on yorumlar;
create trigger yorum_duzenlendi
  before update on yorumlar
  for each row execute function yorum_duzenlendi();

-- ---- Ekleme sonrası: bahsedilenlere ve görevin sorumlusuna bildirim; anlık sinyal ----
create or replace function yorum_bildirimi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kim       record;
  baslik    text;
  ekran     text;
  yazan     text;
  sorumlu   text := '';
  bildirildi uuid[] := '{}';
begin
  execute format('select coalesce(%s, '''') from %I where id = $1',
    case when new.tablo in ('gorevler', 'toplantilar') then 'baslik' else 'ad' end, new.tablo)
    into baslik using new.kayit_id;
  ekran := case new.tablo when 'paydaslar' then 'paydaslar' else new.tablo end;
  yazan := coalesce((select m.ad from uyeler m where m.id = new.yazan_uye_id and m.takim_id = new.takim_id), 'Bir üye');

  -- @ ile anılanlar
  for kim in
    select distinct u.kullanici_id from takim_uyelikleri u
    where u.takim_id = new.takim_id and u.uye_id <> '' and u.uye_id = any (new.bahsedilen)
  loop
    if kullanici_seviyesi(new.takim_id, new.sekme, kim.kullanici_id) >= 1 then
      perform bildirim_yaz(kim.kullanici_id, new.takim_id, 'bahsetme', yazan || ' senden bahsetti: “' || baslik || '”', ekran, new.kayit_id);
      bildirildi := bildirildi || kim.kullanici_id;
    end if;
  end loop;

  -- Görevin sorumlusu (bahsedilmediyse)
  if new.tablo = 'gorevler' then
    select g.sorumlu_id into sorumlu from gorevler g where g.id = new.kayit_id;
    for kim in
      select distinct u.kullanici_id from takim_uyelikleri u
      where u.takim_id = new.takim_id and coalesce(sorumlu, '') <> '' and u.uye_id = sorumlu
    loop
      if not (kim.kullanici_id = any (bildirildi)) and kullanici_seviyesi(new.takim_id, 'gorevler', kim.kullanici_id) >= 1 then
        perform bildirim_yaz(kim.kullanici_id, new.takim_id, 'yorum', yazan || ' görevine yorum yazdı: “' || baslik || '”', ekran, new.kayit_id);
      end if;
    end loop;
  end if;
  return null;
end;
$$;

drop trigger if exists yorum_bildirimi on yorumlar;
create trigger yorum_bildirimi
  after insert on yorumlar
  for each row execute function yorum_bildirimi();

-- Anlık sinyal: "yorum:<tablo>" anahtarıyla (açık yorum penceresi kendini yeniler; ekran yenilenmez)
create or replace function yorum_sinyali()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  y yorumlar%rowtype;
begin
  if tg_op = 'DELETE' then y := old; else y := new; end if;
  if not exists (select 1 from takimlar where id = y.takim_id) then
    return null;
  end if;
  insert into canli_sinyal (takim_id, tablo, sekme, son_kullanici)
  values (y.takim_id, 'yorum:' || y.tablo, y.sekme, auth.uid())
  on conflict (takim_id, tablo) do update
    set sayac = canli_sinyal.sayac + 1, son_kullanici = excluded.son_kullanici, zaman = now();
  return null;
end;
$$;

drop trigger if exists yorum_sinyali on yorumlar;
create trigger yorum_sinyali
  after insert or update or delete on yorumlar
  for each row execute function yorum_sinyali();

-- Kayıt silinince yorumları da silinir
create or replace function yorumlari_temizle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from yorumlar where tablo = tg_table_name and kayit_id = old.id and takim_id = old.takim_id;
  return null;
end;
$$;

do $$
declare
  tablo text;
begin
  foreach tablo in array array['gorevler', 'projeler', 'toplantilar', 'paydaslar', 'malzemeler']
  loop
    execute format('drop trigger if exists yorumlari_temizle on %I', tablo);
    execute format('create trigger yorumlari_temizle after delete on %I for each row execute function yorumlari_temizle()', tablo);
  end loop;
end
$$;

-- ---- Yetkiler ----
revoke all on yorumlar from anon;
revoke all on yorumlar from authenticated;
grant select, delete on yorumlar to authenticated;
grant insert (takim_id, tablo, kayit_id, metin, bahsedilen) on yorumlar to authenticated;
grant update (metin) on yorumlar to authenticated;

revoke all on function yorum_sekmesi(text) from public, anon;
grant execute on function yorum_sekmesi(text) to authenticated;
revoke all on function yorum_hazirla() from public, anon, authenticated;
revoke all on function yorum_duzenlendi() from public, anon, authenticated;
revoke all on function yorum_bildirimi() from public, anon, authenticated;
revoke all on function yorum_sinyali() from public, anon, authenticated;
revoke all on function yorumlari_temizle() from public, anon, authenticated;

-- ---- Satır kuralları (RLS) ----
-- Okumak ve yazmak: o sekmeyi en az "görür". Düzenlemek: yalnızca yazan. Silmek: yazan ya da takım yöneticisi.
alter table yorumlar enable row level security;

drop policy if exists yorumlar_oku on yorumlar;
create policy yorumlar_oku on yorumlar for select to authenticated
  using (gecmis_seviyesi(takim_id, sekme) >= 1);
drop policy if exists yorumlar_ekle on yorumlar;
create policy yorumlar_ekle on yorumlar for insert to authenticated
  with check (yazan_id = auth.uid() and gecmis_seviyesi(takim_id, sekme) >= 1);
drop policy if exists yorumlar_duzenle on yorumlar;
create policy yorumlar_duzenle on yorumlar for update to authenticated
  using (yazan_id = auth.uid() and gecmis_seviyesi(takim_id, sekme) >= 1)
  with check (yazan_id = auth.uid());
drop policy if exists yorumlar_sil on yorumlar;
create policy yorumlar_sil on yorumlar for delete to authenticated
  using (yazan_id = auth.uid() or takim_yoneticisi_mi(takim_id));
-- YORUMLAR-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 17) DOSYA VE FİŞ EKLERİ (SUPABASE STORAGE)
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-ekler.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- EKLER-BLOGU-BASI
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
-- EKLER-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 18) HERKESE AÇIK BAŞVURU FORMU
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-basvuru.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- BASVURU-BLOGU-BASI
-- ---- Tablolar ----
-- Kurumun herkese açık başvuru formu. Bağlantıdaki anahtar davet kodundan AYRIDIR:
-- formu paylaşmak kimseyi takıma sokmaz; başvuruyu yönetici kabul edip e-postayla davet eder.
create table if not exists basvuru_formlari (
  takim_id     text primary key references takimlar (id) on delete cascade,
  acik         boolean not null default false,
  anahtar      text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  baslik       text not null default '' check (char_length(baslik) <= 120),
  aciklama     text not null default '' check (char_length(aciklama) <= 1000),
  alanlar      text[] not null default '{}' check (cardinality(alanlar) <= 12),   -- ör. Yazılım, Mekanik, Tasarım
  telefon_iste boolean not null default false,
  gunluk_sinir integer not null default 50 check (gunluk_sinir between 1 and 500),
  guncelleme   timestamptz not null default now()
);

-- Gelen başvurular. Yalnızca takım yöneticileri görür. Karar verilenler 180 gün sonra silinir.
create table if not exists basvurular (
  id            bigint generated always as identity primary key,
  takim_id      text not null references takimlar (id) on delete cascade,
  ad            text not null check (char_length(ad) between 2 and 120),
  eposta        text not null check (eposta = lower(eposta) and eposta ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(eposta) <= 254),
  telefon       text not null default '' check (char_length(telefon) <= 20),
  okul          text not null default '' check (char_length(okul) <= 160),
  alan          text not null default '' check (char_length(alan) <= 60),
  mesaj         text not null default '' check (char_length(mesaj) <= 2000),
  durum         text not null default 'bekliyor' check (durum in ('bekliyor', 'kabul', 'red')),
  yonetici_notu text not null default '' check (char_length(yonetici_notu) <= 1000),
  karar_veren   uuid,
  karar_zamani  timestamptz,
  olusturma     timestamptz not null default now()
);
create index if not exists basvurular_takim on basvurular (takim_id, id desc);
-- Aynı e-postayla aynı kuruma bekleyen tek başvuru
create unique index if not exists basvurular_bekleyen on basvurular (takim_id, eposta) where durum = 'bekliyor';

-- Sıklık sınırı için gönderen izi: IP adresinin özeti (IP'nin kendisi tutulmaz). 1 günde silinir; kimse okuyamaz.
create table if not exists basvuru_izleri (
  iz        text not null,
  takim_id  text not null,
  zaman     timestamptz not null default now()
);
create index if not exists basvuru_izleri_iz on basvuru_izleri (iz, zaman);

-- IP özeti için kuruluma özel gizli tuz (rastgele; kimse okuyamaz). Tuzsuz özet, bütün IPv4 adresleri
-- denenerek geri bulunabilirdi.
create table if not exists basvuru_gizli (
  id  boolean primary key default true check (id),
  tuz text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
);
insert into basvuru_gizli (id) values (true) on conflict (id) do nothing;

-- Bildirim türlerine "basvuru" (yöneticiye: yeni başvuru geldi) eklenir
alter table bildirimler drop constraint if exists bildirimler_tur_check;
alter table bildirimler add constraint bildirimler_tur_check check (tur in ('gorev', 'davet', 'rol', 'bahsetme', 'yorum', 'basvuru', 'talep'));

-- ---- Herkese açık iki fonksiyon (giriş gerekmez) ----
-- Formun gösterilecek bilgisi. Kapalıysa ya da anahtar yanlışsa boş döner (ikisi ayırt edilmez).
-- Kişisel veri dönmez: yalnızca kurumun adı, türü, logosu, rengi ve formun metinleri.
create or replace function basvuru_formu(form_anahtari text)
returns table (takim_adi text, tur text, logo text, renk text, baslik text, aciklama text, alanlar text[], telefon_iste boolean)
language sql
stable
security definer
set search_path = public
as $$
  select t.ad, coalesce(t.ayarlar ->> 'tur', 'takim'), coalesce(t.ayarlar ->> 'logo', ''), coalesce(t.ayarlar ->> 'renk', ''),
         f.baslik, f.aciklama, f.alanlar, f.telefon_iste
  from basvuru_formlari f
  join takimlar t on t.id = f.takim_id
  where f.acik and f.anahtar = form_anahtari;
$$;

-- İsteği gönderenin izi: Supabase'in ilettiği IP başlığının özeti; başlık yoksa ''
create or replace function basvuru_istek_izi()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  basliklar json;
  ip        text;
begin
  begin
    basliklar := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    basliklar := null;
  end;
  -- Önce vekilin (Cloudflare / ağ geçidi) koyduğu başlıklar. X-Forwarded-For'un İLK öğesini istemci
  -- kendisi yazabilir (her istekte farklı değer = sınırsız); vekillerin eklediği SON öğe kullanılır.
  ip := trim(coalesce(basliklar ->> 'cf-connecting-ip', basliklar ->> 'x-real-ip', ''));
  if ip = '' then
    ip := trim(regexp_replace(coalesce(basliklar ->> 'x-forwarded-for', ''), '^.*,', ''));
  end if;
  if ip = '' then
    return '';
  end if;
  return md5((select g.tuz from basvuru_gizli g where g.id) || ':' || ip);
end;
$$;

-- Saklama süreleri: karar verilen başvuru 180 gün, IP izi 1 gün, başvuru bildirimi 60 gün.
-- Başvuru gönderilince, karar verilince, form kaydedilince ve Başvurular ekranı açılınca çalışır
-- (hiç başvuru gelmeyen kurumda da); pg_cron açıksa her gece de (aşağıda). Yalnızca süresi dolanı siler.
create or replace function basvuru_temizle()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from basvurular where durum <> 'bekliyor' and karar_zamani < now() - interval '180 days';
  delete from basvuru_izleri where zaman < now() - interval '1 day';
  delete from bildirimler where tur = 'basvuru' and zaman < now() - interval '60 days';
$$;

-- Başvuru gönder. Spam koruması:
--   * bot tuzağı: formdaki görünmeyen alan doluysa "alındı" denir ama kaydedilmez,
--   * aynı yerden (IP özeti) saatte en çok 10 başvuru, kuruma günde en çok "gunluk_sinir" başvuru,
--     bekleyen başvuru en çok 500,
--   * aynı e-postayla bekleyen başvuru varsa yenisi eklenmez (yine "alındı" denir; kimin başvurduğu sızmaz).
create or replace function basvuru_gonder(form_anahtari text, b_ad text, b_eposta text, b_telefon text, b_okul text,
                                          b_alan text, b_mesaj text, b_onay boolean, b_tuzak text default '')
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  f         basvuru_formlari%rowtype;
  v_iz      text := basvuru_istek_izi();
  v_ad      text := trim(regexp_replace(coalesce(b_ad, ''), '[[:space:]]+', ' ', 'g'));
  v_eposta  text := lower(trim(coalesce(b_eposta, '')));
  v_telefon text := '';
  v_alan    text := trim(coalesce(b_alan, ''));
  v_okul    text := trim(coalesce(b_okul, ''));
  v_mesaj   text := trim(coalesce(b_mesaj, ''));
  v_id      bigint;
  kim       record;
begin
  select * into f from basvuru_formlari where acik and anahtar = form_anahtari;
  if not found then
    raise exception 'FORM_KAPALI';
  end if;
  if coalesce(b_tuzak, '') <> '' then
    return 'tamam';
  end if;
  if not coalesce(b_onay, false) then
    raise exception 'BASVURU_ONAY';
  end if;
  if char_length(v_ad) < 2 or char_length(v_ad) > 120 then
    raise exception 'BASVURU_AD';
  end if;
  if char_length(v_eposta) > 254 or v_eposta !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'BASVURU_EPOSTA';
  end if;
  if char_length(v_okul) > 160 or char_length(v_mesaj) > 2000 then
    raise exception 'BASVURU_UZUN';
  end if;
  if f.telefon_iste then
    v_telefon := regexp_replace(coalesce(b_telefon, ''), '[^0-9+]', '', 'g');
    if char_length(v_telefon) > 20 then
      raise exception 'BASVURU_TELEFON';
    end if;
  end if;
  -- Alan yalnızca formdaki seçeneklerden biri olabilir
  if cardinality(f.alanlar) = 0 or not (v_alan = any (f.alanlar)) then
    v_alan := '';
  end if;

  -- Sıklık sınırları (süresi dolan izler, başvurular ve bildirimler önce temizlenir)
  perform basvuru_temizle();
  if v_iz <> '' then
    if (select count(*) from basvuru_izleri i where i.iz = v_iz and i.zaman > now() - interval '1 hour') >= 10 then
      raise exception 'BASVURU_COK';
    end if;
  end if;
  if (select count(*) from basvurular b where b.takim_id = f.takim_id and b.olusturma > now() - interval '1 day') >= f.gunluk_sinir
     or (select count(*) from basvurular b where b.takim_id = f.takim_id and b.durum = 'bekliyor') >= 500 then
    raise exception 'BASVURU_COK';
  end if;
  if v_iz <> '' then
    insert into basvuru_izleri (iz, takim_id) values (v_iz, f.takim_id);
  end if;

  insert into basvurular (takim_id, ad, eposta, telefon, okul, alan, mesaj)
  values (f.takim_id, v_ad, v_eposta, v_telefon, v_okul, v_alan, v_mesaj)
  on conflict (takim_id, eposta) where durum = 'bekliyor' do nothing
  returning id into v_id;
  if v_id is null then
    return 'tamam';
  end if;

  -- Takımın yöneticilerine bildirim (gönderen giriş yapmamış olabilir; bildirim_yaz o durumda yazmaz)
  for kim in
    select u.kullanici_id from takim_uyelikleri u join takimlar t on t.id = u.takim_id
    where u.takim_id = f.takim_id and (u.yonetici or t.olusturan_id = u.kullanici_id)
  loop
    insert into bildirimler (kullanici_id, takim_id, tur, baslik, ekran, kayit_id)
    values (kim.kullanici_id, f.takim_id, 'basvuru', left('Yeni başvuru: ' || v_ad || case when v_alan <> '' then ' (' || v_alan || ')' else '' end, 240),
            'basvurular', v_id::text);
  end loop;
  return 'tamam';
end;
$$;

-- ---- Yönetici işlemleri ----
-- Formu kaydet (yoksa kurar); bağlantı anahtarını döner
create or replace function basvuru_formunu_kaydet(hedef_takim text, f_acik boolean, f_baslik text, f_aciklama text,
                                                  f_alanlar text[], f_telefon_iste boolean, f_gunluk_sinir integer)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  temiz_alanlar text[];
  v_anahtar     text;
begin
  if not takim_yoneticisi_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  -- Alanlar: boşluksuz, tekrarsız, en çok 12, her biri en çok 60 karakter (sıra korunur)
  select coalesce(array_agg(a order by ilk), '{}') into temiz_alanlar from (
    select left(trim(x), 60) as a, min(n) as ilk
    from unnest(coalesce(f_alanlar, '{}')) with ordinality as u(x, n)
    where trim(x) <> ''
    group by left(trim(x), 60)
    order by min(n)
    limit 12) s;
  perform basvuru_temizle();
  insert into basvuru_formlari (takim_id, acik, baslik, aciklama, alanlar, telefon_iste, gunluk_sinir)
  values (hedef_takim, coalesce(f_acik, false), left(trim(coalesce(f_baslik, '')), 120), left(trim(coalesce(f_aciklama, '')), 1000),
          temiz_alanlar, coalesce(f_telefon_iste, false), greatest(1, least(500, coalesce(f_gunluk_sinir, 50))))
  on conflict (takim_id) do update
    set acik = excluded.acik, baslik = excluded.baslik, aciklama = excluded.aciklama, alanlar = excluded.alanlar,
        telefon_iste = excluded.telefon_iste, gunluk_sinir = excluded.gunluk_sinir, guncelleme = now()
  returning anahtar into v_anahtar;
  return v_anahtar;
end;
$$;

-- Yeni bağlantı (eski bağlantı hemen çalışmaz olur)
create or replace function basvuru_anahtarini_yenile(hedef_takim text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_anahtar text;
begin
  if not takim_yoneticisi_mi(hedef_takim) then
    raise exception 'YETKI_YOK';
  end if;
  update basvuru_formlari set anahtar = substr(replace(gen_random_uuid()::text, '-', ''), 1, 16), guncelleme = now()
  where takim_id = hedef_takim
  returning anahtar into v_anahtar;
  if v_anahtar is null then
    raise exception 'FORM_YOK';
  end if;
  return v_anahtar;
end;
$$;

-- Karar: bekliyor / kabul / red. Kabulde istenirse e-posta kurumun davet listesine eklenir
-- (yalnızca bu takımın temel olmayan rolleriyle); başvuran o e-postayla hesap açınca tek tıkla katılır.
create or replace function basvuru_karari(basvuru_id bigint, karar text, davet_et boolean default false, rol_idleri text[] default '{}')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  b basvurular%rowtype;
begin
  select * into b from basvurular where id = basvuru_id;
  if not found or not takim_yoneticisi_mi(b.takim_id) then
    raise exception 'YETKI_YOK';
  end if;
  if karar not in ('bekliyor', 'kabul', 'red') then
    raise exception 'BASVURU_KARAR';
  end if;
  perform basvuru_temizle();
  -- Kabul geri alındı (red ya da beklemeye): kabulle eklenen, henüz kullanılmamış davet de geri alınır;
  -- yoksa reddedilen kişi yine hesap açıp katılabilirdi. Yönetici olarak davet edilenlere dokunulmaz.
  -- (Davet kabul edilince satır zaten silinir: daveti_kabul_et. Katılmış birini takımdan yönetici çıkarır.)
  if b.durum = 'kabul' and karar <> 'kabul' then
    delete from takim_davetleri d where d.takim_id = b.takim_id and d.eposta = b.eposta and not d.yonetici;
  end if;
  update basvurular
  set durum = karar,
      karar_veren = case when karar = 'bekliyor' then null else auth.uid() end,
      karar_zamani = case when karar = 'bekliyor' then null else now() end
  where id = basvuru_id;
  if karar = 'kabul' and coalesce(davet_et, false) then
    insert into takim_davetleri (takim_id, eposta, yonetici, rol_idleri, ekleyen)
    values (b.takim_id, b.eposta, false,
            coalesce((select array_agg(r.id) from takim_rolleri r
                      where r.takim_id = b.takim_id and not r.temel and r.id = any (coalesce(rol_idleri, '{}'))), '{}'),
            auth.uid())
    on conflict (takim_id, eposta) do nothing;
  end if;
end;
$$;

-- Anlık sinyal: açık Başvurular ekranı kendini yeniler (yalnızca yöneticiler alır: sekme 'yonetim')
drop trigger if exists canli_sinyal on basvurular;
create trigger canli_sinyal
  after insert or update or delete on basvurular
  for each row execute function canli_sinyal_ver('yonetim');

-- pg_cron açıksa (Supabase: Database > Extensions) temizlik her gece de çalışır; kapalıysa atlanır
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('seyir-basvuru-temizle', '17 3 * * *', 'select public.basvuru_temizle()');
  end if;
end
$$;

-- ---- Yetkiler ----
-- Ziyaretçiye (anon) tablo yok; yalnızca formu okuyan ve başvuru gönderen iki fonksiyon.
revoke all on basvuru_formlari, basvurular, basvuru_izleri, basvuru_gizli from anon;
revoke all on basvuru_formlari, basvurular, basvuru_izleri, basvuru_gizli from authenticated;
grant select on basvuru_formlari to authenticated;
grant select, delete on basvurular to authenticated;
grant update (yonetici_notu) on basvurular to authenticated;

revoke all on function basvuru_formu(text) from public;
revoke all on function basvuru_gonder(text, text, text, text, text, text, text, boolean, text) from public;
grant execute on function basvuru_formu(text) to anon, authenticated;
grant execute on function basvuru_gonder(text, text, text, text, text, text, text, boolean, text) to anon, authenticated;
revoke all on function basvuru_istek_izi() from public, anon, authenticated;
revoke all on function basvuru_temizle() from public, anon;
grant execute on function basvuru_temizle() to authenticated;
revoke all on function basvuru_formunu_kaydet(text, boolean, text, text, text[], boolean, integer) from public, anon;
revoke all on function basvuru_anahtarini_yenile(text) from public, anon;
revoke all on function basvuru_karari(bigint, text, boolean, text[]) from public, anon;
grant execute on function basvuru_formunu_kaydet(text, boolean, text, text, text[], boolean, integer) to authenticated;
grant execute on function basvuru_anahtarini_yenile(text) to authenticated;
grant execute on function basvuru_karari(bigint, text, boolean, text[]) to authenticated;

-- ---- Satır kuralları (RLS) ----
-- Form ayarı ve başvurular: yalnızca o takımın yöneticisi. İzler: hiç kimse (yalnızca fonksiyonlar yazar).
alter table basvuru_formlari enable row level security;
alter table basvurular       enable row level security;
alter table basvuru_izleri   enable row level security;
alter table basvuru_gizli    enable row level security;

drop policy if exists basvuru_formu_oku on basvuru_formlari;
create policy basvuru_formu_oku on basvuru_formlari for select to authenticated
  using (takim_yoneticisi_mi(takim_id));

drop policy if exists basvurular_oku on basvurular;
create policy basvurular_oku on basvurular for select to authenticated
  using (takim_yoneticisi_mi(takim_id));
drop policy if exists basvurular_not on basvurular;
create policy basvurular_not on basvurular for update to authenticated
  using (takim_yoneticisi_mi(takim_id)) with check (takim_yoneticisi_mi(takim_id));
drop policy if exists basvurular_sil on basvurular;
create policy basvurular_sil on basvurular for delete to authenticated
  using (takim_yoneticisi_mi(takim_id));

drop policy if exists basvuru_izleri_yok on basvuru_izleri;
create policy basvuru_izleri_yok on basvuru_izleri for select to authenticated
  using (false);
drop policy if exists basvuru_gizli_yok on basvuru_gizli;
create policy basvuru_gizli_yok on basvuru_gizli for select to authenticated
  using (false);
-- BASVURU-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 19) TALEPLER VE ONAY, PROJE BÜTÇESİ
-- ---------------------------------------------------------------------------
-- Var olan bir projede tek başına çalıştırmak için: supabase/guncelleme-talepler.sql
-- (Aşağısı o dosyayla AYNIDIR; testler/guvenlik.test.js denetler.)
-- TALEPLER-BLOGU-BASI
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

-- İzin talebi: aynı akış, tutar yerine günler. (Sütunlar ayrı eklenir: tablo daha önce kurulmuş olabilir.)
alter table talepler add column if not exists izin_turu text not null default '';
alter table talepler add column if not exists izin_baslangic text not null default '';
alter table talepler add column if not exists izin_bitis text not null default '';
alter table talepler drop constraint if exists talepler_tur_check;
alter table talepler add constraint talepler_tur_check check (tur in ('harcama', 'satin_alma', 'izin'));
alter table talepler drop constraint if exists talepler_tutar_check;
alter table talepler add constraint talepler_tutar_check
  check (case when tur = 'izin' then tutar = 0 else tutar between 1 and 1000000000 end);
alter table talepler drop constraint if exists talepler_izin_check;
alter table talepler add constraint talepler_izin_check
  check (case when tur = 'izin' then izin_turu in ('yillik', 'rapor', 'mazeret', 'ucretsiz', 'diger')
              else izin_turu = '' and izin_baslangic = '' and izin_bitis = '' end);

-- Onaylanan izinlerin takvimde görünen yüzü: YALNIZCA ad ve günler. İzin türü (ör. sağlık raporu) ve
-- açıklama talepte kalır; takvimi gören ekip onları okuyamaz. Satırı yalnızca talep_karari / izin_iptal yazar.
create table if not exists izin_gunleri (
  id        text primary key references talepler (id) on delete cascade,
  takim_id  text not null references takimlar (id) on delete cascade,
  uye_ad    text not null default '',
  baslangic text not null,
  bitis     text not null,
  olusturma timestamptz not null default now(),
  surum     integer not null default 1
);
create index if not exists izin_gunleri_takim on izin_gunleri (takim_id, bitis);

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
drop trigger if exists surum_artir on izin_gunleri;
create trigger surum_artir before update on izin_gunleri for each row execute function surum_artir();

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
  if new.tur = 'izin' then
    -- Gerçek tarih mi, sırası doğru mu, en çok bir yıl mı?
    begin
      if new.izin_baslangic !~ '^\d{4}-\d{2}-\d{2}$' or new.izin_bitis !~ '^\d{4}-\d{2}-\d{2}$'
        or new.izin_bitis::date - new.izin_baslangic::date not between 0 and 365 then
        raise exception 'IZIN_TARIHI';
      end if;
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception 'IZIN_TARIHI';
    end;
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
create trigger talep_hazirla before insert or update of baslik, proje_id, tur, izin_baslangic, izin_bitis on talepler
  for each row execute function talep_hazirla();

-- ---- Karar: onayla ya da reddet ----
-- Sekmede "düzenler" yetkisi gerekir; kimse KENDİ talebine karar veremez. beklenen_surum: kararı veren
-- hangi hâlini gördü? Talep o arada değiştiyse (ör. tutar) karar işlenmez. Onay, gideri aynı anda bütçeye
-- (izinde: günleri takvime) yazar.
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
  if karar = 'onaylandi' and t.tur = 'izin' then
    -- Aynı kişinin onaylı iki izni üst üste binmesin
    if exists (select 1 from talepler d where d.takim_id = t.takim_id and d.tur = 'izin' and d.durum = 'onaylandi'
               and d.talep_eden_id = t.talep_eden_id and d.izin_baslangic <= t.izin_bitis and d.izin_bitis >= t.izin_baslangic) then
      raise exception 'IZIN_CAKISIYOR';
    end if;
    insert into izin_gunleri (id, takim_id, uye_ad, baslangic, bitis)
    values (t.id, t.takim_id, t.talep_eden_ad, t.izin_baslangic, t.izin_bitis);
  elsif karar = 'onaylandi' then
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

-- Onaylanmış izni iptal et: günler takvimden kalkar. Karar yetkisi olan (kendi izni değilse) her zaman;
-- izni alan yalnızca izin başlamadan (kullanılmış izin sonradan silinemesin).
create or replace function izin_iptal(talep_kimligi text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t       talepler%rowtype;
  kendisi boolean;
  kim     record;
begin
  select * into t from talepler where id = talep_kimligi for update;
  if not found then
    raise exception 'YETKI_YOK';
  end if;
  kendisi := t.talep_eden_id is not distinct from auth.uid();
  if yetki_seviyesi(t.takim_id, 'talepler') < (case when kendisi then 1 else 2 end) then
    raise exception 'YETKI_YOK';
  end if;
  if t.tur <> 'izin' or t.durum <> 'onaylandi' then
    raise exception 'TALEP_KAPANDI';
  end if;
  if kendisi and t.izin_baslangic <= to_char(now() at time zone 'Europe/Istanbul', 'YYYY-MM-DD') then
    raise exception 'IZIN_BASLADI';
  end if;
  delete from izin_gunleri where id = t.id;
  update talepler set durum = 'geri_cekildi', karar_veren_ad = hesap_adi(t.takim_id, auth.uid()), karar_zamani = now() where id = t.id;
  if not kendisi then
    if t.talep_eden_id is not null then
      perform bildirim_yaz(t.talep_eden_id, t.takim_id, 'talep', 'İznin iptal edildi: ' || t.baslik, 'talepler', t.id);
    end if;
    return;
  end if;
  for kim in select u.kullanici_id from takim_uyelikleri u where u.takim_id = t.takim_id
  loop
    if kullanici_seviyesi(t.takim_id, 'talepler', kim.kullanici_id) >= 2 then
      perform bildirim_yaz(kim.kullanici_id, t.takim_id, 'talep', t.talep_eden_ad || ' iznini iptal etti', 'talepler', t.id);
    end if;
  end loop;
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
-- İzin günleri: geçmişi talebin kendisinde; sinyal takvimi görene gider
drop trigger if exists canli_sinyal on izin_gunleri;
create trigger canli_sinyal after insert or update or delete on izin_gunleri for each row execute function canli_sinyal_ver('takvim');

-- ---- Yetkiler ----
revoke all on talepler, proje_butceleri from anon;
revoke all on talepler, proje_butceleri from authenticated;
revoke all on izin_gunleri from anon, authenticated;
grant select on izin_gunleri to authenticated;   -- yazma izni hiç yok
-- Durum ve karar sütunlarına istemcinin yazma izni yok; silme izni hiç yok
grant select, insert on talepler to authenticated;
grant update (tur, baslik, tutar, kategori, proje_id, gerekli_tarih, aciklama, izin_turu, izin_baslangic, izin_bitis) on talepler to authenticated;
grant select, insert on proje_butceleri to authenticated;
grant update (tutar) on proje_butceleri to authenticated;

revoke all on function hesap_adi(text, uuid) from public, anon, authenticated;
revoke all on function talep_hazirla() from public, anon, authenticated;
revoke all on function talep_bildirimi() from public, anon, authenticated;
revoke all on function talep_karari(text, text, text, integer) from public, anon;
revoke all on function talep_geri_cek(text) from public, anon;
grant execute on function talep_karari(text, text, text, integer) to authenticated;
grant execute on function talep_geri_cek(text) to authenticated;
revoke all on function izin_iptal(text) from public, anon;
grant execute on function izin_iptal(text) to authenticated;

-- ---- Satır kuralları (RLS) ----
alter table talepler        enable row level security;
alter table proje_butceleri enable row level security;
alter table izin_gunleri    enable row level security;

drop policy if exists izin_gunleri_oku on izin_gunleri;
create policy izin_gunleri_oku on izin_gunleri for select to authenticated
  using (yetki_seviyesi(takim_id, 'takvim') >= 1);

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
-- TALEPLER-BLOGU-SONU

-- ---------------------------------------------------------------------------
-- 19b. TELEFONA BİLDİRİM (js/ekranlar/telefon-bildirim.js, functions/bildirim-gonder)
-- ---------------------------------------------------------------------------
-- Var olan kuruluma eklemek için: supabase/guncelleme-telefon.sql (aynı blok)
-- PUSH-BLOGU-BASI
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
-- PUSH-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 20. İKİ ADIMLI GİRİŞ (js/oturum.js, js/ekranlar/iki-adim.js)
-- ---------------------------------------------------------------------------
-- Kodu Supabase Auth doğrular. Buradaki kurallar, kodu girilmemiş oturumun veriye
-- ulaşmasını engeller; ekrandaki soru atlansa bile. Tablolar bundan ÖNCE kurulmalı:
-- kural, o ana kadar kurulmuş bütün tablolara eklenir.
-- IKI-ADIM-BLOGU-BASI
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
-- IKI-ADIM-BLOGU-SONU


-- ---------------------------------------------------------------------------
-- 21. HESABIM: verilerimi indir, hesabımı sil (js/ekranlar/hesap.js)
-- ---------------------------------------------------------------------------
-- Yeni tablo eklemez (eklerse 20. bölümdeki kural onu kapsamaz).
-- HESAP-BLOGU-BASI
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
-- HESAP-BLOGU-SONU

-- ===========================================================================
-- 22. GÖREVLER: öncelik, kontrol listesi, tekrar
-- ===========================================================================
-- Var olan kuruluma eklemek için: supabase/guncelleme-gorevler.sql (aynı blok)
-- GOREV-BLOGU-BASI
-- ---- Görev alanları ----
-- oncelik: yüksek / normal / düşük. tekrar: görev bitince sıradaki açılır (js/gorev.js > gorevGuncelle).
-- kontrol_listesi: [{ "metin": "...", "bitti": false }]
alter table gorevler add column if not exists oncelik text not null default 'normal'
  check (oncelik in ('yuksek', 'normal', 'dusuk'));
alter table gorevler add column if not exists tekrar text not null default ''
  check (tekrar in ('', 'haftalik', 'iki_haftalik', 'aylik'));
alter table gorevler add column if not exists kontrol_listesi jsonb not null default '[]'
  check (case when jsonb_typeof(kontrol_listesi) = 'array' then jsonb_array_length(kontrol_listesi) <= 50 else false end);
notify pgrst, 'reload schema';
-- GOREV-BLOGU-SONU
