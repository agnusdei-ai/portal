/**
 * The one release catalog for the coordinated Bede and Locuto release, with its
 * one compatibility record and its one publication approval. Docs:
 * docs/release-catalog.md. Nothing here installs, tracks, or links accounts;
 * each product keeps its own installer, identity, runtime, and signing.
 *
 * Publication rule: no artifact may exist while `approval` is null, and every
 * artifact carries a digest the member can check. tests/release-catalog.test.mjs
 * holds that line.
 */
export type Artifact = {
  file: string;
  url: string;
  /** Lowercase hex SHA-256 of `file`, as recorded in the product's own release evidence. */
  sha256: string;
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
  platforms: PlatformEntry[];
};

export const RELEASE_CATALOG = {
  catalogVersion: "0.1.0",
  /** The single publication approval for both products. Null until the owner (or the delegate named in the approved delegation amendment) records it. */
  approval: null as null | {
    ref: string;
    approvedBy: string;
    approvedAt: string;
    catalogVersion: string;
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
      /** Bede entry 60: the listener ships off; turning it on is the family's own choice. */
      defaultState: "off",
    },
  },
  products: [
    {
      id: "bede",
      name: "Bede",
      summary:
        "Your household learning companion. It runs on your own computer, not on Agnus Dei servers.",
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

/** Artifacts are shown only under a recorded approval for this catalog version. */
export function isPublished(catalog: ReleaseCatalog): boolean {
  return catalog.approval !== null && catalog.approval.catalogVersion === catalog.catalogVersion;
}
