// Dosya ekleri: saf mantık testleri.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const e = require("../js/ek.js");

test("izinli türler Storage'daki listeyle birebir aynı; ek tabloları SQL'deki listeyle aynı", () => {
  const sql = fs.readFileSync(path.join(__dirname, "..", "supabase", "guncelleme-ekler.sql"), "utf8");
  const liste = sql.slice(sql.indexOf("insert into storage.buckets"), sql.indexOf("on conflict (id) do update"));
  assert.deepEqual([...liste.matchAll(/'([a-z]+\/[^']+)'/g)].map((m) => m[1]).sort(), [...e.EK_TURLERI].sort());
  const kontrol = sql.match(/tablo\s+text not null check \(tablo in \(([^)]+)\)\)/)[1];
  assert.deepEqual(kontrol.match(/'(\w+)'/g).map((t) => t.slice(1, -1)).sort(), Object.keys(e.EK_TABLOLARI).sort());
});

test("ekDenetle: boş, 10 MB'tan büyük, izinsiz tür; tür boşsa uzantıdan", () => {
  assert.equal(e.ekDenetle({ name: "fis.jpg", type: "image/jpeg", size: 1000 }), null);
  assert.equal(e.ekDenetle({ name: "rapor.docx", type: "", size: 1000 }), null, "tür boş, uzantı docx");
  assert.match(e.ekDenetle({ name: "x.pdf", type: "application/pdf", size: 0 }), /boş/);
  assert.match(e.ekDenetle({ name: "video.pdf", type: "application/pdf", size: 11 * 1024 * 1024 }), /çok büyük \(11 MB\)/);
  assert.match(e.ekDenetle({ name: "sayfa.html", type: "text/html", size: 10 }), /eklenemez/);
  assert.match(e.ekDenetle({ name: "logo.svg", type: "image/svg+xml", size: 10 }), /eklenemez/);
  assert.equal(e.dosyaTuru({ name: "TABLO.XLSX", type: "" }), e.EK_TURLERI[8]);
});

test("dosyaAdiTemizle ve ekYolu: Türkçe harf, boşluk, tehlikeli karakter; uzantı korunur; yol biçimi", () => {
  assert.equal(e.dosyaAdiTemizle("Şubat Faturası (Güncel).PDF"), "subat-faturasi-guncel.pdf");
  assert.equal(e.dosyaAdiTemizle("İTİCİ ÇÖZÜM.jpg"), "itici-cozum.jpg");
  assert.equal(e.dosyaAdiTemizle("../../gizli/../x.pdf"), "gizli-x.pdf");
  assert.equal(e.dosyaAdiTemizle(".pdf"), "pdf");
  assert.equal(e.dosyaAdiTemizle("???.png"), "dosya.png");
  assert.ok(e.dosyaAdiTemizle("a".repeat(200) + ".pdf").length <= 80);
  assert.ok(e.dosyaAdiTemizle("a".repeat(200) + ".pdf").endsWith(".pdf"));
  assert.equal(e.ekYolu("t1", "butce_kalemleri", "k9", "Fiş 1.JPG", "ab12"), "t1/butce_kalemleri/k9/ab12-fis-1.jpg");
  assert.equal(e.yolKodla("t 1/gorevler/g#1/a.pdf"), "t%201/gorevler/g%231/a.pdf");
});

test("boyutYaz, kucultulsunMu, kucukOlcu, ekSimgesi, ekSayilari", () => {
  assert.equal(e.boyutYaz(500), "500 B");
  assert.equal(e.boyutYaz(250 * 1024), "250 KB");
  assert.equal(e.boyutYaz(1.25 * 1024 * 1024), "1,3 MB");
  assert.equal(e.kucultulsunMu({ name: "a.jpg", type: "image/jpeg", size: 4e6 }), true);
  assert.equal(e.kucultulsunMu({ name: "a.jpg", type: "image/jpeg", size: 1e6 }), false);
  assert.equal(e.kucultulsunMu({ name: "a.gif", type: "image/gif", size: 4e6 }), false);
  assert.equal(e.kucultulsunMu({ name: "a.pdf", type: "application/pdf", size: 4e6 }), false);
  assert.deepEqual(e.kucukOlcu(4000, 3000), { en: 2000, boy: 1500 });
  assert.deepEqual(e.kucukOlcu(1200, 900), { en: 1200, boy: 900 });
  assert.equal(e.ekSimgesi("application/pdf"), "📄");
  assert.equal(e.ekSimgesi("image/png"), "🖼️");
  assert.deepEqual(e.ekSayilari([{ kayit_id: "a" }, { kayit_id: "a" }]), { a: 2 });
});
