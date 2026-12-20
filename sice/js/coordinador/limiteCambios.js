// limiteCambios.js — Un solo cambio de calificación por parcial en cada materia y grupo
// Solo se carga en controlCoordinador.html (control escolar no tiene este límite).
//
// Cuenta como cambio: modificar o borrar un parcial (o examen final) YA capturado.
// No cuenta: capturar por primera vez, faltas, extraordinario ni ETS.
// Cada parcial tiene su propio cambio: no se juntan ni se pasan a otro parcial o materia.
// Al capturarse el siguiente parcial (o examen final) de algún alumno, el anterior se CIERRA
// aunque no se haya usado su cambio. Con un solo parcial no hay siguiente: nunca se cierra.
//
// Tampoco cuenta corregir lo que un alumno trae de un ciclo ANTERIOR (repite la materia):
// Cambiar Periodo no limpia calificaciones, así que llegan capturadas y el profesor no puede
// escribir encima. Solo aplica a especiales o reinscritos en el ciclo vigente: los que siguen
// en el grupo viejo sin reinscribir sí cuentan, para no abrir calificaciones ya cerradas.
//
// Los cambios usados se guardan en config/cambiosParcial_{carreraId}_{ciclo}_{materiaId}
//   { usos: [{ parcial, alumnoId, codigoGrupo, uid, fecha }],
//     previos: { alumnoId: ['parcial2', ...] } }  ← parciales viejos que aún no se corrigen
// en la misma transacción que la calificación. Al abrir otro ciclo el documento es otro,
// así que empieza en cero. Sin nombres ni calificaciones: config es de lectura pública.

const LIM_SIN_LIMITE = ['josue.munoz@ilb.edu.mx']; // coordinador general
const LIM_PARCIALES = ['parcial1', 'parcial2', 'parcial3'];

function esCoordinadorLimitado() {
  const user = firebase.auth().currentUser;
  return !LIM_SIN_LIMITE.includes(((user && user.email) || '').trim().toLowerCase());
}

const _limNorm = v => (v === null || v === undefined) ? '' : String(v);
const _limEsc = v => _limNorm(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function _limEtiqueta(parcial) {
  if (esMaestriaCoord) return 'Calificación';
  if (parcial === 'parcial3' && tieneExamenFinalCoord) return 'Examen Final';
  return 'Parcial ' + parcial.slice(-1);
}

// También se busca por alumno: así cambiar el código del grupo no regala otro cambio
function _limUsoDe(usos, parcial, codigoGrupo, alumnoIds) {
  return (usos || []).find(u => u.parcial === parcial &&
    (u.codigoGrupo === codigoGrupo || alumnoIds.includes(u.alumnoId))) || null;
}

// Ventana de alerta a pantalla completa. El botón tarda unos segundos en activarse
// para que el aviso se lea. Devuelve true si se aceptó.
function limModal({ titulo, html, aceptar = 'Entendido', cancelar = null, espera = 4, tranquilo = false }) {
  return new Promise(resolve => {
    const fondo = document.createElement('div');
    fondo.setAttribute('role', 'alertdialog');
    fondo.setAttribute('aria-modal', 'true');
    fondo.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto;';
    fondo.innerHTML = `
      <div style="background:white;max-width:560px;width:100%;margin:auto;border-radius:12px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,0.3);">
        <div style="background:${tranquilo ? '#eceff1' : '#d50000'};color:${tranquilo ? '#263238' : 'white'};padding:18px 20px;text-align:center;">
          <div style="font-size:1.4rem;font-weight:800;">${titulo}</div>
        </div>
        <div style="padding:20px;font-size:1.15rem;line-height:1.5;color:#222;">${html}</div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;padding:0 20px 20px;">
          ${cancelar ? `<button data-r="no" style="flex:1;min-width:180px;padding:14px;background:#eee;color:#222;border:2px solid #999;border-radius:8px;font-size:1.05rem;font-weight:700;cursor:pointer;">${cancelar}</button>` : ''}
          <button data-r="si" disabled style="flex:1;min-width:180px;padding:14px;background:#455a64;color:white;border:none;border-radius:8px;font-size:1.05rem;font-weight:700;cursor:pointer;opacity:0.5;"></button>
        </div>
      </div>`;
    const btnSi = fondo.querySelector('[data-r="si"]');
    const btnNo = fondo.querySelector('[data-r="no"]');
    let resta = espera;
    const pintar = () => {
      btnSi.textContent = resta > 0 ? `${aceptar} (${resta})` : aceptar;
      btnSi.disabled = resta > 0;
      btnSi.style.opacity = resta > 0 ? '0.5' : '1';
    };
    const reloj = setInterval(() => { resta--; pintar(); if (resta <= 0) clearInterval(reloj); }, 1000);
    const cerrar = r => { clearInterval(reloj); fondo.remove(); resolve(r); };
    btnSi.onclick = () => cerrar(true);
    if (btnNo) btnNo.onclick = () => cerrar(false);
    pintar();
    document.body.appendChild(fondo);
    if (btnNo) btnNo.focus();
  });
}

// Parciales capturados que vienen de un ciclo anterior. datos = doc de calificaciones
function _limPreviosDe(alumno, datos, previosGuardados, ctx) {
  const reinscrito = alumno.tipoInscripcion === 'especial' ||
    (!!alumno.periodoActualCiclo && alumno.periodoActualCiclo === ctx.ciclo);
  if (!reinscrito) return [];
  const f = datos.fechaActualizacion;
  const esViejo = !!(f && f.toMillis && ctx.fechaCambio && f.toMillis() < ctx.fechaCambio);
  const marcados = (previosGuardados || {})[alumno.id] || [];
  return LIM_PARCIALES.filter(p =>
    _limNorm((datos.parciales || {})[p]) !== '' && (esViejo || marcados.includes(p)));
}

// Lo capturado de un alumno que cuenta para el límite. vigente = documento de este ciclo
function _limFila(alumno, datos, previosGuardados, ctx) {
  const previos = _limPreviosDe(alumno, datos, previosGuardados, ctx);
  const f = datos.fechaActualizacion;
  return {
    id: alumno.id,
    cuenta: LIM_PARCIALES.filter(p => _limNorm((datos.parciales || {})[p]) !== '' && !previos.includes(p)),
    vigente: !(f && f.toMillis && ctx.fechaCambio && f.toMillis() < ctx.fechaCambio)
  };
}

// true si ya se capturó un parcial posterior en el grupo. Las calificaciones de un ciclo
// anterior (alumno sin reinscribir) solo cierran los parciales de ese mismo alumno.
function _limCerrado(parcial, alumnoId, filas, usos, codigoGrupo) {
  const ids = filas.map(f => f.id);
  return LIM_PARCIALES.slice(LIM_PARCIALES.indexOf(parcial) + 1).some(sig =>
    _limUsoDe(usos, sig, codigoGrupo, ids) ||
    filas.some(f => f.cuenta.includes(sig) && (f.vigente || f.id === alumnoId)));
}

// true si modificar ese parcial gasta el cambio (ya capturado y de este ciclo)
function limCuenta(alumno, parcial) {
  return _limNorm(alumno.calificaciones[parcial]) !== '' && !(alumno._limPrevios || []).includes(parcial);
}

function _limSelects(parcial) {
  return alumnosCalifMateria
    .map((alumno, i) => ({ alumno, sel: document.getElementById(`calif_${i}_${parcial}`) }))
    .filter(x => x.sel);
}

function _limBloquear(sel, motivo) {
  sel.disabled = true;
  sel.title = motivo;
  sel.style.background = '#eeeeee';
  sel.style.color = '#777';
  sel.style.cursor = 'not-allowed';
}

function _limDesbloquear(sel) {
  sel.disabled = false;
  sel.title = '';
  sel.style.background = '';
  sel.style.color = '';
  sel.style.cursor = '';
}

// La llama generarTablaCalificaciones al terminar de pintar la tabla
async function limPrepararTabla() {
  const asig = asignacionCalifActual;
  alumnosCalifMateria.forEach(a => { a._limPrevios = []; });
  // Valor con que se pintó cada lista: solo se guarda lo que el coordinador mueva
  LIM_PARCIALES.forEach(p => _limSelects(p).forEach(({ sel }) => { sel.dataset.original = sel.value; }));
  if (!esCoordinadorLimitado()) return;

  const capturado = ({ alumno }, p) => _limNorm(alumno.calificaciones[p]) !== '';
  LIM_PARCIALES.forEach(p => _limSelects(p).forEach(x => {
    if (capturado(x, p)) _limBloquear(x.sel, 'Comprobando cambios disponibles...');
  }));

  const aviso = document.createElement('div');
  aviso.style.cssText = 'margin-bottom:14px;';
  aviso.textContent = 'Comprobando cambios disponibles...';
  document.getElementById('tablaCalificacionesCoord').prepend(aviso);

  try {
    const ctx = await limContexto(asig);
    const doc = await ctx.ref.get();
    const { usos = [], previos = {} } = doc.exists ? doc.data() : {};
    if (!aviso.isConnected) return; // ya se abrió otra materia

    const ids = alumnosCalifMateria.map(a => a.id);
    const filas = alumnosCalifMateria.map(a =>
      _limFila(a, { parciales: a.calificaciones, fechaActualizacion: a.fechaActualizacion }, previos, ctx));
    const cajas = [];
    alumnosCalifMateria.forEach(a => {
      a._limPrevios = _limPreviosDe(a, { parciales: a.calificaciones, fechaActualizacion: a.fechaActualizacion }, previos, ctx);
    });
    const repiten = alumnosCalifMateria.filter(a => a._limPrevios.length);
    if (repiten.length) {
      cajas.push(`<div style="background:#e3f2fd;color:#0d47a1;border:2px solid #1565c0;padding:10px 16px;border-radius:8px;margin-bottom:8px;">
        <strong>Con calificaciones de un ciclo anterior (repiten la materia):</strong> ${repiten.map(a => _limEsc(a.nombre)).join(', ')}.<br>
        Quitarlas o corregirlas no gasta el cambio. Déjalas en "-" para que el profesor pueda capturar.
      </div>`);
    }
    for (const p of LIM_PARCIALES) {
      const todos = _limSelects(p);
      todos.forEach(x => {
        if (x.alumno._limPrevios.includes(p)) {
          _limDesbloquear(x.sel);
          x.sel.style.borderColor = '#1565c0';
          x.sel.title = 'Calificación de un ciclo anterior';
        }
      });
      const selects = todos.filter(x => limCuenta(x.alumno, p));
      if (!selects.length) continue; // nada capturado: nada que limitar
      const uso = _limUsoDe(usos, p, asig.codigoGrupo, ids);
      if (uso) {
        selects.forEach(x => _limBloquear(x.sel, 'El único cambio de este parcial ya se usó'));
        const alumno = alumnosCalifMateria.find(a => a.id === uso.alumnoId);
        const quien = await _limNombre(uso.uid);
        cajas.push(`<div style="background:#d50000;color:white;padding:12px 16px;border-radius:8px;margin-bottom:8px;font-size:1.05rem;">
          <strong>${_limEtiqueta(p)}: CAMBIO YA USADO. No se puede modificar.</strong><br>
          Para más de una corrección, el profesor debe acudir con el coordinador Josué Muñoz.<br>
          <span style="font-size:0.92rem;">Alumno: ${_limEsc(alumno ? alumno.nombre : 'ya no está en el grupo')} · Lo hizo: ${_limEsc(quien)} · ${new Date(uso.fecha).toLocaleString('es-MX')}</span>
        </div>`);
        continue;
      }
      const cerrados = selects.filter(x => _limCerrado(p, x.alumno.id, filas, usos, asig.codigoGrupo));
      cerrados.forEach(x => _limBloquear(x.sel, 'Parcial cerrado: ya se capturó el siguiente'));
      if (cerrados.length === selects.length) {
        cajas.push(`<div style="background:#eceff1;color:#263238;border:2px solid #90a4ae;padding:10px 16px;border-radius:8px;margin-bottom:8px;font-size:1.05rem;">
          <strong>${_limEtiqueta(p)}: CERRADO.</strong> Ya se capturó el siguiente parcial.<br>
          Para corregirlo, el profesor debe acudir con el coordinador Josué Muñoz.
        </div>`);
      } else {
        const siguiente = esMaestriaCoord ? null : LIM_PARCIALES[LIM_PARCIALES.indexOf(p) + 1];
        selects.filter(x => !cerrados.includes(x)).forEach(x => {
          _limDesbloquear(x.sel);
          x.sel.addEventListener('change', () => _limAlCambiar(p, x));
        });
        cajas.push(`<div style="background:#fff3cd;color:#5f4300;border:2px solid #ff9800;padding:10px 16px;border-radius:8px;margin-bottom:8px;font-size:1.05rem;">
          <strong>${_limEtiqueta(p)}: queda 1 solo cambio</strong> (un alumno, una vez).${siguiente ? ` Se cierra cuando se capture el ${_limEtiqueta(siguiente)}.` : ''}
        </div>`);
      }
    }
    if (!aviso.isConnected) return;
    aviso.innerHTML = cajas.join('');
  } catch (e) {
    console.error('limiteCambios:', e);
    aviso.innerHTML = '<div style="background:#d50000;color:white;padding:12px 16px;border-radius:8px;"><strong>No se pudo comprobar si hay cambios disponibles.</strong> Las calificaciones ya capturadas quedan bloqueadas. Revisa tu conexión y vuelve a abrir la materia.</div>';
  }
}

async function limContexto(asig) {
  const cfg = await db.collection('config').doc(`periodo_${asig.carreraId}`).get();
  const datos = cfg.exists ? cfg.data() : {};
  const ciclo = datos.periodo || 'sin-ciclo';
  return {
    ciclo,
    fechaCambio: datos.fechaCambio && datos.fechaCambio.toMillis ? datos.fechaCambio.toMillis() : null,
    ref: db.collection('config').doc(`cambiosParcial_${asig.carreraId}_${ciclo}_${asig.materiaId}`)
  };
}

async function _limNombre(uid) {
  if (uid === usuarioActual.uid) return 'tú';
  try {
    const d = await db.collection('usuarios').doc(uid).get();
    return (d.exists && d.data().nombre) || 'otro coordinador';
  } catch (_) {
    return 'otro coordinador';
  }
}

// Alerta en el momento en que se mueve la segunda calificación del mismo parcial
function _limAlCambiar(parcial, actual) {
  if (actual.sel.value === actual.sel.dataset.original) return;
  const otro = _limSelects(parcial).find(({ alumno, sel }) =>
    alumno !== actual.alumno &&
    limCuenta(alumno, parcial) &&
    sel.value !== sel.dataset.original);
  if (!otro) return;
  actual.sel.value = actual.sel.dataset.original;
  limModal({
    titulo: 'Para más de una corrección, el profesor debe acudir con el coordinador Josué Muñoz',
    html: `<p style="margin:0 0 12px;">En <strong>${_limEtiqueta(parcial)}</strong> ya moviste la calificación de:</p>
      <p style="margin:0 0 12px;font-size:1.3rem;font-weight:800;text-align:center;">${_limEsc(otro.alumno.nombre)}</p>
      <p style="margin:0;">La calificación de <strong>${_limEsc(actual.alumno.nombre)}</strong> <strong style="color:#d50000;">NO se cambió</strong>. Si es a quien querías corregir, primero regresa la otra a como estaba.</p>`
  });
}

// Confirmación previa al guardado. cambios: [{ parcial, alumno, de, a }]
function limConfirmar(cambios) {
  if (!cambios.length || !esCoordinadorLimitado()) {
    return Promise.resolve(confirm('¿Guardar las calificaciones y faltas de los alumnos?'));
  }
  return limModal({
    titulo: 'VAS A USAR EL ÚNICO CAMBIO',
    html: cambios.map(c => `
      <div style="background:#f5f5f5;border:1px solid #ccc;border-radius:8px;padding:12px;margin-bottom:12px;text-align:center;">
        <div>${_limEtiqueta(c.parcial)}</div>
        <div style="font-size:1.25rem;font-weight:800;">${_limEsc(c.alumno.nombre)}</div>
        <div style="font-size:1.8rem;font-weight:800;">${_limEsc(c.de)} → ${_limEsc(c.a || 'sin calificación')}</div>
      </div>`).join('') +
      `<p style="margin:0;"><strong>Después de guardar no podrás corregirlo</strong> ni cambiar a otro alumno de esta materia en ese parcial.</p>`,
    aceptar: 'Sí, usar el cambio',
    cancelar: 'No, regresar',
    tranquilo: true
  });
}

// Dentro de la transacción: valida el límite y devuelve los usos que hay que guardar.
// cambios: [{ parcial, alumnoId }] comparados contra lo que hay en Firestore en ese instante.
// filas: _limFila de cada alumno del grupo, con esos mismos datos.
function limValidar(usos, cambios, asig, filas) {
  const alumnoIds = filas.map(f => f.id);
  const nuevos = [];
  for (const p of LIM_PARCIALES) {
    const delParcial = cambios.filter(c => c.parcial === p);
    if (!delParcial.length) continue;
    if (_limUsoDe(usos, p, asig.codigoGrupo, alumnoIds)) {
      throw _limError('EL CAMBIO YA SE USÓ', `El único cambio de <strong>${_limEtiqueta(p)}</strong> en esta materia ya se usó. Para más de una corrección, el profesor debe acudir con el coordinador Josué Muñoz.`);
    }
    if (delParcial.some(c => _limCerrado(p, c.alumnoId, filas, usos, asig.codigoGrupo))) {
      throw _limError('PARCIAL CERRADO', `<strong>${_limEtiqueta(p)}</strong> ya no se puede modificar porque ya se capturó el siguiente parcial. Para corregirlo, el profesor debe acudir con el coordinador Josué Muñoz.`);
    }
    if (delParcial.length > 1) {
      throw _limError('Para más de una corrección, el profesor debe acudir con el coordinador Josué Muñoz', `Intentaste cambiar a <strong>${delParcial.length} alumnos</strong> en <strong>${_limEtiqueta(p)}</strong>.`);
    }
    nuevos.push({
      parcial: p,
      alumnoId: delParcial[0].alumnoId,
      codigoGrupo: asig.codigoGrupo || null,
      uid: usuarioActual.uid,
      fecha: new Date().toISOString()
    });
  }
  return nuevos;
}

function _limError(titulo, html) {
  const e = new Error(titulo);
  e.limTitulo = titulo;
  e.limHtml = html;
  return e;
}
