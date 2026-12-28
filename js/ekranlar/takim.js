/* ==========================================================================
   EKRAN: Takım ve üyeler
   - Hiç takım yoksa: karşılama + takım oluşturma
   - Takım varsa: üye listesi (ekle / düzenle / rol ver / sil), takım ayarları
   Kişisel veri olarak sadece AD ve ROL tutulur.
   ========================================================================== */

// Sözcükler kurum türüne göre değişir (js/kurum.js > SOZLUKLER): Takım ↔ Ekip, Üye ↔ Çalışan, Kaptan ↔ Yönetici
const S = (anahtar) => soz(kurumAyarlari(durum.takim), anahtar);
const roller = () => [
  { deger: "uye", etiket: S("uye") },
  { deger: "kaptan", etiket: S("kaptan") },
];

// "Ayşe Yılmaz" -> "AY" (avatar dairesi için)
function basHarfler(ad) {
  return ad.split(/\s+/).filter((p) => p).slice(0, 2).map((p) => p[0].toLocaleUpperCase("tr")).join("");
}

// tur: "takim" ya da "sirket" (js/kurum.js > KURUM_TURLERI); verilirse paketin sözcükleri ve sekmeleriyle başlar
async function takimOlustur(ad, tur) {
  const takim = await durum.depo.ekle("takimlar", tur ? { ad: ad, ayarlar: paketVarsayilani(tur) } : { ad: ad });
  await takimSec(takim.id);
  return takim;
}

function uyeFormu(uye) {
  formAc({
    baslik: uye ? S("uye") + " bilgisini düzenle" : S("uye") + " ekle",
    alanlar: [
      { ad: "ad", etiket: "Ad Soyad", tur: "metin", zorunlu: true },
      { ad: "rol", etiket: "Rol", tur: "secim", secenekler: roller() },
    ],
    degerler: uye || { rol: "uye" },
    kaydet: async (degerler) => {
      if (uye) {
        await durum.depo.guncelle("uyeler", uye.id, degerler);
      } else {
        await durum.depo.ekle("uyeler", { ...degerler, takim_id: durum.takim.id });
      }
    },
  });
}

// Üye silinirken ona atanmış görevler sahipsiz kalır (silinmez).
async function uyeSil(id) {
  const uye = await durum.depo.oku("uyeler", id);
  if (!uye || !confirm('"' + uye.ad + '" ' + S("takim_kucuk") + " listesinden çıkarılsın mı?\nÜzerindeki görevler silinmez, sorumlusuz kalır.")) return;

  const gorevler = await durum.depo.listele("gorevler", { sorumlu_id: id });
  for (const gorev of gorevler) {
    await durum.depo.guncelle("gorevler", gorev.id, { sorumlu_id: "" }, { zorla: true }); // toplu iş: denetimsiz
  }
  await durum.depo.sil("uyeler", id);
  bildir(S("uye") + " çıkarıldı");
  await yenile();
}

// Takım silinince ona ait bütün kayıtlar da silinir.
async function takimSil() {
  const takim = durum.takim;
  if (!confirm('"' + takim.ad + '" ' + S("takimi") + " ve ona ait BÜTÜN " + S("uyeler_kucuk") + ", görevler, son tarihler, tutanaklar ve etkinlikler silinsin mi?\nBu işlem geri alınamaz.")) return;

  if (durum.depo.tur === "supabase") {
    // Bulutta içindekiler veritabanınca takımla birlikte, tek adımda silinir. Tek tek silmek yarıda
    // kalabilirdi (talepler istemciden silinemez). Dosyaları önce uygulama siler (js/ekranlar/hesap.js).
    if (eklerKullanilirMi()) await takimDosyalariniSil(takim.id);
  // Yerelde: "takimlar" dışındaki bütün koleksiyonlar (yeni koleksiyon eklenince burası kendiliğinden kapsar)
  } else for (const koleksiyon of KOLEKSIYONLAR.filter((k) => k !== "takimlar")) {
    const kayitlar = await durum.depo.listele(koleksiyon, { takim_id: takim.id });
    for (const kayit of kayitlar) {
      await durum.depo.sil(koleksiyon, kayit.id);
    }
  }
  await durum.depo.sil("takimlar", takim.id);
  await takimlariYukle();
  bildir(S("takim") + " silindi");
  await yenile();
}

function takimAdiFormu(takim) {
  formAc({
    baslik: takim ? S("takim") + " adını değiştir" : "Yeni " + S("takim_kucuk"),
    alanlar: [
      { ad: "ad", etiket: (takim ? S("takim") : "Kurum") + " adı", tur: "metin", zorunlu: true },
      ...(takim ? [] : [{ ad: "tur", etiket: "Kurum türü", tur: "secim", secenekler: KURUM_TURLERI }]),
    ],
    degerler: takim || { tur: kurumAyarlari(durum.takim).tur },
    kaydetYazi: takim ? "Kaydet" : "Oluştur",
    kaydet: async (degerler) => {
      if (takim) {
        await durum.depo.guncelle("takimlar", takim.id, { ad: degerler.ad });
        await takimlariYukle();
      } else {
        await takimOlustur(degerler.ad, degerler.tur);
      }
    },
  });
}

/* ---------- Davet kodu (yalnızca Supabase) ----------
   Supabase'de bir takımın verisini yalnızca o takıma "katılmış" hesaplar
   görebilir. Takımı oluşturan otomatik olarak katılmış sayılır; diğerleri
   takımın davet kodunu yazarak katılır. Kod veritabanında üretilir
   (schema.sql). localStorage kullanılırken bunların hiçbiri görünmez. */
function davetKoduHtml(takim) {
  if (!takim.davet_kodu) return "";
  const yonetici = Boolean(durum.yetki && durum.yetki.yonetici);
  const kapali = takim.kodla_katilim === false;
  return '<p style="margin-top:14px">Davet kodu' + (kapali ? ' <span class="rozet">kodla katılım kapalı</span>' : "") +
    '<br><span class="davet-kodu' + (kapali ? " soluk" : "") + '">' + htmlKacis(takim.davet_kodu) + "</span></p>" +
    '<p class="soluk kucuk-yazi">' + (kapali
      ? "Bu kodla şu an kimse katılamaz; yeni kişileri Ayarlar > Kişi davet et bölümünden e-postayla davet et."
      : ilkHarfBuyuk(S("uyeler_kucuk")) + " hesap açtıktan sonra bu kodla " + S("takima") + " katılır. Kodu yalnızca ekiple paylaş.") + "</p>" +
    (yonetici && "kodla_katilim" in takim
      ? '<p style="display:flex;flex-wrap:wrap;gap:8px"><button class="dugme kucuk" data-eylem="kod-yenile">Kodu yenile</button>' +
        '<button class="dugme kucuk" data-eylem="kod-katilim">' + (kapali ? "Kodla katılımı aç" : "Kodla katılımı kapat") + "</button></p>"
      : "");
}

// Yönetici: eski kod hemen geçersiz olur (kod sızdıysa)
async function davetKodunuYenile() {
  if (!confirm("Davet kodu yenilensin mi?\nEski kod hemen geçersiz olur; zaten katılmış olanlar etkilenmez.")) return;
  await durum.oturum.davetKodunuYenile(durum.takim.id);
  await takimlariYukle();
  bildir("Yeni davet kodu hazır");
  await yenile();
}

async function kodlaKatilimiDegistir() {
  const acilacak = durum.takim.kodla_katilim === false;
  await durum.depo.guncelle("takimlar", durum.takim.id, { kodla_katilim: acilacak });
  await takimlariYukle();
  bildir(acilacak ? "Kodla katılım açıldı" : "Kodla katılım kapatıldı; artık yalnızca e-posta davetiyle katılınır");
  await yenile();
}

async function takimdanAyril() {
  const takim = durum.takim;
  if (!confirm("Bu " + S("takimdan") + " ayrılmak istiyor musun? (" + takim.ad + ")\nVerisini artık göremezsin; yeniden katılmak için davet gerekir.")) return;
  await durum.oturum.takimdanAyril(takim.id);
  await takimlariYukle();
  if (durum.takimlar.some((t) => t.id === takim.id)) {
    bildir("Kurduğun " + S("takimdan") + " ayrılamazsın; istersen silebilirsin.");
  } else {
    bildir(ilkHarfBuyuk(S("takimdan")) + " ayrıldın: " + takim.ad);
  }
  await yenile();
}

/* ---------- Bana gelen davetler (yalnızca Supabase) ----------
   Bir kurumun yöneticisi e-postamı davet ettiyse burada görünür; "Katıl" deyince
   üye olurum (rolleri davette seçilmiştir). schema.sql > 13. bölüm > davetlerim */
async function bekleyenDavetleriDoldur(kutu) {
  if (!kutu || !durum.oturum) return;
  let davetler;
  try {
    davetler = await durum.oturum.davetlerim();
  } catch (hata) {
    console.warn("Davetler okunamadı (supabase/guncelleme-kurumlar.sql çalıştırıldı mı?):", hata);
    return;
  }
  if (!davetler.length) { kutu.hidden = true; return; }
  kutu.hidden = false;
  kutu.innerHTML = "<h3>Davetlerin</h3>" +
    '<ul class="davet-liste">' + davetler.map((d) =>
      "<li><span><b>" + htmlKacis(d.takim_ad) + "</b>" +
      '<span class="soluk kucuk-yazi">' + (d.yonetici ? "yönetici olarak" : "üye olarak") + " davet edildin</span></span>" +
      '<span class="yonetim-dugmeler"><button class="dugme kucuk ana" type="button" data-davet-katil="' + htmlKacis(d.takim_id) + '">Katıl</button>' +
      '<button class="dugme kucuk" type="button" data-davet-reddet="' + htmlKacis(d.takim_id) + '" aria-label="Daveti reddet: ' +
      htmlKacis(d.takim_ad) + '">Reddet</button></span></li>').join("") + "</ul>";
  kutu.onclick = async (olay) => {
    const katil = olay.target.closest("[data-davet-katil]");
    const reddet = olay.target.closest("[data-davet-reddet]");
    try {
      if (katil) {
        katil.disabled = true;
        const takimId = await durum.oturum.davetiKabulEt(katil.dataset.davetKatil);
        await takimSec(takimId);
        bildir("Katıldın: " + durum.takim.ad);
        ekranaGit("ozet");
      } else if (reddet) {
        if (!confirm("Bu davet reddedilsin mi?")) return;
        await durum.oturum.davetiReddet(reddet.dataset.davetReddet);
        await bekleyenDavetleriDoldur(kutu);
      }
    } catch (hata) {
      if (katil) katil.disabled = false;
      hataGoster(hata);
    }
  };
}

function davetKoduFormu() {
  formAc({
    baslik: "Davet koduyla katıl",
    alanlar: [{ ad: "kod", etiket: "Davet kodu", tur: "metin", zorunlu: true, ipucu: "Takım kaptanından iste. Takım ekranında yazar." }],
    kaydetYazi: "Katıl",
    kaydet: async (degerler) => {
      const takimId = await durum.oturum.takimaKatil(degerler.kod);
      await takimSec(takimId);
      bildir("Takıma katıldın");
    },
  });
}

/* ---------- Çizim ---------- */

function karsilamaCiz(kok) {
  kok.innerHTML =
    '<section class="kart davetlerim" id="bekleyen-davetler" hidden></section>' +
    '<div class="kart karsilama">' +
    "<h2>Hoş geldin 👋</h2>" +
    "<p>Görevleri, projeleri, son tarihleri ve toplantı tutanaklarını tek yerde toplamak için önce kurumunu kur.</p>" +
    '<form id="ilk-takim">' +
    '<fieldset class="alan"><legend>Ne kuruyorsun?</legend><div class="secenekler">' +
    KURUM_TURLERI.map((t, i) => '<label><input type="radio" name="ilk-tur" value="' + t.deger + '"' + (i === 0 ? " checked" : "") + "> " + t.etiket + "</label>").join("") +
    "</div><small>Sözcükleri (Takım / Ekip, Üye / Çalışan) ve açık sekmeleri belirler; sonra Ayarlar'dan değiştirebilirsin.</small></fieldset>" +
    '<div class="satir-form">' +
    '<label class="gizli" for="ilk-takim-ad">Kurum adı</label>' +
    '<input id="ilk-takim-ad" type="text" placeholder="Ad (ör. Deniz Kurdu Takımı)" maxlength="80" required>' +
    '<button class="dugme ana" type="submit">Oluştur</button>' +
    "</div></form>" +
    '<p class="kucuk-yazi" style="margin-top:16px">Önce nasıl göründüğünü mü merak ediyorsun? ' +
    '<button class="dugme kucuk" type="button" data-eylem="ornek">Örnek veriyle dene</button></p>' +
    (durum.oturum
      ? '<p class="kucuk-yazi" style="margin-top:8px">Takımın zaten kayıtlı mı? ' +
        '<button class="dugme kucuk" type="button" data-eylem="koda-katil">Davet koduyla katıl</button></p>'
      : "") +
    "</div>";

  const ilkForm = sec("#ilk-takim");
  // Örnek tutanak/şirket adı türe göre
  ilkForm.onchange = () => {
    const tur = ilkForm.querySelector('[name="ilk-tur"]:checked').value;
    sec("#ilk-takim-ad").placeholder = tur === "sirket" ? "Ad (ör. Mavi Pusula Yazılım)" : "Ad (ör. Deniz Kurdu Takımı)";
  };
  ilkForm.onsubmit = async (olay) => {
    olay.preventDefault();
    const ad = sec("#ilk-takim-ad").value.trim();
    if (!ad) return;
    const tur = ilkForm.querySelector('[name="ilk-tur"]:checked').value;
    const dugme = ilkForm.querySelector('button[type="submit"]');
    dugme.disabled = true;
    try {
      await takimOlustur(ad, tur);
      bildir(S("takim") + " oluşturuldu. Şimdi " + S("uyeler_kucuk") + " listesini doldur.");
      ekranaGit("takim");
    } catch (hata) {
      dugme.disabled = false;
      hataGoster(hata);
    }
  };
  bekleyenDavetleriDoldur(sec("#bekleyen-davetler"));

  eylemleriBagla(kok, {
    ornek: async () => {
      const takim = await ornekVeriYukle(durum.depo, bugun());
      await takimSec(takim.id);
      bildir("Örnek takım yüklendi");
      ekranaGit("ozet");
    },
    "koda-katil": davetKoduFormu,
  });
}

/* Yoklama kartı: üye bazında katılım yüzdesi.
   Yoklama ayrı bir yerde alınmaz; toplantı ve etkinlik formlarındaki
   "katılanlar" listesi yoklamanın kendisidir. Hesap: mantik.js > katilimOranlari
   (geçmiş + en az bir kişi işaretlenmiş buluşmalar sayılır). */
function katilimKartiHtml(uyeler, toplantilar, etkinlikler) {
  const oranlar = katilimOranlari(uyeler, [...toplantilar, ...etkinlikler], bugun());
  const sayilan = oranlar.length ? oranlar[0].toplam : 0;

  let icerik;
  if (uyeler.length === 0) {
    icerik = '<p class="soluk">' + S("uye") + " ekleyince katılım oranları burada görünür.</p>";
  } else if (sayilan === 0) {
    icerik = '<p class="soluk">Henüz yoklaması alınmış bir toplantı ya da etkinlik yok. ' +
      "Toplantı ve etkinlik formundaki “katılanlar” listesi yoklamadır; geçmiş tarihli kayıtlar buraya yansır.</p>";
  } else {
    const satirlar = oranlar.map((o) =>
      "<tr><td>" + htmlKacis(o.ad) + "</td>" +
      '<td class="sayi-hucre">' + o.katildi + " / " + o.toplam + "</td>" +
      '<td><div class="oran"><span class="oran-cubuk" aria-hidden="true"><span style="width:' + o.yuzde + '%"></span></span>' +
      "<b>%" + o.yuzde + "</b></div></td></tr>"
    ).join("");
    icerik =
      '<p class="soluk kucuk-yazi" style="margin-bottom:10px">Yoklaması alınmış ' + sayilan +
      " toplantı/etkinlik üzerinden hesaplandı (gelecek tarihliler sayılmaz).</p>" +
      '<div class="tablo-sarici"><table class="tablo"><thead><tr><th>' + S("uye") + '</th><th>Katıldı</th><th>Katılım oranı</th></tr></thead>' +
      "<tbody>" + satirlar + "</tbody></table></div>";
  }
  return '<section class="kart genis"><h3>Yoklama: katılım oranları</h3>' + icerik + "</section>";
}

async function takimEkraniCiz(kok) {
  if (!durum.takim) return karsilamaCiz(kok);

  const [uyeler, toplantilar, etkinlikler] = await Promise.all([
    takimKayitlari("uyeler"), takimKayitlari("toplantilar"), takimKayitlari("etkinlikler"),
  ]);
  // Kaptanlar üstte, sonra alfabetik (Türkçe harf sırasına göre)
  uyeler.sort((a, b) =>
    (a.rol === "kaptan" ? 0 : 1) - (b.rol === "kaptan" ? 0 : 1) || a.ad.localeCompare(b.ad, "tr"));

  const uyeSatirlari = uyeler.map((uye) =>
    "<li>" +
    '<span class="avatar" aria-hidden="true">' + htmlKacis(basHarfler(uye.ad)) + "</span>" +
    '<span class="uye-ad">' + htmlKacis(uye.ad) + "</span>" +
    '<span class="rozet ' + (uye.rol === "kaptan" ? "kaptan" : "") + '">' + (uye.rol === "kaptan" ? S("kaptan") : S("uye")) + "</span>" +
    kayitDugmesi("uye-duzenle", uye.id, "Düzenle", uye.ad) +
    kayitDugmesi("uye-sil", uye.id, "Çıkar", uye.ad, "tehlike") +
    "</li>"
  ).join("");

  kok.innerHTML =
    '<div class="takim-izgara">' +
    '<section class="kart">' +
    '<div class="arac-cubugu"><h3>' + S("uyeler") + ' <span class="soluk">(' + uyeler.length + ")</span></h3>" +
    '<span class="bosluk"></span><button class="dugme ana" data-eylem="uye-ekle">+ ' + S("uye") + " ekle</button></div>" +
    (uyeler.length
      ? '<ul class="uye-liste">' + uyeSatirlari + "</ul>"
      : '<div class="bos"><h3>Henüz ' + S("uye_kucuk") + " yok</h3>Görevlere sorumlu atayabilmek için önce " + S("uyeler_kucuk") + " listesini doldur.</div>") +
    "</section>" +
    '<section class="kart">' +
    "<h3>" + htmlKacis(durum.takim.ad) + "</h3>" +
    '<div class="dikey">' +
    '<button class="dugme" data-eylem="takim-ad">Adını değiştir</button>' +
    '<button class="dugme" data-eylem="takim-yeni">+ Yeni ' + S("takim_kucuk") + " oluştur</button>" +
    (durum.oturum ? '<button class="dugme" data-eylem="koda-katil">Davet koduyla başka bir ' + S("takima") + " katıl</button>" : "") +
    (durum.oturum && durum.yetki && !durum.yetki.yonetici
      ? '<button class="dugme" data-eylem="takimdan-ayril">Bu ' + S("takimdan") + " ayrıl</button>"
      : '<button class="dugme tehlike" data-eylem="takim-sil">Bu ' + S("takimi") + " sil</button>") +
    "</div>" +
    davetKoduHtml(durum.takim) +
    '<p class="soluk kucuk-yazi" style="margin-top:14px">' + S("uyeler") + " hakkında yalnızca ad ve rol tutulur.</p>" +
    "</section>" +
    '<section class="kart davetlerim" id="bekleyen-davetler" hidden></section>' +
    katilimKartiHtml(uyeler, toplantilar, etkinlikler) +
    "</div>";
  bekleyenDavetleriDoldur(sec("#bekleyen-davetler"));

  eylemleriBagla(kok, {
    "uye-ekle": () => uyeFormu(null),
    "uye-duzenle": async (id) => {
      const uye = await durum.depo.oku("uyeler", id);
      if (!uye) return yenile(); // başka sekmede silinmiş olabilir
      uyeFormu(uye);
    },
    "uye-sil": uyeSil,
    "takim-ad": () => takimAdiFormu(durum.takim),
    "takim-yeni": () => takimAdiFormu(null),
    "takim-sil": takimSil,
    "koda-katil": davetKoduFormu,
    "kod-yenile": davetKodunuYenile,
    "kod-katilim": kodlaKatilimiDegistir,
    "takimdan-ayril": takimdanAyril,
  });
}

// Başlık ve menü adı kurum türüne göre değişir (Takım / Ekip): fonksiyon olarak verilir (js/uygulama.js > ekranMetni)
ekranKaydet("takim", {
  baslik: () => S("takim_ve_uyeler"),
  kisaAd: () => S("takim"),
  simge: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M17 11a2.5 2.5 0 1 0 0-5M17 14a5 5 0 0 1 4 6",
  ciz: takimEkraniCiz,
});
