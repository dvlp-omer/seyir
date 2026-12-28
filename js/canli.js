/* ==========================================================================
   ANLIK GÜNCELLEME — Supabase Realtime istemcisi (kütüphanesiz; testli: testler/canli.test.js)
   --------------------------------------------------------------------------
   Veritabanı her değişiklikte canli_sinyal tablosundaki sayacı artırır ve kişiye
   bildirim yazar (schema.sql > 15. bölüm). Supabase Realtime bu satırların
   değişikliğini bir WebSocket üzerinden iletir; RLS burada da geçerlidir: yalnızca
   görebildiğin sekmelerin sinyali ve yalnızca kendi bildirimin gelir.

   Protokol (Phoenix kanalları, JSON):
     adres   : wss://<proje>.supabase.co/realtime/v1/websocket?apikey=<anon>&vsn=1.0.0
     katıl   : { topic: "realtime:<ad>", event: "phx_join", payload: { config: { postgres_changes: [...] }, access_token }, ref, join_ref }
     değişiklik: { topic, event: "postgres_changes", payload: { data: { table, type, record, old_record } } }
     nabız   : { topic: "phoenix", event: "heartbeat", payload: {}, ref }   (25 sn'de bir)
     jeton   : { topic, event: "access_token", payload: { access_token } }    (jeton yenilenince)
   Bağlantı koparsa artan aralıklarla (1, 2, 5, 10, 30 sn) yeniden bağlanır.
   Bağlantı hiç kurulamasa da uygulama çalışır: sekmeye dönülünce sayaçlar
   REST'ten okunup karşılaştırılır (js/uygulama.js > canliKontrol).
   ========================================================================== */

const CANLI_NABIZ_MS = 25000;
const CANLI_JETON_MS = 4 * 60 * 1000;
const CANLI_BEKLEMELER = [1000, 2000, 5000, 10000, 30000];

function realtimeAdresi(url, anahtar) {
  return url.replace(/\/+$/, "").replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(anahtar) + "&vsn=1.0.0";
}

// postgres_changes ayarı: [{ tablo, olay: "*" | "INSERT" ..., suzgec: "takim_id=eq.X" }]
function katilmaMesaji(konu, degisiklikler, jeton, ref) {
  return {
    topic: "realtime:" + konu,
    event: "phx_join",
    payload: {
      config: {
        broadcast: { ack: false, self: false },
        presence: { key: "" },
        postgres_changes: degisiklikler.map((d) => ({ event: d.olay || "*", schema: "public", table: d.tablo, ...(d.suzgec ? { filter: d.suzgec } : {}) })),
        private: false,
      },
      access_token: jeton,
    },
    ref: String(ref),
    join_ref: String(ref),
  };
}

/* Hangi ekran hangi tabloların değişiminden etkilenir? "*" : hepsi.
   Ekranın kendisi ve kullandığı yan veriler (ör. görev panosu üye adlarını gösterir). */
const EKRAN_TABLOLARI = {
  ozet: "*", raporlar: "*", gecmis: "*", takvim: ["gorevler", "son_tarihler", "toplantilar", "etkinlikler", "izin_gunleri"],
  gorevler: ["gorevler", "uyeler", "projeler", "toplantilar", "yorum:gorevler", "ek:gorevler"], projeler: ["projeler", "gorevler", "paydaslar", "yorum:projeler", "ek:projeler"],
  tarihler: ["son_tarihler"], toplantilar: ["toplantilar", "uyeler", "gorevler"], tutanaklar: ["tutanaklar"],
  etkinlikler: ["etkinlikler", "uyeler"], kisiler: ["kisiler"], mesajlar: ["sablonlar", "kampanyalar", "kisiler"],
  duyuru: ["toplantilar", "son_tarihler", "etkinlikler", "gorevler"], paydaslar: ["paydaslar", "butce_kalemleri"],
  talepler: ["talepler", "projeler", "izin_gunleri"], butce: ["butce_kalemleri", "proje_butceleri", "projeler", "paydaslar", "malzemeler", "ek:butce_kalemleri"], malzemeler: ["malzemeler", "uyeler", "butce_kalemleri", "ek:malzemeler"],
  takim: ["uyeler", "toplantilar", "etkinlikler"], ayarlar: ["takim_rolleri"], basvurular: ["basvurular"],
};

function ekranEtkilenirMi(ekran, tablo) {
  const tablolar = EKRAN_TABLOLARI[ekran];
  return tablolar === "*" || (Array.isArray(tablolar) && tablolar.includes(tablo));
}

// Sunucunun ham mesajı { type, record, old_record } -> ekranların kullandığı { table, eventType, new, old }
// (Supabase'in resmî istemcisi de aynı çeviriyi yapar.)
function degisikligiCoz(veri) {
  return { table: veri.table, eventType: veri.type, new: veri.record || null, old: veri.old_record || null };
}

// Sayaç karşılaştırması (bağlantı yokken): önceki { tablo: sayac } ile yeni satırlar -> değişen tablolar
function degisenTablolar(onceki, satirlar, benimId) {
  const degisen = [];
  for (const s of satirlar) {
    if (onceki[s.tablo] !== undefined && Number(onceki[s.tablo]) !== Number(s.sayac) && s.son_kullanici !== benimId) degisen.push(s.tablo);
  }
  return degisen;
}

// Erişim jetonunun içinden hesap kimliği (sub). Jeton doğrulanmaz; yalnızca kendi değişikliğini ayırmak için.
function jetonKimligi(jeton) {
  try {
    const parca = String(jeton || "").split(".")[1];
    const metin = parca.replace(/-/g, "+").replace(/_/g, "/");
    const cozulen = typeof atob === "function" ? atob(metin) : Buffer.from(metin, "base64").toString("binary");
    return JSON.parse(decodeURIComponent(escape(cozulen))).sub || null;
  } catch (hata) {
    return null;
  }
}

/* İstemci. secenekler:
     url, anahtar, jetonGetir: async () => jeton
     WebSocketSinifi (tarayıcıda WebSocket), saat: { setTimeout, clearTimeout, setInterval, clearInterval }
     durumDegisti(durum): "baglaniyor" | "acik" | "kapali" */
function canliOlustur({ url, anahtar, jetonGetir, WebSocketSinifi, saat, durumDegisti = () => {}, uyar = () => {} }) {
  // Ok fonksiyonu şart: S.setInterval(...) diye çağrılınca "this" S olur ve tarayıcı "Illegal invocation" der
  // (Node demez; bu yüzden tarayıcı testi de var: arayuz-testleri/testler/canli.spec.js)
  const S = saat || {
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (z) => clearTimeout(z),
    setInterval: (f, ms) => setInterval(f, ms), clearInterval: (z) => clearInterval(z),
  };
  const abonelikler = new Map(); // konu -> { degisiklikler, geriCagir }
  let soket = null;
  let ref = 0;
  let nabiz = null;
  let jetonDongusu = null;
  let yenidenZamanlayici = null;
  let deneme = 0;
  let sonJeton = null;
  let kapatildi = false;
  let durum = "kapali";

  const durumYap = (yeni) => { if (durum !== yeni) { durum = yeni; durumDegisti(yeni); } };
  const gonder = (mesaj) => { if (soket && soket.readyState === 1) soket.send(JSON.stringify(mesaj)); };

  async function katil(konu) {
    const a = abonelikler.get(konu);
    if (!a) return;
    try { sonJeton = await jetonGetir(); } catch (hata) { uyar("Jeton alınamadı", hata); return; }
    gonder(katilmaMesaji(konu, a.degisiklikler, sonJeton, ++ref));
  }

  function temizle() {
    if (nabiz) S.clearInterval(nabiz);
    if (jetonDongusu) S.clearInterval(jetonDongusu);
    nabiz = jetonDongusu = null;
  }

  function baglan() {
    if (soket || kapatildi || !abonelikler.size) return;
    durumYap("baglaniyor");
    try {
      soket = new WebSocketSinifi(realtimeAdresi(url, anahtar));
    } catch (hata) {
      soket = null;
      uyar("Anlık bağlantı kurulamadı", hata);
      return yenidenBaglan();
    }
    soket.onopen = () => {
      deneme = 0;
      durumYap("acik");
      for (const konu of abonelikler.keys()) katil(konu);
      nabiz = S.setInterval(() => gonder({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++ref) }), CANLI_NABIZ_MS);
      // Jeton yenilendiyse kanallara bildir (yoksa süresi dolunca kanal kapanır)
      jetonDongusu = S.setInterval(async () => {
        let jeton;
        try { jeton = await jetonGetir(); } catch (hata) { return; }
        if (jeton && jeton !== sonJeton) {
          sonJeton = jeton;
          for (const konu of abonelikler.keys()) gonder({ topic: "realtime:" + konu, event: "access_token", payload: { access_token: jeton }, ref: String(++ref) });
        }
      }, CANLI_JETON_MS);
    };
    soket.onmessage = (olay) => {
      let m;
      try { m = JSON.parse(olay.data); } catch (hata) { return; }
      const konu = String(m.topic || "").replace(/^realtime:/, "");
      const a = abonelikler.get(konu);
      if (!a) return;
      if (m.event === "postgres_changes" && m.payload && m.payload.data) a.geriCagir(degisikligiCoz(m.payload.data));
      else if (m.event === "phx_reply" && m.payload && m.payload.status === "error") uyar("Kanal reddedildi: " + konu, m.payload.response);
      else if (m.event === "system" && m.payload && m.payload.status === "error") uyar("Kanal hatası: " + konu, m.payload.message);
    };
    soket.onclose = () => {
      soket = null;
      temizle();
      durumYap("kapali");
      yenidenBaglan();
    };
    soket.onerror = () => { /* onclose ardından gelir */ };
  }

  function yenidenBaglan() {
    if (kapatildi || !abonelikler.size || yenidenZamanlayici) return;
    const bekle = CANLI_BEKLEMELER[Math.min(deneme, CANLI_BEKLEMELER.length - 1)];
    deneme += 1;
    yenidenZamanlayici = S.setTimeout(() => { yenidenZamanlayici = null; baglan(); }, bekle);
  }

  return {
    // Abone ol; dönen fonksiyon aboneliği bırakır. Aynı konuya ikinci abonelik öncekinin yerine geçer.
    abone(konu, degisiklikler, geriCagir) {
      kapatildi = false;
      const vardi = abonelikler.has(konu);
      abonelikler.set(konu, { degisiklikler, geriCagir });
      if (soket && soket.readyState === 1) {
        if (vardi) gonder({ topic: "realtime:" + konu, event: "phx_leave", payload: {}, ref: String(++ref) });
        katil(konu);
      } else {
        baglan();
      }
      return () => {
        if (!abonelikler.has(konu)) return;
        abonelikler.delete(konu);
        gonder({ topic: "realtime:" + konu, event: "phx_leave", payload: {}, ref: String(++ref) });
        if (!abonelikler.size) this.kapat();
      };
    },
    kapat() {
      kapatildi = true;
      abonelikler.clear();
      temizle();
      if (yenidenZamanlayici) { S.clearTimeout(yenidenZamanlayici); yenidenZamanlayici = null; }
      if (soket) { const s = soket; soket = null; s.onclose = null; s.close(); }
      durumYap("kapali");
    },
    durum: () => durum,
  };
}

if (typeof module !== "undefined") {
  module.exports = {
    CANLI_NABIZ_MS, CANLI_JETON_MS, CANLI_BEKLEMELER, EKRAN_TABLOLARI,
    realtimeAdresi, katilmaMesaji, ekranEtkilenirMi, degisikligiCoz, degisenTablolar, jetonKimligi, canliOlustur,
  };
}
