"use client";

import { useEffect, useState } from "react";
import { PUBLIC_QUOTES_TEMPORARILY_DISABLED } from "@/lib/feature-flags";

/**
 * Whether the PC Builder (/quote) is switched on in the admin panel.
 * Starts as true so the server-rendered HTML (what search engines read)
 * includes PC Builder links; hides them once the live setting says off.
 */
export function useQuoteEnabled(): boolean {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let isMounted = true;
    try {
      const cached = localStorage.getItem("konark_quote_enabled");
      if (cached !== null) setEnabled(cached === "true");
    } catch {}

    fetch("/api/settings/quote", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (isMounted && typeof data.enabled === "boolean") setEnabled(data.enabled);
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);

  return !PUBLIC_QUOTES_TEMPORARILY_DISABLED && enabled;
}
