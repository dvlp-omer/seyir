/* ==========================================================================
   EKRAN: Başvurular (yalnızca Supabase, yalnızca takım yöneticisi)
   Kurumun herkese açık başvuru formu: aç / kapat, bağlantıyı paylaş, gelenleri
   değerlendir. Kabul edilenin e-postası istenirse davet listesine eklenir; o kişi
   bu e-postayla hesap açınca "Davetlerin" kartından tek tıkla katılır.
   Formun kendisi: basvuru.html (giriş gerekmez). Veritabanı: schema.sql > 18. bölüm.
   Saf yardımcılar: js/basvuru.js (testli).
   ========================================================================== */

const basvuruEkrani = { takimId: null, durum: "bekliyor", arama: "", liste: [], form: null, roller: [] };

function basvuruDurumEtiketi(deger) {
  return (BASVURU_DURUMLARI.find((d) => d.deger === deger) || { etiket: deger }).etiket;
}

function basvuruFormKartiHtml(form) {
  const kurulu = Boolean(form);
  const f = form || { acik: false, baslik: "", aciklama: "", alanlar: [], telefon_iste: false, gunluk_sinir: 50 };
  const baglanti = kurulu ? basvuruBaglantisi(location.href, f.anahtar) : "";
  const sirket = kurumAyarlari(durum.takim).tur === "sirket";
  return '<section class="kart basvuru-form-karti">' +
    '<div class="basvuru-form-bas"><h3>Başvuru formu</h3>' +
    (kurulu ? '<span class="rozet ' + (f.acik ? "acik" : "kapali") + '">' + (f.acik ? "Açık: başvuru alıyor" : "Kapalı") + "</span>" : "") + "</div>" +
    (kurulu
      ? '<p class="soluk">Bu bağlantıyı afişe, sosyal medyaya ya da okul grubuna koy. Açan herkes giriş yapmadan başvurabilir; ' +
        "formu paylaşmak kimseyi takıma sokmaz.</p>" +
        '<div class="satir-form basvuru-baglanti"><label class="gizli" for="basvuru-baglanti">Başvuru bağlantısı</label>' +
        '<input id="basvuru-baglanti" type="text" readonly value="' + htmlKacis(baglanti) + '">' +
        '<button class="dugme" type="button" data-eylem="baglanti-kopyala">Kopyala</button>' +
        '<a class="dugme" href="' + htmlKacis(baglanti) + '" target="_blank" rel="noopener">Formu aç</a>' +
        '<button class="dugme" type="button" data-eylem="baglanti-qr">QR kod</button></div>' +
        '<div class="arac-cubugu" style="margin-top:10px">' +
        '<button class="dugme ' + (f.acik ? "" : "ana") + '" type="button" data-eylem="form-ac-kapat">' + (f.acik ? "Formu kapat" : "Formu aç") + "</button>" +
        '<button class="dugme" type="button" data-eylem="baglanti-yenile">Bağlantıyı yenile</button></div>'
      : '<p class="soluk">' + (sirket ? "İş ilanı" : "Yeni üye alımı") + " için herkese açık bir form kur. Bağlantıyı paylaşırsın; gelenler burada listelenir, " +
        "sen kabul edince e-postayla davet edilir. Spam koruması veritabanında: aynı yerden saatte en çok 10, günde en çok senin belirlediğin kadar başvuru.</p>") +
    "<details class=\"basvuru-ayar\"" + (kurulu ? "" : " open") + "><summary>" + (kurulu ? "Formun ayarları" : "Formu kur") + "</summary>" +
    '<form id="basvuru-ayar-formu" novalidate>' +
    '<label class="alan"><span>Başlık</span><input type="text" name="baslik" maxlength="' + BASVURU_SINIRLARI.baslik + '" value="' + htmlKacis(f.baslik) +
    '" placeholder="' + (sirket ? "Ör. Stajyer alımı 2027" : "Ör. 2026-2027 yeni üye alımı") + '"></label>' +
    '<label class="alan"><span>Açıklama</span><textarea name="aciklama" maxlength="' + BASVURU_SINIRLARI.aciklama + '" placeholder="Kimleri arıyorsunuz, ne zaman dönüş yapacaksınız?">' +
    htmlKacis(f.aciklama) + "</textarea></label>" +
    '<label class="alan"><span>Alanlar / pozisyonlar</span><textarea name="alanlar" rows="3" placeholder="Her satıra bir tane: Yazılım, Mekanik, Tasarım…">' +
    htmlKacis((f.alanlar || []).join("\n")) + "</textarea><small>İsteğe bağlı; en çok 12. Başvuran birini seçer.</small></label>" +
    '<div class="alan-izgara"><label class="alan"><span>Günde en çok başvuru</span><input type="number" name="gunluk_sinir" min="1" max="500" step="1" value="' +
    htmlKacis(f.gunluk_sinir) + '"><small>Spam gelirse form bu sayıda durur.</small></label>' +
    '<div class="alan"><span>Telefon</span><label class="satir-secim"><input type="checkbox" name="telefon_iste"' + (f.telefon_iste ? " checked" : "") +
    "> Telefon numarası da sorulsun</label><small>Kişisel veri: gerekmiyorsa kapalı bırak.</small></div></div>" +
    (kurulu ? "" : '<label class="satir-secim" style="margin-bottom:12px"><input type="checkbox" name="acik" checked> Kaydedince form hemen açılsın</label>') +
    '<p class="form-hata" id="basvuru-ayar-hata" role="alert" hidden></p>' +
    '<button class="dugme ana" type="submit">' + (kurulu ? "Ayarları kaydet" : "Formu kur") + "</button></form></details></section>";
}

function basvuruSatiriHtml(b) {
  const iletisim = [
    '<a href="mailto:' + htmlKacis(encodeURIComponent(b.eposta).replace(/%40/g, "@")) + '">' + htmlKacis(b.eposta) + "</a>",
    b.telefon ? '<a href="tel:' + htmlKacis(b.telefon) + '">' + htmlKacis(b.telefon) + "</a>" : "",
    b.okul ? htmlKacis(b.okul) : "",
  ].filter(Boolean).join(" · ");
  const ad = b.ad;
  const id = String(b.id);
  const dugmeler = (b.durum === "bekliyor"
    ? [kayitDugmesi("basvuru-kabul", id, "Kabul et", ad, "ana"), kayitDugmesi("basvuru-red", id, "Reddet", ad)]
    : [b.durum === "kabul" ? kayitDugmesi("basvuru-mesaj", id, "Kabul mesajı", ad) : "", kayitDugmesi("basvuru-beklet", id, "Beklemeye al", ad)])
    .concat([kayitDugmesi("basvuru-not", id, b.yonetici_notu ? "Notu düzenle" : "Not ekle", ad), kayitDugmesi("basvuru-sil", id, "Sil", ad, "tehlike")]);
  return '<li class="basvuru-satir basvuru-' + b.durum + '">' +
    '<div class="basvuru-bas"><h3>' + htmlKacis(ad) + "</h3>" +
    (b.alan ? '<span class="rozet">' + htmlKacis(b.alan) + "</span>" : "") +
    (b.durum !== "bekliyor" ? '<span class="rozet basvuru-durum-rozet">' + htmlKacis(basvuruDurumEtiketi(b.durum)) + "</span>" : "") +
    '<span class="soluk kucuk-yazi basvuru-zaman" title="' + htmlKacis(new Date(b.olusturma).toLocaleString((globalThis.SEYIR_YEREL || "tr-TR"))) + '">' + htmlKacis(gecenSure(b.olusturma)) + "</span></div>" +
    '<p class="basvuru-iletisim">' + iletisim + "</p>" +
    (b.mesaj ? '<p class="basvuru-mesaj">' + htmlKacis(b.mesaj) + "</p>" : "") +
    (b.yonetici_notu ? '<p class="basvuru-not"><b>Not:</b> ' + htmlKacis(b.yonetici_notu) + "</p>" : "") +
    '<div class="basvuru-dugmeler">' + dugmeler.join("") + "</div></li>";
}

function basvuruListesiHtml() {
  const liste = basvuruSuz(basvuruEkrani.liste, basvuruEkrani);
  if (!basvuruEkrani.liste.length) {
    return '<div class="bos"><h3>Henüz başvuru yok</h3>' +
      (basvuruEkrani.form && basvuruEkrani.form.acik ? "Bağlantıyı paylaşınca gelen başvurular burada görünür; yeni başvuruda bildirim gelir."
        : "Formu açıp bağlantıyı paylaşınca gelen başvurular burada görünür.") + "</div>";
  }
  if (!liste.length) return '<div class="bos"><h3>Bu süzgece uyan başvuru yok</h3>Durumu ya da aramayı değiştir.</div>';
  return '<ul class="basvuru-liste">' + liste.map(basvuruSatiriHtml).join("") + "</ul>";
}

function basvuruAracCubuguHtml() {
  const sayi = basvuruSayilari(basvuruEkrani.liste);
  const sekmeler = [{ deger: "bekliyor", etiket: "Bekleyen" }, { deger: "kabul", etiket: "Kabul" }, { deger: "red", etiket: "Red" }, { deger: "", etiket: "Hepsi" }];
  const bekleyenAlanlar = alanDagilimi(basvuruEkrani.liste.filter((b) => b.durum === "bekliyor"));
  return '<div class="arac-cubugu basvuru-arac">' +
    '<div class="gorunum-secimi" role="group" aria-label="Başvuru durumu">' + sekmeler.map((s) =>
      '<button type="button" class="dugme kucuk' + (basvuruEkrani.durum === s.deger ? " secili" : "") + '" data-eylem="basvuru-suz" data-id="' + s.deger +
      '" aria-pressed="' + (basvuruEkrani.durum === s.deger) + '">' + s.etiket + " (" + sayi[s.deger || "hepsi"] + ")</button>").join("") + "</div>" +
    '<label class="gizli" for="basvuru-ara">Başvurularda ara</label>' +
    '<input type="search" id="basvuru-ara" placeholder="Ad, e-posta, okul, alan…" value="' + htmlKacis(basvuruEkrani.arama) + '">' +
    '<button type="button" class="dugme kucuk" data-eylem="basvuru-csv"' + (basvuruEkrani.liste.length ? "" : " disabled") + ">CSV indir</button></div>" +
    (bekleyenAlanlar.length > 1 || (bekleyenAlanlar[0] && bekleyenAlanlar[0].alan !== "Belirtilmemiş")
      ? '<p class="soluk kucuk-yazi basvuru-dagilim">Bekleyenler: ' + bekleyenAlanlar.map((a) => htmlKacis(a.alan) + " " + a.sayi).join(" · ") + "</p>"
      : "");
}

function basvuruListesiniYenile(kok) {
  const yer = kok.querySelector("#basvuru-liste-yeri");
  if (!yer) return;
  const ara = kok.querySelector("#basvuru-ara");
  const odakAramada = document.activeElement === ara;
  const imlec = ara ? ara.selectionStart : 0;
  yer.innerHTML = basvuruAracCubuguHtml() + basvuruListesiHtml();
  const yeniAra = kok.querySelector("#basvuru-ara");
  if (odakAramada && yeniAra) { yeniAra.focus(); yeniAra.setSelectionRange(imlec, imlec); }
}

// Kabul sonrası: başvurana gönderilecek hazır mesaj (kopyala ya da e-posta uygulamasında aç)
function kabulMesajiPenceresi(b, davetEdildi) {
  const pencere = sec("#pencere");
  const metin = kabulMesaji(durum.takim.ad, b.ad, uygulamaAdresi(location.href));
  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML = '<div class="form"><h2 id="pencere-baslik">' + htmlKacis(b.ad) + " kabul edildi</h2>" +
    (davetEdildi ? '<p class="soluk">E-postası davet listesine eklendi. Bu e-postayla hesap açınca takıma tek tıkla katılır.</p>'
      : '<p class="soluk">Davet listesine eklenmedi; istersen Ayarlar → Kişi davet et\'ten sonra ekleyebilirsin.</p>') +
    '<label class="alan" style="margin-top:12px"><span>Ona haber ver</span><textarea id="kabul-metni" rows="6">' + htmlKacis(metin) + "</textarea>" +
    "<small>Seyir e-posta göndermez; metni kopyalayıp WhatsApp'tan gönder ya da e-posta uygulamanda aç.</small></label>" +
    '<div class="form-dugmeler"><button type="button" class="dugme" data-kapat>Kapat</button>' +
    '<button type="button" class="dugme" data-kopyala>Metni kopyala</button>' +
    '<a class="dugme ana" data-eposta href="#">E-postada aç</a></div></div>';
  const metinKutusu = pencere.querySelector("#kabul-metni");
  const epostaBaglantisi = pencere.querySelector("[data-eposta]");
  const baglantiyiGuncelle = () => { epostaBaglantisi.href = mailtoAdresi(b.eposta, durum.takim.ad + " başvurun", metinKutusu.value); };
  baglantiyiGuncelle();
  metinKutusu.oninput = baglantiyiGuncelle;
  pencere.querySelector("[data-kapat]").onclick = () => pencere.close();
  pencere.querySelector("[data-kopyala]").onclick = async () => {
    try { await navigator.clipboard.writeText(metinKutusu.value); bildir("Metin kopyalandı"); }
    catch (hata) { metinKutusu.select(); bildir("Kopyalanamadı; metni seçip kopyala"); }
  };
  if (!pencere.open) pencere.showModal();
  metinKutusu.focus();
}

/* Başvuru bağlantısının QR kodu (js/qr.js, kütüphanesiz): afişe ya da sunuma koymak için.
   Kod her zaman beyaz zemin üstüne siyah çizilir (koyu temada da telefon okusun). */
const QR_PNG_OLCEK = 16; // modül başına piksel: 33 modüllük kod + kenar ≈ 650 px, baskıya yeter

function qrPngIndir(matris, dosyaAdi) {
  const kenar = 4;
  const boyut = (matris.length + kenar * 2) * QR_PNG_OLCEK;
  const tuval = document.createElement("canvas");
  tuval.width = tuval.height = boyut;
  const c = tuval.getContext("2d");
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, boyut, boyut);
  c.fillStyle = "#000000";
  matris.forEach((satir, y) => satir.forEach((koyu, x) => {
    if (koyu) c.fillRect((x + kenar) * QR_PNG_OLCEK, (y + kenar) * QR_PNG_OLCEK, QR_PNG_OLCEK, QR_PNG_OLCEK);
  }));
  return new Promise((coz, reddet) => tuval.toBlob((blob) => {
    if (!blob) return reddet(new Error("PNG yapılamadı"));
    dosyaIndir(dosyaAdi, blob, "image/png");
    coz();
  }, "image/png"));
}

function qrPenceresi(baglanti) {
  const pencere = sec("#pencere");
  const matris = qrOlustur(baglanti);
  const ad = "basvuru-qr-" + kisaDosyaAdi(durum.takim.ad);
  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML = '<div class="form qr-pencere"><h2 id="pencere-baslik">Başvuru formunun QR kodu</h2>' +
    '<div class="qr-kutu">' + qrSvg(matris, { baslik: "Başvuru formunun QR kodu" }) + "</div>" +
    '<p class="qr-baglanti soluk kucuk-yazi">' + htmlKacis(baglanti) + "</p>" +
    '<p class="soluk">Afişe, broşüre ya da sunuma koy; telefon kamerasıyla okutulunca form açılır. ' +
    "Bağlantıyı yenilersen eski QR kod da çalışmaz, yenisini indir.</p>" +
    '<div class="form-dugmeler"><button type="button" class="dugme" data-kapat>Kapat</button>' +
    '<button type="button" class="dugme" data-qr="svg">SVG indir</button>' +
    '<button type="button" class="dugme ana" data-qr="png">PNG indir</button></div></div>';
  pencere.querySelector("[data-kapat]").onclick = () => pencere.close();
  pencere.querySelector('[data-qr="svg"]').onclick = () => {
    dosyaIndir(ad + ".svg", qrSvg(matris, { baslik: durum.takim.ad }), "image/svg+xml");
    bildir("QR kod indirildi (SVG)");
  };
  pencere.querySelector('[data-qr="png"]').onclick = async () => {
    try { await qrPngIndir(matris, ad + ".png"); bildir("QR kod indirildi (PNG)"); } catch (hata) { hataGoster(hata); }
  };
  if (!pencere.open) pencere.showModal();
  pencere.querySelector('[data-qr="png"]').focus();
}

// Dosya adı için: Türkçe harfler sadeleşir, boşluk ve işaretler tireye döner
function kisaDosyaAdi(metin) {
  const tr = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
  return String(metin || "form").toLocaleLowerCase("tr").replace(/[çğıöşü]/g, (h) => tr[h])
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "form";
}

// Kabul: davet listesine eklensin mi, hangi rollerle?
function kabulPenceresi(b, kok) {
  const pencere = sec("#pencere");
  const atanabilir = basvuruEkrani.roller.filter((r) => !r.temel).sort((x, y) => x.ad.localeCompare(y.ad, "tr"));
  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML = '<form class="form" novalidate><h2 id="pencere-baslik">Kabul et: ' + htmlKacis(b.ad) + "</h2>" +
    '<label class="satir-secim basvuru-davet-sec"><input type="checkbox" name="davet" checked> <span><b>' + htmlKacis(b.eposta) +
    "</b> davet listesine eklensin</span></label>" +
    '<p class="soluk kucuk-yazi">Önerilir: bu e-postayla hesap açabilir ve tek tıkla katılır. Kayıt herkese kapalıyken başka yolla hesap açamaz.</p>' +
    (atanabilir.length
      ? '<fieldset class="alan" style="margin-top:12px"><legend>Rolleri (isteğe bağlı)</legend><div class="secenekler">' +
        atanabilir.map((r) => '<label><input type="checkbox" name="rol" value="' + htmlKacis(r.id) + '"> ' + htmlKacis(r.ad) + "</label>").join("") +
        "</div><small>Seçmezsen temel rolle katılır; sonra Ayarlar'dan değiştirebilirsin.</small></fieldset>"
      : "") +
    '<p class="form-hata" role="alert" hidden></p>' +
    '<div class="form-dugmeler"><button type="button" class="dugme" data-kapat>Vazgeç</button>' +
    '<button type="submit" class="dugme ana">Kabul et</button></div></form>';
  const form = pencere.querySelector("form");
  pencere.querySelector("[data-kapat]").onclick = () => pencere.close();
  form.onsubmit = async (olay) => {
    olay.preventDefault();
    const davet = form.elements.davet.checked;
    const roller = [...form.querySelectorAll('input[name="rol"]:checked')].map((k) => k.value);
    const dugme = form.querySelector('[type="submit"]');
    dugme.disabled = true;
    try {
      await durum.oturum.basvuruKarari(b.id, "kabul", davet, davet ? roller : []);
      b.durum = "kabul";
      basvuruListesiniYenile(kok);
      kabulMesajiPenceresi(b, davet);
    } catch (hata) {
      const kutu = form.querySelector(".form-hata");
      kutu.textContent = basvuruHataMetni(hata.message);
      kutu.hidden = false;
      dugme.disabled = false;
    }
  };
  if (!pencere.open) pencere.showModal();
  form.elements.davet.focus();
}

async function basvuruVerileriniOku() {
  // Süresi dolan kararlı başvuruları sil (hiç yeni başvuru gelmese de saklama süresi işlesin). Kurulumda
  // fonksiyon yoksa (eski SQL) liste yine açılır.
  await durum.oturum.basvuruTemizle().catch((hata) => console.warn("Başvuru temizliği çalışmadı:", hata));
  const [form, liste, roller] = await Promise.all([
    durum.oturum.basvuruFormu(durum.takim.id),
    durum.oturum.basvurular(durum.takim.id),
    durum.depo.listele("takim_rolleri", { takim_id: durum.takim.id }).catch(() => []),
  ]);
  Object.assign(basvuruEkrani, { form, liste, roller });
  if (globalThis.seyirKayitlariGordu) globalThis.seyirKayitlariGordu(liste.concat(form ? [form] : []), "basvurular");
}

async function basvurularEkraniCiz(kok) {
  if (durum.depo.tur !== "supabase" || !durum.oturum) {
    kok.innerHTML = '<div class="bos"><h3>Başvuru formu yalnızca bulutta çalışır</h3>' +
      "Uygulama Supabase ile kullanılınca herkese açık bir başvuru formu kurup gelen başvuruları burada değerlendirebilirsin.</div>";
    return;
  }
  if (!durum.takim) return karsilamaCiz(kok);
  if (!durum.yetki || !durum.yetki.yonetici) {
    kok.innerHTML = '<div class="bos"><h3>Yalnızca yöneticiler</h3>Başvuruları takımın yöneticileri görür ve değerlendirir.</div>';
    return;
  }
  if (basvuruEkrani.takimId !== durum.takim.id) {
    Object.assign(basvuruEkrani, { takimId: durum.takim.id, durum: "bekliyor", arama: "", liste: [], form: null, roller: [] });
  }
  try {
    await basvuruVerileriniOku();
  } catch (hata) {
    console.error(hata);
    const kurulmamis = /basvuru|PGRST20[25]|does not exist|schema cache/i.test(hata.message);
    kok.innerHTML = '<p class="form-hata">Başvurular okunamadı: ' + htmlKacis(hata.message) + "</p>" +
      (kurulmamis ? '<p class="soluk">Supabase\'de supabase/guncelleme-basvuru.sql dosyası çalıştırılmamış olabilir (SUPABASE_KURULUM.md).</p>' : "");
    return;
  }

  kok.innerHTML = basvuruFormKartiHtml(basvuruEkrani.form) +
    '<section class="basvuru-gelenler"><h2 class="bolum-baslik">Gelen başvurular</h2><div id="basvuru-liste-yeri"></div></section>';
  basvuruListesiniYenile(kok);

  const bul = (id) => basvuruEkrani.liste.find((b) => String(b.id) === String(id));
  const yenidenCiz = () => basvurularEkraniCiz(kok);

  // Form ayarı kaydı
  const ayarFormu = kok.querySelector("#basvuru-ayar-formu");
  ayarFormu.onsubmit = async (olay) => {
    olay.preventDefault();
    const e = ayarFormu.elements;
    const kutu = kok.querySelector("#basvuru-ayar-hata");
    kutu.hidden = true;
    const sinir = Number(e.gunluk_sinir.value);
    if (!Number.isInteger(sinir) || sinir < 1 || sinir > 500) {
      kutu.textContent = "Günlük sınır 1 ile 500 arasında tam sayı olmalı.";
      kutu.hidden = false;
      return;
    }
    const dugme = ayarFormu.querySelector('[type="submit"]');
    dugme.disabled = true;
    try {
      await durum.oturum.basvuruFormunuKaydet(durum.takim.id, {
        acik: basvuruEkrani.form ? basvuruEkrani.form.acik : e.acik.checked,
        baslik: e.baslik.value, aciklama: e.aciklama.value, alanlar: alanlariAyikla(e.alanlar.value),
        telefon_iste: e.telefon_iste.checked, gunluk_sinir: sinir,
      });
      bildir(basvuruEkrani.form ? "Form ayarları kaydedildi" : "Başvuru formu kuruldu");
      await yenidenCiz();
    } catch (hata) {
      kutu.textContent = basvuruHataMetni(hata.message);
      kutu.hidden = false;
      dugme.disabled = false;
    }
  };

  const ara = () => kok.querySelector("#basvuru-ara");
  kok.oninput = (olay) => {
    if (olay.target === ara()) { basvuruEkrani.arama = olay.target.value; basvuruListesiniYenile(kok); }
  };

  const karar = async (id, deger) => {
    const b = bul(id);
    if (!b) return;
    try {
      await durum.oturum.basvuruKarari(b.id, deger, false, []);
    } catch (hata) {
      // Aynı e-postayla bekleyen başka başvuru varsa geri "bekliyor" yapılamaz (tek bekleyen kuralı)
      if (deger === "bekliyor" && /zaten davet|23505|duplicate/i.test(hata.message)) throw new Error("Bu e-postayla bekleyen başka bir başvuru var.");
      throw hata;
    }
    b.durum = deger;
    basvuruListesiniYenile(kok);
    bildir(deger === "red" ? "Başvuru reddedildi" : "Başvuru beklemeye alındı");
  };

  eylemleriBagla(kok, {
    "baglanti-kopyala": async () => {
      const kutu = kok.querySelector("#basvuru-baglanti");
      try { await navigator.clipboard.writeText(kutu.value); bildir("Bağlantı kopyalandı"); }
      catch (hata) { kutu.select(); bildir("Kopyalanamadı; bağlantıyı seçip kopyala"); }
    },
    "baglanti-qr": () => qrPenceresi(kok.querySelector("#basvuru-baglanti").value),
    "form-ac-kapat": async () => {
      const f = basvuruEkrani.form;
      await durum.oturum.basvuruFormunuKaydet(durum.takim.id, { ...f, acik: !f.acik });
      bildir(f.acik ? "Form kapatıldı: yeni başvuru alınmaz" : "Form açıldı");
      await yenidenCiz();
    },
    "baglanti-yenile": async () => {
      if (!confirm("Yeni bağlantı oluşturulsun mu?\nEski bağlantı hemen çalışmaz olur; paylaştığın yerlerdeki bağlantıyı güncellemen gerekir.")) return;
      await durum.oturum.basvuruAnahtariniYenile(durum.takim.id);
      bildir("Yeni bağlantı hazır");
      await yenidenCiz();
    },
    "basvuru-suz": (deger) => {
      basvuruEkrani.durum = deger || "";
      basvuruListesiniYenile(kok);
    },
    "basvuru-csv": () => {
      const liste = basvuruSuz(basvuruEkrani.liste, basvuruEkrani);
      dosyaIndir("basvurular-" + bugun() + ".csv", basvurularCsv(liste), "text/csv;charset=utf-8");
      bildir("CSV indirildi (" + liste.length + " başvuru). Kişisel veri: yalnızca yöneticilerle paylaş.");
    },
    "basvuru-kabul": (id) => { const b = bul(id); if (b) kabulPenceresi(b, kok); },
    "basvuru-mesaj": (id) => { const b = bul(id); if (b) kabulMesajiPenceresi(b, true); },
    "basvuru-red": (id) => karar(id, "red"),
    "basvuru-beklet": (id) => karar(id, "bekliyor"),
    "basvuru-not": (id) => {
      const b = bul(id);
      if (!b) return;
      formAc({
        baslik: "Not: " + b.ad,
        alanlar: [{ ad: "not", etiket: "Yöneticilere not", tur: "uzun", ipucu: "Yalnızca yöneticiler görür. En çok 1000 karakter." }],
        degerler: { not: b.yonetici_notu || "" },
        kaydet: async (d) => {
          await durum.oturum.basvuruNotu(b.id, d.not);
          b.yonetici_notu = d.not.slice(0, 1000);
          basvuruListesiniYenile(kok);
        },
      });
    },
    "basvuru-sil": async (id) => {
      const b = bul(id);
      if (!b || !confirm("“" + b.ad + "” başvurusu silinsin mi? Geri alınamaz.")) return;
      await durum.oturum.basvuruSil(b.id);
      basvuruEkrani.liste = basvuruEkrani.liste.filter((x) => x !== b);
      basvuruListesiniYenile(kok);
      bildir("Başvuru silindi");
    },
  });
}

ekranKaydet("basvurular", {
  baslik: "Başvurular",
  kisaAd: "Başvurular",
  simge: "M9 12h6M9 16h6M8 3h8l1 3H7l1-3ZM6 6h12v15H6z",
  yalnizcaBulut: true,
  yalnizcaYonetici: true,
  ciz: basvurularEkraniCiz,
  sifirla: () => { basvuruEkrani.durum = "bekliyor"; basvuruEkrani.arama = ""; },
});
