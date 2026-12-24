// =============================================================================
// Evaluación Docente — Reporte general (panel admin y tarjeta "Evaluación Escolar" del
// coordinador general en controlCoordinador.html: los cambios de aquí se ven en ambos)
// =============================================================================
// Resultados de TODA la escuela: promedio general, radar, 4 áreas, pregunta por
// pregunta y comparación por carrera. Para informes a dirección.
// Vista "Ranking de profesores": lista ordenada por promedio general (mismos docs, sin
// lecturas extra), con filtro por carrera. Sin comentarios ni detalle por materia.
// Lee evaluacionesDocentes directamente (el admin es superadmin en las reglas):
//   "Ciclo actual" = solo las evaluaciones del ciclo vigente de cada carrera
//   "Histórico"    = todas las evaluaciones de esta versión de la encuesta (más lento)
// Dibujo compartido: /evaluacion/resultados.js · preguntas: /evaluacion/preguntas.js
// En memoria durante la sesión: cambiar de vista no vuelve a leer.
// =============================================================================

const _repEvalCache = {};        // 'actual' | 'historico' → { docs, ciclosVigentes }
let _repEvalCarreras = null;     // carreraId → { nombre, ciclo }
let _repEvalVista = 'reporte';   // 'reporte' | 'ranking'
let _repEvalFiltro = '';         // carreraId del ranking ('' = todas)
let _repEvalModo = 'actual';

// Mínimo para entrar al ranking (para premiación: una sola opinión puede ser muy buena o muy mala).
// Dos criterios a elegir con botones:
//   'alumnos'       → al menos 2 ALUMNOS distintos (aprox.). Un alumno que evalúa al profesor en
//                     2 materias sigue contando como 1 opinión.
//   'evaluaciones'  → al menos 2 EVALUACIONES (documentos profesor+materia), aunque sean del mismo alumno.
const REP_EVAL_MIN_RANKING = 2;

// Comparar carreras en el radar "Toda la escuela": cada botón de carrera dibuja su
// polígono encima, en un color transparente. Máximo REP_EVAL_MAX_COMPARAR a la vez:
// al elegir una más se quita la más antigua (las demás se recorren). Cada carrera
// conserva su color mientras siga elegida. Sin lecturas extra (datos de la tabla por carrera).
const REP_EVAL_MAX_COMPARAR = 3;
const REP_EVAL_COLORES = ['#1E88E5', '#2E9E5B', '#EF8A17']; // azul, verde, naranja (≠ guinda de la escuela)
let _repEvalComparar = [];   // [{ id, color }] en orden de elección
let _repEvalRadarDatos = null; // { agg, carreras: [{ id, nombre, a }] } del último reporte pintado

function compararCarreraEvaluacion(id) {
  const i = _repEvalComparar.findIndex(c => c.id === id);
  if (i >= 0) {
    _repEvalComparar.splice(i, 1);
  } else {
    if (_repEvalComparar.length >= REP_EVAL_MAX_COMPARAR) _repEvalComparar.shift();
    const usados = _repEvalComparar.map(c => c.color);
    _repEvalComparar.push({ id, color: REP_EVAL_COLORES.find(c => !usados.includes(c)) });
  }
  const cont = document.getElementById('repEvalRadar');
  if (cont) cont.innerHTML = _repEvalRadarHtml();
}

function quitarComparacionEvaluacion() {
  _repEvalComparar = [];
  const cont = document.getElementById('repEvalRadar');
  if (cont) cont.innerHTML = _repEvalRadarHtml();
}

function _repEvalRadarHtml() {
  const { agg, carreras } = _repEvalRadarDatos;
  const porId = new Map(carreras.map(c => [c.id, c]));
  _repEvalComparar = _repEvalComparar.filter(c => porId.has(c.id) && porId.get(c.id).a); // p. ej. al cambiar de Ciclo actual a Histórico
  const elegidas = _repEvalComparar.map(c => ({ ...porId.get(c.id), color: c.color }));

  const chips = carreras.filter(c => c.a).map(c => {
    const sel = _repEvalComparar.find(x => x.id === c.id);
    const estilo = sel
      ? `background:${sel.color};border-color:${sel.color};color:#fff`
      : 'background:#fff;border-color:#ccc;color:#444';
    return `<button onclick="compararCarreraEvaluacion('${evrEsc(c.id)}')"
      style="${estilo};border:2px solid;border-radius:18px;padding:5px 12px;font-size:.85rem;cursor:pointer">${evrEsc(c.nombre)}</button>`;
  }).join('');

  const leyenda = `<div style="display:flex;gap:14px;flex-wrap:wrap;justify-content:center;font-size:.85rem;margin:4px 0 10px">
      <span><i style="display:inline-block;width:12px;height:12px;border-radius:3px;background:#6A2135;vertical-align:middle"></i>
        Toda la escuela <b>${evrFmt(agg.general)}</b></span>
      ${elegidas.map(c => `<span><i style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${c.color};vertical-align:middle"></i>
        ${evrEsc(c.nombre)} <b>${evrFmt(c.a.general)}</b></span>`).join('')}
    </div>`;

  return `${evrRadar(agg, elegidas.map(c => ({ valores: c.a.ejes.map(e => e.valor), color: c.color })))}
    ${elegidas.length ? leyenda : ''}
    <div class="rep-no-print" style="text-align:center;margin:6px 0 12px">
      <small style="color:#888;display:block;margin-bottom:6px">Comparar con carreras (hasta ${REP_EVAL_MAX_COMPARAR}; al elegir otra se quita la primera):</small>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center">${chips}</div>
      ${elegidas.length ? `<button class="evr-btn" style="margin-top:8px" onclick="quitarComparacionEvaluacion()">Quitar todas</button>` : ''}
    </div>`;
}
let _repEvalCriterio = 'alumnos';
function criterioRankingEvaluacion(c) {
  _repEvalCriterio = c;
  abrirReporteEvaluacion(_repEvalModo);
}

function verRankingEvaluacion(on) {
  _repEvalVista = on ? 'ranking' : 'reporte';
  abrirReporteEvaluacion(_repEvalModo);
}
function filtrarRankingEvaluacion(carreraId) {
  _repEvalFiltro = carreraId;
  abrirReporteEvaluacion(_repEvalModo);
}

async function abrirReporteEvaluacion(modo = 'actual') {
  _repEvalModo = modo;
  evrEstilos();
  _repEvalCaja('<p style="text-align:center;color:#888">Cargando evaluaciones…</p>');
  try {
    const datos = await _repEvalLeer(modo);
    _repEvalPintar(modo, datos);
  } catch (e) {
    console.error('Reporte evaluación:', e);
    _repEvalCaja(`<p style="color:#c62828">No se pudo cargar el reporte: ${evrEsc(e.message)}</p>
      <div style="text-align:center"><button class="evr-btn" onclick="abrirReporteEvaluacion('${modo}')">Reintentar</button></div>`);
  }
}

async function _repEvalCargarCarreras() {
  if (_repEvalCarreras) return;
  const snap = await db.collection('carreras').get();
  const cfgs = await Promise.all(snap.docs.map(d => db.collection('config').doc(`periodo_${d.id}`).get()));
  _repEvalCarreras = {};
  snap.docs.forEach((d, i) => {
    _repEvalCarreras[d.id] = {
      nombre: d.data().nombre || d.id,
      ciclo: cfgs[i].exists ? String(cfgs[i].data().periodo || '') : ''
    };
  });
}

async function _repEvalLeer(modo) {
  if (_repEvalCache[modo]) return _repEvalCache[modo];
  await _repEvalCargarCarreras();

  const nPreg = INSTRUMENTO.dimensiones.reduce((s, d) => s + d.preguntas.length, 0);
  const valido = d => d.version === INSTRUMENTO.version && Array.isArray(d.respuestas) && d.respuestas.length === nPreg;
  let docs = [];

  if (modo === 'actual') {
    // Ciclo vigente de cada carrera (semestrales y cuatrimestrales tienen ciclos distintos)
    const ciclos = [...new Set(Object.values(_repEvalCarreras).map(c => c.ciclo).filter(Boolean))];
    for (let i = 0; i < ciclos.length; i += 10) {
      const snap = await db.collection('evaluacionesDocentes').where('ciclo', 'in', ciclos.slice(i, i + 10)).get();
      docs.push(...snap.docs.map(d => d.data()));
    }
    docs = docs.filter(d => valido(d) && _repEvalCarreras[d.carreraId] && _repEvalCarreras[d.carreraId].ciclo === d.ciclo);
  } else {
    const snap = await db.collection('evaluacionesDocentes').where('version', '==', INSTRUMENTO.version).get();
    docs = snap.docs.map(d => d.data()).filter(valido);
  }

  _repEvalCache[modo] = { docs, nPreg };
  return _repEvalCache[modo];
}

// Sumas por pregunta + alumnos estimados (por ciclo y grupo, la materia con más respuestas)
function _repEvalAgregar(docs, nPreg) {
  const suma = Array(nPreg).fill(0), cuenta = Array(nPreg).fill(0), noAplica = Array(nPreg).fill(0);
  const porGrupo = new Map();
  docs.forEach(d => {
    d.respuestas.forEach((r, i) => {
      if (r >= 1 && r <= 5) { suma[i] += r; cuenta[i]++; } else if (r === 0) noAplica[i]++;
    });
    const g = `${d.ciclo || ''}|${d.codigoGrupo || ''}`;
    if (!porGrupo.has(g)) porGrupo.set(g, new Map());
    const m = porGrupo.get(g);
    m.set(d.materiaId, (m.get(d.materiaId) || 0) + 1);
  });
  let alumnos = 0;
  porGrupo.forEach(m => { alumnos += Math.max(...m.values()); });
  return { suma, cuenta, noAplica, alumnos };
}

function _repEvalPintar(modo, { docs, nPreg }) {
  const titulo = modo === 'actual' ? 'Ciclo actual' : 'Histórico (todos los ciclos)';
  const selector = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-bottom:14px">
      <button class="evr-btn" ${modo === 'actual' ? 'style="background:#6A2135;color:#fff"' : ''} onclick="abrirReporteEvaluacion('actual')">Ciclo actual</button>
      <button class="evr-btn" ${modo === 'historico' ? 'style="background:#6A2135;color:#fff"' : ''} onclick="abrirReporteEvaluacion('historico')">Histórico</button>
      <button class="evr-btn" ${_repEvalVista === 'ranking' ? 'style="background:#6A2135;color:#fff"' : ''} onclick="verRankingEvaluacion(${_repEvalVista !== 'ranking'})">${_repEvalVista === 'ranking' ? 'Volver al reporte' : 'Ranking de profesores'}</button>
      ${typeof abrirTopProfesores === 'function' /* solo lo carga el admin */ ? '<button class="evr-btn" onclick="abrirTopProfesores()">Medallas Top 10</button>' : ''}
      <button class="evr-btn" onclick="imprimirReporteEvaluacion()">Imprimir / PDF</button>
    </div>`;

  if (_repEvalVista === 'ranking') { _repEvalRanking(selector, titulo, docs, nPreg); return; }

  if (!docs.length) {
    _repEvalCaja(selector + `<div class="evr-caja" style="text-align:center;color:#888">No hay evaluaciones en: ${evrEsc(titulo)}.</div>`);
    return;
  }

  const total = _repEvalAgregar(docs, nPreg);
  const agg = evrAgregar(total);
  const profesores = new Set(docs.map(d => d.profesorId)).size;
  const ciclos = [...new Set(docs.map(d => d.ciclo))].sort().join(', ');

  // Pregunta por pregunta
  let idx = 0;
  const preguntas = INSTRUMENTO.dimensiones.map(dim => `
    <h4 style="margin:16px 0 6px;color:#6A2135">${evrEsc(dim.nombre)}</h4>
    ${dim.preguntas.map(txt => {
      const i = idx++;
      const v = total.cuenta[i] ? total.suma[i] / total.cuenta[i] : null;
      const na = total.noAplica[i];
      return `<div class="evr-fila" style="grid-template-columns:minmax(0,1fr) 120px 40px">
        <span>${i + 1}. ${evrEsc(txt)}${na ? ` <small style="color:#999">(${na} no aplica)</small>` : ''}</span>
        <div class="evr-barra"><div style="width:${v ? v / 5 * 100 : 0}%;background:${evrColor(v)}"></div></div>
        <b style="color:${evrColor(v)}">${evrFmt(v)}</b>
      </div>`;
    }).join('')}`).join('');

  // Por carrera
  const porCarrera = new Map();
  docs.forEach(d => {
    if (!porCarrera.has(d.carreraId)) porCarrera.set(d.carreraId, []);
    porCarrera.get(d.carreraId).push(d);
  });
  const datosCarrera = [...porCarrera.entries()]
    .map(([id, ds]) => {
      const t = _repEvalAgregar(ds, nPreg);
      return { id, nombre: (_repEvalCarreras[id] && _repEvalCarreras[id].nombre) || id || 'Sin carrera', t, a: evrAgregar(t),
               profes: new Set(ds.map(d => d.profesorId)).size };
    })
    // Mejor calificación primero; empate → más alumnos; sin datos al final
    .sort((x, y) => ((y.a && y.a.general) ?? -1) - ((x.a && x.a.general) ?? -1) || y.t.alumnos - x.t.alumnos || x.nombre.localeCompare(y.nombre));
  _repEvalRadarDatos = { agg, carreras: datosCarrera };
  const filasCarrera = datosCarrera
    .map(c => `<tr>
      <td>${evrEsc(c.nombre)}</td>
      <td style="text-align:center">${c.t.alumnos}</td>
      <td style="text-align:center">${c.profes}</td>
      ${c.a.dims.map(dm => `<td style="text-align:center;color:${evrColor(dm.valor)};font-weight:600">${evrFmt(dm.valor)}</td>`).join('')}
      <td style="text-align:center"><span class="evr-pill" style="background:${evrColor(c.a.general)};font-size:.9rem;padding:3px 10px">${evrFmt(c.a.general)}</span></td>
    </tr>`).join('');

  const contenido = `
    <div id="repEvalContenido">
      <h2 style="color:#6A2135;margin:0 0 2px">Evaluación Docente — Reporte general</h2>
      <p class="evr-nota">${evrEsc(titulo)} · ${ciclos ? 'Ciclos: ' + evrEsc(ciclos) + ' · ' : ''}Escala de frecuencia 1 (Nunca) a 5 (Siempre) · Generado el ${new Date().toLocaleDateString('es-MX')}</p>

      <div class="evr-dims" style="margin-bottom:16px">
        <div class="evr-dim"><span>Alumnos que evaluaron (aprox.)</span><b>${total.alumnos}</b></div>
        <div class="evr-dim"><span>Profesores evaluados</span><b>${profesores}</b></div>
        <div class="evr-dim"><span>Evaluaciones (profesor-materia)</span><b>${docs.length}</b></div>
        <div class="evr-dim" style="border-left-color:${evrColor(agg.general)}"><span>Promedio general</span><b style="color:${evrColor(agg.general)}">${evrFmt(agg.general)}</b></div>
      </div>

      <div class="evr-caja">
        <h3>Toda la escuela</h3>
        <div id="repEvalRadar">${_repEvalRadarHtml()}</div>
        ${evrDimensiones(agg)}
      </div>

      <div class="evr-caja">
        <h3>Por carrera</h3>
        <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:.88rem" class="rep-tabla">
          <tr style="color:#6A2135;text-align:left">
            <th>Carrera</th><th>Alumnos</th><th>Profesores</th>
            ${agg.dims.map(dm => `<th style="text-align:center">${evrEsc(dm.nombre)}</th>`).join('')}
            <th style="text-align:center">General</th>
          </tr>
          ${filasCarrera}
        </table>
        </div>
      </div>

      <div class="evr-caja">
        <h3>Pregunta por pregunta</h3>
        ${preguntas}
      </div>
    </div>`;

  _repEvalCaja(selector + contenido);
}

// Profesores ordenados por promedio general (empate: más alumnos primero). Sin mínimo.
// Lo usan el ranking y las medallas Top 10 (topProfesores.js).
function _repEvalPorProfesor(docs, nPreg) {
  const porProfe = new Map();
  docs.forEach(d => {
    const k = d.profesorId || d.profesorNombre || '?';
    if (!porProfe.has(k)) porProfe.set(k, []);
    porProfe.get(k).push(d);
  });
  return [...porProfe.entries()].map(([id, pd]) => {
    const t = _repEvalAgregar(pd, nPreg);
    const a = evrAgregar(t);
    const nombres = pd.map(d => d.profesorNombre).filter(Boolean);
    return {
      id,
      nombre: nombres.length ? nombres[nombres.length - 1] : 'Sin nombre',
      carreras: [...new Set(pd.map(d => (_repEvalCarreras[d.carreraId] && _repEvalCarreras[d.carreraId].nombre) || d.carreraId))].sort().join(', '),
      materias: new Set(pd.map(d => d.materiaId)).size,
      alumnos: t.alumnos, evaluaciones: pd.length, a, general: a ? a.general : null
    };
  }).sort((x, y) => (y.general ?? -1) - (x.general ?? -1) || y.alumnos - x.alumnos || x.nombre.localeCompare(y.nombre));
}

function _repEvalRanking(selector, titulo, docs, nPreg) {
  const carrerasConDatos = [...new Set(docs.map(d => d.carreraId))]
    .map(id => ({ id, nombre: (_repEvalCarreras[id] && _repEvalCarreras[id].nombre) || id || 'Sin carrera' }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  if (_repEvalFiltro && !carrerasConDatos.some(c => c.id === _repEvalFiltro)) _repEvalFiltro = '';
  const nombreFiltro = _repEvalFiltro ? carrerasConDatos.find(c => c.id === _repEvalFiltro).nombre : 'Todas las carreras';

  const filtro = `<div style="text-align:center;margin-bottom:12px">
      <label style="font-size:.9rem;color:#555">Carrera:
        <select onchange="filtrarRankingEvaluacion(this.value)" style="padding:6px;border-radius:6px;border:1px solid #ccc">
          <option value="">Todas las carreras</option>
          ${carrerasConDatos.map(c => `<option value="${evrEsc(c.id)}" ${c.id === _repEvalFiltro ? 'selected' : ''}>${evrEsc(c.nombre)}</option>`).join('')}
        </select>
      </label>
    </div>`;

  const ds = _repEvalFiltro ? docs.filter(d => d.carreraId === _repEvalFiltro) : docs;
  const todos = _repEvalPorProfesor(ds, nPreg);
  // Filtro de mínimo (ver REP_EVAL_MIN_RANKING arriba)
  const campoMin = _repEvalCriterio === 'evaluaciones' ? 'evaluaciones' : 'alumnos';
  const lista = todos.filter(p => p[campoMin] >= REP_EVAL_MIN_RANKING);

  const fuera = todos.length - lista.length;
  const txtCriterio = campoMin === 'evaluaciones'
    ? `al menos ${REP_EVAL_MIN_RANKING} evaluaciones`
    : `al menos ${REP_EVAL_MIN_RANKING} alumnos`;
  const btnCrit = (c, txt) => `<button class="evr-btn" ${_repEvalCriterio === c ? 'style="background:#6A2135;color:#fff"' : ''} onclick="criterioRankingEvaluacion('${c}')">${txt}</button>`;
  const criterio = `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-bottom:12px">
      ${btnCrit('alumnos', `Mín. ${REP_EVAL_MIN_RANKING} alumnos`)}
      ${btnCrit('evaluaciones', `Mín. ${REP_EVAL_MIN_RANKING} evaluaciones`)}
    </div>`;

  const dims = INSTRUMENTO.dimensiones.map(d => d.nombre);
  const filas = lista.map((p, i) => `<tr>
      <td style="text-align:center;font-weight:700;color:#6A2135">${i + 1}</td>
      <td><b style="font-size:18px">${evrEsc(p.nombre)}</b>${_repEvalFiltro ? '' : `<br><small style="color:#888">${evrEsc(p.carreras)}</small>`}</td>
      <td style="text-align:center">${p.alumnos}</td>
      <td style="text-align:center">${p.evaluaciones}</td>
      <td style="text-align:center">${p.materias}</td>
      ${(p.a ? p.a.dims : dims.map(() => ({ valor: null }))).map(dm => `<td style="text-align:center;color:${evrColor(dm.valor)};font-weight:600">${evrFmt(dm.valor)}</td>`).join('')}
      <td style="text-align:center"><span class="evr-pill" style="background:${evrColor(p.general)};font-size:.9rem;padding:3px 10px">${p.general == null ? '—' : p.general.toFixed(2)}</span></td>
    </tr>`).join('');

  _repEvalCaja(selector + filtro + criterio + `
    <div id="repEvalContenido">
      <h2 style="color:#6A2135;margin:0 0 2px">Evaluación Docente — Ranking de profesores</h2>
      <p class="evr-nota">${evrEsc(titulo)} · ${evrEsc(nombreFiltro)} · Ordenado por promedio general (1 a 5) · Con ${evrEsc(txtCriterio)} · Generado el ${new Date().toLocaleDateString('es-MX')}</p>
      <p class="evr-nota">Con pocos alumnos un promedio cambia mucho con una sola respuesta: considerar la columna "Alumnos" al comparar.${fuera ? ` ${fuera} profesor${fuera === 1 ? '' : 'es'} con menos de ${evrEsc(txtCriterio.replace('al menos ', ''))} no aparece${fuera === 1 ? '' : 'n'} en el ranking.` : ''}</p>
      <div class="evr-caja">
        <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:.88rem" class="rep-tabla">
          <tr style="color:#6A2135;text-align:left">
            <th style="text-align:center">#</th><th>Profesor</th><th>Alumnos</th><th>Evaluaciones</th><th>Materias</th>
            ${dims.map(n => `<th style="text-align:center">${evrEsc(n)}</th>`).join('')}
            <th style="text-align:center">General</th>
          </tr>
          ${filas || '<tr><td colspan="10" style="text-align:center;color:#888">Sin profesores que cumplan el mínimo.</td></tr>'}
        </table>
        </div>
      </div>
    </div>`);
}

function imprimirReporteEvaluacion() {
  const cont = document.getElementById('repEvalContenido');
  if (!cont) return;
  const v = window.open('', '_blank');
  if (!v) { alert('Permite las ventanas emergentes para imprimir el reporte.'); return; }
  v.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
    <title>Reporte Evaluación Docente</title>
    <style>body{font-family:Arial,sans-serif;margin:24px;color:#333}${EVR_ESTILOS}
      .rep-tabla th,.rep-tabla td{padding:6px;border-bottom:1px solid #eee}
      .evr-caja{box-shadow:none;border:1px solid #ddd;break-inside:avoid}
      .rep-no-print{display:none}
      *{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>
    </head><body>${cont.innerHTML}</body></html>`);
  v.document.close();
  v.focus();
  v.print(); // todo va dentro de la página (sin imágenes externas), se puede imprimir de inmediato
}

// ── Dónde se pinta ──
// Si la página ya trae #repEvalCuerpo (sección "Evaluación Escolar" del coordinador) se pinta
// ahí mismo; si no (admin), se crea la ventana modal.
// Letra más grande que en las demás vistas de resultados (pedido 2026-12-23). Solo en pantalla:
// al imprimir no existe #repEvalCuerpo y se conservan los tamaños normales, para no gastar hojas.
const REP_EVAL_LETRA = `
  #repEvalCuerpo { font-size:17px; }
  #repEvalCuerpo h2 { font-size:1.9rem; }
  #repEvalCuerpo h3 { font-size:1.5rem; }
  #repEvalCuerpo h4 { font-size:1.25rem; }
  #repEvalCuerpo .evr-nota { font-size:1.05rem; color:#666; }
  #repEvalCuerpo .evr-btn { font-size:1.08rem; }
  #repEvalCuerpo .evr-dim span { font-size:1.08rem; }
  #repEvalCuerpo .evr-dim b { font-size:1.8rem; }
  #repEvalCuerpo .evr-fila { font-size:1.08rem; margin:9px 0; }
  #repEvalCuerpo .rep-tabla { font-size:1.08rem !important; }
  #repEvalCuerpo .rep-tabla th { font-size:.95rem; text-transform:none; letter-spacing:0; }
  #repEvalCuerpo .rep-tabla th, #repEvalCuerpo .rep-tabla td { padding:11px 6px; }
  #repEvalCuerpo .rep-tabla small { font-size:.95rem; }
  #repEvalCuerpo .rep-tabla .evr-pill { font-size:1.1rem !important; }
  #repEvalCuerpo label, #repEvalCuerpo select, #repEvalCuerpo input, #repEvalCuerpo details,
  #repEvalRadar button, #repEvalRadar div, #repEvalRadar small, #repEvalRadar p { font-size:1.05rem !important; }
  #repEvalCuerpo .evr-radar { max-width:720px; }
  @media (max-width:600px) {
    #repEvalCuerpo h2 { font-size:1.5rem; }
    #repEvalCuerpo h3 { font-size:1.3rem; }
    #repEvalCuerpo .evr-fila { grid-template-columns:minmax(0,1fr) 56px 34px !important; }
  }`;

function _repEvalCaja(html) {
  if (!document.getElementById('repEvalLetra')) {
    const st = document.createElement('style');
    st.id = 'repEvalLetra';
    st.textContent = REP_EVAL_LETRA;
    document.head.appendChild(st);
  }
  if (!document.getElementById('repEvalCuerpo')) {
    const fondo = document.createElement('div');
    fondo.id = 'repEvalFondo';
    fondo.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99998;overflow:auto;padding:20px 12px';
    fondo.innerHTML = `<div style="background:#f5f5f5;max-width:1180px;margin:0 auto;border-radius:12px;padding:18px;font-family:sans-serif;position:relative">
      <button onclick="document.getElementById('repEvalFondo').remove()" title="Cerrar"
        style="position:absolute;top:10px;right:12px;border:none;background:none;font-size:1.6rem;cursor:pointer;color:#666">×</button>
      <div id="repEvalCuerpo"></div></div>`;
    document.body.appendChild(fondo);
  }
  document.getElementById('repEvalCuerpo').innerHTML = html;
}
