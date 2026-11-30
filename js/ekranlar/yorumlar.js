/* ==========================================================================
   YORUM PENCERESİ (yalnızca Supabase, giriş yapılmışken)
   Görev ve proje kartlarındaki 💬 düğmesi açar. "@" yazınca kadrodan öneri çıkar;
   anılan kişiye ve görevin sorumlusuna bildirim veritabanından gider (schema.sql > 16. bölüm).
   Yazan kendi yorumunu düzenler / siler; takım yöneticisi her yorumu silebilir.
   Başkası yorum yazınca açık pencere kendini yeniler (js/ekranlar/bildirimler.js > canliOlayi).
   Mantık: js/yorum.js
   ========================================================================== */

let acikYorum = null; // { tablo, kayitId, yenile, degisti }

function yorumlarKullanilirMi() {
  return Boolean(durum.depo && durum.depo.tur === "supabase" && durum.oturum && durum.oturum.kullanici() && durum.takim);
}

// Kartlardaki sayılar: { kayit_id: sayı }. Güncelleme çalıştırılmamışsa {} (düğmeler yine çıkar)
async function yorumSayilariniOku(tablo) {
  if (!yorumlarKullanilirMi()) return null;
  try {
    return yorumSayilari(await durum.oturum.yorumKayitlari(durum.takim.id, tablo));
  } catch (hata) {
    return null; // supabase/guncelleme-yorumlar.sql çalıştırılmamış: düğme gösterilmez
  }
}

function yorumDugmesiHtml(sayilar, id, ad) {
  if (!sayilar) return "";
  const sayi = sayilar[id] || 0;
  return '<button type="button" class="dugme kucuk yorum-dugme" data-eylem="yorumlar" data-id="' + htmlKacis(id) +
    '" aria-label="' + htmlKacis("Yorumlar (" + sayi + "): " + ad) + '" title="Yorumlar">💬' + (sayi ? " " + sayi : "") + "</button>";
}

// Başkasının yorumu gelince (canli_sinyal "yorum:<tablo>")
function yorumSinyaliGeldi(tablo) {
  if (acikYorum && acikYorum.tablo === tablo) {
    acikYorum.degisti = true;
    acikYorum.yenile();
    return true;
  }
  return false;
}

async function yorumPenceresiAc({ tablo, kayitId, baslik }) {
  const pencere = sec("#pencere");
  if (pencere.open || !yorumlarKullanilirMi()) return;
  const takimId = durum.takim.id;
  const ayar = kurumAyarlari(durum.takim);
  const uyeler = await takimKayitlari("uyeler").catch(() => []);
  const yonetici = Boolean(durum.yetki && durum.yetki.yonetici);
  const benimId = canliDurumu.benimId || jetonKimligi(await durum.oturum.jeton());
  let yorumlarListesi = [];
  let duzenlenen = null; // yorum id

  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML =
    '<div class="form yorum-paneli"><h2 id="pencere-baslik">Yorumlar</h2>' +
    '<p class="soluk yorum-konu">' + htmlKacis(baslik || "") + "</p>" +
    '<ul class="yorum-liste" aria-live="polite"><li class="soluk">Yükleniyor…</li></ul>' +
    '<form class="yorum-formu" novalidate>' +
    '<label class="gizli" for="yorum-metin">Yorum yaz</label>' +
    '<textarea id="yorum-metin" rows="3" maxlength="' + YORUM_EN_UZUN + '" placeholder="Yorum yaz… Birini anmak için @ yaz" ' +
    'aria-describedby="yorum-ipucu" aria-autocomplete="list" aria-controls="yorum-oneri"></textarea>' +
    '<ul class="yorum-oneri" id="yorum-oneri" role="listbox" hidden></ul>' +
    '<small class="soluk" id="yorum-ipucu">Ctrl+Enter ile gönder. Andığın kişiye bildirim gider (bu sekmeyi görebiliyorsa).</small>' +
    '<p class="form-hata" role="alert" hidden></p>' +
    '<div class="form-dugmeler"><button type="button" class="dugme" data-kapat>Kapat</button>' +
    '<button type="submit" class="dugme ana">Gönder</button></div></form></div>';
  pencere.showModal();

  const panel = pencere.querySelector(".yorum-paneli");
  const liste = panel.querySelector(".yorum-liste");
  const form = panel.querySelector(".yorum-formu");
  const alan = panel.querySelector("#yorum-metin");
  const oneriKutusu = panel.querySelector("#yorum-oneri");
  const hataKutusu = form.querySelector(".form-hata");
  const hataYaz = (m) => { hataKutusu.textContent = m || ""; hataKutusu.hidden = !m; };

  const yorumHtml = (y) => {
    const benim = y.yazan_id === benimId;
    const zaman = gecenSure(y.olusturma) + (y.duzenleme ? " · düzenlendi" : "");
    if (duzenlenen === y.id) {
      return '<li class="yorum" data-yorum="' + y.id + '"><b>' + htmlKacis(yorumYazari(y, uyeler, soz(ayar, "uye_kucuk"))) + "</b>" +
        '<textarea class="yorum-duzenle" rows="3" maxlength="' + YORUM_EN_UZUN + '" aria-label="Yorumu düzenle">' + htmlKacis(y.metin) + "</textarea>" +
        '<span class="yorum-dugmeler"><button type="button" class="dugme kucuk ana" data-yorum-is="kaydet">Kaydet</button>' +
        '<button type="button" class="dugme kucuk" data-yorum-is="vazgec">Vazgeç</button></span></li>';
    }
    return '<li class="yorum' + (benim ? " benim" : "") + '" data-yorum="' + y.id + '">' +
      '<div class="yorum-ust"><b>' + htmlKacis(benim ? "Sen" : yorumYazari(y, uyeler, soz(ayar, "uye_kucuk"))) + "</b>" +
      '<small class="soluk">' + htmlKacis(zaman) + "</small></div>" +
      '<div class="yorum-metni">' + yorumMetniHtml(y.metin, uyeler, y.bahsedilen || []) + "</div>" +
      (benim || yonetici
        ? '<span class="yorum-dugmeler">' + (benim ? '<button type="button" class="baglanti-dugme" data-yorum-is="duzenle">Düzenle</button>' : "") +
          '<button type="button" class="baglanti-dugme tehlike-yazi" data-yorum-is="sil">Sil</button></span>'
        : "") +
      "</li>";
  };
  const listeyiCiz = () => {
    liste.innerHTML = yorumlarListesi.length
      ? yorumlarListesi.map(yorumHtml).join("")
      : '<li class="soluk">Henüz yorum yok. İlk yorumu sen yaz.</li>';
    liste.scrollTop = liste.scrollHeight;
  };
  const yukle = async () => {
    try {
      yorumlarListesi = await durum.oturum.yorumlar(takimId, tablo, kayitId);
      if (globalThis.seyirKayitlariGordu) globalThis.seyirKayitlariGordu(yorumlarListesi, "yorumlar"); // İngilizcede yorum metni çevrilmesin
      listeyiCiz();
    } catch (hata) {
      liste.innerHTML = '<li class="form-hata">Yorumlar okunamadı: ' + htmlKacis(hata.message) + "</li>";
    }
  };
  acikYorum = { tablo, kayitId, yenile: () => { if (duzenlenen === null) yukle(); }, degisti: false };
  pencere.addEventListener("close", () => {
    const degisti = acikYorum && acikYorum.degisti;
    acikYorum = null;
    if (degisti) yenile(); // karttaki sayı güncellensin
  }, { once: true });
  await yukle();
  alan.focus();

  // @ önerileri
  let oneri = null;
  let secili = 0;
  const oneriCiz = () => {
    oneri = bahsetmeOnerisi(alan.value, alan.selectionStart, uyeler);
    oneriKutusu.hidden = !oneri;
    if (!oneri) return;
    secili = Math.min(secili, oneri.oneriler.length - 1);
    oneriKutusu.innerHTML = oneri.oneriler.map((u, i) =>
      '<li role="option" id="yorum-oneri-' + i + '" aria-selected="' + (i === secili) + '"><button type="button" tabindex="-1" data-oneri="' + i + '">@' +
      htmlKacis(u.ad) + "</button></li>").join("");
    alan.setAttribute("aria-activedescendant", "yorum-oneri-" + secili);
  };
  const oneriSec = (i) => {
    const t = bahsetmeyiTamamla(alan.value, alan.selectionStart, oneri.bas, oneri.oneriler[i]);
    alan.value = t.metin;
    alan.setSelectionRange(t.imlec, t.imlec);
    oneri = null;
    oneriKutusu.hidden = true;
    alan.removeAttribute("aria-activedescendant");
    alan.focus();
  };
  alan.addEventListener("input", () => { secili = 0; oneriCiz(); });
  alan.addEventListener("click", oneriCiz);
  alan.addEventListener("keydown", (olay) => {
    if (oneri && !oneriKutusu.hidden) {
      if (olay.key === "ArrowDown") { olay.preventDefault(); secili = (secili + 1) % oneri.oneriler.length; return oneriCiz(); }
      if (olay.key === "ArrowUp") { olay.preventDefault(); secili = (secili - 1 + oneri.oneriler.length) % oneri.oneriler.length; return oneriCiz(); }
      if (olay.key === "Enter" || olay.key === "Tab") { olay.preventDefault(); return oneriSec(secili); }
      if (olay.key === "Escape") { olay.preventDefault(); olay.stopPropagation(); oneri = null; oneriKutusu.hidden = true; return; }
    }
    if (olay.key === "Enter" && (olay.ctrlKey || olay.metaKey)) { olay.preventDefault(); form.requestSubmit(); }
  });
  oneriKutusu.addEventListener("mousedown", (olay) => {
    const d = olay.target.closest("[data-oneri]");
    if (d) { olay.preventDefault(); oneriSec(Number(d.dataset.oneri)); }
  });

  form.onsubmit = async (olay) => {
    olay.preventDefault();
    const metin = alan.value.trim();
    if (!metin) return hataYaz("Yorum boş olamaz.");
    const dugme = form.querySelector('button[type="submit"]');
    dugme.disabled = true;
    try {
      await durum.oturum.yorumEkle(takimId, tablo, kayitId, metin, bahsedilenleriBul(metin, uyeler));
      alan.value = "";
      hataYaz("");
      acikYorum.degisti = true;
      await yukle();
    } catch (hata) {
      hataYaz(yetkiHatasiMi(hata.message) ? "Bu kayda yorum yazma yetkin yok." : hata.message);
    } finally {
      dugme.disabled = false;
      alan.focus();
    }
  };

  panel.onclick = async (olay) => {
    if (olay.target.closest("[data-kapat]")) return pencere.close();
    const is = olay.target.closest("[data-yorum-is]");
    if (!is) return;
    const satir = is.closest("[data-yorum]");
    const y = yorumlarListesi.find((x) => String(x.id) === satir.dataset.yorum);
    try {
      if (is.dataset.yorumIs === "duzenle") { duzenlenen = y.id; listeyiCiz(); satir.ownerDocument.querySelector(".yorum-duzenle").focus(); return; }
      if (is.dataset.yorumIs === "vazgec") { duzenlenen = null; return listeyiCiz(); }
      if (is.dataset.yorumIs === "kaydet") {
        const yeni = satir.querySelector(".yorum-duzenle").value.trim();
        if (!yeni) return hataYaz("Yorum boş olamaz.");
        await durum.oturum.yorumDuzenle(y.id, yeni);
        duzenlenen = null;
        return yukle();
      }
      if (is.dataset.yorumIs === "sil") {
        if (!confirm("Bu yorum silinsin mi?")) return;
        await durum.oturum.yorumSil(y.id);
        acikYorum.degisti = true;
        return yukle();
      }
    } catch (hata) {
      hataYaz(hata.message);
    }
  };
}

// Bildirimden (bahsetme / yorum) gelince: ekrana git, ilgili kaydın yorumlarını aç
async function bildirimdenYorumAc(ekran, kayitId) {
  const tablo = { gorevler: "gorevler", projeler: "projeler", toplantilar: "toplantilar", paydaslar: "paydaslar", malzemeler: "malzemeler" }[ekran];
  if (!tablo || !kayitId) return;
  const kayit = await durum.depo.oku(tablo, kayitId).catch(() => null);
  if (!kayit) return bildir("Bu kayıt silinmiş.");
  yorumPenceresiAc({ tablo, kayitId, baslik: kayit.baslik || kayit.ad || "" });
}
