import type { ReactNode } from "react";

/** Başlık, süzgeç ve özet kartlar sabit kalır; alttaki liste kayar. */
export function PinnedList({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-[calc(100dvh-6rem)] flex-col overflow-hidden md:h-[calc(100dvh-8rem)] print:h-auto print:overflow-visible">
      <div className="shrink-0">{header}</div>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto print:overflow-visible">{children}</div>
    </div>
  );
}
