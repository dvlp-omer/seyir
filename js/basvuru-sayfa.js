/* ==========================================================================
   BAŞVURU SAYFASI — herkese açık form (basvuru.html). Giriş gerekmez.
   Bağlantı: /basvuru#<anahtar>. Anahtarı yönetici Başvurular ekranından alır.
   Supabase'te ziyaretçiye (anon) açık yalnızca iki fonksiyon kullanılır:
     basvuru_formu(anahtar)  : formun başlığı, açıklaması, alanları (kişisel veri yok)
     basvuru_gonder(...)     : başvuruyu kaydeder; spam sınırlarını veritabanı uygular
   Yardımcılar: js/basvuru.js (testli). Kurum rengi ve logosu: js/kurum.js
   ========================================================================== */
(function () {
  const kok = document.getElementById("basvuru-icerik");
  const ayar = window.TAKIM_AYARLARI || {};
  const TASLAK_ANAHTARI = "seyir:basvuru-taslak:";

  const kacis = (metin) => String(metin == null ? "" : metin)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  async function rpc(ad, govde) {
    const yanit = await fetch(ayar.SUPABASE_URL + "/rest/v1/rpc/" + ad, {
      method: "POST",
      headers: { apikey: ayar.SUPABASE_ANON_KEY, Authorization: "Bearer " + ayar.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(govde),
    });
    const veri = await yanit.json().catch(() => null);
    if (!yanit.ok) throw new Error((veri && (veri.message || veri.code)) || "Hata " + yanit.status);
    return veri;
  }

  function durumGoster(baslik, metin, tur = "") {
    kok.innerHTML = '<div class="basvuru-durum ' + tur + '">' + (tur === "basarili" ? '<span class="basvuru-tik" aria-hidden="true"></span>' : "") +
      "<h1>" + kacis(baslik) + "</h1><p>" + kacis(metin) + "</p></div>";
    const h1 = kok.querySelector("h1");
    h1.tabIndex = -1;
    h1.focus();
  }

  // Taslak: yazılanlar yanlışlıkla sayfa yenilenince kaybolmasın (yalnızca bu sekmede; gönderince silinir)
  function taslakOku(anahtar) {
    try { return JSON.parse(sessionStorage.getItem(TASLAK_ANAHTARI + anahtar) || "null") || {}; } catch (hata) { return {}; }
  }
  function taslakYaz(anahtar, veri) {
    try { sessionStorage.setItem(TASLAK_ANAHTARI + anahtar, JSON.stringify(veri)); } catch (hata) { /* depolama kapalı: önemli değil */ }
  }
  function taslakSil(anahtar) {
    try { sessionStorage.removeItem(TASLAK_ANAHTARI + anahtar); } catch (hata) { /* yok say */ }
  }

  // Kurumun rengi (yazı okunur kalacak şekilde) ve logosu
  function kurumuUygula(form) {
    if (form.renk && renkTemizle(form.renk) !== VARSAYILAN_RENK) {
      const r = vurguRenkleri(form.renk);
      const stil = document.documentElement.style;
      stil.setProperty("--vurgu", r.vurgu);
      stil.setProperty("--vurgu-koyu", r.vurgu_koyu);
      stil.setProperty("--vurgu-yazi", r.vurgu_yazi);
    }
    document.title = (form.baslik || form.takim_adi) + " · Başvuru";
  }

  function alanHtml(ad, etiket, icerik, { zorunlu = false, yardim = "" } = {}) {
    return '<div class="alan" data-alan="' + ad + '"><label for="b-' + ad + '"><span>' + kacis(etiket) +
      (zorunlu ? ' <abbr class="zorunlu" title="zorunlu">*</abbr>' : ' <small class="istege-bagli">(isteğe bağlı)</small>') + "</span></label>" +
      icerik + (yardim ? '<small id="b-' + ad + '-yardim">' + kacis(yardim) + "</small>" : "") +
      '<small class="alan-hata" id="b-' + ad + '-hata" hidden></small></div>';
  }

  function formCiz(form, anahtar) {
    kurumuUygula(form);
    const sirket = form.tur === "sirket";
    const logo = logoTemizle(form.logo);
    const taslak = taslakOku(anahtar);
    const yardimli = (ad) => ' aria-describedby="b-' + ad + '-yardim b-' + ad + '-hata"';
    kok.innerHTML =
      '<header class="basvuru-ust">' +
      (logo ? '<img class="basvuru-logo" src="' + kacis(logo) + '" alt="">' : "") +
      '<p class="basvuru-kurum">' + kacis(form.takim_adi) + "</p>" +
      "<h1>" + kacis(form.baslik || (sirket ? "İş başvurusu" : "Takıma katılım başvurusu")) + "</h1>" +
      (form.aciklama ? '<p class="basvuru-aciklama">' + kacis(form.aciklama) + "</p>" : "") +
      "</header>" +
      '<form class="basvuru-form" novalidate>' +
      '<p class="form-hata" role="alert" hidden></p>' +
      alanHtml("ad", "Ad soyad", '<input type="text" id="b-ad" name="ad" autocomplete="name" maxlength="120" required' + yardimli("ad") + ">", { zorunlu: true }) +
      alanHtml("eposta", "E-posta", '<input type="email" id="b-eposta" name="eposta" autocomplete="email" inputmode="email" maxlength="254" required' + yardimli("eposta") + ">",
        { zorunlu: true, yardim: "Kabul edilirsen bu e-postayla hesap açıp katılacaksın." }) +
      (form.telefon_iste
        ? alanHtml("telefon", "Telefon", '<input type="tel" id="b-telefon" name="telefon" autocomplete="tel" inputmode="tel" maxlength="24"' + yardimli("telefon") + ">",
          { yardim: "Sana ulaşmak için; yalnızca yöneticiler görür." })
        : "") +
      alanHtml("okul", sirket ? "Okul ya da şu anki iş" : "Okul / bölüm / sınıf",
        '<input type="text" id="b-okul" name="okul" maxlength="160"' + yardimli("okul") + ">") +
      (form.alanlar && form.alanlar.length
        ? alanHtml("alan", sirket ? "Hangi pozisyon?" : "Hangi alanda çalışmak istersin?",
          '<select id="b-alan" name="alan"' + yardimli("alan") + '><option value="">Fark etmez</option>' +
          form.alanlar.map((a) => '<option value="' + kacis(a) + '">' + kacis(a) + "</option>").join("") + "</select>")
        : "") +
      alanHtml("mesaj", sirket ? "Kendinden kısaca bahset" : "Neden katılmak istiyorsun? Neler yapabilirsin?",
        '<textarea id="b-mesaj" name="mesaj" maxlength="2000" rows="5"' + yardimli("mesaj") + "></textarea>",
        { yardim: "En çok 2000 karakter." }) +
      // Bot tuzağı: insanlar görmez ve doldurmaz (ekran okuyucudan da gizli, sekmeyle gelinmez)
      '<div class="basvuru-tuzak" aria-hidden="true"><label>Web sitesi <input type="text" name="web_sitesi" tabindex="-1" autocomplete="off"></label></div>' +
      '<div class="alan" data-alan="onay"><label class="basvuru-onay"><input type="checkbox" id="b-onay" name="onay" required aria-describedby="b-onay-hata"> ' +
      "<span>Başvurumun değerlendirilmesi için bu bilgilerin <b>" + kacis(form.takim_adi) + "</b> yöneticilerince görülmesini kabul ediyorum. " +
      "Bilgiler başka kimseyle paylaşılmaz; karar verildikten 6 ay sonra silinir.</span></label>" +
      '<small class="alan-hata" id="b-onay-hata" hidden></small></div>' +
      '<button type="submit" class="dugme ana basvuru-gonder">Başvuruyu gönder</button>' +
      "</form>";

    const formEl = kok.querySelector("form");
    for (const [ad, deger] of Object.entries(taslak)) {
      const alan = formEl.elements[ad];
      if (alan && alan.type !== "checkbox" && typeof deger === "string") alan.value = deger;
    }
    formEl.addEventListener("input", () => {
      const veri = {};
      for (const ad of ["ad", "eposta", "telefon", "okul", "alan", "mesaj"]) if (formEl.elements[ad]) veri[ad] = formEl.elements[ad].value;
      taslakYaz(anahtar, veri);
    });
    formEl.addEventListener("submit", (olay) => {
      olay.preventDefault();
      gonder(formEl, form, anahtar);
    });
  }

  function hatalariGoster(formEl, hatalar) {
    for (const kutu of formEl.querySelectorAll("[data-alan]")) {
      const ad = kutu.dataset.alan;
      const giris = formEl.elements[ad];
      const yazi = kutu.querySelector(".alan-hata");
      yazi.hidden = !hatalar[ad];
      yazi.textContent = hatalar[ad] || "";
      if (giris) giris.setAttribute("aria-invalid", hatalar[ad] ? "true" : "false");
    }
    const ilk = Object.keys(hatalar)[0];
    if (ilk && formEl.elements[ilk]) formEl.elements[ilk].focus();
  }

  async function gonder(formEl, form, anahtar) {
    const e = formEl.elements;
    const { hatalar, temiz } = basvuruDenetle({
      ad: e.ad.value, eposta: e.eposta.value, telefon: e.telefon ? e.telefon.value : "", okul: e.okul.value,
      alan: e.alan ? e.alan.value : "", mesaj: e.mesaj.value, onay: e.onay.checked,
    }, form);
    const genelHata = formEl.querySelector(".form-hata");
    genelHata.hidden = true;
    hatalariGoster(formEl, hatalar);
    if (Object.keys(hatalar).length) return;

    const dugme = formEl.querySelector(".basvuru-gonder");
    dugme.disabled = true;
    dugme.textContent = "Gönderiliyor…";
    try {
      await rpc("basvuru_gonder", {
        form_anahtari: anahtar, b_ad: temiz.ad, b_eposta: temiz.eposta, b_telefon: temiz.telefon, b_okul: temiz.okul,
        b_alan: temiz.alan, b_mesaj: temiz.mesaj, b_onay: temiz.onay, b_tuzak: e.web_sitesi.value,
      });
      taslakSil(anahtar);
      durumGoster("Başvurun alındı", form.takim_adi + " yöneticileri başvurunu görecek ve sana dönecek. " +
        "Kabul edilirsen " + temiz.eposta + " adresiyle hesap açıp katılabileceksin. " +
        "(Aynı e-postayla bekleyen bir başvurun varsa yenisi eklenmez.)", "basarili");
    } catch (hata) {
      genelHata.textContent = basvuruHataMetni(hata.message);
      genelHata.hidden = false;
      genelHata.scrollIntoView({ block: "center" });
      dugme.disabled = false;
      dugme.textContent = "Başvuruyu gönder";
    }
  }

  async function baslat() {
    if (ayar.VERI_KATMANI !== "supabase" || !ayar.SUPABASE_URL || !ayar.SUPABASE_ANON_KEY) {
      return durumGoster("Form kullanılamıyor", "Bu kurulum bulut (Supabase) olmadan çalışıyor; başvuru formu yalnızca bulutta açılır.");
    }
    const anahtar = anahtarOku(location.hash);
    if (!anahtar) {
      return durumGoster("Bağlantı eksik", "Bu sayfa bir kurumun başvuru bağlantısıyla açılır (…/basvuru#…). Bağlantıyı paylaşan kişiden tam hâlini iste.");
    }
    let form = null;
    try {
      const satirlar = await rpc("basvuru_formu", { form_anahtari: anahtar });
      form = Array.isArray(satirlar) ? satirlar[0] : null;
    } catch (hata) {
      return durumGoster("Form açılamadı", basvuruHataMetni(hata.message));
    }
    if (!form) return durumGoster("Bu form şu an kapalı", BASVURU_HATALARI.FORM_KAPALI);
    formCiz(form, anahtar);
  }

  // Bağlantının "#" kısmı değişirse (başka form) yeniden yükle
  window.addEventListener("hashchange", baslat);
  baslat();
})();
