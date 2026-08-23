import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { request as httpRequest } from 'node:http';
const STATIC = 'C:/ishield/artifacts/gym-app/dist/public';
const MIME = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf'};
createServer((req, res) => {
  if (req.url.startsWith('/api/')) {
    const o = { hostname:'localhost', port:8080, path:req.url, method:req.method, headers:{...req.headers, host:'localhost:8080'} };
    const p = httpRequest(o, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', (e) => { res.writeHead(502); res.end('API error: ' + e.message); });
    req.pipe(p);
    return;
  }
  let f = join(STATIC, req.url.split('?')[0]);
  if (!existsSync(f) || statSync(f).isDirectory()) f = join(STATIC, 'index.html');
  if (!existsSync(f)) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, {'Content-Type': MIME[extname(f)] || 'application/octet-stream'});
  createReadStream(f).pipe(res);
}).listen(3000, () => console.log('Proxy listening on port 3000'));