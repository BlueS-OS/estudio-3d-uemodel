const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { folderId, indexFolder, resolveAsset } = require('./local-models');
const { createServer, resolveFile } = require('./server');

const engineModule = (file) => import(pathToFileURL(path.join(__dirname, 'engine', file)).href);

test('rutas locales, contenido estático y rangos', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const runtimeInstalled = fs.existsSync(path.join(__dirname, 'engine/viewer.js')) && fs.existsSync(path.join(__dirname, 'mirror/resource'));
    for (const [url, content] of [
      ['/studio/', runtimeInstalled ? 'WuWa Studio · Zhezhi UModel' : 'configuración local'],
      ['/', runtimeInstalled ? 'WuWa Studio · Zhezhi UModel' : 'configuración local'],
      ['/setup.html', 'configuración local'],
      ['/studio/studio-main.js', 'engine/viewer\\.js'],
      ['/studio/style.css', '#viewport'],
      ['/engine/viewer.js', 'class Viewer'],
      ['/engine/ueformat.js', 'parseModel'],
      ['/engine/rig.js', 'packWeights'],
      ['/engine/materials.js', 'MaterialStore'],
    ]) {
      const response = await fetch(base + url);
      assert.equal(response.status, 200, url);
      assert.match(await response.text(), new RegExp(content), url);
    }
    const index = await (await fetch(base + '/studio/')).text();
    if (runtimeInstalled) {
      assert.doesNotMatch(index, /vendor\/|character-model\.css|app\.js/, 'El estudio no depende del motor de terceros');
      assert.match(index, /"three":\s*"\/engine\/lib\/three\.module\.min\.js"/);
      const studio = await (await fetch(base + '/studio/studio-main.js')).text();
      assert.doesNotMatch(studio, /vendor\//, 'El estudio no importa scripts de vendor/');
    }
    const range = await fetch(base + '/studio/studio-main.js', { headers: { Range: 'bytes=0-9' } });
    assert.equal(range.status, 206);
    assert.equal((await range.arrayBuffer()).byteLength, 10);
    assert.match(range.headers.get('content-range'), /^bytes 0-9\/\d+$/);
    const invalid = await fetch(base + '/studio/studio-main.js', { headers: { Range: 'bytes=999999-' } });
    assert.equal(invalid.status, 416);
    const head = await fetch(base + '/studio/studio-main.js', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.equal((await fetch(base + '/studio/app.js')).status, 404, 'El puente antiguo ya no se publica');
    if (runtimeInstalled) {
      for (const url of [
        '/engine/ueformat.js', '/engine/paths.js', '/engine/materials.js', '/engine/rig.js', '/engine/viewer.js', '/engine/zip.js',
        '/engine/lib/three.module.min.js', '/engine/lib/OrbitControls.js', '/engine/lib/THREE-LICENSE.txt',
        '/css/wuwa-theme.css', '/data/mirror-manifest.json', '/mirror/mirror.js',
      ]) {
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
  assert.equal(resolveFile('/engine/ueformat.js'), path.join(__dirname, 'engine/ueformat.js'));
  assert.equal(resolveFile('/studio/studio-main.js'), path.join(__dirname, 'studio-main.js'));
  assert.equal(resolveFile('/studio/%2e%2e/server.js'), null);
  assert.equal(resolveFile('/mirror/%5c..%5cserver.js'), null);
  assert.equal(resolveFile('/studio/%00bad'), null);
});

test('rutas lógicas de recursos del motor', async () => {
  const { RESOURCE_BASE, materialUrl, textureUrl, resourcePath, zipPath } = await engineModule('paths.js');
  assert.equal(RESOURCE_BASE, 'https://cdn.wuwa-studio.invalid/resource/Data/Game/');
  assert.equal(resourcePath('Client/Content/Aki/Character/Role/FemaleM/Zhezhi/R2T1ZhezhiMd10011/Model/T_Foo_D.1'), 'Aki/Character/Role/FemaleM/Zhezhi/R2T1ZhezhiMd10011/Model/T_Foo_D');
  assert.equal(resourcePath('/Game/Aki/Character/MaterialInstance/Material/MI_5XingStar'), 'Aki/Character/MaterialInstance/Material/MI_5XingStar');
  assert.equal(materialUrl('Game/Aki/Character/Role/FemaleM/Zhezhi/R2T1ZhezhiMd10011/Model/MI_R2T1ZhezhiMd10011Bangs'),
    RESOURCE_BASE + 'Aki/Character/Role/FemaleM/Zhezhi/R2T1ZhezhiMd10011/Model/MI_R2T1ZhezhiMd10011Bangs.json');
  assert.equal(textureUrl('Client/Content/Aki/Character/Role/CommonTexture/Eyes/T_HDMF_EM.0'),
    RESOURCE_BASE + 'Aki/Character/Role/CommonTexture/Eyes/T_HDMF_EM.png');
  assert.equal(materialUrl(''), null);
  assert.equal(zipPath(RESOURCE_BASE + 'Aki/Character/Foo.uemodel'), 'Game/Aki/Character/Foo.uemodel');
  assert.equal(zipPath('https://example.test/Foo.png'), null);
  assert.equal(zipPath(null), null);
});

test('pesos de piel y búsqueda de claves animadas', async () => {
  const { packWeights, keyPair } = await engineModule('rig.js');
  const skin = packWeights([
    { vertex: 0, bone: 1, weight: 0.2 }, { vertex: 0, bone: 2, weight: 0.4 },
    { vertex: 0, bone: 3, weight: 0.1 }, { vertex: 0, bone: 4, weight: 0.2 },
    { vertex: 0, bone: 5, weight: 0.3 }, { vertex: 99, bone: 1, weight: 1 },
  ], 2, 6);
  assert.deepEqual([...skin.indices.slice(0, 4)], [2, 5, 1, 4]);
  assert.ok(Math.abs(skin.values.slice(0, 4).reduce((a, b) => a + b) - 1) < 1e-6);
  assert.equal(skin.indices[4], 0);
  assert.equal(skin.values[4], 1);
  const keys = [{ frame: 0 }, { frame: 5 }, { frame: 12 }];
  assert.equal(keyPair([], 1), null);
  assert.deepEqual(keyPair(keys, 8), [keys[1], keys[2], 3 / 7]);
  assert.deepEqual(keyPair(keys, 20), [keys[2], keys[2], 0]);
});

test('el analizador UEFormat lee el UModel y las animaciones locales de Zhezhi', async () => {
  const { parseModel, parseAnimation } = await engineModule('ueformat.js');
  const root = path.join(__dirname, 'mirror/resource/Data/Game/Aki/Character/Role/FemaleM/Zhezhi');
  const modelFile = path.join(root, 'R2T1ZhezhiMd10011/Model/R2T1ZhezhiMd10011.uemodel');
  assert.throws(() => parseModel(new ArrayBuffer(4)), /UEFormat|demasiado|incompleto|bloque/i);
  assert.throws(() => parseAnimation(new ArrayBuffer(4)), /UEFormat|demasiado|incompleto|bloque/i);
  if (!fs.existsSync(modelFile)) return; // Recursos locales opcionales en equipos sin espejo.
  const model = parseModel(fs.readFileSync(modelFile));
  assert.equal(model.name, 'R2T1ZhezhiMd10011');
  assert.equal(model.bones.length, 220);
  assert.equal(model.sockets.length, 8);
  const lod = model.lods[0];
  assert.equal(lod.positions.length / 3, 29844);
  assert.equal(lod.indices.length / 3, 35710);
  assert.equal(lod.materials.length, 8);
  assert.deepEqual(lod.materials.map((section) => section.name.replace('MI_R2T1ZhezhiMd10011', '')), ['Bangs', 'Hair', 'Face', 'Up', 'Down', 'Eye', 'MI_5XingStar', 'Glass']);
  assert.equal(lod.morphs.length, 86);
  assert.ok(lod.morphs.every((morph) => morph.vertices.length > 0 && morph.vertices.length * 3 === morph.deltas.length));
  assert.ok(Math.max(...lod.indices) < lod.positions.length / 3);
  const animDir = path.join(root, 'CommonAnim');
  const animFile = fs.existsSync(animDir) && fs.readdirSync(animDir).find((file) => file.endsWith('.ueanim'));
  if (!animFile) return;
  const animation = parseAnimation(fs.readFileSync(path.join(animDir, animFile)));
  assert.ok(animation.tracks.length > 0 && animation.frameCount > 0 && animation.fps > 0);
  assert.ok(animation.tracks.some((track) => track.rotations.length > 0));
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
