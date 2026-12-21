import type { Metadata } from "next";
import Link from "next/link";
import { LegalContact, LegalDocument } from "@/components/LegalDocument/LegalDocument";
import { BUSINESS } from "@/lib/business";
import { OG_IMAGES } from "@/lib/seo";

const TITLE = "Privacy Policy";
const DESCRIPTION = `How ${BUSINESS.name}, Rajkot, collects, uses and protects the personal information you share through our website, quotations and contact form.`;

export const metadata: Metadata = {
  metadataBase: new URL(BUSINESS.siteUrl),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/privacy-policy" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/privacy-policy", images: OG_IMAGES },
};

export default function PrivacyPolicyPage() {
  return (
    <LegalDocument title={TITLE} breadcrumbLabel={TITLE} path="/privacy-policy" lastUpdated="12 December 2026">
      <p>
        {BUSINESS.name} (&quot;we&quot;, &quot;us&quot;) runs this website, {BUSINESS.siteUrl.replace(/^https?:\/\//, "")}, and a
        computer sales and repair workshop at {BUSINESS.address.full}. This policy explains what personal information we
        collect through the website, why we collect it, and the choices you have. By using the website you agree to this
        policy.
      </p>

      <h2>1. Information we collect</h2>
      <p>We only collect information you choose to give us, plus basic technical data needed to run the website.</p>
      <ul>
        <li>
          <strong>Quotation requests:</strong> your name, phone number, and optionally your email address, city, state,
          company name, GSTIN and any notes, together with the products and services you selected.
        </li>
        <li>
          <strong>Contact form:</strong> your name, email address, subject and message.
        </li>
        <li>
          <strong>Problem reports:</strong> if you use &quot;Report a problem&quot; on the quotation page, the type of
          problem and your description, optionally your name, phone number and email address, plus the page address, the
          items in your quote and your browser type, so we can find and fix the problem.
        </li>
        <li>
          <strong>Usage data:</strong> if website analytics is enabled, Google Analytics records how the website is used
          (pages visited, device and browser type, approximate location and similar information) using cookies.
        </li>
        <li>
          <strong>Abuse prevention:</strong> to stop spam and repeated automated requests, we keep a one-way scrambled
          (hashed) form of your IP address for a short time. It cannot be turned back into your IP address.
        </li>
        <li>
          <strong>Staff sign-in:</strong> our admin area uses Google sign-in for authorised staff only. Customers never
          need an account.
        </li>
      </ul>

      <h2>2. How we use your information</h2>
      <ul>
        <li>To prepare your quotation, email it to you with a PDF copy, and give you a private link to view it online.</li>
        <li>To reply to your enquiries and contact you about your quotation, order or repair.</li>
        <li>To prepare GST-compliant quotations and invoices, and to keep the business records the law requires.</li>
        <li>To keep the website secure, prevent abuse and understand how we can improve it.</li>
      </ul>
      <p>We do not sell, rent or trade your personal information, and we do not send marketing emails.</p>

      <h2>3. Who we share it with</h2>
      <p>
        We share information only with the service providers that run this website for us, and only so they can provide
        their service:
      </p>
      <ul>
        <li>
          <strong>Supabase</strong>: secure database hosting where quotations and website data are stored.
        </li>
        <li>
          <strong>Vercel</strong>: website hosting.
        </li>
        <li>
          <strong>Google</strong>: email delivery (Gmail), website analytics (Google Analytics), the map on our contact
          page (Google Maps) and staff sign-in.
        </li>
      </ul>
      <p>
        These providers may store data on servers outside India. We may also disclose information when the law requires
        it, for example to tax authorities or in response to a valid legal request.
      </p>

      <h2>4. Cookies</h2>
      <p>
        The website itself does not use cookies to track customers. Google Analytics and the embedded Google Map may set
        their own cookies. You can block or delete cookies in your browser settings; the website will still work, including
        quotations. Staff who sign in to the admin area receive a sign-in cookie that keeps them logged in.
      </p>

      <h2>5. How long we keep it</h2>
      <p>
        We keep quotations and related details for as long as we need them to serve you and for as long as Indian tax and
        accounting laws (such as GST record-keeping rules) require. Contact-form messages are kept only as long as needed to
        deal with your enquiry. Abuse-prevention data is deleted automatically within a short period.
      </p>

      <h2>6. How we protect it</h2>
      <p>
        Data is sent over encrypted HTTPS connections and stored with access restricted to authorised staff. Each online
        quotation link contains a long random code, so only people you share the link with can open it. No system is
        perfectly secure, but we take reasonable steps to protect your information.
      </p>

      <h2>7. Your rights</h2>
      <p>
        Under India&apos;s Digital Personal Data Protection Act, 2023, you may ask us to tell you what personal information
        we hold about you, correct it, or delete it (except where we must keep it by law). You can also withdraw consent for
        future use. To make a request, contact us using the details below; we will respond within a reasonable time.
      </p>

      <h2>8. Children</h2>
      <p>
        The website is meant for adults and businesses. We do not knowingly collect personal information from children under
        18.
      </p>

      <h2>9. Changes to this policy</h2>
      <p>
        We may update this policy from time to time. The &quot;Last updated&quot; date at the top shows when it last
        changed. Please also read our <Link href="/terms">Terms of Service</Link>.
      </p>

      <h2>10. Contact us</h2>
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
