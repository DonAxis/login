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
// Vista de resultados para alumnos: escondida hasta que se apruebe. Aparece solo con
// ?resultados=1 y además la ventanilla la tiene apagada salvo config/evaluacionDocente.resultadosAlumnos.
const MOSTRAR_RESULTADOS = new URLSearchParams(location.search).has('resultados');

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

// ── Iconos de línea (dibujados aquí: sin imágenes extra que descargar) ──
const ICONOS = {
  birrete: '<path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/><path d="M22 10v6"/>',
  // Los 4 de las áreas traen piezas con clase a-* que solo se animan en la pantalla de nivel
  libro: '<path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/><path class="a-hoja" d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/>',
  pregunta: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  reloj: '<circle cx="12" cy="12" r="10"/><path class="a-horas" d="M12 12l4 2"/><path class="a-minutos" d="M12 12V6"/>',
  lista: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m8 8 1.5 1.5L12 7"/><path d="M14 8h3"/><path d="m8 14 1.5 1.5L12 13"/><path d="M14 14h3"/>',
  celular: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="m9.5 11 2 2 3.5-3.5"/><path d="M11 18h2"/>',
  personas: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  examen: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path class="a-trazo" d="m9 14 2 2 4-4"/>',
  foco: '<path class="a-bombilla" d="M15 14c.2-1 .7-1.7 1.5-2.5A6 6 0 1 0 6 8c0 1.3.4 2.6 1.5 3.5.8.8 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  escudo: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  ok: '<circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/>',
  alerta: '<circle cx="12" cy="12" r="10"/><path d="M12 7v6"/><path d="M12 17h.01"/>',
  premio: '<circle cx="12" cy="8" r="6"/><path d="M15.5 13 17 22l-5-3-5 3 1.5-9"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>'
};
function ico(nombre, clase = '') {
  return `<svg class="ico ${clase}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONOS[nombre] || ''}</svg>`;
}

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
const claveBorrador = () => `evalDocente_v${INSTRUMENTO.version}_${estado.ciclo}_${estado.matricula}`;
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
  if (pasos[estado.paso].tipo !== 'enviar') cancelarEnvioPendiente(); // regresó a revisar: no enviar solo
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

// ── Alturas reales de la barra y de la pregunta fija (cambian según el celular) ──
function medirAlturas() {
  const raiz = document.documentElement.style;
  const barra = $('barra');
  if (!barra.hidden) raiz.setProperty('--alto-barra', barra.offsetHeight + 'px');
  const fija = $('preguntaFija');
  raiz.setProperty('--alto-pregunta', fija ? fija.offsetHeight + 'px' : '0px');
}
window.addEventListener('resize', medirAlturas);
window.addEventListener('scroll', () => {
  const fija = $('preguntaFija');
  if (fija) fija.classList.toggle('pegada', window.scrollY > 4);
}, { passive: true });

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
  medirAlturas();
}

function pantallaLogin(mensajeError = '') {
  modoCuestionario(false);
  // Viene del banner de index.html con la boleta ya consultada
  if (!estado.matricula) {
    try {
      const pre = JSON.parse(sessionStorage.getItem('evalDocente_prefill') || 'null');
      sessionStorage.removeItem('evalDocente_prefill');
      if (pre) { estado.matricula = String(pre.matricula || ''); estado.email = String(pre.email || ''); }
    } catch (e) {}
  }
  app.innerHTML = `
    <section class="portada">
      <h1>Evaluación Docente</h1>
      <p>Tu opinión ayuda a mejorar las clases del próximo ciclo.</p>
    </section>

    <div class="anonimo">
      ${ico('escudo', 'anonimo-ico')}
      <div><strong class="anonimo-titulo">Esta evaluación es completamente anónima.</strong>
      Se pide tu matrícula únicamente para que puedas evaluar a tus profesores y evitar que
      alguien evalúe dos veces. Tus respuestas se guardan <strong>sin tu nombre ni tu matrícula</strong>:
      <strong>nadie puede saber qué contestaste.</strong></div>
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
      ${MOSTRAR_RESULTADOS ? '<button id="btnResultados" class="btn btn-sec btn-bloque" type="button" style="margin-top:10px">Ver resultados de mi carrera</button>' : ''}
      <p id="errLogin" class="error-txt">${esc(mensajeError)}</p>
    </form>
    ${MODO_DEMO ? '<p class="cargando" style="padding:0">Modo de prueba: escribe cualquier dato.</p>' : ''}
  `;
  $('formLogin').addEventListener('submit', entrar);
  if (MOSTRAR_RESULTADOS) $('btnResultados').addEventListener('click', verResultados);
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
    if (recuperado) avisar('Recuperamos tu avance');
    return;
  }

  if (r.estado === 'ya_evaluo') return pantallaFinal({ yaEvaluo: true, ciclo: r.ciclo });

  const mensajes = {
    no_encontrado: 'No encontramos un alumno con esa matrícula y correo. Verifica tus datos.',
    datos_invalidos: 'Revisa que tu matrícula y correo estén bien escritos.',
    inactivo: 'No estás inscrito en el periodo actual.',
    sin_materias: 'Aún no tienes materias con profesor asignado en este ciclo.',
    cerrada: 'La evaluación no está abierta en este momento.',
    no_disponible: 'La evaluación docente no se encuentra disponible en este periodo.',
    sin_ciclo: 'La evaluación aún no está configurada para tu carrera. Avisa a tu coordinador.',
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
  const muestra = [1, 2, 3, 4, 5].map(v => `<span class="op op-muestra" data-v="${v}">${v}</span>`).join('');
  app.innerHTML = `
    <div class="tarjeta saludo">
      <div class="saludo-cab">
        <h2>${estado.nombre ? '¡Hola, ' + esc(estado.nombre) + '!' : '¡Hola!'}</h2>
      </div>
      <p>Vas a evaluar a tus profesores del ciclo <strong>${esc(estado.ciclo)}</strong>.</p>
      <p class="suave">Cada pantalla es <strong>una pregunta</strong> con todos tus profesores debajo. Solo toca un número para cada uno.</p>
      <div class="datos-rapidos">
        <div class="dato dato-a">${ico('libro')}<strong>${n}</strong><span>${n === 1 ? 'materia' : 'materias'}</span></div>
        <div class="dato dato-b">${ico('pregunta')}<strong>${N}</strong><span>preguntas</span></div>
        <div class="dato dato-c">${ico('reloj')}<strong>≈${minutosRestantes()}</strong><span>minutos</span></div>
      </div>
    </div>

    <div class="tarjeta">
      <h2>Cómo contestar</h2>
      <div class="escala escala-muestra">${muestra}<span class="op op-na op-muestra" data-v="0">N/A</span></div>
      <ul class="claves">
        <li><b class="c1">1</b> = ${esc(INSTRUMENTO.escala[0].texto)}</li>
        <li><b class="c5">5</b> = ${esc(INSTRUMENTO.escala[4].texto)}</li>
        <li><b>N/A</b> = No aplica <span class="suave">(si no corresponde a tu materia; por ejemplo, no hubo proyectos)</span></li>
      </ul>
      <div class="nota-guardado">
        <div><strong>Tu avance se guarda en este celular.</strong>
        Si sales, vuelve con tus datos y continúa donde te quedaste (${DIAS_BORRADOR} días).</div>
      </div>
    </div>

    <details class="tarjeta plegable">
      <summary><span class="titulo-ico">${ico('personas')} Tus profesores <span class="cuenta">${n}</span></span>${ico('chevron', 'flecha')}</summary>
      <ul class="lista-prof">${lista}</ul>
    </details>
  `;
  configurarPie({ atras: false, texto: contestadas() ? 'Continuar ›' : 'Comenzar ›', listo: true });
}

function medallasHTML(actual) {
  return `<div class="medallas">${INSTRUMENTO.dimensiones.map((d, di) =>
    `<span class="medalla ${di < actual ? 'ganada' : (di === actual ? 'actual' : '')}" title="${esc(d.nombre)}">${ico(d.icono)}</span>`
  ).join('')}</div>`;
}

function pantallaNivel(di) {
  const d = INSTRUMENTO.dimensiones[di];
  const total = INSTRUMENTO.dimensiones.length;
  const anterior = di > 0 ? INSTRUMENTO.dimensiones[di - 1].nombre : '';
  app.innerHTML = `
    <div class="nivel">
      ${di > 0 ? `<p class="nivel-felicita">${ico('ok')} Nivel “${esc(anterior)}” completado${di === total - 1 ? '. ¡Ya casi terminas!' : ''}</p>` : ''}
      ${medallasHTML(di)}
      <div class="nivel-icono">${ico(d.icono)}</div>
      <div class="nivel-etiqueta">Nivel ${di + 1} de ${total}</div>
      <h2>${esc(d.nombre)}</h2>
      <p>${esc(d.descripcion)}</p>
      <p class="suave" style="margin-top:8px">${d.preguntas.length} preguntas</p>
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
        aria-label="${n === 0 ? 'No aplica' : n + ', ' + INSTRUMENTO.escala[n - 1].texto}" aria-pressed="${v === n}">${n === 0 ? 'N/A' : n}</button>`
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
    <div class="pregunta-fija" id="preguntaFija">
      <p class="pregunta-num">${ico(INSTRUMENTO.dimensiones[q.di].icono)} Pregunta ${i + 1}</p>
      <p class="pregunta-texto">${esc(q.texto)}</p>
      <div class="leyenda"><span>1 = ${esc(INSTRUMENTO.escala[0].texto)}</span><span>5 = ${esc(INSTRUMENTO.escala[4].texto)}</span></div>
    </div>
    <div id="pares">${tarjetas}</div>
  `;
  medirAlturas();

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
    <div class="nota-privacidad">${ico('alerta')}<div>Para cuidar tu anonimato, no escribas tu nombre, matrícula
      ni detalles que permitan saber quién eres.</div></div>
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
      <div class="nivel-icono ${pendiente === -1 ? 'icono-ok' : 'icono-alerta'}">${ico(pendiente === -1 ? 'ok' : 'alerta')}</div>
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

// ── Envío (con reenvío automático si no hay internet) ──
// Si al tocar "Enviar" no hay señal, la página espera y envía sola cuando vuelve
// (evento "online" + reintento cada 20 s, porque algunos celulares no avisan bien).
// Si el alumno regresa con "Atrás" a cambiar algo, el envío pendiente se cancela.
let _enviando = false;
let _envioPendiente = false;
let _reintentoTimer = null;

function cancelarEnvioPendiente() {
  _envioPendiente = false;
  clearInterval(_reintentoTimer);
  _reintentoTimer = null;
}

function esperarSeñal() {
  _envioPendiente = true;
  if (!_reintentoTimer) {
    _reintentoTimer = setInterval(() => {
      if (navigator.onLine !== false) enviar({ automatico: true });
    }, 20000);
  }
}

window.addEventListener('online', () => {
  if (_envioPendiente) enviar({ automatico: true });
});

async function enviar({ automatico = false } = {}) {
  if (_enviando || primeraPreguntaIncompleta() !== -1) return;
  _enviando = true;
  const btn = $('btnSiguiente');
  const err = $('errEnviar');
  btn.disabled = true;
  btn.textContent = automatico ? 'Reintentando...' : 'Enviando...';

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
  if (navigator.onLine === false) {
    r = { estado: 'sin_conexion' }; // ni lo intenta (también aplica en ?demo=1, para probar con modo avión)
  } else {
    try {
      r = MODO_DEMO ? { estado: 'ok', ciclo: estado.ciclo } : await llamarVentanilla(cuerpo);
    } catch (e) {
      r = { estado: 'sin_conexion' };
    }
  }
  _enviando = false;

  if (r.estado === 'ok' || r.estado === 'ya_evaluo') {
    cancelarEnvioPendiente();
    try { localStorage.removeItem(claveBorrador()); } catch (e) {}
    pasos = [];
    history.replaceState(null, '');
    if (automatico) avisar('¡Volvió la señal! Evaluación enviada');
    return pantallaFinal({ yaEvaluo: r.estado === 'ya_evaluo', ciclo: r.ciclo || estado.ciclo });
  }

  if (r.estado === 'sin_conexion') {
    esperarSeñal();
    if (err) {
      err.className = 'error-txt espera';
      err.textContent = 'Sin internet. Tus respuestas están guardadas y se enviarán solas en cuanto vuelva la señal. Deja esta página abierta.';
    }
    btn.disabled = false;
    btn.textContent = 'Reintentar ahora';
    return;
  }

  cancelarEnvioPendiente();
  const mensajes = {
    datos_invalidos: 'Tus materias cambiaron desde que empezaste. Vuelve a entrar con tus datos para actualizar la lista.',
    cerrada: 'La evaluación ya se cerró.',
    no_disponible: 'La evaluación todavía no está abierta para tu grupo. Tus respuestas siguen guardadas en tu celular.'
  };
  if (err) {
    err.className = 'error-txt';
    err.textContent = mensajes[r.estado] || 'Ocurrió un error al enviar. Tus respuestas siguen guardadas; intenta en unos minutos.';
  }
  btn.disabled = false;
  btn.textContent = 'Reintentar envío';
}

function pantallaFinal({ yaEvaluo, ciclo }) {
  modoCuestionario(false);
  app.innerHTML = yaEvaluo ? `
    <div class="final">
      <div class="final-icono">${ico('ok')}</div>
      <h1>Ya evaluaste este ciclo</h1>
      <p>Tu evaluación${ciclo ? ' del ciclo ' + esc(ciclo) : ''} ya fue recibida. ¡Gracias!</p>
    </div>` : `
    <div class="final">
      <div class="final-icono">${ico('premio')}</div>
      <h1>¡Gracias${estado.nombre ? ', ' + esc(estado.nombre) : ''}!</h1>
      <p>Tu evaluación fue enviada de forma anónima.</p>
      ${medallasHTML(INSTRUMENTO.dimensiones.length)}
      <div class="insignia">Evaluador ILB${ciclo ? ' · ' + esc(ciclo) : ''}</div>
      <p style="color:var(--suave)">Tus respuestas ayudarán a mejorar las clases. Ya puedes cerrar esta página.</p>
      ${MODO_DEMO ? '<p style="color:var(--suave);margin-top:10px">(Modo de prueba: no se envió nada.)</p>' : ''}
    </div>`;
}

// ── Resultados de la carrera (vista del alumno, en evaluación con autoridades) ──
async function verResultados() {
  const matricula = $('inMatricula').value.trim();
  const email = $('inEmail').value.trim().toLowerCase();
  const err = $('errLogin');
  if (!matricula || !email) { err.textContent = 'Escribe tu matrícula y tu correo.'; return; }
  const btn = $('btnResultados');
  btn.disabled = true;
  btn.textContent = 'Cargando resultados...';
  err.textContent = '';
  let r;
  try {
    r = MODO_DEMO ? resultadosDemo() : await llamarVentanilla({ accion: 'resultadosCarrera', matricula, email });
  } catch (e) {
    r = { estado: 'sin_conexion' };
  }
  estado.matricula = matricula;
  estado.email = email;
  if (r.estado === 'ok') return pantallaResultados(r);
  const mensajes = {
    no_encontrado: 'No encontramos un alumno con esa matrícula y correo. Verifica tus datos.',
    datos_invalidos: 'Revisa que tu matrícula y correo estén bien escritos.',
    inactivo: 'No estás inscrito en el periodo actual.',
    resultados_cerrados: 'Los resultados no están disponibles por ahora.',
    sin_conexion: 'No pudimos conectar. Revisa tu internet e intenta de nuevo.'
  };
  btn.disabled = false;
  btn.textContent = 'Ver resultados de mi carrera';
  err.textContent = mensajes[r.estado] || 'Ocurrió un error. Intenta de nuevo en unos minutos.';
}

function pantallaResultados(r) {
  modoCuestionario(false);
  evrEstilos();
  const profes = (r.profesores || []).map(p => {
    const agg = evrAgregar(p);
    return `<div class="evr-prof">
      <div class="evr-prof-cab"><b>${esc(p.nombre)}</b>
        ${agg ? `<span class="evr-pill" style="background:${evrColor(agg.general)}">${evrFmt(agg.general)}</span>` : ''}</div>
      ${agg ? evrBarras(agg) : '<p class="evr-pocas" style="margin:0">Aún sin suficientes respuestas.</p>'}
    </div>`;
  }).join('');
  app.innerHTML = `
    <section class="portada">
      <h1>Resultados de tu carrera</h1>
      <p>Promedios de la evaluación docente (escala 1 a 5), de todos los ciclos.</p>
    </section>
    ${evrBloque('Tu carrera', 'Promedio de todos los profesores', r.carrera, r.min)}
    <div class="evr-caja">
      <h3>Profesores</h3>
      ${r.min > 1 ? `<small class="evr-sub" style="margin-bottom:12px">Solo se muestran profesores evaluados por al menos ${r.min} alumnos.</small>` : ''}
      ${profes || '<p class="evr-pocas">Aún no hay profesores evaluados.</p>'}
    </div>
    <button class="btn btn-sec btn-bloque" type="button" id="btnVolverLogin">‹ Volver</button>
  `;
  $('btnVolverLogin').addEventListener('click', () => pantallaLogin());
  window.scrollTo(0, 0);
}

function resultadosDemo() {
  const azar = (base) => {
    const suma = [], cuenta = [];
    for (let i = 0; i < N; i++) { const c = 20; cuenta.push(c); suma.push(Math.round(c * Math.min(5, Math.max(1, base + (Math.random() - .5))))); }
    return { alumnos: 20, suma, cuenta };
  };
  return {
    estado: 'ok', min: 5, carrera: azar(4.1),
    profesores: [
      { nombre: 'Mtra. Laura Hernández Ruiz', ...azar(4.6) },
      { nombre: 'Lic. Jorge Martínez Salas', ...azar(3.7) },
      { nombre: 'Ing. Patricia Gómez Torres', alumnos: 3, pocas: true },
      { nombre: 'Mtro. Ricardo Flores Vega', ...azar(4.2) }
    ]
  };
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
