// =============================================================================
// Evaluación Docente — Reporte general (panel admin)
// =============================================================================
// Resultados de TODA la escuela, sin detalle por profesor: promedio general, radar,
// 4 áreas, pregunta por pregunta y comparación por carrera. Para informes a dirección.
// Lee evaluacionesDocentes directamente (el admin es superadmin en las reglas):
//   "Ciclo actual" = solo las evaluaciones del ciclo vigente de cada carrera
//   "Histórico"    = todas las evaluaciones de esta versión de la encuesta (más lento)
// Dibujo compartido: /evaluacion/resultados.js · preguntas: /evaluacion/preguntas.js
// En memoria durante la sesión: cambiar de vista no vuelve a leer.
// =============================================================================

const _repEvalCache = {};        // 'actual' | 'historico' → { docs, ciclosVigentes }
let _repEvalCarreras = null;     // carreraId → { nombre, ciclo }

async function abrirReporteEvaluacion(modo = 'actual') {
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
      <button class="evr-btn" onclick="imprimirReporteEvaluacion()">Imprimir / PDF</button>
    </div>`;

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
