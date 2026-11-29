// Anlık güncelleme istemcisi: sahte WebSocket ve elle ilerletilen saatle.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../js/canli.js");
const { TABLO_SEKMESI } = require("../js/yetki.js");

// Sahte saat: zamanlayıcıları elle çalıştırırız
function sahteSaat() {
  let sira = 1;
  const isler = new Map();
  return {
    setTimeout: (f, ms) => { const id = sira++; isler.set(id, { f, ms, tekrar: false }); return id; },
    setInterval: (f, ms) => { const id = sira++; isler.set(id, { f, ms, tekrar: true }); return id; },
    clearTimeout: (id) => isler.delete(id),
    clearInterval: (id) => isler.delete(id),
    calistir(ms) { for (const [id, is] of [...isler]) if (is.ms === ms) { if (!is.tekrar) isler.delete(id); is.f(); } },
    bekleyenler: () => [...isler.values()].map((i) => i.ms),
  };
}

function sahteSoketler() {
  const acilanlar = [];
  class SahteSoket {
    constructor(adres) { this.adres = adres; this.readyState = 0; this.giden = []; acilanlar.push(this); }
    send(m) { this.giden.push(JSON.parse(m)); }
    close() { this.readyState = 3; }
    ac() { this.readyState = 1; this.onopen(); }
    gelen(m) { this.onmessage({ data: JSON.stringify(m) }); }
    kop() { this.readyState = 3; this.onclose(); }
  }
  return { SahteSoket, acilanlar };
}

const bekle = () => new Promise((r) => setImmediate(r));

test("realtimeAdresi ve katilmaMesaji: Supabase'in beklediği biçim", () => {
  assert.equal(c.realtimeAdresi("https://abc.supabase.co/", "anon"), "wss://abc.supabase.co/realtime/v1/websocket?apikey=anon&vsn=1.0.0");
  const m = c.katilmaMesaji("takim-1", [{ tablo: "canli_sinyal", suzgec: "takim_id=eq.t1" }, { tablo: "bildirimler", olay: "INSERT" }], "jeton", 3);
  assert.equal(m.topic, "realtime:takim-1");
  assert.equal(m.event, "phx_join");
  assert.equal(m.payload.access_token, "jeton");
  assert.deepEqual(m.payload.config.postgres_changes, [
    { event: "*", schema: "public", table: "canli_sinyal", filter: "takim_id=eq.t1" },
    { event: "INSERT", schema: "public", table: "bildirimler" },
  ]);
  assert.equal(m.ref, "3");
});

test("ekranEtkilenirMi ve degisenTablolar", () => {
  assert.equal(c.ekranEtkilenirMi("ozet", "kisiler"), true);
  assert.equal(c.ekranEtkilenirMi("gorevler", "uyeler"), true);
  assert.equal(c.ekranEtkilenirMi("kisiler", "gorevler"), false);
  assert.equal(c.ekranEtkilenirMi("bilinmeyen", "gorevler"), false);
  // Her veri tablosu en az bir ekranı etkiler
  for (const tablo of Object.keys(TABLO_SEKMESI)) {
    assert.ok(Object.keys(c.EKRAN_TABLOLARI).some((e) => Array.isArray(c.EKRAN_TABLOLARI[e]) && c.EKRAN_TABLOLARI[e].includes(tablo)), tablo);
  }
  const once = { gorevler: 3, kisiler: 1 };
  assert.deepEqual(c.degisenTablolar(once, [
    { tablo: "gorevler", sayac: 4, son_kullanici: "baskasi" },
    { tablo: "kisiler", sayac: 2, son_kullanici: "ben" },
    { tablo: "projeler", sayac: 1, son_kullanici: "baskasi" },
  ], "ben"), ["gorevler"]);
});

test("jetonKimligi: erişim jetonundan sub; bozuk jetonda null", () => {
  const govde = Buffer.from(JSON.stringify({ sub: "kullanici-1", role: "authenticated" })).toString("base64url");
  assert.equal(c.jetonKimligi("a." + govde + ".b"), "kullanici-1");
  assert.equal(c.jetonKimligi("bozuk"), null);
  assert.equal(c.jetonKimligi(null), null);
});

test("canliOlustur: abone olunca bağlanır, açılınca katılır, değişikliği iletir, nabız atar", async () => {
  const { SahteSoket, acilanlar } = sahteSoketler();
  const saat = sahteSaat();
  const durumlar = [];
  const canli = c.canliOlustur({ url: "https://abc.supabase.co", anahtar: "anon", jetonGetir: async () => "jeton-1", WebSocketSinifi: SahteSoket, saat, durumDegisti: (d) => durumlar.push(d) });
  const gelenler = [];
  canli.abone("takim-t1", [{ tablo: "canli_sinyal", suzgec: "takim_id=eq.t1" }], (veri) => gelenler.push(veri));
  assert.equal(acilanlar.length, 1);
  assert.match(acilanlar[0].adres, /^wss:\/\/abc\.supabase\.co\/realtime\/v1\/websocket\?apikey=anon/);
  acilanlar[0].ac();
  await bekle();
  const katilma = acilanlar[0].giden.find((m) => m.event === "phx_join");
  assert.equal(katilma.topic, "realtime:takim-t1");
  assert.equal(katilma.payload.access_token, "jeton-1");
  acilanlar[0].gelen({ topic: "realtime:takim-t1", event: "postgres_changes", payload: { data: { table: "canli_sinyal", eventType: "UPDATE", new: { tablo: "gorevler" } } } });
  acilanlar[0].gelen({ topic: "realtime:baska", event: "postgres_changes", payload: { data: { table: "x" } } });
  acilanlar[0].gelen({ topic: "realtime:takim-t1", event: "phx_reply", payload: { status: "ok" } });
  assert.deepEqual(gelenler.map((g) => g.new.tablo), ["gorevler"]);
  saat.calistir(c.CANLI_NABIZ_MS);
  assert.ok(acilanlar[0].giden.some((m) => m.topic === "phoenix" && m.event === "heartbeat"));
  assert.deepEqual(durumlar, ["baglaniyor", "acik"]);
});

test("canliOlustur: koparsa artan aralıkla yeniden bağlanır ve yeniden katılır; jeton değişince kanala iletir", async () => {
  const { SahteSoket, acilanlar } = sahteSoketler();
  const saat = sahteSaat();
  let jeton = "jeton-1";
  const canli = c.canliOlustur({ url: "https://abc.supabase.co", anahtar: "anon", jetonGetir: async () => jeton, WebSocketSinifi: SahteSoket, saat });
  canli.abone("k", [{ tablo: "bildirimler", olay: "INSERT" }], () => {});
  acilanlar[0].ac();
  await bekle();
  jeton = "jeton-2";
  saat.calistir(c.CANLI_JETON_MS);
  await bekle();
  assert.ok(acilanlar[0].giden.some((m) => m.event === "access_token" && m.payload.access_token === "jeton-2"));
  acilanlar[0].kop();
  assert.deepEqual(saat.bekleyenler(), [1000], "nabız durdu, 1 sn sonra yeniden dene");
  saat.calistir(1000);
  assert.equal(acilanlar.length, 2);
  acilanlar[1].kop();
  assert.deepEqual(saat.bekleyenler(), [2000], "ikinci denemede 2 sn");
  saat.calistir(2000);
  acilanlar[2].ac();
  await bekle();
  assert.ok(acilanlar[2].giden.some((m) => m.event === "phx_join"), "yeniden katıldı");
});

test("canliOlustur: son abonelik bırakılınca ya da kapatılınca bağlantı kapanır, yeniden denenmez", async () => {
  const { SahteSoket, acilanlar } = sahteSoketler();
  const saat = sahteSaat();
  const canli = c.canliOlustur({ url: "https://abc.supabase.co", anahtar: "anon", jetonGetir: async () => "j", WebSocketSinifi: SahteSoket, saat });
  const birak = canli.abone("k", [{ tablo: "canli_sinyal" }], () => {});
  acilanlar[0].ac();
  await bekle();
  birak();
  assert.ok(acilanlar[0].giden.some((m) => m.event === "phx_leave"));
  assert.equal(acilanlar[0].readyState, 3);
  assert.deepEqual(saat.bekleyenler(), []);
  assert.equal(canli.durum(), "kapali");
});
