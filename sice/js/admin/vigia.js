// Vigía — herramienta de mantenimiento puntual
//
// Menú con 3 tareas: (1) rehacer resúmenes de la evaluación docente; (2) borrar la carrera de
// PRUEBA MAT con todo lo que cuelga de ella; (3) reiniciar la evaluación docente (solo eso).
// Paso 1 (analizar): no borra nada, muestra conteos y la lista de alumnos/profesores.
// Paso 2 (borrar): solo si el usuario escribe BORRAR.
// Requiere la cuenta superadmin (las reglas de Firestore solo la dejan borrar todo).

function accionVigia() {
  const op = prompt(
    'VIGÍA — elige una tarea (escribe el número):\n\n' +
    '1. Rehacer resúmenes de la evaluación docente\n' +
    '   (después de borrar evaluaciones a mano; no borra ninguna evaluación)\n\n' +
    '2. Borrar la carrera de prueba MAT con todo lo suyo\n' +
    '   (primero muestra un análisis, no borra nada sin confirmar)\n\n' +
    '3. REINICIAR la evaluación docente: borra TODAS las evaluaciones\n' +
    '   (respuestas, marcas de "ya evaluó" y resúmenes; nada más)'
  );
  if (op === null) return;
  if (op.trim() === '1') return vigiaRehacerResumenes();
  if (op.trim() === '2') return vigiaBorrarCarrerasPrueba();
  if (op.trim() === '3') return vigiaReiniciarEvaluacion();
  alert('Opción no válida.');
}

// ─────────────────────────────────────────────────────────────────────────────
// Reiniciar la evaluación docente (antes de arrancar de verdad)
// ─────────────────────────────────────────────────────────────────────────────
// Borra SOLO estas 4 colecciones. No toca alumnos, profesores, calificaciones,
// config/evaluacionDocente ni nada más. Los alumnos pueden volver a evaluar.
const _VG_COLS_EVALUACION = ['evaluacionesDocentes', 'evaluacionesHechas', 'resumenesProfesor', 'resumenesCarrera'];

async function vigiaReiniciarEvaluacion() {
  _vgMostrar('<p>Contando evaluaciones… (no se borra nada)</p>');
  try {
    const snaps = await Promise.all(_VG_COLS_EVALUACION.map(c => db.collection(c).get()));
    const refs = snaps.flatMap(s => s.docs.map(d => d.ref));
    const filas = _VG_COLS_EVALUACION.map((c, i) =>
      `<tr><td>${c}</td><td style="text-align:right">${snaps[i].size}</td></tr>`).join('');
    _vgMostrar(`
      <h3 style="margin-top:0">Reiniciar la evaluación docente</h3>
      <table style="border-collapse:collapse;width:100%;margin-bottom:12px" border="1" cellpadding="4">
        <tr style="background:#eee"><th style="text-align:left">Colección</th><th>Documentos</th></tr>
        ${filas}
        <tr style="background:#eee"><td><b>Total</b></td><td style="text-align:right"><b>${refs.length}</b></td></tr>
      </table>
      <p>Se borran <b>todas</b> las respuestas de la evaluación docente y las marcas de "ya evaluó"
      (los alumnos podrán volver a evaluar). <b>No</b> se toca nada más: alumnos, profesores,
      calificaciones y ajustes quedan igual.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        <button onclick="_vgCerrar()" style="padding:8px 16px">Cancelar</button>
        <button id="vgBtnReiniciar" ${refs.length ? '' : 'disabled'} style="padding:8px 16px;background:#b71c1c;color:#fff;border:none;border-radius:4px">Borrar ${refs.length} documentos</button>
      </div>`);
    if (!refs.length) return;
    document.getElementById('vgBtnReiniciar').onclick = async (ev) => {
      if (prompt(`Se borrarán ${refs.length} documentos de la evaluación docente para siempre.\nPara confirmar escribe BORRAR`) !== 'BORRAR') {
        alert('Cancelado. No se borró nada.');
        return;
      }
      const btn = ev.target;
      btn.disabled = true;
      let hechos = 0;
      try {
        for (let i = 0; i < refs.length; i += 400) {
          const batch = db.batch();
          refs.slice(i, i + 400).forEach(r => batch.delete(r));
          await batch.commit();
          hechos += Math.min(400, refs.length - i);
          btn.textContent = `Borrando… ${hechos}/${refs.length}`;
        }
        _vgMostrar(`<p><b>Listo.</b> La evaluación docente quedó en cero (${refs.length} documentos borrados).</p>
          <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
      } catch (e) {
        console.error(e);
        _vgMostrar(`<p style="color:#b00">Error después de borrar ${hechos} de ${refs.length}: ${_vgEsc(e.message)}</p>
          <p>Vuelve a correr esta opción para terminar.</p>
          <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
      }
    };
  } catch (e) {
    console.error(e);
    _vgMostrar(`<p style="color:#b00">Error: ${_vgEsc(e.message)}</p>
      <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Rehacer resúmenes de la evaluación docente
// ─────────────────────────────────────────────────────────────────────────────
// La ventanilla evaluacion-docente guarda resúmenes (resumenesProfesor, resumenesCarrera)
// para mostrar resultados rápido. Si se borran evaluaciones a mano, los resúmenes
// quedan desfasados. Borrarlos es seguro: la ventanilla los vuelve a armar desde
// evaluacionesDocentes la próxima vez que alguien consulte resultados.
async function vigiaRehacerResumenes() {
  _vgMostrar('<p>Buscando resúmenes…</p>');
  try {
    const snaps = await Promise.all(['resumenesProfesor', 'resumenesCarrera'].map(c => db.collection(c).get()));
    const refs = snaps.flatMap(s => s.docs.map(d => d.ref));
    if (!refs.length) {
      _vgMostrar(`<p>No hay resúmenes guardados. No hay nada que rehacer.</p>
        <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
      return;
    }
    _vgMostrar(`
      <h3 style="margin-top:0">Rehacer resúmenes de la evaluación docente</h3>
      <p>Se encontraron <b>${snaps[0].size}</b> resúmenes de profesor y <b>${snaps[1].size}</b> de carrera.</p>
      <p>Se borrarán <b>solo los resúmenes</b>. Las evaluaciones de los alumnos NO se tocan, y
      cada resumen se vuelve a armar solo la próxima vez que alguien vea resultados.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        <button onclick="_vgCerrar()" style="padding:8px 16px">Cancelar</button>
        <button id="vgBtnResumenes" style="padding:8px 16px;background:#1b5e20;color:#fff;border:none;border-radius:4px">Rehacer resúmenes</button>
      </div>`);
    document.getElementById('vgBtnResumenes').onclick = async (ev) => {
      ev.target.disabled = true;
      ev.target.textContent = 'Borrando…';
      for (let i = 0; i < refs.length; i += 400) {
        const batch = db.batch();
        refs.slice(i, i + 400).forEach(r => batch.delete(r));
        await batch.commit();
      }
      _vgMostrar(`<p><b>Listo.</b> Se borraron ${refs.length} resúmenes; se rehacen solos al consultar resultados.</p>
        <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
    };
  } catch (e) {
    console.error(e);
    _vgMostrar(`<p style="color:#b00">Error: ${_vgEsc(e.message)}</p>
      <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Borrar carreras de prueba
// ─────────────────────────────────────────────────────────────────────────────

let _vgPlan = null; // { carreraIds, refs: Map(path→ref), resumen, authPendientes }

async function vigiaBorrarCarrerasPrueba() {
  const carrerasSnap = await db.collection('carreras').get();
  // Fijo: solo la carrera de prueba "Matematicas" (código MAT, descripción "Cuenta prueba").
  // Se conserva "Área de Práctica y Prueba" (PRUEBA) como espacio de pruebas.
  const elegidas = carrerasSnap.docs
    .filter(d => d.data().codigo === 'MAT' && d.data().descripcion === 'Cuenta prueba')
    .map(d => ({ id: d.id, nombre: d.data().nombre || '(sin nombre)', codigo: d.data().codigo }));
  if (elegidas.length !== 1) {
    alert(`Se esperaba encontrar 1 carrera MAT de prueba y se encontraron ${elegidas.length}. No se hace nada.`);
    return;
  }
  if (!confirm(`Se va a ANALIZAR la carrera "${elegidas[0].nombre}" [MAT].\nTodavía no se borra nada. ¿Continuar?`)) return;

  _vgMostrar('<p>Analizando… (no se borra nada)</p>');
  try {
    await _vgAnalizar(elegidas);
  } catch (e) {
    console.error(e);
    _vgMostrar(`<p style="color:#b00">Error al analizar: ${_vgEsc(e.message)}</p>`);
  }
}

// Consulta "campo in valores" en bloques de 10 (límite de Firestore)
async function _vgPorCampo(coleccion, campo, valores) {
  const docs = [];
  for (let i = 0; i < valores.length; i += 10) {
    const snap = await db.collection(coleccion).where(campo, 'in', valores.slice(i, i + 10)).get();
    docs.push(...snap.docs);
  }
  return docs;
}

async function _vgAnalizar(elegidas) {
  const ids = elegidas.map(c => c.id);
  const refs = new Map();
  const conteo = {};
  const agregar = (col, docs) => {
    docs.forEach(d => {
      if (!refs.has(d.ref.path)) {
        refs.set(d.ref.path, d.ref);
        conteo[col] = (conteo[col] || 0) + 1;
      }
    });
  };

  // 1. Usuarios de esas carreras
  const usuarios = await _vgPorCampo('usuarios', 'carreraId', ids);
  const alumnos = usuarios.filter(d => d.data().rol === 'alumno');
  const profesCandidatos = usuarios.filter(d => d.data().rol === 'profesor');
  const otros = usuarios.filter(d => !['alumno', 'profesor'].includes(d.data().rol));
  const alumnoIds = alumnos.map(d => d.id);

  // 2. Profesores: solo se borran si NO tienen asignaciones NI calificaciones en otras carreras
  //    (las asignaciones se borran en cada Cambiar Periodo; las calificaciones quedan)
  const profesBorrar = [], profesConservar = [];
  for (const p of profesCandidatos) {
    const [asig, cals] = await Promise.all([
      db.collection('profesorMaterias').where('profesorId', '==', p.id).get(),
      db.collection('calificaciones').where('profesorId', '==', p.id).get()
    ]);
    const enOtra = [...asig.docs, ...cals.docs].some(a => !ids.includes(a.data().carreraId));
    (enOtra ? profesConservar : profesBorrar).push(p);
  }

  agregar('usuarios (alumnos)', alumnos);
  agregar('usuarios (profesores)', profesBorrar);

  // 3. Todo lo que tiene carreraId
  for (const col of ['materias', 'profesorMaterias', 'grupos', 'calificaciones', 'inscripcionesEspeciales',
                     'historialAcademico', 'historialCalificaciones', 'historialGrupos', 'registroCambios',
                     'horarios', 'alumnoMaterias', 'evaluacionesDocentes']) {
    agregar(col, await _vgPorCampo(col, 'carreraId', ids));
  }

  // 4. Lo que cuelga de los alumnos aunque no traiga carreraId
  if (alumnoIds.length) {
    for (const col of ['calificaciones', 'inscripcionesEspeciales', 'reportesPrefecto', 'registroCambios',
                       'historialCalificaciones', 'alumnoMaterias']) {
      agregar(col, await _vgPorCampo(col, 'alumnoId', alumnoIds));
    }
    for (const id of alumnoIds) {
      const h = await db.collection('historialAcademico').doc(id).get();
      if (h.exists) agregar('historialAcademico', [h]);
      const FP = firebase.firestore.FieldPath.documentId();
      const marcas = await db.collection('evaluacionesHechas')
        .where(FP, '>=', id + '_').where(FP, '<', id + '_').get();
      agregar('evaluacionesHechas', marcas.docs);
    }
  }

  // 4b. Resúmenes de la evaluación docente (la ventanilla los rehace solos desde lo que quede)
  const evalsCarrera = await _vgPorCampo('evaluacionesDocentes', 'carreraId', ids);
  const profsEvaluados = [...new Set(evalsCarrera.map(d => d.data().profesorId).filter(Boolean))];
  for (const col of ['resumenesProfesor', 'resumenesCarrera']) {
    const claves = col === 'resumenesProfesor' ? profsEvaluados : ids;
    for (const id of claves) {
      const FP = firebase.firestore.FieldPath.documentId();
      const snap = await db.collection(col).where(FP, '>=', id + '_v').where(FP, '<', id + '_w').get();
      agregar(col, snap.docs);
    }
  }

  // 5. Config del periodo y la carrera misma
  for (const id of ids) {
    const cfg = await db.collection('config').doc(`periodo_${id}`).get();
    if (cfg.exists) agregar('config (periodo)', [cfg]);
    agregar('carreras', [await db.collection('carreras').doc(id).get()]);
  }

  _vgPlan = {
    carreraIds: ids,
    refs,
    authPendientes: [...alumnos, ...profesBorrar].map(d => d.data().email).filter(Boolean)
  };

  // ── Reporte ──
  const filasConteo = Object.entries(conteo)
    .map(([c, n]) => `<tr><td>${_vgEsc(c)}</td><td style="text-align:right">${n}</td></tr>`).join('');
  const listaUsuarios = (arr) => arr.length
    ? '<ul>' + arr.map(d => {
        const u = d.data();
        return `<li>${_vgEsc(u.nombre || '(sin nombre)')} — ${_vgEsc(u.matricula || u.email || d.id)}</li>`;
      }).join('') + '</ul>'
    : '<p><i>Ninguno</i></p>';

  _vgMostrar(`
    <h3 style="margin-top:0">Análisis (todavía no se borró nada)</h3>
    <p><b>Carreras:</b> ${elegidas.map(c => _vgEsc(c.nombre)).join(', ')}</p>
    <table style="border-collapse:collapse;width:100%;margin-bottom:12px" border="1" cellpadding="4">
      <tr style="background:#eee"><th style="text-align:left">Colección</th><th>Documentos</th></tr>
      ${filasConteo}
      <tr style="background:#eee"><td><b>Total</b></td><td style="text-align:right"><b>${refs.size}</b></td></tr>
    </table>
    <p><b>Alumnos que se borrarán (${alumnos.length}):</b> revisa que NINGUNO sea real.</p>${listaUsuarios(alumnos)}
    <p><b>Profesores que se borrarán (${profesBorrar.length}):</b></p>${listaUsuarios(profesBorrar)}
    ${profesConservar.length ? `<p><b>Profesores que se CONSERVAN</b> (dan clase en otra carrera real; solo se borran sus asignaciones de prueba):</p>${listaUsuarios(profesConservar)}` : ''}
    ${otros.length ? `<p><b>Otros usuarios con esa carrera que NO se tocan</b> (coordinadores, etc. — cámbiales la carrera a mano):</p>${listaUsuarios(otros)}` : ''}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
      <button onclick="_vgCerrar()" style="padding:8px 16px">Cancelar</button>
      <button onclick="_vgEjecutar(this)" style="padding:8px 16px;background:#b71c1c;color:#fff;border:none;border-radius:4px">Borrar todo esto</button>
    </div>
  `);
}

async function _vgEjecutar(btn) {
  if (!_vgPlan) return;
  const ok = prompt(`Se borrarán ${_vgPlan.refs.size} documentos para siempre.\nPara confirmar escribe BORRAR`);
  if (ok !== 'BORRAR') { alert('Cancelado. No se borró nada.'); return; }

  btn.disabled = true;
  const refs = [..._vgPlan.refs.values()];
  let hechos = 0;
  try {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = db.batch();
      refs.slice(i, i + 400).forEach(r => batch.delete(r));
      await batch.commit();
      hechos += Math.min(400, refs.length - i);
      btn.textContent = `Borrando… ${hechos}/${refs.length}`;
    }
  } catch (e) {
    console.error(e);
    _vgMostrar(`<p style="color:#b00">Error después de borrar ${hechos} de ${refs.length}: ${_vgEsc(e.message)}</p>
      <p>Puedes volver a correr Vigía con las mismas carreras: retomará lo que falte.</p>
      <button onclick="_vgCerrar()">Cerrar</button>`);
    return;
  }

  const correos = _vgPlan.authPendientes;
  _vgPlan = null;
  _vgMostrar(`
    <h3 style="margin-top:0">Listo: ${refs.length} documentos borrados</h3>
    ${correos.length ? `
      <p>Opcional: las cuentas de acceso (Firebase Authentication) no se pueden borrar desde aquí.
      Ya no pueden entrar a nada porque no tienen ficha, pero si quieres limpiarlas ve a
      Firebase → Authentication → Usuarios y borra estos correos:</p>
      <textarea readonly style="width:100%;height:120px">${_vgEsc(correos.join('\n'))}</textarea>` : ''}
    <div style="text-align:right;margin-top:12px"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>
  `);
}

// ── Ventana simple ──
function _vgMostrar(html) {
  let fondo = document.getElementById('vgFondo');
  if (!fondo) {
    fondo = document.createElement('div');
    fondo.id = 'vgFondo';
    fondo.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
    fondo.innerHTML = '<div id="vgCaja" style="background:#fff;color:#222;max-width:640px;width:100%;max-height:90vh;overflow:auto;border-radius:8px;padding:20px;font-family:sans-serif;font-size:14px"></div>';
    document.body.appendChild(fondo);
  }
  document.getElementById('vgCaja').innerHTML = html;
}

function _vgCerrar() {
  const f = document.getElementById('vgFondo');
  if (f) f.remove();
  _vgPlan = null;
}

function _vgEsc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
