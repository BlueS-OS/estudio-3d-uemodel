const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { folderId, indexFolder, resolveAsset } = require('./local-models');
const { createServer, resolveFile } = require('./server');

test('rutas locales, contenido estático y rangos', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const runtimeInstalled = fs.existsSync(path.join(__dirname, 'vendor/character-model.js')) && fs.existsSync(path.join(__dirname, 'mirror/resource'));
    for (const [url, content] of [
      ['/studio/', runtimeInstalled ? 'WuWa Studio · Zhezhi UModel' : 'configuración local'],
      ['/', runtimeInstalled ? 'WuWa Studio · Zhezhi UModel' : 'configuración local'],
      ['/setup.html', 'configuración local'],
      ['/studio/app.js', 'openPanel'],
      ['/studio/studio-main.js', 'CharacterModel'],
      ['/studio/style.css', 'model-stage'],
    ]) {
      const response = await fetch(base + url);
      assert.equal(response.status, 200, url);
      assert.match(await response.text(), new RegExp(content), url);
    }
    const range = await fetch(base + '/studio/app.js', { headers: { Range: 'bytes=0-9' } });
    assert.equal(range.status, 206);
    assert.equal((await range.arrayBuffer()).byteLength, 10);
    assert.match(range.headers.get('content-range'), /^bytes 0-9\/\d+$/);
    const invalid = await fetch(base + '/studio/app.js', { headers: { Range: 'bytes=999999-' } });
    assert.equal(invalid.status, 416);
    const head = await fetch(base + '/studio/app.js', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    if (runtimeInstalled) {
      for (const url of ['/vendor/viewer-app.js', '/vendor/character-model.js', '/css/wuwa-theme.css', '/data/mirror-manifest.json', '/mirror/mirror.js']) {
        assert.equal((await fetch(base + url)).status, 200, url);
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/mirror-manifest.json'), 'utf8'));
      const model = Object.keys(manifest.files).find((file) => file.endsWith('/R2T1ZhezhiMd10011.uemodel'));
      assert.ok(model, 'El espejo local debe incluir el UModel de Zhezhi');
      assert.ok(fs.statSync(path.join(__dirname, 'mirror', model)).size > 100000);
      const modelResponse = await fetch(`${base}/mirror/${model}`, { headers: { Range: 'bytes=0-31' } });
      assert.equal(modelResponse.status, 206);
      assert.equal((await modelResponse.arrayBuffer()).byteLength, 32);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('sin motor privado muestra instrucciones en lugar de cargar una página rota', async () => {
  const server = createServer({ runtimeRoot: path.join(__dirname, 'sin-recursos-privados') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const response = await fetch(base + '/studio/', { redirect: 'manual' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/setup.html');
    assert.match(await (await fetch(base + '/setup.html')).text(), /No incluye modelos/);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('no permite escapar de los montajes', () => {
  assert.equal(resolveFile('/vendor/character-model.js'), path.join(__dirname, 'vendor/character-model.js'));
  assert.equal(resolveFile('/studio/%2e%2e/server.js'), null);
  assert.equal(resolveFile('/mirror/%5c..%5cserver.js'), null);
  assert.equal(resolveFile('/studio/%00bad'), null);
});

test('registra una carpeta, sirve recursos indexados y la recuerda al reiniciar', async () => {
  const baseTemp = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : os.tmpdir();
  fs.mkdirSync(baseTemp, { recursive: true });
  const temp = fs.mkdtempSync(path.join(baseTemp, 'wuwa-import-test-'));
  const folder = path.join(temp, 'export');
  const model = path.join(folder, 'Content', 'Aki', 'Character', 'Test.uemodel');
  const animation = path.join(folder, 'Content', 'Aki', 'Anim', 'Idle.ueanim');
  const catalogFile = path.join(temp, 'catalog.json');
  fs.mkdirSync(path.dirname(model), { recursive: true });
  fs.mkdirSync(path.dirname(animation), { recursive: true });
  fs.writeFileSync(model, Buffer.from('modelo-prueba'));
  fs.writeFileSync(animation, Buffer.from('animacion-prueba'));
  const server = createServer({ catalogFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const forbidden = await fetch(url + '/api/models', { method: 'POST', headers: { Origin: 'https://evil.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ folder }) });
    assert.equal(forbidden.status, 403);
    const added = await fetch(url + '/api/models', { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify({ folder }) });
    assert.equal(added.status, 201);
    const entry = await added.json();
    assert.equal(entry.models.length, 1);
    assert.equal(entry.animations, 1);
    const asset = await fetch(`${url}/api/assets/${entry.id}/${entry.models[0].virtual}`, { headers: { Range: 'bytes=0-5' } });
    assert.equal(asset.status, 206);
    assert.equal(await asset.text(), 'modelo');
    assert.equal((await fetch(`${url}/api/assets/${entry.id}/Game/../server.js`)).status, 404);
    assert.equal((await fetch(url + '/data/models.local.json')).status, 403);
    assert.equal(indexFolder(folder).id, entry.id);
    assert.equal(resolveAsset(indexFolder(folder), 'Game/Aki/Character/Test.uemodel'), model);
    assert.equal(resolveAsset(indexFolder(folder), 'Game/../Test.uemodel'), null);
    assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile, 'utf8')), [folder]);
    const restored = createServer({ catalogFile });
    await new Promise((resolve) => restored.listen(0, '127.0.0.1', resolve));
    try { assert.equal((await (await fetch(`http://127.0.0.1:${restored.address().port}/api/models`)).json()).length, 1); }
    finally { await new Promise((resolve) => restored.close(resolve)); }
    const removed = await fetch(`${url}/api/models/${entry.id}`, { method: 'DELETE', headers: { Origin: url } });
    assert.equal(removed.status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile, 'utf8')), []);
    assert.equal((await fetch(`${url}/api/assets/${entry.id}/${entry.models[0].virtual}`)).status, 404);
    assert.equal((await fetch(`${url}/api/assets/${entry.id}/${entry.models[0].virtual}?optional=1`)).status, 204);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('acepta carpetas de animaciones sin modelo y conserva su ruta Unreal', () => {
  const baseTemp = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : os.tmpdir();
  fs.mkdirSync(baseTemp, { recursive: true });
  const temp = fs.mkdtempSync(path.join(baseTemp, 'wuwa-anim-test-'));
  const folder = path.join(temp, 'Client', 'Content', 'Aki', 'Sequence', 'Zhezhi', 'Body');
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'Talk01_Loop.ueanim'), 'anim');
    const entry = indexFolder(folder);
    assert.equal(entry.models.length, 0);
    assert.equal(entry.animations[0].virtual, 'Game/Aki/Sequence/Zhezhi/Body/Talk01_Loop.ueanim');
    assert.equal(resolveAsset(entry, entry.animations[0].virtual), path.join(folder, 'Talk01_Loop.ueanim'));
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

test('no pierde carpetas temporalmente ausentes al registrar otra', async () => {
  const baseTemp = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : os.tmpdir();
  fs.mkdirSync(baseTemp, { recursive: true });
  const temp = fs.mkdtempSync(path.join(baseTemp, 'wuwa-missing-test-'));
  const missing = path.join(temp, 'movida');
  const folder = path.join(temp, 'existente');
  const catalogFile = path.join(temp, 'catalog.json');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Idle.ueanim'), 'anim');
  fs.writeFileSync(catalogFile, JSON.stringify([missing]));
  const originalWarn = console.warn;
  let server;
  try { console.warn = () => {}; server = createServer({ catalogFile }); }
  finally { console.warn = originalWarn; }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const before = await (await fetch(url + '/api/models')).json();
    assert.equal(before[0].id, folderId(missing));
    assert.equal(before[0].unavailable, true);
    const added = await fetch(url + '/api/models', { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify({ folder }) });
    assert.equal(added.status, 201);
    assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile, 'utf8')), [missing, folder]);
    assert.equal((await fetch(`${url}/api/models/${folderId(missing)}`, { method: 'DELETE', headers: { Origin: url } })).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile, 'utf8')), [folder]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
