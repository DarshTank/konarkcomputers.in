import type { Metadata } from "next";
import { AdminShell } from "./AdminShell";

// The admin area must never appear in search results. robots.txt only asks
// crawlers not to fetch /admin; this noindex keeps the pages out of the index
// even if someone links to them.
export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | Admin | Konark Computers" },
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
