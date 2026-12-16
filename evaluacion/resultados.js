// =============================================================================
// Resultados de la evaluación docente — dibujo compartido
// =============================================================================
// Lo usan el panel del profesor (sice/js/profe/evaluacionProfesor.js) y la vista
// del alumno en /evaluacion/. Necesita preguntas.js (INSTRUMENTO) cargado antes.
// Recibe lo que manda la ventanilla: { alumnos, suma[21], cuenta[21] } o
// { alumnos, pocas: true }. Nunca hay respuestas individuales.
// (El panel del coordinador tiene su propia copia en evaluacionDocente.js.)
// =============================================================================

// Promedios por área y por eje del radar a partir de sumas/cuentas por pregunta
function evrAgregar(res) {
  if (!res || res.pocas || !Array.isArray(res.suma)) return null;
  const grupo = idxs => {
    let s = 0, c = 0;
    idxs.forEach(i => { s += res.suma[i] || 0; c += res.cuenta[i] || 0; });
    return c ? s / c : null;
  };
  let inicio = 0;
  const dims = INSTRUMENTO.dimensiones.map(d => {
    const idxs = d.preguntas.map((_, k) => inicio + k);
    inicio += d.preguntas.length;
    return { nombre: d.nombre, valor: grupo(idxs) };
  });
  const ejes = (INSTRUMENTO.ejesRadar || []).map(e => ({ nombre: e.nombre, valor: grupo(e.preguntas.map(p => p - 1)) }));
  return { dims, ejes, general: grupo([...Array(inicio).keys()]) };
}

function evrColor(v) {
  if (v == null) return '#9e9e9e';
  if (v >= 4.5) return '#1b7a3d';
  if (v >= 4) return '#2e9e57';
  if (v >= 3) return '#e08a00';
  return '#c62828';
}
function evrFmt(v) { return v == null ? '—' : v.toFixed(1); }
function evrEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Tarjetas de las 4 áreas
function evrDimensiones(agg) {
  return `<div class="evr-dims">${agg.dims.map(d => `
    <div class="evr-dim" style="border-left-color:${evrColor(d.valor)}">
      <span>${evrEsc(d.nombre)}</span>
      <b style="color:${evrColor(d.valor)}">${evrFmt(d.valor)}</b>
    </div>`).join('')}</div>`;
}

// Barras compactas de las 4 áreas (para listas)
function evrBarras(agg) {
  return agg.dims.map(d => `
    <div class="evr-fila">
      <span>${evrEsc(d.nombre)}</span>
      <div class="evr-barra"><div style="width:${d.valor ? d.valor / 5 * 100 : 0}%;background:${evrColor(d.valor)}"></div></div>
      <b style="color:${evrColor(d.valor)}">${evrFmt(d.valor)}</b>
    </div>`).join('');
}

// Radar SVG (escala 1–5). Etiquetas en dos renglones si son largas.
// extras (opcional): capas encima del radar base, [{ valores: [n por eje], color }].
// Lo usa el reporte del admin para comparar carreras contra toda la escuela. Las
// etiquetas siguen mostrando el valor del radar base.
function evrRadar(agg, extras = []) {
  const etiquetas = agg.ejes.map(e => e.nombre);
  const vals = agg.ejes.map(e => e.valor == null ? 0 : e.valor);
  const N = etiquetas.length;
  if (N < 3) return '';
  const W = 540, H = 400, cx = W / 2, cy = H / 2, R = 125;
  const punto = (i, v) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / N;
    return [cx + Math.cos(a) * R * (v / 5), cy + Math.sin(a) * R * (v / 5)];
  };
  const poligono = vs => vs.map((v, i) => punto(i, v).map(n => n.toFixed(1)).join(',')).join(' ');
  let svg = `<svg class="evr-radar" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfica de radar">`;
  for (let r = 1; r <= 5; r++) {
    svg += `<polygon points="${poligono(Array(N).fill(r))}" fill="${r === 5 ? '#fafafa' : 'none'}" stroke="#e0e0e0"/>`;
  }
  for (let i = 0; i < N; i++) {
    const [x, y] = punto(i, 5);
    svg += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#e0e0e0"/>`;
  }
  svg += `<polygon points="${poligono(vals)}" fill="#6A2135" fill-opacity="0.18" stroke="#6A2135" stroke-width="2.5"/>`;
  vals.forEach((v, i) => {
    const [x, y] = punto(i, v);
    svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#6A2135"/>`;
  });
  extras.forEach(ex => {
    const vs = ex.valores.map(v => v == null ? 0 : v);
    svg += `<polygon points="${poligono(vs)}" fill="${ex.color}" fill-opacity="0.12" stroke="${ex.color}" stroke-width="2.5" stroke-linejoin="round"/>`;
    vs.forEach((v, i) => {
      const [x, y] = punto(i, v);
      svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${ex.color}"/>`;
    });
  });
  etiquetas.forEach((et, i) => {
    const [x, y] = punto(i, 6.1);
    const ancla = Math.abs(x - cx) < 10 ? 'middle' : (x > cx ? 'start' : 'end');
    const lineas = evrPartir(et);
    const y0 = y - (lineas.length - 1) * 7;
    svg += `<text x="${x.toFixed(1)}" y="${y0.toFixed(1)}" font-size="13" fill="#444" text-anchor="${ancla}">`;
    lineas.forEach((l, k) => { svg += `<tspan x="${x.toFixed(1)}" dy="${k ? 15 : 0}">${evrEsc(l)}</tspan>`; });
    const v = agg.ejes[i].valor;
    svg += `<tspan x="${x.toFixed(1)}" dy="15" font-weight="700" fill="${evrColor(v)}">${evrFmt(v)}</tspan></text>`;
  });
  return svg + '</svg>';
}

function evrPartir(txt) {
  if (txt.length <= 14) return [txt];
  const medio = Math.floor(txt.length / 2);
  let corte = txt.lastIndexOf(' ', medio);
  if (corte < 0) corte = txt.indexOf(' ', medio);
  return corte < 0 ? [txt] : [txt.slice(0, corte), txt.slice(corte + 1)];
}

// Bloque completo: promedio grande + radar + 4 áreas, o aviso de pocas respuestas
function evrBloque(titulo, subtitulo, res, min) {
  const agg = evrAgregar(res);
  if (!agg) {
    return `<div class="evr-caja">
      <h3>${evrEsc(titulo)}</h3><small class="evr-sub">${evrEsc(subtitulo)}</small>
      <p class="evr-pocas">${min > 1
        ? `Todavía no hay suficientes respuestas para mostrar resultados (se necesitan al menos ${min} alumnos).`
        : 'Aún no hay respuestas.'}</p>
    </div>`;
  }
  return `<div class="evr-caja">
    <div class="evr-cabeza">
      <div><h3>${evrEsc(titulo)}</h3><small class="evr-sub">${evrEsc(subtitulo)}</small></div>
      <span class="evr-pill" style="background:${evrColor(agg.general)}">${evrFmt(agg.general)}</span>
    </div>
    ${evrRadar(agg)}
    ${evrDimensiones(agg)}
  </div>`;
}

const EVR_ESTILOS = `
  .evr-caja { background:#fff; border-radius:14px; padding:18px; margin-bottom:16px; box-shadow:0 1px 4px rgba(0,0,0,.08); color:#333; }
  .evr-caja h3 { margin:0; color:#6A2135; }
  .evr-sub { color:#888; display:block; margin-top:2px; }
  .evr-cabeza { display:flex; justify-content:space-between; align-items:center; gap:12px; }
  .evr-pill { color:#fff; font-weight:700; border-radius:20px; padding:6px 14px; font-size:1.3rem; white-space:nowrap; }
  .evr-radar { width:100%; max-width:540px; height:auto; display:block; margin:6px auto; }
  .evr-dims { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; }
  .evr-dim { border-left:5px solid #ccc; background:#fafafa; border-radius:8px; padding:10px 12px; display:flex; flex-direction:column; }
  .evr-dim span { color:#555; font-size:.88rem; }
  .evr-dim b { font-size:1.4rem; }
  .evr-pocas { color:#999; font-style:italic; margin:12px 0 4px; }
  .evr-nota { color:#888; font-size:.88rem; margin:0 0 14px; }
  .evr-fila { display:grid; grid-template-columns:minmax(90px,38%) 1fr 34px; gap:8px; align-items:center; font-size:.85rem; margin:5px 0; }
  .evr-fila span { color:#555; line-height:1.15; }
  .evr-barra { background:#eee; height:9px; border-radius:5px; overflow:hidden; }
  .evr-barra div { height:100%; border-radius:5px; }
  .evr-prof { border:1.5px solid #eee; border-radius:12px; padding:12px 14px; margin-bottom:10px; background:#fff; }
  .evr-prof-cab { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:6px; }
  .evr-prof-cab b { color:#333; }
  .evr-prof .evr-pill { font-size:1rem; padding:4px 12px; }
  .evr-btn { padding:9px 18px; border:1.5px solid #6A2135; background:#fff; color:#6A2135; border-radius:8px; font-weight:600; cursor:pointer; font-size:.95rem; }
`;
function evrEstilos() {
  if (document.getElementById('evrEstilos')) return;
  const st = document.createElement('style');
  st.id = 'evrEstilos';
  st.textContent = EVR_ESTILOS;
  document.head.appendChild(st);
}
