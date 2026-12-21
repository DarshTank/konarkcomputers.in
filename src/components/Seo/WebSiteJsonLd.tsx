import { BUSINESS } from "@/lib/business";

/**
 * WebSite structured data for the home page. Google uses it to pick the
 * site name shown in search results. The brand name is "Konark Computers"
 * only: do not add alternate names.
 */
export function WebSiteJsonLd() {
  const schema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: BUSINESS.name,
    url: `${BUSINESS.siteUrl}/`,
    inLanguage: "en-IN",
  };

  const jsonString = JSON.stringify(schema).replace(/</g, "\\u003c");

  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonString }} />;
}
