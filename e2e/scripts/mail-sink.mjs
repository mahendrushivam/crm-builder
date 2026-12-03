// A tiny stand-in for Mailpit (https://mailpit.axllent.org) for local e2e runs without Docker.
// Implements the parts of Mailpit's HTTP API the app and the tests use:
//   POST /api/v1/send          (the app's "mailpit" transport)
//   GET  /api/v1/messages      (newest first)
//   GET  /api/v1/message/:id   (Text and HTML bodies)
//   DELETE /api/v1/messages
// CI uses the real Mailpit container instead (set MAILPIT_URL).
import http from 'node:http';

const port = Number(process.argv[2] ?? 8026);
let messages = [];
let counter = 0;

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    if (req.method === 'POST' && url.pathname === '/api/v1/send') {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        counter += 1;
        const message = {
          ID: `sink-${counter}`,
          Created: new Date().toISOString(),
          From: { Address: body.From?.Email, Name: body.From?.Name ?? '' },
          To: (body.To ?? []).map((t) => ({ Address: t.Email, Name: t.Name ?? '' })),
          ReplyTo: (body.ReplyTo ?? []).map((t) => ({ Address: t.Email, Name: t.Name ?? '' })),
          Subject: body.Subject ?? '',
          Text: body.Text ?? '',
          HTML: body.HTML ?? '',
        };
        messages.unshift(message);
        send(res, 200, { ID: message.ID });
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/messages') {
      const summaries = messages.map(({ Text: _t, HTML: _h, ...rest }) => rest);
      return send(res, 200, { total: messages.length, messages: summaries });
    }
    if (req.method === 'DELETE' && url.pathname === '/api/v1/messages') {
      messages = [];
      return send(res, 200, {});
    }
    const match = /^\/api\/v1\/message\/([^/]+)$/.exec(url.pathname);
    if (req.method === 'GET' && match) {
      const message = messages.find((m) => m.ID === match[1]);
      return message ? send(res, 200, message) : send(res, 404, { error: 'not found' });
    }
    send(res, 404, { error: 'not found' });
  })
  .listen(port, () => console.log(`Mail sink listening on http://localhost:${port}`));
