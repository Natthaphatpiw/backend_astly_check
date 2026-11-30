import { BrandBar } from "@/components/brand";

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-4 pb-12 pt-4">
      <BrandBar subtitle="รายงานตรวจสภาพเครื่อง" />
      <h1 className="mt-8 text-2xl font-bold">รายงานตรวจสภาพโทรศัพท์และแท็บเล็ตมือสอง</h1>
      <p className="mt-2 text-muted">เปิดรายงานได้จากลิงก์หรือ QR ที่ได้รับจากผู้ขาย หน้านี้ไม่มีรายการรายงานให้ค้นหา</p>
    </main>
  );
}
