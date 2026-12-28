-- ============================================================================
-- Seyir — veritabanı güncellemesi: Herkese açık başvuru formu
-- ============================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 18. bölüm; testli.)
-- ÖNCE guncelleme-kurumlar.sql ve guncelleme-canli.sql çalıştırılmış olmalı.
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Tekrar çalıştırılabilir; veri silmez.
-- Neler gelir:
--   * Her kurum için açılıp kapatılabilen başvuru formu; bağlantı davet kodundan ayrıdır, yenilenebilir.
--   * Giriş yapmadan başvuru: yalnızca iki fonksiyon ziyaretçiye açıktır (formu oku, başvuru gönder).
--   * Başvuruları yalnızca o kurumun yöneticileri görür; kabul edilen e-posta istenirse davet listesine eklenir.
--   * Spam koruması: bot tuzağı, aynı yerden saatte en çok 10, kuruma günde en çok (ayarlanabilir) 50 başvuru.
--   * Kişisel veri: IP tutulmaz (yalnızca 1 günlük özet); karar verilen başvurular 180 gün sonra silinir.
-- ============================================================================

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
