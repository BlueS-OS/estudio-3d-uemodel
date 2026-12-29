const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const allowed = new Set(['.uemodel', '.ueanim', '.json', '.png', '.jpg', '.jpeg', '.webp']);
const maxFiles = 30000;
const maxDepth = 18;

function gamePath(relative, id, folder) {
  const parts = relative.replaceAll('\\', '/').split('/');
  const marker = parts.findIndex((part) => /^(Content|Game)$/i.test(part));
  if (marker >= 0) return parts.slice(marker + 1).join('/');
  const source = folder.replaceAll('\\', '/').split('/');
  const fromFolder = source.findIndex((part) => /^(Content|Game)$/i.test(part));
  return fromFolder < 0 ? `Imported/${id}/${parts.join('/')}` : [...source.slice(fromFolder + 1), ...parts].join('/');
}

function folderId(folder) {
  const absolute = path.resolve(folder);
  return crypto.createHash('sha256').update(process.platform === 'win32' ? absolute.toLowerCase() : absolute).digest('hex').slice(0, 16);
}

function indexFolder(folder) {
  const absolute = path.resolve(folder);
  if (!path.isAbsolute(folder) || !fs.existsSync(absolute) || !fs.statSync(absolute).isDirectory()) {
    throw new Error('Indica una carpeta existente con una ruta absoluta.');
  }
  const id = folderId(absolute);
  const files = new Map();
  const names = new Map();
  const models = [];
  const animations = [];
  const pending = [{ dir: absolute, depth: 0 }];
  while (pending.length) {
    const { dir, depth } = pending.pop();
    if (depth > maxDepth) throw new Error('La carpeta tiene demasiados niveles.');
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        pending.push({ dir: file, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile() || !allowed.has(path.extname(entry.name).toLowerCase())) continue;
      if (files.size >= maxFiles) throw new Error('La carpeta contiene demasiados recursos. Selecciona una carpeta más concreta.');
      const relative = path.relative(absolute, file).split(path.sep).join('/');
      const virtual = `Game/${gamePath(relative, id, absolute)}`;
      files.set(virtual.toLowerCase(), file);
      const basename = entry.name.toLowerCase();
      if (!names.has(basename)) names.set(basename, file);
      else names.set(basename, null); // Los nombres repetidos no se adivinan.
      if (basename.endsWith('.uemodel')) models.push({ relative, virtual });
      if (basename.endsWith('.ueanim')) animations.push({ relative, virtual });
    }
  }
  if (!models.length && !animations.length) throw new Error('No se encontraron archivos .uemodel ni .ueanim en esa carpeta.');
  models.sort((a, b) => a.relative.localeCompare(b.relative));
  animations.sort((a, b) => a.relative.localeCompare(b.relative));
  return { id, folder: absolute, files, names, models, animations };
}

function resolveAsset(entry, request) {
  if (typeof request !== 'string' || !request.startsWith('Game/')) return null;
  const parts = request.split('/');
  if (parts.some((part) => part === '..' || part === '.' || !part)) return null;
  const exact = entry.files.get(request.toLowerCase());
  if (exact) return exact;
  // Los exports de FModel pueden no conservar Content/Aki/...: solo usar nombres únicos.
  return entry.names.get(parts.at(-1).toLowerCase()) || null;
}

function listEntry(entry) {
  return {
    id: entry.id,
    folder: entry.folder,
    models: entry.models.map((model) => ({ relative: model.relative, virtual: model.virtual })),
    animations: entry.animations.length,
    animationPaths: entry.animations.map((animation) => animation.virtual),
    files: entry.files.size,
  };
}

module.exports = { folderId, indexFolder, resolveAsset, listEntry };
