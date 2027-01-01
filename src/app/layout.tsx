import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Agnus Dei — homeschool resources and community",
    template: "%s · Agnus Dei",
  },
  description:
    "Explore homeschool co-ops, find curriculum, and exchange learning materials. Browse without an account.",
};

// The script nonce is per request, so no page may be built ahead of time.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
