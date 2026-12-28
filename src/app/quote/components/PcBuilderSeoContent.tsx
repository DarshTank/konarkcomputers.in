import Link from "next/link";
import { Phone } from "lucide-react";
import { BUSINESS } from "@/lib/business";
import { BreadcrumbJsonLd } from "@/components/Seo/BreadcrumbJsonLd";
import styles from "./PcBuilderSeoContent.module.css";

const PAGE_URL = `${BUSINESS.siteUrl}/quote`;

const STEPS = [
  {
    title: "Pick your parts or a ready build",
    text: "Choose a processor, motherboard, RAM, storage, graphics card, cabinet and more, category by category. Or enter your budget and pick one of the recommended PC builds.",
  },
  {
    title: "Compatibility is checked as you go",
    text: "The PC Builder checks your parts against each other, so you don't end up with a CPU that doesn't fit the motherboard or RAM the board can't use.",
  },
  {
    title: "See your hardware estimate",
    text: "The hardware estimate updates live with every part you add. GST is extra, and service charges are added only if applicable.",
  },
  {
    title: "Get your official quotation",
    text: "Submit your name and phone number to get a numbered quotation with a PDF and a private link you can open any time or send to us on WhatsApp.",
  },
];

const FAQS = [
  {
    q: "What is the Konark Computers PC Builder?",
    a: `It is a free online tool for building a custom desktop PC in Rajkot. You choose the components (or a recommended build for your budget), and it checks compatibility and shows a hardware price estimate, using the parts and prices from ${BUSINESS.name}.`,
  },
  {
    q: "Are the prices in the PC Builder final?",
    a: "No. They are estimates for the hardware parts only. GST will be charged extra, and service charges such as assembly or installation will be added only if applicable. Prices also depend on stock availability, and each quotation is valid for the period printed on it. Call us to confirm availability before you visit.",
  },
  {
    q: "Can I get a PC build for my budget?",
    a: "Yes. Enter your budget and the PC Builder suggests complete builds that fit it. You can select one as-is or change any part before getting your quotation.",
  },
  {
    q: "How do I get my quotation?",
    a: "Once your parts are selected, submit your name and phone number (email is optional). You get an official quotation number, a downloadable PDF, and a private link to view it online. If you add an email, a copy is sent to you too.",
  },
  {
    q: "Is a quotation an order?",
    a: "No. A quotation is a price estimate. Your order is confirmed only when we accept it, so you can compare options freely without any commitment.",
  },
  {
    q: "Where is Konark Computers in Rajkot?",
    a: `Our shop is at ${BUSINESS.address.street}, ${BUSINESS.address.city} (open ${BUSINESS.hoursDisplay}). You can also call ${BUSINESS.phoneDisplay}. We have served Rajkot since ${BUSINESS.foundingYear}.`,
  },
];

export function PcBuilderSeoContent() {
  const appSchema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "PC Builder by Konark Computers",
    url: PAGE_URL,
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any (web browser)",
    description:
      "Build a custom PC online in Rajkot: pick parts or a recommended build for your budget, with compatibility checks, live hardware price estimates and an instant PDF quotation.",
    offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
    provider: { "@type": "ComputerStore", name: BUSINESS.name, url: BUSINESS.siteUrl },
  };

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  const json = (data: object) => JSON.stringify(data).replace(/</g, "\\u003c");

  return (
    <section className={styles.seoSection} aria-labelledby="pc-builder-faq">
      <BreadcrumbJsonLd
        items={[
          { name: "Home", url: `${BUSINESS.siteUrl}/` },
          { name: "PC Builder", url: PAGE_URL },
        ]}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json(appSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json(faqSchema) }} />

      <div className={`${styles.inner} ${styles.faqLayout}`}>
        <div className={styles.faqAside}>
          <span className={styles.eyebrow}>Questions</span>
          <h2 id="pc-builder-faq" className={styles.heading}>PC Builder FAQs</h2>
          <p className={styles.faqIntro}>
            Everything you need to know about building and pricing your PC online.
          </p>

          <div className={styles.helpCard}>
            <span className={styles.helpTitle}>Still have a question?</span>
            <span className={styles.helpText}>Talk to our team, {BUSINESS.hoursDisplay}.</span>
            <a href={`tel:${BUSINESS.phone}`} className={`btn btn--primary ${styles.helpBtn}`}>
              <Phone size={16} />
              {BUSINESS.phoneDisplay}
            </a>
          </div>
        </div>

        <div>
          <div className={styles.faqList}>
            {FAQS.map((f, i) => (
              <details key={f.q} className={styles.faq}>
                <summary className={styles.faqQ}>
                  <span className={styles.faqNum}>{String(i + 1).padStart(2, "0")}</span>
                  <span className={styles.faqQText}>{f.q}</span>
                  <span className={styles.faqIcon} aria-hidden="true" />
                </summary>
                <p className={styles.faqA}>{f.a}</p>
              </details>
            ))}
          </div>

          <p className={styles.more}>
            Looking for single parts or repairs instead? Browse our{" "}
            <Link href="/products">computer parts catalogue</Link>, see our{" "}
            <Link href="/services">repair services</Link>, or{" "}
            <Link href="/contact">contact the shop</Link>.
          </p>
        </div>
      </div>
    </section>
  );
}

/** Intro + "how it works" steps, shown above the builder. */
export function PcBuilderIntro() {
  return (
    <section className={styles.introSection} aria-labelledby="pc-builder-about">
      <div className={styles.inner}>
        <div className={styles.introPanel}>
        <span className={styles.eyebrow}>New · PC Builder</span>
        <h2 id="pc-builder-about" className={styles.heading}>
          Build Your Custom PC Online in Rajkot
        </h2>
        <p className={styles.lead}>
          The {BUSINESS.name} PC Builder lets you plan a gaming, office or workstation PC from home.
          Choose every part yourself or start from a build that fits your budget, see a live
          hardware price estimate, and get an official quotation in minutes, from a Rajkot computer shop trusted
          since {BUSINESS.foundingYear}.
        </p>

        <h3 className={styles.subheading}>How it works</h3>
        <ol className={styles.steps}>
          {STEPS.map((step, i) => (
            <li key={step.title} className={styles.step}>
              <span className={styles.stepNum}>{i + 1}</span>
              <div>
                <h4 className={styles.stepTitle}>{step.title}</h4>
                <p className={styles.stepText}>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        </div>
      </div>
    </section>
  );
}
