---
name: read-pdf-image-ocr
description: OCR scanned PDFs and images (receipts, invoices, bank statements, contracts, forms, screenshots, handwriting) from public links into text, Markdown and table rows. Use when asked to read, extract text or tables from, or convert a PDF, scan, photo or screenshot that is available at a URL.
---

# Read PDFs and images: text, Markdown and tables

Runs the [PDF & Image OCR to Text, Markdown and Tables](https://apify.com/plinth-labs/pdf-image-ocr-text-extractor) Actor on Apify. One row per document.

## Needs
- `APIFY_TOKEN` in the environment (Apify Console → Settings → API & Integrations). Runs are billed to that account: **$0.002 per page** in standard mode, **$0.012 per page** in AI mode. Blank pages, failed files and skipped pages are free.
- Optional `GROQ_API_KEY`: with your own Groq key AI pages cost $0.002 and Groq bills you for the model directly. Pass it as `groqApiKey` in the input (AI mode only), read from the environment (`"$GROQ_API_KEY"`), never typed out.
- Never print either value or write it to a file.

## What it accepts
- Public links to PDFs (scanned or digital) and images: PNG, JPEG, WEBP, TIFF (multi-page), GIF, BMP. Dropbox and other share links set to "anyone with the link".
- **Not** files behind a login, Office files (ask for a PDF export) or HEIC photos (ask for JPEG). Local files must be uploaded somewhere public first; say so instead of guessing.

## Pick the mode
- `standard` (default): printed text in Latin-script languages, Chinese and Japanese. Digital PDFs are read exactly from their text layer.
- `ai`: handwriting, stamps, every other script (Arabic, Cyrillic, Hindi, Korean, Greek, Hebrew…), very messy layouts. Six times the price, so use it only when needed or when a standard run comes back with low `averageConfidence` (below about 0.8) or garbled text.

## Steps
1. Collect the links. If the user needs only some pages, pass `pages` (e.g. `"1-3, 7"`).
2. For big batches, tell the user the rough cost first (pages × $0.002, or × $0.012 in AI mode) and set `maxTotalPages` or the `maxTotalChargeUsd` query parameter.
3. Run it. If the `ocr_documents` MCP tool from this repo is available, call it (`format`: `markdown`, `text`, `tables` or `json`). Otherwise use the API:

```bash
curl -s -X POST "https://api.apify.com/v2/acts/plinth-labs~pdf-image-ocr-text-extractor/run-sync-get-dataset-items?maxTotalChargeUsd=1" \
  -H "Authorization: Bearer $APIFY_TOKEN" -H "Content-Type: application/json" \
  -d '{"urls":["https://example.com/invoice.pdf"]}'
```

   `run-sync-get-dataset-items` waits up to 5 minutes, enough for short documents. For long or many documents, start the run with `/runs`, poll `/v2/actor-runs/{id}?waitForFinish=60`, then read `/v2/datasets/{defaultDatasetId}/items`.
4. Deliver. For tables, take `tables[].rows` (first row is the header) and write CSV or JSON. For text, use `markdown` (keeps headings, lists and tables) or `text`; for long documents give the `markdownFileUrl`/`textFileUrl` link. Then do what the user wanted with it (summary, data entry, search).

## Reading the rows
- `status`: `OK`, `PARTIAL` (some pages failed, or the run hit its spending or `maxTotalPages` limit part-way), or free: `SKIPPED`, `ERROR`. The `error` and `notes` fields say why. Only the first 50 pages of each document are read by default (`maxPagesPerDocument`); later pages are skipped, noted and free, and the row stays `OK`.
- `pages[].method`: `text-layer`, `ocr` or `ai`. `averageConfidence` near 1 means a clean read.
- Check numbers that matter (totals, account numbers) against the source; OCR can misread a digit.
- Don't process identity documents or medical records, and only process documents the user has the right to process.
