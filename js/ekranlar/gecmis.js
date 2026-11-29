/* ==========================================================================
   EKRAN: İşlem geçmişi (yalnızca Supabase)
   Takımda kim, ne zaman neyi ekledi, değiştirdi, sildi. Silinen bir kaydı,
   o sekmede düzenleme yetkisi olan "Geri al" ile geri getirir.
   Satırları veritabanı yazar (schema.sql > 14. bölüm); uygulama yazamaz.
   Yalnızca görebildiğin sekmelerin geçmişi gelir; kimin yaptığını (e-posta)
   yalnızca takım yöneticisi görür. Cümleler: js/gecmis.js
   ========================================================================== */

const GECMIS_SAYFA = 100;
const gecmisDurumu = { takimId: null, kayitlar: [], bitti: false, tablo: "", islem: "", benim: false };

function gecmisiSifirla() {
  Object.assign(gecmisDurumu, { takimId: null, kayitlar: [], bitti: false, tablo: "", islem: "", benim: false });
}

const gecmisS = (anahtar) => soz(kurumAyarlari(durum.takim), anahtar);

async function gecmisSayfasiYukle() {
  const son = gecmisDurumu.kayitlar[gecmisDurumu.kayitlar.length - 1];
  const yeni = await durum.oturum.islemGecmisi(durum.takim.id, son ? son.id : null, GECMIS_SAYFA);
  gecmisDurumu.kayitlar.push(...yeni);
  gecmisDurumu.bitti = yeni.length < GECMIS_SAYFA;
}

function gecmisSatiriHtml(k) {
  return '<li class="gecmis-satir gecmis-' + k.islem + '">' +
    '<span class="gecmis-saat">' + yerelSaat(k.zaman) + "</span>" +
    '<span class="gecmis-metin"><b>' + htmlKacis(gecmisKim(k, gecmisS)) + "</b> · " + htmlKacis(gecmisCumlesi(k, gecmisS)) +
    (k.geri_alindi ? ' <span class="rozet">geri getirildi</span>' : "") + "</span>" +
    (geriAlinabilirMi(k)
      ? kayitDugmesi("geri-al", String(k.id), "Geri al", gecmisCumlesi(k, gecmisS))
      : "") +
    "</li>";
}

function gecmisListesiHtml() {
  const liste = gecmisSuz(gecmisDurumu.kayitlar, gecmisDurumu);
  if (!liste.length) {
    return '<div class="bos"><h3>' + (gecmisDurumu.kayitlar.length ? "Bu süzgece uyan işlem yok" : "Henüz işlem yok") + "</h3>" +
      "Görev, toplantı, kişi gibi kayıtlar eklenip değiştirildikçe burada görünür.</div>";
  }
  return gunlereGore(liste).map((grup) =>
    '<section class="gecmis-gun"><h3>' + htmlKacis(gunBasligi(grup.gun, bugun(), (t) => tarihYaz(t))) + "</h3>" +
    '<ul class="gecmis-liste">' + grup.kayitlar.map(gecmisSatiriHtml).join("") + "</ul></section>").join("") +
    (gecmisDurumu.bitti ? "" : '<p style="text-align:center;margin-top:14px"><button class="dugme" type="button" data-eylem="daha-eski">Daha eski işlemler</button></p>');
}

function gecmisSuzgecHtml() {
  const tablolar = [...new Set(gecmisDurumu.kayitlar.map((k) => k.tablo))]
    .map((t) => ({ deger: t, etiket: gecmisTabloAdi(t, gecmisS) }))
    .sort((a, b) => a.etiket.localeCompare(b.etiket, "tr"));
  return '<div class="arac-cubugu gecmis-suzgec">' +
    '<label class="gizli" for="gecmis-tablo">Kayıt türü</label>' +
    '<select id="gecmis-tablo">' + secenekHtml([{ deger: "", etiket: "Bütün kayıtlar" }, ...tablolar], gecmisDurumu.tablo) + "</select>" +
    '<label class="gizli" for="gecmis-islem">İşlem</label>' +
    '<select id="gecmis-islem">' + secenekHtml([{ deger: "", etiket: "Bütün işlemler" }, ...GECMIS_ISLEMLERI], gecmisDurumu.islem) + "</select>" +
    '<label class="satir-secim"><input type="checkbox" id="gecmis-benim"' + (gecmisDurumu.benim ? " checked" : "") + "> Yalnızca benimkiler</label>" +
    "</div>";
}

async function gecmisEkraniCiz(kok) {
  if (durum.depo.tur !== "supabase" || !durum.oturum) {
    kok.innerHTML = '<div class="bos"><h3>Geçmiş yalnızca bulutta tutulur</h3>' +
      "Uygulama Supabase ile kullanılınca kimin neyi ne zaman değiştirdiği burada görünür ve silinen kayıtlar geri getirilebilir.</div>";
    return;
  }
  if (!durum.takim) return karsilamaCiz(kok);

  if (gecmisDurumu.takimId !== durum.takim.id) {
    gecmisiSifirla();
    gecmisDurumu.takimId = durum.takim.id;
  }
  // Ekran her açılışta en yeni işlemlerle başlar (süzgeçler korunur)
  gecmisDurumu.kayitlar = [];
  try {
    await gecmisSayfasiYukle();
  } catch (hata) {
    console.error(hata);
    kok.innerHTML = '<p class="form-hata">Geçmiş okunamadı: ' + htmlKacis(hata.message) + "</p>" +
      '<p class="soluk kucuk-yazi">Supabase\'de supabase/guncelleme-gecmis.sql dosyası çalıştırılmamış olabilir.</p>';
    return;
  }

  const ciz = () => {
    kok.innerHTML =
      '<p class="soluk" style="margin-bottom:12px">Yalnızca görebildiğin sekmelerin işlemleri listelenir. Silinen bir kaydı, o sekmede düzenleme yetkin varsa <b>Geri al</b> ile geri getirebilirsin. ' +
      "180 günden eski işlemler silinir.</p>" +
      gecmisSuzgecHtml() +
      '<div class="kart genis" id="gecmis-icerik">' + gecmisListesiHtml() + "</div>";
    sec("#gecmis-tablo").onchange = (o) => { gecmisDurumu.tablo = o.target.value; listeyiYenile(); };
    sec("#gecmis-islem").onchange = (o) => { gecmisDurumu.islem = o.target.value; listeyiYenile(); };
    sec("#gecmis-benim").onchange = (o) => { gecmisDurumu.benim = o.target.checked; listeyiYenile(); };
  };
  const listeyiYenile = () => { sec("#gecmis-icerik").innerHTML = gecmisListesiHtml(); };
  ciz();

  eylemleriBagla(kok, {
    "daha-eski": async () => {
      await gecmisSayfasiYukle();
      ciz(); // süzgeçteki kayıt türleri de güncellensin
    },
    "geri-al": async (id, dugme) => {
      const kayit = gecmisDurumu.kayitlar.find((k) => String(k.id) === id);
      if (!kayit || !confirm(gecmisCumlesi(kayit, gecmisS) + "\n\nBu kayıt silindiği hâliyle geri getirilsin mi?")) return;
      dugme.disabled = true;
      try {
        await durum.oturum.geriAl(kayit.id);
      } catch (hata) {
        dugme.disabled = false;
        throw hata; // eylemleriBagla > hataGoster
      }
      kayit.geri_alindi = true;
      kayit.geri_alinabilir = false;
      bildir(gecmisTabloAdi(kayit.tablo, gecmisS) + " geri getirildi");
      if (kayit.tablo === "takim_rolleri") await yetkileriYukle();
      listeyiYenile();
    },
  });
}

ekranKaydet("gecmis", {
  baslik: "İşlem geçmişi",
  kisaAd: "Geçmiş",
  simge: "M12 8v4l3 2M3.05 11a9 9 0 1 1 .5 4M3 4v7h7",
  yalnizcaBulut: true,
  ciz: gecmisEkraniCiz,
  sifirla: () => { gecmisDurumu.tablo = ""; gecmisDurumu.islem = ""; gecmisDurumu.benim = false; },
});
