// Giriş (oturum) testleri.  npm test
//
// Gerçek Supabase'e bağlanılmaz. fetch'in yerine, Supabase Auth adreslerini
// taklit eden sahte bir sunucu; saatin yerine elle ilerletilen bir sayaç kullanılır.
const test = require("node:test");
const assert = require("node:assert/strict");
const { oturumOlustur, OTURUM_ANAHTARI, EPOSTA_ANAHTARI, davetEpostasi, adresEkiniCoz } = require("../js/oturum.js");

const ADRES = "https://ornek.supabase.co";
const ANAHTAR = "anon-anahtar";

function sahteDepolama() {
  const kutu = {};
  return {
    getItem: (a) => (a in kutu ? kutu[a] : null),
    setItem: (a, d) => { kutu[a] = String(d); },
    removeItem: (a) => { delete kutu[a]; },
    kutu,
  };
}

// Tek kullanıcılı sahte Auth sunucusu: ayse@ornek.com / dogru-sifre
function sahteAuth(secenekler = {}) {
  const istekler = [];
  let jetonSayaci = 0;
  let gecerliYenileme = null;

  const cevap = (durum, govde) => ({ ok: durum < 400, status: durum, json: async () => govde });
  const yeniOturum = (email) => {
    jetonSayaci++;
    gecerliYenileme = "yenileme-" + jetonSayaci;
    return { access_token: "jeton-" + jetonSayaci, refresh_token: gecerliYenileme, expires_in: 3600, user: { email } };
  };

  async function sahteFetch(adres, ayar) {
    const govde = JSON.parse(ayar.body || "{}");
    istekler.push({ adres, govde, headers: ayar.headers });

    if (adres.endsWith("grant_type=password")) {
      if (govde.email === "ayse@ornek.com" && govde.password === "dogru-sifre") return cevap(200, yeniOturum(govde.email));
      return cevap(400, { error_description: "Invalid login credentials" });
    }
    if (adres.endsWith("grant_type=refresh_token")) {
      // Yenileme jetonu tek kullanımlıktır
      if (govde.refresh_token === gecerliYenileme) return cevap(200, yeniOturum("ayse@ornek.com"));
      return cevap(400, { error_description: "Invalid Refresh Token" });
    }
    if (adres.endsWith("/auth/v1/signup") && !govde.email.startsWith("davetsiz")) {
      if (govde.email === "ayse@ornek.com") return cevap(422, { msg: "User already registered" });
      return secenekler.epostaOnayi
        ? cevap(200, { id: "u2", email: govde.email })   // jeton yok: önce e-posta onaylanmalı
        : cevap(200, yeniOturum(govde.email));
    }
    if (adres.endsWith("/auth/v1/logout")) return { ok: true, status: 204, json: async () => null };
    // Kayıt kapısı: davet listesinde olmayan e-posta (schema.sql > kayit_kapisi)
    if (adres.endsWith("/auth/v1/signup") && govde.email === "davetsiz@ornek.com") {
      // Gerçek Supabase'in verdiği cevap (17.11.2026'da denendi)
      return cevap(500, { code: "P0001", message: "KAYIT_DAVETLI_DEGIL" });
    }
    if (adres.endsWith("/auth/v1/signup") && govde.email === "davetsiz-eski@ornek.com") {
      // Bazı Supabase sürümlerinin genel mesajı
      return cevap(500, { code: 500, error_code: "unexpected_failure", msg: "Database error saving new user" });
    }
    // Şifre sıfırlama isteği: e-posta kayıtlı olsun olmasın aynı cevap
    if (adres.includes("/auth/v1/recover")) {
      if (secenekler.cokIstek) return cevap(429, { msg: "For security purposes, you can only request this after 42 seconds." });
      return cevap(200, {});
    }
    // Jetonun sahibi / şifre değiştirme
    if (adres.endsWith("/auth/v1/user")) {
      const jeton = ayar.headers.Authorization.replace("Bearer ", "");
      if (!jeton.startsWith("jeton-") && jeton !== "kurtarma-jetonu") return cevap(401, { msg: "invalid JWT" });
      if (ayar.method === "GET") return cevap(200, { id: "u1", email: "ayse@ornek.com" });
      if (govde.password === "dogru-sifre") return cevap(422, { msg: "New password should be different from the old password." });
      return cevap(200, { id: "u1", email: "ayse@ornek.com" });
    }
    if (adres.endsWith("/rest/v1/rpc/rolum")) return cevap(200, secenekler.rol || "uye");
    if (adres.includes("/rest/v1/izinli_epostalar")) {
      if (ayar.method === "GET") return cevap(200, [{ eposta: "ece@ornek.com", takim_id: null, kullanildi: false }]);
      if (ayar.method === "DELETE") return { ok: true, status: 204, json: async () => null };
      if (govde.eposta === "var@ornek.com") return cevap(409, { code: "23505", message: "duplicate key value violates unique constraint" });
      if (secenekler.rol !== "yonetici") return cevap(403, { code: "42501", message: "new row violates row-level security policy for table \"izinli_epostalar\"" });
      return { ok: true, status: 201, json: async () => { throw new Error("gövde yok"); } };
    }
    if (adres.endsWith("/rest/v1/rpc/takima_katil")) {
      return govde.kod === "dogrukod" ? cevap(200, "takim-1") : cevap(400, { message: "Davet kodu geçersiz" });
    }
    return cevap(404, { message: "bilinmeyen adres" });
  }
  return { sahteFetch, istekler };
}

// Elle ilerletilen saat
function sahteSaat() {
  let an = 1_000_000;
  return { simdi: () => an, ilerlet: (ms) => { an += ms; } };
}

function kur(secenekler) {
  const sunucu = sahteAuth(secenekler);
  const depolama = sahteDepolama();
  const saat = sahteSaat();
  const oturum = oturumOlustur(ADRES, ANAHTAR, depolama, sunucu.sahteFetch, saat.simdi);
  return { sunucu, depolama, saat, oturum };
}

test("başlangıçta kimse giriş yapmamış; jeton istemek hata verir", async () => {
  const { oturum } = kur();
  assert.equal(oturum.kullanici(), null);
  await assert.rejects(() => oturum.jeton(), /Giriş yapılmamış/);
});

test("girisYap: doğru bilgiyle oturum açılır, jeton verilir, oturum saklanır", async () => {
  const { oturum, depolama, sunucu } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");

  assert.deepEqual(oturum.kullanici(), { email: "ayse@ornek.com" });
  assert.equal(await oturum.jeton(), "jeton-1");
  assert.ok(depolama.kutu[OTURUM_ANAHTARI]);
  assert.equal(sunucu.istekler[0].headers.apikey, ANAHTAR);
});

test("girisYap: yanlış şifrede Türkçe hata, oturum açılmaz", async () => {
  const { oturum } = kur();
  await assert.rejects(() => oturum.girisYap("ayse@ornek.com", "yanlis"), /E-posta ya da şifre hatalı/);
  assert.equal(oturum.kullanici(), null);
});

test("şifre depolamaya ASLA yazılmaz", async () => {
  const { oturum, depolama } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  assert.equal(JSON.stringify(depolama.kutu).includes("dogru-sifre"), false);
});

test("sayfa yenilenince oturum depolamadan geri gelir", async () => {
  const { oturum, depolama, sunucu, saat } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");

  const yeniSayfa = oturumOlustur(ADRES, ANAHTAR, depolama, sunucu.sahteFetch, saat.simdi);
  assert.deepEqual(yeniSayfa.kullanici(), { email: "ayse@ornek.com" });
  assert.equal(await yeniSayfa.jeton(), "jeton-1");
});

test("bozuk kayıtlı oturum uygulamayı çökertmez", () => {
  const depolama = sahteDepolama();
  depolama.setItem(OTURUM_ANAHTARI, "{bozuk");
  const oturum = oturumOlustur(ADRES, ANAHTAR, depolama, sahteAuth().sahteFetch);
  assert.equal(oturum.kullanici(), null);
});

test("jeton: süresi dolmadan yenilenmez; dolmak üzereyken yenilenir", async () => {
  const { oturum, saat, sunucu } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");

  saat.ilerlet(30 * 60 * 1000); // 30 dakika: hâlâ geçerli
  assert.equal(await oturum.jeton(), "jeton-1");
  assert.equal(sunucu.istekler.length, 1);

  saat.ilerlet(29.5 * 60 * 1000); // bitmesine 30 saniye kaldı
  assert.equal(await oturum.jeton(), "jeton-2");
  assert.deepEqual(oturum.kullanici(), { email: "ayse@ornek.com" }); // e-posta korunur
});

test("jeton: aynı anda gelen istekler tek bir yenileme yapar", async () => {
  const { oturum, saat, sunucu } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  saat.ilerlet(61 * 60 * 1000);

  // Bir ekran açılırken üç liste birden istenir (Promise.all)
  const jetonlar = await Promise.all([oturum.jeton(), oturum.jeton(), oturum.jeton()]);
  assert.deepEqual(jetonlar, ["jeton-2", "jeton-2", "jeton-2"]);
  assert.equal(sunucu.istekler.filter((i) => i.adres.includes("refresh_token")).length, 1);
});

test("jeton: yenileme başarısızsa oturum kapanır ve yeniden giriş istenir", async () => {
  const { oturum, saat, depolama } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  // Yenileme jetonunu boz (ör. başka cihazda çıkış yapıldı)
  const kayit = JSON.parse(depolama.kutu[OTURUM_ANAHTARI]);
  const bozuk = sahteDepolama();
  bozuk.setItem(OTURUM_ANAHTARI, JSON.stringify({ ...kayit, refresh_token: "gecersiz" }));
  const eski = oturumOlustur(ADRES, ANAHTAR, bozuk, sahteAuth().sahteFetch, saat.simdi);

  saat.ilerlet(2 * 60 * 60 * 1000);
  await assert.rejects(() => eski.jeton(), /süresi doldu/);
  assert.equal(eski.kullanici(), null);
  assert.equal(bozuk.kutu[OTURUM_ANAHTARI], undefined);
});

test("kayitOl: e-posta onayı kapalıysa doğrudan giriş yapılır", async () => {
  const { oturum } = kur({ epostaOnayi: false });
  assert.deepEqual(await oturum.kayitOl("yeni@ornek.com", "uzun-bir-sifre"), { girisYapildi: true });
  assert.deepEqual(oturum.kullanici(), { email: "yeni@ornek.com" });
});

test("kayitOl: e-posta onayı açıksa giriş yapılmaz, kullanıcı onaya yönlendirilir", async () => {
  const { oturum } = kur({ epostaOnayi: true });
  assert.deepEqual(await oturum.kayitOl("yeni@ornek.com", "uzun-bir-sifre"), { girisYapildi: false });
  assert.equal(oturum.kullanici(), null);
});

test("kayitOl: kayıtlı e-postada Türkçe hata", async () => {
  const { oturum } = kur();
  await assert.rejects(() => oturum.kayitOl("ayse@ornek.com", "uzun-bir-sifre"), /zaten bir hesap var/);
});

test("cikisYap: oturum silinir; sunucuya ulaşılamasa bile", async () => {
  const { oturum, depolama, sunucu } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  await oturum.cikisYap();
  assert.equal(oturum.kullanici(), null);
  assert.equal(depolama.kutu[OTURUM_ANAHTARI], undefined);
  assert.equal(sunucu.istekler.at(-1).headers.Authorization, "Bearer jeton-1"); // çıkış kullanıcı jetonuyla

  const depolama2 = sahteDepolama();
  depolama2.setItem(OTURUM_ANAHTARI, JSON.stringify({ access_token: "j", refresh_token: "y", bitis: 9e15, email: "a@b.c" }));
  const cevrimdisi = oturumOlustur(ADRES, ANAHTAR, depolama2, async () => { throw new Error("ağ yok"); });
  await cevrimdisi.cikisYap();
  assert.equal(cevrimdisi.kullanici(), null);
});

test("takimaKatil: kodu kullanıcının jetonuyla gönderir; geçersiz kodda sunucunun mesajını verir", async () => {
  const { oturum, sunucu } = kur();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");

  assert.equal(await oturum.takimaKatil("  dogrukod "), "takim-1"); // baştaki/sondaki boşluk temizlenir
  const istek = sunucu.istekler.at(-1);
  assert.deepEqual(istek.govde, { kod: "dogrukod" });
  assert.equal(istek.headers.Authorization, "Bearer jeton-1");

  await assert.rejects(() => oturum.takimaKatil("yanlis"), /Davet kodu geçersiz/);
});

/* ---------- Davetle kayıt ve davet listesi (schema.sql > bölüm 5) ---------- */

test("kayitOl: davet listesinde olmayan e-postada anlaşılır Türkçe hata, oturum açılmaz", async () => {
  const sunucu = sahteAuth();
  const oturum = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sunucu.sahteFetch);
  await assert.rejects(() => oturum.kayitOl("davetsiz@ornek.com", "uzun-bir-sifre"), /yalnızca davetle/);
  await assert.rejects(() => oturum.kayitOl("davetsiz-eski@ornek.com", "uzun-bir-sifre"), /yalnızca davetle/);
  assert.equal(oturum.kullanici(), null);
});

test("davetEpostasi: küçük harfe çevirir, geçersizi reddeder", () => {
  assert.equal(davetEpostasi("  Ece.Demir@Ornek.COM "), "ece.demir@ornek.com");
  for (const kotu of ["", "ece", "ece@", "@ornek.com", "ece @ornek.com", "ece@ornek"]) assert.equal(davetEpostasi(kotu), null, kotu);
});

test("rolum, davetleriListele, davetEkle, davetSil: doğru adres, yöntem ve kullanıcının jetonu", async () => {
  const sunucu = sahteAuth({ rol: "yonetici" });
  const oturum = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sunucu.sahteFetch);
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");

  assert.equal(await oturum.rolum(), "yonetici");
  assert.deepEqual((await oturum.davetleriListele()).map((d) => d.eposta), ["ece@ornek.com"]);
  assert.equal(await oturum.davetEkle(" Yeni@Ornek.com ", "takim-1"), "yeni@ornek.com");
  await oturum.davetSil("yeni+etiket@ornek.com");

  const son = sunucu.istekler.slice(-4);
  assert.ok(son[0].adres.endsWith("/rest/v1/rpc/rolum"));
  assert.match(son[1].adres, /\/rest\/v1\/izinli_epostalar\?select=.*&order=olusturma\.desc$/);
  assert.deepEqual(son[2].govde, { eposta: "yeni@ornek.com", takim_id: "takim-1" });
  assert.equal(son[2].headers.Prefer, "return=minimal");
  assert.ok(son[3].adres.endsWith("izinli_epostalar?eposta=eq.yeni%2Betiket%40ornek.com")); // + ve @ kodlanır
  for (const istek of son) assert.equal(istek.headers.Authorization, "Bearer jeton-1"); // anon anahtarı değil
});

test("davetEkle: yinelenen e-posta ve yönetici olmayan kullanıcı anlaşılır hata alır", async () => {
  const yonetici = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sahteAuth({ rol: "yonetici" }).sahteFetch);
  await yonetici.girisYap("ayse@ornek.com", "dogru-sifre");
  await assert.rejects(() => yonetici.davetEkle("var@ornek.com"), /zaten davet edilmiş/);
  await assert.rejects(() => yonetici.davetEkle("gecersiz"), /Geçerli bir e-posta/);

  const uye = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sahteAuth({ rol: "uye" }).sahteFetch);
  await uye.girisYap("ayse@ornek.com", "dogru-sifre");
  assert.equal(await uye.rolum(), "uye");
  await assert.rejects(() => uye.davetEkle("yeni@ornek.com"), /row-level security/);
});

/* ---- "Beni hatırla" ----
   kalici = localStorage'ın, gecici = sessionStorage'ın yerine geçen sahte depolar. */
function hatirlaKur() {
  const sunucu = sahteAuth();
  const kalici = sahteDepolama();
  const gecici = sahteDepolama();
  const saat = sahteSaat();
  const yeni = () => oturumOlustur(ADRES, ANAHTAR, kalici, sunucu.sahteFetch, saat.simdi, gecici);
  return { sunucu, kalici, gecici, saat, yeni };
}

test("beni hatırla işaretli: oturum ve e-posta kalıcı depoda, geçicide yok", async () => {
  const { kalici, gecici, yeni } = hatirlaKur();
  await yeni().girisYap("ayse@ornek.com", "dogru-sifre", true);
  assert.ok(kalici.kutu[OTURUM_ANAHTARI]);
  assert.equal(gecici.kutu[OTURUM_ANAHTARI], undefined);
  assert.equal(kalici.kutu[EPOSTA_ANAHTARI], "ayse@ornek.com");
  // "Tarayıcı kapanıp açıldı": geçici depo silinir, oturum yine gelir
  for (const a of Object.keys(gecici.kutu)) delete gecici.kutu[a];
  assert.deepEqual(yeni().kullanici(), { email: "ayse@ornek.com" });
});

test("beni hatırla işaretsiz: oturum yalnızca geçici depoda; tarayıcı kapanınca biter", async () => {
  const { kalici, gecici, yeni } = hatirlaKur();
  const oturum = yeni();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre", false);
  assert.equal(kalici.kutu[OTURUM_ANAHTARI], undefined);
  assert.ok(gecici.kutu[OTURUM_ANAHTARI]);
  assert.equal(oturum.hatirlananEposta(), "");
  assert.equal(await oturum.jeton(), "jeton-1");
  // Aynı sekmede sayfa yenilenince oturum sürer
  assert.deepEqual(yeni().kullanici(), { email: "ayse@ornek.com" });
  // Tarayıcı kapanınca geçici depo boşalır: giriş gerekir
  for (const a of Object.keys(gecici.kutu)) delete gecici.kutu[a];
  assert.equal(yeni().kullanici(), null);
});

test("beni hatırla işaretsiz: jeton yenilenince de geçici depoda kalır", async () => {
  const { kalici, gecici, saat, yeni } = hatirlaKur();
  const oturum = yeni();
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre", false);
  saat.ilerlet(3600 * 1000);
  assert.equal(await oturum.jeton(), "jeton-2");
  assert.equal(kalici.kutu[OTURUM_ANAHTARI], undefined);
  assert.match(gecici.kutu[OTURUM_ANAHTARI], /jeton-2/);
});

test("hatırlamadan girince eski hatırlanan oturum ve e-posta silinir; çıkış e-postayı silmez", async () => {
  const { kalici, gecici, yeni } = hatirlaKur();
  await yeni().girisYap("ayse@ornek.com", "dogru-sifre", true);
  const ikinci = yeni();
  await ikinci.girisYap("ayse@ornek.com", "dogru-sifre", false);
  assert.equal(kalici.kutu[OTURUM_ANAHTARI], undefined);
  assert.equal(kalici.kutu[EPOSTA_ANAHTARI], undefined);

  const ucuncu = yeni();
  await ucuncu.girisYap("ayse@ornek.com", "dogru-sifre", true);
  await ucuncu.cikisYap();
  assert.equal(kalici.kutu[OTURUM_ANAHTARI], undefined);
  assert.equal(gecici.kutu[OTURUM_ANAHTARI], undefined);
  assert.equal(ucuncu.hatirlananEposta(), "ayse@ornek.com"); // bir sonraki girişte hazır gelsin
  assert.equal(JSON.stringify(kalici.kutu).includes("dogru-sifre"), false);
});

test("hatalı giriş denemesi hatırlama ayarını bozmaz", async () => {
  const { kalici, yeni } = hatirlaKur();
  await yeni().girisYap("ayse@ornek.com", "dogru-sifre", true);
  await assert.rejects(() => yeni().girisYap("ayse@ornek.com", "yanlis", false), /hatalı/);
  assert.ok(kalici.kutu[OTURUM_ANAHTARI]);
  assert.equal(kalici.kutu[EPOSTA_ANAHTARI], "ayse@ornek.com");
});
/* ---- Şifremi unuttum / şifre değiştirme ---- */

test("adresEkiniCoz: uygulamanın kendi ekran adreslerine dokunmaz", () => {
  assert.equal(adresEkiniCoz("#gorevler"), null);
  assert.equal(adresEkiniCoz(""), null);
  assert.equal(adresEkiniCoz("#"), null);
});

test("adresEkiniCoz: sıfırlama bağlantısının ekini çözer", () => {
  const sonuc = adresEkiniCoz("#access_token=a1&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery");
  assert.deepEqual(sonuc, { access_token: "a1", refresh_token: "r1", expires_in: 3600, tur: "recovery" });
});

test("adresEkiniCoz: süresi dolmuş ya da eksik bağlantıda Türkçe hata", () => {
  assert.match(adresEkiniCoz("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired").hata, /süresi dolmuş/);
  assert.match(adresEkiniCoz("#access_token=a1&type=recovery").hata, /eksik ya da bozuk/);
});

test("sifreSifirlamaIste: e-postayı ve dönüş adresini Supabase'e yollar", async () => {
  const { oturum, sunucu } = kur();
  await oturum.sifreSifirlamaIste("ayse@ornek.com", "https://site.ornek/");
  const istek = sunucu.istekler.at(-1);
  assert.equal(istek.adres, ADRES + "/auth/v1/recover?redirect_to=" + encodeURIComponent("https://site.ornek/"));
  assert.deepEqual(istek.govde, { email: "ayse@ornek.com" });
});

test("sifreSifirlamaIste: çok sık istenirse bekleme süresini Türkçe söyler", async () => {
  const { oturum } = kur({ cokIstek: true });
  await assert.rejects(() => oturum.sifreSifirlamaIste("ayse@ornek.com"), /42 saniye sonra/);
});

test("adrestenOturumAc: sıfırlama bağlantısıyla oturum açılır, geçici depoya yazılır", async () => {
  const { kalici, gecici, yeni } = hatirlaKur();
  const oturum = yeni();
  const sonuc = await oturum.adrestenOturumAc("#access_token=kurtarma-jetonu&expires_in=3600&refresh_token=r9&type=recovery");
  assert.deepEqual(sonuc, { tur: "recovery" });
  assert.deepEqual(oturum.kullanici(), { email: "ayse@ornek.com" });
  assert.equal(await oturum.jeton(), "kurtarma-jetonu");
  assert.ok(gecici.kutu[OTURUM_ANAHTARI]);
  assert.equal(kalici.kutu[OTURUM_ANAHTARI], undefined);
});

test("adrestenOturumAc: ek yoksa hiçbir şey yapmaz; süresi dolmuşsa hata verir", async () => {
  const { yeni } = hatirlaKur();
  const oturum = yeni();
  assert.equal(await oturum.adrestenOturumAc("#ozet"), null);
  await assert.rejects(() => oturum.adrestenOturumAc("#error=access_denied&error_code=otp_expired"), /süresi dolmuş/);
  assert.equal(oturum.kullanici(), null);
});

test("sifreDegistir: giriş yapmış kullanıcının şifresini PUT ile değiştirir; aynı şifreye Türkçe hata", async () => {
  const { oturum, sunucu } = kur();
  await assert.rejects(() => oturum.sifreDegistir("yeni-sifre-123"), /Giriş yapılmamış/);
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  await oturum.sifreDegistir("yeni-sifre-123");
  const istek = sunucu.istekler.at(-1);
  assert.ok(istek.adres.endsWith("/auth/v1/user"));
  assert.deepEqual(istek.govde, { password: "yeni-sifre-123" });
  await assert.rejects(() => oturum.sifreDegistir("dogru-sifre"), /eskisiyle aynı olamaz/);
});

test("adrestenOturumAc: jetonu sunucu reddederse teknik değil anlaşılır hata", async () => {
  const { yeni } = hatirlaKur();
  const oturum = yeni();
  await assert.rejects(() => oturum.adrestenOturumAc("#access_token=sahte&expires_in=3600&refresh_token=r&type=recovery"), /süresi dolmuş/);
  assert.equal(oturum.kullanici(), null);
});

/* ---------- Kurumlar: davetler, kod, kayıt ayarı (schema.sql > 13. bölüm) ---------- */
test("kurum davetleri, davet kodu, ayrılma ve kayıt ayarı: doğru adres, yöntem, gövde ve Türkçe hatalar", async () => {
  const istekler = [];
  const cevap = (durum, govde) => ({ ok: durum < 400, status: durum, json: async () => govde });
  const sahte = async (adres, ayar) => {
    const govde = ayar.body ? JSON.parse(ayar.body) : null;
    istekler.push({ adres, yontem: ayar.method, govde, jeton: ayar.headers.Authorization });
    if (adres.endsWith("grant_type=password")) return cevap(200, { access_token: "jeton-k", refresh_token: "y", expires_in: 3600, user: { email: govde.email } });
    if (adres.endsWith("/rpc/davetlerim")) return cevap(200, [{ takim_id: "t1", takim_ad: "Deniz Kurdu", yonetici: false }]);
    if (adres.endsWith("/rpc/daveti_kabul_et")) return govde.hedef_takim === "t1" ? cevap(200, "t1") : cevap(400, { message: "DAVET_YOK" });
    if (adres.endsWith("/rpc/davet_kodunu_yenile")) return govde.hedef_takim === "t1" ? cevap(200, "yenikod12345") : cevap(400, { message: "YETKI_YOK" });
    if (adres.endsWith("/rpc/takima_katil")) return cevap(400, { message: "KOD_KAPALI" });
    if (adres.includes("/platform_ayarlari") && ayar.method === "GET") return cevap(200, [{ kayit_acik: false, takim_siniri: 20 }]);
    if (adres.includes("/takim_davetleri") && ayar.method === "POST" && govde.eposta === "var@ornek.com") return cevap(409, { code: "23505", message: "duplicate key" });
    if (adres.includes("/takim_davetleri") && ayar.method === "GET") return cevap(200, [{ eposta: "ece@ornek.com", yonetici: true, rol_idleri: [] }]);
    return { ok: true, status: 204, json: async () => null };
  };
  const oturum = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sahte, () => 1000);
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  const son = () => istekler.at(-1);

  assert.deepEqual(await oturum.davetlerim(), [{ takim_id: "t1", takim_ad: "Deniz Kurdu", yonetici: false }]);
  assert.equal(son().jeton, "Bearer jeton-k");
  assert.equal(await oturum.davetiKabulEt("t1"), "t1");
  assert.deepEqual(son().govde, { hedef_takim: "t1" });
  await assert.rejects(() => oturum.davetiKabulEt("t2"), /artık geçerli değil/);
  await oturum.davetiReddet("t1");
  assert.ok(son().adres.endsWith("/rest/v1/rpc/daveti_reddet"));

  assert.equal(await oturum.takimDavetiEkle("t1", "  Yeni@Ornek.com ", true, ["r1"]), "yeni@ornek.com");
  assert.deepEqual(son().govde, { takim_id: "t1", eposta: "yeni@ornek.com", yonetici: true, rol_idleri: ["r1"] });
  assert.ok(son().adres.endsWith("/rest/v1/takim_davetleri"));
  await assert.rejects(() => oturum.takimDavetiEkle("t1", "bozuk"), /Geçerli bir e-posta/);
  await assert.rejects(() => oturum.takimDavetiEkle("t1", "var@ornek.com"), /zaten davet edilmiş/);
  assert.equal((await oturum.takimDavetleri("t1")).length, 1);
  assert.match(son().adres, /takim_davetleri\?select=eposta,yonetici,rol_idleri,olusturma&takim_id=eq\.t1&order=olusturma\.desc$/);
  await oturum.takimDavetiSil("t1", "a+b@ornek.com");
  assert.equal(son().yontem, "DELETE");
  assert.ok(son().adres.endsWith("takim_davetleri?takim_id=eq.t1&eposta=eq.a%2Bb%40ornek.com"));

  assert.equal(await oturum.davetKodunuYenile("t1"), "yenikod12345");
  await assert.rejects(() => oturum.davetKodunuYenile("t2"), /takım yöneticisi olmalısın/);
  await assert.rejects(() => oturum.takimaKatil("herhangi"), /koduyla katılım kapalı/);
  await oturum.takimdanAyril("t1");
  assert.equal(son().yontem, "DELETE");
  assert.ok(son().adres.endsWith("/rest/v1/takim_uyelikleri?takim_id=eq.t1"));

  assert.deepEqual(await oturum.platformAyarlari(), { kayit_acik: false, takim_siniri: 20 });
  await oturum.platformAyarla({ kayit_acik: true });
  assert.equal(son().yontem, "PATCH");
  assert.ok(son().adres.endsWith("/rest/v1/platform_ayarlari?id=eq.true"));
  assert.deepEqual(son().govde, { kayit_acik: true });
});

test("islemGecmisi ve geriAl: doğru fonksiyon ve gövde; geri alma hataları Türkçe", async () => {
  const istekler = [];
  const cevap = (durum, govde) => ({ ok: durum < 400, status: durum, json: async () => govde });
  const sahte = async (adres, ayar) => {
    const govde = ayar.body ? JSON.parse(ayar.body) : null;
    istekler.push({ adres, govde });
    if (adres.endsWith("grant_type=password")) return cevap(200, { access_token: "jeton-g", refresh_token: "y", expires_in: 3600, user: { email: govde.email } });
    if (adres.endsWith("/rpc/islem_gecmisi_listele")) return cevap(200, [{ id: 7, tablo: "gorevler", islem: "sil" }]);
    if (adres.endsWith("/rpc/geri_al")) {
      if (govde.gecmis_id === 7) return cevap(200, "g1");
      if (govde.gecmis_id === 8) return cevap(400, { message: "ZATEN_GERI_ALINDI" });
      return cevap(400, { message: "KAYIT_ZATEN_VAR" });
    }
    return cevap(404, {});
  };
  const oturum = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sahte, () => 1000);
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  assert.equal((await oturum.islemGecmisi("t1")).length, 1);
  assert.deepEqual(istekler.at(-1).govde, { hedef_takim: "t1", onceki_id: null, adet: 100 });
  await oturum.islemGecmisi("t1", 50, 20);
  assert.deepEqual(istekler.at(-1).govde, { hedef_takim: "t1", onceki_id: 50, adet: 20 });
  assert.equal(await oturum.geriAl(7), "g1");
  await assert.rejects(() => oturum.geriAl(8), /zaten geri getirilmiş/);
  await assert.rejects(() => oturum.geriAl(9), /yeniden eklenmiş/);
});

test("bildirimler, okundu, uyeligim, kendimiBagla, canliSinyaller: doğru adres, yöntem ve gövde", async () => {
  const istekler = [];
  const cevap = (durum, govde) => ({ ok: durum < 400, status: durum, json: async () => govde });
  const sahte = async (adres, ayar) => {
    const govde = ayar.body ? JSON.parse(ayar.body) : null;
    istekler.push({ adres, yontem: ayar.method, govde });
    if (adres.endsWith("grant_type=password")) return cevap(200, { access_token: "jeton-b", refresh_token: "y", expires_in: 3600, user: { email: govde.email } });
    if (adres.includes("/bildirimler?select=")) return cevap(200, [{ id: 3, okundu: false }]);
    if (adres.includes("/takim_uyelikleri?select=uye_id")) return cevap(200, [{ uye_id: "u1" }]);
    if (adres.includes("/canli_sinyal?select=")) return cevap(200, [{ tablo: "gorevler", sayac: 4 }]);
    if (adres.endsWith("/rpc/kendimi_bagla") && govde.hedef_uye === "yok") return cevap(400, { message: "UYE_YOK" });
    return { ok: true, status: 204, json: async () => null };
  };
  const oturum = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sahte, () => 1000);
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  const son = () => istekler.at(-1);
  assert.equal((await oturum.bildirimler()).length, 1);
  assert.match(son().adres, /\/rest\/v1\/bildirimler\?select=id,takim_id,tur,baslik,ekran,kayit_id,okundu,zaman&order=id\.desc&limit=50$/);
  await oturum.bildirimleriOkundu([3, "4", "x"]);
  assert.equal(son().yontem, "PATCH");
  assert.ok(son().adres.endsWith("/rest/v1/bildirimler?id=in.(3,4)"));
  assert.deepEqual(son().govde, { okundu: true });
  await oturum.bildirimleriOkundu();
  assert.ok(son().adres.endsWith("/rest/v1/bildirimler?okundu=eq.false"));
  assert.deepEqual(await oturum.uyeligim("t1"), { uye_id: "u1" });
  await oturum.kendimiBagla("t1", "u1");
  assert.deepEqual(son().govde, { hedef_takim: "t1", hedef_uye: "u1" });
  await assert.rejects(() => oturum.kendimiBagla("t1", "yok"), /kadroda yok/);
  assert.deepEqual(await oturum.canliSinyaller("t1"), [{ tablo: "gorevler", sayac: 4 }]);
  assert.ok(son().adres.endsWith("/rest/v1/canli_sinyal?select=tablo,sayac,son_kullanici&takim_id=eq.t1"));
});

test("yorumlar: liste, sayılar, ekle, düzenle, sil — doğru adres, yöntem ve gövde", async () => {
  const istekler = [];
  const cevap = (durum, govde) => ({ ok: durum < 400, status: durum, json: async () => govde });
  const sahte = async (adres, ayar) => {
    const govde = ayar.body ? JSON.parse(ayar.body) : null;
    istekler.push({ adres, yontem: ayar.method, govde });
    if (adres.endsWith("grant_type=password")) return cevap(200, { access_token: "jeton-y", refresh_token: "y", expires_in: 3600, user: { email: govde.email } });
    if (adres.includes("/yorumlar?select=") && ayar.method === "GET") return cevap(200, [{ id: 1, kayit_id: "g1" }]);
    if (adres.endsWith("/rest/v1/yorumlar") && govde.kayit_id === "silinmis") return cevap(400, { message: "KAYIT_YOK" });
    return { ok: true, status: 204, json: async () => null };
  };
  const oturum = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sahte, () => 1000);
  await oturum.girisYap("ayse@ornek.com", "dogru-sifre");
  const son = () => istekler.at(-1);
  await oturum.yorumlar("t1", "gorevler", "g 1");
  assert.match(son().adres, /yorumlar\?select=id,yazan_id,yazan_uye_id,metin,bahsedilen,olusturma,duzenleme&takim_id=eq\.t1&tablo=eq\.gorevler&kayit_id=eq\.g%201&order=id\.asc$/);
  await oturum.yorumKayitlari("t1", "projeler");
  assert.match(son().adres, /yorumlar\?select=kayit_id&takim_id=eq\.t1&tablo=eq\.projeler&limit=5000$/);
  await oturum.yorumEkle("t1", "gorevler", "g1", "Merhaba @Ece", ["u3"]);
  assert.deepEqual(son().govde, { takim_id: "t1", tablo: "gorevler", kayit_id: "g1", metin: "Merhaba @Ece", bahsedilen: ["u3"] });
  await assert.rejects(() => oturum.yorumEkle("t1", "gorevler", "silinmis", "x"), /kayıt silinmiş/);
  await oturum.yorumDuzenle("7", "yeni");
  assert.equal(son().yontem, "PATCH");
  assert.ok(son().adres.endsWith("/rest/v1/yorumlar?id=eq.7"));
  assert.deepEqual(son().govde, { metin: "yeni" });
  await oturum.yorumSil(7);
  assert.equal(son().yontem, "DELETE");
  assert.ok(son().adres.endsWith("/rest/v1/yorumlar?id=eq.7"));
});

test("dosya ekleri: Storage'a yükle / indir / sil ve ekler tablosu; Storage hataları Türkçe", async () => {
  global.yolKodla = require("../js/ek.js").yolKodla; // tarayıcıda js/ek.js'ten gelir
  const istekler = [];
  const cevap = (durum, govde) => ({ ok: durum < 400, status: durum, json: async () => govde, blob: async () => "BLOB" });
  const sahte = async (adres, ayar) => {
    istekler.push({ adres, yontem: ayar.method, govde: ayar.body, basliklar: ayar.headers });
    if (adres.endsWith("grant_type=password")) return cevap(200, { access_token: "jeton-d", refresh_token: "y", expires_in: 3600, user: { email: "a@ornek.com" } });
    if (adres.includes("/object/ekler/t1/gorevler/g1/buyuk")) return cevap(413, { statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
    if (adres.includes("/object/ekler/t1/gorevler/g1/html")) return cevap(400, { statusCode: "415", error: "invalid_mime_type", message: "mime type text/html is not supported" });
    if (adres.includes("/object/ekler/yetkisiz")) return cevap(400, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
    if (adres.includes("/object/ekler/kovasiz")) return cevap(400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found" });
    if (adres.includes("/rest/v1/ekler?select=")) return cevap(200, [{ id: 1, kayit_id: "g1" }]);
    return cevap(200, {});
  };
  const oturum = oturumOlustur(ADRES, ANAHTAR, sahteDepolama(), sahte, () => 1000);
  await oturum.girisYap("a@ornek.com", "dogru-sifre");
  const son = () => istekler.at(-1);
  await oturum.dosyaYukle("t1/gorevler/g 1/ab-fis.jpg", "VERI", "image/jpeg");
  assert.equal(son().adres, ADRES + "/storage/v1/object/ekler/t1/gorevler/g%201/ab-fis.jpg");
  assert.equal(son().yontem, "POST");
  assert.equal(son().govde, "VERI");
  assert.equal(son().basliklar["Content-Type"], "image/jpeg");
  assert.equal(son().basliklar["x-upsert"], "false", "üzerine yazma yok");
  assert.equal(son().basliklar.Authorization, "Bearer jeton-d");
  assert.equal(await oturum.dosyaIndir("t1/gorevler/g1/ab.pdf"), "BLOB");
  assert.equal(son().adres, ADRES + "/storage/v1/object/authenticated/ekler/t1/gorevler/g1/ab.pdf");
  assert.equal(son().basliklar["Content-Type"], undefined);
  await oturum.dosyaSil("t1/gorevler/g1/ab.pdf");
  assert.equal(son().yontem, "DELETE");
  await assert.rejects(() => oturum.dosyaYukle("t1/gorevler/g1/buyuk.pdf", "x", "application/pdf"), /çok büyük/);
  await assert.rejects(() => oturum.dosyaYukle("t1/gorevler/g1/html.html", "x", "text/html"), /türü eklenemez/);
  await assert.rejects(() => oturum.dosyaYukle("yetkisiz/x", "x", "application/pdf"), /yetkin yok/);
  await assert.rejects(() => oturum.dosyaYukle("kovasiz/x", "x", "application/pdf"), /guncelleme-ekler\.sql/);
  assert.equal((await oturum.ekler("t1", "gorevler", "g1")).length, 1);
  assert.match(son().adres, /\/rest\/v1\/ekler\?select=id,yol,ad,tur,boyut,yukleyen_id,yukleyen_uye_id,olusturma&takim_id=eq\.t1&tablo=eq\.gorevler&kayit_id=eq\.g1&order=id\.asc$/);
  await oturum.ekKaydet("t1", "gorevler", "g1", "t1/gorevler/g1/ab.pdf", "Teklif.pdf");
  assert.deepEqual(JSON.parse(son().govde), { takim_id: "t1", tablo: "gorevler", kayit_id: "g1", yol: "t1/gorevler/g1/ab.pdf", ad: "Teklif.pdf" });
  await oturum.ekKaydiSil(3);
  assert.ok(son().adres.endsWith("/rest/v1/ekler?id=eq.3"));
  await oturum.ekKayitlari("t1", "butce_kalemleri");
  assert.match(son().adres, /ekler\?select=kayit_id&takim_id=eq\.t1&tablo=eq\.butce_kalemleri&limit=5000$/);
});
