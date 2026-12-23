// ============================================================================
// CONTROL PROFESOR - JAVASCRIPT LIMPIO Y ORGANIZADO
// Archivo: controlProfesor.js
// ============================================================================

// Variables globales
let usuarioActual = null;
let asignacionActual = null;
let alumnosMateria = [];
let carrerasData = [];
let cargandoAlumnos = false; // Control para evitar duplicados y lecturas extra
let tieneExamenFinalActual = false; // Indica si la carrera de la materia actual usa examen final
let esMaestriaActual = false;       // Indica si la carrera es Maestría (1 parcial + 1 falta)

// ============================================================================
// SECCIÓN 1: INICIALIZACIÓN Y AUTENTICACIÓN
// ============================================================================

// Verificar autenticación
firebase.auth().onAuthStateChanged(async (user) => {
  if (!user) {
    window.location.href = 'https://ilbcontrol.mx/sice';
    return;
  }
  
  try {
    const userData = await obtenerUsuarioConCache(user.uid);

    if (!userData) {
      alert('Usuario no encontrado');
      await firebase.auth().signOut();
      window.location.href = 'https://ilbcontrol.mx/sice';
      return;
    }

    if (userData.rol !== 'profesor' && userData.rol !== 'coordinador') {
      alert('Acceso denegado. Solo profesores y coordinadores.');
      await firebase.auth().signOut();
      window.location.href = 'https://ilbcontrol.mx/sice';
      return;
    }

    usuarioActual = userData;

    console.log('Usuario autenticado:', usuarioActual.nombre);

    // Actualizar UI
    document.getElementById('userName').textContent = usuarioActual.nombre;
    document.getElementById('userEmail').textContent = user.email;
    document.getElementById('profesorInfo').textContent = `Bienvenido(a), ${usuarioActual.nombre}`;

    // Cargar carreras
    await cargarInfoCarreras();

    // Mostrar botón de volver si es coordinador
    if (usuarioActual.rol === 'coordinador') {
      document.getElementById('btnVolverCoord').style.display = 'inline-block';
    }

    // Mostrar menú principal al iniciar
    document.getElementById('menuMaterias').style.display = 'grid';

    // Inicializar módulo de reportes prefecto
    if (typeof inicializarReportesProfesor === 'function') {
      await inicializarReportesProfesor(usuarioActual.uid);
    }
    
  } catch (error) {
    console.error('Error al cargar usuario:', error);
    alert('Error al cargar información del usuario');
  }
});

async function cargarInfoCarreras() {
  try {
    const carrerasSnap = await db.collection('carreras').get();
    carrerasData = [];
    
    carrerasSnap.forEach(doc => {
      carrerasData.push({
        id: doc.id,
        ...doc.data()
      });
    });
    
    console.log('Carreras cargadas:', carrerasData.length);
  } catch (error) {
    console.error('Error al cargar carreras:', error);
  }
}

// ============================================================================
// SECCIÓN 2: GESTIÓN DE MATERIAS
// ============================================================================

async function mostrarMisMaterias() {
  try {
    console.log('=== Cargando materias del profesor ===');
    console.log('Profesor ID:', usuarioActual.uid);
    
    // Mostrar sección de materias, ocultar otras
    document.getElementById('menuMaterias').style.display = 'none';
    document.getElementById('seccionMaterias').style.display = 'block';
    document.getElementById('seccionCalificaciones').style.display = 'none';
    document.getElementById('seccionConfiguracion').style.display = 'none';
    document.getElementById('btnVolverMenu').style.display = 'inline-block';
    
    const container = document.getElementById('listaMaterias');
    container.innerHTML = '<p style="text-align: center; color: #999;">Cargando materias...</p>';
    
    //  SCROLL A LA SECCIÓN DE MATERIAS (temprano)
    setTimeout(() => {
      const seccionMaterias = document.getElementById('seccionMaterias');
      if (seccionMaterias) {
        seccionMaterias.scrollIntoView({ 
          behavior: 'smooth',
          block: 'start'
        });
      }
    }, 100);
    
    // Buscar asignaciones activas del profesor (SIN orderBy para evitar índice)
    const asignacionesSnap = await db.collection('profesorMaterias')
      .where('profesorId', '==', usuarioActual.uid)
      .where('activa', '==', true)
      .get();
    
    console.log('Asignaciones encontradas:', asignacionesSnap.size);
    
    if (asignacionesSnap.empty) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px; color: #999;">
          <p>No tienes materias asignadas actualmente</p>
        </div>
      `;
      return;
    }
    
    // Convertir a array y ordenar manualmente
    const asignaciones = [];
    asignacionesSnap.forEach(doc => {
      asignaciones.push({ id: doc.id, ...doc.data() });
    });
    
    console.log('Materias obtenidas:', asignaciones.length);
    
    // Ordenar por periodo y turno en JavaScript
    asignaciones.sort((a, b) => {
      const periodoA = a.periodo || 1;
      const periodoB = b.periodo || 1;
      if (periodoA !== periodoB) return periodoB - periodoA; // Más reciente primero
      
      const turnoA = a.turno || 1;
      const turnoB = b.turno || 1;
      return turnoA - turnoB;
    });
    
    // Helper: convierte hex a rgba con opacidad dada
    function hexToRgba(hex, alpha) {
      const h = (hex || '#888888').replace('#', '');
      const r = parseInt(h.slice(0, 2), 16) || 0;
      const g = parseInt(h.slice(2, 4), 16) || 0;
      const b = parseInt(h.slice(4, 6), 16) || 0;
      return `rgba(${r},${g},${b},${alpha})`;
    }

    const CARRERAS_TECNICO = new Set(['TIAC', 'TA', 'TC', 'TI', 'TT']);

    function getColorCarrera(carreraId, carrera) {
      if (CARRERAS_TECNICO.has(carreraId)) return '#8B3A22';
      const codigo = carrera?.codigo || '';
      const nombre = carrera?.nombre || '';
      if (codigo.startsWith('M') || nombre.toLowerCase().startsWith('maestr')) return '#3B3FAA';
      return carrera?.color || '#888888';
    }

    // Agrupar por carreraId → periodo
    const materiasPorCarrera = {};
    asignaciones.forEach(asignacion => {
      const cid = asignacion.carreraId || 'sin_carrera';
      if (!materiasPorCarrera[cid]) materiasPorCarrera[cid] = {};
      const periodo = asignacion.periodo || 1;
      if (!materiasPorCarrera[cid][periodo]) materiasPorCarrera[cid][periodo] = [];
      materiasPorCarrera[cid][periodo].push(asignacion);
    });

    // Ordenar: Maestría primero → Carreras regulares → Técnico al final
    function getPrioridadCarrera(carreraId, carrera) {
      if (CARRERAS_TECNICO.has(carreraId)) return 2;
      const codigo = carrera?.codigo || '';
      const nombre = carrera?.nombre || '';
      if (codigo.startsWith('M') || nombre.toLowerCase().startsWith('maestr')) return 0;
      return 1;
    }

    const carrerasOrdenadas = Object.keys(materiasPorCarrera).sort((a, b) => {
      const carreraA = carrerasData.find(c => c.id === a);
      const carreraB = carrerasData.find(c => c.id === b);
      const prioA = getPrioridadCarrera(a, carreraA);
      const prioB = getPrioridadCarrera(b, carreraB);
      if (prioA !== prioB) return prioA - prioB;
      const nomA = (carreraA?.nombre || a).toLowerCase();
      const nomB = (carreraB?.nombre || b).toLowerCase();
      return nomA.localeCompare(nomB);
    });

    console.log('Carreras agrupadas:', carrerasOrdenadas);

    // Generar HTML
    let html = '';

    carrerasOrdenadas.forEach(carreraId => {
      const carrera = carrerasData.find(c => c.id === carreraId);
      const color = getColorCarrera(carreraId, carrera);
      const bgColor = hexToRgba(color, 0.07);
      const borderColor = hexToRgba(color, 0.3);
      const nombreCarrera = carrera?.nombre || carreraId;

      const periodosOrdenados = Object.keys(materiasPorCarrera[carreraId]).sort((a, b) => b - a);

      html += `
        <div style="margin-bottom: 28px; border-radius: 12px; overflow: hidden; border: 1px solid ${borderColor};">
          <div style="background: ${color}; color: white; padding: 12px 18px;">
            <h3 style="margin: 0; font-size: 1rem; font-weight: 700;">${nombreCarrera}</h3>
          </div>
          <div style="background: ${bgColor}; padding: 16px;">
      `;

      periodosOrdenados.forEach(periodo => {
        const materias = materiasPorCarrera[carreraId][periodo];

        html += `
          <div style="margin-bottom: 15px;">
            <h4 style="color: ${color}; margin: 0 0 10px 0; font-size: 0.85rem; font-weight: 700;
                        text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.9;">Periodo ${periodo}</h4>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px;">
        `;

        materias.forEach(asignacion => {
          const turnosNombres = {1: 'Matutino', 2: 'Vespertino', 3: 'Nocturno', 4: 'Sabatino'};
          const turnoNombre = asignacion.turnoNombre || turnosNombres[asignacion.turno] || 'Sin turno';

          html += `
            <div class="card-profesor" onclick="verCalificacionesMateria('${asignacion.id}')">
              <h3>${asignacion.materiaNombre}</h3>
              <p style="margin: 5px 0; color: #666;">
                <strong>Código Grupo:</strong> ${asignacion.codigoGrupo || 'N/A'}<br>
                <strong>Turno:</strong> ${turnoNombre}
              </p>
            </div>
          `;
        });

        html += `
            </div>
          </div>
        `;
      });

      html += `
          </div>
        </div>
      `;
    });

    console.log('HTML generado, mostrando materias');
    container.innerHTML = html;
    
  } catch (error) {
    console.error('Error al cargar materias:', error);
    const container = document.getElementById('listaMaterias');
    container.innerHTML = `
      <div style="text-align: center; padding: 40px; color: #dc3545;">
        <p><strong>Error al cargar materias</strong></p>
        <p>${error.message}</p>
      </div>
    `;
  }
}

async function verCalificacionesMateria(asignacionId) {
  // Evitar ejecuciones si ya hay un proceso de carga activo
  if (cargandoAlumnos) return;

  try {
    console.log('=== Abriendo materia ===');
    console.log('Asignación ID:', asignacionId);
    
    // Ocultar menú, mostrar sección de calificaciones
    document.getElementById('menuMaterias').style.display = 'none';
    document.getElementById('seccionCalificaciones').style.display = 'block';
    document.getElementById('btnVolverMenu').style.display = 'inline-block';
    
    // Cargar datos de la asignación
    const asigDoc = await db.collection('profesorMaterias').doc(asignacionId).get();
    
    if (!asigDoc.exists) {
      alert('Asignación no encontrada');
      volverMenuProfe();
      return;
    }
    
    asignacionActual = {
      id: asignacionId,
      ...asigDoc.data()
    };

    // Determinar tipo de carrera
    const carreraActual = carrerasData.find(c => c.id === asignacionActual.carreraId);
    tieneExamenFinalActual = carreraActual?.tieneExamenFinal === true;
    esMaestriaActual = (carreraActual?.codigo || '').startsWith('M') ||
                       (carreraActual?.nombre || '').toLowerCase().startsWith('maestr') ||
                       carreraActual?.numeroParciales === 1;

    console.log('Asignación cargada:', asignacionActual);
    console.log('tieneExamenFinal:', tieneExamenFinalActual, '| esMaestria:', esMaestriaActual);
    
    // Mostrar información de la materia
    const turnosNombres = {1: 'Matutino', 2: 'Vespertino', 3: 'Nocturno', 4: 'Sabatino'};
    const turnoNombre = asignacionActual.turnoNombre || turnosNombres[asignacionActual.turno] || 'Sin turno';
    
    document.getElementById('contenedorMateriaCalif').innerHTML = `
      <h2 style="color: #6A2135; margin: 0 0 10px 0;">${asignacionActual.materiaNombre}</h2>
      <p style="color: #666; margin: 0;">
        <strong>Grupo:</strong> ${asignacionActual.codigoGrupo} | 
        <strong>Turno:</strong> ${turnoNombre} | 
        <strong>Periodo:</strong> ${asignacionActual.periodo}
      </p>
    `;
    
    // Cargar alumnos y calificaciones
    await cargarAlumnosYCalificaciones();
    
    // ✓ SCROLL AUTOMÁTICO SUAVE
    setTimeout(() => {
      const seccion = document.getElementById('seccionCalificaciones');
      if (seccion) {
        seccion.scrollIntoView({ 
          behavior: 'smooth',    // Scroll suave
          block: 'start'         // Alinear al inicio
        });
      }
    }, 300); // Esperar 300ms para que cargue el contenido
    
  } catch (error) {
    console.error('Error:', error);
    alert('Error al cargar la materia: ' + error.message);
  }
}

// ============================================================================
// SECCIÓN 3: CARGA DE ALUMNOS Y CALIFICACIONES
// ============================================================================

async function cargarAlumnosYCalificaciones() {
  // Bloqueo de seguridad para evitar duplicados y exceso de lecturas
  if (cargandoAlumnos) return;

  try {
    cargandoAlumnos = true;
    alumnosMateria = []; // Limpiar array antes de cargar

    const container = document.getElementById('tablaCalificaciones');
    container.innerHTML = '<p style="text-align: center; padding: 40px; color: #999;">Cargando alumnos...</p>';
    
    console.log('=== Cargando alumnos y calificaciones ===');
    console.log('Buscando alumnos del grupo:', asignacionActual.codigoGrupo);
    
    // Buscar alumnos del grupo
    const alumnosSnap = await db.collection('usuarios')
      .where('rol', '==', 'alumno')
      .where('codigoGrupo', '==', asignacionActual.codigoGrupo)
      .where('carreraId', '==', asignacionActual.carreraId)
      .where('activo', '==', true)
      .get();

    console.log('Alumnos normales encontrados:', alumnosSnap.size);

    // Query 1: coincidencia exacta con la asignación actual
    // Query 2: por materiaId + codigoGrupo (captura inscripciones con profesorMateriaId obsoleto)
    const [snapEspId, snapEspGrupo] = await Promise.all([
      db.collection('inscripcionesEspeciales')
        .where('profesorMateriaId', '==', asignacionActual.id)
        .where('activa', '==', true)
        .get(),
      db.collection('inscripcionesEspeciales')
        .where('materiaId', '==', asignacionActual.materiaId)
        .where('codigoGrupo', '==', asignacionActual.codigoGrupo)
        .where('activa', '==', true)
        .get()
    ]);

    // Merge deduplicado por alumnoId
    const _espSeen = new Set();
    const especialesSnap = { docs: [] };
    for (const snap of [snapEspId, snapEspGrupo]) {
      for (const doc of snap.docs) {
        const aid = doc.data().alumnoId;
        if (!_espSeen.has(aid)) {
          _espSeen.add(aid);
          especialesSnap.docs.push(doc);
        }
      }
    }

    console.log('Inscripciones especiales encontradas:', especialesSnap.docs.length,
      `(por ID: ${snapEspId.size}, por grupo: ${snapEspGrupo.size})`);
    
    // Cargar alumnos normales
    for (const doc of alumnosSnap.docs) {
      if (_espSeen.has(doc.id)) continue; // está en ambos: una sola fila, la de especial

      const alumno = {
        id: doc.id,
        ...doc.data(),
        tipoInscripcion: 'normal',
        calificaciones: {
          parcial1: null,
          parcial2: null,
          parcial3: null,
          falta1: null,
          falta2: null,
          falta3: null
        }
      };
      
      // Buscar calificaciones
      const docId = `${doc.id}_${asignacionActual.materiaId}`;
      const calDoc = await db.collection('calificaciones').doc(docId).get();
      
      if (calDoc.exists) {
        const data = calDoc.data();
        alumno.calificaciones.parcial1 = data.parciales?.parcial1 ?? null;
        alumno.calificaciones.parcial2 = data.parciales?.parcial2 ?? null;
        alumno.calificaciones.parcial3 = data.parciales?.parcial3 ?? null;
        alumno.calificaciones.falta1 = data.faltas?.falta1 ?? null;
        alumno.calificaciones.falta2 = data.faltas?.falta2 ?? null;
        alumno.calificaciones.falta3 = data.faltas?.falta3 ?? null;
      }
      
      alumnosMateria.push(alumno);
    }
    
    // Cargar alumnos especiales
    for (const doc of especialesSnap.docs) {
      const inscripcion = doc.data();
      
      const alumnoDoc = await db.collection('usuarios').doc(inscripcion.alumnoId).get();
      
      if (alumnoDoc.exists) {
        const alumnoData = alumnoDoc.data();

        if (alumnoData.activo === false) continue;

        const alumno = {
          id: inscripcion.alumnoId,
          nombre: alumnoData.nombre,
          matricula: alumnoData.matricula || inscripcion.alumnoMatricula,
          tipoInscripcion: 'especial',
          calificaciones: {
            parcial1: null,
            parcial2: null,
            parcial3: null,
            falta1: null,
            falta2: null,
            falta3: null
          }
        };
        
        // Buscar calificaciones
        const docId = `${inscripcion.alumnoId}_${asignacionActual.materiaId}`;
        const calDoc = await db.collection('calificaciones').doc(docId).get();
        
        if (calDoc.exists) {
          const data = calDoc.data();
          alumno.calificaciones.parcial1 = data.parciales?.parcial1 ?? null;
          alumno.calificaciones.parcial2 = data.parciales?.parcial2 ?? null;
          alumno.calificaciones.parcial3 = data.parciales?.parcial3 ?? null;
          alumno.calificaciones.falta1 = data.faltas?.falta1 ?? null;
          alumno.calificaciones.falta2 = data.faltas?.falta2 ?? null;
          alumno.calificaciones.falta3 = data.faltas?.falta3 ?? null;
        }
        
        alumnosMateria.push(alumno);
      }
    }
    
    // Ordenar alfabéticamente
    alumnosMateria.sort((a, b) => a.nombre.localeCompare(b.nombre));
    
    console.log('Total alumnos cargados:', alumnosMateria.length);
    
    if (alumnosMateria.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px; color: #999;">
          <p>No hay alumnos en este grupo</p>
          <p style="font-size: 0.9rem; margin-top: 10px;">Grupo: ${asignacionActual.codigoGrupo}</p>
        </div>
      `;
      cargandoAlumnos = false; // Liberar bloqueo
      return;
    }
    
    // Generar tabla
    generarTablaCalificaciones();
    
  } catch (error) {
    console.error('Error al cargar alumnos:', error);
    const container = document.getElementById('tablaCalificaciones');
    container.innerHTML = `
      <div style="text-align: center; padding: 40px; color: #dc3545;">
        <p><strong>Error al cargar alumnos</strong></p>
        <p style="font-size: 0.9rem;">${error.message}</p>
      </div>
    `;
  } finally {
    // Siempre liberar el bloqueo al terminar (éxito o error)
    cargandoAlumnos = false;
  }
}

// ============================================================================
// SECCIÓN 4: GENERAR TABLA DE CALIFICACIONES
// ============================================================================

function generarTablaCalificaciones() {
  const container = document.getElementById('tablaCalificaciones');

  // Encabezado según el tipo de carrera
  let encabezadoCols;
  if (esMaestriaActual) {
    encabezadoCols = `
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 120px;">Calificación</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px; background: rgba(255,152,0,0.45);">Faltas</th>`;
  } else if (tieneExamenFinalActual) {
    encabezadoCols = `
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px;">Parcial 1</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px; background: rgba(255,152,0,0.45);">Faltas</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px;">Parcial 2</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px; background: rgba(255,152,0,0.45);">Faltas</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 120px; background: rgba(106,33,53,0.5);">Examen Final</th>`;
  } else {
    encabezadoCols = `
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px;">Parcial 1</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px; background: rgba(255,152,0,0.45);">Faltas</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px;">Parcial 2</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px; background: rgba(255,152,0,0.45);">Faltas</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px;">Parcial 3</th>
      <th style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px; background: rgba(255,152,0,0.45);">Faltas</th>`;
  }

  let html = `
    <div style="overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 15px 0; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
      <table style="width: 100%; min-width: ${esMaestriaActual ? '550px' : tieneExamenFinalActual ? '850px' : '1000px'}; border-collapse: collapse; background: white;">
        <thead style="background: linear-gradient(135deg, #6A2135 0%, #6A3221 100%); color: white;">
          <tr>
            <th rowspan="2" style="padding: 12px; text-align: left; border: 1px solid rgba(255,255,255,0.2); min-width: 150px;">Alumno</th>
            <th rowspan="2" style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px;">Matrícula</th>
            ${encabezadoCols}
            <th rowspan="2" style="padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2); width: 100px;">Calificación</th>
          </tr>
        </thead>
        <tbody>
  `;

  alumnosMateria.forEach((alumno, index) => {
    const cal = alumno.calificaciones;

    // Calcular calificación usando la función centralizada
    const calificacion = esMaestriaActual
      ? (cal.parcial1 !== null && cal.parcial1 !== undefined ? cal.parcial1 : null)
      : calcularCalificacion(cal.parcial1, cal.parcial2, cal.parcial3, tieneExamenFinalActual);
    const calTexto = calificacion === null ? '-' : (calificacion === 'NP' ? 'NP' : String(redondearCalificacion(calificacion)));

    // Color de la calificación
    let colorCal = '#666';
    if (calificacion !== null) {
      if (calificacion === 'NP') colorCal = '#dc3545';
      else if (esReprobado(calificacion, tieneExamenFinalActual)) colorCal = '#dc3545';
      else if (calificacion >= 8) colorCal = '#4caf50';
      else colorCal = '#ff9800';
    }

    // Badge para alumnos especiales
    const badgeEspecial = alumno.tipoInscripcion === 'especial'
      ? '<span style="display: inline-block; padding: 2px 6px; background: #fff3e0; color: #e65100; border-radius: 4px; font-size: 0.75rem; font-weight: 600; margin-left: 5px;">ESPECIAL</span>'
      : '';

    let filaCols;
    if (esMaestriaActual) {
      filaCols = `
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
          ${generarCeldaCalificacion(cal.parcial1, index, 'p1')}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #f4ae90;">
          ${generarCeldaFalta(cal.falta1, index, 'f1')}
        </td>`;
    } else if (tieneExamenFinalActual) {
      filaCols = `
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
          ${generarCeldaCalificacion(cal.parcial1, index, 'p1')}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #f4ae90;">
          ${generarCeldaFalta(cal.falta1, index, 'f1')}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
          ${generarCeldaCalificacion(cal.parcial2, index, 'p2', cal.parcial1 == null)}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #f4ae90;">
          ${generarCeldaFalta(cal.falta2, index, 'f2', cal.parcial1 == null)}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #f3e5f5;">
          ${generarCeldaExamenFinal(cal.parcial3, cal.parcial1, cal.parcial2, index)}
        </td>`;
    } else {
      filaCols = `
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
          ${generarCeldaCalificacion(cal.parcial1, index, 'p1')}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #f4ae90;">
          ${generarCeldaFalta(cal.falta1, index, 'f1')}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
          ${generarCeldaCalificacion(cal.parcial2, index, 'p2', cal.parcial1 == null)}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #f4ae90;">
          ${generarCeldaFalta(cal.falta2, index, 'f2', cal.parcial1 == null)}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
          ${generarCeldaCalificacion(cal.parcial3, index, 'p3', cal.parcial2 == null)}
        </td>
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #f4ae90;">
          ${generarCeldaFalta(cal.falta3, index, 'f3', cal.parcial2 == null)}
        </td>`;
    }

    html += `
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 12px; border: 1px solid #ddd; font-weight: 600;">
          ${alumno.nombre || 'Sin nombre'}${badgeEspecial}
        </td>
        <td style="padding: 12px; border: 1px solid #ddd; text-align: center;">${alumno.matricula || 'N/A'}</td>
        ${filaCols}
        <td style="padding: 12px; border: 1px solid #ddd; text-align: center; font-weight: bold; font-size: 1.1rem; background: #f0f7ff; color: ${colorCal};">
          ${calTexto}
        </td>
      </tr>
    `;
  });

  html += `
        </tbody>
      </table>
    </div>

    <div style="text-align: center; color: #999; font-size: 0.85rem; margin-top: 10px; padding: 10px; background: #f5f5f5; border-radius: 6px;">
      ← Desliza horizontalmente para ver todas las columnas →
    </div>

    <div id="progresoGuardado" style="text-align: center; font-size: 0.9rem; min-height: 22px; margin-top: 8px;"></div>
    <button id="btnGuardarCalif" onclick="guardarCalificacionesProfe()"
            style="background: linear-gradient(135deg, #6A2135 0%, #6A3221 100%); color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1rem; width: 100%; max-width: 300px; margin: 10px auto 20px; display: block; transition: all 0.3s;">
      Guardar Calificaciones
    </button>
  `;

  container.innerHTML = html;

  console.log('Tabla generada correctamente');
}

function generarCeldaCalificacion(valor, index, parcial, deshabilitado = false) {
  if (valor !== null && valor !== undefined && valor !== '') {
    const color = valor === 'NP' ? '#dc3545' : '#4caf50';
    return `<span style="font-weight: bold; color: ${color};">${valor}</span>`;
  }
  if (deshabilitado) {
    return `<span style="color: #ccc; font-size: 1.1rem;" title="Guarda el parcial anterior primero">—</span>`;
  }
  return `
    <select id="cal_${index}_${parcial}"
            style="width: 80px; padding: 8px 4px; border: 2px solid #ddd; border-radius: 6px; text-align: center; font-weight: bold; font-size: 0.95rem;">
      <option value="">-</option>
      <option value="10">10</option>
      <option value="9">9</option>
      <option value="8">8</option>
      <option value="7">7</option>
      <option value="6">6</option>
      <option value="5">5</option>
      <option value="4">4</option>
      <option value="3">3</option>
      <option value="2">2</option>
      <option value="1">1</option>
      <option value="0">0</option>
      <option value="NP">NP</option>
    </select>
  `;
}

function generarCeldaFalta(valor, index, falta, deshabilitado = false) {
    // Si ya tiene valor guardado → mostrar con color semáforo + ícono
    if (valor !== null && valor !== undefined && valor !== '') {
        const num = parseInt(valor);
        let color;

        if (num === 0) {
            color = '#fff'; 
        } else if (num <= 2) {
            color = '#fff'; 
        } else {
            color = '#fff';
        }

        return `
          <div style="display:inline-flex; align-items:center; gap:4px;">
            <span style="font-weight:bold; color:${color}; font-size:1.05rem;">${valor}</span>
            
          </div>`;
    }

    // Si el parcial correspondiente no está guardado → campo bloqueado
    if (deshabilitado) {
      return `<span style="color: #ccc; font-size: 1.1rem;" title="Disponible al guardar el parcial correspondiente">—</span>`;
    }

    // Si no tiene valor → mostrar input con estilo claramente distinto al de calificaciones
    let opciones = '<option value="">-</option>';
    for (let i = 0; i <= 20; i++) {
        opciones += `<option value="${i}">${i}</option>`;
    }

    return `
      <select id="fal_${index}_${falta}"
              title="Número de faltas"
              style="width: 65px;
                     padding: 6px 4px;
                     border: 2px solid #ff9800;
                     border-radius: 6px;
                     text-align: center;
                     font-weight: bold;
                     font-size: 0.9rem;
                     background: #fff8e1;
                     color: #e65100;
                     cursor: pointer;">
        ${opciones}
      </select>`;
}

/**
 * Genera la celda de Examen Final para carreras con tieneExamenFinal = true.
 * Solo muestra el input si ambos parciales están guardados y avg(p1,p2) < 7.5.
 */
function generarCeldaExamenFinal(p3, p1, p2, index) {
  // Si algún parcial base no está guardado aún, no se puede mostrar el examen
  const p1Guardado = p1 !== null && p1 !== undefined;
  const p2Guardado = p2 !== null && p2 !== undefined;

  if (!p1Guardado || !p2Guardado) {
    return '<span style="color: #bbb; font-size: 0.85rem;">—</span>';
  }

  // NP en parciales → no aplica examen final
  if (p1 === 'NP' || p2 === 'NP') {
    return '<span style="color: #dc3545; font-weight: bold;">NP</span>';
  }

  const avg12 = (parseFloat(p1) + parseFloat(p2)) / 2;

  if (avg12 >= 7.5) {
    return '<span style="color: #4caf50; font-weight: bold; font-size: 0.85rem;">Aprobado</span>';
  }

  if (avg12 < 6) {
    return '<span style="color: #dc3545; font-size: 0.8rem;">Sin derecho</span>';
  }

  // 6 <= avg < 7.5 → requiere examen final
  if (p3 !== null && p3 !== undefined) {
    // Ya guardado → mostrar bloqueado
    const color = p3 === 'NP' ? '#dc3545' : '#4caf50';
    return `<span style="font-weight: bold; color: ${color};">${p3}</span>`;
  }

  // Pendiente → mostrar select editable
  return `
    <select id="cal_${index}_ef"
            style="width: 80px; padding: 8px 4px; border: 2px solid #9c27b0; border-radius: 6px; text-align: center; font-weight: bold; font-size: 0.95rem; background: #f3e5f5;">
      <option value="">-</option>
      <option value="10">10</option>
      <option value="9">9</option>
      <option value="8">8</option>
      <option value="7.5">7.5</option>
      <option value="7">7</option>
      <option value="6">6</option>
      <option value="5">5</option>
      <option value="4">4</option>
      <option value="3">3</option>
      <option value="2">2</option>
      <option value="1">1</option>
      <option value="0">0</option>
      <option value="NP">NP</option>
    </select>`;
}

// ============================================================================
// SECCIÓN 5: GUARDAR CALIFICACIONES
// ============================================================================

async function guardarCalificacionesProfe() {
  if (!confirm('¿Guardar las calificaciones y faltas?\n\nIMPORTANTE: No podrás modificarlas después.')) {
    return;
  }

  const btnGuardar = document.getElementById('btnGuardarCalif');
  const divProgreso = document.getElementById('progresoGuardado');
  const setProgreso = (msg, color = '#555') => {
    if (divProgreso) { divProgreso.textContent = msg; divProgreso.style.color = color; }
    console.log(msg);
  };

  if (btnGuardar) btnGuardar.disabled = true;
  setProgreso('Verificando datos del formulario...');

  try {
    // ── Fase 1: leer valores del formulario (sincrónico, sin red) ──────────────
    const filas = alumnosMateria.map((alumno, i) => {
      const inputP1 = document.getElementById(`cal_${i}_p1`);
      const inputP2 = esMaestriaActual ? null : document.getElementById(`cal_${i}_p2`);
      const inputP3 = esMaestriaActual ? null : tieneExamenFinalActual
        ? document.getElementById(`cal_${i}_ef`)
        : document.getElementById(`cal_${i}_p3`);
      const inputF1 = document.getElementById(`fal_${i}_f1`);
      const inputF2 = esMaestriaActual ? null : document.getElementById(`fal_${i}_f2`);
      const inputF3 = esMaestriaActual || tieneExamenFinalActual ? null : document.getElementById(`fal_${i}_f3`);

      const p1 = inputP1 ? inputP1.value : '';
      const p2 = inputP2 ? inputP2.value : '';
      const p3 = inputP3 ? inputP3.value : '';
      const f1 = inputF1 ? inputF1.value : '';
      const f2 = inputF2 ? inputF2.value : '';
      const f3 = inputF3 ? inputF3.value : '';

      const parcial1 = p1 === '' ? null : (p1 === 'NP' ? 'NP' : parseFloat(p1));
      const parcial2 = p2 === '' ? null : (p2 === 'NP' ? 'NP' : parseFloat(p2));
      const parcial3 = p3 === '' ? null : (p3 === 'NP' ? 'NP' : parseFloat(p3));

      const tieneParcial1 = parcial1 !== null || alumno.calificaciones.parcial1 !== null;
      const tieneParcial2 = parcial2 !== null || alumno.calificaciones.parcial2 !== null;
      const tieneParcial3 = !tieneExamenFinalActual && (parcial3 !== null || alumno.calificaciones.parcial3 !== null);

      const falta1 = tieneParcial1 ? (inputF1 ? (f1 === '' ? 0 : parseInt(f1)) : null) : null;
      const falta2 = esMaestriaActual ? null : tieneParcial2 ? (inputF2 ? (f2 === '' ? 0 : parseInt(f2)) : null) : null;
      const falta3 = esMaestriaActual || tieneExamenFinalActual ? null : tieneParcial3 ? (inputF3 ? (f3 === '' ? 0 : parseInt(f3)) : null) : null;

      const hayNuevasParciales =
        (alumno.calificaciones.parcial1 === null && parcial1 !== null) ||
        (alumno.calificaciones.parcial2 === null && parcial2 !== null) ||
        (alumno.calificaciones.parcial3 === null && parcial3 !== null);

      const hayNuevasFaltas =
        (alumno.calificaciones.falta1 === null && falta1 !== null) ||
        (alumno.calificaciones.falta2 === null && falta2 !== null) ||
        (!tieneExamenFinalActual && alumno.calificaciones.falta3 === null && falta3 !== null);

      return {
        alumno,
        docId: `${alumno.id}_${asignacionActual.materiaId}`,
        necesitaGuardar: hayNuevasParciales || hayNuevasFaltas,
        formValues: { parcial1, parcial2, parcial3, falta1, falta2, falta3 }
      };
    });

    const filasConCambios = filas.filter(f => f.necesitaGuardar);
    console.log(`Alumnos con cambios: ${filasConCambios.length} de ${alumnosMateria.length}`);

    if (filasConCambios.length === 0) {
      setProgreso('');
      if (btnGuardar) btnGuardar.disabled = false;
      alert('No hay calificaciones nuevas para guardar.');
      return;
    }

    // ── Fase 2: leer datos actuales de Firestore en paralelo (1 round-trip) ───
    setProgreso(`Leyendo ${filasConCambios.length} registro(s) de Firestore...`);
    const snapshots = await Promise.all(
      filasConCambios.map(f => db.collection('calificaciones').doc(f.docId).get())
    );

    // ── Fase 3: construir el batch (sin red, solo lógica) ──────────────────────
    setProgreso(`Preparando ${filasConCambios.length} calificacion(es)...`);
    const batch = db.batch();

    for (let j = 0; j < filasConCambios.length; j++) {
      const { alumno, docId, formValues } = filasConCambios[j];
      const { parcial1, parcial2, parcial3, falta1, falta2, falta3 } = formValues;
      const calDoc = snapshots[j];

      let datosActuales = {
        parciales: { parcial1: null, parcial2: null, parcial3: null },
        faltas:    { falta1: null,  falta2: null,  falta3: null  }
      };
      if (calDoc.exists) {
        const data = calDoc.data();
        datosActuales.parciales = data.parciales || datosActuales.parciales;
        datosActuales.faltas    = data.faltas    || datosActuales.faltas;
      }

      // Regla secuencial: P2 requiere P1 en BD; P3 requiere P2 en BD
      const nuevosParciales = {
        parcial1: datosActuales.parciales.parcial1 ?? parcial1,
        parcial2: datosActuales.parciales.parcial1 !== null
          ? (datosActuales.parciales.parcial2 ?? parcial2)
          : datosActuales.parciales.parcial2,
        parcial3: datosActuales.parciales.parcial2 !== null
          ? (datosActuales.parciales.parcial3 ?? parcial3)
          : datosActuales.parciales.parcial3
      };

      // Preservar faltas ya guardadas (falta2/falta3 son null para maestría/tieneExamenFinal desde arriba)
      const nuevasFaltas = {
        falta1: datosActuales.faltas.falta1 ?? falta1,
        falta2: datosActuales.faltas.falta2 ?? falta2,
        falta3: datosActuales.faltas.falta3 ?? falta3
      };

      const promedio = redondearCalificacion(esMaestriaActual
        ? nuevosParciales.parcial1
        : calcularCalificacion(
            nuevosParciales.parcial1,
            nuevosParciales.parcial2,
            nuevosParciales.parcial3,
            tieneExamenFinalActual
          ));

      console.log(`  [batch] ${alumno.nombre} → parciales:`, nuevosParciales, '| promedio:', promedio);

      batch.set(db.collection('calificaciones').doc(docId), {
        alumnoId:       alumno.id,
        alumnoNombre:   alumno.nombre,
        materiaId:      asignacionActual.materiaId,
        materiaNombre:  asignacionActual.materiaNombre,
        codigoGrupo:    asignacionActual.codigoGrupo,
        profesorId:     usuarioActual.uid,
        profesorNombre: usuarioActual.nombre,
        periodo:        asignacionActual.periodo,
        carreraId:      asignacionActual.carreraId,
        parciales:      nuevosParciales,
        faltas:         nuevasFaltas,
        promedio:       promedio,
        actualizadoPor: usuarioActual.uid,
        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
      });
    }

    // ── Fase 4: commit atómico (todo o nada) ──────────────────────────────────
    setProgreso(`Guardando ${filasConCambios.length} alumno(s)...`);
    await batch.commit();

    console.log(`\n=== GUARDADO COMPLETO: ${filasConCambios.length} alumnos ===`);
    setProgreso(`✓ ${filasConCambios.length} alumno(s) guardado(s)`, '#4caf50');

    alert(
      `¡CALIFICACIONES GUARDADAS!\n\n` +
      `${filasConCambios.length} alumno(s) actualizado(s)\n\n` +
      `Las calificaciones y faltas han sido guardadas correctamente.`
    );

    await cargarAlumnosYCalificaciones();

  } catch (error) {
    console.error('Error al guardar calificaciones:', error);
    setProgreso('Error al guardar. Ningún cambio fue aplicado.', '#dc3545');
    if (btnGuardar) btnGuardar.disabled = false;
    alert(
      `Error al guardar calificaciones:\n${error.message}\n\n` +
      `Ningún cambio fue guardado (la operación es todo o nada).\n` +
      `Verifica tu conexión e intenta de nuevo.`
    );
  }
}

// ============================================================================
// SECCIÓN 6: EXTRAORDINARIOS Y ETS
// ============================================================================

async function verExtraordinarios() {
  // Evitar sobrecarga de lecturas
  if (cargandoAlumnos) return;

  try {
    console.log('=== Abriendo extraordinarios ===');
    cargandoAlumnos = true;
    
    // Ocultar menú, mostrar sección de calificaciones
    document.getElementById('menuMaterias').style.display = 'none';
    document.getElementById('seccionCalificaciones').style.display = 'block';
    document.getElementById('btnVolverMenu').style.display = 'inline-block';
    
    const container = document.getElementById('contenedorMateriaCalif');
    container.innerHTML = '<h2 style="color: #dc3545;">Extraordinarios y ETS</h2>';
    
    const tablaContainer = document.getElementById('tablaCalificaciones');
    tablaContainer.innerHTML = '<p style="text-align: center; padding: 40px; color: #999;">Cargando materias...</p>';
    
    // SCROLL AUTOMÁTICO SUAVE (temprano, antes de cargar datos)
    setTimeout(() => {
      const seccion = document.getElementById('seccionCalificaciones');
      if (seccion) {
        seccion.scrollIntoView({ 
          behavior: 'smooth',
          block: 'start'
        });
      }
    }, 100);
    
    // Buscar todas las materias del profesor
    const asignacionesSnap = await db.collection('profesorMaterias')
      .where('profesorId', '==', usuarioActual.uid)
      .where('activa', '==', true)
      .get();
    
    console.log('Materias encontradas:', asignacionesSnap.size);
    
    if (asignacionesSnap.empty) {
      tablaContainer.innerHTML = `
        <div style="text-align: center; padding: 40px; color: #999;">
          <p>No tienes materias asignadas</p>
        </div>
      `;
      cargandoAlumnos = false;
      return;
    }
    
    let html = `
      <div style="background: #fff3e0; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #ff9800;">
        <strong>Extraordinarios y ETS</strong>
        <p style="margin: 10px 0 0 0;">Solo se muestran los alumnos con promedio menor a 6.</p>
      </div>
    `;
    
    let hayReprobados = false;
    
    // Procesar cada materia
    for (const asigDoc of asignacionesSnap.docs) {
      const asignacion = { id: asigDoc.id, ...asigDoc.data() };

      // Obtener tieneExamenFinal de la carrera (con caché sessionStorage)
      const tieneEFExtra = asignacion.carreraId
        ? await obtenerTieneExamenFinal(asignacion.carreraId)
        : false;

      console.log('\nProcesando materia:', asignacion.materiaNombre);
      
      // Buscar alumnos del grupo e inscripciones especiales en paralelo
      const [alumnosSnap, especialesSnap] = await Promise.all([
        db.collection('usuarios')
          .where('rol', '==', 'alumno')
          .where('codigoGrupo', '==', asignacion.codigoGrupo)
          .where('activo', '==', true)
          .get(),
        db.collection('inscripcionesEspeciales')
          .where('materiaId', '==', asignacion.materiaId)
          .where('codigoGrupo', '==', asignacion.codigoGrupo)
          .where('activa', '==', true)
          .get()
      ]);

      console.log('  Alumnos encontrados:', alumnosSnap.size + especialesSnap.size);

      const alumnosReprobados = [];
      const toN = v => (v !== null && v !== undefined && v !== 'NP') ? parseFloat(v) : (v === 'NP' ? 'NP' : null);

      // Calificaciones de alumnos normales — todas en paralelo
      const calDocsNormales = await Promise.all(
        alumnosSnap.docs.map(d =>
          db.collection('calificaciones').doc(`${d.id}_${asignacion.materiaId}`).get()
        )
      );

      alumnosSnap.docs.forEach((alumnoDoc, i) => {
        const calDoc = calDocsNormales[i];
        if (!calDoc.exists) return;
        const alumno = { id: alumnoDoc.id, ...alumnoDoc.data() };
        const data = calDoc.data();
        const p = data.parciales || {};
        const calificacion = calcularCalificacion(toN(p.parcial1), toN(p.parcial2), toN(p.parcial3), tieneEFExtra);
        if (calificacion !== null && (calificacion === 'NP' || calificacion < 6)) {
          alumnosReprobados.push({
            ...alumno,
            promedio: calificacion,
            extraordinario: data.extraordinario,
            ets: data.ets,
            materiaId: asignacion.materiaId
          });
        }
      });

      // Alumnos especiales — usuario + calificación en paralelo por alumno
      if (especialesSnap.size > 0) {
        const inscripciones = especialesSnap.docs.map(d => d.data());
        const [alumnosEspDocs, calDocsEsp] = await Promise.all([
          Promise.all(inscripciones.map(i => db.collection('usuarios').doc(i.alumnoId).get())),
          Promise.all(inscripciones.map(i => db.collection('calificaciones').doc(`${i.alumnoId}_${asignacion.materiaId}`).get()))
        ]);

        inscripciones.forEach((inscripcion, i) => {
          const alumnoDoc = alumnosEspDocs[i];
          const calDoc = calDocsEsp[i];
          if (!alumnoDoc.exists || !calDoc.exists) return;
          if (alumnosReprobados.some(a => a.id === inscripcion.alumnoId)) return; // ya salió por su grupo
          const alumno = alumnoDoc.data();
          const data = calDoc.data();
          const p = data.parciales || {};
          const calificacion = calcularCalificacion(toN(p.parcial1), toN(p.parcial2), toN(p.parcial3), tieneEFExtra);
          if (calificacion !== null && (calificacion === 'NP' || calificacion < 6)) {
            alumnosReprobados.push({
              id: inscripcion.alumnoId,
              nombre: alumno.nombre,
              matricula: alumno.matricula || inscripcion.alumnoMatricula,
              promedio: calificacion,
              extraordinario: data.extraordinario,
              ets: data.ets,
              materiaId: asignacion.materiaId,
              tipoInscripcion: 'especial'
            });
          }
        });
      }
      
      console.log('  Alumnos reprobados:', alumnosReprobados.length);
      
      // Solo mostrar la materia si tiene alumnos reprobados
      if (alumnosReprobados.length > 0) {
        hayReprobados = true;
        
        html += generarSeccionExtraordinarios(asignacion, alumnosReprobados, tieneEFExtra);
      }
    }
    
    if (!hayReprobados) {
      html += `
        <div style="text-align: center; padding: 40px; color: #4caf50;">
          <p style="font-size: 1.2rem; font-weight: 600;">No hay alumnos reprobados</p>
          <p style="color: #666; margin-top: 10px;">Todos los alumnos han aprobado sus materias</p>
        </div>
      `;
    } else {
      html += `
        <button onclick="guardarExtraordinarios()"
                style="background: linear-gradient(135deg, #dc3545 0%, #c62828 100%); color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1rem; width: 100%; max-width: 300px; margin: 20px auto; display: block;">
          Guardar Extraordinarios
        </button>
      `;
    }
    
    tablaContainer.innerHTML = html;
    
    console.log('Extraordinarios cargados correctamente');
    
  } catch (error) {
    console.error('Error:', error);
    alert('Error al cargar extraordinarios: ' + error.message);
  } finally {
    cargandoAlumnos = false;
  }
}

function calcularPromedio(parciales) {
  const tieneNP = parciales.parcial1 === 'NP' || parciales.parcial2 === 'NP' || parciales.parcial3 === 'NP';
  
  if (tieneNP) {
    return 'NP';
  }
  
  const cals = [parciales.parcial1, parciales.parcial2, parciales.parcial3]
    .filter(c => c !== null && c !== undefined)
    .map(c => parseFloat(c))
    .filter(c => !isNaN(c));
  
  if (cals.length > 0) {
    return cals.reduce((a, b) => a + b, 0) / cals.length;
  }
  
  return null;
}

function generarSeccionExtraordinarios(asignacion, alumnos, tieneEFExtra = false) {
  let html = `
    <div style="margin-bottom: 30px; border: 1px solid #e0e0e0; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
      <div style="background: linear-gradient(135deg, #dc3545 0%, #c62828 100%); color: white; padding: 15px;">
        <div style="font-weight: 700; font-size: 18px;">${asignacion.materiaNombre}</div>
        <div style="font-size: 14px; opacity: 0.9;">
          Grupo: ${asignacion.codigoGrupo} | ${alumnos.length} alumno(s) reprobado(s)
        </div>
      </div>

      <div style="overflow-x: auto; -webkit-overflow-scrolling: touch;">
        <table style="width: 100%; min-width: 600px; border-collapse: collapse;">
          <thead style="background: #f5f5f5;">
            <tr>
              <th style="padding: 12px; text-align: left; border: 1px solid #ddd;">Alumno</th>
              <th style="padding: 12px; text-align: center; border: 1px solid #ddd; width: 100px;">Matrícula</th>
              <th style="padding: 12px; text-align: center; border: 1px solid #ddd; width: 80px;">Calificación</th>
              <th style="padding: 12px; text-align: center; border: 1px solid #ddd; width: 100px; background: #fff3e0;">Extraordinario</th>
              ${!tieneEFExtra ? `<th style="padding: 12px; text-align: center; border: 1px solid #ddd; width: 100px; background: #ffebee;">ETS</th>` : ''}
            </tr>
          </thead>
          <tbody>
  `;

  alumnos.forEach((alumno, idx) => {
    const badgeEspecial = alumno.tipoInscripcion === 'especial'
      ? '<span style="display: inline-block; padding: 2px 6px; background: #fff3e0; color: #e65100; border-radius: 4px; font-size: 0.7rem; font-weight: 600; margin-left: 5px;">ESP</span>'
      : '';

    html += `
      <tr style="border-bottom: 1px solid #eee;">
        <td style="padding: 12px; border: 1px solid #ddd; font-weight: 600;">
          ${alumno.nombre}${badgeEspecial}
        </td>
        <td style="padding: 12px; border: 1px solid #ddd; text-align: center;">${alumno.matricula || 'N/A'}</td>
        <td style="padding: 12px; border: 1px solid #ddd; text-align: center; color: #dc3545; font-weight: bold;">${alumno.promedio === 'NP' ? 'NP' : String(redondearCalificacion(alumno.promedio))}</td>

        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #fff8e1;">
          ${alumno.extraordinario !== null && alumno.extraordinario !== undefined
            ? `<span style="font-weight: bold; color: #4caf50;">${redondearCalificacion(alumno.extraordinario)}</span>`
            : `<select id="ext_${idx}" data-alumno-id="${alumno.id}" data-materia-id="${asignacion.materiaId}" data-tipo="ext"
                       style="width: 70px; padding: 6px; border: 2px solid #ff9800; border-radius: 6px; text-align: center; font-weight: bold;">
                <option value="">-</option>
                ${generarOpcionesCalificacion()}
              </select>`
          }
        </td>

        ${!tieneEFExtra ? `
        <td style="padding: 8px; border: 1px solid #ddd; text-align: center; background: #fce4ec;">
          ${alumno.ets !== null && alumno.ets !== undefined
            ? `<span style="font-weight: bold; color: #4caf50;">${redondearCalificacion(alumno.ets)}</span>`
            : `<select id="ets_${idx}" data-alumno-id="${alumno.id}" data-materia-id="${asignacion.materiaId}" data-tipo="ets"
                       style="width: 70px; padding: 6px; border: 2px solid #dc3545; border-radius: 6px; text-align: center; font-weight: bold;">
                <option value="">-</option>
                ${generarOpcionesCalificacion()}
              </select>`
          }
        </td>` : ''}
      </tr>
    `;
  });
  
  html += `
          </tbody>
        </table>
      </div>
    </div>
  `;
  
  return html;
}

function generarOpcionesCalificacion() {
  return `
    <option value="10">10</option>
    <option value="9">9</option>
    <option value="8">8</option>
    <option value="7">7</option>
    <option value="6">6</option>
    <option value="5">5</option>
    <option value="4">4</option>
    <option value="3">3</option>
    <option value="2">2</option>
    <option value="1">1</option>
    <option value="0">0</option>
  `;
}

async function guardarExtraordinarios() {
  if (!confirm('¿Guardar las calificaciones de Extraordinario y ETS?\n\nEstas calificaciones pueden ser modificadas por el coordinador.')) {
    return;
  }

  try {
    let guardadas = 0;
    const elementos = document.querySelectorAll('[data-alumno-id][data-materia-id][data-tipo]');

    console.log('Elementos de extraordinarios encontrados:', elementos.length);

    for (const elem of elementos) {
      const valor = elem.value;
      if (valor === '' || valor === null) continue;

      const tipo = elem.dataset.tipo;
      const alumnoId = elem.dataset.alumnoId;
      const materiaId = elem.dataset.materiaId;
      const docId = `${alumnoId}_${materiaId}`;

      console.log(`Guardando ${tipo} para documento: ${docId}, valor: ${valor}`);

      const updateData = {
        actualizadoPor: usuarioActual.uid,
        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
      };

      if (tipo === 'ext') {
        updateData.extraordinario = redondearCalificacion(parseFloat(valor));
      } else if (tipo === 'ets') {
        updateData.ets = redondearCalificacion(parseFloat(valor));
      }

      await db.collection('calificaciones').doc(docId).set(updateData, { merge: true });

      guardadas++;
    }
    
    if (guardadas > 0) {
      alert(`¡Extraordinarios guardados!\n\n${guardadas} calificación(es) actualizada(s).`);
      verExtraordinarios(); // Recargar
    } else {
      alert('No hay calificaciones nuevas para guardar.');
    }
    
  } catch (error) {
    console.error('Error:', error);
    alert('Error al guardar extraordinarios: ' + error.message);
  }
}

// ============================================================================
// SECCIÓN 7: NAVEGACIÓN
// ============================================================================

function verReporte() {
  if (typeof verReportesProfesor === 'function') {
    verReportesProfesor();
  }
}

function volverMenuProfe() {
  // Ocultar todas las secciones
  document.getElementById('seccionCalificaciones').style.display = 'none';
  document.getElementById('seccionMaterias').style.display = 'none';
  document.getElementById('seccionConfiguracion').style.display = 'none';
  const secReportes = document.getElementById('seccionReportes');
  if (secReportes) secReportes.style.display = 'none';
  const secEval = document.getElementById('seccionMiEvaluacion');
  if (secEval) secEval.style.display = 'none';

  // Mostrar menú principal
  document.getElementById('menuMaterias').style.display = 'grid';
  document.getElementById('btnVolverMenu').style.display = 'none';
  
  // Limpiar variables
  asignacionActual = null;
  alumnosMateria = [];
  
  // SCROLL AL TOP DE LA PÁGINA
  window.scrollTo({ 
    top: 0, 
    behavior: 'smooth' 
  });
  
  console.log('Regresando al menú principal');
}

function volverCoordinador() {
  window.location.href = '../coordinador/controlCoordinador.html';
}

function verConfiguracion() {
  // Ocultar otras secciones
  document.getElementById('menuMaterias').style.display = 'none';
  document.getElementById('seccionMaterias').style.display = 'none';
  document.getElementById('seccionCalificaciones').style.display = 'none';
  
  // Mostrar configuración
  document.getElementById('seccionConfiguracion').style.display = 'block';
  document.getElementById('btnVolverMenu').style.display = 'inline-block';
  
  console.log('Mostrando configuración');
}

// ============================================================================
// SECCIÓN 8: CONFIGURACIÓN
// ============================================================================

async function cambiarPassword(event) {
  event.preventDefault();
  
  const passwordActual = document.getElementById('passwordActual').value;
  const passwordNueva = document.getElementById('passwordNueva').value;
  const passwordConfirm = document.getElementById('passwordConfirm').value;
  
  if (passwordNueva !== passwordConfirm) {
    alert('Las contraseñas no coinciden');
    return;
  }
  
  if (passwordNueva.length < 6) {
    alert('La contraseña debe tener al menos 6 caracteres');
    return;
  }
  
  try {
    const user = firebase.auth().currentUser;
    const credential = firebase.auth.EmailAuthProvider.credential(
      user.email,
      passwordActual
    );
    
    await user.reauthenticateWithCredential(credential);
    await user.updatePassword(passwordNueva);
    
    alert('Contraseña actualizada correctamente');
    document.getElementById('formPassword').reset();
    
  } catch (error) {
    console.error('Error:', error);
    if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-login-credentials') {
      alert('La contraseña actual no es correcta, intenta de nuevo');
    } else if (error.code === 'auth/requires-recent-login') {
      alert('Cierra sesión e inicia de nuevo para poder cambiar tu contraseña');
    } else {
      alert('No se pudo cambiar la contraseña, intenta más tarde');
    }
  }
}

async function cerrarSesion() {
  if (confirm('¿Cerrar sesión?')) {
    try {
      await firebase.auth().signOut();
      window.location.href = 'https://ilbcontrol.mx/sice';
    } catch (error) {
      console.error('Error:', error);
      alert('Error al cerrar sesión');
    }
  }
}


// ============================================================================
// SECCIÓN 9: UTILIDADES
// ============================================================================

function togglePassword(inputId) {
  const input = document.getElementById(inputId);
  const button = input.nextElementSibling;
  
  if (input.type === 'password') {
    input.type = 'text';
    button.innerHTML = '✕';
  } else {
    input.type = 'password';
    button.innerHTML = '👁‍🗨';
  }
}