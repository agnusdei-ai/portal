# Release catalog (Bede and Locuto)

**Status:** implemented as an inert catalog. It lists nothing for download until a publication approval is recorded. Source: `src/lib/releases/catalog.ts`; member page: `/portal/releases`. Merging this does not authorize any download or production publication.

## What co-release means here

One catalog, one versioned compatibility record, one publication approval. It does **not** mean a combined installer, a shared runtime, a shared identity, or a merged trust domain. Each product keeps its own packaging, signing, and evidence; Portal only lists what they have already produced.

## Approval binds to the whole release set

Approval names `releaseSetDigest(catalog)`: a SHA-256 over every field except `approval` (catalog schema version, each product's release identity and source revision, every platform and its guidance, every artifact's URL, digest, channel, signing-identity reference and evidence reference, and the compatibility record). Prepare the complete release set first; approve last. Any change to those fields invalidates the approval and needs a newly reviewed set. Changing approval metadata alone cannot authorize different artifacts. Approval must also carry the owner's authorization reference for each product that has a release identity. `tests/release-catalog.test.mjs` mutates each field while keeping the version string and requires publication to fail. This is an existing digest primitive, not new cryptography.

## Publication rule

An artifact may be listed only when all of these hold:

1. Approval matches the release-set digest and carries the owner authorization references.
2. Each artifact digest equals the one in the product's own release evidence, and the file was signed by that product's own process.
3. Every gate applicable to each included product, platform, artifact, and release channel is recorded as met in that product's own repository, not here. A deferred platform stays unavailable and exposes no link; deferring does not waive its gates.

Items 2 and 3 are the named evidence reviewers' responsibility; the test cannot check them.

## Connector claims

The catalog may list independently usable products with the Bede-Locuto connector off and stated as unavailable for real use. A specific interoperability claim needs pinned cross-product evidence in `compatibility.link.interoperabilityEvidenceRef`, which is null today. Enabling the connector for real use is a separate, held decision.

## Access and licensing

The catalog lists installers only. Access to an installer does not grant, deny, or establish a product license or messaging entitlement, and does not create a Portal-to-Locuto identity link or an installation record. Hosting and access policy (public or member-gated) await owner approval.

## Withdrawal

Clearing `approval` or removing a link withdraws the current set; restoring a withdrawn set requires approval again. Today the catalog is source code and the page is prerendered, so a withdrawal reaches members only after a deploy. A runbook step must demonstrate the withdrawn page being served before this gate is called complete.

## Out of scope

Contact handoff, messaging-channel ownership checks, any provisioning API, installation or download tracking, and new cryptography. The catalog has no form, stored choice, or account link. `docs/messaging-channels.md` still governs those future items.
