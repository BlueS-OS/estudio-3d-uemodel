// Descarga los recursos del visor y genera data/mirror-manifest.json.
// Reanudable: ejecuta `node mirror/download.js` tantas veces como haga falta.
// Para volver a descargar desde una fuente autorizada, define WUWA_RESOURCE_ORIGIN
// con la URL base correspondiente; por defecto solo se reutiliza el espejo local.
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const root = path.resolve(__dirname, '..');
const defaultHost = 'https://cdn.wuwa-studio.invalid';
const host = (process.env.WUWA_RESOURCE_ORIGIN || defaultHost).replace(/\/+$/, '');
const prefix = host + '/resource/Data/';
const source = fs.readFileSync(path.join(root, 'data/viewer-data.js'), 'utf8');
const viewer = JSON.parse(source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1));
const sweepFile = path.join(root, '_ref/sweep-urls.json');
const sweep = fs.existsSync(sweepFile) ? JSON.parse(fs.readFileSync(sweepFile, 'utf8')) : [];
const urlsInData = new Set(sweep);
for (const item of [...viewer.variants, ...viewer.equips]) {
  if (item.Model) urlsInData.add(item.Model);
  for (const u of [...(item.Parts || []), ...(item.Animations || [])]) urlsInData.add(u);
}
const candidates = new Set([...urlsInData].map((u) => (host === defaultHost ? u : u.replace(defaultHost, host))));

const manifestPath = path.join(root, 'data/mirror-manifest.json');
const previous = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null;
const files = Object.create(null);
const missing = new Set(previous?.missing || []);
let totalBytes = 0;
let downloaded = 0, reused = 0, notFound = 0, errors = 0, done = 0;
const urls = [...candidates].filter(u => u.startsWith(prefix));
const started = Date.now();
const concurrency = Number(process.env.MIRROR_CONCURRENCY || 10);
let cursor = 0;

function localPath(url) {
  const relative = decodeURIComponent(new URL(url).pathname).slice(1);
  if (!relative.startsWith('resource/Data/') || relative.includes('..')) throw new Error('Bad resource path: ' + url);
  return [relative, path.join(root, 'mirror', relative)];
}

function save() {
  const tmp = manifestPath + '.tmp';
  const ordered = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(tmp, JSON.stringify({ origin: host, files: ordered, missing: [...missing].sort() }, null, 2));
  fs.renameSync(tmp, manifestPath);
}

async function download(url) {
  const [key, dest] = localPath(url);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
    const size = fs.statSync(dest).size;
    files[key] = size; totalBytes += size; reused++;
    return;
  }
  if (missing.has(key)) { notFound++; return; }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.partial';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (res.status === 404) { missing.add(key); notFound++; return; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      if (!res.body) throw new Error('Empty response body');
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
      const size = fs.statSync(tmp).size;
      if (!size) throw new Error('Empty file');
      fs.renameSync(tmp, dest);
      files[key] = size; totalBytes += size; downloaded++;
      return;
    } catch (error) {
      try { fs.unlinkSync(tmp); } catch (_) {}
      if (attempt === 2) { errors++; console.error('ERROR', url, String(error)); }
    }
  }
}

async function worker() {
  while (cursor < urls.length) {
    const url = urls[cursor++];
    await download(url);
    done++;
    if (done % 25 === 0 || done === urls.length) {
      const mb = (totalBytes / 1048576).toFixed(1);
      console.log(`${done}/${urls.length}  ${mb} MB  new=${downloaded} reused=${reused} missing=${notFound} errors=${errors}  ${Math.round((Date.now() - started) / 1000)}s`);
    }
    if (done % 100 === 0) save();
  }
}

(async () => {
  console.log(`Mirroring ${urls.length} resource URLs (${concurrency} concurrent requests) to ${path.join(root, 'mirror')}`);
  try { await Promise.all(Array.from({ length: concurrency }, worker)); }
  finally { save(); }
  console.log(`Done: ${Object.keys(files).length} files, ${(totalBytes / 1048576).toFixed(1)} MB, ${missing.size} missing, ${errors} errors`);
  if (errors) process.exitCode = 1;
})();
