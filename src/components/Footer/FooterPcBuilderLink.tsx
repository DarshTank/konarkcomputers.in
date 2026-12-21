"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useQuoteEnabled } from "@/lib/use-quote-enabled";

/** Footer "PC Builder" link with a NEW badge; hidden when the PC Builder is switched off in admin. */
export function FooterPcBuilderLink({
  className,
  badgeClassName,
}: {
  className?: string;
  badgeClassName?: string;
}) {
  const enabled = useQuoteEnabled();
  if (!enabled) return null;

  return (
    <li>
      <Link href="/quote" className={className}>
        <ArrowRight size={14} />
        PC Builder
        <span className={badgeClassName}>New</span>
      </Link>
    </li>
  );
}
