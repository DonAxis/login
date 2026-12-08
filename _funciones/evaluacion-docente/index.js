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
//          | 'cerrada' | 'datos_invalidos' | 'error'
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
    const [ciclo, pares] = await Promise.all([
      leerCiclo(a.carreraId),
      a.tipoAlumno === 'especial' ? paresEspecial(docAlumno.id) : paresNormal(a.codigoGrupo)
    ]);

    const marcaRef = db.collection('evaluacionesHechas').doc(`${docAlumno.id}_${ciclo}`);

    if (cuerpo.accion === 'materias') {
      if (pares.length === 0) return res.status(200).json({ estado: 'sin_materias' });
      const marca = await marcaRef.get();
      if (marca.exists) return res.status(200).json({ estado: 'ya_evaluo', ciclo });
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
          carreraId: p.carreraId || a.carreraId || null,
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
async function leerCiclo(carreraId) {
  if (!carreraId) return 'sin-ciclo';
  const doc = await db.collection('config').doc(`periodo_${carreraId}`).get();
  return (doc.exists && doc.data().periodo) ? String(doc.data().periodo) : 'sin-ciclo';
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

function primerNombre(nombre) {
  return String(nombre || '').trim().split(/\s+/)[0] || '';
}

function fechaMexico() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }); // YYYY-MM-DD
}
