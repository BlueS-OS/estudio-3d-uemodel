// Servidor local autónomo: interfaz y recursos UModel viven en esta carpeta.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { folderId, indexFolder, resolveAsset, listEntry } = require('./local-models');

const root = __dirname;
const defaultCatalogFile = path.join(root, 'data', 'models.local.json');
const runtimeFiles = [
  'engine/ueformat.js', 'engine/paths.js', 'engine/materials.js', 'engine/rig.js', 'engine/viewer.js', 'engine/zip.js',
  'engine/lib/three.module.min.js', 'engine/lib/OrbitControls.js',
  'css/wuwa-theme.css', 'data/viewer-data.js', 'data/mirror-manifest.json',
  'mirror/mirror.js', 'mirror/resource',
];
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
};

function resolveFile(url) {
  const decoded = decodeURIComponent(url.split(/[?#]/, 1)[0]);
  if (decoded.includes('\\') || decoded.includes('\0')) return null;
  const segments = decoded.split('/');
  if (segments.some((part) => part === '..' || part === '.')) return null;
  const relative = segments[1] === 'studio' ? segments.slice(2) : segments.slice(1);
  const file = path.resolve(root, ...relative, relative.length && relative.at(-1) ? '' : 'index.html');
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  return file;
}

function createServer({ catalogFile = defaultCatalogFile, runtimeRoot = root } = {}) {
  const hasRuntime = () => runtimeFiles.every((file) => fs.existsSync(path.join(runtimeRoot, file)));
  const imports = new Map();
  const savedFolders = new Map();
  function persist(next) {
    fs.mkdirSync(path.dirname(catalogFile), { recursive: true });
    const temp = catalogFile + '.tmp';
    fs.writeFileSync(temp, JSON.stringify([...next.values()], null, 2));
    fs.renameSync(temp, catalogFile);
  }
  function isLocalWrite(req) {
    return req.headers.origin === `http://${req.headers.host}` && /^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '');
  }
  try {
    for (const folder of JSON.parse(fs.readFileSync(catalogFile, 'utf8'))) {
      if (typeof folder !== 'string' || !path.isAbsolute(folder)) continue;
      savedFolders.set(folderId(folder), folder);
      try { const entry = indexFolder(folder); imports.set(entry.id, entry); }
      catch (error) { console.warn(`No se pudo reabrir ${folder}: ${error.message}`); }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Catálogo local inválido: ${error.message}`);
  }
  return http.createServer((req, res) => {
    const url = req.url.split('?', 1)[0];
    if ((url === '/' || url === '/index.html' || url === '/studio/' || url === '/studio/index.html') && !hasRuntime()) {
      res.writeHead(302, { Location: '/setup.html', 'Cache-Control': 'no-store' });
      return res.end();
    }
    const remove = /^\/api\/models\/([a-f0-9]{16})$/.exec(url);
    if (remove) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.method !== 'DELETE') { res.writeHead(405); return res.end(JSON.stringify({ error: 'Método no permitido.' })); }
      if (!isLocalWrite(req)) { res.writeHead(403); return res.end(JSON.stringify({ error: 'Solicitud local no autorizada.' })); }
      if (!savedFolders.has(remove[1])) { res.writeHead(404); return res.end(JSON.stringify({ error: 'Carpeta no registrada.' })); }
      const next = new Map(savedFolders);
      next.delete(remove[1]);
      try { persist(next); savedFolders.delete(remove[1]); imports.delete(remove[1]); res.end(JSON.stringify({ ok: true })); }
      catch (error) { res.writeHead(500); res.end(JSON.stringify({ error: error.message })); }
      return;
    }
    if (url === '/api/models') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'GET') return res.end(JSON.stringify([...savedFolders].map(([id, folder]) =>
        imports.has(id) ? listEntry(imports.get(id)) : { id, folder, models: [], animations: 0, animationPaths: [], files: 0, unavailable: true })));
      if (req.method !== 'POST') { res.writeHead(405); return res.end(JSON.stringify({ error: 'Método no permitido.' })); }
      if (!isLocalWrite(req) || !req.headers['content-type']?.startsWith('application/json')) {
        res.writeHead(403); return res.end(JSON.stringify({ error: 'Solicitud local no autorizada.' }));
      }
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 8192) { res.writeHead(413); res.end(JSON.stringify({ error: 'Ruta demasiado larga.' })); req.destroy(); }
      });
      req.on('end', () => {
        if (res.writableEnded) return;
        try {
          const folder = JSON.parse(body).folder;
          if (typeof folder !== 'string' || folder.length > 2048) throw new Error('Introduce la ruta absoluta de una carpeta.');
          const clean = folder.trim().replace(/^"(.*)"$/, '$1');
          const entry = indexFolder(clean);
          const next = new Map(savedFolders);
          next.set(entry.id, entry.folder);
          persist(next);
          savedFolders.set(entry.id, entry.folder);
          imports.set(entry.id, entry);
          res.writeHead(201); res.end(JSON.stringify(listEntry(entry)));
        } catch (error) {
          res.writeHead(400); res.end(JSON.stringify({ error: error.message }));
        }
      });
      return;
    }
    if (url.startsWith('/api/assets/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      const match = /^\/api\/assets\/([a-f0-9]{16})\/(.+)$/.exec(url);
      let requested;
      try { requested = match && decodeURIComponent(match[2]); } catch { /* URL inválida */ }
      const entry = match && imports.get(match[1]);
      const file = entry && resolveAsset(entry, requested);
      if (!file) {
        res.writeHead(req.url.includes('?optional=1') ? 204 : 404);
        return res.end();
      }
      return sendFile(req, res, file);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    let file;
    try { file = resolveFile(req.url); }
    catch { res.writeHead(400); return res.end('Invalid URL'); }
    if (!file) { res.writeHead(403); return res.end('Forbidden'); }
    if (file === defaultCatalogFile || file === defaultCatalogFile + '.tmp') { res.writeHead(403); return res.end('Forbidden'); }
    sendFile(req, res, file);
  });
}

function sendFile(req, res, file) {
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) { res.writeHead(404); return res.end('Not found'); }
      const headers = {
        'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      };
      let start = 0;
      let end = stat.size - 1;
      if (req.headers.range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        if (!match || (!match[1] && !match[2])) {
          res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
          return res.end();
        }
        if (!match[1]) {
          const suffix = Number(match[2]);
          start = Math.max(0, stat.size - suffix);
        } else {
          start = Number(match[1]);
          end = match[2] ? Number(match[2]) : end;
        }
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= stat.size || end < 0) {
          res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
          return res.end();
        }
        end = Math.min(end, stat.size - 1);
        headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
      }
      headers['Content-Length'] = Math.max(0, end - start + 1);
      res.writeHead(req.headers.range ? 206 : 200, headers);
      if (req.method === 'HEAD' || stat.size === 0) return res.end();
      fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    });
}

if (require.main === module) {
  const port = Number(process.argv[2] || process.env.PORT || 8790);
  createServer().listen(port, '127.0.0.1', () => {
    const missing = runtimeFiles.filter((file) => !fs.existsSync(path.join(root, file)));
    if (missing.length) console.log(`Configura recursos autorizados para habilitar el visor: ${missing.join(', ')}`);
    console.log(`WuWa Studio: http://127.0.0.1:${port}/studio/`);
  });
}

module.exports = { createServer, resolveFile };
