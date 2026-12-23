// Vigía — herramienta de mantenimiento puntual (panel admin, cuenta superadmin).
// `accionVigia()` ejecuta la tarea activa.
//
// Tarea activa (2026-12-23): lista de alumnos normales y especiales a la vez. SOLO LECTURA.
// Tareas anteriores: ver el historial de git.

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
      '<p>Solo consulta: no se modificó nada.</p>' +
      bloque('Con grupo y con materias especiales activas', ambos) +
      bloque('Marcados como especiales pero con grupo', marcados) +
      bloque('Posible segunda cuenta de la misma persona', cuentas) +
      '<div style="text-align:right;margin-top:16px"><button onclick="_vgCerrar()">Cerrar</button></div>'
    );
  } catch (error) {
    _vgMostrar('<p>Error al revisar: ' + _vgEsc(error.message) + '</p><button onclick="_vgCerrar()">Cerrar</button>');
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
