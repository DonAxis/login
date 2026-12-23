// =============================================================================
// Evaluación Docente — vista del profesor ("Mi Evaluación")
// =============================================================================
// El profesor NO lee Firestore: pide sus resultados a la ventanilla evaluacion-docente
// con su sesión (token de Firebase). La ventanilla devuelve solo sumas por pregunta
// de "General" (todos los ciclos) y "Periodo actual", y nada si hay menos alumnos
// que el mínimo (config/evaluacionDocente.minAlumnos). Sin materias. Comentarios: apagados
// salvo config/evaluacionDocente.comentariosProfesor (ver _evpComentarios al final).
// Dibujo compartido: /evaluacion/resultados.js · preguntas: /evaluacion/preguntas.js
// =============================================================================

const URL_EVALUACION_DOCENTE = 'https://evaluacion-docente-1094486519116.northamerica-south1.run.app';
// Una sola consulta por carga de página: volver a abrir la sección usa lo que ya está
// en memoria (cada consulta lee todas las evaluaciones del profesor). Sin botón
// "Actualizar"; solo "Reintentar" si falló. Recargar la página vuelve a consultar.
let _evpDatos = null;

function _evpMostrarSeccion() {
  ['menuMaterias', 'seccionMaterias', 'seccionCalificaciones', 'seccionConfiguracion', 'seccionReportes']
    .forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
  document.getElementById('seccionMiEvaluacion').style.display = 'block';
  document.getElementById('btnVolverMenu').style.display = 'inline-block';
  window.scrollTo(0, 0);
}

async function verMiEvaluacion(forzar = false) {
  _evpMostrarSeccion();
  evrEstilos();
  if (!document.getElementById('evpEstilos')) {
    const st = document.createElement('style');
    st.id = 'evpEstilos';
    // Monitor: General y Periodo actual lado a lado; celular: uno debajo del otro
    st.textContent = `@media (min-width: 900px) {
      .evp-par { display:grid; grid-template-columns:1fr 1fr; gap:16px; align-items:start; }
      .evp-par .evr-caja { margin-bottom:0; }
    }`;
    document.head.appendChild(st);
  }
  const cont = document.getElementById('contenidoMiEvaluacion');
  if (_evpDatos && !forzar) return _evpPintar(cont, _evpDatos);

  cont.innerHTML = '<div class="evr-caja" style="text-align:center;color:#888">Cargando tus resultados...</div>';
  try {
    const usuario = firebase.auth().currentUser;
    if (!usuario) throw new Error('sin sesión');
    const idToken = await usuario.getIdToken();
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 25000);
    const r = await fetch(URL_EVALUACION_DOCENTE, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ accion: 'profesor', idToken }),
      signal: control.signal
    }).finally(() => clearTimeout(limite));
    const datos = await r.json();
    if (datos.estado !== 'ok') throw new Error(datos.estado || 'error');
    _evpDatos = datos;
    _evpPintar(cont, datos);
  } catch (e) {
    console.error('Mi evaluación:', e);
    cont.innerHTML = `<div class="evr-caja" style="text-align:center">
      <p style="color:#c62828">No se pudieron cargar tus resultados. Intenta de nuevo.</p>
      <button class="evr-btn" onclick="verMiEvaluacion(true)">Reintentar</button></div>`;
  }
}

function _evpPintar(cont, d) {
  const ciclos = (d.ciclos || []).join(', ');
  const sinNada = (d.general.alumnos || 0) === 0;
  cont.innerHTML = `
    <div id="evpMedallas"></div>
    <p class="evr-nota">Resultados anónimos de lo que contestaron tus alumnos (escala 1 a 5).
      Solo se muestran promedios, sin nombres de alumnos.</p>
    ${sinNada
      ? '<div class="evr-caja" style="text-align:center;color:#888">Aún no tienes evaluaciones.</div>'
      : `<div class="evp-par">
          ${evrBloque('General', `Todos tus ciclos y carreras · ${d.general.alumnos} alumnos`, d.general, d.min)}
          ${evrBloque('Periodo actual', ciclos ? `Ciclo ${ciclos} · ${d.actual.alumnos} alumnos` : 'Sin evaluaciones en el ciclo actual', d.actual, d.min)}
        </div>`}
    ${_evpComentarios(d)}`;
  _evpMedallas();
}

// ── MEDALLAS TOP 10 (2026-12-23, pendiente de autorización) ──
// APAGADO: solo aparecen si en Firestore config/topProfesores existe visibleProfesores = true
// (tipo booleano). El profesor ve únicamente las suyas.
async function _evpMedallas() {
  const usuario = firebase.auth().currentUser;
  const datos = await medCargar();
  const cont = document.getElementById('evpMedallas');
  if (!cont || !usuario || datos.visibleProfesores !== true) return;
  const mias = medDeProfesor(datos, usuario.uid);
  if (mias.length) cont.innerHTML = `<div class="evr-caja"><h3>Tus medallas</h3>
      <div style="display:flex;flex-wrap:wrap;gap:12px 22px">${mias.map(m => medInsignia(m)).join('')}</div></div>`;
}

// ── COMENTARIOS DE LOS ALUMNOS (2026-12-16, pendiente de aprobación) ──
// Esta sección SOLO aparece si la ventanilla manda "comentarios", y la ventanilla solo los
// manda si en Firestore config/evaluacionDocente existe comentariosProfesor = 'cerrados'
// (solo ciclos ya cerrados) o 'todos'. Sin ese campo → no se muestra nada (estado actual).
// Los comentarios llegan sueltos y mezclados: sin materia, grupo, ciclo ni fecha (anónimos).
function _evpComentarios(d) {
  if (!Array.isArray(d.comentarios)) return '';            // apagado
  const alcance = d.comentariosModo === 'todos'
    ? 'De todos tus ciclos, incluido el actual.'
    : 'Solo de ciclos ya cerrados; los del ciclo actual aparecen cuando éste termine.';
  const lista = d.comentarios.length
    ? d.comentarios.map(c => `<div style="background:#fafafa;border-left:4px solid #6A2135;border-radius:8px;padding:10px 12px;margin-top:8px;white-space:pre-wrap">${evrEsc(c)}</div>`).join('')
    : '<p class="evr-pocas">Todavía no tienes comentarios.</p>';
  return `<div class="evr-caja" style="margin-top:16px">
      <h3>Comentarios de tus alumnos</h3>
      <small class="evr-sub">Anónimos y en orden aleatorio, sin materia ni grupo. ${alcance}</small>
      ${lista}
    </div>`;
}
