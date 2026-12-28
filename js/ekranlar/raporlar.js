/* ==========================================================================
   EKRAN: Raporlar (aylık rapor + grafikler + Yazdır / PDF)
   Yeni veri tutmaz; var olan kayıtlardan hesaplar (js/rapor.js) ve çizer (js/grafik.js).
   Yalnızca kurumun açık tuttuğu VE bu hesabın görebildiği sekmelerin bölümleri gelir;
   gizli sekmenin verisi zaten veritabanından dönmez (schema.sql > 8. bölüm).
   İki rapor var: ekip raporu (içeride, bütün sayılar) ve müşteri raporu (tek proje, dışarı
   gönderilir: sorumlu adı, gecikme ve para içermez; js/rapor.js > musteriRaporu).
   Yazdırırken menü ve düğmeler gizlenir (stil.css > @media print); "PDF olarak kaydet".
   ========================================================================== */

let raporAyi = null; // "YYYY-AA"; ilk açılışta bu ay

let raporTuru = "ekip"; // "ekip" | "musteri"
// Müşteri raporunun seçimleri kaydedilmez; proje değişince not ve çıkarılan görevler sıfırlanır
const musteriSecimi = { projeId: "", not: "", gizlenen: [] };

const raporS = (anahtar) => soz(kurumAyarlari(durum.takim), anahtar);
const yuzdeYaz = (d) => (d === null || d === undefined ? "—" : "%" + d);
const tlYaz = (d) => (d > 0 ? tutarYaz(d) : "₺0");

function raporBolumu(baslik, icerik, ek = "") {
  return '<section class="kart genis rapor-bolum"><h3>' + htmlKacis(baslik) + "</h3>" + ek + icerik + "</section>";
}

// Raporun başı: kurumun logosu ve adı (Ayarlar > kurum kimliği), altında ana renkte çizgi
function raporKapagi(icerik) {
  const logo = kurumAyarlari(durum.takim).logo; // logoTemizle'den geçmiş data: adresi
  return '<header class="rapor-baslik"><p class="rapor-kurum">' + (logo ? '<img src="' + logo + '" alt="">' : "") +
    "<b>" + htmlKacis(durum.takim.ad) + "</b></p>" + icerik + "</header>";
}

// Bölüm görünsün mü: kurum açmış, hesap görebiliyor, ekran yüklü
function rapordaMi(ekran) {
  return Boolean(EKRANLAR[ekran]) && sekmeAcikMi(kurumAyarlari(durum.takim), ekran) && sekmeGorunurMu(durum.yetki, ekran);
}

async function raporVerisi() {
  const oku = (koleksiyon, ekran) => (ekran && !rapordaMi(ekran) ? Promise.resolve([]) : takimKayitlari(koleksiyon).catch(() => []));
  const [uyeler, gorevler, sonTarihler, toplantilar, etkinlikler, butce, paydaslar, malzemeler, projeler, planlar] = await Promise.all([
    oku("uyeler"), oku("gorevler", "gorevler"), oku("son_tarihler", "tarihler"), oku("toplantilar", "toplantilar"),
    oku("etkinlikler", "etkinlikler"), oku("butce_kalemleri", "butce"), oku("paydaslar", "paydaslar"),
    oku("malzemeler", "malzemeler"), oku("projeler", "projeler"), oku("proje_butceleri", "butce"),
  ]);
  return { uyeler, gorevler, sonTarihler, toplantilar, etkinlikler, butce, paydaslar, malzemeler, projeler, planlar };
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
  const projeler = projeButceleri(v.projeler, v.planlar, v.butce).slice(0, 12);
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
      : '<p class="soluk">' + ayMetni(ay) + " içinde gider yok.</p>") +
    (projeler.length
      ? "<h4>Projelere göre: plan ve harcanan</h4>" + '<ul class="rapor-liste">' + projeler.map((b) =>
          "<li><span>" + htmlKacis(b.proje.ad) + "</span><span><b>" + tlYaz(b.harcanan) + '</b> <span class="' + (b.asildi ? "gecikti-yazi" : "soluk") + '">' +
          (b.plan ? "Plan " + tlYaz(b.plan) + ", " + tlYaz(Math.abs(b.fark)) + (b.asildi ? " aşıldı" : " kaldı") : "Plan yok") + "</span></span></li>").join("") + "</ul>"
      : ""));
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

function raporTuruSecimi() {
  if (!rapordaMi("projeler") || !rapordaMi("gorevler")) return "";
  const ad = kurumAyarlari(durum.takim).tur === "sirket" ? "Müşteri raporu" : "Proje raporu";
  return '<div class="gorunum-secimi" role="group" aria-label="Rapor türü">' + [["ekip", "Ekip raporu"], ["musteri", ad]].map(([d, e]) =>
    '<button type="button" class="dugme' + (raporTuru === d ? " secili" : "") + '" data-eylem="tur" data-id="' + d + '" aria-pressed="' + (raporTuru === d) + '">' + e + "</button>").join("") + "</div>";
}

async function musteriRaporuCiz(kok) {
  const [projeler, gorevler, paydaslar] = await Promise.all([takimKayitlari("projeler"), takimKayitlari("gorevler"),
    rapordaMi("paydaslar") ? takimKayitlari("paydaslar") : []]);
  const sirali = projeleriSirala(projeler);
  const proje = sirali.find((p) => p.id === musteriSecimi.projeId) || sirali[0];
  const cubuk = (ic) => '<div class="arac-cubugu yazdirma">' + raporTuruSecimi() + ic + "</div>";
  const tur = (id) => { raporTuru = id; return yenile(); };
  if (!proje) {
    kok.innerHTML = cubuk("") + '<div class="bos"><h3>Henüz proje yok</h3>Müşteri raporu bir projeden hazırlanır. Önce Projeler ekranından bir proje ekle.</div>';
    return eylemleriBagla(kok, { tur });
  }
  musteriSecimi.projeId = proje.id;
  const musteri = (paydaslar.find((p) => p.id === proje.paydas_id) || {}).ad;
  const r = musteriRaporu(proje, gorevler, musteriSecimi.gizlenen);
  const liste = (baslik, isler) => (isler.length
    ? '<section class="kart genis rapor-bolum"><h3>' + baslik + '</h3><ul class="rapor-liste">' + isler.map((g) =>
        "<li><span>" + htmlKacis(g.baslik) + '</span><span class="yazdirma">' + kayitDugmesi("cikar", g.id, "Çıkar", g.baslik) + "</span></li>").join("") + "</ul></section>"
    : "");
  const bilgi = [["Müşteri", musteri], ["Durum", projeDurumEtiketi(proje.durum)], ["Teslim tarihi", proje.bitis ? tarihYaz(proje.bitis, false) : ""], ["Hazırlanma", tarihYaz(bugun(), false)]];

  kok.innerHTML =
    cubuk('<label class="gizli" for="rapor-proje">Proje</label><select id="rapor-proje">' + secenekHtml(sirali.map((p) => ({ deger: p.id, etiket: p.ad })), proje.id) + "</select>" +
      '<span class="bosluk"></span><button class="dugme ana" data-eylem="yazdir">Yazdır / PDF</button>') +
    '<div class="kart yazdirma rapor-hazirlik"><p>Bu rapor müşteriye gönderilmek içindir: sorumlu adları, gecikmeler ve bütçe yazmaz. Görünmesini istemediğin işi “Çıkar” ile listeden al.' +
    (musteriSecimi.gizlenen.length ? ' <button type="button" class="dugme kucuk" data-eylem="geri-al">Çıkarılanları geri al</button>' : "") + "</p>" +
    '<div class="alan"><label for="rapor-notu">Müşteriye not (isteğe bağlı)</label><textarea id="rapor-notu" rows="3" maxlength="1500">' + htmlKacis(musteriSecimi.not) + "</textarea>" +
    "<small>Not kaydedilmez, yalnızca bu raporda görünür.</small></div></div>" +
    '<div class="rapor musteri-raporu">' +
    raporKapagi('<p class="rapor-ust-yazi">Proje durum raporu</p><h2>' + htmlKacis(proje.ad) + "</h2>" +
      (proje.aciklama ? '<p class="rapor-aciklama">' + htmlKacis(proje.aciklama) + "</p>" : "") +
      '<dl class="rapor-bilgi">' + bilgi.filter(([, d]) => d).map(([e, d]) => "<div><dt>" + e + "</dt><dd>" + htmlKacis(d) + "</dd></div>").join("") + "</dl>") +
    '<p class="rapor-musteri-notu" id="rapor-notu-metni"></p>' +
    (r.toplam
      ? '<section class="kart genis rapor-bolum"><h3>İlerleme</h3><div class="oran"><span class="oran-cubuk" aria-hidden="true"><span style="width:' + r.yuzde + '%"></span></span><b>%' + r.yuzde + "</b></div>" +
        '<p class="soluk">' + r.biten + " / " + r.toplam + " iş tamamlandı</p></section>"
      : "") +
    liste("Tamamlanan işler", r.bitenler) + liste("Üzerinde çalıştığımız işler", r.surenler) + liste("Sıradaki işler", r.siradakiler) + "</div>";

  const notCiz = () => {
    const metin = sec("#rapor-notu-metni");
    metin.textContent = musteriSecimi.not.trim();
    metin.hidden = !musteriSecimi.not.trim();
  };
  notCiz();
  sec("#rapor-notu").oninput = (olay) => { musteriSecimi.not = olay.target.value; notCiz(); };
  sec("#rapor-proje").onchange = (olay) => { Object.assign(musteriSecimi, { projeId: olay.target.value, not: "", gizlenen: [] }); yenile(); };
  eylemleriBagla(kok, {
    tur,
    cikar: (id) => { musteriSecimi.gizlenen.push(id); return yenile(); },
    "geri-al": () => { musteriSecimi.gizlenen = []; return yenile(); },
    yazdir: () => belgeYazdir("Proje raporu - " + proje.ad + " - " + bugun()),
  });
}

async function raporlarEkraniCiz(kok) {
  if (!durum.takim) return karsilamaCiz(kok);
  if (raporTuru === "musteri" && raporTuruSecimi()) return musteriRaporuCiz(kok);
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
    '<div class="arac-cubugu yazdirma">' + raporTuruSecimi() +
    '<label class="gizli" for="rapor-ay">Ay</label>' +
    '<select id="rapor-ay">' + secenekHtml(aylar.map((a) => ({ deger: a, etiket: ayMetni(a) })), ay) + "</select>" +
    '<span class="bosluk"></span><button class="dugme ana" data-eylem="yazdir">Yazdır / PDF</button></div>' +
    '<div class="rapor">' +
    raporKapagi("<h2>" + ayMetni(ay) + " raporu</h2>" +
    '<p class="soluk">Hazırlanma: ' + htmlKacis(tarihYaz(gun, false)) + ". Durum sayıları bugünün fotoğrafıdır; “bu ay” yazan sayılar " + ayMetni(ay) + " içindir.</p>") +
    (bolumler.length ? bolumler.join("") : '<div class="bos"><h3>Raporlanacak sekme yok</h3>Görebildiğin sekmelerde rapora girecek kayıt bulunmuyor.</div>') +
    "</div>";

  sec("#rapor-ay").onchange = (olay) => { raporAyi = olay.target.value; yenile(); };
  eylemleriBagla(kok, {
    tur: (id) => { raporTuru = id; return yenile(); },
    yazdir: () => belgeYazdir("Rapor - " + durum.takim.ad + " - " + ayMetni(ay)),
  });
}

ekranKaydet("raporlar", {
  baslik: "Raporlar",
  kisaAd: "Raporlar",
  simge: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  ciz: raporlarEkraniCiz,
  sifirla: () => { raporAyi = null; raporTuru = "ekip"; Object.assign(musteriSecimi, { projeId: "", not: "", gizlenen: [] }); },
});
