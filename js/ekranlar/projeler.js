/* ==========================================================================
   EKRAN: Projeler
   Her proje bir kart: durum, müşteri / sponsor, teslim tarihi ve geri sayım,
   görevlerden hesaplanan ilerleme çubuğu. "Görevleri gör" panoyu o projeye
   süzerek açar. "Zaman çizelgesi" görünümü projeleri ve görevleri takvim şeridinde
   gösterir (Gantt). Mantık: js/proje.js, js/gantt.js (testli).
   ========================================================================== */

function projeFormu(kayit, paydaslar) {
  const ayar = kurumAyarlari(durum.takim);
  formAc({
    baslik: kayit ? "Projeyi düzenle" : "Yeni proje",
    alanlar: [
      { ad: "ad", etiket: "Proje adı", tur: "metin", zorunlu: true },
      { ad: "durum", etiket: "Durum", tur: "secim", secenekler: PROJE_DURUMLARI },
      ...(paydaslar
        ? [{ ad: "paydas_id", etiket: soz(ayar, "paydas"), tur: "secim",
            secenekler: [{ deger: "", etiket: "—" }, ...paydaslar.map((p) => ({ deger: p.id, etiket: p.ad }))] }]
        : []),
      { ad: "baslangic", etiket: "Başlangıç", tur: "tarih" },
      { ad: "bitis", etiket: "Teslim tarihi", tur: "tarih" },
      { ad: "aciklama", etiket: "Açıklama", tur: "uzun" },
    ],
    degerler: kayit || { durum: "planlama" },
    kaydet: async (degerler) => {
      if (kayit) await durum.depo.guncelle("projeler", kayit.id, degerler);
      else await durum.depo.ekle("projeler", { paydas_id: "", ...degerler, takim_id: durum.takim.id });
    },
  });
}

function projeKartiHtml(p, gorevler, paydaslar, bugunTarihi, yorumSayisi, ekSayisi) {
  const ilerleme = projeIlerleme(p, gorevler);
  const gecikti = projeGecikti(p, bugunTarihi);
  const musteri = paydaslar && (paydaslar.find((x) => x.id === p.paydas_id) || {}).ad;
  const acik = ACIK_PROJE.includes(p.durum);
  return '<article class="kart proje-kart' + (gecikti ? " gecikti" : "") + '">' +
    '<div class="proje-ust"><span class="rozet proje-' + htmlKacis(p.durum) + '">' + projeDurumEtiketi(p.durum) + "</span>" +
    (gecikti ? '<span class="rozet gecikti">gecikti</span>' : "") + "</div>" +
    "<h3>" + htmlKacis(p.ad) + "</h3>" +
    (musteri ? '<p class="soluk kucuk-yazi">' + htmlKacis(musteri) + "</p>" : "") +
    (p.bitis ? "<p>Teslim: <b>" + tarihYaz(p.bitis, false) + "</b>" + (acik ? " " + kalanRozet(p.bitis) : "") + "</p>" : "") +
    '<div class="oran"><span class="oran-cubuk" aria-hidden="true"><span style="width:' + ilerleme.yuzde + '%"></span></span>' +
    "<b>%" + ilerleme.yuzde + "</b></div>" +
    '<p class="soluk kucuk-yazi">' + (ilerleme.toplam ? ilerleme.biten + " / " + ilerleme.toplam + " görev bitti" : "Bağlı görev yok") + "</p>" +
    '<div class="satir-dugmeler">' +
    kayitDugmesi("gorevler", p.id, "Görevleri gör", p.ad) +
    yorumDugmesiHtml(yorumSayisi, p.id, p.ad) +
    ekDugmesiHtml(ekSayisi, p.id, p.ad) +
    kayitDugmesi("duzenle", p.id, "Düzenle", p.ad) +
    kayitDugmesi("sil", p.id, "Sil", p.ad, "tehlike") +
    "</div></article>";
}

/* ---------- Zaman çizelgesi (Gantt) ----------
   Proje çubuğu başlangıçtan teslime; içindeki koyu kısım ilerleme (biten görevler).
   Altında bitiş tarihli görevleri. Dikey çizgi bugün. Çubuğa tıklayınca proje / görev formu açılır.
   Hesaplar: js/gantt.js (testli). */
let projeGorunumu = "kart";        // "kart" | "zaman"
let ganttTamamlananlar = false;

const GANTT_DURUM_ADI = { planlama: "Planlama", devam: "Devam ediyor", beklemede: "Beklemede", tamamlandi: "Tamamlandı" };
const GOREV_DURUM_ADI = { yapilacak: "Yapılacak", yapiliyor: "Yapılıyor", bitti: "Bitti" };

function ganttHtml(satirlar, aralik, bugunTarihi, uyeler) {
  const olcek = ganttOlcegi(aralik);
  const bugunYeri = ganttYuzde(bugunTarihi, aralik) + (50 / aralik.gun); // günün ortası
  const izgara = olcek.map((c) => '<span class="gantt-cizgi" style="left:' + c.yuzde.toFixed(2) + '%"></span>').join("") +
    '<span class="gantt-bugun" style="left:' + bugunYeri.toFixed(2) + '%"></span>';
  const tarihAraligi = (bas, son) => tarihYaz(bas, false) + " – " + (son ? tarihYaz(son, false) : "teslim tarihi yok");
  const cubuk = (konum, sinif, eylem, id, etiket, ic = "") => konum
    ? '<button type="button" class="gantt-cubuk ' + sinif + '" style="left:' + konum.sol + "%;width:" + konum.en + '%" data-eylem="' + eylem +
      '" data-id="' + htmlKacis(id) + '" title="' + htmlKacis(etiket) + '" aria-label="' + htmlKacis(etiket) + '">' + ic + "</button>"
    : "";

  const satirHtml = satirlar.map((s) => {
    let ust = "";
    if (s.tur === "proje") {
      const etiket = s.ad + ": " + (GANTT_DURUM_ADI[s.durum] || s.durum) + ", " + tarihAraligi(s.bas, s.son) +
        ", ilerleme %" + s.yuzde + (s.toplam ? " (" + s.biten + "/" + s.toplam + " görev)" : "") + (s.gecikti ? ", gecikti" : "");
      ust = '<div class="gantt-satir proje" role="row">' +
        '<span class="gantt-ad" role="rowheader"><b>' + htmlKacis(s.ad) + "</b>" +
        '<small class="soluk">%' + s.yuzde + (s.gecikti ? ' · <span class="gecikti-yazi">gecikti</span>' : "") + (s.teslimYok ? " · teslim yok" : "") + "</small></span>" +
        '<span class="gantt-iz" role="cell">' + izgara +
        cubuk(ganttCubuk(s.bas, s.son, aralik), "durum-" + s.durum + (s.gecikti ? " gecikti" : "") + (s.teslimYok ? " acik-uc" : ""),
          "duzenle", s.id, etiket, '<span class="gantt-dolgu" style="width:' + s.yuzde + '%"></span>') +
        "</span></div>";
    } else {
      ust = '<div class="gantt-satir grup" role="row"><span class="gantt-ad" role="rowheader"><b>' + htmlKacis(s.ad) + "</b></span>" +
        '<span class="gantt-iz" role="cell">' + izgara + "</span></div>";
    }
    const alt = s.gorevler.map((g) => {
      const sorumlu = (uyeler.find((u) => u.id === g.sorumlu_id) || {}).ad;
      const etiket = g.baslik + ": " + (GOREV_DURUM_ADI[g.durum] || g.durum) + ", " + tarihAraligi(g.bas, g.son) +
        (sorumlu ? ", " + sorumlu : "") + (g.gecikti ? ", gecikti" : "");
      return '<div class="gantt-satir gorev" role="row">' +
        '<span class="gantt-ad" role="rowheader">' + htmlKacis(g.baslik) + (sorumlu ? '<small class="soluk">' + htmlKacis(sorumlu) + "</small>" : "") + "</span>" +
        '<span class="gantt-iz" role="cell">' + izgara +
        cubuk(ganttCubuk(g.bas, g.son, aralik), "gorev-" + g.durum + (g.gecikti ? " gecikti" : ""), "gantt-gorev", g.id, etiket) +
        "</span></div>";
    }).join("");
    return ust + alt;
  }).join("");

  return '<div class="gantt-sarici"><div class="gantt" role="table" aria-label="Projelerin zaman çizelgesi">' +
    '<div class="gantt-satir gantt-ust" role="row"><span class="gantt-ad" role="columnheader">Proje / görev</span>' +
    '<span class="gantt-iz gantt-eksen" role="columnheader">' +
    // "Bugün" yazısının altında kalacak eksen yazısı gösterilmez (çizgisi kalır)
    olcek.filter((c) => Math.abs(c.yuzde - bugunYeri) > 6)
      .map((c) => '<span class="gantt-etiket" style="left:' + c.yuzde.toFixed(2) + '%">' + htmlKacis(c.etiket) + "</span>").join("") +
    '<span class="gantt-bugun-yazi" style="left:' + bugunYeri.toFixed(2) + '%">Bugün</span></span></div>' +
    satirHtml + "</div></div>" +
    // Açıklama: renk tek başına anlam taşımasın
    '<ul class="gantt-aciklama" aria-label="Renklerin anlamı">' +
    '<li><span class="gantt-ornek durum-devam"></span>Devam ediyor</li><li><span class="gantt-ornek durum-planlama"></span>Planlama</li>' +
    '<li><span class="gantt-ornek durum-beklemede"></span>Beklemede</li><li><span class="gantt-ornek durum-tamamlandi"></span>Tamamlandı</li>' +
    '<li><span class="gantt-ornek gecikti"></span>Gecikti (kırmızı kenar)</li><li><span class="gantt-ornek gorev-bitti"></span>Biten görev</li>' +
    '<li><span class="gantt-bugun-ornek"></span>Bugün</li></ul>' +
    '<p class="soluk kucuk-yazi">Proje çubuğunun koyu kısmı ilerlemedir. Görev çubuğu oluşturulduğu günden bitiş tarihine uzanır; bitiş tarihi olmayan görevler çizelgede yok.</p>';
}

async function projelerEkraniCiz(kok) {
  const ayar = kurumAyarlari(durum.takim);
  const paydasVar = sekmeAcikMi(ayar, "paydaslar") && sekmeGorunurMu(durum.yetki, "paydaslar");
  const zaman = projeGorunumu === "zaman";
  const [projeler, gorevler, paydaslar, yorumSayisi, ekSayisi, uyeler] = await Promise.all([
    takimKayitlari("projeler"), takimKayitlari("gorevler"), paydasVar ? takimKayitlari("paydaslar") : null,
    zaman ? null : yorumSayilariniOku("projeler"),
    zaman ? null : ekSayilariniOku("projeler"),
    zaman ? takimKayitlari("uyeler") : [],
  ]);
  const bugunTarihi = bugun();
  const sirali = projeleriSirala(projeler);
  const ozet = projeOzeti(projeler, bugunTarihi);
  const kutu = (deger, etiket, sinif = "") => '<div class="sayi-kutu ' + sinif + '"><b>' + deger + "</b><span>" + etiket + "</span></div>";
  const secim = (deger, yazi) => '<button type="button" class="dugme' + (projeGorunumu === deger ? " secili" : "") + '" data-eylem="gorunum" data-id="' + deger +
    '" aria-pressed="' + (projeGorunumu === deger) + '">' + yazi + "</button>";

  let govde;
  if (!projeler.length) {
    govde = '<div class="bos"><h3>Henüz proje yok</h3>Projeyi ekle, görevleri ona bağla; ilerleme biten görevlerden kendiliğinden hesaplanır.</div>';
  } else if (zaman) {
    const satirlar = ganttSatirlari(projeler, gorevler, bugunTarihi, { tamamlananlar: ganttTamamlananlar });
    govde = satirlar.length
      ? ganttHtml(satirlar, ganttAraligi(satirlar, bugunTarihi), bugunTarihi, uyeler)
      : '<div class="bos"><h3>Çizelgede gösterilecek proje yok</h3>Açık proje yok; tamamlananları görmek için yukarıdaki kutuyu işaretle.</div>';
  } else {
    govde = '<div class="proje-izgara">' + sirali.map((p) => projeKartiHtml(p, gorevler, paydaslar, bugunTarihi, yorumSayisi, ekSayisi)).join("") + "</div>";
  }

  kok.innerHTML =
    '<div class="arac-cubugu">' +
    (projeler.length ? '<div class="gorunum-secimi" role="group" aria-label="Görünüm">' + secim("kart", "Kartlar") + secim("zaman", "Zaman çizelgesi") + "</div>" : "") +
    (zaman && projeler.length ? '<label class="satir-secim"><input type="checkbox" id="gantt-tamamlanan"' + (ganttTamamlananlar ? " checked" : "") + "> Tamamlananları da göster</label>" : "") +
    '<span class="bosluk"></span><button class="dugme ana" data-eylem="ekle">+ Yeni proje</button></div>' +
    (projeler.length
      ? '<div class="paydas-ozet">' + kutu(String(ozet.acik), "açık proje") + kutu(String(ozet.geciken), "teslimi geçen", ozet.geciken ? "uyari" : "") +
        kutu(String(ozet.tamamlanan), "tamamlanan") + "</div>"
      : "") +
    govde;

  const tamamlananKutusu = sec("#gantt-tamamlanan");
  if (tamamlananKutusu) tamamlananKutusu.onchange = () => { ganttTamamlananlar = tamamlananKutusu.checked; yenile(); };
  // Bugünü görünür yap: çizelge yana kaydırılabiliyorsa bugünün çizgisi ortaya gelsin
  const sarici = kok.querySelector(".gantt-sarici");
  const bugunCizgisi = sarici && sarici.querySelector(".gantt-bugun");
  if (sarici && bugunCizgisi && sarici.scrollWidth > sarici.clientWidth) {
    sarici.scrollLeft = Math.max(0, bugunCizgisi.getBoundingClientRect().left - sarici.getBoundingClientRect().left - sarici.clientWidth / 2);
  }

  eylemleriBagla(kok, {
    gorunum: (deger) => { projeGorunumu = deger === "zaman" ? "zaman" : "kart"; return yenile(); },
    "gantt-gorev": async (id) => {
      const gorev = await durum.depo.oku("gorevler", id);
      if (!gorev) return yenile();
      gorevFormu({ gorev, uyeler, projeler }); // js/ekranlar/gorevler.js
    },
    ekle: () => projeFormu(null, paydaslar),
    duzenle: async (id) => {
      const kayit = await durum.depo.oku("projeler", id);
      if (!kayit) return yenile();
      projeFormu(kayit, paydaslar);
    },
    ekler: (id) => {
      const p = projeler.find((x) => x.id === id);
      return ekPenceresiAc({ tablo: "projeler", kayitId: id, baslik: p ? p.ad : "" });
    },
    yorumlar: (id) => {
      const p = projeler.find((x) => x.id === id);
      return yorumPenceresiAc({ tablo: "projeler", kayitId: id, baslik: p ? p.ad : "" });
    },
    gorevler: (id) => {
      gorevProjeFiltresi = id; // js/ekranlar/gorevler.js
      gorevSorumluFiltresi = "";
      ekranaGit("gorevler");
    },
    sil: async (id) => {
      const kayit = await durum.depo.oku("projeler", id);
      if (!kayit) return yenile();
      if (!confirm('"' + kayit.ad + '" projesi silinsin mi?\nBağlı görevler silinmez, projesiz kalır.')) return;
      for (const g of gorevler.filter((x) => x.proje_id === id)) {
        await durum.depo.guncelle("gorevler", g.id, { proje_id: "" }, { zorla: true }); // toplu iş: denetimsiz
      }
      await durum.depo.sil("projeler", id);
      bildir("Proje silindi");
      await yenile();
    },
  });
}

ekranKaydet("projeler", {
  baslik: "Projeler",
  kisaAd: "Projeler",
  simge: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  ciz: projelerEkraniCiz,
});
