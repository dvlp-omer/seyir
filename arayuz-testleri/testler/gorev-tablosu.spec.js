// Görevler > Tablo görünümü (şirket demosu ve bulut)
const fs = require("fs");
const { test, expect, ekranaGit, pencere, alan } = require("../yardimci/temel.js");
const { bulutKur, girisYap } = require("../yardimci/bulut.js");

const satirlar = (page) => page.locator(".gorev-tablosu tbody tr");
const tabloyaGec = async (page) => {
  await ekranaGit(page, "gorevler");
  await page.getByRole("button", { name: "Tablo", exact: true }).click();
  await expect(satirlar(page).first()).toBeVisible();
};

test("sıralar, süzer ve görünümü hatırlar", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await tabloyaGec(page);
  await expect(satirlar(page)).toHaveCount(19);
  await page.getByRole("button", { name: "Görev", exact: true }).click();
  await expect(satirlar(page).first()).toContainText("Fatura listesini bağla");
  await page.getByRole("button", { name: "Görev", exact: true }).click();
  await expect(page.locator('th[aria-sort="descending"]')).toContainText("Görev");
  await expect(satirlar(page).first()).toContainText("Ürün");
  await page.locator("#gorev-durum-filtre").selectOption("geciken");
  await expect(satirlar(page)).toHaveCount(2);
  await page.reload();
  await expect(satirlar(page)).toHaveCount(19);
  await page.getByRole("button", { name: "Pano", exact: true }).click();
  await expect(page.locator(".pano")).toBeVisible();
});

test.describe("form denetimi", () => {
test.use({ izinliHatalar: ["Değiştirilecek en az bir alan seç"] });
test("toplu değiştirir; süzgeçle ekrandan çıkan görev seçimden düşer", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await tabloyaGec(page);
  await page.locator("#hepsini-sec").check();
  await expect(page.locator("#toplu-cubuk")).toContainText("19 görev seçildi");
  await page.locator("#gorev-durum-filtre").selectOption("geciken");
  await expect(page.locator("#toplu-cubuk")).toContainText("2 görev seçildi");
  await page.getByRole("button", { name: "Toplu değiştir" }).click();
  await pencere(page).getByRole("button", { name: "Hepsine uygula" }).click();
  await expect(pencere(page).getByRole("alert")).toContainText("en az bir alan");
  await alan(page, "sorumlu_id").selectOption({ label: "Selin Acar" });
  await alan(page, "bitis_tarihi").fill("2099-01-01");
  await pencere(page).getByRole("button", { name: "Hepsine uygula" }).click();
  await expect(pencere(page)).toBeHidden();
  await expect(page.getByText("Bu süzgeçte görev yok")).toBeVisible();
  await page.locator("#gorev-durum-filtre").selectOption("");
  await expect(satirlar(page).filter({ hasText: "1 Ocak 2099" })).toHaveCount(2);
  await expect(satirlar(page).filter({ hasText: "1 Ocak 2099" }).first()).toContainText("Selin Acar");
});

});

test("yarım kalan toplu form başka görevlere taşınmaz", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await tabloyaGec(page);
  const ac = async (sira) => {
    await page.locator("[data-sec]").nth(sira).check();
    await page.getByRole("button", { name: "Toplu değiştir" }).click();
  };
  await ac(0);
  await alan(page, "durum").selectOption("yapilacak");
  await page.reload();
  await ac(1);
  await expect(alan(page, "durum")).toHaveValue("_");
  await page.reload();
  await ac(0);
  await expect(alan(page, "durum")).toHaveValue("yapilacak");
});

test("Excel dosyası görünen satırları içerir", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await tabloyaGec(page);
  await page.locator("#gorev-durum-filtre").selectOption("bitti");
  await expect(satirlar(page)).toHaveCount(8);
  const [indirme] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Excel'e aktar" }).click()]);
  expect(indirme.suggestedFilename()).toMatch(/^gorevler-\d{4}-\d\d-\d\d\.csv$/);
  const metin = fs.readFileSync(await indirme.path(), "utf8");
  expect(metin.split("\r\n")).toHaveLength(9);
  expect(metin).toContain("Sunucu kurulumu;;Bitti;Normal;Onur Tekin;Müşteri portalı;");
});

test("yalnızca görme yetkisi olan seçim kutusu görmez", async ({ page, context }) => {
  await bulutKur(context, {
    tablolar: {
      takimlar: [{ id: "t1", ad: "Mavi Ekip", ayarlar: { tur: "sirket" } }],
      takim_rolleri: [{ id: "r0", takim_id: "t1", ad: "Çalışan", temel: true, yetkiler: { gorevler: "gorur" }, olusturma: "2026-01-01" }],
      gorevler: [{ id: "g1", takim_id: "t1", baslik: "Kablo", aciklama: "", durum: "yapilacak", sorumlu_id: "", bitis_tarihi: "", toplanti_id: "", proje_id: "" }],
    },
    rpc: { yetkilerim: () => ({ yonetici: false, rol_idleri: [] }) },
  });
  await girisYap(page);
  await tabloyaGec(page);
  await expect(satirlar(page)).toHaveCount(1);
  await expect(page.locator(".gorev-tablosu input")).toHaveCount(0);
});
