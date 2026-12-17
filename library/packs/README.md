# Library packs

A library pack is a JSON file that adds parts, price updates and reviews to the
LiftCAD component library without changing the built-in library
(`js/data/library.js`). Packs are versioned (semantic versions) and sealed with
a SHA-256 hash of their content, so any edit after packing is detected.

## Pack format (`*.liftcad-pack.json`)

```json
{
  "format": "liftcad-pack",
  "formatVersion": 1,
  "pack":    { "id": "acme-motors", "name": "ACME motors", "version": "1.0.0", "author": "…", "description": "…", "date": "2026-12-17", "libraryVersion": "2026.12.2" },
  "parts":   [ { "id": "acme-m100-kv90", "cat": "motor", "brand": "ACME", "model": "M100 KV90", "url": "https://…datasheet", "massG": 2100, "usd": 890, "…": "same fields as built-in parts" } ],
  "prices":  [ { "id": "tm-mn1005-kv90", "usd": 845, "date": "2026-12-01", "source": "shop or quote reference" } ],
  "reviews": [ { "partId": "acme-m100-kv90", "partHash": "<sha256 of the part>", "decision": "approved", "reviewer": "…", "date": "2026-12-17", "note": "checked against datasheet rev. C" } ],
  "sha256": "<sha256 of pack + parts + prices + reviews>"
}
```

Rules:

- Part ids are lower-case letters, digits and hyphens, and must not clash with
  built-in ids. Built-in parts cannot be replaced by a pack – only re-priced
  through `prices`.
- Every part should link its datasheet or product page (`url`), and fields that
  are estimates should be listed in `est` (for example `"est": ["massG"]`).
- Prices are in USD (US street price, no tax). LiftCAD converts to EUR (ECB rate
  + 20 % VAT) and to Asia direct prices.
- A review is tied to the part's hash: if a part changes, its approval no longer
  counts until it is reviewed again.

## Contributing parts

1. In LiftCAD, add the parts with **+ Custom part** in the component library.
2. Open **File → Library packs & review → My parts**. Check the automated review
   (plausibility against similar library parts), fix what it flags, then
   **Export pack**.
3. Open a pull request that adds the file to this folder and an entry to
   `index.json`:
   `{ "file": "acme-motors-1.0.0.liftcad-pack.json", "id": "acme-motors", "name": "ACME motors", "version": "1.0.0", "description": "…", "parts": 3 }`
4. CI (`.github/workflows/validate-packs.yml`) runs
   `node tools/platform-test.mjs library/packs/*.json`: structure, hash,
   automated review and the index entries.
5. A maintainer opens the pack in **Review**, checks each part against its
   datasheet, approves or rejects it, saves the reviewed pack and commits it to
   the pull request. After merge, the pack appears under **Published packs** in
   every LiftCAD that is served from the repository.

Price updates follow the same path: **Library packs & review → Prices → Export
as price pack**.
