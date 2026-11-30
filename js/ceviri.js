/* ==========================================================================
   ÇEVİRİ — İngilizce seçiliyse ekrana çizilen metni çevirir (js/dil.js > metniCevir)
   Sözlük ve kalıplar: js/dil-en.js. Türkçede hiçbir şey yapmaz.

   Ne çevrilir?
     - yazılar (metin düğümleri), placeholder / title / aria-label / alt öznitelikleri,
     - sekme başlığı (document.title),
     - alert / confirm / prompt soruları.
   Ne çevrilmez?
     - yazı kutularının içeriği (textarea, input değeri): kullanıcının yazdığı ya da
       başkasına gönderilecek metin (WhatsApp mesajı, kabul mesajı),
     - data-cevirme işaretli bölümler ve contenteditable alanlar.
   Sayfa sonradan değiştikçe (ekran çizimi, pencere, bildirim) MutationObserver yakalar.
   ========================================================================== */
(function () {
  if (globalThis.SEYIR_DIL !== "en" || typeof EN_SOZLUK === "undefined") return;

  const sozluk = new Map(Object.entries(EN_SOZLUK));
  const kaliplar = typeof EN_KALIPLAR !== "undefined" ? EN_KALIPLAR : [];
  const bellek = new Map();

  // Kullanıcının yazdığı metinler (görev adı "Kargo", kişi "Cuma"...): sözlükte olsalar da çevrilmez.
  // Veri katmanı okuduğu kayıtları bildirir (js/veri.js > surumDefteri.gor); yorum ve başvuru ekranları da.
  // Roller hariç: hazır rol adları ("Üye", "Görev sorumlusu") uygulamanın sözcükleridir.
  const korunanlar = new Set();
  globalThis.seyirKayitlariGordu = (kayitlar, koleksiyon) => {
    if (koleksiyon === "takim_rolleri") return;
    let yeni = false;
    for (const m of kullaniciMetinleri(kayitlar)) {
      if (!korunanlar.has(m)) { korunanlar.add(m); yeni = true; }
    }
    if (yeni) bellek.clear();
  };
  const korunan = (metin) => korunanlar.has(metin);

  function cevir(metin) {
    if (typeof metin !== "string") return metin;
    if (bellek.has(metin)) return bellek.get(metin);
    const sonuc = metniCevir(metin, sozluk, kaliplar, korunan);
    if (bellek.size > 8000) bellek.clear();
    bellek.set(metin, sonuc);
    return sonuc;
  }
  globalThis.seyirCevir = cevir; // hata ayıklama ve ekranların özel durumları için

  const ATLANAN = new Set(["SCRIPT", "STYLE", "TEXTAREA", "NOSCRIPT"]);
  const OZNITELIKLER = ["placeholder", "title", "aria-label", "alt", "data-ipucu"];

  function atlanirMi(eleman) {
    for (let e = eleman; e && e.nodeType === 1; e = e.parentElement) {
      if (ATLANAN.has(e.tagName) || e.isContentEditable || e.hasAttribute("data-cevirme")) return true;
    }
    return false;
  }

  function metinDugumu(dugum) {
    const eski = dugum.data;
    if ((!HARF.test(eski) && !/%\d/.test(eski)) || atlanirMi(dugum.parentElement)) return;
    // Bağlamlı çeviri: aynı Türkçe sözcük menüde başka (ör. "Toplantı" -> "Meetings"); sözlükte "menu|Toplantı"
    const baglam = dugum.parentElement && dugum.parentElement.closest("[data-ceviri-baglam]");
    const baglamli = baglam && sozluk.get(baglam.getAttribute("data-ceviri-baglam") + "|" + eski.trim());
    if (baglamli) { dugum.data = eski.replace(eski.trim(), baglamli); return; }
    const yeni = cevir(eski);
    if (yeni !== eski) dugum.data = yeni;
  }

  function oznitelik(eleman, ad) {
    const eski = eleman.getAttribute(ad);
    if (!eski || !HARF.test(eski)) return;
    const yeni = cevir(eski);
    if (yeni !== eski) eleman.setAttribute(ad, yeni);
  }

  function elemanCevir(eleman) {
    if (eleman.nodeType === 3) return metinDugumu(eleman);
    if (eleman.nodeType !== 1 || atlanirMi(eleman)) return;
    const hepsi = [eleman, ...eleman.querySelectorAll("[placeholder],[title],[aria-label],[alt],[data-ipucu],input[type=submit],input[type=button]")];
    for (const e of hepsi) {
      if (atlanirMi(e)) continue;
      for (const ad of OZNITELIKLER) if (e.hasAttribute && e.hasAttribute(ad)) oznitelik(e, ad);
      if (e.tagName === "INPUT" && (e.type === "submit" || e.type === "button")) oznitelik(e, "value");
    }
    const gezgin = document.createTreeWalker(eleman, NodeFilter.SHOW_TEXT);
    for (let d = gezgin.nextNode(); d; d = gezgin.nextNode()) metinDugumu(d);
  }

  function basligiCevir() {
    const yeni = cevir(document.title);
    if (yeni !== document.title) document.title = yeni;
  }

  // Tarayıcının kendi soru pencereleri
  const asilAlert = window.alert.bind(window);
  const asilConfirm = window.confirm.bind(window);
  const asilPrompt = window.prompt.bind(window);
  window.alert = (mesaj) => asilAlert(cevir(String(mesaj ?? "")));
  window.confirm = (mesaj) => asilConfirm(cevir(String(mesaj ?? "")));
  window.prompt = (mesaj, varsayilan) => asilPrompt(cevir(String(mesaj ?? "")), varsayilan);

  const gozcu = new MutationObserver((degisiklikler) => {
    for (const d of degisiklikler) {
      if (d.type === "childList") {
        if (d.target === document.querySelector("title") || (d.target.parentNode && d.target.parentNode.nodeName === "TITLE")) { basligiCevir(); continue; }
        for (const dugum of d.addedNodes) elemanCevir(dugum);
      } else if (d.type === "characterData") {
        if (d.target.parentNode && d.target.parentNode.nodeName === "TITLE") basligiCevir();
        else metinDugumu(d.target);
      } else if (d.type === "attributes") {
        if (!atlanirMi(d.target)) oznitelik(d.target, d.attributeName);
      }
    }
  });

  function baslat() {
    elemanCevir(document.body);
    basligiCevir();
    gozcu.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: OZNITELIKLER,
    });
  }
  if (document.body) baslat();
  else document.addEventListener("DOMContentLoaded", baslat);
})();
