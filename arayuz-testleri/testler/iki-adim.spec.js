// İki adımlı giriş (sahte sunucu; gerçek kurallar ozel/pg-test'te denenir)
const { test, expect, ekranaGit, pencere } = require("../yardimci/temel.js");
const { bulutKur, girisYap } = require("../yardimci/bulut.js");

const tablolar = () => ({ takimlar: [{ id: "t1", ad: "Mavi Takım" }], gorevler: [] });
const FAKTOR = () => [{ id: "f0", status: "verified", factor_type: "totp" }];
const kodForm = (page) => page.locator("#ikinci-adim-formu");
const kart = (page) => page.locator("#iki-adim-karti");
const veri = (bulut) => bulut.istekler.filter((i) => i.yol.startsWith("/rest/"));

async function kodGir(form, kod, dugme) {
  await form.locator("[name=kod]").fill(kod);
  await form.getByRole("button", { name: dugme, exact: true }).click();
}

test.use({ izinliHatalar: ["Failed to load resource", "Kod hatalı", "Kurtarma kodu hatalı", "IKINCI_ADIM", "iki adımlı giriş açık"] });

test("açıksa şifreden sonra kod sorulur; kod girilmeden veri istenmez, yenileyince de atlanamaz", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar(), faktorler: FAKTOR() });
  await girisYap(page);
  await expect(kodForm(page)).toBeVisible();
  await expect(page.locator("#menu")).toBeHidden();
  await page.goto("/uygulama#gorevler");
  await page.reload();
  await expect(kodForm(page)).toBeVisible();
  expect(veri(bulut)).toEqual([]);

  await kodGir(kodForm(page), "12", "Doğrula");
  await expect(kodForm(page).locator(".form-hata")).toHaveText("Kod 6 rakamdan oluşur.");
  await kodGir(kodForm(page), "000000", "Doğrula");
  await expect(kodForm(page).locator(".form-hata")).toContainText("Kod hatalı");
  await kodGir(kodForm(page), "123 456", "Doğrula");
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  await page.reload();
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım"); // jeton hatırlanır, yeniden sorulmaz
});

test("kod ekranından çıkış yapılabilir", async ({ page, context }) => {
  await bulutKur(context, { tablolar: tablolar(), faktorler: FAKTOR() });
  await girisYap(page);
  await kodForm(page).getByRole("button", { name: "Çıkış yap" }).click();
  await expect(page.locator("#giris-formu")).toBeVisible();
});

test("Ayarlar'dan açılır, kodlar bir kez gösterilir; yeni girişte sorulur; kod yazılarak kapatılır", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar(), faktorler: [{ id: "yarim", status: "unverified", factor_type: "totp" }] });
  await girisYap(page);
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  await ekranaGit(page, "ayarlar");
  await kart(page).getByRole("button", { name: "İki adımlı girişi aç" }).click();
  await expect(pencere(page).locator(".iki-adim-qr svg")).toBeVisible();
  expect(bulut.faktorler.map((f) => f.id)).not.toContain("yarim"); // yarım kalan kurulum temizlendi
  await kodGir(pencere(page), "000000", "Doğrula ve aç");
  await expect(pencere(page).locator(".form-hata")).toContainText("Kod hatalı");
  await kodGir(pencere(page), "123456", "Doğrula ve aç");
  await expect(pencere(page).locator(".kurtarma-kodlari li")).toHaveCount(10);
  const bitti = pencere(page).getByRole("button", { name: "Bitti" });
  await expect(bitti).toBeDisabled();
  await pencere(page).getByLabel("Kodları sakladım").check();
  await bitti.click();
  await expect(kart(page)).toContainText("Kalan kurtarma kodu: 10");

  await page.locator('[data-eylem="cikis"]').click();
  await girisYap(page);
  await kodGir(kodForm(page), "123456", "Doğrula");
  await ekranaGit(page, "ayarlar");
  await kart(page).getByRole("button", { name: "İki adımlı girişi kapat" }).click();
  await kodGir(pencere(page), "123456", "Kapat");
  await expect(kart(page).getByRole("button", { name: "İki adımlı girişi aç" })).toBeVisible();
  expect(bulut.faktorler).toEqual([]);
});

test("telefon yoksa kurtarma koduyla girilir ve iki adım kapanır", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar(), faktorler: FAKTOR() });
  bulut.kurtarma = ["aaaa-bbbb-cccc"];
  await girisYap(page);
  await kodForm(page).getByRole("button", { name: /kurtarma kodu kullan/ }).click();
  await kodGir(kodForm(page), "yanlis", "Kodu kullan");
  await expect(kodForm(page).locator(".form-hata")).toContainText("Kurtarma kodu hatalı");
  await kodGir(kodForm(page), "aaaa-bbbb-cccc", "Kodu kullan");
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  expect(bulut.faktorler).toEqual([]);
});

test("iki adım başka cihazda açılınca bu oturum da kod ister", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar() });
  await girisYap(page);
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  bulut.faktorler = FAKTOR();
  await page.evaluate(() => { location.hash = "gorevler"; }); // menüye tıklamadan: arka plan isteği kod ekranını önce açmış olabilir
  await expect(kodForm(page)).toBeVisible();
  await kodGir(kodForm(page), "123456", "Doğrula");
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
});

test("başka cihazda açılınca Supabase bu oturumu kapattıysa giriş ekranına döner, nedeni yazar", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar() });
  await girisYap(page);
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  bulut.faktorler = FAKTOR();
  bulut.oturumKapandi = true;
  await page.evaluate(() => { location.hash = "gorevler"; }); // menüye tıklamadan: arka plan isteği kod ekranını önce açmış olabilir
  await expect(page.locator("#giris-formu .form-hata")).toContainText("bu cihazdaki oturum kapandı");
});

test("şifre sıfırlama bağlantısı kodu atlatmaz", async ({ page, context }) => {
  const bulut = await bulutKur(context, { tablolar: tablolar(), faktorler: FAKTOR() });
  await girisYap(page);
  await expect(kodForm(page)).toBeVisible();
  const jeton = [...bulut.jetonlar][0];
  await page.evaluate(() => localStorage.clear());
  await page.goto("about:blank");
  await page.goto("/uygulama#access_token=" + jeton + "&refresh_token=yenile-aal1-1&expires_in=3600&type=recovery");
  await expect(kodForm(page)).toBeVisible();
  await kodGir(kodForm(page), "123456", "Doğrula");
  await expect(page.locator("#yeni-sifre-formu")).toBeVisible();
});

test("veritabanı güncellenmemişse giriş çalışır, kart nedenini yazar", async ({ page, context }) => {
  await bulutKur(context, { tablolar: tablolar(), rpc: { kurtarma_kodu_sayisi: () => ({ durum: 404, govde: { code: "PGRST202", message: "Could not find the function public.kurtarma_kodu_sayisi without parameters in the schema cache" } }) } });
  await girisYap(page);
  await expect(page.locator("#takim-sec")).toContainText("Mavi Takım");
  await ekranaGit(page, "ayarlar");
  await expect(kart(page)).toContainText("guncelleme-iki-adim.sql");
  await expect(kart(page).getByRole("button")).toHaveCount(0);
});

test("İngilizce: kart ve pencerelerde Türkçe yazı kalmaz", async ({ page, context }) => {
  await bulutKur(context, { tablolar: tablolar() });
  await page.addInitScript(() => localStorage.setItem("takim-asistani:dil", "en"));
  await page.goto("/uygulama?dil=en");
  await page.locator("#giris-formu [name=email]").fill("deniz@ornek.test");
  await page.locator("#giris-sifre").fill("deneme-sifresi");
  await page.locator('[data-islem="giris"]').click();
  await ekranaGit(page, "ayarlar");
  const temiz = async (yer) => expect((await yer.innerText()).replace(/Türkçe/g, "")).not.toMatch(/[şğıİçöüŞĞÇÖÜ]/);
  await kart(page).getByRole("button", { name: "Turn on two-step sign-in" }).click();
  await expect(pencere(page).locator(".iki-adim-qr")).toBeVisible();
  await pencere(page).locator("summary").click();
  await temiz(pencere(page));
  await kodGir(pencere(page), "123456", "Verify and turn on");
  await expect(pencere(page).locator(".kurtarma-kodlari")).toBeVisible();
  await temiz(pencere(page));
  await pencere(page).getByRole("checkbox").check();
  await pencere(page).getByRole("button", { name: "Done" }).click();
  await expect(kart(page)).toContainText("Recovery codes left: 10");
  await temiz(kart(page));
});
