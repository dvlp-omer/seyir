/* ==========================================================================
   EKRAN PARÇASI: Ayarlar > Hesabım ve verilerim (yalnızca Supabase kullanılırken)
   --------------------------------------------------------------------------
   Verilerimi indir ve hesabımı sil. Kuralları veritabanı uygular (schema.sql > 21. bölüm);
   burada ne olacağı gösterilir ve şifre yeniden sorulur. Buluttaki DOSYALAR SQL ile
   silinemediği için takım silinmeden önce uygulama tarafından silinir.
   ========================================================================== */

function hesapKartiHtml() {
  return '<section class="kart" id="hesap-karti"><h3>Hesabım ve verilerim</h3>' +
    "<p>Hesabına bağlı kayıtları indirebilir ya da hesabını silebilirsin.</p>" +
    '<p style="display:flex;flex-wrap:wrap;gap:8px"><button class="dugme" data-eylem="verilerim">Verilerimi indir</button> ' +
    '<button class="dugme tehlike" data-eylem="hesap-sil">Hesabımı sil</button></p>' +
    '<p class="kucuk-yazi"><a href="gizlilik" target="_blank" rel="noopener">Gizlilik ve kişisel veriler (taslak)</a></p></section>';
}

// Fonksiyon veritabanında yoksa (güncelleme çalıştırılmamış) anlaşılır mesaj
async function hesapIstegi(islev) {
  try {
    return await islev();
  } catch (hata) {
    if (/could not find the function/i.test(hata.message)) {
      throw new Error("Bu özellik için veritabanı güncellenmeli: supabase/guncelleme-hesap.sql");
    }
    throw hata;
  }
}

async function verilerimiIndir() {
  const veri = await hesapIstegi(() => durum.oturum.verilerim());
  dosyaIndir("seyir-verilerim-" + bugun() + ".json", JSON.stringify(veri, null, 2));
  bildir("Verilerin indirildi");
}

/* Takımın buluttaki dosyalarını siler. Takım silinmeden ÖNCE çağrılmalı: takım gidince
   dosyalara erişim yetkisi de gider ve dosyalar sahipsiz kalır. Biri silinemezse durur. */
async function takimDosyalariniSil(takimId) {
  for (const yol of await durum.oturum.takimDosyalari(takimId)) {
    try {
      await durum.oturum.dosyaSil(yol);
    } catch (hata) {
      if (!/bulunamadı/.test(hata.message)) throw hata; // zaten silinmişse devam
    }
  }
}

function hesapSonuclariHtml(takimlar) {
  const bolum = (sonuc, baslik, sinif = "") => {
    const adlar = takimlar.filter((t) => t.sonuc === sonuc);
    return adlar.length
      ? '<p class="' + sinif + '"><b>' + baslik + '</b></p><ul class="hesap-takimlar" data-cevirme>' + adlar.map((t) => "<li>" + htmlKacis(t.ad) + "</li>").join("") + "</ul>"
      : "";
  };
  return bolum("engel", "Önce bu ekiplerde birini yönetici yap ya da ekibi sil:", "tehlike-yazi") +
    bolum("silinecek", "Senden başka üyesi yok, bütün kayıtları ve dosyalarıyla silinecek:", "tehlike-yazi") +
    bolum("devredilecek", "Senden sonra en eski yöneticiye geçecek:") +
    bolum("kalir", "Yalnızca üyeliğin silinecek:");
}

async function hesapSilPenceresi() {
  const ozet = await hesapIstegi(() => durum.oturum.hesapSilmeOzeti());
  const ikiAdim = durum.oturum.ikiAdimAcik();
  const engelli = ozet.kurulum_yoneticisi || ozet.takimlar.some((t) => t.sonuc === "engel");
  const pencere = sec("#pencere");
  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML = '<form class="form" novalidate><h2 id="pencere-baslik">Hesabımı sil</h2>' +
    (ozet.kurulum_yoneticisi
      ? '<p class="tehlike-yazi">Bu kurulumun tek yöneticisi sensin. Hesabın silinirse kayıt ayarlarını kimse değiştiremez; önce başka bir hesabı kurulum yöneticisi yap.</p>'
      : "") +
    hesapSonuclariHtml(ozet.takimlar) +
    (engelli ? "" :
      "<p>Giriş bilgilerin, üyeliklerin ve bildirimlerin silinir. <b>Geri alınamaz.</b></p>" +
      "<p>Ekiplerde kalan kayıtlar (kadrodaki adın, yorumların, taleplerin, görevlerin) o ekibe aittir ve silinmez. Silinmesini ekibin yöneticisinden iste.</p>" +
      sifreAlaniHtml("hesap-sil-sifre", "sifre", "Şifren", "current-password") +
      (ikiAdim ? kodAlaniHtml() : "")) +
    '<p class="form-hata" role="alert" hidden></p><div class="form-dugmeler">' +
    '<button type="button" class="dugme" data-kapat>' + (engelli ? "Kapat" : "Vazgeç") + "</button>" +
    (engelli ? "" : '<button type="submit" class="dugme tehlike">Hesabımı kalıcı olarak sil</button>') + "</div></form>";
  const form = pencere.querySelector("form");
  form.querySelector("[data-kapat]").onclick = () => pencere.close();
  form.onsubmit = (olay) => olay.preventDefault();
  if (!engelli) hesapSilFormuBagla(form, ozet, ikiAdim);
  pencere.showModal();
  form.querySelector(engelli ? "[data-kapat]" : "[name=sifre]").focus();
}

function hesapSilFormuBagla(form, ozet, ikiAdim) {
  const mesaj = form.querySelector(".form-hata");
  const goster = (metin) => { mesaj.textContent = metin; mesaj.hidden = false; };
  const dugme = form.querySelector('button[type="submit"]');
  sifreGosterBagla(form);
  form.onsubmit = async (olay) => {
    olay.preventDefault();
    mesaj.hidden = true;
    if (!form.elements.sifre.value) return goster("Şifreni yaz.");
    if (ikiAdim && !altiHaneliMi(form.elements.kod.value)) return goster("Kod 6 rakamdan oluşur.");
    dugme.disabled = true;
    try {
      await durum.oturum.yenidenGir(form.elements.sifre.value, ikiAdim ? form.elements.kod.value : "");
      // Dosyalar geri gelmez: silmeden hemen önce liste hâlâ aynı mı?
      const imza = (o) => JSON.stringify([o.kurulum_yoneticisi, o.takimlar.map((t) => t.id + t.sonuc).sort()]);
      if (imza(await durum.oturum.hesapSilmeOzeti()) !== imza(ozet)) throw new Error("Ekiplerin bu sırada değişti. Pencereyi kapatıp yeniden aç.");
      const silinecek = ozet.takimlar.filter((t) => t.sonuc === "silinecek").map((t) => t.id);
      for (const id of silinecek) await takimDosyalariniSil(id);
      await durum.oturum.hesabimiSil(silinecek);
    } catch (hata) {
      console.error(hata);
      dugme.disabled = false;
      return goster(hata.message);
    }
    sec("#pencere").close();
    canliyiKapat();
    durum.takimlar = [];
    durum.takim = null;
    takimSeciciCiz();
    await yenile();
    bildir("Hesabın silindi");
  };
}
