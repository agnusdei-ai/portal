import type { Metadata } from "next";

import "./globals.css";

// A nonce reaches only HTML rendered per request; prerendered pages would ship
// scripts the strict-dynamic policy blocks (middleware.ts).
export const dynamic = "force-dynamic";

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
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
