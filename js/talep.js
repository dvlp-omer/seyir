/* ==========================================================================
   TALEPLER VE ONAY — saf mantık, testli: testler/talep.test.js
   Çalışan harcama ya da satın alma talebi açar; "düzenler" yetkisi olan onaylar
   ya da reddeder. Onaylanan talep bütçeye gider olarak yazılır. İzin talebi de aynı
   akıştan geçer; onaylanınca takvime yalnızca ad ve günler düşer (izin_gunleri).
   ASIL KURALLAR VERİTABANINDADIR (supabase/schema.sql > 19. bölüm): kimse kendi
   talebine karar veremez, talep o arada değiştiyse onay işlenmez, kayıt silinmez.
   Yerel kullanımda (tek kişi, hesap yok) karar aynı kayıt üzerinde burada kurulur.
   ========================================================================== */

const TALEP_TURLERI = [
  { deger: "harcama", etiket: "Harcama" },
  { deger: "satin_alma", etiket: "Satın alma" },
];
// Sıra ve değerler schema.sql > talepler_izin_check ile aynı
const IZIN_TURLERI = [
  { deger: "yillik", etiket: "Yıllık izin" },
  { deger: "rapor", etiket: "Rapor (sağlık)" },
  { deger: "mazeret", etiket: "Mazeret izni" },
  { deger: "ucretsiz", etiket: "Ücretsiz izin" },
  { deger: "diger", etiket: "Diğer izin" },
];
const IZIN_EN_COK_GUN = 366;
const TALEP_DURUMLARI = {
  bekliyor: { etiket: "Onay bekliyor", rozet: "yaklasiyor" },
  onaylandi: { etiket: "Onaylandı", rozet: "rahat" },
  reddedildi: { etiket: "Reddedildi", rozet: "gecikti" },
  geri_cekildi: { etiket: "Geri çekildi", rozet: "" },
};

const izinMi = (talep) => talep.tur === "izin";
const talepAdi = (talep) => (izinMi(talep) ? (IZIN_TURLERI.find((i) => i.deger === talep.izin_turu) || { etiket: "Diğer izin" }).etiket : talep.baslik);
// Onaylandıktan sonra bozulan izin "geri çekildi" değil "iptal edildi"dir (bozanın adı yazılıdır)
function talepDurumu(talep) {
  if (izinMi(talep) && talep.durum === "geri_cekildi" && talep.karar_veren_ad) return { etiket: "İptal edildi", rozet: "" };
  return TALEP_DURUMLARI[talep.durum] || { etiket: talep.durum, rozet: "" };
}

// Kaç gün? haftaIci: cumartesi-pazar hariç (resmî tatiller bilinmez). Tarihler ikisi de dahil.
function izinSuresi(baslangic, bitis) {
  const gun = kalanGun(bitis, baslangic) + 1;
  let haftaIci = 0;
  for (let i = 0; i < gun; i++) {
    const [y, a, g] = gunEkle(baslangic, i).split("-").map(Number);
    if (![0, 6].includes(new Date(Date.UTC(y, a - 1, g)).getUTCDay())) haftaIci += 1;
  }
  return { gun, haftaIci };
}
function izinHatasi(baslangic, bitis) {
  if (bitis < baslangic) return "Son gün, ilk günden önce olamaz.";
  return kalanGun(bitis, baslangic) + 1 > IZIN_EN_COK_GUN ? "İzin en çok bir yıl olabilir." : "";
}
// Aynı günlerde onaylı izni olan başkaları (karar verirken görülsün)
function izinCakisanlar(izinGunleri, talep) {
  return [...new Set(izinGunleri.filter((i) => i.id !== talep.id && i.uye_ad !== talep.talep_eden_ad &&
    i.baslangic <= talep.izin_bitis && i.bitis >= talep.izin_baslangic).map((i) => i.uye_ad).filter(Boolean))];
}
// Yerel kullanımda onay: takvime düşen satır (veritabanındaki talep_karari ile aynı alanlar)
const taleptenIzinGunleri = (talep) => ({ id: talep.id, uye_ad: talep.talep_eden_ad || "", baslangic: talep.izin_baslangic, bitis: talep.izin_bitis });

// Bekleyenler üstte: ne zamana gerektiği yakın olan önce (tarihi yoksa en sonda). Sonra sonuçlananlar, yeniden eskiye.
function talepleriSirala(talepler) {
  const bekler = (t) => (t.durum === "bekliyor" ? 0 : 1);
  const zaman = (t) => String(t.karar_zamani || t.olusturma || "");
  return [...talepler].sort((a, b) => bekler(a) - bekler(b) || (bekler(a) === 0
    ? String(a.izin_baslangic || a.gerekli_tarih || "9999").localeCompare(String(b.izin_baslangic || b.gerekli_tarih || "9999")) || String(a.olusturma || "").localeCompare(String(b.olusturma || ""))
    : zaman(b).localeCompare(zaman(a))));
}

function talepOzeti(talepler) {
  const topla = (durumu) => talepler.filter((t) => t.durum === durumu).reduce((s, t) => ({ sayi: s.sayi + 1, tutar: s.tutar + (Number(t.tutar) || 0) }), { sayi: 0, tutar: 0 });
  return { bekleyen: topla("bekliyor"), onaylanan: topla("onaylandi") };
}

/* Bu hesap bu taleple ne yapabilir? Yalnızca düğmeleri belirler; asıl denetim veritabanında.
   benimId: giriş yapan hesap. Yerel kullanımda null: tek kişi her talebe karar verir; adı yazılı
   (demodaki) talepler başkasınındır, düzenlenmez. */
function talepIzinleri(talep, benimId, onaylayabilir, bugunTarihi = "") {
  const acik = talep.durum === "bekliyor";
  const benim = benimId === null ? !talep.talep_eden_ad : talep.talep_eden_id === benimId;
  // Onaylı izin: karar yetkisi olan her zaman, izni alan yalnızca başlamadan iptal eder
  const iptal = izinMi(talep) && talep.durum === "onaylandi" &&
    (benimId === null || (benim ? talep.izin_baslangic > bugunTarihi : onaylayabilir));
  return { benim, duzenle: acik && benim, karar: acik && onaylayabilir && (benimId === null || !benim), iptal };
}

// Yerel kullanımda onay: bütçeye yazılacak gider (veritabanındaki talep_karari ile aynı alanlar)
function taleptenGider(talep, bugunTarihi) {
  return {
    tur: "gider", baslik: talep.baslik, tutar: Number(talep.tutar) || 0, kategori: talep.kategori || "Diğer", tarih: bugunTarihi,
    odeyen: talep.talep_eden_ad || "", aciklama: "", paydas_id: "", malzeme_id: "", proje_id: talep.proje_id || "",
  };
}

if (typeof module !== "undefined") {
  module.exports = { IZIN_TURLERI, talepAdi, talepDurumu, izinSuresi, izinHatasi, izinCakisanlar, taleptenIzinGunleri, TALEP_TURLERI, TALEP_DURUMLARI, talepleriSirala, talepOzeti, talepIzinleri, taleptenGider };
}
