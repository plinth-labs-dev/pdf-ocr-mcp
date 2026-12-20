<img src="assets/icon.png" alt="PDF OCR MCP icon" width="96" align="right">

# PDF OCR MCP: scanned PDFs and images → text, Markdown and tables

**Give your AI agent a link to a scanned PDF, a photo of a receipt or a screenshot and get back clean text, LLM-ready Markdown and every table as rows.** Digital PDFs are read exactly from their text layer; scans are OCRed; AI mode reads handwriting, stamps and any script. No Tesseract, no Python, no GPU to install.

Works with **Claude Code, Claude Desktop, Cursor, VS Code, Codex** and any MCP client. Ships as an **MCP server** and an **Agent Skill** (`SKILL.md`).

[![npm](https://img.shields.io/npm/v/pdf-ocr-mcp)](https://www.npmjs.com/package/pdf-ocr-mcp)
[![Glama MCP server](https://img.shields.io/badge/Glama-MCP%20server-6D5DFC)](https://glama.ai/mcp/servers/plinth-labs-dev/pdf-ocr-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Runs on Apify](https://img.shields.io/badge/runs%20on-Apify-97d700)](https://apify.com/plinth-labs/pdf-image-ocr-text-extractor)

> **Paid per use, disclosed up front:** OCR runs on the [PDF & Image OCR to Text, Markdown and Tables](https://apify.com/plinth-labs/pdf-image-ocr-text-extractor) Actor on Apify, made by us (Plinth Labs). It costs **$0.002 per page** ($2 per 1,000 pages), or **$0.012 per page in AI mode**, plus a $0.00005 run-start fee, billed to your Apify account. Blank pages, failed downloads and skipped pages are free. If you'd rather run OCR yourself, see [How it compares](#how-it-compares).

## Quick start (60 seconds)

1. Get an Apify API token: free account → Console → Settings → API & Integrations.
2. Add the server.

**Claude Code**
```bash
claude mcp add pdf-ocr -e APIFY_TOKEN=your-token -- npx -y pdf-ocr-mcp
```

**Claude Desktop, Cursor, VS Code, Windsurf** (`mcpServers` config)
```json
{
  "mcpServers": {
    "pdf-ocr": {
      "command": "npx",
      "args": ["-y", "pdf-ocr-mcp"],
      "env": { "APIFY_TOKEN": "your-token" }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`)
```toml
[mcp_servers.pdf-ocr]
command = "npx"
args = ["-y", "pdf-ocr-mcp"]
env = { APIFY_TOKEN = "your-token" }
```

3. Ask your agent:
- *"Pull the line items from this invoice into a CSV: https://example.com/invoice-4471.pdf"*
- *"OCR pages 1–5 of this scanned contract and summarise the termination clauses: https://example.com/contract-scan.pdf"*
- *"Read this handwritten note in AI mode and type it up: https://example.com/note.jpg"*

Tokens are read from environment variables only. Don't paste them into chat.

## Tool: `ocr_documents`

| Argument | Type | |
|---|---|---|
| `urls` | string[] | **Required.** Public links to PDFs or images (PNG, JPEG, WEBP, TIFF incl. multi-page, GIF, BMP). Dropbox and other share links set to "anyone with the link" work |
| `format` | `markdown` · `text` · `tables` · `json` | What to return inline. `json` = Markdown + tables + per-page details. Default `markdown` |
| `mode` | `standard` · `ai` | `standard` ($0.002/page): printed text in Latin-script languages, Chinese and Japanese. `ai` ($0.012/page): handwriting, stamps, every other script, messy layouts |
| `pages` | string | Which pages, e.g. `"1-3, 7, 10-"`. Default all |
| `maxPagesPerDocument` | integer | Later pages are skipped and free. Default 50 |
| `maxTotalPages` | integer | Stop the run after this many pages |
| `detectTables` | boolean | Tables as rows and Markdown tables. Default true |
| `useTextLayer` | boolean | Read digital PDFs' exact text instead of OCR. Default true |
| `includeLines` | boolean | Every line with confidence and bounding box (with `format: "json"`) |
| `maxTotalChargeUsd` | number | Hard spending cap for the run |

It returns a one-line summary (*"2 of 3 documents read, 14 pages charged; not read (free): 1 ERROR"*) and one row per document, with links to the full `.md` and `.txt` files. Inline content is capped at about 40,000 characters per call (shared by all documents) so it doesn't flood the agent's context. Anything cut stays in the full `.md`/`.txt` files and in the run's Apify dataset, and the summary line says when something was cut.

### Example output (`format: "markdown"`)
```json
{
  "url": "https://example.com/invoice-4471.pdf",
  "status": "OK",
  "fileType": "pdf",
  "pageCount": 1,
  "pagesProcessed": 1,
  "chargedPages": 1,
  "averageConfidence": 0.995,
  "methods": ["ocr"],
  "markdown": "ACME Supplies Ltd.\n\nInvoice No. 2026-4471 Date: 20 December 2026\n\n| Description | Qty | Unit price | Amount |\n|---|---|---|---|\n| Widget A, stainless | 3 | 12.50 | 37.50 |\n| Gadget B (blue) | 1 | 99.00 | 99.00 |",
  "markdownFileUrl": "https://api.apify.com/v2/key-value-stores/…/records/0001-invoice-4471.pdf.md",
  "textFileUrl": "https://api.apify.com/v2/key-value-stores/…/records/0001-invoice-4471.pdf.txt"
}
```

## Agent Skill

No MCP needed: copy [`skills/read-pdf-image-ocr/`](skills/read-pdf-image-ocr/SKILL.md) into your skills folder (Claude Code: `~/.claude/skills/` or `.claude/skills/` in a project). The agent then knows when to OCR, which mode to pick, how to cap the cost and how to turn tables into CSV. It calls the API with `curl` if the MCP tool isn't installed.

## No install: Apify's hosted MCP server

```json
{ "mcpServers": { "apify": { "url": "https://mcp.apify.com?tools=plinth-labs/pdf-image-ocr-text-extractor" } } }
```

## What it can and can't read

- ✅ Scanned and digital PDFs (digital ones are read exactly, no OCR errors), multi-page TIFF, PNG, JPEG, WEBP, GIF, BMP
- ✅ Tables in invoices, receipts, bank statements and price lists, as rows and Markdown tables
- ✅ Pages photographed sideways or upside down, and slightly tilted scans (turned and straightened automatically)
- ✅ Standard mode: printed text in Latin-script languages (English, Spanish, German, French, Portuguese, Italian, Dutch, Polish, Czech, Turkish, Vietnamese, Indonesian and about 40 more), Chinese and Japanese
- ✅ AI mode: handwriting, stamps, Arabic, Cyrillic, Hindi, Korean, Greek, Hebrew, Thai and other scripts, complex layouts
- ❌ Files behind a login, Office files (DOCX, XLSX, PPTX: export to PDF first), HEIC photos (convert to JPEG)
- ❌ Standard mode doesn't read handwriting or other scripts. Use AI mode for those.

## How it compares

| | This MCP | Local Tesseract / PaddleOCR MCP | Sending pages to a vision LLM yourself | Big-cloud document APIs |
|---|---|---|---|---|
| Setup | one token | install engine + models | write glue code | cloud account, billing, SDK |
| Input | any public link, multi-page PDF/TIFF | local files | images you prepare | upload or bucket |
| Digital PDFs read exactly | ✅ text layer first | ❌ OCRs everything | ❌ | ✅ |
| Tables as rows | ✅ | ❌ or extra step | prompt-dependent | ✅ |
| Handwriting / any script | ✅ AI mode | weak | ✅ | ✅ |
| Cost | $0.002/page, $0.012 AI | free (your hardware) | model tokens plus your time | per-page cloud pricing |

If you OCR millions of pages and like maintaining code, a local engine is cheaper. This server is for when you want links in and Markdown and tables out without building the download, rendering, orientation and table steps.

## Pricing

- **$0.002 per page** that returns text (scanned page OCRed, or digital PDF page read from its text layer). A 10-page scan costs $0.02; 1,000 pages cost $2.
- **AI mode: $0.012 per page.** With your own Groq key (`GROQ_API_KEY` env var) AI pages cost $0.002 and Groq bills you for the model directly.
- Plus Apify's tiny run-start fee ($0.00005 per run per GB of memory).
- Never charged: blank pages, failed downloads, unsupported files and pages skipped by your limits. On Apify's free plan, AI mode reads up to 5 pages per run with the built-in key; later pages use standard OCR.

## Privacy

Files are downloaded into the Actor run on Apify, processed and deleted when the run ends. Results stay in your own Apify account. In standard mode nothing leaves Apify. In AI mode each page image is sent to Groq's API to be read; Groq's documentation says it doesn't keep inference data by default, apart from temporary logs (up to 30 days) when it investigates errors or abuse. Don't use it for identity documents or medical records, and only process documents you have the right to process.

## Development

```bash
git clone https://github.com/plinth-labs-dev/pdf-ocr-mcp.git
cd pdf-ocr-mcp && npm install && npm test   # tests run against a local mock of the Apify API
```

MIT licensed. Made by [Plinth Labs](https://apify.com/plinth-labs). Also by us: [Transcription & Subtitles MCP](https://github.com/plinth-labs-dev/transcription-subtitles-mcp) and [Bulk PageSpeed & Core Web Vitals MCP](https://github.com/plinth-labs-dev/bulk-pagespeed-mcp). Bugs and feature requests: open an issue here or on the [Actor's Issues tab](https://apify.com/plinth-labs/pdf-image-ocr-text-extractor/issues).
