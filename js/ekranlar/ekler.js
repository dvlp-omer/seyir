/* ==========================================================================
   DOSYA EKLERİ PENCERESİ (yalnızca Supabase, giriş yapılmışken)
   Görev, proje, bütçe kalemi (fiş) ve malzeme (fatura) satırlarındaki 📎 düğmesi açar.
   - Görmek / açmak / indirmek: o sekmede en az "görür"; eklemek ve silmek: "düzenler".
     Asıl denetim Storage ve veritabanında (supabase/schema.sql > 17. bölüm).
   - Telefonda "Fotoğraf çek" kamerayı açar; büyük fotoğraf yüklenmeden önce küçültülür.
   - Dosyalar gizli alandadır: giriş jetonuyla indirilip tarayıcıda (blob:) açılır.
   - Kayıt silinince ekleri de silinir (ekSilmeyiBagla).
   Mantık: js/ek.js
   ========================================================================== */

let acikEk = null; // { tablo, yenile, degisti }

function eklerKullanilirMi() {
  return Boolean(durum.depo && durum.depo.tur === "supabase" && durum.oturum && durum.oturum.kullanici() && durum.takim);
}

function ekDuzenleyebilirMi(tablo) {
  const ekran = EK_TABLOLARI[tablo];
  return !durum.yetki || !durum.yetki.sekmeler || durum.yetki.sekmeler[ekran] === "duzenler";
}

// Kart / satır sayıları: { kayit_id: sayı } ya da null (kullanılamıyorsa düğme çıkmaz)
async function ekSayilariniOku(tablo) {
  if (!eklerKullanilirMi()) return null;
  try {
    return ekSayilari(await durum.oturum.ekKayitlari(durum.takim.id, tablo));
  } catch (hata) {
    return null; // supabase/guncelleme-ekler.sql çalıştırılmamış
  }
}

function ekDugmesiHtml(sayilar, id, ad, yazi = "") {
  if (!sayilar) return "";
  const sayi = sayilar[id] || 0;
  return '<button type="button" class="dugme kucuk ek-dugme" data-eylem="ekler" data-id="' + htmlKacis(id) +
    '" aria-label="' + htmlKacis("Ekler (" + sayi + "): " + ad) + '" title="Ekler">📎' + (yazi ? " " + yazi : "") + (sayi ? " " + sayi : "") + "</button>";
}

function ekSinyaliGeldi(tablo) {
  if (acikEk && acikEk.tablo === tablo) {
    acikEk.degisti = true;
    acikEk.yenile();
    return true;
  }
  return false;
}

// Büyük fotoğrafı küçültür (uzun kenar 2000 px, JPEG). Olmazsa dosyanın kendisi döner.
async function fotografiKucult(dosya) {
  if (!kucultulsunMu(dosya) || typeof createImageBitmap !== "function") return dosya;
  try {
    const resim = await createImageBitmap(dosya, { imageOrientation: "from-image" });
    const { en, boy } = kucukOlcu(resim.width, resim.height);
    const tuval = document.createElement("canvas");
    tuval.width = en;
    tuval.height = boy;
    tuval.getContext("2d").drawImage(resim, 0, 0, en, boy);
    resim.close();
    const blob = await new Promise((bitti) => tuval.toBlob(bitti, "image/jpeg", 0.85));
    if (!blob || blob.size >= dosya.size) return dosya;
    return new File([blob], dosya.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" });
  } catch (hata) {
    return dosya;
  }
}

async function ekPenceresiAc({ tablo, kayitId, baslik }) {
  const pencere = sec("#pencere");
  if (pencere.open || !eklerKullanilirMi()) return;
  const takimId = durum.takim.id;
  const ayar = kurumAyarlari(durum.takim);
  const uyeler = await takimKayitlari("uyeler").catch(() => []);
  const duzenler = ekDuzenleyebilirMi(tablo);
  const adresler = []; // açılan blob adresleri; pencere kapanınca bırakılır
  let liste = [];

  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML =
    '<div class="form ek-paneli"><h2 id="pencere-baslik">' + (tablo === "butce_kalemleri" ? "Fiş ve belgeler" : "Ekler") + "</h2>" +
    '<p class="soluk yorum-konu">' + htmlKacis(baslik || "") + "</p>" +
    '<ul class="ek-liste" aria-live="polite"><li class="soluk">Yükleniyor…</li></ul>' +
    (duzenler
      ? '<div class="ek-yukle">' +
        '<input type="file" id="ek-dosya" multiple accept="' + EK_KABUL + '" hidden>' +
        '<input type="file" id="ek-kamera" accept="image/*" capture="environment" hidden>' +
        '<button type="button" class="dugme ana" data-ek="sec">+ Dosya ekle</button>' +
        '<button type="button" class="dugme ek-kamera-dugme" data-ek="kamera">📷 Fotoğraf çek</button>' +
        '<small class="soluk">Fotoğraf, PDF, Word, Excel, PowerPoint ya da metin; en çok 10 MB. Büyük fotoğraflar küçültülür.</small></div>'
      : '<p class="soluk kucuk-yazi">Bu sekmede yalnızca görme yetkin var: ekleri açabilirsin, ekleyemezsin.</p>') +
    '<p class="form-hata" role="alert" hidden></p>' +
    '<div class="form-dugmeler"><button type="button" class="dugme" data-kapat>Kapat</button></div></div>';
  pencere.showModal();

  const panel = pencere.querySelector(".ek-paneli");
  const listeKutusu = panel.querySelector(".ek-liste");
  const hataKutusu = panel.querySelector(".form-hata");
  const hataYaz = (m) => { hataKutusu.textContent = m || ""; hataKutusu.hidden = !m; };

  const satirHtml = (e) => {
    const yukleyen = uyeler.find((u) => u.id === e.yukleyen_uye_id);
    return '<li class="ek" data-ek-id="' + e.id + '">' +
      (resimMi(e.tur) ? '<span class="ek-onizleme" data-onizleme="' + e.id + '" aria-hidden="true"></span>' : '<span class="ek-simge" aria-hidden="true">' + ekSimgesi(e.tur) + "</span>") +
      '<span class="ek-bilgi"><button type="button" class="baglanti-dugme" data-ek="ac">' + htmlKacis(e.ad) + "</button>" +
      '<small class="soluk">' + htmlKacis(boyutYaz(e.boyut) + " · " + (yukleyen ? yukleyen.ad : "Bir " + soz(ayar, "uye_kucuk")) + " · " + gecenSure(e.olusturma)) + "</small></span>" +
      '<span class="ek-dugmeler"><button type="button" class="dugme kucuk" data-ek="indir" aria-label="İndir: ' + htmlKacis(e.ad) + '">İndir</button>' +
      (duzenler ? '<button type="button" class="dugme kucuk tehlike" data-ek="sil" aria-label="Sil: ' + htmlKacis(e.ad) + '">Sil</button>' : "") +
      "</span></li>";
  };
  // Resimlerin küçük önizlemesi (gizli dosya: jetonla indirilip blob adresiyle gösterilir)
  const onizlemeleriYukle = () => {
    for (const kutu of listeKutusu.querySelectorAll("[data-onizleme]")) {
      const e = liste.find((x) => String(x.id) === kutu.dataset.onizleme);
      if (!e) continue;
      durum.oturum.dosyaIndir(e.yol).then((blob) => {
        const adres = URL.createObjectURL(blob);
        adresler.push(adres);
        kutu.innerHTML = '<img src="' + adres + '" alt="">';
      }).catch(() => { kutu.textContent = "🖼️"; });
    }
  };
  const yukle = async () => {
    try {
      liste = await durum.oturum.ekler(takimId, tablo, kayitId);
      if (globalThis.seyirKayitlariGordu) globalThis.seyirKayitlariGordu(liste, "ekler"); // dosya adları çevrilmesin
      listeKutusu.innerHTML = liste.length ? liste.map(satirHtml).join("") : '<li class="soluk">Henüz ek yok.</li>';
      onizlemeleriYukle();
    } catch (hata) {
      listeKutusu.innerHTML = '<li class="form-hata">Ekler okunamadı: ' + htmlKacis(hata.message) + "</li>";
    }
  };
  acikEk = { tablo, yenile: yukle, degisti: false };
  pencere.addEventListener("close", () => {
    adresler.forEach((a) => URL.revokeObjectURL(a));
    const degisti = acikEk && acikEk.degisti;
    acikEk = null;
    if (degisti) yenile(); // satırdaki sayı güncellensin
  }, { once: true });
  await yukle();

  // Yükleme: denetle -> (fotoğrafsa küçült) -> Storage -> ekler tablosu. Kayıt olmazsa dosya geri silinir.
  const dosyalariYukle = async (dosyalar) => {
    hataYaz("");
    const hatalar = [];
    let sira = 0;
    for (const ham of dosyalar) {
      sira += 1;
      const sorun = ekDenetle(ham);
      if (sorun) { hatalar.push(sorun); continue; }
      listeKutusu.insertAdjacentHTML("beforeend", '<li class="soluk ek-yukleniyor">Yükleniyor (' + sira + "/" + dosyalar.length + "): " + htmlKacis(ham.name) + "…</li>");
      const dosya = await fotografiKucult(ham);
      const yol = ekYolu(takimId, tablo, kayitId, dosya.name, (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())).slice(0, 8));
      try {
        await durum.oturum.dosyaYukle(yol, dosya, dosyaTuru(dosya));
        try {
          await durum.oturum.ekKaydet(takimId, tablo, kayitId, yol, dosya.name); // küçültüldüyse uzantı .jpg
        } catch (hata) {
          await durum.oturum.dosyaSil(yol).catch(() => {});
          throw hata;
        }
        acikEk.degisti = true;
      } catch (hata) {
        hatalar.push("“" + ham.name + "”: " + hata.message);
      }
    }
    await yukle();
    if (hatalar.length) hataYaz(hatalar.join(" "));
  };

  const dosyaSecici = panel.querySelector("#ek-dosya");
  const kamera = panel.querySelector("#ek-kamera");
  for (const secici of [dosyaSecici, kamera]) {
    if (!secici) continue;
    secici.onchange = () => {
      const dosyalar = [...secici.files];
      secici.value = "";
      if (dosyalar.length) dosyalariYukle(dosyalar);
    };
  }

  panel.onclick = async (olay) => {
    if (olay.target.closest("[data-kapat]")) return pencere.close();
    const d = olay.target.closest("[data-ek]");
    if (!d) return;
    if (d.dataset.ek === "sec") return dosyaSecici.click();
    if (d.dataset.ek === "kamera") return kamera.click();
    const satir = d.closest("[data-ek-id]");
    const e = satir && liste.find((x) => String(x.id) === satir.dataset.ekId);
    if (!e) return;
    try {
      if (d.dataset.ek === "ac" || d.dataset.ek === "indir") {
        d.disabled = true;
        // Sekme açılışı tıklamayla aynı anda olmalı (açılır pencere engeli): önce boş sekme, sonra adres
        const sekme = d.dataset.ek === "ac" ? window.open("", "_blank") : null;
        const blob = await durum.oturum.dosyaIndir(e.yol);
        const adres = URL.createObjectURL(new Blob([blob], { type: e.tur || blob.type }));
        adresler.push(adres);
        if (sekme) {
          sekme.location.href = adres;
        } else {
          const a = document.createElement("a");
          a.href = adres;
          a.download = e.ad;
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
        d.disabled = false;
        return;
      }
      if (d.dataset.ek === "sil") {
        if (!confirm("“" + e.ad + "” silinsin mi? Geri alınamaz.")) return;
        await durum.oturum.dosyaSil(e.yol).catch((hata) => { if (!/bulunamadı/.test(hata.message)) throw hata; });
        await durum.oturum.ekKaydiSil(e.id);
        acikEk.degisti = true;
        return yukle();
      }
    } catch (hata) {
      d.disabled = false;
      hataYaz(hata.message);
    }
  };
}

/* Kayıt silinince ekleri de silinsin: depo.sil sarılır (bir kez). Storage dosyası SQL ile
   silinemediği için bunu uygulama yapar; olmazsa kayıt yine silinir (dosya sahipsiz kalır). */
function ekSilmeyiBagla(depo) {
  if (!depo || depo.ekSilmeBagli || depo.tur !== "supabase") return;
  const asilSil = depo.sil.bind(depo);
  depo.sil = async (koleksiyon, id, ...geri) => {
    const sonuc = await asilSil(koleksiyon, id, ...geri);
    if (EK_TABLOLARI[koleksiyon] && eklerKullanilirMi()) {
      try {
        for (const e of await durum.oturum.ekler(durum.takim.id, koleksiyon, id)) {
          await durum.oturum.dosyaSil(e.yol).catch(() => {});
          await durum.oturum.ekKaydiSil(e.id).catch(() => {});
        }
      } catch (hata) {
        console.warn("Kaydın ekleri silinemedi:", hata);
      }
    }
    return sonuc;
  };
  depo.ekSilmeBagli = true;
}
