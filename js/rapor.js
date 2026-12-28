/* ==========================================================================
   RAPORLAR (saf mantık, testli: testler/rapor.test.js)
   Aylık rapor ekranının (js/ekranlar/raporlar.js) bütün hesapları burada.
   Yeni veri tutulmaz; var olan kayıtlardan hesaplanır. Diğer modüllerin
   fonksiyonlarını kullanır (mantik.js, butce.js, paydas.js, malzeme.js, proje.js):
   tarayıcıda hepsi aynı sayfada yüklüdür, testte global olarak verilir.
   Ay her yerde "YYYY-AA" metnidir.
   ========================================================================== */

// "2026-11-30" -> "2026-11"
function ayOf(tarih) {
  return String(tarih || "").slice(0, 7);
}

// "2026-11" + 2 -> "2027-01"; eksi sayı geriye
function ayEkle(ay, fark) {
  const [y, a] = ay.split("-").map(Number);
  const toplam = y * 12 + (a - 1) + fark;
  return Math.floor(toplam / 12) + "-" + String((toplam % 12) + 1).padStart(2, "0");
}

// "2026-11" -> "Kasım 2026"
function ayMetni(ay) {
  const [y, a] = ay.split("-").map(Number);
  return AYLAR[a - 1] + " " + y;
}

// Seçim kutusu için son "adet" ay (yeniden eskiye)
function sonAylar(bugunTarihi, adet = 12) {
  const bu = ayOf(bugunTarihi);
  return Array.from({ length: adet }, (_, i) => ayEkle(bu, -i));
}

// Ayın son günü: "2026-02" -> "2026-02-28"
function ayinSonGunu(ay) {
  const [y, a] = ay.split("-").map(Number);
  return new Date(Date.UTC(y, a, 0)).toISOString().slice(0, 10);
}

// Bütçe kaleminin ayı: tarihi yoksa oluşturulduğu ay
function kalemAyi(kalem) {
  return ayOf(kalem.tarih || kalem.olusturma);
}

// Son "adet" ayın gelir / gideri, eskiden yeniye (grafik için)
function aylikButce(kalemler, sonAy, adet = 6) {
  return Array.from({ length: adet }, (_, i) => {
    const ay = ayEkle(sonAy, i - adet + 1);
    const { gelir, gider } = butceOzeti(kalemler.filter((k) => kalemAyi(k) === ay));
    return { ay, gelir, gider };
  });
}

function ayinKalemleri(kalemler, ay) {
  return kalemler.filter((k) => kalemAyi(k) === ay);
}

/* Görevler. Görevlerin "bittiği gün" tutulmadığı için ay hesabı şöyledir:
   bu ay eklenen (olusturma), bu ay teslimi olan (bitis_tarihi) ve bunlardan bitenler.
   Durum sayıları ve kişi başına dağılım ise raporun alındığı anın fotoğrafıdır. */
function gorevRaporu(gorevler, uyeler, ay, bugunTarihi) {
  const sayilar = { yapilacak: 0, yapiliyor: 0, bitti: 0 };
  for (const g of gorevler) sayilar[sayilar[g.durum] === undefined ? "yapilacak" : g.durum] += 1;
  const acikMi = (g) => g.durum !== "bitti";
  const teslimi = gorevler.filter((g) => ayOf(g.bitis_tarihi) === ay);
  const kisiler = uyeler.map((u) => {
    const onun = gorevler.filter((g) => g.sorumlu_id === u.id);
    return { id: u.id, ad: u.ad, acik: onun.filter(acikMi).length, biten: onun.filter((g) => !acikMi(g)).length };
  }).filter((k) => k.acik + k.biten > 0)
    .sort((a, b) => b.biten - a.biten || b.acik - a.acik || a.ad.localeCompare(b.ad, "tr"));
  return {
    sayilar,
    toplam: gorevler.length,
    geciken: gorevler.filter((g) => acikMi(g) && g.bitis_tarihi && g.bitis_tarihi < bugunTarihi).length,
    buAyEklenen: gorevler.filter((g) => ayOf(g.olusturma) === ay).length,
    buAyTeslimi: teslimi.length,
    buAyTeslimiBiten: teslimi.filter((g) => !acikMi(g)).length,
    sorumsuzAcik: gorevler.filter((g) => acikMi(g) && !uyeler.some((u) => u.id === g.sorumlu_id)).length,
    kisiler,
  };
}

// Ayın toplantı ve etkinlikleri; yoklaması alınmış geçmiş buluşmalardan katılım
function bulusmaRaporu(toplantilar, etkinlikler, uyeler, ay, bugunTarihi) {
  const aydaki = (liste) => liste.filter((b) => ayOf(b.tarih) === ay);
  const bulusmalar = [...aydaki(toplantilar), ...aydaki(etkinlikler)];
  const oranlar = katilimOranlari(uyeler, bulusmalar, bugunTarihi).filter((o) => o.yuzde !== null)
    .sort((a, b) => b.yuzde - a.yuzde || a.ad.localeCompare(b.ad, "tr"));
  const yuzdeler = oranlar.map((o) => o.yuzde);
  return {
    toplanti: aydaki(toplantilar).length,
    etkinlik: aydaki(etkinlikler).length,
    yoklamali: oranlar.length ? oranlar[0].toplam : 0,
    ortalamaKatilim: yuzdeler.length ? Math.round(yuzdeler.reduce((a, b) => a + b, 0) / yuzdeler.length) : null,
    oranlar,
  };
}

// Son tarihler: bu ay olanlar, tamamlananlar, kaçırılanlar; önümüzdeki 30 gün
function sonTarihRaporu(sonTarihler, ay, bugunTarihi) {
  const aydaki = sonTarihler.filter((s) => ayOf(s.tarih) === ay);
  const otuzGunSonra = gunEkle(bugunTarihi, 30);
  return {
    buAy: aydaki.length,
    tamamlanan: aydaki.filter((s) => s.tamamlandi).length,
    kacirilan: aydaki.filter((s) => !s.tamamlandi && s.tarih < bugunTarihi).length,
    yaklasan: sonTarihler.filter((s) => !s.tamamlandi && s.tarih >= bugunTarihi && s.tarih <= otuzGunSonra)
      .sort((a, b) => a.tarih.localeCompare(b.tarih)).slice(0, 5),
  };
}

// Sponsor / müşteri hunisi: aşama sırasıyla sayı ve tutar
function paydasHunisi(paydaslar) {
  return ASAMALAR.map((a) => {
    const asamadakiler = paydaslar.filter((p) => (ASAMALAR.some((x) => x.deger === p.asama) ? p.asama : "aday") === a.deger);
    return { asama: a.deger, etiket: a.etiket, sayi: asamadakiler.length, tutar: asamadakiler.reduce((t, p) => t + (Number(p.tutar) || 0), 0) };
  });
}

// Malzeme: duruma göre sayılar, toplam değer, bekleyen ve geciken
function malzemeRaporu(malzemeler, bugunTarihi) {
  const ozet = malzemeOzeti(malzemeler, bugunTarihi);
  return {
    toplam: malzemeler.length,
    deger: malzemeler.reduce((t, p) => t + toplamTutar(p), 0),
    sayilar: MALZEME_DURUMLARI.map((d) => ({ durum: d.deger, etiket: d.etiket, sayi: ozet.sayilar[d.deger] })),
    bekleyenTutar: ozet.bekleyenTutar,
    geciken: ozet.geciken.length,
  };
}

// Açık projeler ve ilerlemeleri (teslim tarihine göre)
function projeRaporu(projeler, gorevler, bugunTarihi) {
  return {
    ...projeOzeti(projeler, bugunTarihi),
    acikProjeler: projeleriSirala(projeler.filter((p) => ACIK_PROJE.includes(p.durum)))
      .map((p) => ({ id: p.id, ad: p.ad, bitis: p.bitis, gecikti: projeGecikti(p, bugunTarihi), ...projeIlerleme(p, gorevler) })),
  };
}

/* Müşteriye giden proje raporu. İçeride kalması gerekenler BİLEREK yoktur: sorumlu adları, görev açıklamaları,
   gecikme notları, bütçe. gizlenen: kullanıcının rapordan çıkardığı görevler; yüzde de onlarsız hesaplanır
   (listede görünmeyen iş sayılarda da olmasın). */
function musteriRaporu(proje, gorevler, gizlenen = []) {
  const bagli = gorevler.filter((g) => g.proje_id === proje.id && !gizlenen.includes(g.id));
  const sirali = (durumu) => bagli.filter((g) => (["yapiliyor", "bitti"].includes(g.durum) ? g.durum : "yapilacak") === durumu)
    .sort((a, b) => String(a.bitis_tarihi || "9999").localeCompare(String(b.bitis_tarihi || "9999")))
    .map((g) => ({ id: g.id, baslik: g.baslik }));
  return { ...projeIlerleme(proje, bagli), bitenler: sirali("bitti"), surenler: sirali("yapiliyor"), siradakiler: sirali("yapilacak") };
}

/* ---------- Grafik yardımcıları ---------- */

// Eksen için "güzel" üst sınır ve aralıklar: 0'dan başlar, 1-2-2,5-5 x 10^n adımlarla
function guzelOlcek(enBuyuk, araSayisi = 4) {
  if (!(enBuyuk > 0)) return { ust: araSayisi, adim: 1, cizgiler: Array.from({ length: araSayisi + 1 }, (_, i) => i) };
  const kaba = enBuyuk / araSayisi;
  const us = Math.pow(10, Math.floor(Math.log10(kaba)));
  const adim = [1, 2, 2.5, 5, 10].map((c) => c * us).find((a) => a >= kaba);
  const ust = Math.ceil(enBuyuk / adim) * adim;
  const cizgiler = [];
  for (let d = 0; d <= ust + adim / 2; d += adim) cizgiler.push(Math.round(d * 1000) / 1000);
  return { ust, adim, cizgiler };
}

// Eksen yazısı: 10.000 altında tam ("2.500"), üstünde kısa ("25 bin", "1,2 mn"). Bir eksende tek biçim.
function eksenSayisi(sayi, kisaMi) {
  const yerel = (globalThis.SEYIR_YEREL || "tr-TR");
  const ingilizce = yerel.startsWith("en");
  if (!kisaMi) return Number(sayi).toLocaleString(yerel);
  if (sayi >= 1e6) return (sayi / 1e6).toLocaleString(yerel, { maximumFractionDigits: 1 }) + (ingilizce ? "M" : " mn");
  if (sayi >= 1e3) return (sayi / 1e3).toLocaleString(yerel, { maximumFractionDigits: 1 }) + (ingilizce ? "k" : " bin");
  return String(sayi);
}

if (typeof module !== "undefined") {
  module.exports = {
    ayOf, ayEkle, ayMetni, sonAylar, ayinSonGunu, kalemAyi, aylikButce, ayinKalemleri,
    gorevRaporu, bulusmaRaporu, sonTarihRaporu, paydasHunisi, malzemeRaporu, projeRaporu, musteriRaporu, guzelOlcek, eksenSayisi,
  };
}
