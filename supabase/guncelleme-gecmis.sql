-- ============================================================================
-- Seyir — veritabanı güncellemesi: İşlem geçmişi ve silineni geri alma
-- ============================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 14. bölüm; testli.)
-- ÖNCE guncelleme-roller.sql ve sekme güncellemeleri (paydaslar, butce, malzeme, projeler) çalıştırılmış olmalı.
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Tekrar çalıştırılabilir; veri silmez.
-- Neler gelir:
--   * islem_gecmisi: takıma bağlı her tablodaki ekleme, değişiklik ve silme. Veritabanı tetikleyicisi yazar;
--     uygulama yazamaz, değiştiremez. 180 günden eski satırlar ara sıra temizlenir.
--   * islem_gecmisi_listele(): yalnızca görebildiğin sekmelerin geçmişi. Kimin yaptığını (e-posta) yalnızca
--     takım yöneticisi görür.
--   * geri_al(): silinen kaydı, sekmede düzenleme yetkisi olan geri getirir.
-- ============================================================================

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
