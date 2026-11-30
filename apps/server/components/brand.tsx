import type { ReactNode } from "react";

/** Top bar of every page: the brand on the left, what the page is on the right. Same as the PDF. */
export function BrandBar({ subtitle, action }: { subtitle: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b-[3px] border-brand pb-2">
      <div className="text-lg font-bold">
        <span className="text-brand">Astly</span> Check
      </div>
      <div className="flex items-center gap-3 text-sm text-muted">
        <span>{subtitle}</span>
        {action}
      </div>
    </div>
  );
}
