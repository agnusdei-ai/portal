# Release catalog (Bede and Locuto)

**Status:** implemented as information only. The catalog lists nothing for download until a publication approval is recorded. Source: `src/lib/releases/catalog.ts`; member page: `/portal/releases`.

## What co-release means here

One catalog, one versioned compatibility record, one publication approval. It does **not** mean a combined installer, a shared runtime, a shared identity, or a merged trust domain. Each product keeps its own packaging, signing, and evidence; Portal only lists what they have already produced.

## Publication rule

An artifact (file name, HTTPS URL, SHA-256) may be added only when all of these hold:

1. `approval` is set and its `catalogVersion` equals the catalog's `catalogVersion`. One approval covers both products' listing; it is not either product's security sign-off.
2. The digest equals the one in the product's own release evidence (Locuto `release-evidence/<version>/artifact-sha256.txt`; Bede's installer checksum manifest), and the artifact was signed by that product's own process.
3. The product's own release gates are recorded as met in its own repository, not here. Portal copies no gate status, so there is one source of truth for each.

`tests/release-catalog.test.mjs` enforces 1 and the digest and URL form. 2 and 3 are the approver's evidence review.

## Out of scope for this catalog

Contact handoff, messaging-channel ownership checks, any provisioning API, installation or download tracking, and new cryptography. The catalog has no form, stored choice, or account link. `docs/messaging-channels.md` still governs those future items.

## Compatibility record

`compatibility.pins` names the commits whose evidence the record was reconciled against. `compatibility.link` states the one thing the products share: the optional, local-only Bede draft capability, protocol version 1, off by default (Bede decision 60, Locuto `bede-ipc-spec.md` §5.1). Changing a pin or the link version means a new `catalogVersion` and a new approval.
