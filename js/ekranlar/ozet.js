/* ==========================================================================
   EKRAN: Özet
   Uygulama açılınca ilk görülen ekran. Üç soruya cevap verir:
     1) En yakın son tarih ne, kaç gün kaldı?
     2) Görevler ne durumda?
     3) Önümüzdeki 7 günde (ve gecikmiş olarak) ne var?
   Yeni veri tutmaz; görevler ve son tarihlerden hesaplar.
   Şirket paketinde en üstte "Yönetici özeti" gelir (js/yonetici.js): para, projelerin
   sağlığı ve müşterilerde sıradaki adımlar. O zaman geri sayım kutusu gösterilmez.
   ========================================================================== */

const OZET_GUN_SAYISI = 7;

/* Yönetici özeti: yalnızca hesabın görebildiği sekmelerden. Hiç kayıt yoksa "" döner. */
async function yoneticiOzetiHtml(gorevler, sonTarihler, bugunTarihi) {
  if (kurumAyarlari(durum.takim).tur !== "sirket") return "";
  const oku = (koleksiyon, ekran) => (rapordaMi(ekran) ? takimKayitlari(koleksiyon).catch(() => []) : Promise.resolve([]));
  const [projeler, musteriler, butce, talepler, planlar] = await Promise.all([
    oku("projeler", "projeler"), oku("paydaslar", "paydaslar"), oku("butce_kalemleri", "butce"),
    oku("talepler", "talepler"), oku("proje_butceleri", "butce"),
  ]);
  if (!projeler.length && !musteriler.length && !butce.length && !talepler.length) return "";

  const kutu = (ekran, baslik, deger, alt, uyari) =>
    '<button type="button" class="yonetici-kutu' + (uyari ? " uyari" : "") + '" data-eylem="git" data-id="' + ekran + '">' +
    "<span>" + baslik + "</span><b>" + deger + "</b><small>" + alt + "</small></button>";
  const lira = (sayi) => (sayi < 0 ? "−" : "") + (sayi ? tutarYaz(Math.abs(sayi)) : "₺0");

  const saglik = projeSaglikListesi(projeler, gorevler, bugunTarihi);
  const sorunlu = saglik.filter((s) => s.seviye === "gecikti" || s.seviye === "riskli").length;
  const geciken = gorevSayilari(gorevler, bugunTarihi).geciken + sonTarihler.filter((t) => !t.tamamlandi && t.tarih < bugunTarihi).length;
  const para = son30Gun(butce, bugunTarihi);
  const musteri = paydasOzeti(musteriler);
  const surecteki = SURECTEKI.reduce((toplam, asama) => toplam + musteri.sayilar[asama], 0);

  const bekleyen = talepOzeti(talepler).bekleyen;
  const butceler = projeButceleri(projeler, planlar, butce);
  const butceNotu = (p) => {
    const b = butceler.find((x) => x.proje.id === p.id);
    return b && b.plan ? '<small' + (b.asildi ? ' class="gecikti-yazi"' : "") + ">Bütçe: %" + b.yuzde + " harcandı" + (b.asildi ? ", aşıldı" : "") + "</small>" : "";
  };

  const kutular = [
    // Onay yetkisi olmayan kendi bekleyen taleplerini Talepler ekranında görür
    bekleyen.sayi && talepOnaylayabilirMi() ? kutu("talepler", "Onay bekleyen", bekleyen.sayi, bekleyen.tutar ? "Toplam " + lira(bekleyen.tutar) : "İzin talebi", true) : "",
    rapordaMi("butce") ? kutu("butce", "Son 30 günde kalan", lira(para.simdi.kalan), "Önceki 30 gün: " + lira(para.onceki.kalan), para.simdi.kalan < 0) : "",
    rapordaMi("projeler") ? kutu("projeler", "Açık proje", saglik.length, sorunlu ? sorunlu + " tanesi riskli ya da gecikmiş" : "Hepsi zamanında", sorunlu) : "",
    rapordaMi("gorevler") ? kutu("gorevler", "Geciken iş", geciken, geciken ? (rapordaMi("tarihler") ? "Görevler ve son tarihler" : "Görevler") : "Geciken yok", geciken) : "",
    rapordaMi("paydaslar") ? kutu("paydaslar", "Görüşülen işler", lira(musteri.surecte), surecteki + " müşteriyle görüşülüyor") : "",
  ].join("");

  const musteriAdi = (id) => (musteriler.find((m) => m.id === id) || {}).ad || "";
  const projeListesi = saglik.length
    ? '<div><h4>Projelerin durumu</h4><ul class="saglik-liste">' + saglik.slice(0, 6).map((s) => {
        const bilgi = PROJE_SAGLIGI[s.seviye];
        return '<li><button type="button" class="saglik" data-eylem="git" data-id="projeler">' +
          '<span class="saglik-ad"><b>' + htmlKacis(s.proje.ad) + "</b><small>" + htmlKacis(musteriAdi(s.proje.paydas_id)) + "</small></span>" +
          '<span class="saglik-ilerleme"><span class="yuk-cubuk" aria-hidden="true"><span style="width:' + s.yuzde + '%"></span></span><small>%' + s.yuzde + "</small></span>" +
          '<span class="saglik-durum"><span class="rozet ' + bilgi.rozet + '">' + bilgi.etiket + "</span><small>" +
          (s.neden || (s.proje.bitis ? tarihYaz(s.proje.bitis, false) : "")) + "</small>" + butceNotu(s.proje) + "</span></button></li>";
      }).join("") + "</ul></div>"
    : "";
  const adimlar = yaklasanAdimlar(musteriler, bugunTarihi).slice(0, 5);
  const adimListesi = adimlar.length
    ? '<div><h4>Müşterilerde sıradaki adım</h4><ul class="akis">' + adimlar.map((m) =>
        "<li>" + kalanRozet(m.sonraki_tarih) + '<span class="ne">' + htmlKacis(m.sonraki_adim || m.ad) +
        "<small>" + htmlKacis(m.ad) + (m.tutar ? " · " + tutarYaz(m.tutar) : "") + "</small></span></li>").join("") + "</ul></div>"
    : "";

  return '<section class="kart genis yonetici-ozeti"><h3>Yönetici özeti</h3><div class="yonetici-kutular">' + kutular + "</div>" +
    (projeListesi || adimListesi ? '<div class="yonetici-alt">' + projeListesi + adimListesi + "</div>" : "") + "</section>";
}

async function ozetEkraniCiz(kok) {
  // Kapalı bölümün kaydı da kartı da gelmez: basınca açılmayan düğme kalmasın
  const oku = (koleksiyon, ekran) => (rapordaMi(ekran) ? takimKayitlari(koleksiyon) : []);
  const [gorevler, sonTarihler, uyeler, toplantilar, etkinlikler] = await Promise.all([
    oku("gorevler", "gorevler"), oku("son_tarihler", "tarihler"), takimKayitlari("uyeler"),
    oku("toplantilar", "toplantilar"), oku("etkinlikler", "etkinlikler"),
  ]);
  const bugunTarihi = bugun();

  /* 1) En yakın (ya da en çok gecikmiş) açık son tarih */
  const acikTarihler = tariheGoreSirala(sonTarihler.filter((k) => !k.tamamlandi), "tarih");
  const ilk = acikTarihler[0];
  let oneCikan;
  if (!rapordaMi("tarihler")) {
    oneCikan = "";
  } else if (ilk) {
    const gun = kalanGun(ilk.tarih, bugunTarihi);
    oneCikan =
      '<section class="one-cikan ' + (gun < 0 ? "gecikti" : "") + '">' +
      '<div class="buyuk-sayi">' + Math.abs(gun) + "</div>" +
      "<div>" +
      '<div class="etiket">' + (gun < 0 ? "gün gecikti" : gun === 0 ? "gün — bugün!" : "gün kaldı") + "</div>" +
      "<h2>" + htmlKacis(ilk.baslik) + "</h2>" +
      "<div>" + tarihYaz(ilk.tarih) + "</div>" +
      "</div></section>";
  } else {
    oneCikan =
      '<section class="one-cikan"><div>' +
      '<div class="etiket">Son tarihler</div><h2>Bekleyen son tarih yok</h2>' +
      "<div>Rapor, izin ya da etkinlik tarihi ekleyince geri sayım burada görünür.</div>" +
      "</div></section>";
  }

  /* 2) Görev sayıları */
  const sayilar = gorevSayilari(gorevler, bugunTarihi);
  const gorevKarti = !rapordaMi("gorevler") ? "" :
    '<section class="kart"><h3>Görevler</h3>' +
    '<div class="sayi-kutulari">' +
    '<div class="sayi-kutu"><b>' + sayilar.yapilacak + "</b><span>Yapılacak</span></div>" +
    '<div class="sayi-kutu"><b>' + sayilar.yapiliyor + "</b><span>Yapılıyor</span></div>" +
    '<div class="sayi-kutu"><b>' + sayilar.bitti + "</b><span>Bitti</span></div>" +
    '<div class="sayi-kutu ' + (sayilar.geciken ? "uyari" : "") + '"><b>' + sayilar.geciken + "</b><span>Geciken</span></div>" +
    "</div>" + ilerlemeHtml(sayilar) +
    '<button class="baglanti-dugme" data-eylem="git" data-id="gorevler">Görev panosunu aç</button>' +
    "</section>";

  /* 2b) Sıradaki toplantı ve etkinlikler */
  const bulusmalar = siradakiBulusmalar(toplantilar, etkinlikler, bugunTarihi);
  const bulusmaKarti = !rapordaMi("toplantilar") && !rapordaMi("etkinlikler") ? "" :
    '<section class="kart"><h3>Sıradaki buluşmalar</h3>' +
    (bulusmalar.length
      ? '<ul class="bulusma-liste">' + bulusmalar.map((b, sira) =>
          '<li><button type="button" class="bulusma" data-eylem="bulusma" data-id="' + sira + '">' +
          gunKutusuHtml(b.tarih) +
          '<span class="ne">' + htmlKacis(b.baslik) +
          "<small>" + htmlKacis([b.tur === "toplanti" ? "Toplantı" : "Etkinlik", b.saat, b.yer].filter(Boolean).join(" · ")) + "</small></span>" +
          kalanRozet(b.tarih) + "</button></li>").join("") + "</ul>"
      : '<p class="soluk">Yaklaşan toplantı ya da etkinlik yok.</p>' +
        (rapordaMi("toplantilar") ? '<button class="baglanti-dugme" data-eylem="git" data-id="toplantilar">Toplantı ekle</button>' : "")) +
    "</section>";

  /* 2c) Kimde ne var: üye başına açık görev (iş dağılımı bir bakışta) */
  const yukler = uyeYukleri(uyeler, gorevler, bugunTarihi);
  const enCok = Math.max(1, ...yukler.map((y) => y.acik));
  const yukKarti = yukler.length && rapordaMi("gorevler")
    ? '<section class="kart"><h3>Kimde ne var</h3><ul class="yuk-liste">' + yukler.map((y) =>
        '<li><button type="button" class="yuk" data-eylem="kisinin-gorevleri" data-id="' + htmlKacis(y.uye_id) + '" aria-label="' +
        htmlKacis(y.ad + ": " + y.acik + " açık görev" + (y.geciken ? ", " + y.geciken + " gecikmiş" : "") + ". Görevlerini göster") + '">' +
        '<span class="avatar r' + (renkSirasi(y.uye_id) + 1) + '" aria-hidden="true">' + htmlKacis(basHarfler(y.ad)) + "</span>" +
        '<span class="yuk-ad">' + htmlKacis(y.ad) + "</span>" +
        '<span class="yuk-cubuk" aria-hidden="true"><span style="width:' + Math.round((y.acik / enCok) * 100) + '%"></span></span>' +
        '<span class="yuk-sayi">' + y.acik + (y.geciken ? ' <span class="rozet gecikti">' + y.geciken + " gecikmiş</span>" : "") + "</span>" +
        "</button></li>").join("") + "</ul>" +
      '<p class="soluk kucuk-yazi">Açık (bitmemiş) görev sayısı. Birine basınca yalnızca onun görevleri gösterilir.</p></section>'
    : "";

  /* 3) Önümüzdeki günler: açık görevler + açık son tarihler tek listede */
  const sinir = gunEkle(bugunTarihi, OZET_GUN_SAYISI);
  const akis = [
    ...gorevler
      .filter((g) => g.durum !== "bitti" && g.bitis_tarihi)
      .map((g) => ({ tarih: g.bitis_tarihi, baslik: g.baslik, alt: "Görev · " + (uyeAdi(uyeler, g.sorumlu_id) || "sorumlu yok") })),
    ...acikTarihler
      .map((k) => ({ tarih: k.tarih, baslik: k.baslik, alt: "Son tarih · " + tarihTuruEtiketi(k.tur) })),
  ].filter((oge) => oge.tarih <= sinir); // "YYYY-AA-GG" metinleri alfabetik karşılaştırılabilir

  const akisKarti =
    '<section class="kart"><h3>Gecikenler ve önümüzdeki ' + OZET_GUN_SAYISI + " gün</h3>" +
    (akis.length
      ? '<ul class="akis">' + tariheGoreSirala(akis, "tarih").map((oge) =>
          "<li>" + kalanRozet(oge.tarih) +
          '<span class="ne">' + htmlKacis(oge.baslik) + "<small>" + htmlKacis(oge.alt) + "</small></span></li>"
        ).join("") + "</ul>"
      : '<p class="soluk">Bu hafta için bekleyen bir şey yok.</p>') +
    "</section>";

  /* Yeni takımda her şey sıfır görünür; kullanıcıya sıradaki adımı göster
     (RAPOR.md > B1). Üye eklenince bu kutu kendiliğinden kaybolur. */
  const baslarken = uyeler.length === 0
    ? '<div class="bilgi-kutusu genis"><b>Başlarken:</b> önce takım üyelerini ekle; sonra görev, son tarih ve toplantı girebilirsin.<br>' +
      '<button class="dugme kucuk" data-eylem="git" data-id="takim">Üye ekle</button>' +
      (rapordaMi("tarihler") ? '<button class="dugme kucuk" data-eylem="git" data-id="tarihler">Son tarih ekle</button>' : "") + "</div>"
    : "";

  const yonetici = await yoneticiOzetiHtml(gorevler, sonTarihler, bugunTarihi);
  kok.innerHTML = '<div class="ozet-izgara">' + baslarken + (yonetici || oneCikan) +
    '<div class="ozet-sutun">' + gorevKarti + yukKarti + "</div>" +
    '<div class="ozet-sutun">' + akisKarti + bulusmaKarti + "</div></div>";

  eylemleriBagla(kok, {
    git: (ekranAdi) => ekranaGit(ekranAdi),
    bulusma: (sira) => {
      const b = bulusmalar[Number(sira)];
      if (!b) return;
      if (b.tur === "toplanti") acikToplantiId = b.id; // doğrudan o toplantıyı aç
      ekranaGit(b.tur === "toplanti" ? "toplantilar" : "etkinlikler");
    },
    "kisinin-gorevleri": (uyeId) => {
      gorevSorumluFiltresi = uyeId; // görev panosu bu kişiye göre süzülü açılır
      ekranaGit("gorevler");
    },
  });
}

// "7 / 12 görev bitti · %58" ve ilerleme çubuğu
function ilerlemeHtml(sayilar) {
  const toplam = sayilar.yapilacak + sayilar.yapiliyor + sayilar.bitti;
  if (!toplam) return "";
  const yuzde = Math.round((sayilar.bitti / toplam) * 100);
  return '<div class="ilerleme">' +
    '<div class="ilerleme-yazi"><span>İlerleme</span><b>' + sayilar.bitti + " / " + toplam + " görev bitti · %" + yuzde + "</b></div>" +
    '<div class="ilerleme-cubuk" role="progressbar" aria-label="Biten görev oranı" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + yuzde + '">' +
    '<span style="width:' + yuzde + '%"></span></div></div>';
}

ekranKaydet("ozet", {
  baslik: "Özet",
  kisaAd: "Özet",
  simge: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  ciz: ozetEkraniCiz,
});
