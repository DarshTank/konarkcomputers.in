import type { ReactNode } from "react";
import { PageHero } from "@/components/PageHero/PageHero";
import styles from "./LegalDocument.module.css";

interface LegalDocumentProps {
  title: string;
  breadcrumbLabel: string;
  /** This page's path, for breadcrumb structured data (e.g. "/terms"). */
  path: string;
  /** Shown as "Last updated: …". Change it whenever the text changes. */
  lastUpdated: string;
  children: ReactNode;
}

/** Shared layout for the privacy policy and terms pages. */
export function LegalDocument({ title, breadcrumbLabel, path, lastUpdated, children }: LegalDocumentProps) {
  return (
    <>
      <PageHero title={title} breadcrumb={[{ label: "Home", href: "/" }, { label: breadcrumbLabel }]}
        path={path}
      />
      <section className={styles.section}>
        <div className={`container ${styles.inner}`}>
          <article className={styles.card}>
            <p className={styles.updated}>Last updated: {lastUpdated}</p>
            <div className={styles.body}>{children}</div>
          </article>
        </div>
      </section>
    </>
  );
}

/** The highlighted "how to reach us" box at the end of a legal page. */
export function LegalContact({ children }: { children: ReactNode }) {
  return <div className={styles.contact}>{children}</div>;
}
