// Menüdeki bölümler: şirket sade başlar, yönetici bölüm açar / kapatır, kapalı bölüme çıkmaz yol kalmaz
const { test, expect, ekranaGit, pencere, takimKur } = require("../yardimci/temel.js");
const { bulutKur, girisYap } = require("../yardimci/bulut.js");

const menudekiler = (page) => page.locator("#menu [data-ekran]").evaluateAll((d) => d.map((e) => e.dataset.ekran));
const SADE = ["ozet", "gorevler", "projeler", "takvim", "toplantilar", "paydaslar", "butce", "talepler", "takim", "ayarlar"];

test("şirket demosu 10 ekranla açılır; Bölüm ekle ile açılan bölüm menüye gelir, kaydı durur", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await expect(page.locator("#takim-sec")).toContainText("Örnek Dijital Ajans");
  expect(await menudekiler(page)).toEqual(SADE);
  await page.locator("#menu [data-bolumler]").click();
  const kart = page.locator("#bolumler-karti");
  await expect(kart).toBeInViewport();
  await expect(kart).not.toContainText("undefined");
  await expect(kart.getByRole("checkbox", { name: /^Görevler/ })).toBeChecked();
  await kart.getByRole("checkbox", { name: /^Envanter/ }).check();
  await kart.getByRole("button", { name: "Bölümleri kaydet" }).click();
  await ekranaGit(page, "malzemeler");
  await expect(page.locator("#ekran .hata-kutusu")).toHaveCount(0);
  await expect(page.locator("#ekran .bos")).toHaveCount(0);

  await ekranaGit(page, "ayarlar");
  await kart.getByRole("button", { name: "Sade menü" }).click();
  await kart.getByRole("button", { name: "Bölümleri kaydet" }).click();
  await expect(page.locator('#menu [data-ekran="malzemeler"]')).toHaveCount(0);
  expect(await menudekiler(page)).toEqual(SADE);
});

test("kapalı bölümün adresi nedenini yazıp Özet'i açar; Özet ve Takvim'de kapalı bölüme düğme yok", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket#mesajlar");
  await expect(page.locator("#bildirim")).toContainText("bölümü kapalı. Yönetici Ayarlar'dan açabilir.");
  await expect(page.locator('#menu [data-ekran="ozet"]')).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/#ozet$/);
  const hedefler = await page.locator('#ekran [data-eylem="git"]').evaluateAll((d) => d.map((e) => e.dataset.id));
  for (const h of hedefler) expect(SADE).toContain(h);
  await expect(page.locator("#ekran")).not.toContainText("Son tarih");
  await ekranaGit(page, "takvim");
  await expect(page.locator(".aciklama-satiri")).toHaveText("Toplantıİzinli");
});

test("yeni şirket sade, yeni takım bütün bölümlerle başlar; Kurum formu menüyü bozmaz", async ({ page }) => {
  await takimKur(page);
  expect((await menudekiler(page)).length).toBeGreaterThan(15);
  await expect(page.locator("#menu [data-bolumler]")).toHaveCount(0);
  await page.evaluate(() => localStorage.clear());
  await page.goto("/uygulama");
  await page.reload();
  await page.locator('[name="ilk-tur"][value="sirket"]').check();
  await page.locator("#ilk-takim-ad").fill("Deneme Ajansı");
  await page.getByRole("button", { name: "Oluştur", exact: true }).click();
  await expect(page.locator("#takim-sec")).toContainText("Deneme Ajansı");
  expect(await menudekiler(page)).toEqual(SADE);
  await ekranaGit(page, "ozet");
  await expect(page.getByRole("button", { name: "Son tarih ekle" })).toHaveCount(0);
  await ekranaGit(page, "ayarlar");
  await page.getByRole("button", { name: "Kurum ayarlarını kaydet" }).click();
  await expect(page.locator("#bildirim")).toContainText("Kurum ayarları kaydedildi");
  expect(await menudekiler(page)).toEqual(SADE);
});

test("telefon: alt çubuk dolu kalır, Bölüm ekle Daha fazla'nın içinde", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/uygulama?ornek=sirket");
  await expect(page.locator("#menu button:visible")).toHaveText(["Özet", "Görevler", "Projeler", "Takvim", "Daha fazla"]);
  await expect(page.locator(".yan-alt")).toBeHidden(); // yan menünün alt yazıları telefonda yer kaplamasın
  await page.locator("[data-daha-fazla]").click();
  await pencere(page).getByRole("button", { name: "Bölüm ekle" }).click();
  await expect(page.locator("#bolumler-karti")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("bulut: var olan şirketin menüsü değişmez; yönetici olmayan Bölüm ekle görmez", async ({ page, context }) => {
  await bulutKur(context, {
    tablolar: {
      takimlar: [{ id: "t1", ad: "Mavi Ekip", ayarlar: { tur: "sirket", kapali_sekmeler: ["etkinlikler"] } }],
      takim_rolleri: [{ id: "r1", takim_id: "t1", ad: "Üye", temel: true, yetkiler: { gorevler: "duzenler", mesajlar: "gorur" } }],
    },
    rpc: { yetkilerim: () => ({ yonetici: false, rol_idleri: [] }) },
  });
  await girisYap(page);
  await expect(page.locator('#menu [data-ekran="mesajlar"]')).toBeVisible();
  await expect(page.locator("#menu [data-bolumler]")).toHaveCount(0);
});
