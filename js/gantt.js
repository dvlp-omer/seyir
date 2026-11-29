/* ==========================================================================
   ZAMAN ÇİZELGESİ (Gantt) — saf mantık (testli: testler/gantt.test.js)
   Projeler ekranındaki "Zaman çizelgesi" görünümünün hesapları. Yeni veri tutulmaz:
     proje çubuğu : başlangıç -> teslim (başlangıç yoksa ilk görevi ya da oluşturulduğu gün;
                    teslim yoksa son görevi; o da yoksa "teslim tarihi yok", çubuk aralığın sonuna uzar)
     görev çubuğu : oluşturulduğu gün -> bitiş tarihi (bitiş tarihi olmayan görev çizelgeye girmez)
   Konumlar yüzde: ekran genişliği ne olursa olsun çizelge sığar.
   Tarihler "YYYY-AA-GG"; gün hesabı UTC (yaz saati kaymaz). AYLAR: js/mantik.js
   ========================================================================== */

const GANTT_EN_UZUN_GUN = 400; // aralık bundan uzunsa bugünün çevresine daraltılır

function gunNo(tarih) {
  const [y, a, g] = tarih.split("-").map(Number);
  return Math.round(Date.UTC(y, a - 1, g) / 86400000);
}
function noTarih(no) {
  return new Date(no * 86400000).toISOString().slice(0, 10);
}
const tarihMi = (t) => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t);
const gunOf = (zaman) => (tarihMi(String(zaman || "").slice(0, 10)) ? String(zaman).slice(0, 10) : "");

// Görevin çubuğu: oluşturulduğu gün -> bitiş (ters ise tek gün). Bitişi yoksa null.
function gorevAraligi(g) {
  if (!tarihMi(g.bitis_tarihi)) return null;
  const bas = gunOf(g.olusturma) || g.bitis_tarihi;
  return { bas: bas <= g.bitis_tarihi ? bas : g.bitis_tarihi, son: g.bitis_tarihi };
}

/* Satırlar: her proje (iptaller hariç; tamamlananlar istenirse) ve altında bitiş tarihli görevleri.
   Projesiz ama tarihli görevler en sonda "Projesiz görevler" grubunda. */
function ganttSatirlari(projeler, gorevler, bugunTarihi, { tamamlananlar = false } = {}) {
  const gorevSatiri = (g) => {
    const a = gorevAraligi(g);
    return a && { id: g.id, baslik: g.baslik, durum: g.durum, sorumlu_id: g.sorumlu_id, ...a,
      gecikti: g.durum !== "bitti" && g.bitis_tarihi < bugunTarihi };
  };
  const satirlar = projeler
    .filter((p) => p.durum !== "iptal" && (tamamlananlar || p.durum !== "tamamlandi"))
    .map((p) => {
      const bagli = gorevler.filter((g) => g.proje_id === p.id);
      const gorevSatirlari = bagli.map(gorevSatiri).filter(Boolean).sort((a, b) => a.bas.localeCompare(b.bas) || a.son.localeCompare(b.son));
      const bas = tarihMi(p.baslangic) ? p.baslangic
        : gorevSatirlari.length ? gorevSatirlari[0].bas : (gunOf(p.olusturma) || bugunTarihi);
      const enGecGorev = gorevSatirlari.reduce((en, g) => (g.son > en ? g.son : en), "");
      const son = tarihMi(p.bitis) ? p.bitis : enGecGorev || "";
      const ilerleme = projeIlerleme(p, gorevler);
      return {
        tur: "proje", id: p.id, ad: p.ad, durum: p.durum, bas, son: son && son < bas ? bas : son,
        teslimYok: !tarihMi(p.bitis), gecikti: projeGecikti(p, bugunTarihi), yuzde: ilerleme.yuzde,
        biten: ilerleme.biten, toplam: ilerleme.toplam, gorevler: gorevSatirlari,
      };
    })
    .sort((a, b) => a.bas.localeCompare(b.bas) || (a.son || "9").localeCompare(b.son || "9") || a.ad.localeCompare(b.ad, "tr"));
  const projeIdleri = new Set(projeler.map((p) => p.id));
  const projesiz = gorevler.filter((g) => !g.proje_id || !projeIdleri.has(g.proje_id)).map(gorevSatiri).filter(Boolean)
    .filter((g) => tamamlananlar || g.durum !== "bitti")
    .sort((a, b) => a.bas.localeCompare(b.bas));
  if (projesiz.length) {
    satirlar.push({ tur: "projesiz", id: "", ad: "Projesiz görevler", bas: projesiz[0].bas,
      son: projesiz.reduce((en, g) => (g.son > en ? g.son : en), ""), gorevler: projesiz });
  }
  return satirlar;
}

/* Görünen aralık: bütün çubukları ve bugünü kapsar, iki yandan pay bırakır.
   Çok uzunsa (ör. yıllar önce açılmış proje) bugünün çevresine daraltılır; taşan çubuk kenarda kesilir. */
function ganttAraligi(satirlar, bugunTarihi) {
  const tarihler = [bugunTarihi];
  for (const s of satirlar) {
    tarihler.push(s.bas);
    if (s.son) tarihler.push(s.son);
    for (const g of s.gorevler || []) tarihler.push(g.bas, g.son);
  }
  let bas = gunNo(tarihler.reduce((a, b) => (b < a ? b : a))) - 3;
  let son = gunNo(tarihler.reduce((a, b) => (b > a ? b : a))) + 7;
  if (son - bas < 28) son = bas + 28; // en az 4 hafta
  if (son - bas > GANTT_EN_UZUN_GUN) {
    const bugunNo = gunNo(bugunTarihi);
    bas = Math.max(bas, bugunNo - 120);
    son = Math.min(son, bas + GANTT_EN_UZUN_GUN);
  }
  return { bas: noTarih(bas), son: noTarih(son), gun: son - bas };
}

// Tarihin aralıktaki yeri (yüzde, 0–100 arasına sıkıştırılır). sonuna: günün bitişi (çubuğun sağ ucu)
function ganttYuzde(tarih, aralik, sonuna = false) {
  const yer = gunNo(tarih) - gunNo(aralik.bas) + (sonuna ? 1 : 0);
  return Math.max(0, Math.min(100, (yer / aralik.gun) * 100));
}

// Çubuğun sol ve genişliği (yüzde); son yoksa aralığın sonuna uzar. Aralık dışındaysa null.
function ganttCubuk(bas, son, aralik) {
  const sol = ganttYuzde(bas, aralik);
  const sag = son ? ganttYuzde(son, aralik, true) : 100;
  if (sag <= 0 || sol >= 100 || sag <= sol) return null;
  return { sol: Math.round(sol * 100) / 100, en: Math.round((sag - sol) * 100) / 100 };
}

/* Eksen yazıları: 10 haftaya kadar haftalık (pazartesi, "3 Kas"), daha uzunsa aylık ("Kas", yıl başında "Oca 2027") */
function ganttOlcegi(aralik) {
  const basNo = gunNo(aralik.bas);
  const sonNo = basNo + aralik.gun;
  const cizgiler = [];
  const kisaAy = (t) => AYLAR[Number(t.slice(5, 7)) - 1].slice(0, 3);
  if (aralik.gun <= 70) {
    let no = basNo + ((8 - new Date(basNo * 86400000).getUTCDay()) % 7); // ilk pazartesi
    for (; no < sonNo; no += 7) {
      const t = noTarih(no);
      cizgiler.push({ tarih: t, yuzde: ganttYuzde(t, aralik), etiket: Number(t.slice(8, 10)) + " " + kisaAy(t) });
    }
  } else {
    let [y, a] = aralik.bas.split("-").map(Number);
    a += 1; if (a > 12) { a = 1; y += 1; }
    for (;;) {
      const t = y + "-" + String(a).padStart(2, "0") + "-01";
      if (gunNo(t) >= sonNo) break;
      cizgiler.push({ tarih: t, yuzde: ganttYuzde(t, aralik), etiket: kisaAy(t) + (a === 1 ? " " + y : "") });
      a += 1; if (a > 12) { a = 1; y += 1; }
    }
  }
  return cizgiler;
}

if (typeof module !== "undefined") {
  module.exports = { GANTT_EN_UZUN_GUN, gunNo, noTarih, gorevAraligi, ganttSatirlari, ganttAraligi, ganttYuzde, ganttCubuk, ganttOlcegi };
}
