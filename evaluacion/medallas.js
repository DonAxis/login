// =============================================================================
// Medallas de la evaluación docente (Top 1, 2, 3, 5 y 10) — dibujo y lectura
// =============================================================================
// Hay dos clases (sice/js/admin/topAutomatico.js):
//   FIJAS: una por semestre, se acumulan. PROVISIONAL: la del semestre en curso, cambia cada día.
// Documento config/topProfesores:
//   { premiaciones: { "2026-06_2026-12": { lugares: [uid, uid, ...], publicado } },
//     provisional: { clave, lugares, dia: 'YYYY-MM-DD' },
//     visibleProfesores: true/false }   ← ausente = los profesores NO ven sus medallas
// config es de lectura pública: aquí nunca van nombres ni calificaciones.
// Lo usan: panel del coordinador, "Mi Evaluación" del profesor y el admin.
// =============================================================================

const MED_NIVELES = [
  { hasta: 1,  num: 1,  color: '#F2B705', oscuro: '#B47B00', texto: '#5A3B00' }, // oro
  { hasta: 2,  num: 2,  color: '#B9C2CC', oscuro: '#7C8894', texto: '#2F3A45' }, // plata
  { hasta: 3,  num: 3,  color: '#D08A4E', oscuro: '#925322', texto: '#FFFFFF' }, // bronce
  { hasta: 5,  num: 5,  color: '#1E6FD0', oscuro: '#0F4389', texto: '#FFFFFF' }, // 4.º y 5.º
  { hasta: 10, num: 10, color: '#1F9D73', oscuro: '#0F6448', texto: '#FFFFFF' }  // 6.º al 10.º
];
const medNivel = lugar => MED_NIVELES.find(n => lugar <= n.hasta) || null;

// '2026-06_2026-12' → '6/26 a 12/26'
function medFechas(clave) {
  return String(clave).split('_').map(m => {
    const [anio, mes] = m.split('-');
    return `${Number(mes)}/${anio.slice(2)}`;
  }).join(' a ');
}

function medCopa(lugar, alto = 44) {
  const n = medNivel(lugar);
  if (!n) return '';
  const corona = n.num === 1
    ? '<path d="M20 13 18 2l7 5 7-7 7 7 7-5-2 11z" fill="#F2B705" stroke="#B47B00" stroke-width="1.5" stroke-linejoin="round"/>' : '';
  return `<svg viewBox="0 0 64 72" height="${alto}" width="${Math.round(alto * 64 / 72)}" role="img" aria-label="Top ${n.num}" style="flex:none;display:block">
    <path d="M15 21H5c0 13 5 20 14 22M49 21h10c0 13-5 20-14 22" fill="none" stroke="${n.oscuro}" stroke-width="5" stroke-linecap="round"/>
    <path d="M27 50h10v9H27z" fill="${n.oscuro}"/>
    <rect x="17" y="58" width="30" height="11" rx="3" fill="${n.color}" stroke="${n.oscuro}" stroke-width="2"/>
    <path d="M13 15h38v16c0 13-8 21-19 21S13 44 13 31z" fill="${n.color}" stroke="${n.oscuro}" stroke-width="2" stroke-linejoin="round"/>
    ${corona}
    <text x="32" y="41" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="${n.num === 10 ? 22 : 25}" fill="${n.texto}">${n.num}</text>
  </svg>`;
}

// Copa + "Top N" + fechas. extra = cuántas medallas más tiene (se muestra "+2")
function medInsignia(m, extra = 0) {
  const n = medNivel(m.lugar);
  if (!n) return '';
  const titulo = `Top ${n.num} de la evaluación docente, ${medFechas(m.clave)}${m.provisional ? '. Provisional: cambia mientras llegan evaluaciones' : ''}`;
  return `<span style="display:inline-flex;align-items:center;gap:8px;text-align:left;${m.provisional ? 'border:1.5px dashed #aaa;border-radius:10px;padding:3px 8px' : ''}" title="${titulo}">
      ${medCopa(m.lugar)}
      <span style="line-height:1.2;white-space:nowrap"><b style="color:${n.oscuro}">Top ${n.num}</b>${extra > 0 ? ` <small style="color:#666">+${extra}</small>` : ''}<br>
        <small style="color:#777">${m.provisional ? '<i>Provisional</i>' : medFechas(m.clave)}</small></span>
    </span>`;
}

// Una lectura por carga de página. Si falla, simplemente no hay medallas.
let _medDoc = null;
function medCargar(forzar = false) {
  if (!_medDoc || forzar) {
    _medDoc = db.collection('config').doc('topProfesores').get()
      .then(d => d.exists ? d.data() : {})
      .catch(e => { console.warn('Medallas:', e.message); _medDoc = null; return {}; });
  }
  return _medDoc;
}

// Medallas de un profesor: primero la provisional y luego las fijas, de la más nueva a la más
// vieja: [{ clave, lugar, provisional }]
function medDeProfesor(datos, profesorId) {
  const prov = (datos && datos.provisional) || null;
  const lugar = p => ((p && p.lugares) || []).indexOf(profesorId) + 1;
  const fijas = Object.entries((datos && datos.premiaciones) || {})
    // Una publicada a mano del semestre en curso no se repite: ya está la provisional
    .filter(([clave, p]) => !(prov && prov.clave === clave && !p.final))
    .map(([clave, p]) => ({ clave, lugar: lugar(p) }))
    .sort((a, b) => b.clave.split('_')[1].localeCompare(a.clave.split('_')[1]) || b.clave.localeCompare(a.clave));
  // Ya fija: la provisional de esas fechas dejó de contar
  const cerrada = prov && ((datos.premiaciones || {})[prov.clave] || {}).final;
  return [...(prov && !cerrada ? [{ clave: prov.clave, lugar: lugar(prov), provisional: true }] : []), ...fijas]
    .filter(m => m.lugar > 0 && medNivel(m.lugar));
}
