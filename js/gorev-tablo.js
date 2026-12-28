/* ==========================================================================
   GÖREV TABLOSU — saf mantık, testli: testler/gorev-tablo.test.js
   Görev ekranının "Tablo" görünümü: süzme, sıralama, toplu değiştirme ve
   Excel'e aktarma. Ekran: js/ekranlar/gorev-tablosu.js.
   ========================================================================== */

const GOREV_TABLO_SUZGECLERI = [
  { deger: "", etiket: "Hepsi" },
  { deger: "acik", etiket: "Açık olanlar" },
  { deger: "geciken", etiket: "Geciken" },
  ...GOREV_DURUMLARI,
];
const GOREV_TABLO_SUTUNLARI = [
  { ad: "baslik", etiket: "Görev" },
  { ad: "durum", etiket: "Durum" },
  { ad: "sorumlu", etiket: "Sorumlu" },
  { ad: "proje", etiket: "Proje" },
  { ad: "bitis", etiket: "Bitiş tarihi" },
];
const DEGISTIRME = "_"; // toplu formda "bu alana dokunma" ("" = boşalt anlamına geldiği için ayrı bir değer)

function gorevTabloSuz(gorevler, suzgec, bugunTarihi) {
  if (!suzgec) return gorevler;
  if (suzgec === "acik") return gorevler.filter((g) => g.durum !== "bitti");
  if (suzgec === "geciken") return gorevler.filter((g) => gorevGecikti(g, bugunTarihi));
  return gorevler.filter((g) => g.durum === suzgec);
}

/* Sıralama. Değeri olmayanlar (sorumlusuz, tarihsiz, projesiz) yön ne olursa olsun EN SONDA;
   eşitlikte bitiş tarihi, sonra ad. adlar: { sorumlu(gorev), proje(gorev) } görünen adı verir. */
function gorevTabloSirala(gorevler, sutun, artan, adlar) {
  const deger = {
    baslik: (g) => g.baslik || "",
    durum: (g) => String(GOREV_DURUMLARI.findIndex((d) => d.deger === g.durum)),
    sorumlu: (g) => adlar.sorumlu(g) || "",
    proje: (g) => adlar.proje(g) || "",
    bitis: (g) => g.bitis_tarihi || "",
  }[sutun];
  const kiyas = (a, b, yon) => (!a && !b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b, "tr") * yon);
  return [...gorevler].sort((a, b) => kiyas(deger(a), deger(b), artan ? 1 : -1) ||
    kiyas(a.bitis_tarihi || "", b.bitis_tarihi || "", 1) || kiyas(a.baslik || "", b.baslik || "", 1));
}

// Toplu formdan yalnızca gerçekten seçilen alanlar. Boş tarih "dokunma" demektir (yanlışlıkla silinmesin).
function topluDegisiklik(degerler) {
  const sonuc = {};
  for (const alan of ["durum", "sorumlu_id", "proje_id"]) {
    if (degerler[alan] !== undefined && degerler[alan] !== DEGISTIRME) sonuc[alan] = degerler[alan];
  }
  if (degerler.bitis_tarihi) sonuc.bitis_tarihi = degerler.bitis_tarihi;
  return sonuc;
}

/* Seçilen görevleri değiştirir; aynı anda en çok 5 istek. Arada başkasının değiştirdiği ya da sildiği
   görev atlanır, öbürleri kaydedilir; ağ ya da yetki hatası işi durdurur. */
async function topluGuncelle(depo, idler, degisiklik) {
  let degisen = 0;
  const atlanan = [];
  for (let i = 0; i < idler.length; i += 5) {
    const sonuclar = await Promise.allSettled(idler.slice(i, i + 5).map((id) => depo.guncelle("gorevler", id, degisiklik)));
    let durduran = null;
    sonuclar.forEach((s, sira) => {
      if (s.status === "fulfilled") degisen += 1;
      else if (s.reason && (s.reason.name === "CakismaHatasi" || /^Kayıt bulunamadı/.test(s.reason.message))) atlanan.push(idler[i + sira]);
      else durduran = durduran || s.reason;
    });
    if (durduran) throw durduran;
  }
  return { degisen, atlanan };
}

// Excel'de açılan CSV. Hücreler csvHucre'den geçer: formül gibi başlayan metin çalışmaz (js/basvuru.js).
function gorevlerCsv(gorevler, adlar, projeVar, cevir = (m) => m) {
  const basliklar = ["Görev", "Açıklama", "Durum", "Sorumlu", ...(projeVar ? ["Proje"] : []), "Bitiş tarihi"].map(cevir);
  const satirlar = gorevler.map((g) => [g.baslik, g.aciklama, cevir((GOREV_DURUMLARI.find((d) => d.deger === g.durum) || { etiket: "" }).etiket),
    adlar.sorumlu(g), ...(projeVar ? [adlar.proje(g)] : []), g.bitis_tarihi]);
  return "\uFEFF" + [basliklar, ...satirlar].map((s) => s.map(csvHucre).join(";")).join("\r\n");
}

if (typeof module !== "undefined") {
  module.exports = { GOREV_TABLO_SUZGECLERI, GOREV_TABLO_SUTUNLARI, DEGISTIRME, gorevTabloSuz, gorevTabloSirala, topluDegisiklik, topluGuncelle, gorevlerCsv };
}
