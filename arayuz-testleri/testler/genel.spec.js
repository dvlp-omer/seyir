// Bütün ekranlar, telefon görünümü, İngilizce arayüz, arama, çevrimdışı açılma
const { test, expect, ekranaGit, pencere, takimKur, gorevEkle } = require("../yardimci/temel.js");

const menudekiler = (page) => page.locator("#menu [data-ekran]").evaluateAll((d) => d.map((e) => e.dataset.ekran));
const tasma = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("örnek takımda bütün ekranlar hatasız açılır", async ({ page }) => {
  await page.goto("/uygulama?ornek=1");
  await expect(page.locator("#takim-sec")).toContainText("Örnek Su Altı Takımı");
  const ekranlar = await menudekiler(page);
  expect(ekranlar.length).toBeGreaterThan(15);
  for (const ad of ekranlar) {
    await ekranaGit(page, ad);
    await expect(page.locator("#ekran"), ad).not.toBeEmpty();
    await expect(page.locator("#ekran .hata-kutusu"), ad).toHaveCount(0);
  }
});

test("örnek mod gerçek kayıtlara dokunmaz", async ({ page }) => {
  await page.goto("/uygulama?ornek=1");
  await expect(page.locator("#ornek-bant")).toBeVisible();
  await page.goto("/uygulama");
  await expect(page.locator("#ilk-takim")).toBeVisible(); // gerçek tarafta hâlâ takım yok
});

test.describe("telefon", () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });

  test("bütün ekranlar \"Daha fazla\"dan açılır ve yana taşmaz", async ({ page }) => {
    await page.goto("/uygulama?ornek=1");
    await expect(page.locator("#takim-sec")).toContainText("Örnek");
    for (const ad of await menudekiler(page)) {
      await page.locator("[data-daha-fazla]").tap();
      await pencere(page).locator('[data-ekran="' + ad + '"]').tap();
      await expect(page.locator('#menu [data-ekran="' + ad + '"]')).toHaveAttribute("aria-current", "page");
      await expect(page.locator("#ekran"), ad).not.toBeEmpty();
      expect(await tasma(page), ad + " yana taşıyor").toBeLessThanOrEqual(0);
    }
  });
});

test.describe("İngilizce", () => {
  test("arayüz çevrilir, kullanıcının yazdığı çevrilmez", async ({ page }) => {
    await takimKur(page, "Kargo");
    await ekranaGit(page, "gorevler");
    await gorevEkle(page, { baslik: "Bütçe" }); // sözlükte de olan bir sözcük
    await page.goto("/uygulama?dil=en#gorevler");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { name: "Task board" })).toBeVisible();
    await expect(page.locator(".gorev-kart .kart-baslik")).toHaveText("Bütçe");
    await expect(page.locator("#takim-sec")).toContainText("Kargo");
  });

  test("hiçbir ekranda çevrilmemiş Türkçe yazı kalmaz", async ({ page }) => {
    await page.goto("/uygulama?dil=en&ornek=1");
    await expect(page.locator("#takim-sec")).toContainText("Sample Underwater Team");
    const kalan = [];
    for (const ad of await menudekiler(page)) {
      await ekranaGit(page, ad);
      kalan.push(...await page.evaluate((ekran) => {
        const cevrilmez = /Elif Aydın|Mert Şahin|MŞ|Zeynep Arslan|Baran Koç|Can Öztürk|İpek Yıldız|Atatürk|Türkçe/g; // özel adlar, dil adı
        const gezgin = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const bulunan = [];
        for (let d = gezgin.nextNode(); d; d = gezgin.nextNode()) {
          if (d.parentElement.closest("script, style, textarea, [data-cevirme], [hidden]")) continue;
          if (/[şğıİçöüŞĞÇÖÜ]/.test(d.data.replace(cevrilmez, ""))) bulunan.push(ekran + ": " + d.data.trim());
        }
        return bulunan;
      }, ad));
    }
    expect(kalan).toEqual([]);
  });
});

test("Ctrl+K arama Türkçe harf farkını önemsemez, Enter açar", async ({ page }) => {
  await page.goto("/uygulama?ornek=1");
  await expect(page.locator("#takim-sec")).toContainText("Örnek");
  await page.keyboard.press("Control+k");
  await page.locator("#arama-kutu").fill("itici");
  await expect(page.locator("#arama-sonuc")).toContainText("İtici motorlar için fiyat teklifi al");
  await page.keyboard.press("Enter");
  await expect(pencere(page).locator("#arama-kutu")).toHaveCount(0);
  await expect(page.locator('#menu [data-ekran="gorevler"]')).toHaveAttribute("aria-current", "page");
});

test("koyu tema seçimi yenileyince korunur", async ({ page }) => {
  await takimKur(page);
  await page.evaluate(() => localStorage.setItem("takim-asistani:tema", "koyu"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "koyu");
});

test.describe("çevrimdışı", () => {
  // İnternet yokken sw.js'in kendi ağ denemesi konsola düşer
  test.use({ serviceWorkers: "allow", izinliHatalar: ["ERR_INTERNET_DISCONNECTED", "Failed to load resource"] });
  test("bir kez açılan uygulama internetsiz de açılır, veriler durur", async ({ page, context }) => {
    await takimKur(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // artık service worker üzerinden
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator("#takim-sec")).toContainText("Deneme Takımı");
  });
});
