// Herkese açık başvuru formu (/basvuru#anahtar). Kişiler uydurmadır.
const { test, expect } = require("../yardimci/temel.js");
const { bulutKur } = require("../yardimci/bulut.js");

const ANAHTAR = "0123456789abcdef";
const FORM = { takim_adi: "Mavi Takım", tur: "takim", renk: "", logo: "", baslik: "Takıma katıl", aciklama: "Yeni üyeler arıyoruz.", alanlar: ["Yazılım", "Mekanik"], telefon_iste: true };

async function ac(page, context, rpc = {}) {
  const gelen = [];
  await bulutKur(context, { rpc: { basvuru_formu: () => [FORM], basvuru_gonder: (g) => { gelen.push(g); return "tamam"; }, ...rpc } });
  await page.goto("/basvuru#" + ANAHTAR);
  return gelen;
}
async function doldur(page) {
  await page.locator("#b-ad").fill("Ada Örnek");
  await page.locator("#b-eposta").fill("ada@ornek.test");
  await page.locator("#b-telefon").fill("0500 000 00 11");
  await page.locator("#b-alan").selectOption("Yazılım");
  await page.locator("#b-onay").check();
}
const gonder = (page) => page.locator(".basvuru-gonder").click();

test("giriş yapmadan başvuru gönderilir", async ({ page, context }) => {
  const gelen = await ac(page, context);
  await expect(page.getByRole("heading", { name: "Takıma katıl" })).toBeVisible();
  await doldur(page);
  await gonder(page);
  await expect(page.getByRole("heading", { name: "Başvurun alındı" })).toBeFocused();
  expect(gelen).toHaveLength(1);
  expect(gelen[0]).toMatchObject({ form_anahtari: ANAHTAR, b_ad: "Ada Örnek", b_eposta: "ada@ornek.test", b_alan: "Yazılım", b_onay: true, b_tuzak: "" });
});

test("eksik bilgide gönderilmez, hatalar alanların altında çıkar", async ({ page, context }) => {
  const gelen = await ac(page, context);
  await page.locator("#b-eposta").fill("e-posta-degil");
  await gonder(page);
  for (const ad of ["ad", "eposta", "onay"]) await expect(page.locator("#b-" + ad + "-hata")).toBeVisible();
  await expect(page.locator("#b-ad")).toBeFocused();
  await expect(page.locator("#b-ad")).toHaveAttribute("aria-invalid", "true");
  expect(gelen).toEqual([]);
});

test.describe("sunucu reddederse", () => {
  test.use({ izinliHatalar: ["status of 400"] });
  test("yazılanlar durur ve yeniden denenebilir", async ({ page, context }) => {
    await ac(page, context, { basvuru_gonder: () => ({ durum: 400, govde: { message: "BASVURU_COK" } }) });
    await doldur(page);
    await gonder(page);
    await expect(page.locator(".form-hata")).toBeVisible();
    await expect(page.locator(".form-hata")).toContainText("çok fazla başvuru"); // teknik kod değil, anlaşılır cümle
    await expect(page.locator("#b-ad")).toHaveValue("Ada Örnek");
    await expect(page.locator(".basvuru-gonder")).toBeEnabled();
  });
});

test("kapalı formda ve eksik bağlantıda açıklama görünür", async ({ page, context }) => {
  await ac(page, context, { basvuru_formu: () => [] });
  await expect(page.getByRole("heading", { name: "Bu form şu an kapalı" })).toBeVisible();
  await page.goto("about:blank");
  await page.goto("/basvuru");
  await expect(page.getByRole("heading", { name: "Bağlantı eksik" })).toBeVisible();
});

test("sayfa yenilenince yazılanlar kaybolmaz, onay yeniden istenir", async ({ page, context }) => {
  await ac(page, context);
  await doldur(page);
  await page.reload();
  await expect(page.locator("#b-ad")).toHaveValue("Ada Örnek");
  await expect(page.locator("#b-onay")).not.toBeChecked();
});

test("bot tuzağı insana görünmez ve sekme tuşuyla gelinmez", async ({ page, context }) => {
  await ac(page, context);
  const tuzak = page.locator("[name=web_sitesi]");
  await expect(tuzak).toHaveAttribute("tabindex", "-1");
  await expect(tuzak).not.toBeInViewport();
});
