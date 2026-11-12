import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Astly Check",
  description: "รายงานตรวจสภาพโทรศัพท์และแท็บเล็ตมือสอง",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
