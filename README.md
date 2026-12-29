# WuWa Studio · Zhezhi UModel

**Demo pública (GitHub Pages):** <https://blues-os.github.io/estudio-3d-uemodel/> — un núcleo de resonancia 3D procedural («Resonance Core») generado en tiempo real con three.js (MIT) y shaders propios. No usa modelos, texturas ni motores de terceros.

Interfaz y servidor local para explorar modelos UModel y usarlos como referencia para dibujo. **El repositorio público contiene solo el código propio y los archivos MIT de three.js necesarios para la demo**: no incluye personajes, animaciones, texturas, datos de la API, fuentes ni el motor/código original de terceros. No hay licencia identificada que permita redistribuir ese motor. El visor UModel completo necesita tus propios recursos locales (ver más abajo) y está pensado para ejecutarse solo en tu equipo.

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

## Inicio (visor UModel local)

Dentro de `wuwa-studio-uemodel/`, ejecuta `node server.js` o `start.cmd` y abre <http://127.0.0.1:8790/studio/>. Puerto alternativo: `node server.js 9000`. Hace falta Node.js; solo escucha en `127.0.0.1`. Si faltan recursos, se muestra una página de configuración en lugar de un visor roto.

### Recursos locales que no se publican

Para activar la edición UModel necesitas **tus propias copias autorizadas** de un motor compatible, materiales y un modelo, con esta estructura local (todo ignorado por Git):

```text
vendor/                      motor UModel y dependencias JS compatibles
css/character-model.css      estilos del componente del visor
data/viewer-data.js          datos del personaje inicial y sus variantes
data/mirror-manifest.json
data/models.local.json       rutas de modelos añadidas (se crea al usar el visor)
mirror/resource/             modelo, animaciones, materiales y texturas
```

De `css/` y `mirror/` sí se publica el código propio: `css/wuwa-theme.css`, `mirror/mirror.js` y `mirror/download.js`.

El visor usa un origen lógico propio (`https://cdn.wuwa-studio.invalid`): `mirror/mirror.js` intercepta esas peticiones y las sirve desde `mirror/` sin salir a la red. Si alguna vez necesitas volver a descargar recursos desde una fuente autorizada, ejecuta `mirror/download.js` (requiere tu `data/viewer-data.js` local) con `WUWA_RESOURCE_ORIGIN` apuntando a tu origen.

El código fue probado **localmente** con los recursos que ya posee el autor, pero no se pueden redistribuir aquí. No uses `git add -f` para incluir las carpetas privadas. GitHub Pages solo publica la demo procedural: no se ofrece un UModel libre de derechos ni se redistribuye el motor o los modelos del juego. Un modelo RobotExpressive CC0 existe en formato **GLB**, pero no sirve como sustituto directo: este motor espera **UModel**.

## Herramientas

- **Animaciones**: línea de tiempo, velocidad, outline, armas y efectos del motor UModel. El panel incluye un buscador para encontrar clips entre cientos de entradas sin recorrer el desplegable; `/` enfoca la búsqueda y `Esc` cierra el panel. El interruptor **Evitar doble física en clips de diálogo** apaga el control nativo de pelo/tela al seleccionar `DialogAnim` y solo lo vuelve a encender después si el automatismo lo había apagado. Se puede desactivar para ajustar la física manualmente en Pose.
- **Modelos**: pega la ruta absoluta de una carpeta exportada que incluya `.uemodel` **o solo `.ueanim`**. Selecciona un modelo, o pulsa **Adjuntar animaciones al modelo actual** para reproducir clips de otra carpeta con el rig abierto. El visor indexa `.ueanim`, materiales JSON y texturas PNG/JPG/WebP sin convertirlos ni copiarlos. Puedes registrar varias carpetas y quitar una entrada sin borrar archivos.
- **Pose**: articulaciones y herramientas de manipulación del visor UModel.
- **Escena**: fondo, luces, transparencia y calidad de render.
- **Expresiones / Partes**: morph targets y visibilidad de mallas.
- **Referencia**: eje central, tercios y línea horizontal ajustable para encuadrar dibujos. Las guías son visuales y no aparecen en las capturas PNG.
- **Recursos**: descarga ZIP del visor para uso local.

Atajos: `Espacio` play/pausa, `P` captura PNG, `F` restablecer vista y `Esc` cerrar panel. Para capturar con fondo transparente, usa **Escena → Transparent**.

Los derechos de los modelos del juego y del motor de terceros pertenecen a sus respectivos titulares. **No publiques ni redistribuyas esos recursos sin autorización.** Las poses BVH/VRMA y los shaders GLB de WuWa Studio todavía no están adaptados a UModel.

Las rutas añadidas se guardan solo en `data/models.local.json` (privado e ignorado por Git), y se vuelven a indexar al reiniciar. El modelo seleccionado y sus carpetas de animaciones adjuntas se recuerdan en este navegador. Selecciona una carpeta que incluya los recursos del personaje, no solo el `.uemodel`; si los JSON de materiales o texturas no están exportados, algunas partes pueden verse sin materiales. Se reconocen rutas Unreal bajo `Content/`, `Game/` o `Data/Game/`, y se buscan nombres únicos cuando el export no conserva esa estructura. Las carpetas muy grandes (más de 30 000 archivos útiles) se rechazan: elige una subcarpeta más específica. La importación está disponible **solo desde el servidor local**; el navegador no puede abrir rutas de tu disco en un sitio publicado.

### Animaciones de diálogo de Zhezhi

Si tienes acceso legítimo a una exportación local de Zhezhi, con **Zhezhi** abierto, en **Modelos** pega la ruta a su carpeta de diálogos y pulsa **Añadir carpeta**. Por ejemplo, dentro de tu export de FModel:

```text
<tu-export>/Client/Content/Aki/Sequence/SequenceAnim/DialogAnim/FemaleM/Zhezhi/Body
```

Se detectan **126 `.ueanim`**, incluidos los de sus subcarpetas. Pulsa **Adjuntar 126 animaciones al modelo actual** y selecciónalas en la barra de reproducción. La asociación se recuerda para ese modelo; puedes desactivarla desde el mismo botón. El Zhezhi incluido ya contiene un espejo de varios de estos clips: no se duplican en la lista, y al adjuntar la carpeta se priorizan tus archivos locales. Usa animaciones solo con un esqueleto compatible. En `Talk01_Loop` comprobamos pistas animadas de pelo, cintas y falda: si tienes activada la física nativa, la opción automática evita aplicarla de nuevo en los clips `DialogAnim`. **Es una heurística por ruta**, no un análisis individual de todos los clips; si alguno requiere otro ajuste, usa la casilla de física del panel Pose.

Comprobaciones del código: `node --test server.test.js`. La prueba visual local `browser-smoke.cjs` requiere los recursos privados y, por tanto, no se incluye en el repositorio público.

## Licencia

El código original de la interfaz y el servidor en este repositorio se publica bajo MIT (ver `LICENSE`). La demo de `docs/` incluye three.js r170 y `OrbitControls.js` bajo su propia licencia MIT (ver `docs/assets/THREE-LICENSE.txt`). La licencia MIT **no se aplica** al motor, modelos, texturas, fuentes ni datos de terceros excluidos del repositorio.
