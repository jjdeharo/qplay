# 2. Las imágenes van dentro del cuestionario y la IA solo dice qué buscar

Fecha: 2026-12-01 · Estado: aceptado

## Contexto

Hasta la versión 1.3.4, una pregunta solo podía llevar imagen poniendo en la
columna «URL Imagen» la dirección de una imagen ya publicada en internet. No se
podía usar una imagen del propio equipo, porque QPlay no tiene servidor donde
guardarla. Además, el texto que el asistente de IA (`editor_ia.html`) da a la IA
tenía esa columna, pero no explicaba qué poner en ella: las IA la dejaban vacía
o inventaban direcciones que no existen.

La imagen llegaba a los móviles de los jugadores como dirección, así que cada
móvil la descargaba por su cuenta del sitio donde estuviera.

## Decisión

- **El cuestionario con imágenes es un zip**: `cuestionario.csv` y la carpeta
  `imagenes/`. En la columna «URL Imagen» va la ruta (`imagenes/….webp`). Un
  cuestionario sin imágenes propias se sigue guardando como `.csv`, y el editor
  y el presentador abren los dos (también un zip con todo dentro de una carpeta).
- **Columna nueva al final, «Créditos imagen»**: autoría, licencia y página de
  origen («Autor · Licencia · https://commons…»). Se ve bajo la imagen en el
  editor, en la pantalla del presentador y en los móviles (con la dirección de
  Commons resumida como «Wikimedia Commons»).
- **Qué hay en «URL Imagen»** (`clasificarImagen` en `media.js`): vacía; una
  ruta `imagenes/…` (va en el paquete); una dirección (`http…`, `data:`), como
  antes; o cualquier otro texto, que es lo que hay que buscar en Wikimedia
  Commons (admite delante `buscar:` o `search:`).
- **En el editor**, cada pregunta tiene «Subir imagen» (también pegándola con
  Ctrl+V) y «Buscar en Wikimedia Commons», con nueve miniaturas para elegir. Las
  imágenes se reducen a 1600 px de lado como mucho, en WebP con calidad 0,82 (o
  JPEG si el navegador no sabe hacer WebP), y se dice el tamaño final.
- **La IA no da direcciones**: escribe en «URL Imagen» qué buscar, en inglés y
  en pocas palabras, solo cuando la imagen ayuda y sin que delate la respuesta.
  Lo traen de Commons, con la primera imagen de licencia libre (dominio público,
  CC0, CC BY, CC BY-SA), la vista previa del asistente (solo para mostrarla), el
  editor al recibir el CSV y el presentador al cargarlo directamente. Al elegir
  sola, la aplicación prefiere una imagen sin rótulos en otro idioma: se salta
  las que llevan al final del nombre un código de idioma distinto del de la
  página o del inglés (`… diagram bg.jpg`), si hay otra.
- **Todos los móviles reciben lo mismo y a la vez** (si una imagen llegara a
  unos y a otros no, o más tarde, podría influir en sus respuestas):
  - A los móviles solo van imágenes del paquete, por la conexión directa de
    PeerJS: el presentador prepara al cargar una versión de 800 px (WebP,
    calidad 0,75) de cada una y la manda como `ArrayBuffer`.
  - Se mandan **por adelantado**, al entrar cada móvil en la sala (o al activar
    «Enviar pregunta a los móviles»), en el orden del cuestionario. En cada
    pregunta solo viaja el texto; la imagen va con ella únicamente al móvil que
    aún no la tenga (uno que se ha reconectado).
  - **Salida común**: el móvil prepara la pregunta sin mostrarla y avisa
    (`pregunta_lista`) cuando su imagen ya se ve. El presentador da la salida
    (`empezar`) cuando están todos, o a los 3 s como mucho para no parar la
    clase, y solo entonces empieza a correr el tiempo. Si la espera pasa de 1 s,
    el presentador lo dice en pantalla. Las preguntas sin imagen en el móvil no
    esperan.
  - Al cargar el cuestionario, el presentador **copia al paquete las imágenes
    puestas como dirección** si su web lo permite (CORS). Las que no se pueden
    copiar, y los vídeos, se ven **solo en el proyector**, que mira toda la
    clase. El editor lo avisa al poner la dirección y sugiere «Subir imagen».
- **Para reanudar la partida**, el presentador guarda las imágenes en IndexedDB
  (base `qplay`, almacén `imagenes`), como `ArrayBuffer` con su tipo; el estado
  de la partida en `localStorage` solo lleva las rutas.
- El zip y la búsqueda en Commons vienen de Cronografía (mismo autor y misma
  licencia), reunidos en `media.js`.

## Alternativas descartadas

- **Imágenes en base64 dentro del CSV**: una foto ocupa unos 200 000
  caracteres, y LibreOffice y Excel no admiten más de 32 767 en una celda; el
  cuestionario dejaría de poder editarse en una hoja de cálculo.
- **Que la IA dé direcciones de imágenes**: las inventa o da algunas que no se
  pueden reutilizar.
- **Dejar en el zip la dirección de Commons en lugar de la imagen**: cada móvil
  tendría que descargarla de Wikimedia, y en clase sin internet no se vería.
- **Mostrar la imagen solo al presentador**: era la vía mínima si la conexión no
  aguantaba las imágenes; las pruebas dicen que aguanta.
- **Que cada móvil descargue de internet las imágenes de dirección**: en unos
  podría cargar y en otros no (un filtro del centro, la cobertura), y eso
  cambiaría las condiciones de la pregunta.
- **Esperar sin límite a que todos los móviles estén listos**: un móvil colgado
  pararía la partida.
- **Un formulario en el asistente para pedir o no imágenes**: decide la IA, que
  es quien sabe si una imagen ayuda a esa pregunta.

## Consecuencias

- Un cuestionario puede llevar imágenes propias sin publicarlas en ningún sitio,
  y los jugadores las reciben sin conectarse a ningún servidor más.
- Las versiones anteriores de QPlay no abren el zip; sí el `.csv` de siempre,
  que ignora la columna nueva.
- El navegador de quien edita o presenta se comunica con Wikimedia Commons, pero
  solo cuando busca una imagen o carga un cuestionario con búsquedas pendientes,
  y solo se manda el término de búsqueda.
- Si Commons no da ninguna imagen o no responde, la pregunta se queda sin imagen
  y se avisa; en el editor se puede elegir a mano con «Editar».
- Con imágenes en los móviles, el tiempo de cada pregunta empieza unas décimas
  más tarde (lo que tardan los móviles en avisar), igual para todos.
- Las opciones de la partida se recuerdan en el navegador del presentador
  (`qplay_opciones_partida`): antes, al recargar a mitad de partida, se perdía
  «Enviar pregunta a los móviles» y los móviles dejaban de recibir la pregunta.

## Evidencia

- Wikimedia solo sirve miniaturas en anchos estándar (250, 330, 1280 px…), y su
  API responde con CORS a `origin=*` y deja descargar las imágenes desde el
  navegador (comprobado en Cronografía, ADR 10, el 30-11-2026, y de nuevo aquí).
- Safari en ventana privada no guarda `Blob` en IndexedDB; con `ArrayBuffer`
  funciona en Chromium, Firefox y WebKit (Cronografía, ADR 9).
- PeerJS 1.5.5 usa por defecto la serialización binaria, que admite
  `ArrayBuffer` y trocea los mensajes grandes: comprobado en las pruebas de abajo.

## Riesgos y limitaciones

- La primera imagen de Commons no siempre es la mejor: en el editor se puede
  cambiar. La preferencia de idioma solo mira el código al final del nombre.
- Con muchos jugadores, cada pregunta con imagen supone unos 30-50 KB por
  móvil; en una wifi lenta, la imagen puede llegar unos segundos después del
  texto.
- Ante muchas peticiones seguidas Wikimedia responde 429: se espera, se
  reintenta y se deja una pausa de 250 ms entre imágenes.
- El editor no guarda el trabajo en el navegador (tampoco antes): si se cierra
  sin guardar, se pierden las preguntas y las imágenes.

## Validación

01-12-2026, con un servidor local y Playwright:

- Editor en Chromium, Firefox y WebKit: una imagen de 2400 × 1600 se reduce a
  1600 × 1067 (156 KB); una búsqueda en Commons da nueve resultados y guarda
  autoría y licencia; se guarda `cuestionario.zip` (334 KB, el CSV y dos
  imágenes) y, al volver a abrirlo, se ven las dos.
- Asistente: la vista previa muestra las imágenes de Commons de las búsquedas;
  «Editar con el editor de QPlay» las trae al editor.
- Partida (presentador y jugador en Chromium, Firefox → WebKit, WebKit → Firefox
  y con el CSV de la IA cargado directamente): el jugador recibe la imagen de
  800 px por la conexión y sus créditos; tras recargar el presentador a mitad de
  partida, la imagen sigue ahí.
- 25 jugadores a la vez en el mismo equipo, con las imágenes mandadas en la
  sala: antes de empezar las tenían los 25; la salida se dio a 1,0 s de pulsar
  «Empezar» y los 25 vieron la pregunta con su imagen en una franja de 15 ms,
  ninguno antes de la salida. Con un solo móvil, la salida llega a 0,3 s.
- Un móvil que no avisa nunca: la salida se da a los 3,3 s para todos a la vez.
- Imágenes de dirección: las de Commons y Pixabay (que envían
  `Access-Control-Allow-Origin: *`) se copian al paquete; la de debian.org
  (sin ese permiso) se ve en el proyector y no en el móvil, y el editor lo
  avisa; con un vídeo de YouTube, el editor dice que solo se ve en el proyector.
- Falta comprobarlo en un aula real con wifi y móviles de verdad.
