// ===== FUNCIONES DE PERIODO - MODIFICADO PARA SOPORTAR DIFERENTES TIPOS =====

let _egresadosConfig = null;   // { carreraCodigo, numeroPeriodos, cicloActual }
let _egresadosPendientes = []; // alumnos del último periodo detectados al cerrar

// Protecciones de "Cambiar Periodo" (2026-12-16, tras el doble cambio accidental de MIP 2027-1 → 2027-3)
const DIAS_MINIMOS_ENTRE_CAMBIOS = 10; // TEMPORAL (2026-12-16, pedido del usuario): regresar a 30 cuando avise
const PCT_PENDIENTES_AVISO = 20;       // % de calificaciones sin capturar que pide confirmación extra
let _analisisCierre = null;            // { carreraId, asignaciones, esperadas, capturadas, pendientes, pct }
const SEGUNDOS_ESPERA_CAMBIO = 10;     // el botón "Avanzar" tarda en activarse para que se lea el aviso
let _cambioPeriodoEnCurso = false;     // evita doble clic / doble envío

// Cuenta cuántas calificaciones finales faltan en el ciclo que se va a cerrar.
// Esperadas = alumnos activos del grupo de cada asignación; capturadas = docs de calificaciones
// de esa materia+grupo con promedio y guardados después del último cambio de periodo
// (el codigoGrupo se repite cada generación, así no cuentan notas de ciclos viejos).
async function _analizarCierrePeriodo(carreraId, fechaCambioMs) {
  const [pmSnap, alumnosSnap] = await Promise.all([
    db.collection('profesorMaterias').where('carreraId', '==', carreraId).get(),
    db.collection('usuarios')
      .where('rol', '==', 'alumno')
      .where('carreraId', '==', carreraId)
      .where('activo', '==', true)
      .get()
  ]);
  const porGrupo = {};
  alumnosSnap.docs.forEach(d => { const cg = d.data().codigoGrupo; if (cg) porGrupo[cg] = (porGrupo[cg] || 0) + 1; });

  const pms = pmSnap.docs.map(d => d.data()).filter(pm => pm.materiaId && pm.codigoGrupo);
  const calSnaps = await Promise.all(pms.map(pm =>
    db.collection('calificaciones')
      .where('materiaId', '==', pm.materiaId)
      .where('codigoGrupo', '==', pm.codigoGrupo)
      .get()
  ));

  let esperadas = 0, capturadas = 0;
  pms.forEach((pm, i) => {
    const total = porGrupo[pm.codigoGrupo] || 0;
    const conNota = calSnaps[i].docs.filter(doc => {
      const c = doc.data();
      if (c.promedio === null || c.promedio === undefined) return false;
      const t = c.fechaActualizacion && typeof c.fechaActualizacion.toMillis === 'function' ? c.fechaActualizacion.toMillis() : null;
      return !fechaCambioMs || (t !== null && t >= fechaCambioMs);
    }).length;
    esperadas += total;
    capturadas += Math.min(conNota, total);
  });
  const pendientes = esperadas - capturadas;
  return {
    carreraId,
    asignaciones: pms.length,
    esperadas, capturadas, pendientes,
    pct: esperadas ? Math.round(pendientes * 100 / esperadas) : 0
  };
}

// MODIFICADO: Generar lista de periodos disponibles según el tipo de carrera
function generarPeriodos(periodosAnio = 2) {
  const periodos = [];
  for (let year = 2024; year <= 2030; year++) {
    for (let periodo = 1; periodo <= periodosAnio; periodo++) {
      periodos.push(`${year}-${periodo}`);
    }
  }
  return periodos;
}

// NUEVA FUNCIÓN: Calcular siguiente periodo basado en el tipo de carrera
function calcularSiguientePeriodo(periodoActual, periodosAnio = 2) {
  const [year, periodo] = periodoActual.split('-').map(n => parseInt(n));
  
  if (periodo < periodosAnio) {
    // Todavía hay periodos en el año actual
    return `${year}-${periodo + 1}`;
  } else {
    // Pasar al primer periodo del siguiente año
    return `${year + 1}-1`;
  }
}

// NUEVA FUNCIÓN: Obtener nombre del periodo según el tipo
function obtenerNombrePeriodo(periodosAnio) {
  switch(periodosAnio) {
    case 2: return 'Semestre';
    case 3: return 'Cuatrimestre';
    case 4: return 'Trimestre';
    default: return 'Periodo';
  }
}

// Cargar periodo actual de la carrera
async function cargarPeriodoCarrera(carreraId) {
  try {
    const docRef = db.collection('config').doc(`periodo_${carreraId}`);
    const doc = await docRef.get();
    
    if (doc.exists) {
      return doc.data().periodo || '2026-1';
    } else {
      // Crear documento inicial si no existe
      await docRef.set({
        carreraId: carreraId,
        periodo: '2026-1',
        fechaCambio: firebase.firestore.FieldValue.serverTimestamp(),
        periodoAnterior: null
      });
      return '2026-1';
    }
  } catch (error) {
    console.error('Error al cargar periodo de carrera:', error);
    return '2026-1';
  }
}

// MODIFICADO: Mostrar modal de cambio de periodo con cálculo automático según tipo de carrera
async function mostrarCambioPeriodo(carreraId, periodoActual) {
  try {
    // Obtener información de la carrera para saber el tipo de periodo
    const carreraDoc = await db.collection('carreras').doc(carreraId).get();
    
    if (!carreraDoc.exists) {
      alert('Error: Carrera no encontrada');
      return;
    }
    
    const carreraData = carreraDoc.data();
    const periodosAnio = carreraData.periodosAnio || 2; // Por defecto semestral
    const tipoPeriodoNombre = carreraData.tipoPeriodoNombre || 'Semestral';
    const nombrePeriodo = obtenerNombrePeriodo(periodosAnio);
    
    // Calcular siguiente periodo automáticamente según el tipo de carrera
    const siguientePeriodo = calcularSiguientePeriodo(periodoActual, periodosAnio);

    // ── Protección 1: no permitir dos cambios seguidos ──
    const configDoc = await db.collection('config').doc(`periodo_${carreraId}`).get();
    const cfg = configDoc.exists ? configDoc.data() : {};
    const fechaCambioMs = cfg.fechaCambio && typeof cfg.fechaCambio.toMillis === 'function' ? cfg.fechaCambio.toMillis() : null;
    const diasDesdeCambio = fechaCambioMs ? Math.floor((Date.now() - fechaCambioMs) / 86400000) : null;
    if (diasDesdeCambio !== null && diasDesdeCambio < DIAS_MINIMOS_ENTRE_CAMBIOS) {
      const quien = cfg.cambiadoPor && cfg.cambiadoPor.nombre ? ` por ${cfg.cambiadoPor.nombre}` : '';
      document.getElementById('contenidoModal').innerHTML = `
        <div style="background: white; padding: 30px; border-radius: 15px; max-width: 560px; margin: 20px auto;">
          <h3 style="margin: 0 0 15px 0; color: #c62828;">Cambio de periodo bloqueado</h3>
          <p>El periodo de <strong>${carreraData.nombre}</strong> ya se cambió a <strong>${periodoActual}</strong>
             hace ${diasDesdeCambio} día(s)${quien} (${new Date(fechaCambioMs).toLocaleDateString('es-MX')}).</p>
          <p>Para evitar cierres por error, no se permite otro cambio antes de ${DIAS_MINIMOS_ENTRE_CAMBIOS} días.
             Si de verdad es necesario, comunícate con el administrador del sistema.</p>
          <button type="button" onclick="cerrarModal()" style="width: 100%; padding: 12px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">Entendido</button>
        </div>`;
      document.getElementById('modalGenerico').style.display = 'flex';
      return;
    }

    // ── Protección 2: ¿el ciclo ya terminó? (calificaciones finales pendientes) ──
    document.getElementById('contenidoModal').innerHTML = `
      <div style="background: white; padding: 30px; border-radius: 15px; max-width: 500px; margin: 20px auto; text-align: center;">
        Revisando calificaciones del periodo ${periodoActual}...
      </div>`;
    document.getElementById('modalGenerico').style.display = 'flex';
    _analisisCierre = null;
    try {
      _analisisCierre = await _analizarCierrePeriodo(carreraId, fechaCambioMs);
    } catch (e) {
      console.warn('No se pudo revisar el avance de calificaciones:', e);
    }
    const an = _analisisCierre;
    let avisoCierreHTML = '';
    if (an && an.asignaciones === 0) {
      avisoCierreHTML = `
        <div style="background: #ffebee; border-left: 4px solid #c62828; padding: 15px; border-radius: 4px; margin-bottom: 20px;">
          <strong>No hay asignaciones de profesores en este periodo.</strong>
          <p style="margin: 5px 0 0 0;">No hay grupos ni calificaciones que cerrar. Si el periodo ${periodoActual} apenas empezó, <strong>no cambies el periodo</strong>.</p>
        </div>`;
    } else if (an && an.esperadas > 0) {
      const alto = an.pct >= PCT_PENDIENTES_AVISO;
      avisoCierreHTML = `
        <div style="background: ${alto ? '#ffebee' : '#e8f5e9'}; border-left: 4px solid ${alto ? '#c62828' : '#4caf50'}; padding: 15px; border-radius: 4px; margin-bottom: 20px;">
          <strong>Calificaciones finales del periodo ${periodoActual}:</strong>
          <p style="margin: 5px 0 0 0;">Capturadas ${an.capturadas} de ${an.esperadas} — <strong>faltan ${an.pendientes} (${an.pct}%)</strong>.</p>
          ${alto ? '<p style="margin: 5px 0 0 0;">El periodo parece <strong>no haber terminado</strong>. Si cambias ahora, las calificaciones incompletas quedarán cerradas en el historial.</p>' : ''}
        </div>`;
    }
    
    const html = `
      <div style="background: white; padding: 30px; border-radius: 15px; max-width: 700px; margin: 20px auto;">
        <h3 style="margin: 0 0 20px 0; color: #216A32;">Cambiar Periodo Académico</h3>
        
        <div style="background: #f0f4ff; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #667eea;">
          <div style="display: flex; align-items: center; gap: 10px;">
            <strong style="color: #333;">Carrera:</strong>
            <span style="color: #666;">${carreraData.nombre}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 10px; margin-top: 5px;">
            <strong style="color: #333;">Tipo de periodo:</strong>
            <span style="color: #666;">${tipoPeriodoNombre} (${periodosAnio} ${periodosAnio > 1 ? 'periodos' : 'periodo'} por año)</span>
          </div>
        </div>
        
        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
          <div style="display: flex; align-items: center; justify-content: space-around; gap: 20px;">
            <div style="text-align: center;">
              <div style="font-size: 0.9rem; color: #666; margin-bottom: 5px;">${nombrePeriodo} actual:</div>
              <div style="font-size: 2rem; font-weight: bold; color: #216A32;">${periodoActual}</div>
            </div>
            
            <div style="font-size: 3rem; color: #999;">→</div>
            
            <div style="text-align: center;">
              <div style="font-size: 0.9rem; color: #666; margin-bottom: 5px;">Siguiente ${nombrePeriodo.toLowerCase()}:</div>
              <div style="font-size: 2rem; font-weight: bold; color: #1976d2;">${siguientePeriodo}</div>
            </div>
          </div>
        </div>
        
        ${avisoCierreHTML}

        <div style="background: #e8f5e9; border-left: 4px solid #4caf50; padding: 15px; border-radius: 4px; margin-bottom: 20px;">
          <strong>Acciones al cambiar periodo:</strong>
          <ul style="margin: 10px 0; padding-left: 20px;">
            <li>Se archivará 1 registro por grupo con todas las materias y profesores del periodo</li>
            <li>Las asignaciones de profesores se eliminarán (armar grupos desde cero)</li>
            <li>Las calificaciones se guardarán en el historial y en el historial académico de cada alumno</li>
            <li>Las materias dejarán de mostrarse como "Cursando" en Boleta Global</li>
          </ul>
        </div>
        <div style="background: #fff3e0; border-left: 4px solid #ff9800; padding: 15px; border-radius: 4px; margin-bottom: 20px;">
          <strong>Avance de alumnos — manual:</strong>
          <p style="margin: 5px 0 0 0;">Los alumnos <strong>no avanzan automáticamente</strong>. Después del cambio de periodo, ve a "Gestionar Alumnos" y avanza o desactiva cada alumno individualmente.</p>
        </div>
        
        <div style="background: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; border-radius: 4px; margin-bottom: 20px;">
          <strong>IMPORTANTE:</strong>
          <p style="margin: 5px 0 0 0;">Esta acción solo afectará a tu carrera. Otras carreras mantienen su periodo independiente.</p>
        </div>
        
        <div style="background: #f8d7da; border-left: 4px solid #dc3545; padding: 15px; border-radius: 4px; margin-bottom: 20px;">
          <strong>ADVERTENCIA:</strong>
          <p style="margin: 5px 0 0 0;">Esta acción no se puede deshacer. Verifica que todo esté correcto antes de continuar.</p>
        </div>
        
        <form onsubmit="ejecutarCambioPeriodoCarrera(event, '${carreraId}', '${periodoActual}', '${siguientePeriodo}', ${periodosAnio}, ${carreraData.numeroPeriodos || 9})">
          <div style="display: flex; gap: 10px;">
            <button type="submit" id="btnAvanzarPeriodo" disabled style="flex: 1; padding: 14px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1.1rem;">
              Avanzar a ${siguientePeriodo}
            </button>
            <button type="button" onclick="cerrarModal()" style="flex: 1; padding: 14px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1.1rem;">
              Cancelar
            </button>
          </div>
        </form>
      </div>
    `;
    
    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';
    _esperarBotonCambio(document.getElementById('btnAvanzarPeriodo'), `Avanzar a ${siguientePeriodo}`);
    
  } catch (error) {
    console.error('Error al mostrar modal de cambio de periodo:', error);
    alert('Error al cargar información de la carrera');
  }
}

// Activa el botón después de la cuenta regresiva
function _esperarBotonCambio(btn, texto) {
  let resta = SEGUNDOS_ESPERA_CAMBIO;
  const pintar = () => {
    btn.textContent = resta > 0 ? `${texto} (${resta})` : texto;
    btn.disabled = resta > 0;
    btn.style.opacity = resta > 0 ? '0.5' : '1';
  };
  pintar();
  const reloj = setInterval(() => {
    resta--;
    pintar();
    if (resta <= 0) clearInterval(reloj);
  }, 1000);
}

// MODIFICADO: Ejecutar cambio de periodo con validación del tipo de periodo
async function ejecutarCambioPeriodoCarrera(event, carreraId, periodoActual, siguientePeriodo, periodosAnio, numeroPeriodos) {
  numeroPeriodos = numeroPeriodos || 9;
  event.preventDefault();

  // ── Protección 3: doble clic / doble envío ──
  if (_cambioPeriodoEnCurso) return;
  const btnSubmit = event.submitter || (event.target && event.target.querySelector('button[type="submit"]'));
  const liberar = () => { _cambioPeriodoEnCurso = false; if (btnSubmit) btnSubmit.disabled = false; };
  _cambioPeriodoEnCurso = true;
  if (btnSubmit) btnSubmit.disabled = true;
  
  // El nuevoPeriodo ya viene como parámetro calculado
  const nuevoPeriodo = siguientePeriodo;
  const nombrePeriodo = obtenerNombrePeriodo(periodosAnio);
  
  const confirmacion = confirm(
    `CONFIRMAR CAMBIO DE PERIODO\n\n` +
    `De: ${periodoActual}\n` +
    `A: ${nuevoPeriodo}\n` +
    `Tipo: ${nombrePeriodo} (${periodosAnio} periodos por año)\n\n` +
    `Esta acción:\n` +
    `- Archivará los grupos del periodo con sus asignaciones de profesores\n` +
    `- Eliminará asignaciones de profesores (armar grupos desde cero)\n` +
    `- Guardará calificaciones en historial y actualizará historial académico\n\n` +
    `Los alumnos NO avanzan automáticamente.\n` +
    `Avanza a cada alumno manualmente desde "Gestionar Alumnos".\n\n` +
    `¿Continuar?`
  );
  
  if (!confirmacion) { liberar(); return; }

  // Confirmación extra si el periodo parece no haber terminado
  const an = (_analisisCierre && _analisisCierre.carreraId === carreraId) ? _analisisCierre : null;
  if (an && (an.asignaciones === 0 || (an.esperadas > 0 && an.pct >= PCT_PENDIENTES_AVISO))) {
    const motivo = an.asignaciones === 0
      ? 'No hay asignaciones de profesores: el periodo no tiene nada que cerrar.'
      : `Faltan ${an.pendientes} de ${an.esperadas} calificaciones finales (${an.pct}%).`;
    if (!confirm(`⚠️ EL PERIODO ${periodoActual} PARECE NO HABER TERMINADO\n\n${motivo}\n\n¿Seguro que quieres cerrarlo de todos modos?`)) {
      liberar();
      return;
    }
  }

  try {
    // Mostrar progreso
    document.getElementById('contenidoModal').innerHTML = `
      <div style="background: white; padding: 40px; border-radius: 15px; text-align: center; max-width: 500px; margin: 20px auto;">
        <div style="font-size: 18px; font-weight: 600; margin-bottom: 20px;">Cambiando periodo...</div>
        <div style="color: #666; margin-bottom: 20px;">Por favor espera, esto puede tomar unos momentos.</div>
        <div style="background: #e0e0e0; height: 8px; border-radius: 4px; overflow: hidden;">
          <div id="progressBar" style="background: linear-gradient(90deg, #667eea, #764ba2); height: 100%; width: 0%; transition: width 0.3s;"></div>
        </div>
        <div id="progressText" style="margin-top: 10px; color: #666; font-size: 14px;">Iniciando...</div>
      </div>
    `;
    
    const progressBar = document.getElementById('progressBar');
    const progressText = document.getElementById('progressText');
    
    let gruposArchivados = 0;
    let asignacionesDesactivadas = 0;
    let calificacionesArchivadas = 0;
    let inscripcionesEspCerradas = 0;

    // 1. ARCHIVAR GRUPOS (15%)
    progressBar.style.width = '15%';
    progressText.textContent = 'Archivando grupos...';

    await archivarGrupos(carreraId, periodoActual);
    gruposArchivados = await contarGruposArchivados(carreraId, periodoActual);

    // 2. CARGAR ALUMNOS para historialAcademico (sin avanzarlos)
    progressBar.style.width = '25%';
    progressText.textContent = 'Cargando datos de alumnos...';

    const [alumnosSnap, carreraDoc] = await Promise.all([
      db.collection('usuarios')
        .where('rol', '==', 'alumno')
        .where('carreraId', '==', carreraId)
        .where('activo', '==', true)
        .get(),
      db.collection('carreras').doc(carreraId).get()
    ]);

    const carreraCodigo = carreraDoc.exists ? (carreraDoc.data().codigo || carreraId) : carreraId;

    const alumnoDataMap = {};
    alumnosSnap.docs.forEach(doc => {
      const a = doc.data();
      alumnoDataMap[doc.id] = {
        nombre: a.nombre,
        matricula: a.matricula,
        especial: a.tipoAlumno === 'especial',
        // Especial sin grupo: solo cursa lo que tiene inscrito, no todo su semestre
        soloInscripciones: a.tipoAlumno === 'especial' && !a.codigoGrupo,
        semestreActual: a.semestreActual || Number(a.periodo) || null,
        periodo: Number(a.periodo) || 1,
        turno: a.turno || '1',
        orden: String(a.orden || '01').padStart(2, '0')
      };
    });

    // 3. ARCHIVAR CALIFICACIONES (50%)
    progressBar.style.width = '50%';
    progressText.textContent = 'Archivando calificaciones...';

    const resultCals = await archivarCalificaciones(carreraId, periodoActual);
    calificacionesArchivadas = resultCals.contador;

    // 3.5 ACTUALIZAR HISTORIAL ACADÉMICO (incluye periodoAcademico en materias[])
    progressBar.style.width = '70%';
    progressText.textContent = 'Actualizando historial académico...';

    await actualizarHistorialAcademico(carreraId, periodoActual, resultCals.docs, alumnoDataMap, nuevoPeriodo);

    // 3.6 CERRAR INSCRIPCIONES ESPECIALES
    progressBar.style.width = '75%';
    progressText.textContent = 'Procesando alumnos especiales...';

    inscripcionesEspCerradas = await cerrarInscripcionesEspeciales(carreraId, periodoActual, resultCals.docs, alumnoDataMap);

    // 4. ELIMINAR ASIGNACIONES DEL PERIODO (para que el coordinador arme grupos nuevos)
    progressBar.style.width = '85%';
    progressText.textContent = 'Eliminando asignaciones del periodo...';

    // Borrar TODAS las asignaciones de la carrera (sin filtro de periodo para no depender de índices)
    const asignacionesSnap = await db.collection('profesorMaterias')
      .where('carreraId', '==', carreraId)
      .get();

    for (let i = 0; i < asignacionesSnap.docs.length; i += 499) {
      const batchDel = db.batch();
      asignacionesSnap.docs.slice(i, i + 499).forEach(doc => {
        batchDel.delete(doc.ref);
        asignacionesDesactivadas++;
      });
      await batchDel.commit();
    }
    
    // 4.5 LIMPIAR HORARIOS DEL PERIODO (quedan obsoletos al cambiar periodo)
    try {
      const horariosSnap = await db.collection('horarios')
        .where('carreraId', '==', carreraId)
        .get();
      if (!horariosSnap.empty) {
        const batchH = db.batch();
        horariosSnap.forEach(doc => batchH.delete(doc.ref));
        await batchH.commit();
      }
    } catch (e) {
      console.warn('No se pudieron limpiar horarios:', e);
    }

    // 5. ACTUALIZAR CONFIGURACION DEL PERIODO (10%)
    progressBar.style.width = '95%';
    progressText.textContent = 'Actualizando configuración...';
    
    // Bitácora: quién hizo el cambio (mismo write, sin costo extra)
    const u = (typeof usuarioActual !== 'undefined' && usuarioActual) ? usuarioActual : {};
    const cambiadoPor = {
      uid:    u.uid || (firebase.auth().currentUser || {}).uid || null,
      nombre: u.nombre || '',
      rol:    u.rol || ''
    };
    await db.collection('config').doc(`periodo_${carreraId}`).update({
      periodo: nuevoPeriodo,
      periodoAnterior: periodoActual,
      fechaCambio: firebase.firestore.FieldValue.serverTimestamp(),
      cambiadoPor,
      bitacora: firebase.firestore.FieldValue.arrayUnion({
        de: periodoActual,
        a: nuevoPeriodo,
        ...cambiadoPor,
        fecha: new Date().toISOString()
      })
    });
    
    // 6. COMPLETADO
    progressBar.style.width = '100%';
    progressText.textContent = 'Cambio completado!';

    // Detectar alumnos que completaron el último periodo de la carrera
    _egresadosPendientes = Object.entries(alumnoDataMap)
      .filter(([, a]) => a.periodo >= numeroPeriodos)
      .map(([uid, a]) => ({ uid, nombre: a.nombre || '', matricula: a.matricula || '', semActual: a.semestreActual, especial: a.especial }));
    _egresadosConfig = { carreraCodigo, numeroPeriodos, cicloActual: nuevoPeriodo };

    // Mostrar resumen
    setTimeout(() => {
      const egresadosHTML = _egresadosPendientes.length === 0 ? '' : (() => {
        const filas = _egresadosPendientes.map((a, i) =>
          '<div id="egresado_' + i + '" style="display:flex;justify-content:space-between;align-items:center;padding:9px 12px;background:white;border-radius:6px;">' +
            '<div><span style="font-weight:600;">' + a.nombre + '</span>' +
            (a.matricula ? '<span style="color:#888;font-size:0.85rem;margin-left:8px;">' + a.matricula + '</span>' : '') +
            (a.especial ? '<span style="color:#555;font-size:0.8rem;margin-left:8px;">Especial: revisar si aún debe materias</span>' : '') +
            '</div>' +
            '<button onclick="_marcarPasanteIndividual(' + i + ',this)" style="padding:5px 12px;background:#7986cb;color:white;border:none;border-radius:4px;cursor:pointer;font-size:0.85rem;">Pasante</button>' +
          '</div>'
        ).join('');
        return `
          <div style="background:#e8eaf6;border-left:4px solid #3f51b5;padding:15px;border-radius:8px;margin-bottom:15px;">
            <h4 style="margin:0 0 8px 0;color:#283593;">Alumnos que completaron el último ${nombrePeriodo.toLowerCase()} (${_egresadosPendientes.length})</h4>
            <p style="margin:0 0 12px 0;font-size:0.875rem;color:#555;">Puedes marcarlos como Pasantes ahora o desde "Gestionar Alumnos".</p>
            <button onclick="_marcarTodosPasantes(this)" style="margin-bottom:12px;padding:9px 18px;background:#3f51b5;color:white;border:none;border-radius:6px;font-weight:600;cursor:pointer;">Marcar todos como Pasantes</button>
            <div style="display:grid;gap:6px;">${filas}</div>
          </div>
        `;
      })();

      const html = `
        <div style="background: white; padding: 30px; border-radius: 15px; max-width: 600px; margin: 20px auto;">
          <h3 style="margin: 0 0 20px 0; color: #216A32; text-align: center;">
            Cambio de Periodo Completado
          </h3>
          
          <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
            <div style="text-align: center; margin-bottom: 15px;">
              <div style="font-size: 0.9rem; color: #666;">Periodo actualizado:</div>
              <div style="font-size: 2rem; font-weight: bold; color: #1976d2;">${nuevoPeriodo}</div>
            </div>
          </div>
          
          <div style="background: #e8f5e9; border-radius: 8px; padding: 20px; margin-bottom: 15px;">
            <h4 style="margin: 0 0 15px 0; color: #2e7d32;">Resumen de acciones:</h4>
            <div style="display: grid; gap: 10px;">
              <div style="display: flex; justify-content: space-between; padding: 8px; background: white; border-radius: 4px;">
                <span>Grupos archivados:</span>
                <strong>${gruposArchivados}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 8px; background: white; border-radius: 4px;">
                <span>Calificaciones archivadas:</span>
                <strong>${calificacionesArchivadas}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 8px; background: white; border-radius: 4px;">
                <span>Asignaciones de profesores eliminadas:</span>
                <strong>${asignacionesDesactivadas}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 8px; background: white; border-radius: 4px;">
                <span>Inscripciones especiales cerradas:</span>
                <strong>${inscripcionesEspCerradas}</strong>
              </div>
            </div>
          </div>

          <div style="background: #fff3e0; border-left: 4px solid #ff9800; padding: 15px; border-radius: 4px; margin-bottom: 15px;">
            <strong>Siguiente paso — Alumnos:</strong>
            <p style="margin: 5px 0 0 0;">
              Los alumnos <strong>no avanzan automáticamente</strong>. Ve a "Gestionar Alumnos"
              y usa el botón <em>Avanzar Periodo</em> o <em>Desactivar</em> en cada alumno.
            </p>
          </div>

          ${egresadosHTML}

          <button onclick="location.reload()" style="width: 100%; padding: 14px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1.1rem;">
            Actualizar Panel
          </button>
        </div>
      `;
      
      document.getElementById('contenidoModal').innerHTML = html;
    }, 1000);
    
  } catch (error) {
    console.error('Error al cambiar periodo:', error);
    liberar();
    
    document.getElementById('contenidoModal').innerHTML = `
      <div style="background: white; padding: 30px; border-radius: 15px; max-width: 500px; margin: 20px auto;">
        <h3 style="color: #d32f2f; text-align: center; margin: 0 0 20px 0;">Error al Cambiar Periodo</h3>
        <div style="background: #ffebee; border-left: 4px solid #f44336; padding: 15px; border-radius: 4px; margin-bottom: 20px;">
          <p style="margin: 0; color: #c62828;">${error.message}</p>
        </div>
        <button onclick="cerrarModal()" style="width: 100%; padding: 12px; background: #667eea; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
          Cerrar
        </button>
      </div>
    `;
  }
}

// Calcula el nuevo codigoGrupo en formato CARRERA-SSGG (ej: "TIAC-1201" → "TIAC-1301")
function calcularNuevoCodigoGrupo(codigoGrupoActual, nuevoSemestre) {
  if (!codigoGrupoActual) return null;
  const guion = codigoGrupoActual.lastIndexOf('-');
  if (guion === -1) return null;
  const carrera = codigoGrupoActual.substring(0, guion);
  const sufijo = codigoGrupoActual.substring(guion + 1);
  if (sufijo.length < 4) return null;
  const grupoNum = sufijo.substring(2, 4);
  const nuevoSemestreStr = nuevoSemestre.toString().padStart(2, '0');
  return `${carrera}-${nuevoSemestreStr}${grupoNum}`;
}

// Archivar grupos del periodo que termina.
// Crea 1 documento en historialGrupos por codigoGrupo con todas las materias y profesores
// que tuvieron asignación ese periodo (fuente: profesorMaterias).
// También marca los documentos de grupos como activo:false.
async function archivarGrupos(carreraId, periodoActual) {
  try {
    // No filtrar por profesorMaterias.periodo: ese campo puede ser número de grado (1,2,3...)
    // o ciclo escolar ('2026-1') dependiendo de cuándo se creó. Al cambiar periodo se borran
    // TODOS los docs de profesorMaterias de la carrera (paso 4), así que todos son del ciclo actual.
    const [pmSnap, gruposSnap] = await Promise.all([
      db.collection('profesorMaterias')
        .where('carreraId', '==', carreraId)
        .get(),
      db.collection('grupos')
        .where('carreraId', '==', carreraId)
        .where('activo', '==', true)
        .get()
    ]);

    // Agrupar asignaciones por codigoGrupo
    const byGrupo = {};
    pmSnap.docs.forEach(doc => {
      const pm = doc.data();
      const cg = pm.codigoGrupo;
      if (!cg) return;
      if (!byGrupo[cg]) {
        byGrupo[cg] = { turno: pm.turno || null, turnoNombre: pm.turnoNombre || '', materias: [] };
      }
      byGrupo[cg].materias.push({
        materiaId:     pm.materiaId     || '',
        materiaNombre: pm.materiaNombre || '',
        materiaCodigo: pm.materiaCodigo || '',
        profesorId:    pm.profesorId    || '',
        profesorNombre: pm.profesorNombre || ''
      });
    });

    let batch = db.batch();
    let batchCount = 0;

    // 1 documento por codigoGrupo con todas las materias/profesores
    for (const [codigoGrupo, data] of Object.entries(byGrupo)) {
      const histRef = db.collection('historialGrupos').doc();
      batch.set(histRef, {
        codigoGrupo,
        carreraId,
        periodoAcademico: periodoActual,
        turno:       data.turno,
        turnoNombre: data.turnoNombre,
        materias:    data.materias,
        fechaArchivado: firebase.firestore.FieldValue.serverTimestamp()
      });
      batchCount++;
      if (batchCount === 499) { await batch.commit(); batch = db.batch(); batchCount = 0; }
    }

    // Marcar grupos como archivados
    gruposSnap.docs.forEach(doc => {
      batch.update(doc.ref, {
        activo: false,
        archivado: true,
        fechaArchivado: firebase.firestore.FieldValue.serverTimestamp()
      });
      batchCount++;
    });

    if (batchCount > 0) await batch.commit();
    console.log(`Grupos archivados: ${Object.keys(byGrupo).length} grupos, ${pmSnap.size} asignaciones`);

  } catch (error) {
    console.error('Error al archivar grupos:', error);
    throw error;
  }
}

// Contar grupos archivados en el periodo
async function contarGruposArchivados(carreraId, periodo) {
  try {
    const snap = await db.collection('historialGrupos')
      .where('carreraId', '==', carreraId)
      .where('periodoAcademico', '==', periodo)
      .get();
    return snap.size;
  } catch (error) {
    console.error('Error al contar grupos archivados:', error);
    return 0;
  }
}

// Archivar calificaciones del periodo que cierra.
// NO filtra por calificaciones.periodo: ese campo puede ser número de grado (1, 2, 3...)
// en lugar del ciclo escolar ('2026-1') si los profesores guardaron con profesorMaterias
// ya corregidos por el Vigía anterior. Se usa profesorMaterias (aún activos en paso 3,
// se borran en paso 4) como scope del periodo actual: materiaId + codigoGrupo.
async function archivarCalificaciones(carreraId, periodoActual) {
  try {
    const pmSnap = await db.collection('profesorMaterias')
      .where('carreraId', '==', carreraId)
      .get();

    let calDocs = [];

    if (!pmSnap.empty) {
      // Consultar calificaciones por materia+grupo en paralelo (scope confiable del ciclo actual)
      const calSnaps = await Promise.all(
        pmSnap.docs.map(pm => {
          const d = pm.data();
          return db.collection('calificaciones')
            .where('materiaId', '==', d.materiaId)
            .where('codigoGrupo', '==', d.codigoGrupo)
            .get();
        })
      );
      // Deduplicar por docId (alumno especial puede aparecer en varias asignaciones)
      const docsMap = {};
      calSnaps.forEach(snap => snap.docs.forEach(doc => { docsMap[doc.id] = doc; }));
      calDocs = Object.values(docsMap);
    } else {
      // Sin profesorMaterias disponibles (caso inesperado): leer todo por carreraId
      console.warn('archivarCalificaciones: sin profesorMaterias activos, fallback por carreraId');
      const snap = await db.collection('calificaciones').where('carreraId', '==', carreraId).get();
      calDocs = snap.docs;
    }

    let batch = db.batch();
    let batchCount = 0;
    let contador = 0;

    for (const calDoc of calDocs) {
      const historialRef = db.collection('historialCalificaciones').doc();
      batch.set(historialRef, {
        ...calDoc.data(),
        calificacionOriginalId: calDoc.id,
        periodoArchivado: periodoActual,
        fechaArchivado: firebase.firestore.FieldValue.serverTimestamp()
      });
      contador++;
      batchCount++;

      if (batchCount === 499) {
        await batch.commit();
        batch = db.batch();
        batchCount = 0;
      }
    }

    if (batchCount > 0) {
      await batch.commit();
    }

    console.log(`Calificaciones archivadas: ${contador}`);
    return { contador, docs: calDocs };

  } catch (error) {
    console.error('Error al archivar calificaciones:', error);
    throw error;
  }
}

// Calificación final efectiva del alumno en una materia:
// ETS tiene prioridad, luego EXT, luego la ordinaria (promedio).
function _calificacionFinal(cal) {
  if (cal.ets !== null && cal.ets !== undefined)              return { calificacion: cal.ets,            acr: 'ETS' };
  if (cal.extraordinario !== null && cal.extraordinario !== undefined) return { calificacion: cal.extraordinario, acr: 'EXT' };
  const prom = cal.promedio ?? null;
  return { calificacion: prom, acr: prom !== null ? (cal.acreditacion || 'ORD') : null };
}

// Materia que ya estaba cerrada en el historial y el especial volvió a cursar:
// devuelve la calificación nueva, o null si se debe conservar la que ya tiene.
function _notaDeRecursada(mat, cal, fechaCambioMs, periodoActual) {
  if (!cal) return null;
  const nueva = _calificacionFinal(cal);
  if (nueva.calificacion === null) return null;

  // Guardada antes de este ciclo → es la nota vieja (el codigoGrupo se repite cada generación)
  const f = cal.fechaActualizacion;
  const t = f && typeof f.toMillis === 'function' ? f.toMillis() : null;
  if (fechaCambioMs && (t === null || t < fechaCambioMs)) return null;

  // Misma nota y de otro ciclo (p. ej. editada en Boleta Global) → no moverla de ciclo
  const igual = String(nueva.calificacion) === String(mat.calificacion ?? '');
  if (igual && (!fechaCambioMs || (cal.periodoAcademico && cal.periodoAcademico !== periodoActual))) return null;

  // Nunca cambiar una aprobada por una reprobada
  const aprobada = c => c !== null && c !== undefined && c !== 'NP' && Number(c) >= 6;
  if (aprobada(mat.calificacion) && !aprobada(nueva.calificacion)) return null;

  return nueva;
}

// Cierra las materias de inscripcionesEspeciales activas del periodo:
//   · Actualiza historialAcademico poniendo periodoAcademico en las materias cursadas por especiales
//   · Marca todas las inscripcionesEspeciales del periodo como activa: false
async function cerrarInscripcionesEspeciales(carreraId, periodoActual, calsDocs, alumnoDataMap) {
  try {
    // Calificaciones indexadas por alumnoId → materiaId
    const calPorAlumno = {};
    for (const calDoc of calsDocs) {
      const c = calDoc.data();
      if (!c.alumnoId) continue;
      if (!calPorAlumno[c.alumnoId]) calPorAlumno[c.alumnoId] = {};
      calPorAlumno[c.alumnoId][c.materiaId] = c;
    }

    // Inscripciones activas — filtramos en JS por alumnos de esta carrera.
    // No filtramos por periodo en Firestore porque el campo puede no coincidir exactamente.
    const alumnoIdsCarrera = new Set(Object.keys(alumnoDataMap));
    const inscSnap = await db.collection('inscripcionesEspeciales')
      .where('activa', '==', true)
      .get();

    const inscDocs = inscSnap.docs.filter(d => alumnoIdsCarrera.has(d.data().alumnoId));
    if (!inscDocs.length) return 0;

    // Agrupar por alumnoId
    const inscPorAlumno = {};
    inscDocs.forEach(doc => {
      const d = doc.data();
      if (!inscPorAlumno[d.alumnoId]) inscPorAlumno[d.alumnoId] = [];
      inscPorAlumno[d.alumnoId].push({ ref: doc.ref, ...d });
    });

    const alumnoIds = Object.keys(inscPorAlumno);

    // Inicio del ciclo que se cierra (config se actualiza después, en el paso 5)
    const configDoc = await db.collection('config').doc(`periodo_${carreraId}`).get();
    const fechaCambio = configDoc.exists ? configDoc.data().fechaCambio : null;
    const fechaCambioMs = fechaCambio && typeof fechaCambio.toMillis === 'function' ? fechaCambio.toMillis() : null;

    // Leer historialAcademico de todos en paralelo
    const histSnaps = await Promise.all(
      alumnoIds.map(id => db.collection('historialAcademico').doc(id).get())
    );

    let batch = db.batch();
    let batchCount = 0;
    let totalCerradas = 0;
    const ahora = firebase.firestore.FieldValue.serverTimestamp();

    for (let i = 0; i < alumnoIds.length; i++) {
      const alumnoId   = alumnoIds[i];
      const histSnap   = histSnaps[i];
      const inscripciones = inscPorAlumno[alumnoId];
      const calsAlumno = calPorAlumno[alumnoId] || {};
      const inscMateriasIds = new Set(inscripciones.map(insc => insc.materiaId));

      // Cerrar materias especiales en historialAcademico
      if (histSnap.exists) {
        const materiasExistentes = histSnap.data().materias || [];
        let cambiado = false;

        const materiasActualizadas = materiasExistentes.map(mat => {
          if (!inscMateriasIds.has(mat.materiaId)) return mat;
          const cal = calsAlumno[mat.materiaId];
          if (mat.periodoAcademico) {
            const nueva = _notaDeRecursada(mat, cal, fechaCambioMs, periodoActual);
            if (!nueva) return mat; // ya cerrada y sin nota nueva — no pisar
            cambiado = true;
            return Object.assign({}, mat, nueva, { periodoAcademico: periodoActual });
          }
          cambiado = true;
          if (cal) {
            const { calificacion, acr } = _calificacionFinal(cal);
            return Object.assign({}, mat, { calificacion, acr, periodoAcademico: periodoActual });
          }
          return Object.assign({}, mat, { periodoAcademico: periodoActual });
        });

        if (cambiado) {
          batch.set(
            db.collection('historialAcademico').doc(alumnoId),
            { materias: materiasActualizadas, fechaActualizacion: ahora },
            { merge: true }
          );
          batchCount++;
        }
      }

      // Desactivar inscripciones del periodo
      inscripciones.forEach(insc => {
        batch.update(insc.ref, { activa: false, motivoBaja: 'Cambio de periodo', fechaBaja: ahora });
        batchCount++;
        totalCerradas++;
      });

      if (batchCount >= 490) {
        await batch.commit();
        batch = db.batch();
        batchCount = 0;
      }
    }

    if (batchCount > 0) await batch.commit();
    console.log(`Inscripciones especiales cerradas: ${totalCerradas}`);
    return totalCerradas;

  } catch (error) {
    console.error('Error al cerrar inscripciones especiales:', error);
    throw error;
  }
}

// Escribe/actualiza historialAcademico/{alumnoId}:
//   · materias[]  → cierra el semestre actual seteando periodoAcademico en TODAS las materias
//                   del semestre que termina (con o sin calificación capturada)
//   · periodos[]  → arrayUnion con el registro histórico del periodo (solo alumnos con calificaciones)
async function actualizarHistorialAcademico(carreraId, periodoActual, calsDocs, alumnoDataMap, nuevoPeriodo) {
  try {
    // Agrupar calificaciones por alumnoId → { materiaId: calData }
    const calPorAlumno = {};
    for (const calDoc of calsDocs) {
      const c = calDoc.data();
      if (!c.alumnoId) continue;
      if (!calPorAlumno[c.alumnoId]) calPorAlumno[c.alumnoId] = {};
      calPorAlumno[c.alumnoId][c.materiaId] = c;
    }

    // Materias de la carrera: necesarias para crear materias[] cuando historialAcademico no existe.
    // Sin este fetch, alumnos que nunca tuvieron Boleta Global abierta quedan con doc creado
    // pero sin materias[], y la boleta los muestra todos como "Cursando" tras el cambio de periodo.
    const materiasCarreraSnap = await db.collection('materias').where('carreraId', '==', carreraId).get();
    const materiasCarrera = {};
    materiasCarreraSnap.docs.forEach(doc => {
      const m = doc.data();
      if (m.activo !== false) {
        materiasCarrera[doc.id] = { nombre: m.nombre || '', periodo: Number(m.periodo) || 0 };
      }
    });

    // Procesar TODOS los alumnos de la carrera (no solo los que tienen calificaciones)
    const alumnoIds = Object.keys(alumnoDataMap);
    if (!alumnoIds.length) return;

    // Leer historialAcademico de todos en paralelo
    const histSnaps = await Promise.all(
      alumnoIds.map(id => db.collection('historialAcademico').doc(id).get())
    );
    const histSnapMap = Object.fromEntries(histSnaps.map(s => [s.id, s]));

    let batch = db.batch();
    let batchCount = 0;

    for (const alumnoId of alumnoIds) {
      const info       = alumnoDataMap[alumnoId] || {};
      const calsAlumno = calPorAlumno[alumnoId] || {};   // vacío si el alumno no tiene calificaciones
      const semActual  = info.semestreActual || null;
      const tieneCals  = Object.keys(calsAlumno).length > 0;

      // ── Registro histórico del periodo (solo si hay calificaciones registradas) ──
      const periodoEntry = tieneCals ? {
        periodo:  periodoActual,
        semestre: semActual,
        materias: Object.values(calsAlumno).map(m => ({
          materiaId:       m.materiaId       || '',
          materiaNombre:   m.materiaNombre   || '',
          materiaCodigo:   m.materiaCodigo   || '',
          parciales:       m.parciales       || {},
          faltas:          m.faltas          || {},
          promedio:        m.promedio        ?? null,
          extraordinario:  m.extraordinario  ?? null,
          ets:             m.ets             ?? null,
          profesorId:      m.profesorId      || '',
          profesorNombre:  m.profesorNombre  || '',
          calificacionId:  `${alumnoId}_${m.materiaId}`
        }))
      } : null;

      // ── Cerrar semestre en materias[]: poner periodoAcademico a TODAS las materias del semestre ──
      // Esto hace que boleta global deje de mostrarlas como "Cursando"
      const histSnap = histSnapMap[alumnoId];
      let materiasActualizadas = null;

      if (histSnap && histSnap.exists) {
        const materiasExistentes = histSnap.data().materias || [];
        let cambiado = false;
        materiasActualizadas = materiasExistentes.map(mat => {
          // Si conocemos el semestre, solo cerrar materias de ese semestre
          if (semActual !== null && mat.periodo !== semActual) return mat;
          if (mat.periodoAcademico) return mat; // ya cerrada — no pisar
          // Cerrar la materia: usar calificación si existe, mantener la actual si no
          const cal = calsAlumno[mat.materiaId];
          if (cal) {
            const { calificacion, acr } = _calificacionFinal(cal);
            cambiado = true;
            return Object.assign({}, mat, { calificacion, acr, periodoAcademico: periodoActual });
          }
          // Especial que no la cursó: dejarla abierta para cuando la curse
          // (las inscritas las cierra cerrarInscripcionesEspeciales)
          if (info.soloInscripciones) return mat;
          // Sin calificación: cerrar el periodo y limpiar a null para evitar que
          // 0s de migración vigia (sin nota real) aparezcan en PDF tras cambio de periodo
          cambiado = true;
          return Object.assign({}, mat, { calificacion: null, acr: null, periodoAcademico: periodoActual });
        });
        if (!cambiado) materiasActualizadas = null;
      } else if (Object.keys(materiasCarrera).length > 0) {
        // historialAcademico no existe → crear materias[] completas desde el catálogo de la carrera.
        // Esto evita que Boleta Global muestre todo como "Cursando" al abrir por primera vez tras cambio de periodo.
        const materiasNuevas = Object.entries(materiasCarrera).map(([matId, matData]) => {
          const mat = {
            materiaId:        matId,
            materiaNombre:    matData.nombre,
            periodo:          matData.periodo,
            calificacion:     null,
            acr:              null,
            periodoAcademico: null,
            valida:           true
          };
          // Materias del semestre que se cierra: estampar periodoAcademico y calificación
          const cal = calsAlumno[matId];
          if ((semActual === null || matData.periodo === semActual) && (cal || !info.soloInscripciones)) {
            mat.periodoAcademico = periodoActual;
            if (cal) {
              const { calificacion, acr } = _calificacionFinal(cal);
              mat.calificacion = calificacion;
              mat.acr          = acr;
            }
          }
          return mat;
        });
        materiasActualizadas = materiasNuevas;
      }

      if (!periodoEntry && !materiasActualizadas) continue;

      const writeData = {
        alumnoId,
        alumnoNombre:  info.nombre || '',
        matricula:     info.matricula || '',
        carreraId,
        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
      };
      if (nuevoPeriodo)           writeData.periodoActual = nuevoPeriodo;
      if (periodoEntry)           writeData.periodos = firebase.firestore.FieldValue.arrayUnion(periodoEntry);
      if (materiasActualizadas)   writeData.materias = materiasActualizadas;

      batch.set(db.collection('historialAcademico').doc(alumnoId), writeData, { merge: true });
      batchCount++;

      if (batchCount === 499) {
        await batch.commit();
        batch = db.batch();
        batchCount = 0;
      }
    }

    if (batchCount > 0) await batch.commit();
    console.log(`historialAcademico actualizado para ${alumnoIds.length} alumnos`);

  } catch (error) {
    console.error('Error al actualizar historialAcademico:', error);
    throw error;
  }
}

// Ver historial de calificaciones de un alumno
async function verHistorialCalificacionesAlumno(alumnoId) {
  try {
    const snap = await db.collection('historialCalificaciones')
      .where('alumnoId', '==', alumnoId)
      .orderBy('fechaArchivado', 'desc')
      .get();
    
    if (snap.empty) {
      mostrarMensajeModal('No hay calificaciones en el historial', 'info');
      return;
    }
    
    // Obtener datos del alumno
    const alumnoDoc = await db.collection('usuarios').doc(alumnoId).get();
    const alumno = alumnoDoc.data();
    
    // Agrupar por periodo
    const calificacionesPorPeriodo = {};
    snap.forEach(doc => {
      const data = doc.data();
      const periodo = data.periodoArchivado;
      
      if (!calificacionesPorPeriodo[periodo]) {
        calificacionesPorPeriodo[periodo] = [];
      }
      
      calificacionesPorPeriodo[periodo].push(data);
    });
    
    // Construir HTML
    let html = `
      <div style="background: white; padding: 30px; border-radius: 15px; max-width: 900px; margin: 20px auto; max-height: 80vh; overflow-y: auto;">
        <h3 style="margin: 0 0 10px 0; color: #216A32;">Historial de Calificaciones</h3>
        <div style="margin-bottom: 20px; padding: 15px; background: #f5f5f5; border-radius: 8px;">
          <strong>Alumno:</strong> ${alumno.nombre}<br>
          <strong>Matrícula:</strong> ${alumno.matricula}
        </div>
    `;
    
    const periodos = Object.keys(calificacionesPorPeriodo).sort().reverse();
    
    for (const periodo of periodos) {
      const calificaciones = calificacionesPorPeriodo[periodo];
      
      html += `
        <div style="margin-bottom: 30px; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
          <div style="background: #667eea; color: white; padding: 15px; font-weight: 600; font-size: 18px;">
            Periodo: ${periodo}
          </div>
          <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse;">
              <thead style="background: #f5f5f5;">
                <tr>
                  <th style="padding: 12px; text-align: left; border-bottom: 2px solid #ddd;">Materia</th>
                  <th style="padding: 12px; text-align: center; border-bottom: 2px solid #ddd;">Parcial 1</th>
                  <th style="padding: 12px; text-align: center; border-bottom: 2px solid #ddd;">Parcial 2</th>
                  <th style="padding: 12px; text-align: center; border-bottom: 2px solid #ddd;">Parcial 3</th>
                  <th style="padding: 12px; text-align: center; border-bottom: 2px solid #ddd;">Promedio</th>
                </tr>
              </thead>
              <tbody>
      `;
      
      calificaciones.forEach(cal => {
        const p1 = cal.parciales?.parcial1 ?? '-';
        const p2 = cal.parciales?.parcial2 ?? '-';
        const p3 = cal.parciales?.parcial3 ?? '-';
        
        // Calcular promedio
        let promedio = '-';
        const tieneNP = p1 === 'NP' || p2 === 'NP' || p3 === 'NP';
        
        if (tieneNP) {
          promedio = '5.0';
        } else {
          const cals = [p1, p2, p3]
            .filter(c => c !== '-' && c !== null && c !== undefined)
            .map(c => parseFloat(c))
            .filter(c => !isNaN(c));
          
          if (cals.length > 0) {
            promedio = (cals.reduce((a, b) => a + b, 0) / cals.length).toFixed(1);
          }
        }
        
        html += `
          <tr style="border-bottom: 1px solid #eee;">
            <td style="padding: 12px;">${cal.materiaNombre || 'Sin nombre'}</td>
            <td style="padding: 12px; text-align: center; font-weight: bold;">${p1}</td>
            <td style="padding: 12px; text-align: center; font-weight: bold;">${p2}</td>
            <td style="padding: 12px; text-align: center; font-weight: bold;">${p3}</td>
            <td style="padding: 12px; text-align: center; font-weight: bold; background: #f0f7ff;">${promedio}</td>
          </tr>
        `;
      });
      
      html += `
              </tbody>
            </table>
          </div>
        </div>
      `;
    }
    
    html += `
        <button onclick="cerrarModal()" style="width: 100%; padding: 12px; background: #667eea; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; margin-top: 20px;">
          Cerrar
        </button>
      </div>
    `;
    
    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';
    
  } catch (error) {
    console.error('Error al ver historial:', error);
    alert('Error al cargar historial de calificaciones');
  }
}

// Mostrar mensaje en modal
function mostrarMensajeModal(mensaje, tipo) {
  const colores = {
    info: { bg: '#e3f2fd', border: '#2196f3', text: '#1565c0' },
    success: { bg: '#e8f5e9', border: '#4caf50', text: '#2e7d32' },
    error: { bg: '#ffebee', border: '#f44336', text: '#c62828' }
  };
  
  const color = colores[tipo] || colores.info;
  
  const html = `
    <div style="background: white; padding: 30px; border-radius: 15px; max-width: 500px; margin: 20px auto;">
      <div style="background: ${color.bg}; border-left: 4px solid ${color.border}; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
        <div style="color: ${color.text}; font-size: 16px;">${mensaje}</div>
      </div>
      <button onclick="cerrarModal()" style="width: 100%; padding: 12px; background: #667eea; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
        Cerrar
      </button>
    </div>
  `;
  
  document.getElementById('contenidoModal').innerHTML = html;
  document.getElementById('modalGenerico').style.display = 'flex';
}

// Avanza UN alumno al siguiente período (actualiza periodo +1, semestreActual +1, codigoGrupo)
// No archiva calificaciones — eso lo hace el cambio de periodo general
async function avanzarAlumnoIndividual(alumnoId) {
  try {
    const alumnoDoc = await db.collection('usuarios').doc(alumnoId).get();
    if (!alumnoDoc.exists) { alert('Alumno no encontrado'); return; }
    const alumno = alumnoDoc.data();

    const carreraDoc = await db.collection('carreras').doc(alumno.carreraId).get();
    const carrera = carreraDoc.data();
    const numeroPeriodos = carrera?.numeroPeriodos || 9;
    const periodosAnio   = carrera?.periodosAnio   || 2;
    const carreraCodigo  = carrera?.codigo          || alumno.carreraId;
    const nombrePeriodo  = obtenerNombrePeriodo(periodosAnio);

    const periodoActual  = Number(alumno.periodo)       || 1;
    const semActual      = Number(alumno.semestreActual) || periodoActual;
    const nuevoPeriodo   = periodoActual + 1;
    const nuevoSemestre  = semActual + 1;
    const esPasante      = nuevoPeriodo > numeroPeriodos;

    // Un especial no tiene grupo: avanzarlo se lo asignaría y saldría repetido en las listas.
    // Solo puede pasar a Pasante, y sin materias especiales activas.
    if (alumno.tipoAlumno === 'especial') {
      if (!esPasante) {
        alert(
          `${alumno.nombre} es alumno especial y no avanza de periodo con este botón.\n\n` +
          `Si ya va a cursar con un grupo, el coordinador debe usar "Asignar a Grupo" ` +
          `en Inscripciones Especiales. Si sigue como especial, solo hay que inscribirle sus materias.`
        );
        return;
      }
      const inscSnap = await db.collection('inscripcionesEspeciales')
        .where('alumnoId', '==', alumnoId)
        .where('activa', '==', true)
        .get();
      if (!inscSnap.empty) {
        alert(`${alumno.nombre} todavía cursa ${inscSnap.size} materia(s) como especial.\n\nNo puede pasar a Pasante hasta que terminen.`);
        return;
      }
    }

    const ordenStr = String(alumno.orden || '01').padStart(2, '0');
    const nuevoCodigoGrupo = esPasante
      ? `${carreraCodigo}-PASANTE`
      : `${carreraCodigo}-${alumno.turno}${nuevoPeriodo}${ordenStr}`;

    // ── Verificar que Cambiar Periodo ya cerró el semestre actual ───────────
    const [histDoc, configDoc] = await Promise.all([
      db.collection('historialAcademico').doc(alumnoId).get(),
      db.collection('config').doc(`periodo_${alumno.carreraId}`).get()
    ]);

    const cicloActual = configDoc.exists ? configDoc.data().periodo : '(desconocido)';

    // Verificación primaria: campo periodoActualCiclo en el alumno.
    // Se guarda en cada avance; si coincide con el config actual, el coordinador
    // aún no cerró el periodo → bloquear sin importar qué diga historialAcademico.
    const alumnoEnPeriodo = alumno.periodoActualCiclo || null;
    if (alumnoEnPeriodo && alumnoEnPeriodo === cicloActual) {
      alert(
        `No se puede reinscribir todavía.\n\n` +
        `${alumno.nombre} ya está inscrito en el periodo ${cicloActual} ` +
        `y el coordinador aún no lo ha cerrado.\n\n` +
        `Pide al coordinador que ejecute "Cambiar Periodo" primero.`
      );
      return;
    }

    // Verificación de respaldo: para alumnos sin periodoActualCiclo (registros previos),
    // comprobar que el historial académico ya tiene el semestre cerrado.
    // (Al especial no se le cierra el semestre completo; ya se revisó que no tenga materias activas.)
    if (!alumnoEnPeriodo && alumno.tipoAlumno !== 'especial') {
      const materiasHist = histDoc.exists ? (histDoc.data().materias || []) : [];
      const cicloYaCerrado = materiasHist
        .filter(m => m.periodo === periodoActual)
        .some(m => !!m.periodoAcademico);

      if (!cicloYaCerrado) {
        alert(
          `No se puede avanzar todavía.\n\n` +
          `Ciclo actual: ${cicloActual}\n\n` +
          `El ${nombrePeriodo.toLowerCase()} ${periodoActual} de ${alumno.nombre} ` +
          `aún no ha sido cerrado.\n\n` +
          `Pide al coordinador que ejecute "Cambiar Periodo" primero.`
        );
        return;
      }
    }
    // ────────────────────────────────────────────────────────────────────────

    const confirmacion = confirm(
      `AVANZAR ALUMNO AL SIGUIENTE ${nombrePeriodo.toUpperCase()}\n\n` +
      `Alumno: ${alumno.nombre}\n` +
      `Matrícula: ${alumno.matricula || '-'}\n\n` +
      `${nombrePeriodo}: ${periodoActual} → ${nuevoPeriodo}\n` +
      (esPasante
        ? `Estado: PASANTE (completó ${numeroPeriodos} periodos)\n`
        : `Grupo nuevo: ${nuevoCodigoGrupo}\n`) +
      `\n¿Continuar?`
    );
    if (!confirmacion) return;

    const updateData = {
      periodo:            nuevoPeriodo,
      semestreActual:     nuevoSemestre,
      codigoGrupo:        nuevoCodigoGrupo,
      periodoActualCiclo: cicloActual,   // periodo académico activo al momento del avance
      ultimoCambio:       firebase.firestore.FieldValue.serverTimestamp()
    };
    if (esPasante) updateData.pasante = true;
    await db.collection('usuarios').doc(alumnoId).update(updateData);

    const msg = esPasante
      ? `✓ ${alumno.nombre} marcado como PASANTE`
      : `✓ ${alumno.nombre} avanzado al ${nombrePeriodo.toLowerCase()} ${nuevoPeriodo} — Grupo: ${nuevoCodigoGrupo}`;
    alert(msg);

  } catch (error) {
    console.error('Error al avanzar alumno:', error);
    alert('Error: ' + error.message);
  }
}

// Garantiza que exista la infraestructura de modal (modalGenerico / contenidoModal)
// Para páginas que no tengan modal propio (ej: controlAdmin)
function _asegurarModalGenerico() {
  if (!document.getElementById('modalGenerico')) {
    const overlay = document.createElement('div');
    overlay.id = 'modalGenerico';
    overlay.style.cssText = 'display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:9999;align-items:center;justify-content:center;overflow-y:auto;';
    overlay.innerHTML = '<div id="contenidoModal" style="width:100%;max-height:90vh;overflow-y:auto;"></div>';
    document.body.appendChild(overlay);
    if (typeof cerrarModal === 'undefined') {
      window.cerrarModal = () => { overlay.style.display = 'none'; };
    }
  }
}

// Genera/reconstruye historialAcademico/{alumnoId} para TODOS los alumnos.
// Lee historialCalificaciones (periodos pasados) + calificaciones activas (periodo actual).
// Idempotente: sobreescribe el documento completo cada vez.
async function generarHistorialAcademicoMasivo() {
  const confirmado = confirm(
    'GENERAR HISTORIAL ACADÉMICO MASIVO\n\n' +
    'Lee historialCalificaciones y calificaciones activas para\n' +
    'reconstruir el expediente histórico de cada alumno.\n\n' +
    'Es seguro ejecutarlo varias veces (sobreescribe).\n\n¿Continuar?'
  );
  if (!confirmado) return;

  _asegurarModalGenerico();

  document.getElementById('contenidoModal').innerHTML = `
    <div style="background:white;padding:40px;border-radius:15px;text-align:center;max-width:500px;margin:20px auto;">
      <div style="font-size:18px;font-weight:600;margin-bottom:20px;">Generando Historial Académico...</div>
      <div style="color:#666;margin-bottom:20px;">Por favor espera, esto puede tomar unos momentos.</div>
      <div style="background:#e0e0e0;height:8px;border-radius:4px;overflow:hidden;">
        <div id="vigiaProgressBar" style="background:linear-gradient(90deg,#1b5e20,#4caf50);height:100%;width:0%;transition:width 0.3s;"></div>
      </div>
      <div id="vigiaProgressText" style="margin-top:10px;color:#666;font-size:14px;">Leyendo datos...</div>
    </div>
  `;
  document.getElementById('modalGenerico').style.display = 'flex';

  const progressBar = document.getElementById('vigiaProgressBar');
  const progressText = document.getElementById('vigiaProgressText');

  try {
    progressText.textContent = 'Leyendo historialCalificaciones...';
    progressBar.style.width = '10%';
    const histSnap = await db.collection('historialCalificaciones').get();

    progressText.textContent = 'Leyendo calificaciones activas...';
    progressBar.style.width = '25%';
    const calSnap = await db.collection('calificaciones').get();

    progressText.textContent = 'Leyendo alumnos...';
    progressBar.style.width = '40%';
    const alumnosSnap = await db.collection('usuarios').where('rol', '==', 'alumno').get();

    const alumnoDataMap = {};
    alumnosSnap.docs.forEach(doc => {
      const a = doc.data();
      alumnoDataMap[doc.id] = { nombre: a.nombre || '', matricula: a.matricula || '', carreraId: a.carreraId || '' };
    });

    progressText.textContent = 'Procesando historial...';
    progressBar.style.width = '55%';

    const porAlumno = {};
    const agregar = (c, periodoKey) => {
      if (!c.alumnoId || !periodoKey) return;
      if (!porAlumno[c.alumnoId]) porAlumno[c.alumnoId] = {};
      if (!porAlumno[c.alumnoId][periodoKey]) porAlumno[c.alumnoId][periodoKey] = [];
      porAlumno[c.alumnoId][periodoKey].push({
        materiaId: c.materiaId || '',
        materiaNombre: c.materiaNombre || '',
        materiaCodigo: c.materiaCodigo || '',
        parciales: c.parciales || {},
        faltas: c.faltas || {},
        promedio: c.promedio ?? null,
        extraordinario: c.extraordinario ?? null,
        ets: c.ets ?? null,
        profesorId: c.profesorId || '',
        profesorNombre: c.profesorNombre || '',
        calificacionId: `${c.alumnoId}_${c.materiaId}`
      });
    };

    histSnap.docs.forEach(doc => { const c = doc.data(); agregar(c, c.periodoArchivado || c.periodo || ''); });
    calSnap.docs.forEach(doc => { const c = doc.data(); agregar(c, c.periodo || ''); });

    progressText.textContent = 'Escribiendo historialAcademico...';
    progressBar.style.width = '70%';

    const alumnoIds = Object.keys(porAlumno);
    let escritos = 0;

    for (let i = 0; i < alumnoIds.length; i += 499) {
      const lote = alumnoIds.slice(i, i + 499);
      const batch = db.batch();
      for (const alumnoId of lote) {
        const info = alumnoDataMap[alumnoId] || {};
        const periodosArray = Object.keys(porAlumno[alumnoId]).sort().map(periodo => ({
          periodo,
          materias: porAlumno[alumnoId][periodo]
        }));
        batch.set(db.collection('historialAcademico').doc(alumnoId), {
          alumnoId,
          alumnoNombre: info.nombre || '',
          matricula: info.matricula || '',
          carreraId: info.carreraId || '',
          periodos: periodosArray,
          fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
        });
        escritos++;
      }
      await batch.commit();
      const progreso = 70 + (escritos / alumnoIds.length) * 28;
      progressBar.style.width = `${progreso}%`;
      progressText.textContent = `Escribiendo... ${escritos}/${alumnoIds.length} alumnos`;
    }

    progressBar.style.width = '100%';
    setTimeout(() => {
      document.getElementById('contenidoModal').innerHTML = `
        <div style="background:white;padding:30px;border-radius:15px;max-width:500px;margin:20px auto;">
          <h3 style="color:#2e7d32;text-align:center;margin:0 0 20px 0;">Historial Académico Generado</h3>
          <div style="background:#e8f5e9;border-radius:8px;padding:20px;margin-bottom:20px;">
            <div style="display:flex;justify-content:space-between;padding:8px;background:white;border-radius:4px;margin-bottom:8px;">
              <span>Registros archivados leídos:</span><strong>${histSnap.size}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;padding:8px;background:white;border-radius:4px;margin-bottom:8px;">
              <span>Calificaciones activas:</span><strong>${calSnap.size}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;padding:8px;background:white;border-radius:4px;">
              <span>Documentos escritos:</span><strong style="color:#4caf50;">${escritos}</strong>
            </div>
          </div>
          <button onclick="cerrarModal()" style="width:100%;padding:12px;background:linear-gradient(135deg,#1b5e20,#2e7d32);color:white;border:none;border-radius:8px;font-weight:600;cursor:pointer;">
            Cerrar
          </button>
        </div>
      `;
    }, 800);

  } catch (error) {
    console.error('Error en generarHistorialAcademicoMasivo:', error);
    document.getElementById('contenidoModal').innerHTML = `
      <div style="background:white;padding:30px;border-radius:15px;max-width:500px;margin:20px auto;">
        <h3 style="color:#d32f2f;text-align:center;margin:0 0 20px 0;">Error</h3>
        <div style="background:#ffebee;border-left:4px solid #f44336;padding:15px;border-radius:4px;margin-bottom:20px;">
          <p style="margin:0;color:#c62828;">${error.message}</p>
        </div>
        <button onclick="cerrarModal()" style="width:100%;padding:12px;background:#667eea;color:white;border:none;border-radius:8px;font-weight:600;cursor:pointer;">
          Cerrar
        </button>
      </div>
    `;
  }
}

// Marca UN alumno como Pasante desde el resumen post-cambio de periodo
async function _marcarPasanteIndividual(idx, btn) {
  if (!_egresadosConfig) return;
  const alumno = _egresadosPendientes[idx];
  if (!alumno || alumno._marcado) return;
  if (alumno.especial && !confirm(alumno.nombre + ' es alumno especial.\n\nSi todavía debe materias, no lo marques: ya no se le podrían inscribir.\n\n¿Marcarlo como Pasante?')) return;
  btn.disabled = true;
  btn.textContent = '...';
  try {
    const { carreraCodigo, numeroPeriodos, cicloActual } = _egresadosConfig;
    const nuevoSemestre = (alumno.semActual || numeroPeriodos) + 1;
    await db.collection('usuarios').doc(alumno.uid).update({
      periodo:            numeroPeriodos + 1,
      semestreActual:     nuevoSemestre,
      codigoGrupo:        carreraCodigo + '-PASANTE',
      pasante:            true,
      periodoActualCiclo: cicloActual,
      ultimoCambio:       firebase.firestore.FieldValue.serverTimestamp()
    });
    alumno._marcado = true;
    btn.textContent = '✓';
    btn.style.background = '#4caf50';
    const row = document.getElementById('egresado_' + idx);
    if (row) row.style.opacity = '0.5';
  } catch (e) {
    console.error('Error al marcar pasante:', e);
    btn.disabled = false;
    btn.textContent = 'Pasante';
    alert('Error: ' + e.message);
  }
}

// Marca TODOS los egresados detectados como Pasantes en un batch
async function _marcarTodosPasantes(btn) {
  if (!_egresadosConfig || !_egresadosPendientes.length) return;
  // Los especiales pueden deber materias: se marcan uno por uno
  const pendientes = _egresadosPendientes.filter(a => !a._marcado && !a.especial);
  if (!pendientes.length) { alert('No quedan alumnos por marcar en grupo. Los especiales se marcan uno por uno.'); return; }
  if (!confirm('¿Marcar ' + pendientes.length + ' alumno(s) como Pasantes?')) return;
  btn.disabled = true;
  btn.textContent = 'Marcando...';
  try {
    const { carreraCodigo, numeroPeriodos, cicloActual } = _egresadosConfig;
    const ahora = firebase.firestore.FieldValue.serverTimestamp();
    let batch = db.batch();
    let count = 0;
    for (const alumno of pendientes) {
      const nuevoSemestre = (alumno.semActual || numeroPeriodos) + 1;
      batch.update(db.collection('usuarios').doc(alumno.uid), {
        periodo:            numeroPeriodos + 1,
        semestreActual:     nuevoSemestre,
        codigoGrupo:        carreraCodigo + '-PASANTE',
        pasante:            true,
        periodoActualCiclo: cicloActual,
        ultimoCambio:       ahora
      });
      alumno._marcado = true;
      count++;
      if (count === 499) { await batch.commit(); batch = db.batch(); count = 0; }
    }
    if (count > 0) await batch.commit();
    btn.textContent = '✓ ' + pendientes.length + ' marcados';
    btn.style.background = '#4caf50';
    _egresadosPendientes.forEach((a, i) => {
      if (!a._marcado) return;
      const row = document.getElementById('egresado_' + i);
      if (!row) return;
      row.style.opacity = '0.5';
      const rowBtn = row.querySelector('button');
      if (rowBtn) { rowBtn.textContent = '✓'; rowBtn.disabled = true; rowBtn.style.background = '#4caf50'; }
    });
  } catch (e) {
    console.error('Error al marcar pasantes en batch:', e);
    btn.disabled = false;
    btn.textContent = 'Marcar todos como Pasantes';
    alert('Error: ' + e.message);
  }
}

console.log('Sistema de Cambio de Periodo cargado con soporte para diferentes tipos de periodos (Semestral, Cuatrimestral, Trimestral)');