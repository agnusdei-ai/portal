import type { Metadata } from "next";

import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Agnus Dei — homeschool resources and community",
    template: "%s · Agnus Dei",
  },
  description:
    "Explore homeschool co-ops, find curriculum, and exchange learning materials. Browse without an account.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
