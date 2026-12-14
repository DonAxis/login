// =============================================================================
// Evaluación Docente — Reporte general (panel admin)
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

async function _repEvalLeer(modo) {
  if (_repEvalCache[modo]) return _repEvalCache[modo];

  if (!_repEvalCarreras) {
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
  const filasCarrera = [...porCarrera.entries()]
    .map(([id, ds]) => {
      const t = _repEvalAgregar(ds, nPreg);
      return { nombre: (_repEvalCarreras[id] && _repEvalCarreras[id].nombre) || id || 'Sin carrera', t, a: evrAgregar(t),
               profes: new Set(ds.map(d => d.profesorId)).size };
    })
    .sort((x, y) => x.nombre.localeCompare(y.nombre))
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
        ${evrRadar(agg)}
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

// Profesores ordenados por promedio general (empate: más alumnos primero)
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
  const porProfe = new Map();
  ds.forEach(d => {
    const k = d.profesorId || d.profesorNombre || '?';
    if (!porProfe.has(k)) porProfe.set(k, []);
    porProfe.get(k).push(d);
  });

  const lista = [...porProfe.values()].map(pd => {
    const t = _repEvalAgregar(pd, nPreg);
    const a = evrAgregar(t);
    const nombres = pd.map(d => d.profesorNombre).filter(Boolean);
    return {
      nombre: nombres.length ? nombres[nombres.length - 1] : 'Sin nombre',
      carreras: [...new Set(pd.map(d => (_repEvalCarreras[d.carreraId] && _repEvalCarreras[d.carreraId].nombre) || d.carreraId))].sort().join(', '),
      materias: new Set(pd.map(d => d.materiaId)).size,
      alumnos: t.alumnos, a, general: a ? a.general : null
    };
  }).sort((x, y) => (y.general ?? -1) - (x.general ?? -1) || y.alumnos - x.alumnos || x.nombre.localeCompare(y.nombre));

  const dims = INSTRUMENTO.dimensiones.map(d => d.nombre);
  const filas = lista.map((p, i) => `<tr>
      <td style="text-align:center;font-weight:700;color:#6A2135">${i + 1}</td>
      <td>${evrEsc(p.nombre)}${_repEvalFiltro ? '' : `<br><small style="color:#888">${evrEsc(p.carreras)}</small>`}</td>
      <td style="text-align:center">${p.alumnos}</td>
      <td style="text-align:center">${p.materias}</td>
      ${(p.a ? p.a.dims : dims.map(() => ({ valor: null }))).map(dm => `<td style="text-align:center;color:${evrColor(dm.valor)};font-weight:600">${evrFmt(dm.valor)}</td>`).join('')}
      <td style="text-align:center"><span class="evr-pill" style="background:${evrColor(p.general)};font-size:.9rem;padding:3px 10px">${p.general == null ? '—' : p.general.toFixed(2)}</span></td>
    </tr>`).join('');

  _repEvalCaja(selector + filtro + `
    <div id="repEvalContenido">
      <h2 style="color:#6A2135;margin:0 0 2px">Evaluación Docente — Ranking de profesores</h2>
      <p class="evr-nota">${evrEsc(titulo)} · ${evrEsc(nombreFiltro)} · Ordenado por promedio general (1 a 5) · Generado el ${new Date().toLocaleDateString('es-MX')}</p>
      <p class="evr-nota">Con pocos alumnos un promedio cambia mucho con una sola respuesta: considerar la columna "Alumnos" al comparar.</p>
      <div class="evr-caja">
        <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:.88rem" class="rep-tabla">
          <tr style="color:#6A2135;text-align:left">
            <th style="text-align:center">#</th><th>Profesor</th><th>Alumnos</th><th>Materias</th>
            ${dims.map(n => `<th style="text-align:center">${evrEsc(n)}</th>`).join('')}
            <th style="text-align:center">General</th>
          </tr>
          ${filas || '<tr><td colspan="9" style="text-align:center;color:#888">Sin evaluaciones.</td></tr>'}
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
      *{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>
    </head><body>${cont.innerHTML}</body></html>`);
  v.document.close();
  v.focus();
  v.print(); // todo va dentro de la página (sin imágenes externas), se puede imprimir de inmediato
}

// ── Ventana a pantalla completa ──
function _repEvalCaja(html) {
  let fondo = document.getElementById('repEvalFondo');
  if (!fondo) {
    fondo = document.createElement('div');
    fondo.id = 'repEvalFondo';
    fondo.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99998;overflow:auto;padding:20px 12px';
    fondo.innerHTML = `<div style="background:#f5f5f5;max-width:1000px;margin:0 auto;border-radius:12px;padding:18px;font-family:sans-serif;position:relative">
      <button onclick="document.getElementById('repEvalFondo').remove()" title="Cerrar"
        style="position:absolute;top:10px;right:12px;border:none;background:none;font-size:1.6rem;cursor:pointer;color:#666">×</button>
      <div id="repEvalCuerpo"></div></div>`;
    document.body.appendChild(fondo);
  }
  document.getElementById('repEvalCuerpo').innerHTML = html;
}
