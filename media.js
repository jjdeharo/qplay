// SPDX-License-Identifier: AGPL-3.0-or-later
// QPlay · imágenes de los cuestionarios (ADR 2).
// Paquete zip (cuestionario.csv + imagenes/), reducción de las imágenes,
// búsqueda en Wikimedia Commons y almacén del navegador del presentador.
// El zip y la búsqueda en Commons vienen de Cronografía (mismo autor, misma
// licencia): app/zip.js, app/imagenes.js y app/commons.js de
// https://github.com/cronografia/cronografia.github.io (30-11-2026).
(function () {
    'use strict';

    // ---------------------------------------------------------------- zip
    const UTF8_NAME_FLAG = 0x0800;
    const CRC_TABLE = (() => {
        const table = new Uint32Array(256);
        for (let i = 0; i < 256; i += 1) {
            let c = i;
            for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            table[i] = c >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
        return (crc ^ 0xffffffff) >>> 0;
    }

    function aBytes(contenido) {
        if (contenido instanceof Uint8Array) return contenido;
        if (contenido instanceof ArrayBuffer) return new Uint8Array(contenido);
        return new TextEncoder().encode(String(contenido ?? ''));
    }

    async function deflateRaw(bytes) {
        if (typeof CompressionStream !== 'function' || bytes.length === 0) return null;
        try {
            const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
            const comprimido = new Uint8Array(await new Response(stream).arrayBuffer());
            return comprimido.length < bytes.length ? comprimido : null;
        } catch (error) {
            return null;
        }
    }

    async function inflateRaw(bytes) {
        if (typeof DecompressionStream !== 'function') throw new Error('decompression_unsupported');
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    /* «archivos»: Map de ruta → bytes o texto. Devuelve el zip como Uint8Array. */
    async function crearZip(archivos) {
        const encoder = new TextEncoder();
        const locales = [];
        const centrales = [];
        let offset = 0;
        for (const [nombre, contenido] of archivos.entries()) {
            const nombreBytes = encoder.encode(nombre);
            const datos = aBytes(contenido);
            const crc = crc32(datos);
            // Las imágenes ya van comprimidas: solo se intenta con el texto.
            const comprimido = /\.(csv|txt|json)$/i.test(nombre) ? await deflateRaw(datos) : null;
            const carga = comprimido || datos;
            const metodo = comprimido ? 8 : 0;

            const local = new Uint8Array(30 + nombreBytes.length + carga.length);
            const lv = new DataView(local.buffer);
            lv.setUint32(0, 0x04034b50, true);
            lv.setUint16(4, 20, true);
            lv.setUint16(6, UTF8_NAME_FLAG, true);
            lv.setUint16(8, metodo, true);
            lv.setUint32(14, crc, true);
            lv.setUint32(18, carga.length, true);
            lv.setUint32(22, datos.length, true);
            lv.setUint16(26, nombreBytes.length, true);
            local.set(nombreBytes, 30);
            local.set(carga, 30 + nombreBytes.length);
            locales.push(local);

            const central = new Uint8Array(46 + nombreBytes.length);
            const cv = new DataView(central.buffer);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(6, 20, true);
            cv.setUint16(8, UTF8_NAME_FLAG, true);
            cv.setUint16(10, metodo, true);
            cv.setUint32(16, crc, true);
            cv.setUint32(20, carga.length, true);
            cv.setUint32(24, datos.length, true);
            cv.setUint16(28, nombreBytes.length, true);
            cv.setUint32(42, offset, true);
            central.set(nombreBytes, 46);
            centrales.push(central);
            offset += local.length;
        }
        const tamCentral = centrales.reduce((s, e) => s + e.length, 0);
        const fin = new Uint8Array(22);
        const fv = new DataView(fin.buffer);
        fv.setUint32(0, 0x06054b50, true);
        fv.setUint16(8, centrales.length, true);
        fv.setUint16(10, centrales.length, true);
        fv.setUint32(12, tamCentral, true);
        fv.setUint32(16, offset, true);
        const salida = new Uint8Array(offset + tamCentral + fin.length);
        let cursor = 0;
        for (const parte of [...locales, ...centrales, fin]) {
            salida.set(parte, cursor);
            cursor += parte.length;
        }
        return salida;
    }

    /* Devuelve un Map de ruta → bytes. Las carpetas y lo que no se sabe leer se saltan. */
    async function leerZip(entrada) {
        const bytes = entrada instanceof Uint8Array ? entrada : new Uint8Array(entrada);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let fin = -1;
        for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 22 - 0xffff); i -= 1) {
            if (view.getUint32(i, true) === 0x06054b50) { fin = i; break; }
        }
        if (fin === -1) throw new Error('not_a_zip');
        const total = view.getUint16(fin + 10, true);
        let offset = view.getUint32(fin + 16, true);
        const decoder = new TextDecoder();
        const entradas = new Map();
        for (let i = 0; i < total; i += 1) {
            if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== 0x02014b50) break;
            const metodo = view.getUint16(offset + 10, true);
            const tamComprimido = view.getUint32(offset + 20, true);
            const largoNombre = view.getUint16(offset + 28, true);
            const largoExtra = view.getUint16(offset + 30, true);
            const largoComentario = view.getUint16(offset + 32, true);
            const offsetLocal = view.getUint32(offset + 42, true);
            const nombre = decoder.decode(bytes.subarray(offset + 46, offset + 46 + largoNombre));
            offset += 46 + largoNombre + largoExtra + largoComentario;
            if (nombre.endsWith('/') || tamComprimido === 0) continue;
            const inicio = offsetLocal + 30 + view.getUint16(offsetLocal + 26, true) + view.getUint16(offsetLocal + 28, true);
            const crudo = bytes.subarray(inicio, inicio + tamComprimido);
            try {
                if (metodo === 0) entradas.set(nombre, new Uint8Array(crudo));
                else if (metodo === 8) entradas.set(nombre, await inflateRaw(crudo));
            } catch (error) {
                console.warn(`No se pudo leer ${nombre} del paquete:`, error);
            }
        }
        return entradas;
    }

    const TIPOS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif' };
    const tipoPorRuta = (ruta) => TIPOS[String(ruta).split('.').pop().toLowerCase()] || 'application/octet-stream';

    // ---------------------------------------------------------- imágenes
    /*
     * Reduce una imagen (Blob o File) a «lado» píxeles como mucho, en WebP
     * (o JPEG si el navegador no sabe hacer WebP). Devuelve { blob, ancho, alto, extension }.
     */
    async function reducirImagen(archivo, lado = 1600, calidad = 0.82) {
        const mapa = await createImageBitmap(archivo);
        const escala = Math.min(1, lado / Math.max(mapa.width, mapa.height));
        const ancho = Math.max(1, Math.round(mapa.width * escala));
        const alto = Math.max(1, Math.round(mapa.height * escala));
        const lienzo = document.createElement('canvas');
        lienzo.width = ancho;
        lienzo.height = alto;
        const ctx = lienzo.getContext('2d');
        ctx.fillStyle = '#ffffff'; // las transparencias, sobre blanco (JPEG no las admite)
        ctx.fillRect(0, 0, ancho, alto);
        ctx.drawImage(mapa, 0, 0, ancho, alto);
        if (mapa.close) mapa.close();
        let blob = await new Promise((r) => lienzo.toBlob(r, 'image/webp', calidad));
        let extension = 'webp';
        if (!blob || blob.type !== 'image/webp') {
            blob = await new Promise((r) => lienzo.toBlob(r, 'image/jpeg', calidad));
            extension = 'jpg';
        }
        // Si el original ya pesaba menos y no hacía falta reducirlo, se queda el original.
        if (escala === 1 && archivo.size < blob.size && /^image\/(jpeg|webp|png)$/.test(archivo.type)) {
            return { blob: archivo, ancho, alto, extension: archivo.type.split('/')[1].replace('jpeg', 'jpg') };
        }
        return { blob, ancho, alto, extension };
    }

    function tamanoLegible(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
        return (bytes / 1024 / 1024).toLocaleString(document.documentElement.lang || 'es', { maximumFractionDigits: 1 }) + ' MB';
    }

    function nuevaRuta(extension) {
        return `imagenes/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.${extension}`;
    }

    /*
     * Qué hay en la columna «URL Imagen»:
     *   vacía · «imagenes/…» (va en el paquete) · una dirección (http…, data:)
     *   · cualquier otro texto: lo que hay que buscar en Wikimedia Commons
     *     (lo escribe la IA; admite delante «buscar:», «search:»…).
     */
    function clasificarImagen(valor) {
        const v = String(valor || '').trim();
        if (!v) return { tipo: 'vacia' };
        if (/^imagenes\//i.test(v)) return { tipo: 'paquete', ruta: v };
        if (/^(https?:)?\/\//i.test(v) || /^data:/i.test(v)) return { tipo: 'url', url: v };
        return { tipo: 'busqueda', termino: v.replace(/^(buscar|búsqueda|search|cerca|cercar|bilatu|commons|wikimedia)\s*:\s*/i, '').trim() };
    }

    // ------------------------------------------------- Wikimedia Commons
    // Lo pide el navegador de quien edita o presenta, y solo se manda el término
    // de búsqueda. La API responde con CORS a origin=* y sin clave.
    const API_COMMONS = 'https://commons.wikimedia.org/w/api.php';
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));

    async function apiCommons(parametros, intentos = 4) {
        const url = API_COMMONS + '?' + new URLSearchParams(Object.assign({ format: 'json', formatversion: '2', origin: '*' }, parametros));
        for (let i = 0; i < intentos; i++) {
            const r = await fetch(url);
            if (r.status === 429 || r.status >= 500) { await espera(1500 * (i + 1)); continue; }
            if (!r.ok) throw new Error('Wikimedia Commons: ' + r.status);
            return r.json();
        }
        throw new Error('Wikimedia Commons no responde');
    }

    function limpiarHtml(h) {
        const d = document.createElement('div');
        d.innerHTML = String(h || '');
        return d.textContent.replace(/\s+/g, ' ').trim();
    }

    /* Solo licencias que permiten reutilizar: dominio público, CC0, CC BY y CC BY-SA. */
    function licenciaLibre(l) {
        if (!l) return false;
        if (/\bNC\b|\bND\b|fair use|non-free/i.test(l)) return false;
        return /public domain|dominio p|^PD|CC0|CC BY|CC-BY|Attribution|GFDL|no restrictions/i.test(l);
    }

    const VACIAS = new Set(('de la el los las del y e en a al con por para un una unos unas su sus se que o ' +
        'the of and in on a an to for with by from at its el les els i amb per dels o da do das dos na no').split(' '));

    async function buscarUnaVez(termino, cuantas) {
        const t = String(termino || '').trim();
        if (!t) return [];
        const exacto = /\.(jpe?g|png|webp|gif|tiff?)$/i.test(t);
        const parametros = exacto
            ? { action: 'query', titles: 'File:' + t.replace(/^(file|archivo):/i, ''), prop: 'imageinfo' }
            : { action: 'query', generator: 'search', gsrsearch: 'filetype:bitmap ' + t, gsrnamespace: '6', gsrlimit: String(cuantas + 4), prop: 'imageinfo' };
        // Wikimedia solo sirve miniaturas en anchos estándar (250, 330, 500, 960, 1280…).
        Object.assign(parametros, { iiprop: 'url|extmetadata|size|mime', iiurlwidth: '1280' });
        const datos = await apiCommons(parametros);
        const paginas = ((datos.query && datos.query.pages) || []).filter((p) => p.imageinfo);
        paginas.sort((a, b) => (a.index || 0) - (b.index || 0));
        const resultado = [];
        for (const p of paginas) {
            const ii = p.imageinfo[0];
            const m = ii.extmetadata || {};
            const licencia = limpiarHtml((m.LicenseShortName || {}).value);
            if (!licenciaLibre(licencia) || !/^image\/(jpeg|png|webp|gif|tiff)/.test(ii.mime || '')) continue;
            let autor = limpiarHtml((m.Artist || {}).value) || limpiarHtml((m.Credit || {}).value);
            if (/^unknown author/i.test(autor)) autor = '';
            resultado.push({
                titulo: p.title.replace(/^File:/, ''),
                miniatura: (ii.thumburl || ii.url).replace(/\/\d+px-/, '/330px-'),
                imagen: ii.thumburl || ii.url,
                pagina: ii.descriptionurl,
                autor: autor.slice(0, 140),
                licencia: /public domain|dominio p|^PD/i.test(licencia) ? 'Public domain' : licencia
            });
            if (resultado.length >= cuantas) break;
        }
        return resultado;
    }

    /* Hasta «cuantas» imágenes libres: { titulo, miniatura, imagen, pagina, autor, licencia }. */
    async function buscarImagenes(termino, cuantas = 9) {
        const encontradas = await buscarUnaVez(termino, cuantas);
        if (encontradas.length) return encontradas;
        // Sin resultados: otra vez solo con las palabras con contenido (como mucho, cuatro).
        const palabras = String(termino || '').split(/[\s,.;:«»"()]+/).filter((w) => w && !VACIAS.has(w.toLowerCase()));
        if (palabras.length < 2 || palabras.join(' ') === String(termino).trim()) return encontradas;
        return buscarUnaVez(palabras.slice(0, 4).join(' '), cuantas);
    }

    /*
     * Al elegir sola, la aplicación se salta las imágenes rotuladas en otro idioma:
     * en Commons llevan el código al final del nombre («… diagram bg.jpg», «…-de.png»).
     * Se prefiere una sin código, en el idioma de la página o en inglés.
     */
    const IDIOMAS = new Set(('af ar az be bg bn bs ca cs cy da de el en eo es et eu fa fi fr ga gl he hi hr hu hy id is it ' +
        'ja ka kk ko ku la lt lv mk ml mn ms mt nl nn no oc pl pt ro ru sk sl sq sr sv sw ta te th tr uk ur uz vi zh').split(' '));
    function idiomaDelNombre(titulo) {
        const m = String(titulo).match(/[\s_\-(]([a-z]{2})\)?\.[a-z0-9]+$/i);
        return m && IDIOMAS.has(m[1].toLowerCase()) ? m[1].toLowerCase() : '';
    }
    function elegirImagen(resultados) {
        const propios = new Set(['', 'en', String(document.documentElement.lang || 'es').slice(0, 2).toLowerCase()]);
        return resultados.find((r) => propios.has(idiomaDelNombre(r.titulo))) || resultados[0] || null;
    }

    async function descargar(direccion) {
        for (let i = 0; i < 4; i++) {
            const r = await fetch(direccion);
            if (r.status === 429 || r.status >= 500) { await espera(1500 * (i + 1)); continue; }
            if (!r.ok) throw new Error('No se ha podido descargar la imagen (' + r.status + ')');
            return r.blob();
        }
        throw new Error('Wikimedia Commons no responde');
    }

    /* «Autor · Licencia · página»: lo que va en la columna «Créditos imagen». */
    function creditosDe(resultado) {
        return [resultado.autor, resultado.licencia, resultado.pagina].filter(Boolean).join(' · ');
    }

    /* Descarga y reduce la imagen elegida. Devuelve { ruta, blob, creditos }. */
    async function traerDeCommons(resultado) {
        const original = await descargar(resultado.imagen);
        const reducida = await reducirImagen(original);
        return { ruta: nuevaRuta(reducida.extension), blob: reducida.blob, creditos: creditosDe(resultado) };
    }

    /*
     * Cambia las búsquedas pendientes de «preguntas» (objetos con imagen_url y
     * creditos) por imágenes de Commons, que se añaden a «imagenes» (Map ruta → Blob).
     * alProgresar(hechas, total). Para detenerlo, detener() devuelve true.
     * Devuelve { total, encontradas, fallidas }.
     */
    async function resolverBusquedas(preguntas, imagenes, { alProgresar, detener } = {}) {
        const pendientes = preguntas.filter((p) => clasificarImagen(p.imagen_url).tipo === 'busqueda');
        let encontradas = 0;
        let fallidas = 0;
        for (let i = 0; i < pendientes.length; i++) {
            if (detener && detener()) break;
            if (alProgresar) alProgresar(i, pendientes.length);
            const p = pendientes[i];
            try {
                const elegida = elegirImagen(await buscarImagenes(clasificarImagen(p.imagen_url).termino, 6));
                if (!elegida) { fallidas++; continue; }
                const traida = await traerDeCommons(elegida);
                imagenes.set(traida.ruta, traida.blob);
                p.imagen_url = traida.ruta;
                p.creditos = traida.creditos;
                encontradas++;
            } catch (error) {
                console.warn('Wikimedia Commons:', error);
                fallidas++;
            }
            await espera(250); // Wikimedia responde 429 ante muchas peticiones seguidas
        }
        if (alProgresar) alProgresar(pendientes.length, pendientes.length);
        return { total: pendientes.length, encontradas, fallidas };
    }

    // ------------------------------------------ imágenes puestas como dirección
    const esVideo = (url) => /\.(mp4|webm|ogg|mov)(\?|$)/i.test(url) || /(^|\.)(youtube\.com|youtu\.be|vimeo\.com)\//i.test(url.replace(/^https?:\/\//, ''));

    /*
     * Descarga una imagen dada por su dirección, si su web deja leerla desde
     * otra (CORS). Devuelve el Blob o null. No espera más de «ms».
     */
    async function leerImagenDeDireccion(url, ms = 8000) {
        if (esVideo(url)) return null;
        const control = new AbortController();
        const reloj = setTimeout(() => control.abort(), ms);
        try {
            const r = await fetch(url, { mode: 'cors', signal: control.signal });
            if (!r.ok || !/^image\//i.test(r.headers.get('content-type') || '')) return null;
            return await r.blob();
        } catch (error) {
            return null; // la web no lo permite, o no responde
        } finally {
            clearTimeout(reloj);
        }
    }

    /* ¿Se puede copiar esta imagen al cuestionario para mandarla a los móviles? */
    async function sePuedeCopiar(url) {
        return !!(await leerImagenDeDireccion(url));
    }

    /*
     * Copia al paquete las imágenes de «preguntas» que son una dirección, si su
     * web lo permite: así llegan a los móviles por la conexión directa. Las que
     * no se pueden copiar (y los vídeos) se quedan como estaban.
     */
    async function copiarImagenesDeDireccion(preguntas, imagenes, { alProgresar } = {}) {
        const conDireccion = preguntas.filter((p) => clasificarImagen(p.imagen_url).tipo === 'url' && !esVideo(p.imagen_url.trim()));
        const copiadas = new Map(); // la misma dirección en varias preguntas se descarga una vez
        let hechas = 0;
        await Promise.all(conDireccion.map(async (p) => {
            const url = p.imagen_url.trim();
            if (!copiadas.has(url)) {
                copiadas.set(url, (async () => {
                    const blob = await leerImagenDeDireccion(url);
                    if (!blob) return null;
                    try {
                        const reducida = await reducirImagen(blob);
                        const ruta = nuevaRuta(reducida.extension);
                        imagenes.set(ruta, reducida.blob);
                        return ruta;
                    } catch (error) {
                        return null;
                    }
                })());
            }
            const ruta = await copiadas.get(url);
            if (ruta) p.imagen_url = ruta;
            hechas++;
            if (alProgresar) alProgresar(hechas, conDireccion.length);
        }));
        return { total: conDireccion.length, copiadas: conDireccion.filter((p) => clasificarImagen(p.imagen_url).tipo === 'paquete').length };
    }

    // ----------------------------------------------- archivos y paquete
    /*
     * Abre un .csv o un .zip de QPlay. Devuelve { csv, imagenes: Map ruta → Blob }.
     * El zip puede traer todo dentro de una carpeta.
     */
    async function leerArchivo(archivo) {
        const cabecera = new Uint8Array(await archivo.slice(0, 4).arrayBuffer());
        const esZip = cabecera[0] === 0x50 && cabecera[1] === 0x4b;
        if (!esZip) return { csv: await archivo.text(), imagenes: new Map() };
        const entradas = await leerZip(await archivo.arrayBuffer());
        const csvs = [...entradas.keys()].filter((r) => /\.csv$/i.test(r) && !/(^|\/)__MACOSX\//.test(r));
        if (!csvs.length) throw new Error('no_csv_in_zip');
        csvs.sort((a, b) => a.split('/').length - b.split('/').length);
        const rutaCsv = csvs[0];
        const base = rutaCsv.includes('/') ? rutaCsv.slice(0, rutaCsv.lastIndexOf('/') + 1) : '';
        const csv = new TextDecoder().decode(entradas.get(rutaCsv)).replace(/^﻿/, '');
        const imagenes = new Map();
        for (const [ruta, bytes] of entradas) {
            if (!ruta.startsWith(base)) continue;
            const relativa = ruta.slice(base.length);
            if (/^imagenes\//i.test(relativa)) imagenes.set(relativa, new Blob([bytes], { type: tipoPorRuta(relativa) }));
        }
        return { csv, imagenes };
    }

    /* El paquete: cuestionario.csv y la carpeta imagenes/. Devuelve un Blob zip. */
    async function crearPaquete(csv, imagenes) {
        const archivos = new Map([['cuestionario.csv', '﻿' + csv]]);
        for (const [ruta, blob] of imagenes) archivos.set(ruta, new Uint8Array(await blob.arrayBuffer()));
        return new Blob([await crearZip(archivos)], { type: 'application/zip' });
    }

    function descargarArchivo(blob, nombre) {
        const enlace = document.createElement('a');
        enlace.href = URL.createObjectURL(blob);
        enlace.download = nombre;
        document.body.appendChild(enlace);
        enlace.click();
        enlace.remove();
        setTimeout(() => URL.revokeObjectURL(enlace.href), 10000);
    }

    // ------------------------------------- almacén del navegador (IndexedDB)
    // Las imágenes de la partida en curso, para reanudarla tras recargar. Se
    // guardan como ArrayBuffer con su tipo: Safari en ventana privada no admite
    // Blob en IndexedDB (comprobado en Cronografía, ADR 9).
    let conexion = null;
    function abrirAlmacen() {
        if (conexion) return conexion;
        conexion = new Promise((resolver, rechazar) => {
            const peticion = indexedDB.open('qplay', 1);
            peticion.onupgradeneeded = () => {
                const db = peticion.result;
                if (!db.objectStoreNames.contains('imagenes')) db.createObjectStore('imagenes', { keyPath: 'ruta' });
            };
            peticion.onsuccess = () => resolver(peticion.result);
            peticion.onerror = () => rechazar(peticion.error || new Error('IndexedDB'));
        });
        return conexion;
    }

    async function guardarImagenesPartida(imagenes) {
        const registros = [];
        for (const [ruta, blob] of imagenes) registros.push({ ruta, tipo: blob.type, datos: await blob.arrayBuffer() });
        const db = await abrirAlmacen();
        await new Promise((resolver, rechazar) => {
            const tx = db.transaction('imagenes', 'readwrite');
            const almacen = tx.objectStore('imagenes');
            almacen.clear();
            registros.forEach((r) => almacen.put(r));
            tx.oncomplete = resolver;
            tx.onerror = () => rechazar(tx.error);
            tx.onabort = () => rechazar(tx.error);
        });
    }

    async function leerImagenesPartida() {
        const db = await abrirAlmacen();
        const registros = await new Promise((resolver, rechazar) => {
            const peticion = db.transaction('imagenes', 'readonly').objectStore('imagenes').getAll();
            peticion.onsuccess = () => resolver(peticion.result || []);
            peticion.onerror = () => rechazar(peticion.error);
        });
        return new Map(registros.map((r) => [r.ruta, new Blob([r.datos], { type: r.tipo })]));
    }

    window.QPlayMedia = {
        reducirImagen,
        tamanoLegible,
        nuevaRuta,
        clasificarImagen,
        buscarImagenes,
        elegirImagen,
        traerDeCommons,
        resolverBusquedas,
        esVideo,
        sePuedeCopiar,
        copiarImagenesDeDireccion,
        leerArchivo,
        crearPaquete,
        descargarArchivo,
        guardarImagenesPartida,
        leerImagenesPartida
    };
})();
