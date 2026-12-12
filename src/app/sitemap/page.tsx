import type { Metadata } from "next";
import { PageHero } from "@/components/PageHero/PageHero";
import { BreadcrumbJsonLd } from "@/components/Seo/BreadcrumbJsonLd";
import { BUSINESS } from "@/lib/business";
import { isQuoteEnabled } from "@/lib/db/settings";
import { SitemapView } from "./SitemapView";
import { OG_IMAGES } from "@/lib/seo";

// Regenerated on a timer rather than rendered per request. The only dynamic
// input is the quote feature flag, which toggles a link; paying a database
// round trip on every visit for that is not worth it. /quote itself stays
// per-request, so disabling quotes still takes effect there immediately.
export const revalidate = 300;

export const metadata: Metadata = {
  metadataBase: new URL(BUSINESS.siteUrl),
  title: "Sitemap – All Pages & Services",
  description: `Complete directory of all pages, repair services, laptop hardware parts, and customer tools at Konark Computers Rajkot. Established 1999. Call ${BUSINESS.phoneDisplay}.`,
  alternates: {
    canonical: "/sitemap",
  },
  openGraph: {
    images: OG_IMAGES,
    title: "Sitemap – All Pages & Services",
    description: `Complete directory of all pages, repair services, laptop hardware parts, and customer tools at Konark Computers Rajkot. Established 1999. Call ${BUSINESS.phoneDisplay}.`,
    url: "/sitemap",
  },
};

export default async function SitemapPage() {
  const quoteEnabled = await isQuoteEnabled();

  const breadcrumbs = [
    { name: "Home", url: `${BUSINESS.siteUrl}/` },
    { name: "Website Sitemap", url: `${BUSINESS.siteUrl}/sitemap` },
  ];

  return (
    <>
      <BreadcrumbJsonLd items={breadcrumbs} />

      <PageHero
        title="Website Sitemap"
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Sitemap" },
        ]}
      />

      <SitemapView initialQuoteEnabled={quoteEnabled} />
    </>
  );
}
