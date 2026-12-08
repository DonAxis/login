// =============================================================================
// Evaluación docente — página del alumno (ilbcontrol.mx/evaluacion/)
// =============================================================================
// - No usa Firebase: todo pasa por la ventanilla evaluacion-docente (Cloud Run).
// - Orden "por pregunta": cada pantalla es UNA pregunta con todos sus profesores.
// - El avance se guarda en este celular (localStorage) por DIAS_BORRADOR días.
//   Nunca se guarda el correo; el borrador se borra al enviar.
// - Modo de prueba sin servidor: abrir con ?demo=1 (datos inventados, no envía nada).
// =============================================================================

const URL_EVALUACION = 'https://evaluacion-docente-1094486519116.northamerica-south1.run.app';
const DIAS_BORRADOR = 7;
const SEG_POR_RESPUESTA = 4;           // para estimar el tiempo restante
const MAX_COMENTARIO = 600;            // igual que en la ventanilla
const MODO_DEMO = new URLSearchParams(location.search).has('demo');

// Preguntas en una sola lista, recordando a qué dimensión pertenecen
const PREGUNTAS = [];
INSTRUMENTO.dimensiones.forEach((d, di) => d.preguntas.forEach(texto => PREGUNTAS.push({ di, texto })));
const N = PREGUNTAS.length;

const estado = {
  matricula: '', email: '', nombre: '', ciclo: '',
  pares: [],          // [{ clave, profesor, materia }]
  resp: {},           // clave → [N valores | null]
  coment: {},         // clave → texto
  paso: 0
};
let pasos = [];

const $ = id => document.getElementById(id);
const app = $('app');

// ── Utilidades ──
function esc(t) {
  return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let _avisoTimer = null;
function avisar(texto) {
  const el = $('aviso');
  el.textContent = texto;
  el.classList.add('visible');
  clearTimeout(_avisoTimer);
  _avisoTimer = setTimeout(() => el.classList.remove('visible'), 2600);
}

async function llamarVentanilla(cuerpo) {
  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 25000);
  try {
    const r = await fetch(URL_EVALUACION, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' }, // texto plano = sin petición previa de permiso
      body: JSON.stringify(cuerpo),
      signal: control.signal
    });
    const datos = await r.json().catch(() => null);
    if (!datos || !datos.estado) throw new Error('Respuesta inválida (' + r.status + ')');
    return datos;
  } finally {
    clearTimeout(limite);
  }
}

// ── Borrador local ──
const claveBorrador = () => `evalDocente_${estado.ciclo}_${estado.matricula}`;
const TTL_BORRADOR = DIAS_BORRADOR * 24 * 60 * 60 * 1000;

function limpiarBorradoresViejos() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('evalDocente_')) continue;
      const b = JSON.parse(localStorage.getItem(k) || '{}');
      if (!b.t || Date.now() - b.t > TTL_BORRADOR) localStorage.removeItem(k);
    }
  } catch (e) { /* almacenamiento no disponible: se continúa sin borrador */ }
}

let _guardadoTimer = null;
function guardarBorrador() {
  if (MODO_DEMO) return mostrarGuardado();
  try {
    localStorage.setItem(claveBorrador(), JSON.stringify({
      resp: estado.resp, coment: estado.coment, paso: estado.paso, t: Date.now()
    }));
    mostrarGuardado();
  } catch (e) { /* sin espacio o modo privado: no bloquea al alumno */ }
}
function mostrarGuardado() {
  const el = $('barraGuardado');
  el.classList.add('visible');
  clearTimeout(_guardadoTimer);
  _guardadoTimer = setTimeout(() => el.classList.remove('visible'), 1400);
}

function recuperarBorrador() {
  if (MODO_DEMO) return false;
  try {
    const b = JSON.parse(localStorage.getItem(claveBorrador()) || 'null');
    if (!b || !b.t || Date.now() - b.t > TTL_BORRADOR) return false;
    let alguna = false;
    estado.pares.forEach(p => {
      const r = b.resp && b.resp[p.clave];
      if (Array.isArray(r) && r.length === N) {
        estado.resp[p.clave] = r.map(v => (Number.isInteger(v) && v >= 0 && v <= 5) ? v : null);
        if (estado.resp[p.clave].some(v => v !== null)) alguna = true;
      }
      if (b.coment && typeof b.coment[p.clave] === 'string') estado.coment[p.clave] = b.coment[p.clave];
    });
    if (alguna && Number.isInteger(b.paso)) estado.paso = Math.max(0, Math.min(b.paso, pasos.length - 1));
    return alguna;
  } catch (e) { return false; }
}

// ── Pasos del cuestionario ──
function construirPasos() {
  pasos = [{ tipo: 'intro' }];
  let i = 0;
  INSTRUMENTO.dimensiones.forEach((d, di) => {
    pasos.push({ tipo: 'nivel', di });
    d.preguntas.forEach(() => pasos.push({ tipo: 'pregunta', i: i++ }));
  });
  pasos.push({ tipo: 'comentarios' }, { tipo: 'enviar' });
}

function contestadas() {
  let n = 0;
  estado.pares.forEach(p => estado.resp[p.clave].forEach(v => { if (v !== null) n++; }));
  return n;
}
const totalRespuestas = () => estado.pares.length * N;
const faltanEnPregunta = i => estado.pares.filter(p => estado.resp[p.clave][i] === null);

function minutosRestantes() {
  return Math.max(1, Math.ceil((totalRespuestas() - contestadas()) * SEG_POR_RESPUESTA / 60));
}

// ── Navegación (el botón "atrás" del celular también funciona) ──
function irA(n, { historial = true } = {}) {
  estado.paso = Math.max(0, Math.min(n, pasos.length - 1));
  if (historial) history.pushState({ paso: estado.paso }, '');
  guardarBorrador();
  pintar();
  window.scrollTo(0, 0);
}

window.addEventListener('popstate', e => {
  if (!pasos.length) return;
  const st = e.state;
  if (st && Number.isInteger(st.paso) && st.paso >= 0) irA(st.paso, { historial: false });
  else pantallaLogin(); // regresó antes del cuestionario; el avance queda guardado
});

// ── Barra superior / pie ──
function modoCuestionario(activo) {
  $('barra').hidden = !activo;
  $('pie').hidden = !activo;
  document.body.classList.toggle('en-cuestionario', activo);
}

function actualizarBarra() {
  const p = pasos[estado.paso];
  const di = p.tipo === 'pregunta' ? PREGUNTAS[p.i].di : (p.tipo === 'nivel' ? p.di : null);
  $('barraNivel').textContent = di !== null
    ? `Nivel ${di + 1}/${INSTRUMENTO.dimensiones.length} · ${INSTRUMENTO.dimensiones[di].nombre}`
    : (p.tipo === 'intro' ? 'Evaluación docente' : (p.tipo === 'comentarios' ? 'Comentarios' : 'Enviar'));
  $('barraPregunta').textContent = p.tipo === 'pregunta' ? `Pregunta ${p.i + 1} de ${N}` : '';
  const pct = totalRespuestas() ? Math.round(contestadas() * 100 / totalRespuestas()) : 0;
  $('progresoRelleno').style.width = pct + '%';
  $('barraTiempo').textContent = pct >= 100 ? '¡Completo!' : `${pct}% · ≈ ${minutosRestantes()} min`;
}

function configurarPie({ atras = true, texto = 'Siguiente ›', listo = false } = {}) {
  const a = $('btnAtras'), s = $('btnSiguiente');
  a.style.visibility = atras ? 'visible' : 'hidden';
  s.textContent = texto;
  s.disabled = false;
  s.classList.toggle('listo', listo);
}

$('btnAtras').addEventListener('click', () => history.back());
$('btnSiguiente').addEventListener('click', () => {
  const p = pasos[estado.paso];
  if (p.tipo === 'pregunta') {
    const faltan = faltanEnPregunta(p.i);
    if (faltan.length) return señalarFaltantes(faltan);
  }
  if (p.tipo === 'enviar') return enviar();
  irA(estado.paso + 1);
});

// ── Pantallas ──
function pintar() {
  const p = pasos[estado.paso];
  modoCuestionario(true);
  if (p.tipo === 'intro') pantallaIntro();
  else if (p.tipo === 'nivel') pantallaNivel(p.di);
  else if (p.tipo === 'pregunta') pantallaPregunta(p.i);
  else if (p.tipo === 'comentarios') pantallaComentarios();
  else if (p.tipo === 'enviar') pantallaEnviar();
  actualizarBarra();
}

function pantallaLogin(mensajeError = '') {
  modoCuestionario(false);
  app.innerHTML = `
    <section class="portada">
      <div class="portada-icono">📋</div>
      <h1>Evaluación Docente</h1>
      <p>Tu opinión ayuda a mejorar las clases del próximo ciclo.</p>
    </section>

    <div class="anonimo">
      <span class="anonimo-icono">🔒</span>
      <div><strong>Es anónima.</strong> Pedimos tu matrícula solo para mostrarte tus profesores
      y evitar que alguien evalúe dos veces. Tus respuestas se guardan <strong>sin tu nombre
      ni tu matrícula</strong>: nadie puede saber qué contestaste.</div>
    </div>

    <form id="formLogin" class="tarjeta" novalidate>
      <div class="campo">
        <label for="inMatricula">Matrícula</label>
        <input id="inMatricula" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" required value="${esc(estado.matricula)}">
      </div>
      <div class="campo">
        <label for="inEmail">Correo</label>
        <input id="inEmail" type="email" autocomplete="email" required value="${esc(estado.email)}">
        <small>Los mismos datos con los que consultas tu boleta.</small>
      </div>
      <button id="btnEntrar" class="btn btn-pri btn-bloque" type="submit">Comenzar</button>
      <p id="errLogin" class="error-txt">${esc(mensajeError)}</p>
    </form>
    ${MODO_DEMO ? '<p class="cargando" style="padding:0">Modo de prueba: escribe cualquier dato.</p>' : ''}
  `;
  $('formLogin').addEventListener('submit', entrar);
}

async function entrar(ev) {
  ev.preventDefault();
  const matricula = $('inMatricula').value.trim();
  const email = $('inEmail').value.trim().toLowerCase();
  const err = $('errLogin');
  if (!matricula || !email) { err.textContent = 'Escribe tu matrícula y tu correo.'; return; }

  const btn = $('btnEntrar');
  btn.disabled = true;
  btn.textContent = 'Buscando tus profesores...';
  err.textContent = '';

  let r;
  try {
    r = MODO_DEMO ? datosDemo() : await llamarVentanilla({ accion: 'materias', matricula, email });
  } catch (e) {
    console.warn('Ventanilla:', e.message);
    r = { estado: 'sin_conexion' };
  }

  estado.matricula = matricula;
  estado.email = email;

  if (r.estado === 'ok') {
    estado.nombre = r.nombre || '';
    estado.ciclo = r.ciclo || '';
    estado.pares = r.pares || [];
    estado.resp = {};
    estado.coment = {};
    estado.pares.forEach(p => { estado.resp[p.clave] = Array(N).fill(null); estado.coment[p.clave] = ''; });
    estado.paso = 0;
    construirPasos();
    const recuperado = recuperarBorrador();
    history.replaceState({ paso: -1 }, '');
    irA(estado.paso);
    if (recuperado) avisar('Recuperamos tu avance 👍');
    return;
  }

  if (r.estado === 'ya_evaluo') return pantallaFinal({ yaEvaluo: true, ciclo: r.ciclo });

  const mensajes = {
    no_encontrado: 'No encontramos un alumno con esa matrícula y correo. Verifica tus datos.',
    datos_invalidos: 'Revisa que tu matrícula y correo estén bien escritos.',
    inactivo: 'No estás inscrito en el periodo actual.',
    sin_materias: 'Aún no tienes materias con profesor asignado en este ciclo.',
    cerrada: 'La evaluación no está abierta en este momento.',
    sin_conexion: 'No pudimos conectar. Revisa tu internet e intenta de nuevo.'
  };
  btn.disabled = false;
  btn.textContent = 'Comenzar';
  err.textContent = mensajes[r.estado] || 'Ocurrió un error. Intenta de nuevo en unos minutos.';
}

function pantallaIntro() {
  const n = estado.pares.length;
  const lista = estado.pares.map(p =>
    `<li><strong>${esc(p.profesor)}</strong><small>${esc(p.materia)}</small></li>`).join('');
  app.innerHTML = `
    <div class="tarjeta">
      <h2>${estado.nombre ? '¡Hola, ' + esc(estado.nombre) + '!' : '¡Hola!'}</h2>
      <p>Vas a evaluar a tus profesores del ciclo <strong>${esc(estado.ciclo)}</strong>.
      En cada pantalla verás <strong>una pregunta</strong> y a todos tus profesores debajo:
      solo toca un número para cada uno.</p>
      <div class="datos-rapidos">
        <div><strong>${n}</strong><span>${n === 1 ? 'materia' : 'materias'}</span></div>
        <div><strong>${N}</strong><span>preguntas</span></div>
        <div><strong>≈${minutosRestantes()}</strong><span>minutos</span></div>
      </div>
    </div>

    <div class="tarjeta">
      <h2>Cómo contestar</h2>
      <p><strong style="color:var(--e1)">1</strong> = Totalmente en desacuerdo ·
         <strong style="color:var(--e5)">5</strong> = Totalmente de acuerdo.</p>
      <p><strong>N/A</strong> = No aplica (por ejemplo, si esa situación nunca ocurrió).</p>
      <p>Tu avance se guarda solo en este celular. Si sales, vuelve a esta página con tus datos
      y continúa donde te quedaste (durante ${DIAS_BORRADOR} días).</p>
    </div>

    <div class="tarjeta">
      <h2>Tus profesores</h2>
      <ul class="lista-prof">${lista}</ul>
    </div>
  `;
  configurarPie({ atras: false, texto: contestadas() ? 'Continuar ›' : 'Comenzar ›', listo: true });
}

function medallasHTML(actual) {
  return `<div class="medallas">${INSTRUMENTO.dimensiones.map((d, di) =>
    `<span class="medalla ${di < actual ? 'ganada' : (di === actual ? 'actual' : '')}" title="${esc(d.nombre)}">${d.icono}</span>`
  ).join('')}</div>`;
}

function pantallaNivel(di) {
  const d = INSTRUMENTO.dimensiones[di];
  const total = INSTRUMENTO.dimensiones.length;
  const anterior = di > 0 ? INSTRUMENTO.dimensiones[di - 1].nombre : '';
  app.innerHTML = `
    <div class="nivel">
      ${di > 0 ? `<p class="nivel-felicita">¡Nivel “${esc(anterior)}” completado! ${di === total - 1 ? 'Ya casi terminas.' : ''}</p>` : ''}
      ${medallasHTML(di)}
      <div class="nivel-icono">${d.icono}</div>
      <div class="nivel-etiqueta">Nivel ${di + 1} de ${total}</div>
      <h2>${esc(d.nombre)}</h2>
      <p>${esc(d.descripcion)}</p>
      <p style="color:var(--suave);margin-top:8px">${d.preguntas.length} preguntas</p>
    </div>
  `;
  configurarPie({ texto: di === 0 ? 'Empezar ›' : 'Siguiente nivel ›', listo: true });
}

function pantallaPregunta(i) {
  const q = PREGUNTAS[i];
  const tarjetas = estado.pares.map(p => {
    const v = estado.resp[p.clave][i];
    const botones = [1, 2, 3, 4, 5, 0].map(n =>
      `<button type="button" class="op ${n === 0 ? 'op-na' : ''} ${v === n ? 'sel' : ''}" data-v="${n}"
        aria-label="${n === 0 ? 'No aplica' : n + ' de 5'}" aria-pressed="${v === n}">${n === 0 ? 'N/A' : n}</button>`
    ).join('');
    return `
      <div class="par ${v !== null ? 'contestado' : ''}" data-clave="${esc(p.clave)}">
        <div class="par-cab">
          <div><div class="par-profesor">${esc(p.profesor)}</div><div class="par-materia">${esc(p.materia)}</div></div>
          <span class="par-check">✓</span>
        </div>
        <div class="escala">${botones}</div>
      </div>`;
  }).join('');

  app.innerHTML = `
    <p class="pregunta-num">${INSTRUMENTO.dimensiones[q.di].icono} Pregunta ${i + 1}</p>
    <p class="pregunta-texto">${esc(q.texto)}</p>
    <div class="leyenda"><span>1 = Totalmente en desacuerdo</span><span>5 = Totalmente de acuerdo</span></div>
    <div id="pares">${tarjetas}</div>
  `;

  $('pares').addEventListener('click', e => {
    const b = e.target.closest('.op');
    if (!b) return;
    const card = b.closest('.par');
    const clave = card.dataset.clave;
    const v = Number(b.dataset.v);
    const eraNueva = estado.resp[clave][i] === null;
    estado.resp[clave][i] = v;

    card.querySelectorAll('.op').forEach(o => {
      const s = Number(o.dataset.v) === v;
      o.classList.toggle('sel', s);
      o.setAttribute('aria-pressed', s);
    });
    card.classList.add('contestado');
    card.classList.remove('falta');
    guardarBorrador();
    actualizarBarra();

    const faltan = faltanEnPregunta(i);
    $('btnSiguiente').classList.toggle('listo', faltan.length === 0);
    // Llevar al siguiente profesor sin contestar (solo la primera vez que se contesta esta tarjeta)
    if (eraNueva && faltan.length) {
      const sig = app.querySelector(`.par[data-clave="${CSS.escape(faltan[0].clave)}"]`);
      if (sig) setTimeout(() => sig.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 180);
    }
  });

  configurarPie({ listo: faltanEnPregunta(i).length === 0 });
}

function señalarFaltantes(faltan) {
  faltan.forEach(p => {
    const c = app.querySelector(`.par[data-clave="${CSS.escape(p.clave)}"]`);
    if (c) { c.classList.remove('falta'); void c.offsetWidth; c.classList.add('falta'); }
  });
  const primera = app.querySelector(`.par[data-clave="${CSS.escape(faltan[0].clave)}"]`);
  if (primera) primera.scrollIntoView({ behavior: 'smooth', block: 'center' });
  avisar(faltan.length === 1 ? 'Te falta 1 profesor en esta pregunta' : `Te faltan ${faltan.length} profesores en esta pregunta`);
}

function pantallaComentarios() {
  const campos = estado.pares.map((p, k) => `
    <div class="campo">
      <label for="com${k}">${esc(p.profesor)} <span style="font-weight:400;color:var(--suave)">— ${esc(p.materia)}</span></label>
      <textarea id="com${k}" data-clave="${esc(p.clave)}" maxlength="${MAX_COMENTARIO}" placeholder="Opcional">${esc(estado.coment[p.clave])}</textarea>
      <small class="contador" id="cnt${k}">${(estado.coment[p.clave] || '').length}/${MAX_COMENTARIO}</small>
    </div>`).join('');

  app.innerHTML = `
    ${medallasHTML(INSTRUMENTO.dimensiones.length)}
    <div class="tarjeta">
      <h2>¿Algo más que quieras decir?</h2>
      <p>Puedes dejar un comentario a cada profesor. Es <strong>opcional</strong>.</p>
    </div>
    <div class="nota-privacidad">⚠️ Para cuidar tu anonimato, no escribas tu nombre, matrícula
      ni detalles que permitan saber quién eres.</div>
    <div class="tarjeta">${campos}</div>
  `;

  let t = null;
  app.querySelectorAll('textarea').forEach((ta, k) => ta.addEventListener('input', () => {
    estado.coment[ta.dataset.clave] = ta.value;
    $('cnt' + k).textContent = `${ta.value.length}/${MAX_COMENTARIO}`;
    clearTimeout(t);
    t = setTimeout(guardarBorrador, 600);
  }));
  configurarPie({ texto: 'Revisar y enviar ›', listo: true });
}

function primeraPreguntaIncompleta() {
  for (let i = 0; i < N; i++) if (faltanEnPregunta(i).length) return i;
  return -1;
}

function pantallaEnviar() {
  const pendiente = primeraPreguntaIncompleta();
  const conComentario = estado.pares.filter(p => (estado.coment[p.clave] || '').trim()).length;
  app.innerHTML = `
    <div class="nivel">
      <div class="nivel-icono">${pendiente === -1 ? '🏁' : '⏳'}</div>
      <h2>${pendiente === -1 ? '¡Todo listo!' : 'Te faltan respuestas'}</h2>
    </div>
    <div class="tarjeta">
      <div class="datos-rapidos">
        <div><strong>${estado.pares.length}</strong><span>materias</span></div>
        <div><strong>${contestadas()}/${totalRespuestas()}</strong><span>respuestas</span></div>
        <div><strong>${conComentario}</strong><span>comentarios</span></div>
      </div>
      ${pendiente === -1
        ? '<p style="margin-top:12px">Al enviar ya no podrás modificar tus respuestas. Puedes usar “Atrás” para revisarlas.</p>'
        : `<p style="margin-top:12px">La pregunta ${pendiente + 1} tiene profesores sin calificar.</p>
           <button id="btnIrPendiente" class="btn btn-sec btn-bloque" style="margin-top:12px">Ir a la pregunta ${pendiente + 1}</button>`}
      <p id="errEnviar" class="error-txt"></p>
    </div>
  `;
  if (pendiente !== -1) {
    $('btnIrPendiente').addEventListener('click', () => irA(pasos.findIndex(s => s.tipo === 'pregunta' && s.i === pendiente)));
  }
  configurarPie({ texto: 'Enviar evaluación', listo: pendiente === -1 });
  $('btnSiguiente').disabled = pendiente !== -1;
}

async function enviar() {
  if (primeraPreguntaIncompleta() !== -1) return;
  const btn = $('btnSiguiente');
  btn.disabled = true;
  btn.textContent = 'Enviando...';
  $('errEnviar').textContent = '';

  const cuerpo = {
    accion: 'enviar',
    matricula: estado.matricula,
    email: estado.email,
    version: INSTRUMENTO.version,
    evaluaciones: estado.pares.map(p => ({
      clave: p.clave,
      respuestas: estado.resp[p.clave],
      comentario: (estado.coment[p.clave] || '').trim().slice(0, MAX_COMENTARIO)
    }))
  };

  let r;
  try {
    r = MODO_DEMO ? { estado: 'ok', ciclo: estado.ciclo } : await llamarVentanilla(cuerpo);
  } catch (e) {
    r = { estado: 'sin_conexion' };
  }

  if (r.estado === 'ok' || r.estado === 'ya_evaluo') {
    try { localStorage.removeItem(claveBorrador()); } catch (e) {}
    pasos = [];
    history.replaceState(null, '');
    return pantallaFinal({ yaEvaluo: r.estado === 'ya_evaluo', ciclo: r.ciclo || estado.ciclo });
  }

  const mensajes = {
    sin_conexion: 'No se pudo enviar. Revisa tu internet y vuelve a tocar “Enviar”. Tus respuestas siguen guardadas.',
    datos_invalidos: 'Tus materias cambiaron desde que empezaste. Vuelve a entrar con tus datos para actualizar la lista.',
    cerrada: 'La evaluación ya se cerró.'
  };
  $('errEnviar').textContent = mensajes[r.estado] || 'Ocurrió un error al enviar. Tus respuestas siguen guardadas; intenta en unos minutos.';
  btn.disabled = false;
  btn.textContent = 'Reintentar envío';
}

function pantallaFinal({ yaEvaluo, ciclo }) {
  modoCuestionario(false);
  app.innerHTML = yaEvaluo ? `
    <div class="final">
      <div class="final-icono">✅</div>
      <h1>Ya evaluaste este ciclo</h1>
      <p>Tu evaluación${ciclo ? ' del ciclo ' + esc(ciclo) : ''} ya fue recibida. ¡Gracias!</p>
    </div>` : `
    <div class="final">
      <div class="final-icono">🎉</div>
      <h1>¡Gracias${estado.nombre ? ', ' + esc(estado.nombre) : ''}!</h1>
      <p>Tu evaluación fue enviada de forma anónima.</p>
      ${medallasHTML(INSTRUMENTO.dimensiones.length)}
      <div class="insignia">🏅 Evaluador ILB${ciclo ? ' · ' + esc(ciclo) : ''}</div>
      <p style="color:var(--suave)">Tus respuestas ayudarán a mejorar las clases. Ya puedes cerrar esta página.</p>
      ${MODO_DEMO ? '<p style="color:var(--suave);margin-top:10px">(Modo de prueba: no se envió nada.)</p>' : ''}
    </div>`;
}

// ── Datos inventados para ?demo=1 ──
function datosDemo() {
  const pares = [
    ['Mtra. Laura Hernández Ruiz', 'Contabilidad Financiera I'],
    ['Mtra. Laura Hernández Ruiz', 'Costos'],
    ['Lic. Jorge Martínez Salas', 'Derecho Mercantil'],
    ['Ing. Patricia Gómez Torres', 'Informática Aplicada'],
    ['Mtro. Ricardo Flores Vega', 'Matemáticas Financieras'],
    ['Lic. Ana Sofía Ramírez', 'Administración II'],
    ['Mtro. Daniel Ortega Cruz', 'Estadística'],
    ['Lic. Fernanda Castillo', 'Inglés III'],
    ['Mtro. Luis Aguilar Peña', 'Economía']
  ].map(([profesor, materia], k) => ({ clave: 'demo' + k, profesor, materia }));
  return { estado: 'ok', nombre: 'Alumno', ciclo: '2026-2', pares };
}

// ── Inicio ──
limpiarBorradoresViejos();
pantallaLogin();
