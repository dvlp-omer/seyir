// Seyir — telefona bildirim gönderen Supabase Edge Function ("bildirim-gonder")
// ---------------------------------------------------------------------------
// GET  : cihazların abone olurken kullandığı açık anahtarı verir. İlk çağrıda anahtar çiftini üretip
//        veritabanına yazar; elle anahtar girmek gerekmez.
// POST : yalnızca veritabanı çağırır (schema.sql > push_gonder), x-push-gizli başlığıyla.
//        Mesajı her cihaz için ayrı şifreler (RFC 8291) ve tarayıcının bildirim servisine yollar.
// Bağımlılığı yoktur; Supabase panelindeki düzenleyiciye olduğu gibi yapıştırılır.
// Testi: testler/push.test.js (RFC 8291'in örnek değerleriyle)

// Yalnızca bilinen bildirim servisleri: adresi cihaz verdiği için başka yere istek atılmasın (SQL'deki kuralla aynı)
export const SERVISLER = /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;

const metin = new TextEncoder();
const EGRI = { name: "ECDH", namedCurve: "P-256" };

export const b64 = (veri) => btoa(String.fromCharCode(...new Uint8Array(veri))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const b64Coz = (m) => Uint8Array.from(atob(m.replace(/-/g, "+").replace(/_/g, "/")), (h) => h.charCodeAt(0));

function birlestir(...parcalar) {
  const sonuc = new Uint8Array(parcalar.reduce((t, p) => t + p.length, 0));
  let yer = 0;
  for (const p of parcalar) { sonuc.set(p, yer); yer += p.length; }
  return sonuc;
}

async function hkdf(tuz, girdi, bilgi, uzunluk) {
  const anahtar = await crypto.subtle.importKey("raw", girdi, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: tuz, info: bilgi }, anahtar, uzunluk * 8));
}

/* Mesajı yalnızca o cihazın açabileceği biçimde şifreler (aes128gcm). Bildirim servisi içeriği göremez.
   sabit: yalnızca test için { cift, tuz } */
export async function sifrele(mesaj, p256dh, auth, sabit = null) {
  const cihaz = b64Coz(p256dh);
  const cift = sabit ? sabit.cift : await crypto.subtle.generateKey(EGRI, true, ["deriveBits"]);
  const tuz = sabit ? sabit.tuz : crypto.getRandomValues(new Uint8Array(16));
  const benim = new Uint8Array(await crypto.subtle.exportKey("raw", cift.publicKey));
  const cihazAnahtari = await crypto.subtle.importKey("raw", cihaz, EGRI, false, []);
  const ortak = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: cihazAnahtari }, cift.privateKey, 256));
  const ikm = await hkdf(b64Coz(auth), ortak, birlestir(metin.encode("WebPush: info\0"), cihaz, benim), 32);
  const icerikAnahtari = await hkdf(tuz, ikm, metin.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(tuz, ikm, metin.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", icerikAnahtari, "AES-GCM", false, ["encrypt"]);
  const sifreli = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, birlestir(metin.encode(mesaj), Uint8Array.of(2))));
  return birlestir(tuz, Uint8Array.of(0, 0, 16, 0, benim.length), benim, sifreli);
}

// Servise "bu bildirimi bu uygulama gönderiyor" kanıtı (VAPID, RFC 8292)
export async function kimlikBasligi(adres, ayar, simdi = Date.now()) {
  const govde = b64(metin.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." +
    b64(metin.encode(JSON.stringify({ aud: new URL(adres).origin, exp: Math.floor(simdi / 1000) + 12 * 3600, sub: ayar.url })));
  const anahtar = await crypto.subtle.importKey("jwk", ayar.ozel_anahtar, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const imza = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, anahtar, metin.encode(govde));
  return "vapid t=" + govde + "." + b64(imza) + ", k=" + ayar.acik_anahtar;
}

export async function anahtarUret() {
  const cift = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", cift.privateKey);
  return { acik: b64(await crypto.subtle.exportKey("raw", cift.publicKey)), ozel: { kty, crv, x, y, d } };
}

/* ---------- Veritabanı (yalnızca sunucu anahtarının çağırabildiği iki fonksiyon) ---------- */

const ortam = (ad) => Deno.env.get(ad) || "";
function anahtarSec(yeni, eski) {
  try { return JSON.parse(ortam(yeni)).default || ortam(eski); } catch (_) { return ortam(eski); }
}

async function rpc(ad, govde) {
  const anahtar = anahtarSec("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  const yanit = await fetch(ortam("SUPABASE_URL") + "/rest/v1/rpc/" + ad, {
    method: "POST",
    // Yeni tür anahtar (sb_secret_...) JWT değildir; yalnızca apikey başlığında gider
    headers: { "Content-Type": "application/json", apikey: anahtar, ...(anahtar.startsWith("sb_") ? {} : { Authorization: "Bearer " + anahtar }) },
    body: JSON.stringify(govde),
  });
  if (!yanit.ok) throw new Error(ad + ": " + yanit.status + " " + (await yanit.text()).slice(0, 200));
  return yanit.status === 204 ? null : await yanit.json();
}

let ayarBellegi = null;
async function ayarOku() {
  if (ayarBellegi) return ayarBellegi;
  const temel = { p_url: ortam("SUPABASE_URL"), p_apikey: anahtarSec("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY") };
  let ayar = await rpc("push_kur", { ...temel, p_acik: null, p_ozel: null });
  if (!ayar.acik_anahtar) {
    const yeni = await anahtarUret();
    ayar = await rpc("push_kur", { ...temel, p_acik: yeni.acik, p_ozel: yeni.ozel }); // aynı anda iki istek gelirse ilki geçerli
  }
  return (ayarBellegi = ayar);
}

/* ---------- İstekler ---------- */

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const cevap = (govde, status = 200) => new Response(JSON.stringify(govde), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function birineGonder(abone, mesaj, ayar) {
  if (!SERVISLER.test(abone.uc)) return "gecersiz";
  const yanit = await fetch(abone.uc, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: await kimlikBasligi(abone.uc, ayar),
      "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
      TTL: "86400", Urgency: "high",
    },
    body: await sifrele(JSON.stringify({ ...mesaj, dil: abone.dil }), abone.p256dh, abone.auth),
  });
  if (yanit.status === 404 || yanit.status === 410) return "olu"; // cihaz aboneliği bitmiş
  if (!yanit.ok) throw new Error(new URL(abone.uc).hostname + " " + yanit.status + " " + (await yanit.text()).slice(0, 200));
  return "gitti";
}

export async function istekKarsila(istek) {
  try {
    if (istek.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const ayar = await ayarOku();
    if (istek.method === "GET") return cevap({ anahtar: ayar.acik_anahtar });
    if (istek.method !== "POST" || istek.headers.get("x-push-gizli") !== ayar.gizli) return cevap({ hata: "yetki yok" }, 403);
    const { mesaj, aboneler } = await istek.json();
    const sonuclar = await Promise.allSettled(aboneler.map((a) => birineGonder(a, mesaj, ayar)));
    for (const s of sonuclar) if (s.status === "rejected") console.error("Gönderilemedi:", s.reason.message);
    const olu = aboneler.filter((_, i) => sonuclar[i].value === "olu").map((a) => a.uc);
    if (olu.length) await rpc("push_olu_sil", { p_uclar: olu });
    return cevap({ gitti: sonuclar.filter((s) => s.value === "gitti").length, silinen: olu.length });
  } catch (hata) {
    console.error(hata.message);
    return cevap({ hata: "gönderilemedi" }, 500); // ayrıntı yalnızca Supabase günlüğünde
  }
}

Deno.serve(istekKarsila);
