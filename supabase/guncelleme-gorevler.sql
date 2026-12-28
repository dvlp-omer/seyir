-- ===========================================================================
-- Seyir — veritabanı güncellemesi: görevlerde öncelik, kontrol listesi, tekrar
-- ===========================================================================
-- Ne zaman gerekir? schema.sql'i bu özellik eklenmeden ÖNCE çalıştırdıysan.
-- (Yeni kurulumda gerekmez: schema.sql bu bloğu aynen içerir, 22. bölüm; testli.)
-- Kullanım: Supabase paneli > SQL Editor > New query > bu dosyayı yapıştır > Run.
-- Yalnızca üç sütun ekler; var olan görevler olduğu gibi kalır. Tekrar çalıştırmak zararsızdır.
-- Uygulamanın yeni sürümünden ÖNCE çalıştır: yoksa görev kaydedilemez.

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
