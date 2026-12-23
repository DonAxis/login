// Vigía — herramienta de mantenimiento puntual (panel admin, cuenta superadmin).
// `accionVigia()` ejecuta la tarea activa.
//
// Tarea activa (2026-12-23): lista de alumnos normales y especiales a la vez, y quitar el grupo
// sobrante SOLO a los 3 de VG_QUITAR_GRUPO (revisados con el usuario). No toca calificaciones.
// Tareas anteriores: ver el historial de git.

const VG_QUITAR_GRUPO = ['2027AA10050', '2027AB9999', '2026AB0072'];
let _vgReparar = []; // [{ alumno, faltantes: [asignación de su grupo sin inscribir] }]

async function accionVigia() {
  _vgMostrar('<p>Revisando alumnos especiales...</p>');
  try {
    const [alumnosSnap, inscSnap] = await Promise.all([
      db.collection('usuarios').where('rol', '==', 'alumno').where('activo', '==', true).get(),
      db.collection('inscripcionesEspeciales').where('activa', '==', true).get()
    ]);
    const alumnos = alumnosSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const inscDe = {};
    inscSnap.docs.forEach(d => { const i = d.data(); (inscDe[i.alumnoId] = inscDe[i.alumnoId] || []).push(i); });

    const conGrupo = a => !!a.codigoGrupo && !a.codigoGrupo.endsWith('-PASANTE');
    const datos = a => _vgEsc((a.nombre || '-') + ' · ' + (a.matricula || 'sin matrícula') + ' · ' +
      (a.carreraId || '-') + ' · grupo ' + (a.codigoGrupo || 'ninguno') + (a.tipoAlumno === 'especial' ? ' · Especial' : ''));

    // 1. Con grupo y materias especiales activas
    const ambos = alumnos.filter(a => conGrupo(a) && inscDe[a.id]).map(a =>
      datos(a) + '<br><small>' + inscDe[a.id].map(i => _vgEsc((i.materiaNombre || '-') + ' (' + (i.codigoGrupo || '-') + ')') +
        (i.codigoGrupo === a.codigoGrupo ? ' <strong>sale repetido</strong>' : '')).join('<br>') + '</small>');

    // Los 3 por reparar: qué materias de su grupo no tienen inscritas (dejarían de salir al quitarles el grupo)
    _vgReparar = await Promise.all(alumnos
      .filter(a => VG_QUITAR_GRUPO.includes(a.matricula) && a.tipoAlumno === 'especial' && conGrupo(a))
      .map(async a => {
        const pmSnap = await db.collection('profesorMaterias').where('codigoGrupo', '==', a.codigoGrupo).get();
        const inscritas = new Set((inscDe[a.id] || []).map(i => i.materiaId));
        const faltantes = await Promise.all(pmSnap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(pm => pm.carreraId === a.carreraId && pm.activa !== false && !inscritas.has(pm.materiaId))
          .map(async pm => {
            const cal = await db.collection('calificaciones').doc(a.id + '_' + pm.materiaId).get();
            const par = cal.exists ? cal.data().parciales || {} : {};
            pm._notas = [par.parcial1, par.parcial2, par.parcial3].map(n => n ?? '-').join(' / ');
            return pm;
          }));
        return { alumno: a, faltantes };
      }));

    // 2. Marcados especiales con grupo, sin materias especiales activas
    const marcados = alumnos.filter(a => a.tipoAlumno === 'especial' && conGrupo(a) && !inscDe[a.id]).map(datos);

    // 3. Posible segunda cuenta: mismo nombre y carrera, y al menos una es especial
    const norm = t => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const porNombre = {};
    alumnos.forEach(a => { const k = a.carreraId + '|' + norm(a.nombre); (porNombre[k] = porNombre[k] || []).push(a); });
    const pares = Object.values(porNombre).filter(g => g.length > 1 && g.some(a => a.tipoAlumno === 'especial'));
    const cuentas = await Promise.all(pares.map(async g => (await Promise.all(g.map(async a => {
      const cals = await db.collection('calificaciones').where('alumnoId', '==', a.id).get();
      return datos(a) + ' · ' + cals.size + ' materia(s) con calificación';
    }))).join('<br>')));

    const bloque = (titulo, filas) => '<h4 style="margin:16px 0 6px">' + titulo + ' (' + filas.length + ')</h4>' +
      (filas.length ? '<ul style="margin:0;padding-left:18px">' + filas.map(f => '<li style="margin-bottom:8px">' + f + '</li>').join('') + '</ul>' : '<p style="margin:0">Ninguno.</p>');
    _vgMostrar(
      '<h3 style="margin-top:0">Alumnos normales y especiales a la vez</h3>' +
      '<p>La lista es solo consulta.</p>' +
      bloque('Con grupo y con materias especiales activas', ambos) +
      bloque('Marcados como especiales pero con grupo', marcados) +
      bloque('Posible segunda cuenta de la misma persona', cuentas) +
      _vgHtmlReparar() +
      '<div style="text-align:right;margin-top:16px"><button onclick="_vgCerrar()">Cerrar</button></div>'
    );
  } catch (error) {
    _vgMostrar('<p>Error al revisar: ' + _vgEsc(error.message) + '</p><button onclick="_vgCerrar()">Cerrar</button>');
  }
}

function _vgHtmlReparar() {
  if (!_vgReparar.length) return '';
  return '<hr style="margin:20px 0"><h3 style="margin:0 0 6px">Quitar el grupo sobrante (' + _vgReparar.length + ')</h3>' +
    '<p style="margin:0 0 10px">Siguen como especiales, con sus materias inscritas y sus calificaciones intactas.</p>' +
    _vgReparar.map((r, i) =>
      '<div style="border:1px solid #ccc;border-radius:6px;padding:10px;margin-bottom:10px">' +
      '<strong>' + _vgEsc(r.alumno.nombre) + '</strong>: se le quita el grupo ' + _vgEsc(r.alumno.codigoGrupo) + '<br>' +
      (r.faltantes.length
        ? '<p style="margin:8px 0 4px">Materias de su grupo que NO tiene inscritas. Marca solo las que sí cursa, para inscribirlas:</p>' +
          r.faltantes.map((pm, j) =>
            '<label style="display:block;margin:4px 0"><input type="checkbox" id="vgF_' + i + '_' + j + '"> ' +
            _vgEsc((pm.materiaNombre || '-') + ' · ' + (pm.profesorNombre || 'sin profesor') + ' · parciales: ' + pm._notas) + '</label>').join('')
        : '<small>Tiene inscritas todas las materias de su grupo: no falta ninguna.</small>') +
      '</div>').join('') +
    '<button id="vgBtnReparar" onclick="_vgQuitarGrupo()" style="padding:10px 18px;background:#1b5e20;color:white;border:none;border-radius:6px;font-weight:700;cursor:pointer">Quitar grupo</button>';
}

async function _vgQuitarGrupo() {
  // Leer lo marcado antes de cambiar la ventana
  const plan = _vgReparar.map((r, i) => ({
    alumno: r.alumno,
    inscribir: r.faltantes.filter((pm, j) => document.getElementById('vgF_' + i + '_' + j).checked)
  }));
  const resumen = plan.map(p => '- ' + p.alumno.nombre + ': sin grupo' +
    (p.inscribir.length ? ', e inscribir ' + p.inscribir.map(m => m.materiaNombre).join(', ') : '')).join('\n');
  if (prompt('Se hará lo siguiente:\n\n' + resumen + '\n\nEscribe REPARAR para continuar:') !== 'REPARAR') return;

  document.getElementById('vgBtnReparar').disabled = true;
  const uid = (firebase.auth().currentUser || {}).uid || null;
  const ahora = firebase.firestore.FieldValue.serverTimestamp();
  const resultado = [];

  for (const { alumno, inscribir } of plan) {
    try {
      // Todo o nada por alumno
      await db.runTransaction(async tx => {
        const refAlumno = db.collection('usuarios').doc(alumno.id);
        const refConfig = db.collection('config').doc('periodo_' + alumno.carreraId);
        const [doc, config] = await Promise.all([tx.get(refAlumno), tx.get(refConfig)]);
        const d = doc.exists ? doc.data() : {};
        if (d.tipoAlumno !== 'especial' || d.codigoGrupo !== alumno.codigoGrupo) {
          throw new Error('sus datos cambiaron mientras tanto; vuelve a abrir Vigía');
        }
        const periodo = config.exists ? config.data().periodo : null;
        if (inscribir.length && !periodo) throw new Error('la carrera no tiene periodo configurado');

        tx.update(refAlumno, {
          codigoGrupo: null,
          grupoId: null,
          antesCodigoGrupo: d.codigoGrupo,
          antesGrupoId: d.grupoId || null,
          fechaConversionEspecial: ahora,
          conversionEspecialPor: uid
        });
        inscribir.forEach(pm => tx.set(db.collection('inscripcionesEspeciales').doc(), {
          alumnoId: alumno.id,
          alumnoNombre: d.nombre || '',
          alumnoMatricula: d.matricula || '',
          materiaId: pm.materiaId,
          materiaNombre: pm.materiaNombre || '',
          codigoGrupo: pm.codigoGrupo,
          profesorId: pm.profesorId || null,
          profesorNombre: pm.profesorNombre || '',
          profesorMateriaId: pm.id,
          carreraId: alumno.carreraId,
          periodo,
          activa: true,
          tipoInscripcion: 'especial',
          fechaInscripcion: ahora,
          inscritoPor: uid,
          inscriptorNombre: 'Vigía'
        }));
      });
      resultado.push(alumno.nombre + ': corregido' + (inscribir.length ? ' (' + inscribir.length + ' materia(s) inscrita(s))' : ''));
    } catch (error) {
      resultado.push(alumno.nombre + ': NO se cambió nada. ' + error.message);
    }
  }
  alert(resultado.join('\n'));
  accionVigia(); // volver a revisar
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
