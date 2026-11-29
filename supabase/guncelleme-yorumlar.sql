-- ============================================================================
-- Seyir — veritabanı güncellemesi: Yorumlar ve @bahsetme
-- ============================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 16. bölüm; testli.)
-- ÖNCE guncelleme-canli.sql çalıştırılmış olmalı (bildirimler, canli_sinyal, kullanici_seviyesi).
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Tekrar çalıştırılabilir; veri silmez.
-- Neler gelir:
--   * yorumlar: görev, proje, toplantı, sponsor/müşteri ve malzemeye yorum. O sekmeyi görebilen yazar ve okur;
--     yazan kendi yorumunu düzenler/siler, takım yöneticisi her yorumu silebilir.
--   * @bahsetme: anılan kişiye bildirim; görevin sorumlusuna "görevine yorum yazıldı" bildirimi.
--     Sekmeyi göremeyene bildirim gitmez. Yazar ve sekme veritabanında doldurulur (taklit edilemez).
--   * Kayıt silinince yorumları da silinir.
-- ============================================================================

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
