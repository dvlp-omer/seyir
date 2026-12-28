/* ==========================================================================
   EKRAN: Talepler (harcama ve satın alma onayı)
   "Görür" yetkisi olan talep açar ve yalnızca kendininkileri görür; "düzenler"
   yetkisi olan hepsini görür, onaylar ya da reddeder. Onaylanan talep bütçeye
   gider olarak yazılır. Mantık: js/talep.js; kurallar: schema.sql > 19. bölüm.
   ========================================================================== */

const talepEkrani = { suzgec: "bekliyor" }; // "bekliyor", "sonuc", "" (hepsi)

const talepBulutMu = () => durum.depo.tur === "supabase";
// Giriş yapan hesabın kimliği (yerel kullanımda null: tek kişi). Yalnızca düğmeleri belirler, yetki vermez.
const talepBenimId = async () => (talepBulutMu() && durum.oturum ? jetonKimligi(await durum.oturum.jeton()) || "" : null);
const talepOnaylayabilirMi = () => !durum.yetki || durum.yetki.sekmeler.talepler === "duzenler";

function talepFormu(talep, projeler) {
  formAc({
    baslik: talep ? "Talebi düzenle" : "Yeni talep",
    kaydetYazi: talep ? "Kaydet" : "Onaya gönder",
    alanlar: [
      { ad: "tur", etiket: "Tür", tur: "secim", secenekler: TALEP_TURLERI },
      { ad: "baslik", etiket: "Ne için?", tur: "metin", zorunlu: true, ipucu: "Ör. “Test telefonu (2 adet)”" },
      { ad: "tutar", etiket: "Tutar (₺)", tur: "sayi", en: 1000000000, zorunlu: true },
      { ad: "kategori", etiket: "Kategori", tur: "secim", secenekler: kategoriler(kurumAyarlari(durum.takim).tur).map((k) => ({ deger: k, etiket: k })) },
      ...(projeler.length ? [projeAlani(projeler)] : []),
      { ad: "gerekli_tarih", etiket: "Ne zamana gerekli?", tur: "tarih" },
      { ad: "aciklama", etiket: "Neden gerekli?", tur: "uzun", ipucu: "Karar verecek kişi bunu okur." },
    ],
    degerler: talep || { tur: "harcama", kategori: "Diğer" },
    kaydet: async (degerler) => {
      if (!(degerler.tutar > 0)) throw new Error("Tutar 0'dan büyük olmalı.");
      if (talep) return durum.depo.guncelle("talepler", talep.id, degerler);
      // Açan, durum ve karar alanlarını bulutta veritabanı doldurur
      await durum.depo.ekle("talepler", { proje_id: "", ...degerler, takim_id: durum.takim.id,
        ...(talepBulutMu() ? {} : { durum: "bekliyor", talep_eden_id: "", talep_eden_ad: "", karar_veren_ad: "", karar_notu: "", karar_zamani: "", butce_kalem_id: "" }) });
      bildir("Talep onaya gönderildi");
    },
  });
}

async function talebeKararVer(talep, karar, not) {
  if (talepBulutMu()) return durum.oturum.talepKarari(talep.id, karar, not, talep.surum);
  // Yerel: önce karar (arada değiştiyse burada durur), sonra gider
  await durum.depo.guncelle("talepler", talep.id, { durum: karar, karar_notu: not, karar_zamani: new Date().toISOString() });
  if (karar === "onaylandi") {
    const gider = await durum.depo.ekle("butce_kalemleri", { ...taleptenGider(talep, bugun()), takim_id: durum.takim.id });
    await durum.depo.guncelle("talepler", talep.id, { butce_kalem_id: gider.id });
  }
}

function talepKararPenceresi(talep, karar) {
  const onay = karar === "onaylandi";
  formAc({
    baslik: (onay ? "Onayla: " : "Reddet: ") + talep.baslik + " · " + tutarYaz(talep.tutar),
    kaydetYazi: onay ? "Onayla" : "Reddet",
    alanlar: [{ ad: "not", etiket: onay ? "Not (isteğe bağlı)" : "Neden?", tur: "uzun", zorunlu: !onay,
      ipucu: onay ? "Onaylanınca bu tutar bütçeye gider olarak yazılır." : "Talebi açan kişi bunu görür." }],
    degerler: { not: "" },
    kaydet: async ({ not }) => {
      await talebeKararVer(talep, karar, not);
      bildir(onay ? "Talep onaylandı, gider bütçeye yazıldı" : "Talep reddedildi");
    },
  });
}

function talepSatiriHtml(t, projeler, izin) {
  const bilgi = TALEP_DURUMLARI[t.durum] || { etiket: t.durum, rozet: "" };
  const proje = (projeler.find((p) => p.id === t.proje_id) || {}).ad;
  const kimden = t.talep_eden_ad || (izin.benim ? "Sen" : "");
  const parcalar = [kimden, (TALEP_TURLERI.find((x) => x.deger === t.tur) || {}).etiket, t.kategori, proje].filter(Boolean);
  const kararGunu = t.karar_zamani ? tarihYaz(yerelGun(t.karar_zamani), false) : "";
  return '<li class="talep-satir" data-talep="' + htmlKacis(t.id) + '">' +
    '<div class="paydas-bilgi"><h4>' + htmlKacis(t.baslik) + "</h4>" +
    '<p class="soluk kucuk-yazi">' + parcalar.map((p) => "<span>" + htmlKacis(p) + "</span>").join(" · ") + "</p>" +
    (t.aciklama ? '<p class="talep-aciklama">' + htmlKacis(t.aciklama) + "</p>" : "") +
    (t.karar_notu ? '<p class="talep-karar"><b>Karar notu:</b> <span>' + htmlKacis(t.karar_notu) + "</span></p>" : "") + "</div>" +
    '<div class="talep-yan"><b class="paydas-tutar">' + tutarYaz(t.tutar) + "</b>" +
    '<span class="rozet ' + bilgi.rozet + '">' + bilgi.etiket + "</span>" +
    (t.durum === "bekliyor" ? (t.gerekli_tarih ? kalanRozet(t.gerekli_tarih) : "")
      : '<small class="soluk">' + [t.karar_veren_ad, kararGunu].filter(Boolean).map((p) => "<span>" + htmlKacis(p) + "</span>").join(" · ") + "</small>") + "</div>" +
    (izin.karar || izin.duzenle
      ? '<div class="satir-dugmeler">' +
        (izin.karar ? kayitDugmesi("onayla", t.id, "Onayla", t.baslik, "ana") + kayitDugmesi("reddet", t.id, "Reddet", t.baslik) : "") +
        (izin.duzenle ? kayitDugmesi("duzenle", t.id, "Düzenle", t.baslik) + kayitDugmesi("geri-cek", t.id, "Geri çek", t.baslik, "tehlike") : "") + "</div>"
      : "") + "</li>";
}

async function taleplerEkraniCiz(kok) {
  const projeVar = rapordaMi("projeler");
  const [talepler, projeler] = await Promise.all([takimKayitlari("talepler"), projeVar ? takimKayitlari("projeler") : []]);
  const onaylayabilir = talepOnaylayabilirMi();
  const benimId = await talepBenimId();
  const izinler = (t) => talepIzinleri(t, benimId, onaylayabilir);
  const ozet = talepOzeti(talepler);
  const s = talepEkrani.suzgec;
  const gorunen = talepleriSirala(talepler).filter((t) => !s || (s === "bekliyor") === (t.durum === "bekliyor"));
  const kendiBekleyen = benimId !== null && onaylayabilir && gorunen.some((t) => t.durum === "bekliyor" && izinler(t).benim);
  const kutu = (deger, etiket, sinif = "") => '<div class="sayi-kutu ' + sinif + '"><b>' + deger + "</b><span>" + etiket + "</span></div>";
  const lira = (n) => (n ? tutarYaz(n) : "₺0");

  kok.innerHTML =
    (onaylayabilir ? "" : '<p class="bilgi-kutusu">Burada yalnızca kendi taleplerini görürsün. Onaylanınca ya da reddedilince bildirim gelir.</p>') +
    '<div class="arac-cubugu"><div class="gorunum-secimi" role="group" aria-label="Talepleri süz">' +
    [["bekliyor", "Bekleyen"], ["sonuc", "Sonuçlanan"], ["", "Hepsi"]].map(([d, e]) =>
      '<button type="button" class="dugme' + (d === s ? " secili" : "") + '" data-eylem="suz" data-id="' + d + '" aria-pressed="' + (d === s) + '">' + e + "</button>").join("") +
    '</div><span class="bosluk"></span><button class="dugme ana" data-eylem="ekle">+ Yeni talep</button></div>' +
    (talepler.length
      ? '<div class="paydas-ozet talep-ozet">' + kutu(ozet.bekleyen.sayi, "onay bekleyen", ozet.bekleyen.sayi && onaylayabilir ? "uyari" : "") +
        kutu(lira(ozet.bekleyen.tutar), "bekleyen tutar") + kutu(lira(ozet.onaylanan.tutar), "onaylanan tutar") + "</div>" +
        (kendiBekleyen ? '<p class="soluk kucuk-yazi">Kendi talebine karar veremezsin; onay yetkisi olan başka biri bakmalı.</p>' : "") +
        (gorunen.length ? '<ul class="paydas-liste">' + gorunen.map((t) => talepSatiriHtml(t, projeler, izinler(t))).join("") + "</ul>"
          : '<div class="bos"><h3>Burada talep yok</h3>Yukarıdan başka bir liste seç.</div>')
      : '<div class="bos"><h3>Henüz talep yok</h3>Harcama yapmadan ya da bir şey satın almadan önce buradan onay iste. Onaylanan talep bütçeye kendiliğinden yazılır.</div>');

  // Kararı ekranda GÖRÜLEN hâl üzerinden ver: talep o arada değiştiyse veritabanı reddeder
  const bul = (id) => talepler.find((t) => t.id === id);
  eylemleriBagla(kok, {
    suz: (deger) => { talepEkrani.suzgec = deger || ""; return yenile(); },
    ekle: () => talepFormu(null, projeler),
    duzenle: (id) => talepFormu(bul(id), projeler),
    onayla: (id) => talepKararPenceresi(bul(id), "onaylandi"),
    reddet: (id) => talepKararPenceresi(bul(id), "reddedildi"),
    "geri-cek": async (id) => {
      if (!confirm('"' + bul(id).baslik + '" talebi geri çekilsin mi?')) return;
      if (talepBulutMu()) await durum.oturum.talepGeriCek(id);
      else await durum.depo.guncelle("talepler", id, { durum: "geri_cekildi", karar_zamani: new Date().toISOString() });
      bildir("Talep geri çekildi");
      await yenile();
    },
  });
}

ekranKaydet("talepler", {
  baslik: "Talepler",
  kisaAd: "Talepler",
  simge: "M9 4h6v3H9zM15 5h3v15H6V5h3M9 14l2 2 4-4",
  ciz: taleplerEkraniCiz,
});
