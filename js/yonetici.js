/* ==========================================================================
   YÖNETİCİ ÖZETİ — saf mantık, testli: testler/yonetici.test.js
   Şirket paketinde Özet ekranının üstünde görünür (js/ekranlar/ozet.js).
   Yeni veri tutmaz; projeler, görevler, müşteriler ve bütçeden hesaplar.
   Kullandığı fonksiyonlar: mantik.js (gunEkle, kalanGun), proje.js, paydas.js, butce.js.
   ========================================================================== */

// İşin, geçen sürenin bu kadar puan gerisinde kalması "riskli" sayılır
const RISK_FARKI = 25;
const PROJE_SAGLIGI = {
  gecikti: { etiket: "Gecikti", rozet: "gecikti" },
  riskli: { etiket: "Riskli", rozet: "yaklasiyor" },
  belirsiz: { etiket: "Belirsiz", rozet: "" },
  beklemede: { etiket: "Beklemede", rozet: "" },
  yolunda: { etiket: "Yolunda", rozet: "rahat" },
};
const SAGLIK_SIRASI = Object.keys(PROJE_SAGLIGI); // en acil olan üstte

// Projenin süresinin yüzde kaçı geçti? Başlangıç ya da bitiş yoksa null
function gecenSureYuzdesi(proje, bugunTarihi) {
  if (!proje.baslangic || !proje.bitis || proje.bitis <= proje.baslangic) return null;
  const toplam = kalanGun(proje.bitis, proje.baslangic);
  const gecen = toplam - kalanGun(proje.bitis, bugunTarihi);
  return Math.max(0, Math.min(100, Math.round((gecen / toplam) * 100)));
}

/* Projenin sağlığı ve NEDENİ. Kural açık olsun diye neden hep yazılır:
     gecikti   : teslim tarihi geçti
     beklemede : proje bilerek durduruldu (tarihi geçmediyse)
     riskli    : gecikmiş görevi var YA DA iş, geçen sürenin RISK_FARKI puan gerisinde
     belirsiz  : bağlı görev yok, ilerleme ölçülemiyor */
function projeSagligi(proje, gorevler, bugunTarihi) {
  const ilerleme = projeIlerleme(proje, gorevler);
  const sonuc = (seviye, neden = "") => ({ seviye, neden, yuzde: ilerleme.yuzde, biten: ilerleme.biten, toplam: ilerleme.toplam });
  if (projeGecikti(proje, bugunTarihi)) return sonuc("gecikti", "Teslim tarihi " + -kalanGun(proje.bitis, bugunTarihi) + " gün geçti");
  if (proje.durum === "beklemede") return sonuc("beklemede");
  if (!ilerleme.toplam) return sonuc("belirsiz", "Bağlı görev yok");
  const geciken = gorevler.filter((g) => g.proje_id === proje.id && g.durum !== "bitti" && g.bitis_tarihi && g.bitis_tarihi < bugunTarihi).length;
  if (geciken) return sonuc("riskli", geciken + " görevi gecikmiş");
  const sure = gecenSureYuzdesi(proje, bugunTarihi);
  if (sure !== null && sure - ilerleme.yuzde >= RISK_FARKI) return sonuc("riskli", "Süre %" + sure + ", iş %" + ilerleme.yuzde);
  return sonuc("yolunda");
}

// Açık projeler: en acil olan üstte, eşitse teslimi yakın olan
function projeSaglikListesi(projeler, gorevler, bugunTarihi) {
  return projeler.filter((p) => ACIK_PROJE.includes(p.durum))
    .map((p) => ({ proje: p, ...projeSagligi(p, gorevler, bugunTarihi) }))
    .sort((a, b) => SAGLIK_SIRASI.indexOf(a.seviye) - SAGLIK_SIRASI.indexOf(b.seviye) ||
      String(a.proje.bitis || "9999").localeCompare(String(b.proje.bitis || "9999")) || String(a.proje.ad).localeCompare(String(b.proje.ad), "tr"));
}

// Son 30 gün ve ondan önceki 30 gün. Takvim ayı yerine 30 gün: ayın ilk günlerinde de anlamlı.
function son30Gun(kalemler, bugunTarihi) {
  const tarihi = (k) => String(k.tarih || k.olusturma || "").slice(0, 10);
  const arada = (bas, son) => butceOzeti(kalemler.filter((k) => tarihi(k) > bas && tarihi(k) <= son));
  const sinir = gunEkle(bugunTarihi, -30);
  return { simdi: arada(sinir, bugunTarihi), onceki: arada(gunEkle(bugunTarihi, -60), sinir) };
}

if (typeof module !== "undefined") {
  module.exports = { RISK_FARKI, PROJE_SAGLIGI, gecenSureYuzdesi, projeSagligi, projeSaglikListesi, son30Gun };
}
