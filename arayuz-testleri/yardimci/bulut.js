// Sahte Supabase: tarayıcının https://sahte-proje.supabase.co isteklerini yakalar.
// Hiçbir istek internete çıkmaz. Tablolar için testler/sahte-supabase.js kullanılır.
// GERÇEK KURALLARI (RLS) DENEMEZ; onlar gerçek PostgreSQL üzerinde ayrıca denenir.
// Burada denenen: ekranın sunucudan gelen cevaplara doğru davranması.
const { sahteSupabase } = require("../../testler/sahte-supabase.js");

const ADRES = "https://sahte-proje.supabase.co"; // gerçek proje adlarında "-" olmaz
const KULLANICI = { email: "deniz@ornek.test", sifre: "deneme-sifresi", id: "00000000-0000-4000-8000-000000000001" };

const b64 = (veri) => Buffer.from(JSON.stringify(veri)).toString("base64url");

/* secenekler:
     tablolar : { gorevler: [...] } başlangıç satırları
     rpc      : { ad: (govde) => cevap | { durum, govde } }
     faktorler: [{ id, status: "verified", factor_type: "totp" }] hesapta iki adımlı giriş açık (doğru kod: 123456)
     yazmaRed : ["gorevler"] bu tabloda güncelleme 0 satır değiştirir (RLS'nin yaptığı gibi) */
async function bulutKur(context, { tablolar = {}, rpc = {}, yazmaRed = [], faktorler = [] } = {}) {
  const sahte = sahteSupabase();
  for (const [ad, satirlar] of Object.entries(tablolar)) sahte.tablolar[ad] = satirlar.map((s) => ({ surum: 1, ...s }));
  const kayit = { tablolar: sahte.tablolar, istekler: [], soketler: [], jetonlar: new Set(), jetonOmru: 3600, faktorler, kurtarma: [] };
  const aallar = new Map(); // jeton -> aal
  const dogrulanmis = () => kayit.faktorler.some((f) => f.status === "verified");
  let sira = 0;

  const kullanici = () => ({ id: KULLANICI.id, email: KULLANICI.email, factors: kayit.faktorler.map((f) => ({ ...f })) });
  const oturumVer = (aal = "aal1") => {
    const jeton = [b64({ alg: "HS256" }), b64({ sub: KULLANICI.id, n: ++sira, aal }), "imza"].join(".");
    kayit.jetonlar.add(jeton);
    aallar.set(jeton, aal);
    return { access_token: jeton, refresh_token: "yenile-" + aal + "-" + sira, expires_in: kayit.jetonOmru, user: kullanici() };
  };

  function yetki(yol, govde, yontem, jeton) {
    if (yol.startsWith("/auth/v1/token?grant_type=password")) {
      return govde.email === KULLANICI.email && govde.password === KULLANICI.sifre
        ? [200, oturumVer()] : [400, { msg: "Invalid login credentials" }];
    }
    if (yol.startsWith("/auth/v1/token?grant_type=refresh_token")) return [200, oturumVer(govde.refresh_token.split("-")[1])];
    if (yol.startsWith("/auth/v1/logout")) return [204, null];
    if (!kayit.jetonlar.has(jeton)) return [401, { msg: "invalid JWT" }];
    if (kayit.oturumKapandi) return [403, { error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" }];
    if (yol === "/auth/v1/user" && yontem === "GET") return [200, kullanici()];
    if (yol === "/auth/v1/factors" && yontem === "POST") {
      const f = { id: "f" + (++sira), status: "unverified", factor_type: "totp" };
      kayit.faktorler.push(f);
      return [200, { id: f.id, type: "totp", totp: { secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", uri: "otpauth://totp/Seyir:deniz@ornek.test?algorithm=SHA1&digits=6&issuer=Seyir&period=30&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP" } }];
    }
    const [, id, islem] = yol.match(/^\/auth\/v1\/factors\/([\w-]+)(?:\/(\w+))?$/) || [];
    const faktor = kayit.faktorler.find((f) => f.id === id);
    if (faktor && islem === "challenge") return [200, { id: "soru-" + id, expires_at: 0 }];
    if (faktor && islem === "verify") {
      if (govde.challenge_id !== "soru-" + id || govde.code !== "123456") return [422, { msg: "Invalid TOTP code entered" }];
      faktor.status = "verified";
      return [200, oturumVer("aal2")];
    }
    if (faktor && yontem === "DELETE") {
      if (faktor.status === "verified" && aallar.get(jeton) !== "aal2") return [422, { msg: "AAL2 required to unenroll verified factor" }];
      kayit.faktorler = kayit.faktorler.filter((f) => f !== faktor);
      return [200, { id }];
    }
    return [404, { msg: "yok" }];
  }

  await context.route("**/js/ayarlar.js", (route) => route.fulfill({
    contentType: "text/javascript",
    body: "window.TAKIM_AYARLARI = " + JSON.stringify({ VERI_KATMANI: "supabase", SUPABASE_URL: ADRES, SUPABASE_ANON_KEY: "sahte-anon" }) + ";",
  }));

  await context.route(ADRES + "/**", async (route) => {
    const istek = route.request();
    const yol = istek.url().slice(ADRES.length);
    const govde = istek.postDataJSON();
    const jeton = (istek.headers().authorization || "").replace("Bearer ", "");
    kayit.istekler.push({ yontem: istek.method(), yol, govde, jeton });

    let durum, cevap;
    const rpcAdi = (yol.match(/^\/rest\/v1\/rpc\/(\w+)/) || [])[1];
    const herkeseAcik = rpcAdi === "basvuru_formu" || rpcAdi === "basvuru_gonder";
    if (yol.startsWith("/storage/v1/object/")) {
      [durum, cevap] = [200, {}]; // dosya var sayılır; istekler kayit.istekler'den denetlenir
    } else if (yol.startsWith("/auth/")) {
      [durum, cevap] = yetki(yol, govde, istek.method(), jeton);
    } else if (!herkeseAcik && !kayit.jetonlar.has(jeton)) {
      [durum, cevap] = [401, { message: "JWT expired" }];
    } else if (!herkeseAcik && rpcAdi !== "kurtarma_kodu_kullan" && dogrulanmis() && aallar.get(jeton) !== "aal2") {
      [durum, cevap] = [403, { code: "42501", message: "IKINCI_ADIM" }]; // schema.sql > istek_kapisi
    } else if (rpcAdi === "kurtarma_kodu_sayisi" && !rpc[rpcAdi]) {
      [durum, cevap] = [200, kayit.kurtarma.length];
    } else if (rpcAdi === "kurtarma_kodlari_uret") {
      kayit.kurtarma = Array.from({ length: 10 }, (_, i) => "aaaa-bbbb-000" + i);
      [durum, cevap] = [200, kayit.kurtarma];
    } else if (rpcAdi === "kurtarma_kodu_kullan") {
      const dogru = kayit.kurtarma.includes(govde.kod);
      if (dogru) { kayit.faktorler = []; kayit.kurtarma = []; }
      [durum, cevap] = [200, dogru ? "tamam" : "yanlis"];
    } else if (rpcAdi) {
      const sonuc = rpc[rpcAdi] ? rpc[rpcAdi](govde) : rpcAdi === "yetkilerim" ? { yonetici: true, rol_idleri: [] } : [];
      [durum, cevap] = sonuc && sonuc.durum ? [sonuc.durum, sonuc.govde] : [200, sonuc];
    } else {
      const tablo = yol.match(/^\/rest\/v1\/(\w+)/)[1];
      if (istek.method() === "PATCH" && yazmaRed.includes(tablo)) [durum, cevap] = [200, []];
      else {
        const y = await sahte.sahteFetch(istek.url(), { method: istek.method(), body: istek.postData() });
        [durum, cevap] = [y.status, await y.json()];
      }
    }
    await route.fulfill({
      status: durum,
      headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
      body: cevap === null ? "" : JSON.stringify(cevap),
    });
  });

  // Anlık güncelleme kanalı: gelen mesajları saklar; test isterse ws.send ile cevap yollar
  await context.routeWebSocket(/sahte-proje\.supabase\.co/, (ws) => {
    const soket = { ws, gelen: [] };
    kayit.soketler.push(soket);
    ws.onMessage((m) => soket.gelen.push(JSON.parse(m)));
  });
  return kayit;
}

async function girisYap(page, { sifre = KULLANICI.sifre } = {}) {
  await page.goto("/uygulama");
  await page.locator("#giris-formu [name=email]").fill(KULLANICI.email);
  await page.locator("#giris-sifre").fill(sifre);
  await page.getByRole("button", { name: "Giriş yap" }).click();
}

module.exports = { bulutKur, girisYap, KULLANICI };
