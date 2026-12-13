// Vigía — herramienta de mantenimiento puntual
//
// Tarea activa (2026-12-12): borrar las evaluaciones docentes DE PRUEBA de la carrera BOR.
// Solo toca la evaluación docente de esa carrera; nada de alumnos, profesores ni calificaciones.
//   - evaluacionesDocentes con carreraId == BOR     (respuestas de prueba)
//   - evaluacionesHechas   con carreraId == BOR     (marcas "ya evaluó" de alumnos de prueba)
//   - resumenesCarrera/BOR_v*                        (resumen de la carrera de prueba)
//   - resumenesProfesor/{profesor}_v* de los profesores evaluados en BOR
//     (se REHACEN solos desde las evaluaciones que queden: un profesor real conserva
//      sus evaluaciones reales y solo pierde las de prueba)
// Primero muestra un análisis; borra solo si se escribe BORRAR. Requiere la cuenta superadmin.

const VG_CARRERA_PRUEBA = 'BOR';

function accionVigia() {
  vigiaLimpiarEvaluacionesPrueba();
}

async function vigiaLimpiarEvaluacionesPrueba() {
  const id = VG_CARRERA_PRUEBA;
  _vgMostrar(`<p>Analizando evaluaciones de prueba de la carrera ${id}… (no se borra nada)</p>`);
  try {
    const FP = firebase.firestore.FieldPath.documentId();
    const rango = (col, prefijo) => db.collection(col).where(FP, '>=', prefijo + '_v').where(FP, '<', prefijo + '_w').get();

    const [carrera, evals, marcas, resCarrera] = await Promise.all([
      db.collection('carreras').doc(id).get(),
      db.collection('evaluacionesDocentes').where('carreraId', '==', id).get(),
      db.collection('evaluacionesHechas').where('carreraId', '==', id).get(),
      rango('resumenesCarrera', id)
    ]);

    // Profesores evaluados en la carrera de prueba (sus resúmenes se rehacen solos)
    const profes = new Map();
    evals.docs.forEach(d => { const e = d.data(); if (e.profesorId) profes.set(e.profesorId, e.profesorNombre || e.profesorId); });
    const resProf = await Promise.all([...profes.keys()].map(pid => rango('resumenesProfesor', pid)));

    const refs = [
      ...evals.docs, ...marcas.docs, ...resCarrera.docs, ...resProf.flatMap(s => s.docs)
    ].map(d => d.ref);

    const nombreCarrera = carrera.exists ? (carrera.data().nombre || id) : '(la carrera ya no existe)';
    const listaProfes = profes.size
      ? '<ul>' + [...profes.values()].sort().map(n => `<li>${_vgEsc(n)}</li>`).join('') + '</ul>'
      : '<p><i>Ninguno</i></p>';

    _vgMostrar(`
      <h3 style="margin-top:0">Borrar evaluaciones de prueba</h3>
      <p><b>Carrera:</b> ${_vgEsc(nombreCarrera)} [${_vgEsc(id)}]</p>
      <table style="border-collapse:collapse;width:100%;margin-bottom:12px" border="1" cellpadding="4">
        <tr style="background:#eee"><th style="text-align:left">Qué</th><th>Documentos</th></tr>
        <tr><td>Respuestas de prueba (evaluacionesDocentes)</td><td style="text-align:right">${evals.size}</td></tr>
        <tr><td>Marcas "ya evaluó" (evaluacionesHechas)</td><td style="text-align:right">${marcas.size}</td></tr>
        <tr><td>Resumen de la carrera (resumenesCarrera)</td><td style="text-align:right">${resCarrera.size}</td></tr>
        <tr><td>Resúmenes de sus profesores (resumenesProfesor)</td><td style="text-align:right">${resProf.reduce((s, x) => s + x.size, 0)}</td></tr>
        <tr style="background:#eee"><td><b>Total</b></td><td style="text-align:right"><b>${refs.length}</b></td></tr>
      </table>
      <p><b>Profesores evaluados en esta carrera:</b></p>${listaProfes}
      <p style="font-size:.9em;color:#555">Si alguno es un profesor real, no pierde nada real: solo se borra su
      <i>resumen</i>, y se vuelve a armar solo con sus evaluaciones reales la próxima vez que se consulte.
      No se toca ninguna otra carrera, ni alumnos, profesores o calificaciones.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        <button onclick="_vgCerrar()" style="padding:8px 16px">Cancelar</button>
        <button id="vgBtnBorrar" ${refs.length ? '' : 'disabled'} style="padding:8px 16px;background:#b71c1c;color:#fff;border:none;border-radius:4px">Borrar ${refs.length} documentos</button>
      </div>`);
    if (!refs.length) return;

    document.getElementById('vgBtnBorrar').onclick = async (ev) => {
      if (prompt(`Se borrarán ${refs.length} documentos de prueba de la carrera ${id}.\nPara confirmar escribe BORRAR`) !== 'BORRAR') {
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
        _vgMostrar(`<p><b>Listo.</b> Se borraron ${refs.length} documentos de prueba de ${_vgEsc(id)}.</p>
          <div style="text-align:right"><button onclick="_vgCerrar()" style="padding:8px 16px">Cerrar</button></div>`);
      } catch (e) {
        console.error(e);
        _vgMostrar(`<p style="color:#b00">Error después de borrar ${hechos} de ${refs.length}: ${_vgEsc(e.message)}</p>
          <p>Vuelve a pulsar Vigía para terminar lo que falte.</p>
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
    fondo.innerHTML = '<div id="vgCaja" style="background:#fff;color:#222;max-width:640px;width:100%;max-height:90vh;overflow:auto;border-radius:8px;padding:20px;font-family:sans-serif;font-size:14px"></div>';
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
