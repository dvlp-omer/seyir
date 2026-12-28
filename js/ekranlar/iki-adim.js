/* ==========================================================================
   EKRAN PARÇALARI: İki adımlı giriş (yalnızca Supabase kullanılırken)
   --------------------------------------------------------------------------
     ikinciAdimEkraniCiz    : şifreden sonra 6 haneli kod (ya da kurtarma kodu)
     ikiAdimKartiniDoldur   : Ayarlar > İki adımlı giriş kartı
     ikiAdimAcPenceresi     : QR kod + ilk kod, sonra kurtarma kodları
   Kodu Supabase doğrular. Kod girilmeden veriye ulaşılmasını VERİTABANI engeller
   (schema.sql > 20. bölüm); bu dosya yalnızca soruyu sorar.
   ========================================================================== */

function altiHaneliMi(kod) {
  return /^\d{6}$/.test(String(kod || "").replace(/\s/g, ""));
}

function kodAlaniHtml(ad = "kod") {
  return '<label class="alan"><span>6 haneli kod</span><input type="text" name="' + ad + '" class="kod-kutu" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label>';
}

/* Formu bağlar: gönderirken düğmeyi kilitler, hatayı formda gösterir. */
function kodFormuBagla(form, denetle, gonder) {
  const mesaj = form.querySelector(".form-hata");
  const dugme = form.querySelector('button[type="submit"]');
  form.onsubmit = async (olay) => {
    olay.preventDefault();
    const goster = (metin) => { mesaj.textContent = metin; mesaj.hidden = false; };
    const kod = form.elements.kod.value.trim();
    mesaj.hidden = true;
    if (!denetle(kod)) return goster(form.elements.kod.inputMode === "numeric" ? "Kod 6 rakamdan oluşur." : "Kurtarma kodunu yaz.");
    dugme.disabled = true;
    try {
      await gonder(kod);
    } catch (hata) {
      console.error(hata);
      goster(hata.message);
      form.elements.kod.select();
    } finally {
      dugme.disabled = false;
    }
  };
}

/* ---------- Girişte: ikinci adım ---------- */

function ikinciAdimEkraniCiz(kok, kurtarma = false) {
  const kullanici = durum.oturum.kullanici();
  kok.innerHTML =
    '<form class="kart giris-kart" id="ikinci-adim-formu" novalidate>' +
    "<h2>" + (kurtarma ? "Kurtarma kodu" : "İkinci adım") + "</h2>" +
    '<p class="soluk" style="margin:6px 0 16px">' + (kurtarma
      ? "İki adımlı girişi açarken sakladığın kodlardan birini yaz. İki adımlı giriş kapanır; sonra Ayarlar'dan yeniden açabilirsin."
      : "Telefonundaki doğrulama uygulamasında görünen kodu yaz.") + "</p>" +
    '<p class="soluk kucuk-yazi">Hesap: <b data-cevirme>' + htmlKacis(kullanici ? kullanici.email : "") + "</b></p>" +
    (kurtarma
      ? '<label class="alan"><span>Kurtarma kodu</span><input type="text" name="kod" class="kod-kutu" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="20" required></label>'
      : kodAlaniHtml()) +
    '<p class="form-hata" role="alert" hidden></p>' +
    '<div class="form-dugmeler" style="justify-content:flex-start">' +
    '<button type="submit" class="dugme ana">' + (kurtarma ? "Kodu kullan" : "Doğrula") + "</button>" +
    '<button type="button" class="dugme" data-cikis>Çıkış yap</button></div>' +
    '<p style="margin-top:14px"><button type="button" class="baglanti-dugme" data-degis>' +
    (kurtarma ? "Uygulamadaki kodu gireceğim" : "Telefonum yanımda değil, kurtarma kodu kullan") + "</button></p></form>";

  const form = sec("#ikinci-adim-formu");
  form.elements.kod.focus();
  form.querySelector("[data-degis]").onclick = () => ikinciAdimEkraniCiz(kok, !kurtarma);
  form.querySelector("[data-cikis]").onclick = async () => {
    durum.sifreYenileme = false;
    await durum.oturum.cikisYap();
    await yenile();
  };
  kodFormuBagla(form, kurtarma ? Boolean : altiHaneliMi, async (kod) => {
    if (kurtarma) await durum.oturum.kurtarmaKoduKullan(kod);
    else await durum.oturum.koduDogrula(kod);
    await giristenSonra();
    if (kurtarma) bildir("İki adımlı giriş kapatıldı. Ayarlar'dan yeniden açabilirsin.");
  });
}

/* ---------- Ayarlar kartı ---------- */

async function ikiAdimKartiniDoldur(kart) {
  const icerik = kart.querySelector(".iki-adim-icerik");
  let bilgi;
  try {
    bilgi = await durum.oturum.ikiAdimDurumu();
  } catch (hata) {
    console.warn("İki adımlı giriş okunamadı:", hata);
    icerik.innerHTML = '<p class="soluk">' + (/could not find the function/i.test(hata.message)
      ? "Bu özellik için veritabanı güncellenmeli: supabase/guncelleme-iki-adim.sql"
      : "Şu an okunamadı. Sayfayı yenileyip yeniden dene.") + "</p>";
    return;
  }
  const tazele = () => ikiAdimKartiniDoldur(kart);
  icerik.innerHTML = bilgi.acik
    ? '<p><span class="rozet asama-anlasildi">Etkin</span></p><p>Girişte şifreden sonra telefonundaki kod sorulur.</p>' +
      (bilgi.kalanKod
        ? "<p>Kalan kurtarma kodu: <b>" + bilgi.kalanKod + "</b></p>"
        : '<p class="form-hata" role="alert">Kurtarma kodun yok. Telefonunu kaybedersen hesabına giremezsin; şimdi kod üret.</p>') +
      '<p style="display:flex;flex-wrap:wrap;gap:8px"><button class="dugme" data-iki="kodlar">Yeni kurtarma kodları</button> ' +
      '<button class="dugme" data-iki="kapat">İki adımlı girişi kapat</button></p>'
    : "<p>Şifreni bilen biri bile telefonundaki kod olmadan hesabına giremez. " +
      "Google Authenticator gibi ücretsiz bir doğrulama uygulaması gerekir.</p>" +
      '<p><button class="dugme ana" data-iki="ac">İki adımlı girişi aç</button></p>';
  const bagla = (ad, islev) => {
    const dugme = icerik.querySelector('[data-iki="' + ad + '"]');
    if (dugme) dugme.onclick = async () => {
      dugme.disabled = true;
      try { await islev(); } catch (hata) { hataGoster(hata); } finally { dugme.disabled = false; }
    };
  };
  bagla("ac", () => ikiAdimAcPenceresi(tazele));
  bagla("kodlar", () => ikiAdimKodPenceresi("Yeni kurtarma kodları", "Eski kurtarma kodların geçersiz olur.", "Kodları üret", async (kod) => {
    await durum.oturum.koduDogrula(kod);
    kurtarmaKodlariniGoster(await durum.oturum.kurtarmaKodlariUret());
    await tazele();
  }));
  bagla("kapat", () => ikiAdimKodPenceresi("İki adımlı girişi kapat", "Hesabın yalnızca şifreyle korunur. Kurtarma kodların da geçersiz olur.", "Kapat", async (kod) => {
    await durum.oturum.ikiAdimKapat(kod);
    sec("#pencere").close();
    bildir("İki adımlı giriş kapatıldı");
    await tazele();
  }));
}

// Kodu soran küçük pencere (kapatma ve yeni kurtarma kodu için: açık kalmış bir ekranı kullanan başkası yapamasın)
function ikiAdimKodPenceresi(baslik, aciklama, dugme, gonder) {
  const pencere = sec("#pencere");
  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML = '<form class="form" novalidate><h2 id="pencere-baslik">' + baslik + "</h2><p>" + aciklama + "</p>" + kodAlaniHtml() +
    '<p class="form-hata" role="alert" hidden></p><div class="form-dugmeler">' +
    '<button type="button" class="dugme" data-kapat>Vazgeç</button><button type="submit" class="dugme ana">' + dugme + "</button></div></form>";
  const form = pencere.querySelector("form");
  form.querySelector("[data-kapat]").onclick = () => pencere.close();
  kodFormuBagla(form, altiHaneliMi, gonder);
  if (!pencere.open) pencere.showModal();
  form.elements.kod.focus();
}

async function ikiAdimAcPenceresi(tamam) {
  const kurulum = await durum.oturum.ikiAdimKur();
  const pencere = sec("#pencere");
  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML = '<form class="form" novalidate><h2 id="pencere-baslik">İki adımlı girişi aç</h2>' +
    "<p>1. Doğrulama uygulamanda yeni hesap ekle ve bu kodu okut.</p>" +
    '<div class="qr-kutu iki-adim-qr">' + qrSvg(qrOlustur(kurulum.adres), { baslik: "Doğrulama uygulaması için QR kod" }) + "</div>" +
    "<details><summary>QR kodu okutamıyorum</summary><p>Uygulamaya bu anahtarı elle yaz:</p>" +
    '<p class="gizli-anahtar" data-cevirme>' + htmlKacis(kurulum.gizli.replace(/(.{4})(?=.)/g, "$1 ")) + "</p></details>" +
    "<p>2. Uygulamada görünen kodu yaz.</p>" + kodAlaniHtml() +
    '<p class="form-hata" role="alert" hidden></p><div class="form-dugmeler">' +
    '<button type="button" class="dugme" data-kapat>Vazgeç</button><button type="submit" class="dugme ana">Doğrula ve aç</button></div></form>';
  const form = pencere.querySelector("form");
  form.querySelector("[data-kapat]").onclick = () => pencere.close();
  kodFormuBagla(form, altiHaneliMi, async (kod) => {
    await durum.oturum.koduDogrula(kod, kurulum.id);
    try {
      kurtarmaKodlariniGoster(await durum.oturum.kurtarmaKodlariUret());
    } catch (hata) { // iki adım açıldı; kart "kurtarma kodun yok" diye uyarır
      console.error(hata);
      pencere.close();
      bildir("İki adımlı giriş açıldı ama kurtarma kodları üretilemedi. Karttan yeniden dene.");
    }
    await tamam();
  });
  if (!pencere.open) pencere.showModal();
  form.elements.kod.focus();
}

function kurtarmaKodlariniGoster(kodlar) {
  const pencere = sec("#pencere");
  pencere.innerHTML = '<div class="form"><h2 id="pencere-baslik">Kurtarma kodların</h2>' +
    "<p><b>Bu kodlar bir daha gösterilmez.</b> Telefonunu kaybedersen hesabına bunlardan biriyle dönersin. Telefonundan ayrı bir yerde sakla.</p>" +
    '<ul class="kurtarma-kodlari" data-cevirme>' + kodlar.map((k) => "<li>" + htmlKacis(k) + "</li>").join("") + "</ul>" +
    '<label class="hatirla"><input type="checkbox" data-sakladim> Kodları sakladım</label>' +
    '<div class="form-dugmeler"><button type="button" class="dugme" data-indir>İndir (.txt)</button>' +
    '<button type="button" class="dugme ana" data-kapat disabled>Bitti</button></div></div>';
  pencere.querySelector("[data-indir]").onclick = () => {
    dosyaIndir("seyir-kurtarma-kodlari.txt", "Seyir\r\n\r\n" + kodlar.join("\r\n") + "\r\n", "text/plain;charset=utf-8");
    bildir("Kurtarma kodları indirildi");
  };
  const bitti = pencere.querySelector("[data-kapat]");
  pencere.querySelector("[data-sakladim]").onchange = (olay) => { bitti.disabled = !olay.target.checked; };
  bitti.onclick = () => pencere.close();
  if (!pencere.open) pencere.showModal();
  pencere.querySelector("[data-indir]").focus();
}
