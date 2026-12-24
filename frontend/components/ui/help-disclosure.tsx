import { CircleHelp } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * 優先度の低い説明を、押して開く形にする（#928）。ツールチップはスマホで開けないため、
 * 標準の `<details>` を使う（状態を持たず、静的書き出しでもそのまま動く）。
 */
export function HelpDisclosure({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn("text-[11px] leading-relaxed text-muted-foreground", className)}>
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 py-1 [&::-webkit-details-marker]:hidden">
        <CircleHelp className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
        {label}
      </summary>
      <div className="pb-1">{children}</div>
    </details>
  );
}
