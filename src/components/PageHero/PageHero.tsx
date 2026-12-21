import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { BreadcrumbJsonLd } from "@/components/Seo/BreadcrumbJsonLd";
import { BUSINESS } from "@/lib/business";
import styles from "./PageHero.module.css";

interface PageHeroProps {
  title: string;
  breadcrumb: { label: string; href?: string }[];
  /** Optional content under the breadcrumb, e.g. a short notice. */
  children?: ReactNode;
  /**
   * This page's path (e.g. "/about"). When given, the breadcrumb is also
   * output as BreadcrumbList structured data for search engines.
   */
  path?: string;
}

export function PageHero({ title, breadcrumb, children, path }: PageHeroProps) {
  return (
    <section className={styles.hero}>
      {path && (
        <BreadcrumbJsonLd
          items={breadcrumb.map((item, i) => ({
            name: item.label,
            url: `${BUSINESS.siteUrl}${item.href ?? (i === breadcrumb.length - 1 ? path : "/")}`,
          }))}
        />
      )}
      <div className={styles.grid} />
      <div className={`container ${styles.content}`}>
        <h1 className={styles.title}>{title}</h1>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          {breadcrumb.map((item, i) => (
            <span key={i} className={styles.breadcrumbItem}>
              {i > 0 && <ChevronRight size={14} className={styles.separator} />}
              {item.href ? (
                <Link href={item.href} className={styles.breadcrumbLink}>
                  {item.label}
                </Link>
              ) : (
                <span className={styles.breadcrumbCurrent}>{item.label}</span>
              )}
            </span>
          ))}
        </nav>
        {children && <div className={styles.extra}>{children}</div>}
      </div>
    </section>
  );
}
