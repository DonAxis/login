// boletaGlobal.js — Expediente completo de materias por alumno
// Usado por: controlEscolar (Panel 4), coordinador (seccionBoletaGlobal), historialAlumno.html
// IDs HTML esperados: boletagCarrera, boletagBusqueda, boletagResultados

let _boletaCarrerasCache = null;
let _alumnosBGCache = null;        // alumnos cargados de Firestore (filtrado en cliente)
let _alumnosBGCacheCarrera = null; // carreraId del último batch cargado
let _bgSoloLectura = false;        // true = controlEscolar (sin edición de calificaciones)
let _bgIncluirInactivos = false;   // true = controlEscolar (muestra alumnos inactivos con badge)
let _bgIncluirGraduados = false;   // true = coordinador (muestra egresados, excluye inactivos no-graduados)

// carreraFija: si se pasa (desde coordinador), oculta el select y lo fija a esa carrera
// soloLectura: true = controlEscolar (sin edición, mismo PDF)
// incluirInactivos: true = controlEscolar (muestra inactivos con badge "INACTIVO")
async function inicializarBoletaGlobal(carreraFija = null, soloLectura = false, incluirInactivos = false, incluirGraduados = false) {
  _bgSoloLectura = soloLectura;
  _bgIncluirInactivos = incluirInactivos;
  _bgIncluirGraduados = incluirGraduados;
  const select = document.getElementById('boletagCarrera');
  if (!select) return;

  if (carreraFija) {
    const wrapper = select.parentElement;
    if (wrapper) wrapper.style.display = 'none';
    select.dataset.fija = carreraFija;
    return;
  }

  if (select.dataset.ok === '1') return;

  try {
    if (!_boletaCarrerasCache) {
      const snap = await db.collection('carreras').get();
      _boletaCarrerasCache = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(c => c.activo !== false)
        .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));
    }
    select.innerHTML = '<option value="">-- Todas las carreras --</option>';
    _boletaCarrerasCache.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.nombre || c.id;
      select.appendChild(opt);
    });
    select.dataset.ok = '1';
  } catch (e) {
    console.error('Error cargando carreras en Boleta Global:', e);
  }
}

async function buscarAlumnoBoletaGlobal() {
  const selCarrera = document.getElementById('boletagCarrera');
  const carreraId  = selCarrera?.dataset.fija || selCarrera?.value || '';
  const busqueda   = (document.getElementById('boletagBusqueda')?.value || '').trim().toLowerCase();
  const contenedor = document.getElementById('boletagResultados');
  if (!contenedor) return;

  // ── Solo va a Firestore cuando la carrera cambia o no hay cache ──────────
  if (_alumnosBGCache === null || _alumnosBGCacheCarrera !== carreraId) {
    contenedor.innerHTML = '<p style="color:#666;padding:16px;text-align:center;">Cargando alumnos...</p>';
    try {
      let q = db.collection('usuarios').where('rol', '==', 'alumno');
      const filtrarSoloActivos = !_bgIncluirInactivos && !_bgIncluirGraduados;
      if (filtrarSoloActivos) q = q.where('activo', '==', true);
      if (carreraId) q = q.where('carreraId', '==', carreraId);
      const snap = await q.get();
      _alumnosBGCache = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      // Coordinador con incluirGraduados: excluir inactivos que no sean egresados
      if (_bgIncluirGraduados && !_bgIncluirInactivos) {
        _alumnosBGCache = _alumnosBGCache.filter(a => a.activo !== false || a.graduado === true);
      }
      _alumnosBGCacheCarrera = carreraId;
    } catch (error) {
      console.error('Error en buscarAlumnoBoletaGlobal:', error);
      contenedor.innerHTML = `<p style="color:#c00;padding:12px;">Error: ${error.message}</p>`;
      return;
    }
  }

  // ── Filtrar en memoria, cero lecturas adicionales ────────────────────────
  let alumnos = _alumnosBGCache;
  if (busqueda) {
    alumnos = alumnos.filter(a =>
      (a.nombre || '').toLowerCase().includes(busqueda) ||
      (a.matricula || '').toLowerCase().includes(busqueda)
    );
  }
  alumnos = [...alumnos].sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));

  if (!alumnos.length) {
    contenedor.innerHTML = '<p style="color:#999;padding:20px;text-align:center;">Sin resultados.</p>';
    return;
  }

  const carrerasRef = _boletaCarrerasCache
    ? Object.fromEntries(_boletaCarrerasCache.map(c => [c.id, c.nombre]))
    : {};

  let html = `
    <p style="color:#666;font-size:0.85rem;margin-bottom:10px;">${alumnos.length} alumno(s) encontrado(s)</p>
    <div style="overflow-x:auto;">
    <table style="width:100%;border-collapse:collapse;font-size:0.9rem;">
      <thead>
        <tr style="background:#6A2135;color:white;">
          <th style="padding:10px 12px;text-align:left;">Nombre</th>
          <th style="padding:10px 12px;text-align:left;">Matrícula</th>
          <th style="padding:10px 12px;text-align:left;">Carrera</th>
          <th style="padding:10px 12px;text-align:center;">Periodo Actual</th>
          <th style="padding:10px 12px;text-align:center;">Acción</th>
        </tr>
      </thead>
      <tbody>
  `;

  alumnos.forEach(a => {
    const esGraduado = a.graduado === true;
    const inactivo   = a.activo === false && !esGraduado;
    const badge = esGraduado
      ? ' <span style="background:#e65100;color:white;padding:1px 7px;border-radius:10px;font-size:0.72rem;font-weight:700;vertical-align:middle;">EGRESADO</span>'
      : inactivo
        ? ' <span style="background:#dc3545;color:white;padding:1px 7px;border-radius:10px;font-size:0.72rem;font-weight:700;vertical-align:middle;">INACTIVO</span>'
        : '';
    const rowBg = esGraduado ? 'background:#fff8e1;' : inactivo ? 'background:#fff5f5;' : '';
    const periodoDisplay = esGraduado ? 'Egresado' : (a.periodo || '-');
    html += `
      <tr style="border-bottom:1px solid #eee;${rowBg}">
        <td style="padding:10px 12px;">${a.nombre || '-'}${badge}</td>
        <td style="padding:10px 12px;">${a.matricula || '-'}</td>
        <td style="padding:10px 12px;">${carrerasRef[a.carreraId] || a.carreraId || '-'}</td>
        <td style="padding:10px 12px;text-align:center;">${periodoDisplay}</td>
        <td style="padding:10px 12px;text-align:center;">
          <button onclick="verBoletaGlobalAlumno('${a.id}',${_bgSoloLectura})"
            style="padding:6px 16px;background:linear-gradient(135deg,#6A2135,#9c2f50);color:white;border:none;border-radius:6px;font-weight:600;cursor:pointer;font-size:0.85rem;">
            Ver Boleta
          </button>
        </td>
      </tr>
    `;
  });

  html += '</tbody></table></div>';
  contenedor.innerHTML = html;
}

// ── Cache sessionStorage de materias por carreraId ───────────────────────────
const _CACHE_KEY_MATERIAS = 'boleta_materias_v3_';

async function _obtenerMateriasCarrera(carreraId) {
  const key = _CACHE_KEY_MATERIAS + carreraId;
  try {
    const cached = sessionStorage.getItem(key);
    if (cached) return JSON.parse(cached);
  } catch (_) {}

  const [materiasSnap, carreraDoc] = await Promise.all([
    db.collection('materias').where('carreraId', '==', carreraId).get(),
    db.collection('carreras').doc(carreraId).get()
  ]);

  const carreraData  = carreraDoc.exists ? carreraDoc.data() : {};
  const carreraNombre = carreraData.nombre || carreraId;
  const periodosAnio  = Number(carreraData.periodosAnio) || 2;

  const porPeriodo = {};
  materiasSnap.docs.forEach(doc => {
    const m = doc.data();
    if (m.activo === false) return;
    const per = Number(m.periodo) || 0;
    if (!porPeriodo[per]) porPeriodo[per] = [];
    porPeriodo[per].push({ id: doc.id, nombre: m.nombre || '', codigo: m.codigo || '' });
  });

  Object.values(porPeriodo).forEach(arr =>
    arr.sort((a, b) => a.nombre.localeCompare(b.nombre))
  );

  const resultado = { carreraNombre, porPeriodo, periodosAnio };
  try { sessionStorage.setItem(key, JSON.stringify(resultado)); } catch (_) {}
  return resultado;
}

// Opciones de calificación: 10→0 descendente + NP, igual que panel de calificaciones
function _optsCalificacion(rawCal) {
  const vals = [['', '-'], ['10','10'],['9','9'],['8','8'],['7','7'],['6','6'],
                ['5','5'],['4','4'],['3','3'],['2','2'],['1','1'],['0','0'],['NP','NP']];
  return vals.map(([v, lbl]) => {
    const sel = (rawCal === null && v === '') || (rawCal !== null && String(rawCal) === v) ? ' selected' : '';
    return `<option value="${v}"${sel}>${lbl}</option>`;
  }).join('');
}

// Opciones de acreditación: ORD / ETS / EXT / REC / FINAL / EQUI — nombres coinciden con PDF (m.acr)
function _optsAcreditacion(rawAcr) {
  const vals = [['', '-'], ['ORD','ORD'], ['ETS','ETS'], ['EXT','EXT'], ['REC','REC'], ['ORD2','ORD2'], ['FINAL','FINAL'], ['EQUI','EQUI']];
  return vals.map(([v, lbl]) => {
    const sel = (!rawAcr && v === '') || rawAcr === v ? ' selected' : '';
    return `<option value="${v}"${sel}>${lbl}</option>`;
  }).join('');
}

// true = coordinador con límite de cambios: solo consulta y PDF, ni siquiera la validez.
// limiteCambios.js solo se carga en el panel del coordinador; control escolar edita todo.
function _bgSoloConsulta() {
  return typeof esCoordinadorLimitado === 'function' && esCoordinadorLimitado();
}

// Abre nueva ventana con todas las materias de la carrera + calificaciones del alumno
// soloLectura: true = controlEscolar (sin selects editables, sin botón guardar)
async function verBoletaGlobalAlumno(alumnoId, soloLectura = false) {
  const soloConsulta = _bgSoloConsulta();
  if (soloConsulta) soloLectura = true;
  const w = window.open('', '_blank');
  if (!w) {
    alert('Activa las ventanas emergentes para ver la boleta.');
    return;
  }
  w.document.write('<html><head><title>Boleta</title></head><body style="font-family:sans-serif;text-align:center;padding:60px;color:#666;">Cargando boleta...</body></html>');

  try {
    const usuarioDoc = await db.collection('usuarios').doc(alumnoId).get();
    if (!usuarioDoc.exists) { _escribirError(w, 'Alumno no encontrado.'); return; }
    const alumno = usuarioDoc.data();
    const carreraId = alumno.carreraId;
    if (!carreraId) { _escribirError(w, 'El alumno no tiene carrera asignada.'); return; }

    // semestreActual: número de semestre dentro de la carrera (1, 2, 3...)
    // alumno.periodo puede ser número o string académico ('2025-2') en datos viejos — usar semestreActual primero
    const _periodoNum = Number(alumno.periodo);
    const alumnoSemActual = Number(alumno.semestreActual) ||
      (Number.isFinite(_periodoNum) ? _periodoNum : 0);

    const esEspecial = alumno.tipoAlumno === 'especial';

    const [{ carreraNombre, porPeriodo, periodosAnio }, calSnap, histDoc, configDoc, inscEspSnap] = await Promise.all([
      _obtenerMateriasCarrera(carreraId),
      db.collection('calificaciones').where('alumnoId', '==', alumnoId).get(),
      db.collection('historialAcademico').doc(alumnoId).get(),
      db.collection('config').doc(`periodo_${carreraId}`).get(),
      esEspecial
        ? db.collection('inscripcionesEspeciales').where('alumnoId', '==', alumnoId).where('activa', '==', true).get()
        : Promise.resolve(null)
    ]);

    // Para especiales: Set de materiaIds actualmente cursando (via inscripcionesEspeciales activas)
    const inscripcionesActivasSet = new Set();
    if (esEspecial && inscEspSnap) {
      inscEspSnap.docs.forEach(d => {
        const mid = d.data().materiaId;
        if (mid) inscripcionesActivasSet.add(mid);
      });
    }

    const calMap = {};
    calSnap.docs.forEach(doc => {
      const c = doc.data();
      if (c.materiaId) calMap[c.materiaId] = c;
    });

    // histMap[materiaId]   = periodoAcademico (string) o null (aún en curso)
    // validaMap[materiaId] = boolean — false si la materia está marcada como no válida para PDF
    // Fuente: historialAcademico.materias[]. Actualizado por cambioPeriodo y por guardarBatchCalBoleta.

    const periodoActualCarrera = configDoc.exists ? configDoc.data().periodo : null;

    const histMap    = {};   // materiaId → periodoAcademico
    const histCalMap = {};   // materiaId → { calificacion, acr } desde historialAcademico (fallback)
    const validaMap  = {};
    if (histDoc.exists) {
      (histDoc.data().materias || []).forEach(m => {
        if (m.materiaId) {
          histMap[m.materiaId]    = m.periodoAcademico ?? null;
          histCalMap[m.materiaId] = { calificacion: m.calificacion ?? null, acr: m.acr ?? null };
          validaMap[m.materiaId]  = m.valida !== false;
        }
      });
    } else {
      // Sin historial registrado: crearlo con todas las materias de la carrera (calificaciones en null)
      try {
        const materiasInicial = [];
        Object.keys(porPeriodo).map(Number).sort((a, b) => a - b).forEach(perNum => {
          (porPeriodo[perNum] || []).forEach(m => {
            materiasInicial.push({
              materiaId:        m.id,
              materiaNombre:    m.nombre,
              periodo:          perNum,
              calificacion:     null,
              acr:              null,
              periodoAcademico: null
            });
          });
        });
        await db.collection('historialAcademico').doc(alumnoId).set({
          alumnoId,
          alumnoNombre:       alumno.nombre    || '',
          matricula:          alumno.matricula || '',
          email:              alumno.email     || '',
          carreraId,
          carreraNombre,
          periodoActual:      periodoActualCarrera || '',
          materias:           materiasInicial,
          periodos:           [],
          fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
        });
      } catch (e) {
        console.warn('No se pudo crear historialAcademico:', e);
      }
    }

    // Cursando: especiales y egresados → todo editable
    //           normales              → mismo semestre y sin periodoAcademico
    const esGraduado = alumno.graduado === true;
    const esCursandoMateria = (esEspecial || esGraduado)
      ? ()                  => false
      : (materiaId, perNum) => alumnoSemActual > 0 && perNum === alumnoSemActual && !histMap[materiaId];

    // Calificación efectiva: ETS > extraordinario > promedio, con fallback a historialAcademico
    const _efectiva = (materiaId) => {
      const d = calMap[materiaId];
      if (d) {
        if (d.ets != null)            return { cal: d.ets,            acr: d.acreditacion || 'ETS' };
        if (d.extraordinario != null) return { cal: d.extraordinario, acr: d.acreditacion || 'EXT' };
        if (d.promedio != null)       return { cal: d.promedio,       acr: d.acreditacion || 'ORD' };
        return { cal: null, acr: null };
      }
      const h = histCalMap[materiaId];
      if (!h) return { cal: null, acr: null };
      // calificacion===0 sin doc en calificaciones → 0 de migración vigia, no calificación real
      if (h.calificacion === 0) return { cal: null, acr: null };
      return { cal: h.calificacion ?? null, acr: h.acr ?? null };
    };

    const periodoKeys = Object.keys(porPeriodo).map(Number).sort((a, b) => a - b);
    // Hay periodos editables si el alumno tiene semestres anteriores al actual
    const hayPeriodosPasados = alumnoSemActual > 0 &&
      periodoKeys.some(pk => pk < alumnoSemActual);
    const labelPer = periodosAnio === 3 ? 'Cuatrimestre' : periodosAnio === 4 ? 'Trimestre' : 'Semestre';

    // Contadores resumen
    let total = 0, aprobadas = 0, reprobadas = 0, sinCaptura = 0, cursando = 0;
    for (const [perKey, mats] of Object.entries(porPeriodo)) {
      const pn = Number(perKey);
      for (const m of mats) {
        const { cal: rawCal } = _efectiva(m.id);
        total++;
        if (esCursandoMateria(m.id, pn)) cursando++;
        else if (rawCal === null) sinCaptura++;
        else if (rawCal === 'NP' || Number(rawCal) < 6) reprobadas++;
        else aprobadas++;
      }
    }

    const pasanteStr = alumno.pasante
      ? '<span style="display:inline-block;background:#fff3e0;color:#e65100;padding:2px 10px;border-radius:12px;font-size:0.78rem;font-weight:700;margin-left:8px;vertical-align:middle;">PASANTE</span>'
      : '';

    // ── Botones de acción (estilo calificaciones panel) ──────────────────────
    const btnGuardar = hayPeriodosPasados && !soloConsulta ? `
      <button id="btnGuardar" onclick="guardarTodosCambios()"
        style="padding:12px 24px;background:linear-gradient(135deg,#216A32 0%,#21596A 100%);color:white;border:none;border-radius:8px;font-weight:600;cursor:pointer;font-size:1rem;">
        ${soloLectura ? 'Guardar Validez' : 'Guardar Cambios'}
      </button>` : '';

    const btnPDF = `
      <button onclick="descargarPDF()"
        style="padding:12px 24px;background:linear-gradient(135deg,#f093fb 0%,#f5576c 100%);color:white;border:none;border-radius:8px;font-weight:600;cursor:pointer;font-size:1rem;">
        Descargar PDF
      </button>`;

    let html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Boleta Global — ${alumno.nombre || ''} (${carreraNombre})</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:'Segoe UI',Tahoma,sans-serif; background:#f5f5f5; padding:20px; }
    .container { max-width:960px; margin:0 auto; }
    .encabezado { background:linear-gradient(135deg,#6A2135,#8B2E45); color:white; padding:18px 22px; border-radius:12px; margin-bottom:16px; display:flex; align-items:flex-start; justify-content:space-between; flex-wrap:wrap; gap:10px; }
    .encabezado h1 { font-size:1.25rem; margin-bottom:4px; }
    .encabezado p { font-size:0.87rem; opacity:0.9; margin-top:3px; }
    .btn-cerrar { background:rgba(255,255,255,0.2); color:white; border:2px solid rgba(255,255,255,0.6); padding:7px 16px; border-radius:8px; cursor:pointer; font-size:0.85rem; white-space:nowrap; }
    .btn-cerrar:hover { background:rgba(255,255,255,0.35); }
    .barra-acciones { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:18px; background:white; padding:14px 18px; border-radius:10px; box-shadow:0 1px 6px rgba(0,0,0,0.08); }
    .chips { display:flex; gap:8px; flex-wrap:wrap; }
    .chip { padding:5px 14px; border-radius:20px; font-size:0.82rem; font-weight:600; }
    .btns-accion { display:flex; gap:10px; flex-wrap:wrap; }
    .sec-titulo { margin:20px 0 7px; color:#667eea; border-bottom:2px solid #667eea; padding-bottom:5px; font-size:0.95rem; font-weight:700; display:flex; align-items:center; gap:8px; }
    table { width:100%; border-collapse:collapse; background:white; border-radius:8px; overflow:hidden; box-shadow:0 1px 6px rgba(0,0,0,0.08); margin-bottom:4px; }
    th { color:white; padding:12px 11px; text-align:left; font-size:0.84rem; border:1px solid rgba(255,255,255,0.2); }
    td { padding:10px 11px; border:1px solid #ddd; font-size:0.85rem; }
    .estado { padding:3px 9px; border-radius:10px; font-size:0.76rem; font-weight:600; white-space:nowrap; }
    select { font-family:inherit; }
    @media print { .btn-cerrar,.btns-accion { display:none; } body { background:white; padding:0; } }
    @media (max-width:600px) { body { padding:10px; } th,td { padding:6px 8px; font-size:0.8rem; } }
  </style>
</head>
<body>
<div class="container">

  <div class="encabezado">
    <div>
      <h1>${alumno.nombre || '-'}${pasanteStr}</h1>
      <p>Matrícula: <strong>${alumno.matricula || '-'}</strong> &nbsp;|&nbsp; Carrera: <strong>${carreraNombre}</strong></p>
      <p>Periodo Actual: <strong>${alumno.periodo || '-'}</strong></p>
    </div>
    <button class="btn-cerrar" onclick="window.close()">✕ Cerrar</button>
  </div>

  <div class="barra-acciones">
    <div class="chips">
      <span class="chip" style="background:#e8f5e9;color:#2e7d32;">${aprobadas} aprobadas</span>
      <span class="chip" style="background:#ffebee;color:#c62828;">${reprobadas} reprobadas</span>
      <span class="chip" style="background:#e3f2fd;color:#1565c0;">${cursando} cursando</span>
      <span class="chip" style="background:#fff3e0;color:#e65100;">${sinCaptura} sin captura</span>
      <span class="chip" style="background:#f3f4f6;color:#555;">${total} total</span>
    </div>
    <div class="btns-accion">
      ${btnGuardar}
      ${btnPDF}
    </div>
  </div>

`;

    if (periodoKeys.length === 0) {
      html += '<p style="color:#999;text-align:center;padding:40px;">Esta carrera no tiene materias registradas.</p>';
    }

    periodoKeys.forEach(perNum => {
      const mats = porPeriodo[perNum];
      // El label "ACTUAL" se muestra para el semestre actual del alumno
      const esActualPer = alumnoSemActual > 0 && perNum === alumnoSemActual;

      const perLabel = esActualPer
        ? `${labelPer} ${perNum} <span style="background:#e3f2fd;color:#1565c0;padding:1px 9px;border-radius:10px;font-size:0.72rem;font-weight:700;">ACTUAL</span>`
        : `${labelPer} ${perNum}`;

      html += `<div class="sec-titulo">${perLabel}</div>
<table>
  <thead><tr style="background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);">
    <th style="width:54px;text-align:center;" title="Marcar/desmarcar para incluir en PDF">Válida</th>
    <th style="width:34px;text-align:center;">#</th>
    <th>Materia</th>
    <th style="text-align:center;width:110px;">Calificación</th>
    <th style="text-align:center;width:120px;">Estado</th>
    <th style="text-align:center;width:90px;">Acreditación</th>
    <th style="text-align:center;width:95px;">Periodo</th>
  </tr></thead>
  <tbody>`;

      mats.forEach((m, i) => {
        const { cal: rawCal, acr: rawAcrEfectiva } = _efectiva(m.id);
        const isCursando  = esCursandoMateria(m.id, perNum);
        // <= para incluir el caso: mismo semestre pero ya cerrado por Cambiar Periodo
        const esPasadoMat = !isCursando && perNum <= alumnoSemActual;

        if (isCursando) {
          // ── En curso: chip "Cursando", solo lectura ────────────────────────
          const calStr = rawCal === null ? '-' : String(redondearCalificacion(rawCal));
          html += `<tr>
    <td style="text-align:center;color:#bbb;">-</td>
    <td style="text-align:center;color:#bbb;">${i + 1}</td>
    <td>${m.nombre}</td>
    <td style="text-align:center;font-weight:bold;font-size:1.1rem;color:#667eea;">${calStr}</td>
    <td style="text-align:center;"><span class="estado" style="background:#e3f2fd;color:#1565c0;">Cursando</span></td>
    <td style="text-align:center;color:#bbb;">-</td>
    <td style="text-align:center;color:#bbb;">-</td>
  </tr>`;

        } else if (esPasadoMat) {
          const sinCap    = rawCal === null;
          const esNP      = rawCal === 'NP';
          const calNum    = (!sinCap && !esNP) ? Number(rawCal) : null;
          const aprobada  = calNum !== null && calNum >= 6;
          const rowBg     = sinCap ? '' : (esNP ? '#fff8f0' : (aprobada ? '#f0fdf4' : '#fff5f5'));
          const chipBg    = sinCap ? '#f5f5f5' : (esNP ? '#fff3e0' : (aprobada ? '#e8f5e9' : '#ffebee'));
          const chipColor = sinCap ? '#888'     : (esNP ? '#e65100' : (aprobada ? '#2e7d32' : '#c62828'));
          const chipTxt   = sinCap ? 'Sin captura' : (esNP ? 'NP' : (aprobada ? 'Aprobada' : 'Reprobada'));
          const rawAcr    = rawAcrEfectiva || null;
          // Periodo: desde calificaciones, si no desde historialAcademico; como default usa el periodo actual de la carrera
          const rawPer    = calMap[m.id]?.periodoAcademico || histMap[m.id] || periodoActualCarrera || '';

          const esValida  = validaMap[m.id] !== false;
          const chkStyle  = esValida ? '' : 'opacity:0.45;';
          const chkHtml   = `<input type="checkbox" id="chk_${m.id}" ${esValida ? 'checked' : ''} ${soloConsulta ? 'disabled' : ''}
            style="width:16px;height:16px;cursor:pointer;accent-color:#216A32;"
            onchange="document.getElementById('row_${m.id}').style.opacity=this.checked?'1':'0.45'">`;

          if (soloLectura) {
            // ── Solo lectura (controlEscolar): calificaciones fijas, checkbox válida editable ─
            const calStr = sinCap ? '-' : String(redondearCalificacion(rawCal));
            html += `<tr id="row_${m.id}" style="background:${rowBg};${chkStyle}">
    <td style="text-align:center;">${chkHtml}</td>
    <td style="text-align:center;color:#bbb;">${i + 1}</td>
    <td>${m.nombre}</td>
    <td style="text-align:center;font-weight:bold;font-size:1.1rem;color:#667eea;">${calStr}</td>
    <td style="text-align:center;"><span class="estado" style="background:${chipBg};color:${chipColor};">${chipTxt}</span></td>
    <td style="text-align:center;color:#555;">${rawAcr || '-'}</td>
    <td style="text-align:center;color:#555;">${rawPer || '-'}</td>
  </tr>`;
          } else {
            // ── Editable (coordinador): selects de calificación, acr y periodo + checkbox válida ─
            const optsHtml    = _optsCalificacion(redondearCalificacion(rawCal));
            const optsAcrHtml = _optsAcreditacion(rawAcr);
            html += `<tr id="row_${m.id}" style="background:${rowBg};${chkStyle}">
    <td style="text-align:center;">${chkHtml}</td>
    <td style="text-align:center;color:#bbb;">${i + 1}</td>
    <td>${m.nombre}</td>
    <td style="text-align:center;">
      <select id="cal_${m.id}"
        style="width:80px;padding:8px;border:2px solid #ddd;border-radius:5px;text-align:center;font-size:1.1rem;font-weight:bold;cursor:pointer;">
        ${optsHtml}
      </select>
    </td>
    <td style="text-align:center;">
      <span id="chip_${m.id}" class="estado" style="background:${chipBg};color:${chipColor};">${chipTxt}</span>
    </td>
    <td style="text-align:center;">
      <select id="acr_${m.id}"
        style="width:72px;padding:6px;border:2px solid #ddd;border-radius:5px;text-align:center;font-size:0.95rem;font-weight:bold;cursor:pointer;">
        ${optsAcrHtml}
      </select>
    </td>
    <td style="text-align:center;">
      <input id="per_${m.id}" type="text" value="${rawPer}" placeholder="2025-1"
        style="width:80px;padding:6px;border:2px solid #ddd;border-radius:5px;text-align:center;font-size:0.85rem;" />
    </td>
  </tr>`;
          }

        } else {
          // ── Semestre futuro: bloqueado, solo lectura, sin checkbox ────────────
          html += `<tr style="opacity:0.5;">
    <td style="text-align:center;color:#bbb;">-</td>
    <td style="text-align:center;color:#bbb;">${i + 1}</td>
    <td style="color:#aaa;">${m.nombre}</td>
    <td style="text-align:center;color:#bbb;">-</td>
    <td style="text-align:center;"><span class="estado" style="background:#f0f0f0;color:#aaa;">Pendiente</span></td>
    <td style="text-align:center;color:#bbb;">-</td>
    <td style="text-align:center;color:#bbb;">-</td>
  </tr>`;
        }
      });

      html += '</tbody></table>';
    });

    html += `</div>
<script>
const _AID = '${alumnoId}';
const _PERIODO_ACTUAL = ${alumnoSemActual};

function _actualizarChip(chip, val) {
  if (!val) {
    chip.style.background='#f5f5f5'; chip.style.color='#888'; chip.textContent='Sin captura';
  } else if (val === 'NP') {
    chip.style.background='#fff3e0'; chip.style.color='#e65100'; chip.textContent='NP';
  } else {
    const n = parseInt(val, 10);
    if (n >= 6) { chip.style.background='#e8f5e9'; chip.style.color='#2e7d32'; chip.textContent='Aprobada'; }
    else        { chip.style.background='#ffebee'; chip.style.color='#c62828'; chip.textContent='Reprobada'; }
  }
}

function guardarTodosCambios() {
  const btn = document.getElementById('btnGuardar');
  if (!btn) return;
  const cambios = [];
  // Recolectar todos los mid con algún control editable (grades o validez)
  const mids = new Set();
  document.querySelectorAll('[id^="cal_"],[id^="chk_"]').forEach(function(el) {
    mids.add(el.id.slice(4));
  });
  // Valor original con que se pintó el control (para enviar SOLO filas modificadas).
  // Antes se mandaban todas las filas: materias sin captura quedaban con promedio 0
  // y el ciclo pre-llenado (periodo actual) estampado aunque nadie las tocara.
  function _selOrig(sel) {
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].defaultSelected) return sel.options[i].value;
    }
    return sel.options.length ? sel.options[0].value : '';
  }
  mids.forEach(function(mid) {
    const calSel   = document.getElementById('cal_' + mid);
    const acrSel   = document.getElementById('acr_' + mid);
    const perInput = document.getElementById('per_' + mid);
    const chkInput = document.getElementById('chk_' + mid);
    const calCambio = (calSel   && calSel.value !== _selOrig(calSel))
                   || (acrSel   && acrSel.value !== _selOrig(acrSel))
                   || (perInput && perInput.value.trim() !== perInput.defaultValue.trim());
    const chkCambio = chkInput && chkInput.checked !== chkInput.defaultChecked;
    if (!calCambio && !chkCambio) return;
    cambios.push({
      mid:    mid,
      // Si solo cambió la validez, no se reescribe calificación/acr/ciclo
      val:    (calCambio && calSel)   ? calSel.value          : undefined,
      acr:    (calCambio && acrSel)   ? acrSel.value          : undefined,
      per:    (calCambio && perInput) ? perInput.value.trim() : undefined,
      valida: chkInput ? chkInput.checked : true
    });
  });
  if (!cambios.length) { alert('No hay cambios por guardar.'); return; }
  if (!window.opener || window.opener.closed) {
    alert('La ventana principal se cerró. Cierra esta boleta y ábrela de nuevo.');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Guardando...';
  window.opener.guardarBatchCalBoleta(_AID, cambios, function(ok, err) {
    btn.disabled = false;
    if (ok) {
      btn.textContent = '✓ Guardado';
      cambios.forEach(function(c) {
        // Lo guardado pasa a ser el nuevo "original" (un segundo Guardar no lo reenvía)
        ['cal_', 'acr_'].forEach(function(pre) {
          var s = document.getElementById(pre + c.mid);
          if (s) for (var i = 0; i < s.options.length; i++) s.options[i].defaultSelected = s.options[i].selected;
        });
        var pIn = document.getElementById('per_' + c.mid);
        if (pIn) pIn.defaultValue = pIn.value;
        var cIn = document.getElementById('chk_' + c.mid);
        if (cIn) cIn.defaultChecked = cIn.checked;
        var chip = document.getElementById('chip_' + c.mid);
        if (chip && c.val !== undefined) _actualizarChip(chip, c.val);
        if (c.val !== undefined) {
          var row = document.getElementById('row_' + c.mid);
          if (row) {
            if (!c.val) row.style.background = '';
            else if (c.val === 'NP') row.style.background = '#fff8f0';
            else row.style.background = parseInt(c.val, 10) >= 6 ? '#f0fdf4' : '#fff5f5';
          }
        }
      });
      setTimeout(function(){ btn.textContent = 'Guardar Cambios'; }, 2000);
    } else {
      btn.textContent = 'Guardar Cambios';
      alert('Error al guardar: ' + err);
    }
  });
}

function descargarPDF() {
  if (window.opener && typeof window.opener.descargarBoletaGlobalPDF === 'function') {
    window.opener.descargarBoletaGlobalPDF(_AID, _PERIODO_ACTUAL);
  } else {
    alert('No se puede generar el PDF desde esta ventana. Ábrela de nuevo desde el historial.');
  }
}
<\/script>
</body></html>`;

    w.document.open();
    w.document.write(html);
    w.document.close();

  } catch (error) {
    console.error('Error en verBoletaGlobalAlumno:', error);
    _escribirError(w, error.message);
  }
}

function _escribirError(w, msg) {
  try {
    w.document.open();
    w.document.write(`<html><body style="font-family:sans-serif;padding:40px;"><h2 style="color:red;margin-bottom:12px;">Error</h2><p>${msg}</p><br><button onclick="window.close()">Cerrar</button></body></html>`);
    w.document.close();
  } catch (_) {}
}

// ── PDF Boleta Global ─────────────────────────────────────────────────────────
// Lee de historialAcademico + calificaciones (fallback) + config (periodoAnterior).
// Layout 2 columnas: periodos impares izquierda, pares derecha.
// Se llama desde el popup via window.opener.
async function descargarBoletaGlobalPDF(alumnoId, periodoActual = 0) {
  try {
    if (typeof window.jspdf === 'undefined') {
      alert('Error: jsPDF no está cargado. Recarga la página.');
      return;
    }

    // Paso 1: historialAcademico para obtener carreraId
    const histDoc = await db.collection('historialAcademico').doc(alumnoId).get();

    if (!histDoc.exists) {
      alert('No se encontró historial académico para este alumno.\nVerifica que el historial haya sido generado.');
      return;
    }

    const data      = histDoc.data();
    const carreraId = data.carreraId || '';

    // Paso 2: calificaciones, config e inscripciones especiales activas en paralelo
    const [calSnap, configDoc, inscEspSnapPDF] = await Promise.all([
      db.collection('calificaciones').where('alumnoId', '==', alumnoId).get(),
      carreraId
        ? db.collection('config').doc(`periodo_${carreraId}`).get()
        : Promise.resolve({ exists: false }),
      db.collection('inscripcionesEspeciales').where('alumnoId', '==', alumnoId).where('activa', '==', true).get()
    ]);

    // Set de materias activas (especiales): si tiene inscripciones activas, es alumno especial
    const inscActivasPDF = new Set();
    inscEspSnapPDF.docs.forEach(d => {
      const mid = d.data().materiaId;
      if (mid) inscActivasPDF.add(mid);
    });
    const esEspecialPDF = inscActivasPDF.size > 0;

    // calMap: calificaciones por materiaId
    const calMap = {};
    calSnap.forEach(doc => {
      const d = doc.data();
      if (d.materiaId) calMap[d.materiaId] = d;
    });

    // periodoAnterior: fallback de periodo cuando historialAcademico aún no fue actualizado
    const periodoAnterior = configDoc.exists ? (configDoc.data().periodoAnterior || null) : null;

    // periodosAnio: desde caché sessionStorage (ya cargado al abrir la boleta) o fallback Firestore
    let _periodosAnio = 2;
    try {
      const _cached = JSON.parse(sessionStorage.getItem(_CACHE_KEY_MATERIAS + carreraId) || 'null');
      if (_cached && _cached.periodosAnio) _periodosAnio = Number(_cached.periodosAnio);
    } catch (_) {}
    if (_periodosAnio === 2 && carreraId) {
      try {
        const _carDoc = await db.collection('carreras').doc(carreraId).get();
        if (_carDoc.exists) _periodosAnio = Number(_carDoc.data().periodosAnio) || 2;
      } catch (_) {}
    }

    // Calificación efectiva desde calificaciones: ETS > extraordinario > promedio
    function _efectivaPDF(materiaId) {
      const d = calMap[materiaId];
      if (!d) return { cal: null, acr: null };
      if (d.ets != null)            return { cal: d.ets,            acr: 'ETS' };
      if (d.extraordinario != null) return { cal: d.extraordinario, acr: 'EXT' };
      if (d.promedio != null)       return { cal: d.promedio,       acr: d.acreditacion || 'ORD' };
      return { cal: null, acr: null };
    }

    const alumnoNombre  = data.alumnoNombre  || '-';
    const matricula     = data.matricula     || '-';
    const carreraNombre = data.carreraNombre || '-';
    const materias      = data.materias      || [];

    if (!materias.length) {
      alert('El historial académico no tiene materias registradas.');
      return;
    }

    const porPeriodo = {};
    materias.forEach(m => {
      const p = m.periodo;
      if (!porPeriodo[p]) porPeriodo[p] = [];
      porPeriodo[p].push(m);
    });
    Object.values(porPeriodo).forEach(arr =>
      arr.sort((a, b) => (a.materiaNombre || '').localeCompare(b.materiaNombre || '', 'es'))
    );
    const periodos = Object.keys(porPeriodo).map(Number).sort((a, b) => a - b);

    const { jsPDF } = window.jspdf;
    const doc        = new jsPDF({ format: 'letter' });
    const pageWidth  = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    const fecha = new Date().toLocaleDateString('es-MX', {
      year: 'numeric', month: 'long', day: 'numeric'
    });

    if (typeof agregarLogosAlPDF === 'function') agregarLogosAlPDF(doc, false);

    doc.setFontSize(14);
    doc.setFont(undefined, 'bold');
    doc.text('BOLETA GLOBAL DE CALIFICACIONES', pageWidth / 2, 25, { align: 'center' });
    doc.setLineWidth(0.5);
    doc.line(30, 28, pageWidth - 30, 28);

    doc.setFontSize(9);
    doc.setFont(undefined, 'normal');
    let y = 33;
    doc.text(`Alumno: ${alumnoNombre}`, 20, y);
    doc.text(`Fecha: ${fecha}`, pageWidth - 20, y, { align: 'right' });
    y += 4;
    doc.text(`Matricula: ${matricula}`, 20, y);
    y += 4;
    doc.text(`Carrera: ${carreraNombre}`, 20, y);
    y += 2;

    // col2X = (pageWidth + GAP) / 2: margen izq. del col. derecha = margen der. del col. izquierda
    const GAP   = 5;
    const col2X = (pageWidth + GAP) / 2; // ~110.45mm

    const _TIPO_PER  = _periodosAnio === 3 ? 'Cuatrimestre' : _periodosAnio === 4 ? 'Trimestre' : 'Semestre';
    const _ORDINALS  = ['1er','2do','3er','4to','5to','6to','7mo','8vo','9no','10mo'];
    const CAL_PALABRAS  = ['cero','uno','dos','tres','cuatro','cinco',
                           'seis','siete','ocho','nueve','diez'];

    function formatCal(cal) {
      if (cal === null || cal === undefined) return '-';
      if (String(cal).toUpperCase() === 'NP') return 'NP';
      const n = redondearCalificacion(cal);
      if (n === null || n === undefined || isNaN(Number(n))) return String(cal);
      return n + ' (' + (CAL_PALABRAS[n] || String(n)) + ')';
    }

    let counter = 0, totalSuma = 0, totalCount = 0;
    const leftRows  = [];
    const rightRows = [];

    const nivelStyle = { halign: 'center', fontStyle: 'bold',
                         fillColor: [255, 255, 255], textColor: [0, 0, 0],
                         cellPadding: { top: 1.5, bottom: 0.3, left: 1, right: 1 } };

    function agregarFilasNivel(periodo, target) {
      const label = (_ORDINALS[periodo - 1] || (periodo + 'o')) + ' ' + _TIPO_PER;
      target.push([{ content: label, colSpan: 5, styles: nivelStyle }]);
      porPeriodo[periodo].forEach(m => {
        if (m.valida === false) return;
        counter++;

        // Cursando: para especiales → basta con inscripción activa (activa=true es fuente de verdad;
        //           no se checa periodoAcademico porque el alumno puede estar retomando una materia reprobada)
        //           para normales  → semestre coincide con actual y sin periodoAcademico
        const cursando = esEspecialPDF
          ? inscActivasPDF.has(m.materiaId)
          : (periodoActual > 0 && Number(m.periodo) === periodoActual
              && !m.periodoAcademico && !calMap[m.materiaId]?.periodoAcademico);

        // Calificación efectiva:
        // - Si calMap tiene datos del MISMO ciclo que periodoAcademico → calMap (más fresco;
        //   cubre especiales cuya calificación fue capturada/actualizada después del cierre de periodo)
        // - Si calMap tiene ciclo distinto o no existe → historialAcademico (dato archivado)
        // - Sin periodoAcademico → calMap directo
        let calEfectiva, acrEfectiva;
        if (m.periodoAcademico) {
          const calInMap = calMap[m.materiaId];
          if (calInMap && calInMap.periodo === m.periodoAcademico) {
            const ef = _efectivaPDF(m.materiaId);
            calEfectiva = ef.cal;
            acrEfectiva = ef.acr;
          } else {
            // Sin doc en calificaciones (calInMap===undefined) + calificacion===0 → 0 de vigia, no real
            const esVigiaCero = !calInMap && m.calificacion === 0;
            calEfectiva = esVigiaCero ? null : m.calificacion;
            acrEfectiva = esVigiaCero ? null : m.acr;
          }
        } else {
          const ef = _efectivaPDF(m.materiaId);
          calEfectiva = ef.cal;
          acrEfectiva = ef.acr;
        }

        // Periodo de acreditación: historialAcademico → calMap → periodoAnterior (si hay calificación real)
        const periodoAcr = cursando ? ''
          : (m.periodoAcademico
             || calMap[m.materiaId]?.periodoAcademico
             || (calEfectiva != null ? (periodoAnterior || '') : ''));

        // Promedio: solo materias formalmente cerradas (periodoAcr set) con nota numérica (excluye NP y no cursadas)
        const calRed = cursando ? null : redondearCalificacion(calEfectiva);
        const calNum = (periodoAcr && calRed !== null && calRed !== undefined && calRed !== 'NP')
          ? Number(calRed) : NaN;
        if (!isNaN(calNum)) { totalSuma += calNum; totalCount++; }

        target.push([
          counter.toString(),
          m.materiaNombre || '-',
          acrEfectiva || m.acr || 'ORD',
          periodoAcr,
          cursando ? 'en curso' : formatCal(calEfectiva)
        ]);
      });
    }

    for (let i = 0; i < periodos.length; i += 2) {
      agregarFilasNivel(periodos[i], leftRows);
      if (periodos[i + 1]) agregarFilasNivel(periodos[i + 1], rightRows);
    }

    const tableComun = {
      theme: 'plain',
      headStyles: {
        fillColor: [108, 29, 69], textColor: 255,
        fontStyle: 'bold', halign: 'center', fontSize: 7
      },
      styles: {
        fontSize: 7,
        cellPadding: { top: 0.3, bottom: 0.3, left: 1, right: 1 }
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 5 },
        1: { halign: 'left' },
        2: { halign: 'center', cellWidth: 14 },
        3: { halign: 'center', cellWidth: 10 },
        4: { halign: 'center', cellWidth: 15 }
      }
    };

    // Hook: dibuja línea negra arriba y abajo de cada encabezado PRIMER/SEGUNDO/... NIVEL
    const VINO = [0, 0, 0];
    function hookNivel(data) {
      if (data.section !== 'body') return;
      const raw = data.cell.raw;
      if (!raw || typeof raw !== 'object' || raw.colSpan !== 5) return;
      const x1 = data.cell.x;
      const x2 = x1 + data.cell.width;
      data.doc.setDrawColor(VINO[0], VINO[1], VINO[2]);
      data.doc.setLineWidth(0.4);
      data.doc.line(x1, data.cell.y,                    x2, data.cell.y);
      data.doc.line(x1, data.cell.y + data.cell.height, x2, data.cell.y + data.cell.height);
    }

    const HEAD   = [['#', 'MATERIA', 'ACR', 'CICLO', 'CAL.']];
    const startY = y;

    // ── Columna izquierda ─────────────────────────────────────────────────────
    doc.autoTable({ ...tableComun, startY,
      margin: { left: 20, right: col2X, bottom: 44 },
      head: HEAD, body: leftRows,
      didDrawCell: hookNivel
    });
    const leftFinalY   = doc.lastAutoTable.finalY;
    const leftLastPage = doc.internal.getCurrentPageInfo().pageNumber;

    // Borde izq: tope en página 1, fondo en la última página de esta columna
    doc.setDrawColor(VINO[0], VINO[1], VINO[2]);
    doc.setLineWidth(0.4);
    doc.setPage(1);
    doc.line(20, startY,    pageWidth - col2X, startY);
    doc.setPage(leftLastPage);
    doc.line(20, leftFinalY, pageWidth - col2X, leftFinalY);

    // ── Columna derecha — siempre arranca desde página 1 ─────────────────────
    // Si la col izq desbordó a páginas adicionales, sin el setPage(1) la col der
    // comenzaría en la última página de la izq (dato desplazado).
    doc.setPage(1);
    doc.autoTable({ ...tableComun, startY,
      margin: { left: col2X, right: 20, bottom: 44 },
      head: HEAD, body: rightRows,
      didDrawCell: hookNivel
    });
    const rightFinalY   = doc.lastAutoTable.finalY;
    const rightLastPage = doc.internal.getCurrentPageInfo().pageNumber;

    // Borde der: tope en página 1, fondo en la última página de esta columna
    doc.setDrawColor(VINO[0], VINO[1], VINO[2]);
    doc.setLineWidth(0.4);
    doc.setPage(1);
    doc.line(col2X, startY,     pageWidth - 20, startY);
    doc.setPage(rightLastPage);
    doc.line(col2X, rightFinalY, pageWidth - 20, rightFinalY);

    // Ir a la última página para totales y firmas
    const maxLastPage = Math.max(leftLastPage, rightLastPage);
    doc.setPage(maxLastPage);
    y = (leftLastPage === rightLastPage
      ? Math.max(leftFinalY, rightFinalY)
      : leftLastPage > rightLastPage ? leftFinalY : rightFinalY) + 3;

    // Totales y firmas
    if (y + 46 > pageHeight) { doc.addPage(); y = 20; }

    const promGeneral = totalCount > 0 ? (totalSuma / totalCount).toFixed(1) : '-';
    doc.setFontSize(8);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(`Total de materias: ${totalCount}`, 20, y + 4);
    doc.text(`Promedio General: ${promGeneral}`, pageWidth - 20, y + 4, { align: 'right' });

    const firmasY = y + 26;
    doc.setLineWidth(0.3);
    doc.line(30,  firmasY, 90,  firmasY);
    doc.line(120, firmasY, 180, firmasY);
    // Títulos debajo de las líneas (pegados pero sin tocarlas)
    doc.setFontSize(7);
    doc.setFont(undefined, 'bold');
    doc.text('DIRECTOR GENERAL',        60,  firmasY + 3, { align: 'center' });
    doc.text('JEFE DE CONTROL ESCOLAR', 150, firmasY + 3, { align: 'center' });

    // Notas marginales en 2 columnas, debajo de las firmas
    const noteFs = 5.5;
    const noteLH = noteFs * 0.352778 * 1.3;
    const noteW  = (pageWidth - 45) / 2;
    doc.setFontSize(noteFs);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(60, 60, 60);

    const leftNoteLines = [
      '1.- ESCALA DE CALIFICACIONES 0 A 10, MINIMA APROBATORIA 6.',
      '2.- NO VALIDA SIN FIRMAS ORIGINALES QUE APARECEN EN ELLA.',
      '3.- ORIGINAL AL INTERESADO, COPIA AL EXPEDIENTE.'
    ];
    const rightNoteLines = doc.splitTextToSize(
      '* ACR: (ORD) CURSO ORDINARIO  (ETS) EVALUACION T. SUFICIENCIA  (EXT) EXAMEN EXTEMPORAL  (REC) RECURSAMIENTO  (FINAL) EXAMEN FINAL  (EQUI) EQUIVALENCIA',
      noteW
    );
    const noteStartY = firmasY + 9;
    doc.text(leftNoteLines,  20,                noteStartY);
    doc.text(rightNoteLines, pageWidth / 2 + 3, noteStartY);

    doc.save('BoletaGlobal_' + alumnoNombre.replace(/\s+/g, '_') + '.pdf');

  } catch (error) {
    console.error('Error al generar Boleta Global PDF:', error);
    alert('Error al generar PDF: ' + error.message);
  }
}

// ── Guarda todas las calificaciones editadas en batch desde la ventana hija
// Actualiza calificaciones/{alumnoId}_{mid} Y historialAcademico/{alumnoId}.materias[]
// para que el PDF (descargarBoletaGlobalPDF) lea acr, periodoAcademico y calificacion correctos.
window.guardarBatchCalBoleta = async function(alumnoId, cambios, callback) {
  if (_bgSoloConsulta()) {
    callback(false, 'Boleta Global es solo de consulta para coordinadores. Los cambios los hace Control Escolar.');
    return;
  }
  try {
    // Precalcular promedio solo para cambios que incluyen calificación
    const promedioMap = {};
    for (const { mid, val } of cambios) {
      if (val === undefined) continue; // solo validez, sin cambio de calificación
      if (!val) { promedioMap[mid] = null; }
      else if (val.toUpperCase() === 'NP') { promedioMap[mid] = 'NP'; }
      else {
        const num = parseInt(val, 10);
        if (isNaN(num) || num < 0 || num > 10) throw new Error('Calificación inválida: ' + val);
        promedioMap[mid] = num;
      }
    }
    const cambioMap = Object.fromEntries(cambios.map(c => [c.mid, c]));

    // Leer docs actuales en paralelo (para auditoría de cambios)
    const snapAntes = await Promise.all(
      cambios.map(({ mid }) => db.collection('calificaciones').doc(`${alumnoId}_${mid}`).get())
    );
    const datosAntes = {};
    snapAntes.forEach((snap, i) => {
      datosAntes[cambios[i].mid] = snap.exists ? snap.data() : {};
    });

    // 1. Actualizar calificaciones en batch
    const batch = db.batch();
    for (const { mid, val, acr, per, valida } of cambios) {
      const fields = {
        alumnoId:           alumnoId,
        materiaId:          mid,
        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
      };
      if (val !== undefined) {
        fields.promedio         = promedioMap[mid];
        fields.acreditacion     = acr || null;
        fields.periodoAcademico = per || null;
        fields.ets              = acr === 'ETS' ? promedioMap[mid] : null;
        fields.extraordinario   = acr === 'EXT' ? promedioMap[mid] : null;
      }
      if (valida !== undefined) fields.valida = valida !== false;
      batch.set(db.collection('calificaciones').doc(`${alumnoId}_${mid}`), fields, { merge: true });
    }
    await batch.commit();

    // El historial trae los nombres aunque la materia no tuviera calificación previa
    const histRef = db.collection('historialAcademico').doc(alumnoId);
    const histDoc = await histRef.get();
    const histData = histDoc.exists ? histDoc.data() : {};
    const nombreMateria = {};
    (histData.materias || []).forEach(m => { nombreMateria[m.materiaId] = m.materiaNombre; });

    // Registrar cambios en auditoría
    const usuarioBoleta = typeof usuarioActual !== 'undefined'
      ? usuarioActual
      : { uid: 'desconocido', nombre: 'Sistema', rol: 'sistema' };
    // Solo registrar auditoría para cambios que incluyen calificación
    for (const { mid, val, acr, per } of cambios) {
      if (val === undefined) continue;
      const docId = `${alumnoId}_${mid}`;
      const ant = datosAntes[mid];
      await registrarCambioCalificacion({
        docId,
        alumnoId,
        alumnoNombre:  ant.alumnoNombre  || histData.alumnoNombre || alumnoId,
        materiaId:     mid,
        materiaNombre: ant.materiaNombre || nombreMateria[mid] || mid,
        carreraId:     ant.carreraId     || histData.carreraId || null,
        periodo:       ant.periodo       || null,
        profesorId:     ant.profesorId,
        profesorNombre: ant.profesorNombre,
        antes: {
          promedio:       ant.promedio       ?? null,
          acreditacion:   ant.acreditacion   ?? null,
          periodoAcademico: ant.periodoAcademico ?? null
        },
        despues: {
          promedio:       promedioMap[mid],
          acreditacion:   acr || null,
          periodoAcademico: per || null
        },
        usuario: usuarioBoleta
      });
    }

    // 2. Actualizar historialAcademico.materias[] (calificacion, acr, periodoAcademico, valida)
    if (histDoc.exists) {
      const materias = (histDoc.data().materias || []).map(function(m) {
        const c = cambioMap[m.materiaId];
        if (!c) return m;
        const updated = Object.assign({}, m);
        if (c.val !== undefined) {
          updated.calificacion     = promedioMap[m.materiaId];
          updated.acr              = c.acr || null;
          updated.periodoAcademico = c.per || null;
        }
        if (c.valida !== undefined) updated.valida = c.valida !== false;
        return updated;
      });
      await histRef.update({
        materias:           materias,
        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
      });
    }

    callback(true, null);
  } catch (e) {
    callback(false, e.message);
  }
};
