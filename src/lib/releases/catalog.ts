/**
 * The release catalog for the shared Bede and Locuto release: one catalog, one
 * compatibility record, one publication approval. See docs/release-catalog.md.
 * The catalog installs nothing, tracks nothing, and links no accounts. Each
 * product keeps its own installer, identity, runtime, and signing.
 *
 * An approval names a SHA-256 digest of the whole release set (every field
 * except `approval`). Changing a URL, digest, platform, channel, revision, or
 * compatibility field voids the approval, so approval is always the last step.
 * tests/release-catalog.test.mjs checks this.
 */
import { createHash } from "node:crypto";

export type Artifact = {
  file: string;
  url: string;
  /** Lowercase hex SHA-256 of `file`, as recorded in the product's own release evidence. */
  sha256: string;
  /** The release channel this file ships in, such as "play" or "independent-build". */
  channel: string;
  /** Names the product's own signing identity. Never holds key material. */
  signingIdentityRef: string;
  /** Where the product's own evidence bundle records this file. */
  evidenceRef: string;
};

export type PlatformEntry = {
  os: string;
  /** What a member should do on this platform, taken from the product's own packaging record. */
  guidance: string;
  artifacts: Artifact[];
};

export type ProductEntry = {
  id: "bede" | "locuto";
  name: string;
  summary: string;
  /** The product's release identity and source commit. Null until it cuts one. */
  release: null | { id: string; sourceRevision: string };
  platforms: PlatformEntry[];
};

export const RELEASE_CATALOG = {
  catalogVersion: "0.1.0",
  /**
   * The one publication approval, recorded last. It stays null until the named
   * release approver records it. It is left out of the release-set digest, so
   * editing it cannot approve different artifacts.
   */
  approval: null as null | {
    ref: string;
    approvedBy: string;
    approvedAt: string;
    /** releaseSetDigest() of the set that was reviewed. */
    releaseSetDigest: string;
    /** The owner's authorization reference for each included release identity. */
    ownerAuthorizationRefs: Record<string, string>;
  },
  /**
   * Versioned compatibility record. Each pin is the commit whose evidence this
   * record was checked against. Changing a pin means a new catalogVersion.
   */
  compatibility: {
    recordVersion: 1,
    pins: {
      portal: "7c443b7",
      bede: "d3ee72d",
      locuto: "0f4f571",
    },
    link: {
      /** Locuto bede-ipc-spec.md §4 and Bede framing.py PROTOCOL_VERSION. */
      protocolVersion: 1,
      vectors: "agnusdei-ai/locuto@0f4f57150 docs/bede-ipc-vectors.md",
      capability: "PrepareUserReviewableSendDraft",
      /** Bede entry 60: the listener ships off. Turning it on is a separate, held decision. */
      defaultState: "off",
      /** No interoperability claim until pinned cross-product evidence is recorded here. */
      interoperabilityEvidenceRef: null as string | null,
    },
  },
  products: [
    {
      id: "bede",
      name: "Bede",
      summary:
        "Your household learning companion. It runs on your own computer, not on Agnus Dei's servers.",
      release: null,
      platforms: [
        {
          os: "Mac, Windows, or Linux",
          guidance:
            "Bede installs on a computer you control, using Docker or the installer for your system. The installers are still being prepared for release.",
          artifacts: [],
        },
      ],
    },
    {
      id: "locuto",
      name: "Locuto",
      summary:
        "Agnus Dei's separate private messenger. Its identity and recovery stay inside the Locuto app, apart from your Portal account.",
      release: null,
      platforms: [
        {
          os: "Android",
          guidance:
            "Google Play will be the main source. We also plan a second build that is signed independently of Google. When it is ready, this page will list its checksum so you can check it before you install.",
          artifacts: [],
        },
        {
          os: "iPhone and iPad",
          guidance:
            "On an iPhone or iPad, Locuto can only be installed through TestFlight or the App Store. Neither is ready yet.",
          artifacts: [],
        },
      ],
    },
  ] as ProductEntry[],
};

export type ReleaseCatalog = typeof RELEASE_CATALOG;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** SHA-256 over every field except `approval`. Reviewers sign off on this value. */
export function releaseSetDigest(catalog: ReleaseCatalog): string {
  const { approval: _approval, ...releaseSet } = catalog;
  return createHash("sha256").update(canonical(releaseSet)).digest("hex");
}

/**
 * Links show only when the approval names the digest of this exact release set
 * and includes an owner authorization for every product that has a release.
 */
export function isPublished(catalog: ReleaseCatalog): boolean {
  const a = catalog.approval;
  if (a === null || a.releaseSetDigest !== releaseSetDigest(catalog)) return false;
  return catalog.products.every(
    (p) => p.release === null || Boolean(a.ownerAuthorizationRefs[p.id]),
  );
}
