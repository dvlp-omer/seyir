/* ==========================================================================
   EKRAN: Raporlar (aylık rapor + grafikler + Yazdır / PDF)
   Yeni veri tutmaz; var olan kayıtlardan hesaplar (js/rapor.js) ve çizer (js/grafik.js).
   Yalnızca kurumun açık tuttuğu VE bu hesabın görebildiği sekmelerin bölümleri gelir;
   gizli sekmenin verisi zaten veritabanından dönmez (schema.sql > 8. bölüm).
   Yazdırırken menü ve düğmeler gizlenir (stil.css > @media print); "PDF olarak kaydet".
   ========================================================================== */

let raporAyi = null; // "YYYY-AA"; ilk açılışta bu ay

const raporS = (anahtar) => soz(kurumAyarlari(durum.takim), anahtar);
const yuzdeYaz = (d) => (d === null || d === undefined ? "—" : "%" + d);
const tlYaz = (d) => (d > 0 ? tutarYaz(d) : "₺0");

function raporBolumu(baslik, icerik, ek = "") {
  return '<section class="kart genis rapor-bolum"><h3>' + htmlKacis(baslik) + "</h3>" + ek + icerik + "</section>";
}

// Bölüm görünsün mü: kurum açmış, hesap görebiliyor, ekran yüklü
function rapordaMi(ekran) {
  return Boolean(EKRANLAR[ekran]) && sekmeAcikMi(kurumAyarlari(durum.takim), ekran) && sekmeGorunurMu(durum.yetki, ekran);
}

async function raporVerisi() {
  const oku = (koleksiyon, ekran) => (ekran && !rapordaMi(ekran) ? Promise.resolve([]) : takimKayitlari(koleksiyon).catch(() => []));
  const [uyeler, gorevler, sonTarihler, toplantilar, etkinlikler, butce, paydaslar, malzemeler, projeler] = await Promise.all([
    oku("uyeler"), oku("gorevler", "gorevler"), oku("son_tarihler", "tarihler"), oku("toplantilar", "toplantilar"),
    oku("etkinlikler", "etkinlikler"), oku("butce_kalemleri", "butce"), oku("paydaslar", "paydaslar"),
    oku("malzemeler", "malzemeler"), oku("projeler", "projeler"),
  ]);
  return { uyeler, gorevler, sonTarihler, toplantilar, etkinlikler, butce, paydaslar, malzemeler, projeler };
}

function gorevBolumu(v, ay, gun) {
  const g = gorevRaporu(v.gorevler, v.uyeler, ay, gun);
  const kisiler = g.kisiler.slice(0, 12);
  return raporBolumu("Görevler",
    sayiKutulari([
      { deger: g.sayilar.yapilacak, etiket: "Yapılacak" }, { deger: g.sayilar.yapiliyor, etiket: "Yapılıyor" },
      { deger: g.sayilar.bitti, etiket: "Bitti" }, { deger: g.geciken, etiket: "Geciken", durum: g.geciken ? "uyari" : "" },
    ]) +
    '<p class="rapor-not">' + ayMetni(ay) + " içinde <b>" + g.buAyEklenen + "</b> görev eklendi; teslimi bu ay olan <b>" + g.buAyTeslimi +
    "</b> görevden <b>" + g.buAyTeslimiBiten + "</b> tanesi bitti." + (g.sorumsuzAcik ? " Sorumlusu olmayan açık görev: <b>" + g.sorumsuzAcik + "</b>." : "") + "</p>" +
    (kisiler.length
      ? "<h4>" + htmlKacis(raporS("uye")) + " başına biten görev</h4>" +
        yatayCubuklar(kisiler.map((k) => ({ etiket: k.ad, deger: k.biten, metin: k.biten + " bitti · " + k.acik + " açık" })), { baslik: "Kişi başına biten görev" }) +
        tabloGorunumu([raporS("uye"), "Biten", "Açık"], kisiler.map((k) => [k.ad, k.biten, k.acik]))
      : '<p class="soluk">Sorumlusu atanmış görev yok.</p>'));
}

function sonTarihBolumu(v, ay, gun) {
  const s = sonTarihRaporu(v.sonTarihler, ay, gun);
  return raporBolumu("Son tarihler",
    sayiKutulari([
      { deger: s.buAy, etiket: "Bu ay" }, { deger: s.tamamlanan, etiket: "Tamamlanan" },
      { deger: s.kacirilan, etiket: "Kaçırılan", durum: s.kacirilan ? "uyari" : "" },
    ]) +
    (s.yaklasan.length
      ? "<h4>Önümüzdeki 30 gün</h4><ul class=\"rapor-liste\">" + s.yaklasan.map((x) =>
          "<li><span>" + htmlKacis(x.baslik || "") + '</span><span class="soluk">' + htmlKacis(tarihYaz(x.tarih, false)) + "</span></li>").join("") + "</ul>"
      : '<p class="soluk">Önümüzdeki 30 günde son tarih yok.</p>'));
}

function bulusmaBolumu(v, ay, gun) {
  const b = bulusmaRaporu(rapordaMi("toplantilar") ? v.toplantilar : [], rapordaMi("etkinlikler") ? v.etkinlikler : [], v.uyeler, ay, gun);
  return raporBolumu("Toplantı, etkinlik ve katılım",
    sayiKutulari([
      { deger: b.toplanti, etiket: "Toplantı" }, { deger: b.etkinlik, etiket: "Etkinlik" },
      { deger: yuzdeYaz(b.ortalamaKatilim), etiket: "Ortalama katılım" },
    ]) +
    (b.oranlar.length
      ? "<h4>Katılım (" + b.yoklamali + " yoklamalı buluşma)</h4>" +
        yatayCubuklar(b.oranlar.map((o) => ({ etiket: o.ad, deger: o.yuzde, metin: "%" + o.yuzde + " (" + o.katildi + "/" + o.toplam + ")" })), { enBuyuk: 100, baslik: "Katılım oranı" }) +
        tabloGorunumu([raporS("uye"), "Katıldı", "Toplam", "Oran"], b.oranlar.map((o) => [o.ad, o.katildi, o.toplam, "%" + o.yuzde]))
      : '<p class="soluk">Bu ay yoklaması alınmış geçmiş buluşma yok. Toplantı ve etkinlik formlarındaki “katılanlar” listesi yoklamadır.</p>'));
}

function butceBolumu(v, ay, grafikEn) {
  const ayin = butceOzeti(ayinKalemleri(v.butce, ay));
  const genel = butceOzeti(v.butce);
  const aylar = aylikButce(v.butce, ay, 6);
  const kategoriler = kategoriDagilimi(ayinKalemleri(v.butce, ay));
  const kisaAy = (a) => AYLAR[Number(a.slice(5, 7)) - 1].slice(0, 3);
  return raporBolumu("Bütçe",
    sayiKutulari([
      { deger: tlYaz(ayin.gelir), etiket: "Bu ay gelir" }, { deger: tlYaz(ayin.gider), etiket: "Bu ay gider" },
      { deger: (genel.kalan < 0 ? "−" : "") + tlYaz(Math.abs(genel.kalan)), etiket: "Toplam kalan", durum: genel.kalan < 0 ? "uyari" : "" },
    ]) +
    "<h4>Son 6 ay: gelir ve gider</h4>" +
    (aylar.some((a) => a.gelir || a.gider)
      ? sutunGrafigi({
          etiketler: aylar.map((a) => kisaAy(a.ay)), baslik: "Son 6 ay gelir ve gider", bicim: tlYaz, en: grafikEn,
          seriler: [{ ad: "Gelir", sinif: "seri-1", degerler: aylar.map((a) => a.gelir) }, { ad: "Gider", sinif: "seri-2", degerler: aylar.map((a) => a.gider) }],
        }) +
        tabloGorunumu(["Ay", "Gelir", "Gider"], aylar.map((a) => [ayMetni(a.ay), tlYaz(a.gelir), tlYaz(a.gider)]))
      : '<p class="soluk">' + ayMetni(aylar[0].ay) + " – " + ayMetni(ay) + " arasında bütçe kaydı yok.</p>") +
    (kategoriler.length
      ? "<h4>" + ayMetni(ay) + " giderleri: kategoriler</h4>" +
        yatayCubuklar(kategoriler.map((k) => ({ etiket: k.kategori, deger: k.tutar, metin: tlYaz(k.tutar) + " · %" + k.yuzde })), { baslik: "Kategoriye göre gider" })
      : '<p class="soluk">' + ayMetni(ay) + " içinde gider yok.</p>"));
}

function paydasBolumu(v) {
  const huni = paydasHunisi(v.paydaslar);
  const ozet = paydasOzeti(v.paydaslar);
  return raporBolumu(ekranMetni("paydaslar", "kisaAd"),
    sayiKutulari([
      { deger: ozet.toplam, etiket: "Toplam" }, { deger: tlYaz(ozet.anlasilan), etiket: "Anlaşılan" }, { deger: tlYaz(ozet.surecte), etiket: "Süreçte" },
    ]) +
    (ozet.toplam
      ? "<h4>Aşamalar</h4>" + yatayCubuklar(huni.map((h) => ({ etiket: h.etiket, deger: h.sayi, metin: h.sayi + (h.tutar ? " · " + tlYaz(h.tutar) : "") })), { baslik: "Aşamaya göre" })
      : '<p class="soluk">Kayıt yok.</p>'));
}

function malzemeBolumu(v, gun) {
  const m = malzemeRaporu(v.malzemeler, gun);
  return raporBolumu(ekranMetni("malzemeler", "kisaAd"),
    sayiKutulari([
      { deger: m.toplam, etiket: "Kalem" }, { deger: tlYaz(m.deger), etiket: "Toplam değer" },
      { deger: tlYaz(m.bekleyenTutar), etiket: "Yolda / siparişte" }, { deger: m.geciken, etiket: "Geciken teslim", durum: m.geciken ? "uyari" : "" },
    ]) +
    (m.toplam ? "<h4>Duruma göre</h4>" + yatayCubuklar(m.sayilar.filter((x) => x.sayi).map((x) => ({ etiket: x.etiket, deger: x.sayi, metin: String(x.sayi) })), { baslik: "Duruma göre" }) : ""));
}

function projeBolumu(v, gun) {
  const p = projeRaporu(v.projeler, rapordaMi("gorevler") ? v.gorevler : [], gun);
  return raporBolumu("Projeler",
    sayiKutulari([
      { deger: p.acik, etiket: "Açık" }, { deger: p.geciken, etiket: "Geciken", durum: p.geciken ? "uyari" : "" }, { deger: p.tamamlanan, etiket: "Tamamlanan" },
    ]) +
    (p.acikProjeler.length
      ? "<h4>Açık projelerin ilerlemesi</h4>" +
        yatayCubuklar(p.acikProjeler.map((x) => ({
          etiket: x.ad, deger: x.yuzde,
          metin: "%" + x.yuzde + " (" + x.biten + "/" + x.toplam + ")" + (x.bitis ? " · " + tarihYaz(x.bitis, false) : "") + (x.gecikti ? " · gecikti" : ""),
        })), { enBuyuk: 100, baslik: "Proje ilerlemesi" })
      : '<p class="soluk">Açık proje yok.</p>'));
}

async function raporlarEkraniCiz(kok) {
  if (!durum.takim) return karsilamaCiz(kok);
  const gun = bugun();
  const aylar = sonAylar(gun, 12);
  if (!raporAyi || !aylar.includes(raporAyi)) raporAyi = aylar[0];
  const ay = raporAyi;
  const v = await raporVerisi();
  // Grafik kabın genişliğinde çizilir (kart iç boşluğu düşülür): telefonda yazılar küçülmesin
  const grafikEn = Math.max(300, (kok.clientWidth || 760) - 48);

  const bolumler = [
    rapordaMi("gorevler") ? gorevBolumu(v, ay, gun) : "",
    rapordaMi("projeler") ? projeBolumu(v, gun) : "",
    rapordaMi("tarihler") ? sonTarihBolumu(v, ay, gun) : "",
    rapordaMi("toplantilar") || rapordaMi("etkinlikler") ? bulusmaBolumu(v, ay, gun) : "",
    rapordaMi("butce") ? butceBolumu(v, ay, grafikEn) : "",
    rapordaMi("paydaslar") ? paydasBolumu(v) : "",
    rapordaMi("malzemeler") ? malzemeBolumu(v, gun) : "",
  ].filter(Boolean);

  kok.innerHTML =
    '<div class="arac-cubugu yazdirma">' +
    '<label class="gizli" for="rapor-ay">Ay</label>' +
    '<select id="rapor-ay">' + secenekHtml(aylar.map((a) => ({ deger: a, etiket: ayMetni(a) })), ay) + "</select>" +
    '<span class="bosluk"></span><button class="dugme ana" data-eylem="yazdir">Yazdır / PDF</button></div>' +
    '<div class="rapor">' +
    '<header class="rapor-baslik"><h2>' + htmlKacis(durum.takim.ad) + " · " + ayMetni(ay) + " raporu</h2>" +
    '<p class="soluk">Hazırlanma: ' + htmlKacis(tarihYaz(gun, false)) + ". Durum sayıları bugünün fotoğrafıdır; “bu ay” yazan sayılar " + ayMetni(ay) + " içindir.</p></header>" +
    (bolumler.length ? bolumler.join("") : '<div class="bos"><h3>Raporlanacak sekme yok</h3>Görebildiğin sekmelerde rapora girecek kayıt bulunmuyor.</div>') +
    "</div>";

  sec("#rapor-ay").onchange = (olay) => { raporAyi = olay.target.value; yenile(); };
  eylemleriBagla(kok, {
    yazdir: () => belgeYazdir("Rapor - " + durum.takim.ad + " - " + ayMetni(ay)),
  });
}

ekranKaydet("raporlar", {
  baslik: "Raporlar",
  kisaAd: "Raporlar",
  simge: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  ciz: raporlarEkraniCiz,
  sifirla: () => { raporAyi = null; },
});
