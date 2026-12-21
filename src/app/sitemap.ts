import type { MetadataRoute } from "next";
import { isQuoteEnabled } from "@/lib/db/settings";

// Regenerated on a timer rather than rendered per request. The only dynamic
// input is the quote feature flag, which toggles a link; paying a database
// round trip on every visit for that is not worth it. /quote itself stays
// per-request, so disabling quotes still takes effect there immediately.
export const revalidate = 300;

const BASE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://www.konarkcomputers.in";

type ChangeFrequency = NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;

interface SitemapRoute {
  path: string;
  priority: number;
  changeFrequency: ChangeFrequency;
  /**
   * When the page's content last really changed (YYYY-MM-DD). Update it when
   * you edit a page: search engines stop trusting lastmod if it is always "now".
   */
  lastModified: string;
}

const ROUTES: SitemapRoute[] = [
  { path: "", priority: 1.0, changeFrequency: "monthly", lastModified: "2026-12-22" },
  { path: "/about", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-11-05" },
  { path: "/services", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-12-22" },
  { path: "/products", priority: 0.8, changeFrequency: "weekly", lastModified: "2026-12-21" },
  { path: "/quote", priority: 0.8, changeFrequency: "weekly", lastModified: "2026-12-21" },
  { path: "/contact", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-11-05" },
  { path: "/sitemap", priority: 0.5, changeFrequency: "monthly", lastModified: "2026-12-21" },
  { path: "/privacy-policy", priority: 0.3, changeFrequency: "yearly", lastModified: "2026-12-12" },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly", lastModified: "2026-12-22" },
  // Dedicated search-intent landing pages
  { path: "/services/laptop-repair-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-12-22" },
  { path: "/services/computer-repair-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-12-22" },
  { path: "/services/ssd-upgrade-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-12-21" },
  { path: "/services/virus-removal-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-11-14" },
  { path: "/services/wifi-router-setup-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-11-14" },
  { path: "/products/laptop-battery-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-11-14" },
  { path: "/products/laptop-charger-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-11-14" },
  { path: "/products/laptop-screen-replacement-rajkot", priority: 0.8, changeFrequency: "monthly", lastModified: "2026-11-14" },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const quoteEnabled = await isQuoteEnabled().catch(() => true);

  return ROUTES.filter((route) => quoteEnabled || route.path !== "/quote").map((route) => ({
    url: `${BASE_URL}${route.path}`,
    lastModified: new Date(`${route.lastModified}T00:00:00+05:30`),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
