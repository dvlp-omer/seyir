/* ==========================================================================
   GÖREV — öncelik, kontrol listesi, tekrar (saf mantık, testli: testler/gorev.test.js)
   --------------------------------------------------------------------------
   Tekrar eden görev bitince sıradaki açılır. Bunun TEK yolu gorevGuncelle'dir: bir görevin
   durumunu değiştiren her yer (form, pano, toplu değiştirme) onu çağırmalı.
   ========================================================================== */

const GOREV_ONCELIKLERI = [
  { deger: "yuksek", etiket: "Yüksek" },
  { deger: "normal", etiket: "Normal" },
  { deger: "dusuk", etiket: "Düşük" },
];
const GOREV_TEKRARLARI = [
  { deger: "", etiket: "Tekrarlanmaz" },
  { deger: "haftalik", etiket: "Her hafta" },
  { deger: "iki_haftalik", etiket: "İki haftada bir" },
  { deger: "aylik", etiket: "Her ay" },
];
const KONTROL_EN_COK = 50;

// 0 = yüksek, 1 = normal, 2 = düşük. Öncelik alanı olmayan eski kayıt "normal"dir.
function oncelikSirasi(gorev) {
  const sira = GOREV_ONCELIKLERI.findIndex((o) => o.deger === gorev.oncelik);
  return sira === -1 ? 1 : sira;
}

// "Yüksek", "Normal", "Düşük"
const oncelikEtiketi = (gorev) => GOREV_ONCELIKLERI[oncelikSirasi(gorev)].etiket;
const tekrarEtiketi = (gorev) => (GOREV_TEKRARLARI.find((t) => t.deger && t.deger === gorev.tekrar) || { etiket: "" }).etiket;

// { biten: 2, toplam: 5 }; liste yoksa null
function kontrolSayisi(gorev) {
  const liste = gorev.kontrol_listesi || [];
  return liste.length ? { biten: liste.filter((m) => m.bitti).length, toplam: liste.length } : null;
}

/* Tarihe ay ekler. 31 Ocak + 1 = 28 Şubat. Tarih ayın SON günüyse sonuç da ayın son günüdür;
   yoksa 31 Ocak bir kez Şubat'tan geçince hep 28'inde kalırdı. */
function tariheAyEkle(tarih, ay) {
  const [yil, ayi, gun] = tarih.split("-").map(Number);
  const sonGun = (y, a) => new Date(Date.UTC(y, a + 1, 0)).getUTCDate();
  const hedef = new Date(Date.UTC(yil, ayi - 1 + ay, 1));
  const hedefSon = sonGun(hedef.getUTCFullYear(), hedef.getUTCMonth());
  hedef.setUTCDate(gun === sonGun(yil, ayi - 1) ? hedefSon : Math.min(gun, hedefSon));
  return hedef.toISOString().slice(0, 10);
}

// Bir sonraki tarih. Geç bitirilmişse geçmişte kalan tekrarlar atlanır (biten iş gecikmiş açılmasın).
function sonrakiTekrar(bitis, tekrar, bugunTarihi) {
  const ekle = (kez) => (tekrar === "aylik" ? tariheAyEkle(bitis, kez) : gunEkle(bitis, kez * (tekrar === "iki_haftalik" ? 14 : 7)));
  let kez = 1;
  while (ekle(kez) < bugunTarihi) kez += 1;
  return ekle(kez);
}

/* Bitirilen görevin sıradaki tekrarı. Kimlik, görevden ve tarihten türer: iki kişi aynı anda bitirse
   ya da istek yeniden denense de aynı kimlik çıkar, ikinci kayıt açılmaz. */
function siradakiGorev(gorev, bugunTarihi) {
  const tarih = sonrakiTekrar(gorev.bitis_tarihi || bugunTarihi, gorev.tekrar, bugunTarihi);
  return {
    id: gorev.id.replace(/-t\d{8}$/, "") + "-t" + tarih.replace(/-/g, ""),
    takim_id: gorev.takim_id, baslik: gorev.baslik, aciklama: gorev.aciklama || "", durum: "yapilacak",
    sorumlu_id: gorev.sorumlu_id || "", bitis_tarihi: tarih, toplanti_id: "", oncelik: gorev.oncelik || "normal", tekrar: gorev.tekrar,
    kontrol_listesi: (gorev.kontrol_listesi || []).map((m) => ({ metin: m.metin, bitti: false })),
    ...(gorev.proje_id ? { proje_id: gorev.proje_id } : {}),
  };
}

/* Görevi günceller; tekrar eden görev bu değişiklikle bitiyorsa sıradakini de açar.
   Önce sıradaki açılır, sonra görev biter: bağlantı arada koparsa yeniden denemek yeter (tersi olsaydı
   sıradaki hiç açılmazdı). Görev başkasınca değiştirilmiş ya da silinmişse açılan geri alınır.
   gorev: ekrandaki hâli. Dönüş: { kayit, siradaki } (sıradaki açılmadıysa null) */
async function gorevGuncelle(depo, gorev, degisiklik, bugunTarihi) {
  const yeni = { ...gorev, ...degisiklik };
  let siradaki = null;
  if (gorev.durum !== "bitti" && yeni.durum === "bitti" && yeni.tekrar) {
    try {
      siradaki = await depo.ekle("gorevler", siradakiGorev(yeni, bugunTarihi));
    } catch (hata) {
      if (!/zaten var|23505|duplicate key/.test(hata.message)) throw hata; // zaten açılmış
    }
  }
  try {
    return { kayit: await depo.guncelle("gorevler", gorev.id, degisiklik), siradaki };
  } catch (hata) {
    if (siradaki && (hata.name === "CakismaHatasi" || /^Kayıt bulunamadı/.test(hata.message))) {
      await depo.sil("gorevler", siradaki.id).catch(() => {});
    }
    throw hata;
  }
}

if (typeof module !== "undefined") {
  module.exports = { GOREV_ONCELIKLERI, GOREV_TEKRARLARI, KONTROL_EN_COK, oncelikSirasi, oncelikEtiketi, tekrarEtiketi, kontrolSayisi, tariheAyEkle, sonrakiTekrar, siradakiGorev, gorevGuncelle };
}
