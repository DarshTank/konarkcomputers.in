import type { Metadata } from "next";
import Link from "next/link";
import { LegalContact, LegalDocument } from "@/components/LegalDocument/LegalDocument";
import { BUSINESS } from "@/lib/business";
import { OG_IMAGES } from "@/lib/seo";

const TITLE = "Terms of Service";
const DESCRIPTION = `The terms for using the ${BUSINESS.name} website, online quotations, products and repair services in Rajkot.`;

export const metadata: Metadata = {
  metadataBase: new URL(BUSINESS.siteUrl),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/terms" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/terms", images: OG_IMAGES },
};

export default function TermsPage() {
  return (
    <LegalDocument title={TITLE} breadcrumbLabel={TITLE} path="/terms" lastUpdated="22 December 2026">
      <p>
        These terms apply to your use of the {BUSINESS.name} website and the online quotations it provides. By using the
        website you agree to them. If you do not agree, please do not use the website.
      </p>

      <h2>1. About us</h2>
      <p>
        {BUSINESS.name} is a computer sales, repair and IT support business at {BUSINESS.address.full}, serving customers
        since {BUSINESS.foundingYear}.
      </p>

      <h2>2. Online quotations</h2>
      <ul>
        <li>
          A quotation is a price estimate, not an order, invoice or contract. An order is confirmed only when we accept it
          directly with you.
        </li>
        <li>
          Each quotation is valid for the period shown on it. Prices shown are estimates for the hardware parts only. GST
          at the applicable rate will be charged extra, and service charges such as assembly or installation will be added
          only if applicable.
        </li>
        <li>
          Hardware prices change often, sometimes daily, because of supplier prices, stock and exchange rates, so prices and availability on a quotation may vary. We confirm the final price
          before you buy, and the amount on your invoice is final.
        </li>
        <li>
          Compatibility checks and suggested PC builds are guidance to help you choose parts. Please confirm your final
          configuration with us before purchase.
        </li>
        <li>
          If a price or detail on the website or a quotation is clearly wrong because of an error, we may correct it before
          accepting your order.
        </li>
      </ul>

      <h2>3. Products and warranty</h2>
      <ul>
        <li>
          Product photos and specifications are for illustration and may differ slightly from the product supplied.
        </li>
        <li>
          New products carry the manufacturer&apos;s (OEM) warranty, handled under that manufacturer&apos;s terms. We will
          help you with warranty claims.
        </li>
        <li>Refurbished products and repair work carry the warranty, if any, that we state at the time of sale.</li>
      </ul>

      <h2>4. Repair and support services</h2>
      <ul>
        <li>Repair charges shown on the website are starting prices; we confirm the final charge after inspecting your device.</li>
        <li>
          Please back up your data before handing over a device. We take care with every device, but we cannot be responsible
          for loss of data or software during repair.
        </li>
      </ul>

      <h2>5. Using the website</h2>
      <p>You agree not to:</p>
      <ul>
        <li>submit false information or quotation requests in someone else&apos;s name;</li>
        <li>send spam, automated requests or anything that disrupts the website; or</li>
        <li>try to access parts of the website, such as the admin area, that you are not authorised to use.</li>
      </ul>

      <h2>6. Intellectual property</h2>
      <p>
        The website&apos;s content, design, logo and the {BUSINESS.name} name belong to us. Product names and brands belong to
        their respective owners and are used only to identify products. You may not copy or reuse our content for commercial
        purposes without our written permission.
      </p>

      <h2>7. Third-party links and services</h2>
      <p>
        The website links to and uses third-party services such as Google Maps and Google reviews. We are not responsible for
        their content or how they handle your information.
      </p>

      <h2>8. Limitation of liability</h2>
      <p>
        We work to keep the website accurate and available, but it is provided &quot;as is&quot;. To the extent the law
        allows, we are not liable for indirect or consequential losses arising from use of the website or quotations. Our
        liability for any product or service is limited to the amount you paid for it. Nothing in these terms limits your
        rights under the Consumer Protection Act, 2019.
      </p>

      <h2>9. Privacy</h2>
      <p>
        How we handle your personal information is explained in our <Link href="/privacy-policy">Privacy Policy</Link>.
      </p>

      <h2>10. Governing law</h2>
      <p>
        These terms are governed by the laws of India. Any dispute is subject to the exclusive jurisdiction of the courts at
        Rajkot, Gujarat.
      </p>

      <h2>11. Changes to these terms</h2>
      <p>
        We may update these terms from time to time. The &quot;Last updated&quot; date at the top shows when they last changed.
        Continuing to use the website after a change means you accept the updated terms.
      </p>

      <h2>12. Contact us</h2>
      <LegalContact>
        <p>
          <strong>{BUSINESS.name}</strong>
          <br />
          {BUSINESS.address.full}
          <br />
          Phone: <a href={`tel:${BUSINESS.phone}`}>{BUSINESS.phoneDisplay}</a>
          <br />
          Email: <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
        </p>
      </LegalContact>
    </LegalDocument>
  );
}
