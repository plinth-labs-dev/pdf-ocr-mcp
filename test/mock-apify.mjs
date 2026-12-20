// Local stand-in for the Apify API used by the tests.
import http from 'node:http';

const LONG = 'word '.repeat(12_000); // 60k chars, over the inline cap
export const ROWS = [
    { url: 'https://x.com/invoice.pdf', status: 'OK', fileType: 'pdf', pageCount: 1, pagesProcessed: 1, chargedPages: 1, aiPages: 0,
        averageConfidence: 0.99, methods: ['ocr'], text: 'Invoice 4471\nWidget A 37.50', markdown: '# Invoice 4471\n\n| Item | Amount |\n|---|---|\n| Widget A | 37.50 |',
        tables: [{ page: 1, rows: [['Item', 'Amount'], ['Widget A', '37.50']] }],
        pages: [{ page: 1, method: 'ocr', confidence: 0.99, charged: true, text: 'x', markdown: 'x', tables: [] }],
        markdownFileUrl: 'https://kv/i.md', textFileUrl: 'https://kv/i.txt', notes: [] },
    { url: 'https://x.com/long.pdf', status: 'PARTIAL', fileType: 'pdf', pageCount: 80, pagesProcessed: 50, chargedPages: 50, aiPages: 2,
        text: LONG, markdown: LONG, tables: [], pages: [], markdownFileUrl: 'https://kv/l.md', textFileUrl: 'https://kv/l.txt', notes: ['2 pages failed to download.'] },
    { url: 'https://x.com/page.html', status: 'ERROR', error: 'This link is a web page, not a PDF or image.', notes: [] },
    { url: 'https://x.com/more.pdf', status: 'SKIPPED', error: 'Spending limit reached.' },
];

export function startMock({ failRun = false } = {}) {
    const calls = [];
    let polls = 0;
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
            const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
            if (req.headers.authorization !== 'Bearer good') return send(401, { error: { type: 'user-or-token-not-found', message: 'User was not found or authentication token is not valid' } });
            if (req.method === 'POST' && req.url.startsWith('/v2/acts/plinth-labs~pdf-image-ocr-text-extractor/runs')) return send(201, { data: { id: 'run1', status: 'RUNNING', defaultDatasetId: 'ds1' } });
            if (req.url.startsWith('/v2/actor-runs/run1')) { polls++; return send(200, { data: { id: 'run1', status: polls > 1 ? (failRun ? 'FAILED' : 'SUCCEEDED') : 'RUNNING', statusMessage: failRun ? 'out of memory' : undefined, defaultDatasetId: 'ds1' } }); }
            if (req.url.startsWith('/v2/datasets/ds1/items')) return send(200, failRun ? [] : ROWS);
            send(404, { error: { message: 'not found' } });
        });
    });
    return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, calls, base: `http://127.0.0.1:${server.address().port}` })));
}
