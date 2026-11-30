// "Birlikte çalışın" bölümü: ekip olarak kullanırken gelen özellikler (30 Kasım 2026).
// Uygulamadaki karşılıkları: js/canli.js (anlık güncelleme), js/ekranlar/bildirimler.js, js/ekranlar/yorumlar.js,
// js/ekranlar/ekler.js, js/ekranlar/raporlar.js, js/gantt.js, js/ekranlar/gecmis.js, kurum davetleri (supabase 13. bölüm),
// başvuru formu ve QR kodu (basvuru.html, js/ekranlar/basvurular.js, js/qr.js).
import { Zap, Bell, AtSign, Paperclip, ChartColumn, ChartGantt, History, Building2, ClipboardList } from "lucide-react";
import { BolumBasligi, IsikliKart } from "./ortak.jsx";
import { t } from "./dil.js";

const KARTLAR = [
  { ikon: Zap, baslik: t("Anlık güncelleme", "Live updates"),
    metin: t("Biri görevi değiştirince herkesin ekranı birkaç saniyede yenilenir. Yazarken ekranın değişmez; “Yenile” bandı çıkar.",
      "When someone changes a task, everyone's screen refreshes within seconds. If you're typing, nothing jumps; a “Refresh” bar appears instead.") },
  { ikon: Bell, baslik: t("Bildirim merkezi", "Notification center"),
    metin: t("Sana görev verilince, bir kurum seni davet edince, yetkin değişince. Yaklaşan teslimlerin de orada.",
      "When you're given a task, invited to an organization or your permissions change. Your upcoming deadlines are there too.") },
  { ikon: AtSign, baslik: t("Yorumlar ve @bahsetme", "Comments and @mentions"),
    metin: t("Görev ve projelere yorum yaz, @ ile birini an; ona bildirim gider. Sekmeyi göremeyene gitmez.",
      "Comment on tasks and projects, @mention someone and they're notified. People who can't see the tab never are.") },
  { ikon: Paperclip, baslik: t("Fiş ve dosya ekleri", "Receipts and files"),
    metin: t("Bütçeye fişin fotoğrafını çek, göreve PDF ekle. Dosyalar gizli; yalnızca yetkisi olan açar.",
      "Snap a receipt for the budget, attach a PDF to a task. Files are private; only people with access can open them.") },
  { ikon: ChartColumn, baslik: t("Aylık rapor", "Monthly report"),
    metin: t("Görevler, katılım, bütçe ve sponsorlar tek sayfada grafiklerle; Yazdır / PDF ile danışmana gönder.",
      "Tasks, attendance, budget and sponsors on one page with charts; print or save as PDF for your advisor.") },
  { ikon: ChartGantt, baslik: t("Zaman çizelgesi", "Timeline"),
    metin: t("Projeler ve görevler takvim şeridinde: bugün çizgisi, ilerleme ve gecikenler bir bakışta.",
      "Projects and tasks on a timeline: today line, progress and what's late at a glance.") },
  { ikon: History, baslik: t("Geçmiş ve geri al", "History and undo"),
    metin: t("Kim neyi ne zaman değiştirdi; yanlışlıkla silinen kayıt tek tıkla geri gelir.",
      "Who changed what and when; a record deleted by mistake comes back in one click.") },
  { ikon: Building2, baslik: t("Her kurum kendi alanında", "Each organization on its own"),
    metin: t("Yönetici e-postayla davet eder, davetli tek tıkla katılır. Kurumlar birbirinin verisini göremez.",
      "Admins invite by email and invitees join in one click. Organizations can't see each other's data.") },
  { ikon: ClipboardList, baslik: t("Başvuru formu ve QR kod", "Application form and QR code"),
    metin: t("Yeni üye alımı için bağlantıyı ya da afişteki QR kodu paylaş; giriş yapmadan başvurulur. Kabul ettiğini tek tıkla davet et.",
      "Share a link or a QR code on your poster for new members; people apply without an account. Invite the ones you accept in one click.") },
];

export function Birlikte() {
  return (
    <section id="birlikte" className="relative mx-auto max-w-6xl scroll-mt-24 px-5 py-28 sm:py-36">
      <BolumBasligi etiket={t("Ekip olarak", "As a team")}
        baslik={t("Birlikte çalışın, aynı ekranı görün.", "Work together, see the same screen.")}
        aciklama={t("Takım büyüdükçe asıl iş haberleşme. Seyir değişikliği herkese anında ulaştırır, kimin neyi yapacağını hatırlatır.",
          "As the team grows, the real work is keeping everyone in sync. Seyir pushes changes to everyone instantly and reminds people what's theirs.")} />
      <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {KARTLAR.map((k, i) => (
          <IsikliKart key={k.baslik} gecikme={(i % 3) * 0.06} className="rounded-3xl p-6">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/5 text-su-300"><k.ikon size={19} aria-hidden="true" /></span>
            <h3 className="mt-4 font-semibold text-white">{k.baslik}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">{k.metin}</p>
          </IsikliKart>
        ))}
      </div>
    </section>
  );
}
