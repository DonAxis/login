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
//       { clave, respuestas: [21 números 0–5], comentario } ] }
//     → guarda las respuestas SIN ningún dato del alumno y, aparte, una marca
//       de "ya evaluó" que NO apunta a las respuestas.
//
// Estados: 'ok' | 'no_encontrado' | 'inactivo' | 'sin_materias' | 'ya_evaluo'
//          | 'no_disponible' | 'sin_ciclo' | 'cerrada' | 'datos_invalidos' | 'error'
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
const VERSION_INSTRUMENTO = 1;     // subir si cambian las preguntas (los datos viejos siguen distinguibles)
const NUM_PREGUNTAS = 21;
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

    if (cuerpo.accion !== 'materias' && cuerpo.accion !== 'enviar') {
      return res.status(400).json({ estado: 'datos_invalidos' });
    }
    if (!VENTANA_ABIERTA) return res.status(200).json({ estado: 'cerrada' });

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

      for (const p of pares) {
        const ev = porClave.get(p.clave);
        const respuestas = ev.respuestas;
        if (!Array.isArray(respuestas) || respuestas.length !== NUM_PREGUNTAS ||
            !respuestas.every(r => Number.isInteger(r) && r >= 0 && r <= 5)) {
          return res.status(400).json({ estado: 'datos_invalidos' });
        }
        const comentario = String(ev.comentario || '').trim().slice(0, MAX_COMENTARIO);

        lote.set(db.collection('evaluacionesDocentes').doc(), {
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
        });
      }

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
