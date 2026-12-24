// =============================================================================
// Medallas Top 10 — cálculo y publicación AUTOMÁTICA (admin y coordinador)
// =============================================================================
// Nadie tiene que acordarse: a partir de la fecha de corte, el primer coordinador (o admin)
// que abre Evaluación Docente calcula y guarda la premiación por detrás:
//   · FIJA (premiaciones): una vez por semestre, en la fecha de corte.
//   · PROVISIONAL (provisional): la del semestre en curso, la recalcula el primero que entra
//     cada día (lee todas las evaluaciones del semestre: por eso no se hace en cada entrada).
//   enero–junio     → se publica desde el 1 de agosto
//   julio–diciembre → se publica desde el 1 de febrero
// (un mes después de terminar, para que entren las evaluaciones tardías)
// La automática lleva final: true y ya no se recalcula. Una publicada a mano antes del corte
// con las mismas fechas se actualiza sola. Formato del documento: /evaluacion/medallas.js.
// =============================================================================

const TOP_LUGARES = 10;
const TOP_PRIMERA = '2026-06_2026-12';   // la primera incluye junio (las evaluaciones empezaron en dic-2026)

const _topMes = (mes, suma) => {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(a, m - 1 + suma, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

// Premiación que ya debería estar publicada hoy, o null
function topClaveVencida(hoy = new Date()) {
  const a = hoy.getFullYear(), m = hoy.getMonth() + 1;
  const clave = m >= 8 ? `${a}-01_${a}-06` : m >= 2 ? `${a - 1}-07_${a - 1}-12` : `${a - 1}-01_${a - 1}-06`;
  if (clave === '2026-07_2026-12') return TOP_PRIMERA;
  return clave > TOP_PRIMERA ? clave : null;
}

// Premiación que sigue: la que se publicará sola en el próximo corte
function topClaveSiguiente(hoy = new Date()) {
  const a = hoy.getFullYear(), m = hoy.getMonth() + 1;
  const clave = m >= 8 ? `${a}-07_${a}-12` : m >= 2 ? `${a}-01_${a}-06` : `${a - 1}-07_${a - 1}-12`;
  return clave === '2026-07_2026-12' ? TOP_PRIMERA : clave;
}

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

// { ciclos, orden }: orden = profesores con el mínimo de alumnos, del mejor al peor
async function topCalcular(desde, hasta) {
  await _repEvalCargarCarreras();
  const nPreg = INSTRUMENTO.dimensiones.reduce((s, d) => s + d.preguntas.length, 0);
  // 6 meses extra a cada lado para ver los ciclos enteros
  const snap = await db.collection('evaluacionesDocentes')
    .where('fecha', '>=', `${_topMes(desde, -6)}-01`).where('fecha', '<=', `${_topMes(hasta, 6)}-31`).get();
  const validos = snap.docs.map(d => d.data()).filter(d => d.profesorId && d.version === INSTRUMENTO.version &&
    Array.isArray(d.respuestas) && d.respuestas.length === nPreg);
  const ciclos = _topCiclosCompletos(validos, desde, hasta);
  const orden = _repEvalPorProfesor(ciclos.flatMap(c => c.docs), nPreg)
    .filter(p => p.alumnos >= REP_EVAL_MIN_RANKING && p.general != null);
  return { ciclos, orden };
}

function topGuardar(clave, premiacion) {
  return db.collection('config').doc('topProfesores').set({
    premiaciones: { [clave]: { publicado: new Date().toLocaleDateString('es-MX'), ...premiacion } }
  }, { merge: true });
}

// Pone al día la premiación fija vencida y la provisional de hoy. true = guardó algo.
// Si falla no molesta a nadie: lo vuelve a intentar quien abra la sección después.
let _topRevisado = false;
async function topPublicarPendiente(datos) {
  if (_topRevisado) return false;
  const hoy = new Date();
  const dia = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  const vencida = topClaveVencida(hoy), actual = topClaveSiguiente(hoy);
  const faltaFija = d => !!vencida && !(((d.premiaciones || {})[vencida] || {}).final);
  const faltaProv = d => !d.provisional || d.provisional.dia !== dia || d.provisional.clave !== actual;
  if (!faltaFija(datos) && !faltaProv(datos)) return false;
  _topRevisado = true;
  try {
    // Lectura fresca: medCargar devuelve vacío cuando falla y no hay que publicar encima
    const ref = db.collection('config').doc('topProfesores');
    const doc = await ref.get();
    const d = doc.exists ? doc.data() : {};
    const top = async clave => (await topCalcular(...clave.split('_'))).orden.slice(0, TOP_LUGARES).map(p => p.id);
    if (faltaFija(d)) await topGuardar(vencida, { lugares: await top(vencida), final: true });
    if (faltaProv(d)) await ref.set({ provisional: { clave: actual, lugares: await top(actual), dia } }, { merge: true });
    return true;
  } catch (e) {
    console.warn('Medallas automáticas:', e.message);
    _topRevisado = false;
    return false;
  }
}
