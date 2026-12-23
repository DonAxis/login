// =============================================================================
// Medallas Top 10 de profesores — SOLO admin (botón "Medallas Top 10" del reporte)
// =============================================================================
// Se premia por FECHAS, no por ciclo: así participan semestres, cuatrimestres y trimestres
// aunque su carrera ya haya cambiado de periodo. Ningún ciclo se parte: cada carrera+ciclo
// cuenta COMPLETO en la premiación donde cayó su primera evaluación, aunque las demás
// llegaran después de "Hasta" (ver _topCiclosCompletos). Mismo cálculo del ranking, toda la escuela,
// mínimo REP_EVAL_MIN_RANKING alumnos. Cada premiación se suma a las anteriores; volver a
// publicar las mismas fechas reemplaza solo esa. Guarda en config/topProfesores
// (formato en /evaluacion/medallas.js). Necesita reporteEvaluacion.js y medallas.js.
// =============================================================================

const TOP_LUGARES = 10;
let _topRango = null;   // { desde: 'YYYY-MM', hasta: 'YYYY-MM' }
let _topLista = null;   // resultado en pantalla: { clave, lugares: [...] }

const _topMes = (mes, suma) => {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(a, m - 1 + suma, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const _topMesValido = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

// Deja solo los ciclos cuya primera evaluación cae entre desde y hasta, con todas sus evaluaciones
function _topCiclosCompletos(docs, desde, hasta) {
  const ciclos = new Map();
  docs.forEach(d => {
    const k = `${d.carreraId}|${d.ciclo}`;
    if (!ciclos.has(k)) ciclos.set(k, { carreraId: d.carreraId, ciclo: String(d.ciclo), inicio: d.fecha, docs: [] });
    const c = ciclos.get(k);
    if (d.fecha < c.inicio) c.inicio = d.fecha;
    c.docs.push(d);
  });
  return [...ciclos.values()].filter(c => c.inicio.slice(0, 7) >= desde && c.inicio.slice(0, 7) <= hasta);
}

async function abrirTopProfesores() {
  evrEstilos();
  _repEvalCaja('<p style="text-align:center;color:#888">Cargando medallas…</p>');
  const datos = await medCargar(true);
  if (!_topRango) {
    const hoy = new Date();
    const hasta = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
    // Sigue donde terminó la última premiación; si no hay, los últimos 6 meses
    const ultima = Object.keys(datos.premiaciones || {}).map(k => k.split('_')[1]).sort().pop();
    const sigue = ultima ? _topMes(ultima, 1) : _topMes(hasta, -6);
    _topRango = { desde: sigue <= hasta ? sigue : hasta, hasta };
  }
  _topPintar(datos);
}

function _topPintar(datos) {
  const publicadas = Object.entries(datos.premiaciones || {}).sort((a, b) => b[0].localeCompare(a[0]));
  _topLista = null;
  _repEvalCaja(`
    <div style="text-align:center;margin-bottom:14px"><button class="evr-btn" onclick="abrirReporteEvaluacion()">‹ Volver al reporte</button></div>
    <h2 style="color:#6A2135;margin:0 0 2px">Medallas Top 10</h2>
    <p class="evr-nota">Participan todas las carreras; mínimo ${REP_EVAL_MIN_RANKING} alumnos por profesor.
      Cada ciclo cuenta completo en las fechas en que empezó a evaluarse: no se parte ni se repite en la siguiente.
      Al publicar, los coordinadores ven la medalla junto al nombre del profesor (sin la lista ni las calificaciones).</p>
    <div class="evr-caja">
      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end;justify-content:center">
        <label>Desde<br><input type="month" id="topDesde" value="${_topRango.desde}" style="padding:8px;border:1px solid #ccc;border-radius:6px"></label>
        <label>Hasta<br><input type="month" id="topHasta" value="${_topRango.hasta}" style="padding:8px;border:1px solid #ccc;border-radius:6px"></label>
        <button class="evr-btn" onclick="calcularTopProfesores()">Ver Top 10</button>
      </div>
      <div id="topResultado" style="margin-top:14px"></div>
    </div>
    <div class="evr-caja">
      <h3>Publicadas (${publicadas.length})</h3>
      ${publicadas.length ? publicadas.map(([k, p]) => `
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid #eee">
          <b style="flex:1;min-width:130px">${evrEsc(medFechas(k))}</b>
          <small style="color:#888">${(p.lugares || []).length} profesores · publicada el ${evrEsc(p.publicado || '')}</small>
          <button class="evr-btn" onclick="verTopPublicado('${evrEsc(k)}', this)">Ver</button>
          <button class="evr-btn" onclick="quitarTopProfesores('${evrEsc(k)}')">Quitar</button>
          <div style="flex-basis:100%" data-top="${evrEsc(k)}"></div>
        </div>`).join('') : '<p class="evr-nota">Todavía no hay ninguna.</p>'}
    </div>`);
}

async function calcularTopProfesores() {
  const cont = document.getElementById('topResultado');
  const desde = document.getElementById('topDesde').value, hasta = document.getElementById('topHasta').value;
  _topLista = null;
  if (!_topMesValido(desde) || !_topMesValido(hasta) || desde > hasta) {
    cont.innerHTML = '<p style="color:#c62828;text-align:center">Revisa las fechas (año y mes): "Desde" no puede ser después de "Hasta".</p>';
    return;
  }
  _topRango = { desde, hasta };
  cont.innerHTML = '<p style="text-align:center;color:#888">Calculando…</p>';
  try {
    await _repEvalCargarCarreras();
    const nPreg = INSTRUMENTO.dimensiones.reduce((s, d) => s + d.preguntas.length, 0);
    // 6 meses extra a cada lado para ver los ciclos enteros
    const snap = await db.collection('evaluacionesDocentes')
      .where('fecha', '>=', `${_topMes(desde, -6)}-01`).where('fecha', '<=', `${_topMes(hasta, 6)}-31`).get();
    const validos = snap.docs.map(d => d.data()).filter(d => d.profesorId && d.version === INSTRUMENTO.version &&
      Array.isArray(d.respuestas) && d.respuestas.length === nPreg);
    const ciclos = _topCiclosCompletos(validos, desde, hasta);
    const docs = ciclos.flatMap(c => c.docs);
    const carrera = id => _repEvalCarreras[id] || { nombre: id, ciclo: '' };
    const abiertos = ciclos.filter(c => carrera(c.carreraId).ciclo === c.ciclo);
    const nombresCiclos = l => l.map(c => `${evrEsc(carrera(c.carreraId).nombre)} (${evrEsc(c.ciclo)})`).sort().join(', ');
    const orden = _repEvalPorProfesor(docs, nPreg).filter(p => p.alumnos >= REP_EVAL_MIN_RANKING && p.general != null);
    const top = orden.slice(0, TOP_LUGARES);
    if (!top.length) {
      cont.innerHTML = '<p style="text-align:center;color:#888">No hay profesores con evaluaciones suficientes en esas fechas.</p>';
      return;
    }
    // Empate exacto (mismo promedio y mismos alumnos) entre medallas distintas: se avisa
    const empates = orden.slice(0, TOP_LUGARES + 1).filter((p, i, a) => i > 0 &&
      Math.abs(p.general - a[i - 1].general) < 1e-9 && p.alumnos === a[i - 1].alumnos &&
      (i >= TOP_LUGARES || medNivel(i).num !== medNivel(i + 1).num));
    _topLista = { clave: `${desde}_${hasta}`, lugares: top.map(p => p.id) };
    cont.innerHTML = `
      <div style="overflow-x:auto"><table class="rep-tabla" style="width:100%;border-collapse:collapse;font-size:.9rem">
        <tr style="color:#6A2135;text-align:left"><th>Medalla</th><th>Profesor</th><th style="text-align:center">Alumnos</th><th style="text-align:center">General</th></tr>
        ${top.map((p, i) => `<tr>
          <td>${medInsignia({ clave: _topLista.clave, lugar: i + 1 })}</td>
          <td><b style="font-size:16px">${i + 1}. ${evrEsc(p.nombre)}</b><br><small style="color:#888">${evrEsc(p.carreras)}</small></td>
          <td style="text-align:center">${p.alumnos}</td>
          <td style="text-align:center"><span class="evr-pill" style="background:${evrColor(p.general)};font-size:.9rem;padding:3px 10px">${p.general.toFixed(2)}</span></td>
        </tr>`).join('')}
      </table></div>
      ${empates.length ? `<p class="evr-nota"><b>Hay empate exacto</b> (mismo promedio y mismos alumnos) que cambia de medalla o deja a alguien fuera:
        ${empates.map(p => evrEsc(p.nombre)).join(', ')}. Se ordenó por nombre.</p>` : ''}
      <details style="margin-top:10px;font-size:.88rem;color:#555"><summary style="cursor:pointer">Ciclos que cuentan (${ciclos.length})</summary>${nombresCiclos(ciclos)}</details>
      ${abiertos.length ? `<p class="evr-nota"><b>${abiertos.length === 1 ? '1 ciclo sigue en curso' : `${abiertos.length} ciclos siguen en curso`}</b> y todavía puede recibir evaluaciones:
        ${nombresCiclos(abiertos)}. Si publicas ahora, vuelve a publicar estas mismas fechas cuando cierren para incluirlas.</p>` : ''}
      <div style="text-align:center;margin-top:12px">
        <button class="evr-btn" id="topPublicar" style="background:#6A2135;color:#fff" onclick="publicarTopProfesores()">Publicar Top ${top.length} · ${medFechas(_topLista.clave)}</button>
      </div>`;
  } catch (e) {
    console.error('Top profesores:', e);
    cont.innerHTML = `<p style="color:#c62828;text-align:center">No se pudo calcular: ${evrEsc(e.message)}</p>`;
  }
}

async function publicarTopProfesores() {
  if (!_topLista) return;
  const { clave, lugares } = _topLista;
  const btn = document.getElementById('topPublicar');
  btn.disabled = true;
  try {
    const previas = Object.keys((await medCargar(true)).premiaciones || {});
    const [d, h] = clave.split('_');
    const enciman = previas.filter(k => { const [a, b] = k.split('_'); return k !== clave && a <= h && d <= b; });
    const aviso = [
      `¿Publicar las medallas de ${medFechas(clave)}?`,
      previas.includes(clave) ? 'Ya hay una publicada con estas fechas: se va a reemplazar.' : '',
      enciman.length ? `Ojo: comparte meses con ${enciman.map(medFechas).join(', ')}. Los ciclos que empezaron a evaluarse en esos meses contarían dos veces.` : '',
      'Los coordinadores las verán de inmediato.'
    ].filter(Boolean).join('\n\n');
    if (!confirm(aviso)) { btn.disabled = false; return; }
    await db.collection('config').doc('topProfesores').set({
      premiaciones: { [clave]: { lugares, publicado: new Date().toLocaleDateString('es-MX') } }
    }, { merge: true });
    _topRango = null;
    await abrirTopProfesores();
    alert('Medallas publicadas.');
  } catch (e) {
    console.error('Publicar top:', e);
    btn.disabled = false;
    alert('No se pudo publicar: ' + e.message);
  }
}

async function quitarTopProfesores(clave) {
  if (!confirm(`¿Quitar las medallas de ${medFechas(clave)}?\n\nLos coordinadores dejarán de verlas. Las evaluaciones no se borran.`)) return;
  try {
    await db.collection('config').doc('topProfesores').update({
      [`premiaciones.${clave}`]: firebase.firestore.FieldValue.delete()
    });
    await abrirTopProfesores();
  } catch (e) {
    alert('No se pudo quitar: ' + e.message);
  }
}

// Los nombres no se guardan: se leen de usuarios solo al presionar "Ver"
async function verTopPublicado(clave, btn) {
  const cont = document.querySelector(`[data-top="${clave}"]`);
  if (cont.innerHTML) { cont.innerHTML = ''; return; }
  btn.disabled = true;
  try {
    const lugares = ((await medCargar()).premiaciones || {})[clave].lugares;
    const docs = await Promise.all(lugares.map(id => db.collection('usuarios').doc(id).get()));
    cont.innerHTML = docs.map((d, i) => `<div style="display:flex;gap:10px;align-items:center;padding:4px 0">
      ${medCopa(i + 1, 30)} <span>${i + 1}. ${evrEsc(d.exists ? d.data().nombre : 'Profesor eliminado')}</span></div>`).join('');
  } catch (e) {
    cont.innerHTML = `<small style="color:#c62828">No se pudo leer: ${evrEsc(e.message)}</small>`;
  }
  btn.disabled = false;
}
