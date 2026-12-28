/* ==========================================================================
   EKRAN: Ayarlar
   - Görünüm: açık / koyu / cihaza uy (js/tema.js)
   - Yedekleme: bütün veriyi JSON dosyasına indir, dosyadan geri yükle (js/yedek.js)
   - Veri deposu: verinin nerede durduğu; Supabase kullanılıyorsa hesap ve çıkış
   ========================================================================== */

const YEDEK_DOSYA_SINIRI = 5 * 1024 * 1024; // 5 MB

// İçeriği dosya olarak indirir: bellekte bir dosya (Blob) oluşturur ve
// görünmez bir bağlantıya tıklar. Sunucu gerekmez.
// icerik: metin ya da bayt dizisi (Word dosyası için). tur: dosyanın türü (MIME).
function dosyaIndir(dosyaAdi, icerik, tur = "application/json") {
  const adres = URL.createObjectURL(new Blob([icerik], { type: tur }));
  const baglanti = document.createElement("a");
  baglanti.href = adres;
  baglanti.download = dosyaAdi;
  document.body.appendChild(baglanti);
  baglanti.click();
  baglanti.remove();
  URL.revokeObjectURL(adres);
}

async function yedekIndir() {
  const yedek = await yedekOlustur(durum.depo);
  const adet = KOLEKSIYONLAR.reduce((toplam, k) => toplam + yedek.veriler[k].length, 0);
  dosyaIndir("seyir-yedek-" + bugun() + ".json", JSON.stringify(yedek, null, 2));
  bildir("Yedek indirildi (" + adet + " kayıt)");
}

// Seçilen dosyayı okur, denetler, onay alır ve depoya ekler.
async function yedektenYukle(dosya) {
  if (dosya.size > YEDEK_DOSYA_SINIRI) throw new Error("Dosya çok büyük (en çok 5 MB).");

  const sonuc = yedekCoz(await dosya.text());
  if (!sonuc.gecerli) throw new Error(sonuc.hata);
  if (sonuc.toplam === 0) throw new Error("Dosyada hiç kayıt yok.");

  const onay = confirm(
    "Dosyada " + sonuc.sayilar.takimlar + " takım ve toplam " + sonuc.toplam + " kayıt var.\n\n" +
    "İçe aktarılsın mı? Var olan kayıtların hiçbiri değiştirilmez ya da silinmez; yalnızca eksik olanlar eklenir.");
  if (!onay) return;

  const { eklenen, atlanan, alinmayan } = await yedekYukle(durum.depo, sonuc.veriler);
  await takimlariYukle();
  await yenile();
  bildir(eklenen + " kayıt eklendi" + (atlanan ? ", " + atlanan + " kayıt zaten vardı" : "") +
    (alinmayan ? ", " + alinmayan + " talep alınmadı" : ""));
}

/* ---------- Erişim (yalnızca Supabase) ----------
   Hesap açmak davetlidir (schema.sql > bölüm 5). Yönetici burada davet
   listesini yönetir. Asıl denetim veritabanındadır; bu kart yalnızca arayüzdür:
   yönetici olmayan biri listeyi açmaya çalışsa da veritabanı boş döner. */
async function erisimKartiniDoldur(kart) {
  const icerik = kart.querySelector(".erisim-icerik");
  let rol;
  try {
    rol = await durum.oturum.rolum();
  } catch (hata) {
    icerik.innerHTML = '<p class="soluk">Rol bilgisi alınamadı: ' + htmlKacis(hata.message) +
      "</p><p class=\"soluk kucuk-yazi\">Veritabanına schema.sql'in son hâli uygulanmamış olabilir (SUPABASE_KURULUM.md).</p>";
    return;
  }
  if (rol !== "yonetici") {
    icerik.innerHTML = "<p>Hesabın: <b>kullanıcı</b>.</p><p class=\"soluk kucuk-yazi\">Her takım ve şirket ayrıdır: yalnızca üyesi olduğun kurumların verisini görürsün. " +
      "Yeni birini kurumuna eklemek için yöneticisi Ayarlar > Kişi davet et bölümünden e-postayla davet eder; " +
      "ya da kişi hesabını açtıktan sonra davet koduyla katılır.</p>";
    return;
  }

  // Kayıt ayarı (13. bölüm). Güncelleme çalıştırılmamışsa yalnızca eski davet listesi görünür.
  let platform = null;
  try { platform = await durum.oturum.platformAyarlari(); } catch (hata) { console.warn("Kayıt ayarı okunamadı:", hata); }
  const davetler = await durum.oturum.davetleriListele();
  const takimAdi = (id) => { const t = durum.takimlar.find((x) => x.id === id); return t ? t.ad : ""; };
  const kayitAcik = Boolean(platform && platform.kayit_acik);
  icerik.innerHTML =
    "<p>Hesabın: <b>Kurulum yöneticisi</b>. Kimlerin hesap açabileceğini sen belirlersin; takımların içindeki yetkiler ise her kurumun kendi yöneticisindedir.</p>" +
    (platform
      ? '<fieldset class="alan" style="margin-top:10px"><legend>Hesap açma</legend><div class="secenekler" id="kayit-secimi">' +
        '<label><input type="radio" name="kayit" value="kapali"' + (kayitAcik ? "" : " checked") + "> Yalnızca davetle</label>" +
        '<label><input type="radio" name="kayit" value="acik"' + (kayitAcik ? " checked" : "") + "> Herkes hesap açıp kendi kurumunu kurabilsin</label>" +
        "</div><small>" + (kayitAcik
          ? "Kayıt açık: herkes hesap açar ve kendi takımını / şirketini kurar. Kurumlar birbirini göremez. Hesap başına en çok " + platform.takim_siniri + " kurum kurulabilir."
          : "Kayıt davetli: aşağıdaki listedeki ya da bir kurumun davet ettiği e-postalar hesap açabilir.") +
        "</small>" +
        '<p class="bilgi-kutusu kucuk-yazi" style="margin-top:8px"><b>Kaydı açmadan önce</b> Supabase panelinde Authentication → Sign In / Providers → Email altında ' +
        "“Confirm email” açık olsun: yoksa biri başkasının e-postasıyla hesap açıp ona gelen daveti alabilir.</p></fieldset>"
      : '<p class="soluk kucuk-yazi">Kaydı herkese açmak ve kurum davetleri için Supabase\'de supabase/guncelleme-kurumlar.sql dosyasını bir kez çalıştır.</p>') +
    '<h4 style="margin-top:14px">Kurulum davet listesi</h4>' +
    '<p class="soluk kucuk-yazi">Kayıt davetliyken bu e-postalar hesap açabilir (bir kuruma bağlamak istersen aşağıdaki kutuyu işaretle).</p>' +
    '<form class="satir-form" id="davet-formu" novalidate style="margin:12px 0 6px">' +
    '<label class="gizli" for="davet-eposta">Davet edilecek e-posta</label>' +
    '<input id="davet-eposta" type="email" placeholder="ornek@ornek.com" maxlength="254" autocomplete="off">' +
    '<button class="dugme ana" type="submit">Davet et</button></form>' +
    (durum.takim
      ? '<label class="kucuk-yazi" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="davet-takim" checked> ' +
        "Hesabını açınca “" + htmlKacis(durum.takim.ad) + "” takımına da üye olsun</label>"
      : "") +
    '<p class="form-hata" id="davet-hata" role="alert" hidden></p>' +
    (davetler.length
      ? '<ul class="davet-liste">' + davetler.map((d) =>
          "<li><span>" + htmlKacis(d.eposta) +
          '<span class="soluk kucuk-yazi">' + (d.kullanildi ? "hesap açıldı" : "bekliyor") +
          (d.takim_id && takimAdi(d.takim_id) ? " · " + htmlKacis(takimAdi(d.takim_id)) : "") + "</span></span>" +
          '<button class="dugme kucuk tehlike" type="button" data-davet-sil="' + htmlKacis(d.eposta) + '" aria-label="Davetten çıkar: ' +
          htmlKacis(d.eposta) + '">Çıkar</button></li>').join("") + "</ul>"
      : '<p class="soluk kucuk-yazi" style="margin-top:8px">Davet listesi boş.</p>') +
    '<p class="soluk kucuk-yazi" style="margin-top:8px">Listeden çıkarmak, açılmış hesabı silmez; hesabı Supabase panelinden ' +
    "(Authentication → Users) silebilirsin. Bir hesabı takımdan o takımın yöneticisi çıkarır (Ayarlar > Roller ve yetkiler).</p>";

  const kayitSecimi = icerik.querySelector("#kayit-secimi");
  if (kayitSecimi) {
    kayitSecimi.onchange = async (olay) => {
      const acik = olay.target.value === "acik";
      if (acik && !confirm("Kayıt herkese açılsın mı?\nBundan sonra herkes hesap açıp kendi takımını ya da şirketini kurabilir. " +
        "Kurumlar birbirinin verisini göremez.")) {
        olay.target.checked = false;
        icerik.querySelector('[name="kayit"][value="kapali"]').checked = true;
        return;
      }
      try {
        await durum.oturum.platformAyarla({ kayit_acik: acik });
        bildir(acik ? "Kayıt herkese açıldı" : "Kayıt yalnızca davetle");
      } catch (hata) {
        hataGoster(hata);
      }
      await erisimKartiniDoldur(kart);
    };
  }

  const hataKutusu = icerik.querySelector("#davet-hata");
  icerik.querySelector("#davet-formu").onsubmit = async (olay) => {
    olay.preventDefault();
    hataKutusu.hidden = true;
    const takimKutusu = icerik.querySelector("#davet-takim");
    try {
      const eposta = await durum.oturum.davetEkle(icerik.querySelector("#davet-eposta").value,
        takimKutusu && takimKutusu.checked ? durum.takim.id : null);
      bildir(eposta + " davet listesine eklendi. Artık bu e-postayla hesap açabilir.");
      await erisimKartiniDoldur(kart);
    } catch (hata) {
      hataKutusu.textContent = hata.message;
      hataKutusu.hidden = false;
    }
  };
  icerik.onclick = async (olay) => {
    const dugme = olay.target.closest("[data-davet-sil]");
    if (!dugme) return;
    const eposta = dugme.dataset.davetSil;
    if (!confirm(eposta + " davet listesinden çıkarılsın mı?")) return;
    try {
      await durum.oturum.davetSil(eposta);
      bildir("Davet kaldırıldı");
      await erisimKartiniDoldur(kart);
    } catch (hata) {
      hataGoster(hata);
    }
  };
}

/* ---------- Kurum (js/kurum.js) ----------
   Kurum türü (paket), logo, ana renk ve ilk tutanağın bilgileri. Ayarlar takım
   kaydının "ayarlar" alanına yazılır; kaydedilince uygulamaya hemen uygulanır
   (js/uygulama.js > kurumuUygula). Şimdilik takımdaki herkes değiştirebilir;
   "yalnızca yönetici" kuralı roller ve yetkiler projesinde gelir (tasarım belgesi). */
const LOGO_PIKSEL = 160;

// Seçilen resmi küçültüp PNG (çok büyükse WebP) data URL'ye çevirir. SVG kabul edilmez.
async function logoHazirla(dosya) {
  if (!/^image\/(png|jpeg|webp)$/.test(dosya.type)) throw new Error("Logo PNG, JPEG ya da WebP olmalı.");
  const resim = await createImageBitmap(dosya);
  const { en, boy } = logoOlcusu(resim.width, resim.height, LOGO_PIKSEL);
  const tuval = document.createElement("canvas");
  tuval.width = en;
  tuval.height = boy;
  tuval.getContext("2d").drawImage(resim, 0, 0, en, boy);
  resim.close();
  for (const [tur, kalite] of [["image/png"], ["image/webp", 0.9], ["image/jpeg", 0.85]]) {
    const adres = tuval.toDataURL(tur, kalite);
    if (adres.startsWith("data:" + tur) && adres.length <= LOGO_EN_BUYUK) return adres;
  }
  throw new Error("Logo küçültüldüğü hâlde çok büyük kaldı; daha sade bir resim dene.");
}

function kurumKartiHtml() {
  const ayar = kurumAyarlari(durum.takim);
  const oneri = tutanakVarsayilani(kurumAyarlari({}), durum.takim.ad); // boş bırakılırsa kullanılacak değerler
  const tutanakAlani = (ad, etiket, ipucu) =>
    '<label class="alan"><span>' + etiket + '</span><input type="text" data-tutanak="' + ad + '" maxlength="300" value="' +
    htmlKacis(ayar.tutanak[ad]) + '" placeholder="' + htmlKacis(oneri[ad] || "") + '">' + (ipucu ? "<small>" + ipucu + "</small>" : "") + "</label>";
  return '<section class="kart kurum-karti" id="kurum-karti"><h3>Kurum</h3>' +
    '<p class="soluk kucuk-yazi">“' + htmlKacis(durum.takim.ad) + "” için görünüm ve resmî bilgiler. Takımdaki herkes aynı ayarları görür.</p>" +
    '<form id="kurum-formu" novalidate>' +
    '<fieldset class="alan"><legend>Kurum türü</legend><div class="secenekler">' +
    KURUM_TURLERI.map((t) => '<label><input type="radio" name="kurum-tur" value="' + t.deger + '"' + (t.deger === ayar.tur ? " checked" : "") + "> " + t.etiket + "</label>").join("") +
    "</div><small>Sözcükleri (Takım / Ekip, Üye / Çalışan) ve başlangıçta açık bölümleri belirler. Tür değişince menüdeki bölümler o türün başlangıç hâline döner.</small></fieldset>" +

    '<div class="kurum-gorunum">' +
    '<div class="alan"><span>Logo</span><div class="kurum-logo-satir">' +
    '<span class="kurum-logo-onizleme" id="kurum-logo-onizleme">' + (ayar.logo ? '<img src="' + ayar.logo + '" alt="Kurum logosu">' : '<span class="soluk kucuk-yazi">Logo yok</span>') + "</span>" +
    '<button type="button" class="dugme" data-kurum="logo-sec">Logo yükle…</button>' +
    '<button type="button" class="dugme" data-kurum="logo-kaldir"' + (ayar.logo ? "" : " hidden") + ">Kaldır</button>" +
    '<input type="file" id="kurum-logo-dosya" accept="image/png,image/jpeg,image/webp" hidden></div>' +
    "<small>PNG, JPEG ya da WebP. Kare ya da yatay logo en iyi görünür; " + LOGO_PIKSEL + " piksele küçültülür.</small></div>" +
    '<div class="alan"><label for="kurum-renk">Ana renk</label><div class="kurum-logo-satir">' +
    '<input type="color" id="kurum-renk" value="' + ayar.renk + '">' +
    '<button type="button" class="dugme" data-kurum="renk-sifirla">Varsayılan renk</button></div>' +
    "<small>Düğmeler ve vurgular bu renkte olur. Yazı okunmazsa renk biraz koyulaştırılır.</small></div>" +
    "</div>" +

    '<details class="kurum-tutanak"><summary>Tutanak bilgileri (ilk tutanakta kullanılır)</summary>' +
    '<p class="soluk kucuk-yazi">Boş bırakılan alan için soluk yazılan öneri kullanılır. Sonraki tutanaklar bir öncekinden devam eder.</p>' +
    '<div class="alan-izgara">' +
    tutanakAlani("kurum", "Üst başlık (kurum adı)") +
    tutanakAlani("alt_baslik", "Alt başlık") +
    tutanakAlani("numara_kalibi", "Numara kalıbı", "{yil} yerine yıl yazılır; sondaki sayı her tutanakta bir artar.") +
    tutanakAlani("ek_etiket", "Ek bilgi etiketi", "İsteğe bağlı, ör. “Seminer/Buluşma”.") +
    tutanakAlani("alt_bilgi", "Alt bilgi") +
    tutanakAlani("sayfa_altligi", "Sayfa altlığı") +
    "</div></details>" +
    '<p class="form-hata" id="kurum-hata" role="alert" hidden></p>' +
    '<p><button type="submit" class="dugme ana">Kurum ayarlarını kaydet</button></p>' +
    "</form></section>";
}

function kurumKartiniBagla() {
  const form = sec("#kurum-formu");
  if (!form) return;
  let logo = kurumAyarlari(durum.takim).logo;
  const hata = sec("#kurum-hata");
  const hataGosterKurum = (mesaj) => { hata.textContent = mesaj; hata.hidden = !mesaj; };
  const logoCiz = () => {
    sec("#kurum-logo-onizleme").innerHTML = logo ? '<img src="' + logo + '" alt="Kurum logosu">' : '<span class="soluk kucuk-yazi">Logo yok</span>';
    form.querySelector('[data-kurum="logo-kaldir"]').hidden = !logo;
  };
  const dosya = sec("#kurum-logo-dosya");
  dosya.onchange = async () => {
    const secilen = dosya.files[0];
    dosya.value = "";
    if (!secilen) return;
    try {
      logo = await logoHazirla(secilen);
      hataGosterKurum("");
      logoCiz();
    } catch (e) {
      hataGosterKurum(e.message);
    }
  };
  form.onclick = (olay) => {
    const dugme = olay.target.closest("[data-kurum]");
    if (!dugme) return;
    const is = dugme.dataset.kurum;
    if (is === "logo-sec") dosya.click();
    if (is === "logo-kaldir") { logo = ""; logoCiz(); }
    if (is === "renk-sifirla") sec("#kurum-renk").value = VARSAYILAN_RENK;
  };
  form.onsubmit = async (olay) => {
    olay.preventDefault();
    const tutanak = {};
    for (const kutu of form.querySelectorAll("[data-tutanak]")) tutanak[kutu.dataset.tutanak] = kutu.value;
    const secilenTur = form.querySelector('[name="kurum-tur"]:checked');
    const ayarlar = kurumAyarlariniBirlestir(durum.takim.ayarlar, {
      tur: secilenTur ? secilenTur.value : undefined, logo, renk: sec("#kurum-renk").value, tutanak,
    });
    try {
      await durum.depo.guncelle("takimlar", durum.takim.id, { ayarlar });
      await takimlariYukle(); // kurumuUygula() burada çalışır
      bildir("Kurum ayarları kaydedildi");
      await yenile();
    } catch (e) {
      console.error(e);
      hataGosterKurum(/ayarlar/.test(e.message)
        ? "Kaydedilemedi: veritabanında kurum ayarları alanı yok. Supabase'de supabase/guncelleme-kurum.sql dosyasını bir kez çalıştır."
        : "Kaydedilemedi: " + e.message);
    }
  };
}

/* ---------- Menüdeki bölümler (js/kurum.js > kapali_sekmeler) ----------
   Yönetici kullanılmayan bölümü menüden kaldırır. Kayıt silinmez; açılınca geri gelir. */
const BOLUM_ACIKLAMALARI = {
  raporlar: "Aylık ekip raporu ve müşteriye gidecek PDF",
  gorevler: "Kim, neyi, ne zamana kadar yapacak",
  projeler: "İşleri proje proje topla, ilerlemeyi gör",
  tarihler: "Kaçırılmaması gereken günlere geri sayım",
  takvim: "Toplantılar, tarihler ve izinler tek ayda",
  toplantilar: "Gündem, katılanlar ve alınan kararlar",
  tutanaklar: "Numaralı, imzalı resmî toplantı belgesi",
  etkinlikler: "Etkinlik planı ve katılanlar",
  kisiler: "Telefon ve e-posta rehberi",
  mesajlar: "WhatsApp için hazır mesajlar ve listeler",
  duyuru: "Gruba yapıştırılacak duyuru metni",
  paydaslar: "Görüşmeler, tutarlar ve sıradaki adım",
  butce: "Gelir, gider ve kalan para",
  talepler: "Harcama ve izin istekleri, onaylar",
  malzemeler: "Eldeki eşya, kimde ve kaç tane",
  basvurular: "Herkese açık başvuru formu ve gelenler",
  gecmis: "Kim, neyi, ne zaman değiştirdi",
};

function bolumlerKartiHtml() {
  const ayar = kurumAyarlari(durum.takim);
  const gruplar = MENU_GRUPLARI
    .map((g) => ({ baslik: g.sozAnahtari ? soz(ayar, g.sozAnahtari) : g.baslik || "Genel", ekranlar: g.ekranlar.filter((ad) => ekranMenudeMi(ad) && !KAPATILAMAZ.includes(ad)) }))
    .filter((g) => g.ekranlar.length);
  return '<section class="kart bolumler-karti" id="bolumler-karti"><h3 tabindex="-1">Menüdeki bölümler</h3>' +
    '<p class="soluk kucuk-yazi">Kullanmadıklarının işaretini kaldır; menüden ve aramadan kalkar. Kayıtları silinmez, yeniden açınca geri gelir.</p>' +
    '<form id="bolumler-formu">' +
    '<p class="bolum-hazir"><button type="button" class="dugme kucuk" data-hazir="sade">Sade menü</button>' +
    '<button type="button" class="dugme kucuk" data-hazir="hepsi">Hepsini seç</button></p>' +
    '<div class="bolum-gruplari">' + gruplar.map((g) =>
      "<fieldset><legend>" + htmlKacis(g.baslik) + "</legend>" + g.ekranlar.map((ad) =>
        '<label class="bolum-secim"><input type="checkbox" data-bolum="' + ad + '"' + (sekmeAcikMi(ayar, ad) ? " checked" : "") + "><span><b data-ceviri-baglam=\"menu\">" +
        htmlKacis(ekranMetni(ad, "kisaAd")) + "</b><small>" + BOLUM_ACIKLAMALARI[ad] + "</small></span></label>").join("") + "</fieldset>").join("") + "</div>" +
    '<p class="form-hata" id="bolumler-hata" role="alert" hidden></p>' +
    '<p><button type="submit" class="dugme ana">Bölümleri kaydet</button></p></form></section>';
}

function bolumlerKartiniBagla() {
  const form = sec("#bolumler-formu");
  if (!form) return;
  const kutular = [...form.querySelectorAll("[data-bolum]")];
  form.onclick = (olay) => {
    const hazir = olay.target.closest("[data-hazir]");
    if (!hazir) return;
    const kapali = hazir.dataset.hazir === "sade" ? SADE_KAPALI_SEKMELER[kurumAyarlari(durum.takim).tur] : [];
    for (const kutu of kutular) kutu.checked = !kapali.includes(kutu.dataset.bolum);
  };
  form.onsubmit = async (olay) => {
    olay.preventDefault();
    const gosterilen = kutular.map((k) => k.dataset.bolum);
    const kapali = [
      ...kutular.filter((k) => !k.checked).map((k) => k.dataset.bolum),
      // Burada görünmeyen (ör. yalnızca bulutta olan) kapalı bölümün ayarı kaybolmasın
      ...kurumAyarlari(durum.takim).kapali_sekmeler.filter((ad) => !gosterilen.includes(ad)),
    ];
    try {
      await durum.depo.guncelle("takimlar", durum.takim.id, { ayarlar: kurumAyarlariniBirlestir(durum.takim.ayarlar, { kapali_sekmeler: kapali }) });
      await takimlariYukle(); // menü burada yeniden çizilir
      bildir("Menü güncellendi");
      await yenile();
    } catch (hata) {
      console.error(hata);
      const kutu = sec("#bolumler-hata");
      kutu.textContent = "Kaydedilemedi: " + hata.message;
      kutu.hidden = false;
    }
  };
}

async function ayarlarEkraniCiz(kok) {
  const supabase = durum.depo.tur === "supabase";
  const kullanici = durum.oturum ? durum.oturum.kullanici() : null;

  const temaSecenekleri = TEMA_SECENEKLERI.map((s) =>
    '<label><input type="radio" name="tema" value="' + s.deger + '"' +
    (s.deger === temaTercihi() ? " checked" : "") + "> " + s.etiket + "</label>").join("");

  kok.innerHTML =
    '<div class="kartlar">' +

    // Kurum ayarlarını ve rolleri yalnızca takım yöneticisi görür (yerel kullanımda tek kullanıcı yöneticidir)
    (durum.takim && (!durum.yetki || durum.yetki.yonetici) ? kurumKartiHtml() + bolumlerKartiHtml() : "") +
    (yonetimGosterilsinMi() ? davetKartiHtml() + yonetimKartiHtml() : "") +

    '<section class="kart"><h3>Görünüm</h3>' +
    '<fieldset class="alan"><legend>Tema</legend><div class="secenekler" id="tema-secenekleri">' + temaSecenekleri + "</div></fieldset>" +
    '<p class="soluk kucuk-yazi">“Cihaza uy” seçiliyken telefonun ya da bilgisayarın gece modu açılınca uygulama da kararır.</p>' +
    // Dil adları kendi dilinde yazar, çevrilmez (data-cevirme)
    '<fieldset class="alan" style="margin-top:14px"><legend>Dil</legend><div class="secenekler" id="dil-secenekleri" data-cevirme>' +
    DILLER.map((s) => '<label lang="' + s.deger + '"><input type="radio" name="dil" value="' + s.deger + '"' +
      (s.deger === globalThis.SEYIR_DIL ? " checked" : "") + "> " + s.etiket + "</label>").join("") + "</div>" +
    '<small>Yalnızca bu tarayıcıda geçerli. Tutanak belgeleri ve hazırlanan mesajlar Türkçe kalır.</small></fieldset>' +
    "</section>" +

    '<section class="kart"><h3>Yedekleme</h3>' +
    "<p>Bütün takımların verisini tek bir dosyaya indir; başka bir cihaza taşımak ya da saklamak için.</p>" +
    '<p><button class="dugme ana" data-eylem="disa-aktar"' + (durum.takimlar.length ? "" : " disabled") + ">Yedeği indir (.json)</button></p>" +
    '<p style="margin-top:16px">Daha önce indirdiğin bir yedeği geri yükle. Var olan kayıtlara dokunulmaz.</p>' +
    '<p><button class="dugme" data-eylem="ice-aktar">Yedekten yükle…</button>' +
    // Dosya seçici gizlidir; düğme onu tetikler (düğmeyi biçimlendirmek daha kolay)
    '<input type="file" id="yedek-dosyasi" accept="application/json,.json" hidden></p>' +
    (supabase ? "" : '<p class="soluk kucuk-yazi">Veriler yalnızca bu tarayıcıda durduğu için arada bir yedek almak iyi olur.</p>') +
    "</section>" +

    '<section class="kart"><h3>Veri deposu</h3>' +
    (supabase
      ? "<p><b>Supabase</b> — veriler bulutta; takımdaki herkes aynı veriyi görür.</p>" +
        (kullanici
          ? "<p>Giriş yapan: <b>" + htmlKacis(kullanici.email) + "</b></p>" +
            '<p style="display:flex;flex-wrap:wrap;gap:8px"><button class="dugme" data-eylem="sifre-degistir">Şifreyi değiştir</button> ' +
            '<button class="dugme" data-eylem="cikis">Çıkış yap</button></p>'
          : "")
      : "<p><b>Bu tarayıcı (localStorage)</b> — veriler yalnızca bu cihazda ve bu tarayıcıda durur. " +
        "Tarayıcı verisi silinirse kaybolur.</p>" +
        '<p class="soluk kucuk-yazi">Ekip olarak ortak kullanmak için Supabase kurulabilir: SUPABASE_KURULUM.md</p>') +
    "</section>" +

    (supabase && kullanici
      ? '<section class="kart" id="iki-adim-karti"><h3>İki adımlı giriş</h3><div class="iki-adim-icerik"><p class="soluk">Yükleniyor…</p></div></section>'
      : "") +

    (supabase && kullanici ? pushKartiHtml() : "") + // js/ekranlar/telefon-bildirim.js

    (supabase && kullanici ? hesapKartiHtml() : "") + // js/ekranlar/hesap.js

    (supabase && kullanici
      ? '<section class="kart" id="erisim-karti"><h3>Erişim</h3><div class="erisim-icerik"><p class="soluk">Yükleniyor…</p></div></section>'
      : "") +

    '<section class="kart"><h3>Uygulama</h3>' +
    "<p>Seyir — takım asistanı, sürüm 2</p>" +
    '<p class="soluk kucuk-yazi">Telefonda tarayıcı menüsünden “Ana ekrana ekle” ile uygulama gibi kullanılabilir. ' +
    "Bir kez açıldıktan sonra internet yokken de açılır.</p>" +
    "</section>" +

    "</div>";

  if (sec("#iki-adim-karti")) ikiAdimKartiniDoldur(sec("#iki-adim-karti")); // js/ekranlar/iki-adim.js
  if (sec("#push-karti")) pushKartiniDoldur(sec("#push-karti"));
  if (sec("#erisim-karti")) erisimKartiniDoldur(sec("#erisim-karti"));
  kurumKartiniBagla();
  bolumlerKartiniBagla();
  if (sec("#yonetim-karti")) yonetimKartiniDoldur(sec("#yonetim-karti"));
  if (sec("#davet-karti")) davetKartiniDoldur(sec("#davet-karti"));

  sec("#dil-secenekleri").onchange = (olay) => dilDegistir(olay.target.value);

  sec("#tema-secenekleri").onchange = (olay) => {
    temaSec(olay.target.value);
    bildir("Tema değiştirildi");
  };

  const dosyaSecici = sec("#yedek-dosyasi");
  dosyaSecici.onchange = async () => {
    const dosya = dosyaSecici.files[0];
    dosyaSecici.value = ""; // aynı dosya tekrar seçilebilsin
    if (!dosya) return;
    try {
      await yedektenYukle(dosya);
    } catch (hata) {
      console.error(hata);
      alert("Yedek yüklenemedi.\n\n" + hata.message); // kalıcı mesaj: kullanıcı okumadan kaybolmasın
    }
  };

  eylemleriBagla(kok, {
    "disa-aktar": yedekIndir,
    "ice-aktar": () => dosyaSecici.click(),
    verilerim: verilerimiIndir, // js/ekranlar/hesap.js
    "hesap-sil": hesapSilPenceresi,
    "sifre-degistir": sifreDegistirPenceresi, // js/ekranlar/giris.js
    cikis: async () => {
      await pushKapat().catch((hata) => console.warn("Telefona bildirim kapatılamadı:", hata)); // bu cihaza artık gelmesin
      canliyiKapat(); // anlık bağlantıyı kapat (js/ekranlar/bildirimler.js)
      await durum.oturum.cikisYap();
      durum.takimlar = [];
      durum.takim = null;
      takimSeciciCiz();
      await yenile();
    },
  });
}

ekranKaydet("ayarlar", {
  baslik: "Ayarlar",
  kisaAd: "Ayarlar",
  simge: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6",
  ciz: ayarlarEkraniCiz,
});
