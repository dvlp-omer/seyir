/* ==========================================================================
   TELEFONA BİLDİRİM — uygulama kapalıyken de (Web Push; yalnızca Supabase, giriş yapılmışken)
   Akış: cihaz abone olur (push_abone_ol) > veritabanı yeni bildirimde push_gonder'i çağırır >
         supabase/functions/bildirim-gonder şifreleyip yollar > sw.js "push" olayında gösterir.
   Açma/kapama cihaza özeldir. Çıkış yapınca o cihaza gönderim durur (oturuma bağlı).
   Veritabanı: schema.sql > 19b. bölüm.
   ========================================================================== */

// Değeri, bildirimi açan hesabın kimliği: aynı cihazda başka hesap açılırsa onun adına kendiliğinden açılmaz
const PUSH_ANAHTARI = "takim-asistani:telefon-bildirim";
let pushTazelendi = false;

// "var" | "ekle" (iPhone: önce ana ekrana eklenmeli) | "yok"
function pushDestegi() {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "var";
  return /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone ? "ekle" : "yok";
}

function pushAcikMi() {
  try {
    return pushDestegi() === "var" && Notification.permission === "granted" &&
      Boolean(canliDurumu.benimId) && localStorage.getItem(PUSH_ANAHTARI) === canliDurumu.benimId;
  } catch (hata) { return false; }
}

const pushAboneligi = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();

// Cihazı abone eder ve sunucuya yazar. gunluk: true / false; null = eski tercih kalsın
async function pushAboneOl(gunluk) {
  const anahtar = await durum.oturum.pushAnahtari();
  const { pushManager } = await navigator.serviceWorker.ready;
  let abonelik = await pushManager.getSubscription();
  if (abonelik && baytlarB64(abonelik.options.applicationServerKey) !== anahtar) { // sunucu anahtarı değişmiş
    await abonelik.unsubscribe();
    abonelik = null;
  }
  if (!abonelik) abonelik = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: anahtar });
  const { endpoint, keys } = abonelik.toJSON();
  await durum.oturum.pushAboneOl(endpoint, keys, globalThis.SEYIR_DIL, gunluk);
  localStorage.setItem(PUSH_ANAHTARI, canliDurumu.benimId);
}

function baytlarB64(tampon) {
  return tampon ? btoa(String.fromCharCode(...new Uint8Array(tampon))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "";
}

async function pushAc() {
  const izin = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (izin !== "granted") throw new Error("Tarayıcı bildirim iznini vermedi. Telefonunun ya da tarayıcının ayarlarından Seyir için bildirimlere izin ver.");
  await pushAboneOl(null);
}

// Çıkışta ve kapatınca. Sunucuya ulaşılamasa da tarayıcıdaki abonelik biter; ölü adresi sunucu sonra siler.
async function pushKapat() {
  if (!pushAcikMi()) return;
  localStorage.removeItem(PUSH_ANAHTARI);
  const abonelik = await pushAboneligi();
  if (!abonelik) return;
  await durum.oturum.pushAboneSil(abonelik.endpoint).catch((hata) => console.warn("Cihaz kaydı silinemedi:", hata));
  await abonelik.unsubscribe();
}

// Sayfa açılışında bir kez: yeniden giriş yapıldıysa ya da tarayıcı aboneliği yenilediyse kayıt güncellensin
async function pushTazele() {
  if (pushTazelendi || !pushAcikMi()) return;
  pushTazelendi = true;
  try { await pushAboneOl(null); } catch (hata) { console.warn("Telefona bildirim yenilenemedi:", hata); }
}

/* ---------- Bildirime dokunulunca (sw.js) ---------- */

// Seyir zaten açıksa sw.js mesaj yollar; kapalıysa /uygulama?bildirim=ID ile açar
async function telefondanGelen({ bildirim_id: id, ekran }) {
  if (!canliKullanilirMi() || kullaniciYaziyorMu()) return; // yarım kalan yazı bozulmasın; bildirim zilde durur
  if (id) {
    await bildirimleriYukle();
    const b = canliDurumu.bildirimler.find((x) => String(x.id) === String(id));
    if (b) return bildirimeGit(b);
  }
  if (EKRANLAR[ekran]) ekranaGit(ekran);
}

async function adrestekiBildirimeGit() {
  const adres = new URL(location.href);
  const id = adres.searchParams.get("bildirim");
  if (!id) return;
  adres.searchParams.delete("bildirim");
  history.replaceState(null, "", adres);
  await telefondanGelen({ bildirim_id: id });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (olay) => {
    if (olay.data && olay.data.tur === "seyir-bildirim") telefondanGelen(olay.data).catch(hataGoster);
  });
}

/* ---------- Ayarlar kartı ---------- */

function pushKartiHtml() {
  return '<section class="kart" id="push-karti"><h3>Telefona bildirim</h3><div class="push-icerik"><p class="soluk">Yükleniyor…</p></div></section>';
}

async function pushKartiniDoldur(kart) {
  const icerik = kart.querySelector(".push-icerik");
  const destek = pushDestegi();
  if (destek !== "var") {
    icerik.innerHTML = "<p>" + (destek === "ekle"
      ? "iPhone'da önce Seyir'i ana ekrana ekle: Safari'de Paylaş düğmesi, sonra “Ana Ekrana Ekle”. Seyir'i oradan açıp bu karta dön."
      : "Bu tarayıcı uygulama kapalıyken bildirim gösteremiyor.") + "</p>";
    return;
  }
  let kayit = null;
  if (pushAcikMi()) {
    try {
      const abonelik = await pushAboneligi();
      kayit = abonelik && (await durum.oturum.pushDurumu(abonelik.endpoint));
    } catch (hata) { console.warn("Telefona bildirim okunamadı:", hata); }
  }
  icerik.innerHTML = kayit
    ? '<p><span class="rozet asama-anlasildi">Etkin</span></p><p>Bu cihaza, Seyir kapalıyken de bildirim gelir.</p>' +
      '<label class="satir-secim"><input type="checkbox" id="push-gunluk"' + (kayit.gunluk ? " checked" : "") + "> Her sabah 08.00'de günün özeti</label>" +
      '<p style="display:flex;flex-wrap:wrap;gap:8px"><button class="dugme" data-push="deneme">Deneme gönder</button> ' +
      '<button class="dugme" data-push="kapat">Bu cihazda kapat</button></p>'
    : "<p>Sana görev verilince, onay bekleyen talep olunca ya da biri senden bahsedince Seyir kapalıyken de haber gelir. Her cihazda ayrı açılır.</p>" +
      '<p class="soluk kucuk-yazi">Bildirimde görev adı gibi kısa bir yazı görünür; kilit ekranında da okunabilir.</p>' +
      '<p><button class="dugme ana" data-push="ac">Bu cihazda aç</button></p>';
  const tazele = () => pushKartiniDoldur(kart);
  const islemler = {
    ac: async () => { await pushIstegi(pushAc); bildir("Telefona bildirim açıldı"); await tazele(); },
    kapat: async () => { await pushKapat(); bildir("Bu cihazda kapatıldı"); await tazele(); },
    deneme: async () => {
      const sonuc = await durum.oturum.pushDeneme();
      if (sonuc === 0) throw new Error("Deneme gönderilemedi. Bildirimi bu cihazda kapatıp yeniden aç.");
      bildir(sonuc < 0 ? "Biraz bekleyip yeniden dene" : "Deneme yola çıktı, birkaç saniye içinde gelmeli");
    },
  };
  icerik.onclick = async (olay) => {
    const dugme = olay.target.closest("[data-push]");
    if (!dugme) return;
    dugme.disabled = true;
    try { await islemler[dugme.dataset.push](); } catch (hata) { hataGoster(hata); } finally { dugme.disabled = false; }
  };
  const gunluk = icerik.querySelector("#push-gunluk");
  if (gunluk) gunluk.onchange = async () => {
    try { await pushAboneOl(gunluk.checked); bildir("Kaydedildi"); } catch (hata) { gunluk.checked = !gunluk.checked; hataGoster(hata); }
  };
}

// Sunucu tarafı kurulmamışsa anlaşılır mesaj
async function pushIstegi(islev) {
  try {
    return await islev();
  } catch (hata) {
    if (/could not find the function|function was not found|Failed to fetch|Hata (404|500)/i.test(hata.message)) {
      throw new Error("Telefona bildirim henüz kurulmamış. Kurulum: SUPABASE_KURULUM.md");
    }
    throw hata;
  }
}
