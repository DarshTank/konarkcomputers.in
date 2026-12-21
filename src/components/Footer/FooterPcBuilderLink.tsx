"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useQuoteEnabled } from "@/lib/use-quote-enabled";

/** Footer "PC Builder" link; hidden when the PC Builder is switched off in admin. */
export function FooterPcBuilderLink({ className }: { className?: string }) {
  const enabled = useQuoteEnabled();
  if (!enabled) return null;

  return (
    <li>
      <Link href="/quote" className={className}>
        <ArrowRight size={14} />
        PC Builder
      </Link>
    </li>
  );
}
