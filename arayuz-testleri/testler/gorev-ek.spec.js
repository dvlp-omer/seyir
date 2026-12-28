// Görevlerde öncelik, kontrol listesi ve tekrar
const { test, expect, ekranaGit, pencere } = require("../yardimci/temel.js");

const kart = (page, ad) => page.locator(".gorev-kart", { hasText: ad });
async function gorevlereGit(page, adres = "/uygulama?ornek=sirket") {
  await page.goto(adres);
  await ekranaGit(page, "gorevler");
  await expect(page.locator(".pano")).toBeVisible();
}
const alan = (page, ad) => pencere(page).locator('[name="' + ad + '"]');
const gun = (fark) => { const d = new Date(); d.setDate(d.getDate() + fark); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

test("kontrol listesi: Enter alta madde açar, işaret ve silme kaydedilir, kartta sayısı yazar", async ({ page }) => {
  await gorevlereGit(page);
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await alan(page, "baslik").fill("Test havuzu hazırlığı");
  await alan(page, "oncelik").selectOption("yuksek");
  await pencere(page).getByRole("button", { name: "+ Madde ekle" }).click();
  await page.keyboard.type("Kabloları topla");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Pilleri doldur");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Silinecek");
  await expect(pencere(page)).toBeVisible(); // Enter formu göndermedi
  await pencere(page).locator(".kontrol-listesi li").nth(2).getByRole("button", { name: "Maddeyi sil" }).click();
  await pencere(page).locator(".kontrol-listesi [type=checkbox]").first().check();
  await pencere(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(kart(page, "Test havuzu hazırlığı")).toContainText("Yüksek öncelik");
  await expect(kart(page, "Test havuzu hazırlığı")).toContainText("1/2");
  await kart(page, "Test havuzu hazırlığı").locator(".kart-baslik").click();
  await expect(pencere(page).locator(".kontrol-listesi [type=text]")).toHaveCount(2);
  await expect(pencere(page).locator(".kontrol-listesi [type=text]").nth(1)).toHaveValue("Pilleri doldur");
  await expect(pencere(page).locator(".kontrol-listesi [type=checkbox]").first()).toBeChecked();
});

test("kontrol listesi yarım kalan taslakta da geri gelir", async ({ page }) => {
  await gorevlereGit(page);
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await alan(page, "baslik").fill("Yarım iş");
  await pencere(page).getByRole("button", { name: "+ Madde ekle" }).click();
  await page.keyboard.type("Birinci madde");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await expect(pencere(page).locator(".kontrol-listesi [type=text]")).toHaveValue("Birinci madde");
});

test("tekrar eden görev bitince sıradaki açılır; geri alınıp yeniden bitirilince ikilenmez", async ({ page }) => {
  await gorevlereGit(page);
  const ad = "Sunucu yedeklerini denetle";
  await expect(kart(page, ad)).toContainText("Her hafta");
  await kart(page, ad).getByRole("button", { name: /"Yapılıyor" sütununa/ }).click();
  await kart(page, ad).getByRole("button", { name: /"Bitti" sütununa/ }).click();
  await expect(page.locator("#bildirim")).toContainText("Sıradaki açıldı");
  await expect(kart(page, ad)).toHaveCount(2);
  await expect(page.locator('.sutun[data-durum="yapilacak"] .gorev-kart', { hasText: ad })).toContainText("12 gün kaldı");
  const biten = page.locator('.sutun[data-durum="bitti"] .gorev-kart', { hasText: ad });
  await biten.getByRole("button", { name: /"Yapılıyor" sütununa/ }).click();
  await page.locator('.sutun[data-durum="yapiliyor"] .gorev-kart', { hasText: ad }).getByRole("button", { name: /"Bitti" sütununa/ }).click();
  await expect(biten).toHaveCount(1);
  await expect(kart(page, ad)).toHaveCount(2);
});

test.describe("form denetimi", () => {
test.use({ izinliHatalar: ["Tekrar eden görevin bitiş tarihi olmalı"] });

test("formdan bitirmek de sıradakini açar; tarihsiz tekrar kabul edilmez", async ({ page }) => {
  await gorevlereGit(page);
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await alan(page, "baslik").fill("Aylık sayım");
  await alan(page, "tekrar").selectOption("aylik");
  await pencere(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(pencere(page).locator(".form-hata")).toContainText("bitiş tarihi olmalı");
  await alan(page, "bitis_tarihi").fill(gun(2));
  await pencere(page).getByRole("button", { name: "Kaydet" }).click();
  await kart(page, "Aylık sayım").locator(".kart-baslik").click();
  await alan(page, "durum").selectOption("bitti");
  await pencere(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(kart(page, "Aylık sayım")).toHaveCount(2);
});

});

test("tablo: önceliğe göre sıralar, süzer; toplu öncelik ve toplu bitirme çalışır", async ({ page }) => {
  await gorevlereGit(page);
  await page.getByRole("button", { name: "Tablo", exact: true }).click();
  await page.getByRole("button", { name: "Öncelik", exact: true }).click();
  await expect(page.locator(".gorev-tablosu tbody tr").first()).toContainText("Yüksek");
  await page.locator('tr:has-text("Sunucu yedeklerini denetle") [data-sec]').check();
  await page.getByRole("button", { name: "Toplu değiştir" }).click();
  await alan(page, "oncelik").selectOption("yuksek");
  await alan(page, "durum").selectOption("bitti");
  await pencere(page).getByRole("button", { name: "Hepsine uygula" }).click();
  await expect(page.locator('tr:has-text("Sunucu yedeklerini denetle")')).toHaveCount(2);
  await page.locator("#gorev-durum-filtre").selectOption("oncelikli");
  await expect(page.locator(".gorev-tablosu tbody tr")).toHaveCount(2); // klinik işi + yeni açılan tekrar
});

test("telefon: form ve pano yana taşmaz; İngilizcede Türkçe etiket kalmaz", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await gorevlereGit(page, "/uygulama?ornek=sirket&dil=en");
  // kişi adları Türkçe kalır; uygulamanın etiketleri çevrilmiş olmalı
  expect(await page.locator(".pano").innerText()).not.toMatch(/öncelik|hafta|kaldı|gecikti|Yapıl/);
  await expect(page.locator(".pano")).toContainText("High priority");
  await kart(page, "Release the booking calendar").locator(".kart-baslik").click();
  await expect(pencere(page)).toContainText("Checklist");
  await expect(pencere(page).locator(".kontrol-listesi [type=text]").first()).toHaveValue("Make a test booking");
  await expect(pencere(page)).toContainText("Every week");
  expect(await pencere(page).evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
