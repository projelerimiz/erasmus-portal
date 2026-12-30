const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./src/env');
const { initDatabase } = require('./src/db');
const { handleApiRequest } = require('./src/routes');

const ROOT_DIR = __dirname;
loadEnv(ROOT_DIR);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT_DIR, 'data');
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.join(DATA_DIR, 'uploads');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function serveStaticFile(res, baseDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.resolve(baseDir, safePath);
  if (!fullPath.startsWith(path.resolve(baseDir))) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, SECURITY_HEADERS);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      ...SECURITY_HEADERS,
    });
    fs.createReadStream(fullPath).pipe(res);
  });
}

async function start() {
  const db = await initDatabase(ROOT_DIR, DATA_DIR);
  if (db.dialect === 'sqlite') {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname.startsWith('/api/')) {
      handleApiRequest(req, res, urlObj, db, { uploadsDir: UPLOADS_DIR });
      return;
    }

    if (pathname.startsWith('/uploads/')) {
      const fileName = pathname.slice('/uploads/'.length);
      serveStaticFile(res, UPLOADS_DIR, fileName);
      return;
    }

    if (pathname === '/' || pathname === '/index.html') {
      serveStaticFile(res, PUBLIC_DIR, 'index.html');
      return;
    }

    const assetPath = pathname.replace(/^\/+/, '');
    const candidate = path.resolve(PUBLIC_DIR, assetPath);
    if (
      candidate.startsWith(path.resolve(PUBLIC_DIR)) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      serveStaticFile(res, PUBLIC_DIR, assetPath);
      return;
    }

    serveStaticFile(res, PUBLIC_DIR, 'index.html');
  });

  server.listen(PORT, HOST, () => {
    console.log(`Erasmus+ Portal listening on http://${HOST}:${PORT}`);
    console.log(`Database (${db.dialect}): ${db.location}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
