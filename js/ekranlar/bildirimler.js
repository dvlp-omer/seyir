/* ==========================================================================
   ANLIK GÜNCELLEME + BİLDİRİM MERKEZİ (yalnızca Supabase, giriş yapılmışken)
   - Başkası bir kaydı değiştirince açık ekran kendiliğinden yenilenir. Form açıksa
     ya da kullanıcı yazıyorsa yenilenmez; üstte "Yenile" bandı çıkar (yazılan kaybolmasın).
   - Üst çubuktaki zil: okunmamış bildirim sayısı; tıklayınca panel:
       "Kadroda hangisi sensin?" (görev bildirimleri bu bağa gider), yaklaşanlar
       (hatırlatmalar, js/bildirim.js), bildirimler, masaüstü bildirimi izni.
   - Anlık bağlantı (js/canli.js) kurulamazsa sekmeye dönünce ve dakikada bir sayaçlar okunur.
   Veritabanı: schema.sql > 15. bölüm. Kendi değişikliğim yenileme tetiklemez.
   ========================================================================== */

const MASAUSTU_ANAHTARI = "takim-asistani:masaustu-bildirim";
const CANLI_YEDEK_MS = 60000;

const canliDurumu = {
  canli: null, birak: null, takimId: null, benimId: null,
  sayaclar: {}, bildirimler: [], uyeId: "", planli: null, yedek: null, kurulu: false,
};

function canliKullanilirMi() {
  return Boolean(durum.depo && durum.depo.tur === "supabase" && durum.oturum && durum.oturum.kullanici() && durum.ayarlar);
}

/* ---------- Bağlantı ---------- */

// takimlariYukle() her çalışınca çağrılır: etkin takım değiştiyse kanal değişir
async function canliyiGuncelle() {
  canliOlaylariniKur();
  zilCiz();
  if (!canliKullanilirMi() || !durum.takim) return canliyiKapat();
  if (canliDurumu.takimId === durum.takim.id && canliDurumu.birak) return;
  if (canliDurumu.birak) { canliDurumu.birak(); canliDurumu.birak = null; }
  const takimId = durum.takim.id;
  canliDurumu.takimId = takimId;
  canliDurumu.sayaclar = {};
  canliDurumu.uyeId = "";
  try {
    canliDurumu.benimId = jetonKimligi(await durum.oturum.jeton());
  } catch (hata) {
    return;
  }
  if (!canliDurumu.canli && typeof WebSocket === "function") {
    canliDurumu.canli = canliOlustur({
      url: durum.ayarlar.SUPABASE_URL, anahtar: durum.ayarlar.SUPABASE_ANON_KEY,
      jetonGetir: () => durum.oturum.jeton(), WebSocketSinifi: WebSocket,
      uyar: (mesaj, ayrinti) => console.warn("Anlık güncelleme:", mesaj, ayrinti || ""),
    });
  }
  if (canliDurumu.canli) {
    const degisiklikler = [{ tablo: "canli_sinyal", suzgec: "takim_id=eq." + takimId }];
    if (canliDurumu.benimId) degisiklikler.push({ tablo: "bildirimler", olay: "INSERT", suzgec: "kullanici_id=eq." + canliDurumu.benimId });
    canliDurumu.birak = canliDurumu.canli.abone("seyir-" + takimId, degisiklikler, canliOlayi);
  }
  pushTazele(); // beklenmez (js/ekranlar/telefon-bildirim.js)
  await Promise.all([sayaclariOku(), bildirimleriYukle(), uyeligimiOku()]);
}

function canliyiKapat() {
  if (canliDurumu.canli) canliDurumu.canli.kapat();
  Object.assign(canliDurumu, { canli: null, birak: null, takimId: null, benimId: null, sayaclar: {}, bildirimler: [], uyeId: "" });
  zilCiz();
}

// Sekmeye dönünce ve bağlantı yokken dakikada bir: sayaçları REST'ten oku, değişeni yenile
function canliOlaylariniKur() {
  if (canliDurumu.kurulu) return;
  canliDurumu.kurulu = true;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) canliKontrol(); });
  canliDurumu.yedek = setInterval(() => {
    if (!document.hidden && (!canliDurumu.canli || canliDurumu.canli.durum() !== "acik")) canliKontrol();
  }, CANLI_YEDEK_MS);
  sec("#canli-bant-yenile").onclick = () => { canliBandiGizle(); yenile(); };
  sec("#zil-dugme").onclick = bildirimPaneliAc;
}

async function sayaclariOku() {
  if (!canliKullanilirMi() || !durum.takim) return [];
  try {
    const satirlar = await durum.oturum.canliSinyaller(durum.takim.id);
    const degisen = degisenTablolar(canliDurumu.sayaclar, satirlar, canliDurumu.benimId);
    for (const s of satirlar) canliDurumu.sayaclar[s.tablo] = Number(s.sayac);
    return degisen;
  } catch (hata) {
    return []; // güncelleme (guncelleme-canli.sql) çalıştırılmamış olabilir: sessiz kal
  }
}

async function canliKontrol() {
  if (!canliKullanilirMi() || !durum.takim) return;
  const degisen = await sayaclariOku();
  if (degisen.includes("takim_rolleri")) await takimlariYukle();
  if (degisen.some((t) => ekranEtkilenirMi(durum.ekran, t))) ekraniYenilemeyiPlanla();
  await bildirimleriYukle();
}

function canliOlayi(veri) {
  if (veri.table === "canli_sinyal" && veri.new && veri.new.tablo) {
    const s = veri.new;
    canliDurumu.sayaclar[s.tablo] = Number(s.sayac);
    if (s.son_kullanici && s.son_kullanici === canliDurumu.benimId) return; // kendi değişikliğim: ekran zaten güncel
    // Yorum: açık yorum penceresi kendini yeniler; pencere kapanınca karttaki sayı güncellenir (js/ekranlar/yorumlar.js)
    if (s.tablo.startsWith("yorum:") && yorumSinyaliGeldi(s.tablo.slice(6))) return;
    if (s.tablo.startsWith("ek:") && ekSinyaliGeldi(s.tablo.slice(3))) return; // js/ekranlar/ekler.js
    if (s.tablo === "takim_rolleri") takimlariYukle().then(() => ekraniYenilemeyiPlanla());
    else if (ekranEtkilenirMi(durum.ekran, s.tablo)) ekraniYenilemeyiPlanla();
  } else if (veri.table === "bildirimler" && veri.eventType === "INSERT" && veri.new) {
    canliDurumu.bildirimler = [veri.new, ...canliDurumu.bildirimler.filter((b) => b.id !== veri.new.id)].slice(0, 50);
    zilCiz();
    bildir("🔔 " + veri.new.baslik);
    masaustuneGoster(veri.new.baslik);
  }
}

/* ---------- Ekranı yenileme ---------- */

// Kullanıcı bir şey yazıyor mu? (açık pencere ya da ekrandaki bir yazı alanı odakta)
function kullaniciYaziyorMu() {
  if (sec("#pencere").open) return true;
  const odak = document.activeElement;
  return Boolean(odak && sec("#ekran").contains(odak) && /^(INPUT|TEXTAREA|SELECT)$/.test(odak.tagName) && odak.type !== "checkbox");
}

// Arka arkaya gelen sinyaller tek yenilemeye toplanır
function ekraniYenilemeyiPlanla() {
  clearTimeout(canliDurumu.planli);
  canliDurumu.planli = setTimeout(() => {
    if (kullaniciYaziyorMu()) { sec("#canli-bant").hidden = false; return; }
    canliBandiGizle();
    yenile();
  }, 700);
}

function canliBandiGizle() {
  const bant = sec("#canli-bant");
  if (bant) bant.hidden = true;
}

/* ---------- Bildirimler ---------- */

async function bildirimleriYukle() {
  if (!canliKullanilirMi()) return;
  try {
    canliDurumu.bildirimler = await durum.oturum.bildirimler(50);
  } catch (hata) {
    canliDurumu.bildirimler = [];
  }
  zilCiz();
}

async function uyeligimiOku() {
  if (!canliKullanilirMi() || !durum.takim) return;
  try {
    const u = await durum.oturum.uyeligim(durum.takim.id);
    canliDurumu.uyeId = (u && u.uye_id) || "";
  } catch (hata) {
    canliDurumu.uyeId = "";
  }
}

function zilCiz() {
  const dugme = sec("#zil-dugme");
  if (!dugme) return;
  dugme.hidden = !canliKullanilirMi();
  const sayi = okunmamisSayisi(canliDurumu.bildirimler);
  const rozet = dugme.querySelector(".zil-sayi");
  rozet.textContent = rozetMetni(sayi);
  rozet.hidden = !sayi;
  dugme.setAttribute("aria-label", sayi ? "Bildirimler, " + sayi + " okunmamış" : "Bildirimler");
}

/* ---------- Masaüstü bildirimi (sekme arka plandayken) ---------- */

function masaustuAcikMi() {
  try { return localStorage.getItem(MASAUSTU_ANAHTARI) === "1" && "Notification" in window && Notification.permission === "granted"; } catch (hata) { return false; }
}

function masaustuneGoster(metin) {
  if (!document.hidden || !masaustuAcikMi() || pushAcikMi()) return; // telefona bildirim açıksa aynısı sw.js'ten gelir
  try {
    const n = new Notification("Seyir", { body: metin, icon: "ikonlar/ikon-192.png", tag: "seyir-bildirim" });
    n.onclick = () => { window.focus(); n.close(); };
  } catch (hata) { /* bazı tarayıcılar yalnızca service worker'dan izin verir */ }
}

// Bildirimi okundu sayar, gerekiyorsa takımı değiştirir, ilgili ekranı açar
async function bildirimeGit(b) {
  if (!b.okundu) {
    await durum.oturum.bildirimleriOkundu([b.id]);
    b.okundu = true;
    zilCiz();
  }
  if (b.takim_id && durum.takimlar.some((t) => t.id === b.takim_id) && (!durum.takim || durum.takim.id !== b.takim_id)) await takimSec(b.takim_id);
  ekranaGit(b.tur === "davet" ? "takim" : (EKRANLAR[b.ekran] ? b.ekran : "ozet"));
  // Bahsetme ya da yorum: ekran çizilince ilgili kaydın yorumları açılır
  if ((b.tur === "bahsetme" || b.tur === "yorum") && b.kayit_id) { await yenile(); return bildirimdenYorumAc(b.ekran, b.kayit_id); }
}

/* ---------- Panel ---------- */

async function bildirimPaneliAc() {
  const pencere = sec("#pencere");
  if (pencere.open || !canliKullanilirMi()) return;
  pencere.setAttribute("aria-labelledby", "pencere-baslik");
  pencere.innerHTML = '<div class="form bildirim-paneli"><h2 id="pencere-baslik">Bildirimler</h2><p class="soluk">Yükleniyor…</p></div>';
  pencere.showModal();

  const ayar = kurumAyarlari(durum.takim);
  const goruyor = (ekran) => sekmeAcikMi(ayar, ekran) && sekmeGorunurMu(durum.yetki, ekran);
  const oku = (k, ekran) => (durum.takim && goruyor(ekran) ? takimKayitlari(k).catch(() => []) : Promise.resolve([]));
  const [uyeler, gorevler, sonTarihler, toplantilar] = await Promise.all([
    durum.takim ? takimKayitlari("uyeler").catch(() => []) : [], oku("gorevler", "gorevler"), oku("son_tarihler", "tarihler"), oku("toplantilar", "toplantilar"),
    bildirimleriYukle(), uyeligimiOku(),
  ]);
  const yaklasan = durum.takim ? hatirlatmalar({ gorevler, sonTarihler, toplantilar, uyeId: canliDurumu.uyeId, bugun: bugun() }) : [];
  const ben = uyeler.find((u) => u.id === canliDurumu.uyeId);
  const liste = canliDurumu.bildirimler;
  const masaustuDestek = "Notification" in window;

  const icerik = pencere.querySelector(".bildirim-paneli");
  icerik.innerHTML =
    '<h2 id="pencere-baslik">Bildirimler</h2>' +
    (durum.takim && uyeler.length
      ? '<div class="bildirim-ben"><label for="ben-sec">Kadroda hangisi sensin?</label>' +
        '<div class="satir-form"><select id="ben-sec">' + secenekHtml([{ deger: "", etiket: "Seçilmedi" }, ...uyeler.map((u) => ({ deger: u.id, etiket: u.ad }))], canliDurumu.uyeId) + "</select>" +
        '<button type="button" class="dugme" data-panel="ben-kaydet">Kaydet</button></div>' +
        '<small class="soluk">' + (ben ? "Sana verilen görevler ve yaklaşan teslimlerin burada görünür." : "Seçersen sana görev verilince bildirim alırsın.") + "</small></div>"
      : "") +
    (yaklasan.length
      ? '<h3>Yaklaşanlar</h3><ul class="bildirim-liste">' + yaklasan.map((h) =>
          '<li><button type="button" class="bildirim-oge hatirlatma-' + h.tur + '" data-hatirlatma="' + htmlKacis(h.ekran) + '">' + htmlKacis(h.baslik) + "</button></li>").join("") + "</ul>"
      : "") +
    '<div class="arac-cubugu" style="margin-top:14px"><h3 style="margin:0">Son bildirimler</h3><span class="bosluk"></span>' +
    (okunmamisSayisi(liste) ? '<button type="button" class="dugme kucuk" data-panel="hepsi-okundu">Hepsini okundu say</button>' : "") + "</div>" +
    (liste.length
      ? '<ul class="bildirim-liste">' + liste.map((b) =>
          '<li><button type="button" class="bildirim-oge' + (b.okundu ? "" : " okunmamis") + '" data-bildirim="' + b.id + '">' +
          '<span>' + htmlKacis(b.baslik) + '</span><small class="soluk">' + htmlKacis(gecenSure(b.zaman)) +
          (b.takim_id && durum.takim && b.takim_id !== durum.takim.id ? " · başka takım" : "") + "</small></button></li>").join("") + "</ul>"
      : '<p class="soluk">Henüz bildirim yok. Sana görev verilince, bir kurum seni davet edince ya da yetkilerin değişince burada görünür.</p>') +
    (masaustuDestek
      ? '<label class="satir-secim" style="margin-top:14px"><input type="checkbox" id="masaustu-sec"' + (masaustuAcikMi() ? " checked" : "") +
        "> Sekme arka plandayken masaüstünde de göster</label>"
      : "") +
    '<p class="form-hata" id="panel-hata" role="alert" hidden></p>' +
    '<div class="form-dugmeler"><button type="button" class="dugme" data-kapat>Kapat</button></div>';

  const hataYaz = (m) => { const k = icerik.querySelector("#panel-hata"); k.textContent = m; k.hidden = !m; };
  const masaustu = icerik.querySelector("#masaustu-sec");
  if (masaustu) {
    masaustu.onchange = async () => {
      try {
        if (masaustu.checked) {
          const izin = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
          if (izin !== "granted") { masaustu.checked = false; return hataYaz("Tarayıcı bildirim iznini vermedi. Adres çubuğundaki kilit simgesinden izin verebilirsin."); }
          localStorage.setItem(MASAUSTU_ANAHTARI, "1");
        } else {
          localStorage.removeItem(MASAUSTU_ANAHTARI);
        }
      } catch (hata) { hataYaz(hata.message); }
    };
  }

  icerik.onclick = async (olay) => {
    const h = olay.target;
    try {
      if (h.closest("[data-kapat]")) return pencere.close();
      if (h.closest('[data-panel="ben-kaydet"]')) {
        await durum.oturum.kendimiBagla(durum.takim.id, icerik.querySelector("#ben-sec").value);
        pencere.close();
        bildir("Kaydedildi");
        return bildirimPaneliAc();
      }
      if (h.closest('[data-panel="hepsi-okundu"]')) {
        await durum.oturum.bildirimleriOkundu();
        canliDurumu.bildirimler = canliDurumu.bildirimler.map((b) => ({ ...b, okundu: true }));
        zilCiz();
        pencere.close();
        return bildirimPaneliAc();
      }
      const hatirlatma = h.closest("[data-hatirlatma]");
      if (hatirlatma) { pencere.close(); return ekranaGit(hatirlatma.dataset.hatirlatma); }
      const oge = h.closest("[data-bildirim]");
      if (oge) {
        const b = canliDurumu.bildirimler.find((x) => String(x.id) === oge.dataset.bildirim);
        if (!b) return;
        pencere.close();
        return await bildirimeGit(b);
      }
    } catch (hata) {
      console.error(hata);
      hataYaz(hata.message);
    }
  };
}
