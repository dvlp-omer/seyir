/* ==========================================================================
   TALEPLER VE ONAY — saf mantık, testli: testler/talep.test.js
   Çalışan harcama ya da satın alma talebi açar; "düzenler" yetkisi olan onaylar
   ya da reddeder. Onaylanan talep bütçeye gider olarak yazılır.
   ASIL KURALLAR VERİTABANINDADIR (supabase/schema.sql > 19. bölüm): kimse kendi
   talebine karar veremez, talep o arada değiştiyse onay işlenmez, kayıt silinmez.
   Yerel kullanımda (tek kişi, hesap yok) karar aynı kayıt üzerinde burada kurulur.
   ========================================================================== */

const TALEP_TURLERI = [
  { deger: "harcama", etiket: "Harcama" },
  { deger: "satin_alma", etiket: "Satın alma" },
];
const TALEP_DURUMLARI = {
  bekliyor: { etiket: "Onay bekliyor", rozet: "yaklasiyor" },
  onaylandi: { etiket: "Onaylandı", rozet: "rahat" },
  reddedildi: { etiket: "Reddedildi", rozet: "gecikti" },
  geri_cekildi: { etiket: "Geri çekildi", rozet: "" },
};

// Bekleyenler üstte: ne zamana gerektiği yakın olan önce (tarihi yoksa en sonda). Sonra sonuçlananlar, yeniden eskiye.
function talepleriSirala(talepler) {
  const bekler = (t) => (t.durum === "bekliyor" ? 0 : 1);
  const zaman = (t) => String(t.karar_zamani || t.olusturma || "");
  return [...talepler].sort((a, b) => bekler(a) - bekler(b) || (bekler(a) === 0
    ? String(a.gerekli_tarih || "9999").localeCompare(String(b.gerekli_tarih || "9999")) || String(a.olusturma || "").localeCompare(String(b.olusturma || ""))
    : zaman(b).localeCompare(zaman(a))));
}

function talepOzeti(talepler) {
  const topla = (durumu) => talepler.filter((t) => t.durum === durumu).reduce((s, t) => ({ sayi: s.sayi + 1, tutar: s.tutar + (Number(t.tutar) || 0) }), { sayi: 0, tutar: 0 });
  return { bekleyen: topla("bekliyor"), onaylanan: topla("onaylandi") };
}

/* Bu hesap bu taleple ne yapabilir? Yalnızca düğmeleri belirler; asıl denetim veritabanında.
   benimId: giriş yapan hesap. Yerel kullanımda null: tek kişi her talebe karar verir; adı yazılı
   (demodaki) talepler başkasınındır, düzenlenmez. */
function talepIzinleri(talep, benimId, onaylayabilir) {
  const acik = talep.durum === "bekliyor";
  const benim = benimId === null ? !talep.talep_eden_ad : talep.talep_eden_id === benimId;
  return { benim, duzenle: acik && benim, karar: acik && onaylayabilir && (benimId === null || !benim) };
}

// Yerel kullanımda onay: bütçeye yazılacak gider (veritabanındaki talep_karari ile aynı alanlar)
function taleptenGider(talep, bugunTarihi) {
  return {
    tur: "gider", baslik: talep.baslik, tutar: Number(talep.tutar) || 0, kategori: talep.kategori || "Diğer", tarih: bugunTarihi,
    odeyen: talep.talep_eden_ad || "", aciklama: "", paydas_id: "", malzeme_id: "", proje_id: talep.proje_id || "",
  };
}

if (typeof module !== "undefined") {
  module.exports = { TALEP_TURLERI, TALEP_DURUMLARI, talepleriSirala, talepOzeti, talepIzinleri, taleptenGider };
}
