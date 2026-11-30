import { BrandBar } from "@/components/brand";

// Shown for a wrong link and for a report that has expired or was deleted. The page cannot know
// which language the visitor reads, so it says it in both.
// With Cache Components the lookup runs after the response has started, so browsers get this
// with status 200 (and a noindex tag) and draw it with JavaScript; only crawlers that cannot run
// scripts are answered with a real 404.
export default function ReportNotFound() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-12 pt-4">
      <BrandBar subtitle="รายงานตรวจสภาพเครื่อง" />
      <h1 className="mt-8 text-2xl font-bold">ไม่พบรายงานนี้</h1>
      <p className="mt-2 text-muted">
        ลิงก์อาจไม่ถูกต้อง หรือรายงานหมดอายุหรือถูกลบไปแล้ว ขอลิงก์หรือ QR ใหม่จากผู้ขายหรือผู้ที่ตรวจเครื่อง
      </p>
      <div lang="en" className="mt-6">
        <h2 className="text-lg font-bold">Report not found</h2>
        <p className="mt-1 text-muted">
          The link may be wrong, or the report has expired or been deleted. Ask the seller or the inspector for a new
          link or QR code.
        </p>
      </div>
    </main>
  );
}
