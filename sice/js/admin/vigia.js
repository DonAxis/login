// Vigía — herramienta de mantenimiento puntual
//
// Tarea activa (2026-12-16): corregir la etiqueta de ciclo de MIP (Maestría en Impuestos).
// Línea de tiempo real (diagnóstico del 2026-12-16):
//   · 19/10/2026  cierre LEGÍTIMO de cuatrimestre (mismo día que MAE, MGFI, MKT), pero MIP ya iba
//                 adelantado y lo guardó como "2027-1" → abrió "2027-2".
//   · 14/12/2026  cierre POR ERROR de "2027-2" → abrió "2027-3". El coordinador re-armó 14 asignaciones.
// Decisión del usuario: NO deshacer nada; dejar el cuatrimestre actual como 2027-1 y que el
// coordinador acomode a mano grupos de alumnos. Lo de ago–oct conserva su etiqueta "2027-1".
//
// Qué hace:
//   RENOMBRA a 2027-1  → config/periodo_MIP (fecha de cambio = 19/10), profesorMaterias,
//                         historialAcademico.periodoActual, calificaciones / inscripcionesEspeciales
//                         con ciclo 2027-2 o 2027-3, materias de periodos pasados capturadas en
//                         Boleta Global con 2027-2/2027-3, y evaluaciones docentes (si las hay).
//   LIMPIA lo del 14/12 → copias prematuras (historialCalificaciones/historialGrupos "2027-2"),
//                         registros periodos[] "2027-2", y las materias del cuatrimestre en curso
//                         que el cierre falso dio por cerradas vuelven a "Cursando".
//   NO toca            → alumnos, grupos de alumnos, calificaciones capturadas, lo de octubre.
// Primero muestra el diagnóstico; repara solo si se escribe REPARAR. Requiere la cuenta superadmin.
// Correrla ANTES de que el coordinador mueva alumnos de grupo.

const VG_CARRERA     = 'MIP';
const VG_CICLO_OK    = '2027-1';
const VG_PREVIO      = '2026-3';             // periodoAnterior que quedará en config
const VG_FALSO       = '2027-2';             // ciclo "cerrado" por error el 14/12
const VG_MALOS       = ['2027-2', '2027-3']; // etiquetas a renombrar

function accionVigia() {
  vigiaRenombrarCicloMIP();
}

async function vigiaRenombrarCicloMIP() {
  const id = VG_CARRERA;
  _vgMostrar(`<p>Analizando ${id}… (no se modifica nada)</p>`);
  try {
    const FV = firebase.firestore.FieldValue;
    const FP = firebase.firestore.FieldPath.documentId();
    const [carreraDoc, configDoc, pmSnap, hgSnap, hcSnap, histSnap, alumnosSnap,
           calPA, calP, inscPer, inscBaja, evalSnap, marcasSnap, horariosSnap] = await Promise.all([
      db.collection('carreras').doc(id).get(),
      db.collection('config').doc(`periodo_${id}`).get(),
      db.collection('profesorMaterias').where('carreraId', '==', id).get(),
      db.collection('historialGrupos').where('carreraId', '==', id).get(),
      db.collection('historialCalificaciones').where('periodoArchivado', '==', VG_FALSO).get(),
      db.collection('historialAcademico').where('carreraId', '==', id).get(),
      db.collection('usuarios').where('carreraId', '==', id).where('rol', '==', 'alumno').get(),
      db.collection('calificaciones').where('periodoAcademico', 'in', VG_MALOS).get(),
      db.collection('calificaciones').where('periodo', 'in', VG_MALOS).get(),
      db.collection('inscripcionesEspeciales').where('periodo', 'in', VG_MALOS).get(),
      db.collection('inscripcionesEspeciales').where('motivoBaja', '==', 'Cambio de periodo').get(),
      db.collection('evaluacionesDocentes').where('carreraId', '==', id).get(),
      db.collection('evaluacionesHechas').where('carreraId', '==', id).get(),
      db.collection('horarios').where('carreraId', '==', id).get()
    ]);
    if (!carreraDoc.exists) throw new Error(`No existe la carrera ${id}`);
    const codigo = carreraDoc.data().codigo || id;
    const cfg = configDoc.exists ? configDoc.data() : {};
    const ms = t => (t && typeof t.toMillis === 'function') ? t.toMillis() : null;
    const fecha = m => m ? new Date(m).toLocaleString('es-MX') : '—';
    const esMIP = x => x.carreraId === id || String(x.codigoGrupo || '').startsWith(codigo + '-');

    // Fecha del cierre legítimo (19/10) = archivo "2027-1" más reciente
    const f2027_1 = hgSnap.docs.filter(d => d.data().periodoAcademico === VG_CICLO_OK).map(d => ms(d.data().fechaArchivado)).filter(Boolean);
    const fechaLegitima = f2027_1.length ? Math.max(...f2027_1) : null;

    // Copias del cierre falso
    const hgFalso = hgSnap.docs.filter(d => d.data().periodoAcademico === VG_FALSO);
    const hcFalso = hcSnap.docs.filter(d => esMIP(d.data()));
    const fFalso = [...hgFalso, ...hcFalso].map(d => ms(d.data().fechaArchivado)).filter(Boolean);
    const tFalso = fFalso.length ? Math.min(...fFalso) - 15 * 60 * 1000 : null;
    const copiaFalsa = new Set(hcFalso.map(d => d.data().alumnoId + '_' + d.data().materiaId));

    // Alumnos
    const alumnos = {};
    alumnosSnap.docs.forEach(d => { alumnos[d.id] = d.data(); });
    // Mismo criterio que usó el cierre: semestreActual || periodo
    const semDe = uid => { const a = alumnos[uid] || {}; return Number(a.semestreActual) || Number(a.periodo) || null; };

    // profesorMaterias
    const pmRen = pmSnap.docs.filter(d => d.data().periodoAcademico !== VG_CICLO_OK);

    // historialAcademico
    const histArreglos = [], detalleMaterias = [];
    let periodosQuitados = 0, actualRen = 0;
    histSnap.docs.forEach(d => {
      const h = d.data();
      const sem = semDe(d.id);
      let cambio = false;
      const materias = (h.materias || []).map(m => {
        if (!VG_MALOS.includes(m.periodoAcademico)) return m;
        cambio = true;
        const delCierreFalso = m.periodoAcademico === VG_FALSO &&
          (Number(m.periodo) === sem || copiaFalsa.has(d.id + '_' + m.materiaId));
        detalleMaterias.push({
          alumno: h.alumnoNombre || alumnos[d.id]?.nombre || d.id, materia: m.materiaNombre || m.materiaId,
          periodo: m.periodo, sem, cal: m.calificacion, ciclo: m.periodoAcademico,
          accion: delCierreFalso ? 'vuelve a Cursando' : `renombrar a ${VG_CICLO_OK}`
        });
        return delCierreFalso
          ? Object.assign({}, m, { periodoAcademico: null, calificacion: null, acr: null })
          : Object.assign({}, m, { periodoAcademico: VG_CICLO_OK });
      });
      const periodos = (h.periodos || []).filter(p => p.periodo !== VG_FALSO);
      const quitados = (h.periodos || []).length - periodos.length;
      if (quitados) { cambio = true; periodosQuitados += quitados; }
      const upd = { materias, periodos };
      if (VG_MALOS.includes(h.periodoActual)) { upd.periodoActual = VG_CICLO_OK; cambio = true; actualRen++; }
      if (cambio) histArreglos.push({ ref: d.ref, upd });
    });

    // calificaciones con etiqueta mala (las capturadas no cambian; solo la etiqueta)
    const calRen = new Map();
    [...calPA.docs, ...calP.docs].filter(d => esMIP(d.data())).forEach(d => {
      const c = d.data(), upd = calRen.get(d.id)?.upd || {};
      if (VG_MALOS.includes(c.periodoAcademico)) upd.periodoAcademico = VG_CICLO_OK;
      if (VG_MALOS.includes(String(c.periodo))) upd.periodo = VG_CICLO_OK;
      calRen.set(d.id, { ref: d.ref, upd });
    });

    // inscripciones especiales: etiqueta y las que cerró el cierre falso
    const inscRen = inscPer.docs.filter(d => esMIP(d.data()) || alumnos[d.data().alumnoId]);
    const inscReact = tFalso ? inscBaja.docs.filter(d => {
      const x = d.data();
      return (alumnos[x.alumnoId] || esMIP(x)) && (ms(x.fechaBaja) || 0) >= tFalso;
    }) : [];

    // evaluación docente
    const evalRen = evalSnap.docs.filter(d => VG_MALOS.includes(d.data().ciclo));
    const marcasRen = marcasSnap.docs.filter(d => VG_MALOS.includes(d.data().ciclo) || VG_MALOS.some(c => d.id.endsWith('_' + c)));
    const profesEval = [...new Set(evalRen.map(d => d.data().profesorId).filter(Boolean))];
    const rango = (col, pref) => db.collection(col).where(FP, '>=', pref + '_v').where(FP, '<', pref + '_w').get();
    const resumenes = evalRen.length
      ? (await Promise.all([rango('resumenesCarrera', id), ...profesEval.map(p => rango('resumenesProfesor', p))])).flatMap(s => s.docs)
      : [];
    const marcasDestino = await Promise.all(marcasRen.map(d => {
      const alumnoId = d.id.slice(0, d.id.lastIndexOf('_'));
      return db.collection('evaluacionesHechas').doc(`${alumnoId}_${VG_CICLO_OK}`).get();
    }));
    const marcasChoque = marcasDestino.filter(s => s.exists).length;

    const fila = (q, n) => `<tr><td>${q}</td><td style="text-align:right">${n}</td></tr>`;
    const problemas = [];
    if (!fechaLegitima) problemas.push('No encontré el cierre del 19/10 (copias "2027-1"): no sé qué fecha de cambio poner.');
    if (marcasChoque) problemas.push(`${marcasChoque} alumno(s) ya tienen evaluación marcada en ${VG_CICLO_OK} y también en otro ciclo.`);
    if (cfg.periodo !== '2027-3' && cfg.periodo !== VG_CICLO_OK) problemas.push(`El periodo actual de ${id} es ${cfg.periodo}, no 2027-3: algo cambió desde el diagnóstico.`);

    const total = pmRen.length + histArreglos.length + calRen.size + inscRen.length + inscReact.length +
                  evalRen.length + marcasRen.length * 2 + resumenes.length + hcFalso.length + hgFalso.length +
                  (cfg.periodo !== VG_CICLO_OK ? 1 : 0);

    _vgMostrar(`
      <h3 style="margin-top:0">Corregir ciclo de ${_vgEsc(id)} → ${VG_CICLO_OK}</h3>
      <p><b>Periodo hoy:</b> ${_vgEsc(cfg.periodo || '—')} (anterior ${_vgEsc(cfg.periodoAnterior || '—')}, cambiado ${fecha(ms(cfg.fechaCambio))})<br>
         <b>Quedará:</b> ${VG_CICLO_OK} (anterior ${VG_PREVIO}, fecha de cambio ${fecha(fechaLegitima)})<br>
         <b>Cierre falso detectado:</b> ${fecha(tFalso && tFalso + 15 * 60 * 1000)}</p>
      <table style="border-collapse:collapse;width:100%;margin-bottom:12px" border="1" cellpadding="4">
        <tr style="background:#eee"><th style="text-align:left">Renombrar a ${VG_CICLO_OK}</th><th>Docs</th></tr>
        ${fila('Asignaciones de profesores', pmRen.length)}
        ${fila('Historiales académicos (ciclo actual / materias / periodos)', histArreglos.length)}
        ${fila('&nbsp;&nbsp;· ciclo actual del alumno', actualRen)}
        ${fila('Calificaciones (solo la etiqueta de ciclo)', calRen.size)}
        ${fila('Inscripciones especiales (etiqueta)', inscRen.length)}
        ${fila('Evaluaciones docentes', evalRen.length)}
        ${fila('Marcas "ya evaluó" (se mueven)', marcasRen.length)}
        <tr style="background:#eee"><th style="text-align:left">Limpiar lo del 14/12</th><th></th></tr>
        ${fila('Copias de calificaciones "2027-2" (borrar)', hcFalso.length)}
        ${fila('Copias de grupos "2027-2" (borrar)', hgFalso.length)}
        ${fila('Registros de periodo "2027-2" en historial (quitar)', periodosQuitados)}
        ${fila('Inscripciones especiales cerradas el 14/12 (reactivar)', inscReact.length)}
        ${fila('Resúmenes de evaluación (se rehacen solos)', resumenes.length)}
      </table>
      <p><b>Materias del historial con ciclo 2027-2 / 2027-3</b> (revisa la acción):</p>
      ${detalleMaterias.length ? `<table style="border-collapse:collapse;width:100%;font-size:.9em;margin-bottom:8px" border="1" cellpadding="3">
        <tr style="background:#eee"><th style="text-align:left">Alumno</th><th style="text-align:left">Materia</th><th>Cuatri. materia</th><th>Cuatri. alumno</th><th>Cal.</th><th>Ciclo</th><th>Acción</th></tr>
        ${detalleMaterias.sort((a, b) => String(a.alumno).localeCompare(String(b.alumno))).map(x => `<tr><td>${_vgEsc(x.alumno)}</td><td>${_vgEsc(x.materia)}</td>
          <td style="text-align:center">${_vgEsc(x.periodo ?? '—')}</td><td style="text-align:center">${_vgEsc(x.sem ?? '—')}</td>
          <td style="text-align:center">${_vgEsc(x.cal ?? '—')}</td><td>${_vgEsc(x.ciclo)}</td><td>${_vgEsc(x.accion)}</td></tr>`).join('')}
      </table>` : '<p><i>Ninguna</i></p>'}
      <p style="font-size:.9em;color:#555">"Vuelve a Cursando" = la cerró el 14/12; su calificación real sigue en <i>calificaciones</i> y entrará
        al historial con el cierre de enero. Horarios de ${_vgEsc(id)} cargados hoy: ${horariosSnap.size}
        ${horariosSnap.size ? '' : '(el coordinador debe volver a subirlos)'}.</p>
      ${problemas.length ? `<div style="background:#ffebee;border-left:4px solid #c62828;padding:10px;margin:10px 0">
        <b>No se puede reparar:</b><ul>${problemas.map(p => `<li>${_vgEsc(p)}</li>`).join('')}</ul>Pásale esto a Claude.</div>` : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        <button onclick="_vgCerrar()" style="padding:8px 16px">Cancelar</button>
        <button id="vgBtnReparar" ${problemas.length || !total ? 'disabled' : ''} style="padding:8px 16px;background:#1b5e20;color:#fff;border:none;border-radius:4px">${total ? 'Reparar' : 'Nada que reparar'}</button>
      </div>`);
    if (problemas.length || !total) return;

    document.getElementById('vgBtnReparar').onclick = async (ev) => {
      if (prompt(`${id} quedará en ${VG_CICLO_OK}.\nPara confirmar escribe REPARAR`) !== 'REPARAR') {
        alert('Cancelado. No se modificó nada.');
        return;
      }
      const btn = ev.target;
      btn.disabled = true;
      try {
        const ahora = FV.serverTimestamp();
        const ops = [];
        pmRen.forEach(d => ops.push(b => b.update(d.ref, { periodoAcademico: VG_CICLO_OK })));
        histArreglos.forEach(h => ops.push(b => b.update(h.ref, Object.assign({}, h.upd, { fechaActualizacion: ahora }))));
        calRen.forEach(c => ops.push(b => b.update(c.ref, c.upd)));
        inscRen.forEach(d => ops.push(b => b.update(d.ref, { periodo: VG_CICLO_OK })));
        inscReact.forEach(d => ops.push(b => b.update(d.ref, { activa: true, motivoBaja: FV.delete(), fechaBaja: FV.delete() })));
        evalRen.forEach(d => ops.push(b => b.update(d.ref, { ciclo: VG_CICLO_OK })));
        marcasRen.forEach(d => {
          const alumnoId = d.id.slice(0, d.id.lastIndexOf('_'));
          const destino = db.collection('evaluacionesHechas').doc(`${alumnoId}_${VG_CICLO_OK}`);
          ops.push(b => b.set(destino, Object.assign({}, d.data(), { ciclo: VG_CICLO_OK })));
          ops.push(b => b.delete(d.ref));
        });
        resumenes.forEach(d => ops.push(b => b.delete(d.ref)));
        hcFalso.forEach(d => ops.push(b => b.delete(d.ref)));
        hgFalso.forEach(d => ops.push(b => b.delete(d.ref)));

        for (let i = 0; i < ops.length; i += 400) {
          const batch = db.batch();
          ops.slice(i, i + 400).forEach(fn => fn(batch));
          await batch.commit();
          btn.textContent = `Reparando… ${Math.min(i + 400, ops.length)}/${ops.length}`;
        }

        // Config al final: si algo falló antes, Vigía se puede repetir y retoma lo pendiente
        await db.collection('config').doc(`periodo_${id}`).update({
          periodo: VG_CICLO_OK,
          periodoAnterior: VG_PREVIO,
          fechaCambio: firebase.firestore.Timestamp.fromMillis(fechaLegitima),
          bitacora: FV.arrayUnion({
            de: cfg.periodo || '', a: VG_CICLO_OK, uid: (firebase.auth().currentUser || {}).uid || null,
            nombre: 'Vigía (corrección de etiqueta)', rol: 'admin', fecha: new Date().toISOString()
          })
        });

        _vgMostrar(`<p><b>Listo.</b> ${_vgEsc(id)} quedó en ${VG_CICLO_OK} (${ops.length + 1} cambios).</p>
          <ul>
            <li>Pide al coordinador y a los profesores de ${_vgEsc(id)} que <b>cierren sesión y vuelvan a entrar</b>.</li>
            <li>Vuelve a pulsar Vigía: debe decir "Nada que reparar".</li>
          </ul>
          <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
      } catch (e) {
        console.error(e);
        _vgMostrar(`<p style="color:#b00">Error: ${_vgEsc(e.message)}</p>
          <p>El periodo no se cambió. Vuelve a pulsar Vigía: el diagnóstico mostrará lo que falte.</p>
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
    fondo.innerHTML = '<div id="vgCaja" style="background:#fff;color:#222;max-width:760px;width:100%;max-height:90vh;overflow:auto;border-radius:8px;padding:20px;font-family:sans-serif;font-size:14px"></div>';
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
