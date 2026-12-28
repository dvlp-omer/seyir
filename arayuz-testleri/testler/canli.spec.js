// Anlık güncelleme (WebSocket) gerçek tarayıcıda. Birim testi (testler/canli.test.js)
// sahte saat kullanır; tarayıcının kendi zamanlayıcılarıyla çalıştığını burası dener.
const { test, expect, ekranaGit } = require("../yardimci/temel.js");
const { bulutKur, girisYap } = require("../yardimci/bulut.js");

const olaylar = (soket) => soket.gelen.map((m) => m.event);
const ac = async (page, context) => {
  const bulut = await bulutKur(context, { tablolar: {
    takimlar: [{ id: "t1", ad: "Mavi Takım" }],
    gorevler: [{ id: "g1", takim_id: "t1", baslik: "İlk görev", aciklama: "", durum: "yapilacak", sorumlu_id: "", bitis_tarihi: "", toplanti_id: "" }],
  } });
  await page.clock.install();
  await girisYap(page);
  await expect.poll(() => bulut.soketler.length && olaylar(bulut.soketler[0])).toContain("phx_join");
  return bulut;
};

test("bağlanınca kanala katılır ve nabız gönderir", async ({ page, context }) => {
  const bulut = await ac(page, context);
  await page.clock.fastForward(26000);
  await expect.poll(() => olaylar(bulut.soketler[0])).toContain("heartbeat");
});

test("bağlantı koparsa kendiliğinden yeniden bağlanır ve kanala yine katılır", async ({ page, context }) => {
  const bulut = await ac(page, context);
  await bulut.soketler[0].ws.close();
  await expect.poll(async () => { await page.clock.fastForward(1100); return bulut.soketler.length; }).toBe(2);
  await expect.poll(() => olaylar(bulut.soketler[1])).toContain("phx_join");
});

test("takım arkadaşının eklediği görev sayfa yenilenmeden görünür", async ({ page, context }) => {
  const bulut = await ac(page, context);
  await ekranaGit(page, "gorevler");
  await expect(page.locator(".gorev-kart")).toHaveCount(1);
  bulut.tablolar.gorevler.push({ ...bulut.tablolar.gorevler[0], id: "g2", baslik: "Arkadaşımın görevi" });
  bulut.soketler[0].ws.send(JSON.stringify({
    topic: "realtime:seyir-t1", event: "postgres_changes",
    payload: { data: { table: "canli_sinyal", type: "UPDATE", record: { takim_id: "t1", tablo: "gorevler", sayac: 2, son_kullanici: "baska" } } },
  }));
  await expect.poll(async () => { await page.clock.fastForward(1000); return page.locator(".gorev-kart").count(); }).toBe(2);
});

test("yeni bildirim gelince ekranda haber verilir", async ({ page, context }) => {
  const bulut = await ac(page, context);
  bulut.soketler[0].ws.send(JSON.stringify({
    topic: "realtime:seyir-t1", event: "postgres_changes",
    payload: { data: { table: "bildirimler", type: "INSERT", record: { id: 5, takim_id: "t1", tur: "gorev", baslik: "Sana görev verildi: Rapor", okundu: false, olusturma: "2026-01-01T00:00:00Z" } } },
  }));
  await expect(page.locator("#bildirim")).toContainText("Sana görev verildi: Rapor");
});
