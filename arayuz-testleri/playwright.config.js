// Uçtan uca (E2E) testler: gerçek tarayıcıda, kullanıcı gibi tıklayarak.
// Bilgisayarda kurulu Chrome kullanılır (channel: "chrome"); ayrıca tarayıcı indirilmez.
const { defineConfig } = require("@playwright/test");

const PORT = 8790;

module.exports = defineConfig({
  testDir: "./testler",
  outputDir: "./sonuc",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI), // unutulan test.only GitHub'da işi kırsın
  retries: 0,                          // ara sıra kırılan test gizlenmesin
  workers: process.env.CI ? 2 : 4,
  reporter: [["list"], ["html", { outputFolder: "rapor", open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:" + PORT,
    channel: "chrome",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    serviceWorkers: "block", // önbellek testleri karıştırmasın; çevrimdışı testi kendisi açar
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node yardimci/sunucu.js " + PORT,
    url: "http://127.0.0.1:" + PORT + "/uygulama",
    // Açık kalmış başka bir sunucuya bağlanma: o, gerçek js/ayarlar.js'i verebilir
    reuseExistingServer: false,
  },
});
