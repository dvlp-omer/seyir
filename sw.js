/* ==========================================================================
   SERVICE WORKER — çevrimdışı açılma ve "ana ekrana ekle" desteği
   --------------------------------------------------------------------------
   Service worker, sayfadan ayrı çalışan ve ağ isteklerinin arasına girebilen
   küçük bir betiktir. İki işi var: uygulamanın kendi dosyalarını önbelleğe
   alıp internet yokken oradan vermek ve telefona gelen bildirimi göstermek.

   Strateji: "ÖNCE AĞ, olmazsa önbellek".
     - İnternet varsa her zaman en güncel dosya gelir (eski sürümde takılıp
       kalma sorunu olmaz) ve önbellek tazelenir.
     - İnternet yoksa en son başarılı kopya verilir.
   Veri istekleri (Supabase) başka bir adrese gider; onlara DOKUNULMAZ.
   localStorage verisi zaten cihazdadır; çevrimdışıyken de çalışır.
   ========================================================================== */

// Dosya listesi değişince bu adı da değiştir; eski önbellek silinir.
// (v7: uygulama /uygulama adresine taşındı, ana sayfa tanıtım oldu)
const ONBELLEK = "seyir-v50";

// Uygulamanın açılması için gereken dosyalar ("kabuk").
// uygulama.html'e yeni bir betik eklersen buraya da ekle (testler/pwa.test.js denetler).
const KABUK = [
  "uygulama.html",
  "manifest.webmanifest",
  "css/stil.css",
  "ikonlar/ikon.svg",
  "ikonlar/ikon-192.png",
  "ikonlar/ikon-512.png",
  "ikonlar/ikon-maskable-512.png",
  "js/tema.js",
  "js/dil.js",
  "js/dil-en.js",
  "js/ceviri.js",
  "js/veri.js",
  "js/oturum.js",
  "js/mantik.js",
  "js/kurum.js",
  "js/yetki.js",
  "js/yedek.js",
  "js/tutanak.js",
  "js/docx.js",
  "js/kisiler.js",
  "js/paydas.js",
  "js/butce.js",
  "js/talep.js",
  "js/malzeme.js",
  "js/proje.js",
  "js/yonetici.js",
  "js/gecmis.js",
  "js/rapor.js",
  "js/grafik.js",
  "js/gantt.js",
  "js/canli.js",
  "js/bildirim.js",
  "js/yorum.js",
  "js/ek.js",
  "js/basvuru.js",
  "js/gorev.js",
  "js/gorev-tablo.js",
  "js/qr.js",
  "js/kolaylik.js",
  "js/arayuz.js",
  "js/paylasim.js",
  "js/ornek-veri.js",
  "js/ornek-sirket.js",
  "js/ekranlar/ozet.js",
  "js/ekranlar/raporlar.js",
  "js/ekranlar/gorevler.js",
  "js/ekranlar/gorev-tablosu.js",
  "js/ekranlar/sontarihler.js",
  "js/ekranlar/takvim.js",
  "js/ekranlar/toplantilar.js",
  "js/ekranlar/tutanaklar.js",
  "js/ekranlar/etkinlikler.js",
  "js/ekranlar/duyuru.js",
  "js/ekranlar/kisiler.js",
  "js/ekranlar/paydaslar.js",
  "js/ekranlar/butce.js",
  "js/ekranlar/talepler.js",
  "js/ekranlar/malzemeler.js",
  "js/ekranlar/projeler.js",
  "js/ekranlar/mesajlar.js",
  "js/ekranlar/takim.js",
  "js/ekranlar/yonetim.js",
  "js/ekranlar/gecmis.js",
  "js/ekranlar/basvurular.js",
  "js/ekranlar/ayarlar.js",
  "js/ekranlar/giris.js",
  "js/ekranlar/iki-adim.js",
  "js/ekranlar/hesap.js",
  "js/ekranlar/bildirimler.js",
  "js/ekranlar/telefon-bildirim.js",
  "js/ekranlar/yorumlar.js",
  "js/ekranlar/ekler.js",
  "js/uygulama.js",
];

// Kurulum: kabuk dosyalarını önbelleğe al.
self.addEventListener("install", (olay) => {
  olay.waitUntil(
    caches.open(ONBELLEK)
      .then((onbellek) => onbellek.addAll(KABUK))
      .then(() => self.skipWaiting()) // yeni sürüm beklemeden devreye girsin
  );
});

// Etkinleşme: eski sürümlerin önbelleklerini temizle.
self.addEventListener("activate", (olay) => {
  olay.waitUntil(
    caches.keys()
      .then((adlar) => Promise.all(adlar.filter((ad) => ad !== ONBELLEK).map((ad) => caches.delete(ad))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (olay) => {
  const istek = olay.request;
  // Yalnızca kendi sitemizin GET isteklerine karış; Supabase ve diğerleri doğrudan ağa gider.
  if (istek.method !== "GET" || new URL(istek.url).origin !== self.location.origin) return;

  olay.respondWith(
    // cache: "no-cache" = tarayıcının kendi önbelleğindeki kopyayı sunucuya
    // sormadan kullanma. Böylece dosya değiştiyse hemen yenisi gelir;
    // değişmediyse sunucu "aynı" der (304) ve indirme yapılmaz.
    fetch(new Request(istek, { cache: "no-cache" }))
      .then((yanit) => {
        // Başarılı yanıtın bir kopyasını sakla (yanıt yalnızca bir kez okunabildiği için clone)
        if (yanit.ok) {
          const kopya = yanit.clone();
          caches.open(ONBELLEK).then((onbellek) => onbellek.put(istek, kopya));
        }
        return yanit;
      })
      .catch(async () => {
        // Ağ yok: önbellekteki kopyayı ver. "?x=1" gibi ekler önemsenmez.
        const kayitli = await caches.match(istek, { ignoreSearch: true });
        if (kayitli) return kayitli;
        // Sayfa isteğiyse (adres çubuğu) uygulamayı ver: internet yokken işe yarayan o.
        if (istek.mode === "navigate") return caches.match("uygulama.html");
        return Response.error();
      })
  );
});

/* ---------- Telefona bildirim (gönderen: supabase/functions/bildirim-gonder) ---------- */

// Bildirim metinleri veritabanında Türkçe yazılır; cihazın dili İngilizceyse burada çevrilir
importScripts("js/dil.js", "js/dil-en.js");
const EN_HARITASI = new Map(Object.entries(EN_SOZLUK));

// Görev adı gibi kullanıcı yazıları çevrilmez: kalıbın dışındaki her parça korunur. Günlük özet tümüyle bizim metnimiz.
function bildirimMetni(metin, veri) {
  if (veri.dil !== "en") return metin;
  return metniCevir(metin, EN_HARITASI, EN_KALIPLAR, veri.gunluk ? null : (parca) => parca !== metin);
}

self.addEventListener("push", (olay) => {
  let veri = {};
  try { veri = olay.data.json(); } catch (hata) { /* boş ya da bozuk mesaj: yine de bir bildirim göstermek zorunlu */ }
  olay.waitUntil(self.registration.showNotification(veri.gunluk ? bildirimMetni(veri.baslik, veri) : veri.baslik || "Seyir", {
    body: bildirimMetni(veri.govde || "Yeni bildirimin var", veri),
    icon: "ikonlar/ikon-192.png",
    tag: veri.bildirim_id ? "seyir-" + veri.bildirim_id : "seyir-" + (veri.gunluk ? "gunluk" : "genel"),
    data: { bildirim_id: veri.bildirim_id || null, ekran: veri.ekran || "ozet" },
  }));
});

self.addEventListener("notificationclick", (olay) => {
  olay.notification.close();
  const veri = olay.notification.data || {};
  olay.waitUntil((async () => {
    const pencereler = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // Örnek (demo) sekmesine değil, gerçek uygulamaya git
    const acik = pencereler.find((p) => /^\/uygulama(\.html)?$/.test(new URL(p.url).pathname) && !new URL(p.url).searchParams.has("ornek"));
    if (acik) {
      acik.postMessage({ tur: "seyir-bildirim", ...veri });
      return acik.focus();
    }
    return self.clients.openWindow("/uygulama" + (veri.bildirim_id ? "?bildirim=" + encodeURIComponent(veri.bildirim_id) : "#" + veri.ekran));
  })());
});
