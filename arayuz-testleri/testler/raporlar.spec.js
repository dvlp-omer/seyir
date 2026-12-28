// Ekip raporu ve müşteri raporu (logolu PDF)
const { test, expect, ekranaGit, butunBolumleriAc } = require("../yardimci/temel.js");

test("müşteri raporu: logo ve işler var; sorumlu adı, gecikme ve para yok; iş çıkarılır, not düz metin olarak girer", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await butunBolumleriAc(page);
  await ekranaGit(page, "raporlar");
  await page.getByRole("button", { name: "Müşteri raporu" }).click();
  await page.locator("#rapor-proje").selectOption({ label: "Müşteri portalı" });
  const rapor = page.locator(".musteri-raporu");
  await expect(rapor.locator("h2")).toHaveText("Müşteri portalı");
  await expect(rapor.locator(".rapor-kurum img")).toBeVisible();
  await expect(rapor).toContainText("Örnek Lojistik");
  await expect(rapor).toContainText("2 / 6 iş tamamlandı");
  for (const gizli of ["Kerem", "Onur", "₺", "gecik", "Gecik"]) await expect(rapor).not.toContainText(gizli);

  await page.getByRole("button", { name: "Çıkar: Kullanıcı yetkilerini kur" }).click();
  await expect(rapor).not.toContainText("Kullanıcı yetkilerini kur");
  await expect(rapor).toContainText("2 / 5 iş tamamlandı");
  await page.locator("#rapor-notu").fill("Merhaba <b>ekip</b>");
  await expect(page.locator("#rapor-notu-metni")).toHaveText("Merhaba <b>ekip</b>");

  // Kâğıtta hazırlık araçları görünmez
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#rapor-notu")).toBeHidden();
  await expect(page.locator("#ornek-bant")).toBeHidden();
  await expect(rapor.locator("h2")).toBeVisible();
  await expect(rapor).toContainText("Sunucu kurulumu");
  await expect(rapor.getByRole("button")).toHaveCount(0);
  await page.emulateMedia({ media: "screen" });

  // Başka projeye geçince önceki müşterinin notu taşınmaz
  await page.locator("#rapor-proje").selectOption({ label: "Randevu sayfası" });
  await expect(rapor.locator("h2")).toHaveText("Randevu sayfası");
  await expect(page.locator("#rapor-notu-metni")).toBeHidden();
  await expect(page.locator("#rapor-notu")).toHaveValue("");
});

test("ekip raporu: logo, bütçede projelerin planı; yazdırınca dosya adı rapora göre", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.basilan = document.title; }; });
  await page.goto("/uygulama?ornek=sirket");
  await butunBolumleriAc(page);
  await ekranaGit(page, "raporlar");
  await expect(page.locator(".rapor-kurum img")).toBeVisible();
  await expect(page.locator(".rapor-liste li", { hasText: "Randevu sayfası" })).toContainText("₺6.000 aşıldı");
  await page.getByRole("button", { name: "Yazdır / PDF" }).click();
  expect(await page.evaluate(() => window.basilan)).toMatch(/^Rapor - Örnek Dijital Ajans - /);
});

test("yazdırma: açılış animasyonu bölümleri boş bırakmaz", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await butunBolumleriAc(page);
  await ekranaGit(page, "raporlar");
  await expect(page.locator(".rapor-bolum").first()).toBeVisible();
  await page.emulateMedia({ media: "print" });
  expect(await page.locator(".rapor-bolum").evaluateAll((b) => b.map((x) => getComputedStyle(x).animationName + getComputedStyle(x).opacity))).toEqual(Array(await page.locator(".rapor-bolum").count()).fill("none1"));
});
