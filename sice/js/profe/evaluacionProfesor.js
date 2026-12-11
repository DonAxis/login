// =============================================================================
// Evaluación Docente — vista del profesor ("Mi Evaluación")
// =============================================================================
// El profesor NO lee Firestore: pide sus resultados a la ventanilla evaluacion-docente
// con su sesión (token de Firebase). La ventanilla devuelve solo sumas por pregunta
// de "General" (todos los ciclos) y "Periodo actual", y nada si hay menos alumnos
// que el mínimo (config/evaluacionDocente.minAlumnos). Sin comentarios ni materias.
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
    <p class="evr-nota">Resultados anónimos de lo que contestaron tus alumnos (escala 1 a 5).
      Solo se muestran promedios, sin nombres de alumnos.</p>
    ${sinNada
      ? '<div class="evr-caja" style="text-align:center;color:#888">Aún no tienes evaluaciones.</div>'
      : `<div class="evp-par">
          ${evrBloque('General', `Todos tus ciclos y carreras · ${d.general.alumnos} alumnos`, d.general, d.min)}
          ${evrBloque('Periodo actual', ciclos ? `Ciclo ${ciclos} · ${d.actual.alumnos} alumnos` : 'Sin evaluaciones en el ciclo actual', d.actual, d.min)}
        </div>`}`;
}
