// Monta el motor UModel local sobre el escenario de WuWa Studio, sin iframe ni conversión a GLB.
import '/mirror/mirror.js';
import { createApp } from '/vendor/viewer-app.js';
import CharacterModel from '/vendor/character-model.js';
import viewerData from '/data/viewer-data.js';

// Origen lógico del catálogo local: mirror/mirror.js lo resuelve contra ./mirror/.
const host = 'https://cdn.wuwa-studio.invalid/resource/Data/';
const attachKey = 'wuwa-umodel:animation-folders:v1';
const selectionKey = 'wuwa-umodel:selected:v1';
let app;
let catalog = [];
let selected = null;
let attached;
try { attached = JSON.parse(localStorage.getItem(attachKey) || '{}'); }
catch { attached = {}; }
if (!attached || typeof attached !== 'object' || Array.isArray(attached)) attached = {};

function currentKey() {
  return selected ? `${selected.entry.id}:${selected.model.virtual}` : 'zhezhi';
}

function activeFolders() {
  const ids = attached[currentKey()] || [];
  return Array.isArray(ids) ? catalog.filter((entry) => ids.includes(entry.id) && entry.animationPaths.length) : [];
}

function renderSelected() {
  const folders = activeFolders();
  const extra = folders.flatMap((entry) => entry.animationPaths.map((animation) => host + animation));
  const base = selected ? {
    id: selected.entry.id,
    name: selected.model.relative.split('/').at(-1).replace(/\.uemodel$/i, ''),
    variants: [{ Id: 1, Kind: 'skin', Name: selected.model.relative,
      Model: host + selected.model.virtual,
      Animations: selected.entry.animationPaths.map((animation) => host + animation) }],
    equips: [],
  } : viewerData;
  mount({ ...base, variants: base.variants.map((variant, index) => index === 0
    ? { ...variant, Animations: [...new Set([...(variant.Animations || []), ...extra])] }
    : variant), resourceIds: [...folders.map((entry) => entry.id), base.id].filter(Boolean) });
}

function mount(data) {
  app?.unmount();
  const element = document.querySelector('#model-section');
  window.__STUDIO_IMPORT_ID = data.id || null;
  window.__STUDIO_RESOURCE_IDS = data.resourceIds;
  document.querySelector('.character strong').textContent = data.name;
  document.querySelector('.character small').textContent = data.id ? 'Carpeta UModel local' : 'Wuthering Waves · UModel';
  app = createApp(CharacterModel, {
    name: data.name,
    variants: data.variants,
    equips: data.equips,
    autoload: new URLSearchParams(location.search).get('autoload') !== '0',
  });
  app.config.errorHandler = (error) => {
    console.error('[WuWa Studio]', error);
    document.querySelector('#status').textContent = 'No se pudo cargar el modelo. Comprueba sus materiales y texturas.';
  };
  app.mount(element);
  window.dispatchEvent(new Event('studio:model-mounted'));
}

window.studioSelectModel = (entry, model) => {
  document.querySelector('#status').textContent = '';
  if (entry && !entry.models.some((item) => item.virtual === model?.virtual)) throw new Error('Modelo no registrado.');
  selected = entry ? { entry, model } : null;
  try { localStorage.setItem(selectionKey, JSON.stringify(selected ? { id: entry.id, virtual: model.virtual } : null)); }
  catch { /* El visor sigue funcionando si el almacenamiento está deshabilitado. */ }
  renderSelected();
};

window.studioSetCatalog = (entries) => {
  catalog = entries;
};
window.studioAttached = (id) => (attached[currentKey()] || []).includes(id);
window.studioToggleAnimations = (entry) => {
  if (!entry.animationPaths.length) throw new Error('La carpeta no contiene animaciones .ueanim.');
  const ids = new Set(attached[currentKey()] || []);
  if (ids.has(entry.id)) ids.delete(entry.id);
  else ids.add(entry.id);
  attached[currentKey()] = [...ids];
  try { localStorage.setItem(attachKey, JSON.stringify(attached)); } catch { /* Persistencia opcional */ }
  renderSelected();
  return ids.has(entry.id);
};
window.studioForgetFolder = (id) => {
  for (const key of Object.keys(attached)) attached[key] = (attached[key] || []).filter((entryId) => entryId !== id);
  try { localStorage.setItem(attachKey, JSON.stringify(attached)); } catch { /* Persistencia opcional */ }
  catalog = catalog.filter((entry) => entry.id !== id);
  if (selected?.entry.id === id) {
    selected = null;
    try { localStorage.removeItem(selectionKey); } catch { /* Opcional */ }
  }
  renderSelected();
};

async function start() {
  try {
    const response = await fetch('/api/models');
    if (!response.ok) throw new Error(`Catálogo ${response.status}`);
    catalog = await response.json();
    let previous;
    try { previous = JSON.parse(localStorage.getItem(selectionKey) || 'null'); } catch { /* Dato antiguo inválido */ }
    const entry = catalog.find((item) => item.id === previous?.id);
    const model = entry?.models.find((item) => item.virtual === previous.virtual);
    if (model) selected = { entry, model };
    else if (previous) { try { localStorage.removeItem(selectionKey); } catch { /* Opcional */ } }
  } catch (error) { console.warn('No se pudieron recuperar los modelos locales:', error); }
  renderSelected();
}
start();
