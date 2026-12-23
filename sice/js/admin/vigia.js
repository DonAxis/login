// Vigía — herramienta de mantenimiento puntual (panel admin, cuenta superadmin).
// `accionVigia()` ejecuta la tarea activa. Hoy no hay ninguna.
// Tareas anteriores: ver el historial de git.

function accionVigia() {
  _vgMostrar(
    '<h3 style="margin-top:0">Vigía</h3>' +
    '<p>No hay ninguna tarea de mantenimiento activa.</p>' +
    '<div style="text-align:right"><button onclick="_vgCerrar()">Cerrar</button></div>'
  );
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
