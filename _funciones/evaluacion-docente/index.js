// =============================================================================
// evaluacion-docente — "Ventanilla" de la evaluación de profesores
// =============================================================================
// Corre en Google Cloud Run functions, igual que consultar-boleta.
// La página /evaluacion/ NO usa Firebase: todo pasa por aquí.
//
// Acciones (POST, cuerpo JSON enviado como texto plano):
//
//   { accion: 'materias', matricula, email }
//     → verifica al alumno y devuelve sus pares profesor+materia del ciclo actual
//       { estado: 'ok', nombre, ciclo, pares: [{ clave, profesor, materia }] }
//
//   { accion: 'enviar', matricula, email, version, evaluaciones: [
//       { clave, respuestas: [24 números 0–5], comentario } ] }
//     → guarda las respuestas SIN ningún dato del alumno y, aparte, una marca
//       de "ya evaluó" que NO apunta a las respuestas.
//
//   { accion: 'profesor', idToken }
//     → el profesor (con su sesión de Firebase) ve SUS resultados ya calculados:
//       { estado: 'ok', min, general: Resumen, actual: Resumen, ciclos: [...],
//         comentarios?: [texto, ...] }   ← solo si comentariosProfesor está encendido
//
//   { accion: 'resultadosCarrera', matricula, email }
//     → el alumno ve el resultado general de los profesores de su carrera.
//       Apagado salvo config/evaluacionDocente.resultadosAlumnos === true.
//       { estado: 'ok', min, carrera: Resumen, profesores: [{ nombre, ...Resumen }] }
//
//   Resumen = { alumnos, suma[24], cuenta[24] }  (sumas por pregunta, sin N/A)
//           | { alumnos, pocas: true }           (menos de "min" alumnos: no se muestra)
//   Nunca se devuelven materias, grupos ni respuestas individuales. Comentarios: solo al
//   PROFESOR dueño y solo si se enciende comentariosProfesor (ver Ajustes); van sueltos,
//   mezclados al azar, sin materia, grupo, ciclo, fecha ni nada del alumno (siguen anónimos).
//
// Ajustes sin volver a publicar: documento config/evaluacionDocente en Firestore
//   minAlumnos: número (por defecto 1 = sin mínimo, decisión 2026-12-10: hay grupos de 2 alumnos) · resultadosAlumnos: true/false (por defecto false)
//   comentariosProfesor (2026-12-16, pendiente de aprobación de autoridades):
//     ausente / false → APAGADO (el profesor no ve comentarios; así está hoy)
//     'cerrados'      → ve los comentarios de ciclos YA CERRADOS (recomendado: evita
//                       represalias mientras todavía califica ese ciclo)
//     'todos'         → ve también los del ciclo actual
//   Se cambia desde la consola de Firebase (también en el celular): Firestore →
//   config → evaluacionDocente → agregar campo comentariosProfesor (tipo string).
//
// Estados: 'ok' | 'no_encontrado' | 'inactivo' | 'sin_materias' | 'ya_evaluo'
//          | 'no_disponible' | 'sin_ciclo' | 'cerrada' | 'datos_invalidos' | 'error'
//          | 'sin_sesion' (profesor) | 'resultados_cerrados' (alumno)
//
// Cuándo se abre: para cada alumno, en cuanto CUALQUIERA de sus profesores del
// ciclo capturó su 2º parcial (o el 1º en carreras de un solo parcial: maestrías,
// numeroParciales === 1). Entonces evalúa a todos sus profesores de una vez.
// Al cambiar de periodo los parciales del ciclo nuevo están vacíos → se cierra sola.
//
// Colecciones que escribe (las reglas de Firestore no las abren a nadie;
// esta función usa la cuenta de servicio y no pasa por las reglas):
//   evaluacionesDocentes/{autoId}         ← respuestas anónimas, una por profesor+materia
//   evaluacionesHechas/{alumnoId}_{ciclo} ← solo la marca; impide evaluar dos veces
// =============================================================================

const functions = require('@google-cloud/functions-framework');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

const ORIGENES_PERMITIDOS = [
  'https://ilbcontrol.mx',
  'https://www.ilbcontrol.mx',
  'http://localhost:8000'
];

// ── Ajustes ──
const VENTANA_ABIERTA = true;      // más adelante: abrir/cerrar por fechas
const VERSION_INSTRUMENTO = 2;     // subir si cambian las preguntas (los datos viejos siguen distinguibles). v2 = 2026-12-11
const NUM_PREGUNTAS = 24;            // igual que evaluacion/preguntas.js
const MAX_COMENTARIO = 600;

functions.http('evaluacionDocente', async (req, res) => {
  // ── CORS: solo nuestro sitio ──
  const origen = req.get('Origin');
  if (ORIGENES_PERMITIDOS.includes(origen)) {
    res.set('Access-Control-Allow-Origin', origen);
    res.set('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Max-Age', '3600');
    return res.status(204).send('');
  }
  if (req.method !== 'POST') return res.status(405).json({ estado: 'error' });

  try {
    let cuerpo = req.body;
    if (Buffer.isBuffer(cuerpo)) cuerpo = cuerpo.toString('utf8');
    if (typeof cuerpo === 'string') {
      try { cuerpo = JSON.parse(cuerpo); } catch (e) { cuerpo = {}; }
    }
    cuerpo = cuerpo || {};

    if (!['materias', 'enviar', 'profesor', 'resultadosCarrera'].includes(cuerpo.accion)) {
      return res.status(400).json({ estado: 'datos_invalidos' });
    }

    // ── Resultados del profesor (identificado con su sesión de Firebase) ──
    if (cuerpo.accion === 'profesor') {
      let uid;
      try {
        uid = (await admin.auth().verifyIdToken(String(cuerpo.idToken || ''))).uid;
      } catch (e) {
        return res.status(200).json({ estado: 'sin_sesion' });
      }
      return res.status(200).json(await resultadosProfesor(uid));
    }

    if (!VENTANA_ABIERTA && cuerpo.accion !== 'resultadosCarrera') return res.status(200).json({ estado: 'cerrada' });

    const matricula = String(cuerpo.matricula || '').trim();
    const email = String(cuerpo.email || '').trim().toLowerCase();
    if (!matricula || !email || matricula.length > 40 || email.length > 120) {
      return res.status(400).json({ estado: 'datos_invalidos' });
    }

    // ── 1. Verificar alumno (misma consulta que la boleta) ──
    const snap = await db.collection('usuarios')
      .where('rol', '==', 'alumno')
      .where('matricula', '==', matricula)
      .where('email', '==', email)
      .limit(1)
      .get();
    if (snap.empty) return res.status(200).json({ estado: 'no_encontrado' });

    const docAlumno = snap.docs[0];
    const a = docAlumno.data();
    if (a.activo === false) return res.status(200).json({ estado: 'inactivo' });

    if (cuerpo.accion === 'resultadosCarrera') {
      return res.status(200).json(await resultadosCarrera(a.carreraId));
    }

    // ── 2. Ciclo actual de su carrera + pares profesor/materia ──
    const [periodo, pares] = await Promise.all([
      leerCiclo(a.carreraId),
      a.tipoAlumno === 'especial' ? paresEspecial(docAlumno.id) : paresNormal(a.codigoGrupo)
    ]);

    // Sin ciclo configurado todos los ciclos contarían como uno solo: no se permite
    if (!periodo) return res.status(200).json({ estado: 'sin_ciclo' });
    const ciclo = periodo.ciclo;
    pares.forEach(p => { if (!p.carreraId) p.carreraId = a.carreraId || null; });

    const marcaRef = db.collection('evaluacionesHechas').doc(`${docAlumno.id}_${ciclo}`);

    if (cuerpo.accion === 'materias') {
      if (pares.length === 0) return res.status(200).json({ estado: 'sin_materias' });
      const marca = await marcaRef.get();
      if (marca.exists) return res.status(200).json({ estado: 'ya_evaluo', ciclo });
      if (!(await evaluacionHabilitada(docAlumno.id, pares, periodo.inicio))) {
        return res.status(200).json({ estado: 'no_disponible', ciclo });
      }
      return res.status(200).json({
        estado: 'ok',
        nombre: primerNombre(a.nombre),
        ciclo,
        pares: pares.map(p => ({ clave: p.clave, profesor: p.profesorNombre, materia: p.materiaNombre }))
      });
    }

    if (cuerpo.accion === 'enviar') {
      if (pares.length === 0) return res.status(200).json({ estado: 'sin_materias' });

      // Validar: exactamente una evaluación completa por cada par del alumno
      const lista = Array.isArray(cuerpo.evaluaciones) ? cuerpo.evaluaciones : [];
      const porClave = new Map();
      for (const ev of lista) {
        if (!ev || typeof ev.clave !== 'string' || porClave.has(ev.clave)) {
          return res.status(400).json({ estado: 'datos_invalidos' });
        }
        porClave.set(ev.clave, ev);
      }
      if (porClave.size !== pares.length || !pares.every(p => porClave.has(p.clave))) {
        return res.status(400).json({ estado: 'datos_invalidos' });
      }
      if (!(await evaluacionHabilitada(docAlumno.id, pares, periodo.inicio))) {
        return res.status(200).json({ estado: 'no_disponible', ciclo });
      }

      const fecha = fechaMexico(); // solo el día, sin hora (dificulta cruzar respuestas con la marca)
      const lote = db.batch();

      // La marca va primero: si ya existe, el lote completo falla y no se guarda nada
      lote.create(marcaRef, { ciclo, carreraId: a.carreraId || null, fecha });

      const guardadas = [];
      for (const p of pares) {
        const ev = porClave.get(p.clave);
        const respuestas = ev.respuestas;
        if (!Array.isArray(respuestas) || respuestas.length !== NUM_PREGUNTAS ||
            !respuestas.every(r => Number.isInteger(r) && r >= 0 && r <= 5)) {
          return res.status(400).json({ estado: 'datos_invalidos' });
        }
        const comentario = String(ev.comentario || '').trim().slice(0, MAX_COMENTARIO);

        const evaluacion = {
          version: VERSION_INSTRUMENTO,
          ciclo,
          carreraId: p.carreraId,
          codigoGrupo: p.codigoGrupo || null,
          profesorId: p.profesorId,
          profesorNombre: p.profesorNombre,
          materiaId: p.materiaId,
          materiaNombre: p.materiaNombre,
          respuestas,               // 1–5 = escala Likert, 0 = "No aplica"
          comentario: comentario || null,
          fecha
        };
        lote.set(db.collection('evaluacionesDocentes').doc(), evaluacion);
        guardadas.push(evaluacion);
      }
      // Resúmenes para ver resultados rápido (mismo lote: o se guarda todo o nada)
      agregarIncrementos(lote, guardadas);

      try {
        await lote.commit();
      } catch (e) {
        if (e && (e.code === 6 || /ALREADY_EXISTS/i.test(e.message || ''))) {
          return res.status(200).json({ estado: 'ya_evaluo', ciclo });
        }
        throw e;
      }
      return res.status(200).json({ estado: 'ok', ciclo });
    }

    return res.status(400).json({ estado: 'datos_invalidos' });

  } catch (error) {
    console.error('evaluacionDocente error:', error && error.message);
    return res.status(500).json({ estado: 'error' });
  }
});

// ── Resultados ya calculados (profesor y alumnos) ──
//
// Para que ver resultados tarde lo mismo aunque pasen años, NO se leen todas las
// evaluaciones cada vez: hay un documento de RESUMEN por profesor y otro por carrera
// que se actualizan al enviar cada evaluación (en el mismo lote). Ver = 1 lectura.
//   resumenesProfesor/{profesorId}_v{VERSION}
//     { construido, porCiclo: { "ciclo|carreraId": { suma:{q0..q23}, cuenta:{q0..q23} } },
//       conteos: { "ciclo|carreraId|grupo|materiaId": respuestas } }
//   resumenesCarrera/{carreraId}_v{VERSION}
//     { construido, porProfesor: { profesorId: { nombre, suma, cuenta } },
//       conteos: { "profesorId|ciclo|grupo|materiaId": respuestas } }
// Si un resumen no existe o no está "construido" (datos anteriores, o se borró a
// propósito), se arma una vez desde evaluacionesDocentes y se guarda.
// Las evaluaciones originales siguen completas: el resumen se puede borrar y se rehace.
// Nadie lee estas colecciones salvo esta función (reglas: solo superadmin).

const INC = n => admin.firestore.FieldValue.increment(n);
const refResProf = id => db.collection('resumenesProfesor').doc(`${id}_v${VERSION_INSTRUMENTO}`);
const refResCarr = id => db.collection('resumenesCarrera').doc(`${id}_v${VERSION_INSTRUMENTO}`);

async function leerAjustes() {
  const doc = await db.collection('config').doc('evaluacionDocente').get();
  const d = doc.exists ? doc.data() : {};
  const min = Number.isInteger(d.minAlumnos) && d.minAlumnos >= 1 ? d.minAlumnos : 1;
  // Comentarios para el profesor: solo 'cerrados' o 'todos'; cualquier otro valor = apagado
  const comentariosProfesor = ['cerrados', 'todos'].includes(d.comentariosProfesor) ? d.comentariosProfesor : null;
  return { min, resultadosAlumnos: d.resultadosAlumnos === true, comentariosProfesor };
}

function docsValidos(snap) {
  return snap.docs.map(d => d.data()).filter(d =>
    d.version === VERSION_INSTRUMENTO && Array.isArray(d.respuestas) && d.respuestas.length === NUM_PREGUNTAS);
}

// Suma las respuestas 1–5 de una evaluación en { suma:{qi}, cuenta:{qi} } (N/A no cuenta).
// "op" decide si se guardan números o incrementos de Firestore.
function acumular(destino, respuestas, op = (actual, n) => (actual || 0) + n) {
  destino.suma = destino.suma || {};
  destino.cuenta = destino.cuenta || {};
  respuestas.forEach((r, i) => {
    if (r >= 1 && r <= 5) {
      destino.suma['q' + i] = op(destino.suma['q' + i], r);
      destino.cuenta['q' + i] = op(destino.cuenta['q' + i], 1);
    }
  });
  return destino;
}

// Al enviar: incrementos para los resúmenes (un solo set por documento)
function agregarIncrementos(lote, evaluaciones) {
  const porProf = new Map(), porCarr = new Map();
  for (const e of evaluaciones) {
    if (!porProf.has(e.profesorId)) porProf.set(e.profesorId, { porCiclo: {}, conteos: {} });
    const rp = porProf.get(e.profesorId);
    const kc = `${e.ciclo}|${e.carreraId || ''}`;
    rp.porCiclo[kc] = acumular(rp.porCiclo[kc] || {}, e.respuestas);
    const kn = `${kc}|${e.codigoGrupo || ''}|${e.materiaId}`;
    rp.conteos[kn] = (rp.conteos[kn] || 0) + 1;

    if (!e.carreraId) continue;
    if (!porCarr.has(e.carreraId)) porCarr.set(e.carreraId, { porProfesor: {}, conteos: {} });
    const rc = porCarr.get(e.carreraId);
    const pp = rc.porProfesor[e.profesorId] || { nombre: e.profesorNombre || 'Profesor' };
    rc.porProfesor[e.profesorId] = acumular(pp, e.respuestas);
    const kcn = `${e.profesorId}|${e.ciclo}|${e.codigoGrupo || ''}|${e.materiaId}`;
    rc.conteos[kcn] = (rc.conteos[kcn] || 0) + 1;
  }
  const aInc = obj => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = typeof v === 'number' ? INC(v) : (typeof v === 'object' ? aInc(v) : v);
    return out;
  };
  porProf.forEach((r, id) => lote.set(refResProf(id), { porCiclo: aInc(r.porCiclo), conteos: aInc(r.conteos) }, { merge: true }));
  porCarr.forEach((r, id) => lote.set(refResCarr(id), { porProfesor: aInc(r.porProfesor), conteos: aInc(r.conteos) }, { merge: true }));
}

// Lee un resumen; si falta, lo arma desde las evaluaciones (en transacción, para no
// pisar una evaluación que llegue al mismo tiempo)
async function leerResumen(ref, consulta, construir) {
  const doc = await ref.get();
  if (doc.exists && doc.data().construido === true) return doc.data();
  return db.runTransaction(async tx => {
    const otra = await tx.get(ref);
    if (otra.exists && otra.data().construido === true) return otra.data();
    const datos = construir(docsValidos(await tx.get(consulta)));
    datos.construido = true;
    tx.set(ref, datos);
    return datos;
  });
}

function construirProfesor(docs) {
  const r = { porCiclo: {}, conteos: {} };
  docs.forEach(d => {
    const kc = `${d.ciclo}|${d.carreraId || ''}`;
    r.porCiclo[kc] = acumular(r.porCiclo[kc] || {}, d.respuestas);
    const kn = `${kc}|${d.codigoGrupo || ''}|${d.materiaId}`;
    r.conteos[kn] = (r.conteos[kn] || 0) + 1;
  });
  return r;
}

function construirCarrera(docs) {
  const r = { porProfesor: {}, conteos: {} };
  docs.forEach(d => {
    const pp = r.porProfesor[d.profesorId] || { nombre: d.profesorNombre || 'Profesor' };
    r.porProfesor[d.profesorId] = acumular(pp, d.respuestas);
    const k = `${d.profesorId}|${d.ciclo}|${d.codigoGrupo || ''}|${d.materiaId}`;
    r.conteos[k] = (r.conteos[k] || 0) + 1;
  });
  return r;
}

// Alumnos distintos estimados: en cada ciclo+grupo, la materia con más respuestas
// (un alumno evalúa todas sus materias); luego se suma. Igual que el panel del coordinador.
// entradas: [{ grupo: 'ciclo|grupo', materia, n }]
function contarAlumnos(entradas) {
  const porGrupo = new Map();
  entradas.forEach(e => {
    if (!porGrupo.has(e.grupo)) porGrupo.set(e.grupo, new Map());
    const m = porGrupo.get(e.grupo);
    m.set(e.materia, (m.get(e.materia) || 0) + e.n);
  });
  let total = 0;
  porGrupo.forEach(m => { total += Math.max(...m.values()); });
  return total;
}

// Junta varios { suma, cuenta } (mapas qi) en el formato que entiende la página
function resumen(partes, alumnos, min) {
  if (alumnos < min) return { alumnos, pocas: true };
  const suma = Array(NUM_PREGUNTAS).fill(0), cuenta = Array(NUM_PREGUNTAS).fill(0);
  partes.forEach(p => {
    for (let i = 0; i < NUM_PREGUNTAS; i++) {
      suma[i] += (p.suma && p.suma['q' + i]) || 0;
      cuenta[i] += (p.cuenta && p.cuenta['q' + i]) || 0;
    }
  });
  return { alumnos, suma, cuenta };
}

async function resultadosProfesor(uid) {
  const [ajustes, r] = await Promise.all([
    leerAjustes(),
    leerResumen(refResProf(uid), db.collection('evaluacionesDocentes').where('profesorId', '==', uid), construirProfesor)
  ]);
  const claves = Object.keys(r.porCiclo || {});
  const conteos = Object.entries(r.conteos || {}).map(([k, n]) => {
    const [ciclo, carreraId, grupo, materia] = k.split('|');
    return { ciclo, carreraId, grupo: `${ciclo}|${grupo}`, materia, n };
  });
  // "Periodo actual" = el ciclo vigente de cada carrera donde lo evaluaron
  const carreras = [...new Set(claves.map(k => k.split('|')[1]).filter(Boolean))];
  const ciclos = await Promise.all(carreras.map(leerCiclo));
  const vigente = new Map(carreras.map((c, i) => [c, ciclos[i] && ciclos[i].ciclo]));
  const esActual = (ciclo, carreraId) => !!ciclo && vigente.get(carreraId) === ciclo;
  const actuales = claves.filter(k => esActual(...k.split('|')));

  // ── COMENTARIOS PARA EL PROFESOR (apagados salvo config/evaluacionDocente.comentariosProfesor) ──
  // Los resúmenes no guardan comentarios a propósito, así que se leen aquí de
  // evaluacionesDocentes, trayendo solo los campos necesarios (select).
  // Se devuelven SOLO los textos, mezclados al azar: sin materia, grupo, ciclo ni fecha,
  // para que no se pueda ubicar a quién lo escribió. 'cerrados' omite el ciclo vigente.
  let comentarios;
  if (ajustes.comentariosProfesor) {
    const snapC = await db.collection('evaluacionesDocentes')
      .where('profesorId', '==', uid)
      .select('comentario', 'ciclo', 'carreraId')
      .get();
    const docsC = snapC.docs.map(d => d.data());
    // Por si alguna carrera no venía en el resumen: leer también su ciclo vigente
    const faltan = [...new Set(docsC.map(d => d.carreraId).filter(c => c && !vigente.has(c)))];
    const cicFaltan = await Promise.all(faltan.map(leerCiclo));
    faltan.forEach((c, i) => vigente.set(c, cicFaltan[i] && cicFaltan[i].ciclo));
    comentarios = docsC
      .filter(d => ajustes.comentariosProfesor === 'todos' || !esActual(d.ciclo, d.carreraId))
      .map(d => String(d.comentario || '').trim())
      .filter(Boolean)
      .map(c => ({ c, r: Math.random() })).sort((a, b) => a.r - b.r).map(x => x.c);
  }

  return {
    estado: 'ok',
    min: ajustes.min,
    ciclos: [...new Set(actuales.map(k => k.split('|')[0]))].sort(),
    general: resumen(claves.map(k => r.porCiclo[k]), contarAlumnos(conteos), ajustes.min),
    actual: resumen(actuales.map(k => r.porCiclo[k]),
      contarAlumnos(conteos.filter(c => esActual(c.ciclo, c.carreraId))), ajustes.min),
    // undefined si están apagados → la página no muestra la sección
    ...(comentarios ? { comentarios, comentariosModo: ajustes.comentariosProfesor } : {})
  };
}

async function resultadosCarrera(carreraId) {
  const ajustes = await leerAjustes();
  if (!ajustes.resultadosAlumnos) return { estado: 'resultados_cerrados' };
  if (!carreraId) return { estado: 'ok', min: ajustes.min, carrera: { alumnos: 0, pocas: true }, profesores: [] };
  const r = await leerResumen(refResCarr(carreraId),
    db.collection('evaluacionesDocentes').where('carreraId', '==', carreraId), construirCarrera);
  const conteos = Object.entries(r.conteos || {}).map(([k, n]) => {
    const [prof, ciclo, grupo, materia] = k.split('|');
    return { prof, grupo: `${ciclo}|${grupo}`, materia, n };
  });
  const profes = Object.entries(r.porProfesor || {});
  return {
    estado: 'ok',
    min: ajustes.min,
    carrera: resumen(profes.map(([, p]) => p), contarAlumnos(conteos), ajustes.min),
    profesores: profes
      .map(([id, p]) => ({ nombre: p.nombre || 'Profesor', ...resumen([p], contarAlumnos(conteos.filter(c => c.prof === id)), ajustes.min) }))
      .sort((x, y) => x.nombre.localeCompare(y.nombre))
  };
}

// ── Ciclo escolar vigente de la carrera (config/periodo_{carreraId}) ──
// Devuelve { ciclo, inicio } (inicio = fecha del último "Cambiar Periodo", en ms) o null.
async function leerCiclo(carreraId) {
  if (!carreraId) return null;
  const doc = await db.collection('config').doc(`periodo_${carreraId}`).get();
  if (!doc.exists || !doc.data().periodo) return null;
  const d = doc.data();
  const inicio = d.fechaCambio && typeof d.fechaCambio.toMillis === 'function' ? d.fechaCambio.toMillis() : null;
  return { ciclo: String(d.periodo), inicio };
}

// ── ¿Ya puede evaluar? Basta con que UNO de sus profesores haya capturado el 2º parcial
// (1º en carreras de un solo parcial) en la calificación de ESTE alumno.
// Para no contar parciales viejos (alumno que recursa una materia: el doc de
// calificaciones es el mismo de ciclos anteriores), el doc debe ser del mismo grupo
// y haberse guardado después del último cambio de periodo.
// Lecturas: 1 por materia + 1 por carrera.
async function evaluacionHabilitada(alumnoId, pares, inicioCiclo) {
  const refs = pares.map(p => db.collection('calificaciones').doc(`${alumnoId}_${p.materiaId}`));
  const carreras = [...new Set(pares.map(p => p.carreraId).filter(Boolean))];
  const [cals, ...docsCarrera] = await Promise.all([
    db.getAll(...refs),
    ...carreras.map(id => db.collection('carreras').doc(id).get())
  ]);
  const unParcial = new Map(carreras.map((id, i) => [id, esUnParcial(docsCarrera[i])]));

  return cals.some((doc, i) => {
    if (!doc.exists) return false;
    const c = doc.data();
    const p = pares[i];
    const parc = c.parciales || {};
    const valor = unParcial.get(p.carreraId) ? parc.parcial1 : parc.parcial2;
    if (valor == null || valor === '') return false;                                   // aún no capturado
    if (c.codigoGrupo && p.codigoGrupo && c.codigoGrupo !== p.codigoGrupo) return false; // de otro grupo
    const guardado = c.fechaActualizacion && typeof c.fechaActualizacion.toMillis === 'function'
      ? c.fechaActualizacion.toMillis() : null;
    if (inicioCiclo && guardado && guardado < inicioCiclo) return false;                // de un ciclo anterior
    return true;
  });
}

// Misma regla que obtenerEsUnParcial() en sice/js/utils/calificaciones.js
function esUnParcial(docCarrera) {
  if (!docCarrera || !docCarrera.exists) return false;
  const d = docCarrera.data();
  const esMaestria = (d.codigo || '').startsWith('M') || (d.nombre || '').toLowerCase().startsWith('maestr');
  return esMaestria || d.numeroParciales === 1;
}

// ── Alumno normal: asignaciones activas de su grupo ──
async function paresNormal(codigoGrupo) {
  if (!codigoGrupo) return [];
  const snap = await db.collection('profesorMaterias')
    .where('codigoGrupo', '==', codigoGrupo)
    .where('activa', '==', true)
    .get();
  return limpiar(snap.docs.map(d => {
    const m = d.data();
    return {
      clave: d.id,
      profesorId: m.profesorId, profesorNombre: m.profesorNombre,
      materiaId: m.materiaId, materiaNombre: m.materiaNombre,
      codigoGrupo: m.codigoGrupo, carreraId: m.carreraId
    };
  }));
}

// ── Alumno especial: sus inscripciones especiales activas ──
async function paresEspecial(alumnoId) {
  const snap = await db.collection('inscripcionesEspeciales')
    .where('alumnoId', '==', alumnoId)
    .where('activa', '==', true)
    .get();
  return limpiar(snap.docs.map(d => {
    const i = d.data();
    return {
      clave: i.profesorMateriaId || d.id,
      profesorId: i.profesorId, profesorNombre: i.profesorNombre,
      materiaId: i.materiaId, materiaNombre: i.materiaNombre,
      codigoGrupo: i.codigoGrupo, carreraId: i.carreraId
    };
  }));
}

// Quita pares sin profesor y duplicados (mismo profesor + misma materia);
// ordena por profesor para que sus materias queden juntas en pantalla.
function limpiar(pares) {
  const vistos = new Set();
  return pares
    .filter(p => p.profesorId && p.materiaId)
    .filter(p => {
      const k = `${p.profesorId}_${p.materiaId}`;
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    })
    .map(p => ({ ...p, profesorNombre: p.profesorNombre || 'Profesor', materiaNombre: p.materiaNombre || 'Materia' }))
    .sort((x, y) => x.profesorNombre.localeCompare(y.profesorNombre) || x.materiaNombre.localeCompare(y.materiaNombre));
}

// Los nombres se guardan "APELLIDO_PATERNO APELLIDO_MATERNO NOMBRE(S)".
// Se saltan los dos apellidos (con sus partículas: "DE LA CRUZ", "DEL VALLE"…)
// y se toma el primer nombre. Con solo 2 palabras se toma la última.
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'da', 'di', 'san', 'santa', 'van', 'von', 'mc', 'mac']);
function primerNombre(nombre) {
  const p = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '';
  let i = 0;
  for (let ap = 0; ap < 2 && i < p.length; ap++) {
    while (i < p.length - 1 && PARTICULAS.has(p[i].toLowerCase())) i++;
    i++;
  }
  const elegido = i < p.length ? p[i] : p[p.length - 1];
  return elegido.charAt(0).toLocaleUpperCase('es') + elegido.slice(1).toLocaleLowerCase('es');
}

function fechaMexico() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }); // YYYY-MM-DD
}
