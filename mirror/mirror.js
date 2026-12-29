// Adaptador de recursos de WuWa Studio.
// Sirve los recursos del origen lógico desde ./mirror/ usando data/mirror-manifest.json.
// Sin ?remote=1 no se hace ninguna petición de red al origen.
(function () {
  const ORIGIN = 'https://cdn.wuwa-studio.invalid';
  const RESOURCE_PREFIX = ORIGIN + '/resource/Data/';
  const remote = new URLSearchParams(location.search).get('remote') === '1';
  const nativeFetch = window.fetch.bind(window);
  let manifest; // undefined = cargando; null = sin espejo local; { files, missing } = espejo disponible
  const manifestReady = nativeFetch('./data/mirror-manifest.json')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => { manifest = data && data.files ? data : null; })
    .catch(() => { manifest = null; });

  function toLocal(url) {
    return url.startsWith(ORIGIN + '/') ? './mirror' + url.slice(ORIGIN.length) : null;
  }

  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url;
    const local = url && toLocal(url);
    if (!local) return nativeFetch(input, init);

    // Un modelo añadido usa las rutas Unreal del export, sin subirlas ni copiarlas.
    const ids = window.__STUDIO_RESOURCE_IDS || [];
    if (ids.length && url.startsWith(ORIGIN + '/resource/Data/Game/')) {
      const resource = url.slice(RESOURCE_PREFIX.length);
      for (const id of ids) {
        if (!/^[a-f0-9]{16}$/.test(id)) continue;
        const result = await nativeFetch('/api/assets/' + id + '/' + resource + '?optional=1', init);
        if (result.status !== 204 && result.ok) return result;
      }
    }

    const allowRemote = remote && !ids.length;
    if (manifest === undefined) await manifestReady;
    if (!manifest) {
      return allowRemote ? nativeFetch(input, init)
        : new Response(null, { status: 503, statusText: 'Local mirror manifest not found' });
    }
    const key = url.slice(ORIGIN.length + 1);
    if (manifest.missing && manifest.missing.includes(key)) {
      return new Response(null, { status: 404, statusText: 'Not Found' });
    }
    if (!manifest.files[key]) {
      return allowRemote ? nativeFetch(input, init)
        : new Response(null, { status: 404, statusText: 'Not mirrored' });
    }
    const response = await nativeFetch(local, init);
    if (response.ok) return response;
    return allowRemote ? nativeFetch(input, init) : response;
  };

  // Los iconos <img> no pasan por fetch(): cambiar sus URLs al espejo local.
  function localizeImages() {
    for (const img of document.querySelectorAll('img[src^="' + ORIGIN + '/"]')) {
      const url = img.getAttribute('src');
      img.setAttribute('src', './mirror' + url.slice(ORIGIN.length));
    }
  }
  new MutationObserver(localizeImages).observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['src'],
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', localizeImages, { once: true });
  else localizeImages();
})();
