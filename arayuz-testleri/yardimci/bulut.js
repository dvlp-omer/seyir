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
     yazmaRed : ["gorevler"] bu tabloda güncelleme 0 satır değiştirir (RLS'nin yaptığı gibi) */
async function bulutKur(context, { tablolar = {}, rpc = {}, yazmaRed = [] } = {}) {
  const sahte = sahteSupabase();
  for (const [ad, satirlar] of Object.entries(tablolar)) sahte.tablolar[ad] = satirlar.map((s) => ({ surum: 1, ...s }));
  const kayit = { tablolar: sahte.tablolar, istekler: [], soketler: [], jetonlar: new Set(), jetonOmru: 3600 };
  let sira = 0;

  const oturumVer = () => {
    const jeton = [b64({ alg: "HS256" }), b64({ sub: KULLANICI.id, n: ++sira }), "imza"].join(".");
    kayit.jetonlar.add(jeton);
    return { access_token: jeton, refresh_token: "yenile-" + sira, expires_in: kayit.jetonOmru, user: { id: KULLANICI.id, email: KULLANICI.email } };
  };

  function yetki(yol, govde) {
    if (yol.startsWith("/auth/v1/token?grant_type=password")) {
      return govde.email === KULLANICI.email && govde.password === KULLANICI.sifre
        ? [200, oturumVer()] : [400, { msg: "Invalid login credentials" }];
    }
    if (yol.startsWith("/auth/v1/token?grant_type=refresh_token")) return [200, oturumVer()];
    if (yol.startsWith("/auth/v1/logout")) return [204, null];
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
    if (yol.startsWith("/auth/")) {
      [durum, cevap] = yetki(yol, govde);
    } else if (!herkeseAcik && !kayit.jetonlar.has(jeton)) {
      [durum, cevap] = [401, { message: "JWT expired" }];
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
