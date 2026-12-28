/* ==========================================================================
   EKRAN: Görev panosu
   Üç sütun: Yapılacak / Yapılıyor / Bitti. Her görevin sorumlusu ve bitiş
   tarihi olabilir. Kartlar sürükle-bırakla ya da ◀ ▶ düğmeleriyle sütun değiştirir.
   "Tablo" görünümü: js/ekranlar/gorev-tablosu.js.
   ========================================================================== */

// Panodaki "sorumluya göre süz" seçimi. "" = herkes.
let gorevSorumluFiltresi = "";
// "Projeye göre süz" seçimi (Projeler ekranındaki "Görevleri gör" de bunu ayarlar). "" = hepsi.
let gorevProjeFiltresi = "";
// Az önce sütun değiştiren görev (bir sonraki çizimde vurgulanır, sonra unutulur)
let sonTasinanGorev = null;

// "yapiliyor" -> "Yapılıyor". Beklenmeyen bir değer gelirse çökmeden yazar.
function gorevDurumEtiketi(deger) {
  const bulunan = GOREV_DURUMLARI.find((d) => d.deger === deger);
  return bulunan ? bulunan.etiket : "Bilinmiyor";
}

const siradakiMesaji = (g) => "Görev bitti. Sıradaki açıldı: " + tarihYaz(g.bitis_tarihi, false);

/* Görev ekleme/düzenleme formu. Toplantı ekranı da "karardan görev oluştur"
   için bunu kullanır; o yüzden ayrı bir fonksiyon.
     gorev      : düzenlenecek görev (yeni görev için null)
     varsayilan : yeni görevde önceden dolu gelecek alanlar
     kaydedince : kayıttan sonra çağrılacak isteğe bağlı fonksiyon
     projeler   : verilirse "Proje" alanı çıkar (Projeler sekmesi açık ve görünürse). Verilmezse
                  görevin projesine dokunulmaz (veritabanında sütun yoksa da görev kaydedilebilsin). */
function gorevFormu({ gorev = null, varsayilan = {}, uyeler, kaydedince = null, projeler = null }) {
  formAc({
    baslik: gorev ? "Görevi düzenle" : "Yeni görev",
    alanlar: [
      { ad: "baslik", etiket: "Görev", tur: "metin", zorunlu: true },
      { ad: "aciklama", etiket: "Açıklama", tur: "uzun" },
      {
        ad: "sorumlu_id", etiket: "Sorumlu", tur: "secim",
        secenekler: uyeSecenekleri(uyeler, "— Sorumlu atanmadı —"),
        ipucu: uyeler.length ? "" : "Takımda henüz üye yok. Sorumlu atamak için önce Takım ekranından üye ekle.",
      },
      { ad: "bitis_tarihi", etiket: "Bitiş tarihi", tur: "tarih" },
      { ad: "tekrar", etiket: "Tekrar", tur: "secim", secenekler: GOREV_TEKRARLARI,
        ipucu: "Görev bitince sıradaki kendiliğinden açılır. Bitiş tarihi ister." },
      { ad: "durum", etiket: "Durum", tur: "secim", secenekler: GOREV_DURUMLARI },
      { ad: "oncelik", etiket: "Öncelik", tur: "secim", secenekler: GOREV_ONCELIKLERI },
      ...(projeler && projeler.length
        ? [{ ad: "proje_id", etiket: "Proje", tur: "secim", secenekler: [{ deger: "", etiket: "— Projesiz —" }, ...projeler.map((p) => ({ deger: p.id, etiket: p.ad }))] }]
        : []),
      { ad: "kontrol_listesi", etiket: "Kontrol listesi", tur: "kontrol" },
    ],
    degerler: gorev ? { ...gorev, oncelik: gorev.oncelik || "normal" } : { durum: "yapilacak", oncelik: "normal", ...varsayilan },
    // Düzenlemede "Sil" düğmesi formun içinde (kartta değil)
    sil: gorev ? async () => {
      if (!confirm('"' + gorev.baslik + '" görevi silinsin mi?')) return false;
      await durum.depo.sil("gorevler", gorev.id);
      bildir("Görev silindi");
      return true;
    } : null,
    kaydet: async (degerler) => {
      if (degerler.tekrar && !degerler.bitis_tarihi) throw new Error("Tekrar eden görevin bitiş tarihi olmalı.");
      let kayit;
      if (gorev) {
        const sonuc = await gorevGuncelle(durum.depo, gorev, degerler, bugun());
        kayit = sonuc.kayit;
        if (sonuc.siradaki) bildir(siradakiMesaji(sonuc.siradaki));
      } else {
        kayit = await durum.depo.ekle("gorevler", {
          toplanti_id: "", ...varsayilan, ...degerler, takim_id: durum.takim.id,
        });
      }
      if (kaydedince) await kaydedince(kayit);
    },
  });
}

// Görevi verilen sütuna (durum) taşır. Düğmeler ve sürükle-bırak bunu kullanır.
async function gorevDurumunuDegistir(id, yeniDurum) {
  const gorev = await durum.depo.oku("gorevler", id);
  // Görev bu sırada başka bir sekmede silinmiş olabilir.
  if (!gorev) return yenile();
  const yeni = GOREV_DURUMLARI.find((d) => d.deger === yeniDurum);
  if (!yeni || gorev.durum === yeni.deger) return;
  const { siradaki } = await gorevGuncelle(durum.depo, gorev, { durum: yeni.deger }, bugun());
  sonTasinanGorev = id; // yeni sütununda kısa bir an vurgulansın (css > yeni-tasindi)
  await yenile();
  bildir(siradaki ? siradakiMesaji(siradaki) : '"' + gorev.baslik + '" → ' + yeni.etiket); // ekran okuyucu da duyar (role=status)
}

// Görevi bir sonraki (+1) ya da önceki (-1) sütuna taşır.
async function gorevTasi(id, yon) {
  const gorev = await durum.depo.oku("gorevler", id);
  if (!gorev) return yenile();
  const sira = GOREV_DURUMLARI.findIndex((d) => d.deger === gorev.durum);
  const yeni = GOREV_DURUMLARI[sira + yon];
  if (yeni) await gorevDurumunuDegistir(id, yeni.deger);
}

/* Sürükle-bırak: kart başka bir sütuna sürüklenip bırakılınca durumu değişir.
   Fareyle çalışır; dokunmatik ekranda ve klavyede ◀ ▶ düğmeleri kullanılır
   (tarayıcıların sürükle-bırakı dokunmatikte çoğunlukla çalışmaz). */
function panoSurukleBirakBagla(pano) {
  let suruklenen = null;
  let surukleSuruyor = false;

  pano.ondragstart = (olay) => {
    const kart = olay.target.closest && olay.target.closest(".gorev-kart[data-id]");
    if (!kart) return;
    suruklenen = kart.dataset.id;
    olay.dataTransfer.effectAllowed = "move";
    olay.dataTransfer.setData("text/plain", suruklenen); // Firefox veri olmadan sürüklemez
    kart.classList.add("suruklenen");
  };
  pano.ondragend = (olay) => {
    if (olay.target.classList) olay.target.classList.remove("suruklenen");
    for (const s of pano.querySelectorAll(".surukle-hedef")) s.classList.remove("surukle-hedef");
    suruklenen = null;
  };
  pano.ondragover = (olay) => {
    const sutun = suruklenen && olay.target.closest(".sutun");
    if (!sutun) return;
    olay.preventDefault(); // bırakmaya izin ver
    olay.dataTransfer.dropEffect = "move";
    for (const s of pano.querySelectorAll(".surukle-hedef")) if (s !== sutun) s.classList.remove("surukle-hedef");
    sutun.classList.add("surukle-hedef");
  };
  pano.ondrop = async (olay) => {
    const sutun = suruklenen && olay.target.closest(".sutun");
    if (!sutun) return;
    olay.preventDefault();
    const id = suruklenen;
    suruklenen = null;
    sutun.classList.remove("surukle-hedef");
    if (surukleSuruyor) return;
    surukleSuruyor = true;
    try {
      await gorevDurumunuDegistir(id, sutun.dataset.durum);
    } catch (hata) {
      hataGoster(hata);
    } finally {
      surukleSuruyor = false;
    }
  };
}

/* ---------- Çizim ---------- */

// Öncelik (normal yazılmaz), kontrol listesi ve tekrar: pano kartında ve tabloda aynı
function gorevEtiketleriHtml(gorev) {
  const kontrol = kontrolSayisi(gorev);
  const oncelik = oncelikSirasi(gorev);
  const parcalar = [
    oncelik === 1 ? "" : '<span class="oncelik ' + (oncelik ? "dusuk" : "yuksek") + '">' + (oncelik ? "Düşük öncelik" : "Yüksek öncelik") + "</span>",
    kontrol ? '<span title="Kontrol listesi" aria-label="Kontrol listesi: ' + kontrol.biten + " / " + kontrol.toplam + '">☑ ' + kontrol.biten + "/" + kontrol.toplam + "</span>" : "",
    tekrarEtiketi(gorev) ? "<span>↻ <span>" + tekrarEtiketi(gorev) + "</span></span>" : "",
  ].filter(Boolean);
  return parcalar.length ? '<p class="gorev-etiketler">' + parcalar.join("") + "</p>" : "";
}

function gorevKartiHtml(gorev, uyeler, projeler, yorumSayisi, ekSayisi) {
  const proje = projeler && gorev.proje_id && projeler.find((p) => p.id === gorev.proje_id);
  const id = htmlKacis(gorev.id);
  const baslik = htmlKacis(gorev.baslik);
  const sira = GOREV_DURUMLARI.findIndex((d) => d.deger === gorev.durum);
  const bitti = gorev.durum === "bitti";
  const sorumlu = uyeAdi(uyeler, gorev.sorumlu_id);

  // Sol kenar rengi: gecikmişse kırmızı, 3 gün ve altıysa turuncu
  let vurgu = "";
  if (gorevGecikti(gorev, bugun())) vurgu = "gecikti";
  else if (!bitti && gorev.bitis_tarihi && kalanGun(gorev.bitis_tarihi, bugun()) <= 3) vurgu = "yakin";

  // Biten görevde geri sayım göstermenin anlamı yok; sadece tarihi yaz.
  let tarih = "";
  if (gorev.bitis_tarihi) {
    tarih = '<span class="soluk">' + tarihYaz(gorev.bitis_tarihi, false) + "</span>" +
      (bitti ? "" : " " + kalanRozet(gorev.bitis_tarihi));
  }

  // ◀ ▶ düğmeleri: aria-label hem yönü hem görevi söyler.
  const tasiDugmesi = (eylem, simge, hedefSira) => {
    const hedef = GOREV_DURUMLARI[hedefSira];
    const etiket = hedef ? '"' + hedef.etiket + '" sütununa taşı: ' + gorev.baslik : "Taşınamaz";
    return '<button class="dugme kucuk" data-eylem="' + eylem + '" data-id="' + id + '"' + (hedef ? "" : " disabled") +
      ' aria-label="' + htmlKacis(etiket) + '" title="' + htmlKacis(hedef ? hedef.etiket + " sütununa taşı" : "") + '">' + simge + "</button>";
  };

  // Sorumlu: baş harfli renkli yuvarlak + ad (renk kişinin kimliğinden; js/kolaylik.js)
  const kisi = sorumlu
    ? '<span class="kisi"><span class="avatar r' + (renkSirasi(gorev.sorumlu_id) + 1) + '" aria-hidden="true">' +
      htmlKacis(basHarfler(sorumlu)) + "</span>" + htmlKacis(sorumlu) + "</span>"
    : '<span class="soluk">Sorumlu yok</span>';

  // Kartın tamamı düzenlemeyi açar (fare); klavye ve ekran okuyucu için başlık bir düğmedir.
  // Silme, düzenleme penceresinin içindedir.
  if (sonTasinanGorev === gorev.id) vurgu += " yeni-tasindi";
  return '<article class="gorev-kart ' + vurgu + '" draggable="true" data-eylem="duzenle" data-id="' + id + '">' +
    '<h4><button type="button" class="kart-baslik" data-eylem="duzenle" data-id="' + id + '" aria-label="Düzenle: ' + baslik + '">' + baslik + "</button></h4>" +
    (gorev.aciklama ? '<p class="aciklama">' + htmlKacis(gorev.aciklama) + "</p>" : "") +
    gorevEtiketleriHtml(gorev) +
    (proje ? '<p class="proje-etiket">' + htmlKacis(proje.ad) + "</p>" : "") +
    '<div class="gorev-alt">' + kisi + tarih +
    '<span class="gorev-dugmeler">' + yorumDugmesiHtml(yorumSayisi, gorev.id, gorev.baslik) + ekDugmesiHtml(ekSayisi, gorev.id, gorev.baslik) + tasiDugmesi("geri", "◀", sira - 1) + tasiDugmesi("ileri", "▶", sira + 1) + "</span>" +
    "</div></article>";
}

async function gorevlerEkraniCiz(kok) {
  // İki listeyi aynı anda iste (Supabase'de iki ayrı ağ isteği; beklemeyi kısaltır)
  // Projeler sekmesi açık ve bu hesaba görünürse projeler de okunur (süzgeç, form alanı, kart etiketi)
  const projeVar = sekmeAcikMi(kurumAyarlari(durum.takim), "projeler") && sekmeGorunurMu(durum.yetki, "projeler");
  const [gorevler, uyeler, projeler, yorumSayisi, ekSayisi] = await Promise.all([
    takimKayitlari("gorevler"), takimKayitlari("uyeler"), projeVar ? takimKayitlari("projeler") : null,
    yorumSayilariniOku("gorevler"), // yalnızca Supabase (js/ekranlar/yorumlar.js)
    ekSayilariniOku("gorevler"),    // js/ekranlar/ekler.js
  ]);

  // Süzgeçteki üye ya da proje silinmişse süzgeci sıfırla
  if (gorevSorumluFiltresi && !uyeler.some((u) => u.id === gorevSorumluFiltresi)) gorevSorumluFiltresi = "";
  if (gorevProjeFiltresi && !(projeler || []).some((p) => p.id === gorevProjeFiltresi)) gorevProjeFiltresi = "";
  const gorunen = gorevler.filter((g) =>
    (!gorevSorumluFiltresi || g.sorumlu_id === gorevSorumluFiltresi) && (!gorevProjeFiltresi || g.proje_id === gorevProjeFiltresi));

  const tablo = gorevGorunumu() === "tablo";
  const satirlar = tablo ? gorevTabloSatirlari(gorunen, uyeler, projeler) : [];

  const sutunlar = tablo ? "" : GOREV_DURUMLARI.map((sutun) => {
    const kartlar = tariheGoreSirala( // aynı gün bitenlerde öncelikli olan üstte
      gorunen.filter((g) => g.durum === sutun.deger).sort((a, b) => oncelikSirasi(a) - oncelikSirasi(b)), "bitis_tarihi");
    return '<section class="sutun" data-durum="' + sutun.deger + '" aria-label="' + sutun.etiket + '">' +
      '<h3 class="sutun-baslik">' + sutun.etiket + ' <span class="sayi" aria-label="' + kartlar.length + ' görev">' + kartlar.length + "</span></h3>" +
      (kartlar.length
        ? kartlar.map((g) => gorevKartiHtml(g, uyeler, projeler, yorumSayisi, ekSayisi)).join("")
        : '<p class="sutun-bos">Burada görev yok</p>') +
      "</section>";
  }).join("");

  // Süzgeç etkinken bunu açıkça söyle; yoksa pano "boş" sanılabilir (RAPOR.md > B3).
  const suzgecler = [
    gorevSorumluFiltresi ? "<b>" + htmlKacis(uyeAdi(uyeler, gorevSorumluFiltresi)) + "</b> üzerindeki" : "",
    gorevProjeFiltresi ? "<b>" + htmlKacis((projeler.find((p) => p.id === gorevProjeFiltresi) || {}).ad || "") + "</b> projesindeki" : "",
  ].filter(Boolean);
  const suzgecNotu = suzgecler.length
    ? '<p class="bilgi-kutusu">Yalnızca ' + suzgecler.join(", ") + " görevler gösteriliyor (" +
      gorunen.length + " / " + gorevler.length + '). <button class="dugme kucuk" data-eylem="suzgec-kaldir">Hepsini göster</button></p>'
    : "";

  const gorunumDugmesi = (deger, yazi) => '<button type="button" class="dugme' + (tablo === (deger === "tablo") ? " secili" : "") + '" data-eylem="gorunum" data-id="' + deger +
    '" aria-pressed="' + (tablo === (deger === "tablo")) + '">' + yazi + "</button>";

  kok.innerHTML =
    '<div class="arac-cubugu">' +
    '<div class="gorunum-secimi" role="group" aria-label="Görev görünümü">' + gorunumDugmesi("pano", "Pano") + gorunumDugmesi("tablo", "Tablo") + "</div>" +
    '<label>Sorumlu <select id="gorev-filtre">' + secenekHtml(uyeSecenekleri(uyeler, "Herkes"), gorevSorumluFiltresi) + "</select></label>" +
    (projeler && projeler.length
      ? '<label>Proje <select id="gorev-proje-filtre">' + secenekHtml([{ deger: "", etiket: "Hepsi" }, ...projeler.map((p) => ({ deger: p.id, etiket: p.ad }))], gorevProjeFiltresi) + "</select></label>"
      : "") +
    (tablo ? '<label>Durum <select id="gorev-durum-filtre">' + secenekHtml(GOREV_TABLO_SUZGECLERI, gorevTablosu.suzgec) + "</select></label>" : "") +
    '<span class="bosluk"></span>' +
    '<button class="dugme ana" data-eylem="ekle">+ Yeni görev</button>' +
    "</div>" + suzgecNotu +
    (gorevler.length === 0
      ? '<div class="bos"><h3>Henüz görev yok</h3>İlk görevi ekle ya da bir toplantı kararından görev oluştur.</div>'
      : tablo ? gorevTablosuHtml(satirlar, uyeler, projeler, yorumSayisi, ekSayisi)
      : '<div class="pano">' + sutunlar + "</div>");

  sonTasinanGorev = null; // vurgu yalnızca bir kez
  const pano = kok.querySelector(".pano");
  if (pano) panoSurukleBirakBagla(pano);
  if (tablo && satirlar.length) gorevSecimiBagla(kok, satirlar);
  if (sec("#gorev-durum-filtre")) sec("#gorev-durum-filtre").onchange = (olay) => { gorevTablosu.suzgec = olay.target.value; yenile(); };

  sec("#gorev-filtre").onchange = (olay) => {
    gorevSorumluFiltresi = olay.target.value;
    yenile();
  };
  if (sec("#gorev-proje-filtre")) {
    sec("#gorev-proje-filtre").onchange = (olay) => {
      gorevProjeFiltresi = olay.target.value;
      yenile();
    };
  }

  eylemleriBagla(kok, {
    ekle: () => gorevFormu({ uyeler: uyeler, projeler: projeler,
      varsayilan: { sorumlu_id: gorevSorumluFiltresi, ...(gorevProjeFiltresi ? { proje_id: gorevProjeFiltresi } : {}) } }),
    duzenle: async (id) => {
      const gorev = await durum.depo.oku("gorevler", id);
      if (!gorev) return yenile();
      gorevFormu({ gorev: gorev, uyeler: uyeler, projeler: projeler });
    },
    yorumlar: (id) => {
      const gorev = gorevler.find((g) => g.id === id);
      return yorumPenceresiAc({ tablo: "gorevler", kayitId: id, baslik: gorev ? gorev.baslik : "" });
    },
    ekler: (id) => {
      const gorev = gorevler.find((g) => g.id === id);
      return ekPenceresiAc({ tablo: "gorevler", kayitId: id, baslik: gorev ? gorev.baslik : "" });
    },
    gorunum: (deger) => { gorevGorunumuSec(deger); return yenile(); },
    sirala: (sutun) => {
      gorevTablosu.artan = gorevTablosu.sutun === sutun ? !gorevTablosu.artan : true;
      gorevTablosu.sutun = sutun;
      return yenile();
    },
    toplu: () => topluDegistirFormu(satirlar, uyeler, projeler),
    "secimi-birak": () => { gorevTablosu.secili.clear(); return yenile(); },
    excel: () => {
      dosyaIndir("gorevler-" + bugun() + ".csv", gorevlerCsv(satirlar, gorevTabloAdlari(uyeler, projeler), Boolean(projeler),
        (m) => (globalThis.SEYIR_DIL === "en" && typeof EN_SOZLUK !== "undefined" && EN_SOZLUK[m]) || m), "text/csv;charset=utf-8");
      bildir(satirlar.length + " görev indirildi. Dosya Excel'de açılır.");
    },
    ileri: (id) => gorevTasi(id, +1),
    geri: (id) => gorevTasi(id, -1),
    "suzgec-kaldir": () => { gorevSorumluFiltresi = ""; gorevProjeFiltresi = ""; return yenile(); },
  });
}

ekranKaydet("gorevler", {
  baslik: "Görev panosu",
  kisaAd: "Görevler",
  simge: "M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z",
  ciz: gorevlerEkraniCiz,
  sifirla: () => { Object.assign(gorevTablosu, { suzgec: "", secili: new Set() }); },
});
