// cambiosSospechosos.js
// Vista "Solo sospechosos" del Historial de Cambios: todos los cambios sospechosos
// de la escuela, filtrables por carrera, coordinador y materia.
//
// Lecturas: la primera vez recorre todo registroCambios y guarda los sospechosos en
// cambiosSospechosos/parte_N (+ doc 'control'). Después solo lee los registros nuevos.
// NO guardar esto en config/: esa colección es de lectura pública.
// cambiosSospechosos no tiene regla propia → solo superadmin. Borrarla es seguro (se rehace).

const SOSP_VERSION   = 1;     // subir si cambia lo que se guarda → se rehace todo
const SOSP_POR_PARTE = 400;   // registros por documento (límite de Firestore: 1 MB)
const SOSP_PAGINA    = 1000;  // registros leídos por consulta
const SOSP_FILAS     = 200;   // filas visibles en la tabla
const SOSP_MESES_LIMPIEZA = 6; // cada cuántos meses toca limpiar (y cuántos se conservan)

const SOSP_MOTIVOS = {
  parcial:  'Parcial subió',
  falta:    'Falta bajó',
  aprobado: 'Pasó a aprobado'
};

const SOSP_ORIGENES = {
  boleta:  'Solo Boleta Global',
  captura: 'Sin Boleta Global'
};

// Cuentas que hacen cambios por petición de directivos: no cuentan como sospechosas.
// Va por UID (no por nombre). Sus cambios se siguen guardando, y la pantalla y el PDF
// dicen cuántos se dejaron fuera.
const SOSP_AUTORIZADOS = {
  'NWrh5xzGp0PYzk9dn8qgl7V1aEs1': 'Mateo',
  'IO7EjJAauPhdOrqwUNvsYxaUQxw1': 'Mateo' // cuenta anterior (hasta mayo 2026)
};

let _sospItems    = null;   // registros compactos, del más viejo al más nuevo
let _sospControl  = null;   // { version, ultimaFecha, total }
let _sospCarreras = null;   // carreraId → { nombre, tieneExamenFinal }
let _sospCargando = false;
const _sospSinFiltros = () => ({ carrera: null, operador: null, materia: null, motivo: null, origen: null });
let _sospFiltros  = _sospSinFiltros();
let _sospLimite   = SOSP_FILAS;
let _sospLimpieza = null;   // { toca, texto } según la última limpieza
let _sospArchivo  = null;   // { titulo, items } cuando se ve una limpieza de la bitácora

// ─── Abrir ───────────────────────────────────────────────────────────────────

async function mostrarSospechosos() {
  _histVista = 'sospechosos';
  _sospArchivo = null;
  _uiEstadoSospechosos();
  _sospFiltros = _sospSinFiltros();
  _sospLimite  = SOSP_FILAS;
  document.getElementById('histTabla').innerHTML = '';
  _sospMensaje('Buscando cambios nuevos...');

  if (_sospCargando) return; // la carga en curso pinta al terminar
  _sospCargando = true;
  let aviso = '';

  try {
    if (!_sospCarreras) await _sospCargarCarreras();
    if (!_sospItems || !_sospControl) await _sospCargarGuardados();

    if (!_sospControl && !confirm(
      'Es la primera vez: se leerán todos los cambios registrados para encontrar los sospechosos.\n' +
      'Después solo se leerán los nuevos.\n\n¿Continuar?')) {
      _sospItems = null;
      if (_histVista === 'sospechosos') volverALista();
      return;
    }

    aviso = await _sospLeerNuevos();
    await _sospRevisarLimpieza();
    if (_histVista === 'sospechosos') renderSospechosos(aviso);
  } catch (e) {
    console.error('Error al cargar sospechosos:', e);
    _sospItems = null;
    _sospControl = null;
    _sospMensaje('Error al cargar: ' + _sospEsc(e.message), '#d32f2f');
  } finally {
    _sospCargando = false;
  }
}

function _sospMensaje(html, color) {
  if (_histVista !== 'sospechosos') return;
  document.getElementById('histStats').innerHTML =
    `<div style="text-align:center;padding:30px;color:${color || '#999'};">${html}</div>`;
}

// ─── Datos ───────────────────────────────────────────────────────────────────

async function _sospCargarCarreras() {
  const snap = await db.collection('carreras').get();
  const mapa = {};
  snap.forEach(doc => {
    const c = doc.data();
    mapa[doc.id] = { nombre: c.nombre || doc.id, tieneExamenFinal: c.tieneExamenFinal === true };
  });
  _sospCarreras = mapa;
}

async function _sospCargarGuardados() {
  const snap = await db.collection('cambiosSospechosos').get();
  const partes = {};
  let control = null;
  snap.forEach(doc => {
    if (doc.id === 'control') control = doc.data();
    else partes[doc.id] = doc.data().datos;
  });

  if (!control || control.version !== SOSP_VERSION) {
    _sospControl = null;
    _sospItems = [];
    return;
  }

  const items = [];
  const nPartes = Math.ceil(control.total / SOSP_POR_PARTE);
  for (let n = 0; n < nPartes; n++) {
    // Si falta una parte, se rehace todo
    if (!partes['parte_' + n]) { _sospControl = null; _sospItems = []; return; }
    items.push(...JSON.parse(partes['parte_' + n]));
  }
  // Si un guardado anterior quedó a medias, lo que sobra se vuelve a leer
  _sospItems = items.slice(0, control.total);
  _sospControl = control;
}

// Lee los registros posteriores a la última fecha revisada y guarda los sospechosos.
// Devuelve un aviso si no se pudo guardar (los datos en pantalla sí están completos).
async function _sospLeerNuevos() {
  const nuevos = [];
  let revisados = 0;
  let ultimoDoc = null;

  while (true) {
    let q = db.collection('registroCambios').orderBy('fechaCambio');
    if (ultimoDoc) q = q.startAfter(ultimoDoc);
    else if (_sospControl && _sospControl.ultimaFecha) q = q.startAfter(_sospControl.ultimaFecha);

    const snap = await q.limit(SOSP_PAGINA).get();
    snap.forEach(doc => {
      const d = doc.data();
      if (_esSospechoso(d.antes, d.despues)) nuevos.push(_sospCompactar(doc.id, d));
    });
    revisados += snap.size;
    if (snap.size > 0) ultimoDoc = snap.docs[snap.size - 1];
    if (snap.size < SOSP_PAGINA) break;
    _sospMensaje(`Revisando registros... ${revisados}`);
  }

  if (!ultimoDoc && _sospControl) return '';

  const primeraParte = Math.floor(_sospItems.length / SOSP_POR_PARTE);
  _sospItems = _sospItems.concat(nuevos);
  _sospControl = {
    version: SOSP_VERSION,
    ultimaFecha: ultimoDoc ? ultimoDoc.data().fechaCambio : null,
    total: _sospItems.length
  };

  try {
    const col = db.collection('cambiosSospechosos');
    if (nuevos.length > 0) {
      for (let n = primeraParte; n * SOSP_POR_PARTE < _sospItems.length; n++) {
        const parte = _sospItems.slice(n * SOSP_POR_PARTE, (n + 1) * SOSP_POR_PARTE);
        await col.doc('parte_' + n).set({ datos: JSON.stringify(parte) });
      }
    }
    // El control va al final: si algo falla antes, la próxima vez se repite sin duplicar
    await col.doc('control').set(_sospControl);
    return '';
  } catch (e) {
    console.error('No se pudo guardar cambiosSospechosos:', e);
    // Descartar lo guardado en memoria para releer del servidor la próxima vez
    _sospControl = null;
    return 'No se pudo guardar el avance (' + e.message + '). La próxima vez se volverán a leer los registros.';
  }
}

function _sospCompactar(id, d) {
  return {
    id,
    fecha: d.fechaCambio && d.fechaCambio.toMillis ? d.fechaCambio.toMillis() : 0,
    alumnoId: d.alumnoId || null,   alumno: d.alumnoNombre || null,
    materiaId: d.materiaId || null, materia: d.materiaNombre || null,
    carrera: d.carreraId || null,
    periodo: d.periodo || null,
    uid: d.cambiadoPor || null,     operador: d.cambiadoPorNombre || null,
    rol: d.cambiadoPorRol || null,
    antes: d.antes, despues: d.despues
  };
}

// ─── Análisis ────────────────────────────────────────────────────────────────

// Por qué es sospechoso. El cruce de 7.5 solo cuenta en carreras con examen final.
function _sospMotivos(it, tieneExamenFinal) {
  if (!_cambioReal(it.antes, it.despues)) return [];
  const a = it.antes || {}, d = it.despues || {};
  const num = v => typeof v === 'number';
  const motivos = [];

  const pa = a.parciales || {}, pd = d.parciales || {};
  if (['parcial1', 'parcial2', 'parcial3'].some(k => num(pa[k]) && num(pd[k]) && pd[k] > pa[k])) {
    motivos.push('parcial');
  }
  const fa = a.faltas || {}, fd = d.faltas || {};
  if (['falta1', 'falta2', 'falta3'].some(k => num(fa[k]) && num(fd[k]) && fd[k] < fa[k])) {
    motivos.push('falta');
  }
  if (num(a.promedio) && num(d.promedio)) {
    const cruza = u => a.promedio < u && d.promedio >= u;
    if (cruza(6) || (tieneExamenFinal && cruza(7.5))) motivos.push('aprobado');
  }
  return motivos;
}

// Completa nombres/carrera que Boleta Global pudo guardar vacíos o como ID,
// usando otros registros del mismo alumno o materia.
// Con soloAutorizados devuelve, en cambio, los que se dejaron fuera por SOSP_AUTORIZADOS.
function _sospPreparar(items, carreras, soloAutorizados = false) {
  const alumnos = {}, materias = {}, carreraDeMat = {}, operadores = {};
  items.forEach(it => {
    if (it.alumno && it.alumno !== it.alumnoId) alumnos[it.alumnoId] = it.alumno;
    if (it.materia && it.materia !== it.materiaId) materias[it.materiaId] = it.materia;
    if (it.carrera) carreraDeMat[it.materiaId] = it.carrera;
    if (it.operador) operadores[it.uid] = it.operador;
  });
  return items.map(it => {
    const carrera = it.carrera || carreraDeMat[it.materiaId] || 'Sin carrera';
    const info = carreras[carrera];
    return {
      ...it,
      carrera,
      carreraNombre:  info ? info.nombre : carrera,
      alumnoNombre:   alumnos[it.alumnoId] || it.alumno || '—',
      materiaNombre:  materias[it.materiaId] || it.materia || 'Sin materia',
      // "desconocido" = hecho desde historialAlumno.html, página exclusiva de control escolar
      // que no registraba el usuario (corregido el 2026-12-17)
      operadorNombre: it.uid === 'desconocido' ? 'Control Escolar (sin nombre)' : (operadores[it.uid] || 'Desconocido'),
      claveMateria:   it.materiaId || it.materia || 'Sin materia',
      claveOperador:  it.uid || 'Desconocido',
      origen:  _esRegistroCalif(it) ? 'captura' : 'boleta',
      motivos: _sospMotivos(it, !!(info && info.tieneExamenFinal))
    };
  }).filter(it => it.motivos.length > 0 && (it.uid in SOSP_AUTORIZADOS) === soloAutorizados);
}

// Aplica los filtros activos; "excepto" deja fuera uno para poder contar sus opciones
function _sospFiltrar(datos, f, excepto) {
  return datos.filter(it =>
    (excepto === 'carrera'  || !f.carrera  || it.carrera === f.carrera) &&
    (excepto === 'operador' || !f.operador || it.claveOperador === f.operador) &&
    (excepto === 'materia'  || !f.materia  || it.claveMateria === f.materia) &&
    (excepto === 'origen'   || !f.origen   || it.origen === f.origen) &&
    (excepto === 'motivo'   || !f.motivo   || it.motivos.includes(f.motivo)));
}

function _sospContar(datos, clave, etiqueta, detalle) {
  const grupos = {};
  datos.forEach(it => {
    const k = it[clave];
    if (!grupos[k]) grupos[k] = { clave: k, etiqueta: etiqueta(it), detalle: detalle(it), n: 0 };
    grupos[k].n++;
  });
  return Object.values(grupos)
    .sort((a, b) => b.n - a.n || String(a.etiqueta).localeCompare(String(b.etiqueta), 'es'));
}

// ─── Render ──────────────────────────────────────────────────────────────────

function _sospEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function _sospRol(rol) {
  return { sistema: 'Cuenta no registrada', coordinador: 'Coordinador', controlEscolar: 'Ctrl. Escolar', admin: 'Admin',
    coordinadorAcademia: 'Coord. Academia' }[rol] || rol || '';
}

// Tocar una opción filtra; tocarla otra vez quita el filtro
function sospFiltrarPor(el) {
  const campo = el.dataset.campo;
  const valor = decodeURIComponent(el.dataset.valor);
  _sospFiltros[campo] = _sospFiltros[campo] === valor ? null : valor;
  _sospLimite = SOSP_FILAS;
  renderSospechosos();
}

function sospLimpiarFiltros() {
  _sospFiltros = _sospSinFiltros();
  _sospLimite = SOSP_FILAS;
  renderSospechosos();
}

// Texto sobre los cambios autorizados que no se cuentan ('' si no hay)
function _sospNotaAutorizados() {
  const items = (_sospArchivo ? _sospArchivo.items : _sospItems) || [];
  const fuera = _sospPreparar(items, _sospCarreras || {}, true);
  if (fuera.length === 0) return '';
  const nombres = [...new Set(fuera.map(it => SOSP_AUTORIZADOS[it.uid]))].join(', ');
  return `No se incluyen ${fuera.length} cambios de ${nombres}, hechos por petición de directivos.`;
}

function sospVerMas() {
  _sospLimite += SOSP_FILAS;
  renderSospechosos();
}

function _sospTarjeta(titulo, campo, opciones, color) {
  const sel = _sospFiltros[campo];
  return `
    <div style="flex:1 1 260px;min-width:0;border:1px solid #e0e0e0;border-radius:10px;overflow:hidden;">
      <div style="background:${color};color:white;padding:8px 12px;font-size:0.8rem;font-weight:700;">
        ${titulo} <span style="opacity:0.8;font-weight:400;">(${opciones.length})</span>
      </div>
      <div style="max-height:210px;overflow-y:auto;">
        ${opciones.length === 0 ? '<div style="padding:14px;color:#aaa;font-size:0.82rem;">Sin resultados.</div>' : ''}
        ${opciones.map(o => {
          const activo = o.clave === sel;
          return `
          <button type="button" data-campo="${campo}" data-valor="${encodeURIComponent(o.clave)}"
            onclick="sospFiltrarPor(this)" aria-pressed="${activo}"
            style="display:flex;width:100%;justify-content:space-between;align-items:center;gap:8px;
              padding:8px 12px;border:none;border-bottom:1px solid #f0f0f0;cursor:pointer;text-align:left;
              font:inherit;background:${activo ? '#fff3e0' : 'white'};
              box-shadow:${activo ? 'inset 4px 0 0 ' + color : 'none'};">
            <span style="min-width:0;">
              <span style="display:block;color:#333;font-size:0.84rem;font-weight:${activo ? 700 : 500};">${_sospEsc(o.etiqueta)}</span>
              ${o.detalle ? `<span style="display:block;color:#777;font-size:0.72rem;">${_sospEsc(o.detalle)}</span>` : ''}
            </span>
            <span style="background:${color};color:white;padding:2px 9px;border-radius:10px;
              font-weight:700;font-size:0.74rem;flex-shrink:0;">${o.n}</span>
          </button>`;
        }).join('')}
      </div>
    </div>`;
}

function renderSospechosos(aviso) {
  const todos = _sospPreparar((_sospArchivo ? _sospArchivo.items : _sospItems) || [], _sospCarreras || {});
  const f = _sospFiltros;
  const visibles = _sospFiltrar(todos, f).sort((a, b) => b.fecha - a.fecha);

  const carreras = _sospContar(_sospFiltrar(todos, f, 'carrera'), 'carrera',
    it => it.carreraNombre, it => it.carreraNombre !== it.carrera ? it.carrera : '');
  const operadores = _sospContar(_sospFiltrar(todos, f, 'operador'), 'claveOperador',
    it => it.operadorNombre, it => _sospRol(it.rol));
  const materias = _sospContar(_sospFiltrar(todos, f, 'materia'), 'claveMateria',
    it => it.materiaNombre, it => it.carrera);

  const baseOrigen = _sospFiltrar(todos, f, 'origen');
  const baseMotivo = _sospFiltrar(todos, f, 'motivo');
  const hayFiltro = Object.values(f).some(Boolean);

  // Conservar el scroll de las listas al filtrar
  const cont = document.getElementById('histStats');
  const scrolls = [...cont.querySelectorAll('[style*="max-height:210px"]')].map(e => e.scrollTop);

  const btn = (texto, fn) => `<button type="button" onclick="${fn}"
    style="padding:6px 12px;border:1px solid #ccc;border-radius:8px;background:#f5f5f5;color:#444;
      font-size:0.8rem;font-weight:600;cursor:pointer;">${texto}</button>`;

  cont.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
      ${_sospArchivo
        ? `<strong style="color:#555;font-size:0.86rem;">Bitácora: ${_sospEsc(_sospArchivo.titulo)}</strong>
           ${btn('Volver a los actuales', 'mostrarSospechosos()')}`
        : btn('Limpiar antiguos', 'limpiarCambiosAntiguos()')}
      ${btn('Bitácora de limpiezas', 'mostrarBitacoraLimpiezas()')}
      ${visibles.length ? btn(`Descargar PDF (${visibles.length})`, 'descargarSospechososPDF()') : ''}
    </div>
    ${_sospLimpieza && !_sospArchivo ? (_sospLimpieza.toca
      ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
            background:#fff3e0;border:1px solid #e65100;padding:10px 14px;border-radius:8px;margin-bottom:12px;">
          <span style="color:#7a2e00;font-size:0.86rem;"><strong>Toca hacer la limpieza.</strong> ${_sospLimpieza.texto}</span>
          <button type="button" onclick="limpiarCambiosAntiguos(SOSP_MESES_LIMPIEZA)"
            style="padding:7px 16px;border:none;border-radius:8px;background:#bf360c;color:white;
              font-size:0.82rem;font-weight:700;cursor:pointer;">Limpiar ahora</button>
        </div>`
      : `<p style="margin:0 0 12px;color:#666;font-size:0.8rem;">${_sospLimpieza.texto}</p>`) : ''}
    ${aviso ? `<div style="background:#fff3e0;color:#bf360c;padding:10px 14px;border-radius:8px;margin-bottom:12px;font-size:0.84rem;">${_sospEsc(aviso)}</div>` : ''}
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
      <span style="background:#e65100;color:white;padding:6px 14px;border-radius:8px;font-size:0.9rem;font-weight:700;">
        ⚠ ${visibles.length}${hayFiltro ? ' de ' + todos.length : ''} sospechosos
      </span>
      ${Object.entries(SOSP_MOTIVOS).map(([k, label]) => {
        const activo = f.motivo === k;
        return `<button type="button" data-campo="motivo" data-valor="${k}" onclick="sospFiltrarPor(this)" aria-pressed="${activo}"
          style="padding:5px 12px;border-radius:14px;font-size:0.8rem;font-weight:600;cursor:pointer;
            border:1px solid #e65100;background:${activo ? '#e65100' : 'white'};color:${activo ? 'white' : '#bf360c'};">
          ${label} (${baseMotivo.filter(it => it.motivos.includes(k)).length})</button>`;
      }).join('')}
      ${Object.entries(SOSP_ORIGENES).map(([k, label]) => {
        const activo = f.origen === k;
        return `<button type="button" data-campo="origen" data-valor="${k}" onclick="sospFiltrarPor(this)" aria-pressed="${activo}"
          style="padding:5px 12px;border-radius:14px;font-size:0.8rem;font-weight:600;cursor:pointer;
            border:1px solid #1565c0;background:${activo ? '#1565c0' : 'white'};color:${activo ? 'white' : '#1565c0'};">
          ${label} (${baseOrigen.filter(it => it.origen === k).length})</button>`;
      }).join('')}
      ${hayFiltro ? `<button type="button" onclick="sospLimpiarFiltros()"
        style="margin-left:auto;padding:5px 12px;border-radius:8px;font-size:0.8rem;font-weight:600;cursor:pointer;
          border:1px solid #ccc;background:#f5f5f5;color:#555;">Quitar filtros</button>` : ''}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:12px;">
      ${_sospTarjeta('Por carrera', 'carrera', carreras, '#bf360c')}
      ${_sospTarjeta('Por coordinador / operador', 'operador', operadores, '#7b1fa2')}
      ${_sospTarjeta('Por materia', 'materia', materias, '#1565c0')}
    </div>`;
  const nota = _sospNotaAutorizados();
  if (nota) cont.innerHTML += `<p style="margin:12px 0 0;color:#666;font-size:0.8rem;">${_sospEsc(nota)}</p>`;

  cont.querySelectorAll('[style*="max-height:210px"]').forEach((e, i) => { e.scrollTop = scrolls[i] || 0; });

  _sospRenderTabla(visibles);
}

function _sospRenderTabla(visibles) {
  const tabla = document.getElementById('histTabla');
  if (visibles.length === 0) {
    tabla.innerHTML = '<div style="text-align:center;padding:30px;color:#999;">No hay cambios sospechosos.</div>';
    return;
  }

  const th = t => `<th style="padding:9px 10px;text-align:left;color:#555;font-weight:700;border-bottom:2px solid #e0e0e0;">${t}</th>`;
  const td = 'padding:8px 10px;vertical-align:top;';
  const filas = visibles.slice(0, _sospLimite).map((it, i) => {
    const fecha = new Date(it.fecha);
    const deCaptura = _esRegistroCalif(it);
    return `
      <tr style="border-bottom:1px solid #f0f0f0;background:${i % 2 ? '#fafafa' : 'white'};">
        <td style="${td}color:#666;white-space:nowrap;">
          ${fecha.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })}
          <div style="color:#888;font-size:0.72rem;">${fecha.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</div>
        </td>
        <td style="${td}font-weight:600;color:#333;">${_sospEsc(it.alumnoNombre)}</td>
        <td style="${td}color:#333;">${_sospEsc(it.materiaNombre)}
          <div style="color:#777;font-size:0.72rem;">${_sospEsc(it.carrera)}</div></td>
        <td style="${td}color:#333;">${_sospEsc(it.operadorNombre)}
          <div style="color:#777;font-size:0.72rem;">${_sospEsc(_sospRol(it.rol))}</div></td>
        <td style="${td}line-height:1.7;">
          ${deCaptura ? _diffCalifFaltas(it.antes, it.despues) : _diffBoletaGlobal(it.antes, it.despues)}
          ${deCaptura ? '' : '<div style="color:#777;font-size:0.72rem;">Desde Boleta Global</div>'}
        </td>
        <td style="${td}color:#bf360c;font-size:0.76rem;font-weight:600;">${it.motivos.map(m => SOSP_MOTIVOS[m]).join('<br>')}</td>
      </tr>`;
  }).join('');

  tabla.innerHTML = `
    <table style="width:100%;border-collapse:collapse;font-size:0.82rem;">
      <thead><tr style="background:#f5f5f5;position:sticky;top:0;z-index:1;">
        ${['Fecha', 'Alumno', 'Materia', 'Quién cambió', 'Cambio', 'Motivo'].map(th).join('')}
      </tr></thead>
      <tbody>${filas}</tbody>
    </table>
    ${visibles.length > _sospLimite ? `
      <div style="text-align:center;padding:12px;">
        <button type="button" onclick="sospVerMas()"
          style="padding:7px 18px;border:1px solid #bf360c;border-radius:8px;background:white;color:#bf360c;font-weight:600;cursor:pointer;">
          Ver más (faltan ${visibles.length - _sospLimite})</button>
      </div>` : ''}`;
}

// ─── Limpieza de registros antiguos ──────────────────────────────────────────
// Descarga un JSON con todo lo que se va a borrar, guarda la bitácora (con sus
// sospechosos) en cambiosBitacora/{id} + subcolección partes, y borra de registroCambios.
// No toca calificaciones.

function _sospSumarMeses(fecha, meses) {
  const f = new Date(fecha);
  const dia = f.getDate();
  f.setMonth(f.getMonth() + meses);
  if (f.getDate() !== dia) f.setDate(0); // p. ej. 31 de agosto - 6 → fin de febrero
  return f;
}

// Avisa si ya toca limpiar: 6 meses desde la última limpieza o, si nunca se ha hecho,
// desde el registro más viejo. Solo avisa; borrar siempre lo confirma una persona.
async function _sospRevisarLimpieza() {
  try {
    const txt = f => f.toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });
    const bit = await db.collection('cambiosBitacora').orderBy('fecha', 'desc').limit(1).get();
    let desde, origen;
    if (!bit.empty) {
      const b = bit.docs[0].data();
      if (b.estado !== 'completa') {
        _sospLimpieza = { toca: true, texto: 'La última quedó incompleta.' };
        return;
      }
      desde = b.fecha.toDate();
      origen = `La última fue el ${txt(desde)}.`;
    } else {
      const viejo = await db.collection('registroCambios').orderBy('fechaCambio').limit(1).get();
      if (viejo.empty) { _sospLimpieza = null; return; }
      desde = viejo.docs[0].data().fechaCambio.toDate();
      origen = `Hay registros desde el ${txt(desde)}.`;
    }
    const proxima = _sospSumarMeses(desde, SOSP_MESES_LIMPIEZA);
    _sospLimpieza = proxima <= new Date()
      ? { toca: true, texto: `${origen} Se conservan los últimos ${SOSP_MESES_LIMPIEZA} meses.` }
      : { toca: false, texto: `Próxima limpieza: ${txt(proxima)}.` };
  } catch (e) {
    console.warn('No se pudo revisar la limpieza:', e.message);
    _sospLimpieza = null;
  }
}

// Sin "mesesFijos" pregunta cuántos meses conservar
async function limpiarCambiosAntiguos(mesesFijos) {
  if (_sospCargando || !_sospControl || !_sospItems) {
    alert('Los datos no están listos. Cierra el historial, ábrelo de nuevo e intenta otra vez.');
    return;
  }
  const resp = mesesFijos !== undefined ? mesesFijos :
    prompt('¿Cuántos meses quieres CONSERVAR?\nLo más viejo se pasa a la bitácora y se borra.', String(SOSP_MESES_LIMPIEZA));
  if (resp === null) return;
  const meses = Number(resp);
  if (!Number.isInteger(meses) || meses < 1) { alert('Escribe un número entero de meses (mínimo 1).'); return; }

  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const corte = _sospSumarMeses(hoy, -meses);
  const corteTxt = corte.toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });

  _sospCargando = true;
  let aviso = '';
  try {
    document.getElementById('histTabla').innerHTML = '';

    // 1. Leer lo antiguo
    const docs = [];
    while (true) {
      let q = db.collection('registroCambios').where('fechaCambio', '<', corte).orderBy('fechaCambio');
      if (docs.length) q = q.startAfter(docs[docs.length - 1]);
      const snap = await q.limit(SOSP_PAGINA).get();
      docs.push(...snap.docs);
      _sospMensaje(`Leyendo registros antiguos... ${docs.length}`);
      if (snap.size < SOSP_PAGINA) break;
    }
    if (docs.length === 0) { alert(`No hay registros anteriores al ${corteTxt}.`); return; }

    // 2. Copia completa en la computadora
    const id = 'limpieza_' + Date.now();
    _sospDescargarJSON(id + '.json', docs.map(d => {
      const x = d.data();
      return { id: d.id, ...x, fechaCambio: x.fechaCambio.toDate().toISOString() };
    }));

    const viejos  = _sospItems.filter(it => it.fecha < corte.getTime());
    const quedan  = _sospItems.filter(it => it.fecha >= corte.getTime());
    const nSosp   = _sospPreparar(viejos, _sospCarreras).length;
    const conf = prompt(
      `Se van a borrar ${docs.length} registros anteriores al ${corteTxt}.\n` +
      `Sus ${nSosp} sospechosos quedan guardados en la bitácora.\n` +
      `Las calificaciones no se tocan.\n\n` +
      `Revisa que se haya descargado ${id}.json y escribe LIMPIAR para continuar.`);
    if (conf === null || conf.trim().toUpperCase() !== 'LIMPIAR') {
      alert('No se borró nada.');
      return;
    }

    // 3. Bitácora y lista actual en un solo lote: o se guarda todo, o nada
    _sospMensaje('Guardando bitácora...');
    const u = firebase.auth().currentUser;
    const bitRef = db.collection('cambiosBitacora').doc(id);
    const col = db.collection('cambiosSospechosos');
    const control = { ..._sospControl, total: quedan.length };
    const lote = db.batch();
    lote.set(bitRef, {
      fecha: firebase.firestore.FieldValue.serverTimestamp(),
      corte, meses, registros: docs.length, sospechosos: nSosp,
      uid: u ? u.uid : null, estado: 'borrando'
    });
    _sospPartes(viejos).forEach((datos, n) => lote.set(bitRef.collection('partes').doc('parte_' + n), { datos, n }));
    const partes = _sospPartes(quedan);
    partes.forEach((datos, n) => lote.set(col.doc('parte_' + n), { datos }));
    for (let n = partes.length; n < Math.ceil(_sospItems.length / SOSP_POR_PARTE); n++) lote.delete(col.doc('parte_' + n));
    lote.set(col.doc('control'), control);
    lote.delete(db.collection('config').doc('cambiosResumen')); // sus conteos ya no valen
    await lote.commit();
    _sospItems = quedan;
    _sospControl = control;
    _histResumen = null;

    // 4. Borrar los registros
    let borrados = 0;
    try {
      for (let i = 0; i < docs.length; i += 400) {
        const grupo = docs.slice(i, i + 400);
        const b = db.batch();
        grupo.forEach(d => b.delete(d.ref));
        await b.commit();
        borrados += grupo.length;
        _sospMensaje(`Borrando... ${borrados} de ${docs.length}`);
      }
      await bitRef.update({ estado: 'completa' });
      alert(`Limpieza terminada: ${borrados} registros borrados.`);
    } catch (e) {
      console.error('Limpieza incompleta:', e);
      aviso = `Se borraron ${borrados} de ${docs.length} registros (${e.message}). ` +
        'La bitácora sí quedó guardada; repite la limpieza para borrar el resto.';
    }
  } catch (e) {
    console.error('Error en la limpieza:', e);
    aviso = 'No se pudo hacer la limpieza y no se borró nada: ' + e.message;
  } finally {
    await _sospRevisarLimpieza();
    _sospCargando = false;
    if (_histVista === 'sospechosos') renderSospechosos(aviso);
    else if (aviso) alert(aviso);
  }
}

function _sospPartes(items) {
  const partes = [];
  for (let i = 0; i < items.length; i += SOSP_POR_PARTE) {
    partes.push(JSON.stringify(items.slice(i, i + SOSP_POR_PARTE)));
  }
  return partes;
}

function _sospDescargarJSON(nombre, datos) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(datos)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ─── Bitácora ────────────────────────────────────────────────────────────────

async function mostrarBitacoraLimpiezas() {
  if (_sospCargando) return;
  document.getElementById('histTabla').innerHTML = '';
  _sospMensaje('Cargando bitácora...');
  try {
    const snap = await db.collection('cambiosBitacora').orderBy('fecha', 'desc').get();
    if (_histVista !== 'sospechosos') return;
    const f = t => t.toDate().toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
    document.getElementById('histStats').innerHTML = `
      <button type="button" onclick="mostrarSospechosos()"
        style="padding:6px 12px;border:1px solid #ccc;border-radius:8px;background:#f5f5f5;color:#444;
          font-size:0.8rem;font-weight:600;cursor:pointer;margin-bottom:12px;">Volver a los actuales</button>
      ${snap.empty ? '<p style="color:#777;">Todavía no se ha hecho ninguna limpieza.</p>' : ''}
      ${snap.docs.map(doc => {
        const b = doc.data();
        const titulo = `cambios anteriores al ${f(b.corte)}`;
        return `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;
            padding:12px 14px;border:1px solid #e0e0e0;border-radius:10px;margin-bottom:8px;">
          <div>
            <div style="font-weight:700;color:#333;font-size:0.88rem;">Limpieza del ${f(b.fecha)}</div>
            <div style="color:#777;font-size:0.78rem;">${titulo} · ${b.registros} registros · ${b.sospechosos} sospechosos${b.estado === 'completa' ? '' : ' · borrado incompleto'}</div>
          </div>
          <button type="button" data-id="${doc.id}" data-titulo="${titulo}" onclick="verLimpieza(this)"
            style="padding:6px 14px;border:1px solid #bf360c;border-radius:8px;background:white;color:#bf360c;
              font-size:0.8rem;font-weight:600;cursor:pointer;">Ver sospechosos</button>
        </div>`;
      }).join('')}`;
  } catch (e) {
    _sospMensaje('Error al cargar la bitácora: ' + _sospEsc(e.message), '#d32f2f');
  }
}

async function verLimpieza(el) {
  const { id, titulo } = el.dataset;
  _sospMensaje('Cargando...');
  try {
    const snap = await db.collection('cambiosBitacora').doc(id).collection('partes').orderBy('n').get();
    if (_histVista !== 'sospechosos') return;
    _sospArchivo = { titulo, items: snap.docs.flatMap(d => JSON.parse(d.data().datos)) };
    sospLimpiarFiltros();
  } catch (e) {
    _sospMensaje('Error al cargar: ' + _sospEsc(e.message), '#d32f2f');
  }
}

// ─── PDF ─────────────────────────────────────────────────────────────────────
// Imprime lo que se ve con los filtros activos (sin filtros = todos), agrupado por quién cambió.

function _sospCambioTexto(it) {
  const a = it.antes || {}, d = it.despues || {};
  const v = x => (x === null || x === undefined || x === '') ? 'vacío' : String(x);
  const lineas = [];
  const comparar = (etiqueta, x, y) => {
    if (v(x) !== v(y)) lineas.push(`${etiqueta}: ${v(x)} a ${v(y)}`);
  };
  [1, 2, 3].forEach(n => comparar('Parcial ' + n, (a.parciales || {})['parcial' + n], (d.parciales || {})['parcial' + n]));
  [1, 2, 3].forEach(n => comparar('Faltas ' + n, (a.faltas || {})['falta' + n], (d.faltas || {})['falta' + n]));
  comparar('Promedio', a.promedio, d.promedio);
  if (!_esRegistroCalif(it)) lineas.push('(Boleta Global)');
  return lineas.join('\n');
}

function descargarSospechososPDF() {
  const items = (_sospArchivo ? _sospArchivo.items : _sospItems) || [];
  const datos = _sospFiltrar(_sospPreparar(items, _sospCarreras || {}), _sospFiltros)
    .sort((x, y) => y.fecha - x.fecha);
  if (datos.length === 0) { alert('No hay cambios para imprimir.'); return; }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
  const ancho = doc.internal.pageSize.getWidth();
  const alto  = doc.internal.pageSize.getHeight();
  const M = 14;
  const guinda = [191, 54, 12];
  const dia = ms => new Date(ms).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });

  // Encabezado
  let xTitulo = M;
  if (typeof logosEscuela !== 'undefined' && logosEscuela.logoIzquierdo) {
    try { doc.addImage(logosEscuela.logoIzquierdo, 'PNG', M, 9, 18, 18); xTitulo = M + 23; }
    catch (e) { console.warn('Logo no disponible:', e.message); }
  }
  doc.setFont(undefined, 'bold'); doc.setFontSize(15); doc.setTextColor(30);
  doc.text('Cambios sospechosos de calificaciones y faltas', xTitulo, 16);
  doc.setFont(undefined, 'normal'); doc.setFontSize(9); doc.setTextColor(80);
  doc.text(`${datos.length} cambios, del ${dia(datos[datos.length - 1].fecha)} al ${dia(datos[0].fecha)}. Generado el ${dia(Date.now())}.`, xTitulo, 21.5);

  const f = _sospFiltros, filtros = [];
  if (_sospArchivo) filtros.push('Bitácora: ' + _sospArchivo.titulo);
  if (f.carrera)  filtros.push('Carrera: ' + datos[0].carreraNombre);
  if (f.operador) filtros.push('Quién cambió: ' + datos[0].operadorNombre);
  if (f.materia)  filtros.push('Materia: ' + datos[0].materiaNombre);
  if (f.origen)   filtros.push(SOSP_ORIGENES[f.origen]);
  if (f.motivo)   filtros.push('Motivo: ' + SOSP_MOTIVOS[f.motivo]);
  doc.text(filtros.length ? filtros.join('   |   ') : 'Todas las carreras, coordinadores y materias', xTitulo, 26);

  const notas = ['Un cambio se marca cuando, sobre algo ya capturado, subió un parcial, bajó una falta o la calificación pasó a aprobatoria. ' +
    'Es una señal para revisar, no una prueba de irregularidad.'];
  const nota = _sospNotaAutorizados();
  if (nota) notas.push(nota);
  const lineas = notas.flatMap(n => doc.splitTextToSize(n, ancho - 2 * M));
  doc.text(lineas, M, 34);
  let y = 34 + lineas.length * 4 + 2;

  const base = { theme: 'grid', styles: { fontSize: 8, cellPadding: 1.6, textColor: 40, overflow: 'linebreak' },
    headStyles: { fillColor: guinda, textColor: 255 }, margin: { left: M, right: M, top: 14, bottom: 14 } };

  // Resumen: quién cambió (izquierda) y carrera (derecha)
  const cuenta = (lista, m) => lista.filter(it => it.motivos.includes(m)).length;
  const resumen = (titulo, clave, etiqueta, margen) => {
    const ops = _sospContar(datos, clave, etiqueta, () => '');
    doc.setPage(1);
    doc.autoTable({ ...base, startY: y, margin: { ...base.margin, ...margen },
      head: [[titulo, 'Total', ...Object.values(SOSP_MOTIVOS)]],
      body: ops.map(o => {
        const suyos = datos.filter(it => it[clave] === o.clave);
        return [o.etiqueta, o.n, ...Object.keys(SOSP_MOTIVOS).map(m => cuenta(suyos, m))];
      }),
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } } });
    return { pagina: doc.internal.getCurrentPageInfo().pageNumber, y: doc.lastAutoTable.finalY, ops };
  };
  const mitad = ancho / 2;
  const izq = resumen('Quién cambió', 'claveOperador', it => it.operadorNombre, { right: mitad + 3 });
  const der = resumen('Carrera', 'carrera', it => it.carreraNombre, { left: mitad + 3 });
  const fin = izq.pagina !== der.pagina ? (izq.pagina > der.pagina ? izq : der) : (izq.y > der.y ? izq : der);
  doc.setPage(fin.pagina);
  y = fin.y + 10;

  // Detalle, una tabla por persona
  izq.ops.forEach(o => {
    const suyos = datos.filter(it => it.claveOperador === o.clave);
    if (y > alto - 45) { doc.addPage(); y = 16; }
    doc.setFont(undefined, 'bold'); doc.setFontSize(11); doc.setTextColor(30);
    doc.text(`${o.etiqueta} (${o.n})`, M, y);
    doc.autoTable({ ...base, startY: y + 2.5, rowPageBreak: 'avoid',
      head: [['Fecha', 'Alumno', 'Materia', 'Carrera', 'Cambio', 'Motivo']],
      body: suyos.map(it => [
        dia(it.fecha) + '\n' + new Date(it.fecha).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }),
        it.alumnoNombre, it.materiaNombre, it.carrera, _sospCambioTexto(it),
        it.motivos.map(m => SOSP_MOTIVOS[m]).join('\n')
      ]),
      columnStyles: { 0: { cellWidth: 25 }, 1: { cellWidth: 65 }, 2: { cellWidth: 65 }, 3: { cellWidth: 24 }, 4: { cellWidth: 38 } } });
    y = doc.lastAutoTable.finalY + 10;
  });

  const total = doc.internal.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont(undefined, 'normal'); doc.setFontSize(8); doc.setTextColor(110);
    doc.text(`Hoja ${i} de ${total}`, ancho - M, alto - 7, { align: 'right' });
  }
  doc.save(`Cambios_sospechosos_${new Date().toISOString().slice(0, 10)}.pdf`);
}
