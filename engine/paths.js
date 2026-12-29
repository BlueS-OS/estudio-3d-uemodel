// WuWa Studio · rutas lógicas de recursos.
// Las rutas de Unreal (Client/Content/... o /Game/...) se traducen a URLs del
// origen lógico local; mirror/mirror.js se encarga de servirlas desde el espejo.

export const RESOURCE_ROOT = 'https://cdn.wuwa-studio.invalid/resource/Data/';
export const RESOURCE_BASE = RESOURCE_ROOT + 'Game/';

/** Convierte una ruta de objeto de Unreal en una ruta relativa a /Game/. */
export function resourcePath(objectPath) {
  const clean = String(objectPath || '').replace(/\\/g, '/').trim();
  const relative = clean.replace(/^\/+/, '').replace(/^(?:Client\/Content|Game)\//i, '');
  return relative.replace(/\.[^./]+$/, '');
}

/** URL lógica de un recurso con la extensión indicada (json, png…). */
export function resourceUrl(objectPath, extension, base = RESOURCE_BASE) {
  const relative = resourcePath(objectPath);
  return relative ? `${base}${relative}.${extension}` : null;
}

/** URL del JSON de material a partir de la ruta que guarda el .uemodel. */
export function materialUrl(logicalPath, base = RESOURCE_BASE) {
  return resourceUrl(logicalPath, 'json', base);
}

/** URL de la textura PNG a partir del ObjectPath de una textura. */
export function textureUrl(objectPath, base = RESOURCE_BASE) {
  return resourceUrl(objectPath, 'png', base);
}

/** Ruta dentro del ZIP (Game/...) para una URL del origen lógico. */
export function zipPath(url) {
  if (typeof url !== 'string') return null;
  if (url.startsWith(RESOURCE_BASE)) return `Game/${url.slice(RESOURCE_BASE.length)}`;
  if (url.startsWith(RESOURCE_ROOT)) return `Game/${url.slice(RESOURCE_ROOT.length)}`;
  return null;
}
