/* ==========================================================================
   BİLDİRİM MERKEZİ (saf mantık, testli: testler/bildirim.test.js)
   İki kaynak:
     1) Kayıtlı bildirimler: veritabanı yazar (schema.sql > 15. bölüm): görev verildi,
        davet, yetki değişti. Anında gelir (js/canli.js).
     2) Hatırlatmalar: kayıt tutulmaz, açılışta hesaplanır: bana ait geciken / bugün /
        yarın teslim görevler, bugün-yarın toplantı ve son tarihler.
   "Bana ait" için hesabın kadrodaki kişiye bağlı olması gerekir ("Kadroda hangisi sensin?").
   ========================================================================== */

const HATIRLATMA_SIRASI = { gecikti: 0, bugun: 1, yarin: 2 };

function yarinOf(bugunTarihi) {
  const [y, a, g] = bugunTarihi.split("-").map(Number);
  return new Date(Date.UTC(y, a - 1, g + 1)).toISOString().slice(0, 10);
}

/* uyeId: hesabın bağlı olduğu kadro kişisi ("" ise kişiye özel hatırlatma yok; toplantı ve son tarihler yine gelir)
   Dönüş: [{ tur: "gecikti" | "bugun" | "yarin", baslik, ekran, kayit_id }] en acilden, en çok 12 */
function hatirlatmalar({ gorevler = [], sonTarihler = [], toplantilar = [], uyeId = "", bugun }) {
  const yarin = yarinOf(bugun);
  const liste = [];
  if (uyeId) {
    for (const g of gorevler) {
      if (g.durum === "bitti" || g.sorumlu_id !== uyeId || !g.bitis_tarihi) continue;
      if (g.bitis_tarihi < bugun) liste.push({ tur: "gecikti", baslik: "Gecikmiş görevin: " + g.baslik, ekran: "gorevler", kayit_id: g.id, tarih: g.bitis_tarihi });
      else if (g.bitis_tarihi === bugun) liste.push({ tur: "bugun", baslik: "Bugün teslim: " + g.baslik, ekran: "gorevler", kayit_id: g.id, tarih: g.bitis_tarihi });
      else if (g.bitis_tarihi === yarin) liste.push({ tur: "yarin", baslik: "Yarın teslim: " + g.baslik, ekran: "gorevler", kayit_id: g.id, tarih: g.bitis_tarihi });
    }
  }
  for (const t of toplantilar) {
    const katilimcilar = t.katilimci_idler || [];
    // Katılımcı seçilmediyse herkesindir; seçildiyse yalnızca onlarınki
    if (katilimcilar.length && (!uyeId || !katilimcilar.includes(uyeId))) continue;
    const saat = t.saat ? " (" + t.saat + ")" : "";
    if (t.tarih === bugun) liste.push({ tur: "bugun", baslik: "Bugün toplantı: " + t.baslik + saat, ekran: "toplantilar", kayit_id: t.id, tarih: t.tarih });
    else if (t.tarih === yarin) liste.push({ tur: "yarin", baslik: "Yarın toplantı: " + t.baslik + saat, ekran: "toplantilar", kayit_id: t.id, tarih: t.tarih });
  }
  for (const s of sonTarihler) {
    if (s.tamamlandi) continue;
    if (s.tarih === bugun) liste.push({ tur: "bugun", baslik: "Bugün son tarih: " + s.baslik, ekran: "tarihler", kayit_id: s.id, tarih: s.tarih });
    else if (s.tarih === yarin) liste.push({ tur: "yarin", baslik: "Yarın son tarih: " + s.baslik, ekran: "tarihler", kayit_id: s.id, tarih: s.tarih });
  }
  return liste
    .sort((a, b) => HATIRLATMA_SIRASI[a.tur] - HATIRLATMA_SIRASI[b.tur] || a.tarih.localeCompare(b.tarih) || a.baslik.localeCompare(b.baslik, "tr"))
    .slice(0, 12)
    .map(({ tarih, ...h }) => h);
}

// "az önce", "5 dk önce", "3 sa önce", "dün", "4 gün önce", sonra tarih
function gecenSure(zaman, simdi = Date.now()) {
  const fark = Math.max(0, simdi - new Date(zaman).getTime());
  const dk = Math.floor(fark / 60000);
  if (dk < 1) return "az önce";
  if (dk < 60) return dk + " dk önce";
  const sa = Math.floor(dk / 60);
  if (sa < 24) return sa + " sa önce";
  const gun = Math.floor(sa / 24);
  if (gun === 1) return "dün";
  if (gun < 7) return gun + " gün önce";
  return new Date(zaman).toLocaleDateString((globalThis.SEYIR_YEREL || "tr-TR"));
}

function okunmamisSayisi(bildirimler) {
  return bildirimler.filter((b) => !b.okundu).length;
}

// Rozet metni: 9'dan fazlası "9+"
function rozetMetni(sayi) {
  return sayi > 9 ? "9+" : sayi > 0 ? String(sayi) : "";
}

if (typeof module !== "undefined") {
  module.exports = { hatirlatmalar, gecenSure, okunmamisSayisi, rozetMetni, yarinOf };
}
