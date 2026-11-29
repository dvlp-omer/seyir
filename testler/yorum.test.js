// Yorumlar ve @bahsetme: saf mantık testleri.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"));
const y = require("../js/yorum.js");

const uyeler = [
  { id: "u1", ad: "Ali" }, { id: "u2", ad: "Ali Demir" }, { id: "u3", ad: "Ece Yılmaz" }, { id: "u4", ad: "İrem Işık" },
];

test("bahsedilenleriBul: tam ad, büyük/küçük harf ve Türkçe harf önemsiz; uzun ad önce; metindeki sırayla, tekrarsız", () => {
  assert.deepEqual(y.bahsedilenleriBul("@ece yılmaz bakar mısın? @Ali Demir de", uyeler), ["u3", "u2"]);
  assert.deepEqual(y.bahsedilenleriBul("@Ali Demir yarın", uyeler), ["u2"], "'Ali' ayrıca anılmış sayılmaz");
  assert.deepEqual(y.bahsedilenleriBul("@Ali ve @Ali Demir", uyeler), ["u1", "u2"]);
  assert.deepEqual(y.bahsedilenleriBul("@İREM IŞIK", uyeler), ["u4"]);
  assert.deepEqual(y.bahsedilenleriBul("@Alican geldi", uyeler), [], "ad devam ediyorsa eşleşmez");
  assert.deepEqual(y.bahsedilenleriBul("@Ece Yılmaz @Ece Yılmaz", uyeler), ["u3"]);
  assert.deepEqual(y.bahsedilenleriBul("eposta ali@ornek.com", uyeler), []);
});

test("yorumMetniHtml: kaçış, satır sonu, yalnızca onaylı bahsetmeler vurgulu", () => {
  const html = y.yorumMetniHtml("<b>x</b> @Ece Yılmaz\n@Ali Demir", uyeler, ["u3"]);
  assert.equal(html, '&lt;b&gt;x&lt;/b&gt; <b class="bahsetme">@Ece Yılmaz</b><br>@Ali Demir');
  assert.doesNotMatch(y.yorumMetniHtml('@Ece Yılmaz"><img src=x>', uyeler, ["u3"]), /<img/);
});

test("bahsetmeOnerisi ve bahsetmeyiTamamla: imleçten önceki '@' ile öneri; seçilince tam ad ve boşluk", () => {
  const metin = "Bunu @ec gör";
  const o = y.bahsetmeOnerisi(metin, 8, uyeler);
  assert.equal(o.bas, 5);
  assert.equal(o.sorgu, "ec");
  assert.deepEqual(o.oneriler.map((u) => u.id), ["u3"]);
  const t = y.bahsetmeyiTamamla(metin, 8, o.bas, o.oneriler[0]);
  assert.equal(t.metin, "Bunu @Ece Yılmaz gör");
  assert.equal(t.imlec, "Bunu @Ece Yılmaz ".length);
  assert.deepEqual(y.bahsetmeOnerisi("@", 1, uyeler).oneriler.length, 4, "yalnızca @: herkes (en çok 6)");
  assert.deepEqual(y.bahsetmeOnerisi("@dem", 4, uyeler).oneriler.map((u) => u.id), ["u2"], "soyadla da bulunur");
  assert.equal(y.bahsetmeOnerisi("ali@orn", 7, uyeler), null, "e-posta değil");
  assert.equal(y.bahsetmeOnerisi("@ece\nyeni", 9, uyeler), null);
  assert.equal(y.bahsetmeOnerisi("@zzz", 4, uyeler), null);
});

test("yorumSayilari ve yorumYazari", () => {
  assert.deepEqual(y.yorumSayilari([{ kayit_id: "g1" }, { kayit_id: "g1" }, { kayit_id: "g2" }]), { g1: 2, g2: 1 });
  assert.equal(y.yorumYazari({ yazan_uye_id: "u3" }, uyeler), "Ece Yılmaz");
  assert.equal(y.yorumYazari({ yazan_uye_id: "" }, uyeler), "Bir üye");
  assert.equal(y.yorumYazari({ yazan_uye_id: "x" }, uyeler, "çalışan"), "Bir çalışan");
});
