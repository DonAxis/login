// Vigía — herramienta de mantenimiento puntual
//
// Tarea activa (2026-12-15): DESHACER el "Cambiar Periodo" que el coordinador de MIP
// (Maestría en Impuestos, cuatrimestral) corrió por error. Lo corrió dos veces:
// 2027-1 → 2027-2 → 2027-3. Las demás maestrías siguen en 2027-1, que es el ciclo correcto.
//
// Qué hizo cada ejecución y cómo se deshace:
//   1. historialGrupos (copia de las asignaciones)  → se usa para RESTAURAR profesorMaterias
//                                                     y luego se borra (la copia es prematura)
//   2. profesorMaterias de MIP borradas             → se recrean (activa, periodoAcademico 2027-1)
//   3. grupos de MIP marcados archivados             → se reactivan
//   4. historialCalificaciones (copias 2027-1/2027-2) → se borran (las calificaciones vivas
//                                                     en `calificaciones` nunca se tocaron)
//   5. historialAcademico: materias del cuatrimestre actual con periodoAcademico 2027-1/2027-2,
//      periodos[] 2027-1/2027-2 y periodoActual      → se regresan a "Cursando" (null) y 2027-1
//   6. inscripcionesEspeciales cerradas por el cambio → se reactivan
//   7. alumnos reinscritos o marcados pasantes con ciclo 2027-2/2027-3 → se regresan un periodo
//   8. config/periodo_MIP                            → periodo 2027-1 y la fecha de cambio original
//
// NO se puede recuperar: los horarios (imágenes) borrados; el coordinador debe volver a subirlos.
// Primero muestra el diagnóstico sin escribir nada; repara solo si se escribe REPARAR.
// Requiere la cuenta superadmin.

const VG_CARRERA       = 'MIP';
const VG_CICLO_OK      = '2027-1';             // ciclo al que debe regresar
const VG_CICLO_PREVIO  = '2026-3';             // ciclo legítimo anterior (periodoAnterior)
const VG_CERRADOS_MAL  = ['2027-1', '2027-2']; // ciclos que se "cerraron" por error
const VG_ABIERTOS_MAL  = ['2027-2', '2027-3']; // ciclos que se "abrieron" por error

function accionVigia() {
  // 2026-12-16: la reparación quedó en pausa. El diagnóstico mostró archivos "2027-1" del 19/10,
  // que el usuario considera el cambio legítimo. Primero se revisa la línea de tiempo (solo lectura).
  vigiaLineaTiempoMIP();
}

// Solo lectura: arma la línea de tiempo de los cambios de periodo de MIP para decidir qué deshacer.
async function vigiaLineaTiempoMIP() {
  const id = VG_CARRERA;
  _vgMostrar(`<p>Armando la línea de tiempo de ${id}… (solo lectura, no se modifica nada)</p>`);
  try {
    const [carrerasSnap, configSnap, hgSnap, hcSnap, histSnap, alumnosSnap, pmSnap] = await Promise.all([
      db.collection('carreras').get(),
      db.collection('config').get(),
      db.collection('historialGrupos').where('carreraId', '==', id).get(),
      db.collection('historialCalificaciones').where('carreraId', '==', id).get(),
      db.collection('historialAcademico').where('carreraId', '==', id).get(),
      db.collection('usuarios').where('carreraId', '==', id).where('rol', '==', 'alumno').get(),
      db.collection('profesorMaterias').where('carreraId', '==', id).get()
    ]);
    const ms = t => (t && typeof t.toMillis === 'function') ? t.toMillis() : null;
    const dia = t => { const m = ms(t); return m ? new Date(m).toLocaleDateString('es-MX') : 'sin fecha'; };
    const cuenta = (arr, fn) => { const o = {}; arr.forEach(x => { const k = fn(x); o[k] = (o[k] || 0) + 1; }); return o; };
    const tabla = (titulo, obj) => {
      const filas = Object.entries(obj).sort((a, b) => a[0].localeCompare(b[0]));
      return `<p style="margin:12px 0 4px"><b>${titulo}</b></p>` + (filas.length
        ? '<table border="1" cellpadding="3" style="border-collapse:collapse;font-size:.92em">' +
          filas.map(([k, n]) => `<tr><td>${_vgEsc(k)}</td><td style="text-align:right">${n}</td></tr>`).join('') + '</table>'
        : '<p><i>ninguno</i></p>');
    };

    // Periodos de todas las maestrías (y cuatrimestrales) para comparar
    const cfg = {}; configSnap.docs.forEach(d => { cfg[d.id] = d.data(); });
    const comparables = carrerasSnap.docs.filter(d => {
      const c = d.data();
      return /^maestr/i.test(c.nombre || '') || /^M/.test(c.codigo || '') || Number(c.periodosAnio) === 3;
    }).map(d => {
      const c = d.data(), k = cfg['periodo_' + d.id] || {};
      return `<tr${d.id === id ? ' style="background:#fff3e0"' : ''}><td>${_vgEsc(d.id)}</td><td>${_vgEsc(c.nombre || '')}</td>
        <td>${c.periodosAnio || '?'}</td><td>${_vgEsc(k.periodo || '—')}</td><td>${_vgEsc(k.periodoAnterior || '—')}</td><td>${dia(k.fechaCambio)}</td></tr>`;
    }).join('');

    const hg = hgSnap.docs.map(d => d.data());
    const hc = hcSnap.docs.map(d => d.data());
    const materias = [], periodos = [];
    histSnap.docs.forEach(d => {
      const h = d.data();
      (h.materias || []).forEach(m => materias.push(m));
      (h.periodos || []).forEach(p => periodos.push(p));
    });
    const alumnos = alumnosSnap.docs.map(d => d.data()).filter(a => a.activo !== false);
    const pms = pmSnap.docs.map(d => d.data());

    _vgMostrar(`
      <h3 style="margin-top:0">Línea de tiempo — ${_vgEsc(id)} (solo lectura)</h3>
      <p><b>Periodo de las carreras comparables</b></p>
      <table border="1" cellpadding="3" style="border-collapse:collapse;font-size:.92em">
        <tr style="background:#eee"><th>Id</th><th>Carrera</th><th>Per/año</th><th>Periodo</th><th>Anterior</th><th>Último cambio</th></tr>
        ${comparables}
      </table>
      ${tabla('Copias de grupos (historialGrupos): ciclo cerrado | día', cuenta(hg, x => `${x.periodoAcademico} | ${dia(x.fechaArchivado)}`))}
      ${tabla('Copias de calificaciones (historialCalificaciones): ciclo cerrado | día', cuenta(hc, x => `${x.periodoArchivado} | ${dia(x.fechaArchivado)}`))}
      ${tabla('Historial académico: materias por ciclo registrado', cuenta(materias, m => m.periodoAcademico || '(cursando / sin ciclo)'))}
      ${tabla('Historial académico: registros de periodo (periodos[])', cuenta(periodos, p => p.periodo || '?'))}
      ${tabla('Alumnos activos: ciclo de última reinscripción', cuenta(alumnos, a => a.periodoActualCiclo || '(sin campo)'))}
      ${tabla('Alumnos activos: grupo', cuenta(alumnos, a => a.codigoGrupo || '(sin grupo)'))}
      ${tabla('Asignaciones actuales: ciclo | día de creación', cuenta(pms, x => `${x.periodoAcademico || '?'} | ${dia(x.fechaCreacion || x.fechaAsignacion)}`))}
      ${tabla('Asignaciones archivadas por ciclo: grupo', cuenta(hg, x => `${x.periodoAcademico} | ${x.codigoGrupo} (${(x.materias || []).length} mat.)`))}
      <p style="font-size:.9em;color:#555">Copia todo este texto y pégaselo a Claude.</p>
      <div style="text-align:right;margin-top:12px"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
  } catch (e) {
    console.error(e);
    _vgMostrar(`<p style="color:#b00">Error: ${_vgEsc(e.message)}</p>
      <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
  }
}

async function vigiaDeshacerCambioPeriodo() {
  const id = VG_CARRERA;
  _vgMostrar(`<p>Analizando el cambio de periodo de ${id}… (no se modifica nada)</p>`);
  try {
    const FV = firebase.firestore.FieldValue;
    const [carreraDoc, configDoc, hgSnap, gruposSnap, pmSnap, alumnosSnap, histSnap,
           hc1, hc2, inscSnap, inscActSnap, evalSnap, marcasSnap] = await Promise.all([
      db.collection('carreras').doc(id).get(),
      db.collection('config').doc(`periodo_${id}`).get(),
      db.collection('historialGrupos').where('carreraId', '==', id).get(),
      db.collection('grupos').where('carreraId', '==', id).get(),
      db.collection('profesorMaterias').where('carreraId', '==', id).get(),
      db.collection('usuarios').where('carreraId', '==', id).where('rol', '==', 'alumno').get(),
      db.collection('historialAcademico').where('carreraId', '==', id).get(),
      db.collection('historialCalificaciones').where('periodoArchivado', '==', VG_CERRADOS_MAL[0]).get(),
      db.collection('historialCalificaciones').where('periodoArchivado', '==', VG_CERRADOS_MAL[1]).get(),
      db.collection('inscripcionesEspeciales').where('motivoBaja', '==', 'Cambio de periodo').get(),
      db.collection('inscripcionesEspeciales').where('activa', '==', true).get(),
      db.collection('evaluacionesDocentes').where('carreraId', '==', id).get(),
      db.collection('evaluacionesHechas').where('carreraId', '==', id).get()
    ]);

    if (!carreraDoc.exists) throw new Error(`No existe la carrera ${id}`);
    const carrera = carreraDoc.data();
    const codigo = carrera.codigo || id;
    const cfg = configDoc.exists ? configDoc.data() : {};
    const ms = t => (t && typeof t.toMillis === 'function') ? t.toMillis() : null;
    const fecha = t => { const m = ms(t); return m ? new Date(m).toLocaleString('es-MX') : '—'; };

    // ── Archivos de grupos: los malos (fuente para restaurar) y el legítimo anterior ──
    const hgMal = hgSnap.docs.filter(d => VG_CERRADOS_MAL.includes(d.data().periodoAcademico));
    const hgPrevio = hgSnap.docs.filter(d => d.data().periodoAcademico === VG_CICLO_PREVIO);
    const fechasMal = hgMal.map(d => ms(d.data().fechaArchivado)).filter(Boolean);

    // Copias de calificaciones de los ciclos cerrados por error (solo de MIP)
    const esDeMIP = c => c.carreraId === id || String(c.codigoGrupo || '').startsWith(codigo + '-');
    const hcMal = [...hc1.docs, ...hc2.docs].filter(d => esDeMIP(d.data()));
    hcMal.forEach(d => { const m = ms(d.data().fechaArchivado); if (m) fechasMal.push(m); });

    // Momento de la primera ejecución errónea (con 15 min de margen)
    const t1 = fechasMal.length ? Math.min(...fechasMal) - 15 * 60 * 1000 : null;

    // Fecha de cambio original (la del cambio legítimo 2026-3 → 2027-1)
    const fechasPrevio = hgPrevio.map(d => ms(d.data().fechaArchivado)).filter(Boolean);
    const fechaCambioOriginal = fechasPrevio.length ? Math.max(...fechasPrevio) : null;

    // ── profesorMaterias a restaurar (desde historialGrupos; la copia más reciente gana) ──
    const catalogo = {};
    const matSnap = await db.collection('materias').where('carreraId', '==', id).get();
    matSnap.docs.forEach(d => { catalogo[d.id] = d.data(); });

    const existentes = new Map(); // materiaId|codigoGrupo → doc actual
    pmSnap.docs.forEach(d => existentes.set(d.data().materiaId + '|' + d.data().codigoGrupo, d));

    const aRestaurar = new Map();
    hgMal.slice()
      .sort((a, b) => (ms(a.data().fechaArchivado) || 0) - (ms(b.data().fechaArchivado) || 0))
      .forEach(d => {
        const h = d.data();
        const cg = h.codigoGrupo;
        const suf = cg.substring(cg.lastIndexOf('-') + 1);
        (h.materias || []).forEach(m => {
          if (!m.materiaId || !m.profesorId) return;
          const k = m.materiaId + '|' + cg;
          if (existentes.has(k)) return;
          const periodoNum = parseInt(suf.slice(1, -2), 10) || Number(catalogo[m.materiaId]?.periodo) || null;
          aRestaurar.set(k, {
            materiaId: m.materiaId,
            materiaNombre: m.materiaNombre || catalogo[m.materiaId]?.nombre || '',
            materiaCodigo: m.materiaCodigo || catalogo[m.materiaId]?.codigo || '',
            profesorId: m.profesorId,
            profesorNombre: m.profesorNombre || '',
            codigoGrupo: cg,
            periodo: periodoNum,
            turno: Number(h.turno) || parseInt(suf[0], 10) || null,
            turnoNombre: h.turnoNombre || '',
            orden: suf.slice(-2),
            carreraId: id,
            periodoAcademico: VG_CICLO_OK,
            activa: true,
            restauradoPorVigia: true
          });
        });
      });

    // Asignaciones re-armadas después del error con ciclo malo → corregir periodoAcademico
    const pmCiclo = pmSnap.docs.filter(d => d.data().periodoAcademico && d.data().periodoAcademico !== VG_CICLO_OK);

    // ── Grupos archivados por el error ──
    const gruposMal = t1 ? gruposSnap.docs.filter(d => d.data().archivado === true && (ms(d.data().fechaArchivado) || 0) >= t1) : [];

    // ── Alumnos ──
    const alumnos = {};
    alumnosSnap.docs.forEach(d => { alumnos[d.id] = d.data(); });

    // Reinscritos / pasantes con ciclo malo → regresar un periodo
    const reinscritos = alumnosSnap.docs.filter(d => VG_ABIERTOS_MAL.includes(d.data().periodoActualCiclo)).map(d => {
      const a = d.data();
      const periodo = Math.max(1, (Number(a.periodo) || 2) - 1);
      const sem = a.semestreActual != null ? Math.max(1, Number(a.semestreActual) - 1) : null;
      const orden = String(a.orden || '01').padStart(2, '0');
      const upd = {
        periodo,
        codigoGrupo: a.turno ? `${codigo}-${a.turno}${periodo}${orden}` : (a.codigoGrupo || null),
        periodoActualCiclo: VG_CICLO_OK,
        pasante: FV.delete()
      };
      if (sem != null) upd.semestreActual = sem;
      return { ref: d.ref, nombre: a.nombre, antes: `${a.periodo} / ${a.codigoGrupo}`, despues: `${periodo} / ${upd.codigoGrupo}`, upd, periodoNuevo: periodo };
    });
    const periodoReal = uid => {
      const r = reinscritos.find(x => x.ref.id === uid);
      if (r) return r.periodoNuevo;
      const a = alumnos[uid] || {};
      return Number(a.semestreActual) || Number(a.periodo) || null;
    };

    // ── Inscripciones especiales cerradas por el error ──
    const inscMal = t1 ? inscSnap.docs.filter(d => {
      const x = d.data();
      return alumnos[x.alumnoId] && (ms(x.fechaBaja) || 0) >= t1;
    }) : [];
    const inscPorAlumno = {};
    inscMal.forEach(d => { const x = d.data(); (inscPorAlumno[x.alumnoId] = inscPorAlumno[x.alumnoId] || new Set()).add(x.materiaId); });

    // ── Asignaciones que ya existen (armadas por el coordinador DESPUÉS del error) ──
    // ¿Tienen alumnos? El profesor ve a los alumnos por codigoGrupo: si el coordinador armó
    // grupos del cuatrimestre siguiente (ej. MIP-1201) y los alumnos siguen en MIP-1101,
    // la asignación queda sin alumnos.
    const grupoFinal = {}; // codigoGrupo de cada alumno ya con la reparación aplicada
    alumnosSnap.docs.forEach(d => { if (d.data().activo !== false) grupoFinal[d.id] = d.data().codigoGrupo; });
    reinscritos.forEach(r => { if (r.ref.id in grupoFinal) grupoFinal[r.ref.id] = r.upd.codigoGrupo; });
    const alumnosPorGrupo = {};
    Object.values(grupoFinal).forEach(cg => { if (cg) alumnosPorGrupo[cg] = (alumnosPorGrupo[cg] || 0) + 1; });
    const especialesPor = {}; // materiaId|codigoGrupo → nº de especiales
    [...inscActSnap.docs, ...inscMal].forEach(d => {
      const x = d.data();
      const k = x.materiaId + '|' + x.codigoGrupo;
      especialesPor[k] = (especialesPor[k] || 0) + 1;
    });
    const asignacionesActuales = pmSnap.docs.map(d => {
      const x = d.data();
      const n = (alumnosPorGrupo[x.codigoGrupo] || 0) + (especialesPor[x.materiaId + '|' + x.codigoGrupo] || 0);
      return { doc: d, x, n };
    }).sort((a, b) => String(a.x.codigoGrupo).localeCompare(String(b.x.codigoGrupo)) || String(a.x.materiaNombre).localeCompare(String(b.x.materiaNombre)));
    const huerfanas = asignacionesActuales.filter(a => a.n === 0);
    const gruposConAlumnos = Object.entries(alumnosPorGrupo).sort().map(([cg, n]) => `${cg} (${n})`).join(', ') || '—';

    // ── historialAcademico ──
    const histArreglos = [];
    let materiasRevertidas = 0, periodosQuitados = 0;
    histSnap.docs.forEach(d => {
      const h = d.data();
      const sem = periodoReal(d.id);
      const espec = inscPorAlumno[d.id] || new Set();
      let cambio = false;
      const materias = (h.materias || []).map(m => {
        if (!VG_CERRADOS_MAL.includes(m.periodoAcademico)) return m;
        if (!(Number(m.periodo) === sem || espec.has(m.materiaId))) return m; // de otro semestre: legítima (Boleta Global)
        cambio = true; materiasRevertidas++;
        return Object.assign({}, m, { periodoAcademico: null, calificacion: null, acr: null });
      });
      const periodos = (h.periodos || []).filter(p => !VG_CERRADOS_MAL.includes(p.periodo));
      if (periodos.length !== (h.periodos || []).length) { cambio = true; periodosQuitados += (h.periodos || []).length - periodos.length; }
      const upd = { materias, periodos };
      if (VG_ABIERTOS_MAL.includes(h.periodoActual)) { upd.periodoActual = VG_CICLO_OK; cambio = true; }
      if (cambio) histArreglos.push({ ref: d.ref, upd });
    });

    // ── Evaluación docente con ciclo malo (solo se informa) ──
    const evalMal = evalSnap.docs.filter(d => VG_ABIERTOS_MAL.includes(d.data().ciclo)).length;
    const marcasMal = marcasSnap.docs.filter(d => VG_ABIERTOS_MAL.some(c => d.id.endsWith('_' + c))).length;

    const nada = cfg.periodo === VG_CICLO_OK && !hgMal.length && !hcMal.length && !aRestaurar.size &&
                 !gruposMal.length && !reinscritos.length && !inscMal.length && !histArreglos.length && !pmCiclo.length;

    const fila = (q, n) => `<tr><td>${q}</td><td style="text-align:right">${n}</td></tr>`;
    const listaReins = reinscritos.length
      ? '<p><b>Alumnos que se regresarán un periodo</b> (fueron reinscritos o marcados pasantes con ciclo malo):</p><ul>' +
        reinscritos.map(r => `<li>${_vgEsc(r.nombre || r.ref.id)}: ${_vgEsc(r.antes)} → ${_vgEsc(r.despues)}</li>`).join('') + '</ul>'
      : '';
    const avisoEval = (evalMal || marcasMal)
      ? `<p style="color:#b00"><b>Atención:</b> hay ${evalMal} evaluaciones docentes y ${marcasMal} marcas con ciclo ${VG_ABIERTOS_MAL.join('/')}.
         Esta Vigía NO las toca. Avísale a Claude antes de reparar.</p>` : '';
    const avisoFecha = fechaCambioOriginal ? '' :
      `<p style="color:#b00">No encontré el archivo del cambio ${VG_CICLO_PREVIO}; la fecha de cambio se borrará
       (la evaluación docente contará todos los parciales del grupo).</p>`;

    _vgMostrar(`
      <h3 style="margin-top:0">Deshacer cambio de periodo — ${_vgEsc(carrera.nombre || id)} [${_vgEsc(id)}]</h3>
      <p><b>Periodo actual:</b> ${_vgEsc(cfg.periodo || '—')} (anterior: ${_vgEsc(cfg.periodoAnterior || '—')}, cambiado el ${fecha(cfg.fechaCambio)})<br>
         <b>Se regresará a:</b> ${VG_CICLO_OK} (anterior ${VG_CICLO_PREVIO}${fechaCambioOriginal ? ', fecha original ' + new Date(fechaCambioOriginal).toLocaleString('es-MX') : ''})<br>
         <b>Primera ejecución errónea:</b> ${t1 ? new Date(t1 + 15 * 60 * 1000).toLocaleString('es-MX') : 'no detectada'}</p>
      <table style="border-collapse:collapse;width:100%;margin-bottom:12px" border="1" cellpadding="4">
        <tr style="background:#eee"><th style="text-align:left">Qué</th><th>Cantidad</th></tr>
        ${fila('Asignaciones de profesores a restaurar (profesorMaterias)', aRestaurar.size)}
        ${fila('Asignaciones existentes con ciclo a corregir', pmCiclo.length)}
        ${fila('Grupos a reactivar', gruposMal.length)}
        ${fila('Inscripciones especiales a reactivar', inscMal.length)}
        ${fila('Alumnos a regresar un periodo', reinscritos.length)}
        ${fila('Historiales académicos a corregir', histArreglos.length)}
        ${fila('&nbsp;&nbsp;· materias que vuelven a "Cursando"', materiasRevertidas)}
        ${fila('&nbsp;&nbsp;· registros de periodo prematuros quitados', periodosQuitados)}
        ${fila('Copias de calificaciones a borrar (historialCalificaciones)', hcMal.length)}
        ${fila('Copias de grupos a borrar (historialGrupos)', hgMal.length)}
      </table>
      ${listaReins}
      ${asignacionesActuales.length ? `
        <p><b>Asignaciones que el coordinador ya armó</b> (se conservan; solo se les corrige el ciclo a ${VG_CICLO_OK}):</p>
        <table style="border-collapse:collapse;width:100%;margin-bottom:8px;font-size:.92em" border="1" cellpadding="3">
          <tr style="background:#eee"><th style="text-align:left">Grupo</th><th style="text-align:left">Materia</th><th style="text-align:left">Profesor</th><th>Alumnos</th></tr>
          ${asignacionesActuales.map(a => `<tr${a.n ? '' : ' style="background:#ffebee"'}>
            <td>${_vgEsc(a.x.codigoGrupo || '')}</td><td>${_vgEsc(a.x.materiaNombre || '')}</td>
            <td>${_vgEsc(a.x.profesorNombre || '')}</td><td style="text-align:right">${a.n || '<b>0</b>'}</td></tr>`).join('')}
        </table>
        <p style="font-size:.9em;color:#555">Grupos donde están hoy los alumnos: ${_vgEsc(gruposConAlumnos)}</p>
        ${huerfanas.length ? `<p style="color:#b00">${huerfanas.length} asignación(es) en rojo no tienen alumnos: el profesor entra y no ve a nadie
          (probablemente se armaron con grupos o materias del cuatrimestre siguiente).</p>
          <label style="display:block;margin-bottom:8px"><input type="checkbox" id="vgBorrarHuerfanas">
            Borrar las ${huerfanas.length} asignaciones sin alumnos (si no se marca, se quedan tal cual)</label>` : ''}` : ''}
      ${avisoEval}${avisoFecha}
      <p style="font-size:.9em;color:#555">Las calificaciones capturadas (colección <i>calificaciones</i>) no se tocan.
      Los <b>horarios</b> borrados no se pueden recuperar: el coordinador debe volver a subirlos.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        <button onclick="_vgCerrar()" style="padding:8px 16px">Cancelar</button>
        <button id="vgBtnReparar" ${nada ? 'disabled' : ''} style="padding:8px 16px;background:#1b5e20;color:#fff;border:none;border-radius:4px">${nada ? 'Nada que reparar' : 'Reparar'}</button>
      </div>`);
    if (nada) return;

    document.getElementById('vgBtnReparar').onclick = async (ev) => {
      if (prompt(`Se regresará ${id} al periodo ${VG_CICLO_OK}.\nPara confirmar escribe REPARAR`) !== 'REPARAR') {
        alert('Cancelado. No se modificó nada.');
        return;
      }
      const btn = ev.target;
      btn.disabled = true;
      const paso = t => { btn.textContent = t; };
      try {
        const ahora = FV.serverTimestamp();
        const ops = [];

        // 1. Restaurar asignaciones (con id nuevo; se guarda para re-ligar especiales)
        const nuevoIdPorClave = {};
        aRestaurar.forEach((data, k) => {
          const ref = db.collection('profesorMaterias').doc();
          nuevoIdPorClave[k] = ref.id;
          ops.push(b => b.set(ref, Object.assign({}, data, { fechaAsignacion: ahora, fechaCreacion: ahora })));
        });
        const chk = document.getElementById('vgBorrarHuerfanas');
        const borrar = new Set(chk && chk.checked ? huerfanas.map(a => a.doc.id) : []);
        huerfanas.forEach(a => { if (borrar.has(a.doc.id)) ops.push(b => b.delete(a.doc.ref)); });
        pmCiclo.forEach(d => { if (!borrar.has(d.id)) ops.push(b => b.update(d.ref, { periodoAcademico: VG_CICLO_OK })); });
        existentes.forEach((d, k) => { nuevoIdPorClave[k] = nuevoIdPorClave[k] || d.id; });

        // 2. Grupos
        gruposMal.forEach(d => ops.push(b => b.update(d.ref, { activo: true, archivado: FV.delete(), fechaArchivado: FV.delete() })));

        // 3. Inscripciones especiales
        inscMal.forEach(d => {
          const x = d.data();
          const upd = { activa: true, motivoBaja: FV.delete(), fechaBaja: FV.delete() };
          const nuevo = nuevoIdPorClave[x.materiaId + '|' + x.codigoGrupo];
          if (nuevo) upd.profesorMateriaId = nuevo;
          ops.push(b => b.update(d.ref, upd));
        });

        // 4. Alumnos reinscritos por error
        reinscritos.forEach(r => ops.push(b => b.update(r.ref, Object.assign({}, r.upd, { ultimoCambio: ahora }))));

        // 5. historialAcademico
        histArreglos.forEach(h => ops.push(b => b.update(h.ref, Object.assign({}, h.upd, { fechaActualizacion: ahora }))));

        // 6. Copias prematuras (se borran DESPUÉS de restaurar, en el mismo orden de lotes)
        hcMal.forEach(d => ops.push(b => b.delete(d.ref)));
        hgMal.forEach(d => ops.push(b => b.delete(d.ref)));

        for (let i = 0; i < ops.length; i += 400) {
          const batch = db.batch();
          ops.slice(i, i + 400).forEach(fn => fn(batch));
          await batch.commit();
          paso(`Reparando… ${Math.min(i + 400, ops.length)}/${ops.length}`);
        }

        // 7. Config al final: si algo falló antes, el periodo sigue marcando el error y Vigía se puede repetir
        await db.collection('config').doc(`periodo_${id}`).update({
          periodo: VG_CICLO_OK,
          periodoAnterior: VG_CICLO_PREVIO,
          fechaCambio: fechaCambioOriginal ? firebase.firestore.Timestamp.fromMillis(fechaCambioOriginal) : FV.delete()
        });

        _vgMostrar(`<p><b>Listo.</b> ${_vgEsc(id)} regresó a ${VG_CICLO_OK} (${ops.length} cambios).</p>
          <ul>
            <li>Pide al coordinador y a los profesores de ${_vgEsc(id)} que <b>cierren sesión y vuelvan a entrar</b>.</li>
            <li>El coordinador debe <b>volver a subir los horarios</b> de sus grupos.</li>
            <li>Vuelve a pulsar Vigía: debe decir "Nada que reparar".</li>
          </ul>
          <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
      } catch (e) {
        console.error(e);
        _vgMostrar(`<p style="color:#b00">Error: ${_vgEsc(e.message)}</p>
          <p>No se cambió el periodo. Vuelve a pulsar Vigía: el diagnóstico mostrará lo que falte.</p>
          <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
      }
    };
  } catch (e) {
    console.error(e);
    _vgMostrar(`<p style="color:#b00">Error: ${_vgEsc(e.message)}</p>
      <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
  }
}

// ── Ventana simple ──
function _vgMostrar(html) {
  let fondo = document.getElementById('vgFondo');
  if (!fondo) {
    fondo = document.createElement('div');
    fondo.id = 'vgFondo';
    fondo.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
    fondo.innerHTML = '<div id="vgCaja" style="background:#fff;color:#222;max-width:680px;width:100%;max-height:90vh;overflow:auto;border-radius:8px;padding:20px;font-family:sans-serif;font-size:14px"></div>';
    document.body.appendChild(fondo);
  }
  document.getElementById('vgCaja').innerHTML = html;
}

function _vgCerrar() {
  const f = document.getElementById('vgFondo');
  if (f) f.remove();
}

function _vgEsc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
