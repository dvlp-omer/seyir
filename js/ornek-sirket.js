/* ==========================================================================
   ÖRNEK ŞİRKET (demo: /uygulama?ornek=sirket)
   js/ornek-veri.js'in şirket paketi için olanı: uydurma bir dijital ajans.
   Müşterileri, projeleri, ekibi, bütçesi ve envanteriyle dolu gelir.
   Şirket, kişi ve müşteri adlarının HEPSİ uydurmadır; telefonlar bilerek
   kullanılmayan "0500 000 00 xx" aralığındandır.
   Tarihler bugüne göre hesaplanır. Projeler yönetici özetindeki dört durumu da
   gösterecek biçimde kuruldu: gecikti, riskli, yolunda, beklemede (js/yonetici.js).
   ========================================================================== */

// Uydurma ajansın logosu (96 piksel PNG): raporlarda ve menüde kurum kimliği görünsün
const ORNEK_SIRKET_LOGOSU = "data:image/png;base64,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";

async function ornekSirketYukle(depo, bugunTarihi) {
  const O = (tr, en) => (globalThis.SEYIR_DIL === "en" ? en : tr);
  const gun = (fark) => gunEkle(bugunTarihi, fark);
  const takim = await depo.ekle("takimlar", {
    ad: O("Örnek Dijital Ajans", "Sample Digital Agency"),
    ayarlar: kurumAyarlariniBirlestir(paketVarsayilani("sirket"), { renk: "#1d4f91", logo: ORNEK_SIRKET_LOGOSU }),
  });
  const ortak = { takim_id: takim.id };

  // Çalışanlar
  const kim = {};
  for (const [kisa, ad, rol] of [
    ["selin", "Selin Acar", "kaptan"], ["kerem", "Kerem Doğan", "uye"], ["buse", "Buse Yalın", "uye"],
    ["onur", "Onur Tekin", "uye"], ["derya", "Derya Ateş", "uye"],
  ]) kim[kisa] = (await depo.ekle("uyeler", { ...ortak, ad, rol })).id;

  // Müşteriler
  const musteri = {};
  for (const [kisa, ad, asama, tutar, adim, adimGunu] of [
    ["lojistik", O("Örnek Lojistik", "Sample Logistics"), "anlasildi", 240000, "", 0],
    ["klinik", O("Örnek Diş Kliniği", "Sample Dental Clinic"), "anlasildi", 95000, "", 0],
    ["mobilya", O("Örnek Mobilya", "Sample Furniture"), "anlasildi", 130000, "", 0],
    ["otel", O("Örnek Otel", "Sample Hotel"), "gorusme", 180000, O("Güncel teklifi gönder", "Send the revised quote"), -2],
    ["kafe", O("Örnek Kafe Zinciri", "Sample Cafe Chain"), "gorusme", 75000, O("Tanışma toplantısı yap", "Hold the intro meeting"), 2],
    ["kurs", O("Örnek Dil Kursu", "Sample Language School"), "iletisimde", 60000, O("Örnek işleri paylaş", "Share the portfolio"), 5],
    ["yapi", O("Örnek Yapı", "Sample Construction"), "olmadi", 110000, "", 0],
  ]) {
    musteri[kisa] = (await depo.ekle("paydaslar", {
      ...ortak, ad, ilgili: "", iletisim: "", asama, tutar,
      sonraki_adim: adim, sonraki_tarih: adim ? gun(adimGunu) : "", notlar: "",
    })).id;
  }

  // Projeler
  const proje = {};
  for (const [kisa, ad, musteriId, projeDurumu, bas, bit, aciklama] of [
    ["klinik", O("Randevu sayfası", "Booking page"), musteri.klinik, "devam", -50, -4, O("Kliniğin web sitesine çevrim içi randevu.", "Online booking for the clinic's website.")],
    ["lojistik", O("Müşteri portalı", "Customer portal"), musteri.lojistik, "devam", -45, 15, O("Gönderi takibi ve faturalar tek ekranda.", "Shipment tracking and invoices on one screen.")],
    ["mobilya", O("Çevrim içi mağaza", "Online store"), musteri.mobilya, "devam", -20, 40, O("Katalog, sepet ve ödeme.", "Catalog, cart and checkout.")],
    ["marka", O("Kurumsal kimlik yenileme", "Brand refresh"), "", "beklemede", -30, 60, O("Yeni logo seçimi bekleniyor.", "Waiting for the new logo decision.")],
    ["blog", O("Şirket blogu", "Company blog"), "", "tamamlandi", -90, -25, ""],
  ]) {
    proje[kisa] = (await depo.ekle("projeler", {
      ...ortak, ad, paydas_id: musteriId, durum: projeDurumu, baslangic: gun(bas), bitis: gun(bit), aciklama,
    })).id;
  }

  // Toplantılar
  const toplanti = await depo.ekle("toplantilar", {
    ...ortak, baslik: O("Haftalık proje toplantısı", "Weekly project meeting"), tarih: gun(-3), saat: "10:00",
    yer: O("Toplantı odası", "Meeting room"), katilimci_idler: [kim.selin, kim.kerem, kim.buse, kim.derya], yazan_id: kim.derya,
    gundem: [O("Müşteri portalı takvimi", "Customer portal schedule"), O("Yeni teklifler", "New quotes")], kararlar: [], notlar: "",
  });
  await depo.ekle("toplantilar", {
    ...ortak, baslik: O("Müşteri sunumu: Örnek Otel", "Client pitch: Sample Hotel"), tarih: gun(4), saat: "14:30",
    yer: O("Çevrim içi", "Online"), katilimci_idler: [], yazan_id: "", gundem: [O("Teklif ve takvim", "Quote and schedule")], kararlar: [], notlar: "",
  });

  // Görevler: [başlık, proje, durum, sorumlu, bitiş]
  const gorevler = [
    [O("Randevu takvimini canlıya al", "Release the booking calendar"), proje.klinik, "yapiliyor", kim.kerem, -4, { oncelik: "yuksek", kontrol_listesi: [
      { metin: O("Deneme randevusu al", "Make a test booking"), bitti: true }, { metin: O("Hekim onayını al", "Get the doctor's approval"), bitti: true },
      { metin: O("Alan adını bağla", "Connect the domain"), bitti: false }] }],
    [O("SMS hatırlatmasını dene", "Test the SMS reminder"), proje.klinik, "yapilacak", kim.onur, 1],
    [O("Randevu formu tasarımı", "Booking form design"), proje.klinik, "bitti", kim.buse, -20],
    [O("Hekim takvimi bağlantısı", "Doctor calendar integration"), proje.klinik, "bitti", kim.kerem, -12],
    [O("Klinik içeriklerini gir", "Enter the clinic content"), proje.klinik, "bitti", kim.derya, -9],

    [O("Gönderi takip ekranı", "Shipment tracking screen"), proje.lojistik, "yapiliyor", kim.kerem, 3],
    [O("Fatura listesini bağla", "Connect the invoice list"), proje.lojistik, "yapilacak", kim.onur, -1],
    [O("Kullanıcı yetkilerini kur", "Set up user permissions"), proje.lojistik, "yapilacak", kim.kerem, 8, { oncelik: "dusuk" }],
    [O("Portal kabul testi", "Portal acceptance test"), proje.lojistik, "yapilacak", kim.derya, 13],
    [O("Portal ekran tasarımları", "Portal screen designs"), proje.lojistik, "bitti", kim.buse, -18],
    [O("Sunucu kurulumu", "Server setup"), proje.lojistik, "bitti", kim.onur, -30],

    [O("Ürün kataloğu tasarımı", "Product catalog design"), proje.mobilya, "bitti", kim.buse, -6],
    [O("Ürün fotoğraflarını düzenle", "Edit the product photos"), proje.mobilya, "bitti", kim.derya, -3],
    [O("Sepet ve ödeme akışı", "Cart and checkout flow"), proje.mobilya, "yapiliyor", kim.buse, 10],
    [O("Kargo ücreti kuralları", "Shipping fee rules"), proje.mobilya, "yapilacak", kim.onur, 18],

    [O("Logo seçeneklerini sun", "Present the logo options"), proje.marka, "bitti", kim.buse, -14],
    [O("Kartvizit ve antetli kâğıt", "Business cards and letterhead"), proje.marka, "yapilacak", "", 45],
  ];
  const kayitlar = [];
  for (const [baslik, projeId, gorevDurumu, sorumlu, bitis, ek] of gorevler) {
    kayitlar.push(await depo.ekle("gorevler", {
      ...ortak, baslik, aciklama: "", durum: gorevDurumu, sorumlu_id: sorumlu, bitis_tarihi: gun(bitis), toplanti_id: "", proje_id: projeId, ...ek,
    }));
  }
  await depo.ekle("gorevler", {
    ...ortak, baslik: O("Sunucu yedeklerini denetle", "Check the server backups"), aciklama: "", durum: "yapilacak", sorumlu_id: kim.onur,
    bitis_tarihi: gun(5), toplanti_id: "", proje_id: "", tekrar: "haftalik",
  });
  const teklifGorevi = await depo.ekle("gorevler", {
    ...ortak, baslik: O("Otel teklifini güncelle", "Update the hotel quote"), aciklama: "", durum: "yapiliyor",
    sorumlu_id: kim.selin, bitis_tarihi: gun(1), toplanti_id: toplanti.id, proje_id: "",
  });
  await depo.guncelle("toplantilar", toplanti.id, {
    kararlar: [
      { metin: O("Otel teklifi yeni kapsama göre güncellenecek", "The hotel quote will be updated for the new scope"), gorev_id: teklifGorevi.id },
      { metin: O("Fatura listesi portal testinden önce bitecek", "The invoice list will be finished before the portal test"), gorev_id: kayitlar[6].id },
      { metin: O("Yeni logo kararı ay sonunda verilecek", "The new logo will be decided at the end of the month"), gorev_id: null },
    ],
  });

  // Son tarihler
  for (const [baslik, tur, fark, aciklama] of [
    [O("Müşteri portalı ara teslimi", "Customer portal milestone"), "rapor", 6, O("Takip ekranı ve faturalar gösterilecek.", "Tracking screen and invoices will be shown.")],
    [O("Alan adı yenileme", "Domain renewal"), "diger", 11, ""],
    [O("Yıllık yazılım lisansları", "Annual software licenses"), "diger", 24, ""],
  ]) await depo.ekle("son_tarihler", { ...ortak, baslik, tur, tarih: gun(fark), aciklama, tamamlandi: false });

  // Bütçe: dört aya yayılır ki aylık grafik dolu görünsün
  const kalemler = [
    ["gelir", O("Örnek Lojistik — ilk ödeme", "Sample Logistics — first payment"), 120000, "Satış", -40, musteri.lojistik],
    ["gelir", O("Örnek Mobilya — ön ödeme", "Sample Furniture — deposit"), 65000, "Satış", -15, musteri.mobilya],
    ["gelir", O("Örnek Diş Kliniği — ikinci ödeme", "Sample Dental Clinic — second payment"), 47500, "Satış", -7, musteri.klinik],
    ["gelir", O("Örnek Diş Kliniği — ön ödeme", "Sample Dental Clinic — deposit"), 47500, "Satış", -48, musteri.klinik],
    ["gelir", O("Bakım sözleşmeleri", "Maintenance contracts"), 58000, "Satış", -75, ""],
    ["gelir", O("Bakım sözleşmeleri", "Maintenance contracts"), 62000, "Satış", -105, ""],
    ["gider", O("Serbest çalışan ödemesi", "Freelancer payment"), 42000, "Personel", -10, ""],
    ["gider", O("Serbest çalışan ödemesi", "Freelancer payment"), 38000, "Personel", -41, ""],
    ["gider", O("Serbest çalışan ödemesi", "Freelancer payment"), 36000, "Personel", -72, ""],
    ["gider", O("Tasarım ve bulut abonelikleri", "Design and cloud subscriptions"), 9800, "Yazılım / abonelik", -8, ""],
    ["gider", O("Tasarım ve bulut abonelikleri", "Design and cloud subscriptions"), 9400, "Yazılım / abonelik", -38, ""],
    ["gider", O("Ofis kirası", "Office rent"), 18000, "Ofis", -20, ""],
    ["gider", O("Ofis kirası", "Office rent"), 18000, "Ofis", -50, ""],
    ["gider", O("Ofis kirası", "Office rent"), 18000, "Ofis", -80, ""],
    ["gider", O("Dizüstü bilgisayar", "Laptop"), 34000, "Donanım", -100, ""],
    ["gider", O("Reklam kampanyası", "Ad campaign"), 7500, "Pazarlama", -13, ""],
  ];
  for (const [tur, baslik, tutar, kategori, fark, paydasId] of kalemler) {
    await depo.ekle("butce_kalemleri", {
      ...ortak, tur, baslik, tutar, kategori, tarih: gun(fark), odeyen: "", aciklama: "", paydas_id: paydasId, malzeme_id: "",
    });
  }

  // Projeye bağlı giderler ve planlanan bütçeler: biri planını aşmış, biri rahat (toplamı değiştirmez)
  const butce = await depo.listele("butce_kalemleri", ortak);
  const bagla = async (kategori, fark, projeId) => {
    const kalem = butce.find((k) => k.kategori === kategori && k.tarih === gun(fark));
    await depo.guncelle("butce_kalemleri", kalem.id, { proje_id: projeId });
    return kalem;
  };
  await bagla("Personel", -10, proje.lojistik);
  await bagla("Personel", -41, proje.lojistik);
  await bagla("Personel", -72, proje.klinik);
  const reklam = await bagla("Pazarlama", -13, proje.mobilya);
  for (const [projeId, tutar] of [[proje.lojistik, 120000], [proje.klinik, 30000], [proje.mobilya, 60000]]) {
    await depo.ekle("proje_butceleri", { ...ortak, proje_id: projeId, tutar });
  }

  // Talepler: ikisi onay bekliyor; biri onaylanmış (gideri bütçede), biri reddedilmiş
  const an = (fark) => gun(fark) + "T09:00:00.000Z";
  for (const [tur, baslik, tutar, kategori, projeId, kimden, acildi, gerekli, aciklama, sonuc] of [
    ["satin_alma", O("Test telefonu (2 adet)", "Test phones (2 pcs)"), 18000, "Donanım", proje.lojistik, "Onur Tekin", -2, 3,
      O("Portalın kabul testinde iki farklı ekran boyutu gerekiyor.", "The portal acceptance test needs two different screen sizes."), null],
    ["harcama", O("Kullanılabilirlik testi katılımcıları", "Usability test participants"), 6500, "Diğer", proje.mobilya, "Buse Yalın", -1, 9, "", null],
    ["harcama", O("Reklam kampanyası", "Ad campaign"), 7500, "Pazarlama", proje.mobilya, "Derya Ateş", -15, null, "",
      { durum: "onaylandi", karar_notu: "", karar_zamani: an(-13), butce_kalem_id: reklam.id }],
    ["satin_alma", O("İkinci toplantı ekranı", "Second meeting room screen"), 27000, "Donanım", "", "Kerem Doğan", -21, null, "",
      { durum: "reddedildi", karar_notu: O("Bu çeyrekte gerekli değil, yılbaşından sonra bakalım.", "Not needed this quarter, let's revisit next year."), karar_zamani: an(-20), butce_kalem_id: "" }],
  ]) {
    await depo.ekle("talepler", {
      ...ortak, tur, baslik, tutar, kategori, proje_id: projeId, talep_eden_id: "", talep_eden_ad: kimden, olusturma: an(acildi),
      gerekli_tarih: gerekli === null ? "" : gun(gerekli), aciklama,
      ...(sonuc ? { ...sonuc, karar_veren_ad: "Selin Acar" } : { durum: "bekliyor", karar_veren_ad: "", karar_notu: "", karar_zamani: "", butce_kalem_id: "" }),
    });
  }

  // İzinler: biri onay bekliyor, biri onaylı (takvimde yalnızca ad ve günler)
  const izin = { ...ortak, tur: "izin", tutar: 0, kategori: "Diğer", proje_id: "", gerekli_tarih: "", talep_eden_id: "", aciklama: "", karar_notu: "", butce_kalem_id: "" };
  await depo.ekle("talepler", { ...izin, izin_turu: "yillik", baslik: "Yıllık izin", izin_baslangic: gun(7), izin_bitis: gun(11), talep_eden_ad: "Buse Yalın",
    olusturma: an(-1), durum: "bekliyor", karar_veren_ad: "", karar_zamani: "" });
  const onayli = await depo.ekle("talepler", { ...izin, izin_turu: "mazeret", baslik: "Mazeret izni", izin_baslangic: gun(8), izin_bitis: gun(9), talep_eden_ad: "Kerem Doğan",
    olusturma: an(-6), durum: "onaylandi", karar_veren_ad: "Selin Acar", karar_zamani: an(-5) });
  await depo.ekle("izin_gunleri", { ...ortak, id: onayli.id, uye_ad: "Kerem Doğan", baslangic: gun(8), bitis: gun(9) });

  // Envanter
  for (const [ad, adet, fiyat, durumu, sorumlu, konum, beklenen] of [
    [O("Dizüstü bilgisayar", "Laptop"), 5, 34000, "kullanimda", kim.onur, O("Ofis", "Office"), null],
    [O("Tasarım monitörü", "Design monitor"), 2, 12500, "yolda", kim.buse, "", 3],
    [O("Test telefonu", "Test phone"), 3, 9000, "geldi", kim.derya, O("Dolap 1", "Cabinet 1"), null],
    [O("Toplantı odası kamerası", "Meeting room camera"), 1, 6400, "lazim", "", "", null],
  ]) {
    await depo.ekle("malzemeler", {
      ...ortak, ad, adet, birim_fiyat: fiyat, durum: durumu, tedarikci: O("Örnek Bilişim", "Sample IT Supply"), sorumlu_id: sorumlu, konum,
      siparis_tarihi: durumu === "lazim" ? "" : gun(-9), beklenen_tarih: beklenen === null ? "" : gun(beklenen), aciklama: "",
    });
  }

  // Kişi rehberi
  for (const [ad, ilkAd, telefon] of [
    ["Pelin Örnek", "Pelin", "905000000021"], ["Tolga Örnek", "Tolga", "905000000022"], ["Aslı Örnek", "Aslı", "905000000023"],
  ]) await depo.ekle("kisiler", { ...ortak, ad, ilk_ad: ilkAd, telefon, etiket: O("müşteri", "customer"), aciklama: "" });
  for (const sablon of varsayilanSablonlar()) await depo.ekle("sablonlar", { ...ortak, ...sablon });

  return takim;
}

if (typeof module !== "undefined") {
  module.exports = { ornekSirketYukle };
}
