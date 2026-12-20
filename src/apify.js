// Thin Apify API client: start the OCR Actor, wait for it, return the dataset rows.
export const ACTOR_ID = 'plinth-labs~pdf-image-ocr-text-extractor';
export const ACTOR_URL = 'https://apify.com/plinth-labs/pdf-image-ocr-text-extractor';
const API = process.env.APIFY_API_BASE_URL || 'https://api.apify.com';
const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'TIMED-OUT', 'ABORTED']);
// Keep tool results small enough for an agent's context window. Full files stay at markdownFileUrl/textFileUrl.
export const MAX_INLINE_CHARS = 40_000;
// Fields each format never shows, left out of the download so big batches stay small.
const OMIT = { markdown: 'text,tables,pages', text: 'markdown,tables,pages', tables: 'text,markdown,pages', json: 'text' };

async function call(path, { token, method = 'GET', body, fetchImpl = fetch } = {}) {
    const res = await fetchImpl(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
        let msg = text;
        try { msg = JSON.parse(text).error?.message ?? text; } catch { /* keep raw text */ }
        throw new Error(`Apify API ${res.status}: ${String(msg).slice(0, 300)}`);
    }
    return JSON.parse(text);
}

/** Map tool arguments to the Actor input. Only fields the caller set are sent. */
export function buildInput(args, { groqApiKey } = {}) {
    const input = { urls: args.urls };
    const copy = ['mode', 'pages', 'maxPagesPerDocument', 'maxTotalPages', 'detectTables', 'useTextLayer', 'includeLines'];
    for (const k of copy) if (args[k] !== undefined && args[k] !== '') input[k] = args[k];
    if (groqApiKey && input.mode === 'ai') {
        if (!groqApiKey.startsWith('gsk_')) throw new Error('GROQ_API_KEY does not look like a Groq key (it should start with "gsk_"). Fix it or unset it to use the built-in key.');
        input.groqApiKey = groqApiKey;
    }
    return input;
}

/**
 * @param {object} args tool arguments
 * @param {{apifyToken?: string, groqApiKey?: string, fetchImpl?: typeof fetch, maxWaitMs?: number}} opts
 */
export async function runOcr(args, { apifyToken, groqApiKey, fetchImpl = fetch, maxWaitMs = 30 * 60_000 } = {}) {
    if (!apifyToken) throw new Error('Set the APIFY_TOKEN environment variable (Apify Console → Settings → API & Integrations).');
    if (!Array.isArray(args?.urls) || !args.urls.length) throw new Error('Give at least one public link to a PDF or image in "urls".');
    const q = new URLSearchParams({ waitForFinish: '60' });
    if (args.maxTotalChargeUsd) q.set('maxTotalChargeUsd', String(args.maxTotalChargeUsd));
    const opts = { token: apifyToken, fetchImpl };
    let run = (await call(`/v2/acts/${ACTOR_ID}/runs?${q}`, { ...opts, method: 'POST', body: buildInput(args, { groqApiKey }) })).data;
    const deadline = Date.now() + maxWaitMs;
    while (!TERMINAL.has(run.status)) {
        if (Date.now() > deadline) throw new Error(`Run ${run.id} is still ${run.status}. Results will be in dataset ${run.defaultDatasetId} when it finishes.`);
        run = (await call(`/v2/actor-runs/${run.id}?waitForFinish=60`, opts)).data;
    }
    const omit = OMIT[args.format ?? 'markdown'] ?? '';
    const items = await call(`/v2/datasets/${run.defaultDatasetId}/items?clean=true&format=json${omit ? `&omit=${omit}` : ''}`, opts);
    if (run.status !== 'SUCCEEDED' && !items.length) throw new Error(`Run ${run.id} ended ${run.status}: ${run.statusMessage ?? 'no results'}`);
    return { run: { id: run.id, status: run.status, statusMessage: run.statusMessage, defaultDatasetId: run.defaultDatasetId }, items };
}

export function summarize(items, shaped = []) {
    const docs = items;
    const read = docs.filter((r) => r.status === 'OK' || r.status === 'PARTIAL');
    const pages = docs.reduce((s, r) => s + (r.chargedPages ?? 0), 0);
    const ai = docs.reduce((s, r) => s + (r.aiPages ?? 0), 0);
    const failed = docs.filter((r) => r.status !== 'OK' && r.status !== 'PARTIAL');
    const byStatus = {};
    for (const r of failed) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const failedText = failed.length ? `; not read (free): ${Object.entries(byStatus).map(([s, n]) => `${n} ${s}`).join(', ')}` : '';
    const aiText = ai ? ` (${ai} in AI mode)` : '';
    const cut = shaped.filter((r) => r.inlineCut && !r.moreRows).length;
    const more = shaped.find((r) => r.moreRows)?.moreRows ?? 0;
    let cutText = cut ? ` ${cut} document(s) cut short inline to save context; the full content is at the file links or in the run's dataset.` : '';
    if (more) cutText += ` ${more} more document(s) not listed inline; they are in the run's dataset.`;
    return `${read.length} of ${docs.length} documents read, ${pages} pages charged${aiText}${failedText}.${cutText}`;
}

/**
 * Shape rows for the agent: keep the fields it needs and cap the whole result (all rows together)
 * at about MAX_INLINE_CHARS so a long document or a big batch doesn't flood the context window.
 * Everything cut stays in markdownFileUrl/textFileUrl and in the run's dataset.
 * format: 'markdown' (default) | 'text' | 'tables' | 'json' (json = markdown + tables + per-page details)
 */
export function shapeItems(items, format = 'markdown', { datasetId } = {}) {
    let budget = MAX_INLINE_CHARS;
    const size = (v) => JSON.stringify(v).length + 2;
    const where = (out, urlField) => (out[urlField] ? `the file at ${urlField}` : `the run's dataset${datasetId ? ` ${datasetId}` : ''}`);
    const take = (out, field, value, urlField) => {
        if (value === undefined || value === null) return;
        if (Array.isArray(value) && value.length === 0) { out[field] = value; return; }
        const n = size(value) + field.length;
        if (n <= budget) { out[field] = value; budget -= n; return; }
        out.inlineCut = true;
        if (typeof value === 'string' && budget > 300) {
            let cut = value.slice(0, budget - 200);
            while (cut.length && size(cut) > budget - 200) cut = cut.slice(0, Math.floor(cut.length * 0.9));
            if (/[\ud800-\udbff]$/.test(cut)) cut = cut.slice(0, -1);
            out[field] = `${cut}\n…[cut here; full text in ${where(out, urlField)}]`;
        } else {
            out[field] = `[too long to show inline; full content in ${where(out, urlField)}]`;
        }
        budget -= size(out[field]);
    };
    const shapePages = (out, pages) => {
        const kept = [];
        for (const p of pages) {
            const small = drop({ page: p.page, method: p.method, confidence: p.confidence, charged: p.charged, note: p.note, width: p.width, height: p.height });
            const n = size(small);
            if (n > budget) break;
            budget -= n;
            if (Array.isArray(p.lines)) {
                const ln = size(p.lines);
                if (ln <= budget) { small.lines = p.lines; budget -= ln; } else { small.linesOmitted = true; out.inlineCut = true; }
            }
            kept.push(small);
        }
        out.pages = kept;
        if (kept.length < pages.length) { out.pagesOmitted = pages.length - kept.length; out.inlineCut = true; }
    };
    const notes = (r) => (r.notes?.length ? r.notes.slice(0, 5).concat(r.notes.length > 5 ? [`…and ${r.notes.length - 5} more notes`] : []) : undefined);
    const result = [];
    for (let i = 0; i < items.length; i++) {
        const r = items[i];
        const ok = r.status === 'OK' || r.status === 'PARTIAL';
        const out = ok
            ? drop({
                url: r.url, status: r.status, fileType: r.fileType, pageCount: r.pageCount, pagesProcessed: r.pagesProcessed,
                chargedPages: r.chargedPages, aiPages: r.aiPages || undefined, averageConfidence: r.averageConfidence, methods: r.methods,
                error: r.error, notes: notes(r), isSample: r.isSample || undefined,
                markdownFileUrl: r.markdownFileUrl, textFileUrl: r.textFileUrl,
            })
            : drop({ url: r.url, status: r.status, error: r.error, notes: notes(r) });
        const n = size(out);
        if (n > budget) {
            result.push({ moreRows: items.length - i, inlineCut: true, note: `${items.length - i} more document(s) not shown to save context; read them from ${datasetId ? `Apify dataset ${datasetId}` : "the run's dataset"}.` });
            break;
        }
        budget -= n;
        if (ok) {
            if (format === 'text') take(out, 'text', r.text, 'textFileUrl');
            else if (format === 'tables') take(out, 'tables', r.tables ?? [], 'markdownFileUrl');
            else {
                take(out, 'markdown', r.markdown, 'markdownFileUrl');
                if (format === 'json') {
                    take(out, 'tables', r.tables ?? [], 'markdownFileUrl');
                    shapePages(out, r.pages ?? []);
                }
            }
        }
        result.push(out);
    }
    return result;
}

function drop(o) {
    for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null) delete o[k];
    return o;
}
