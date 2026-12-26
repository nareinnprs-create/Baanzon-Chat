# Trust & citation verification (`trust.ts`)

Deterministic, offline-safe audit of `packages/api/src/india/core/trust.ts` and
its handlers (`verifyCitations` in `packages/api/src/india/core/handlers.ts`,
exposed through `trust_actions` `verify_citations` and `/verify-citations`).
No network lookups are made; every result is derived from the supplied text
and `sources` array.

## What is extracted

| Input | Detection | Citation shape |
| --- | --- | --- |
| URL in text | `https?://…` (trailing `.,;:)]` stripped) | `type: 'url'`, trusted only when hostname matches `TRUSTED_DOMAINS` (exact or subdomain) |
| DOI URL | `https://doi.org/…` or `https://dx.doi.org/…` | normalized to `https://doi.org/<doi>`, `type: 'reference'`, trusted, category `research` |
| DOI in text / sources | `10.<4-9 digits>/…`, bare DOI string, `doi:` prefix, or object `{ doi }` | same reference citation; duplicate DOI URL + bare DOI collapse to one citation |
| URL inside a supplied source string | e.g. `"Report https://gst.gov.in/…"` | extracts the URL and checks its domain (previously failed because the whole string was not a URL) |
| ISBN | `ISBN …`, `ISBN-10 …`, `ISBN-13 …`, or unlabelled 13-digit `978/979…` | `type: 'reference'`, `recognized` only when the ISBN-10/13 checksum is valid, `trusted: false` (a book identifier is not an authority) |
| Authority names | aliases of `TRUSTED_SOURCES` in text or sources (`ICMR`, `WHO`, `RBI`, `GST`, …) | `type: 'authority'`, trusted, with category + guidance |
| Other supplied sources | non-empty strings or `{ url, doi, isbn, title, source, publisher, name }` | `type: 'authority'`, recognized/trusted only if it matches a known alias |

Empty/whitespace sources and non-string objects without a usable field are
ignored. A non-array `sources` value is treated as `[]` instead of throwing.

## Flags and disclaimers

Flags are deterministic strings prefixed with a stable code:

- `absolute_claim: "…"` — `100% guaranteed`, `cure cancer`, `miracle cure`, `always works`, etc.
- `medical_claim_without_trusted_source` — health terms present without a trusted `health` source.
- `financial_claim_without_trusted_source` — finance terms without a trusted `finance` source.
- `business_claim_without_trusted_source` — scheme/GST/invoice terms without trusted `business` or `tax` source.
- `education_claim_without_trusted_source` — exam/university terms without a trusted `education` source.
- `unsourced_claims` — no citations at all while text contains digits or `according to|study|research|report`.
- `unrecognized_source: "…"` — `according to <Name>` where `<Name>` is not a known authority.
- `unrecognized_sources` — supplied sources exist but none is recognized.
- `invalid_isbn: "…"` — ISBN-shaped value fails its checksum.
- `empty_text` — text is empty/whitespace (handler rejects empty `text` with HTTP 400, direct callers still get a flag).

Disclaimers are appended per detected topic: medical (`Not medical advice…`),
finance (`Not investment advice…`), tax/GST (`Not tax or legal advice…`),
business/scheme (verify on DPIIT/Startup India/MSME portal), education
(verify with university/UGC/AICTE), and a generic official-source reminder.

## Trust score calibration

```
score = 100 - 15 * flags.length
if flags.length == 0: score += 5 * min(trustedCitations, 3)
score = clamp(score, 0, 100)
```

- Every flag costs 15 points (e.g. 1 flag → 85, 2 → 70).
- The trusted-source bonus (+5 per trusted citation, max 3) **only applies
  when there are zero flags**. Earlier code added the bonus unconditionally,
  so one flag plus three trusted authorities still scored 100/100; that is
  fixed and covered by `trust.spec.ts`.
- Valid ISBNs and unrecognized sources never count toward the trusted bonus.
- Score bands used by the UI copy: 100 clean, 70–85 needs review, ≤55 high risk.
  This calibration is heuristic and deterministic, not a probability.

## Handler behavior

`POST`/`trust_actions` `verify_citations` requires non-empty `text` and, when
present, `sources` must be an array; otherwise HTTP 400. The response is the
raw `{ citations, disclaimers, flags, trustScore }` object.

## Known limitations

- No live verification against DOI resolvers, ISBN registries or government
  sites; a syntactically valid DOI is trusted as a reference format.
- Domain matching trusts the whole subdomain of a listed government domain;
  look-alike domains (e.g. `icmr.gov.in.evil.com`) are not matched, but a
  compromised subdomain would be.
- Authority aliases are word-boundary keyword matches, so a passing mention of
  `WHO` or `GST` counts as a citation for that category.
- Claim detection is keyword-based (English + common transliterations), not
  semantic; mixed-language claims outside those keywords may not trigger a
  disclaimer or flag.
- ISBN extraction requires the `ISBN` label for ISBN-10 and accepts unlabelled
  13-digit `978/979` values; other identifier schemes (ISSN, PMID) are not yet
  recognized.
