// Telefona bildirim: gönderim fonksiyonu (supabase/functions/bildirim-gonder) ve sw.js olayları.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const KOK = path.join(__dirname, "..");
const oku = (d) => fs.readFileSync(path.join(KOK, d), "utf8");

const SUNUCU = "https://sahte-proje.supabase.co";
const ORTAM = { SUPABASE_URL: SUNUCU, SUPABASE_SERVICE_ROLE_KEY: "eski-anahtar", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}', SUPABASE_ANON_KEY: "anon" };

// Fonksiyonu Deno yerine Node'da yükler (her seferinde taze: bellekteki ayar paylaşılmasın)
let sira = 0;
async function yukle() {
  globalThis.Deno = { env: { get: (ad) => ORTAM[ad] }, serve: () => {} };
  const kod = oku("supabase/functions/bildirim-gonder/index.ts") + "\n// " + (++sira);
  return import("data:text/javascript;base64," + Buffer.from(kod).toString("base64"));
}
const CIHAZ = { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" };

test("şifreleme RFC 8291'deki örnekle birebir aynı sonucu verir", async () => {
  const f = await yukle();
  const acik = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const ham = f.b64Coz(acik);
  const jwk = { kty: "EC", crv: "P-256", x: f.b64(ham.slice(1, 33)), y: f.b64(ham.slice(33)) };
  const egri = { name: "ECDH", namedCurve: "P-256" };
  const cift = {
    publicKey: await crypto.subtle.importKey("raw", ham, egri, true, []),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, egri, false, ["deriveBits"]),
  };
  const sonuc = await f.sifrele("When I grow up, I want to be a watermelon", CIHAZ.p256dh, CIHAZ.auth, { cift, tuz: f.b64Coz("DGv6ra1nlYgDCS1FRnbzlw") });
  assert.equal(f.b64(sonuc), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("kimlik başlığı: imza açık anahtarla doğrulanır, yalnızca o servise ve 24 saatten kısa geçerlidir", async () => {
  const f = await yukle();
  const { acik, ozel } = await f.anahtarUret();
  const simdi = Date.now();
  const baslik = await f.kimlikBasligi("https://fcm.googleapis.com/fcm/send/abc", { url: SUNUCU, acik_anahtar: acik, ozel_anahtar: ozel }, simdi);
  const [, jwt, k] = /^vapid t=(\S+), k=(\S+)$/.exec(baslik);
  assert.equal(k, acik);
  const [ust, govde, imza] = jwt.split(".");
  const anahtar = await crypto.subtle.importKey("raw", f.b64Coz(acik), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, anahtar, f.b64Coz(imza), new TextEncoder().encode(ust + "." + govde)));
  const icerik = JSON.parse(Buffer.from(govde, "base64url"));
  assert.equal(icerik.aud, "https://fcm.googleapis.com");
  assert.ok(icerik.exp - simdi / 1000 <= 24 * 3600 && icerik.exp > simdi / 1000);
});

test("istekler: anahtar bir kez üretilir; gizli başlık yoksa gönderilmez; bilinmeyen adrese gidilmez; ölü cihaz silinir", async (t) => {
  const f = await yukle();
  const ayar = { gizli: "G1", url: SUNUCU, acik_anahtar: "", ozel_anahtar: null };
  const giden = [];
  const silinen = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (adres, secenek) => {
    if (adres.startsWith(SUNUCU)) {
      assert.equal(secenek.headers.apikey, "sb_secret_x"); // yeni anahtar öncelikli, Bearer olarak gitmez
      assert.equal(secenek.headers.Authorization, undefined);
      const g = JSON.parse(secenek.body);
      if (adres.endsWith("push_olu_sil")) { silinen.push(...g.p_uclar); return new Response(null, { status: 204 }); }
      if (g.p_acik && !ayar.acik_anahtar) Object.assign(ayar, { acik_anahtar: g.p_acik, ozel_anahtar: g.p_ozel });
      return Response.json(ayar);
    }
    giden.push(adres);
    return new Response("", { status: adres.endsWith("olu") ? 410 : adres.endsWith("bozuk") ? 500 : 201 });
  });
  const istek = (yontem, govde, basliklar = {}) => f.istekKarsila(new Request("https://f.test/", { method: yontem, headers: basliklar, body: govde && JSON.stringify(govde) }));

  const anahtar = (await (await istek("GET")).json()).anahtar;
  assert.equal(anahtar, ayar.acik_anahtar);
  assert.equal(f.b64Coz(anahtar).length, 65);
  assert.equal((await (await istek("GET")).json()).anahtar, anahtar);

  const uc = (ad, sunucu = "https://fcm.googleapis.com") => ({ uc: sunucu + "/fcm/send/" + ad, ...CIHAZ, dil: "tr" });
  const govde = { mesaj: { baslik: "T", govde: "x" }, aboneler: [uc("iyi"), uc("olu"), uc("bozuk"), uc("a", "https://169.254.169.254"), uc("b", "https://fcm.googleapis.com.kotu.test"), uc("c", "https://fcm.googleapis.com@kotu.test")] };
  assert.equal((await istek("POST", govde)).status, 403);
  assert.equal((await istek("POST", govde, { "x-push-gizli": "yanlis" })).status, 403);
  assert.deepEqual(giden, []);
  assert.deepEqual(await (await istek("POST", govde, { "x-push-gizli": "G1" })).json(), { gitti: 1, silinen: 1 });
  assert.deepEqual(giden.map((a) => a.split("/").pop()).sort(), ["bozuk", "iyi", "olu"]); // paralel gider, sıra değişebilir
  assert.deepEqual(silinen, [uc("olu").uc]);
});

test("servis listesi SQL'deki kuralla aynı", async () => {
  const f = await yukle();
  const sql = /uc ~ '([^']+)'/.exec(oku("supabase/schema.sql"))[1];
  assert.equal(sql, f.SERVISLER.source.replace(/\\\//g, "/"));
  assert.ok(f.SERVISLER.test("https://web.push.apple.com/abc") && f.SERVISLER.test("https://updates.push.services.mozilla.com/wpush/v2/x") && f.SERVISLER.test("https://wns2-par02p.notify.windows.com/w/?token=x"));
});

/* ---------- sw.js ---------- */
function swYukle(pencereler = []) {
  const olaylar = {}, gosterilen = [], acilan = [];
  const ortam = { console, URL, URLSearchParams, Map, Object, encodeURIComponent };
  ortam.self = {
    addEventListener: (ad, islev) => { olaylar[ad] = islev; }, location: { origin: "https://seyir.test" },
    registration: { showNotification: async (baslik, secenek) => { gosterilen.push({ baslik, ...secenek }); } },
    clients: { matchAll: async () => pencereler, openWindow: async (adres) => { acilan.push(adres); } },
  };
  const baglam = vm.createContext(ortam);
  ortam.importScripts = (...dosyalar) => { for (const d of dosyalar) vm.runInContext(oku(d), baglam); };
  vm.runInContext(oku("sw.js"), baglam);
  const calistir = async (ad, olay) => { let is; olaylar[ad]({ ...olay, waitUntil: (p) => { is = p; } }); await is; };
  return { gosterilen, acilan, push: (veri) => calistir("push", { data: { json: () => { if (!veri) throw new Error("bozuk"); return veri; } } }), tikla: (data) => calistir("notificationclick", { notification: { data, close() {} } }) };
}

test("sw.js: bildirim Türkçe olduğu gibi, İngilizcede kullanıcının yazdığı ad korunarak gösterilir", async () => {
  const sw = swYukle();
  await sw.push({ baslik: "Mavi Takım", govde: "Sana görev verildi: Bütçe", ekran: "gorevler", bildirim_id: 7, dil: "tr" });
  await sw.push({ baslik: "Mavi Takım", govde: "Sana görev verildi: Bütçe", ekran: "gorevler", bildirim_id: 7, dil: "en" });
  await sw.push({ baslik: "Bugünün özeti", govde: "2 gecikmiş görev · bugün 1 görev teslimi · bugün 3 toplantı", ekran: "ozet", gunluk: true, dil: "en" });
  await sw.push(null);
  assert.deepEqual(sw.gosterilen.map((g) => [g.baslik, g.body, g.tag]), [
    ["Mavi Takım", "Sana görev verildi: Bütçe", "seyir-7"],
    ["Mavi Takım", "You were assigned a task: Bütçe", "seyir-7"],
    ["Today's summary", "2 overdue tasks · 1 task due today · 3 meetings today", "seyir-gunluk"],
    ["Seyir", "Yeni bildirimin var", "seyir-genel"]]);
});

test("sw.js: dokununca açık uygulamaya geçer (tanıtım ve örnek sekmesine değil), yoksa yeni açar", async () => {
  const mesajlar = [];
  const pencere = (url) => ({ url, postMessage: (m) => mesajlar.push([url, m]), focus: async () => {} });
  const veri = { bildirim_id: 7, ekran: "gorevler" };
  const kapali = swYukle([pencere("https://seyir.test/"), pencere("https://seyir.test/uygulama?ornek=sirket")]);
  await kapali.tikla(veri);
  await kapali.tikla({ bildirim_id: null, ekran: "ozet" });
  assert.deepEqual(kapali.acilan, ["/uygulama?bildirim=7", "/uygulama#ozet"]);
  assert.equal(mesajlar.length, 0);
  const acik = swYukle([pencere("https://seyir.test/uygulama#butce")]);
  await acik.tikla(veri);
  assert.deepEqual(acik.acilan, []);
  assert.equal(mesajlar[0][1].bildirim_id, 7);
});
