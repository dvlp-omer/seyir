/* ==========================================================================
   ÖRNEK VERİ
   Uygulamayı boşken denemek (ve mülakatta göstermek) için hayali bir takım
   oluşturur. Tarihler bugüne göre hesaplanır; böylece ne zaman yüklenirse
   yüklensin "yaklaşan" ve "geciken" örnekleri görünür.
   Adların hepsi uydurmadır.
   ========================================================================== */

async function ornekVeriYukle(depo, bugunTarihi) {
  // Arayüz İngilizceyse örnek takım da İngilizce kurulur (kişi adları Türkçe kalır; js/dil.js)
  const O = (tr, en) => (globalThis.SEYIR_DIL === "en" ? en : tr);
  const takim = await depo.ekle("takimlar", { ad: O("Örnek Su Altı Takımı", "Sample Underwater Team") });
  const ortak = { takim_id: takim.id };

  // Üyeler
  const uyeler = {};
  for (const [ad, rol] of [["Deniz Kaya", "kaptan"], ["Elif Aydın", "uye"], ["Mert Şahin", "uye"], ["Zeynep Arslan", "uye"]]) {
    uyeler[ad] = await depo.ekle("uyeler", { ...ortak, ad: ad, rol: rol });
  }
  const deniz = uyeler["Deniz Kaya"].id;
  const elif = uyeler["Elif Aydın"].id;
  const mert = uyeler["Mert Şahin"].id;
  const zeynep = uyeler["Zeynep Arslan"].id;

  // Son tarihler
  const sonTarihler = [
    [O("Ön Tasarım Raporu teslimi", "Preliminary Design Report submission"), "rapor", 9, O("Taslak bölümler bir hafta önce toplanacak.", "Draft sections will be collected a week before.")],
    [O("Havuz kullanım izni başvurusu", "Pool access permit application"), "izin", 2, O("Dilekçe kaptan tarafından imzalanacak.", "The captain will sign the petition.")],
    [O("Tanıtım standı", "Promo stand"), "etkinlik", 20, ""],
    [O("Malzeme listesi onayı", "Parts list approval"), "diger", -3, O("Danışman onayı bekleniyor.", "Waiting for the advisor's approval.")],
  ];
  for (const [baslik, tur, gun, aciklama] of sonTarihler) {
    await depo.ekle("son_tarihler", {
      ...ortak, baslik: baslik, tur: tur, tarih: gunEkle(bugunTarihi, gun), aciklama: aciklama, tamamlandi: false,
    });
  }

  // Toplantı (4 gün önce yapılmış)
  const toplanti = await depo.ekle("toplantilar", {
    ...ortak,
    baslik: O("Haftalık ekip toplantısı", "Weekly team meeting"),
    tarih: gunEkle(bugunTarihi, -4),
    saat: "18:30",
    yer: O("Atölye", "Workshop"),
    katilimci_idler: [deniz, elif, mert],
    yazan_id: elif,
    gundem: [O("Rapor iş bölümü", "Report task split"), O("İtici motor seçimi", "Choosing thruster motors"), O("Havuz testi planı", "Pool test plan")],
    kararlar: [],
    notlar: O("Zeynep mazeretli olarak katılamadı.", "Zeynep was excused and couldn't attend."),
  });

  // Görevler (ilki toplantıdaki bir karardan oluşmuş gibi)
  const motorGorevi = await depo.ekle("gorevler", {
    ...ortak, baslik: O("İtici motorlar için fiyat teklifi al", "Get quotes for thruster motors"), aciklama: O("En az iki satıcıdan.", "From at least two vendors."),
    durum: "yapiliyor", sorumlu_id: mert, bitis_tarihi: gunEkle(bugunTarihi, 3), toplanti_id: toplanti.id,
  });
  const gorevler = [
    [O("Raporun mekanik tasarım bölümünü yaz", "Write the mechanical design section of the report"), "yapilacak", elif, 6, { oncelik: "yuksek", kontrol_listesi: [
      { metin: O("Gövde çizimleri", "Hull drawings"), bitti: true }, { metin: O("Malzeme seçimi", "Material choice"), bitti: false }] }],
    [O("Gövde sızdırmazlık testini yap", "Run the hull seal test"), "yapilacak", zeynep, -1],
    [O("Sponsorluk dosyasını güncelle", "Update the sponsorship pack"), "yapilacak", "", 14],
    [O("Kamera görüntüsü aktarımını dene", "Test the camera video feed"), "yapiliyor", deniz, 1],
    [O("Takım logosunu son hâline getir", "Finalize the team logo"), "bitti", zeynep, -6],
    [O("Haftalık batarya bakımı", "Weekly battery maintenance"), "yapilacak", deniz, 4, { tekrar: "haftalik" }],
  ];
  for (const [baslik, gorevDurumu, sorumlu, gun, ek] of gorevler) {
    await depo.ekle("gorevler", {
      ...ortak, baslik: baslik, aciklama: "", durum: gorevDurumu, sorumlu_id: sorumlu,
      bitis_tarihi: gunEkle(bugunTarihi, gun), toplanti_id: "", ...ek,
    });
  }

  // Projeler: biri görevlerle bağlı (ilerleme görevlerden hesaplanır)
  const aracProjesi = await depo.ekle("projeler", {
    ...ortak, ad: O("Su altı aracı v2", "Underwater vehicle v2"), paydas_id: "", durum: "devam",
    baslangic: gunEkle(bugunTarihi, -30), bitis: gunEkle(bugunTarihi, 40), aciklama: O("Yarışma aracının ikinci sürümü.", "Second version of the competition vehicle."),
  });
  await depo.ekle("projeler", {
    ...ortak, ad: O("Tanıtım sitesi", "Promo website"), paydas_id: "", durum: "planlama",
    baslangic: "", bitis: gunEkle(bugunTarihi, 25), aciklama: "",
  });
  for (const g of await depo.listele("gorevler", { takim_id: takim.id })) {
    if (/motor|sızdırmazlık|Kamera|mekanik|seal|camera|mechanical/i.test(g.baslik)) await depo.guncelle("gorevler", g.id, { proje_id: aracProjesi.id });
  }

  // Toplantı kararlarını yaz; ilk karar yukarıdaki göreve bağlı.
  await depo.guncelle("toplantilar", toplanti.id, {
    kararlar: [
      { metin: O("İtici motorlar için fiyat teklifi alınacak", "Quotes will be requested for thruster motors"), gorev_id: motorGorevi.id },
      { metin: O("Rapor bölümleri cuma gününe kadar paylaşılacak", "Report sections will be shared by Friday"), gorev_id: null },
      { metin: O("Havuz testi izin çıktıktan sonraki ilk hafta sonu yapılacak", "The pool test will be held the first weekend after the permit comes through"), gorev_id: null },
    ],
  });

  // Etkinlikler: ikisi geçmişte (yoklaması alınmış), biri gelecekte
  const etkinlikler = [
    [O("Lise tanıtım ziyareti", "High school visit"), -24, O("Atatürk Anadolu Lisesi", "Atatürk Anatolian High School"), 85, [deniz, elif, zeynep],
      O("Su altı araçları ve yarışma süreci hakkında sunum yapıldı. Öğrenciler prototipi inceledi.", "We gave a talk on underwater vehicles and the competition. Students examined the prototype.")],
    [O("Kampüs kulüp tanıtım standı", "Campus club fair stand"), -10, O("Merkez Kampüs", "Main Campus"), 140, [deniz, mert],
      O("Stantta takımın çalışmaları tanıtıldı, 12 yeni gönüllü başvurusu alındı.", "We showed the team's work at the stand and got 12 new volunteer applications.")],
    [O("Havuz testi günü", "Pool test day"), 12, O("Üniversite havuzu", "University pool"), 0, [], ""],
  ];
  for (const [ad, gun, yer, sayi, katilanlar, aciklama] of etkinlikler) {
    await depo.ekle("etkinlikler", {
      ...ortak, ad: ad, tarih: gunEkle(bugunTarihi, gun), yer: yer,
      katilimci_sayisi: sayi, katilimci_idler: katilanlar, aciklama: aciklama,
    });
  }

  // Kişi rehberi: adlar UYDURMA, numaralar bilerek kullanılmayan "0500 000 00 xx"
  // aralığından. Gerçek kişi verisi demo ve testlere asla konmaz.
  const kisiler = [
    ["Ece Nur Demir", "Ece Nur", "905000000001", "başvuran"],
    ["Can Öztürk", "Can", "905000000002", "başvuran"],
    ["İpek Yıldız", "İpek", "905000000003", "kabul edildi"],
    ["Mert Şahin", "Mert", "905000000004", "üye"],
    ["Elif Aydın", "Elif", "905000000005", "üye"],
    ["Baran Koç", "Baran", "905000000006", "kabul edildi"],
  ];
  for (const [ad, ilkAd, telefon, etiket] of kisiler) {
    await depo.ekle("kisiler", { ...ortak, ad: ad, ilk_ad: ilkAd, telefon: telefon, etiket: etiket, aciklama: "" });
  }
  // Sponsorlar: kurum adları UYDURMA
  const sponsorlar = [
    [O("Mavi Derinlik Mühendislik", "Blue Depth Engineering"), "gorusme", 40000, O("Teklif dosyasını gönder", "Send the proposal"), 3],
    [O("Örnek Elektronik A.Ş.", "Sample Electronics Ltd."), "anlasildi", 25000, "", 0],
    [O("Deniz Feneri Yazılım", "Lighthouse Software"), "iletisimde", 15000, O("Cuma günü tekrar ara", "Call again on Friday"), -1],
    [O("Pusula Makine", "Compass Machinery"), "aday", 0, O("İlk tanıtım e-postasını yaz", "Write the first intro email"), 7],
  ];
  for (const [ad, asama, tutar, adim, gun] of sponsorlar) {
    await depo.ekle("paydaslar", {
      ...ortak, ad: ad, ilgili: "", iletisim: "", asama: asama, tutar: tutar,
      sonraki_adim: adim, sonraki_tarih: adim ? gunEkle(bugunTarihi, gun) : "", notlar: "",
    });
  }
  // Bütçe: anlaşılan sponsorun geliri ve birkaç gider (tutarlar uydurma)
  const elektronik = (await depo.listele("paydaslar", { takim_id: takim.id })).find((p) => p.asama === "anlasildi");
  const kalemler = [
    ["gelir", O("Örnek Elektronik A.Ş. — sponsorluk", "Sample Electronics Ltd. — sponsorship"), 25000, "Sponsorluk", -12, elektronik ? elektronik.id : ""],
    ["gelir", O("Bölüm desteği", "Department support"), 8000, "Bağış", -20, ""],
    ["gider", O("İtici motor (2 adet)", "Thruster motors (2)"), 9600, "Malzeme", -8, ""],
    ["gider", O("Basınç sensörü ve kablolar", "Pressure sensor and cables"), 2750, "Elektronik", -5, ""],
    ["gider", O("Kargo — sensör", "Shipping — sensor"), 340, "Kargo", -4, ""],
    ["gider", O("Tanıtım afişi baskısı", "Promo poster printing"), 600, "Baskı / tanıtım", -2, ""],
  ];
  for (const [tur, baslik, tutar, kategori, gun, paydasId] of kalemler) {
    await depo.ekle("butce_kalemleri", {
      ...ortak, tur: tur, baslik: baslik, tutar: tutar, kategori: kategori, tarih: gunEkle(bugunTarihi, gun),
      odeyen: tur === "gider" ? "Mert Şahin" : "", aciklama: "", paydas_id: paydasId, malzeme_id: "",
    });
  }
  // Malzeme: parçalar uydurma; tedarikçi adları uydurma
  const parcalar = [
    [O("İtici motor", "Thruster motor"), 2, 4800, "geldi", O("Örnek Robotik", "Sample Robotics"), mert, O("Atölye, 2. raf", "Workshop, shelf 2"), -8, 0],
    [O("Basınç sensörü", "Pressure sensor"), 1, 2750, "yolda", O("Deniz Elektronik", "Marine Electronics"), "", "", -5, -1],
    [O("Su geçirmez konnektör", "Waterproof connector"), 6, 180, "siparis", O("Örnek Robotik", "Sample Robotics"), "", "", -1, 6],
    [O("Lityum pil paketi", "Lithium battery pack"), 2, 0, "lazim", "", "", "", 0, 0],
  ];
  for (const [ad, adet, fiyat, durumu, tedarikci, sorumlu, konum, siparisGun, beklenenGun] of parcalar) {
    await depo.ekle("malzemeler", {
      ...ortak, ad: ad, adet: adet, birim_fiyat: fiyat, durum: durumu, tedarikci: tedarikci, sorumlu_id: sorumlu, konum: konum,
      siparis_tarihi: durumu === "lazim" ? "" : gunEkle(bugunTarihi, siparisGun),
      beklenen_tarih: ["siparis", "yolda"].includes(durumu) ? gunEkle(bugunTarihi, beklenenGun) : "", aciklama: "",
    });
  }
  for (const sablon of varsayilanSablonlar()) {
    await depo.ekle("sablonlar", { ...ortak, ...sablon });
  }

  return takim;
}

// Testlerde kullanılabilsin diye
if (typeof module !== "undefined") {
  module.exports = { ornekVeriYukle };
}
