// Bütün testlerin ortak zemini. Her testte kendiliğinden:
//  1) İnternet kapalı: yerel sunucu dışındaki her adrese giden istek engellenir ve testi kırar.
//  2) Konsolda hata ya da yakalanmamış istisna olursa test kırılır.
//     Bilerek hata üreten test, beklenen mesajı izinliHatalar listesine ekler.
const { test: asil, expect } = require("@playwright/test");

const test = asil.extend({
  izinliHatalar: async ({}, use) => { await use([]); },

  context: async ({ context, izinliHatalar }, use) => {
    const disari = [];
    const hatalar = [];
    await context.route((url) => url.hostname !== "127.0.0.1", (route) => {
      disari.push(route.request().url());
      return route.abort();
    });
    context.on("weberror", (e) => hatalar.push("istisna: " + e.error().message));
    context.on("console", (m) => { if (m.type() === "error") hatalar.push(m.text()); });
    await use(context);
    expect(disari, "internete istek gitmemeli").toEqual([]);
    expect(hatalar.filter((h) => !izinliHatalar.some((i) => h.includes(i))), "konsolda hata olmamalı").toEqual([]);
  },
});

// Menüden ekrana git (masaüstü)
async function ekranaGit(page, ad) {
  await page.locator('#menu [data-ekran="' + ad + '"]').click();
  await expect(page.locator('#menu [data-ekran="' + ad + '"]')).toHaveAttribute("aria-current", "page");
}

// Şirket sade menüyle başlar: Ayarlar > Menüdeki bölümler'den hepsini aç (kullanıcının yapacağı gibi)
async function butunBolumleriAc(page) {
  await page.evaluate(() => { location.hash = "ayarlar"; });
  await page.locator('#bolumler-karti [data-hazir="hepsi"]').click();
  await page.locator('#bolumler-karti [type="submit"]').click();
  await expect(page.locator('#menu [data-ekran="duyuru"]')).toHaveCount(1);
}

const pencere = (page) => page.locator("#pencere");
const alan = (page, ad) => pencere(page).locator('[name="' + ad + '"]');
const kaydet = (page) => pencere(page).locator('[type="submit"]').click();
const sutun = (page, durum) => page.locator('.sutun[data-durum="' + durum + '"]');

// Yerel kipte boş bir takım kurar (gerçek kullanıcının ilk adımı)
async function takimKur(page, ad = "Deneme Takımı") {
  await page.goto("/uygulama");
  await page.locator("#ilk-takim-ad").fill(ad);
  await page.getByRole("button", { name: "Oluştur", exact: true }).click();
  await expect(page.locator("#takim-sec")).toContainText(ad);
}

async function gorevEkle(page, degerler) {
  await page.getByRole("button", { name: "+ Yeni görev" }).click();
  for (const [ad, deger] of Object.entries(degerler)) {
    const giris = alan(page, ad);
    if (await giris.evaluate((e) => e.tagName === "SELECT")) await giris.selectOption(deger);
    else await giris.fill(deger);
  }
  await kaydet(page);
  await expect(pencere(page)).toBeHidden();
}

module.exports = { test, expect, ekranaGit, butunBolumleriAc, pencere, alan, kaydet, sutun, takimKur, gorevEkle };
