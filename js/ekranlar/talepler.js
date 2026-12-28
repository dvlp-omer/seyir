/* ==========================================================================
   EKRAN: Talepler (harcama, satın alma ve izin onayı)
   "Görür" yetkisi olan talep açar ve yalnızca kendininkileri görür; "düzenler"
   yetkisi olan hepsini görür, onaylar ya da reddeder. Onaylanan talep bütçeye
   gider olarak yazılır. Mantık: js/talep.js; kurallar: schema.sql > 19. bölüm.
   ========================================================================== */

const talepEkrani = { suzgec: "bekliyor" }; // "bekliyor", "sonuc", "" (hepsi)

// Bulutta bunları veritabanı doldurur
const YEREL_YENI_TALEP = { durum: "bekliyor", talep_eden_id: "", talep_eden_ad: "", karar_veren_ad: "", karar_notu: "", karar_zamani: "", butce_kalem_id: "" };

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
        ...(talepBulutMu() ? {} : YEREL_YENI_TALEP) });
      bildir("Talep onaya gönderildi");
    },
  });
}

function izinFormu(talep) {
  formAc({
    baslik: talep ? "İzin talebini düzenle" : "İzin iste",
    kaydetYazi: talep ? "Kaydet" : "Onaya gönder",
    alanlar: [
      { ad: "izin_turu", etiket: "İzin türü", tur: "secim", secenekler: IZIN_TURLERI },
      { ad: "izin_baslangic", etiket: "İlk gün", tur: "tarih", zorunlu: true },
      { ad: "izin_bitis", etiket: "Son gün", tur: "tarih", zorunlu: true, ipucu: "Tek günse ilk günün aynısını seç." },
      { ad: "aciklama", etiket: "Not (isteğe bağlı)", tur: "uzun", ipucu: "Yalnızca karar verecek kişiler görür. Sağlık ayrıntısı yazma." },
    ],
    degerler: talep || { izin_turu: "yillik" },
    kaydet: async (degerler) => {
      const hata = izinHatasi(degerler.izin_baslangic, degerler.izin_bitis);
      if (hata) throw new Error(hata);
      const alanlar = { ...degerler, baslik: talepAdi({ tur: "izin", ...degerler }) };
      if (talep) return durum.depo.guncelle("talepler", talep.id, alanlar);
      await durum.depo.ekle("talepler", { ...alanlar, tur: "izin", tutar: 0, kategori: "Diğer", proje_id: "", gerekli_tarih: "", takim_id: durum.takim.id,
        ...(talepBulutMu() ? {} : YEREL_YENI_TALEP) });
      bildir("İzin talebi onaya gönderildi");
    },
  });
}

async function talebeKararVer(talep, karar, not) {
  if (talepBulutMu()) return durum.oturum.talepKarari(talep.id, karar, not, talep.surum);
  // Yerel: önce karar (arada değiştiyse burada durur), sonra gider
  await durum.depo.guncelle("talepler", talep.id, { durum: karar, karar_notu: not, karar_zamani: new Date().toISOString() });
  if (karar === "onaylandi" && izinMi(talep)) {
    await durum.depo.ekle("izin_gunleri", { ...taleptenIzinGunleri(talep), takim_id: durum.takim.id });
  } else if (karar === "onaylandi") {
    const gider = await durum.depo.ekle("butce_kalemleri", { ...taleptenGider(talep, bugun()), takim_id: durum.takim.id });
    await durum.depo.guncelle("talepler", talep.id, { butce_kalem_id: gider.id });
  }
}

function talepKararPenceresi(talep, karar) {
  const onay = karar === "onaylandi";
  const izin = izinMi(talep);
  formAc({
    baslik: (onay ? "Onayla: " : "Reddet: ") + (izin ? [talep.talep_eden_ad, talepAdi(talep)].filter(Boolean).join(" · ") : talep.baslik + " · " + tutarYaz(talep.tutar)),
    kaydetYazi: onay ? "Onayla" : "Reddet",
    alanlar: [{ ad: "not", etiket: onay ? "Not (isteğe bağlı)" : "Neden?", tur: "uzun", zorunlu: !onay,
      ipucu: onay ? (izin ? "Onaylanınca takvimde yalnızca kişinin adı ve günleri görünür; izin türü ve notlar görünmez." : "Onaylanınca bu tutar bütçeye gider olarak yazılır.") : "Talebi açan kişi bunu görür." }],
    degerler: { not: "" },
    kaydet: async ({ not }) => {
      await talebeKararVer(talep, karar, not);
      bildir(onay ? (izin ? "İzin onaylandı, takvime eklendi" : "Talep onaylandı, gider bütçeye yazıldı") : "Talep reddedildi");
    },
  });
}

// "5 Ocak 2027 – 9 Ocak 2027"
const izinAraligi = (t) => tarihYaz(t.izin_baslangic, false) + (t.izin_bitis === t.izin_baslangic ? "" : " – " + tarihYaz(t.izin_bitis, false));

function talepSatiriHtml(t, projeler, izin, izinGunleri) {
  const bilgi = talepDurumu(t);
  const izinTalebi = izinMi(t);
  const ad = talepAdi(t);
  const dugmeAdi = izinTalebi && t.talep_eden_ad ? t.talep_eden_ad + " · " + ad : ad; // aynı türden izinler ayırt edilsin
  const sure = izinTalebi ? izinSuresi(t.izin_baslangic, t.izin_bitis) : null;
  const cakisan = izinTalebi && izin.karar ? izinCakisanlar(izinGunleri, t) : [];
  const proje = (projeler.find((p) => p.id === t.proje_id) || {}).ad;
  const kimden = t.talep_eden_ad || (izin.benim ? "Sen" : "");
  const parcalar = izinTalebi ? [kimden, "İzin", izinAraligi(t)].filter(Boolean) : [kimden, (TALEP_TURLERI.find((x) => x.deger === t.tur) || {}).etiket, t.kategori, proje].filter(Boolean);
  const kararGunu = t.karar_zamani ? tarihYaz(yerelGun(t.karar_zamani), false) : "";
  return '<li class="talep-satir" data-talep="' + htmlKacis(t.id) + '">' +
    '<div class="paydas-bilgi"><h4>' + htmlKacis(ad) + "</h4>" +
    '<p class="soluk kucuk-yazi">' + parcalar.map((p) => "<span>" + htmlKacis(p) + "</span>").join(" · ") + "</p>" +
    (t.aciklama ? '<p class="talep-aciklama">' + htmlKacis(t.aciklama) + "</p>" : "") +
    (cakisan.length ? '<p class="kucuk-yazi"><b>Aynı günlerde izinli:</b> <span>' + cakisan.map(htmlKacis).join(", ") + "</span></p>" : "") +
    (t.karar_notu ? '<p class="talep-karar"><b>Karar notu:</b> <span>' + htmlKacis(t.karar_notu) + "</span></p>" : "") + "</div>" +
    '<div class="talep-yan"><b class="paydas-tutar"' + (sure ? ' title="Hafta sonu hariç ' + sure.haftaIci + ' gün">' + sure.gun + " gün" : ">" + tutarYaz(t.tutar)) + "</b>" +
    (sure && sure.haftaIci !== sure.gun ? '<small class="soluk">' + sure.haftaIci + " hafta içi</small>" : "") +
    '<span class="rozet ' + bilgi.rozet + '">' + bilgi.etiket + "</span>" +
    (t.durum === "bekliyor" ? (t.gerekli_tarih ? kalanRozet(t.gerekli_tarih) : "")
      : '<small class="soluk">' + [t.karar_veren_ad, kararGunu].filter(Boolean).map((p) => "<span>" + htmlKacis(p) + "</span>").join(" · ") + "</small>") + "</div>" +
    (izin.karar || izin.duzenle || izin.iptal
      ? '<div class="satir-dugmeler">' +
        (izin.karar ? kayitDugmesi("onayla", t.id, "Onayla", dugmeAdi, "ana") + kayitDugmesi("reddet", t.id, "Reddet", dugmeAdi) : "") +
        (izin.duzenle ? kayitDugmesi("duzenle", t.id, "Düzenle", dugmeAdi) + kayitDugmesi("geri-cek", t.id, "Geri çek", dugmeAdi, "tehlike") : "") +
        (izin.iptal ? kayitDugmesi("izin-iptal", t.id, "İzni iptal et", dugmeAdi, "tehlike") : "") + "</div>"
      : "") + "</li>";
}

async function taleplerEkraniCiz(kok) {
  const projeVar = rapordaMi("projeler");
  const [talepler, projeler, izinGunleri] = await Promise.all([takimKayitlari("talepler"), projeVar ? takimKayitlari("projeler") : [],
    rapordaMi("takvim") ? takimKayitlari("izin_gunleri") : []]);
  const onaylayabilir = talepOnaylayabilirMi();
  const benimId = await talepBenimId();
  const izinler = (t) => talepIzinleri(t, benimId, onaylayabilir, bugun());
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
    '</div><span class="bosluk"></span><button class="dugme" data-eylem="izin">İzin iste</button><button class="dugme ana" data-eylem="ekle">+ Yeni talep</button></div>' +
    (talepler.length
      ? '<div class="paydas-ozet talep-ozet">' + kutu(ozet.bekleyen.sayi, "onay bekleyen", ozet.bekleyen.sayi && onaylayabilir ? "uyari" : "") +
        kutu(lira(ozet.bekleyen.tutar), "bekleyen tutar") + kutu(lira(ozet.onaylanan.tutar), "onaylanan tutar") + "</div>" +
        (kendiBekleyen ? '<p class="soluk kucuk-yazi">Kendi talebine karar veremezsin; onay yetkisi olan başka biri bakmalı.</p>' : "") +
        (gorunen.length ? '<ul class="paydas-liste">' + gorunen.map((t) => talepSatiriHtml(t, projeler, izinler(t), izinGunleri)).join("") + "</ul>"
          : '<div class="bos"><h3>Burada talep yok</h3>Yukarıdan başka bir liste seç.</div>')
      : '<div class="bos"><h3>Henüz talep yok</h3>Harcama yapmadan ya da bir şey satın almadan önce buradan onay iste. Onaylanan talep bütçeye, onaylanan izin takvime kendiliğinden yazılır.</div>');

  // Kararı ekranda GÖRÜLEN hâl üzerinden ver: talep o arada değiştiyse veritabanı reddeder
  const bul = (id) => talepler.find((t) => t.id === id);
  eylemleriBagla(kok, {
    suz: (deger) => { talepEkrani.suzgec = deger || ""; return yenile(); },
    ekle: () => talepFormu(null, projeler),
    izin: () => izinFormu(null),
    duzenle: (id) => (izinMi(bul(id)) ? izinFormu(bul(id)) : talepFormu(bul(id), projeler)),
    "izin-iptal": async (id) => {
      if (!confirm("Onaylanmış izin iptal edilsin mi? Günler takvimden kalkar.")) return;
      if (talepBulutMu()) await durum.oturum.izinIptal(id);
      else {
        await durum.depo.guncelle("talepler", id, { durum: "geri_cekildi", karar_veren_ad: "Sen", karar_zamani: new Date().toISOString() });
        await durum.depo.sil("izin_gunleri", id);
      }
      bildir("İzin iptal edildi");
      await yenile();
    },
    onayla: (id) => talepKararPenceresi(bul(id), "onaylandi"),
    reddet: (id) => talepKararPenceresi(bul(id), "reddedildi"),
    "geri-cek": async (id) => {
      if (!confirm('"' + talepAdi(bul(id)) + '" talebi geri çekilsin mi?')) return;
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
