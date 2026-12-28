// Telefona bildirim: Ayarlar kartı, çıkış, bildirime dokunma (tarayıcının abonelik servisi taklit edilir)
const { test, expect, ekranaGit } = require("../yardimci/temel.js");
const { bulutKur, girisYap, KULLANICI } = require("../yardimci/bulut.js");

const UC = "https://fcm.googleapis.com/fcm/send/cihaz-1";
const kart = (page) => page.locator("#push-karti");
const cagri = (bulut, ad) => bulut.istekler.filter((i) => i.yol.startsWith("/rest/v1/rpc/" + ad)).map((i) => i.govde);

async function kur(page, context, { izin = "granted", rpc = {} } = {}) {
  let kayit = null;
  const bulut = await bulutKur(context, {
    tablolar: { takimlar: [{ id: "t1", ad: "Mavi Takım" }, { id: "t2", ad: "Kırmızı Takım" }], gorevler: [],
      bildirimler: [{ id: 7, kullanici_id: KULLANICI.id, takim_id: "t2", tur: "gorev", baslik: "Sana görev verildi: Deneme", ekran: "gorevler", kayit_id: "g1", okundu: false, zaman: new Date().toISOString() }] },
    rpc: {
      push_abone_ol: (g) => { kayit = { gunluk: g.p_gunluk ?? (kayit ? kayit.gunluk : true) }; return { durum: 200, govde: null }; },
      push_abone_sil: () => { kayit = null; return { durum: 200, govde: null }; },
      push_durumu: () => ({ durum: 200, govde: kayit }), push_deneme: () => ({ durum: 200, govde: 1 }), ...rpc,
    },
  });
  await context.route("**/functions/v1/bildirim-gonder", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: '{"anahtar":"AQID"}' }));
  await page.addInitScript(({ uc, izinSonucu }) => {
    const bayt = Uint8Array.from([1, 2, 3]).buffer; // "AQID"
    const yaz = (v) => (v ? sessionStorage.setItem("sahte-abone", "1") : sessionStorage.removeItem("sahte-abone"));
    const abonelik = { endpoint: uc, options: { applicationServerKey: bayt }, toJSON: () => ({ endpoint: uc, keys: { p256dh: "P", auth: "A" } }), unsubscribe: async () => { yaz(false); return true; } };
    const pushManager = { getSubscription: async () => (sessionStorage.getItem("sahte-abone") ? abonelik : null), subscribe: async () => { yaz(true); return abonelik; } };
    Object.defineProperty(ServiceWorkerContainer.prototype, "ready", { get: async () => ({ pushManager }) });
    let durum = sessionStorage.getItem("sahte-izin") || "default";
    Object.defineProperty(Notification, "permission", { get: () => durum });
    Notification.requestPermission = async () => { durum = izinSonucu; sessionStorage.setItem("sahte-izin", durum); return durum; };
  }, { uc: UC, izinSonucu: izin });
  await girisYap(page);
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  return bulut;
}

test("açılır, deneme gönderilir, günlük özet kapatılır; yenileyince sürer; çıkışta cihaz silinir", async ({ page, context }) => {
  const bulut = await kur(page, context);
  await ekranaGit(page, "ayarlar");
  await kart(page).getByRole("button", { name: "Bu cihazda aç" }).click();
  await expect(kart(page)).toContainText("Etkin");
  expect(cagri(bulut, "push_abone_ol")).toEqual([{ p_uc: UC, p_p256dh: "P", p_auth: "A", p_dil: "tr", p_gunluk: null }]);
  await kart(page).getByRole("button", { name: "Deneme gönder" }).click();
  await expect(page.locator("#bildirim")).toContainText("yola çıktı");
  await kart(page).locator("#push-gunluk").uncheck();
  await expect.poll(() => cagri(bulut, "push_abone_ol").at(-1).p_gunluk).toBe(false);

  const onceki = cagri(bulut, "push_abone_ol").length;
  await page.reload();
  await expect(kart(page)).toContainText("Etkin");
  await expect(kart(page).locator("#push-gunluk")).not.toBeChecked(); // yenileme tercihi bozmaz
  await expect.poll(() => cagri(bulut, "push_abone_ol").length).toBe(onceki + 1);

  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await expect(page.locator("#giris-formu")).toBeVisible();
  expect(cagri(bulut, "push_abone_sil")).toEqual([{ p_uc: UC }]);
  expect(await page.evaluate(() => sessionStorage.getItem("sahte-abone"))).toBeNull();
});

test("bildirimden gelince doğru takım ve ekran açılır, bildirim okundu olur; açık uygulamada mesajla da", async ({ page, context }) => {
  const bulut = await kur(page, context);
  await page.goto("/uygulama?bildirim=7");
  await expect(page.locator("#takim-sec option:checked")).toHaveText("Kırmızı Takım");
  await expect(page).toHaveURL(/\/uygulama#gorevler$/);
  expect(bulut.istekler.some((i) => i.yontem === "PATCH" && i.yol.includes("bildirimler?id=in.(7)") && i.govde.okundu === true)).toBe(true);
  const mesaj = () => page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { tur: "seyir-bildirim", bildirim_id: null, ekran: "ozet" } })));
  // Form açıkken gelen dokunuş yazılanı bozmaz
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await mesaj();
  await expect(page).toHaveURL(/#gorevler$/);
  await page.keyboard.press("Escape");
  await mesaj();
  await expect(page).toHaveURL(/#ozet$/);
});

test.describe("açılamazsa", () => {
  test.use({ izinliHatalar: ["bildirim iznini vermedi", "Failed to load resource", "henüz kurulmamış", "could not find the function"] });

  test("izin verilmezse ya da sunucu kurulu değilse nedenini söyler, açılmış görünmez", async ({ page, context }) => {
    const bulut = await kur(page, context, { izin: "denied" });
    await ekranaGit(page, "ayarlar");
    await kart(page).getByRole("button", { name: "Bu cihazda aç" }).click();
    await expect(page.locator("#bildirim")).toContainText("bildirim iznini vermedi");
    await expect(kart(page).getByRole("button", { name: "Bu cihazda aç" })).toBeEnabled();
    expect(cagri(bulut, "push_abone_ol")).toEqual([]);
  });

  test("veritabanı güncellenmemişse kurulum notu", async ({ page, context }) => {
    await kur(page, context, { rpc: { push_abone_ol: () => ({ durum: 404, govde: { message: "Could not find the function public.push_abone_ol in the schema cache" } }) } });
    await ekranaGit(page, "ayarlar");
    await kart(page).getByRole("button", { name: "Bu cihazda aç" }).click();
    await expect(page.locator("#bildirim")).toContainText("henüz kurulmamış");
    await expect(kart(page)).not.toContainText("Etkin");
  });
});
