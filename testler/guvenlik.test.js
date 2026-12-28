// Güvenlik ve kişisel veri denetimleri.  npm test
//
// 1) supabase/schema.sql METİN olarak okunur ve kurallar denetlenir. Gerçek bir
//    veritabanında çalıştırmak değildir (bunun için SUPABASE_KURULUM.md >
//    "Güvenliği dene"), ama en sık yapılan hatayı yakalar: yeni bir tablo
//    eklenip RLS'in ya da ziyaretçi yasağının unutulması.
// 2) Depodaki dosyalarda gerçek görünen bir telefon numarası var mı?
//    Demo ve testlerde yalnızca kullanılmayan "0500 000 00 xx" aralığı serbest.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const KOK = path.join(__dirname, "..");
const sema = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8")
  .replace(/--.*$/gm, ""); // yorumları at: yalnızca gerçek komutlar sayılsın
const { KOLEKSIYONLAR } = require("../js/veri.js");
Object.assign(global, require("../js/mantik.js"));
const { YEDEK_SEMASI } = require("../js/yedek.js");

const tablolar = [...sema.matchAll(/create table if not exists (\w+)\s*\(([\s\S]*?)\n\);/g)]
  .map((e) => ({ ad: e[1], govde: e[2] }));

test("şema: uygulamanın her koleksiyonu için tablo var ve sütunlar yedek şemasıyla aynı", () => {
  for (const koleksiyon of KOLEKSIYONLAR) {
    const tablo = tablolar.find((t) => t.ad === koleksiyon);
    assert.ok(tablo, koleksiyon + " tablosu yok");
    for (const alan of Object.keys(YEDEK_SEMASI[koleksiyon])) {
      // Sütun ya tablonun tanımında ya da sonradan "alter table ... add column" ile eklenmiş olmalı
      const tanimda = new RegExp("^\\s*" + alan + "\\s", "m").test(tablo.govde);
      const sonradan = new RegExp("alter table " + koleksiyon + " add column if not exists " + alan + "\\s").test(sema);
      assert.ok(tanimda || sonradan, koleksiyon + "." + alan + " sütunu yok");
    }
  }
});

test("şema: HER tabloda RLS açık, en az bir kural var, ziyaretçiye (anon) kapalı", () => {
  assert.ok(tablolar.length >= 13, "tablo sayısı beklenenden az: " + tablolar.length);
  // "revoke all on a, b, c from anon" komutlarındaki tablo adları
  const anonaKapali = new Set([...sema.matchAll(/revoke all on ([\w,\s]+?) from anon/g)]
    .flatMap((e) => e[1].split(",").map((ad) => ad.trim())));
  for (const { ad } of tablolar) {
    assert.match(sema, new RegExp("alter table " + ad + "\\s+enable row level security"), ad + ": RLS açılmamış");
    // Kural ya doğrudan yazılır ya da 8. bölümdeki döngüde (tablo, sekme) eşlemesiyle kurulur
    const kuralVar = new RegExp("create policy \\w+ on " + ad + "\\s").test(sema) || sema.includes("('" + ad + "', '");
    assert.ok(kuralVar, ad + ": hiç kural yok (RLS açık + kural yok = kimse göremez; büyük olasılıkla unutuldu)");
    assert.ok(anonaKapali.has(ad), ad + ": ziyaretçiden (anon) yetki geri alınmamış");
  }
});

// Tek istisna: herkese açık başvuru formunun iki fonksiyonu (18. bölüm; aşağıdaki "başvuru formu" testinde ayrıca denetlenir)
const ZIYARETCI_ISTISNALARI = [
  "grant execute on function basvuru_formu(text) to anon, authenticated;",
  "grant execute on function basvuru_gonder(text, text, text, text, text, text, text, boolean, text) to anon, authenticated;",
  // İki adımlı girişin kapısı her REST isteğinden önce, ziyaretçininkinde de çalışır; veri döndürmez (20. bölüm)
  "grant execute on function istek_kapisi() to anon, authenticated;",
];

test("şema: hiçbir kural ve yetki ziyaretçiye (anon / public) verilmez (başvuru formunun iki fonksiyonu dışında)", () => {
  const kalan = ZIYARETCI_ISTISNALARI.reduce((metin, satir) => {
    assert.ok(metin.includes(satir), "istisna şemada yok: " + satir);
    return metin.split(satir).join("");
  }, sema);
  assert.doesNotMatch(kalan, /create policy[^;]*\bto\s+(anon|public)\b/i);
  assert.doesNotMatch(kalan, /grant[^;]*\bto\s+(anon|public)\b/i);
  // Yeni eklenecek tablolar da kapalı başlasın
  assert.match(sema, /alter default privileges in schema public revoke all on tables from anon/);
});

test("şema: kayıt yalnızca davetle — auth.users tetikleyicileri ve ilk hesabın yönetici olması", () => {
  assert.match(sema, /create trigger kayit_kapisi\s+before insert on auth\.users/);
  assert.match(sema, /create trigger yeni_hesap\s+after insert on auth\.users/);
  // kayıt kapısı: hiç profil yoksa geçir, davet listesindeyse geçir, değilse hata
  const kapi = sema.match(/function kayit_kapisi\(\)[\s\S]*?\$\$;/)[0];
  assert.match(kapi, /not exists \(select 1 from profiller\)/);
  assert.match(kapi, /from izinli_epostalar where eposta = lower\(new\.email\)/);
  assert.match(kapi, /raise exception/);
  assert.match(sema, /case when exists \(select 1 from profiller\) then 'uye' else 'yonetici' end/);
  // davet listesini yalnızca yönetici görür/yazar
  assert.match(sema, /create policy davet_yonetici on izinli_epostalar for all to authenticated\s+using \(yonetici_mi\(\)\) with check \(yonetici_mi\(\)\)/);
  // tetikleyici fonksiyonları dışarıdan çağrılamaz
  assert.match(sema, /revoke all on function kayit_kapisi\(\) from public, anon, authenticated/);
  assert.match(sema, /revoke all on function yeni_hesap\(\) from public, anon, authenticated/);
});

test("şema: takıma bağlı her tablo sekme yetkisine bağlı (okumak görür, yazmak düzenler; takım dışına kapalı)", () => {
  const dongu = sema.slice(sema.indexOf("for esleme in"), sema.indexOf("end loop;", sema.indexOf("for esleme in")));
  for (const { ad, govde } of tablolar) {
    // takim_uyelikleri: "yalnızca kendi üyeliğim"; takim_rolleri: okumak üye, yazmak yönetici (ayrı kurallar)
    // takim_davetleri: yalnızca takım yöneticisi (13. bölüm, aşağıdaki testte)
    if (ad === "takim_uyelikleri" || ad === "takim_rolleri" || ad === "takim_davetleri" || ad === "islem_gecmisi" || ad === "canli_sinyal" || ad === "bildirimler" || ad === "yorumlar" || ad === "ekler" || ad === "basvurular" || ad === "basvuru_izleri" || ad === "talepler" || ad === "proje_butceleri" || ad === "izin_gunleri") continue;
    if (!/^\s*takim_id\s+text not null/m.test(govde)) continue;
    // Ya 8. bölümdeki döngüde ya da kendi bloğunda açık kurallarla (ör. paydaslar, 9. bölüm)
    if (new RegExp("\\('" + ad + "', '\\w+'\\)").test(dongu)) continue;
    const s = "yetki_seviyesi\\(takim_id, '\\w+'\\)";
    assert.match(sema, new RegExp("create policy \\w+ on " + ad + " for select to authenticated\\s+using \\(" + s + " >= 1\\)"), ad + ": okuma kuralı yetkiye bağlı değil");
    assert.match(sema, new RegExp("create policy \\w+ on " + ad + " for insert to authenticated\\s+with check \\(" + s + " >= 2\\)"), ad + ": ekleme");
    assert.match(sema, new RegExp("create policy \\w+ on " + ad + " for update to authenticated\\s+using \\(" + s + " >= 2\\) with check \\(" + s + " >= 2\\)"), ad + ": güncelleme");
    assert.match(sema, new RegExp("create policy \\w+ on " + ad + " for delete to authenticated\\s+using \\(" + s + " >= 2\\)"), ad + ": silme");
  }
  // Döngü dört işlemin dördüne de kural koyar; yazma işlemleri "düzenler" (2) ister
  assert.match(dongu, /for select to authenticated using \(yetki_seviyesi\(takim_id, %L\) >= 1\)/);
  assert.match(dongu, /for insert to authenticated with check \(yetki_seviyesi\(takim_id, %L\) >= 2\)/);
  assert.match(dongu, /for update to authenticated using \(yetki_seviyesi\(takim_id, %L\) >= 2\) with check \(yetki_seviyesi\(takim_id, %L\) >= 2\)/);
  assert.match(dongu, /for delete to authenticated using \(yetki_seviyesi\(takim_id, %L\) >= 2\)/);
  // Seviye fonksiyonu takım üyesi olmayana 0 verir; rolleri yalnızca yönetici yazar
  assert.match(sema, /function yetki_seviyesi[\s\S]*?if not found then return 0; end if;/);
  assert.match(sema, /create policy roller_yonet on takim_rolleri for all to authenticated\s+using \(takim_yoneticisi_mi\(takim_id\)\) with check \(takim_yoneticisi_mi\(takim_id\)\)/);
});

/* ---------- Kişisel veri ---------- */

// Depodaki metin dosyaları (referans/, .git, çıktılar ve resimler hariç)
function metinDosyalari(klasor = KOK) {
  const atla = new Set([".git", "node_modules", "referans", "cikti", ".claude", "tanitim"]); // tanitim: derleme çıktısı
  const sonuc = [];
  for (const oge of fs.readdirSync(klasor, { withFileTypes: true })) {
    if (atla.has(oge.name)) continue;
    const yol = path.join(klasor, oge.name);
    if (oge.isDirectory()) sonuc.push(...metinDosyalari(yol));
    else if (/\.(js|html|css|md|sql|json|toml|txt|example)$/.test(oge.name) || oge.name.startsWith(".env")) sonuc.push(yol);
  }
  return sonuc;
}

test("şema: her koleksiyonda 'surum' sütunu ve onu artıran tetikleyici var (çakışma denetimi)", () => {
  assert.match(sema, /create or replace function surum_artir\(\)/);
  assert.match(sema, /new\.surum := coalesce\(old\.surum, 0\) \+ 1/);
  assert.match(sema, /add column if not exists surum integer not null default 1/);
  assert.match(sema, /create trigger surum_artir before update on %I/);
  // Döngüdeki tablo listesi, uygulamanın koleksiyon listesiyle aynı olmalı
  const liste = /foreach tablo in array array\[([^\]]+)\]/.exec(sema);
  assert.ok(liste, "tablo listesi bulunamadı");
  const tablolar = liste[1].match(/'([a-z_]+)'/g).map((t) => t.slice(1, -1)).sort();
  // Sonradan gelen tablolar (takim_rolleri, paydaslar...) sürüm sütununu ve tetikleyicisini kendi bloğunda kurar
  const kendiBlogunda = KOLEKSIYONLAR.filter((k) => new RegExp("create trigger surum_artir before update on " + k + " ").test(sema));
  assert.deepEqual(tablolar, KOLEKSIYONLAR.filter((k) => !kendiBlogunda.includes(k)).sort());
  for (const k of kendiBlogunda) {
    assert.match(sema, new RegExp("create table if not exists " + k + " \\([\\s\\S]*?surum\\s+integer not null default 1"), k + ": surum sütunu yok");
  }
  // Ayrı güncelleme dosyası da aynı komutları içersin
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-surum.sql"), "utf8");
  // (sema'dan yorumlar atılmıştır; dosyayı da aynı biçimde karşılaştır)
  const komutlar = (metin) => metin.replace(/--.*$/gm, "").replace(/\s+/g, " ").trim();
  const fonksiyonVeDongu = /create or replace function surum_artir[\s\S]*?end\s*\$\$;/.exec(sema)[0];
  assert.ok(komutlar(guncelleme).includes(komutlar(fonksiyonVeDongu)), "guncelleme-surum.sql, schema.sql ile aynı değil");
});

test("kişisel veri: depoda gerçek görünen cep telefonu numarası yok (yalnızca 0500 000 00 xx)", () => {
  // 5XX XXX XX XX biçiminde, önünde 0 / 90 / +90 olabilen numaralar
  const desen = /(?<![\d])(?:\+?90|0)?[\s(]*5\d{2}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?![\d])/g;
  const bulunan = [];
  for (const dosya of metinDosyalari()) {
    for (const eslesme of fs.readFileSync(dosya, "utf8").matchAll(desen)) {
      const rakam = eslesme[0].replace(/\D/g, "").replace(/^(90|0)/, "");
      if (!rakam.startsWith("500000")) bulunan.push(path.relative(KOK, dosya) + ": " + eslesme[0]);
    }
  }
  assert.deepEqual(bulunan, []);
});

test("kişisel veri: referans dosyasındaki adlar ve numaralar depoya girmemiş (dosya varsa)", (t) => {
  const referans = path.join(KOK, "referans/ROTA__SAS_Akademi___Kabul_Mesajlar_.html");
  if (!fs.existsSync(referans)) return t.skip("referans dosyası bu bilgisayarda yok");
  const { htmlKisiDizisiOku } = require("../js/kisiler.js");
  const kisiler = htmlKisiDizisiOku(fs.readFileSync(referans, "utf8"));
  const bulunan = [];
  for (const dosya of metinDosyalari()) {
    const metin = fs.readFileSync(dosya, "utf8");
    for (const k of kisiler) {
      if (metin.includes(k.telefon) || metin.includes(k.telefon.slice(2)) || metin.includes(k.ad)) {
        bulunan.push(path.relative(KOK, dosya) + " (" + k.ad.length + " harflik bir ad / numara)"); // adı yazdırmıyoruz
      }
    }
  }
  assert.deepEqual(bulunan, []);
});

/* ---------- Yayın yapılandırması ---------- */

test("yayın: Netlify ve Vercel aynı güvenlik başlıklarını gönderir", () => {
  const netlify = fs.readFileSync(path.join(KOK, "netlify.toml"), "utf8");
  const vercel = JSON.parse(fs.readFileSync(path.join(KOK, "vercel.json"), "utf8"));
  const tumSayfalar = vercel.headers.find((h) => h.source === "/(.*)").headers;
  for (const { key, value } of tumSayfalar) {
    assert.ok(netlify.includes(key + ' = "' + value + '"'), key + " iki dosyada farklı");
  }
  assert.ok(tumSayfalar.some((h) => h.key === "Content-Security-Policy" && h.value.includes("script-src 'self'")));
  assert.ok(vercel.buildCommand.startsWith("node araclar/env-aktar.js"));
  assert.ok(netlify.includes('command = "' + vercel.buildCommand + '"'), "iki yayın aynı derleme komutunu çalıştırmalı");
});

test("yayın: sıkı güvenlik başlıkları (HSTS, yalıtım, CSP'de satır içi / eval betik yok)", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(KOK, "vercel.json"), "utf8"));
  const baslik = Object.fromEntries(vercel.headers.find((h) => h.source === "/(.*)").headers.map((h) => [h.key, h.value]));
  assert.match(baslik["Strict-Transport-Security"], /max-age=(\d+)/);
  assert.ok(Number(/max-age=(\d+)/.exec(baslik["Strict-Transport-Security"])[1]) >= 31536000, "HSTS en az bir yıl olmalı");
  assert.equal(baslik["Cross-Origin-Opener-Policy"], "same-origin");
  assert.equal(baslik["Cross-Origin-Resource-Policy"], "same-origin");
  assert.equal(baslik["X-Frame-Options"], "DENY");
  const csp = baslik["Content-Security-Policy"];
  const betik = /script-src ([^;]+)/.exec(csp)[1].trim();
  assert.equal(betik, "'self'", "betikler yalnızca kendi dosyalarımızdan: " + betik);
  assert.doesNotMatch(csp, /unsafe-eval|\*;|https?:\/\/\*[^.]/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /upgrade-insecure-requests/);
});

test("tanıtım sayfası: derlenmiş HTML'de satır içi betik yok, dışarıdan dosya çekilmiyor (derlendiyse)", (t) => {
  const dosya = path.join(KOK, "tanitim/index.html");
  if (!fs.existsSync(dosya)) return t.skip("tanıtım sayfası henüz derlenmemiş (npm --prefix tanitim-kaynak run build)");
  const html = fs.readFileSync(dosya, "utf8");
  for (const [, nitelik] of html.matchAll(/<script\b([^>]*)>/g)) {
    // Arama motorları için yapılandırılmış veri çalıştırılmaz; ona izin var
    if (/type="application\/ld\+json"/.test(nitelik)) continue;
    assert.match(nitelik, /\bsrc="\/tanitim\//, "satır içi ya da dış betik: <script" + nitelik + ">");
  }
  // Dışarıdan yüklenen dosya yok (canonical / og:url gibi adres bilgileri yükleme değildir)
  assert.doesNotMatch(html, /\bsrc="https?:\/\//, "dış adresten betik / görsel yükleniyor");
  assert.doesNotMatch(html, /<link\b[^>]*rel="(stylesheet|icon|preload|modulepreload)"[^>]*href="https?:\/\//, "dış adresten stil / yazı tipi yükleniyor");
});

test("yayın: ana sayfa tanıtım, uygulama /uygulama; eski /tanitim yönlenir; uygulama dizinlenmez", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(KOK, "vercel.json"), "utf8"));
  assert.equal(vercel.cleanUrls, true, "uygulama.html, /uygulama adresinden sunulmalı");
  for (const eski of ["/tanitim", "/tanitim/"]) {
    assert.ok(vercel.redirects.some((r) => r.source === eski && r.destination === "/" && r.permanent), eski);
  }
  // Ana sayfa: derleme, tanıtımın index.html'ini köke (tr) ve en/ altına (en) yazar (ikisi de depoya girmez)
  const paket = JSON.parse(fs.readFileSync(path.join(KOK, "tanitim-kaynak/package.json"), "utf8"));
  assert.match(paket.scripts.build, /node sayfalari-yaz\.cjs/);
  const yazici = fs.readFileSync(path.join(KOK, "tanitim-kaynak/sayfalari-yaz.cjs"), "utf8");
  assert.match(yazici, /"\.\.", "index\.html"/);
  assert.match(yazici, /"\.\.", "en", "index\.html"/);
  const yoksay = fs.readFileSync(path.join(KOK, ".gitignore"), "utf8");
  assert.match(yoksay, /^\/index\.html$/m);
  assert.match(yoksay, /^\/en\/$/m);
  const kokSayfa = path.join(KOK, "index.html");
  if (fs.existsSync(kokSayfa)) assert.match(fs.readFileSync(kokSayfa, "utf8"), /<div id="kok">/, "kökteki index.html tanıtım sayfası olmalı");
  const enSayfa = path.join(KOK, "en", "index.html");
  if (fs.existsSync(enSayfa)) {
    const en = fs.readFileSync(enSayfa, "utf8");
    assert.match(en, /<html lang="en">/);
    assert.match(en, /<link rel="canonical" href="https:\/\/seyir-takim\.vercel\.app\/en"/);
  }
  // İki dil birbirini hreflang ile gösterir; site haritasında ikisi de var
  const kaynakHtml = fs.readFileSync(path.join(KOK, "tanitim-kaynak/index.html"), "utf8");
  assert.match(kaynakHtml, /hreflang="en" href="https:\/\/seyir-takim\.vercel\.app\/en"/);
  assert.match(fs.readFileSync(path.join(KOK, "sitemap.xml"), "utf8"), /<loc>https:\/\/seyir-takim\.vercel\.app\/en<\/loc>/);
  assert.match(fs.readFileSync(path.join(KOK, "uygulama.html"), "utf8"), /<meta name="robots" content="noindex">/);
  assert.match(fs.readFileSync(path.join(KOK, "robots.txt"), "utf8"), /Sitemap: https:\/\/seyir-takim\.vercel\.app\/sitemap\.xml/);
});

test("lisans: PolyForm Noncommercial; sitede ve videoda 'açık kaynak' iddiası yok", () => {
  // Kod herkese açık ama açık kaynak değil (ticari kullanım izne bağlı). Yanlış vaat geri gelmesin.
  const lisans = fs.readFileSync(path.join(KOK, "LICENSE.md"), "utf8");
  assert.match(lisans, /^Required Notice: Copyright \(c\) 2026 /m);
  assert.match(lisans, /# PolyForm Noncommercial License 1\.0\.0/);
  const dosyalar = [
    "README.md", "tanitim-kaynak/index.html", "tanitim-kaynak/sayfalari-yaz.cjs", "tanitim-video/src/metinler.ts",
    ...fs.readdirSync(path.join(KOK, "tanitim-kaynak/src")).filter((d) => /\.(jsx?|css)$/.test(d)).map((d) => "tanitim-kaynak/src/" + d),
  ];
  for (const d of dosyalar) {
    // "açık kaynak değildir" / "not open source" gibi olumsuz cümleler doğru bilgidir, sayılmaz
    const metin = fs.readFileSync(path.join(KOK, d), "utf8").replace(/açık kaynak\*{0,2} değil|not\*{0,2} open[ -]source|\*\*not open source/gi, "");
    assert.doesNotMatch(metin, /açık kaynak|open[ -]source/i, d + " 'açık kaynak' diyor; lisans PolyForm Noncommercial");
  }
});

test("Search Console: sahiplik doğrulama etiketi tanıtım sayfasında duruyor", () => {
  // Google uyarısı: etiket kaldırılırsa site sahipliği doğrulaması düşer.
  const html = fs.readFileSync(path.join(KOK, "tanitim-kaynak/index.html"), "utf8");
  assert.match(html, /<meta name="google-site-verification" content="vDP-KhF2csmsWzK9AB2Oq6zeUZBL7isGsuSyla2XOg0" \/>/);
});

test("veritabanı: kurum ayarları sütunu schema.sql ile güncelleme dosyasında aynı", () => {
  const sade = (dosya) => fs.readFileSync(path.join(KOK, dosya), "utf8").replace(/\s+/g, " ");
  const sema = sade("supabase/schema.sql");
  const guncelleme = sade("supabase/guncelleme-kurum.sql");
  for (const parca of ["ayarlar jsonb not null default '{}'::jsonb", "jsonb_typeof(ayarlar) = 'object'", "pg_column_size(ayarlar) < 150000"]) {
    assert.ok(sema.includes(parca), "schema.sql: " + parca);
    assert.ok(guncelleme.includes(parca), "guncelleme-kurum.sql: " + parca);
  }
});

test("veritabanı: roller ve yetkiler bloğu schema.sql ile guncelleme-roller.sql'de aynı", () => {
  const sema = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-roller.sql"), "utf8");
  const blok = sema.slice(sema.indexOf("-- ROLLER-BLOGU-BASI") + "-- ROLLER-BLOGU-BASI".length, sema.indexOf("-- ROLLER-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablolar ----")).trim());
  // Eski "her üye her şeyi" kuralı kalmadı; takıma bağlı tablolar yetkiye bağlı
  assert.doesNotMatch(sema.replace(/--[^\n]*/g, ""), /create policy \w+_takim_uyesi/);
  assert.match(blok, /yetki_seviyesi\(takim_id, %L\) >= 2/);
  assert.match(blok, /grant update \(ad, ayarlar\) on takimlar/);
});

test("veritabanı: sponsorlar / müşteriler bloğu schema.sql ile guncelleme-paydaslar.sql'de aynı", () => {
  const sema = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-paydaslar.sql"), "utf8");
  const blok = sema.slice(sema.indexOf("-- PAYDASLAR-BLOGU-BASI") + "-- PAYDASLAR-BLOGU-BASI".length, sema.indexOf("-- PAYDASLAR-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablo ----")).trim());
  assert.match(blok, /revoke all on paydaslar from anon/);
  assert.match(blok, /alter table paydaslar enable row level security/);
});

test("veritabanı: bütçe bloğu schema.sql ile guncelleme-butce.sql'de aynı", () => {
  const sema = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-butce.sql"), "utf8");
  const blok = sema.slice(sema.indexOf("-- BUTCE-BLOGU-BASI") + "-- BUTCE-BLOGU-BASI".length, sema.indexOf("-- BUTCE-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablo ----")).trim());
});

test("veritabanı: malzeme bloğu schema.sql ile guncelleme-malzeme.sql'de aynı", () => {
  const sema = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-malzeme.sql"), "utf8");
  const blok = sema.slice(sema.indexOf("-- MALZEME-BLOGU-BASI") + "-- MALZEME-BLOGU-BASI".length, sema.indexOf("-- MALZEME-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablo ----")).trim());
});

test("veritabanı: projeler bloğu schema.sql ile guncelleme-projeler.sql'de aynı", () => {
  const sema = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-projeler.sql"), "utf8");
  const blok = sema.slice(sema.indexOf("-- PROJELER-BLOGU-BASI") + "-- PROJELER-BLOGU-BASI".length, sema.indexOf("-- PROJELER-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablo ----")).trim());
});

test("veritabanı: kurumlar bloğu schema.sql ile guncelleme-kurumlar.sql'de aynı; en sonda duruyor", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-kurumlar.sql"), "utf8");
  const bas = ham.indexOf("-- KURUMLAR-BLOGU-BASI");
  const blok = ham.slice(bas + "-- KURUMLAR-BLOGU-BASI".length, ham.indexOf("-- KURUMLAR-BLOGU-SONU")).trim();
  const lf = (m) => m.replace(/\r\n/g, "\n");
  assert.equal(lf(blok), lf(guncelleme.slice(guncelleme.indexOf("-- ---- Tablolar ----")).trim()));
  // Önceki bölümlerdeki fonksiyonları yeniden tanımladığı için en son blok olmalı
  for (const isaret of ["ROLLER", "PAYDASLAR", "BUTCE", "MALZEME", "PROJELER"]) {
    assert.ok(ham.indexOf("-- " + isaret + "-BLOGU-SONU") < bas, isaret + " bloğu kurumlar bloğundan sonra geliyor");
  }
});

test("şema: kurumlar ayrı — takım yöneticiliği yalnızca takımdan gelir; davetler yalnızca o takımın yöneticisine açık", () => {
  // Bir fonksiyonun SON tanımı (dosya baştan sona çalışır, son tanım geçerli)
  const sonTanim = (ad) => { const hepsi = [...sema.matchAll(new RegExp("create or replace function " + ad + "\\([^)]*\\)[\\s\\S]*?\\$\\$;", "g"))]; return hepsi[hepsi.length - 1][0]; };
  assert.doesNotMatch(sonTanim("takim_yoneticisi_mi"), /profiller/, "kurulum yöneticisi her takımda yönetici sayılmamalı");
  assert.doesNotMatch(sonTanim("takim_hesaplari"), /p\.rol/);
  const kapi = sonTanim("kayit_kapisi");
  assert.match(kapi, /not exists \(select 1 from profiller\)/);
  assert.match(kapi, /select kayit_acik from platform_ayarlari/);
  assert.match(kapi, /from izinli_epostalar where eposta = lower\(new\.email\)/);
  assert.match(kapi, /from takim_davetleri where eposta = lower\(new\.email\)/);
  assert.match(sonTanim("takima_katil"), /KOD_KAPALI/);
  // Daveti yalnızca onaylı e-postanın sahibi görür / kabul eder
  assert.match(sonTanim("davetlerim"), /email_confirmed_at is not null/);
  assert.match(sonTanim("daveti_kabul_et"), /email_confirmed_at is not null/);
  assert.match(sonTanim("daveti_kabul_et"), /not r\.temel and r\.id = any \(davet\.rol_idleri\)/);
  assert.match(sema, /create policy takim_davetleri_yonetici on takim_davetleri for all to authenticated\s+using \(takim_yoneticisi_mi\(takim_id\)\) with check \(takim_yoneticisi_mi\(takim_id\)\)/);
  assert.match(sema, /create policy platform_yonet on platform_ayarlari for update to authenticated\s+using \(yonetici_mi\(\)\) with check \(yonetici_mi\(\)\)/);
  // ekleyen sütununu istemci yazamaz; kayıt ayarı yalnızca iki sütun
  assert.match(sema, /grant insert \(takim_id, eposta, yonetici, rol_idleri\) on takim_davetleri to authenticated/);
  assert.match(sema, /grant update \(kayit_acik, takim_siniri\) on platform_ayarlari to authenticated/);
  assert.match(sema, /create trigger takim_siniri\s+before insert on takimlar/);
});

test("veritabanı: işlem geçmişi bloğu schema.sql ile guncelleme-gecmis.sql'de aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-gecmis.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- GECMIS-BLOGU-BASI") + "-- GECMIS-BLOGU-BASI".length, ham.indexOf("-- GECMIS-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablo ----")).trim());
});

test("şema: işlem geçmişi — her takım tablosunda tetikleyici, sekme eşlemesi yetki.js ile aynı, istemci yazamaz", () => {
  const { TABLO_SEKMESI } = require("../js/yetki.js");
  const basla = sema.indexOf("execute function islem_kaydet(%L)");
  const dongu = sema.slice(sema.lastIndexOf("select * from (values", basla), basla);
  const esleme = Object.fromEntries([...dongu.matchAll(/\('(\w+)', '(\w+)'\)/g)].map((e) => [e[1], e[2]]));
  // 19. bölümün tabloları tetikleyicilerini kendi bloğunda kurar (aşağıdaki talepler testinde)
  const { talepler, proje_butceleri, izin_gunleri, ...dongudekiler } = TABLO_SEKMESI;
  assert.deepEqual(esleme, { ...dongudekiler, takim_rolleri: "yonetim" });
  // takim_id taşıyan her tablo (geçmişin kendisi ve üyelik/davet tabloları hariç) geçmişe yazılır
  for (const { ad, govde } of tablolar) {
    if (!/^\s*takim_id\s+text not null/m.test(govde) || ["islem_gecmisi", "takim_uyelikleri", "takim_davetleri", "canli_sinyal", "bildirimler", "yorumlar", "ekler", "basvurular", "basvuru_izleri", "talepler", "proje_butceleri", "izin_gunleri"].includes(ad)) continue;
    assert.ok(esleme[ad], ad + ": işlem geçmişine yazılmıyor");
  }
  assert.match(sema, /revoke all on islem_gecmisi from authenticated/);
  assert.doesNotMatch(sema, /grant [^;]* on islem_gecmisi to/);
  assert.match(sema, /revoke all on function islem_kaydet\(\) from public, anon, authenticated/);
  // Geri alma düzenleme yetkisi ister; liste görme yetkisine göre süzülür
  assert.match(sema, /if gecmis_seviyesi\(g\.takim_id, g\.sekme\) < 2 then\s+raise exception 'YETKI_YOK'/);
  assert.match(sema, /and gecmis_seviyesi\(hedef_takim, g\.sekme\) >= 1/);
});

test("veritabanı: anlık güncelleme bloğu schema.sql ile guncelleme-canli.sql'de aynı; tetikleyici eşlemesi geçmişle aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-canli.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- CANLI-BLOGU-BASI") + "-- CANLI-BLOGU-BASI".length, ham.indexOf("-- CANLI-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablolar ----")).trim());
  const esleme = (isaret) => {
    const son = sema.indexOf(isaret);
    const dongu = sema.slice(sema.lastIndexOf("select * from (values", son), son);
    return Object.fromEntries([...dongu.matchAll(/\('(\w+)', '(\w+)'\)/g)].map((e) => [e[1], e[2]]));
  };
  assert.deepEqual(esleme("execute function canli_sinyal_ver(%L)"), esleme("execute function islem_kaydet(%L)"));
});

test("şema: anlık sinyal kişisel veri taşımaz ve sekme yetkisine bağlı; bildirimi yalnızca sahibi görür, istemci yazamaz", () => {
  const govde = tablolar.find((t) => t.ad === "canli_sinyal").govde;
  assert.deepEqual([...govde.matchAll(/^\s*(\w+)\s/gm)].map((e) => e[1]).filter((s) => s !== "primary"),
    ["takim_id", "tablo", "sekme", "sayac", "son_kullanici", "zaman"]);
  assert.match(sema, /create policy canli_sinyal_oku on canli_sinyal for select to authenticated\s+using \(gecmis_seviyesi\(takim_id, sekme\) >= 1\)/);
  assert.match(sema, /grant select on canli_sinyal to authenticated;/);
  assert.match(sema, /create policy bildirim_oku on bildirimler for select to authenticated\s+using \(kullanici_id = auth\.uid\(\)\)/);
  assert.match(sema, /grant update \(okundu\) on bildirimler to authenticated/);
  assert.doesNotMatch(sema, /grant [^;]*insert[^;]* on (canli_sinyal|bildirimler)/);
  // Görev bildirimi, alıcı görevleri görebiliyorsa gider
  assert.match(sema, /if kullanici_seviyesi\(new\.takim_id, 'gorevler', kim\.kullanici_id\) >= 1 then/);
  assert.match(sema, /if auth\.uid\(\) is null or b_alici is null or b_alici = auth\.uid\(\) then/);
});

test("yayın: anlık güncelleme için Supabase'e wss bağlantısına izin var (Vercel ve Netlify)", () => {
  for (const d of ["vercel.json", "netlify.toml"]) {
    assert.match(fs.readFileSync(path.join(KOK, d), "utf8"), /connect-src 'self' https:\/\/\*\.supabase\.co wss:\/\/\*\.supabase\.co/, d);
  }
});

test("veritabanı: yorumlar bloğu schema.sql ile guncelleme-yorumlar.sql'de aynı; sekme eşlemesi yetki.js ile aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-yorumlar.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- YORUMLAR-BLOGU-BASI") + "-- YORUMLAR-BLOGU-BASI".length, ham.indexOf("-- YORUMLAR-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablo ----")).trim());
  const { TABLO_SEKMESI } = require("../js/yetki.js");
  const fonk = sema.match(/function yorum_sekmesi[\s\S]*?\$\$;/)[0];
  for (const [tablo, sekme] of fonk.matchAll(/when '(\w+)' then '(\w+)'/g).map((e) => [e[1], e[2]])) assert.equal(TABLO_SEKMESI[tablo], sekme, tablo);
});

test("şema: yorumlar — yazar ve sekme veritabanında; okuma ve yazma sekme yetkisiyle; düzenleme yalnızca yazan", () => {
  assert.match(sema, /new\.sekme := yorum_sekmesi\(new\.tablo\);\s+new\.yazan_id := auth\.uid\(\);/);
  assert.match(sema, /grant insert \(takim_id, tablo, kayit_id, metin, bahsedilen\) on yorumlar to authenticated/);
  assert.match(sema, /grant update \(metin\) on yorumlar to authenticated/);
  assert.match(sema, /create policy yorumlar_oku on yorumlar for select to authenticated\s+using \(gecmis_seviyesi\(takim_id, sekme\) >= 1\)/);
  assert.match(sema, /create policy yorumlar_ekle on yorumlar for insert to authenticated\s+with check \(yazan_id = auth\.uid\(\) and gecmis_seviyesi\(takim_id, sekme\) >= 1\)/);
  assert.match(sema, /create policy yorumlar_duzenle on yorumlar for update to authenticated\s+using \(yazan_id = auth\.uid\(\)/);
  assert.match(sema, /create policy yorumlar_sil on yorumlar for delete to authenticated\s+using \(yazan_id = auth\.uid\(\) or takim_yoneticisi_mi\(takim_id\)\)/);
  assert.match(sema, /if kullanici_seviyesi\(new\.takim_id, new\.sekme, kim\.kullanici_id\) >= 1 then/);
});

test("veritabanı: ekler bloğu schema.sql ile guncelleme-ekler.sql'de aynı; sekme eşlemesi yetki.js ile aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-ekler.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- EKLER-BLOGU-BASI") + "-- EKLER-BLOGU-BASI".length, ham.indexOf("-- EKLER-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Depolama alanı (Supabase Storage) ----")).trim());
  const { TABLO_SEKMESI } = require("../js/yetki.js");
  const fonk = sema.match(/function ek_sekmesi[\s\S]*?\$\$;/)[0];
  for (const e of fonk.matchAll(/when '(\w+)' then '(\w+)'/g)) assert.equal(TABLO_SEKMESI[e[1]], e[2], e[1]);
});

test("şema: ekler — gizli alan, 10 MB, HTML yok; Storage kuralları sekme yetkisiyle; tür ve boyut Storage'dan", () => {
  assert.match(sema, /values \('ekler', 'ekler', false, 10485760, array\[/);
  assert.doesNotMatch(sema.slice(sema.indexOf("insert into storage.buckets"), sema.indexOf("on conflict (id) do update")), /text\/html|svg|javascript/);
  assert.match(sema, /create policy ekler_dosya_oku on storage\.objects for select to authenticated\s+using \(bucket_id = 'ekler' and ek_yolu_seviyesi\(name\) >= 1\)/);
  assert.match(sema, /create policy ekler_dosya_yukle on storage\.objects for insert to authenticated\s+with check \(bucket_id = 'ekler' and ek_yolu_seviyesi\(name\) >= 2\)/);
  assert.match(sema, /create policy ekler_dosya_sil on storage\.objects for delete to authenticated\s+using \(bucket_id = 'ekler' and ek_yolu_seviyesi\(name\) >= 2\)/);
  assert.doesNotMatch(sema, /create policy \w+ on storage\.objects for update/, "dosyanın üzerine yazılamaz");
  assert.match(sema, /grant insert \(takim_id, tablo, kayit_id, yol, ad\) on ekler to authenticated/);
  assert.match(sema, /into new\.tur, new\.boyut\s+from storage\.objects o where o\.bucket_id = 'ekler' and o\.name = new\.yol/);
});

test("veritabanı: başvuru bloğu schema.sql ile guncelleme-basvuru.sql'de aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-basvuru.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- BASVURU-BLOGU-BASI") + "-- BASVURU-BLOGU-BASI".length, ham.indexOf("-- BASVURU-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablolar ----")).trim());
  assert.ok(ham.indexOf("-- BASVURU-BLOGU-BASI") > ham.indexOf("-- CANLI-BLOGU-SONU"), "canlı bloğundan sonra gelir (canli_sinyal_ver)");
});

test("şema: başvuru formu — ziyaretçi yalnızca formu okur ve gönderir; kişisel veri dönmez; başvuruları yalnızca yönetici görür; IP tutulmaz", () => {
  const fonk = (ad) => sema.match(new RegExp("create or replace function " + ad + "\\([\\s\\S]*?\\$\\$;"))[0];
  // Formun herkese görünen bilgisi: e-posta, telefon, kişi yok
  assert.match(fonk("basvuru_formu"), /returns table \(takim_adi text, tur text, logo text, renk text, baslik text, aciklama text, alanlar text\[\], telefon_iste boolean\)/);
  assert.match(fonk("basvuru_formu"), /where f\.acik and f\.anahtar = form_anahtari/);
  const gonder = fonk("basvuru_gonder");
  assert.match(gonder, /returns text/);
  for (const f of [fonk("basvuru_formu"), gonder]) assert.match(f, /security definer\s+set search_path = public/);
  // Spam koruması tuzaktan, sınırlardan sonra ekler; bekleyen aynı e-posta yenisini eklemez
  assert.ok(gonder.indexOf("b_tuzak") < gonder.indexOf("insert into basvurular"));
  assert.match(gonder, /raise exception 'BASVURU_COK'/);
  assert.match(gonder, />= f\.gunluk_sinir/);
  assert.match(gonder, /on conflict \(takim_id, eposta\) where durum = 'bekliyor' do nothing/);
  // IP'nin kendisi hiçbir yerde tutulmaz; özet kuruluma özel gizli tuzla; istemcinin yazabildiği
  // X-Forwarded-For'un ilk öğesine güvenilmez (son öğe)
  const iz = fonk("basvuru_istek_izi");
  assert.match(iz, /return md5\(\(select g\.tuz from basvuru_gizli g where g\.id\) \|\| ':' \|\| ip\);/);
  assert.match(iz, /regexp_replace\(coalesce\(basliklar ->> 'x-forwarded-for', ''\), '\^\.\*,', ''\)/);
  assert.doesNotMatch(iz, /split_part\(/);
  // Saklama süreleri tek yerde; karar ve form kaydı da temizler (başvuru gelmeyen kurumda da)
  assert.match(fonk("basvuru_temizle"), /delete from basvurular where durum <> 'bekliyor' and karar_zamani < now\(\) - interval '180 days'/);
  for (const ad of ["basvuru_gonder", "basvuru_karari", "basvuru_formunu_kaydet"]) assert.match(fonk(ad), /perform basvuru_temizle\(\);/, ad);
  assert.match(sema, /revoke all on function basvuru_temizle\(\) from public, anon;/);
  // Kabul geri alınınca kabulle eklenen davet de silinir
  assert.match(fonk("basvuru_karari"), /if b\.durum = 'kabul' and karar <> 'kabul' then\s+delete from takim_davetleri/);
  for (const ad of ["basvurular", "basvuru_izleri", "basvuru_formlari", "basvuru_gizli"]) {
    assert.doesNotMatch(tablolar.find((t) => t.ad === ad).govde, /\bip\b/, ad);
  }
  // Yönetici kuralları; istemci başvuru yazamaz, durumu doğrudan değiştiremez; izlere kimse erişemez
  for (const [kural, islem] of [["basvurular_oku", "select"], ["basvurular_not", "update"], ["basvurular_sil", "delete"], ["basvuru_formu_oku", "select"]]) {
    assert.match(sema, new RegExp("create policy " + kural + " on basvuru\\w+ for " + islem + " to authenticated\\s+using \\(takim_yoneticisi_mi\\(takim_id\\)\\)"), kural);
  }
  assert.doesNotMatch(sema, /grant [^;]*insert[^;]* on basvurular/);
  assert.match(sema, /grant update \(yonetici_notu\) on basvurular to authenticated/);
  assert.doesNotMatch(sema, /grant [^;]* on [^;]*basvuru_(izleri|gizli)[^;]* to/);
  for (const ad of ["basvuru_formunu_kaydet", "basvuru_anahtarini_yenile"]) assert.match(fonk(ad), /if not takim_yoneticisi_mi\(hedef_takim\) then\s+raise exception 'YETKI_YOK'/);
  assert.match(fonk("basvuru_karari"), /if not found or not takim_yoneticisi_mi\(b\.takim_id\) then\s+raise exception 'YETKI_YOK'/);
  // Kabulde yalnızca bu takımın temel olmayan rolleri
  assert.match(fonk("basvuru_karari"), /where r\.takim_id = b\.takim_id and not r\.temel and r\.id = any/);
  assert.match(sema, /revoke all on function basvuru_istek_izi\(\) from public, anon, authenticated/);
});

test("veritabanı: iki adım bloğu schema.sql ile guncelleme-iki-adim.sql'de aynı ve şemanın en sonunda", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-iki-adim.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- IKI-ADIM-BLOGU-BASI") + "-- IKI-ADIM-BLOGU-BASI".length, ham.indexOf("-- IKI-ADIM-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablolar ----")).trim());
  // Kısıtlayıcı kural o ana kadarki tablolara eklenir: sonradan gelen tablo dışarıda kalmasın
  assert.doesNotMatch(ham.slice(ham.indexOf("-- IKI-ADIM-BLOGU-SONU")), /create table/i, "tablolar iki adım bölümünden önce kurulmalı");
});

test("veritabanı: hesap bloğu schema.sql ile guncelleme-hesap.sql'de aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-hesap.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- HESAP-BLOGU-BASI") + "-- HESAP-BLOGU-BASI".length, ham.indexOf("-- HESAP-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Yardımcılar ----")).trim());
});

test("veritabanı: görev bloğu schema.sql ile guncelleme-gorevler.sql'de aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-gorevler.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- GOREV-BLOGU-BASI") + "-- GOREV-BLOGU-BASI".length, ham.indexOf("-- GOREV-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Görev alanları ----")).trim());
});

test("veritabanı: telefona bildirim bloğu iki dosyada aynı; tablolara ve gönderime istemci erişemez", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-telefon.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- PUSH-BLOGU-BASI") + "-- PUSH-BLOGU-BASI".length, ham.indexOf("-- PUSH-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablolar ----")).trim());
  assert.doesNotMatch(blok, /grant [^;]* on push_/);
  for (const ad of ["push_gonder", "push_kur", "push_olu_sil", "push_gunluk"]) assert.doesNotMatch(blok, new RegExp("grant execute on function " + ad + "[^;]* to [^;]*(anon|authenticated)"), ad);
});

test("yayın kapısı: Vercel'in beklediği GitHub işleri adıyla duruyor", () => {
  const klasor = path.join(KOK, ".github/workflows");
  const akis = fs.readdirSync(klasor).map((d) => fs.readFileSync(path.join(klasor, d), "utf8").replace(/\r\n/g, "\n")).find((m) => /^name: Testler$/m.test(m));
  const isler = akis.slice(akis.indexOf("\njobs:")).split(/\n(?=  [\w-]+:\n)/);
  for (const ad of ["test", "arayuz", "tanitim"]) {
    const is = isler.find((b) => b.startsWith("  " + ad + ":\n"));
    assert.ok(is, ad + " işi yok: adı değiştiyse Vercel > Deployment Checks de değişmeli");
    assert.doesNotMatch(is, /continue-on-error|^    (if|name):/m, ad + " atlanabilir ya da başka adla görünür olmamalı");
  }
});

test("gizlilik sayfası: betik ve dış kaynak yok; saklama süreleri veritabanındakilerle aynı; doldurulmamışken taslak uyarısı ve noindex durur", () => {
  const html = fs.readFileSync(path.join(KOK, "gizlilik.html"), "utf8");
  assert.doesNotMatch(html.replace('<script src="js/tema.js"></script>', ""), /<script|(src)="(https?:)?\/\//);
  assert.match(sema, /delete from islem_gecmisi where takim_id = takim and zaman < now\(\) - interval '180 days'/);
  assert.match(sema, /delete from bildirimler where kullanici_id = b_alici and zaman < now\(\) - interval '60 days'/);
  assert.match(sema, /delete from basvurular where durum <> 'bekliyor' and karar_zamani < now\(\) - interval '180 days'/);
  for (const m of ["180 gün", "60 gün", "180 days", "60 days", "İrlanda", "Ireland"]) assert.ok(html.includes(m), m);
  if (/\[[A-ZÇĞİÖŞÜ ]{6,}\]/.test(html)) {
    assert.match(html, /noindex/);
    assert.match(html, /class="taslak-serit"/);
  }
});

test("veritabanı: talepler bloğu schema.sql ile guncelleme-talepler.sql'de aynı", () => {
  const ham = fs.readFileSync(path.join(KOK, "supabase/schema.sql"), "utf8").replace(/\r\n/g, "\n");
  const guncelleme = fs.readFileSync(path.join(KOK, "supabase/guncelleme-talepler.sql"), "utf8").replace(/\r\n/g, "\n");
  const blok = ham.slice(ham.indexOf("-- TALEPLER-BLOGU-BASI") + "-- TALEPLER-BLOGU-BASI".length, ham.indexOf("-- TALEPLER-BLOGU-SONU")).trim();
  assert.equal(blok, guncelleme.slice(guncelleme.indexOf("-- ---- Tablolar ----")).trim());
});

test("şema: talepler — karar yalnızca fonksiyonla; kendi talebine karar yok; başlık geçmişten sızmaz; plan bütçe yetkisine bağlı", () => {
  const karar = sema.match(/function talep_karari\([\s\S]*?\$\$;/)[0];
  for (const kural of ["for update", "yetki_seviyesi(t.takim_id, 'talepler') < 2", "KENDI_TALEBIN", "TALEP_KAPANDI", "TALEP_DEGISTI", "NEDEN_GEREKLI"]) {
    assert.ok(karar.includes(kural), kural);
    assert.ok(karar.indexOf(kural) < karar.indexOf("insert into butce_kalemleri"), kural + " giderden önce denetlenmeli");
  }
  // İstemci durum / karar sütunlarını yazamaz, silemez
  const yazilir = /grant update \(([^)]+)\) on talepler to authenticated/.exec(sema)[1].split(",").map((s) => s.trim());
  assert.deepEqual(yazilir, ["tur", "baslik", "tutar", "kategori", "proje_id", "gerekli_tarih", "aciklama", "izin_turu", "izin_baslangic", "izin_bitis"]);
  assert.doesNotMatch(sema, /grant [^;(]*delete[^;]* on (talepler|proje_butceleri)/);
  assert.match(sema, /revoke all on talepler, proje_butceleri from authenticated/);
  assert.match(sema, /on talepler for select to authenticated\s+using \(yetki_seviyesi\(takim_id, 'talepler'\) >= case when talep_eden_id = auth\.uid\(\) then 1 else 2 end\)/);
  assert.match(sema, /create trigger islem_gecmisi after insert or update or delete on talepler for each row execute function islem_kaydet\('yonetim'\)/);
  assert.match(sema, /create trigger canli_sinyal after insert or update or delete on talepler for each row execute function canli_sinyal_ver\('talepler'\)/);
  for (const f of ["islem_kaydet", "canli_sinyal_ver"]) assert.match(sema, new RegExp("on proje_butceleri for each row execute function " + f + "\\('butce'\\)"));
  assert.match(sema, /on proje_butceleri for select to authenticated\s+using \(yetki_seviyesi\(takim_id, 'butce'\) >= 1\)/);
  assert.match(sema, /on proje_butceleri for insert to authenticated\s+with check \(yetki_seviyesi\(takim_id, 'butce'\) >= 2\)/);
});

test("şema: izin_gunleri — takvime yalnızca ad ve günler düşer; istemci yazamaz; iptal kuralları", () => {
  const govde = tablolar.find((t) => t.ad === "izin_gunleri").govde;
  const sutunlar = [...govde.matchAll(/^\s*(\w+)\s+(?:text|integer|timestamptz)/gm)].map((e) => e[1]);
  assert.deepEqual(sutunlar, ["id", "takim_id", "uye_ad", "baslangic", "bitis", "olusturma", "surum"], "izin türü ve açıklama buraya eklenmemeli");
  assert.match(sema, /revoke all on izin_gunleri from anon, authenticated/);
  assert.deepEqual([...sema.matchAll(/grant ([^;]*) on izin_gunleri to/g)].map((e) => e[1]), ["select"]);
  assert.match(sema, /on izin_gunleri for select to authenticated\s+using \(yetki_seviyesi\(takim_id, 'takvim'\) >= 1\)/);
  assert.match(sema, /revoke all on function izin_iptal\(text\) from public, anon/);
});

test("uygulamanın betikleri aynı global adı iki kez tanımlamaz (sonraki dosya öncekini sessizce ezer)", () => {
  const html = fs.readFileSync(path.join(KOK, "uygulama.html"), "utf8");
  const sahibi = new Map();
  for (const [, dosya] of html.matchAll(/<script src="(js\/[^"]+)"/g)) {
    if (dosya === "js/ayarlar.js") continue; // depoda yok, yayında üretilir
    const kod = fs.readFileSync(path.join(KOK, dosya), "utf8");
    for (const [, ad] of kod.matchAll(/^(?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)) {
      assert.ok(!sahibi.has(ad), ad + " hem " + sahibi.get(ad) + " hem " + dosya + " içinde");
      sahibi.set(ad, dosya);
    }
  }
  assert.ok(sahibi.size > 300);
});
