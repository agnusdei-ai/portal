/**
 * The one release catalog for the coordinated Bede and Locuto release, with its
 * one compatibility record and its one publication approval. Docs:
 * docs/release-catalog.md. Nothing here installs, tracks, or links accounts;
 * each product keeps its own installer, identity, runtime, and signing.
 *
 * Publication rule: approval binds to a SHA-256 digest of the whole release
 * set (everything except `approval`), so changing any URL, digest, platform,
 * channel, revision, or compatibility field invalidates it. Approval is the
 * last step. tests/release-catalog.test.mjs holds that line.
 */
import { createHash } from "node:crypto";

export type Artifact = {
  file: string;
  url: string;
  /** Lowercase hex SHA-256 of `file`, as recorded in the product's own release evidence. */
  sha256: string;
  /** Which release channel this file belongs to, for example "play" or "independent-build". */
  channel: string;
  /** Names the product's own signing identity; never key material. */
  signingIdentityRef: string;
  /** Path of the product's own evidence bundle entry for this file. */
  evidenceRef: string;
};

export type PlatformEntry = {
  os: string;
  /** What a member does on this platform, from the product's own packaging record. */
  guidance: string;
  artifacts: Artifact[];
};

export type ProductEntry = {
  id: "bede" | "locuto";
  name: string;
  summary: string;
  /** The product's own release identity and source commit; null until one is cut. */
  release: null | { id: string; sourceRevision: string };
  platforms: PlatformEntry[];
};

export const RELEASE_CATALOG = {
  catalogVersion: "0.1.0",
  /**
   * The single publication approval, recorded last. Null until the release
   * approver named in the approved delegation amendment records it. It is not
   * part of the release-set digest, so it cannot authorize different artifacts.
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
   * Versioned compatibility record. Pins are the repository commits whose
   * evidence this record was reconciled against; change them only with a new
   * catalogVersion.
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
      /** Bede entry 60: the listener ships off. Enabling it is held separately. */
      defaultState: "off",
      /** Interoperability is not claimed until pinned cross-product evidence is added here. */
      interoperabilityEvidenceRef: null as string | null,
    },
  },
  products: [
    {
      id: "bede",
      name: "Bede",
      summary:
        "Your household learning companion. It runs on your own computer, not on Agnus Dei servers.",
      release: null,
      platforms: [
        {
          os: "Mac, Windows, or Linux",
          guidance:
            "Bede installs on a computer you control, using Docker or the native installer for your system. The installers are still in release preparation.",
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
            "Google Play will be the main source. A second build, signed independently of Google, will be offered alongside it; when it is, this page will list its checksum so you can verify it before installing.",
          artifacts: [],
        },
        {
          os: "iPhone and iPad",
          guidance:
            "Apple's TestFlight and App Store are the only ways to install on iOS. Neither is available yet.",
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

/** SHA-256 over every field except `approval`. Reviewers approve this value. */
export function releaseSetDigest(catalog: ReleaseCatalog): string {
  const { approval: _approval, ...releaseSet } = catalog;
  return createHash("sha256").update(canonical(releaseSet)).digest("hex");
}

/**
 * Links are shown only when the approval names the digest of exactly this
 * release set and carries an owner authorization for every product that has a
 * release identity.
 */
export function isPublished(catalog: ReleaseCatalog): boolean {
  const a = catalog.approval;
  if (a === null || a.releaseSetDigest !== releaseSetDigest(catalog)) return false;
  return catalog.products.every(
    (p) => p.release === null || Boolean(a.ownerAuthorizationRefs[p.id]),
  );
}
