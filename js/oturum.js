/* ==========================================================================
   OTURUM — Supabase ile giriş (yalnızca Supabase kullanılırken devreye girer)
   --------------------------------------------------------------------------
   Neden gerekli? Veritabanındaki güvenlik kuralları (supabase/schema.sql)
   "kullanıcı yalnızca kendi takımının verisini görsün" der. Bunun için
   veritabanının KİMİN istek attığını bilmesi gerekir. Giriş yapınca Supabase
   bize kısa ömürlü bir "jeton" (access token) verir; veri katmanı her istekte
   bu jetonu gönderir (js/veri.js > supabaseDepoOlustur > jetonGetir).

   Supabase Auth'un REST adresleri kullanılır; ek kütüphane yoktur:
     kayıt   : POST /auth/v1/signup
     giriş   : POST /auth/v1/token?grant_type=password
     yenileme: POST /auth/v1/token?grant_type=refresh_token
     çıkış   : POST /auth/v1/logout

   Jeton yaklaşık 1 saat geçerlidir. Süresi dolmak üzereyken "yenileme jetonu"
   ile sessizce yenisi alınır; kullanıcı tekrar şifre girmez.

   "Beni hatırla":
     işaretli   -> oturum KALICI depoda (localStorage): tarayıcı kapanıp açılsa da
                   giriş açık kalır. E-posta da hatırlanır; çıkıştan sonra hazır gelir.
     işaretsiz  -> oturum GEÇİCİ depoda (sessionStorage): yalnızca o sekme açıkken
                   durur, tarayıcı kapanınca silinir. Ortak bilgisayarlar için.
   Oturum hiçbir zaman iki depoda birden durmaz.

   Parametreler testte sahteleriyle değiştirilebilsin diye dışarıdan verilir:
     depolama (localStorage), istek (fetch), simdi (saat),
     geciciDepolama (sessionStorage; verilmezse "beni hatırla" hep açık sayılır)
   ========================================================================== */

const OTURUM_ANAHTARI = "takim-asistani:oturum";
// Hatırlanan e-posta (yalnızca "beni hatırla" işaretliyken; şifre ASLA saklanmaz)
const EPOSTA_ANAHTARI = "takim-asistani:hatirlanan-eposta";
const JETON_PAYI_MS = 60 * 1000; // bitmesine 1 dakikadan az kaldıysa yenile

// Supabase'in İngilizce hata mesajlarının Türkçeleri
const OTURUM_HATALARI = {
  "Invalid login credentials": "E-posta ya da şifre hatalı.",
  "Email not confirmed": "E-posta adresin henüz onaylanmamış. Gelen kutundaki onay bağlantısına tıkla.",
  "User already registered": "Bu e-posta ile zaten bir hesap var. Giriş yapmayı dene.",
};

// Kayıt kapısı (schema.sql > kayit_kapisi) hesabı reddedince gelen mesajlar.
// Gerçek Supabase'de denendi: tetikleyicinin kendi mesajı döner
// ({"code":"P0001","message":"KAYIT_DAVETLI_DEGIL"}). Bazı sürümler bunun
// yerine genel "Database error saving new user" mesajını döndürebilir.
const DAVETSIZ_KAYIT = "Bu uygulamada kayıt şu an yalnızca davetle. Hesap açabilmen için bir takım ya da şirket " +
  "yöneticisinin seni e-postanla davet etmesi gerekir (Ayarlar > Kişi davet et).";
OTURUM_HATALARI["KAYIT_DAVETLI_DEGIL"] = DAVETSIZ_KAYIT;
OTURUM_HATALARI["Database error saving new user"] = DAVETSIZ_KAYIT;

// Kurum ve davet işlemlerinin mesajları (schema.sql > 13. bölüm)
OTURUM_HATALARI["KOD_KAPALI"] = "Bu takımda davet koduyla katılım kapalı. Yöneticiden seni e-postanla davet etmesini iste.";
OTURUM_HATALARI["Davet kodu geçersiz"] = "Davet kodu geçersiz. Kod yenilenmiş olabilir; yöneticiden güncel kodu iste.";
OTURUM_HATALARI["DAVET_YOK"] = "Bu davet artık geçerli değil (geri alınmış ya da zaten katılmışsın).";
OTURUM_HATALARI["YETKI_YOK"] = "Bunun için takım yöneticisi olmalısın.";
// İki adımlı giriş (schema.sql > 20. bölüm; kodu Supabase Auth doğrular)
OTURUM_HATALARI["IKINCI_ADIM"] = "Bu hesapta iki adımlı giriş açık. Devam etmek için kodu gir.";
OTURUM_HATALARI["Invalid TOTP code entered"] = "Kod hatalı ya da süresi geçti. Uygulamada o an görünen kodu yaz.";
OTURUM_HATALARI["MFA enroll is disabled for TOTP"] = "İki adımlı giriş bu kurulumda kapalı (Supabase > Authentication > Multi-Factor).";
OTURUM_HATALARI["AAL2 session is required to update email or password when MFA is enabled."] = OTURUM_HATALARI["IKINCI_ADIM"];
// Hesabımı sil (schema.sql > 21. bölüm)
OTURUM_HATALARI["TAZE_GIRIS"] = "Güvenlik için şifreni yeniden yazman gerekiyor.";
OTURUM_HATALARI["TEK_YONETICI"] = "Bir ekibin tek yöneticisi sensin. Önce birini yönetici yap ya da ekibi sil.";
OTURUM_HATALARI["TEK_KURULUM_YONETICISI"] = "Bu kurulumun tek yöneticisi sensin; hesabın silinemez.";
OTURUM_HATALARI["TAKIMLAR_DEGISTI"] = "Ekiplerin bu sırada değişti. Pencereyi kapatıp yeniden aç.";
// İşlem geçmişi (schema.sql > 14. bölüm)
OTURUM_HATALARI["GERI_ALINAMAZ"] = "Bu işlem geri alınamaz (yalnızca silinen kayıtlar geri getirilir).";
OTURUM_HATALARI["ZATEN_GERI_ALINDI"] = "Bu kayıt zaten geri getirilmiş.";
OTURUM_HATALARI["KAYIT_ZATEN_VAR"] = "Aynı kayıt yeniden eklenmiş; ikinci kez getirilemez.";
OTURUM_HATALARI["UYE_YOK"] = "Bu kişi kadroda yok; listeyi yenileyip yeniden seç.";
OTURUM_HATALARI["KAYIT_YOK"] = "Bu kayıt silinmiş; yorum eklenemedi.";

// Şifre işlemlerinin hata mesajları
OTURUM_HATALARI["New password should be different from the old password."] = "Yeni şifre eskisiyle aynı olamaz.";
OTURUM_HATALARI["email rate limit exceeded"] = "Kısa sürede çok fazla e-posta istendi. Biraz bekleyip yeniden dene.";
OTURUM_HATALARI["Email link is invalid or has expired"] =
  "Bağlantının süresi dolmuş ya da daha önce kullanılmış. Giriş ekranından yeni bir sıfırlama bağlantısı iste.";

// Dosya ekleri (schema.sql > 17. bölüm)
OTURUM_HATALARI["DOSYA_YOK"] = "Dosya yüklenemedi; yeniden dene.";
OTURUM_HATALARI["EK_YOLU_GECERSIZ"] = "Dosya bu kayda bağlanamadı.";

// Başvuru formu (schema.sql > 18. bölüm)
OTURUM_HATALARI["FORM_YOK"] = "Önce başvuru formunu kaydet.";
OTURUM_HATALARI["BASVURU_KARAR"] = "Geçersiz karar.";
OTURUM_HATALARI["KENDI_TALEBIN"] = "Kendi talebine karar veremezsin.";
OTURUM_HATALARI["TALEP_KAPANDI"] = "Bu talep zaten sonuçlanmış. Pencereyi kapatıp listeye yeniden bak.";
OTURUM_HATALARI["TALEP_DEGISTI"] = "Talep, sen baktıktan sonra değiştirildi. Pencereyi kapatıp güncel hâline yeniden bak.";
OTURUM_HATALARI["IZIN_TARIHI"] = "İzin tarihleri geçersiz: son gün ilk günden önce olamaz, izin en çok bir yıl olabilir.";
OTURUM_HATALARI["IZIN_CAKISIYOR"] = "Bu kişinin aynı günlerde onaylı başka bir izni var.";
OTURUM_HATALARI["IZIN_BASLADI"] = "Başlamış izni kendin iptal edemezsin; onay yetkisi olan birine söyle.";
OTURUM_HATALARI["NEDEN_GEREKLI"] = "Reddederken neden yazmalısın.";

// Storage'ın hata mesajları (yükleme / indirme / silme)
function depoHatasiCevir(ham, durumKodu) {
  if (/Bucket not found/i.test(ham)) return "Dosya alanı kurulmamış: Supabase'de supabase/guncelleme-ekler.sql çalıştırılmalı.";
  if (/maximum allowed size|Payload too large/i.test(ham) || durumKodu === 413) return "Dosya çok büyük (en çok 10 MB).";
  if (/mime type|invalid_mime_type/i.test(ham) || durumKodu === 415) return "Bu dosya türü eklenemez.";
  if (/row-level security|Unauthorized/i.test(ham) || durumKodu === 403) return "Bu kayda dosya ekleme ya da açma yetkin yok.";
  if (/not found|Object not found/i.test(ham) || durumKodu === 404) return "Dosya bulunamadı (silinmiş olabilir).";
  if (/already exists/i.test(ham) || durumKodu === 409) return "Aynı adla bir dosya zaten var; yeniden dene.";
  return hataMesajiCevir(ham);
}

// Supabase'in metni sayı içeren mesajları (tam eşleşme yerine kalıpla çevrilir)
function hataMesajiCevir(ham) {
  if (OTURUM_HATALARI[ham]) return OTURUM_HATALARI[ham];
  const bekle = /only request this after (\d+) seconds/.exec(ham);
  if (bekle) return "Güvenlik için yeni bağlantıyı " + bekle[1] + " saniye sonra isteyebilirsin.";
  return ham;
}

/* E-postadaki bağlantıdan dönüş: Supabase kullanıcıyı siteye şu ekle geri yollar:
     #access_token=...&refresh_token=...&expires_in=3600&type=recovery   (şifre sıfırlama)
     #access_token=...&type=signup                                        (kayıt onayı)
     #error=access_denied&error_code=otp_expired&error_description=...    (süresi dolmuş)
   Uygulamanın kendi ekran adresleri ("#gorevler") bu kalıba uymaz; null döner. */
function adresEkiniCoz(ek) {
  const metin = String(ek || "").replace(/^#/, "");
  if (!/(^|&)(access_token|error_description|error_code)=/.test(metin)) return null;
  const p = new URLSearchParams(metin);
  if (p.get("error") || p.get("error_code") || p.get("error_description")) {
    const kod = p.get("error_code") || "";
    const aciklama = (p.get("error_description") || "").replace(/\+/g, " ");
    const hata = kod === "otp_expired" ? OTURUM_HATALARI["Email link is invalid or has expired"] : hataMesajiCevir(aciklama || "Bağlantı geçersiz.");
    return { hata };
  }
  const sure = Number(p.get("expires_in"));
  if (!p.get("access_token") || !p.get("refresh_token") || !(sure > 0)) return { hata: "Bağlantı eksik ya da bozuk. Yeni bir bağlantı iste." };
  return { access_token: p.get("access_token"), refresh_token: p.get("refresh_token"), expires_in: sure, tur: p.get("type") || "" };
}

// Oturum hangi adımla açıldı? Jetonun içindeki "aal": "aal1" yalnızca şifre, "aal2" kod da girildi
function jetonAdimi(jeton) {
  try {
    const parca = String(jeton).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(parca)).aal || "aal1";
  } catch (hata) {
    return "aal1";
  }
}

// Kullanıcının doğrulanmış kod uygulaması (factor) varsa kimliği, yoksa null
function dogrulanmisFaktor(kullanici) {
  const f = ((kullanici && kullanici.factors) || []).find((x) => x.status === "verified" && x.factor_type === "totp");
  return f ? f.id : null;
}

// Davet listesine eklenecek e-posta: küçük harf, boşluksuz, "@" ve nokta içeren
function davetEpostasi(metin) {
  const eposta = String(metin || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(eposta) && eposta.length <= 254 ? eposta : null;
}

function oturumOlustur(url, anahtar, depolama, istek = (...args) => fetch(...args), simdi = () => Date.now(), geciciDepolama = null) {
  const taban = url.replace(/\/+$/, "");

  function oku(yer) {
    try {
      return JSON.parse(yer.getItem(OTURUM_ANAHTARI) || "null");
    } catch (hata) {
      return null; // bozuk kayıt: yokmuş gibi davran
    }
  }

  // Kayıtlı oturum: { access_token, refresh_token, bitis (ms), email, faktor } ya da null.
  // faktor: iki adımlı giriş açıksa kod uygulamasının kimliği.
  // Önce kalıcı depoya, yoksa geçici depoya bakılır.
  let oturum = oku(depolama);
  let yer = depolama; // oturumun durduğu depo; jeton yenilenince de aynı yere yazılır
  if (!oturum && geciciDepolama) {
    oturum = oku(geciciDepolama);
    if (oturum) yer = geciciDepolama;
  }

  // Aynı anda birden fazla yenileme isteği gitmesin diye süren isteği saklarız.
  let yenilemeSozu = null;

  function sakla(cevap) {
    oturum = {
      access_token: cevap.access_token,
      refresh_token: cevap.refresh_token,
      bitis: simdi() + cevap.expires_in * 1000,
      email: cevap.user && cevap.user.email ? cevap.user.email : (oturum ? oturum.email : ""),
      faktor: cevap.user ? dogrulanmisFaktor(cevap.user) : (oturum && oturum.faktor) || null,
    };
    yer.setItem(OTURUM_ANAHTARI, JSON.stringify(oturum));
  }

  function faktorYaz(faktor) {
    oturum.faktor = faktor;
    yer.setItem(OTURUM_ANAHTARI, JSON.stringify(oturum));
  }

  // Giriş/kayıt öncesi: oturum nereye yazılacak? E-posta hatırlansın mı?
  function yeriSec(hatirla, email) {
    yer = hatirla || !geciciDepolama ? depolama : geciciDepolama;
    // Diğer depoda eski bir oturum kalmasın (iki yerde birden durmasın)
    const diger = yer === depolama ? geciciDepolama : depolama;
    if (diger) diger.removeItem(OTURUM_ANAHTARI);
    if (hatirla) depolama.setItem(EPOSTA_ANAHTARI, email);
    else depolama.removeItem(EPOSTA_ANAHTARI);
  }

  function temizle() {
    oturum = null;
    depolama.removeItem(OTURUM_ANAHTARI);
    if (geciciDepolama) geciciDepolama.removeItem(OTURUM_ANAHTARI);
  }

  // yontem: "POST" (varsayılan), "PUT", "PATCH", "GET" ya da "DELETE". GET/DELETE'te gövde gönderilmez.
  async function gonder(yol, govde, jeton, yontem = "POST") {
    const yanit = await istek(taban + yol, {
      method: yontem,
      headers: {
        apikey: anahtar,
        Authorization: "Bearer " + (jeton || anahtar),
        "Content-Type": "application/json",
        // Tabloya yazarken eklenen satırı geri isteme (rpc ve auth adreslerinde etkisiz bırakılır)
        ...(yol.startsWith("/rest/v1/") && !yol.startsWith("/rest/v1/rpc/") ? { Prefer: "return=minimal" } : {}),
      },
      body: yontem === "POST" || yontem === "PUT" || yontem === "PATCH" ? JSON.stringify(govde || {}) : undefined,
    });
    // Çıkış, silme gibi istekler gövdesiz (204/201) dönebilir
    const cevap = yanit.status === 204 ? null : await yanit.json().catch(() => null);
    if (!yanit.ok) {
      const ham = (cevap && (cevap.msg || cevap.error_description || cevap.message)) || ("Hata " + yanit.status);
      // Aynı e-posta ikinci kez eklenince veritabanı "duplicate key" der
      if (cevap && cevap.code === "23505") throw new Error("Bu e-posta zaten davet edilmiş.");
      throw new Error(hataMesajiCevir(ham));
    }
    return cevap;
  }

  async function jetonuYenile() {
    try {
      sakla(await gonder("/auth/v1/token?grant_type=refresh_token", { refresh_token: oturum.refresh_token }));
    } catch (hata) {
      // Yenileme jetonu da geçersiz: oturum bitti, yeniden giriş gerekir.
      temizle();
      throw new Error("Oturumun süresi doldu. Lütfen yeniden giriş yap.");
    }
  }

  return {
    // Giriş yapan kullanıcı ({ email }) ya da null
    kullanici() {
      return oturum ? { email: oturum.email } : null;
    },

    // "Beni hatırla" işaretli miydi? (Giriş ekranı kutuyu buna göre çizer.)
    // Hatırlanan e-posta varsa onu da verir.
    hatirlananEposta() {
      return depolama.getItem(EPOSTA_ANAHTARI) || "";
    },

    // hatirla: "Beni hatırla" kutusu (varsayılan: işaretli)
    async girisYap(email, sifre, hatirla = true) {
      const cevap = await gonder("/auth/v1/token?grant_type=password", { email: email, password: sifre });
      yeriSec(hatirla, email); // yalnızca giriş BAŞARILI olunca; hatalı denemede eski ayar bozulmasın
      sakla(cevap);
    },

    // Supabase'de "e-posta onayı" açıksa kayıt sonrası jeton gelmez;
    // kullanıcı önce e-postasındaki bağlantıya tıklamalıdır.
    async kayitOl(email, sifre, hatirla = true) {
      const cevap = await gonder("/auth/v1/signup", { email: email, password: sifre });
      if (cevap && cevap.access_token) {
        yeriSec(hatirla, email);
        sakla(cevap);
        return { girisYapildi: true };
      }
      return { girisYapildi: false };
    },

    /* ---- Şifre ---- */

    // "Şifremi unuttum": Supabase bu e-postaya bir sıfırlama bağlantısı yollar.
    // Güvenlik için e-posta kayıtlı olmasa da aynı cevabı verir (kimin kayıtlı
    // olduğu böylece sızmaz). donusAdresi: bağlantının açacağı sayfa; Supabase'in
    // izin listesinde değilse panelde ayarlı "Site URL" kullanılır.
    async sifreSifirlamaIste(email, donusAdresi) {
      const ek = donusAdresi ? "?redirect_to=" + encodeURIComponent(donusAdresi) : "";
      await gonder("/auth/v1/recover" + ek, { email: email });
    },

    // E-postadaki bağlantıyla dönüldüyse (adres eki, bkz. adresEkiniCoz) oturum açar.
    // Döner: null (ek yok) ya da { tur: "recovery" | "signup" | ... }.
    // Bu oturum GEÇİCİ depoya yazılır (bağlantı ortak bir bilgisayarda açılmış olabilir).
    async adrestenOturumAc(ek) {
      const cozulen = adresEkiniCoz(ek);
      if (!cozulen) return null;
      if (cozulen.hata) throw new Error(cozulen.hata);
      let kullanici;
      try {
        kullanici = await gonder("/auth/v1/user", null, cozulen.access_token, "GET");
      } catch (hata) {
        // Jeton geçersiz ya da süresi dolmuş: teknik mesaj yerine anlaşılır olanı
        throw new Error(OTURUM_HATALARI["Email link is invalid or has expired"]);
      }
      yer = geciciDepolama || depolama;
      const diger = yer === depolama ? geciciDepolama : depolama;
      if (diger) diger.removeItem(OTURUM_ANAHTARI);
      sakla({ ...cozulen, user: kullanici });
      return { tur: cozulen.tur };
    },

    // Giriş yapmış kullanıcının şifresini değiştirir (sıfırlama bağlantısından
    // gelindiğinde de bu kullanılır).
    async sifreDegistir(yeniSifre) {
      await gonder("/auth/v1/user", { password: yeniSifre }, await this.jeton(), "PUT");
    },

    /* ---- İki adımlı giriş (schema.sql > 20. bölüm; ekran: js/ekranlar/iki-adim.js) ---- */

    // Şifre girildi ama kod bekleniyor mu?
    ikinciAdimGerekli() {
      return Boolean(oturum && oturum.faktor && jetonAdimi(oturum.access_token) !== "aal2");
    },

    // İki adım başka bir cihazda açıldıysa bu oturum bunu veritabanının reddiyle öğrenir: sunucuya sor
    async ikinciAdimiTazele() {
      if (!oturum) return false;
      const kullanici = await gonder("/auth/v1/user", null, await this.jeton(), "GET");
      faktorYaz(dogrulanmisFaktor(kullanici));
      return this.ikinciAdimGerekli();
    },

    async ikiAdimDurumu() {
      const kalanKod = await gonder("/rest/v1/rpc/kurtarma_kodu_sayisi", {}, await this.jeton());
      const kullanici = await gonder("/auth/v1/user", null, await this.jeton(), "GET");
      return { acik: Boolean(dogrulanmisFaktor(kullanici)), kalanKod: Number(kalanKod) || 0 };
    },

    // Kurulumu başlatır; ilk kod doğrulanana kadar iki adım AÇILMAZ. Yarım kalmış eski kurulumlar silinir.
    async ikiAdimKur() {
      const kullanici = await gonder("/auth/v1/user", null, await this.jeton(), "GET");
      for (const f of (kullanici.factors || []).filter((x) => x.status !== "verified")) {
        await gonder("/auth/v1/factors/" + encodeURIComponent(f.id), null, await this.jeton(), "DELETE");
      }
      const f = await gonder("/auth/v1/factors", { factor_type: "totp", friendly_name: "Seyir", issuer: "Seyir" }, await this.jeton());
      return { id: f.id, gizli: f.totp.secret, adres: f.totp.uri };
    },

    // Doğru kodda Supabase yeni bir oturum (aal2) verir
    async koduDogrula(kod, faktor = oturum && oturum.faktor) {
      const yol = "/auth/v1/factors/" + encodeURIComponent(faktor);
      const soru = await gonder(yol + "/challenge", {}, await this.jeton());
      sakla(await gonder(yol + "/verify", { challenge_id: soru.id, code: String(kod).replace(/\s/g, "") }, await this.jeton()));
      faktorYaz(faktor);
    },

    async ikiAdimKapat(kod) {
      const faktor = oturum.faktor;
      await this.koduDogrula(kod);
      await gonder("/auth/v1/factors/" + encodeURIComponent(faktor), null, await this.jeton(), "DELETE");
      faktorYaz(null);
    },

    // 10 yeni kod; yalnızca bu cevapta görünür
    async kurtarmaKodlariUret() {
      return gonder("/rest/v1/rpc/kurtarma_kodlari_uret", {}, await this.jeton());
    },

    // Telefon kayıp: kod doğruysa iki adımlı giriş kapanır ve oturum açılır
    async kurtarmaKoduKullan(kod) {
      const sonuc = await gonder("/rest/v1/rpc/kurtarma_kodu_kullan", { kod }, await this.jeton());
      if (sonuc === "cok_deneme") throw new Error("Çok fazla yanlış deneme oldu. 15 dakika sonra yeniden dene.");
      if (sonuc !== "tamam") throw new Error("Kurtarma kodu hatalı ya da daha önce kullanılmış.");
      faktorYaz(null);
    },

    /* ---- Hesabım (schema.sql > 21. bölüm; ekran: js/ekranlar/hesap.js) ---- */

    ikiAdimAcik() {
      return Boolean(oturum && oturum.faktor);
    },

    async verilerim() {
      return gonder("/rest/v1/rpc/verilerim", {}, await this.jeton());
    },

    async hesapSilmeOzeti() {
      return gonder("/rest/v1/rpc/hesap_silme_ozeti", {}, await this.jeton());
    },

    // Şifreyi (iki adım açıksa kodu da) yeniden sorar; oturum aynı depoda kalır. Yanlışsa eski oturum durur.
    async yenidenGir(sifre, kod) {
      const cevap = await gonder("/auth/v1/token?grant_type=password", { email: oturum.email, password: sifre });
      sakla(cevap);
      if (this.ikinciAdimGerekli()) await this.koduDogrula(kod);
    },

    // onaylanan: kullanıcıya "silinecek" diye gösterilen takımlar
    async hesabimiSil(onaylanan) {
      await gonder("/rest/v1/rpc/hesabimi_sil", { silinecek_takimlar: onaylanan }, await this.jeton());
      temizle();
      depolama.removeItem(EPOSTA_ANAHTARI);
    },

    // Takımın buluttaki bütün dosyalarının yolu (sayfa sayfa)
    async takimDosyalari(takimId) {
      const yollar = [];
      for (let bas = 0; ; bas += 1000) {
        const sayfa = await gonder("/rest/v1/ekler?select=yol&takim_id=eq." + encodeURIComponent(takimId) +
          "&order=id.asc&limit=1000&offset=" + bas, null, await this.jeton(), "GET") || [];
        yollar.push(...sayfa.map((e) => e.yol));
        if (sayfa.length < 1000) return yollar;
      }
    },

    async cikisYap() {
      try {
        if (oturum) await gonder("/auth/v1/logout", {}, oturum.access_token);
      } catch (hata) {
        // Sunucuya ulaşılamasa da bu cihazdaki oturumu kapat
      } finally {
        temizle();
      }
    },

    // Geçerli jetonu verir; süresi dolmak üzereyse önce yeniler.
    async jeton() {
      if (!oturum) throw new Error("Giriş yapılmamış.");
      if (oturum.bitis - JETON_PAYI_MS < simdi()) {
        if (!yenilemeSozu) {
          yenilemeSozu = jetonuYenile().finally(() => { yenilemeSozu = null; });
        }
        await yenilemeSozu;
      }
      return oturum.access_token;
    },

    // Davet koduyla bir takıma katılır; takımın kimliğini döner.
    // Veritabanındaki takima_katil fonksiyonunu çağırır (schema.sql).
    async takimaKatil(kod) {
      return gonder("/rest/v1/rpc/takima_katil", { kod: kod.trim() }, await this.jeton());
    },

    /* ---- Erişim: rol ve davet listesi (schema.sql > bölüm 5) ----
       Bu istekleri veritabanı da denetler: yönetici olmayan biri listeyi
       okumaya ya da yazmaya çalışırsa boş liste / hata döner (RLS). */

    // "yonetici" ya da "uye"
    async rolum() {
      return (await gonder("/rest/v1/rpc/rolum", {}, await this.jeton())) || "uye";
    },

    async davetleriListele() {
      return (await gonder("/rest/v1/izinli_epostalar?select=eposta,takim_id,kullanildi,olusturma&order=olusturma.desc",
        null, await this.jeton(), "GET")) || [];
    },

    // takimId verilirse davetli, hesabını açınca o takıma kendiliğinden üye olur
    async davetEkle(eposta, takimId) {
      const temiz = davetEpostasi(eposta);
      if (!temiz) throw new Error("Geçerli bir e-posta adresi yaz.");
      await gonder("/rest/v1/izinli_epostalar", { eposta: temiz, takim_id: takimId || null }, await this.jeton());
      return temiz;
    },

    async davetSil(eposta) {
      await gonder("/rest/v1/izinli_epostalar?eposta=eq." + encodeURIComponent(eposta), null, await this.jeton(), "DELETE");
    },

    /* ---- Kayıt ayarı (yalnızca kurulum yöneticisi değiştirir; schema.sql > 13. bölüm) ---- */

    // { kayit_acik, takim_siniri }; güncelleme çalıştırılmamışsa hata verir
    async platformAyarlari() {
      const satirlar = await gonder("/rest/v1/platform_ayarlari?select=kayit_acik,takim_siniri", null, await this.jeton(), "GET");
      return (satirlar && satirlar[0]) || null;
    },

    async platformAyarla(degisiklik) {
      await gonder("/rest/v1/platform_ayarlari?id=eq.true", degisiklik, await this.jeton(), "PATCH");
    },

    /* ---- Kurumun kendi davetleri (schema.sql > 13. bölüm) ----
       Yönetici e-postayla davet eder; davetli giriş yapınca daveti görür ve katılır. */

    // Bana gelmiş davetler: [{ takim_id, takim_ad, yonetici, olusturma }]
    async davetlerim() {
      return (await gonder("/rest/v1/rpc/davetlerim", {}, await this.jeton())) || [];
    },

    async davetiKabulEt(takimId) {
      return gonder("/rest/v1/rpc/daveti_kabul_et", { hedef_takim: takimId }, await this.jeton());
    },

    async davetiReddet(takimId) {
      await gonder("/rest/v1/rpc/daveti_reddet", { hedef_takim: takimId }, await this.jeton());
    },

    // Yalnızca yönetici: takımın bekleyen davetleri
    async takimDavetleri(takimId) {
      return (await gonder("/rest/v1/takim_davetleri?select=eposta,yonetici,rol_idleri,olusturma&takim_id=eq." +
        encodeURIComponent(takimId) + "&order=olusturma.desc", null, await this.jeton(), "GET")) || [];
    },

    async takimDavetiEkle(takimId, eposta, yonetici, rolIdleri) {
      const temiz = davetEpostasi(eposta);
      if (!temiz) throw new Error("Geçerli bir e-posta adresi yaz.");
      await gonder("/rest/v1/takim_davetleri",
        { takim_id: takimId, eposta: temiz, yonetici: Boolean(yonetici), rol_idleri: rolIdleri || [] }, await this.jeton());
      return temiz;
    },

    async takimDavetiSil(takimId, eposta) {
      await gonder("/rest/v1/takim_davetleri?takim_id=eq." + encodeURIComponent(takimId) + "&eposta=eq." + encodeURIComponent(eposta),
        null, await this.jeton(), "DELETE");
    },

    // Yalnızca yönetici: yeni davet kodu (eskisi hemen geçersiz olur)
    async davetKodunuYenile(takimId) {
      return gonder("/rest/v1/rpc/davet_kodunu_yenile", { hedef_takim: takimId }, await this.jeton());
    },

    // Takımdan ayrıl: veritabanı yalnızca KENDİ üyeliğimi siler (kurucu ayrılamaz; schema.sql > 13. bölüm)
    async takimdanAyril(takimId) {
      await gonder("/rest/v1/takim_uyelikleri?takim_id=eq." + encodeURIComponent(takimId), null, await this.jeton(), "DELETE");
    },

    /* ---- İşlem geçmişi (schema.sql > 14. bölüm) ----
       Satırları veritabanı yazar; burada yalnızca okunur ve silinen kayıt geri getirilir. */

    // En yeniden eskiye; oncekiId verilirse ondan eskiler (sayfalama). Görülemeyen sekmeler gelmez.
    async islemGecmisi(takimId, oncekiId = null, adet = 100) {
      return (await gonder("/rest/v1/rpc/islem_gecmisi_listele",
        { hedef_takim: takimId, onceki_id: oncekiId, adet }, await this.jeton())) || [];
    },

    // Silinen kaydı geri getirir; kaydın kimliğini döner. Sekmede "düzenler" yetkisi gerekir.
    async geriAl(gecmisId) {
      return gonder("/rest/v1/rpc/geri_al", { gecmis_id: gecmisId }, await this.jeton());
    },

    /* ---- Anlık güncelleme ve bildirimler (schema.sql > 15. bölüm) ---- */

    // Son bildirimlerim (yalnızca kendiminkiler gelir; RLS)
    async bildirimler(adet = 50) {
      return (await gonder("/rest/v1/bildirimler?select=id,takim_id,tur,baslik,ekran,kayit_id,okundu,zaman&order=id.desc&limit=" +
        Math.max(1, Math.min(200, Number(adet) || 50)), null, await this.jeton(), "GET")) || [];
    },

    // idler verilmezse okunmamışların hepsi
    async bildirimleriOkundu(idler = null) {
      const suzgec = idler && idler.length ? "id=in.(" + idler.map(Number).filter(Number.isFinite).join(",") + ")" : "okundu=eq.false";
      await gonder("/rest/v1/bildirimler?" + suzgec, { okundu: true }, await this.jeton(), "PATCH");
    },

    // Bu takımda hangi kadro kişisine bağlıyım: { uye_id } (yalnızca kendi üyeliğim okunur)
    async uyeligim(takimId) {
      const satirlar = await gonder("/rest/v1/takim_uyelikleri?select=uye_id&takim_id=eq." + encodeURIComponent(takimId), null, await this.jeton(), "GET");
      return (satirlar && satirlar[0]) || null;
    },

    async kendimiBagla(takimId, uyeId) {
      await gonder("/rest/v1/rpc/kendimi_bagla", { hedef_takim: takimId, hedef_uye: uyeId || "" }, await this.jeton());
    },

    // Sayaçlar (anlık bağlantı yokken karşılaştırmak için): [{ tablo, sayac, son_kullanici }]
    async canliSinyaller(takimId) {
      return (await gonder("/rest/v1/canli_sinyal?select=tablo,sayac,son_kullanici&takim_id=eq." + encodeURIComponent(takimId),
        null, await this.jeton(), "GET")) || [];
    },

    /* ---- Telefona bildirim (schema.sql > 19b. bölüm) ---- */

    async pushAnahtari() {
      return (await gonder("/functions/v1/bildirim-gonder", null, await this.jeton(), "GET")).anahtar;
    },

    async pushAboneOl(uc, anahtarlar, dil, gunluk) {
      await gonder("/rest/v1/rpc/push_abone_ol", { p_uc: uc, p_p256dh: anahtarlar.p256dh, p_auth: anahtarlar.auth, p_dil: dil, p_gunluk: gunluk }, await this.jeton());
    },

    async pushAboneSil(uc) {
      await gonder("/rest/v1/rpc/push_abone_sil", { p_uc: uc }, await this.jeton());
    },

    // { gunluk } ya da null (bu cihaz kayıtlı değil)
    async pushDurumu(uc) {
      return await gonder("/rest/v1/rpc/push_durumu", { p_uc: uc }, await this.jeton());
    },

    // Kaç cihaza gitti; -1: çok sık denendi
    async pushDeneme() {
      return await gonder("/rest/v1/rpc/push_deneme", {}, await this.jeton());
    },

    /* ---- Yorumlar (schema.sql > 16. bölüm) ----
       Yazan, sekme ve geçerli bahsetmeleri veritabanı doldurur; burada gönderilenler yalnızca öneridir. */

    async yorumlar(takimId, tablo, kayitId) {
      return (await gonder("/rest/v1/yorumlar?select=id,yazan_id,yazan_uye_id,metin,bahsedilen,olusturma,duzenleme" +
        "&takim_id=eq." + encodeURIComponent(takimId) + "&tablo=eq." + encodeURIComponent(tablo) +
        "&kayit_id=eq." + encodeURIComponent(kayitId) + "&order=id.asc", null, await this.jeton(), "GET")) || [];
    },

    // Kart üstündeki sayılar için: [{ kayit_id }]
    async yorumKayitlari(takimId, tablo) {
      return (await gonder("/rest/v1/yorumlar?select=kayit_id&takim_id=eq." + encodeURIComponent(takimId) +
        "&tablo=eq." + encodeURIComponent(tablo) + "&limit=5000", null, await this.jeton(), "GET")) || [];
    },

    async yorumEkle(takimId, tablo, kayitId, metin, bahsedilen) {
      await gonder("/rest/v1/yorumlar", { takim_id: takimId, tablo, kayit_id: kayitId, metin, bahsedilen: bahsedilen || [] }, await this.jeton());
    },

    async yorumDuzenle(id, metin) {
      await gonder("/rest/v1/yorumlar?id=eq." + Number(id), { metin }, await this.jeton(), "PATCH");
    },

    async yorumSil(id) {
      await gonder("/rest/v1/yorumlar?id=eq." + Number(id), null, await this.jeton(), "DELETE");
    },

    /* ---- Dosya ekleri: Supabase Storage + ekler tablosu (schema.sql > 17. bölüm) ----
       Storage adresleri: yükle POST /storage/v1/object/ekler/<yol>, indir GET .../object/authenticated/ekler/<yol>,
       sil DELETE /storage/v1/object/ekler/<yol>. Erişimi Storage kuralları belirler (sekme yetkisi). */

    async depoIstegi(yontem, yol, govde, tur) {
      const yanit = await istek(taban + "/storage/v1/object/" + yol, {
        method: yontem,
        headers: {
          apikey: anahtar,
          Authorization: "Bearer " + (await this.jeton()),
          ...(govde ? { "Content-Type": tur || "application/octet-stream", "x-upsert": "false", "cache-control": "3600" } : {}),
        },
        body: govde || undefined,
      });
      if (!yanit.ok) {
        const cevap = await yanit.json().catch(() => null);
        const ham = (cevap && (cevap.message || cevap.error)) || "Hata " + yanit.status;
        throw new Error(depoHatasiCevir(ham, yanit.status));
      }
      return yanit;
    },

    async dosyaYukle(yol, dosya, tur) {
      await this.depoIstegi("POST", "ekler/" + yolKodla(yol), dosya, tur);
    },

    // Dosyanın kendisi (Blob); tarayıcıda URL.createObjectURL ile açılır
    async dosyaIndir(yol) {
      return (await this.depoIstegi("GET", "authenticated/ekler/" + yolKodla(yol))).blob();
    },

    async dosyaSil(yol) {
      await this.depoIstegi("DELETE", "ekler/" + yolKodla(yol));
    },

    async ekler(takimId, tablo, kayitId) {
      return (await gonder("/rest/v1/ekler?select=id,yol,ad,tur,boyut,yukleyen_id,yukleyen_uye_id,olusturma" +
        "&takim_id=eq." + encodeURIComponent(takimId) + "&tablo=eq." + encodeURIComponent(tablo) +
        "&kayit_id=eq." + encodeURIComponent(kayitId) + "&order=id.asc", null, await this.jeton(), "GET")) || [];
    },

    async ekKayitlari(takimId, tablo) {
      return (await gonder("/rest/v1/ekler?select=kayit_id&takim_id=eq." + encodeURIComponent(takimId) +
        "&tablo=eq." + encodeURIComponent(tablo) + "&limit=5000", null, await this.jeton(), "GET")) || [];
    },

    async ekKaydet(takimId, tablo, kayitId, yol, ad) {
      await gonder("/rest/v1/ekler", { takim_id: takimId, tablo, kayit_id: kayitId, yol, ad: String(ad).slice(0, 200) }, await this.jeton());
    },

    async ekKaydiSil(id) {
      await gonder("/rest/v1/ekler?id=eq." + Number(id), null, await this.jeton(), "DELETE");
    },

    /* ---- Başvuru formu (schema.sql > 18. bölüm) ----
       Yalnızca takım yöneticisi okur ve yazar (RLS). Formun kendisi giriş istemez: basvuru.html. */

    // Formun ayarı (yoksa null): { acik, anahtar, baslik, aciklama, alanlar, telefon_iste, gunluk_sinir }
    async basvuruFormu(takimId) {
      const satirlar = await gonder("/rest/v1/basvuru_formlari?select=acik,anahtar,baslik,aciklama,alanlar,telefon_iste,gunluk_sinir&takim_id=eq." +
        encodeURIComponent(takimId), null, await this.jeton(), "GET");
      return (satirlar && satirlar[0]) || null;
    },

    // Kaydeder (yoksa kurar); bağlantı anahtarını döner
    async basvuruFormunuKaydet(takimId, f) {
      return gonder("/rest/v1/rpc/basvuru_formunu_kaydet", {
        hedef_takim: takimId, f_acik: Boolean(f.acik), f_baslik: f.baslik || "", f_aciklama: f.aciklama || "",
        f_alanlar: f.alanlar || [], f_telefon_iste: Boolean(f.telefon_iste), f_gunluk_sinir: Number(f.gunluk_sinir) || 50,
      }, await this.jeton());
    },

    async basvuruAnahtariniYenile(takimId) {
      return gonder("/rest/v1/rpc/basvuru_anahtarini_yenile", { hedef_takim: takimId }, await this.jeton());
    },

    // En yeniden eskiye (en çok 1000)
    async basvurular(takimId) {
      return (await gonder("/rest/v1/basvurular?select=id,ad,eposta,telefon,okul,alan,mesaj,durum,yonetici_notu,karar_zamani,olusturma" +
        "&takim_id=eq." + encodeURIComponent(takimId) + "&order=id.desc&limit=1000", null, await this.jeton(), "GET")) || [];
    },

    // karar: bekliyor / kabul / red. Kabulde davetEt: e-posta takımın davet listesine (seçilen rollerle) eklenir.
    async basvuruKarari(id, karar, davetEt = false, rolIdleri = []) {
      await gonder("/rest/v1/rpc/basvuru_karari",
        { basvuru_id: Number(id), karar, davet_et: Boolean(davetEt), rol_idleri: rolIdleri || [] }, await this.jeton());
    },

    async basvuruNotu(id, not) {
      await gonder("/rest/v1/basvurular?id=eq." + Number(id), { yonetici_notu: String(not || "").slice(0, 1000) }, await this.jeton(), "PATCH");
    },

    // Süresi dolan başvuru, iz ve bildirimleri siler (saklama süreleri; schema.sql > basvuru_temizle)
    async basvuruTemizle() {
      await gonder("/rest/v1/rpc/basvuru_temizle", {}, await this.jeton());
    },

    async basvuruSil(id) {
      await gonder("/rest/v1/basvurular?id=eq." + Number(id), null, await this.jeton(), "DELETE");
    },

    /* ---- Talepler (schema.sql > 19. bölüm) ----
       Karar yalnızca bu fonksiyonla verilir. gorulenSurum: ekranda görülen hâl; o arada değiştiyse TALEP_DEGISTI. */
    async talepKarari(id, karar, not, gorulenSurum) {
      await gonder("/rest/v1/rpc/talep_karari",
        { talep_kimligi: id, karar, karar_aciklamasi: not || "", beklenen_surum: gorulenSurum }, await this.jeton());
    },

    async izinIptal(id) {
      await gonder("/rest/v1/rpc/izin_iptal", { talep_kimligi: id }, await this.jeton());
    },
    async talepGeriCek(id) {
      await gonder("/rest/v1/rpc/talep_geri_cek", { talep_kimligi: id }, await this.jeton());
    },

    /* ---- Roller ve yetkiler (schema.sql > 8. bölüm) ----
       Asıl denetim veritabanındadır: yönetici olmayan biri çağırırsa YETKI_YOK hatası döner. */

    // { yonetici, rol_idleri } — ekranın ne göstereceği js/yetki.js > yetkilerimiHesapla ile hesaplanır
    async yetkilerim(takimId) {
      return gonder("/rest/v1/rpc/yetkilerim", { hedef_takim: takimId }, await this.jeton());
    },

    // Yalnızca yönetici: takımdaki hesaplar [{ kullanici_id, eposta, yonetici, kurucu, rol_idleri }]
    async takimHesaplari(takimId) {
      return (await gonder("/rest/v1/rpc/takim_hesaplari", { hedef_takim: takimId }, await this.jeton())) || [];
    },

    async uyelikGuncelle(takimId, kullaniciId, yonetici, rolIdleri) {
      await gonder("/rest/v1/rpc/uyelik_guncelle",
        { hedef_takim: takimId, hedef_kullanici: kullaniciId, yeni_yonetici: Boolean(yonetici), yeni_roller: rolIdleri || [] },
        await this.jeton());
    },

    async uyeligiKaldir(takimId, kullaniciId) {
      await gonder("/rest/v1/rpc/uyeligi_kaldir", { hedef_takim: takimId, hedef_kullanici: kullaniciId }, await this.jeton());
    },
  };
}

if (typeof module !== "undefined") {
  module.exports = { oturumOlustur, OTURUM_ANAHTARI, EPOSTA_ANAHTARI, davetEpostasi, adresEkiniCoz, jetonAdimi };
}
