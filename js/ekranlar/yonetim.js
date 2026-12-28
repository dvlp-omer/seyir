/* ==========================================================================
   YÖNETİM PANELİ (Ayarlar > Roller ve yetkiler) — yalnızca takım yöneticisi, Supabase
   - Roller yoksa: "Hazır rollerle başla" (pakete göre, js/yetki.js > hazirRoller)
   - Rol × sekme tablosu: her hücre Gizli / Görür / Düzenler
   - Kişiler: takımdaki hesaplar; yönetici yap, rol ata, takımdan çıkar
   ASIL DENETİM VERİTABANINDADIR (schema.sql > 8. bölüm): yönetici olmayan biri bu
   kartı bir yolla açsa da veritabanı yazmayı reddeder (YETKI_YOK / satır kuralı).
   Yerel kullanımda (tek cihaz) gösterilmez: orada tek kullanıcı zaten her şeyi yönetir.
   ========================================================================== */

const ilkHarfBuyuk = (metin) => metin.charAt(0).toLocaleUpperCase("tr") + metin.slice(1);

function yonetimGosterilsinMi() {
  return Boolean(durum.takim && durum.depo.tur === "supabase" && durum.oturum && durum.yetki && durum.yetki.yonetici);
}

function yonetimKartiHtml() {
  return '<section class="kart yonetim-karti" id="yonetim-karti"><h3>Roller ve yetkiler</h3>' +
    '<div class="yonetim-icerik"><p class="soluk">Yükleniyor…</p></div></section>';
}

/* ---------- Kişi davet et (schema.sql > 13. bölüm > takim_davetleri) ----------
   Yönetici e-postayla davet eder; isterse yönetici yapar ya da rol seçer. Davetli
   hesap açınca (ya da zaten hesabı varsa giriş yapınca) daveti görür ve "Katıl" der.
   Kayıt kapalıyken de davet edilen e-posta hesap açabilir. */
function davetKartiHtml() {
  return '<section class="kart" id="davet-karti"><h3>Kişi davet et</h3>' +
    '<div class="davet-icerik"><p class="soluk">Yükleniyor…</p></div></section>';
}

async function davetKartiniDoldur(kart) {
  const icerik = kart.querySelector(".davet-icerik");
  const ayar = kurumAyarlari(durum.takim);
  let davetler, roller;
  try {
    [davetler, roller] = await Promise.all([
      durum.oturum.takimDavetleri(durum.takim.id),
      durum.depo.listele("takim_rolleri", { takim_id: durum.takim.id }).catch(() => []),
    ]);
  } catch (hata) {
    icerik.innerHTML = '<p class="form-hata">Davetler okunamadı: ' + htmlKacis(hata.message) + "</p>" +
      '<p class="soluk kucuk-yazi">Supabase\'de supabase/guncelleme-kurumlar.sql dosyası çalıştırılmamış olabilir.</p>';
    return;
  }
  const atanabilir = roller.filter((r) => !r.temel).sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
  const rolAdi = (id) => { const r = roller.find((x) => x.id === id); return r ? r.ad : ""; };
  icerik.innerHTML =
    '<p class="soluk">E-postasını yaz; o kişi giriş yapınca daveti görür ve tek tıkla “' + htmlKacis(durum.takim.ad) + "” " +
    htmlKacis(soz(ayar, "takima")) + " katılır. Hesabı yoksa bu e-postayla açabilir.</p>" +
    '<form id="takim-davet-formu" novalidate>' +
    '<div class="satir-form" style="margin:10px 0 6px"><label class="gizli" for="takim-davet-eposta">Davet edilecek e-posta</label>' +
    '<input id="takim-davet-eposta" type="email" placeholder="ornek@ornek.com" maxlength="254" autocomplete="off">' +
    '<button class="dugme ana" type="submit">Davet et</button></div>' +
    '<div class="secenekler"><label class="satir-secim"><input type="checkbox" id="takim-davet-yonetici"> Yönetici olsun</label>' +
    atanabilir.map((r) => '<label class="satir-secim"><input type="checkbox" data-davet-rol="' + htmlKacis(r.id) + '"> ' + htmlKacis(r.ad) + "</label>").join("") +
    "</div>" +
    (atanabilir.length ? "" : '<p class="soluk kucuk-yazi">Rolleri kurunca davette rol de seçebilirsin.</p>') +
    '<p class="form-hata" id="takim-davet-hata" role="alert" hidden></p></form>' +
    (davetler.length
      ? '<h4 style="margin-top:14px">Bekleyen davetler</h4><ul class="davet-liste">' + davetler.map((d) =>
          "<li><span>" + htmlKacis(d.eposta) + '<span class="soluk kucuk-yazi">' +
          [d.yonetici ? "yönetici" : "", ...(d.rol_idleri || []).map(rolAdi)].filter(Boolean).map(htmlKacis).join(", ") + "</span></span>" +
          '<button class="dugme kucuk tehlike" type="button" data-takim-davet-sil="' + htmlKacis(d.eposta) + '" aria-label="Daveti geri al: ' +
          htmlKacis(d.eposta) + '">Geri al</button></li>').join("") + "</ul>"
      : '<p class="soluk kucuk-yazi" style="margin-top:8px">Bekleyen davet yok.</p>');

  const form = icerik.querySelector("#takim-davet-formu");
  const hataKutusu = icerik.querySelector("#takim-davet-hata");
  form.onsubmit = async (olay) => {
    olay.preventDefault();
    hataKutusu.hidden = true;
    const dugme = form.querySelector('button[type="submit"]');
    dugme.disabled = true;
    try {
      const eposta = await durum.oturum.takimDavetiEkle(durum.takim.id, form.querySelector("#takim-davet-eposta").value,
        form.querySelector("#takim-davet-yonetici").checked,
        [...form.querySelectorAll("[data-davet-rol]:checked")].map((k) => k.dataset.davetRol));
      bildir(eposta + " davet edildi. Giriş yapınca daveti görecek.");
      await davetKartiniDoldur(kart);
    } catch (hata) {
      dugme.disabled = false;
      hataKutusu.textContent = yetkiHatasiMi(hata.message) ? "Bunun için takım yöneticisi olmalısın." : hata.message;
      hataKutusu.hidden = false;
    }
  };
  icerik.onclick = async (olay) => {
    const dugme = olay.target.closest("[data-takim-davet-sil]");
    if (!dugme) return;
    const eposta = dugme.dataset.takimDavetSil;
    if (!confirm(eposta + " için davet geri alınsın mı?")) return;
    try {
      await durum.oturum.takimDavetiSil(durum.takim.id, eposta);
      bildir("Davet geri alındı");
      await davetKartiniDoldur(kart);
    } catch (hata) {
      hataGoster(hata);
    }
  };
}

const seviyeSecimi = (sekme, seviye) =>
  '<select data-sekme="' + sekme + '" aria-label="' + htmlKacis(ekranMetni(sekme, "kisaAd")) + '">' +
  YETKI_DUZEYLERI.map((d) => '<option value="' + d + '"' + (d === seviye ? " selected" : "") + ">" + YETKI_ETIKETLERI[d] + "</option>").join("") +
  "</select>";

async function yonetimKartiniDoldur(kart) {
  const icerik = kart.querySelector(".yonetim-icerik");
  const ayar = kurumAyarlari(durum.takim);
  let roller, hesaplar;
  try {
    [roller, hesaplar] = await Promise.all([
      durum.depo.listele("takim_rolleri", { takim_id: durum.takim.id }),
      durum.oturum.takimHesaplari(durum.takim.id),
    ]);
  } catch (hata) {
    icerik.innerHTML = '<p class="form-hata">Roller okunamadı: ' + htmlKacis(hata.message) + "</p>" +
      '<p class="soluk kucuk-yazi">Supabase\'de supabase/guncelleme-roller.sql dosyası çalıştırılmamış olabilir.</p>';
    return;
  }
  roller.sort((a, b) => (b.temel ? 1 : 0) - (a.temel ? 1 : 0) || a.olusturma.localeCompare(b.olusturma));
  const sekmeler = YETKI_SEKMELERI.filter((s) => EKRANLAR[s] && sekmeAcikMi(ayar, s));
  const yeniden = () => yonetimKartiniDoldur(kart);
  const hataKutusu = () => icerik.querySelector("#yonetim-hata");
  const hataYaz = (mesaj) => { const k = hataKutusu(); if (k) { k.textContent = mesaj; k.hidden = !mesaj; } };
  const hataCevir = (hata) => yetkiHatasiMi(hata.message) ? "Bunun için takım yöneticisi olmalısın." : hata.message;

  if (!roller.some((r) => r.temel)) {
    // Roller kurulmamış: herkes her şeyi düzenliyor (eski davranış)
    icerik.innerHTML =
      "<p>Şu an <b>" + htmlKacis(soz(ayar, "takimdaki")) + " herkes her şeyi görüp değiştirebiliyor.</b></p>" +
      '<p class="soluk">Rolleri kurunca her sekme için kimin <b>göreceğini</b>, kimin <b>düzenleyeceğini</b> sen seçersin. ' +
      "Hazır roller: herkes görür (kişi rehberi ve mesajlar gizli), sorumluluk rolleri kendi sekmelerini düzenler. Sonra hepsini değiştirebilirsin.</p>" +
      '<p class="bilgi-kutusu"><b>Dikkat:</b> Rolleri kurduktan sonra, rol atamadığın kişiler yalnızca görebilir. ' +
      "Kurduktan hemen sonra aşağıdaki listeden herkese görevine uygun rolü ver.</p>" +
      '<p class="form-hata" id="yonetim-hata" role="alert" hidden></p>' +
      '<p><button type="button" class="dugme ana" data-yonetim="kur">Hazır rollerle başla</button></p>';
    icerik.querySelector('[data-yonetim="kur"]').onclick = async () => {
      try {
        // Önce sorumluluk rolleri, en son temel rol: temel rol yazılınca yetkiler devreye girer
        const hazir = hazirRoller(ayar.tur);
        for (const rol of [...hazir.filter((r) => !r.temel), ...hazir.filter((r) => r.temel)]) {
          await durum.depo.ekle("takim_rolleri", { takim_id: durum.takim.id, ...rol });
        }
        await yetkileriYukle();
        bildir("Roller kuruldu. Şimdi kişilere rol ver.");
        await yeniden();
      } catch (hata) { hataYaz(hataCevir(hata)); }
    };
    return;
  }

  const rolSatiri = (rol) => {
    const yetki = yetkileriTemizle(rol.yetkiler);
    return '<tr data-rol="' + htmlKacis(rol.id) + '"><th scope="row">' +
      '<input type="text" data-rol-ad maxlength="60" value="' + htmlKacis(rol.ad) + '" aria-label="Rol adı">' +
      (rol.temel ? '<small class="soluk">herkes</small>' : "") + "</th>" +
      sekmeler.map((s) => "<td>" + seviyeSecimi(s, yetki[s] || "gizli") + "</td>").join("") +
      "<td>" + (rol.temel ? "" : '<button type="button" class="dugme kucuk tehlike" data-rol-sil aria-label="' + htmlKacis(rol.ad) + ' rolünü sil">Sil</button>') + "</td></tr>";
  };
  const atananlar = roller.filter((r) => !r.temel);
  const hesapSatiri = (h) => '<tr data-hesap="' + htmlKacis(h.kullanici_id) + '"><th scope="row">' + htmlKacis(h.eposta || "(e-posta yok)") +
    (h.kurucu ? ' <small class="soluk">kurucu</small>' : "") + "</th>" +
    '<td><label class="satir-secim"><input type="checkbox" data-yonetici' + (h.yonetici ? " checked" : "") + (h.kurucu ? " disabled" : "") + "> Yönetici</label></td>" +
    "<td>" + (atananlar.length
      ? atananlar.map((r) => '<label class="satir-secim"><input type="checkbox" data-hesap-rol="' + htmlKacis(r.id) + '"' +
          ((h.rol_idleri || []).includes(r.id) ? " checked" : "") + "> " + htmlKacis(r.ad) + "</label>").join("")
      : '<span class="soluk kucuk-yazi">Atanacak rol yok</span>') + "</td>" +
    '<td class="yonetim-dugmeler"><button type="button" class="dugme kucuk" data-hesap-kaydet>Kaydet</button>' +
    (h.kurucu || h.eposta === ((durum.oturum.kullanici() || {}).email || "").toLowerCase() ? "" : '<button type="button" class="dugme kucuk tehlike" data-hesap-cikar>Çıkar</button>') +
    "</td></tr>";

  icerik.innerHTML =
    '<p class="soluk">Her sekme için seviye seç: <b>Gizli</b> (görmez), <b>Görür</b> (okur, değiştiremez), <b>Düzenler</b>. ' +
    "<b>" + htmlKacis(roller.find((r) => r.temel).ad) + "</b> rolü herkesindir; kişiye verilen roller onun üstüne eklenir, en geniş yetki geçerlidir. " +
    "Yöneticiler her şeyi düzenler.</p>" +
    '<div class="tablo-sarici"><table class="tablo yetki-tablosu"><thead><tr><th scope="col">Rol</th>' +
    sekmeler.map((s) => '<th scope="col">' + htmlKacis(ekranMetni(s, "kisaAd")) + "</th>").join("") + "<th></th></tr></thead>" +
    "<tbody>" + roller.map(rolSatiri).join("") + "</tbody></table></div>" +
    '<div class="arac-cubugu" style="margin:12px 0 0"><button type="button" class="dugme ana" data-yonetim="kaydet">Yetkileri kaydet</button>' +
    '<button type="button" class="dugme" data-yonetim="rol-ekle">+ Rol ekle</button>' +
    '<span class="bosluk"></span><button type="button" class="dugme tehlike" data-yonetim="kaldir">Rolleri kaldır</button></div>' +
    (sekmeler.includes("talepler") ? '<p class="soluk kucuk-yazi">Talepler sekmesinde “Görür” talep açabilir ve yalnızca kendininkileri görür; “Düzenler” hepsini görür ve karar verir.</p>' : "") +
    '<p class="form-hata" id="yonetim-hata" role="alert" hidden></p>' +

    '<h3 style="margin-top:22px">Kişiler ve roller</h3>' +
    '<p class="soluk kucuk-yazi">' + htmlKacis(ilkHarfBuyuk(soz(ayar, "takima"))) + " hesabıyla katılmış kişiler. Yeni kişiyi “Kişi davet et” kartından davet et; " +
    "daveti kabul edince burada görünür.</p>" +
    '<div class="tablo-sarici"><table class="tablo"><thead><tr><th scope="col">Hesap</th><th scope="col">Yönetici</th><th scope="col">Roller</th><th></th></tr></thead>' +
    "<tbody>" + hesaplar.map(hesapSatiri).join("") + "</tbody></table></div>";

  icerik.onclick = async (olay) => {
    const hedef = olay.target;
    try {
      if (hedef.closest('[data-yonetim="kaydet"]')) {
        for (const satir of icerik.querySelectorAll("tr[data-rol]")) {
          const rol = roller.find((r) => r.id === satir.dataset.rol);
          const yetkiler = {};
          for (const secim of satir.querySelectorAll("select[data-sekme]")) yetkiler[secim.dataset.sekme] = secim.value;
          const ad = satir.querySelector("[data-rol-ad]").value.trim() || rol.ad;
          // Kapalı sekmelerin yetkisi korunur (sekme yeniden açılınca eski ayar geri gelir)
          const birlesik = yetkileriTemizle({ ...rol.yetkiler, ...yetkiler });
          if (ad !== rol.ad || JSON.stringify(birlesik) !== JSON.stringify(yetkileriTemizle(rol.yetkiler))) {
            await durum.depo.guncelle("takim_rolleri", rol.id, { ad, yetkiler: birlesik });
          }
        }
        await yetkileriYukle();
        bildir("Yetkiler kaydedildi");
        return yeniden();
      }
      if (hedef.closest('[data-yonetim="rol-ekle"]')) {
        await durum.depo.ekle("takim_rolleri", { takim_id: durum.takim.id, ad: "Yeni rol", temel: false, yetkiler: {} });
        return yeniden();
      }
      if (hedef.closest('[data-yonetim="kaldir"]')) {
        if (!confirm("Bütün roller silinsin mi?\nBundan sonra " + soz(ayar, "takimdaki") + " herkes her şeyi görüp değiştirebilir.")) return;
        // Önce temel rol: o silinince herkes her şeyi düzenler; sonra diğerleri
        for (const rol of [...roller.filter((r) => r.temel), ...roller.filter((r) => !r.temel)]) await durum.depo.sil("takim_rolleri", rol.id);
        await yetkileriYukle();
        bildir("Roller kaldırıldı");
        return yeniden();
      }
      const rolSil = hedef.closest("[data-rol-sil]");
      if (rolSil) {
        const rol = roller.find((r) => r.id === rolSil.closest("tr").dataset.rol);
        if (!confirm('"' + rol.ad + '" rolü silinsin mi? Bu role sahip kişiler rolün verdiği yetkileri kaybeder.')) return;
        await durum.depo.sil("takim_rolleri", rol.id);
        return yeniden();
      }
      const satir = hedef.closest("tr[data-hesap]");
      if (satir && hedef.closest("[data-hesap-kaydet]")) {
        const rolIdleri = [...satir.querySelectorAll("[data-hesap-rol]:checked")].map((k) => k.dataset.hesapRol);
        await durum.oturum.uyelikGuncelle(durum.takim.id, satir.dataset.hesap, satir.querySelector("[data-yonetici]").checked, rolIdleri);
        await yetkileriYukle();
        bildir("Kişinin rolleri kaydedildi");
        return yeniden();
      }
      if (satir && hedef.closest("[data-hesap-cikar]")) {
        const eposta = satir.querySelector("th").textContent;
        if (!confirm(eposta + " " + soz(ayar, "takim_kucuk") + " listesinden çıkarılsın mı?\nHesabı silinmez; davet koduyla yeniden katılabilir.")) return;
        await durum.oturum.uyeligiKaldir(durum.takim.id, satir.dataset.hesap);
        bildir("Kişi çıkarıldı");
        return yeniden();
      }
    } catch (hata) {
      console.error(hata);
      hataYaz(hataCevir(hata));
    }
  };
}
