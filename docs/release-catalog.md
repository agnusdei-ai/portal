# Release catalog for Bede and Locuto

The Portal is a private, hosted service. Members reach it only after signing in, and it is never distributed, installed, or offered for download. This catalog lists the separate Bede and Locuto apps and nothing else.

The catalog lists no app until a publication approval is recorded. The data is in `src/lib/releases/catalog.ts` and signed-in members see it at `/portal/releases`. Merging this code does not authorize any release.

## What a shared release means

Bede and Locuto share one catalog, one compatibility record, and one publication approval. They do not share an installer, a runtime, an identity, or a trust domain. Each product keeps its own packaging, signing, and evidence. The Portal only lists what the products have already produced.

## How approval works

An approval names `releaseSetDigest(catalog)`, a SHA-256 over every field except `approval`. That covers the catalog version, each product's release identity and source revision, every platform and its guidance, each artifact's URL, digest, channel, signing reference, and evidence reference, and the compatibility record.

Prepare the whole release set first and approve it last. If any of those fields changes, the approval stops matching and the new set needs a fresh review. Editing the approval record alone cannot approve different files. An approval also needs the owner's authorization reference for each product that has a release. `tests/release-catalog.test.mjs` changes each field while the version number stays the same and checks that publication fails. The digest is an ordinary SHA-256, so this adds no new cryptography.

## When an artifact may be listed

All three must be true:

1. The approval matches the release-set digest and includes the owner authorization references.
2. The artifact's digest matches the product's own release evidence, and the product's own process signed the file.
3. Every gate that applies to the product, platform, artifact, and release channel is recorded as met in that product's repository. The Portal does not copy gate status. A platform that is deferred stays unavailable and shows no link, and deferring it does not waive its gates.

The named evidence reviewers check items 2 and 3. The tests cannot.

## The Bede and Locuto link

The catalog can list both products as independently usable while the connector between them is off and described as unavailable for real use. A claim that the two work together needs pinned interoperability evidence in `compatibility.link.interoperabilityEvidenceRef`, which is empty today. Turning the connector on for real use is a separate decision that is still on hold.

## Access and licensing

The catalog lists app installers only. Having an installer does not grant, deny, or prove a product license or a messaging entitlement. It creates no link between a Portal account and a Locuto identity, and it records no installation.

The page is part of the private member area, so it needs a sign-in. The Portal shows links and checksums. It does not serve app files itself, and each file stays with the product that builds and signs it. Where those files are hosted is for the owner to decide.

## Withdrawing a release

Clearing `approval` or removing a link withdraws the current release set. Putting a withdrawn set back needs a new approval. The catalog is source code and the page is prerendered, so a withdrawal reaches members only after a deploy. Before this gate counts as done, a runbook step must show the withdrawn page being served.

## Out of scope

Contact handoff, checks that a member controls a messaging channel, a provisioning API, install or download tracking, and new cryptography. The catalog has no form, no stored choice, and no account link. `docs/messaging-channels.md` still covers those future items.
