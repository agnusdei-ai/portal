import Link from "next/link";

import { Card } from "@/components/ui";
import { isPublished, RELEASE_CATALOG } from "@/lib/releases/catalog";

/**
 * Release status and install guidance for the Bede and Locuto apps, inside
 * the private member area. The Portal itself is hosted and is never offered
 * for download. The page only informs: no form, no stored choice, no tracking.
 * Links show only after a publication approval is recorded
 * (docs/release-catalog.md).
 */
export default function ReleasesPage() {
  const published = isPublished(RELEASE_CATALOG);

  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <p className="text-sm text-ink-faint">
        <Link href="/portal" className="underline">
          Your home
        </Link>
      </p>
      <h1 className="mt-3 text-3xl font-semibold">Bede and Locuto apps</h1>
      <p className="mt-3 max-w-2xl text-ink-soft">
        The Portal is an online service. It runs on our servers, you reach it
        only after you sign in, and it is never installed or downloaded. Bede
        and Locuto are the separate apps you install on your own devices.
      </p>
      <p className="mt-3 max-w-2xl text-ink-soft">
        Each app has its own installer and its own identity. Installing one
        never signs you into the other or shares anything between them.
      </p>

      {!published && (
        <Card className="mt-6 bg-parchment-deep/40">
          <p className="text-sm text-ink-soft">
            No app is ready to install yet. We will add each link here only after
            the release has been approved, signed, and checked.
          </p>
        </Card>
      )}

      <div className="mt-8 space-y-6">
        {RELEASE_CATALOG.products.map((product) => (
          <section key={product.id}>
            <h2 className="text-xl font-semibold">{product.name}</h2>
            <p className="mt-1 text-sm text-ink-soft">{product.summary}</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {product.platforms.map((platform) => (
                <Card key={platform.os}>
                  <h3 className="text-base font-medium">{platform.os}</h3>
                  <p className="mt-2 text-sm text-ink-soft">{platform.guidance}</p>
                  {published &&
                    platform.artifacts.map((artifact) => (
                      <div key={artifact.file} className="mt-3 text-sm">
                        <a
                          href={artifact.url}
                          rel="noopener noreferrer"
                          className="font-medium text-brand underline"
                        >
                          {artifact.file}
                        </a>
                        <p className="mt-1 break-all text-xs text-ink-faint">
                          SHA-256 {artifact.sha256}
                        </p>
                      </div>
                    ))}
                </Card>
              ))}
            </div>
          </section>
        ))}
      </div>

      <Card className="mt-8 bg-parchment-deep/40">
        <h2 className="text-lg font-medium">Which versions work together</h2>
        <p className="mt-2 text-sm text-ink-soft">
          Bede does not need Locuto. Bede has a local-only link that would let
          Locuto ask it for a message draft you review before sending. That
          link is off, and it is not available for real use yet.
        </p>
        <p className="mt-3 text-xs text-ink-faint">
          Catalog {RELEASE_CATALOG.catalogVersion}, compatibility record{" "}
          {RELEASE_CATALOG.compatibility.recordVersion}.
        </p>
      </Card>
    </div>
  );
}
