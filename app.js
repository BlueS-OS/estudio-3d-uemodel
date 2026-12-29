// Los botones del estudio delegan en los controles nativos del visor UModel local.
const $ = (selector) => document.querySelector(selector);
const modeButtons = [...document.querySelectorAll('#tools [data-panel]')];
const native = {
  screenshot: '[aria-label="Capture screenshot"]',
  reset: '[aria-label="Reset view"]',
  fullscreen: '[aria-label="Fullscreen"]',
  zip: '.model-zip-btn',
  morphs: '.model-morph-btn',
  parts: '[title="Model parts"]',
};
let activePanel = null;

// El visor inicia con morphs abiertos; dejar el escenario despejado por defecto.
const initialMorphs = new MutationObserver(() => {
  const button = $(native.morphs);
  if (!button) return;
  initialMorphs.disconnect();
  if (button.getAttribute('aria-pressed') === 'true') button.click();
});
initialMorphs.observe($('#model-section'), { childList: true, subtree: true });

function closePanel() {
  if (activePanel === 'morphs' && $('.model-morph-col')) $(native.morphs)?.click();
  if (activePanel === 'parts' && $('.model-parts-panel')) $(native.parts)?.click();
  activePanel = null;
  document.body.dataset.panel = '';
  $('#reference-panel').hidden = true;
  $('#help-panel').hidden = true;
  $('#models-panel').hidden = true;
  $('#animation-browser').hidden = true;
  modeButtons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
}

function clickNative(action) {
  const button = $(native[action]);
  if (!button || button.disabled) {
    $('#status').textContent = 'Espera a que termine de cargar el modelo para usar esta herramienta.';
    return false;
  }
  $('#status').textContent = '';
  button.click();
  return true;
}

function openPanel(name) {
  if (activePanel === name) { closePanel(); return; }
  if (activePanel) closePanel();
  if (['anim', 'pose', 'scene'].includes(name)) {
    const expand = $('[aria-label="Show viewer controls"]');
    if (expand) expand.click();
    const tab = $(`.model-tab[data-tab-id="${name}"]`);
    if (!tab) { $('#status').textContent = 'Los controles aún están cargando.'; return; }
    if (tab.getAttribute('aria-selected') !== 'true') tab.click();
  } else if (name === 'morphs' || name === 'parts') {
    const selector = name === 'morphs' ? '.model-morph-col' : '.model-parts-panel';
    if (!$(selector) && !clickNative(name)) return;
    if (name === 'morphs' && !$(selector)) return;
  }
  activePanel = name;
  document.body.dataset.panel = name;
  $('#reference-panel').hidden = name !== 'reference';
  $('#help-panel').hidden = name !== 'help';
  $('#models-panel').hidden = name !== 'models';
  $('#animation-browser').hidden = name !== 'anim';
  modeButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.panel === name)));
  if (name === 'anim') queueMicrotask(renderClipList);
}

modeButtons.forEach((button) => button.addEventListener('click', () => openPanel(button.dataset.panel)));
document.querySelectorAll('[data-native]').forEach((button) => {
  button.addEventListener('click', () => clickNative(button.dataset.native));
});
$('#help-button').addEventListener('click', () => openPanel('help'));
document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', closePanel));

const modelList = $('#model-list');
const importResult = $('#import-result');
async function refreshModels() {
  try {
    const response = await fetch('/api/models');
    if (!response.ok) throw new Error('No se pudo consultar el catálogo local.');
    const entries = await response.json();
    window.studioSetCatalog?.(entries);
    modelList.replaceChildren();
    const defaultButton = document.createElement('button');
    defaultButton.type = 'button';
    defaultButton.textContent = 'Zhezhi · modelo incluido';
    defaultButton.addEventListener('click', () => { window.studioSelectModel(null); closePanel(); });
    modelList.append(defaultButton);
    for (const entry of entries) {
      const group = document.createElement('div');
      group.className = 'model-group';
      const title = document.createElement('p');
      title.textContent = entry.unavailable
        ? `${entry.folder} · No disponible (comprueba la ruta o vuelve a añadirla)`
        : `${entry.folder} · ${entry.animations} animaciones`;
      group.append(title);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove-model';
      remove.textContent = 'Quitar carpeta del listado';
      remove.addEventListener('click', async () => {
        if (!confirm('¿Quitar esta carpeta del listado? No se borrarán sus archivos.')) return;
        try {
          const response = await fetch(`/api/models/${entry.id}`, { method: 'DELETE' });
          if (!response.ok) throw new Error((await response.json()).error);
          window.studioForgetFolder(entry.id);
          await refreshModels();
          importResult.textContent = 'Carpeta retirada del listado. Los archivos originales siguen intactos.';
        } catch (error) { importResult.textContent = error.message; }
      });
      group.append(remove);
      if (entry.animations) {
        const attach = document.createElement('button');
        attach.type = 'button';
        attach.textContent = window.studioAttached?.(entry.id)
          ? `Quitar ${entry.animations} animaciones del modelo actual`
          : `Adjuntar ${entry.animations} animaciones al modelo actual`;
        attach.addEventListener('click', async () => {
          try {
            const enabled = window.studioToggleAnimations(entry);
            importResult.textContent = enabled
              ? `${entry.animations} animaciones vinculadas al modelo actual. La pose se reinició para cargarlas.`
              : 'Animaciones separadas del modelo actual.';
            await refreshModels();
          } catch (error) { importResult.textContent = error.message; }
        });
        group.append(attach);
      }
      for (const model of entry.models) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = model.relative;
        button.addEventListener('click', () => {
          window.studioSelectModel(entry, model);
          closePanel();
        });
        group.append(button);
      }
      modelList.append(group);
    }
  } catch (error) { importResult.textContent = error.message; }
}

$('#import-folder-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  importResult.textContent = 'Buscando modelos y recursos en la carpeta…';
  try {
    const response = await fetch('/api/models', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: $('#folder-path').value.trim() }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'No se pudo abrir la carpeta.');
    importResult.textContent = result.models.length
      ? `${result.models.length} modelos encontrados. Selecciona uno abajo o adjunta sus animaciones.`
      : `${result.animations} animaciones encontradas. Pulsa «Adjuntar» para usarlas con el modelo abierto.`;
    await refreshModels();
  } catch (error) { importResult.textContent = error.message; }
  finally { button.disabled = false; }
});
refreshModels();

function searchText(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function renderClipList() {
  if ($('#animation-browser').hidden) return;
  const select = $('.model-anim-select');
  const list = $('#clip-results');
  const count = $('#clip-count');
  if (!select) { count.textContent = 'Esperando a que carguen las animaciones…'; list.replaceChildren(); return; }
  const query = searchText($('#clip-search').value.trim());
  const options = [...select.options].filter((option) => option.value && !option.disabled && !option.hidden);
  const matching = options.filter((option) => searchText(option.textContent).includes(query));
  count.textContent = `${matching.length} de ${options.length} clips${matching.length > 80 ? ' · mostrando los primeros 80' : ''}`;
  const buttons = matching.slice(0, 80).map((option) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = option.textContent.trim();
    button.title = option.textContent.trim();
    if (select.value === option.value) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => {
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      renderClipList();
    });
    return button;
  });
  list.replaceChildren(...buttons);
}

$('#clip-search').addEventListener('input', renderClipList);
$('#clip-search').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    $('#clip-search').value = '';
    closePanel();
  }
});
const autoPhysics = $('#auto-dialog-physics');
const physicsStatus = $('#clip-physics-status');
try { autoPhysics.checked = localStorage.getItem('wuwa-umodel:auto-dialog-physics:v1') !== 'false'; }
catch { /* Preferencia opcional */ }
let autoDisabledSprings = false;
let physicsQueue = Promise.resolve();
let physicsGeneration = 0;
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function changeNativeSprings(enabled, generation) {
  if (generation !== physicsGeneration) return null;
  const pose = $('.model-tab[data-tab-id="pose"]');
  if (!pose) return null;
  const previous = $('.model-tab[aria-selected="true"]');
  if (pose !== previous) { pose.click(); await nextFrame(); }
  if (generation !== physicsGeneration || !pose.isConnected) return null;
  const springs = $('#model-springs');
  const changed = springs ? springs.checked !== enabled : null;
  if (changed) springs.click(); // Cambia el estado reactivo del motor, no solo el atributo HTML.
  if (previous && pose !== previous && previous.isConnected) previous.click();
  return changed;
}

async function updateDialogPhysics(clip, generation) {
  if (generation !== physicsGeneration) return;
  const isDialog = /\/SequenceAnim\/DialogAnim\//i.test(clip || '');
  if (!autoPhysics.checked || !isDialog) {
    if (autoDisabledSprings) {
      const restored = await changeNativeSprings(true, generation);
      if (restored !== null) autoDisabledSprings = false;
    }
    if (generation !== physicsGeneration) return;
    physicsStatus.textContent = autoPhysics.checked ? '' : 'Control manual: Pose → Hair & cloth physics.';
    return;
  }
  const changed = await changeNativeSprings(false, generation);
  if (generation !== physicsGeneration) return;
  if (changed === null) {
    physicsStatus.textContent = 'Esperando al control de física del modelo…';
  } else {
    if (changed) autoDisabledSprings = true;
    physicsStatus.textContent = 'Física de pelo/tela desactivada para este clip de diálogo.';
  }
}

function schedulePhysics(clip) {
  const generation = physicsGeneration;
  physicsQueue = physicsQueue.then(() => updateDialogPhysics(clip, generation)).catch((error) => {
    console.warn('No se pudo sincronizar la física:', error);
    physicsStatus.textContent = 'Ajusta la física manualmente en Pose.';
  });
}

autoPhysics.addEventListener('change', () => {
  try { localStorage.setItem('wuwa-umodel:auto-dialog-physics:v1', String(autoPhysics.checked)); }
  catch { /* Opcional */ }
  schedulePhysics($('.model-anim-select')?.value);
});
$('#model-section').addEventListener('change', (event) => {
  if (event.target.matches('.model-anim-select')) schedulePhysics(event.target.value);
}, true);
window.addEventListener('studio:model-mounted', () => {
  physicsGeneration++;
  autoDisabledSprings = false;
  physicsStatus.textContent = '';
});
let clipRefresh = false;
new MutationObserver(() => {
  if (activePanel !== 'anim' || clipRefresh) return;
  clipRefresh = true;
  queueMicrotask(() => { clipRefresh = false; renderClipList(); });
}).observe($('#model-section'), { childList: true, subtree: true });

document.querySelectorAll('[data-guide]').forEach((input) => {
  input.addEventListener('change', () => {
    $('#drawing-guides').classList.toggle(input.dataset.guide, input.checked);
  });
});
$('#eye-height').addEventListener('input', (event) => {
  $('#drawing-guides').style.setProperty('--eye-height', `${event.target.value}%`);
});

document.addEventListener('keydown', (event) => {
  if (event.target.closest('input, select, textarea, [contenteditable]')) return;
  if (event.key === '/' && !event.ctrlKey && !event.altKey && !event.metaKey) {
    event.preventDefault();
    if (activePanel !== 'anim') openPanel('anim');
    $('#clip-search').focus();
    return;
  }
  if (event.key === 'Escape') closePanel();
  if (event.key.toLowerCase() === 'p') clickNative('screenshot');
  if (event.key.toLowerCase() === 'f') clickNative('reset');
  if (event.code === 'Space' && !event.repeat) {
    const play = $('.model-play-btn');
    if (play) { event.preventDefault(); play.click(); }
  }
});
