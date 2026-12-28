// Görev panosu, yerel kip (veri tarayıcıda)
const { test, expect, ekranaGit, pencere, alan, kaydet, sutun, takimKur, gorevEkle } = require("../yardimci/temel.js");

test.beforeEach(async ({ page }) => {
  await takimKur(page);
  await ekranaGit(page, "gorevler");
});

test("görev eklenir ve sayfa yenilenince durur", async ({ page }) => {
  await gorevEkle(page, { baslik: "Pervane siparişi ver", aciklama: "İki adet", bitis_tarihi: "2030-05-10" });
  const kart = sutun(page, "yapilacak").locator(".gorev-kart");
  await expect(kart).toContainText("Pervane siparişi ver");
  await expect(kart).toContainText("İki adet");
  await page.reload();
  await expect(kart).toContainText("Pervane siparişi ver");
});

test("başlık boşsa kaydetmez ve nedenini söyler", async ({ page }) => {
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await kaydet(page);
  await expect(pencere(page).getByRole("alert")).toHaveText('"Görev" alanı boş bırakılamaz.');
  await expect(pencere(page)).toBeVisible();
});

test("düğmeyle sütun değiştirir, klavye odağı aynı görevde kalır", async ({ page }) => {
  await gorevEkle(page, { baslik: "Kabloları etiketle" });
  const ileri = sutun(page, "yapilacak").locator('[data-eylem="ileri"]');
  await ileri.focus();
  await page.keyboard.press("Enter");
  const tasinan = sutun(page, "yapiliyor").locator(".gorev-kart");
  await expect(tasinan).toContainText("Kabloları etiketle");
  await expect(tasinan.locator('[data-eylem="ileri"]')).toBeFocused();
  await expect(page.locator("#bildirim")).toContainText("Yapılıyor");
});

test("sürükle-bırakla sütun değiştirir", async ({ page }) => {
  await gorevEkle(page, { baslik: "Kamerayı test et" });
  await sutun(page, "yapilacak").locator(".gorev-kart").dragTo(sutun(page, "bitti"));
  await expect(sutun(page, "bitti").locator(".gorev-kart")).toContainText("Kamerayı test et");
  await expect(sutun(page, "yapilacak").locator(".gorev-kart")).toHaveCount(0);
});

test("düzenlenir; silmeden önce onay sorulur", async ({ page }) => {
  await gorevEkle(page, { baslik: "Eski ad" });
  await page.getByRole("button", { name: "Düzenle: Eski ad" }).click();
  await alan(page, "baslik").fill("Yeni ad");
  await kaydet(page);
  await expect(page.locator(".gorev-kart")).toContainText("Yeni ad");

  await page.getByRole("button", { name: "Düzenle: Yeni ad" }).click();
  page.once("dialog", (d) => d.dismiss());
  await pencere(page).locator("[data-sil]").click();
  await expect(pencere(page)).toBeVisible(); // vazgeçti: görev duruyor

  page.once("dialog", (d) => d.accept());
  await pencere(page).locator("[data-sil]").click();
  await expect(page.getByText("Henüz görev yok")).toBeVisible();
});

test("yarım kalan form sayfa yenilenince geri gelir", async ({ page }) => {
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await alan(page, "baslik").fill("Yarım kalan görev");
  await page.reload();
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  await expect(pencere(page)).toContainText("Kaydedilmemiş taslağın geri yüklendi");
  await expect(alan(page, "baslik")).toHaveValue("Yarım kalan görev");
});

test("kullanıcının yazdığı HTML çalışmaz, yazı olarak görünür (XSS)", async ({ page }) => {
  const kotu = '<img src=x onerror="window.sizdi=1">';
  await gorevEkle(page, { baslik: kotu, aciklama: kotu });
  await expect(page.locator(".gorev-kart .kart-baslik")).toHaveText(kotu);
  await expect(page.locator(".gorev-kart img")).toHaveCount(0);
  expect(await page.evaluate(() => window.sizdi)).toBeUndefined();
});

test("toplantı kararı göreve dönüşür", async ({ page }) => {
  await ekranaGit(page, "toplantilar");
  await page.getByRole("button", { name: "+ Yeni toplantı" }).click();
  await alan(page, "baslik").fill("Haftalık toplantı");
  await alan(page, "kararlar").fill("Motor teklifleri toplanacak\nHavuz günü seçilecek");
  await kaydet(page);
  await page.locator('[data-eylem="karardan-gorev"]').first().click();
  await expect(alan(page, "baslik")).toHaveValue("Motor teklifleri toplanacak");
  await kaydet(page);
  await expect(page.getByText("Görev oluşturuldu")).toHaveCount(1);
  await ekranaGit(page, "gorevler");
  await expect(sutun(page, "yapilacak")).toContainText("Motor teklifleri toplanacak");
});
