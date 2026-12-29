# WuWa Studio · Zhezhi UModel

**Demo pública (GitHub Pages):** <https://blues-os.github.io/estudio-3d-uemodel/> — un núcleo de resonancia 3D procedural («Resonance Core») generado en tiempo real con three.js (MIT) y shaders propios. No usa modelos, texturas ni motores de terceros.

Interfaz y servidor local para explorar modelos UModel y usarlos como referencia para dibujo. **El repositorio público contiene solo el código propio (estudio, servidor y motor UModel en `engine/`) y three.js r170 (MIT)**: no incluye personajes, animaciones, texturas, datos de la API ni código de visores de terceros. El visor UModel completo necesita tus propios recursos locales (ver más abajo) y está pensado para ejecutarse solo en tu equipo.

## Demo pública (GitHub Pages)

La carpeta `docs/` es autocontenida y se publica con GitHub Pages:

```text
docs/index.html            página de la demo
docs/demo.css              tema visual de la demo
docs/demo.js               escena procedural, animación y controles
docs/assets/               three.js r170 (three.module.min.js, OrbitControls.js) + THREE-LICENSE.txt (MIT)
```

- **Controles:** arrastra para orbitar, rueda para acercar y clic derecho para desplazar. La barra inferior permite pausar, cambiar de modo (Órbita serena / Pulso resonante / Marea estelar), ajustar la intensidad y guardar una captura PNG.
- **Paneles:** **Núcleo** (modo, giro automático, malla de resonancia y estadísticas), **Instalar** (cómo ejecutar el visor local) y **Ayuda**.
- **Atajos:** `Espacio` pausa, `P` captura PNG, `F` restablece la vista y `Esc` cierra los paneles.
- Si el navegador no puede iniciar WebGL, la página lo indica y abre el panel **Instalar** en lugar de quedarse en blanco.

## Motor propio (`engine/`)

El estudio local ya no depende de `vendor/`: dibuja los modelos con un motor propio escrito desde cero (licencia MIT, como el resto del código propio) sobre three.js r170 (MIT):

```text
engine/ueformat.js     analizador UEFormat: .uemodel (LOD, secciones de material, huesos,
                       sockets, morph targets, UV, tangentes, pesos) y .ueanim (pistas)
engine/rig.js          cuatro influencias de skinning por vértice e interpolación de claves
engine/paths.js        rutas lógicas de recursos (Client/Content/… → Game/…)
engine/materials.js    JSON de materiales de Unreal → materiales de three.js y texturas
engine/viewer.js       escena, cámara, luces, piso, carga de modelos y capturas
engine/zip.js          empaquetador ZIP local (método «store»)
engine/lib/            three.module.min.js, OrbitControls.js y THREE-LICENSE.txt (MIT)
```

## Inicio (estudio local)

Dentro de `wuwa-studio-uemodel/`, ejecuta `node server.js` o `start.cmd` y abre <http://127.0.0.1:8790/studio/>. Puerto alternativo: `node server.js 9000`. Hace falta Node.js; solo escucha en `127.0.0.1`. Si faltan recursos, se muestra una página de configuración en lugar de un visor roto.

### Fase 1 del visor propio

- **Modelos**: pega la ruta absoluta de una carpeta exportada que incluya `.uemodel` o solo `.ueanim`. El servidor la indexa (sin copiar ni subir nada) y la recuerda en `data/models.local.json`. Puedes seleccionar un modelo, adjuntar animaciones de otra carpeta al modelo actual y quitar una carpeta del listado sin borrar archivos.
- **Escena**: fondos (Estudio, Niebla, Noche, Papel y Transparente), piso y cuadrícula, giro automático, iluminación (Estudio, Cálida, Fría), exposición y restablecer vista. Las preferencias se recuerdan en este navegador.
- **Partes**: muestra u oculta cada sección de material del modelo (flequillo, pelo, rostro, ropa, ojos, cristal…) e indica recortes alfa y materiales translúcidos.
- **Referencia**: eje central, regla de tercios y línea horizontal ajustable; captura PNG del modelo. Con fondo **Transparente** la captura conserva el canal alfa y las guías no salen en la imagen.
- **Recursos**: descarga un ZIP con el modelo cargado, sus materiales JSON y las texturas que usa (rutas `Game/…`).
- **Atajos**: `P` captura PNG, `F` restablece la vista y `Esc` cierra el panel.

### Fase 2: animación y pose

- **Animar**: esqueleto deformable con pesos por vértice, selección de `.ueanim` locales, carga bajo demanda, reproducción/pausa, línea de tiempo, velocidad y bucle. `Espacio` alterna reproducción y pausa.
- **Pose**: selecciona un hueso y rota sus ejes locales hasta ±90° sobre el fotograma pausado; puedes restablecer esos ajustes o volver a la pose de reposo. Una captura PNG conserva la pose visible.
- Al cambiar de modelo se limpian la animación y la pose anteriores; las carpetas adjuntas continúan siendo privadas y se usan desde el servidor local.

Limitaciones conocidas: los materiales toon del juego se aproximan con materiales PBR (`MeshStandardMaterial` / `MeshPhysicalMaterial`), sin los mapas de brillo `EM` ni el shader toon completo; los cristales translúcidos se aproximan con su color base. Se usan hasta cuatro pesos por vértice; los archivos `.ueanim` aditivos y las curvas faciales no se reproducen todavía. Los morph targets se analizan, pero sus controles de **expresiones** llegarán en la Fase 3.

### Recursos locales que no se publican

Para activar el estudio necesitas **tus propias copias autorizadas** de los recursos del personaje, con esta estructura local (todo ignorado por Git):

```text
data/viewer-data.js          datos del personaje inicial y sus variantes
data/mirror-manifest.json    índice del espejo local de recursos
data/models.local.json       rutas de modelos añadidas (se crea al usar el estudio)
mirror/resource/             modelo, animaciones, materiales y texturas
```

De `css/` y `mirror/` sí se publica el código propio: `css/wuwa-theme.css`, `mirror/mirror.js` y `mirror/download.js`. `vendor/`, `css/character-model.css` y `browser-smoke.cjs` siguen ignorados por Git y el estudio ya no los usa.

El estudio usa un origen lógico propio (`https://cdn.wuwa-studio.invalid`): `mirror/mirror.js` intercepta esas peticiones y las sirve desde `mirror/` sin salir a la red. Si alguna vez necesitas volver a descargar recursos desde una fuente autorizada, ejecuta `mirror/download.js` (requiere tu `data/viewer-data.js` local) con `WUWA_RESOURCE_ORIGIN` apuntando a tu origen.

El código fue probado **localmente** con los recursos que ya posee el autor, pero no se pueden redistribuir aquí. No uses `git add -f` para incluir las carpetas privadas. GitHub Pages solo publica la demo procedural: no se ofrece un UModel libre de derechos ni se redistribuyen los modelos del juego.

Las rutas añadidas se guardan solo en `data/models.local.json` (privado e ignorado por Git) y se vuelven a indexar al reiniciar. El modelo seleccionado y sus carpetas de animaciones adjuntas se recuerdan en este navegador. Selecciona una carpeta que incluya los recursos del personaje, no solo el `.uemodel`; si los JSON de materiales o texturas no están exportados, el estudio avisa y muestra esas partes en gris. Se reconocen rutas Unreal bajo `Content/`, `Game/` o `Data/Game/`, y se buscan nombres únicos cuando el export no conserva esa estructura. Las carpetas muy grandes (más de 30 000 archivos útiles) se rechazan: elige una subcarpeta más específica. La importación está disponible **solo desde el servidor local**; el navegador no puede abrir rutas de tu disco en un sitio publicado.

### Animaciones de diálogo de Zhezhi

Si tienes acceso legítimo a una exportación local de Zhezhi, con **Zhezhi** abierto, en **Modelos** pega la ruta a su carpeta de diálogos y pulsa **Añadir carpeta**. Por ejemplo, dentro de tu export de FModel:

```text
<tu-export>/Client/Content/Aki/Sequence/SequenceAnim/DialogAnim/FemaleM/Zhezhi/Body
```

Se detectan los `.ueanim` de esa carpeta y sus subcarpetas (por ejemplo, 126 en una exportación completa de diálogos). Pulsa **Adjuntar N animaciones al modelo actual** para asociarlas al modelo abierto; la asociación se recuerda para ese modelo y puedes desactivarla desde el mismo botón. Ábrelas desde **Animar**: la línea de tiempo y la reproducción usan el esqueleto del modelo.

Comprobaciones del código: `node --test server.test.js`. La prueba visual local `browser-smoke.cjs` requiere los recursos privados y, por tanto, no se incluye en el repositorio público.

## Licencia

El código original de la interfaz, el servidor y el motor (`engine/`) en este repositorio se publica bajo MIT (ver `LICENSE`). Se incluye three.js r170 y `OrbitControls.js` bajo su propia licencia MIT (ver `engine/lib/THREE-LICENSE.txt` y `docs/assets/THREE-LICENSE.txt`). La licencia MIT **no se aplica** a los modelos, texturas, animaciones, fuentes ni datos de terceros excluidos del repositorio.
