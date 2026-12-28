// Hesabım: verilerimi indir, hesabımı sil; bulutta takım silme; gizlilik sayfası (sahte sunucu)
const fs = require("node:fs");
const { test, expect, ekranaGit, pencere } = require("../yardimci/temel.js");
const { bulutKur, girisYap, KULLANICI } = require("../yardimci/bulut.js");

const tablolar = () => ({ takimlar: [{ id: "t1", ad: "Mavi Takım" }], gorevler: [], ekler: [{ id: 1, takim_id: "t1", yol: "t1/gorevler/g1/fis.png" }] });
const ozet = (takimlar, kurulum = false) => () => ({ takimlar, kurulum_yoneticisi: kurulum });
const TEK = [{ id: "t1", ad: "Mavi Takım", sonuc: "silinecek" }, { id: "t2", ad: "Şen Ekip", sonuc: "devredilecek" }];
const kart = (page) => page.locator("#hesap-karti");
const sira = (bulut, desen) => bulut.istekler.findIndex((i) => desen.test(i.yontem + " " + i.yol));

async function ayarlaraGir(page) {
  await girisYap(page);
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  await ekranaGit(page, "ayarlar");
}

test("verilerim JSON dosyası olarak iner", async ({ page, context }) => {
  await bulutKur(context, { tablolar: tablolar(), rpc: { verilerim: () => ({ hesap: { eposta: KULLANICI.email } }) } });
  await ayarlaraGir(page);
  const [dosya] = await Promise.all([page.waitForEvent("download"), kart(page).getByRole("button", { name: "Verilerimi indir" }).click()]);
  expect(dosya.suggestedFilename()).toMatch(/^seyir-verilerim-\d{4}-\d\d-\d\d\.json$/);
  expect(JSON.parse(fs.readFileSync(await dosya.path(), "utf8")).hesap.eposta).toBe(KULLANICI.email);
});

test.describe("hesap silme", () => {
  test.use({ izinliHatalar: ["Failed to load resource", "E-posta ya da şifre hatalı", "sırada değişti", "could not find the function", "veritabanı güncellenmeli"] });

  test("ne olacağını gösterir, şifre ister; önce dosyalar sonra hesap silinir, girişe döner", async ({ page, context }) => {
    const bulut = await bulutKur(context, { tablolar: tablolar(), rpc: { hesap_silme_ozeti: ozet(TEK), hesabimi_sil: () => ({ durum: 200, govde: null }) } });
    await ayarlaraGir(page);
    await kart(page).getByRole("button", { name: "Hesabımı sil" }).click();
    await expect(pencere(page)).toContainText("Senden başka üyesi yok");
    await expect(pencere(page)).toContainText("Şen Ekip");
    const sil = pencere(page).getByRole("button", { name: "Hesabımı kalıcı olarak sil" });
    await sil.click();
    await expect(pencere(page).locator(".form-hata")).toHaveText("Şifreni yaz.");
    await pencere(page).locator("[name=sifre]").fill("yanlis-sifre");
    await sil.click();
    await expect(pencere(page).locator(".form-hata")).toContainText("şifre hatalı");
    expect(sira(bulut, /storage|hesabimi_sil/)).toBe(-1);
    await pencere(page).locator("[name=sifre]").fill(KULLANICI.sifre);
    await sil.click();
    await expect(page.locator("#giris-formu")).toBeVisible();
    await expect(page.locator("#giris-formu [name=email]")).toHaveValue(""); // hatırlanan e-posta da silinir
    const dosya = sira(bulut, /^DELETE \/storage\/v1\/object\/ekler\/t1\/gorevler\/g1\/fis\.png/);
    const hesap = sira(bulut, /rpc\/hesabimi_sil/);
    expect(dosya).toBeGreaterThan(-1);
    expect(hesap).toBeGreaterThan(dosya);
    expect(bulut.istekler[hesap].govde).toEqual({ silinecek_takimlar: ["t1"] });
    await page.reload();
    await expect(page.locator("#giris-formu")).toBeVisible();
  });

  test("iki adım açıksa kod da istenir", async ({ page, context }) => {
    const bulut = await bulutKur(context, { tablolar: tablolar(), faktorler: [{ id: "f0", status: "verified", factor_type: "totp" }], rpc: { hesap_silme_ozeti: ozet([]), hesabimi_sil: () => ({ durum: 200, govde: null }) } });
    await girisYap(page);
    await page.locator("#ikinci-adim-formu [name=kod]").fill("123456");
    await page.getByRole("button", { name: "Doğrula" }).click();
    await ekranaGit(page, "ayarlar");
    await kart(page).getByRole("button", { name: "Hesabımı sil" }).click();
    await pencere(page).locator("[name=sifre]").fill(KULLANICI.sifre);
    const sil = pencere(page).getByRole("button", { name: "Hesabımı kalıcı olarak sil" });
    await sil.click();
    await expect(pencere(page).locator(".form-hata")).toHaveText("Kod 6 rakamdan oluşur.");
    await pencere(page).locator("[name=kod]").fill("123456");
    await sil.click();
    await expect(page.locator("#giris-formu")).toBeVisible();
    expect(sira(bulut, /rpc\/hesabimi_sil/)).toBeGreaterThan(-1);
  });

  test("ekipler bu sırada değiştiyse dosya bile silinmez", async ({ page, context }) => {
    let kez = 0;
    const bulut = await bulutKur(context, { tablolar: tablolar(), rpc: { hesap_silme_ozeti: () => ozet(kez++ ? [{ ...TEK[0], sonuc: "devredilecek" }] : TEK)() } });
    await ayarlaraGir(page);
    await kart(page).getByRole("button", { name: "Hesabımı sil" }).click();
    await pencere(page).locator("[name=sifre]").fill(KULLANICI.sifre);
    await pencere(page).getByRole("button", { name: "Hesabımı kalıcı olarak sil" }).click();
    await expect(pencere(page).locator(".form-hata")).toContainText("bu sırada değişti");
    expect(sira(bulut, /DELETE|hesabimi_sil/)).toBe(-1);
  });

  test("tek yöneticiyse silme düğmesi çıkmaz, ne yapacağı yazar", async ({ page, context }) => {
    await bulutKur(context, { tablolar: tablolar(), rpc: { hesap_silme_ozeti: ozet([{ id: "t1", ad: "Mavi Takım", sonuc: "engel" }], true) } });
    await ayarlaraGir(page);
    await kart(page).getByRole("button", { name: "Hesabımı sil" }).click();
    await expect(pencere(page)).toContainText("birini yönetici yap");
    await expect(pencere(page)).toContainText("tek yöneticisi sensin");
    await expect(pencere(page).locator('[type="submit"]')).toHaveCount(0);
  });

  test("veritabanı güncellenmemişse nedenini yazar", async ({ page, context }) => {
    const yok = () => ({ durum: 404, govde: { code: "PGRST202", message: "Could not find the function public.verilerim without parameters in the schema cache" } });
    await bulutKur(context, { tablolar: tablolar(), rpc: { verilerim: yok, hesap_silme_ozeti: yok } });
    await ayarlaraGir(page);
    await kart(page).getByRole("button", { name: "Verilerimi indir" }).click();
    await expect(page.locator("#bildirim")).toContainText("guncelleme-hesap.sql");
  });

  test("İngilizce pencerede Türkçe yazı kalmaz", async ({ page, context }) => {
    await bulutKur(context, { tablolar: tablolar(), rpc: { hesap_silme_ozeti: ozet([{ id: "a", ad: "A", sonuc: "silinecek" }, { id: "b", ad: "B", sonuc: "devredilecek" }, { id: "c", ad: "C", sonuc: "kalir" }]) } });
    await page.goto("/uygulama?dil=en");
    await page.locator("#giris-formu [name=email]").fill(KULLANICI.email);
    await page.locator("#giris-sifre").fill(KULLANICI.sifre);
    await page.locator('[data-islem="giris"]').click();
    await ekranaGit(page, "ayarlar");
    expect(await kart(page).innerText()).not.toMatch(/[şğıİçöüŞĞÇÖÜ]/);
    await kart(page).getByRole("button", { name: "Delete my account" }).click();
    await expect(pencere(page)).toContainText("Only your membership");
    expect(await pencere(page).innerText()).not.toMatch(/[şğıİçöüŞĞÇÖÜ]/);
  });
});

test("bulutta takım silme: önce dosyalar, sonra tek istekle takım; içindeki kayıtlar tek tek silinmez", async ({ page, context }) => {
  const cok = Array.from({ length: 1001 }, (_, i) => ({ id: i + 1, takim_id: "t1", yol: "t1/gorevler/g1/" + i + ".png" })); // iki sayfa
  const bulut = await bulutKur(context, { tablolar: { ...tablolar(), ekler: cok, talepler: [{ id: "x1", takim_id: "t1", tur: "harcama", baslik: "Kablo", tutar: 10, durum: "bekliyor" }] } });
  await girisYap(page);
  await ekranaGit(page, "takim");
  page.on("dialog", (d) => d.accept());
  await page.locator('[data-eylem="takim-sil"]').click();
  await expect(page.locator("#bildirim")).toContainText("silindi", { timeout: 20000 });
  const silmeler = bulut.istekler.filter((i) => i.yontem === "DELETE").map((i) => i.yol.split("?")[0]);
  expect(silmeler).toHaveLength(1002);
  expect(silmeler.slice(-2)).toEqual(["/storage/v1/object/ekler/t1/gorevler/g1/1000.png", "/rest/v1/takimlar"]);
});

test("gizlilik sayfası açılır, telefonda yana taşmaz", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/gizlilik");
  await expect(page.getByRole("heading", { name: "Gizlilik ve kişisel veriler" })).toBeVisible();
  await expect(page.locator(".taslak-serit")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
