/* ==========================================================================
   GÖREVLER > "Tablo" görünümü (js/ekranlar/gorevler.js çağırır)
   Başlığa basınca sıralar; işaretlenen görevler birlikte değiştirilir; görünen
   satırlar Excel'e aktarılır. Hesaplar: js/gorev-tablo.js (testli).
   ========================================================================== */

const GOREV_GORUNUM_ANAHTARI = "takim-asistani:gorev-gorunumu"; // bu cihazda hatırlanır
const gorevTablosu = { suzgec: "", sutun: "bitis", artan: true, secili: new Set() };

function gorevGorunumu() {
  try { return localStorage.getItem(GOREV_GORUNUM_ANAHTARI) === "tablo" ? "tablo" : "pano"; } catch (hata) { return gorevTablosu.gorunum || "pano"; }
}
function gorevGorunumuSec(deger) {
  gorevTablosu.gorunum = deger;
  gorevTablosu.secili.clear();
  try { localStorage.setItem(GOREV_GORUNUM_ANAHTARI, deger); } catch (hata) { /* depolama kapalı: bu oturumluk */ }
}

const gorevTabloAdlari = (uyeler, projeler) => ({
  sorumlu: (g) => uyeAdi(uyeler, g.sorumlu_id) || "",
  proje: (g) => ((projeler || []).find((p) => p.id === g.proje_id) || {}).ad || "",
});
const gorevDuzenleyebilir = () => !durum.yetki || durum.yetki.sekmeler.gorevler === "duzenler";

// Süzülmüş ve sıralanmış satırlar. Ekranda olmayan görevin seçimi düşer: görmediğin görev toplu değişmesin.
function gorevTabloSatirlari(gorevler, uyeler, projeler) {
  const satirlar = gorevTabloSirala(gorevTabloSuz(gorevler, gorevTablosu.suzgec, bugun()), gorevTablosu.sutun, gorevTablosu.artan, gorevTabloAdlari(uyeler, projeler));
  for (const id of [...gorevTablosu.secili]) if (!satirlar.some((g) => g.id === id)) gorevTablosu.secili.delete(id);
  return satirlar;
}

function gorevTablosuHtml(satirlar, uyeler, projeler, yorumSayisi, ekSayisi) {
  const adlar = gorevTabloAdlari(uyeler, projeler);
  const secilebilir = gorevDuzenleyebilir();
  const sutunlar = GOREV_TABLO_SUTUNLARI.filter((s) => s.ad !== "proje" || projeler);
  if (!satirlar.length) return '<div class="bos"><h3>Bu süzgeçte görev yok</h3>Yukarıdan başka bir durum, sorumlu ya da proje seç.</div>';
  const baslik = (s) => {
    const secili = gorevTablosu.sutun === s.ad;
    return '<th scope="col"' + (secili ? ' aria-sort="' + (gorevTablosu.artan ? "ascending" : "descending") + '"' : "") + ">" +
      '<button type="button" class="tablo-sirala" data-eylem="sirala" data-id="' + s.ad + '">' + "<span>" + s.etiket + "</span>" +
      '<span aria-hidden="true">' + (secili ? (gorevTablosu.artan ? "▲" : "▼") : "") + "</span></button></th>";
  };
  const satir = (g) => {
    const bitti = g.durum === "bitti";
    return '<tr data-gorev="' + htmlKacis(g.id) + '"' + (gorevTablosu.secili.has(g.id) ? ' class="secili"' : "") + ">" +
      (secilebilir ? '<td class="secim-hucre"><input type="checkbox" data-sec="' + htmlKacis(g.id) + '"' + (gorevTablosu.secili.has(g.id) ? " checked" : "") + ' aria-label="Seç: ' + htmlKacis(g.baslik) + '"></td>' : "") +
      '<th scope="row"><button type="button" class="kart-baslik" data-eylem="duzenle" data-id="' + htmlKacis(g.id) + '" aria-label="Düzenle: ' + htmlKacis(g.baslik) + '">' + htmlKacis(g.baslik) + "</button> " +
      yorumDugmesiHtml(yorumSayisi, g.id, g.baslik) + ekDugmesiHtml(ekSayisi, g.id, g.baslik) + gorevEtiketleriHtml({ ...g, oncelik: "normal" }) + "</th>" + // önceliğin kendi sütunu var
      '<td><span class="rozet' + (bitti ? " rahat" : g.durum === "yapiliyor" ? " yaklasiyor" : "") + '">' + gorevDurumEtiketi(g.durum) + "</span></td>" +
      '<td><span class="oncelik ' + (g.oncelik || "normal") + '">' + oncelikEtiketi(g) + "</span></td>" +
      "<td>" + (adlar.sorumlu(g) ? "<span>" + htmlKacis(adlar.sorumlu(g)) + "</span>" : '<span class="soluk">Sorumlu yok</span>') + "</td>" +
      (projeler ? "<td>" + (htmlKacis(adlar.proje(g)) || '<span class="soluk">—</span>') + "</td>" : "") +
      '<td class="tarih-hucre">' + (g.bitis_tarihi ? "<span>" + tarihYaz(g.bitis_tarihi, false) + "</span> " + (bitti ? "" : kalanRozet(g.bitis_tarihi)) : '<span class="soluk">—</span>') + "</td></tr>";
  };
  return '<div class="toplu-satir"><div class="toplu-cubuk" id="toplu-cubuk" role="status"></div>' +
    '<button type="button" class="dugme kucuk" data-eylem="excel">Excel\'e aktar</button></div>' +
    '<div class="tablo-sarici"><table class="tablo gorev-tablosu"><thead><tr>' +
    (secilebilir ? '<th scope="col" class="secim-hucre"><input type="checkbox" id="hepsini-sec" aria-label="Görünen görevlerin hepsini seç"></th>' : "") +
    sutunlar.map(baslik).join("") + "</tr></thead><tbody>" + satirlar.map(satir).join("") + "</tbody></table></div>";
}

// İşaretler ekranı yeniden çizmeden güncellenir (kaydırma ve odak yerinde kalsın)
function gorevSecimiBagla(kok, satirlar) {
  const cubuk = kok.querySelector("#toplu-cubuk");
  const hepsi = kok.querySelector("#hepsini-sec");
  if (!hepsi) return;
  const guncelle = () => {
    const sayi = gorevTablosu.secili.size;
    hepsi.checked = sayi > 0 && sayi === satirlar.length;
    hepsi.indeterminate = sayi > 0 && sayi < satirlar.length;
    for (const kutu of kok.querySelectorAll("[data-sec]")) {
      kutu.checked = gorevTablosu.secili.has(kutu.dataset.sec);
      kutu.closest("tr").classList.toggle("secili", kutu.checked);
    }
    cubuk.innerHTML = sayi
      ? "<b>" + sayi + " görev seçildi</b>" + '<button type="button" class="dugme ana kucuk" data-eylem="toplu">Toplu değiştir</button><button type="button" class="dugme kucuk" data-eylem="secimi-birak">Seçimi bırak</button>'
      : '<span class="soluk kucuk-yazi">' + satirlar.length + " görev. Birlikte değiştirmek için satırları işaretle.</span>";
  };
  kok.querySelector(".gorev-tablosu").onchange = (olay) => {
    if (olay.target === hepsi) {
      gorevTablosu.secili = new Set(hepsi.checked ? satirlar.map((g) => g.id) : []);
    } else if (olay.target.dataset.sec) {
      gorevTablosu.secili[olay.target.checked ? "add" : "delete"](olay.target.dataset.sec);
    }
    guncelle();
  };
  guncelle();
}

function topluDegistirFormu(satirlar, uyeler, projeler) {
  const secilenler = satirlar.filter((g) => gorevTablosu.secili.has(g.id));
  const idler = secilenler.map((g) => g.id);
  if (!idler.length) return;
  const dokunma = { deger: DEGISTIRME, etiket: "— Değiştirme —" };
  formAc({
    baslik: idler.length + " görevi değiştir",
    kaydetYazi: "Hepsine uygula",
    alanlar: [
      { ad: "durum", etiket: "Durum", tur: "secim", secenekler: [dokunma, ...GOREV_DURUMLARI] },
      { ad: "oncelik", etiket: "Öncelik", tur: "secim", secenekler: [dokunma, ...GOREV_ONCELIKLERI] },
      { ad: "sorumlu_id", etiket: "Sorumlu", tur: "secim", secenekler: [dokunma, ...uyeSecenekleri(uyeler, "— Sorumlu atanmadı —")] },
      ...(projeler && projeler.length
        ? [{ ad: "proje_id", etiket: "Proje", tur: "secim", secenekler: [dokunma, { deger: "", etiket: "— Projesiz —" }, ...projeler.map((p) => ({ deger: p.id, etiket: p.ad }))] }]
        : []),
      { ad: "bitis_tarihi", etiket: "Bitiş tarihi", tur: "tarih", ipucu: "Boş bırakırsan tarihler değişmez." },
    ],
    // secim forma yazılmaz; yarım kalan taslak yalnızca AYNI görevler seçilince geri gelsin (taslakAnahtari)
    degerler: { durum: DEGISTIRME, oncelik: DEGISTIRME, sorumlu_id: DEGISTIRME, proje_id: DEGISTIRME, bitis_tarihi: "", secim: [...idler].sort() },
    kaydet: async (degerler) => {
      const degisiklik = topluDegisiklik(degerler);
      if (!Object.keys(degisiklik).length) throw new Error("Değiştirilecek en az bir alan seç.");
      const { degisen, atlanan } = await topluGuncelle(durum.depo, secilenler, degisiklik, bugun());
      gorevTablosu.secili = new Set(atlanan); // atlananlar seçili kalsın: güncel hâline bakıp yeniden denenebilir
      bildir(degisen + " görev değişti" + (atlanan.length ? ", " + atlanan.length + " görev atlandı: bu sırada başkası değiştirmiş" : ""));
    },
  });
}
