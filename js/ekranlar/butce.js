/* ==========================================================================
   EKRAN: Bütçe
   Üstte gelir / gider / kalan; giderlerin kategoriye göre dağılımı; sonra
   kalemler (yeniden eskiye, türe göre süzülebilir). Sponsorlarda "Anlaşıldı"
   olan tutarı bütçeye eklemek için Sponsorlar ekranındaki "Bütçeye ekle" düğmesi.
   Mantık: js/butce.js (testli).
   ========================================================================== */

const butceEkrani = { suzgec: "" }; // "" hepsi, "gelir", "gider"

// Bir kaydı projeye bağlayan form alanı (bütçe kalemi ve talep formunda)
function projeAlani(projeler) {
  return { ad: "proje_id", etiket: "Proje", tur: "secim", secenekler: [{ deger: "", etiket: "—" }, ...projeler.map((p) => ({ deger: p.id, etiket: p.ad }))] };
}

// Projelerin planlanan bütçesi: tek pencerede hepsi (açık projeler ve planı olanlar)
function projeButcesiFormu(projeler, planlar) {
  const plan = (p) => planlar.find((b) => b.proje_id === p.id);
  const liste = projeler.filter((p) => ACIK_PROJE.includes(p.durum) || plan(p));
  formAc({
    baslik: "Planlanan proje bütçeleri",
    alanlar: liste.map((p, sira) => ({ ad: "p" + sira, etiket: p.ad + " (₺)", tur: "sayi", en: 1000000000 })),
    degerler: Object.fromEntries(liste.map((p, sira) => ["p" + sira, (plan(p) || {}).tutar || 0])),
    kaydet: async (degerler) => {
      for (const [sira, p] of liste.entries()) {
        const eski = plan(p);
        const tutar = Number(degerler["p" + sira]) || 0;
        if (eski ? Number(eski.tutar) === tutar : !tutar) continue;
        if (eski) await durum.depo.guncelle("proje_butceleri", eski.id, { tutar });
        else await durum.depo.ekle("proje_butceleri", { takim_id: durum.takim.id, proje_id: p.id, tutar });
      }
    },
  });
}

function projeButceleriHtml(satirlar, para, eklenebilir) {
  if (!satirlar.length && !eklenebilir) return "";
  return '<section class="kart proje-butce"><div class="basvuru-form-bas"><h3>Projelere göre: plan ve harcanan</h3>' +
    '<button type="button" class="dugme kucuk" data-eylem="planla">Planı düzenle</button></div>' +
    (satirlar.length
      ? '<ul class="dagilim-liste">' + satirlar.map((b) =>
          "<li><span>" + htmlKacis(b.proje.ad) + '</span><span class="oran' + (b.asildi ? " asildi" : "") + '"><span class="oran-cubuk" aria-hidden="true"><span style="width:' + Math.min(100, b.yuzde || 0) + '%"></span></span>' +
          "<b>" + para(b.harcanan) + '</b> <span class="kucuk-yazi ' + (b.asildi ? "gecikti-yazi" : "soluk") + '">' +
          (b.plan ? (b.asildi ? "Plan " + para(b.plan) + ", " + para(-b.fark) + " aşıldı" : "Plan " + para(b.plan) + ", " + para(b.fark) + " kaldı") : "Plan yok") + "</span></span></li>").join("") + "</ul>"
      : '<p class="soluk">Projelere bütçe planı ekle; giderleri projeye bağladıkça ne kadarının harcandığını burada gör.</p>') + "</section>";
}

function butceFormu(kalem, varsayilan, projeler = []) {
  const tur = (kalem || varsayilan || {}).tur || "gider";
  const kategoriListesi = kategoriler(kurumAyarlari(durum.takim).tur);
  formAc({
    baslik: kalem ? "Kalemi düzenle" : tur === "gelir" ? "Yeni gelir" : "Yeni gider",
    alanlar: [
      { ad: "tur", etiket: "Tür", tur: "secim", secenekler: BUTCE_TURLERI },
      { ad: "baslik", etiket: "Ne için?", tur: "metin", zorunlu: true, ipucu: "Ör. “İtici motor (2 adet)”, “Kargo — sensör”" },
      { ad: "tutar", etiket: "Tutar (₺)", tur: "sayi", en: 1000000000, zorunlu: true },
      { ad: "kategori", etiket: "Kategori", tur: "secim", secenekler: kategoriListesi.map((k) => ({ deger: k, etiket: k })) },
      ...(projeler.length ? [projeAlani(projeler)] : []),
      { ad: "tarih", etiket: "Tarih", tur: "tarih", zorunlu: true },
      { ad: "odeyen", etiket: "Ödeyen / fiş kimde", tur: "metin", ipucu: "İsteğe bağlı. Masraf iadesi takibi için." },
      { ad: "aciklama", etiket: "Not", tur: "uzun" },
    ],
    degerler: kalem || { tur, kategori: tur === "gelir" ? kategoriListesi[0] : "Diğer", tarih: bugun(), ...(varsayilan || {}) },
    kaydet: async (degerler) => {
      if (kalem) await durum.depo.guncelle("butce_kalemleri", kalem.id, degerler);
      else await durum.depo.ekle("butce_kalemleri", { paydas_id: "", malzeme_id: "", ...(varsayilan || {}), ...degerler, takim_id: durum.takim.id });
    },
  });
}

function butceSatiriHtml(k, ekSayisi) {
  const gelir = k.tur === "gelir";
  return '<li class="butce-satir">' +
    '<span class="rozet ' + (gelir ? "asama-anlasildi" : "") + '">' + (gelir ? "Gelir" : "Gider") + "</span>" +
    '<div class="paydas-bilgi"><h4>' + htmlKacis(k.baslik) + "</h4>" +
    '<p class="soluk kucuk-yazi">' + [k.tarih ? tarihYaz(k.tarih, false) : "", k.kategori, k.odeyen ? "Ödeyen: " + k.odeyen : ""]
      .filter(Boolean).map(htmlKacis).join(" · ") + "</p></div>" +
    '<b class="paydas-tutar ' + (gelir ? "gelir" : "gider") + '">' + (gelir ? "+" : "−") + tutarYaz(k.tutar).replace("—", "₺0") + "</b>" +
    '<div class="satir-dugmeler">' +
    ekDugmesiHtml(ekSayisi, k.id, k.baslik, "Fiş") + // js/ekranlar/ekler.js
    kayitDugmesi("duzenle", k.id, "Düzenle", k.baslik) +
    kayitDugmesi("sil", k.id, "Sil", k.baslik, "tehlike") +
    "</div></li>";
}

async function butceEkraniCiz(kok) {
  const [kalemler, ekSayisi, projeler, planlar] = await Promise.all([takimKayitlari("butce_kalemleri"), ekSayilariniOku("butce_kalemleri"),
    rapordaMi("projeler") ? takimKayitlari("projeler") : [], takimKayitlari("proje_butceleri")]);
  const hepsi = kalemleriSirala(kalemler);
  const ozet = butceOzeti(hepsi);
  const dagilim = kategoriDagilimi(hepsi);
  const gorunen = butceEkrani.suzgec ? hepsi.filter((k) => k.tur === butceEkrani.suzgec) : hepsi;
  const kutu = (deger, etiket, sinif = "") => '<div class="sayi-kutu ' + sinif + '"><b>' + deger + "</b><span>" + etiket + "</span></div>";
  const para = (n) => (n < 0 ? "−" : "") + "₺" + Math.abs(n).toLocaleString((globalThis.SEYIR_YEREL || "tr-TR"));

  const projeKarti = projeButceleriHtml(projeButceleri(projeler, planlar, hepsi), para, projeler.some((p) => ACIK_PROJE.includes(p.durum)));

  kok.innerHTML =
    '<div class="arac-cubugu">' +
    '<label>Göster <select id="butce-suzgec">' +
    [["", "Hepsi"], ["gider", "Giderler"], ["gelir", "Gelirler"]].map(([d, e]) => '<option value="' + d + '"' + (d === butceEkrani.suzgec ? " selected" : "") + ">" + e + "</option>").join("") +
    "</select></label><span class=\"bosluk\"></span>" +
    '<button class="dugme" data-eylem="gelir">+ Gelir</button>' +
    '<button class="dugme ana" data-eylem="gider">+ Gider</button></div>' +
    (hepsi.length
      ? '<div class="paydas-ozet">' + kutu(para(ozet.gelir), "toplam gelir") + kutu(para(ozet.gider), "toplam gider") +
        kutu(para(ozet.kalan), "kalan", ozet.kalan < 0 ? "uyari" : "") + "</div>" +
        (dagilim.length
          ? '<section class="kart"><h3>Giderler kategoriye göre</h3><ul class="dagilim-liste">' + dagilim.map((d) =>
              "<li><span>" + htmlKacis(d.kategori) + '</span><span class="oran"><span class="oran-cubuk" aria-hidden="true"><span style="width:' + d.yuzde + '%"></span></span>' +
              "<b>" + para(d.tutar) + "</b> <span class=\"soluk kucuk-yazi\">%" + d.yuzde + "</span></span></li>").join("") + "</ul></section>"
          : "") + projeKarti +
        '<ul class="paydas-liste">' + gorunen.map((k) => butceSatiriHtml(k, ekSayisi)).join("") + "</ul>"
      : '<div class="bos"><h3>Henüz bütçe kalemi yok</h3>Gelen desteği ve yapılan harcamaları ekle; kalan bütçeyi ve paranın nereye gittiğini burada gör. ' +
        "Sponsorlarda “Anlaşıldı” olanları oradaki “Bütçeye ekle” düğmesiyle gelir olarak ekleyebilirsin.</div>" + projeKarti);

  sec("#butce-suzgec").onchange = (olay) => { butceEkrani.suzgec = olay.target.value; yenile(); };
  eylemleriBagla(kok, {
    planla: () => projeButcesiFormu(projeler, planlar),
    gelir: () => butceFormu(null, { tur: "gelir" }, projeler),
    gider: () => butceFormu(null, { tur: "gider" }, projeler),
    ekler: (id) => {
      const k = hepsi.find((x) => x.id === id);
      return ekPenceresiAc({ tablo: "butce_kalemleri", kayitId: id, baslik: k ? k.baslik : "" });
    },
    duzenle: async (id) => {
      const kalem = await durum.depo.oku("butce_kalemleri", id);
      if (!kalem) return yenile();
      butceFormu(kalem, null, projeler);
    },
    sil: async (id) => {
      const kalem = await durum.depo.oku("butce_kalemleri", id);
      if (!kalem) return yenile();
      if (!confirm('"' + kalem.baslik + '" silinsin mi?')) return;
      await durum.depo.sil("butce_kalemleri", id);
      bildir("Kalem silindi");
      await yenile();
    },
  });
}

ekranKaydet("butce", {
  baslik: "Bütçe",
  kisaAd: "Bütçe",
  simge: "M3 7h18v12H3zM3 11h18M7 15h4",
  ciz: butceEkraniCiz,
});
