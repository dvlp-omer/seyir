// Testler için küçük dosya sunucusu.
//  - Yalnızca uygulamanın yayımlanan dosyalarını verir (.env, ozel/, referans/ verilmez).
//  - js/ayarlar.js'in GERÇEĞİNİ ASLA vermez: yerine boş ayar döner. Böylece testler
//    canlı veritabanına bağlanamaz. Bulut testleri kendi sahte ayarını koyar (bulut.js).
//  - Yayındaki güvenlik başlıklarını (CSP dahil) vercel.json'dan okuyup ekler:
//    bir özellik CSP'ye takılıyorsa test de görür.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const KOK = path.join(__dirname, "../..");
const IZINLI = /^\/((css|js|ikonlar)\/[\w./-]+|[\w-]+\.html|manifest\.webmanifest|sw\.js)$/;
const TURLER = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json",
};

const vercel = JSON.parse(fs.readFileSync(path.join(KOK, "vercel.json"), "utf8"));
const basliklar = Object.fromEntries(
  vercel.headers.find((h) => h.source === "/(.*)").headers
    .filter((h) => h.key !== "Strict-Transport-Security") // yerel sunucu http
    .map((h) => [h.key, h.value.replace(/;\s*upgrade-insecure-requests/, "")]));

http.createServer((istek, yanit) => {
  let yol = decodeURIComponent(new URL(istek.url, "http://x").pathname);
  if (yol === "/js/ayarlar.js") {
    yanit.writeHead(200, { ...basliklar, "Content-Type": TURLER[".js"] });
    return yanit.end("window.TAKIM_AYARLARI = {};");
  }
  if (!path.extname(yol)) yol += ".html"; // vercel.json > cleanUrls
  const dosya = path.join(KOK, yol);
  if (!IZINLI.test(yol) || yol.includes("..") || !fs.existsSync(dosya)) {
    yanit.writeHead(404, basliklar);
    return yanit.end("yok");
  }
  yanit.writeHead(200, { ...basliklar, "Content-Type": TURLER[path.extname(yol)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(dosya).pipe(yanit);
}).listen(Number(process.argv[2]), "127.0.0.1");
