// =============================================================================
// Evaluación Docente — panel de resultados del coordinador (solo lectura)
// =============================================================================
// Lee evaluacionesDocentes (respuestas SIN datos del alumno) de la carrera actual.
// Las preguntas y los ejes del radar vienen de /evaluacion/preguntas.js (INSTRUMENTO).
// Nunca lee evaluacionesHechas (la marca de "ya evaluó").
//
// Anonimato: un profesor con menos de EVD_MIN_ALUMNOS alumnos que lo evaluaron
// aparece sin resultados; igual una materia/grupo con pocas respuestas.
//
// Lecturas: la lista carga el ciclo elegido (carreraId + ciclo) y después, para el "General",
// todas las evaluaciones de los profesores que aparecen, una vez por sesión (el detalle ya no
// vuelve a leer). "Actualizar" vuelve a leer. Si con los años pesa, usar resumenesProfesor.
// Requiere la regla de Firestore para evaluacionesDocentes (ver uml/reglasFirebase.txt).
// =============================================================================

// Sin mínimo (decisión del usuario 2026-12-10: hay grupos de 2 alumnos). Si se vuelve a
// poner un mínimo (>1), reaparece solo el aviso de anonimato.
const EVD_MIN_ALUMNOS = 1;

// Con menos alumnos que estos se agrega "tómalo con reserva" (no oculta nada)
const EVD_POCOS = 3;

// Un color fijo por origen de los datos (2026-12-23). Verde/naranja/rojo quedan
// reservados para bueno/regular/malo (evdColor).
const EVD_ORIGEN = {
  carrera:  { nombre: 'Esta carrera', color: '#6A2135' },
  academia: { nombre: 'Academia',     color: '#1565C0' },
  general:  { nombre: 'General',      color: '#455A64' }
};
const evdNumAlumnos = n => `${n} alumno${n === 1 ? '' : 's'}`;
const evdReserva = n => n > 0 && n < EVD_POCOS
  ? `Solo ${evdNumAlumnos(n)}: tómalo con reserva` : '';

// Etiqueta de origen + calificación. detalle = texto chico de abajo
function evdNota(origen, valor, detalle) {
  const o = EVD_ORIGEN[origen];
  return `<div class="evd-origen" style="--evd-o:${o.color}">
      <span class="evd-origen-nombre">${o.nombre}</span>
      <span class="evd-pill" style="background:${evdColor(valor)}">${evdFmt(valor)}</span>
      <small>${evdEsc(detalle)}</small>
    </div>`;
}

// Tarjeta "Evaluación Escolar": el mismo reporte general del admin (js/admin/reporteEvaluacion.js).
// Solo la ven estas cuentas. Es un control de pantalla: las reglas de Firestore ya dejan leer
// evaluacionesDocentes a cualquier coordinador autorizado.
const EVD_VEN_ESCOLAR = {
  correos: ['josue.munoz@ilb.edu.mx'],        // Josué Muñoz, coordinador general
  uids:    ['NWrh5xzGp0PYzk9dn8qgl7V1aEs1']   // Mateo
};
firebase.auth().onAuthStateChanged(user => {
  const tarjeta = document.getElementById('menuEvaluacionEscolar');
  if (!tarjeta) return;
  const correo = ((user && user.email) || '').trim().toLowerCase();
  const puede = !!user && (EVD_VEN_ESCOLAR.correos.includes(correo) || EVD_VEN_ESCOLAR.uids.includes(user.uid));
  tarjeta.style.display = puede ? '' : 'none';
});

let _evdCache = { carreraId: null, ciclo: null, docs: [], otrasVersiones: 0 };
let _evdCiclo = null;

// Ciclo vigente de la carrera, leído de config/periodo_{carreraId} (el MISMO dato que usa
// la ventanilla al guardar cada evaluación) + periodosAnio de la carrera. 2 lecturas por
// carrera y sesión. No se usa la variable global periodoActualCarrera: arranca en
// '2026-1' por defecto y puede no corresponder a la carrera elegida.
const _evdVigente = new Map(); // carreraId → { ciclo, porAnio }
async function evdCicloVigente(carreraId) {
  if (_evdVigente.has(carreraId)) return _evdVigente.get(carreraId);
  const [cfg, car] = await Promise.all([
    db.collection('config').doc(`periodo_${carreraId}`).get(),
    db.collection('carreras').doc(carreraId).get()
  ]);
  const info = {
    ciclo: cfg.exists && cfg.data().periodo ? String(cfg.data().periodo) : '',
    porAnio: (car.exists && car.data().periodosAnio) || 2
  };
  _evdVigente.set(carreraId, info);
  return info;
}

// Ciclos recientes (YYYY-N hacia atrás según periodosAnio), para el selector.
function evdCiclosRecientes(cantidad = 12) {
  const info = _evdVigente.get(_evdCache.carreraId || (typeof usuarioActual !== 'undefined' && usuarioActual && usuarioActual.carreraId));
  const actual = info ? info.ciclo : '';
  const m = actual.match(/^(\d{4})-(\d+)$/);
  if (!m) return actual ? [actual] : [];
  const porAnio = info.porAnio;
  let anio = +m[1], num = +m[2];
  const lista = [];
  for (let i = 0; i < cantidad; i++) {
    lista.push(`${anio}-${num}`);
    if (--num < 1) { anio--; num = porAnio; }
  }
  return lista;
}

async function evdLeerCiclo(carreraId, ciclo) {
  const snap = await db.collection('evaluacionesDocentes')
    .where('carreraId', '==', carreraId)
    .where('ciclo', '==', ciclo)
    .get();
  const total = evdNumPreguntas();
  const todos = snap.docs.map(d => d.data())
    .filter(d => Array.isArray(d.respuestas) && d.respuestas.length === total);
  const docs = todos.filter(d => d.version === INSTRUMENTO.version);
  return { carreraId, ciclo, docs, otrasVersiones: todos.length - docs.length };
}

// ciclo: el que eligió el coordinador en el selector (opcional).
async function cargarEvaluacionDocente(forzar = false, ciclo = null) {
  const cont = document.getElementById('evdContenido');
  if (!cont) return;
  evdEstilos();

  const carreraId = (typeof usuarioActual !== 'undefined' && usuarioActual) ? usuarioActual.carreraId : null;
  if (!carreraId) {
    cont.innerHTML = '<div class="evd-vacio">Selecciona una carrera.</div>';
    return;
  }
  if (typeof INSTRUMENTO === 'undefined') {
    cont.innerHTML = '<div class="evd-vacio">No se pudo cargar el cuestionario (preguntas.js).</div>';
    return;
  }
  if (_evdCache.carreraId !== carreraId) {   // cambió de carrera: empezar de cero
    _evdCiclo = null;
    _evdPorProfesorCache.clear();
  }
  if (forzar) { medCargar(true); _evdPorProfesorCache.clear(); _evdVigente.delete(carreraId); } // Actualizar relee también el periodo

  let vigente;
  try {
    vigente = await evdCicloVigente(carreraId);
  } catch (e) {
    console.error('Evaluación docente (periodo):', e);
    cont.innerHTML = '<div class="evd-vacio evd-error">No se pudo leer el periodo de la carrera. Intenta de nuevo.</div>';
    return;
  }
  // Siempre abre en el ciclo vigente (aunque todavía no tenga evaluaciones)
  const objetivo = ciclo || _evdCiclo || vigente.ciclo;
  if (!objetivo) {
    cont.innerHTML = '<div class="evd-vacio">Esta carrera no tiene periodo configurado.</div>';
    return;
  }

  if (forzar || _evdCache.carreraId !== carreraId || _evdCache.ciclo !== objetivo) {
    cont.innerHTML = '<div class="evd-vacio">Cargando resultados...</div>';
    try {
      _evdCache = await evdLeerCiclo(carreraId, objetivo);
    } catch (e) {
      console.error('Evaluación docente:', e);
      const sinPermiso = e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''));
      cont.innerHTML = `<div class="evd-vacio evd-error">${sinPermiso
        ? 'Aún no tienes permiso para ver estos resultados. Falta agregar la regla de <b>evaluacionesDocentes</b> en Firestore.'
        : 'No se pudieron cargar los resultados. Intenta de nuevo.'}</div>`;
      return;
    }
  }
  _evdCiclo = _evdCache.ciclo;
  evdRenderLista();
}

// ── Lista: resumen de la carrera + profesores (del ciclo cargado) ──
function evdRenderLista() {
  const cont = document.getElementById('evdContenido');
  const delCiclo = _evdCache.docs;
  const ciclos = evdCiclosRecientes();
  if (_evdCiclo && !ciclos.includes(_evdCiclo)) ciclos.unshift(_evdCiclo);

  if (delCiclo.length === 0) {
    cont.innerHTML = `${evdBarraHerramientas(ciclos)}
      <div class="evd-vacio">Todavía no hay evaluaciones de esta carrera en el ciclo ${evdEsc(_evdCiclo)}.
        Aparecen en cuanto los alumnos empiecen a evaluar (se habilita al capturarse el 2º parcial).</div>`;
    return;
  }

  const carrera = evdAgregar(delCiclo);
  const profesores = evdPorProfesor(delCiclo);
  const visibles = profesores.filter(p => p.alumnos >= EVD_MIN_ALUMNOS);

  cont.innerHTML = `
    ${evdBarraHerramientas(ciclos)}
    <div class="evd-resumen">
      <div class="evd-dato"><b>${delCiclo.length}</b><span>evaluaciones recibidas</span></div>
      <div class="evd-dato"><b>${profesores.length}</b><span>profesores evaluados</span></div>
      <div class="evd-dato"><b style="color:${evdColor(carrera.general)}">${evdFmt(carrera.general)}</b><span>promedio de la carrera (1–5)</span></div>
    </div>

    <div class="evd-caja">
      <h3>Carrera completa</h3>
      <div class="evd-radar-fila">
        ${evdRadar([{ valores: carrera.ejes.map(e => e.valor), color: '#6A2135' }], carrera.ejes.map(e => e.nombre))}
        <div class="evd-dims">${evdTarjetasDimension(carrera.dims)}</div>
      </div>
    </div>

    <div class="evd-caja">
      <h3>Profesores</h3>
      <p class="evd-nota"><b style="color:${EVD_ORIGEN.carrera.color}">Esta carrera</b>: solo el ciclo ${evdEsc(_evdCiclo)}.
        <b style="color:${EVD_ORIGEN.general.color}">General</b>: todas sus clases, en todas las carreras y ciclos.<br>
        <b>Estos resultados cambian conforme llegan evaluaciones.</b> La medalla <i>provisional</i> se actualiza una vez al día y toma en cuenta todas las carreras; la que lleva fechas ya es definitiva.</p>
      ${EVD_MIN_ALUMNOS > 1 ? `<p class="evd-nota">Para cuidar el anonimato, solo se muestran resultados de profesores con
        al menos ${EVD_MIN_ALUMNOS} alumnos que los evaluaron.</p>` : ''}
      <div class="evd-profes">
        ${profesores.map(p => {
          const ok = p.alumnos >= EVD_MIN_ALUMNOS;
          const agg = ok ? evdAgregar(p.docs) : null;
          return `
          <div class="evd-profe ${ok ? '' : 'evd-oculto'}">
            <div class="evd-profe-info">
              <b>${evdEsc(p.nombre)}</b>
              <small>${p.materias.size} materia${p.materias.size === 1 ? '' : 's'} en este ciclo${ok && evdReserva(p.alumnos) ? ` · <i>${evdReserva(p.alumnos)}</i>` : ''}</small>
            </div>
            <span data-evd-medalla="${evdEsc(p.id)}"></span>
            ${ok
              ? `${evdNota('carrera', agg.general, evdNumAlumnos(p.alumnos))}
                 <div data-evd-general="${evdEsc(p.id)}">${evdNotaGeneral(p.id)}</div>
                 <button class="evd-btn" onclick="evdVerProfesor('${evdEsc(p.id)}')">Ver resultados</button>`
              : `<span class="evd-pocas">Pocas respuestas</span>`}
          </div>`;
        }).join('')}
      </div>
      ${visibles.length === 0 ? '<p class="evd-nota">Aún ningún profesor llega al mínimo de respuestas.</p>' : ''}
    </div>`;

  evdCargarGenerales(visibles.map(p => p.id));
  evdPonerMedallas();
}

// Medallas Top 10 (/evaluacion/medallas.js): en la lista, la provisional y la fija más reciente con "+n";
// en el detalle, la colección completa. Se llenan al llegar; si fallan no se muestra nada.
async function evdPonerMedallas() {
  const datos = await medCargar();
  // Si ya toca una premiación nueva se publica por detrás (topAutomatico.js) y se repinta
  topPublicarPendiente(datos).then(async nueva => { if (nueva) { await medCargar(true); evdPonerMedallas(); } });
  document.querySelectorAll('#evdContenido [data-evd-medalla]').forEach(el => {
    const m = medDeProfesor(datos, el.dataset.evdMedalla);
    const fijas = m.filter(x => !x.provisional);
    el.innerHTML = m.filter(x => x.provisional).map(x => medInsignia(x)).join('') + (fijas.length ? medInsignia(fijas[0], fijas.length - 1) : '');
  });
  document.querySelectorAll('#evdContenido [data-evd-medallas]').forEach(el => {
    el.innerHTML = medDeProfesor(datos, el.dataset.evdMedallas).map(m => medInsignia(m)).join('');
  });
}

// ── "General" de cada profesor (todas sus carreras y ciclos) ──
const _evdPorProfesorCache = new Map(); // profesorId → todos sus docs (todas las carreras)

function evdNotaGeneral(profesorId) {
  const docs = _evdPorProfesorCache.get(profesorId);
  return docs
    ? evdNota('general', evdAgregar(docs).general, evdNumAlumnos(evdAlumnos(docs)))
    : evdNota('general', null, 'Cargando...');
}

// Lee lo que falte de esos profesores, de 10 en 10 (límite de 'in') y en paralelo
async function evdLeerProfesores(ids) {
  const faltan = [...new Set(ids)].filter(id => id && !_evdPorProfesorCache.has(id));
  const lotes = [];
  for (let i = 0; i < faltan.length; i += 10) lotes.push(faltan.slice(i, i + 10));
  const total = evdNumPreguntas();
  await Promise.all(lotes.map(async lote => {
    const snap = await db.collection('evaluacionesDocentes').where('profesorId', 'in', lote).get();
    const porId = new Map(lote.map(id => [id, []]));
    snap.docs.map(d => d.data())
      .filter(d => d.version === INSTRUMENTO.version && Array.isArray(d.respuestas) && d.respuestas.length === total)
      .forEach(d => porId.get(d.profesorId).push(d));
    porId.forEach((docs, id) => _evdPorProfesorCache.set(id, docs));
  }));
}

async function evdCargarGenerales(ids) {
  let fallo = false;
  try { await evdLeerProfesores(ids); }
  catch (e) { console.error('Evaluación docente (general):', e); fallo = true; }
  document.querySelectorAll('#evdContenido [data-evd-general]').forEach(el => {
    const id = el.dataset.evdGeneral;
    if (_evdPorProfesorCache.has(id)) el.innerHTML = evdNotaGeneral(id);
    else if (fallo) el.innerHTML = evdNota('general', null, 'No se pudo cargar');
  });
}

function evdBarraHerramientas(ciclos) {
  const avisoVersion = _evdCache.otrasVersiones
    ? `<span class="evd-nota">(${_evdCache.otrasVersiones} respuestas de otra versión del cuestionario no se incluyen)</span>` : '';
  return `
    <div class="evd-herramientas">
      ${ciclos.length ? `<label>Ciclo
        <select onchange="cargarEvaluacionDocente(false, this.value)">
          ${ciclos.map((c, i) => `<option value="${evdEsc(c)}" ${c === _evdCiclo ? 'selected' : ''}>${evdEsc(c)}${i === 0 ? ' (actual)' : ''}</option>`).join('')}
        </select></label>` : ''}
      <button class="evd-btn evd-btn-sec" onclick="cargarEvaluacionDocente(true, _evdCiclo)">Actualizar</button>
      ${avisoVersion}
    </div>`;
}

// ── Detalle de un profesor ──
// Esta carrera = solo la carrera del coordinador. La gráfica grande y el primer número son
//                del ciclo elegido: el MISMO número que se ve en la lista.
// Academia     = todo lo de fuera de esta carrera, todos los ciclos.
// General      = todo junto, todos los ciclos.
// Materias     = las de esta carrera (con grupo) y las de academia (sin grupo ni carrera; el
//                usuario aceptó 2026-12-23 que el nombre de la materia pueda delatarla).
async function evdVerProfesor(profesorId) {
  const cont = document.getElementById('evdContenido');
  const delCiclo = _evdCache.docs;
  const p = evdPorProfesor(delCiclo).find(x => x.id === profesorId);
  if (!p || p.alumnos < EVD_MIN_ALUMNOS) { evdRenderLista(); return; }

  // Normalmente ya está en memoria (lo cargó la lista)
  let sinOtras = false;
  if (!_evdPorProfesorCache.has(profesorId)) {
    cont.innerHTML = '<div class="evd-vacio">Cargando evaluaciones del profesor...</div>';
    try { await evdLeerProfesores([profesorId]); }
    catch (e) { console.error('Evaluación docente (profesor):', e); sinOtras = true; }
  }
  const todos = _evdPorProfesorCache.get(profesorId) || p.docs;
  const deCarrera = todos.filter(d => d.carreraId === _evdCache.carreraId);
  // "Academia" = todo lo que el profesor tiene FUERA de esta carrera (todas las demás
  // carreras juntas, sin distinguir cuál). Decisión del usuario 2026-12-16: el coordinador
  // ve todos los datos del profesor, pero separando "Esta carrera" de "Academia".
  const deAcademia = todos.filter(d => d.carreraId !== _evdCache.carreraId);
  const aAcademia = evdAgregar(deAcademia), nAcademia = evdAlumnos(deAcademia);
  const actual = p.docs;

  const carreraActual = evdAgregar(delCiclo);
  const aGeneral = evdAgregar(todos), nGeneral = evdAlumnos(todos);
  const aCarrera = evdAgregar(deCarrera), nCarrera = evdAlumnos(deCarrera);
  const aActual = evdAgregar(actual);
  const ciclosCarrera = new Set(deCarrera.map(d => d.ciclo));
  const variosCiclos = [...ciclosCarrera].some(c => c !== _evdCiclo); // tiene más que el ciclo elegido
  const etiquetas = aActual.ejes.map(e => e.nombre);

  const radarOPocas = (agg, n, origen, compacto, referencia) => n >= EVD_MIN_ALUMNOS
    ? evdRadar([
        ...(referencia ? [{ valores: referencia.ejes.map(e => e.valor), color: '#9e9e9e', punteado: true }] : []),
        { valores: agg.ejes.map(e => e.valor), color: EVD_ORIGEN[origen].color }
      ], etiquetas, { compacto })
    : '<div class="evd-pocas evd-pocas-caja">Pocas respuestas</div>';
  const tituloRadar = (origen, detalle, n) => `
    <h4 style="color:${EVD_ORIGEN[origen].color}">${EVD_ORIGEN[origen].nombre}</h4>
    <small>${evdEsc(detalle)} · ${evdNumAlumnos(n)}</small>`;

  // Materias: una tarjeta por materia, siempre cerrada; el coordinador abre la que quiera
  const agruparMaterias = (docs, clave) => {
    const m = new Map();
    docs.forEach(d => {
      const k = clave(d);
      if (!m.has(k)) m.set(k, { materia: d.materiaNombre, grupo: d.codigoGrupo, ciclos: new Set(), docs: [] });
      m.get(k).ciclos.add(String(d.ciclo || ''));
      m.get(k).docs.push(d);
    });
    return [...m.values()].map(x => ({ ...x, ciclos: [...x.ciclos].sort().reverse() }))
      .sort((a, b) => b.ciclos[0].localeCompare(a.ciclos[0]) || (a.materia || '').localeCompare(b.materia || '', 'es'));
  };
  const tarjetaMateria = (m, origen) => {
    const ok = m.docs.length >= EVD_MIN_ALUMNOS;
    const agg = evdAgregar(m.docs);
    // El promedio de la carrera cargado es el del ciclo elegido: solo se compara con ese
    const ref = origen === 'carrera' && m.ciclos[0] === _evdCiclo ? carreraActual : null;
    const detalle = [origen === 'carrera' ? m.grupo : '', m.ciclos.join(', '), `${m.docs.length} resp.`].filter(Boolean).join(' · ');
    return `
      <details class="evd-mat" style="--evd-o:${EVD_ORIGEN[origen].color}">
        <summary>
          <span><b>${evdEsc(m.materia)}</b><small>${evdEsc(detalle)}</small></span>
          ${ok ? `<b style="color:${evdColor(agg.general)}">${evdFmt(agg.general)}</b>` : ''}
        </summary>
        ${ok ? agg.dims.map((dim, i) => `
          <div class="evd-mat-fila">
            <span>${evdEsc(dim.nombre)}</span>
            <div class="evd-mat-barras">
              <div class="evd-mb" style="background:var(--evd-o);width:${dim.valor ? dim.valor / 5 * 100 : 0}%"></div>
              ${ref ? `<div class="evd-mb evd-mb-carr" style="width:${ref.dims[i].valor ? ref.dims[i].valor / 5 * 100 : 0}%"></div>` : ''}
            </div>
            <b style="color:${evdColor(dim.valor)}">${evdFmt(dim.valor)}</b>
          </div>`).join('')
        : '<div class="evd-pocas">Pocas respuestas</div>'}
      </details>`;
  };
  const matsCarrera = agruparMaterias(deCarrera, d => `${d.ciclo}|${d.materiaId}|${d.codigoGrupo || ''}`)
    .sort((a, b) => (b.ciclos[0] === _evdCiclo) - (a.ciclos[0] === _evdCiclo)); // el ciclo elegido primero
  // Por nombre: la misma materia en dos carreras sale una sola vez
  const matsAcademia = agruparMaterias(deAcademia, d => (d.materiaNombre || '').trim().toLowerCase());

  // Comentarios: TODOS los ciclos (decisión del usuario 2026-12-16), en dos cajas
  // "Esta carrera" y "Academia". Agrupados por ciclo (más reciente primero) y mezclados
  // al azar dentro de cada ciclo; sin materia ni grupo.
  const porCicloComentarios = arr => {
    const m = new Map();
    arr.forEach(d => {
      const c = (d.comentario || '').trim();
      if (!c) return;
      const k = String(d.ciclo || 'Sin ciclo');
      if (!m.has(k)) m.set(k, []);
      m.get(k).push({ c, r: Math.random() });
    });
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
      .map(([ciclo, cs]) => ({ ciclo, lista: cs.sort((a, b) => a.r - b.r).map(x => x.c) }));
  };
  const comCarrera = porCicloComentarios(deCarrera);
  const comAcademia = porCicloComentarios(deAcademia);
  const totalCom = g => g.reduce((s, x) => s + x.lista.length, 0);
  const cajaComentarios = (grupos, clase) => grupos.length
    ? grupos.map(g => `<h4 class="evd-dim-titulo">Ciclo ${evdEsc(g.ciclo)} (${g.lista.length})</h4>
        ${g.lista.map(c => `<blockquote class="evd-coment ${clase}">${evdEsc(c)}</blockquote>`).join('')}`).join('')
    : '<p class="evd-nota">Sin comentarios.</p>';

  // Preguntas (periodo actual)
  let idx = 0;
  const preguntasHtml = INSTRUMENTO.dimensiones.map(dim => `
    <h4 class="evd-dim-titulo">${evdEsc(dim.nombre)}</h4>
    ${dim.preguntas.map(txt => {
      const i = idx++;
      const v = aActual.promPreg[i];
      const na = aActual.noAplica[i];
      return `
      <div class="evd-preg">
        <div class="evd-preg-txt">${i + 1}. ${evdEsc(txt)}${na ? ` <small>(${na} “no aplica”)</small>` : ''}</div>
        <div class="evd-barra"><div style="width:${v ? (v / 5 * 100) : 0}%; background:${evdColor(v)}"></div></div>
        <b style="color:${evdColor(v)}">${evdFmt(v)}</b>
      </div>`;
    }).join('')}`).join('');

  const iniciales = p.nombre.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase();

  cont.innerHTML = `
    <div class="evd-herramientas">
      <button class="evd-btn evd-btn-sec" onclick="evdRenderLista()">‹ Todos los profesores</button>
    </div>

    ${sinOtras ? '<div class="evd-vacio evd-error" style="margin-bottom:16px">No se pudieron cargar sus otras evaluaciones: aquí solo se ve esta carrera en este ciclo. Intenta con "Actualizar".</div>' : ''}

    <div class="evd-caja evd-ficha">
      <div class="evd-ficha-persona">
        <div class="evd-avatar">${evdEsc(iniciales)}</div>
        <h3>${evdEsc(p.nombre)}</h3>
        <div class="evd-medallas" data-evd-medallas="${evdEsc(p.id)}"></div>
        ${evdNota('carrera', aActual.general, `Ciclo ${_evdCiclo} · ${evdNumAlumnos(p.alumnos)}`)}
        ${evdReserva(p.alumnos) ? `<small><i>${evdReserva(p.alumnos)}</i></small>` : ''}
        ${variosCiclos ? evdNota('carrera', aCarrera.general, `Todos los ciclos · ${evdNumAlumnos(nCarrera)}`) : ''}
        ${deAcademia.length ? evdNota('academia', aAcademia.general, `Fuera de esta carrera · ${evdNumAlumnos(nAcademia)}`) : ''}
        ${sinOtras ? '' : evdNota('general', aGeneral.general, `Todo junto · ${evdNumAlumnos(nGeneral)}`)}
      </div>

      <div class="evd-ficha-radares">
        <div class="evd-radar-bloque">
          ${tituloRadar('carrera', `Ciclo ${_evdCiclo}`, p.alumnos)}
          ${radarOPocas(aActual, p.alumnos, 'carrera', false, carreraActual)}
          <div class="evd-leyenda">
            <span><i style="background:${EVD_ORIGEN.carrera.color}"></i>Profesor</span>
            <span><i class="evd-punteado"></i>Promedio de la carrera</span>
          </div>
        </div>
        <div class="evd-radar-pares">
          ${variosCiclos ? `<div class="evd-radar-bloque">
            ${tituloRadar('carrera', 'Todos los ciclos', nCarrera)}
            ${radarOPocas(aCarrera, nCarrera, 'carrera', true)}
          </div>` : ''}
          <div class="evd-radar-bloque">
            ${tituloRadar('academia', 'Fuera de esta carrera, todos los ciclos', nAcademia)}
            ${deAcademia.length ? radarOPocas(aAcademia, nAcademia, 'academia', true) : `<div class="evd-pocas evd-pocas-caja">${sinOtras ? 'No se pudo cargar' : 'Sin evaluaciones fuera de esta carrera'}</div>`}
          </div>
          ${sinOtras ? '' : `<div class="evd-radar-bloque">
            ${tituloRadar('general', 'Esta carrera y academia, todos los ciclos', nGeneral)}
            ${radarOPocas(aGeneral, nGeneral, 'general', true)}
          </div>`}
        </div>
      </div>

      <div class="evd-ficha-materias">
        <h4 style="color:${EVD_ORIGEN.carrera.color}">Materias · Esta carrera (${matsCarrera.length})</h4>
        <div class="evd-leyenda evd-leyenda-izq">
          <span><i style="background:${EVD_ORIGEN.carrera.color}"></i>Profesor</span>
          <span><i style="background:#cfcfcf"></i>Promedio de la carrera</span>
        </div>
        ${matsCarrera.map(m => tarjetaMateria(m, 'carrera')).join('')}
        ${matsAcademia.length ? `
        <h4 style="color:${EVD_ORIGEN.academia.color};margin-top:10px">Materias · Academia (${matsAcademia.length})</h4>
        ${matsAcademia.map(m => tarjetaMateria(m, 'academia')).join('')}` : ''}
      </div>
    </div>

    <div class="evd-caja">
      <h3>Por dimensión · esta carrera · ciclo ${evdEsc(_evdCiclo)}</h3>
      <div class="evd-dims">${evdTarjetasDimension(aActual.dims, carreraActual.dims)}</div>
    </div>

    <div class="evd-caja">
      <h3>Pregunta por pregunta · esta carrera · ciclo ${evdEsc(_evdCiclo)}</h3>
      ${preguntasHtml}
    </div>

    <div class="evd-caja">
      <h3>Comentarios · esta carrera (${totalCom(comCarrera)})</h3>
      <p class="evd-nota">De alumnos de esta carrera, todos los ciclos. Anónimos y en orden aleatorio dentro de cada ciclo.</p>
      ${cajaComentarios(comCarrera, '')}
    </div>
    ${deAcademia.length ? `
    <div class="evd-caja">
      <h3 style="color:${EVD_ORIGEN.academia.color}">Comentarios · academia (${totalCom(comAcademia)})</h3>
      <p class="evd-nota">De alumnos de otras carreras, todos los ciclos. Anónimos y en orden aleatorio dentro de cada ciclo.</p>
      ${cajaComentarios(comAcademia, 'evd-coment-acad')}
    </div>` : ''}`;
  window.scrollTo(0, 0);
  evdPonerMedallas();
}

// ── Cálculos ──
function evdNumPreguntas() {
  return INSTRUMENTO.dimensiones.reduce((s, d) => s + d.preguntas.length, 0);
}

// Promedios: "no aplica" (0) no cuenta. Grupos = promedio de todas sus respuestas juntas.
function evdAgregar(docs) {
  const n = evdNumPreguntas();
  const suma = Array(n).fill(0), cuenta = Array(n).fill(0), noAplica = Array(n).fill(0);
  docs.forEach(d => d.respuestas.forEach((r, i) => {
    if (r >= 1 && r <= 5) { suma[i] += r; cuenta[i]++; } else if (r === 0) noAplica[i]++;
  }));
  const grupo = idxs => {
    let s = 0, c = 0;
    idxs.forEach(i => { s += suma[i]; c += cuenta[i]; });
    return c ? s / c : null;
  };
  let inicio = 0;
  const dims = INSTRUMENTO.dimensiones.map(d => {
    const idxs = d.preguntas.map((_, k) => inicio + k);
    inicio += d.preguntas.length;
    return { nombre: d.nombre, valor: grupo(idxs) };
  });
  const ejes = (INSTRUMENTO.ejesRadar || []).map(e => ({ nombre: e.nombre, valor: grupo(e.preguntas.map(p => p - 1)) }));
  return {
    promPreg: suma.map((s, i) => cuenta[i] ? s / cuenta[i] : null),
    noAplica,
    dims,
    ejes,
    general: grupo([...Array(n).keys()])
  };
}

// Estima cuántos alumnos distintos hay detrás de un conjunto de evaluaciones:
// en cada ciclo+grupo, la materia con más respuestas (un alumno evalúa todas sus
// materias); luego suma. Sirve para el mínimo de anonimato.
function evdAlumnos(docs) {
  const porGrupo = new Map();
  docs.forEach(d => {
    const g = `${d.ciclo || ''}|${d.codigoGrupo || ''}`;
    if (!porGrupo.has(g)) porGrupo.set(g, new Map());
    const m = porGrupo.get(g);
    m.set(d.materiaId, (m.get(d.materiaId) || 0) + 1);
  });
  let total = 0;
  porGrupo.forEach(m => { total += Math.max(...m.values()); });
  return total;
}

// Agrupa por profesor (con su número estimado de alumnos).
function evdPorProfesor(docs) {
  const mapa = new Map();
  docs.forEach(d => {
    if (!mapa.has(d.profesorId)) mapa.set(d.profesorId, { id: d.profesorId, nombre: d.profesorNombre || 'Profesor', docs: [], materias: new Set() });
    const p = mapa.get(d.profesorId);
    p.docs.push(d);
    p.materias.add(d.materiaId);
  });
  return [...mapa.values()].map(p => ({ ...p, alumnos: evdAlumnos(p.docs) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

// ── Dibujos ──
function evdTarjetasDimension(dims, referencia) {
  return dims.map((d, i) => {
    const ref = referencia ? referencia[i].valor : null;
    const dif = (ref != null && d.valor != null) ? d.valor - ref : null;
    return `
    <div class="evd-dim" style="border-left-color:${evdColor(d.valor)}">
      <span>${evdEsc(d.nombre)}</span>
      <b style="color:${evdColor(d.valor)}">${evdFmt(d.valor)}</b>
      ${dif != null ? `<small>${dif >= 0 ? '+' : ''}${dif.toFixed(2)} vs carrera</small>` : ''}
    </div>`;
  }).join('');
}

// Radar SVG. Escala 0–5 desde el centro, anillos en 1..5.
// opciones.compacto: más chico, sin nombres (solo valores; mismo orden que el grande).
function evdRadar(series, etiquetas, opciones = {}) {
  const N = etiquetas.length;
  if (N < 3) return '';
  const compacto = !!opciones.compacto;
  const W = compacto ? 300 : 540, H = compacto ? 290 : 400, cx = W / 2, cy = H / 2, R = compacto ? 100 : 125;
  const punto = (i, v) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / N;
    return [cx + Math.cos(a) * R * (v / 5), cy + Math.sin(a) * R * (v / 5)];
  };
  const poligono = vals => vals.map((v, i) => punto(i, v).map(n => n.toFixed(1)).join(',')).join(' ');

  let svg = `<svg class="evd-radar" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfica de radar">`;
  for (let r = 1; r <= 5; r++) {
    svg += `<polygon points="${poligono(Array(N).fill(r))}" fill="${r === 5 ? '#fafafa' : 'none'}" stroke="#e0e0e0" stroke-width="1"/>`;
  }
  for (let i = 0; i < N; i++) {
    const [x, y] = punto(i, 5);
    svg += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e0e0e0"/>`;
  }
  if (!compacto) for (let r = 1; r <= 5; r++) {
    svg += `<text x="${cx + 3}" y="${(cy - R * r / 5 + 4).toFixed(1)}" font-size="10" fill="#aaa">${r}</text>`;
  }
  series.forEach(s => {
    const vals = s.valores.map(v => v == null ? 0 : v);
    svg += `<polygon points="${poligono(vals)}" fill="${s.punteado ? 'none' : s.color}" fill-opacity="0.18"
      stroke="${s.color}" stroke-width="${s.punteado ? 1.5 : 2.5}" ${s.punteado ? 'stroke-dasharray="5 4"' : ''}/>`;
    if (!s.punteado) vals.forEach((v, i) => {
      const [x, y] = punto(i, v);
      svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="${s.color}"/>`;
    });
  });
  // Etiquetas (en dos renglones si son largas) con su valor
  const principal = series[series.length - 1].valores;
  if (compacto) {
    principal.forEach((v, i) => {
      const [x, y] = punto(i, 6.3);
      svg += `<text x="${x.toFixed(1)}" y="${(y + 5).toFixed(1)}" font-size="15" font-weight="700" text-anchor="middle" fill="${evdColor(v)}">${evdFmt(v)}</text>`;
    });
    return svg + '</svg>';
  }
  etiquetas.forEach((et, i) => {
    const [x, y] = punto(i, 6.1);
    const ancla = Math.abs(x - cx) < 10 ? 'middle' : (x > cx ? 'start' : 'end');
    const lineas = evdPartir(et);
    const y0 = y - (lineas.length - 1) * 6;
    svg += `<text x="${x.toFixed(1)}" y="${y0.toFixed(1)}" font-size="11.5" fill="#444" text-anchor="${ancla}">`;
    lineas.forEach((l, k) => { svg += `<tspan x="${x.toFixed(1)}" dy="${k ? 13 : 0}">${evdEsc(l)}</tspan>`; });
    svg += `<tspan x="${x.toFixed(1)}" dy="13" font-weight="700" fill="${evdColor(principal[i])}">${evdFmt(principal[i])}</tspan></text>`;
  });
  return svg + '</svg>';
}

function evdPartir(txt) {
  if (txt.length <= 14) return [txt];
  const medio = Math.floor(txt.length / 2);
  let corte = txt.lastIndexOf(' ', medio);
  if (corte < 0) corte = txt.indexOf(' ', medio);
  return corte < 0 ? [txt] : [txt.slice(0, corte), txt.slice(corte + 1)];
}

function evdColor(v) {
  if (v == null) return '#9e9e9e';
  if (v >= 4.5) return '#1b7a3d';
  if (v >= 4) return '#2e9e57';
  if (v >= 3) return '#e08a00';
  return '#c62828';
}
function evdFmt(v) { return v == null ? '—' : v.toFixed(2); }
function evdEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function evdEstilos() {
  if (document.getElementById('evdEstilos')) return;
  const st = document.createElement('style');
  st.id = 'evdEstilos';
  st.textContent = `
    #evdContenido { color:#333; }
    .evd-vacio { background:#fff; padding:30px; border-radius:10px; text-align:center; color:#888; }
    .evd-error { color:#c62828; }
    .evd-herramientas { display:flex; gap:12px; align-items:center; flex-wrap:wrap; margin:16px 0; }
    .evd-herramientas label { font-weight:600; color:#555; display:flex; gap:8px; align-items:center; }
    .evd-herramientas select { padding:8px 12px; border:1px solid #ddd; border-radius:6px; }
    .evd-btn { padding:9px 16px; border:none; border-radius:8px; background:#6A2135; color:#fff; font-weight:600; cursor:pointer; white-space:nowrap; }
    .evd-btn-sec { background:#fff; color:#6A2135; border:1.5px solid #6A2135; }
    .evd-resumen { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; margin-bottom:16px; }
    .evd-dato { background:#fff; border-radius:10px; padding:16px; text-align:center; box-shadow:0 1px 3px rgba(0,0,0,.08); }
    .evd-dato b { display:block; font-size:1.8rem; color:#6A2135; }
    .evd-dato span { color:#777; font-size:.9rem; }
    .evd-caja { background:#fff; border-radius:10px; padding:20px; margin-bottom:16px; box-shadow:0 1px 3px rgba(0,0,0,.08); }
    .evd-caja h3 { margin:0 0 12px; color:#6A2135; }
    .evd-nota { color:#888; font-size:.88rem; margin:4px 0 12px; }
    .evd-radar-fila { display:flex; flex-wrap:wrap; gap:20px; align-items:center; justify-content:center; }
    .evd-radar-fila > :first-child { flex:1 1 380px; max-width:540px; }
    .evd-radar { width:100%; height:auto; display:block; }
    .evd-dims { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; flex:1 1 260px; }
    .evd-dim { border-left:5px solid #ccc; background:#fafafa; border-radius:8px; padding:10px 12px; display:flex; flex-direction:column; }
    .evd-dim span { color:#555; font-size:.9rem; }
    .evd-dim b { font-size:1.5rem; }
    .evd-dim small { color:#888; }
    .evd-leyenda { display:flex; gap:16px; justify-content:center; font-size:.85rem; color:#555; }
    .evd-leyenda i { display:inline-block; width:18px; height:4px; margin-right:6px; vertical-align:middle; border-radius:2px; }
    .evd-leyenda i.evd-punteado { background:none; border-top:2px dashed #9e9e9e; height:0; }
    .evd-profes { display:flex; flex-direction:column; gap:8px; }
    .evd-profe { display:flex; align-items:center; gap:12px; padding:10px 12px; border:1.5px solid #eee; border-radius:8px; flex-wrap:wrap; }
    .evd-profe-info { flex:1; min-width:180px; display:flex; flex-direction:column; }
    .evd-profe-info small { color:#888; }
    .evd-oculto { opacity:.6; }
    .evd-pill { color:#fff; font-weight:700; border-radius:20px; padding:4px 12px; }
    .evd-pocas { color:#999; font-size:.85rem; font-style:italic; }
    .evd-cabeza { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:10px; }
    .evd-cabeza h3 { margin:0; }
    .evd-cabeza small { color:#888; }
    .evd-tabla { width:100%; border-collapse:collapse; font-size:.92rem; }
    .evd-tabla th, .evd-tabla td { text-align:left; padding:8px; border-bottom:1px solid #eee; }
    .evd-tabla th { color:#6A2135; }
    .evd-dim-titulo { margin:18px 0 8px; color:#555; }
    .evd-preg { display:grid; grid-template-columns:1fr 140px 44px; gap:10px; align-items:center; padding:6px 0; border-bottom:1px solid #f3f3f3; font-size:.9rem; }
    .evd-preg small { color:#999; }
    .evd-barra { background:#eee; height:10px; border-radius:5px; overflow:hidden; }
    .evd-barra div { height:100%; border-radius:5px; }
    .evd-ficha { display:grid; grid-template-columns:220px minmax(0,1.5fr) minmax(0,1fr); gap:24px; align-items:start; }
    .evd-ficha h4 { margin:0; color:#6A2135; }
    .evd-ficha-persona { display:flex; flex-direction:column; align-items:center; text-align:center; gap:6px; }
    .evd-ficha-persona h3 { margin:6px 0 4px; }
    .evd-ficha-persona small { color:#888; }
    .evd-avatar { width:130px; height:130px; border-radius:50%; background:#f8eef1; color:#6A2135; border:3px solid #6A2135;
      display:flex; align-items:center; justify-content:center; font-size:2.6rem; font-weight:700; }
    .evd-radar-bloque { text-align:center; }
    .evd-radar-bloque small { color:#888; display:block; }
    .evd-radar-pares { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:8px; }
    .evd-pocas-caja { padding:40px 0; }
    .evd-ficha-materias { display:flex; flex-direction:column; gap:12px; }
    .evd-leyenda-izq { justify-content:flex-start; }
    .evd-mat { border:1.5px solid #eee; border-left:5px solid var(--evd-o); border-radius:8px; padding:10px 12px; }
    .evd-mat summary { display:flex; justify-content:space-between; align-items:center; gap:10px; cursor:pointer; }
    .evd-mat summary::before { content:'›'; font-size:1.3rem; line-height:1; color:var(--evd-o); }
    .evd-mat[open] summary::before { transform:rotate(90deg); }
    .evd-mat[open] summary { margin-bottom:8px; }
    .evd-mat summary span { flex:1; min-width:0; display:flex; flex-direction:column; }
    .evd-mat summary small { color:#888; }
    .evd-origen { display:grid; grid-template-columns:auto auto; align-items:center; gap:2px 10px; padding:6px 10px;
      border-left:5px solid var(--evd-o); border-radius:6px; background:#fafafa; text-align:left; }
    .evd-origen-nombre { color:var(--evd-o); font-weight:700; font-size:.9rem; }
    .evd-origen .evd-pill { justify-self:end; }
    .evd-origen small { grid-column:1 / -1; color:#888; }
    [data-evd-medalla] { display:inline-flex; flex-wrap:wrap; gap:8px 14px; align-items:center; }
    [data-evd-medalla]:empty { display:none; }
    .evd-medallas { display:flex; flex-wrap:wrap; gap:8px 14px; justify-content:center; }
    .evd-profe .evd-origen { width:170px; box-sizing:border-box; }
    .evd-ficha-persona .evd-origen { width:100%; box-sizing:border-box; }
    .evd-mat-fila { display:grid; grid-template-columns:92px 1fr 38px; gap:8px; align-items:center; font-size:.8rem; margin:4px 0; }
    .evd-mat-fila span { color:#555; line-height:1.1; }
    .evd-mat-barras { display:flex; flex-direction:column; gap:2px; background:#fafafa; }
    .evd-mb { height:8px; border-radius:0 4px 4px 0; }
    .evd-mb-carr { background:#cfcfcf; }
    @media (max-width:1000px) { .evd-ficha { grid-template-columns:1fr; } }
    .evd-coment { margin:0 0 10px; padding:10px 14px; background:#f8eef1; border-left:4px solid #6A2135; border-radius:6px; white-space:pre-wrap; }
    .evd-coment-acad { background:#eaf2fb; border-left-color:#1565C0; }
    @media (max-width:600px) {
      .evd-preg { grid-template-columns:1fr 44px; }
      .evd-preg .evd-barra { grid-column:1 / -1; grid-row:2; }
    }`;
  document.head.appendChild(st);
}
