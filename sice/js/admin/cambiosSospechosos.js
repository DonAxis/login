// cambiosSospechosos.js
// Vista "Solo sospechosos" del Historial de Cambios: todos los cambios sospechosos
// de la escuela, filtrables por carrera, coordinador y materia.
//
// Lecturas: la primera vez recorre todo registroCambios y guarda los sospechosos en
// cambiosSospechosos/parte_N (+ doc 'control'). Después solo lee los registros nuevos.
// NO guardar esto en config/: esa colección es de lectura pública.
// Cada 6 meses un workflow del repo privado RespaldoJSON pasa los registros antiguos a git,
// los borra de Firestore y borra también esta copia (aquí se rehace sola).
// cambiosSospechosos no tiene regla propia → solo superadmin. Borrarla es seguro (se rehace).

const SOSP_VERSION   = 2;     // subir si cambia lo que se guarda → se rehace todo
const SOSP_POR_PARTE = 400;   // registros por documento (límite de Firestore: 1 MB)
const SOSP_PAGINA    = 1000;  // registros leídos por consulta
const SOSP_FILAS     = 200;   // filas visibles en la tabla

const SOSP_MOTIVOS = {
  parcial:  'Parcial subió',
  falta:    'Falta bajó',
  aprobado: 'Pasó a aprobado'
};

const SOSP_ORIGENES = {
  boleta:  'Solo Boleta Global',
  captura: 'Sin Boleta Global'
};

const SOSP_MIN_MATERIA = 5;   // cambios sospechosos para "materias con 5 o más cambios"

// Filtros de sí/no. Se combinan entre sí y con los demás.
const SOSP_EXTRAS = {
  ultimoMes: 'Último mes',
  sinFalta: 'Quitar los de solo falta',
  sinUno:  'Quitar los de 1 punto',
  de2a3:   'De 2 a 3 puntos',
  de4a5:   'De 4 a 5 puntos',
  mas5:    'Más de 5 puntos',
  materia5: `Materias con ${SOSP_MIN_MATERIA} o más cambios`
};

const SOSP_RANGOS = ['de2a3', 'de4a5', 'mas5'];   // solo uno a la vez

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
const _sospSinFiltros = () => ({ carrera: null, operador: null, profesor: null, materia: null, motivo: null, origen: null,
  ultimoMes: null, sinFalta: null, sinUno: null, de2a3: null, de4a5: null, mas5: null, materia5: null });
let _sospFiltros  = _sospSinFiltros();
let _sospLimite   = SOSP_FILAS;

// ─── Abrir ───────────────────────────────────────────────────────────────────

async function mostrarSospechosos() {
  _histVista = 'sospechosos';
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
      'Se leerán todos los cambios registrados para encontrar los sospechosos.\n' +
      'Después solo se leerán los nuevos.\n\n¿Continuar?')) {
      _sospItems = null;
      if (_histVista === 'sospechosos') volverALista();
      return;
    }

    aviso = await _sospLeerNuevos();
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

  await _sospBuscarProfesores(nuevos);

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

// Los registros anteriores al 2026-12-17 no traen profesor: se toma del que aparece en la
// calificación del alumno en esa materia (1 lectura por registro, una sola vez)
async function _sospBuscarProfesores(items) {
  const faltan = items.filter(it => !it.profId && it.alumnoId && it.materiaId);
  for (let i = 0; i < faltan.length; i += 100) {
    _sospMensaje(`Buscando profesores... ${i} de ${faltan.length}`);
    await Promise.all(faltan.slice(i, i + 100).map(async it => {
      const doc = await db.collection('calificaciones').doc(`${it.alumnoId}_${it.materiaId}`).get();
      if (!doc.exists) return;
      it.profId = doc.data().profesorId || null;
      it.prof   = doc.data().profesorNombre || null;
    }));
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
    profId: d.profesorId || null,   prof: d.profesorNombre || null,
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

// Puntos que subió la calificación: el parcial que más subió o, en Boleta Global, el promedio.
// NP cuenta como 0.
function _sospPuntos(it) {
  const a = it.antes || {}, d = it.despues || {};
  const num = v => v === 'NP' ? 0 : (v === null || v === undefined || v === '' ? NaN : Number(v));
  const pares = _esRegistroCalif(it)
    ? ['parcial1', 'parcial2', 'parcial3'].map(k => [(a.parciales || {})[k], (d.parciales || {})[k]])
    : [[a.promedio, d.promedio]];
  return Math.max(0, ...pares.map(([x, y]) => num(y) - num(x)).filter(n => !isNaN(n)));
}

// Subió 1 punto o menos y no hay otra razón para revisarlo (ni pasó a aprobado ni bajó faltas)
function _sospSoloUnPunto(it) {
  return it.puntos <= 1 && it.motivos.length === 1 && it.motivos[0] === 'parcial';
}

// Solo bajó faltas. Si además subió la calificación no cuenta: de NP a 9 no lleva el motivo
// "Parcial subió", pero sí hay que revisarlo.
function _sospSoloFalta(it) {
  return it.puntos === 0 && it.motivos.length === 1 && it.motivos[0] === 'falta';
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
      profesorNombre: it.prof || 'Sin profesor registrado',
      claveProfesor:  it.profId || it.prof || 'sin',
      claveMateria:   it.materiaId || it.materia || 'Sin materia',
      claveOperador:  it.uid || 'Desconocido',
      origen:  _esRegistroCalif(it) ? 'captura' : 'boleta',
      puntos:  _sospPuntos(it),
      motivos: _sospMotivos(it, !!(info && info.tieneExamenFinal))
    };
  }).filter(it => it.motivos.length > 0 && (it.uid in SOSP_AUTORIZADOS) === soloAutorizados);
}

// Inicio del "último mes": mismo día del mes anterior (el 18 de diciembre → desde el 18 de noviembre)
function _sospInicioMes(hoy = new Date()) {
  const ultimoDia = new Date(hoy.getFullYear(), hoy.getMonth(), 0).getDate(); // del mes anterior
  return new Date(hoy.getFullYear(), hoy.getMonth() - 1, Math.min(hoy.getDate(), ultimoDia)).getTime();
}

// Filtros con un valor cambiado. Los rangos de puntos se excluyen: al poner uno se quitan los otros.
function _sospCon(f, campo, valor) {
  const nuevo = { ...f, [campo]: valor };
  if (valor && SOSP_RANGOS.includes(campo)) SOSP_RANGOS.forEach(r => { if (r !== campo) nuevo[r] = null; });
  return nuevo;
}

// Aplica los filtros activos; "excepto" deja fuera uno para poder contar sus opciones
function _sospFiltrar(datos, f, excepto) {
  // Primero el tipo de cambio: "materias con 5 o más" cuenta lo que queda después de esto,
  // sin importar qué carrera, persona o profesor esté elegido.
  const inicioMes = f.ultimoMes ? _sospInicioMes() : 0;
  let base = datos.filter(it =>
    it.fecha >= inicioMes &&
    (!f.sinFalta || !_sospSoloFalta(it)) &&
    (!f.sinUno || !_sospSoloUnPunto(it)) &&
    (!f.de2a3  || (it.puntos >= 2 && it.puntos <= 3)) &&
    (!f.de4a5  || (it.puntos >= 4 && it.puntos <= 5)) &&
    (!f.mas5   || it.puntos > 5) &&
    (!f.origen || it.origen === f.origen) &&
    (!f.motivo || it.motivos.includes(f.motivo)));
  if (f.materia5) {
    const porMateria = {};
    base.forEach(it => { porMateria[it.claveMateria] = (porMateria[it.claveMateria] || 0) + 1; });
    base = base.filter(it => porMateria[it.claveMateria] >= SOSP_MIN_MATERIA);
  }
  return base.filter(it =>
    (excepto === 'carrera'  || !f.carrera  || it.carrera === f.carrera) &&
    (excepto === 'operador' || !f.operador || it.claveOperador === f.operador) &&
    (excepto === 'profesor' || !f.profesor || it.claveProfesor === f.profesor) &&
    (excepto === 'materia'  || !f.materia  || it.claveMateria === f.materia));
}

function _sospContar(datos, clave, etiqueta, detalle) {
  const grupos = {};
  datos.forEach(it => {
    const k = it[clave];
    if (!grupos[k]) grupos[k] = { clave: k, etiqueta: etiqueta(it), detalle: detalle(it), n: 0, ids: new Set() };
    grupos[k].n++;
    grupos[k].ids.add(it.alumnoId || it.alumno);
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
  _sospFiltros = _sospCon(_sospFiltros, campo, _sospFiltros[campo] === valor ? null : valor);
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
  const items = _sospItems || [];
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
  const todos = _sospPreparar(_sospItems || [], _sospCarreras || {});
  const f = _sospFiltros;
  const visibles = _sospFiltrar(todos, f).sort((a, b) => b.fecha - a.fecha);

  const carreras = _sospContar(_sospFiltrar(todos, f, 'carrera'), 'carrera',
    it => it.carreraNombre, it => it.carreraNombre !== it.carrera ? it.carrera : '');
  const operadores = _sospContar(_sospFiltrar(todos, f, 'operador'), 'claveOperador',
    it => it.operadorNombre, it => _sospRol(it.rol));
  const profesores = _sospContar(_sospFiltrar(todos, f, 'profesor'), 'claveProfesor',
    it => it.profesorNombre, () => '');
  const materias = _sospContar(_sospFiltrar(todos, f, 'materia'), 'claveMateria',
    it => it.materiaNombre, it => it.carrera);
  materias.forEach(m => { m.detalle += ` · ${m.ids.size} ${m.ids.size === 1 ? 'alumno' : 'alumnos'}`; });

  // Cuántos quedarían al elegir esa opción junto con los filtros activos
  const cuantos = (campo, valor) => _sospFiltrar(todos, _sospCon(f, campo, valor)).length;
  const hayFiltro = Object.values(f).some(Boolean);

  // Conservar el scroll de las listas al filtrar
  const cont = document.getElementById('histStats');
  const scrolls = [...cont.querySelectorAll('[style*="max-height:210px"]')].map(e => e.scrollTop);

  const btn = (texto, fn) => `<button type="button" onclick="${fn}"
    style="padding:6px 12px;border:1px solid #ccc;border-radius:8px;background:#f5f5f5;color:#444;
      font-size:0.8rem;font-weight:600;cursor:pointer;">${texto}</button>`;

  cont.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
      ${visibles.length ? btn(`Descargar PDF (${visibles.length})`, 'descargarSospechososPDF()') : ''}
    </div>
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
          ${label} (${cuantos('motivo', k)})</button>`;
      }).join('')}
      ${Object.entries(SOSP_ORIGENES).map(([k, label]) => {
        const activo = f.origen === k;
        return `<button type="button" data-campo="origen" data-valor="${k}" onclick="sospFiltrarPor(this)" aria-pressed="${activo}"
          style="padding:5px 12px;border-radius:14px;font-size:0.8rem;font-weight:600;cursor:pointer;
            border:1px solid #1565c0;background:${activo ? '#1565c0' : 'white'};color:${activo ? 'white' : '#1565c0'};">
          ${label} (${cuantos('origen', k)})</button>`;
      }).join('')}
      ${Object.entries(SOSP_EXTRAS).map(([k, label]) => {
        const activo = f[k] === 'si';
        // En "Quitar" el número es cuántos quita; en los demás, cuántos quedan
        const n = k.startsWith('sin') ? cuantos(k, null) - cuantos(k, 'si') : cuantos(k, 'si');
        return `<button type="button" data-campo="${k}" data-valor="si" onclick="sospFiltrarPor(this)" aria-pressed="${activo}"
          ${k === 'sinUno' ? 'title="Siguen visibles los que pasaron a aprobado, por ejemplo de 5 a 6"' : ''}
          ${k === 'sinFalta' ? 'title="Siguen visibles los que además subieron la calificación"' : ''}
          style="padding:5px 12px;border-radius:14px;font-size:0.8rem;font-weight:600;cursor:pointer;
            border:1px solid #2e7d32;background:${activo ? '#2e7d32' : 'white'};color:${activo ? 'white' : '#2e7d32'};">
          ${label} (${n})</button>`;
      }).join('')}
      ${hayFiltro ? `<button type="button" onclick="sospLimpiarFiltros()"
        style="margin-left:auto;padding:5px 12px;border-radius:8px;font-size:0.8rem;font-weight:600;cursor:pointer;
          border:1px solid #ccc;background:#f5f5f5;color:#555;">Quitar filtros</button>` : ''}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:12px;">
      ${_sospTarjeta('Por carrera', 'carrera', carreras, '#bf360c')}
      ${_sospTarjeta('Por coordinador / operador', 'operador', operadores, '#7b1fa2')}
      ${_sospTarjeta('Por profesor de la materia', 'profesor', profesores, '#2e7d32')}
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
          <div style="color:#777;font-size:0.72rem;">${_sospEsc(it.carrera)} · Prof.: ${_sospEsc(it.profesorNombre)}</div></td>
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
        ${['Fecha', 'Alumno', 'Materia', 'Quién cambió', 'Cambio', 'Por qué se marcó'].map(th).join('')}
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
  const items = _sospItems || [];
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
  if (f.carrera)  filtros.push('Carrera: ' + datos[0].carreraNombre);
  if (f.operador) filtros.push('Quién cambió: ' + datos[0].operadorNombre);
  if (f.profesor) filtros.push('Profesor: ' + datos[0].profesorNombre);
  if (f.materia)  filtros.push('Materia: ' + datos[0].materiaNombre);
  if (f.origen)   filtros.push(SOSP_ORIGENES[f.origen]);
  if (f.motivo)   filtros.push('Motivo: ' + SOSP_MOTIVOS[f.motivo]);
  if (f.ultimoMes) filtros.push(`Último mes (desde el ${dia(_sospInicioMes())})`);
  if (f.sinFalta) filtros.push('Sin los de solo falta');
  if (f.sinUno)   filtros.push('Sin los de 1 punto (salvo los que pasaron a aprobado)');
  if (f.de2a3)    filtros.push(SOSP_EXTRAS.de2a3);
  if (f.de4a5)    filtros.push(SOSP_EXTRAS.de4a5);
  if (f.mas5)     filtros.push(SOSP_EXTRAS.mas5);
  if (f.materia5) filtros.push(SOSP_EXTRAS.materia5);
  const lineasFiltro = doc.splitTextToSize(
    filtros.length ? filtros.join('   |   ') : 'Todas las carreras, coordinadores y materias', ancho - M - xTitulo);
  doc.text(lineasFiltro, xTitulo, 26);
  const yNotas = 34 + (lineasFiltro.length - 1) * 4;

  const notas = ['Un cambio se marca cuando, sobre algo ya capturado, subió un parcial, bajó una falta o la calificación pasó a aprobatoria. ' +
    'Es una señal para revisar, no una prueba de irregularidad.'];
  const nota = _sospNotaAutorizados();
  if (nota) notas.push(nota);
  const lineas = notas.flatMap(n => doc.splitTextToSize(n, ancho - 2 * M));
  doc.text(lineas, M, yNotas);
  let y = yNotas + lineas.length * 4 + 2;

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

  // Por profesor de la materia
  if (y > alto - 45) { doc.addPage(); y = 16; }
  doc.autoTable({ ...base, startY: y,
    head: [['Profesor de la materia', 'Cambios en sus materias', 'Alumnos', 'Quién los hizo']],
    body: _sospContar(datos, 'claveProfesor', it => it.profesorNombre, () => '').map(o => {
      const suyos = datos.filter(it => it.claveProfesor === o.clave);
      return [o.etiqueta, o.n, new Set(suyos.map(it => it.alumnoId)).size,
        _sospContar(suyos, 'claveOperador', it => it.operadorNombre, () => '').map(q => `${q.etiqueta} (${q.n})`).join(', ')];
    }),
    columnStyles: { 0: { cellWidth: 75 }, 1: { cellWidth: 38, halign: 'right', fontStyle: 'bold' }, 2: { cellWidth: 20, halign: 'right' } } });
  doc.setFont(undefined, 'normal'); doc.setFontSize(8); doc.setTextColor(80);
  doc.text('El profesor imparte la materia; no significa que haya pedido ni hecho el cambio.', M, doc.lastAutoTable.finalY + 4.5);
  y = doc.lastAutoTable.finalY + 14;

  // Detalle, una tabla por persona
  izq.ops.forEach(o => {
    const suyos = datos.filter(it => it.claveOperador === o.clave);
    if (y > alto - 45) { doc.addPage(); y = 16; }
    doc.setFont(undefined, 'bold'); doc.setFontSize(11); doc.setTextColor(30);
    doc.text(`${o.etiqueta} (${o.n})`, M, y);
    doc.autoTable({ ...base, startY: y + 2.5, rowPageBreak: 'avoid',
      head: [['Fecha', 'Alumno', 'Materia', 'Carrera', 'Cambio', 'Por qué se marcó']],
      body: suyos.map(it => [
        dia(it.fecha) + '\n' + new Date(it.fecha).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }),
        it.alumnoNombre, it.materiaNombre + '\nProf.: ' + it.profesorNombre, it.carrera, _sospCambioTexto(it),
        it.motivos.map(m => SOSP_MOTIVOS[m]).join('\n')
      ]),
      columnStyles: { 0: { cellWidth: 23 }, 1: { cellWidth: 48 }, 2: { cellWidth: 58 }, 3: { cellWidth: 18 }, 5: { cellWidth: 29 } } });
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
