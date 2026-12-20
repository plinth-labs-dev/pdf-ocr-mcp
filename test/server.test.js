import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startMock, ROWS } from './mock-apify.mjs';
import { summarize, shapeItems, buildInput, MAX_INLINE_CHARS } from '../src/apify.js';

const open = [];
after(async () => { for (const c of open) await c.close().catch(() => {}); });

async function connect(env) {
    const client = new Client({ name: 'test', version: '1.0.0' });
    open.push(client);
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ['src/index.js'], env: { PATH: process.env.PATH, ...env } }));
    return client;
}

test('lists one tool with urls required, without any token set', async () => {
    const client = await connect({});
    const { tools } = await client.listTools();
    assert.equal(tools.length, 1);
    assert.equal(tools[0].name, 'ocr_documents');
    assert.deepEqual(tools[0].inputSchema.required, ['urls']);
    await client.close();
});

test('runs the Actor, polls, returns summary and shaped rows; token only in header, Groq key only in AI mode', async () => {
    const { server, calls, base } = await startMock();
    open.push({ close: async () => server.close() });
    const client = await connect({ APIFY_TOKEN: 'good', GROQ_API_KEY: 'gsk_x', APIFY_API_BASE_URL: base });
    let r = await client.callTool({ name: 'ocr_documents', arguments: { urls: ['https://x.com/invoice.pdf'], mode: 'ai', pages: '1-3', maxTotalChargeUsd: 0.5 } });
    assert.equal(r.isError, false);
    assert.match(r.content[0].text, /2 of 4 documents read, 51 pages charged \(2 in AI mode\); not read \(free\): 1 ERROR, 1 SKIPPED/);
    const rows = JSON.parse(r.content[1].text);
    assert.equal(rows.length, 4);
    assert.equal(rows[0].markdown, ROWS[0].markdown);
    assert.equal(rows[0].text, undefined);
    assert.equal(rows[0].pages, undefined);
    assert.equal(rows[0].markdownFileUrl, 'https://kv/i.md');
    assert.equal(rows[2].error, ROWS[2].error);
    let start = calls.filter((c) => c.method === 'POST').at(-1);
    assert.match(start.url, /maxTotalChargeUsd=0.5/);
    assert.deepEqual(start.body, { urls: ['https://x.com/invoice.pdf'], mode: 'ai', pages: '1-3', groqApiKey: 'gsk_x' });
    r = await client.callTool({ name: 'ocr_documents', arguments: { urls: ['https://x.com/invoice.pdf'] } });
    start = calls.filter((c) => c.method === 'POST').at(-1);
    assert.deepEqual(start.body, { urls: ['https://x.com/invoice.pdf'] });
    assert.ok(calls.every((c) => !c.url.includes('token=')));
    const reads = calls.filter((c) => c.url.startsWith('/v2/datasets/'));
    assert.match(reads[0].url, /omit=text,tables,pages/);
    assert.match(r.content[0].text, /full rows in Apify dataset ds1/);
    await client.close(); server.close();
});

test('a malformed GROQ_API_KEY gives a clear error before any run starts', async () => {
    const { server, calls, base } = await startMock();
    open.push({ close: async () => server.close() });
    const client = await connect({ APIFY_TOKEN: 'good', GROQ_API_KEY: 'sk-wrong', APIFY_API_BASE_URL: base });
    const r = await client.callTool({ name: 'ocr_documents', arguments: { urls: ['https://x.com/a.pdf'], mode: 'ai' } });
    assert.equal(r.isError, true); assert.match(r.content[0].text, /gsk_/);
    assert.equal(calls.length, 0);
    await client.close(); server.close();
});

test('a FAILED run with no rows is an error with the reason', async () => {
    const { server, base } = await startMock({ failRun: true });
    open.push({ close: async () => server.close() });
    const client = await connect({ APIFY_TOKEN: 'good', APIFY_API_BASE_URL: base });
    const r = await client.callTool({ name: 'ocr_documents', arguments: { urls: ['https://x.com/a.pdf'] } });
    assert.equal(r.isError, true); assert.match(r.content[0].text, /ended FAILED: out of memory/);
    await client.close(); server.close();
});

test('clear errors: missing token, bad token, empty urls', async () => {
    const { server, base } = await startMock();
    open.push({ close: async () => server.close() });
    let client = await connect({ APIFY_API_BASE_URL: base });
    let r = await client.callTool({ name: 'ocr_documents', arguments: { urls: ['https://x.com/a.pdf'] } });
    assert.equal(r.isError, true); assert.match(r.content[0].text, /APIFY_TOKEN/);
    await client.close();
    client = await connect({ APIFY_TOKEN: 'wrong', APIFY_API_BASE_URL: base });
    r = await client.callTool({ name: 'ocr_documents', arguments: { urls: ['https://x.com/a.pdf'] } });
    assert.equal(r.isError, true); assert.match(r.content[0].text, /401/);
    r = await client.callTool({ name: 'ocr_documents', arguments: { urls: [] } });
    assert.equal(r.isError, true);
    await client.close(); server.close();
});

test('formats: text, tables, json adds tables and pages; long text is cut with a pointer to the file', () => {
    const text = shapeItems(ROWS, 'text');
    assert.equal(text[0].text, ROWS[0].text); assert.equal(text[0].markdown, undefined);
    assert.equal(text[1].inlineCut, true);
    assert.match(text[1].text, /cut here; full text in the file at textFileUrl/);
    assert.ok(JSON.stringify(text).length < MAX_INLINE_CHARS + 2000, `output ${JSON.stringify(text).length}`);
    const tables = shapeItems(ROWS, 'tables');
    assert.deepEqual(tables[0].tables, ROWS[0].tables); assert.equal(tables[0].markdown, undefined);
    const json = shapeItems(ROWS, 'json');
    assert.deepEqual(json[0].tables, ROWS[0].tables);
    assert.equal(json[0].pages[0].method, 'ocr');
    assert.equal(json[0].pages[0].text, undefined);
    assert.match(shapeItems(ROWS)[1].markdown, /the file at markdownFileUrl/);
    assert.deepEqual(json[1].notes, ['2 pages failed to download.']);
});

test('buildInput keeps only set fields and sends the Groq key only in AI mode', () => {
    assert.deepEqual(buildInput({ urls: ['u'], format: 'json', pages: '' }), { urls: ['u'] });
    assert.deepEqual(buildInput({ urls: ['u'], detectTables: false, maxTotalPages: 0 }), { urls: ['u'], detectTables: false, maxTotalPages: 0 });
    assert.deepEqual(buildInput({ urls: ['u'] }, { groqApiKey: 'gsk' }), { urls: ['u'] });
    assert.deepEqual(buildInput({ urls: ['u'], mode: 'ai' }, { groqApiKey: 'gsk_x' }), { urls: ['u'], mode: 'ai', groqApiKey: 'gsk_x' });
    assert.equal(summarize([]), '0 of 0 documents read, 0 pages charged.');
});

test('json with lines: line boxes and then whole pages are dropped page by page when over budget', () => {
    const line = { text: 'x'.repeat(50), confidence: 0.9, box: [0, 0, 10, 10] };
    const pages = Array.from({ length: 30 }, (_, i) => ({ page: i + 1, method: 'ocr', confidence: 0.9, charged: true, width: 1700, height: 2200, lines: Array(300).fill(line) }));
    const [row] = shapeItems([{ url: 'u', status: 'OK', markdown: 'short', tables: [], pages, markdownFileUrl: 'm' }], 'json');
    assert.equal(row.pages.length, 30);
    assert.ok(row.pages.every((p) => p.method === 'ocr' && p.width === 1700 && p.charged === true));
    assert.ok(Array.isArray(row.pages[0].lines));
    assert.equal(row.pages[29].linesOmitted, true);
    assert.equal(row.inlineCut, true);
    assert.ok(JSON.stringify(row).length < MAX_INLINE_CHARS + 5000);
});

test('the inline budget is shared across documents, and a cut without a file link points to the dataset', () => {
    const big = 'a'.repeat(39_000);
    const rows = shapeItems([
        { url: '1', status: 'OK', markdown: big, markdownFileUrl: 'm1' },
        { url: '2', status: 'OK', markdown: 'b'.repeat(5000) },
    ]);
    assert.equal(rows[0].markdown, big);
    assert.equal(rows[1].inlineCut, true);
    assert.match(rows[1].markdown, /the run's dataset/);
    assert.match(summarize([{ status: 'OK', chargedPages: 1 }], rows), /1 document\(s\) cut short inline/);
});

test('the whole result stays bounded: 1,000-page json, 1,000 documents, 2,000 notes; empty tables stay arrays', () => {
    const pages = Array.from({ length: 1000 }, (_, i) => ({ page: i + 1, method: 'ocr', confidence: 0.91, charged: true, note: 'Turned 90 degrees.' }));
    const json = shapeItems([{ url: 'u', status: 'OK', markdown: 'm'.repeat(30_000), tables: [], pages, markdownFileUrl: 'm' }], 'json', { datasetId: 'ds9' });
    assert.ok(JSON.stringify(json).length < MAX_INLINE_CHARS + 2000, `json ${JSON.stringify(json).length}`);
    assert.deepEqual(json[0].tables, []);
    assert.ok(json[0].pagesOmitted > 0);
    const docs = Array.from({ length: 1000 }, (_, i) => ({ url: `https://x.com/${i}.pdf`, status: 'OK', chargedPages: 1, markdown: 'short text', markdownFileUrl: `https://kv/${i}.md`, textFileUrl: `https://kv/${i}.txt` }));
    const many = shapeItems(docs, 'markdown', { datasetId: 'ds9' });
    assert.ok(JSON.stringify(many).length < MAX_INLINE_CHARS + 2000, `many ${JSON.stringify(many).length}`);
    assert.ok(many.at(-1).moreRows > 0);
    assert.match(many.at(-1).note, /ds9/);
    assert.match(summarize(docs, many), /more document\(s\) not listed inline/);
    const noisy = shapeItems([{ url: 'u', status: 'PARTIAL', notes: Array(2000).fill('Page failed to render.'), markdown: 'x' }]);
    assert.ok(JSON.stringify(noisy).length < 2000);
    assert.match(noisy[0].notes.at(-1), /1995 more notes/);
    const quotes = shapeItems([{ url: 'u', status: 'OK', markdown: '"\f'.repeat(40_000), markdownFileUrl: 'm' }]);
    assert.ok(JSON.stringify(quotes).length < MAX_INLINE_CHARS + 2000, `quotes ${JSON.stringify(quotes).length}`);
});
