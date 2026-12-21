"use client";

import Link from "next/link";
import { Cpu } from "lucide-react";
import { useQuoteEnabled } from "@/lib/use-quote-enabled";

/** Hero CTA for the PC Builder (/quote). Respects the admin quote-visibility toggle. */
export function HeroPcBuilderButton({ className }: { className?: string }) {
  const enabled = useQuoteEnabled();
  if (!enabled) return null;

  return (
    <Link href="/quote" className={`btn btn--outline ${className ?? ""}`}>
      <Cpu size={16} />
      PC Builder
    </Link>
  );
}
