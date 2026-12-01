// --- DOM References ---
const pantallas = document.querySelectorAll('.pantalla');
const cargarBtn = document.getElementById('cargar-cuestionario-btn');
const cargarEjemploBtn = document.getElementById('cargar-ejemplo-btn');
const fileInput = document.getElementById('csv-file-input');
const codigoPartidaEl = document.getElementById('codigo-partida');
const urlSitioEl = document.getElementById('url-sitio');
const qrCodeEl = document.getElementById('qrcode');
const contadorJugadoresEl = document.getElementById('contador-jugadores');
const listaJugadoresEl = document.getElementById('lista-jugadores');
const iniciarJuegoBtn = document.getElementById('iniciar-juego-btn');
const pausaBtn = document.getElementById('pausa-btn');
const saltarTiempoBtn = document.getElementById('saltar-tiempo-btn');
const pausaOverlay = document.getElementById('pausa-overlay');
const siguientePreguntaBtn = document.getElementById('siguiente-pregunta-btn');
const reiniciarBtn = document.getElementById('reiniciar-btn');
const descargarResultadosBtn = document.getElementById('descargar-resultados-btn');
const controlesPostPregunta = document.getElementById('controles-post-pregunta');
const mostrarCorrectaBtn = document.getElementById('mostrar-correcta-btn');
const irAPuntuacionesBtn = document.getElementById('ir-a-puntuaciones-btn');
const temporizadorCirculo = document.getElementById('temporizador-circulo');
const estadoJugadoresPanel = document.getElementById('estado-jugadores-panel');
const jugadoresVotadoLista = document.getElementById('jugadores-votado');
const jugadoresPendientesLista = document.getElementById('jugadores-pendientes');
const contadorVotado = document.getElementById('contador-votado');
const contadorPendientes = document.getElementById('contador-pendientes');
const añadirJugadorBtn = document.getElementById('añadir-jugador-btn');
const reiniciarPartidaBtn = document.getElementById('reiniciar-partida-btn');
const podioEl = document.getElementById('podio');
const modalAñadirJugador = document.getElementById('modal-añadir-jugador');
const cerrarModalBtn = document.getElementById('cerrar-modal-btn');
const modalUrlSitioEl = document.getElementById('modal-url-sitio');
const modalCodigoPartidaEl = document.getElementById('modal-codigo-partida');
const modalQrCodeEl = document.getElementById('modal-qrcode');
const langSelectorEl = document.getElementById('lang-selector'); // Referencia añadida
const opcionPreguntasJugadoresEl = document.getElementById('opcion-mostrar-preguntas-jugadores');
const opcionPuntuacionesIntermediasEl = document.getElementById('opcion-puntuaciones-intermedias');
const FULL_DASH_ARRAY = 283;
// --- Referencias de audio ---
const controlVolumenEl = document.getElementById('control-volumen');
const volumenSlider = document.getElementById('volumen-slider');
const toggleVolumenBtn = document.getElementById('toggle-volumen-btn');
const iconoVolumenActivo = document.getElementById('icono-volumen-activo');
const iconoVolumenMute = document.getElementById('icono-volumen-mute');

const VOLUME_STORAGE_KEY = 'qplay_volumen';
// Las opciones de la partida (sala de espera) se recuerdan en este navegador:
// sobreviven a una recarga a mitad de partida y valen para la siguiente.
const OPCIONES_STORAGE_KEY = 'qplay_opciones_partida';
const IDS_OPCIONES = ['opcion-preguntas-aleatorias', 'opcion-respuestas-aleatorias', 'opcion-mostrar-preguntas-jugadores', 'opcion-puntuaciones-intermedias'];

function restaurarOpcionesPartida() {
    let guardadas = {};
    try { guardadas = JSON.parse(localStorage.getItem(OPCIONES_STORAGE_KEY) || '{}'); } catch (e) { guardadas = {}; }
    IDS_OPCIONES.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (typeof guardadas[id] === 'boolean') el.checked = guardadas[id];
        el.addEventListener('change', guardarOpcionesPartida);
    });
}

function guardarOpcionesPartida() {
    const opciones = {};
    IDS_OPCIONES.forEach(id => {
        const el = document.getElementById(id);
        if (el) opciones[id] = el.checked;
    });
    localStorage.setItem(OPCIONES_STORAGE_KEY, JSON.stringify(opciones));
}

restaurarOpcionesPartida();
const MUTE_STORAGE_KEY = 'qplay_muted';

// --- State ---
let peer;
let cuestionario = [];
let jugadores = {};
let conexiones = {};
let respuestasRonda = {};
let estadoJuego = 'carga';
let preguntaActualIndex = -1;
let temporizadorInterval;
let tiempoRestante;
let tiempoPregunta;
let isPaused = false;
let gameId = '';
let ultimoPayloadPregunta = null;
// --- Imágenes que van dentro del cuestionario (ADR 2) ---
// ruta («imagenes/…») → Blob, su dirección para mostrarla y la versión
// reducida que se manda a los móviles.
let imagenesPartida = new Map();
const urlsImagenes = new Map();
const imagenesJugador = new Map();
const LADO_IMAGEN_JUGADOR = 800;
// Para que nadie empiece con ventaja, el tiempo corre cuando todos los móviles
// tienen la pregunta en pantalla con su imagen, o como mucho a los 3 s.
const ESPERA_MAXIMA_MOVILES_MS = 3000;
let cuentaAtrasIniciada = true;
let pendientesListos = new Set();
let esperaMovilesTimeout = null;
let avisoEsperaTimeout = null;
const esperaMovilesEl = document.getElementById('espera-moviles');
const estadoCargaEl = document.getElementById('estado-carga');
const creditosImagenEl = document.getElementById('creditos-imagen');
// --- Estado del audio ---
let audioContext;
let audioElement;
let cancionActual = null;
let tipoMusicaActual = null; // 'principal', 'juego', 'ganador'
let ultimoVolumenActivo = 0.4;
let heartbeatInterval;

// --- Constantes de configuración de música (Simplificadas) ---
const CANTIDAD_MUSICA_PRINCIPAL = 8;
const CANTIDAD_MUSICA_GANADOR = 2;
const HEARTBEAT_INTERVAL_MS = 15000;


// --- LocalStorage Logic ---
function guardarEstadoJuego() {
    if (!gameId) return; // No guardar si no hay partida
    const jugadoresParaGuardar = {};
    for (const nombre in jugadores) {
        jugadoresParaGuardar[nombre] = {
            nombre: jugadores[nombre].nombre,
            puntaje: jugadores[nombre].puntaje,
            conectado: false,
            haVotado: jugadores[nombre].haVotado,
            correctas: jugadores[nombre].correctas,
            respuestasDetalladas: jugadores[nombre].respuestasDetalladas, // MODIFICADO
        };
    }
    const estado = {
        gameId,
        cuestionario,
        jugadores: jugadoresParaGuardar,
        estadoJuego,
        preguntaActualIndex,
    };
    localStorage.setItem('qplay_estado_partida', JSON.stringify(estado));
}

function cargarEstadoJuego() {
    const estadoGuardado = localStorage.getItem('qplay_estado_partida');
    if (estadoGuardado) {
        try {
            const estado = JSON.parse(estadoGuardado);
            gameId = estado.gameId; // Recuperar el ID de la partida guardada
            cuestionario = estado.cuestionario;
            jugadores = estado.jugadores;
            estadoJuego = estado.estadoJuego;
            preguntaActualIndex = estado.preguntaActualIndex;
            return true;
        } catch (error) {
            console.error("Error al cargar el estado del juego:", error);
            limpiarEstadoJuego();
            return false;
        }
    }
    return false;
}

function limpiarEstadoJuego() {
    localStorage.removeItem('qplay_estado_partida');
}

// --- Music Logic ---
function inicializarAudio() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        audioElement = new Audio();
        audioElement.crossOrigin = "anonymous";

        const volumenGuardado = parseFloat(localStorage.getItem(VOLUME_STORAGE_KEY));
        const volumenInicial = isNaN(volumenGuardado) ? 0.4 : volumenGuardado;
        const volumenInicialClamped = Math.min(Math.max(volumenInicial, 0), 1);
        const muteGuardado = localStorage.getItem(MUTE_STORAGE_KEY) === 'true';

        audioElement.volume = volumenInicialClamped;
        audioElement.muted = muteGuardado || volumenInicialClamped === 0;

        if (volumenSlider) {
            volumenSlider.value = volumenInicialClamped;
        }

        if (volumenInicialClamped > 0) {
            ultimoVolumenActivo = volumenInicialClamped;
        }

        audioElement.addEventListener('ended', () => {
             if (tipoMusicaActual === 'principal' || tipoMusicaActual === 'juego') {
                reproducirMusicaAleatoria(tipoMusicaActual);
            }
        });

        actualizarIconoVolumen();
    }
}

function obtenerPistaAleatoria(tipo) {
    let cantidad, prefijo, padLength;
    switch (tipo) {
        case 'principal':
        case 'juego':
            cantidad = CANTIDAD_MUSICA_PRINCIPAL;
            prefijo = '';
            padLength = 2;
            break;
        case 'ganador':
            cantidad = CANTIDAD_MUSICA_GANADOR;
            prefijo = 'ganador';
            padLength = 2;
            break;
        default:
            return null;
    }
    const numero = Math.floor(Math.random() * cantidad) + 1;
    const nombreArchivo = `${prefijo}${String(numero).padStart(padLength, '0')}.mp3`;
    return `musica/${nombreArchivo}`;
}

function reproducirMusica(pista) {
    if (!audioElement || !pista || cancionActual === pista) return;
    
    cancionActual = pista;
    audioElement.src = pista;
    audioElement.play().catch(error => {
        console.warn("La reproducción automática fue bloqueada.", error);
    });
}

function detenerMusica() {
    if (audioElement && !audioElement.paused) {
        audioElement.pause();
    }
    cancionActual = null;
    tipoMusicaActual = null;
}

function pausarMusica() {
    if (audioElement && !audioElement.paused) {
        audioElement.pause();
    }
}

function reanudarMusica() {
    if (audioElement && audioElement.src && audioElement.paused) {
        audioElement.play().catch(error => {
            console.warn("La reanudación fue bloqueada.", error);
        });
    }
}

function actualizarIconoVolumen() {
    if (!toggleVolumenBtn) return;
    const silenciado = !audioElement || audioElement.muted || audioElement.volume === 0;
    toggleVolumenBtn.setAttribute('aria-pressed', silenciado ? 'true' : 'false');
    toggleVolumenBtn.classList.toggle('opacity-60', silenciado);

    if (iconoVolumenActivo) {
        iconoVolumenActivo.classList.toggle('hidden', silenciado);
    }
    if (iconoVolumenMute) {
        iconoVolumenMute.classList.toggle('hidden', !silenciado);
    }
}

function reproducirMusicaAleatoria(tipo) {
    const nuevaPista = obtenerPistaAleatoria(tipo);
    if (nuevaPista) {
        tipoMusicaActual = tipo;
        reproducirMusica(nuevaPista);
    }
}

function gestionarMusicaPorEstado() {
    if (!audioContext) return;

    const musicaDeberiaSonar = (estadoJuego !== 'carga');
    if (controlVolumenEl) {
        controlVolumenEl.style.display = musicaDeberiaSonar ? 'flex' : 'none';
    }
    actualizarIconoVolumen();

    switch (estadoJuego) {
        case 'lobby':
            if (tipoMusicaActual !== 'principal') {
                detenerMusica();
                reproducirMusicaAleatoria('principal');
            }
            break;
        case 'jugando':
            if (tipoMusicaActual === 'principal' || tipoMusicaActual === null) {
                detenerMusica();
                reproducirMusicaAleatoria('juego');
            } else {
                reanudarMusica();
            }
            break;
        case 'mostrando_correcta':
        case 'leaderboard':
            pausarMusica();
            break;
        case 'final':
            if (tipoMusicaActual !== 'ganador') {
                detenerMusica();
                reproducirMusicaAleatoria('ganador');
            }
            break;
        default:
            detenerMusica();
            break;
    }
}


// --- UI Functions ---

/**
 * Renderiza texto con Markdown y KaTeX en un elemento HTML.
 * @param {HTMLElement} elemento El elemento de destino.
 * @param {string} texto El contenido de texto con posible Markdown y LaTeX.
 */
function renderizarContenidoMixto(elemento, texto) {
    if (!elemento) return;
    const src = String(texto || '');
    // Proteger delimitadores \( \) y \[ \] de la fase Markdown, que elimina las barras invertidas.
    const PLACE_LP = '%%KATEX_LP%%';
    const PLACE_RP = '%%KATEX_RP%%';
    const PLACE_LB = '%%KATEX_LB%%';
    const PLACE_RB = '%%KATEX_RB%%';
    const protegido = src
        .replace(/\\\(/g, PLACE_LP)
        .replace(/\\\)/g, PLACE_RP)
        .replace(/\\\[/g, PLACE_LB)
        .replace(/\\\]/g, PLACE_RB);

    let html = marked.parse(protegido, { breaks: true, gfm: true });
    // Restaurar delimitadores para que KaTeX pueda detectarlos en el DOM.
    html = html
        .replace(new RegExp(PLACE_LP, 'g'), '\\(')
        .replace(new RegExp(PLACE_RP, 'g'), '\\)')
        .replace(new RegExp(PLACE_LB, 'g'), '\\[')
        .replace(new RegExp(PLACE_RB, 'g'), '\\]');

    elemento.innerHTML = html;

    if (window.renderMathInElement) {
        renderMathInElement(elemento, {
            delimiters: [
                {left: '$$', right: '$$', display: true},
                {left: '\\[', right: '\\]', display: true},
                {left: '$', right: '$', display: false},
                {left: '\\(', right: '\\)', display: false}
            ],
            throwOnError: false,
            ignoredTags: ["code", "pre", "script", "style", "textarea"]
        });
    }
}

function debeEnviarPreguntaCompletaAJugadores() {
    return opcionPreguntasJugadoresEl ? opcionPreguntasJugadoresEl.checked : false;
}

function debeMostrarPuntuacionesIntermedias() {
    return opcionPuntuacionesIntermediasEl ? opcionPuntuacionesIntermediasEl.checked : true;
}

function contarRespuestasVisibles(pregunta) {
    if (!pregunta || !Array.isArray(pregunta.respuestas)) return 0;
    return pregunta.respuestas.filter(resp => resp && resp.trim() !== '').length;
}

function construirPayloadPreguntaParaJugadores(pregunta, numRespuestasVisibles, respuestasParaJugador = null) {
    const payload = {
        numRespuestas: numRespuestasVisibles,
        tipo: pregunta.tipo,
        indice: preguntaActualIndex
    };

    if (debeEnviarPreguntaCompletaAJugadores() && Array.isArray(respuestasParaJugador)) {
        payload.texto = pregunta.pregunta || '';
        payload.respuestas = respuestasParaJugador;
        // A los móviles solo van las imágenes del paquete, por la conexión directa:
        // así les llegan a todos. Las que siguen siendo una dirección de una web
        // que no deja copiarlas, y los vídeos, se ven solo en el proyector.
        const claseImagen = QPlayMedia.clasificarImagen(pregunta.imagen_url);
        if (claseImagen.tipo === 'paquete' && imagenesJugador.has(claseImagen.ruta)) {
            payload.imagenRuta = claseImagen.ruta;
            payload.imagen = imagenesJugador.get(claseImagen.ruta);
            payload.creditos = textoCreditos(pregunta.creditos);
            payload.esperarInicio = true;
        }
    }

    return payload;
}

/* «Autor · Licencia · https://commons…» → «Autor · Licencia · Wikimedia Commons». */
function textoCreditos(creditos) {
    return String(creditos || '').replace(/https?:\/\/\S+/g, (url) => {
        if (/commons\.wikimedia\.org/.test(url)) return 'Wikimedia Commons';
        try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
    }).trim();
}

/* Manda la pregunta a un móvil; la imagen solo si no se la había mandado ya. */
function enviarPreguntaAJugador(jugador, payload) {
    if (!jugador || !jugador.conn || !payload) return;
    const mensaje = Object.assign({}, payload);
    if (mensaje.imagenRuta) {
        if (!jugador.imagenesEnviadas) jugador.imagenesEnviadas = new Set();
        if (jugador.imagenesEnviadas.has(mensaje.imagenRuta)) delete mensaje.imagen;
        else jugador.imagenesEnviadas.add(mensaje.imagenRuta);
    }
    if (cuentaAtrasIniciada) mensaje.esperarInicio = false;
    jugador.conn.send({ tipo: 'pregunta', payload: mensaje });
}

/*
 * Manda por adelantado a un móvil las imágenes de todo el cuestionario, en su
 * orden, para que en cada pregunta solo viaje el texto y llegue a todos a la vez.
 */
function enviarImagenesAJugador(jugador) {
    if (!jugador || !jugador.conn || !debeEnviarPreguntaCompletaAJugadores()) return;
    if (!jugador.imagenesEnviadas) jugador.imagenesEnviadas = new Set();
    cuestionario.forEach(p => {
        const clase = QPlayMedia.clasificarImagen(p.imagen_url);
        if (clase.tipo !== 'paquete' || !imagenesJugador.has(clase.ruta) || jugador.imagenesEnviadas.has(clase.ruta)) return;
        jugador.imagenesEnviadas.add(clase.ruta);
        jugador.conn.send({ tipo: 'imagen', payload: Object.assign({ ruta: clase.ruta }, imagenesJugador.get(clase.ruta)) });
    });
}

function enviarImagenesATodos() {
    Object.values(jugadores).forEach(j => { if (j.conectado && j.conn) enviarImagenesAJugador(j); });
}

function esperarMovilesYEmpezar() {
    pendientesListos = new Set(Object.values(jugadores).filter(j => j.conectado && j.conn).map(j => j.nombre));
    if (!pendientesListos.size) {
        terminarEsperaMoviles();
        return;
    }
    // El aviso solo sale si la espera se nota, para que no parpadee.
    avisoEsperaTimeout = setTimeout(() => { if (esperaMovilesEl) esperaMovilesEl.classList.remove('hidden'); }, 1000);
    esperaMovilesTimeout = setTimeout(terminarEsperaMoviles, ESPERA_MAXIMA_MOVILES_MS);
}

function cancelarEsperaMoviles() {
    clearTimeout(esperaMovilesTimeout);
    clearTimeout(avisoEsperaTimeout);
    esperaMovilesTimeout = null;
    avisoEsperaTimeout = null;
    pendientesListos = new Set();
    if (esperaMovilesEl) esperaMovilesEl.classList.add('hidden');
}

function terminarEsperaMoviles() {
    if (cuentaAtrasIniciada) return;
    cancelarEsperaMoviles();
    cuentaAtrasIniciada = true;
    if (estadoJuego !== 'jugando') return;
    Object.values(jugadores).forEach(j => {
        if (j.conectado && j.conn) j.conn.send({ tipo: 'empezar', payload: { indice: preguntaActualIndex } });
    });
    arrancarTemporizador();
}

function marcarMovilListo(nombre, indice) {
    if (cuentaAtrasIniciada || indice !== preguntaActualIndex || !pendientesListos.has(nombre)) return;
    pendientesListos.delete(nombre);
    if (!pendientesListos.size) terminarEsperaMoviles();
}

function arrancarTemporizador() {
    const temporizadorEl = document.getElementById('temporizador');
    clearInterval(temporizadorInterval);
    temporizadorInterval = setInterval(() => {
        if (isPaused) return;
        tiempoRestante--;
        temporizadorEl.textContent = tiempoRestante;
        setCircleDashoffset();
        if (tiempoRestante <= 0) {
            finalizarRonda();
        }
    }, 1000);
}

function mostrarEstadoCarga(texto) {
    if (!estadoCargaEl) return;
    estadoCargaEl.textContent = texto || '';
    estadoCargaEl.classList.toggle('hidden', !texto);
}

/* Deja listas las imágenes de la partida: direcciones para la pantalla y versión para los móviles. */
async function prepararImagenesPartida(imagenes) {
    urlsImagenes.forEach(url => URL.revokeObjectURL(url));
    urlsImagenes.clear();
    imagenesJugador.clear();
    imagenesPartida = imagenes;
    for (const [ruta, blob] of imagenes) {
        urlsImagenes.set(ruta, URL.createObjectURL(blob));
        try {
            const reducida = await QPlayMedia.reducirImagen(blob, LADO_IMAGEN_JUGADOR, 0.75);
            imagenesJugador.set(ruta, { datos: await reducida.blob.arrayBuffer(), tipo: reducida.blob.type });
        } catch (error) {
            console.warn('No se ha podido preparar la imagen para los móviles:', ruta, error);
        }
    }
}

function mostrarPantalla(id) {
    pantallas.forEach(p => p.classList.remove('activa'));
    document.getElementById(id).classList.add('activa');

    if (langSelectorEl) {
        langSelectorEl.style.display = (id === 'pantalla-carga') ? 'flex' : 'none';
    }

    const esPartidaActiva = ['pantalla-lobby', 'pantalla-pregunta', 'pantalla-leaderboard', 'pantalla-final'].includes(id);
    if(reiniciarPartidaBtn) reiniciarPartidaBtn.style.display = esPartidaActiva ? 'flex' : 'none';
    
    if(añadirJugadorBtn) añadirJugadorBtn.style.display = ['pantalla-leaderboard', 'pantalla-pregunta'].includes(id) ? 'flex' : 'none';
    
    if (id === 'pantalla-pregunta' && ['jugando', 'mostrando_correcta'].includes(estadoJuego)) {
        estadoJugadoresPanel.style.display = 'block';
    } else {
        estadoJugadoresPanel.style.display = 'none';
    }

    gestionarMusicaPorEstado();
}


function actualizarListaJugadores() {
    if (!listaJugadoresEl) return;
    listaJugadoresEl.innerHTML = '';
    const jugadoresActivos = Object.values(jugadores).filter(j => j.conectado);
    contadorJugadoresEl.textContent = jugadoresActivos.length;
    jugadoresActivos.forEach(jugador => {
        const li = document.createElement('li');
        li.className = 'flex items-center justify-between glass-card p-2 rounded-lg text-white';
        li.innerHTML = `
            <div class="flex items-center">
                <span class="font-bold text-xl">${jugador.nombre}</span>
            </div>
            <button data-peer-id="${jugador.conn.peer}" class="eliminar-jugador-btn text-red-400 hover:text-red-500 font-bold p-2 rounded-full hover:bg-red-900 hover:bg-opacity-50 transition-colors">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
            </button>
        `;
        listaJugadoresEl.appendChild(li);
    });
    iniciarJuegoBtn.disabled = jugadoresActivos.length === 0;
}

function actualizarEstadoJugadoresDisplay() {
    const jugadoresConectados = Object.values(jugadores).filter(j => j.conectado);
    const votado = jugadoresConectados.filter(j => j.haVotado);
    const pendientes = jugadoresConectados.filter(j => !j.haVotado);

    jugadoresVotadoLista.innerHTML = '';
    votado.forEach(j => {
        const li = document.createElement('li');
        li.textContent = j.nombre;
        jugadoresVotadoLista.appendChild(li);
    });
    contadorVotado.textContent = votado.length;

    jugadoresPendientesLista.innerHTML = '';
    pendientes.forEach(j => {
        const li = document.createElement('li');
        li.textContent = j.nombre;
        jugadoresPendientesLista.appendChild(li);
    });
    contadorPendientes.textContent = pendientes.length;
}

function mostrarModalAñadirJugador() {
    if(modalAñadirJugador) {
         modalAñadirJugador.classList.remove('hidden');
         modalAñadirJugador.classList.add('flex');
    }
}

function cerrarModalAñadirJugador() {
    if(modalAñadirJugador) {
         modalAñadirJugador.classList.add('hidden');
         modalAñadirJugador.classList.remove('flex');
    }
}

function generarCodigoCorto(longitud = 5) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let result = '';
    for (let i = 0; i < longitud; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

function reenviarEstadoActual(jugador) {
    const conn = jugador.conn;
    const pregunta = cuestionario[preguntaActualIndex];
    if (!pregunta) return;

    if (estadoJuego === 'jugando' || estadoJuego === 'mostrando_correcta') {
        const numRespuestasVisibles = contarRespuestasVisibles(pregunta);
        const payload = ultimoPayloadPregunta || construirPayloadPreguntaParaJugadores(pregunta, numRespuestasVisibles);
        enviarPreguntaAJugador(jugador, payload);
    } else if (estadoJuego === 'leaderboard') {
        conn.send({ tipo: 'partida_iniciada' }); 
    }
}

function iniciarHeartbeat() {
    detenerHeartbeat();
    heartbeatInterval = setInterval(() => {
        Object.values(jugadores).forEach(jugador => {
            if (jugador.conectado && jugador.conn && jugador.conn.open) {
                try {
                    jugador.conn.send({ tipo: 'ping' });
                } catch (_e) {}
            }
        });
    }, HEARTBEAT_INTERVAL_MS);
}

function detenerHeartbeat() {
    if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
    }
}

function reiniciarJuegoCompleto() {
    if (peer && !peer.destroyed) {
        peer.destroy();
    }
    detenerHeartbeat();
    detenerMusica();
    if (controlVolumenEl) controlVolumenEl.style.display = 'none';
    
    limpiarEstadoJuego();
    
    cuestionario = [];
    jugadores = {};
    conexiones = {};
    respuestasRonda = {};
    estadoJuego = 'carga';
    preguntaActualIndex = -1;
    gameId = '';
    peer = null;
    
    mostrarPantalla('pantalla-carga');
}

function iniciarJuego() {
    estadoJuego = 'jugando';
    if (document.getElementById('opcion-preguntas-aleatorias').checked) {
        for (let i = cuestionario.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [cuestionario[i], cuestionario[j]] = [cuestionario[j], cuestionario[i]];
        }
    }
    preguntaActualIndex = -1;
    guardarEstadoJuego();
    avanzarPregunta();
}

function avanzarPregunta() {
    preguntaActualIndex++;
    if (preguntaActualIndex >= cuestionario.length) {
        finalizarJuego();
        return;
    }
    respuestasRonda = {};
    ultimoPayloadPregunta = null;
    Object.values(jugadores).forEach(j => j.haVotado = false);
    estadoJuego = 'jugando';
    guardarEstadoJuego();
    mostrarPregunta();
    actualizarEstadoJugadoresDisplay();
}

function mostrarPregunta() {
    const pregunta = cuestionario[preguntaActualIndex];
    isPaused = false;
    pausaBtn.textContent = t('pause_button');
    pausaOverlay.style.display = 'none';
    mostrarPantalla('pantalla-pregunta');
    controlesPostPregunta.classList.add('hidden');
    mostrarCorrectaBtn.disabled = false;
    saltarTiempoBtn.style.display = 'inline-block';
    
    document.getElementById('contador-pregunta').textContent = t('question_counter', {
        current: preguntaActualIndex + 1,
        total: cuestionario.length
    });

    renderizarContenidoMixto(document.getElementById('texto-pregunta'), pregunta.pregunta);
    
    const imgEl = document.getElementById('imagen-pregunta');
    const videoEl = document.getElementById('video-pregunta');
    const embedEl = document.getElementById('embed-pregunta');

    // Helpers para detectar y generar URL de embed
    const obtenerEmbed = (rawUrl) => {
        try {
            const u = new URL(rawUrl);
            const host = u.hostname.replace(/^www\./, '').toLowerCase();
            // YouTube
            if (host === 'youtu.be') {
                const id = u.pathname.split('/').filter(Boolean)[0];
                if (id) return `https://www.youtube.com/embed/${id}?rel=0`;
            }
            if (host.endsWith('youtube.com')) {
                if (u.pathname.startsWith('/watch')) {
                    const id = u.searchParams.get('v');
                    if (id) return `https://www.youtube.com/embed/${id}?rel=0`;
                }
                if (u.pathname.startsWith('/shorts/')) {
                    const id = u.pathname.split('/')[2];
                    if (id) return `https://www.youtube.com/embed/${id}?rel=0`;
                }
                if (u.pathname.startsWith('/embed/')) {
                    return `https://www.youtube.com${u.pathname}${u.search}`;
                }
            }
            // Vimeo
            if (host.endsWith('vimeo.com')) {
                if (host === 'player.vimeo.com' && u.pathname.startsWith('/video/')) {
                    return `https://player.vimeo.com${u.pathname}${u.search}`;
                }
                const seg = u.pathname.split('/').filter(Boolean);
                const id = seg.find(s => /^\d+$/.test(s));
                if (id) return `https://player.vimeo.com/video/${id}`;
            }
        } catch (e) { /* noop */ }
        return null;
    };

    // Reset de medios
    imgEl.classList.add('hidden');
    videoEl.classList.add('hidden');
    embedEl.classList.add('hidden');
    if (videoEl.src) {
        try { videoEl.pause(); } catch (e) {}
        videoEl.removeAttribute('src');
        videoEl.load();
    }
    if (imgEl.getAttribute('src')) imgEl.removeAttribute('src');
    if (embedEl.getAttribute('src')) embedEl.removeAttribute('src');

    // Mostrar imagen, vídeo de archivo o embed (YouTube/Vimeo)
    const claseImagen = QPlayMedia.clasificarImagen(pregunta.imagen_url);
    if (creditosImagenEl) {
        creditosImagenEl.textContent = '';
        creditosImagenEl.classList.add('hidden');
    }
    if (claseImagen.tipo === 'paquete') {
        if (urlsImagenes.has(claseImagen.ruta)) {
            imgEl.src = urlsImagenes.get(claseImagen.ruta);
            imgEl.classList.remove('hidden');
        }
    } else if (claseImagen.tipo === 'url') {
        const url = claseImagen.url;
        const embed = obtenerEmbed(url);
        if (embed) {
            embedEl.src = embed;
            embedEl.classList.remove('hidden');
        } else if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(url)) {
            videoEl.src = url;
            videoEl.classList.remove('hidden');
        } else {
            imgEl.src = url;
            imgEl.classList.remove('hidden');
        }
    }
    if (creditosImagenEl && pregunta.creditos && claseImagen.tipo !== 'vacia' && claseImagen.tipo !== 'busqueda') {
        creditosImagenEl.textContent = textoCreditos(pregunta.creditos);
        creditosImagenEl.classList.remove('hidden');
    }
    const respuestasGrid = document.getElementById('respuestas-grid');
    respuestasGrid.innerHTML = '';
    const simbolos = ['▲', '◆', '●', '■'];
    
    // --- INICIO DE LA MODIFICACIÓN ---
    let respuestasParaMostrar = pregunta.respuestas.map((texto, index) => ({ texto, originalIndex: index }));
    let indicesCorrectosOriginales = Array.isArray(pregunta.correcta) ? pregunta.correcta : [pregunta.correcta];

    if (document.getElementById('opcion-respuestas-aleatorias').checked) {
        // Algoritmo de desordenación Fisher-Yates
        for (let i = respuestasParaMostrar.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [respuestasParaMostrar[i], respuestasParaMostrar[j]] = [respuestasParaMostrar[j], respuestasParaMostrar[i]];
        }

        // Actualizar el índice de la respuesta correcta a su nueva posición
        const nuevosIndicesCorrectos = respuestasParaMostrar
            .map((resp, nuevaPosicion) => (indicesCorrectosOriginales.includes(resp.originalIndex) ? nuevaPosicion : -1))
            .filter(index => index !== -1);
        
        // Asignar los nuevos índices correctos a la pregunta actual para esta ronda
        if (Array.isArray(pregunta.correcta)) {
            pregunta.correcta = nuevosIndicesCorrectos.sort();
        } else {
            pregunta.correcta = nuevosIndicesCorrectos[0];
        }
    }
    // --- FIN DE LA MODIFICACIÓN ---

    let numRespuestasVisibles = 0;
    const respuestasParaJugador = [];
    
    // Usar el array (potencialmente desordenado) para crear los elementos
    respuestasParaMostrar.forEach((respuesta, index) => {
        if (respuesta.texto.trim() !== '') {
            numRespuestasVisibles++;
            respuestasParaJugador.push(respuesta.texto);
            const respuestaDiv = document.createElement('div');
            respuestaDiv.className = `respuesta-color-${index} text-white p-6 rounded-lg flex items-center text-3xl text-shadow`;
            
            const simboloSpan = document.createElement('span');
            simboloSpan.className = 'mr-4 text-4xl';
            simboloSpan.textContent = simbolos[index];
            
            const textoP = document.createElement('p');
            renderizarContenidoMixto(textoP, respuesta.texto);

            respuestaDiv.appendChild(simboloSpan);
            respuestaDiv.appendChild(textoP);
            respuestasGrid.appendChild(respuestaDiv);
        }
    });
    
    const payloadPregunta = construirPayloadPreguntaParaJugadores(pregunta, numRespuestasVisibles, respuestasParaJugador);
    ultimoPayloadPregunta = payloadPregunta;
    
    tiempoPregunta = pregunta.tiempo;
    tiempoRestante = tiempoPregunta;
    const temporizadorEl = document.getElementById('temporizador');
    temporizadorEl.textContent = tiempoRestante;
    setCircleDashoffset();
    clearInterval(temporizadorInterval);
    temporizadorInterval = null;
    cancelarEsperaMoviles();
    const hayQueEsperar = !!payloadPregunta.esperarInicio;
    cuentaAtrasIniciada = !hayQueEsperar;
    
    Object.values(conexiones).forEach(nombre => {
        const jugador = jugadores[nombre];
        if (jugador.conectado && jugador.conn) enviarPreguntaAJugador(jugador, payloadPregunta);
    });
    if (hayQueEsperar) esperarMovilesYEmpezar();
    else arrancarTemporizador();
    actualizarEstadoJugadoresDisplay();
}


function setCircleDashoffset() {
    const rawTimeFraction = tiempoRestante / tiempoPregunta;
    const dashoffset = (1 - rawTimeFraction) * FULL_DASH_ARRAY;
    temporizadorCirculo.style.strokeDashoffset = dashoffset;
}

function actualizarBotonPostPregunta() {
    if (!irAPuntuacionesBtn) return;
    const mostrarIntermedias = debeMostrarPuntuacionesIntermedias();
    const labelKey = mostrarIntermedias ? 'view_scores_button' : 'next_question_button';
    const textoBtn = irAPuntuacionesBtn.querySelector('span[data-i18n-key]') || irAPuntuacionesBtn;

    textoBtn.setAttribute('data-i18n-key', labelKey);
    textoBtn.textContent = t(labelKey);
    irAPuntuacionesBtn.dataset.action = mostrarIntermedias ? 'scores' : 'skip';
}

function finalizarRonda() {
    if (!cuentaAtrasIniciada) {
        cancelarEsperaMoviles();
        cuentaAtrasIniciada = true;
    }
    if (temporizadorInterval) {
        clearInterval(temporizadorInterval);
        temporizadorInterval = null;
    }
    estadoJuego = 'mostrando_correcta';
    gestionarMusicaPorEstado(); 
    controlesPostPregunta.classList.remove('hidden');
    saltarTiempoBtn.style.display = 'none';
    actualizarBotonPostPregunta();

    const pregunta = cuestionario[preguntaActualIndex];

    Object.values(jugadores).forEach(jugador => {
        if (!jugador.nombre) return; // Skip si algo está mal

        // Asegurarse de que el array existe (para retrocompatibilidad)
        if (!jugador.respuestasDetalladas) {
            jugador.respuestasDetalladas = [];
        }

        let esCorrecta = false;
        let puntosRonda = 0;

        if (respuestasRonda[jugador.nombre]) {
            // El jugador ha respondido
            const respJugador = respuestasRonda[jugador.nombre].respuesta;
            const respCorrecta = pregunta.correcta;

            if (Array.isArray(respCorrecta)) {
                esCorrecta = respCorrecta.length === respJugador.length && respCorrecta.every(val => respJugador.includes(val));
            } else {
                esCorrecta = respCorrecta === respJugador;
            }

            if (esCorrecta) {
                jugador.correctas = (jugador.correctas || 0) + 1;
                puntosRonda = (500 + respuestasRonda[jugador.nombre].tiempoRespuesta * 10);
                jugador.puntaje += puntosRonda;
                jugador.respuestasDetalladas[preguntaActualIndex] = 1; // 1 para correcto
            } else {
                jugador.respuestasDetalladas[preguntaActualIndex] = 0; // 0 para incorrecto
            }
        } else {
            // El jugador no ha respondido
            jugador.respuestasDetalladas[preguntaActualIndex] = -1; // -1 para sin respuesta
        }

        // Enviar resultado individual al jugador si está conectado
        if (jugador.conectado && jugador.conn) {
            jugador.conn.send({
                tipo: 'resultado',
                payload: {
                    esCorrecta: esCorrecta,
                    puntosRonda: puntosRonda,
                    puntosTotal: jugador.puntaje
                }
            });
        }
    });

    guardarEstadoJuego();
}

function manejarAccionPostPregunta() {
    if (debeMostrarPuntuacionesIntermedias()) {
        mostrarLeaderboard();
    } else {
        avanzarPregunta();
    }
}


function gestionarPausa() {
    isPaused = !isPaused;
    if (isPaused) {
        pausarMusica();
    } else {
        reanudarMusica();
    }
    const tipoMensaje = isPaused ? 'pausa' : 'resume';
    Object.values(jugadores).forEach(j => {
        if (j.conectado && j.conn) {
            j.conn.send({
                tipo: tipoMensaje
            });
        }
    });
    if (isPaused) {
        pausaBtn.textContent = t('resume_button');
    } else {
        pausaBtn.textContent = t('pause_button');
    }
}

function revelarRespuestaCorrecta() {
    mostrarCorrectaBtn.disabled = true;
    const pregunta = cuestionario[preguntaActualIndex];
    const respuestasGrid = document.getElementById('respuestas-grid');
    let correctaIndices = Array.isArray(pregunta.correcta) ? pregunta.correcta : [pregunta.correcta];
    Array.from(respuestasGrid.children).forEach((el, index) => {
        if (correctaIndices.includes(index)) {
            el.classList.add('respuesta-correcta');
        }
    });
}

function mostrarLeaderboard() {
    estadoJuego = 'leaderboard';
    guardarEstadoJuego();
    mostrarPantalla('pantalla-leaderboard');
    const listaPuntuaciones = document.getElementById('lista-puntuaciones');
    listaPuntuaciones.innerHTML = '';
    const jugadoresOrdenados = Object.values(jugadores).filter(j => j.nombre).sort((a, b) => b.puntaje - a.puntaje);
    jugadoresOrdenados.forEach((jugador, index) => {
        const li = document.createElement('li');
        const medallas = ['👑', '🥈', '🥉'];
        const medalla = index < 3 ? `<span class="text-4xl mr-4">${medallas[index]}</span>` : `<span class="w-12 mr-4 text-center text-gray-300 font-semibold">${index + 1}.</span>`;
        li.className = 'flex items-center glass-card p-4 rounded-lg shadow-sm';
        li.innerHTML = `
            ${medalla}
            <span class="font-bold flex-grow">${jugador.nombre}</span>
            <span class="font-semibold text-teal-300">${jugador.puntaje} pts</span>
        `;
        listaPuntuaciones.appendChild(li);
    });
}

function finalizarJuego() {
    estadoJuego = 'final';
    mostrarPantalla('pantalla-final');
    podioEl.innerHTML = '';
    const jugadoresOrdenados = Object.values(jugadores).filter(j => j.nombre).sort((a, b) => b.puntaje - a.puntaje);
    const puntuacionMaxima = jugadoresOrdenados.length > 0 ? jugadoresOrdenados[0].puntaje : 0;
    const alturas = ['h-48', 'h-64', 'h-32'];
    const ordenPodio = [1, 0, 2];
    const medallas = ['🥈', '🥇', '🥉'];
    for (let i = 0; i < 3; i++) {
        const index = ordenPodio[i];
        const jugador = jugadoresOrdenados[index];
        if (!jugador) continue;
        const podioDiv = document.createElement('div');
        podioDiv.className = 'flex flex-col items-center';
        podioDiv.innerHTML = `
            <p class="text-4xl mb-2">${medallas[i]}</p>
            <p class="text-3xl font-bold">${jugador.nombre}</p>
            <div class="w-48 text-center p-4 rounded-t-lg ${alturas[i]} flex flex-col justify-end bg-gradient-to-t from-purple-500 to-pink-500">
                <p class="text-5xl font-extrabold">${index + 1}</p>
                <p class="text-2xl">${jugador.puntaje} pts</p>
            </div>
        `;
        podioEl.appendChild(podioDiv);
    }
    Object.values(conexiones).forEach(nombre => {
        const jugador = jugadores[nombre];
        if (jugador && jugador.conectado && jugador.conn) {
            jugador.conn.send({
                tipo: 'resultado_final',
                payload: {
                    tuPuntuacion: jugador.puntaje,
                    puntuacionMaxima: puntuacionMaxima,
                    respuestasCorrectas: jugador.correctas || 0,
                    totalPreguntas: cuestionario.length
                }
            });
        }
    });
    limpiarEstadoJuego();
}

function descargarResultados() {
    const jugadoresOrdenados = Object.values(jugadores).filter(j => j.nombre).sort((a, b) => b.puntaje - a.puntaje);
    
    // 1. Crear cabecera con totales y enunciados de preguntas
    let cabeceras = ['Posición', 'Nombre', 'Puntuación Total', 'Total Correctos'];
    cuestionario.forEach(pregunta => {
        // Se limpia el texto de la pregunta para evitar conflictos con el formato CSV
        const textoPreguntaLimpio = `"${pregunta.pregunta.replace(/"/g, '""')}"`;
        cabeceras.push(textoPreguntaLimpio);
    });
    let csvContent = cabeceras.join(';') + '\n';

    // 2. Crear una fila por cada jugador
    jugadoresOrdenados.forEach((jugador, index) => {
        // Se añaden los datos del jugador, incluyendo el total de aciertos
        let fila = [
            index + 1,
            `"${jugador.nombre}"`,
            jugador.puntaje,
            jugador.correctas || 0 // Se añade el total de respuestas correctas
        ];
        
        // 3. Añadir el resultado de cada pregunta a la fila
        for (let i = 0; i < cuestionario.length; i++) {
            const resultado = jugador.respuestasDetalladas ? jugador.respuestasDetalladas[i] : undefined;
            let textoResultado = '';
            switch(resultado) {
                case 1: textoResultado = 'Correcto'; break;
                case 0: textoResultado = 'Incorrecto'; break;
                default: textoResultado = 'Sin respuesta';
            }
            fila.push(textoResultado);
        }
        csvContent += fila.join(';') + '\n';
    });

    // 4. Lógica de descarga (sin cambios)
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${t('results_csv_filename')}_detallado_completo.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}


function inicializarPeer(existingGameId = null) {
    if (peer) {
        peer.destroy();
    }
    detenerHeartbeat();
    gameId = existingGameId || generarCodigoCorto(5);

    const peerConfig = {
        host: '0.peerjs.com',
        port: 443,
        path: '/',
        secure: true,
        debug: 2,
        config: {
            iceServers: [
              { urls: 'stun:stun.relay.metered.ca:80' },
              {
                urls: 'turn:standard.relay.metered.ca:80',
                username: '9745e21b303bdaea589c29bc',
                credential: 'UgG56tBqCEGNjzLY'
              },
              {
                urls: 'turn:standard.relay.metered.ca:443?transport=tcp',
                username: '9745e21b303bdaea589c29bc',
                credential: 'UgG56tBqCEGNjzLY'
              }
            ],
            iceTransportPolicy: 'all'
        }
    };
    
    peer = new Peer(gameId, peerConfig);
    
    peer.on('open', id => {
        iniciarHeartbeat();
        const urlUnion = new URL('jugador.html', window.location.href);
        if(urlSitioEl) urlSitioEl.textContent = urlUnion.origin + urlUnion.pathname;
        urlUnion.searchParams.set('partida', id);
        if(codigoPartidaEl) codigoPartidaEl.textContent = id;
        // Click-to-copy full join URL on the code element (sin ventanas de prompt)
        try {
            const fullJoinUrl = urlUnion.href;

            const copiarAlPortapapeles = (texto) => {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    return navigator.clipboard.writeText(texto).then(() => true).catch(() => fallbackCopy(texto));
                }
                return Promise.resolve(fallbackCopy(texto));
            };

            const fallbackCopy = (texto) => {
                try {
                    const ta = document.createElement('textarea');
                    ta.value = texto;
                    ta.setAttribute('readonly', '');
                    ta.style.position = 'fixed';
                    ta.style.top = '-9999px';
                    document.body.appendChild(ta);
                    ta.select();
                    ta.setSelectionRange(0, ta.value.length);
                    const ok = document.execCommand('copy');
                    document.body.removeChild(ta);
                    return ok;
                } catch (_e) {
                    return false;
                }
            };

            const attachCopyHandler = (el) => {
                if (!el) return;
                el.title = fullJoinUrl;
                el.addEventListener('click', async () => {
                    const ok = await copiarAlPortapapeles(fullJoinUrl);
                    const hint = document.getElementById('copy-join-hint');
                    if (hint) {
                        const original = hint.textContent;
                        hint.textContent = ok ? (typeof t === 'function' ? t('lobby_copied') : 'URL copiada') : original;
                        setTimeout(() => { hint.textContent = original; }, 1500);
                    }
                });
            };

            attachCopyHandler(codigoPartidaEl);
            attachCopyHandler(modalCodigoPartidaEl);
        } catch (_e) {}
        if (qrCodeEl) {
            qrCodeEl.innerHTML = "";
            new QRCode(qrCodeEl, {
                text: urlUnion.href,
                width: 256,
                height: 256,
                colorDark: "#000000",
                colorLight: "#ffffff",
            });
            // Evitar tooltips con la URL en el QR
            const qrMedia = qrCodeEl.querySelector('img, canvas');
            if (qrMedia) {
                qrMedia.removeAttribute('title');
                qrMedia.removeAttribute('alt');
                qrMedia.setAttribute('aria-label', 'Código QR');
            }
        }
        if(modalUrlSitioEl) modalUrlSitioEl.textContent = urlUnion.origin + urlUnion.pathname;
        if(modalCodigoPartidaEl) modalCodigoPartidaEl.textContent = id;
        if (modalQrCodeEl) {
            modalQrCodeEl.innerHTML = "";
            new QRCode(modalQrCodeEl, {
                text: urlUnion.href,
                width: 320,
                height: 320,
                colorDark: "#000000",
                colorLight: "#ffffff",
            });
            const modalQrMedia = modalQrCodeEl.querySelector('img, canvas');
            if (modalQrMedia) {
                modalQrMedia.removeAttribute('title');
                modalQrMedia.removeAttribute('alt');
                modalQrMedia.setAttribute('aria-label', 'Código QR');
            }
        }

        if (!existingGameId) {
            mostrarPantalla('pantalla-lobby');
            actualizarListaJugadores(); // <-- CORRECCIÓN AÑADIDA AQUÍ
            guardarEstadoJuego();
        }
    });
    peer.on('connection', configurarNuevaConexion);
    peer.on('error', (err) => {
        console.error("Error en PeerJS: ", err);
        if (err.type === 'unavailable-id' && existingGameId) {
            console.log("Reintentando conexión a PeerJS...");
            setTimeout(() => inicializarPeer(existingGameId), 2000);
        }
    });
}

function configurarNuevaConexion(conn) {
    conn.on('data', (data) => {
        if (data.tipo === 'join') {
            gestionarConexionJugador(conn, data.nombre);
        } else if (data.tipo === 'respuesta' && estadoJuego === 'jugando') {
            gestionarRespuestaJugador(conn.peer, data.payload);
        } else if (data.tipo === 'ping') {
            conn.send({ tipo: 'pong' });
        } else if (data.tipo === 'pregunta_lista') {
            marcarMovilListo(conexiones[conn.peer], data.payload && data.payload.indice);
        }
    });
    conn.on('close', () => gestionarDesconexionJugador(conn.peer));
}

function gestionarConexionJugador(conn, nombre) {
    let jugador = jugadores[nombre];
    if (jugador && jugador.conectado) {
        const conexionVigente = jugador.conn && jugador.conn.open;
        if (conexionVigente) {
            conn.send({
                tipo: 'error',
                payload: {
                    codigo: 'name_in_use',
                    mensaje: t('error_name_in_use')
                }
            });
            setTimeout(() => conn.close(), 100);
            return;
        }
        jugador.conectado = false;
        jugador.conn = null;
        Object.keys(conexiones).forEach(peerId => {
            if (conexiones[peerId] === nombre) {
                delete conexiones[peerId];
            }
        });
    }
    if (jugador) {
        jugador.conectado = true;
        jugador.conn = conn;
        jugador.imagenesEnviadas = new Set(); // conexión nueva: el móvil no tiene ninguna
    } else {
        jugador = {
            nombre: nombre,
            puntaje: 0,
            conn: conn,
            conectado: true,
            haVotado: false,
            correctas: 0,
            respuestasDetalladas: [] // MODIFICADO
        };
        jugadores[nombre] = jugador;
    }
    conexiones[conn.peer] = nombre;
    if (estadoJuego === 'jugando' || estadoJuego === 'mostrando_correcta' || estadoJuego === 'leaderboard') {
        reenviarEstadoActual(jugador);
    } else {
        jugador.conn.send({
            tipo: 'confirmacion_join'
        });
    }
    enviarImagenesAJugador(jugador);
    actualizarListaJugadores();
    actualizarEstadoJugadoresDisplay();
    guardarEstadoJuego();
}

function gestionarRespuestaJugador(peerId, payload) {
    const nombre = conexiones[peerId];
    if (!nombre || !jugadores[nombre] || jugadores[nombre].haVotado) return;
    respuestasRonda[nombre] = {
        respuesta: payload.respuesta,
        tiempoRespuesta: tiempoRestante
    };
    jugadores[nombre].haVotado = true;
    actualizarEstadoJugadoresDisplay();
    guardarEstadoJuego();
    const jugadoresActivos = Object.values(jugadores).filter(j => j.conectado).length;
    if (Object.keys(respuestasRonda).length === jugadoresActivos) {
        finalizarRonda();
    }
}

function gestionarDesconexionJugador(peerId) {
    const nombre = conexiones[peerId];
    if (nombre && jugadores[nombre]) {
        console.log(`${nombre} se ha desconectado.`);
        jugadores[nombre].conectado = false;
        jugadores[nombre].conn = null;
        delete conexiones[peerId];
        if (pendientesListos.has(nombre)) {
            pendientesListos.delete(nombre);
            if (!pendientesListos.size) terminarEsperaMoviles();
        }
        if (estadoJuego === 'carga' || estadoJuego === 'lobby') {
            actualizarListaJugadores();
        } else {
            actualizarEstadoJugadoresDisplay();
        }
    }
    guardarEstadoJuego();
}

function detectarDelimitador(lineaCabecera) {
    if (lineaCabecera.includes(';')) return ';';
    if (lineaCabecera.includes(',')) return ',';
    return ';';
}

function parsearLineaCSV(linea, delimitador) {
    const campos = [];
    let actual = '';
    let enComillas = false;

    for (let i = 0; i < linea.length; i++) {
        const char = linea[i];
        if (char === '"') {
            if (enComillas && linea[i + 1] === '"') {
                actual += '"';
                i++;
            } else {
                enComillas = !enComillas;
            }
        } else if (char === delimitador && !enComillas) {
            campos.push(actual.trim());
            actual = '';
        } else {
            actual += char;
        }
    }
    campos.push(actual.trim());
    return campos;
}

async function procesarYEmpezar(csvText, imagenes = new Map()) {
    const lineas = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim() !== '');
    const delimitador = detectarDelimitador(lineas[0] || '');
    const normalizarCabecera = (linea) => (linea || '').replace(/"/g, '').trim().toLowerCase();
    const tieneCabecera = lineas[0] && normalizarCabecera(lineas[0]).includes(`tipo${delimitador}pregunta`);
    cuestionario = [];
    for (let i = tieneCabecera ? 1 : 0; i < lineas.length; i++) {
        const campos = parsearLineaCSV(lineas[i], delimitador);
        if (campos.length >= 8) {
            let correcta;
            const correctaRaw = campos[7] || '';
            if (correctaRaw.includes(',')) {
                correcta = correctaRaw.split(',').map(n => parseInt(n) - 1).sort();
            } else {
                correcta = parseInt(correctaRaw) - 1;
            }
            cuestionario.push({
                tipo: campos[0] || 'quiz',
                pregunta: campos[1] || '',
                respuestas: [campos[2] || '', campos[3] || '', campos[4] || '', campos[5] || ''],
                tiempo: parseInt(campos[6]) || 30,
                correcta: correcta,
                imagen_url: campos[8] || '',
                creditos: campos[9] || ''
            });
        }
    }
    if (cuestionario.length === 0) {
        alert(t('error_csv_format'));
        mostrarPantalla('pantalla-carga');
        return;
    }
    // Las imágenes que la IA dejó como búsqueda se traen de Wikimedia Commons.
    const resultado = await QPlayMedia.resolverBusquedas(cuestionario, imagenes, {
        alProgresar: (hechas, total) => mostrarEstadoCarga(t('images_resolving', { hechas, total }))
    });
    // Las que son una dirección se copian al paquete si su web lo permite, para
    // mandarlas a los móviles; si no, se verán solo en el proyector.
    await QPlayMedia.copiarImagenesDeDireccion(cuestionario, imagenes, {
        alProgresar: () => mostrarEstadoCarga(t('images_preparing'))
    });
    if (imagenes.size) {
        mostrarEstadoCarga(t('images_preparing'));
        await prepararImagenesPartida(imagenes);
        try {
            await QPlayMedia.guardarImagenesPartida(imagenes);
        } catch (error) {
            console.warn('No se han podido guardar las imágenes para reanudar la partida:', error);
        }
    } else {
        await prepararImagenesPartida(new Map());
        QPlayMedia.guardarImagenesPartida(new Map()).catch(() => {});
    }
    mostrarEstadoCarga('');
    if (resultado.fallidas) mostrarAviso(t('images_some_failed', { fallidas: resultado.fallidas }));
    estadoJuego = 'lobby';
    preguntaActualIndex = -1;
    jugadores = {};
    conexiones = {};
    inicializarPeer();
}

/* Aviso breve en la parte de abajo; se cierra solo o al tocarlo. */
function mostrarAviso(texto) {
    const aviso = document.createElement('button');
    aviso.type = 'button';
    aviso.className = 'fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-xl px-5 py-3 rounded-lg bg-gray-900 bg-opacity-90 text-white text-left shadow-xl';
    aviso.textContent = texto;
    aviso.addEventListener('click', () => aviso.remove());
    document.body.appendChild(aviso);
    setTimeout(() => aviso.remove(), 10000);
}

if(cargarBtn) cargarBtn.addEventListener('click', () => {
    inicializarAudio();

    if (localStorage.getItem('qplay_estado_partida')) {
        if (confirm(t('confirm_new_game'))) {
            limpiarEstadoJuego();
            fileInput.click();
        }
    } else {
        fileInput.click();
    }
});

if(cargarEjemploBtn) {
    cargarEjemploBtn.addEventListener('click', () => {
        inicializarAudio();
        
        if (localStorage.getItem('qplay_estado_partida')) {
            if (!confirm(t('confirm_new_game'))) {
                return; 
            }
        }
        
        limpiarEstadoJuego();
        const urlEjemplo = 'https://raw.githubusercontent.com/jjdeharo/qplay/refs/heads/main/ejemplo.csv';

        fetch(urlEjemplo)
            .then(response => {
                if (!response.ok) {
                    throw new Error(`Error de red: ${response.statusText}`);
                }
                return response.text();
            })
            .then(csvText => {
                procesarYEmpezar(csvText);
            })
            .catch(error => {
                console.error('Error al cargar el cuestionario de ejemplo:', error);
                alert(t('error_load_example', { message: error.message }));
            });
    });
}

if(fileInput) fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    fileInput.value = '';
    if (!file) return;
    limpiarEstadoJuego();
    try {
        const { csv, imagenes } = await QPlayMedia.leerArchivo(file);
        await procesarYEmpezar(csv, imagenes);
    } catch (error) {
        console.error('Error al abrir el cuestionario:', error);
        mostrarEstadoCarga('');
        alert(t('error_zip_format'));
    }
});

if(listaJugadoresEl) listaJugadoresEl.addEventListener('click', e => {
    const boton = e.target.closest('.eliminar-jugador-btn');
    if (boton) {
        const peerId = boton.dataset.peerId;
        const nombre = conexiones[peerId];
        if (nombre && jugadores[nombre] && jugadores[nombre].conn) {
            jugadores[nombre].conn.send({
                tipo: 'expulsado'
            });
            setTimeout(() => jugadores[nombre].conn.close(), 100);
        }
        delete jugadores[nombre];
        delete conexiones[peerId];
        actualizarListaJugadores();
        guardarEstadoJuego();
    }
});

if(opcionPuntuacionesIntermediasEl) {
    opcionPuntuacionesIntermediasEl.addEventListener('change', () => {
        if (estadoJuego === 'mostrando_correcta') {
            actualizarBotonPostPregunta();
        }
    });
}

if(añadirJugadorBtn) añadirJugadorBtn.addEventListener('click', mostrarModalAñadirJugador);
if(cerrarModalBtn) cerrarModalBtn.addEventListener('click', cerrarModalAñadirJugador);
if(modalAñadirJugador) modalAñadirJugador.addEventListener('click', (e) => {
    if (e.target.id === 'modal-añadir-jugador') {
        cerrarModalAñadirJugador();
    }
});

if(iniciarJuegoBtn) iniciarJuegoBtn.addEventListener('click', iniciarJuego);
// Si se activa «Enviar pregunta a los móviles» con jugadores ya dentro, se les mandan las imágenes.
if(opcionPreguntasJugadoresEl) opcionPreguntasJugadoresEl.addEventListener('change', () => {
    if (opcionPreguntasJugadoresEl.checked) enviarImagenesATodos();
});
if(siguientePreguntaBtn) siguientePreguntaBtn.addEventListener('click', avanzarPregunta);
if(pausaBtn) pausaBtn.addEventListener('click', gestionarPausa);
if(saltarTiempoBtn) saltarTiempoBtn.addEventListener('click', finalizarRonda);
if(mostrarCorrectaBtn) mostrarCorrectaBtn.addEventListener('click', revelarRespuestaCorrecta);
if(irAPuntuacionesBtn) irAPuntuacionesBtn.addEventListener('click', manejarAccionPostPregunta);

if(reiniciarBtn) reiniciarBtn.addEventListener('click', () => {
    reiniciarJuegoCompleto();
});

if(reiniciarPartidaBtn) reiniciarPartidaBtn.addEventListener('click', () => {
    if (confirm(t('confirm_restart_game'))) {
        reiniciarJuegoCompleto();
    }
});

if(descargarResultadosBtn) descargarResultadosBtn.addEventListener('click', descargarResultados);

if(volumenSlider) {
    volumenSlider.addEventListener('input', (e) => {
        let nuevoVolumen = parseFloat(e.target.value);
        if (isNaN(nuevoVolumen)) {
            nuevoVolumen = 0;
        }
        nuevoVolumen = Math.min(Math.max(nuevoVolumen, 0), 1);

        if (!audioContext) {
            inicializarAudio();
        }

        if (audioElement) {
            audioElement.volume = nuevoVolumen;
            audioElement.muted = nuevoVolumen === 0;
            if (nuevoVolumen > 0) {
                ultimoVolumenActivo = nuevoVolumen;
            }
        }

        volumenSlider.value = nuevoVolumen;

        localStorage.setItem(VOLUME_STORAGE_KEY, nuevoVolumen);
        localStorage.setItem(MUTE_STORAGE_KEY, (audioElement && audioElement.muted) ? 'true' : 'false');
        actualizarIconoVolumen();
    });
}

if (toggleVolumenBtn) {
    toggleVolumenBtn.addEventListener('click', () => {
        if (!audioContext) {
            inicializarAudio();
        }

        if (!audioElement) return;

        const silenciado = audioElement.muted || audioElement.volume === 0;

        if (silenciado) {
            const volumenRestaurado = Math.min(Math.max(ultimoVolumenActivo > 0 ? ultimoVolumenActivo : 0.4, 0), 1);
            audioElement.muted = false;
            audioElement.volume = volumenRestaurado;
            if (volumenSlider) {
                volumenSlider.value = volumenRestaurado;
            }
            localStorage.setItem(VOLUME_STORAGE_KEY, volumenRestaurado);
            localStorage.setItem(MUTE_STORAGE_KEY, 'false');
        } else {
            if (audioElement.volume > 0) {
                ultimoVolumenActivo = audioElement.volume;
            }
            audioElement.muted = true;
            localStorage.setItem(MUTE_STORAGE_KEY, 'true');
        }

        actualizarIconoVolumen();
    });
}

window.addEventListener('beforeunload', guardarEstadoJuego);

async function reanudarPartida() {
    console.log("Restaurando partida...");
    inicializarAudio();
    // Las imágenes del cuestionario se guardaron en el navegador al cargarlo.
    if (cuestionario.some(p => QPlayMedia.clasificarImagen(p.imagen_url).tipo === 'paquete')) {
        try {
            await prepararImagenesPartida(await QPlayMedia.leerImagenesPartida());
        } catch (error) {
            console.warn('No se han podido recuperar las imágenes de la partida:', error);
        }
    }
    inicializarPeer(gameId);
    if (estadoJuego === 'lobby') {
        mostrarPantalla('pantalla-lobby');
        actualizarListaJugadores();
    } else if (estadoJuego === 'jugando' || estadoJuego === 'mostrando_correcta') {
        mostrarPregunta();
        actualizarEstadoJugadoresDisplay();
    } else if (estadoJuego === 'leaderboard') {
        mostrarLeaderboard();
    }
}
if (cargarEstadoJuego()) {
    reanudarPartida();
} else {
    mostrarPantalla('pantalla-carga');
}
