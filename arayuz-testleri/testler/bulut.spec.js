// Bulut kipi: giriş, çıkış, jeton, yetki, aynı anda düzenleme (sahte sunucuyla)
const { test, expect, ekranaGit, pencere, alan, kaydet, sutun, gorevEkle } = require("../yardimci/temel.js");
const { bulutKur, girisYap, KULLANICI } = require("../yardimci/bulut.js");

const TAKIM = { id: "t1", ad: "Mavi Takım" };
const GOREV = { id: "g1", takim_id: "t1", baslik: "Rapor taslağı", aciklama: "", durum: "yapilacak", sorumlu_id: "", bitis_tarihi: "", toplanti_id: "" };
const tablolar = () => ({ takimlar: [{ ...TAKIM }], gorevler: [{ ...GOREV }] });

test("girişten önce veri istenmez; girince takım görünür", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar() });
  await page.goto("/uygulama");
  await expect(page.locator("#giris-formu")).toBeVisible();
  await expect(page.locator("#menu")).toBeHidden();
  expect(bulut.istekler).toEqual([]);
  await girisYap(page);
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  await ekranaGit(page, "gorevler");
  await expect(page.locator(".gorev-kart")).toContainText("Rapor taslağı");
});

test.describe("yanlış şifre", () => {
  test.use({ izinliHatalar: ["status of 400", "E-posta ya da şifre hatalı."] });
  test("anlaşılır hata verir, giriş açılmaz", async ({ page, context }) => {
    await bulutKur(context, { tablolar: tablolar() });
    await girisYap(page, { sifre: "yanlis-sifre" });
    await expect(page.locator("#giris-formu [role=alert]")).toHaveText("E-posta ya da şifre hatalı.");
    await expect(page.getByRole("button", { name: "Giriş yap" })).toBeEnabled();
  });
});

test("çıkış yapınca oturum silinir ve yenileyince giriş sorulur", async ({ page, context }) => {
  await bulutKur(context, { tablolar: tablolar() });
  await girisYap(page);
  await ekranaGit(page, "ayarlar");
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await expect(page.locator("#giris-formu")).toBeVisible();
  const kalan = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(kalan).not.toContain("access_token");
  await page.reload();
  await expect(page.locator("#giris-formu")).toBeVisible();
});

test("Beni hatırla işaretsizse oturum kalıcı depoya yazılmaz", async ({ page, context }) => {
  await bulutKur(context, { tablolar: tablolar() });
  await page.goto("/uygulama");
  await page.locator("[name=hatirla]").uncheck();
  await page.locator("[name=email]").fill(KULLANICI.email);
  await page.locator("#giris-sifre").fill(KULLANICI.sifre);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  const depo = await page.evaluate(() => ({ kalici: JSON.stringify({ ...localStorage }), gecici: JSON.stringify({ ...sessionStorage }) }));
  expect(depo.kalici).not.toContain("access_token");
  expect(depo.kalici).not.toContain(KULLANICI.email);
  expect(depo.gecici).toContain("access_token");
});

test("süresi dolan jeton kullanıcıya sorulmadan yenilenir", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar() });
  bulut.jetonOmru = 1; // her istekte süresi dolmak üzere sayılır
  await girisYap(page);
  await ekranaGit(page, "gorevler");
  await expect(page.locator(".gorev-kart")).toBeVisible();
  expect(bulut.istekler.some((i) => i.yol.includes("grant_type=refresh_token"))).toBe(true);
});

test("başkası aynı görevi değiştirdiyse üzerine sessizce yazılmaz", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar() });
  await girisYap(page);
  await ekranaGit(page, "gorevler");
  await page.getByRole("button", { name: "Düzenle: Rapor taslağı" }).click();
  await alan(page, "baslik").fill("Benim yazdığım");

  // Form açıkken takım arkadaşı kaydediyor
  Object.assign(bulut.tablolar.gorevler[0], { baslik: "Arkadaşımın yazdığı", surum: 2 });
  await page.evaluate(() => { window.asilHata = console.error; console.error = () => {}; }); // beklenen CakismaHatasi
  await kaydet(page);
  await expect(pencere(page).getByRole("alert")).toBeVisible();
  await expect(alan(page, "baslik")).toHaveValue("Benim yazdığım"); // yazılan kaybolmadı
  expect(bulut.tablolar.gorevler[0].baslik).toBe("Arkadaşımın yazdığı");

  await pencere(page).getByRole("button", { name: "Yine de kaydet" }).click();
  await expect(pencere(page)).toBeHidden();
  expect(bulut.tablolar.gorevler[0].baslik).toBe("Benim yazdığım");
});

test("görev eklerken sunucuya etkin takımın kimliği ve kullanıcının jetonu gider", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar() });
  await girisYap(page);
  await ekranaGit(page, "gorevler");
  await gorevEkle(page, { baslik: "Yeni iş" });
  await expect(sutun(page, "yapilacak")).toContainText("Yeni iş");
  const istek = bulut.istekler.find((i) => i.yontem === "POST" && i.yol.startsWith("/rest/v1/gorevler"));
  expect(istek.govde).toMatchObject({ takim_id: "t1", baslik: "Yeni iş" });
  expect(bulut.jetonlar.has(istek.jeton)).toBe(true);
});

test.describe("sınırlı yetki", () => {
  const roller = [{
    id: "r1", takim_id: "t1", ad: "Üye", temel: true,
    yetkiler: { gorevler: "gorur", toplantilar: "duzenler", takvim: "gorur" }, // geri kalanlar gizli
  }];
  const yetkilerim = () => ({ yonetici: false, rol_idleri: [] });

  test("gizli sekmeler menüde yok, adresle de açılmaz; yönetici ekranı görünmez", async ({ page, context }) => {
    await bulutKur(context, { tablolar: { ...tablolar(), takim_rolleri: roller }, rpc: { yetkilerim } });
    await girisYap(page);
    await expect(page.locator('#menu [data-ekran="gorevler"]')).toBeVisible();
    await expect(page.locator('#menu [data-ekran="butce"]')).toHaveCount(0);
    await expect(page.locator('#menu [data-ekran="basvurular"]')).toHaveCount(0);
    await page.goto("/uygulama#butce");
    await expect(page.locator('#menu [data-ekran="ozet"]')).toHaveAttribute("aria-current", "page");
  });

  test("yönetici özeti gizli sekmenin sayısını göstermez, verisini istemez", async ({ page, context }) => {
    const sirket = { ...TAKIM, ayarlar: { tur: "sirket" } };
    const rol = [{ ...roller[0], yetkiler: { gorevler: "gorur", projeler: "gorur" } }];
    const bulut = await bulutKur(context, {
      tablolar: { takimlar: [sirket], gorevler: [{ ...GOREV }], takim_rolleri: rol, projeler: [{ id: "p1", takim_id: "t1", ad: "Portal", durum: "devam", baslangic: "", bitis: "", paydas_id: "" }] },
      rpc: { yetkilerim },
    });
    await girisYap(page);
    await expect(page.locator(".yonetici-ozeti")).toContainText("Portal");
    await expect(page.locator(".yonetici-kutu")).toHaveCount(2);
    expect(bulut.istekler.filter((i) => /butce_kalemleri|paydaslar/.test(i.yol))).toEqual([]);
  });

  test("yalnızca görme yetkisi varken değişiklik kaydolmaz ve nedeni yazılır", async ({ page, context }) => {
    const bulut = await bulutKur(context, { tablolar: { ...tablolar(), takim_rolleri: roller }, rpc: { yetkilerim }, yazmaRed: ["gorevler"] });
    await girisYap(page);
    await ekranaGit(page, "gorevler");
    await expect(page.locator(".salt-okunur-not")).toBeVisible();
    await page.evaluate(() => { console.error = () => {}; }); // beklenen CakismaHatasi
    await page.locator('[data-eylem="ileri"]').click();
    await expect(page.locator("#bildirim")).toContainText("Bu işlem için yetkin yok");
    await expect(sutun(page, "yapilacak")).toContainText("Rapor taslağı");
    expect(bulut.tablolar.gorevler[0].durum).toBe("yapilacak");
  });
});
