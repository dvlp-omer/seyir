// Talepler ve onay: yerel (şirket demosu) ve bulut (sahte sunucu)
const { test, expect, ekranaGit, pencere, alan } = require("../yardimci/temel.js");
const { bulutKur, girisYap, KULLANICI } = require("../yardimci/bulut.js");

const satir = (page, ad) => page.locator(".talep-satir", { hasText: ad });

test("demo: talep onaylanınca gider bütçeye yazılır, özetteki sayı düşer; red neden ister", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await expect(page.locator('.yonetici-kutu[data-id="talepler"] b')).toHaveText("2");
  await expect(page.locator(".saglik", { hasText: "Randevu sayfası" })).toContainText("%120 harcandı, aşıldı");
  await ekranaGit(page, "talepler");
  await page.getByRole("button", { name: "Onayla: Test telefonu (2 adet)" }).click();
  await pencere(page).getByRole("button", { name: "Onayla" }).click();
  await expect(satir(page, "Test telefonu")).toHaveCount(0);

  await page.getByRole("button", { name: "Reddet: Kullanılabilirlik" }).click();
  await pencere(page).getByRole("button", { name: "Reddet" }).click();
  await expect(pencere(page).getByRole("alert")).toContainText("boş bırakılamaz");
  await alan(page, "not").fill("Önümüzdeki aya kalsın");
  await pencere(page).getByRole("button", { name: "Reddet" }).click();
  await page.getByRole("button", { name: "Sonuçlanan" }).click();
  await expect(satir(page, "Kullanılabilirlik")).toContainText("Önümüzdeki aya kalsın");
  await expect(satir(page, "Test telefonu")).toContainText("Onaylandı");

  await ekranaGit(page, "butce");
  await expect(page.locator(".butce-satir", { hasText: "Test telefonu (2 adet)" })).toHaveCount(1);
  await expect(page.locator(".proje-butce li", { hasText: "Müşteri portalı" })).toContainText("₺98.000");
  await ekranaGit(page, "ozet");
  await expect(page.locator('.yonetici-kutu[data-id="talepler"]')).toHaveCount(0);
});

test.describe("form denetimi", () => {
test.use({ izinliHatalar: ["Tutar 0'dan büyük olmalı"] });
test("demo: yeni talep açılır, 0 tutar kabul edilmez, geri çekilir; planlanan bütçe değişir", async ({ page }) => {
  await page.goto("/uygulama?ornek=sirket");
  await ekranaGit(page, "talepler");
  await page.getByRole("button", { name: "+ Yeni talep" }).click();
  await alan(page, "baslik").fill("Fuar bileti <b>2</b>");
  await alan(page, "tutar").fill("0");
  await pencere(page).getByRole("button", { name: "Onaya gönder" }).click();
  await expect(pencere(page).getByRole("alert")).toContainText("0'dan büyük");
  await alan(page, "tutar").fill("1200");
  await pencere(page).getByRole("button", { name: "Onaya gönder" }).click();
  await expect(satir(page, "Fuar bileti <b>2</b>")).toContainText("₺1.200");
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Geri çek: Fuar bileti" }).click();
  await expect(satir(page, "Fuar bileti")).toHaveCount(0);

  await ekranaGit(page, "butce");
  await page.getByRole("button", { name: "Planı düzenle" }).click();
  await pencere(page).getByLabel("Müşteri portalı (₺)").fill("50000");
  await pencere(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(page.locator(".proje-butce li", { hasText: "Müşteri portalı" })).toContainText("₺30.000 aşıldı");
});
});

const TALEP = { takim_id: "t1", tur: "harcama", tutar: 500, kategori: "Diğer", proje_id: "", gerekli_tarih: "", aciklama: "", durum: "bekliyor", karar_veren_ad: "", karar_notu: "", karar_zamani: null, butce_kalem_id: "" };
const kur = (context, seviye, rpc = {}) => bulutKur(context, {
  tablolar: {
    takimlar: [{ id: "t1", ad: "Mavi Ekip", ayarlar: { tur: "sirket" } }],
    takim_rolleri: [{ id: "r0", takim_id: "t1", ad: "Çalışan", temel: true, yetkiler: { talepler: seviye }, olusturma: "2026-01-01" }],
    talepler: [{ ...TALEP, id: "a", baslik: "Benim talebim", talep_eden_id: KULLANICI.id, talep_eden_ad: "deniz" },
      { ...TALEP, id: "b", baslik: "Arkadaşın talebi", talep_eden_id: "baska", talep_eden_ad: "Nur Örnek", surum: 3 }],
  },
  rpc: { yetkilerim: () => ({ yonetici: false, rol_idleri: [] }), ...rpc },
});

test("bulut: onaylayan başkasının talebine görülen sürümle karar verir, kendininkine veremez; bütçeyi istemci yazmaz", async ({ page, context }) => {
  const bulut = await kur(context, "duzenler", { talep_karari: () => null });
  await girisYap(page);
  await ekranaGit(page, "talepler");
  await expect(page.getByRole("button", { name: "Onayla: Benim talebim" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Düzenle: Arkadaşın talebi" })).toHaveCount(0);
  await page.getByRole("button", { name: "Onayla: Arkadaşın talebi" }).click();
  await pencere(page).getByRole("button", { name: "Onayla" }).click();
  await expect(pencere(page)).toBeHidden();
  expect(bulut.istekler.find((i) => i.yol.endsWith("/rpc/talep_karari")).govde)
    .toEqual({ talep_kimligi: "b", karar: "onaylandi", karar_aciklamasi: "", beklenen_surum: 3 });
  expect(bulut.istekler.filter((i) => i.yontem !== "GET" && /butce_kalemleri|\/talepler/.test(i.yol))).toEqual([]);
});

test("bulut: çalışan karar düğmesi görmez; 'değişiklikler kaydedilmez' notu yerine kendi açıklaması çıkar", async ({ page, context }) => {
  await kur(context, "gorur");
  await girisYap(page);
  await ekranaGit(page, "talepler");
  await expect(page.getByRole("button", { name: /^Onayla/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Düzenle: Benim talebim" })).toBeVisible();
  await expect(page.locator(".salt-okunur-not")).toHaveCount(0);
  await expect(page.locator("#ekran")).toContainText("yalnızca kendi taleplerini görürsün");
});

test.describe("talep karar sırasında değişti", () => {
  test.use({ izinliHatalar: ["status of 400", "Talep, sen baktıktan sonra değiştirildi"] });
  test("bulut: onay işlenmez, nedeni söylenir", async ({ page, context }) => {
    await kur(context, "duzenler", { talep_karari: () => ({ durum: 400, govde: { code: "P0001", message: "TALEP_DEGISTI" } }) });
    await girisYap(page);
    await ekranaGit(page, "talepler");
    await page.getByRole("button", { name: "Onayla: Arkadaşın talebi" }).click();
    await pencere(page).getByRole("button", { name: "Onayla" }).click();
    await expect(pencere(page).getByRole("alert")).toContainText("Talep, sen baktıktan sonra değiştirildi");
  });
});
