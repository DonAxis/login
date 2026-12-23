// =====================================================
// MODULES.JS - Módulos de Gestión
// =====================================================
// Contiene:
// - Gestión de Carreras (CRUD)
// - Gestión de Materias (CRUD con SATCA/TEPIC)
// - Gestión de Grupos (crear, editar, generar automático)
// - Gestión de Profesores (CRUD)
// - Gestión de Alumnos (CRUD, registro masivo)
// - Asignaciones Profesor-Materia
// - Gestión de Calificaciones
// - Generación de Reportes/PDFs
// - Promoción de semestre
// - Finalizar curso
// =====================================================

// ===== NAVEGACIÓN =====
async function mostrarSeccion(seccion) {
    // Ocultar menú y todas las secciones
    document.getElementById('menuPrincipal').style.display = 'none';
    document.querySelectorAll('.seccion-contenido').forEach(s => s.classList.remove('active'));

    // Mostrar sección seleccionada
    const seccionId = `seccion${seccion.charAt(0).toUpperCase() + seccion.slice(1)}`;
    const elemento = document.getElementById(seccionId);
    if (elemento) {
        elemento.classList.add('active');

        // Cargar datos de la sección
        switch (seccion) {
            case 'carreras':
                cargarCarreras();
                break;
            case 'materias':
                cargarMaterias();
                break;
            case 'grupos':
                cargarGrupos();
                break;
            case 'profesores':
                cargarProfesores();
                break;
            case 'alumnos':
                cargarAlumnos();
                break;
            case 'asignaciones':
                cargarAsignaciones();
                break;
            case 'inscripciones':
                cargarInscripciones();
                break;
            case 'calificaciones':
                cargarMateriasCalificaciones();
                break;
            case 'periodos':
                await cargarPeriodoActual();
                await cargarEstadisticasPeriodo();
                break;
            case 'reporteProfesores':
                cargarReporteProfesores();
                break;
            case 'boletaGlobal':
                inicializarBoletaGlobal(usuarioActual?.carreraId || null, esCoordinadorLimitado(), false, true);
                buscarAlumnoBoletaGlobal();
                break;
            case 'actas':
                inicializarSeccionActas();
                break;
            case 'evaluacionDocente':
                cargarEvaluacionDocente();
                break;
            case 'herramientas':
                // No precarga — botones bajo demanda
                break;
        }
    }
}

function volverMenu() {
    document.querySelectorAll('.seccion-contenido').forEach(s => s.classList.remove('active'));
    document.getElementById('menuPrincipal').style.display = 'grid';
}

// ===== GESTIÓN DE CARRERAS =====
async function cargarCarreras() {
    // Solo admin puede ver carreras
    if (usuarioActual.rol !== 'admin') {
        const container = document.getElementById('listaCarreras');
        container.innerHTML = '<div class="sin-datos">No tienes permisos para gestionar carreras</div>';
        return;
    }

    try {
        const snapshot = await db.collection('carreras').get();
        const container = document.getElementById('listaCarreras');

        if (snapshot.empty) {
            container.innerHTML = '<div class="sin-datos">No hay carreras registradas</div>';
            return;
        }

        let html = '';
        snapshot.forEach(doc => {
            const carrera = doc.data();
            html += `
 <div class="item">
 <div class="item-info">
 <h4>${carrera.nombre}</h4>
 <p>Código: ${carrera.codigo || 'N/A'}</p>
 </div>
 <div class="item-acciones">
 <button onclick="editarCarrera('${doc.id}')" class="btn-editar"> Editar</button>
 ${usuarioActual.rol === 'admin' ? `<button onclick="eliminarCarrera('${doc.id}')" class="btn-eliminar"></button>` : ''}
 </div>
 </div>
 `;
        });

        container.innerHTML = html;
    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar carreras');
    }
}

function mostrarFormCarrera(carreraId = null) {
    // Solo admin puede crear carreras
    if (usuarioActual.rol !== 'admin') {
        alert('Solo el administrador puede crear carreras');
        return;
    }

    const esEdicion = carreraId !== null;
    document.getElementById('tituloModal').textContent = esEdicion ? 'Editar Carrera' : 'Nueva Carrera';

    const html = `
 <form onsubmit="guardarCarrera(event, '${carreraId || ''}')">
 <div class="form-grupo">
 <label>Nombre de la Carrera:</label>
 <input type="text" id="nombreCarrera" required placeholder="Ej: Ingeniería en Software">
 </div>
 <div class="form-grupo">
 <label>Código:</label>
 <input type="text" id="codigoCarrera" required placeholder="Ej: ING" maxlength="10">
 </div>
 <div class="form-botones">
 <button type="submit" class="btn-guardar"> Guardar</button>
 <button type="button" onclick="cerrarModal()" class="btn-cancelar"> Cancelar</button>
 </div>
 </form>
 `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'block';

    // Si es edición, cargar datos
    if (esEdicion) {
        cargarDatosCarrera(carreraId);
    }
}

async function cargarDatosCarrera(carreraId) {
    try {
        const doc = await db.collection('carreras').doc(carreraId).get();
        if (doc.exists) {
            const carrera = doc.data();
            document.getElementById('nombreCarrera').value = carrera.nombre;
            document.getElementById('codigoCarrera').value = carrera.codigo || '';
        }
    } catch (error) {
        console.error('Error:', error);
    }
}

async function guardarCarrera(event, carreraId) {
    event.preventDefault();

    const data = {
        nombre: document.getElementById('nombreCarrera').value.trim(),
        codigo: document.getElementById('codigoCarrera').value.trim().toUpperCase(),
        activa: true,
        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
    };

    try {
        if (carreraId) {
            await db.collection('carreras').doc(carreraId).update(data);
            alert('Carrera actualizada');
        } else {
            await db.collection('carreras').add(data);
            alert('Carrera creada');
        }

        cerrarModal();
        cargarCarreras();
    } catch (error) {
        console.error('Error:', error);
        alert('Error al guardar');
    }
}

// ===== GESTIÓN DE MATERIAS =====
async function cargarMaterias() {
    try {
        let query = db.collection('materias');

        // Filtrar por carrera si es coordinador
        if (usuarioActual.rol === 'coordinador' && usuarioActual.carreraId) {
            query = query.where('carreraId', '==', usuarioActual.carreraId);
        }

        const snapshot = await query.get();
        const container = document.getElementById('listaMaterias');

        if (snapshot.empty) {
            container.innerHTML = '<div class="sin-datos">No hay materias registradas</div>';
            return;
        }

        const esMaestria = await obtenerEsUnParcial(usuarioActual.carreraId || '');
        let html = '';
        snapshot.forEach(doc => {
            const materia = doc.data();

            // Obtener créditos (compatibilidad con sistema anterior y nuevo)
            const satca = materia.creditosSatca || materia.creditosLocal || materia.creditos || 0;
            const tepic = materia.creditosTepic || materia.creditosExterno || 0;
            const creditosMaestria = satca || tepic;

            html += `
              <div class="item">
                <div class="item-info">
                  <h4>${materia.nombre}</h4>
                  <p>Periodo: ${materia.periodo || 'N/A'} | ${esMaestria ? `Créditos: ${creditosMaestria}` : `SATCA: ${satca} | TEPIC: ${tepic}`}</p>
                  <small style="color: #666;">Grados: ${(materia.codigos || []).join(', ')}</small>
                </div>
                <div class="item-acciones">
                  <button onclick="editarMateria('${doc.id}')" class="btn-editar">Editar</button>
                  <button onclick="eliminarMateria('${doc.id}')" class="btn-eliminar">Eliminar</button>
                </div>
              </div>
            `;
        });

        container.innerHTML = html;
    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar materias');
    }
}

async function mostrarFormMateria(materiaId = null) {
    const esEdicion = materiaId !== null;
    const esMaestria = await obtenerEsUnParcial(usuarioActual.carreraId || '');

    document.getElementById('tituloModal').textContent = esEdicion ? 'Editar Materia' : 'Nueva Materia';

    const seccionCreditos = esMaestria ? `
        <div style="margin-bottom: 15px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Créditos:</label>
          <input type="number" id="creditos" min="0" max="30" step="0.001" value="3"
            style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px;">
        </div>` : `
        <div style="margin-bottom: 15px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Créditos SATCA:</label>
          <input type="number" id="creditosSatca" min="0" max="30" step="0.001" value="6"
            style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px;">
        </div>
        <div style="margin-bottom: 15px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Créditos TEPIC:</label>
          <input type="number" id="creditosTepic" min="0" max="30" step="0.001" value="0"
            style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px;">
        </div>`;

    const html = `
    <div style="background: white; padding: 30px; border-radius: 15px; max-width: 500px; margin: 20px auto;">
      <h3 style="margin: 0 0 20px 0; color: #667eea;">${esEdicion ? 'Editar Materia' : 'Nueva Materia'}</h3>

      <form onsubmit="guardarMateria(event, '${materiaId || ''}')">

        <div style="margin-bottom: 15px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Nombre de la Materia:</label>
          <input type="text" id="nombreMateria" required placeholder="Ej: Calculo Diferencial"
            style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px;">
        </div>

        ${seccionCreditos}
        
        <div style="margin-bottom: 15px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Periodo:</label>
          <select id="periodo" required style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px;">
            <option value="">Seleccionar periodo...</option>
          </select>
          <small style="color: #666; display: block; margin-top: 5px;">
            El sistema generara automaticamente los codigos para cada turno
          </small>
        </div>
        
        <div style="background: #e3f2fd; padding: 12px; border-radius: 8px; margin-bottom: 15px; border-left: 4px solid #1976d2;">
          <strong style="color: #0d47a1; font-size: 0.9rem;">Codigos que se generaran:</strong>
          <div id="codigosPreview" style="margin-top: 8px; font-family: monospace; font-size: 0.85rem; color: #555;">
            Selecciona un periodo para ver los codigos
          </div>
        </div>
        
        <div style="display: flex; gap: 10px; margin-top: 20px;">
          <button type="submit" style="flex: 1; padding: 12px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
            Guardar
          </button>
          <button type="button" onclick="cerrarModal()" style="flex: 1; padding: 12px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">
            Cancelar
          </button>
        </div>
        
      </form>
    </div>
  `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';

    // Cargar periodos disponibles de la carrera
    setTimeout(async () => {
        try {
            const carreraDoc = await db.collection('carreras').doc(usuarioActual.carreraId).get();

            if (carreraDoc.exists) {
                const numeroPeriodos = carreraDoc.data().numeroPeriodos || 8;
                const codigoCarrera = carreraDoc.data().codigo || 'XXX';
                const selectPeriodo = document.getElementById('periodo');

                if (selectPeriodo) {
                    selectPeriodo.innerHTML = '<option value="">Seleccionar periodo...</option>';

                    for (let i = 1; i <= numeroPeriodos; i++) {
                        const option = document.createElement('option');
                        option.value = i;
                        option.textContent = `Periodo ${i}`;
                        selectPeriodo.appendChild(option);
                    }

                    // Listener para mostrar preview de codigos
                    selectPeriodo.addEventListener('change', function() {
                        const periodo = this.value;
                        const previewDiv = document.getElementById('codigosPreview');

                        if (periodo && previewDiv) {
                            const turnos = [{
                                    cod: '1',
                                    nombre: 'Matutino'
                                },
                                {
                                    cod: '2',
                                    nombre: 'Vespertino'
                                },
                                {
                                    cod: '3',
                                    nombre: 'Nocturno'
                                },
                                {
                                    cod: '4',
                                    nombre: 'Sabatino'
                                }
                            ];

                            let html = '';
                            turnos.forEach(turno => {
                                const codigo = `${codigoCarrera}-${turno.cod}${periodo}00`;
                                html += `<div style="margin: 4px 0;">${turno.nombre}: <strong>${codigo}</strong></div>`;
                            });

                            previewDiv.innerHTML = html;
                        }
                    });
                }
            }
        } catch (error) {
            console.error('Error al cargar periodos:', error);
        }
    }, 500);

    if (esEdicion) {
        cargarDatosMateria(materiaId, esMaestria);
    }
}


async function cargarDatosMateria(materiaId, esMaestria = false) {
    try {
        const doc = await db.collection('materias').doc(materiaId).get();
        if (doc.exists) {
            const materia = doc.data();
            document.getElementById('nombreMateria').value = materia.nombre;
            document.getElementById('periodo').value = materia.periodo || 1;

            if (esMaestria) {
                const credVal = materia.creditosSatca || materia.creditosTepic || materia.creditos || 0;
                document.getElementById('creditos').value = credVal;
            } else {
                document.getElementById('creditosSatca').value = materia.creditosSatca || materia.creditos || 0;
                document.getElementById('creditosTepic').value = materia.creditosTepic || 0;
            }

            // Disparar evento change para mostrar preview
            const periodoSelect = document.getElementById('periodo');
            if (periodoSelect) {
                periodoSelect.dispatchEvent(new Event('change'));
            }
        }
    } catch (error) {
        console.error('Error:', error);
    }
}

//guardar materia
async function guardarMateria(event, materiaId) {
    event.preventDefault();

    const nombre = document.getElementById('nombreMateria').value.trim();
    const periodo = parseInt(document.getElementById('periodo').value);
    const esMaestria = await obtenerEsUnParcial(usuarioActual.carreraId || '');

    let creditosSatcaVal, creditosTepicVal;
    if (esMaestria) {
        creditosSatcaVal = parseFloat(document.getElementById('creditos').value) || 0;
        creditosTepicVal = 0;
    } else {
        creditosSatcaVal = parseFloat(document.getElementById('creditosSatca').value) || 0;
        creditosTepicVal = parseFloat(document.getElementById('creditosTepic').value) || 0;
    }

    if (!nombre || !periodo) {
        alert('Nombre y periodo son obligatorios');
        return;
    }

    try {
        // Obtener datos de la carrera
        const carreraDoc = await db.collection('carreras').doc(usuarioActual.carreraId).get();
        if (!carreraDoc.exists) {
            alert('Error: No se encontro la carrera');
            return;
        }

        const codigoCarrera = carreraDoc.data().codigo;
        const numeroPeriodos = carreraDoc.data().numeroPeriodos || 8;

        // Validar que el periodo existe en la carrera
        if (periodo < 1 || periodo > numeroPeriodos) {
            alert(`El periodo debe estar entre 1 y ${numeroPeriodos}`);
            return;
        }

        // Obtener documento de grupos de la carrera
        const gruposDoc = await db.collection('grupos').doc(usuarioActual.carreraId).get();

        if (!gruposDoc.exists) {
            alert('Error: No existe matriz de grupos para esta carrera.\nPrimero debe crear la estructura de grupos.');
            return;
        }

        const gruposData = gruposDoc.data();

        // Generar los 4 codigos (uno por turno) y verificar que existan en la matriz
        const turnos = [{
                num: '1',
                nombre: 'Matutino'
            },
            {
                num: '2',
                nombre: 'Vespertino'
            },
            {
                num: '3',
                nombre: 'Nocturno'
            },
            {
                num: '4',
                nombre: 'Sabatino'
            }
        ];

        const codigosGenerados = [];
        const gruposEnlazados = [];

        for (const turno of turnos) {
            const codigoGrupo = `${turno.num}${periodo}00`;
            const codigoCompleto = `${codigoCarrera}-${codigoGrupo}`;

            // Verificar que el grupo existe en la matriz
            if (!gruposData.grupos || !gruposData.grupos[codigoGrupo]) {
                console.warn(`Grupo ${codigoGrupo} no existe en la matriz`);
                continue;
            }

            codigosGenerados.push(codigoCompleto);
            gruposEnlazados.push({
                codigo: codigoGrupo,
                codigoCompleto: codigoCompleto,
                turno: parseInt(turno.num),
                nombreTurno: turno.nombre,
                periodo: periodo
            });
        }

        if (codigosGenerados.length === 0) {
            alert('Error: No se encontraron grupos validos para este periodo');
            return;
        }

        // Datos de la materia
        const materiaData = {
            nombre: nombre,
            codigos: codigosGenerados,
            grupos: gruposEnlazados,
            periodo: periodo,
            creditosSatca: creditosSatcaVal,
            creditosTepic: creditosTepicVal,
            carreraId: usuarioActual.carreraId,
            codigoCarrera: codigoCarrera,
            activa: true,
            fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (materiaId) {
            // Obtener datos anteriores para detectar cambios
            const materiaActual = await db.collection('materias').doc(materiaId).get();
            const nombreAnterior = materiaActual.exists ? materiaActual.data().nombre : '';
            const periodoAnterior = materiaActual.exists ? (materiaActual.data().periodo || 0) : 0;

            // Actualizar materia existente
            await db.collection('materias').doc(materiaId).update(materiaData);

            // Propagar cambio de nombre a profesorMaterias, calificaciones e historialAcademico
            if (nombre !== nombreAnterior) {
                const [pmSnap, calSnap] = await Promise.all([
                    db.collection('profesorMaterias').where('materiaId', '==', materiaId).get(),
                    db.collection('calificaciones').where('materiaId', '==', materiaId).get()
                ]);

                const ops = [];
                pmSnap.forEach(doc => ops.push({ ref: doc.ref, data: { materiaNombre: nombre } }));
                calSnap.forEach(doc => ops.push({ ref: doc.ref, data: { materiaNombre: nombre } }));

                const CHUNK = 499;
                for (let i = 0; i < ops.length; i += CHUNK) {
                    const batch = db.batch();
                    ops.slice(i, i + CHUNK).forEach(op => batch.update(op.ref, op.data));
                    await batch.commit();
                }

                console.log(`[guardarMateria] nombre propagado a ${pmSnap.size} profesorMaterias y ${calSnap.size} calificaciones`);
                await _propagarNombreMateriaEnHistoriales(materiaId, nombre, usuarioActual.carreraId);
            }

            // Propagar cambio de periodo a profesorMaterias e historialAcademico
            if (periodo !== periodoAnterior) {
                await Promise.all([
                    _propagarPeriodoMateriaEnProfMaterias(materiaId, periodo),
                    _propagarPeriodoMateriaEnHistoriales(materiaId, periodo, usuarioActual.carreraId)
                ]);
            }

            alert('Materia actualizada correctamente');
        } else {
            // Crear nueva materia
            materiaData.fechaCreacion = firebase.firestore.FieldValue.serverTimestamp();
            const nuevaRef = await db.collection('materias').add(materiaData);
            await _propagarNuevaMateriaEnHistoriales(nuevaRef.id, nombre, periodo, usuarioActual.carreraId);

            let mensaje = 'Materia creada correctamente\n\n';
            mensaje += 'Codigos generados:\n';
            codigosGenerados.forEach((cod, idx) => {
                mensaje += `${gruposEnlazados[idx].nombreTurno}: ${cod}\n`;
            });
            alert(mensaje);
        }

        cerrarModal();
        cargarMaterias();

    } catch (error) {
        console.error('Error al guardar materia:', error);
        alert('Error al guardar: ' + error.message);
    }
}

// Agrega una materia recién creada al historialAcademico de todos los alumnos de la carrera.
// Solo actualiza docs que ya existen; los alumnos sin historial lo crean solos al abrir boleta.
async function _propagarNuevaMateriaEnHistoriales(materiaId, nombre, periodo, carreraId) {
    try {
        const alumnosSnap = await db.collection('usuarios')
            .where('carreraId', '==', carreraId)
            .where('rol', '==', 'alumno')
            .where('activo', '==', true)
            .get();
        if (alumnosSnap.empty) return;

        const alumnoIds = alumnosSnap.docs.map(d => d.id);
        const idsConHistorial = new Set();
        for (let i = 0; i < alumnoIds.length; i += 30) {
            const snap = await db.collection('historialAcademico')
                .where(firebase.firestore.FieldPath.documentId(), 'in', alumnoIds.slice(i, i + 30))
                .get();
            snap.forEach(d => idsConHistorial.add(d.id));
        }

        const entrada = { materiaId, materiaNombre: nombre, periodo, calificacion: null, acr: null, periodoAcademico: null };
        let batch = db.batch();
        let ops = 0;
        for (const uid of idsConHistorial) {
            batch.update(db.collection('historialAcademico').doc(uid), {
                materias: firebase.firestore.FieldValue.arrayUnion(entrada),
                fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
            });
            ops++;
            if (ops >= 400) { await batch.commit(); batch = db.batch(); ops = 0; }
        }
        if (ops > 0) await batch.commit();
        console.log(`[guardarMateria] nueva materia propagada a ${idsConHistorial.size} historialAcademico`);
    } catch (e) {
        console.warn('[guardarMateria] Error propagando a historialAcademico:', e);
    }
}

// Actualiza materiaNombre en historialAcademico cuando se edita el nombre de una materia.
async function _propagarNombreMateriaEnHistoriales(materiaId, nombreNuevo, carreraId) {
    try {
        const alumnosSnap = await db.collection('usuarios')
            .where('carreraId', '==', carreraId)
            .where('rol', '==', 'alumno')
            .where('activo', '==', true)
            .get();
        if (alumnosSnap.empty) return;

        const alumnoIds = alumnosSnap.docs.map(d => d.id);
        const histDocs = [];
        for (let i = 0; i < alumnoIds.length; i += 30) {
            const snap = await db.collection('historialAcademico')
                .where(firebase.firestore.FieldPath.documentId(), 'in', alumnoIds.slice(i, i + 30))
                .get();
            snap.forEach(d => histDocs.push({ ref: d.ref, materias: d.data().materias || [] }));
        }

        let batch = db.batch();
        let ops = 0;
        for (const { ref, materias } of histDocs) {
            if (!materias.some(m => m.materiaId === materiaId)) continue;
            const actualizadas = materias.map(m =>
                m.materiaId === materiaId ? { ...m, materiaNombre: nombreNuevo } : m
            );
            batch.update(ref, { materias: actualizadas, fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp() });
            ops++;
            if (ops >= 400) { await batch.commit(); batch = db.batch(); ops = 0; }
        }
        if (ops > 0) await batch.commit();
        console.log(`[guardarMateria] nombre propagado a ${ops} historialAcademico`);
    } catch (e) {
        console.warn('[guardarMateria] Error propagando nombre a historialAcademico:', e);
    }
}

// Actualiza periodo y codigoGrupo en profesorMaterias cuando cambia el periodo de una materia.
async function _propagarPeriodoMateriaEnProfMaterias(materiaId, nuevoPeriodo) {
    try {
        const pmSnap = await db.collection('profesorMaterias')
            .where('materiaId', '==', materiaId)
            .where('activa', '==', true)
            .get();
        if (pmSnap.empty) return;

        let batch = db.batch();
        let ops = 0;
        pmSnap.forEach(doc => {
            const oldCG = doc.data().codigoGrupo || '';
            const dashIdx = oldCG.lastIndexOf('-');
            if (dashIdx === -1) return;
            const ccPart = oldCG.slice(0, dashIdx);
            const rest = oldCG.slice(dashIdx + 1);
            if (rest.length < 3) return; // turno(1) + periodo(1+) + orden(2)
            const turno = rest[0];
            const orden = rest.slice(-2);
            const newCG = `${ccPart}-${turno}${nuevoPeriodo}${orden}`;
            batch.update(doc.ref, { periodo: nuevoPeriodo, codigoGrupo: newCG });
            ops++;
        });
        if (ops > 0) await batch.commit();
        console.log(`[guardarMateria] periodo propagado a ${ops} profesorMaterias`);
    } catch (e) {
        console.warn('[guardarMateria] Error propagando periodo a profesorMaterias:', e);
    }
}

// Actualiza periodo en historialAcademico cuando cambia el periodo de una materia.
async function _propagarPeriodoMateriaEnHistoriales(materiaId, nuevoPeriodo, carreraId) {
    try {
        const alumnosSnap = await db.collection('usuarios')
            .where('carreraId', '==', carreraId)
            .where('rol', '==', 'alumno')
            .where('activo', '==', true)
            .get();
        if (alumnosSnap.empty) return;

        const alumnoIds = alumnosSnap.docs.map(d => d.id);
        const histDocs = [];
        for (let i = 0; i < alumnoIds.length; i += 30) {
            const snap = await db.collection('historialAcademico')
                .where(firebase.firestore.FieldPath.documentId(), 'in', alumnoIds.slice(i, i + 30))
                .get();
            snap.forEach(d => histDocs.push({ ref: d.ref, materias: d.data().materias || [] }));
        }

        let batch = db.batch();
        let ops = 0;
        for (const { ref, materias } of histDocs) {
            if (!materias.some(m => m.materiaId === materiaId)) continue;
            const actualizadas = materias.map(m =>
                m.materiaId === materiaId ? { ...m, periodo: nuevoPeriodo } : m
            );
            batch.update(ref, { materias: actualizadas, fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp() });
            ops++;
            if (ops >= 400) { await batch.commit(); batch = db.batch(); ops = 0; }
        }
        if (ops > 0) await batch.commit();
        console.log(`[guardarMateria] periodo propagado a ${ops} historialAcademico`);
    } catch (e) {
        console.warn('[guardarMateria] Error propagando periodo a historialAcademico:', e);
    }
}

// FUNCION AUXILIAR: Obtener materias de un periodo especifico
async function obtenerMateriasPorPeriodo(carreraId, periodo) {
    try {
        const materiasSnap = await db.collection('materias')
            .where('carreraId', '==', carreraId)
            .where('periodo', '==', periodo)
            .where('activa', '==', true)
            .get();

        const materias = [];
        materiasSnap.forEach(doc => {
            materias.push({
                id: doc.id,
                ...doc.data()
            });
        });

        return materias;

    } catch (error) {
        console.error('Error al obtener materias:', error);
        return [];
    }
}

// FUNCION AUXILIAR: Obtener materias de un grupo especifico
async function obtenerMateriasPorGrupo(carreraId, codigoGrupo) {
    try {
        const materiasSnap = await db.collection('materias')
            .where('carreraId', '==', carreraId)
            .where('activa', '==', true)
            .get();

        const materias = [];
        materiasSnap.forEach(doc => {
            const data = doc.data();

            // Verificar si el grupo esta en los grupos enlazados
            const tieneGrupo = data.grupos && data.grupos.some(g => g.codigo === codigoGrupo);

            if (tieneGrupo) {
                materias.push({
                    id: doc.id,
                    ...data
                });
            }
        });

        return materias;

    } catch (error) {
        console.error('Error al obtener materias por grupo:', error);
        return [];
    }
}

// FUNCION AUXILIAR: Verificar si una materia pertenece a un grupo
function materiaPertenecealGrupo(materia, codigoGrupo) {
    if (!materia.grupos || !Array.isArray(materia.grupos)) {
        return false;
    }

    return materia.grupos.some(g => g.codigo === codigoGrupo);
}

// ===== GESTIÓN DE GRUPOS =====
async function cargarGrupos() {
    try {
        let query = db.collection('grupos');

        if (usuarioActual.rol === 'coordinador' && usuarioActual.carreraId) {
            query = query.where('carreraId', '==', usuarioActual.carreraId);
        }

        const snapshot = await query.get();
        const container = document.getElementById('listaGrupos');

        if (snapshot.empty) {
            container.innerHTML = '<div class="sin-datos">No hay grupos registrados</div>';
            return;
        }

        let html = '';
        snapshot.forEach(doc => {
            const grupo = doc.data();
            html += `
 <div class="item">
 <div class="item-info">
 <h4>${grupo.nombre}</h4>
<p>Periodo: ${grupo.periodo} | Turno: ${grupo.turno || 'N/A'}</p>
 </div>
 <div class="item-acciones">
 <button onclick="editarGrupo('${doc.id}')" class="btn-editar"> Editar</button>
 <button onclick="eliminarGrupo('${doc.id}')" class="btn-eliminar"></button>
 </div>
 </div>
 `;
        });

        container.innerHTML = html;
    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar grupos');
    }
}

function mostrarFormGrupo(grupoId = null) {
    const esEdicion = grupoId !== null;
    document.getElementById('tituloModal').textContent = esEdicion ? 'Editar Grupo' : 'Nuevo Grupo';

    const html = `
 <form onsubmit="guardarGrupo(event, '${grupoId || ''}')">
 <div class="form-grupo">
 <label>Nombre del Grupo (número y sigla):</label>
 <input type="text" id="nombreGrupo" required placeholder="1101SS">
 </div>
 <div class="form-grupo">
 <label>Semestre (número):</label>
 <input type="number" id="semestreGrupo" min="1" max="12" required placeholder="1">
 </div>
 <div class="form-grupo">
 <label>Turno:</label>
 <select id="turnoGrupo">
 <option value="Matutino">Matutino</option>
 <option value="Vespertino">Vespertino</option>
 <option value="Nocturno">Nocturno</option>
 </select>
 </div>
 <div class="form-botones">
 <button type="submit" class="btn-guardar"> Guardar</button>
 <button type="button" onclick="cerrarModal()" class="btn-cancelar"> Cancelar</button>
 </div>
 </form>
 `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'block';

    if (esEdicion) {
        cargarDatosGrupo(grupoId);
    }
}

async function cargarDatosGrupo(grupoId) {
    try {
        const doc = await db.collection('grupos').doc(grupoId).get();
        if (doc.exists) {
            const grupo = doc.data();
            document.getElementById('nombreGrupo').value = grupo.nombre;
            document.getElementById('semestreGrupo').value = grupo.semestre;
            document.getElementById('turnoGrupo').value = grupo.turno || 'Matutino';
        }
    } catch (error) {
        console.error('Error:', error);
    }
}

async function guardarGrupo(event, grupoId) {
    event.preventDefault();

    const data = {
        nombre: document.getElementById('nombreGrupo').value.trim(),
        semestre: parseInt(document.getElementById('semestreGrupo').value),
        turno: document.getElementById('turnoGrupo').value,
        carreraId: usuarioActual.carreraId || null,
        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
    };

    try {
        if (grupoId) {
            await db.collection('grupos').doc(grupoId).update(data);
            alert('Grupo actualizado');
        } else {
            await db.collection('grupos').add(data);
            alert('Grupo creado');
        }

        cerrarModal();
        cargarGrupos();
    } catch (error) {
        console.error('Error:', error);
        alert('Error al guardar');
    }
}

// ===== ASIGNAR PROFESORES A MATERIAS =====
async function cargarAsignaciones() {
    try {
        console.log('=== Cargando asignaciones ===');

        // Cargar asignaciones activas de la carrera
        let query = db.collection('profesorMaterias')
            .where('activa', '==', true)
            .where('carreraId', '==', usuarioActual.carreraId);

        const snapshot = await query.get();
        const container = document.getElementById('listaAsignaciones');

        if (snapshot.empty) {
            container.innerHTML = `
                <div style="text-align: center; padding: 40px;">
                    <p style="color: #999; margin-bottom: 20px;">No hay asignaciones registradas</p>
                </div>
            `;
            return;
        }

        // Agrupar asignaciones por periodo
        const asignacionesPorPeriodo = {};

        snapshot.forEach(doc => {
            const asignacion = {
                id: doc.id,
                ...doc.data()
            };
            const periodo = asignacion.periodo || 0;

            if (!asignacionesPorPeriodo[periodo]) {
                asignacionesPorPeriodo[periodo] = [];
            }
            asignacionesPorPeriodo[periodo].push(asignacion);
        });

        // Ordenar periodos (strings tipo '2026-1') de menor a mayor
        const periodos = Object.keys(asignacionesPorPeriodo).sort();

        console.log('Periodos encontrados:', periodos);
        console.log('Total asignaciones:', snapshot.size);

        let html = `
            <div style="background: #e3f2fd; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
                <strong style="color: #1565c0;">Orden por periodo</strong>
            </div>
        `;

        // Generar HTML por cada periodo
        periodos.forEach(periodo => {
            const asignaciones = asignacionesPorPeriodo[periodo];

            html += `
                <div style="margin-bottom: 30px;">
                    <h3 style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 12px 20px; border-radius: 8px; margin: 0 0 15px 0;">
                        Periodo ${periodo} (${asignaciones.length} asignaciones)
                    </h3>
            `;

            // Ordenar asignaciones por nombre de materia
            asignaciones.sort((a, b) => (a.materiaNombre || '').localeCompare(b.materiaNombre || ''));

            asignaciones.forEach(asignacion => {
                html += `
                    <div class="item" style="margin-bottom: 10px;">
                        <div class="item-info">
                            <h4>${asignacion.materiaNombre || 'Sin nombre'}</h4>
                            <p><strong>Profesor:</strong> ${asignacion.profesorNombre || 'Sin asignar'}</p>
                            <p><strong>Grupo:</strong> ${asignacion.codigoGrupo || 'N/A'} | 
                               <strong>Turno:</strong> ${asignacion.turnoNombre || 'N/A'}</p>
                        </div>
                        <div class="item-acciones">
                            <button onclick="reasignarProfesorDirecto('${asignacion.id}')" class="btn-editar">Reasignar</button>
                            <button onclick="eliminarAsignacion('${asignacion.id}')" class="btn-eliminar">Eliminar</button>
                        </div>
                    </div>
                `;
            });

            html += `</div>`;
        });

        container.innerHTML = html;
        console.log('Asignaciones cargadas correctamente');

    } catch (error) {
        console.error('Error al cargar asignaciones:', error);
        document.getElementById('listaAsignaciones').innerHTML =
            '<p style="color: red;">Error al cargar asignaciones: ' + error.message + '</p>';
    }
}

// Mostrar historial de asignaciones por periodo
async function mostrarHistorialAsignaciones() {
    const periodos = generarPeriodos().reverse(); // Más recientes primero

    let periodosHtml = '';
    periodos.forEach(p => {
        periodosHtml += `<option value="${p}" ${p === periodoActualCarrera ? 'selected' : ''}>${p}${p === periodoActualCarrera ? ' (Actual)' : ''}</option>`;
    });

    const html = `
 <div style="background: white; padding: 30px; border-radius: 15px; max-width: 1000px; margin: 20px auto;">
 <h3 style="margin: 0 0 20px 0; color: #667eea;">Historial de Asignaciones</h3>
 
 <div style="margin-bottom: 20px;">
 <label style="display: block; margin-bottom: 8px; font-weight: 600;">Selecciona un periodo:</label>
 <select id="selectPeriodoHistorial" onchange="cargarAsignacionesPorPeriodo(this.value)" 
 style="width: 100%; max-width: 300px; padding: 10px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
 ${periodosHtml}
 </select>
 </div>
 
 <div id="contenidoHistorialAsignaciones" style="margin-top: 20px;">
 <p style="text-align: center; color: #999;">Cargando...</p>
 </div>
 
 <div style="margin-top: 20px;">
 <button onclick="mostrarSeccion('asignaciones')" class="botAzu">
 Volver a Asignaciones Actuales
 </button>
 </div>
 </div>
 `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'block';

    // Cargar datos del periodo actual
    await cargarAsignacionesPorPeriodo(periodoActualCarrera);
}

// Cargar asignaciones de un periodo específico
async function cargarAsignacionesPorPeriodo(periodo) {
    const container = document.getElementById('contenidoHistorialAsignaciones');

    try {
        container.innerHTML = '<p style="text-align: center; color: #999;">Cargando...</p>';

        let query = db.collection('profesorMaterias')
            .where('periodo', '==', periodo);

        if (usuarioActual.rol === 'coordinador' && usuarioActual.carreraId) {
            query = query.where('carreraId', '==', usuarioActual.carreraId);
        }

        const snapshot = await query.get();

        if (snapshot.empty) {
            container.innerHTML = `<p style="text-align: center; color: #999; padding: 30px;">No hay asignaciones registradas para el periodo ${periodo}</p>`;
            return;
        }

        let html = `
 <div style="background: #f8f9fa; padding: 15px; border-radius: 8px; margin-bottom: 15px;">
 <strong>Periodo:</strong> ${periodo} | 
 <strong>Total de asignaciones:</strong> ${snapshot.size}
 </div>
 `;

        snapshot.forEach(doc => {
            const asignacion = doc.data();
            const activa = asignacion.activa === true;

            html += `
 <div style="background: ${activa ? '#e8f5e9' : '#fafafa'}; padding: 15px; border-radius: 8px; margin-bottom: 10px; border-left: 4px solid ${activa ? '#4caf50' : '#999'};">
 <div style="display: flex; justify-content: space-between; align-items: start;">
 <div>
 <h4 style="margin: 0 0 8px 0;">${asignacion.materiaNombre} (${asignacion.materiaCodigo})</h4>
 <p style="margin: 4px 0; color: #666;">Profesor: ${asignacion.profesorNombre}</p>
 <p style="margin: 4px 0; color: #666;">Grupo: ${asignacion.grupoNombre}</p>
 <p style="margin: 4px 0; color: #666;">Periodo: ${asignacion.periodo}</p>
 </div>
 <div style="text-align: right;">
 <span style="background: ${activa ? '#4caf50' : '#999'}; color: white; padding: 4px 12px; border-radius: 20px; font-size: 0.85rem; font-weight: 600;">
 ${activa ? 'ACTIVA' : 'INACTIVA'}
 </span>
 </div>
 </div>
 </div>
 `;
        });

        container.innerHTML = html;

    } catch (error) {
        console.error('Error:', error);
        container.innerHTML = '<p style="color: red; text-align: center;">Error al cargar asignaciones</p>';
    }
}

//armamos grupo aqui
async function mostrarFormAsignarProfesor() {
    document.getElementById('tituloModal').textContent = 'Asignar Profesor a Grupo';

    try {
        // ====== CARGAR PROFESORES ======
        const profesoresValidos = [];

        // 1. Buscar profesores puros
        const profesoresPurosQuery = db.collection('usuarios')
            .where('rol', '==', 'profesor')
            .where('activo', '==', true);

        const profesoresPurosSnap = await profesoresPurosQuery.get();

        profesoresPurosSnap.forEach(doc => {
            const data = doc.data();
            if (data.carreras && Array.isArray(data.carreras)) {
                const tieneCarrera = data.carreras.some(c => {
                    if (typeof c === 'string') {
                        return c === usuarioActual.carreraId;
                    } else if (typeof c === 'object' && c.carreraId) {
                        return c.carreraId === usuarioActual.carreraId;
                    }
                    return false;
                });

                if (tieneCarrera) {
                    profesoresValidos.push({
                        id: doc.id,
                        ...data
                    });
                }
            }
        });

        // 2. Buscar coordinadores que también son profesores
        const coordinadoresQuery = db.collection('usuarios')
            .where('rol', '==', 'coordinador')
            .where('activo', '==', true);

        const coordinadoresSnap = await coordinadoresQuery.get();

        coordinadoresSnap.forEach(doc => {
            const data = doc.data();

            if (!data.roles || !data.roles.includes('profesor')) {
                return;
            }

            let tieneAcceso = false;

            if (data.carreras && Array.isArray(data.carreras)) {
                tieneAcceso = data.carreras.some(c => {
                    if (typeof c === 'string') {
                        return c === usuarioActual.carreraId;
                    } else if (typeof c === 'object' && c.carreraId) {
                        return c.carreraId === usuarioActual.carreraId;
                    }
                    return false;
                });
            } else if (data.carreraId === usuarioActual.carreraId) {
                tieneAcceso = true;
            }

            if (tieneAcceso) {
                profesoresValidos.push({
                    id: doc.id,
                    ...data
                });
            }
        });

        profesoresValidos.sort((a, b) => a.nombre.localeCompare(b.nombre));

        let profesoresHtml = '<option value="">Seleccionar profesor...</option>';
        profesoresValidos.forEach(prof => {
            const rolDisplay = prof.rol === 'coordinador' ? ' (Coordinador)' : '';
            profesoresHtml += `<option value="${prof.id}" data-nombre="${prof.nombre}">${prof.nombre}${rolDisplay}</option>`;
        });

        // ====== CARGAR MATERIAS ======
        let materiasQuery = db.collection('materias');
        if (usuarioActual.rol === 'coordinador' && usuarioActual.carreraId) {
            materiasQuery = materiasQuery.where('carreraId', '==', usuarioActual.carreraId);
        }

        const materiasSnap = await materiasQuery.get();
        const materias = [];

        materiasSnap.forEach(doc => {
            const materia = doc.data();
            materias.push({
                id: doc.id,
                nombre: materia.nombre,
                periodo: materia.periodo || 1,
                codigos: materia.codigos || [],
                grupos: materia.grupos || []
            });
        });

        // Ordenar por periodo y nombre
        materias.sort((a, b) => {
            if (a.periodo !== b.periodo) return a.periodo - b.periodo;
            return a.nombre.localeCompare(b.nombre);
        });

        // Generar HTML agrupado por periodo
        let materiasHtml = '<option value="">Seleccionar materia...</option>';
        let periodoActual = null;

        materias.forEach(mat => {
            if (mat.periodo !== periodoActual) {
                if (periodoActual !== null) {
                    materiasHtml += '</optgroup>';
                }
                materiasHtml += `<optgroup label="Periodo ${mat.periodo}">`;
                periodoActual = mat.periodo;
            }
            materiasHtml += `<option value="${mat.id}" data-periodo="${mat.periodo}">${mat.nombre}</option>`;
        });

        if (periodoActual !== null) {
            materiasHtml += '</optgroup>';
        }

        // ====== CARGAR DATOS DE LA CARRERA PARA ORDENES ======
        const carreraDoc = await db.collection('carreras').doc(usuarioActual.carreraId).get();
        const codigoCarrera = carreraDoc.exists ? carreraDoc.data().codigo : 'XXX';

        // ====== GENERAR FORMULARIO ======
        const html = `
      <form onsubmit="guardarAsignacionProfesor(event)">
        
        <div style="background: #e3f2fd; border-left: 4px solid #2196f3; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
          <h4 style="margin: 0 0 10px 0; color: #1565c0; font-size: 1rem;">Información</h4>
          <p style="margin: 0; color: #1565c0; font-size: 0.85rem; line-height: 1.2;">
            Selecciona la materia, turno y orden del grupo para asignar un profesor.
            Periodo se refiere a semestre, cuatrimestre o trimestre
          </p>
        </div>

        <!-- SELECTOR DE MATERIA -->
        <div class="form-grupo">
          <label style="font-weight: 600; color: #333; display: block; margin-bottom: 8px;">
            Materia: *
          </label>
          <select id="materiaAsignar" required onchange="actualizarPreviewAsignacion()"
                  style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
            ${materiasHtml}
          </select>
        </div>

        <!-- FILA: TURNO + ORDEN -->
        <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 15px; margin-bottom: 15px;">
          
          <!-- TURNO -->
          <div class="form-grupo">
            <label style="font-weight: 600; color: #333; display: block; margin-bottom: 8px;">
              Turno: *
            </label>
            <select id="turnoAsignar" required onchange="actualizarPreviewAsignacion()"
                    style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
              <option value="">Seleccionar...</option>
              <option value="1">Matutino</option>
              <option value="2">Vespertino</option>
              <option value="3">Nocturno</option>
              <option value="4">Sabatino</option>
            </select>
          </div>

          <!-- ORDEN -->
          <div class="form-grupo">
            <label style="font-weight: 600; color: #333; display: block; margin-bottom: 8px;">
              Orden: *
            </label>
            <input type="text" id="ordenAsignar" required value="01" maxlength="2" onchange="actualizarPreviewAsignacion()"
                   style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;"
                   placeholder="01">
            <small style="color: #666; font-size: 0.75rem;">01, 02, 03...</small>
          </div>
        </div>

        <!-- PREVIEW DEL CODIGO DE GRUPO -->
        <div id="previewCodigoAsignacion" style="background: #f0f4f8; padding: 15px; border-radius: 8px; margin-bottom: 20px; text-align: center; border-left: 4px solid #667eea;">
          <em style="color: #999;">Selecciona materia, turno y orden para ver el código</em>
        </div>

        <!-- SELECTOR DE PROFESOR -->
        <div class="form-grupo">
          <label style="font-weight: 600; color: #333; display: block; margin-bottom: 8px;">
            Profesor: *
          </label>
          <select id="profesorAsignar" required
                  style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
            ${profesoresHtml}
          </select>
        </div>
        

        
        <!-- BOTONES -->
        <div class="botones-formulario">
          <button type="submit" class="botAzu">Asignar Profesor</button>
          <button type="button" onclick="cerrarModal()" class="btn-cancelar">Cancelar</button>
        </div>
      </form>
    `;

        document.getElementById('contenidoModal').innerHTML = html;
        document.getElementById('modalGenerico').style.display = 'flex';

        // Guardar código de carrera para uso en preview
        window.codigoCarreraAsignacion = codigoCarrera;

    } catch (error) {
        console.error('Error al cargar formulario:', error);
        alert('Error al cargar el formulario: ' + error.message);
    }
}
// ====== FUNCION PARA ACTUALIZAR PREVIEW ======
function actualizarPreviewAsignacion() {
    const materiaSelect = document.getElementById('materiaAsignar');
    const turnoSelect = document.getElementById('turnoAsignar');
    const ordenInput = document.getElementById('ordenAsignar');
    const previewDiv = document.getElementById('previewCodigoAsignacion');

    const materiaId = materiaSelect.value;
    const materiaNombre = materiaSelect.options[materiaSelect.selectedIndex]?.text || '';
    const periodo = materiaSelect.options[materiaSelect.selectedIndex]?.dataset.periodo || '';
    const turno = turnoSelect.value;
    const turnoTexto = turnoSelect.options[turnoSelect.selectedIndex]?.text || '';
    const orden = ordenInput.value || '01';

    if (!materiaId || !turno || !periodo) {
        previewDiv.innerHTML = '<em style="color: #999;">Selecciona materia, turno y orden</em>';
        return;
    }

    const ordenFormateado = orden.padStart(2, '0');
    const codigoCarrera = window.codigoCarreraAsignacion || 'XXX';
    const codigoGrupo = `${codigoCarrera}-${turno}${periodo}${ordenFormateado}`;

    previewDiv.innerHTML = `
        <div style="margin-bottom: 10px;">
            <strong style="color: #667eea; font-size: 1.3rem;">${codigoGrupo}</strong>
        </div>
        <div style="font-size: 0.9rem; color: #555;">
            ${materiaNombre}<br>
            ${turnoTexto} - Periodo ${periodo} - Grupo ${ordenFormateado}
        </div>
    `;
}
async function guardarAsignacionProfesor(event) {
    event.preventDefault();

    const materiaSelect = document.getElementById('materiaAsignar');
    const profesorSelect = document.getElementById('profesorAsignar');
    const turnoSelect = document.getElementById('turnoAsignar');
    const ordenInput = document.getElementById('ordenAsignar');

    const materiaId = materiaSelect.value;
    const materiaNombre = materiaSelect.options[materiaSelect.selectedIndex].text;
    const periodo = parseInt(materiaSelect.options[materiaSelect.selectedIndex].dataset.periodo);

    const profesorId = profesorSelect.value;
    const profesorNombre = profesorSelect.options[profesorSelect.selectedIndex].dataset.nombre;

    const turno = parseInt(turnoSelect.value);
    const turnoTexto = turnoSelect.options[turnoSelect.selectedIndex].text;

    const orden = ordenInput.value.padStart(2, '0');

    if (!materiaId || !profesorId || !turno || !orden) {
        alert('Completa todos los campos');
        return;
    }

    try {
        // Obtener código de carrera
        const carreraDoc = await db.collection('carreras').doc(usuarioActual.carreraId).get();
        const codigoCarrera = carreraDoc.exists ? carreraDoc.data().codigo : 'XXX';

        // Generar código de grupo
        const codigoGrupo = `${codigoCarrera}-${turno}${periodo}${orden}`;

        console.log('Guardando asignación:', {
            materiaId,
            materiaNombre,
            profesorId,
            profesorNombre,
            codigoGrupo,
            periodo,
            turno,
            orden
        });

        // Verificar si ya existe una asignación para este grupo y materia
        const asignacionesQuery = await db.collection('profesorMaterias')
            .where('materiaId', '==', materiaId)
            .where('codigoGrupo', '==', codigoGrupo)
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('activa', '==', true)
            .get();

        if (!asignacionesQuery.empty) {
            const asignacionExistente = asignacionesQuery.docs[0].data();
            const confirmar = confirm(
                `Ya existe una asignación para este grupo.\n\n` +
                `Materia: ${materiaNombre}\n` +
                `Grupo: ${codigoGrupo}\n` +
                `Profesor actual: ${asignacionExistente.profesorNombre}\n\n` +
                `¿Deseas reemplazarla con: ${profesorNombre}?`
            );

            if (!confirmar) return;

            // REEMPLAZAR: Actualizar el documento existente
            const docId = asignacionesQuery.docs[0].id;
            await db.collection('profesorMaterias').doc(docId).update({
                profesorId: profesorId,
                profesorNombre: profesorNombre,
                fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
            });

            alert(
                `Asignación actualizada correctamente\n\n` +
                `Materia: ${materiaNombre}\n` +
                `Grupo: ${codigoGrupo}\n` +
                `Turno: ${turnoTexto}\n` +
                `Profesor anterior: ${asignacionExistente.profesorNombre}\n` +
                `Profesor nuevo: ${profesorNombre}`
            );
        } else {
            // Crear nueva asignación
            const asignacionData = {
                materiaId: materiaId,
                materiaNombre: materiaNombre,
                profesorId: profesorId,
                profesorNombre: profesorNombre,
                codigoGrupo: codigoGrupo,
                periodo: periodo,
                turno: turno,
                turnoNombre: turnoTexto,
                orden: orden,
                carreraId: usuarioActual.carreraId,
                periodoAcademico: periodoActualCarrera,
                activa: true,
                fechaAsignacion: firebase.firestore.FieldValue.serverTimestamp(),
                fechaCreacion: firebase.firestore.FieldValue.serverTimestamp()
            };

            await db.collection('profesorMaterias').add(asignacionData);

            alert(
                `Asignación creada correctamente\n\n` +
                `Materia: ${materiaNombre}\n` +
                `Grupo: ${codigoGrupo}\n` +
                `Turno: ${turnoTexto}\n` +
                `Profesor: ${profesorNombre}`
            );
        }

        cerrarModal();

        // Recargar asignaciones
        if (typeof cargarAsignaciones === 'function') {
            cargarAsignaciones();
        }

    } catch (error) {
        console.error('Error al guardar asignación:', error);
        alert('Error al guardar: ' + error.message);
    }
}
async function mostrarFormAsignarProfesor2() {
    document.getElementById('tituloModal').textContent = 'Asignar Profesores a Grupo';

    try {
        console.log('=== mostrarFormAsignarProfesor2 INICIADA ===');

        // ====== CARGAR PROFESORES ======
        const profesoresValidos = [];

        // 1. Buscar profesores puros
        const profesoresPurosQuery = db.collection('usuarios')
            .where('rol', '==', 'profesor')
            .where('activo', '==', true);

        const profesoresPurosSnap = await profesoresPurosQuery.get();

        profesoresPurosSnap.forEach(doc => {
            const data = doc.data();
            if (data.carreras && Array.isArray(data.carreras)) {
                const tieneCarrera = data.carreras.some(c => {
                    if (typeof c === 'string') return c === usuarioActual.carreraId;
                    else if (typeof c === 'object' && c.carreraId) return c.carreraId === usuarioActual.carreraId;
                    return false;
                });
                if (tieneCarrera) profesoresValidos.push({
                    id: doc.id,
                    ...data
                });
            }
        });

        // 2. Buscar coordinadores que también son profesores
        const coordinadoresQuery = db.collection('usuarios')
            .where('rol', '==', 'coordinador')
            .where('activo', '==', true);

        const coordinadoresSnap = await coordinadoresQuery.get();

        coordinadoresSnap.forEach(doc => {
            const data = doc.data();
            if (!data.roles || !data.roles.includes('profesor')) return;

            let tieneAcceso = false;
            if (data.carreras && Array.isArray(data.carreras)) {
                tieneAcceso = data.carreras.some(c => {
                    if (typeof c === 'string') return c === usuarioActual.carreraId;
                    else if (typeof c === 'object' && c.carreraId) return c.carreraId === usuarioActual.carreraId;
                    return false;
                });
            } else if (data.carreraId === usuarioActual.carreraId) {
                tieneAcceso = true;
            }
            if (tieneAcceso) profesoresValidos.push({
                id: doc.id,
                ...data
            });
        });

        profesoresValidos.sort((a, b) => a.nombre.localeCompare(b.nombre));
        window.profesoresDisponiblesAsignar2 = profesoresValidos;

        // ====== CARGAR DATOS DE LA CARRERA ======
        const carreraDoc = await db.collection('carreras').doc(usuarioActual.carreraId).get();
        if (!carreraDoc.exists) {
            alert('No se encontro informacion de la carrera');
            return;
        }

        const carreraData = carreraDoc.data();
        const codigoCarrera = carreraData.codigo || 'XXX';
        const numeroPeriodos = carreraData.numeroPeriodos || 8;

        window.codigoCarreraAsignar2 = codigoCarrera;

        console.log('Codigo carrera:', codigoCarrera);
        console.log('Numero periodos:', numeroPeriodos);

        // Generar opciones de periodos
        let opcionesPeriodos = '<option value="">Seleccionar...</option>';
        for (let i = 1; i <= numeroPeriodos; i++) {
            opcionesPeriodos += `<option value="${i}">${i}°</option>`;
        }

        // ====== GENERAR FORMULARIO ======
        const html = `
      <div style="background: white; padding: 30px; border-radius: 15px; max-width: 1200px; margin: 20px auto;">
        
        <div style="background: #fff3cd; border-left: 4px solid #ff9800; padding: 15px; border-radius: 8px; margin-bottom: 25px;">
          <strong style="color: #856404; font-size: 1rem;">Instrucciones:</strong>
          <p style="margin: 8px 0 0 0; color: #856404; font-size: 0.9rem; line-height: 1.6;">
            Selecciona el periodo (semestre, cuatrimestre o trimestre), turno y orden del grupo para que se muestren las materias correspondientes.<br>
            Después asigna un profesor a cada una según sea necesario y guarda los cambios.<br>
            Solo se guardarán las materias que tengan un profesor asignado.
          </p>
        </div>

        <div style="background: #f8f9fa; padding: 20px; border-radius: 8px; margin-bottom: 25px;">
          <h3 style="margin: 0 0 15px 0; color: #333; font-size: 1.1rem;">Informacion del Grupo</h3>
          
          <div style="display: grid; grid-template-columns: 1fr 2fr 1fr; gap: 15px;">
            
            <div>
              <label style="font-weight: 600; color: #333; display: block; margin-bottom: 8px;">Periodo: *</label>
              <select id="periodoAsignar2" required onchange="cargarMateriasAsignar2Automatico()"
                      style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem; background: white;">
                ${opcionesPeriodos}
              </select>
            </div>

            <div>
              <label style="font-weight: 600; color: #333; display: block; margin-bottom: 8px;">Turno: *</label>
              <select id="turnoAsignar2" required onchange="cargarMateriasAsignar2Automatico()"
                      style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem; background: white;">
                <option value="">Seleccionar turno...</option>
                <option value="1">Matutino</option>
                <option value="2">Vespertino</option>
                <option value="3">Nocturno</option>
                <option value="4">Sabatino</option>
              </select>
            </div>

            <div>
              <label style="font-weight: 600; color: #333; display: block; margin-bottom: 8px;">Orden: *</label>
              <input type="text" id="ordenAsignar2" required value="01" maxlength="2" onchange="cargarMateriasAsignar2Automatico()"
                     style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;" placeholder="01">
              <small style="color: #666; font-size: 0.75rem;">01, 02, 03...</small>
            </div>
          </div>

          <div id="previewGrupoAsignar2" style="background: #e3f2fd; padding: 15px; border-radius: 8px; margin-top: 15px; text-align: center; border-left: 4px solid #1976d2;">
            <em style="color: #999;">Selecciona periodo, turno y orden para ver el codigo del grupo</em>
          </div>
        </div>

        <div id="areaMateriasAsignar2" style="display: none;">
          <div id="listaMateriasAsignar2"></div>

          <div style="margin-top: 25px; display: flex; gap: 15px; justify-content: flex-end;">
            <button type="button" onclick="guardarAsignacionesAsignar2()" 
                    style="padding: 14px 28px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; font-size: 1rem; cursor: pointer;">
              Guardar Todas las Asignaciones
            </button>
            <button type="button" onclick="cerrarModal()" 
                    style="padding: 14px 28px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">
              Cancelar
            </button>
          </div>
        </div>

      </div>
    `;

        document.getElementById('contenidoModal').innerHTML = html;
        document.getElementById('modalGenerico').style.display = 'flex';
        console.log('Modal Asignar2 mostrado correctamente');

    } catch (error) {
        console.error('ERROR en mostrarFormAsignarProfesor2:', error);
        alert('Error al cargar formulario: ' + error.message);
    }
}
async function cargarMateriasAsignar2Automatico() {
    // Actualizar preview primero
    actualizarPreviewAsignar2();

    const periodoElement = document.getElementById('periodoAsignar2');
    const turnoElement = document.getElementById('turnoAsignar2');
    const ordenElement = document.getElementById('ordenAsignar2');

    if (!periodoElement || !turnoElement || !ordenElement) {
        return;
    }

    const periodo = periodoElement.value;
    const turno = turnoElement.value;
    const orden = ordenElement.value;

    // Solo cargar si todos los campos están completos
    if (!periodo || !turno || !orden) {
        document.getElementById('areaMateriasAsignar2').style.display = 'none';
        return;
    }

    // Cargar materias automáticamente
    await cargarMateriasAsignar2();
}

function actualizarPreviewAsignar2() {
    const periodoSelect = document.getElementById('periodoAsignar2');
    const turnoSelect = document.getElementById('turnoAsignar2');
    const ordenInput = document.getElementById('ordenAsignar2');
    const previewDiv = document.getElementById('previewGrupoAsignar2');

    if (!periodoSelect || !turnoSelect || !ordenInput || !previewDiv) {
        return;
    }

    const periodo = periodoSelect.value;
    const turno = turnoSelect.value;
    const turnoTexto = turnoSelect.options[turnoSelect.selectedIndex]?.text || '';
    const orden = ordenInput.value || '01';

    if (!periodo || !turno) {
        previewDiv.innerHTML = '<em style="color: #999;">Selecciona periodo, turno y orden para ver el codigo del grupo</em>';
        return;
    }

    const ordenFormateado = orden.padStart(2, '0');
    const codigoCarrera = window.codigoCarreraAsignar2 || 'XXX';
    const codigoGrupo = `${codigoCarrera}-${turno}${periodo}${ordenFormateado}`;

    let previewHtml = `
        <div style="margin-bottom: 10px;">
            <strong style="color: #1976d2; font-size: 1.3rem;">${codigoGrupo}</strong>
        </div>
        <div style="font-size: 0.9rem; color: #555;">
            ${turnoTexto} - Periodo ${periodo} - Grupo ${ordenFormateado}
        </div>
        <div style="margin-top: 10px; font-size: 0.75rem; color: #666;">
            <em>Se cargaran todas las materias del periodo ${periodo}</em>
        </div>
    `;

    previewDiv.innerHTML = previewHtml;
}
async function cargarMateriasAsignar2() {
    console.log('=== cargarMateriasAsignar2 INICIADA ===');

    const periodoElement = document.getElementById('periodoAsignar2');
    const turnoElement = document.getElementById('turnoAsignar2');
    const ordenElement = document.getElementById('ordenAsignar2');
    const areaMaterias = document.getElementById('areaMateriasAsignar2');
    const listaMaterias = document.getElementById('listaMateriasAsignar2');

    if (!periodoElement || !turnoElement || !ordenElement) {
        console.error('ERROR: No se encontraron los elementos del formulario');
        return;
    }

    const periodo = periodoElement.value;
    const turno = turnoElement.value;
    const orden = ordenElement.value;

    console.log('Periodo seleccionado:', periodo);
    console.log('Turno seleccionado:', turno);
    console.log('Orden ingresado:', orden);

    if (!periodo || !turno || !orden) {
        areaMaterias.style.display = 'none';
        return;
    }

    try {
        console.log('1. Cargando materias del periodo', periodo);

        // Cargar materias que tengan el campo "periodo" igual al seleccionado
        const materiasQuery = db.collection('materias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('periodo', '==', parseInt(periodo));

        const materiasSnap = await materiasQuery.get();
        console.log('Materias encontradas para periodo', periodo, ':', materiasSnap.size);

        if (materiasSnap.empty) {
            listaMaterias.innerHTML = `
                <div style="background: #fff3cd; padding: 20px; border-radius: 8px; text-align: center;">
                    <p style="color: #856404; margin: 0;">
                        No se encontraron materias para el periodo ${periodo}
                    </p>
                </div>
            `;
            areaMaterias.style.display = 'block';
            return;
        }

        const materias = [];
        materiasSnap.forEach(doc => {
            const materia = doc.data();
            materias.push({
                id: doc.id,
                nombre: materia.nombre,
                periodo: materia.periodo || parseInt(periodo),
                codigos: materia.codigos || []
            });
        });

        // Ordenar alfabeticamente
        materias.sort((a, b) => a.nombre.localeCompare(b.nombre));
        console.log('2. Materias ordenadas:', materias.length);

        const profesores = window.profesoresDisponiblesAsignar2 || [];
        console.log('3. Profesores disponibles:', profesores.length);

        let profesoresOptions = '<option value="">Seleccionar profesor...</option>';
        profesores.forEach(prof => {
            const rolDisplay = prof.rol === 'coordinador' ? ' (Coordinador)' : '';
            profesoresOptions += `<option value="${prof.id}" data-nombre="${prof.nombre}">${prof.nombre}${rolDisplay}</option>`;
        });

        const ordenFormateado = orden.padStart(2, '0');
        const codigoCarrera = window.codigoCarreraAsignar2 || 'XXX';
        const codigoGrupo = `${codigoCarrera}-${turno}${periodo}${ordenFormateado}`;

        const turnosNombres = {
            '1': 'Matutino',
            '2': 'Vespertino',
            '3': 'Nocturno',
            '4': 'Sabatino'
        };

        console.log('4. Generando HTML de materias...');

        // Contador pequeño de materias
        let html = `
            <div style="background: #f0f4f8; padding: 12px 20px; border-radius: 8px; margin-bottom: 20px; text-align: center; border-left: 4px solid #667eea;">
                <strong style="color: #667eea; font-size: 1rem;">${materias.length} materias para asignar</strong>
            </div>
        `;

        materias.forEach((materia, index) => {
            html += `
                <div style="display: grid; grid-template-columns: 2fr 3fr 1fr; gap: 15px; align-items: center; padding: 15px; background: ${index % 2 === 0 ? '#fff' : '#f9f9f9'}; border-radius: 8px; margin-bottom: 10px; border: 2px solid #e0e0e0;">
                    
                    <div>
                        <strong style="color: #333; font-size: 0.95rem;">${materia.nombre}</strong>
                        <div style="font-size: 0.75rem; color: #999; margin-top: 3px; font-family: monospace;">
                            ${codigoGrupo}
                        </div>
                    </div>

                    <div>
                        <select class="profesor-select-asignar2" 
                                data-materia-id="${materia.id}" 
                                data-materia-nombre="${materia.nombre}"
                                data-periodo="${periodo}"
                                data-turno="${turno}"
                                data-codigo-grupo="${codigoGrupo}"
                                style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px; font-size: 0.9rem;">
                            ${profesoresOptions}
                        </select>
                    </div>

                    <div style="text-align: center;">
                        <span class="indicador-estado" style="color: #999; font-size: 0.8rem;">Sin asignar</span>
                    </div>
                </div>
            `;
        });

        console.log('5. Insertando HTML en lista...');
        listaMaterias.innerHTML = html;
        areaMaterias.style.display = 'block';
        console.log('6. Area de materias mostrada');

        // Agregar listeners para cambios en los selectores
        document.querySelectorAll('.profesor-select-asignar2').forEach(select => {
            select.addEventListener('change', function() {
                const row = this.closest('div[style*="grid-template-columns"]');
                const indicador = row.querySelector('.indicador-estado');

                if (this.value) {
                    indicador.innerHTML = '<span style="color: #4caf50; font-weight: 600;">Asignado</span>';
                    this.style.borderColor = '#4caf50';
                    row.style.borderColor = '#4caf50';
                    row.style.background = '#f1f8f4';
                } else {
                    indicador.innerHTML = '<span style="color: #999; font-size: 0.8rem;">Sin asignar</span>';
                    this.style.borderColor = '#ddd';
                    row.style.borderColor = '#e0e0e0';
                    row.style.background = '';
                }
            });
        });
        console.log('7. Listeners agregados a selectores');

    } catch (error) {
        console.error('ERROR en cargarMateriasAsignar2:', error);
        alert('Error al cargar materias: ' + error.message);
    }
}
async function guardarAsignacionesAsignar2() {
    console.log('=== guardarAsignacionesAsignar2 INICIADA ===');

    const turnoSelect = document.getElementById('turnoAsignar2');
    const periodoInput = document.getElementById('periodoAsignar2');
    const turno = parseInt(turnoSelect.value);
    const periodo = parseInt(periodoInput.value);
    const turnoTexto = turnoSelect.options[turnoSelect.selectedIndex].text;
    const orden = document.getElementById('ordenAsignar2').value.padStart(2, '0');

    if (!turno || !periodo || !orden) {
        alert('Selecciona periodo, turno y orden primero');
        return;
    }

    const asignaciones = [];
    const selectores = document.querySelectorAll('.profesor-select-asignar2');
    console.log('Selectores encontrados:', selectores.length);

    selectores.forEach((select, index) => {
        if (select.value) {
            const profesorNombre = select.options[select.selectedIndex].dataset.nombre;

            asignaciones.push({
                materiaId: select.dataset.materiaId,
                materiaNombre: select.dataset.materiaNombre,
                profesorId: select.value,
                profesorNombre: profesorNombre,
                codigoGrupo: select.dataset.codigoGrupo,
                periodo: periodo,
                turno: parseInt(select.dataset.turno),
                turnoNombre: turnoTexto,
                orden: orden
            });
            console.log(`Asignacion ${index + 1}:`, select.dataset.materiaNombre, '->', profesorNombre);
        }
    });

    console.log('Total asignaciones a guardar:', asignaciones.length);

    if (asignaciones.length === 0) {
        alert('No hay asignaciones para guardar.\n\nSelecciona al menos un profesor.');
        return;
    }

    const confirmar = confirm(
        `Vas a crear/actualizar ${asignaciones.length} asignaciones\n\n` +
        `Grupo: ${asignaciones[0].codigoGrupo}\n` +
        `Turno: ${turnoTexto}\n` +
        `Periodo: ${periodo}\n` +
        `Orden: ${orden}\n\n` +
        `Continuar?`
    );

    if (!confirmar) return;

    try {
        let exitosas = 0;
        let actualizadas = 0;
        let errores = 0;
        const erroresDetalle = [];

        for (const asig of asignaciones) {
            try {
                // Verificar si ya existe una asignación
                const existente = await db.collection('profesorMaterias')
                    .where('materiaId', '==', asig.materiaId)
                    .where('codigoGrupo', '==', asig.codigoGrupo)
                    .where('activa', '==', true)
                    .get();

                if (!existente.empty) {
                    // Ya existe, preguntar si reemplazar
                    const docId = existente.docs[0].id;
                    const asigExistente = existente.docs[0].data();

                    // REEMPLAZAR: Actualizar el documento
                    await db.collection('profesorMaterias').doc(docId).update({
                        profesorId: asig.profesorId,
                        profesorNombre: asig.profesorNombre,
                        fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
                    });

                    actualizadas++;
                    console.log('Actualizada:', asig.materiaNombre,
                        `${asigExistente.profesorNombre} -> ${asig.profesorNombre}`);
                    continue;
                }

                // Crear nueva asignación
                await db.collection('profesorMaterias').add({
                    profesorId: asig.profesorId,
                    profesorNombre: asig.profesorNombre,
                    materiaId: asig.materiaId,
                    materiaNombre: asig.materiaNombre,
                    codigoGrupo: asig.codigoGrupo,
                    periodo: asig.periodo,
                    turno: asig.turno,
                    turnoNombre: asig.turnoNombre,
                    orden: asig.orden,
                    carreraId: usuarioActual.carreraId,
                    periodoAcademico: periodoActualCarrera,
                    activa: true,
                    fechaAsignacion: firebase.firestore.FieldValue.serverTimestamp(),
                    fechaCreacion: firebase.firestore.FieldValue.serverTimestamp()
                });

                exitosas++;
                console.log('Creada:', asig.materiaNombre, '->', asig.profesorNombre);

            } catch (error) {
                errores++;
                erroresDetalle.push(`${asig.materiaNombre}: ${error.message}`);
                console.error('Error:', asig.materiaNombre, error);
            }
        }

        let mensaje = `ASIGNACIONES COMPLETADAS\n\n`;
        mensaje += `Nuevas: ${exitosas}\n`;
        mensaje += `Actualizadas: ${actualizadas}\n`;
        mensaje += `Errores: ${errores}\n`;
        mensaje += `Total procesadas: ${asignaciones.length}\n\n`;
        mensaje += `Grupo: ${asignaciones[0].codigoGrupo}\n`;
        mensaje += `Turno: ${turnoTexto}\n`;
        mensaje += `Periodo: ${periodo}\n`;
        mensaje += `Orden: ${orden}`;

        if (erroresDetalle.length > 0) {
            mensaje += '\n\nErrores:\n' + erroresDetalle.join('\n');
        }

        alert(mensaje);

        if (exitosas > 0 || actualizadas > 0) {
            cerrarModal();
            if (typeof cargarAsignaciones === 'function') {
                await cargarAsignaciones();
            }
        }

    } catch (error) {
        console.error('ERROR en guardarAsignacionesAsignar2:', error);
        alert('Error al guardar asignaciones: ' + error.message);
    }
}
async function reasignarProfesor(asignacionId) {
    // Obtener datos de la asignación actual
    const asignDoc = await db.collection('profesorMaterias').doc(asignacionId).get();

    if (!asignDoc.exists) {
        alert('No se encontró la asignación');
        return;
    }

    const asignActual = asignDoc.data();

    if (!confirm(`Reasignar profesor para:\n\nMateria: ${asignActual.materiaNombre}\nGrupo: ${asignActual.grupoNombre}\nProfesor actual: ${asignActual.profesorNombre}\n\nContinuar?`)) {
        return;
    }

    // Desactivar asignación actual (para mantener historial)
    try {
        await db.collection('profesorMaterias').doc(asignacionId).update({
            activa: false,
            fechaFin: firebase.firestore.FieldValue.serverTimestamp()
        });
    } catch (error) {
        console.error('Error al desactivar asignación:', error);
    }

    // Mostrar formulario para nueva asignación
    mostrarFormAsignarProfesor();
}
async function reasignarProfesorDirecto(asignacionId) {
    try {
        const asignDoc = await db.collection('profesorMaterias').doc(asignacionId).get();
        if (!asignDoc.exists) { alert('No se encontró la asignación'); return; }
        const asignActual = asignDoc.data();

        // Extraer codigoCarrera del codigoGrupo (usar lastIndexOf para soportar códigos con guión, ej. "LAE-1")
        const guion = asignActual.codigoGrupo.lastIndexOf('-');
        const codigoCarrera = asignActual.codigoGrupo.substring(0, guion);
        const periodoNum = asignActual.periodo;

        // Cargar profesores disponibles
        const profesoresValidos = [];

        const [profesoresPurosSnap, coordinadoresSnap] = await Promise.all([
            db.collection('usuarios').where('rol', '==', 'profesor').where('activo', '==', true).get(),
            db.collection('usuarios').where('rol', '==', 'coordinador').where('activo', '==', true).get()
        ]);

        profesoresPurosSnap.forEach(doc => {
            const data = doc.data();
            if (data.carreras && Array.isArray(data.carreras)) {
                const tieneCarrera = data.carreras.some(c => {
                    if (typeof c === 'string') return c === usuarioActual.carreraId;
                    else if (typeof c === 'object' && c.carreraId) return c.carreraId === usuarioActual.carreraId;
                    return false;
                });
                if (tieneCarrera) profesoresValidos.push({ id: doc.id, ...data });
            }
        });

        coordinadoresSnap.forEach(doc => {
            const data = doc.data();
            if (!data.roles || !data.roles.includes('profesor')) return;
            let tieneAcceso = data.carreras && Array.isArray(data.carreras)
                ? data.carreras.some(c => (typeof c === 'string' ? c : c.carreraId) === usuarioActual.carreraId)
                : data.carreraId === usuarioActual.carreraId;
            if (tieneAcceso) profesoresValidos.push({ id: doc.id, ...data });
        });

        profesoresValidos.sort((a, b) => a.nombre.localeCompare(b.nombre));

        let profesoresHtml = '<option value="">Seleccionar nuevo profesor...</option>';
        profesoresValidos.forEach(prof => {
            const selected = prof.id === asignActual.profesorId ? 'selected' : '';
            const rolDisplay = prof.rol === 'coordinador' ? ' (Coordinador)' : '';
            profesoresHtml += `<option value="${prof.id}" data-nombre="${prof.nombre}" ${selected}>${prof.nombre}${rolDisplay}</option>`;
        });

        const turnoOpts = [
            { v: 1, t: 'Matutino' }, { v: 2, t: 'Vespertino' },
            { v: 3, t: 'Nocturno' }, { v: 4, t: 'Sabatino' }
        ].map(o => `<option value="${o.v}" ${asignActual.turno == o.v ? 'selected' : ''}>${o.t}</option>`).join('');

        const ordenActual = parseInt(asignActual.orden || '1');

        const html = `
            <div style="background:white;padding:28px;border-radius:15px;max-width:620px;margin:20px auto;">
                <h3 style="margin:0 0 4px;color:#667eea;">Gestionar Asignación</h3>

                <div style="background:#f5f5f5;padding:14px 16px;border-radius:8px;margin-bottom:22px;font-size:0.92rem;">
                    <p style="margin:4px 0;"><strong>Materia:</strong> ${asignActual.materiaNombre}</p>
                    <p style="margin:4px 0;"><strong>Grupo actual:</strong> ${asignActual.codigoGrupo}</p>
                    <p style="margin:4px 0;"><strong>Profesor actual:</strong> ${asignActual.profesorNombre}</p>
                </div>

                <hr style="border:none;border-top:2px solid #e0e0e0;margin:0 0 20px;">

                <!-- Sección 1: Reasignar Profesor -->
                <h4 style="color:#444;margin:0 0 12px;font-size:0.88rem;text-transform:uppercase;letter-spacing:0.5px;">Reasignar Profesor</h4>
                <div style="display:flex;gap:10px;align-items:flex-end;margin-bottom:24px;flex-wrap:wrap;">
                    <select id="nuevoProfesorReasignar" style="flex:1;min-width:220px;padding:10px;border:2px solid #ddd;border-radius:8px;font-size:0.95rem;">
                        ${profesoresHtml}
                    </select>
                    <button onclick="confirmarReasignacionProfesor('${asignacionId}')"
                        style="padding:10px 18px;background:linear-gradient(135deg,#667eea,#764ba2);color:white;border:none;border-radius:8px;font-weight:600;cursor:pointer;white-space:nowrap;">
                        Cambiar Profesor
                    </button>
                </div>

                <hr style="border:none;border-top:2px solid #e0e0e0;margin:0 0 20px;">

                <!-- Sección 2: Reasignar Grupo -->
                <h4 style="color:#444;margin:0 0 12px;font-size:0.88rem;text-transform:uppercase;letter-spacing:0.5px;">Reasignar Grupo</h4>
                <div style="background:#fff8e1;border-left:3px solid #ffc107;padding:10px 14px;border-radius:6px;margin-bottom:14px;font-size:0.86rem;color:#555;line-height:1.4;">
                    ⚠️ Esto <strong>mueve</strong> la asignación existente al nuevo grupo. Para tener la misma materia en un segundo grupo con otro profesor, usa <em>Asignar por Materia</em>.
                </div>
                <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:24px;">
                    <div>
                        <label style="display:block;font-size:0.84rem;font-weight:600;color:#555;margin-bottom:5px;">Turno</label>
                        <select id="nuevoTurnoReasignar" style="padding:10px;border:2px solid #ddd;border-radius:8px;min-width:140px;">
                            ${turnoOpts}
                        </select>
                    </div>
                    <div>
                        <label style="display:block;font-size:0.84rem;font-weight:600;color:#555;margin-bottom:5px;">Número de grupo</label>
                        <input type="number" id="nuevoOrdenReasignar" min="1" max="99" value="${ordenActual}"
                            style="padding:10px;border:2px solid #ddd;border-radius:8px;width:90px;font-size:0.95rem;">
                    </div>
                    <button onclick="confirmarReasignacionGrupo('${asignacionId}',${periodoNum},'${codigoCarrera}','${asignActual.codigoGrupo}')"
                        style="padding:10px 18px;background:linear-gradient(135deg,#e65100,#ff6d00);color:white;border:none;border-radius:8px;font-weight:600;cursor:pointer;white-space:nowrap;">
                        Cambiar Grupo
                    </button>
                </div>

                <div style="text-align:right;">
                    <button onclick="cerrarModal()"
                        style="padding:10px 20px;background:#f5f5f5;border:2px solid #ddd;border-radius:8px;font-weight:600;cursor:pointer;">
                        Cerrar
                    </button>
                </div>
            </div>
        `;

        document.getElementById('contenidoModal').innerHTML = html;
        document.getElementById('modalGenerico').style.display = 'flex';

    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar formulario de reasignación');
    }
}

async function confirmarReasignacionProfesor(asignacionId) {
    const select = document.getElementById('nuevoProfesorReasignar');
    const nuevoProfesorId = select.value;
    const nuevoProfesorNombre = select.options[select.selectedIndex].dataset.nombre;

    if (!nuevoProfesorId) { alert('Selecciona un profesor'); return; }

    try {
        await db.collection('profesorMaterias').doc(asignacionId).update({
            profesorId: nuevoProfesorId,
            profesorNombre: nuevoProfesorNombre,
            fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
        });
        alert('Profesor reasignado correctamente');
        cerrarModal();
        await cargarAsignaciones();
    } catch (error) {
        console.error('Error:', error);
        alert('Error al reasignar: ' + error.message);
    }
}

async function confirmarReasignacionGrupo(asignacionId, periodoNum, codigoCarrera, codigoGrupoActual) {
    const turnoEl = document.getElementById('nuevoTurnoReasignar');
    const ordenEl = document.getElementById('nuevoOrdenReasignar');
    const nuevoTurno = parseInt(turnoEl.value);
    const nuevoTurnoNombre = turnoEl.options[turnoEl.selectedIndex].text;
    const nuevoOrden = String(parseInt(ordenEl.value) || 1).padStart(2, '0');

    if (!nuevoTurno || !ordenEl.value.trim()) { alert('Completa turno y número de grupo'); return; }

    const nuevoCodigoGrupo = `${codigoCarrera}-${nuevoTurno}${periodoNum}${nuevoOrden}`;

    if (nuevoCodigoGrupo === codigoGrupoActual) {
        alert('El grupo seleccionado es el mismo que el actual.'); return;
    }

    try {
        const asignDoc = await db.collection('profesorMaterias').doc(asignacionId).get();
        const asign = asignDoc.data();

        // Verificar que el grupo destino no tenga ya esta materia
        const existenteDestino = await db.collection('profesorMaterias')
            .where('materiaId', '==', asign.materiaId)
            .where('codigoGrupo', '==', nuevoCodigoGrupo)
            .where('activa', '==', true)
            .get();

        if (!existenteDestino.empty) {
            alert(`La materia "${asign.materiaNombre}" ya tiene una asignación activa en el grupo ${nuevoCodigoGrupo}.\n\nElimínala primero si deseas reemplazarla.`);
            return;
        }

        // Contar registros afectados antes de confirmar
        const [calsSnap, inscSnap] = await Promise.all([
            db.collection('calificaciones')
                .where('materiaId', '==', asign.materiaId)
                .where('codigoGrupo', '==', codigoGrupoActual)
                .get(),
            db.collection('inscripcionesEspeciales')
                .where('materiaId', '==', asign.materiaId)
                .where('codigoGrupo', '==', codigoGrupoActual)
                .where('activa', '==', true)
                .get()
        ]);

        let confirmMsg =
            `MOVER ASIGNACIÓN AL NUEVO GRUPO\n\n` +
            `Materia: ${asign.materiaNombre}\n` +
            `Grupo actual: ${codigoGrupoActual}  →  Grupo nuevo: ${nuevoCodigoGrupo}\n`;
        if (calsSnap.size > 0) confirmMsg += `\n• ${calsSnap.size} calificación(es) serán actualizadas`;
        if (inscSnap.size > 0) confirmMsg += `\n• ${inscSnap.size} inscripción(es) especial(es) activa(s) serán actualizadas`;
        confirmMsg += `\n\n⚠️ Esto mueve la asignación existente, no crea una nueva.\n\n¿Continuar?`;

        if (!confirm(confirmMsg)) return;

        const ahora = firebase.firestore.FieldValue.serverTimestamp();

        // 1. UPDATE profesorMaterias
        await db.collection('profesorMaterias').doc(asignacionId).update({
            codigoGrupo: nuevoCodigoGrupo,
            turno: nuevoTurno,
            turnoNombre: nuevoTurnoNombre,
            orden: nuevoOrden,
            fechaActualizacion: ahora
        });

        // 2. UPDATE calificaciones
        if (!calsSnap.empty) {
            let batch = db.batch(); let n = 0;
            for (const doc of calsSnap.docs) {
                batch.update(doc.ref, { codigoGrupo: nuevoCodigoGrupo });
                if (++n === 499) { await batch.commit(); batch = db.batch(); n = 0; }
            }
            if (n > 0) await batch.commit();
        }

        // 3. UPDATE inscripcionesEspeciales activas
        if (!inscSnap.empty) {
            let batch = db.batch(); let n = 0;
            for (const doc of inscSnap.docs) {
                batch.update(doc.ref, { codigoGrupo: nuevoCodigoGrupo });
                if (++n === 499) { await batch.commit(); batch = db.batch(); n = 0; }
            }
            if (n > 0) await batch.commit();
        }

        // 4. HORARIO: mover si ya no quedan asignaciones activas en el grupo viejo
        const restantesSnap = await db.collection('profesorMaterias')
            .where('codigoGrupo', '==', codigoGrupoActual)
            .where('activa', '==', true)
            .get();

        let horarioMovido = false;
        if (restantesSnap.empty) {
            const horarioDoc = await db.collection('horarios').doc(codigoGrupoActual).get();
            if (horarioDoc.exists) {
                const horBatch = db.batch();
                horBatch.set(db.collection('horarios').doc(nuevoCodigoGrupo), {
                    ...horarioDoc.data(),
                    codigoGrupo: nuevoCodigoGrupo,
                    fechaSubida: ahora
                });
                horBatch.delete(db.collection('horarios').doc(codigoGrupoActual));
                await horBatch.commit();
                horarioMovido = true;
            }
        }

        let resumen = `✓ Asignación movida a ${nuevoCodigoGrupo}`;
        if (calsSnap.size > 0) resumen += `\n✓ ${calsSnap.size} calificación(es) actualizadas`;
        if (inscSnap.size > 0) resumen += `\n✓ ${inscSnap.size} inscripción(es) especial(es) actualizadas`;
        if (horarioMovido) resumen += `\n✓ Horario transferido al nuevo grupo`;

        alert(resumen);
        cerrarModal();
        await cargarAsignaciones();

    } catch (error) {
        console.error('Error al reasignar grupo:', error);
        alert('Error al reasignar grupo: ' + error.message);
    }
}


async function eliminarAsignacion(asignacionId) {
    try {
        const asignDoc = await db.collection('profesorMaterias').doc(asignacionId).get();
        if (!asignDoc.exists) { alert('No se encontró la asignación'); return; }
        const asign = asignDoc.data();

        // Revisar registros afectados antes de confirmar
        const [calsSnap, inscSnap] = await Promise.all([
            db.collection('calificaciones')
                .where('materiaId', '==', asign.materiaId)
                .where('codigoGrupo', '==', asign.codigoGrupo)
                .get(),
            db.collection('inscripcionesEspeciales')
                .where('materiaId', '==', asign.materiaId)
                .where('codigoGrupo', '==', asign.codigoGrupo)
                .where('activa', '==', true)
                .get()
        ]);

        let confirmMsg =
            `¿Eliminar asignación?\n\n` +
            `Materia: ${asign.materiaNombre}\n` +
            `Grupo: ${asign.codigoGrupo}\n` +
            `Profesor: ${asign.profesorNombre}\n`;
        if (calsSnap.size > 0)
            confirmMsg += `\n• ${calsSnap.size} calificación(es) guardadas se conservan para el archivo de fin de periodo.`;
        if (inscSnap.size > 0)
            confirmMsg += `\n• ${inscSnap.size} inscripción(es) especial(es) activa(s) serán cerradas.`;
        confirmMsg += '\n\n¿Continuar?';

        if (!confirm(confirmMsg)) return;

        const ahora = firebase.firestore.FieldValue.serverTimestamp();

        // 1. Desactivar la asignación (soft-delete para que archivarCalificaciones la incluya al cerrar periodo)
        await db.collection('profesorMaterias').doc(asignacionId).update({
            activa: false,
            fechaFin: ahora
        });

        // 2. Cerrar inscripcionesEspeciales activas vinculadas
        if (!inscSnap.empty) {
            let batch = db.batch(); let n = 0;
            for (const doc of inscSnap.docs) {
                batch.update(doc.ref, {
                    activa: false,
                    fechaBaja: ahora,
                    motivoBaja: 'Asignación de profesor eliminada'
                });
                if (++n === 499) { await batch.commit(); batch = db.batch(); n = 0; }
            }
            if (n > 0) await batch.commit();
        }

        // 3. Eliminar horario si ya no quedan asignaciones activas en el grupo
        const restantesSnap = await db.collection('profesorMaterias')
            .where('codigoGrupo', '==', asign.codigoGrupo)
            .where('activa', '==', true)
            .get();

        let horarioBorrado = false;
        if (restantesSnap.empty) {
            const horarioDoc = await db.collection('horarios').doc(asign.codigoGrupo).get();
            if (horarioDoc.exists) {
                await db.collection('horarios').doc(asign.codigoGrupo).delete();
                horarioBorrado = true;
            }
        }

        let resumen = '✓ Asignación eliminada';
        if (inscSnap.size > 0) resumen += `\n✓ ${inscSnap.size} inscripción(es) especial(es) cerradas`;
        if (horarioBorrado) resumen += '\n✓ Horario del grupo eliminado (sin asignaciones activas)';

        alert(resumen);
        await cargarAsignaciones();

    } catch (error) {
        console.error('Error al eliminar asignación:', error);
        alert('Error al eliminar: ' + error.message);
    }
}


async function cargarInscripciones() {
    try {
        // Cargar inscripciones activas
        let query = db.collection('alumnoMaterias').where('inscrito', '==', true);

        // Filtrar por carrera si es coordinador
        if (usuarioActual.rol === 'coordinador' && usuarioActual.carreraId) {
            query = query.where('carreraId', '==', usuarioActual.carreraId);
        }

        const snapshot = await query.get();
        const container = document.getElementById('listaInscripciones');

        if (snapshot.empty) {
            container.innerHTML = '<div class="sin-datos">No hay alumnos inscritos a materias</div>';
            return;
        }

        let html = '';
        snapshot.forEach(doc => {
            const inscripcion = doc.data();
            html += `
 <div class="item">
 <div class="item-info">
 <h4>‍ ${inscripcion.alumnoNombre} (${inscripcion.alumnoMatricula})</h4>
 <p> Materia: ${inscripcion.materiaNombre}</p>
 <p> Grupo: ${inscripcion.grupoNombre} | Periodo: ${inscripcion.periodo}</p>
 </div>
 <div class="item-acciones">
 <button onclick="darDeBajaAlumno('${doc.id}')" class="btn-eliminar"> Dar de Baja</button>
 </div>
 </div>
 `;
        });

        container.innerHTML = html;
    } catch (error) {
        console.error('Error al cargar inscripciones:', error);
        document.getElementById('listaInscripciones').innerHTML =
            '<p style="color: red;">Error al cargar inscripciones</p>';
    }
}

async function mostrarFormInscribirAlumno() {
    document.getElementById('tituloModal').textContent = 'Inscribir Alumno a Materia';

    // Cargar alumnos
    const alumnosSnap = await db.collection('usuarios').where('rol', '==', 'alumno').get();
    let alumnosHtml = '<option value="">Seleccionar alumno...</option>';
    alumnosSnap.forEach(doc => {
        const alum = doc.data();
        alumnosHtml += `<option value="${doc.id}" data-nombre="${alum.nombre}" data-matricula="${alum.matricula}">${alum.nombre} (${alum.matricula})</option>`;
    });

    // Cargar materias de la carrera
    let materiasQuery = db.collection('materias');
    if (usuarioActual.rol === 'coordinador' && usuarioActual.carreraId) {
        materiasQuery = materiasQuery.where('carreraId', '==', usuarioActual.carreraId);
    }
    const materiasSnap = await materiasQuery.get();
    let materiasHtml = '<option value="">Seleccionar materia...</option>';
    materiasSnap.forEach(doc => {
        const mat = doc.data();
        materiasHtml += `<option value="${doc.id}" data-nombre="${mat.nombre}" data-codigo="${mat.codigo}">${mat.nombre} (${mat.codigo})</option>`;
    });

    // Cargar grupos de la carrera
    let gruposQuery = db.collection('grupos');
    if (usuarioActual.rol === 'coordinador' && usuarioActual.carreraId) {
        gruposQuery = gruposQuery.where('carreraId', '==', usuarioActual.carreraId);
    }
    gruposQuery = gruposQuery.where('activo', '==', true);
    const gruposSnap = await gruposQuery.get();

    // Ordenar en cliente
    const gruposArray = [];
    gruposSnap.forEach(doc => {
        gruposArray.push({
            id: doc.id,
            data: doc.data()
        });
    });
    gruposArray.sort((a, b) => (a.data.ordenamiento || 0) - (b.data.ordenamiento || 0));

    let gruposHtml = '<option value="">Seleccionar grupo...</option>';
    gruposArray.forEach(item => {
        gruposHtml += `<option value="${item.id}" data-nombre="${item.data.nombre}">${item.data.nombre}</option>`;
    });

    const html = `
 <form onsubmit="guardarInscripcionAlumno(event)">
 <div class="form-grupo">
 <label>Alumno: *</label>
 <select id="alumnoInscribir" required>
 ${alumnosHtml}
 </select>
 </div>
 
 <div class="form-grupo">
 <label>Materia: *</label>
 <select id="materiaInscribir" required>
 ${materiasHtml}
 </select>
 </div>
 
 <div class="form-grupo">
 <label>Grupo: *</label>
 <select id="grupoInscribir" required>
 ${gruposHtml}
 </select>
 </div>
 
 <div class="form-grupo">
 <label>Periodo: *</label>
 <input type="text" id="periodoInscribir" required placeholder="Ej: 2026-1" value="2026-1">
 <small style="color: #666;">Formato: AÑO-SEMESTRE (ej: 2026-1)</small>
 </div>
 
 <div class="form-botones">
 <button type="submit" class="btn-guardar"> Inscribir Alumno</button>
 <button type="button" onclick="cerrarModal()" class="btn-cancelar"> Cancelar</button>
 </div>
 </form>
 `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'block';
}

async function guardarInscripcionAlumno(event) {
    event.preventDefault();

    const alumnoSelect = document.getElementById('alumnoInscribir');
    const materiaSelect = document.getElementById('materiaInscribir');
    const grupoSelect = document.getElementById('grupoInscribir');

    const alumnoId = alumnoSelect.value;
    const alumnoNombre = alumnoSelect.options[alumnoSelect.selectedIndex].dataset.nombre;
    const alumnoMatricula = alumnoSelect.options[alumnoSelect.selectedIndex].dataset.matricula;

    const materiaId = materiaSelect.value;
    const materiaNombre = materiaSelect.options[materiaSelect.selectedIndex].dataset.nombre;
    const materiaCodigo = materiaSelect.options[materiaSelect.selectedIndex].dataset.codigo;

    const grupoId = grupoSelect.value;
    const grupoNombre = grupoSelect.options[grupoSelect.selectedIndex].dataset.nombre;

    const periodo = document.getElementById('periodoInscribir').value.trim();

    // Verificar si ya está inscrito
    const existe = await db.collection('alumnoMaterias')
        .where('alumnoId', '==', alumnoId)
        .where('materiaId', '==', materiaId)
        .where('grupoId', '==', grupoId)
        .where('periodo', '==', periodo)
        .where('inscrito', '==', true)
        .get();

    if (!existe.empty) {
        alert(' Este alumno ya está inscrito en esta materia y grupo');
        return;
    }

    // Crear inscripción
    const inscripcion = {
        alumnoId: alumnoId,
        alumnoNombre: alumnoNombre,
        alumnoMatricula: alumnoMatricula,
        materiaId: materiaId,
        materiaNombre: materiaNombre,
        materiaCodigo: materiaCodigo,
        grupoId: grupoId,
        grupoNombre: grupoNombre,
        carreraId: usuarioActual.carreraId || null,
        periodo: periodo,
        inscrito: true,
        fechaInscripcion: firebase.firestore.FieldValue.serverTimestamp()
    };

    try {
        await db.collection('alumnoMaterias').add(inscripcion);
        alert(' Alumno inscrito correctamente');
        cerrarModal();
        cargarInscripciones();
    } catch (error) {
        console.error('Error:', error);
        alert('Error al inscribir alumno');
    }
}

async function darDeBajaAlumno(inscripcionId) {
    if (!confirm('¿Dar de baja a este alumno de la materia?')) {
        return;
    }

    try {
        await db.collection('alumnoMaterias').doc(inscripcionId).update({
            inscrito: false,
            fechaBaja: firebase.firestore.FieldValue.serverTimestamp()
        });

        alert(' Alumno dado de baja');
        cargarInscripciones();
    } catch (error) {
        console.error('Error:', error);
        alert('Error al dar de baja');
    }
}

// ===== GESTIÓN DE PROFESORES (CREAR/EDITAR) =====

async function cargarProfesores() {
    try {
        // CAMBIO: Cargar TODOS los usuarios de la carrera, luego filtrar
        const snapshot = await db.collection('usuarios')
            .where('carreras', 'array-contains', usuarioActual.carreraId)
            .get();

        const container = document.getElementById('listaProfesores');

        // Filtrar profesores y coordinadores con esProfesor: true
        const profesoresValidos = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            // Incluir si es profesor, si tiene 'profesor' en roles, o si es coordinador con esProfesor: true
            if (data.rol === 'profesor' || (data.roles && data.roles.includes('profesor')) || (data.rol === 'coordinador' && data.esProfesor === true)) {
                profesoresValidos.push({
                    id: doc.id,
                    ...data
                });
            }
        });

        if (profesoresValidos.length === 0) {
            container.innerHTML = '<div class="sin-datos">No hay profesores registrados</div>';
            return;
        }

        let html = '';
        profesoresValidos.forEach(item => {
            const profesor = item;
            const rolDisplay = (profesor.rol === 'coordinador' || (profesor.rol !== 'profesor' && profesor.roles && profesor.roles.includes('profesor'))) ? '(Coordinador-Profesor)' : '';
            html += `
 <div class="item">
 <div class="item-info">
 <h4>${profesor.nombre} ${rolDisplay}</h4>
 <p>${profesor.email}</p>
 <p>${profesor.activo ? '<span style="color: #4caf50;"></span> Activo' : '<span style="color: #f44336;"></span> Inactivo'}</p>
 </div>
 <div class="item-acciones">
 ${profesor.rol === 'profesor' && !(profesor.roles && profesor.roles.includes('coordinador')) ? `
 <button onclick="editarProfesor('${item.id}')" class="btn-editar">Editar</button>
 <button onclick="toggleActivoUsuario('${item.id}', 'profesor', ${!profesor.activo})" class="${profesor.activo ? 'botAzu' : 'botVerde'}">
 ${profesor.activo ? 'Desactivar' : 'Activar'}
 </button>
 ` : `
 <span style="color: #666; font-size: 0.9rem;">Coordinador (no editable desde aquí)</span>
 `}
 </div>
 </div>
 `;
        });

        container.innerHTML = html;
    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar profesores');
    }
}

function mostrarFormProfesor(profesorId = null) {
    const esEdicion = profesorId !== null;
    document.getElementById('tituloModal').textContent = esEdicion ? 'Editar Profesor' : 'Nuevo Profesor';

    const html = `
 <form onsubmit="guardarProfesor(event, '${profesorId || ''}')">
 <div class="form-grupo">
 <label>Nombre Completo: *</label>
 <input type="text" id="nombreProfesor" required placeholder="Nombre completo">
 </div>
 
 <div class="form-grupo">
 <label>Email: *</label>
 <input type="email" id="emailProfesor" required placeholder="profesor@escuela.com">
 </div>
 
 ${!esEdicion ? `
 <div class="form-grupo">
 <label>Contraseña Temporal: *</label>
 <input type="text" id="passwordProfesor" required placeholder="Mínimo 6 caracteres" value="Profesor123!">
 <small style="color: #666;">El profesor podrá cambiarla después</small>
 </div>
 ` : ''}
 
 <div class="form-grupo">
 <label>
 <input type="checkbox" id="activoProfesor" checked>
 Profesor activo
 </label>
 </div>

 <div class="form-botones">
 <button type="submit" class="btn-guardar"> Guardar</button>
 <button type="button" onclick="cerrarModal()" class="btn-cancelar"> Cancelar</button>
 ${esEdicion ? `<button type="button" onclick="eliminarProfesor('${profesorId}', document.getElementById('nombreProfesor').value)" class="botRojo">Eliminar</button>` : ''}
 </div>
 </form>
 `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'block';

    if (esEdicion) {
        cargarDatosProfesor(profesorId);
    }
}

async function cargarDatosProfesor(profesorId) {
    try {
        const doc = await db.collection('usuarios').doc(profesorId).get();
        if (doc.exists) {
            const profesor = doc.data();
            document.getElementById('nombreProfesor').value = profesor.nombre;
            document.getElementById('emailProfesor').value = profesor.email;
            document.getElementById('activoProfesor').checked = profesor.activo;
        }
    } catch (error) {
        console.error('Error:', error);
    }
}

async function guardarProfesor(event, profesorId) {
    event.preventDefault();

    const nombre = document.getElementById('nombreProfesor').value.trim();
    const email = document.getElementById('emailProfesor').value.trim();
    const activo = document.getElementById('activoProfesor').checked;

    const userData = {
        nombre: nombre,
        email: email,
        rol: 'profesor',
        activo: activo
    };

    try {
        if (profesorId) {
            // Editar - verificar si el email cambió y hay duplicado
            const docActual = await db.collection('usuarios').doc(profesorId).get();
            const datosActuales = docActual.data() || {};
            const emailAnterior = datosActuales.email || '';

            if (email !== emailAnterior) {
                // Email cambió: buscar si ya existe otro doc con ese email
                const duplicadoSnap = await db.collection('usuarios')
                    .where('email', '==', email)
                    .limit(1)
                    .get();

                if (!duplicadoSnap.empty && duplicadoSnap.docs[0].id !== profesorId) {
                    const duplicadoDoc = duplicadoSnap.docs[0];
                    const duplicadoData = duplicadoDoc.data();

                    const confirmarUnificar = confirm(
                        `El email "${email}" ya pertenece a otro registro:\n\n` +
                        `Nombre: ${duplicadoData.nombre}\n` +
                        `Email: ${duplicadoData.email}\n\n` +
                        `Se unificarán ambos registros:\n` +
                        `- Las carreras de ambos se fusionarán en el registro original.\n` +
                        `- Las asignaciones de materias se migrarán al registro original.\n` +
                        `- El registro con email incorrecto se eliminará.\n\n` +
                        `¿Continuar?`
                    );

                    if (!confirmarUnificar) return;

                    // 1. Merge carreras (incluir siempre la carrera del coordinador actual)
                    const carrerasActuales = datosActuales.carreras || [];
                    const carrerasDuplicado = duplicadoData.carreras || [];
                    const carrerasUnidas = [...new Set([
                        ...carrerasDuplicado,
                        ...carrerasActuales,
                        usuarioActual.carreraId
                    ])];

                    // 2. Recolectar todas las operaciones de migración
                    const [pmSnap, calSnap] = await Promise.all([
                        db.collection('profesorMaterias').where('profesorId', '==', profesorId).get(),
                        db.collection('calificaciones').where('profesorId', '==', profesorId).get()
                    ]);

                    const ops = [];
                    // Actualizar doc original
                    ops.push({ type: 'update', ref: duplicadoDoc.ref, data: { nombre, activo, carreras: carrerasUnidas } });
                    // Eliminar doc con email incorrecto
                    ops.push({ type: 'delete', ref: db.collection('usuarios').doc(profesorId) });
                    // Migrar profesorMaterias
                    pmSnap.forEach(pmDoc => ops.push({ type: 'update', ref: pmDoc.ref, data: { profesorId: duplicadoDoc.id, profesorNombre: nombre } }));
                    // Migrar calificaciones
                    calSnap.forEach(calDoc => ops.push({ type: 'update', ref: calDoc.ref, data: { profesorId: duplicadoDoc.id, profesorNombre: nombre } }));

                    // Commit en chunks de 499 (límite Firestore = 500)
                    const CHUNK = 499;
                    for (let i = 0; i < ops.length; i += CHUNK) {
                        const batch = db.batch();
                        ops.slice(i, i + CHUNK).forEach(op => {
                            if (op.type === 'update') batch.update(op.ref, op.data);
                            else batch.delete(op.ref);
                        });
                        await batch.commit();
                    }

                    alert(
                        `Registros unificados correctamente.\n\n` +
                        `Nombre: ${nombre}\n` +
                        `Email: ${email}\n` +
                        `Carreras fusionadas: ${carrerasUnidas.length}\n` +
                        `Asignaciones migradas: ${pmSnap.size}\n` +
                        `Calificaciones migradas: ${calSnap.size}`
                    );
                    cerrarModal();
                    cargarProfesores();
                    return;
                }
            }

            // Sin duplicado: actualizar en usuarios
            await db.collection('usuarios').doc(profesorId).update(userData);

            // Si el nombre cambió, propagar a profesorMaterias y calificaciones
            const nombreAnterior = datosActuales.nombre || '';
            if (nombre !== nombreAnterior) {
                const [pmSnap, calSnap, repSnap] = await Promise.all([
                    db.collection('profesorMaterias').where('profesorId', '==', profesorId).get(),
                    db.collection('calificaciones').where('profesorId', '==', profesorId).get(),
                    db.collection('reportesPrefecto').get()
                ]);

                const ops = [];
                pmSnap.forEach(doc => ops.push({ ref: doc.ref, data: { profesorNombre: nombre } }));
                calSnap.forEach(doc => ops.push({ ref: doc.ref, data: { profesorNombre: nombre } }));
                repSnap.forEach(docSnap => {
                    if (!(profesorId in (docSnap.data().profesores || {}))) return;
                    ops.push({ ref: docSnap.ref, data: { [`profesores.${profesorId}.nombre`]: nombre } });
                });

                const CHUNK = 499;
                for (let i = 0; i < ops.length; i += CHUNK) {
                    const batch = db.batch();
                    ops.slice(i, i + CHUNK).forEach(op => batch.update(op.ref, op.data));
                    await batch.commit();
                }
            }

            alert(' Profesor actualizado');
        } else {
            // Crear nuevo
            const password = document.getElementById('passwordProfesor').value;

            if (password.length < 6) {
                alert('La contraseña debe tener al menos 6 caracteres');
                return;
            }

            // Usar instancia secundaria de Firebase para crear sin cerrar sesión
            const secondaryApp = firebase.initializeApp(firebaseConfig, 'SecondaryProfesor_' + Date.now());
            const secondaryAuth = secondaryApp.auth();

            try {
                // Crear en Authentication con instancia secundaria
                const userCredential = await secondaryAuth.createUserWithEmailAndPassword(email, password);
                const newUid = userCredential.user.uid;

                console.log('Profesor creado en Authentication:', newUid);

                // Guardar en Firestore CON carreras
                userData.carreras = [usuarioActual.carreraId];
                userData.roles = ['profesor']; // Agregar roles
                userData.fechaCreacion = firebase.firestore.FieldValue.serverTimestamp();

                console.log('Guardando profesor en Firestore...', newUid);
                await db.collection('usuarios').doc(newUid).set(userData);
                console.log('Profesor guardado en Firestore');

                // Cerrar sesión de la instancia secundaria
                await secondaryAuth.signOut();

                // Eliminar la app secundaria
                await secondaryApp.delete();

                // Mostrar éxito SIN cerrar sesión del coordinador
                alert(`Profesor creado \n\nNombre: ${nombre}\nEmail: ${email}\nPassword: ${password}`);

            } catch (authError) {
                if (authError.code === 'auth/email-already-in-use') {
                    // Email ya existe - buscar si es profesor
                    const existeSnap = await db.collection('usuarios')
                        .where('email', '==', email)
                        .where('rol', '==', 'profesor')
                        .limit(1)
                        .get();

                    if (!existeSnap.empty) {
                        const profesorDoc = existeSnap.docs[0];
                        const profesorData = profesorDoc.data();
                        const carrerasActuales = profesorData.carreras || [];

                        if (!carrerasActuales.includes(usuarioActual.carreraId)) {
                            await db.collection('usuarios').doc(profesorDoc.id).update({
                                carreras: [...carrerasActuales, usuarioActual.carreraId]
                            });
                            alert(` Profesor ya existía en otra carrera.\n\nSe agregó a tu carrera exitosamente.\n\n IMPORTANTE:\nEl profesor mantiene su contraseña original.\nLa contraseña que ingresaste NO se aplicó.\n\nNombre: ${profesorData.nombre}\nEmail: ${email}`);
                        } else {
                            alert(`Este profesor ya está en tu carrera.\n\nNombre: ${profesorData.nombre}`);
                        }

                        cerrarModal();
                        cargarProfesores();
                        return;
                    }

                    // Buscar si es coordinador (u otro rol) - permitir agregarlo también como profesor
                    const existeOtroRol = await db.collection('usuarios')
                        .where('email', '==', email)
                        .limit(1)
                        .get();

                    if (!existeOtroRol.empty) {
                        const otroDoc = existeOtroRol.docs[0];
                        const otroData = otroDoc.data();
                        const rolActual = otroData.rol || 'desconocido';

                        // Confirmar que quiere agregarlo como profesor
                        const confirmar = confirm(
                            `Este email pertenece a un usuario con rol "${rolActual}":\n\n` +
                            `Nombre: ${otroData.nombre}\n` +
                            `Email: ${email}\n\n` +
                            `¿Deseas agregarlo también como profesor en tu carrera?\n` +
                            `(Se le añadirá el rol "profesor" sin afectar su rol actual)`
                        );

                        if (confirmar) {
                            const rolesActuales = otroData.roles || [rolActual];
                            const carrerasActuales = otroData.carreras || [];

                            const updates = {};

                            // Agregar rol profesor si no lo tiene
                            if (!rolesActuales.includes('profesor')) {
                                updates.roles = [...rolesActuales, 'profesor'];
                            }

                            // Agregar carrera si no la tiene
                            if (!carrerasActuales.includes(usuarioActual.carreraId)) {
                                updates.carreras = [...carrerasActuales, usuarioActual.carreraId];
                            }

                            if (Object.keys(updates).length > 0) {
                                await db.collection('usuarios').doc(otroDoc.id).update(updates);
                                alert(
                                    `Usuario agregado como profesor exitosamente\n\n` +
                                    `Nombre: ${otroData.nombre}\n` +
                                    `Rol original: ${rolActual}\n` +
                                    `Roles ahora: ${(updates.roles || rolesActuales).join(', ')}\n\n` +
                                    `IMPORTANTE:\nEl usuario mantiene su contraseña original.\n` +
                                    `Ahora aparecerá en tu lista de profesores.`
                                );
                            } else {
                                alert(`Este usuario ya tiene rol profesor y ya está en tu carrera.\n\nNombre: ${otroData.nombre}`);
                            }

                            cerrarModal();
                            cargarProfesores();
                            return;
                        } else {
                            // El coordinador canceló
                            try { await secondaryAuth.signOut(); } catch(e) {}
                            try { await secondaryApp.delete(); } catch(e) {}
                            return;
                        }
                    }
                }
                throw authError;
            }
        }

        cerrarModal();
        cargarProfesores();
    } catch (error) {
        console.error('Error:', error);

        let mensaje = 'Error al guardar profesor';
        if (error.code === 'auth/email-already-in-use') {
            mensaje = 'Este email ya está registrado en el sistema. No se pudo agregar como profesor.';
        } else if (error.code === 'auth/invalid-email') {
            mensaje = 'Email inválido';
        } else if (error.code === 'auth/weak-password') {
            mensaje = 'La contraseña debe tener al menos 6 caracteres';
        }

        alert(' ' + mensaje);
    }
}

function editarProfesor(profesorId) {
    mostrarFormProfesor(profesorId);
}

// ===== GESTIÓN DE ALUMNOS (CREAR/EDITAR) =====
// ===== SISTEMA DE FILTROS DE ALUMNOS =====
// Variables globales para filtros y cache
let _alumnosCache = [];          // todos los alumnos cargados
let _gruposDataCache = null;     // matriz de grupos
let _filtroEstado = 'todos';
let _filtroGrupo  = 'todos';
let _filtroTipo   = 'todos';

// Secciones de la lista. Egresado = graduado o pasante (igual que la pestaña Egresados de
// Control Escolar); los pasantes siguen con activo:true, por eso se revisan primero.
const SECCIONES_ALUMNOS = [
    { clave: 'activo',   titulo: 'Activos',   color: '#2e7d32' },
    { clave: 'inactivo', titulo: 'Inactivos', color: '#c62828' },
    { clave: 'graduado', titulo: 'Egresados', color: '#7b1fa2' }
];
const _seccionAlumnosAbierta = { activo: true, inactivo: false, graduado: false };

function _categoriaAlumno(a) {
    if (a.graduado || a.pasante) return 'graduado';
    return a.activo ? 'activo' : 'inactivo';
}

function setFiltroEstado(val) {
    _filtroEstado = val;
    document.querySelectorAll('#btnEstadoTodos,#btnEstadoActivo,#btnEstadoInactivo,#btnEstadoGraduado')
        .forEach(b => b.classList.remove('filtro-btn-activo'));
    const map = { todos: 'btnEstadoTodos', activo: 'btnEstadoActivo', inactivo: 'btnEstadoInactivo', graduado: 'btnEstadoGraduado' };
    const el = document.getElementById(map[val]);
    if (el) el.classList.add('filtro-btn-activo');
    aplicarFiltrosAlumnos();
}

function setFiltroGrupo(val) {
    _filtroGrupo = val;
    document.querySelectorAll('#botonesGrupoAlumnos .filtro-btn')
        .forEach(b => b.classList.remove('filtro-btn-activo'));
    const btnId = val === 'todos' ? 'btnGrupoTodos' : `btnGrupo_${val}`;
    const el = document.getElementById(btnId);
    if (el) el.classList.add('filtro-btn-activo');
    aplicarFiltrosAlumnos();
}

function setFiltroTipo(val) {
    _filtroTipo = val;
    document.querySelectorAll('#btnTipoTodos,#btnTipoRegular,#btnTipoEspecial')
        .forEach(b => b.classList.remove('filtro-btn-activo'));
    const map = { todos: 'btnTipoTodos', regular: 'btnTipoRegular', especial: 'btnTipoEspecial' };
    const el = document.getElementById(map[val]);
    if (el) el.classList.add('filtro-btn-activo');
    aplicarFiltrosAlumnos();
}

function aplicarFiltrosAlumnos() {
    const busqueda = (document.getElementById('filtroBusquedaAlumnos')?.value || '').toLowerCase().trim();
    const container = document.getElementById('listaAlumnos');

    let lista = _alumnosCache.filter(item => {
        const a = item.data;

        // Filtro estado
        if (_filtroEstado !== 'todos' && _categoriaAlumno(a) !== _filtroEstado) return false;

        // Filtro grupo (últimos 4 dígitos del codigoGrupo)
        if (_filtroGrupo !== 'todos') {
            const sufijo = a.codigoGrupo ? a.codigoGrupo.slice(-4) : '';
            if (sufijo !== _filtroGrupo) return false;
        }

        // Filtro tipo
        if (_filtroTipo === 'especial' && a.tipoAlumno !== 'especial') return false;
        if (_filtroTipo === 'regular'  && a.tipoAlumno === 'especial') return false;

        // Búsqueda por nombre o matrícula
        if (busqueda) {
            const nombre = (a.nombre || '').toLowerCase();
            const mat    = (a.matricula || '').toLowerCase();
            if (!nombre.includes(busqueda) && !mat.includes(busqueda)) return false;
        }

        return true;
    });

    // Ordenar alfabéticamente por nombre (sin costo extra: opera sobre datos ya en memoria)
    lista.sort((a, b) => (a.data.nombre || '').localeCompare(b.data.nombre || '', 'es'));

    const total = _alumnosCache.length;
    const mostrando = lista.length;
    const contadorEl = document.getElementById('contadorFiltroAlumnos');
    if (contadorEl) {
        contadorEl.textContent = mostrando === total
            ? `Mostrando ${total} alumno${total !== 1 ? 's' : ''}`
            : `Mostrando ${mostrando} de ${total} alumnos`;
    }

    if (lista.length === 0) {
        container.innerHTML = '<div class="sin-datos">No hay alumnos con los filtros seleccionados</div>';
        return;
    }

    const htmlSeccion = { activo: '', inactivo: '', graduado: '' };
    const conteo      = { activo: 0,  inactivo: 0,  graduado: 0 };
    lista.forEach(item => {
        const alumno = item.data;
        const id = item.id;
        const categoria = _categoriaAlumno(alumno);
        conteo[categoria]++;
        const _verUrl = '../../../index.html?m=' + encodeURIComponent(alumno.matricula || '') + '&e=' + encodeURIComponent(alumno.email || '');

        // Nombre del grupo
        let grupoNombre = 'Sin grupo';
        if (alumno.codigoGrupo) {
            grupoNombre = alumno.codigoGrupo;
            if (_gruposDataCache && _gruposDataCache.grupos) {
                const codigoSimple = alumno.codigoGrupo.split('-')[1];
                if (codigoSimple && _gruposDataCache.grupos[codigoSimple]) {
                    const gi = _gruposDataCache.grupos[codigoSimple];
                    grupoNombre = `${alumno.codigoGrupo} (${gi.nombreTurno}, P${gi.periodo})`;
                }
            }
        } else if (alumno.grupoId) {
            grupoNombre = alumno.grupoId;
        }

        // Badge estado
        let badgeEstado = '';
        if (alumno.graduado) {
            badgeEstado = '<span style="background:#7b1fa2;color:white;padding:2px 8px;border-radius:10px;font-size:0.75rem;font-weight:700;">Graduado</span>';
        } else if (alumno.pasante) {
            badgeEstado = '<span style="background:#f3e5f5;color:#7b1fa2;padding:2px 8px;border-radius:10px;font-size:0.75rem;font-weight:700;">Pasante</span>';
        } else if (alumno.activo) {
            badgeEstado = '<span style="background:#e8f5e9;color:#2e7d32;padding:2px 8px;border-radius:10px;font-size:0.75rem;font-weight:700;">Activo</span>';
        } else {
            badgeEstado = '<span style="background:#ffebee;color:#c62828;padding:2px 8px;border-radius:10px;font-size:0.75rem;font-weight:700;">Inactivo</span>';
        }

        // Badge tipo
        const badgeTipo = alumno.tipoAlumno === 'especial'
            ? '<span style="background:#e3f2fd;color:#1565c0;padding:2px 8px;border-radius:10px;font-size:0.75rem;font-weight:700;margin-left:6px;">Especial</span>'
            : '';

        htmlSeccion[categoria] += `
            <div class="item">
                <div class="item-info">
                    <h4>${alumno.nombre} ${badgeTipo}</h4>
                    <p>Matrícula: <strong>${alumno.matricula || 'N/A'}</strong> &nbsp;|&nbsp; ${badgeEstado}</p>
                    <p>Grupo: ${grupoNombre}</p>
                    <p style="color:#888;">${alumno.email}</p>
                </div>
                <div class="item-acciones">
                    <button onclick="window.open('${_verUrl}','_blank')" style="background:linear-gradient(135deg,#0288d1,#01579b);color:white;border:none;padding:6px 14px;border-radius:6px;font-weight:700;font-size:0.85rem;cursor:pointer;">Ver</button>
                    <button onclick="editarAlumno('${id}')" class="btn-editar">Editar</button>
                    ${alumno.graduado
                        ? `<button disabled style="background:#e65100;color:white;border:none;padding:6px 14px;border-radius:6px;font-weight:700;font-size:0.85rem;cursor:default;opacity:0.85;">Egresado</button>`
                        : `<button onclick="toggleActivoUsuario('${id}', 'alumno', ${!alumno.activo})" class="botAzu">${alumno.activo ? 'Desactivar' : 'Activar'}</button>`
                    }
                </div>
            </div>
        `;
    });

    // Al buscar, al elegir un estado o si solo hay una sección con alumnos, se muestra abierta
    const conAlumnos = SECCIONES_ALUMNOS.filter(s => conteo[s.clave] > 0);
    const abrirTodas = busqueda !== '' || _filtroEstado !== 'todos' || conAlumnos.length === 1;

    container.innerHTML = conAlumnos.map(s => `
        <details class="seccion-alumnos" style="--color-seccion:${s.color};" ${abrirTodas || _seccionAlumnosAbierta[s.clave] ? 'open' : ''}>
            <summary onclick="_seccionAlumnosAbierta['${s.clave}'] = !this.parentNode.open">${s.titulo} <span>${conteo[s.clave]}</span></summary>
            <div class="lista-items">${htmlSeccion[s.clave]}</div>
        </details>`).join('');
}

async function cargarAlumnos() {
    const container = document.getElementById('listaAlumnos');
    container.innerHTML = '<div class="sin-datos" style="color:#888;">Cargando alumnos...</div>';

    try {
        const snapshot = await db.collection('usuarios')
            .where('rol', '==', 'alumno')
            .where('carreraId', '==', usuarioActual.carreraId)
            .get();

        if (snapshot.empty) {
            _alumnosCache = [];
            container.innerHTML = '<div class="sin-datos">No hay alumnos registrados</div>';
            _reconstruirBotonesGrupo();
            return;
        }

        // Cargar matriz de grupos
        const gruposDoc = await db.collection('grupos').doc(usuarioActual.carreraId).get();
        _gruposDataCache = gruposDoc.exists ? gruposDoc.data() : null;

        // Guardar en cache
        _alumnosCache = [];
        snapshot.forEach(doc => {
            _alumnosCache.push({ id: doc.id, data: doc.data() });
        });

        // Construir botones de grupo dinámicos
        _reconstruirBotonesGrupo();

        // Aplicar filtros (respeta filtros ya seleccionados)
        aplicarFiltrosAlumnos();

    } catch (error) {
        console.error('Error:', error);
        container.innerHTML = '<div class="sin-datos" style="color:#f44336;">Error al cargar alumnos</div>';
    }
}

function _reconstruirBotonesGrupo() {
    const contenedor = document.getElementById('botonesGrupoAlumnos');
    if (!contenedor) return;

    // Recolectar grupos únicos (últimos 4 dígitos)
    const gruposSet = new Set();
    _alumnosCache.forEach(item => {
        if (item.data.codigoGrupo) {
            const sufijo = item.data.codigoGrupo.slice(-4);
            if (sufijo) gruposSet.add(sufijo);
        }
    });

    const grupos = Array.from(gruposSet).sort();

    // Reconstruir botones
    contenedor.innerHTML = `<button id="btnGrupoTodos" onclick="setFiltroGrupo('todos')" class="filtro-btn filtro-btn-activo">Todos</button>`;
    grupos.forEach(g => {
        const btn = document.createElement('button');
        btn.id = `btnGrupo_${g}`;
        btn.textContent = g;
        btn.className = 'filtro-btn';
        btn.onclick = () => setFiltroGrupo(g);
        contenedor.appendChild(btn);
    });

    // Restablecer filtro de grupo si el grupo ya no existe
    if (_filtroGrupo !== 'todos' && !grupos.includes(_filtroGrupo)) {
        _filtroGrupo = 'todos';
    }
}


async function mostrarFormAlumno(alumnoId = null) {
    const esEdicion = alumnoId !== null;
    document.getElementById('tituloModal').textContent = esEdicion ? 'Editar Alumno' : '1 Nuevo Alumno';

    // Cargar datos de la carrera
    let numeroPeriodos = 8; // Default
    try {
        const carreraDoc = await db.collection('carreras').doc(usuarioActual.carreraId).get();
        if (carreraDoc.exists) {
            numeroPeriodos = carreraDoc.data().numeroPeriodos || 8;
        }
    } catch (error) {
        console.error('Error al cargar carrera:', error);
    }

    // Generar opciones de periodo
    let periodosHtml = '<option value="">Seleccionar periodo...</option>';
    for (let i = 1; i <= numeroPeriodos; i++) {
        periodosHtml += `<option value="${i}">${i}°</option>`;
    }
    periodosHtml += `<option value="graduado">— Egresado (sin grupo)</option>`;

    const html = `
    <form onsubmit="guardarAlumno(event, '${alumnoId || ''}')">
      <div class="form-grupo">
        <label>Nombre Completo: *</label>
        <input type="text" id="nombreAlumno" required placeholder="Nombre completo">
      </div>
      
      <div class="form-grupo">
        <label>Matricula: *</label>
        <input type="text" id="matriculaAlumno" required placeholder="Ej: 2024001">
      </div>
      
      <div class="form-grupo">
        <label>Email: *</label>
        <input type="email" id="emailAlumno" required placeholder="alumno@escuela.com">
      </div>
      
      <div id="avisoEspecialAlumno" style="display:none; background:#f5f5f5; padding:12px 15px; border-radius:8px; margin:15px 0; border-left:4px solid #9e9e9e;"></div>

      <div id="bloqueGrupoAlumno">
      <h4 style="margin: 20px 0 10px 0; color: #667eea;">Informacion de Grupo</h4>
      
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 15px;">
        <div class="form-grupo">
          <label>Periodo: *</label>
          <select id="periodoAlumno" required onchange="manejarPeriodoAlumno()">
            ${periodosHtml}
          </select>
        </div>

        <div class="form-grupo" id="divTurnoAlumno">
          <label>Turno: *</label>
          <select id="turnoAlumno" onchange="actualizarPreviewGrupoCoord()">
            <option value="1">Matutino</option>
            <option value="2">Vespertino</option>
            <option value="3">Nocturno</option>
            <option value="4">Sabatino</option>
          </select>
        </div>
      </div>

      <div class="form-grupo" id="divOrdenAlumno">
        <label>Orden del Grupo:</label>
        <input type="text" id="ordenAlumno" value="01" maxlength="2" onchange="actualizarPreviewGrupoCoord()"
          style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px;">
        <small style="color: #666;">Numero de grupo dentro del periodo/turno (01, 02, 03...)</small>
      </div>

      <div style="background: #e3f2fd; padding: 15px; border-radius: 8px; margin: 15px 0; border-left: 4px solid #1976d2; text-align: center;" id="previewGrupoCoord">
        <em style="color: #999;">Selecciona periodo y turno para ver el codigo de grupo</em>
      </div>
      </div>

      <div class="form-grupo" id="divActivoAlumno">
        <label>
          <input type="checkbox" id="activoAlumno" checked>
          Alumno activo
        </label>
      </div>
      
      <div class="form-botones">
        <button type="submit" class="btn-guardar">Guardar</button>
        ${esEdicion ? `<button type="button" onclick="eliminarAlumnoDesdeEdicion('${alumnoId}')" style="background: #dc3545;">Eliminar Alumno</button>` : ''}
        <button type="button" onclick="cerrarModal()" class="btn-cancelar">Cancelar</button>
      </div>
    </form>
  `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'block';

    if (esEdicion) {
        cargarDatosAlumno(alumnoId);
    }
}


function manejarPeriodoAlumno() {
    const esGraduado = document.getElementById('periodoAlumno').value === 'graduado';
    ['divTurnoAlumno', 'divOrdenAlumno', 'divActivoAlumno'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = esGraduado ? 'none' : '';
    });
    actualizarPreviewGrupoCoord();
}

function actualizarPreviewGrupoCoord() {
    const periodo = document.getElementById('periodoAlumno').value;
    const turno = document.getElementById('turnoAlumno').value;
    const orden = document.getElementById('ordenAlumno').value || '01';

    const previewDiv = document.getElementById('previewGrupoCoord');

    if (periodo === 'graduado') {
        previewDiv.innerHTML = '<span style="color:#e65100;font-weight:700;">Egresado — Sin grupo asignado</span>';
        return;
    }

    if (!periodo || !turno) {
        previewDiv.innerHTML = '<em style="color: #999;">Selecciona periodo y turno para ver el codigo</em>';
        return;
    }

    if (!carreraActualData || !carreraActualData.codigo) {
        previewDiv.innerHTML = '<em style="color: #f44336;">Error: Carrera no cargada</em>';
        return;
    }

    const ordenFormateado = orden.toString().padStart(2, '0');
    const codigoGrupo = `${carreraActualData.codigo}-${turno}${periodo}${ordenFormateado}`;

    const turnosNombres = {
        '1': 'Matutino',
        '2': 'Vespertino',
        '3': 'Nocturno',
        '4': 'Sabatino'
    };

    previewDiv.innerHTML = `
    <strong style="color: #667eea; font-size: 1.2rem;">${codigoGrupo}</strong>
    <div style="font-size: 0.85rem; color: #666; margin-top: 5px;">
      ${turnosNombres[turno]} - Periodo ${periodo} - Grupo ${ordenFormateado}
    </div>
  `;
}

async function cargarDatosAlumno(alumnoId) {
    try {
        const doc = await db.collection('usuarios').doc(alumnoId).get();
        if (doc.exists) {
            const alumno = doc.data();
            document.getElementById('nombreAlumno').value = alumno.nombre;
            document.getElementById('matriculaAlumno').value = alumno.matricula || '';
            document.getElementById('emailAlumno').value = alumno.email;

            // Especial: solo datos personales. Asignarle grupo aquí lo dejaría como normal y especial a la vez.
            if (alumno.tipoAlumno === 'especial') {
                document.getElementById('bloqueGrupoAlumno').style.display = 'none';
                document.getElementById('periodoAlumno').required = false;
                document.getElementById('activoAlumno').checked = alumno.activo !== false;
                const aviso = document.getElementById('avisoEspecialAlumno');
                aviso.innerHTML = '<strong>Alumno especial.</strong> Aquí solo se cambian sus datos. ' +
                    'Para pasarlo a un grupo usa "Asignar a Grupo" en Inscripciones Especiales.';
                aviso.style.display = 'block';
                return;
            }

            if (alumno.graduado === true) {
                document.getElementById('periodoAlumno').value = 'graduado';
            } else {
                document.getElementById('periodoAlumno').value = alumno.periodo || '';
                document.getElementById('turnoAlumno').value = alumno.turno || '1';
                document.getElementById('ordenAlumno').value = alumno.orden || '01';
                document.getElementById('activoAlumno').checked = alumno.activo;
            }

            // Actualizar preview y visibilidad
            setTimeout(() => {
                manejarPeriodoAlumno();
            }, 100);
        }
    } catch (error) {
        console.error('Error:', error);
    }
}


async function guardarAlumno(event, alumnoId) {
    event.preventDefault();

    const nombre = document.getElementById('nombreAlumno').value.trim();
    const matricula = document.getElementById('matriculaAlumno').value.trim();
    const email = document.getElementById('emailAlumno').value.trim();
    const periodoVal = document.getElementById('periodoAlumno').value;
    const esGraduado = periodoVal === 'graduado';
    const turno = document.getElementById('turnoAlumno').value;
    const orden = document.getElementById('ordenAlumno').value || '01';
    const activo = esGraduado ? false : document.getElementById('activoAlumno').checked;

    // Se lee de Firestore y no del formulario: pudo volverse especial con el formulario abierto
    let esEspecial = false;
    if (alumnoId) {
        try {
            const actual = await db.collection('usuarios').doc(alumnoId).get();
            esEspecial = actual.exists && actual.data().tipoAlumno === 'especial';
        } catch (error) {
            alert('No se pudo verificar al alumno. No se guardó nada.\n\n' + error.message);
            return;
        }
    }

    if (!esEspecial && !periodoVal) {
        alert('Debes seleccionar un periodo');
        return;
    }
    if (!esEspecial && !esGraduado && !turno) {
        alert('Debes seleccionar turno');
        return;
    }
    if (!email.includes('@')) {
        alert('El correo no es válido: debe contener @');
        return;
    }

    const numeroPeriodos = carreraActualData?.numeroPeriodos || 9;
    const periodo = esGraduado ? numeroPeriodos : parseInt(periodoVal);
    const ordenFormateado = orden.toString().padStart(2, '0');
    const codigoGrupo = esGraduado ? null : `${carreraActualData.codigo}-${turno}${periodo}${ordenFormateado}`;

    // Al especial no se le toca grupo, periodo ni turno
    const userData = esEspecial ? {
        nombre: nombre,
        matricula: matricula,
        email: email.toLowerCase(),
        activo: document.getElementById('activoAlumno').checked
    } : {
        nombre: nombre,
        matricula: matricula,
        email: email.toLowerCase(),
        rol: 'alumno',
        periodo: periodo,
        turno: esGraduado ? null : turno,
        orden: esGraduado ? null : ordenFormateado,
        codigoGrupo: codigoGrupo,
        carreraId: usuarioActual.carreraId,
        activo: activo,
        graduado: esGraduado ? true : false
    };

    // Si es nuevo alumno, agregar info adicional
    if (!alumnoId) {
        userData.periodoIngreso = periodoActualCarrera;
        userData.generacion = periodoActualCarrera;
        userData.fechaCreacion = firebase.firestore.FieldValue.serverTimestamp();
    }

    try {
        // Verificar matrícula duplicada
        if (matricula) {
            const matriculaSnap = await db.collection('usuarios').where('matricula', '==', matricula).get();
            const dupMatricula = matriculaSnap.docs.find(doc => doc.id !== alumnoId);
            if (dupMatricula) {
                alert(`La matrícula "${matricula}" ya está registrada para: ${dupMatricula.data().nombre}\n\nNo se puede guardar.`);
                return;
            }
        }

        // Verificar nombre duplicado — avisa pero no bloquea
        const nombreSnap = await db.collection('usuarios').where('nombre', '==', nombre).get();
        const dupNombre = nombreSnap.docs.find(doc => doc.id !== alumnoId);
        if (dupNombre) {
            const continuar = confirm(`⚠️ El nombre "${nombre}" ya existe en otro alumno (matrícula: ${dupNombre.data().matricula || 'sin matrícula'}).\n\n¿Deseas continuar de todas formas?`);
            if (!continuar) return;
        }

        if (alumnoId) {
            // Editar
            await db.collection('usuarios').doc(alumnoId).update(userData);

            // Propagar cambio de nombre a calificaciones y reportesPrefecto en paralelo
            const [calificacionesSnap, reportesSnap] = await Promise.all([
                db.collection('calificaciones').where('alumnoId', '==', alumnoId).get(),
                db.collection('reportesPrefecto').where('alumnoId', '==', alumnoId).get()
            ]);

            if (!calificacionesSnap.empty || !reportesSnap.empty) {
                const batch = db.batch();
                calificacionesSnap.forEach(doc => batch.update(doc.ref, { alumnoNombre: nombre }));
                reportesSnap.forEach(doc => batch.update(doc.ref, { alumnoNombre: nombre }));
                await batch.commit();
                console.log(`[guardarAlumno] alumnoNombre actualizado: ${calificacionesSnap.size} calificacion(es), ${reportesSnap.size} reporte(s) de prefecto`);
            }

            alert('Alumno actualizado');
        } else {
            // Crear nuevo
            await db.collection('usuarios').add(userData);

            alert(
                `Alumno registrado!\n\n` +
                `Nombre: ${nombre}\n` +
                `Matricula: ${matricula}\n` +
                `Codigo de Grupo: ${codigoGrupo}\n` +
                `Periodo: ${periodoActualCarrera}`
            );
        }

        cerrarModal();
        cargarAlumnos();
    } catch (error) {
        console.error('Error:', error);
        alert('Error al guardar alumno: ' + error.message);
    }
}


function editarAlumno(alumnoId) {
    mostrarFormAlumno(alumnoId);
}

// Función auxiliar para activar/desactivar usuarios
async function toggleActivoUsuario(userId, tipo, nuevoEstado) {
    try {
        await db.collection('usuarios').doc(userId).update({
            activo: nuevoEstado
        });

        alert(nuevoEstado ? `${tipo} activado` : `${tipo} desactivado`);

        if (tipo === 'profesor') {
            cargarProfesores();
        } else if (tipo === 'alumno') {
            cargarAlumnos();
        }
    } catch (error) {
        console.error('Error:', error);
        alert('Error al actualizar estado');
    }
}

// ===== FUNCIONES DE ELIMINACIÓN =====
async function eliminarProfesor(profesorId, nombreProfesor) {
    try {
        const snapshot = await db.collection('profesorMaterias')
            .where('profesorId', '==', profesorId)
            .get();

        if (!snapshot.empty) {
            const lista = snapshot.docs.map(d => {
                const m = d.data();
                return `• ${m.materiaNombre} — Grupo ${m.codigoGrupo} (${m.periodo})`;
            }).join('\n');
            alert(`No se puede eliminar a "${nombreProfesor}".\n\nTiene las siguientes materias asignadas:\n\n${lista}\n\nPrimero desasigna las materias o usa "Desactivar" para dar de baja temporal.`);
            return;
        }

        if (!confirm(`El profesor "${nombreProfesor}" no tiene materias asignadas.\n\n¿Eliminar definitivamente? Esta acción no se puede deshacer.`)) return;

        await db.collection('usuarios').doc(profesorId).delete();
        alert(`Profesor "${nombreProfesor}" eliminado correctamente.`);
        cargarProfesores();
    } catch (error) {
        console.error('Error al eliminar profesor:', error);
        alert('Error al intentar eliminar el profesor. Intenta de nuevo.');
    }
}

async function eliminarCarrera(id) {
    if (usuarioActual.rol !== 'admin') {
        alert('Solo el administrador puede eliminar carreras');
        return;
    }

    if (confirm('¿Eliminar esta carrera?')) {
        try {
            await db.collection('carreras').doc(id).delete();
            alert('Carrera eliminada');
            cargarCarreras();
        } catch (error) {
            console.error('Error:', error);
            alert('Error al eliminar');
        }
    }
}

async function eliminarMateria(id) {
    if (confirm('¿Eliminar esta materia?')) {
        try {
            await db.collection('materias').doc(id).delete();
            alert('Materia eliminada');
            cargarMaterias();
        } catch (error) {
            console.error('Error:', error);
            alert('Error al eliminar');
        }
    }
}

async function eliminarGrupo(id) {
    if (confirm('¿Eliminar este grupo?')) {
        try {
            await db.collection('grupos').doc(id).delete();
            alert('Grupo eliminado');
            cargarGrupos();
        } catch (error) {
            console.error('Error:', error);
            alert('Error al eliminar');
        }
    }
}

function editarCarrera(id) {
    mostrarFormCarrera(id);
}

function editarMateria(id) {
    mostrarFormMateria(id);
}

function editarGrupo(id) {
    mostrarFormGrupo(id);
}

// ===== MODAL =====
function cerrarModal() {
    document.getElementById('modalGenerico').style.display = 'none';
}

window.onclick = function(event) {
    const modal = document.getElementById('modalGenerico');
    if (event.target === modal) {
        cerrarModal();
    }
}

// ===== REPORTE DE PROFESORES CON CALIFICACIONES PENDIENTES =====

async function cargarReporteProfesores() {
    const container = document.getElementById('reporteProfesoresContenido');
    container.innerHTML = '<p style="text-align:center; padding:30px; color:#666;">Cargando reporte...</p>';

    try {
        // 1. Asignaciones activas + tipo de carrera en paralelo
        const [asigSnap, tieneEF] = await Promise.all([
            db.collection('profesorMaterias')
                .where('carreraId', '==', usuarioActual.carreraId)
                .where('activa', '==', true)
                .get(),
            obtenerTieneExamenFinal(usuarioActual.carreraId)
        ]);

        if (asigSnap.empty) {
            container.innerHTML = '<div class="sin-datos">No hay asignaciones activas en esta carrera.</div>';
            return;
        }

        // tieneExamenFinal: solo P1 y P2 (P3 es Examen Final condicional, no un parcial normal)
        const parcialesAMostrar = tieneEF ? [1, 2] : [1, 2, 3];
        const labelParcial = p => (tieneEF && p === 3) ? 'Examen Final' : `Parcial ${p}`;

        // 2. Todas las calificaciones de la carrera en un solo query → mapa en memoria
        const calSnap = await db.collection('calificaciones')
            .where('carreraId', '==', usuarioActual.carreraId)
            .get();

        const calMap = {};
        calSnap.forEach(doc => { calMap[doc.id] = doc.data(); });

        // 3. Alumnos activos por codigoGrupo (deduplicado)
        const codigoGrupos = [...new Set(asigSnap.docs.map(d => d.data().codigoGrupo).filter(Boolean))];
        const alumnosPorCodigoGrupo = {};

        await Promise.all(codigoGrupos.map(async codigoGrupo => {
            const snap = await db.collection('usuarios')
                .where('rol', '==', 'alumno')
                .where('codigoGrupo', '==', codigoGrupo)
                .where('activo', '==', true)
                .get();
            alumnosPorCodigoGrupo[codigoGrupo] = snap.docs.map(d => d.id);
        }));

        // 4. Analizar pendientes por parcial
        const pendientes = Object.fromEntries(parcialesAMostrar.map(p => [p, []]));

        asigSnap.forEach(asigDoc => {
            const asig = asigDoc.data();
            const alumnos = alumnosPorCodigoGrupo[asig.codigoGrupo] || [];
            if (alumnos.length === 0) return;

            const sinCalif = Object.fromEntries(parcialesAMostrar.map(p => [p, 0]));

            alumnos.forEach(alumnoId => {
                const docId = `${alumnoId}_${asig.materiaId}`;
                const cal = calMap[docId];
                const parciales = cal ? (cal.parciales || {}) : {};
                for (const p of parcialesAMostrar) {
                    if (!cal || parciales[`parcial${p}`] == null) sinCalif[p]++;
                }
            });

            for (const p of parcialesAMostrar) {
                if (sinCalif[p] > 0) {
                    pendientes[p].push({
                        profesorNombre: asig.profesorNombre || 'Sin asignar',
                        materiaNombre: asig.materiaNombre,
                        grupo: asig.codigoGrupo || 'Sin grupo',
                        sinCalif: sinCalif[p],
                        total: alumnos.length
                    });
                }
            }
        });

        // 5. Render
        const renderPorProfesor = (lista) => {
            if (lista.length === 0) {
                return `<p style="text-align:center; color:#4caf50; padding:20px; font-weight:600;">
                    Todos los profesores han subido calificaciones en este parcial.
                </p>`;
            }
            lista.sort((a, b) => b.sinCalif - a.sinCalif);
            return `
                <table style="width:100%; border-collapse:collapse;">
                    <thead>
                        <tr style="background:#f5f5f5;">
                            <th style="padding:10px 12px; text-align:left; border-bottom:2px solid #ddd;">Profesor</th>
                            <th style="padding:10px 12px; text-align:left; border-bottom:2px solid #ddd;">Materia</th>
                            <th style="padding:10px 12px; text-align:center; border-bottom:2px solid #ddd;">Grupo</th>
                            <th style="padding:10px 12px; text-align:center; border-bottom:2px solid #ddd;">Sin calificar / Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${lista.map(r => `
                            <tr style="border-bottom:1px solid #eee;">
                                <td style="padding:10px 12px;">${r.profesorNombre}</td>
                                <td style="padding:10px 12px;">${r.materiaNombre}</td>
                                <td style="padding:10px 12px; text-align:center;">${r.grupo}</td>
                                <td style="padding:10px 12px; text-align:center;">
                                    <span style="background:#ffebee; color:#c62828; padding:4px 12px; border-radius:12px; font-weight:600;">
                                        ${r.sinCalif} / ${r.total}
                                    </span>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;
        };

        container.innerHTML = `
            <div style="display:flex; gap:0; border-bottom:2px solid #ddd; margin-bottom:20px;">
                ${parcialesAMostrar.map((p, i) => `
                    <button onclick="mostrarParcialReporte(${p})" id="tabParcialReporte${p}"
                        style="padding:12px 28px; border:none; cursor:pointer; font-weight:600; font-size:0.95rem;
                               background:${i === 0 ? '#43a047' : '#f5f5f5'}; color:${i === 0 ? 'white' : '#555'};
                               border-radius:${i === 0 ? '8px 8px 0 0' : '0'}; transition:all 0.2s;">
                        ${labelParcial(p)}
                        ${pendientes[p].length > 0
                            ? `<span style="background:#c62828; color:white; border-radius:10px; padding:2px 8px; font-size:0.8rem; margin-left:6px;">${pendientes[p].length}</span>`
                            : ''}
                    </button>
                `).join('')}
            </div>
            ${parcialesAMostrar.map((p, i) => `
                <div id="contenidoParcialReporte${p}" style="display:${i === 0 ? 'block' : 'none'};">
                    ${renderPorProfesor(pendientes[p])}
                </div>
            `).join('')}
        `;

    } catch (error) {
        console.error('Error al cargar reporte de profesores:', error);
        container.innerHTML = `<p style="color:red; padding:20px;">Error al cargar el reporte: ${error.message}</p>`;
    }
}

function mostrarParcialReporte(parcial) {
    [1, 2, 3].forEach(p => {
        const tab  = document.getElementById(`tabParcialReporte${p}`);
        const cont = document.getElementById(`contenidoParcialReporte${p}`);
        if (!tab || !cont) return;
        const activo = p === parcial;
        tab.style.background   = activo ? '#43a047' : '#f5f5f5';
        tab.style.color        = activo ? 'white' : '#555';
        tab.style.borderRadius = activo ? '8px 8px 0 0' : '0';
        cont.style.display     = activo ? 'block' : 'none';
    });
}

console.log(' Panel de Coordinador cargado');

// ===== SISTEMA DE MODOS (COORDINADOR / PROFESOR) =====
function cambiarModo(modo) {
    const tabCoord = document.getElementById('tabCoordinador');
    const tabProf = document.getElementById('tabProfesor');
    const modoCoord = document.getElementById('modoCoordinador');
    const modoProf = document.getElementById('modoProfesor');

    if (modo === 'coordinador') {
        // Activar modo coordinador
        tabCoord.style.background = 'transparent';
        tabCoord.style.color = 'white';
        tabCoord.style.borderBottom = '4px solid white';

        tabProf.style.background = 'transparent';
        tabProf.style.color = 'rgba(255,255,255,0.6)';
        tabProf.style.borderBottom = '4px solid transparent';

        modoCoord.style.display = 'block';
        modoProf.style.display = 'none';

    } else if (modo === 'profesor') {
        // Redirigir a ControlProfe.html
        window.location.href = '../../control/profe/controlProfe.html';

    }
}


// ===== GESTIÓN DE CALIFICACIONES (COORDINADOR) =====

let asignacionCalifActual = null;
let alumnosCalifMateria = [];
let tieneExamenFinalCoord = false;
let esMaestriaCoord = false;

// Cargar materias en el selector
async function cargarMateriasCalificaciones() {
    try {
        const select = document.getElementById('selectMateriaCalif');
        if (!select) return;

        select.innerHTML = '<option value="">Cargando materias...</option>';

        console.log('Buscando asignaciones para carrera:', usuarioActual.carreraId);

        // Buscar asignaciones de la carrera
        const snapshot = await db.collection('profesorMaterias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('activa', '==', true)
            .get();

        console.log('Asignaciones encontradas:', snapshot.size);

        if (snapshot.empty) {
            select.innerHTML = '<option value="">No hay materias asignadas</option>';
            alert('No hay materias asignadas en tu carrera.\n\nDebes primero:\n1. Crear grupos\n2. Asignar profesores a materias\n3. Luego podrás gestionar calificaciones');
            return;
        }

        select.innerHTML = '<option value="">Seleccionar materia...</option>';

        const asignaciones = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        asignaciones.sort((a, b) => {
            const grupoA = (a.codigoGrupo || '').toLowerCase();
            const grupoB = (b.codigoGrupo || '').toLowerCase();
            if (grupoA < grupoB) return -1;
            if (grupoA > grupoB) return 1;
            return (a.materiaNombre || '').localeCompare(b.materiaNombre || '', 'es');
        });

        let grupoActual = null;
        asignaciones.forEach(asig => {
            const grupoTexto = asig.codigoGrupo || 'Sin grupo';
            if (grupoTexto !== grupoActual) {
                if (grupoActual !== null) select.innerHTML += '</optgroup>';
                select.innerHTML += `<optgroup label="── ${grupoTexto} ──">`;
                grupoActual = grupoTexto;
            }
            select.innerHTML += `<option value="${asig.id}">${asig.materiaNombre} (${asig.profesorNombre})</option>`;
        });
        if (grupoActual !== null) select.innerHTML += '</optgroup>';

    } catch (error) {
        console.error('Error al cargar materias:', error);
        alert('Error al cargar materias: ' + error.message);
    }
}


// Cargar calificaciones de una materia

async function cargarCalificacionesMateria() {
    try {
        const selectMat = document.getElementById('selectMateriaCalif');
        const asignacionId = selectMat.value;

        if (!asignacionId) {
            document.getElementById('contenedorCalificaciones').style.display = 'none';
            return;
        }

        const asigDoc = await db.collection('profesorMaterias').doc(asignacionId).get();
        if (!asigDoc.exists) {
            alert('Asignación no encontrada');
            return;
        }

        asignacionCalifActual = {
            id: asignacionId,
            ...asigDoc.data(),
            grupoId: asigDoc.data().grupoId || null
        };

        // Obtener tipo de carrera (lectura directa, sin caché)
        tieneExamenFinalCoord = false;
        esMaestriaCoord = false;
        if (asignacionCalifActual.carreraId) {
            try {
                const cDocCoord = await db.collection('carreras').doc(asignacionCalifActual.carreraId).get();
                if (cDocCoord.exists) {
                    const cData = cDocCoord.data();
                    tieneExamenFinalCoord = cData.tieneExamenFinal === true;
                    const _esMaestria = (cData.codigo || '').startsWith('M') ||
                                        (cData.nombre || '').toLowerCase().startsWith('maestr');
                    esMaestriaCoord = _esMaestria || cData.numeroParciales === 1;
                }
            } catch (_) {}
        }
        console.log('[DEBUG carrera] carreraId:', asignacionCalifActual.carreraId, '→ tieneExamenFinal:', tieneExamenFinalCoord, '| esMaestria:', esMaestriaCoord);

        console.log('[DEBUG ASIGNACION]', JSON.stringify(asignacionCalifActual));

        document.getElementById('tituloMateriaCalif').textContent = asignacionCalifActual.materiaNombre;
        document.getElementById('infoMateriaCalif').textContent =
            `Grupo: ${asignacionCalifActual.grupoNombre} | Profesor: ${asignacionCalifActual.profesorNombre} | Periodo: ${asignacionCalifActual.periodo}`;

        const alumnosSnap = await db.collection('usuarios')
            .where('rol', '==', 'alumno')
            .where('grupoId', '==', asignacionCalifActual.grupoId)
            .where('activo', '==', true)
            .get();

        alumnosCalifMateria = [];

        for (const doc of alumnosSnap.docs) {
            const alumno = {
                id: doc.id,
                nombre: doc.data().nombre,
                matricula: doc.data().matricula,
                periodoActualCiclo: doc.data().periodoActualCiclo || null,
                calificaciones: {
                    parcial1: null,
                    parcial2: null,
                    parcial3: null,
                    falta1: null,
                    falta2: null,
                    falta3: null
                }
            };

            const docId = `${doc.id}_${asignacionCalifActual.materiaId}`;
            console.log(`[DEBUG DOCID] alumno=${alumno.nombre} docId=${docId} | materiaId=${asignacionCalifActual.materiaId}`);
            
            // Forzar lectura desde el servidor, no del caché
            const calDoc = await db.collection('calificaciones').doc(docId).get({ source: 'server' }).catch(() => {
                // Si falla server (offline), intentar caché
                return db.collection('calificaciones').doc(docId).get();
            });

            console.log(`[DEBUG EXISTS] alumno=${alumno.nombre} calDoc.exists=${calDoc.exists}`);

            if (calDoc.exists) {
                const data = calDoc.data();
                console.log(`[DEBUG DATA] alumno=${alumno.nombre} FULL DATA:`, JSON.stringify(data));

                alumno.fechaActualizacion = data.fechaActualizacion || null;

                // Parciales
                const parciales = data.parciales || {};
                alumno.calificaciones.parcial1 = parciales.parcial1 !== undefined ? parciales.parcial1 : null;
                alumno.calificaciones.parcial2 = parciales.parcial2 !== undefined ? parciales.parcial2 : null;
                alumno.calificaciones.parcial3 = parciales.parcial3 !== undefined ? parciales.parcial3 : null;

                // Faltas — extraer el map explícitamente
                const faltas = data.faltas || {};
                alumno.calificaciones.falta1 = faltas.falta1 !== undefined ? faltas.falta1 : null;
                alumno.calificaciones.falta2 = faltas.falta2 !== undefined ? faltas.falta2 : null;
                alumno.calificaciones.falta3 = faltas.falta3 !== undefined ? faltas.falta3 : null;

                // Extraordinario y ETS
                alumno.calificaciones.extraordinario = data.extraordinario !== undefined ? data.extraordinario : null;
                alumno.calificaciones.ets            = data.ets            !== undefined ? data.ets            : null;

                console.log(`[CARGAR ${alumno.nombre}] faltas en DB:`, JSON.stringify(data.faltas), `→ falta1=${alumno.calificaciones.falta1} falta2=${alumno.calificaciones.falta2} falta3=${alumno.calificaciones.falta3}`);
            } else {
                console.warn(`[CARGAR ${alumno.nombre}] ⚠️ NO EXISTE documento de calificaciones con docId=${docId}`);
            }

            alumnosCalifMateria.push(alumno);
        }

        alumnosCalifMateria.sort((a, b) => a.nombre.localeCompare(b.nombre));

        generarTablaCalificaciones();

        document.getElementById('contenedorCalificaciones').style.display = 'block';
        if (typeof actualizarBotonesActaPDF === 'function') actualizarBotonesActaPDF();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar calificaciones: ' + error.message);
    }
}


// Generar tabla HTML con dropdowns
function generarTablaCalificaciones() {
    const container = document.getElementById('tablaCalificacionesCoord');
    const labelP3 = tieneExamenFinalCoord ? 'Examen Final' : 'Parcial 3';
    const thStyle = 'padding: 12px; text-align: center; border: 1px solid rgba(255,255,255,0.2);';
    const thStyleNaranja = thStyle + ' background: rgba(255,152,0,0.4);';

    let colHeaders;
    if (esMaestriaCoord) {
        colHeaders = `
            <th style="${thStyle}">Calificación</th>
            <th style="${thStyleNaranja}">Faltas</th>`;
    } else {
        colHeaders = `
            <th style="${thStyle}">Parcial 1</th>
            <th style="${thStyleNaranja}">Faltas 1</th>
            <th style="${thStyle}">Parcial 2</th>
            <th style="${thStyleNaranja}">Faltas 2</th>
            <th style="${thStyle}">${labelP3}</th>
            ${tieneExamenFinalCoord
                ? `<th style="${thStyle}">Extra.</th>
                   <th style="${thStyle}">ETS</th>`
                : `<th style="${thStyleNaranja}">Faltas 3</th>
                   <th style="${thStyle}">Extra.</th>
                   <th style="${thStyle}">ETS</th>`}`;
    }

    let html = `
    <div style="overflow-x: auto;">
      <table style="width: 100%; border-collapse: collapse; min-width: ${esMaestriaCoord ? '500px' : tieneExamenFinalCoord ? '1030px' : '1000px'};">
        <thead>
          <tr style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white;">
            <th style="padding: 12px; text-align: left; border: 1px solid rgba(255,255,255,0.2);">Alumno</th>
            <th style="${thStyle}">Matrícula</th>
            ${colHeaders}
            <th style="${thStyle}">Calificación</th>
          </tr>
        </thead>
        <tbody>
    `;

    alumnosCalifMateria.forEach((alumno, index) => {
        const p1 = alumno.calificaciones.parcial1;
        const p2 = alumno.calificaciones.parcial2;
        const p3 = alumno.calificaciones.parcial3;
        const p1Num = (p1 !== null && p1 !== undefined && p1 !== 'NP') ? parseFloat(p1) : (p1 === 'NP' ? 'NP' : null);
        const p2Num = (p2 !== null && p2 !== undefined && p2 !== 'NP') ? parseFloat(p2) : (p2 === 'NP' ? 'NP' : null);
        const p3Num = (p3 !== null && p3 !== undefined && p3 !== 'NP') ? parseFloat(p3) : (p3 === 'NP' ? 'NP' : null);
        const calNum = esMaestriaCoord ? p1Num : calcularCalificacion(p1Num, p2Num, p3Num, tieneExamenFinalCoord);
        let calTexto = '-';
        if (calNum === 'NP') calTexto = 'NP';
        else if (calNum !== null) calTexto = String(redondearCalificacion(calNum));

        // Prioridad: ETS > extraordinario > promedio
        const extraGuardado = alumno.calificaciones.extraordinario;
        const etsGuardado = alumno.calificaciones.ets;
        if (etsGuardado !== null && etsGuardado !== undefined) {
            calTexto = String(redondearCalificacion(etsGuardado));
        } else if (extraGuardado !== null && extraGuardado !== undefined) {
            calTexto = String(redondearCalificacion(extraGuardado));
        }

        // Celdas intermedias según tipo de carrera
        if (esMaestriaCoord) {
            const celdaCalMaestria = `
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd;">
            ${generarDropdownCalif(index, 'parcial1', p1)}
          </td>
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd; background: #fff8e1;">
            ${generarDropdownFalta(index, 'falta1', alumno.calificaciones.falta1)}
          </td>`;
            html += `
        <tr>
          <td style="padding: 10px; border: 1px solid #ddd; font-weight: 600;">${alumno.nombre}</td>
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd;">${alumno.matricula || '-'}</td>
          ${celdaCalMaestria}
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd; font-weight: bold; color: ${calTexto === 'NP' || parseFloat(calTexto) < 6 ? '#dc3545' : '#4caf50'};">${calTexto}</td>
        </tr>`;
            return; // pasar al siguiente alumno
        }

        let celdaP3, celdaExtra = '';
        const celdaEts = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd;">
            ${generarDropdownEts(index, alumno.calificaciones.ets)}
          </td>`;
        if (tieneExamenFinalCoord) {
            const tieneNP_parciales = p1 === 'NP' || p2 === 'NP';
            const p1n = (p1 !== null && p1 !== undefined && p1 !== 'NP') ? parseFloat(p1) : null;
            const p2n = (p2 !== null && p2 !== undefined && p2 !== 'NP') ? parseFloat(p2) : null;
            const avg12 = (p1n !== null && p2n !== null) ? (p1n + p2n) / 2 : null;
            if (tieneNP_parciales) {
                // NP en parcial → sin derecho a examen final, pero puede ir a extraordinario
                celdaP3  = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd; color: #dc3545; font-size: 0.85rem;">Sin derecho</td>`;
                celdaExtra = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd;">${generarDropdownCalif(index, 'extraordinario', alumno.calificaciones.extraordinario)}</td>`;
            } else if (avg12 === null) {
                // Calificaciones aún no capturadas
                celdaP3  = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd; color: #999;">-</td>`;
                celdaExtra = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd; color: #999;">-</td>`;
            } else if (avg12 >= 7.5) {
                celdaP3  = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd; color: #4caf50; font-weight: bold;">Aprobado</td>`;
                celdaExtra = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd; color: #999;">-</td>`;
            } else if (avg12 < 6) {
                // Sin derecho a examen final → extraordinario directo
                celdaP3  = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd; color: #dc3545; font-size: 0.85rem;">Sin derecho</td>`;
                celdaExtra = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd;">${generarDropdownCalif(index, 'extraordinario', alumno.calificaciones.extraordinario)}</td>`;
            } else {
                // 6 <= avg < 7.5 → necesita examen final
                celdaP3  = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd;">${generarDropdownCalif(index, 'parcial3', p3)}</td>`;
                const necesitaExtra = p3Num !== null && p3Num !== 'NP' && p3Num < 6;
                celdaExtra = necesitaExtra
                    ? `<td style="padding: 10px; text-align: center; border: 1px solid #ddd;">${generarDropdownCalif(index, 'extraordinario', alumno.calificaciones.extraordinario)}</td>`
                    : `<td style="padding: 10px; text-align: center; border: 1px solid #ddd; color: #999;">-</td>`;
            }
        } else {
            celdaP3 = `
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd;">
            ${generarDropdownCalif(index, 'parcial3', p3)}
          </td>
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd; background: #fff8e1;">
            ${generarDropdownFalta(index, 'falta3', alumno.calificaciones.falta3)}
          </td>`;
            celdaExtra = `<td style="padding: 10px; text-align: center; border: 1px solid #ddd;">
            ${generarDropdownCalif(index, 'extraordinario', alumno.calificaciones.extraordinario)}
          </td>`;
        }

        let colorCal = '#667eea';
        if (calTexto === 'NP') {
            colorCal = '#dc3545';
        } else if (calTexto !== '-') {
            const reprobado = esReprobado(
                parseFloat(calTexto),
                tieneExamenFinalCoord,
                { p3: p3Num, extraordinario: extraGuardado }
            );
            colorCal = reprobado ? '#dc3545' : '#4caf50';
        }

        html += `
        <tr style="border-bottom: 1px solid #eee;">
          <td style="padding: 12px; border: 1px solid #ddd;"><strong>${alumno.nombre}</strong></td>
          <td style="padding: 12px; text-align: center; border: 1px solid #ddd; color: #666;">${alumno.matricula}</td>
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd;">
            ${generarDropdownCalif(index, 'parcial1', p1)}
          </td>
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd; background: #fff8e1;">
            ${generarDropdownFalta(index, 'falta1', alumno.calificaciones.falta1)}
          </td>
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd;">
            ${generarDropdownCalif(index, 'parcial2', p2)}
          </td>
          <td style="padding: 10px; text-align: center; border: 1px solid #ddd; background: #fff8e1;">
            ${generarDropdownFalta(index, 'falta2', alumno.calificaciones.falta2)}
          </td>
          ${celdaP3}
          ${celdaExtra}
          ${celdaEts}
          <td style="padding: 12px; text-align: center; border: 1px solid #ddd; font-weight: bold; font-size: 1.2rem; color: ${colorCal};">
            ${calTexto}
          </td>
        </tr>
        `;
    });

    html += `
        </tbody>
      </table>
    </div>
    <p style="text-align: center; color: #999; font-size: 0.85rem; margin-top: 10px;">
      Desliza horizontalmente para ver todas las columnas en móvil
    </p>
    `;

    container.innerHTML = html;

    // Rastrear cambios de extraordinario y ETS en memoria
    alumnosCalifMateria.forEach((alumno, idx) => {
        const el = document.getElementById(`calif_${idx}_extraordinario`);
        alumno._hasExtraDropdown = !!el;
        alumno._extraOriginal = alumno.calificaciones.extraordinario;
        if (el) {
            el.addEventListener('change', () => {
                const v = el.value;
                alumno.calificaciones.extraordinario = v === '' ? null : (v === 'NP' ? 'NP' : parseInt(v));
            });
        }
        const etsEl = document.getElementById(`calif_${idx}_ets`);
        alumno._hasEtsDropdown = !!etsEl;
        alumno._etsOriginal = alumno.calificaciones.ets;
        if (etsEl) {
            etsEl.addEventListener('change', () => {
                const v = etsEl.value;
                alumno.calificaciones.ets = v === '' ? null : parseInt(v);
            });
        }
    });

    limPrepararTabla(); // límite de 1 cambio por parcial (limiteCambios.js)
}

// Generar dropdown de calificación
function generarDropdownCalif(index, parcial, valor) {
    const opciones = ['', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0', 'NP'];
    let html = `<select id="calif_${index}_${parcial}" style="width: 80px; padding: 8px; border: 2px solid #ddd; border-radius: 5px; text-align: center; font-size: 1.1rem; font-weight: bold;">`;

    opciones.forEach(opc => {
        const selected = (valor === null && opc === '') || (valor == opc) ? 'selected' : '';
        const texto = opc === '' ? '-' : opc;
        html += `<option value="${opc}" ${selected}>${texto}</option>`;
    });

    html += '</select>';
    return html;
}

function generarDropdownEts(index, valor) {
    const opciones = ['', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0'];
    let html = `<select id="calif_${index}_ets" style="width: 80px; padding: 8px; border: 2px solid #ddd; border-radius: 5px; text-align: center; font-size: 1.1rem; font-weight: bold;">`;
    opciones.forEach(opc => {
        const selected = (valor === null || valor === undefined) && opc === '' ? 'selected' : (valor == opc ? 'selected' : '');
        const texto = opc === '' ? '-' : opc;
        html += `<option value="${opc}" ${selected}>${texto}</option>`;
    });
    html += '</select>';
    return html;
}

function generarDropdownFalta(index, faltaKey, valor) {
    const valorNum = (valor === null || valor === undefined) ? null : Number(valor);

    let html = `<select id="falt_${index}_${faltaKey}"
                  data-original="${valorNum !== null ? valorNum : ''}"
                  style="width: 70px;
                         padding: 6px 4px;
                         border: 2px solid #ff9800;
                         border-radius: 6px;
                         text-align: center;
                         font-weight: bold;
                         font-size: 1rem;
                         background: #fffbf0;
                         color: #bf360c;
                         cursor: pointer;">`;

    html += `<option value=""${valorNum === null ? ' selected' : ''}>-</option>`;
    for (let i = 0; i <= 20; i++) {
        const isSelected = valorNum !== null && valorNum === i;
        html += `<option value="${i}"${isSelected ? ' selected' : ''}>${i}</option>`;
    }

    html += '</select>';
    return html;
}


// Calcular calificación
function calcularPromedioAlumno(alumno) {
    const p1 = alumno.calificaciones.parcial1;
    const p2 = alumno.calificaciones.parcial2;
    const p3 = alumno.calificaciones.parcial3;
    const p1Num = (p1 !== null && p1 !== undefined && p1 !== 'NP') ? parseFloat(p1) : (p1 === 'NP' ? 'NP' : null);
    const p2Num = (p2 !== null && p2 !== undefined && p2 !== 'NP') ? parseFloat(p2) : (p2 === 'NP' ? 'NP' : null);
    const p3Num = (p3 !== null && p3 !== undefined && p3 !== 'NP') ? parseFloat(p3) : (p3 === 'NP' ? 'NP' : null);
    const calNum = calcularCalificacion(p1Num, p2Num, p3Num, tieneExamenFinalCoord);
    if (calNum === null) return '-';
    if (calNum === 'NP') return 'NP';
    return String(redondearCalificacion(calNum));
}

// Guardar todas las calificaciones.
// Solo escribe lo que el coordinador movió; lo demás se conserva como esté en Firestore
// (el profesor pudo capturar mientras la tabla estaba abierta). Todo o nada.
async function guardarTodasCalificacionesCoord() {
    const asig = asignacionCalifActual;
    const alumnos = alumnosCalifMateria;
    const norm = v => (v === null || v === undefined) ? '' : String(v);
    const aValor = v => v === '' ? null : (v === 'NP' ? 'NP' : parseInt(v));
    const parcialesKeys = ['parcial1', 'parcial2', 'parcial3'];
    const faltasKeys = ['falta1', 'falta2', 'falta3'];

    // Qué movió el coordinador en cada alumno
    const movidos = alumnos.map((alumno, i) => {
        const m = { parciales: {}, faltas: {} };
        parcialesKeys.forEach(k => {
            const sel = document.getElementById(`calif_${i}_${k}`);
            if (sel && sel.value !== sel.dataset.original) m.parciales[k] = aValor(sel.value);
        });
        faltasKeys.forEach(k => {
            const sel = document.getElementById(`falt_${i}_${k}`);
            // '-' (valor vacío) = no tocar la falta en BD
            if (sel && sel.value !== '' && sel.value !== sel.dataset.original) m.faltas[k] = parseInt(sel.value);
        });
        // Extraordinario y ETS se actualizan en memoria con su onchange
        m.extra = !!alumno._hasExtraDropdown && norm(alumno.calificaciones.extraordinario) !== norm(alumno._extraOriginal);
        m.ets   = !!alumno._hasEtsDropdown   && norm(alumno.calificaciones.ets)            !== norm(alumno._etsOriginal);
        m.algo  = Object.keys(m.parciales).length > 0 || Object.keys(m.faltas).length > 0 || m.extra || m.ets;
        return m;
    });

    const porConfirmar = [];
    movidos.forEach((m, i) => Object.keys(m.parciales).forEach(k => {
        const de = norm(alumnos[i].calificaciones[k]);
        if (limCuenta(alumnos[i], k)) porConfirmar.push({ parcial: k, alumno: alumnos[i], de, a: norm(m.parciales[k]) });
    }));
    if (!(await limConfirmar(porConfirmar))) return;

    const redondear = v => norm(v) === '' ? null : (v === 'NP' ? 'NP' : redondearCalificacion(parseFloat(v)));
    const toNum = v => norm(v) === '' ? null : (v === 'NP' ? 'NP' : parseFloat(v));

    try {
        const limitado = esCoordinadorLimitado();
        const limCtx = await limContexto(asig);
        const refs = alumnos.map(a => db.collection('calificaciones').doc(`${a.id}_${asig.materiaId}`));

        const registros = await db.runTransaction(async tx => {
            const limDoc = await tx.get(limCtx.ref);
            const { usos = [], previos = {} } = limDoc.exists ? limDoc.data() : {};
            const previosNuevos = {};
            const docs = await Promise.all(refs.map(ref => tx.get(ref)));
            const escrituras = [];
            const cambiosReales = [];
            const filas = docs.map((doc, i) => _limFila(alumnos[i], doc.exists ? doc.data() : {}, previos, limCtx));

            docs.forEach((doc, i) => {
                const alumno = alumnos[i];
                const mov = movidos[i];
                const existente = doc.exists ? doc.data() : {};
                const pBD = existente.parciales || {};
                const fBD = existente.faltas || {};
                const deOtroCiclo = _limPreviosDe(alumno, existente, previos, limCtx);

                Object.keys(mov.parciales).forEach(k => {
                    if (norm(pBD[k]) !== norm(alumno.calificaciones[k])) {
                        throw _limError('LA CALIFICACIÓN CAMBIÓ MIENTRAS EDITABAS',
                            `Alguien más acaba de capturar o modificar a <strong>${_limEsc(alumno.nombre)}</strong>. Revisa la tabla con los datos nuevos.`);
                    }
                    if (norm(pBD[k]) !== '' && norm(pBD[k]) !== norm(mov.parciales[k]) && !deOtroCiclo.includes(k)) {
                        cambiosReales.push({ parcial: k, alumnoId: alumno.id });
                    }
                });

                const parciales = {}, faltas = {};
                parcialesKeys.forEach(k => { parciales[k] = k in mov.parciales ? mov.parciales[k] : (pBD[k] ?? null); });
                faltasKeys.forEach(k => { faltas[k] = k in mov.faltas ? mov.faltas[k] : (fBD[k] ?? null); });
                if (esMaestriaCoord) {
                    parciales.parcial2 = parciales.parcial3 = null;
                    faltas.falta2 = faltas.falta3 = null;
                } else if (tieneExamenFinalCoord) {
                    faltas.falta3 = null;
                }

                const extraordinario = mov.extra ? redondear(alumno.calificaciones.extraordinario) : (existente.extraordinario ?? null);
                const ets = mov.ets ? redondear(alumno.calificaciones.ets) : (existente.ets ?? null);

                // Prioridad: ETS > extraordinario > promedio calculado
                const recuperacion = alumno._hasEtsDropdown && ets !== null ? redondear(ets)
                    : alumno._hasExtraDropdown && extraordinario !== null ? redondear(extraordinario) : null;

                // Sin cambios del coordinador solo se sincroniza el promedio con un
                // extraordinario/ETS capturado por el profesor (él no actualiza el promedio)
                if (!mov.algo && (recuperacion === null || norm(recuperacion) === norm(existente.promedio))) return;

                const promedio = recuperacion !== null ? recuperacion
                    : esMaestriaCoord ? parciales.parcial1
                    : redondearCalificacion(calcularCalificacion(
                        toNum(parciales.parcial1), toNum(parciales.parcial2), toNum(parciales.parcial3), tieneExamenFinalCoord));

                const updateData = {
                    alumnoId: alumno.id,
                    alumnoNombre: alumno.nombre,
                    materiaId: asig.materiaId,
                    materiaNombre: asig.materiaNombre,
                    grupoId: asig.grupoId || null,
                    codigoGrupo: asig.codigoGrupo || null,
                    carreraId: asig.carreraId || null,
                    profesorId: asig.profesorId,
                    profesorNombre: asig.profesorNombre,
                    periodo: asig.periodo,
                    parciales,
                    faltas,
                    promedio,
                    actualizadoPor: usuarioActual.uid,
                    fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
                };
                if (mov.extra) updateData.extraordinario = extraordinario;
                if (mov.ets) updateData.ets = ets;

                // Al guardar cambia la fecha del documento: anotar qué parciales siguen siendo viejos
                if (deOtroCiclo.length) previosNuevos[alumno.id] = deOtroCiclo.filter(k => !(k in mov.parciales));

                escrituras.push({
                    ref: refs[i],
                    updateData,
                    registro: {
                        docId:          refs[i].id,
                        alumnoId:       alumno.id,
                        alumnoNombre:   alumno.nombre,
                        materiaId:      asig.materiaId,
                        materiaNombre:  asig.materiaNombre,
                        carreraId:      asig.carreraId || null,
                        periodo:        asig.periodo,
                        profesorId:     asig.profesorId,
                        profesorNombre: asig.profesorNombre,
                        antes: {
                            parciales:      pBD,
                            faltas:         fBD,
                            promedio:       existente.promedio       ?? null,
                            extraordinario: existente.extraordinario ?? null,
                            ets:            existente.ets            ?? null
                        },
                        despues: { parciales, faltas, promedio, extraordinario, ets },
                        usuario: usuarioActual
                    }
                });
            });

            const limDatos = {};
            if (limitado && cambiosReales.length) {
                limDatos.usos = [...usos, ...limValidar(usos, cambiosReales, asig, filas)];
            }
            if (Object.keys(previosNuevos).length) limDatos.previos = { ...previos, ...previosNuevos };
            if (Object.keys(limDatos).length) tx.set(limCtx.ref, limDatos, { merge: true });
            // merge: true para no borrar otros campos
            escrituras.forEach(e => tx.set(e.ref, e.updateData, { merge: true }));
            return escrituras.map(e => e.registro);
        });

        await Promise.all(registros.map(r => registrarCambioCalificacion(r)));

        alert(registros.length
            ? `Guardado correctamente!\n\n${registros.length} alumno(s) actualizado(s).`
            : 'No hay cambios por guardar.');
        if (registros.length) cargarCalificacionesMateria();

    } catch (error) {
        console.error('Error:', error);
        if (error.limTitulo) {
            await limModal({
                titulo: error.limTitulo,
                html: `<p style="margin:0 0 12px;">${error.limHtml}</p><p style="margin:0;font-weight:800;color:#d50000;">NO SE GUARDÓ NADA.</p>`
            });
            cargarCalificacionesMateria();
        } else {
            alert('Error al guardar. No se guardó ningún cambio.\n\n' + error.message);
        }
    }
}


//====MAterias reprobadas=====

function mostrarModalEditarExtraordinarios(alumnoId, alumnoNombre, materiaId, materiaNombre) {
  const modal = document.createElement('div');
  modal.id = 'modalEditarExtra';
  modal.style.cssText = `
    display: block;
    position: fixed;
    z-index: 9999;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    background: rgba(0,0,0,0.5);
    overflow-y: auto;
    padding: 20px;
  `;
  
  modal.innerHTML = `
    <div style="background: white; max-width: 500px; margin: 40px auto; padding: 30px; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.2);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
        <h3 style="margin: 0; color: #6A2135;">Editar Extraordinarios</h3>
        <button onclick="cerrarModalEditarExtra()" style="background: none; border: none; font-size: 24px; cursor: pointer; color: #999;">&times;</button>
      </div>
      
      <div style="background: #f5f5f5; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
        <div><strong>Alumno:</strong> ${alumnoNombre}</div>
        <div><strong>Materia:</strong> ${materiaNombre}</div>
      </div>
      
      <div style="margin-bottom: 20px;">
        <label style="display: block; margin-bottom: 5px; font-weight: 600;">Extraordinario:</label>
        <input type="number" 
               id="inputExtraordinario" 
               min="0" max="10" 
               step="0.1"
               placeholder="Ingrese calificación (0-10)"
               style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
        <small style="color: #666;">Dejar vacío si no aplica</small>
      </div>
      
      <div style="margin-bottom: 20px;">
        <label style="display: block; margin-bottom: 5px; font-weight: 600;">ETS:</label>
        <input type="number" 
               id="inputETS" 
               min="0" max="10" 
               step="0.1"
               placeholder="Ingrese calificación (0-10)"
               style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
        <small style="color: #666;">Dejar vacío si no aplica</small>
      </div>
      
      <div style="background: #fff3e0; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #ff9800;">
        <strong>Nota importante:</strong>
        <p style="margin: 5px 0 0 0; font-size: 0.9rem;">
          Solo el coordinador puede modificar estas calificaciones. El profesor solo puede capturarlas la primera vez.
        </p>
      </div>
      
      <div style="display: flex; gap: 10px;">
        <button onclick="guardarExtraordinarios('${alumnoId}', '${materiaId}')" 
                style="flex: 1; padding: 12px; background: linear-gradient(135deg, #6A2135 0%, #6A3221 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
          Guardar
        </button>
        <button onclick="cerrarModalEditarExtra()" 
                style="flex: 1; padding: 12px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">
          Cancelar
        </button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  
  // Cargar calificaciones actuales
  cargarExtraordinariosActuales(alumnoId, materiaId);
  
  // Cerrar al hacer clic fuera
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      cerrarModalEditarExtra();
    }
  });
}

async function cargarExtraordinariosActuales(alumnoId, materiaId) {
  try {
    const docId = `${alumnoId}_${materiaId}`;
    const calDoc = await db.collection('calificaciones').doc(docId).get();
    
    if (calDoc.exists) {
      const data = calDoc.data();
      
      const inputExt = document.getElementById('inputExtraordinario');
      const inputEts = document.getElementById('inputETS');
      
      if (data.extraordinario !== null && data.extraordinario !== undefined) {
        inputExt.value = data.extraordinario;
      }
      
      if (data.ets !== null && data.ets !== undefined) {
        inputEts.value = data.ets;
      }
    }
  } catch (error) {
    console.error('Error al cargar extraordinarios:', error);
  }
}

async function guardarExtraordinarios(alumnoId, materiaId) {
  try {
    const inputExt = document.getElementById('inputExtraordinario');
    const inputEts = document.getElementById('inputETS');
    
    const extraordinario = inputExt.value === '' ? null : redondearCalificacion(parseFloat(inputExt.value));
    const ets = inputEts.value === '' ? null : redondearCalificacion(parseFloat(inputEts.value));
    
    // Validar
    if (extraordinario !== null && (extraordinario < 0 || extraordinario > 10)) {
      alert('El Extraordinario debe estar entre 0 y 10');
      return;
    }
    
    if (ets !== null && (ets < 0 || ets > 10)) {
      alert('El ETS debe estar entre 0 y 10');
      return;
    }
    
    if (extraordinario === null && ets === null) {
      alert('Debes ingresar al menos una calificación');
      return;
    }
    
    if (!confirm('¿Guardar las calificaciones de recuperación?')) {
      return;
    }
    
    const docId = `${alumnoId}_${materiaId}`;
    
    // Actualizar solo los campos de extraordinario y ETS
    await db.collection('calificaciones').doc(docId).update({
      extraordinario: extraordinario,
      ets: ets,
      modificadoPorCoordinador: true,
      coordinadorId: usuarioActual.uid,
      coordinadorNombre: usuarioActual.nombre,
      fechaModificacion: firebase.firestore.FieldValue.serverTimestamp()
    });
    
    alert('Calificaciones de recuperación guardadas correctamente');
    cerrarModalEditarExtra();
    
    // Recargar la tabla si existe la función
    if (typeof cargarCalificacionesMateria === 'function') {
      await cargarCalificacionesMateria();
    }
    
  } catch (error) {
    console.error('Error al guardar:', error);
    alert('Error al guardar: ' + error.message);
  }
}

function cerrarModalEditarExtra() {
  const modal = document.getElementById('modalEditarExtra');
  if (modal) {
    modal.remove();
  }
}

// ===== BOTÓN PARA EDITAR EN LA TABLA DE CALIFICACIONES =====

// Esta función se debe agregar a la tabla de calificaciones del coordinador
// En la columna de acciones, agregar un botón para editar extraordinarios

function agregarBotonEditarExtraordinarios(alumnoId, alumnoNombre, materiaId, materiaNombre, promedio) {
  // Solo mostrar el botón si el promedio es menor a 6
  if (promedio < 6) {
    return `
      <button onclick="mostrarModalEditarExtraordinarios('${alumnoId}', '${alumnoNombre}', '${materiaId}', '${materiaNombre}')"
              style="background: #ff9800; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 0.85rem; margin-top: 5px;">
        Editar Extra
      </button>
    `;
  }
  return '';
}

// ===== GESTIÓN DE PERIODOS =====

let periodoActivo = null;

// Cargar periodos al abrir la sección
async function cargarPeriodos() {
    try {
        // Sincronizar con el periodo actual del sistema
        periodoActivo = periodoActualCarrera;

        // Actualizar displays del periodo actual y siguiente
        actualizarDisplaysPeriodo();

        // Cargar información del periodo actual
        await cargarInfoPeriodoActual();

    } catch (error) {
        console.error('Error:', error);
        const infoPeriodo = document.getElementById('infoPeriodoActual');
        if (infoPeriodo) {
            infoPeriodo.innerHTML = '<p style="color: red;">Error al cargar información de periodos</p>';
        }
    }
}

// Cargar información del periodo actual
async function cargarInfoPeriodoActual() {
    const infoPeriodo = document.getElementById('infoPeriodoActual');
    if (!infoPeriodo) return;

    try {
        // Obtener estadísticas del periodo actual
        const alumnosSnap = await db.collection('usuarios')
            .where('rol', '==', 'alumno')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('periodo', '==', periodoActualCarrera)
            .get();

        const alumnosActivos = alumnosSnap.docs.filter(doc => doc.data().activo).length;
        const alumnosTotal = alumnosSnap.size;

        const asignacionesSnap = await db.collection('profesorMaterias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('periodo', '==', periodoActualCarrera)
            .where('activa', '==', true)
            .get();

        const asignacionesActivas = asignacionesSnap.size;

        infoPeriodo.innerHTML = `
 <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px;">
 <div style="background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #216A32;">
 <div style="font-size: 0.9rem; color: #666; margin-bottom: 5px;">Periodo Actual</div>
 <div style="font-size: 1.5rem; font-weight: bold; color: #216A32;">${periodoActualCarrera}</div>
 </div>
 <div style="background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #1976d2;">
 <div style="font-size: 0.9rem; color: #666; margin-bottom: 5px;">Alumnos Activos</div>
 <div style="font-size: 1.5rem; font-weight: bold; color: #1976d2;">${alumnosActivos} / ${alumnosTotal}</div>
 </div>
 <div style="background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #f57c00;">
 <div style="font-size: 0.9rem; color: #666; margin-bottom: 5px;">Asignaciones Activas</div>
 <div style="font-size: 1.5rem; font-weight: bold; color: #f57c00;">${asignacionesActivas}</div>
 </div>
 </div>
 `;

    } catch (error) {
        console.error('Error:', error);
        infoPeriodo.innerHTML = '<p style="color: red;">Error al cargar estadísticas</p>';
    }
}
async function cargarInformacionPeriodoActual() {
  try {
    console.log('=== Cargando información del periodo actual ===');
    
    const container = document.getElementById('infoPeriodoActual');
    if (!container) {
      console.error('Contenedor infoPeriodoActual no encontrado');
      return;
    }
    
    container.innerHTML = '<p style="text-align: center; color: #999;">Cargando información...</p>';
    
    // Obtener configuración actual
    const configDoc = await db.collection('configuracion').doc('general').get();
    
    if (!configDoc.exists) {
      container.innerHTML = `
        <div style="background: #fff3e0; padding: 20px; border-radius: 8px; border-left: 4px solid #ff9800;">
          <p><strong>No hay configuración del sistema</strong></p>
          <p>Por favor, configure el sistema primero.</p>
        </div>
      `;
      return;
    }
    
    const config = configDoc.data();
    const periodoActual = config.periodoActual || 1;
    const cicloEscolar = config.cicloEscolar || 'No definido';
    
    console.log('Periodo actual:', periodoActual);
    console.log('Ciclo escolar:', cicloEscolar);
    
    // Contar alumnos activos NORMALES
    const alumnosNormalesSnap = await db.collection('usuarios')
      .where('rol', '==', 'alumno')
      .where('activo', '==', true)
      .where('periodo', '==', periodoActual)
      .get();
    
    const totalAlumnosNormales = alumnosNormalesSnap.size;
    console.log('Alumnos normales:', totalAlumnosNormales);
    
    // Contar alumnos especiales activos
    const alumnosEspecialesSnap = await db.collection('usuarios')
      .where('rol', '==', 'alumno')
      .where('activo', '==', true)
      .where('tipoAlumno', '==', 'especial')
      .get();
    
    const totalAlumnosEspeciales = alumnosEspecialesSnap.size;
    console.log('Alumnos especiales:', totalAlumnosEspeciales);
    
    // Total de alumnos
    const totalAlumnos = totalAlumnosNormales + totalAlumnosEspeciales;
    
    // Contar grupos activos únicos (por codigoGrupo)
    const gruposSet = new Set();
    alumnosNormalesSnap.forEach(doc => {
      const alumno = doc.data();
      if (alumno.codigoGrupo) {
        gruposSet.add(alumno.codigoGrupo);
      }
    });
    const totalGrupos = gruposSet.size;
    console.log('Grupos activos:', totalGrupos);
    
    // Contar asignaciones activas de profesores
    const asignacionesSnap = await db.collection('profesorMaterias')
      .where('activa', '==', true)
      .where('periodo', '==', periodoActual)
      .get();
    
    const totalAsignaciones = asignacionesSnap.size;
    console.log('Asignaciones activas:', totalAsignaciones);
    


    // Generar HTML
    let html = `
      <div style="background: linear-gradient(135deg, #1976d2 0%, #1565c0 100%); color: white; padding: 25px; border-radius: 12px; margin-bottom: 20px;">
        <h3 style="margin: 0 0 15px 0; color: white;">Información del Periodo Actual</h3>
        
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin-top: 20px;">
          
          <div style="background: rgba(255,255,255,0.15); padding: 15px; border-radius: 8px; text-align: center;">
            <div style="font-size: 2rem; font-weight: 700; margin-bottom: 5px;">${periodoActual}</div>
            <div style="font-size: 0.9rem; opacity: 0.9;">Periodo Actual</div>
          </div>
          
          <div style="background: rgba(255,255,255,0.15); padding: 15px; border-radius: 8px; text-align: center;">
            <div style="font-size: 2rem; font-weight: 700; margin-bottom: 5px;">${cicloEscolar}</div>
            <div style="font-size: 0.9rem; opacity: 0.9;">Ciclo Escolar</div>
          </div>
          
          <div style="background: rgba(255,255,255,0.15); padding: 15px; border-radius: 8px; text-align: center;">
            <div style="font-size: 2rem; font-weight: 700; margin-bottom: 5px;">${totalAlumnos}</div>
            <div style="font-size: 0.9rem; opacity: 0.9;">Total Alumnos</div>
            <div style="font-size: 0.75rem; opacity: 0.8; margin-top: 5px;">
              Normal: ${totalAlumnosNormales} | Especial: ${totalAlumnosEspeciales}
            </div>
          </div>
          
          <div style="background: rgba(255,255,255,0.15); padding: 15px; border-radius: 8px; text-align: center;">
            <div style="font-size: 2rem; font-weight: 700; margin-bottom: 5px;">${totalGrupos}</div>
            <div style="font-size: 0.9rem; opacity: 0.9;">Grupos Activos</div>
          </div>
          
          <div style="background: rgba(255,255,255,0.15); padding: 15px; border-radius: 8px; text-align: center;">
            <div style="font-size: 2rem; font-weight: 700; margin-bottom: 5px;">${totalAsignaciones}</div>
            <div style="font-size: 0.9rem; opacity: 0.9;">Asignaciones Activas</div>
          </div>
          
        </div>
      </div>
      
      <div style="background: #fff3e0; padding: 15px; border-radius: 8px; border-left: 4px solid #ff9800; margin-bottom: 20px;">
        <strong>Advertencia:</strong>
        <p style="margin: 10px 0 0 0;">
          Al cambiar de periodo, todos los alumnos avanzarán al siguiente periodo y las asignaciones de profesores se desactivarán.
          Asegúrate de haber guardado todas las calificaciones antes de continuar.
        </p>
      </div>
      
      <div style="display: flex; gap: 15px; flex-wrap: wrap;">
        <button onclick="ejecutarCambioPeriodo()" 
                style="flex: 1; min-width: 200px; background: linear-gradient(135deg, #dc3545 0%, #c62828 100%); color: white; border: none; padding: 15px 25px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1rem;">
          Cambiar Periodo
        </button>
        
        <button onclick="verHistorialPeriodos()" 
                style="flex: 1; min-width: 200px; background: linear-gradient(135deg, #6c757d 0%, #5a6268 100%); color: white; border: none; padding: 15px 25px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1rem;">
          Ver Historial
        </button>
    `;
    
    container.innerHTML = html;
    
    console.log('Información del periodo cargada correctamente');
    
  } catch (error) {
    console.error('Error al cargar información del periodo:', error);
    const container = document.getElementById('infoPeriodoActual');
    if (container) {
      container.innerHTML = `
        <div style="background: #ffebee; padding: 20px; border-radius: 8px; border-left: 4px solid #dc3545;">
          <p><strong>Error al cargar información</strong></p>
          <p style="color: #666; font-size: 0.9rem;">${error.message}</p>
        </div>
      `;
    }
  }
}
async function ejecutarCambioPeriodo() {
  if (!confirm('CAMBIO DE PERIODO\n\n¿Estás seguro de cambiar al siguiente periodo?\n\nEsto hará:\n- Avanzar alumnos al siguiente periodo\n- Graduar alumnos que completen su carrera\n- Desactivar asignaciones de profesores\n- Archivar calificaciones actuales\n\nEsta acción NO SE PUEDE DESHACER.')) {
    return;
  }
  
  if (!confirm('ÚLTIMA CONFIRMACIÓN\n\n¿Has verificado que todas las calificaciones están capturadas?\n\n¿Continuar con el cambio de periodo?')) {
    return;
  }
  
  try {
    console.log('=== INICIANDO CAMBIO DE PERIODO ===');
    
    // Mostrar modal de progreso
    mostrarModalProgreso();
    
    // Obtener configuración actual
    const configDoc = await db.collection('configuracion').doc('general').get();
    const config = configDoc.data();
    const periodoActual = config.periodoActual || 1;
    const nuevoPeriodo = periodoActual + 1;
    
    console.log(`Cambiando de periodo ${periodoActual} a ${nuevoPeriodo}`);
    
    actualizarProgreso('Paso 1/5: Archivando calificaciones...', 20);
    
    // PASO 1: Archivar calificaciones
    const calificacionesSnap = await db.collection('calificaciones').get();
    const batch1 = db.batch();
    let contador = 0;
    
    calificacionesSnap.forEach(doc => {
      const data = doc.data();
      const archivoRef = db.collection('historialCalificaciones').doc(doc.id);
      batch1.set(archivoRef, {
        ...data,
        periodoArchivado: periodoActual,
        fechaArchivo: firebase.firestore.FieldValue.serverTimestamp()
      });
      
      contador++;
      if (contador % 500 === 0) {
        console.log(`Archivadas ${contador} calificaciones...`);
      }
    });
    
    await batch1.commit();
    console.log(`${contador} calificaciones archivadas`);
    
    actualizarProgreso('Paso 2/5: Avanzando alumnos...', 40);
    
    // PASO 2: Avanzar alumnos
    const alumnosSnap = await db.collection('usuarios')
      .where('rol', '==', 'alumno')
      .where('activo', '==', true)
      .get();
    
    console.log(`Total alumnos a procesar: ${alumnosSnap.size}`);
    
    let alumnosAvanzados = 0;
    let alumnosGraduados = 0;
    
    // Procesar en batches de 500
    const batches = [];
    let currentBatch = db.batch();
    let operacionesEnBatch = 0;
    
    for (const doc of alumnosSnap.docs) {
      const alumno = doc.data();
      const alumnoRef = db.collection('usuarios').doc(doc.id);
      
      // Solo procesar alumnos normales (no especiales)
      if (alumno.tipoAlumno === 'especial') {
        console.log(`Alumno especial ${alumno.nombre} - no se avanza`);
        continue;
      }
      
      const periodoAlumno = alumno.periodo || 1;
      const nuevoPeriodoAlumno = periodoAlumno + 1;
      
      // Obtener carrera del alumno
      if (!alumno.carreraId) {
        console.warn(`Alumno ${alumno.nombre} sin carreraId, usando periodo default 9`);
        // Si no tiene carrera, asumir 9 periodos
        if (nuevoPeriodoAlumno > 9) {
          // GRADUAR
          currentBatch.update(alumnoRef, {
            activo: false,
            graduado: true,
            codigoGrupo: 'EGRESADO',
            periodo: nuevoPeriodoAlumno,
            fechaGraduacion: firebase.firestore.FieldValue.serverTimestamp()
          });
          alumnosGraduados++;
        } else {
          // AVANZAR
          const nuevoCodigoGrupo = incrementarCodigoGrupo(alumno.codigoGrupo, nuevoPeriodoAlumno);
          currentBatch.update(alumnoRef, {
            periodo: nuevoPeriodoAlumno,
            codigoGrupo: nuevoCodigoGrupo
          });
          alumnosAvanzados++;
        }
      } else {
        // Obtener numeroPeriodos de la carrera
        const carreraDoc = await db.collection('carreras').doc(alumno.carreraId).get();
        const numeroPeriodos = carreraDoc.exists ? (carreraDoc.data().numeroPeriodos || 9) : 9;
        
        if (nuevoPeriodoAlumno > numeroPeriodos) {
          // GRADUAR
          currentBatch.update(alumnoRef, {
            activo: false,
            graduado: true,
            codigoGrupo: 'EGRESADO',
            periodo: nuevoPeriodoAlumno,
            fechaGraduacion: firebase.firestore.FieldValue.serverTimestamp()
          });
          alumnosGraduados++;
          console.log(`Graduando: ${alumno.nombre} (completó ${numeroPeriodos} periodos)`);
        } else {
          // AVANZAR
          const nuevoCodigoGrupo = incrementarCodigoGrupo(alumno.codigoGrupo, nuevoPeriodoAlumno);
          currentBatch.update(alumnoRef, {
            periodo: nuevoPeriodoAlumno,
            codigoGrupo: nuevoCodigoGrupo
          });
          alumnosAvanzados++;
          console.log(`Avanzando: ${alumno.nombre} (${alumno.codigoGrupo} → ${nuevoCodigoGrupo})`);
        }
      }
      
      operacionesEnBatch++;
      
      // Commit cada 500 operaciones
      if (operacionesEnBatch >= 500) {
        batches.push(currentBatch.commit());
        currentBatch = db.batch();
        operacionesEnBatch = 0;
      }
    }
    
    // Commit el último batch
    if (operacionesEnBatch > 0) {
      batches.push(currentBatch.commit());
    }
    
    await Promise.all(batches);
    console.log(`Alumnos avanzados: ${alumnosAvanzados}`);
    console.log(`Alumnos graduados: ${alumnosGraduados}`);
    
    actualizarProgreso('Paso 3/5: Desactivando asignaciones...', 60);
    
    // PASO 3: Desactivar asignaciones
    const asignacionesSnap = await db.collection('profesorMaterias')
      .where('activa', '==', true)
      .get();
    
    const batch3 = db.batch();
    asignacionesSnap.forEach(doc => {
      batch3.update(doc.ref, { activa: false });
    });
    await batch3.commit();
    console.log(`${asignacionesSnap.size} asignaciones desactivadas`);
    
    actualizarProgreso('Paso 4/5: Desactivando inscripciones especiales...', 80);
    
    // PASO 4: Desactivar inscripciones especiales
    const inscripcionesSnap = await db.collection('inscripcionesEspeciales')
      .where('activa', '==', true)
      .get();
    
    const batch4 = db.batch();
    inscripcionesSnap.forEach(doc => {
      batch4.update(doc.ref, { activa: false });
    });
    await batch4.commit();
    console.log(`${inscripcionesSnap.size} inscripciones especiales desactivadas`);
    
    actualizarProgreso('Paso 5/5: Actualizando configuración...', 90);
    
    // PASO 5: Actualizar configuración
    await db.collection('configuracion').doc('general').update({
      periodoActual: nuevoPeriodo,
      ultimoCambioPeriodo: firebase.firestore.FieldValue.serverTimestamp(),
      cambiadoPor: usuarioActual.uid
    });
    
    console.log('Configuración actualizada');
    
    actualizarProgreso('¡Cambio de periodo completado!', 100);
    
    // Mostrar resumen
    setTimeout(() => {
      cerrarModalProgreso();
      
      alert(
        `CAMBIO DE PERIODO COMPLETADO\n\n` +
        `Periodo anterior: ${periodoActual}\n` +
        `Periodo nuevo: ${nuevoPeriodo}\n\n` +
        `Resumen:\n` +
        `• Alumnos avanzados: ${alumnosAvanzados}\n` +
        `• Alumnos graduados: ${alumnosGraduados}\n` +
        `• Asignaciones desactivadas: ${asignacionesSnap.size}\n` +
        `• Inscripciones especiales desactivadas: ${inscripcionesSnap.size}\n\n` +
        `Ahora puedes asignar profesores para el nuevo periodo.`
      );
      
      // Recargar información
      cargarInformacionPeriodoActual();
      
    }, 1000);
    
  } catch (error) {
    console.error('Error en cambio de periodo:', error);
    cerrarModalProgreso();
    alert('Error al cambiar periodo:\n\n' + error.message);
  }
}
// Generar periodo actual (formato: YYYY-S)
function generarPeriodoActual() {
    const fecha = new Date();
    const año = fecha.getFullYear();
    const mes = fecha.getMonth() + 1; // 0-11
    const semestre = mes <= 6 ? 1 : 2;
    return `${año}-${semestre}`;
}

// Actualizar displays del periodo actual y siguiente
function actualizarDisplaysPeriodo() {
    const periodoActualElem = document.getElementById('periodoActualDisplay');
    const siguientePeriodoElem = document.getElementById('siguientePeriodoDisplay');

    if (periodoActualElem) {
        periodoActualElem.textContent = periodoActualCarrera;
    }

    if (siguientePeriodoElem) {
        const siguiente = calcularSiguientePeriodo(periodoActualCarrera);
        siguientePeriodoElem.textContent = siguiente;
    }
}

// Calcular el siguiente periodo
function calcularSiguientePeriodo(periodo) {
    const [year, sem] = periodo.split('-').map(Number);
    if (sem === 1) {
        return `${year}-2`;
    } else {
        return `${year + 1}-1`;
    }
}

// Solicitar cambio de periodo con contraseña
async function solicitarCambioPeriodo() {
    const siguientePeriodo = calcularSiguientePeriodo(periodoActualCarrera);

    const confirmacion = confirm(
        `CAMBIO DE PERIODO\n\n` +
        `Periodo actual: ${periodoActualCarrera}\n` +
        `Siguiente periodo: ${siguientePeriodo}\n\n` +
        `Esta acción:\n` +
        `- Avanzará TODOS los grupos\n` +
        `- Graduará alumnos de último semestre\n` +
        `- NO SE PUEDE DESHACER\n\n` +
        `¿Continuar?`
    );

    if (!confirmacion) return;

    // Solicitar contraseña del coordinador
    const password = prompt('Por seguridad, ingresa tu contraseña de coordinador:');

    if (!password) {
        alert('Cambio cancelado');
        return;
    }

    try {
        // Verificar contraseña
        const user = firebase.auth().currentUser;
        if (!user) {
            alert('Error: No hay sesión activa');
            return;
        }

        // Reautenticar al usuario
        const credential = firebase.auth.EmailAuthProvider.credential(
            user.email,
            password
        );

        await user.reauthenticateWithCredential(credential);

        // Si llegamos aquí, la contraseña es correcta
        await ejecutarCambioPeriodoSecuencial(siguientePeriodo);

    } catch (error) {
        console.error('Error:', error);
        if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
            alert('Contraseña incorrecta. Cambio cancelado.');
        } else {
            alert('Error al verificar contraseña: ' + error.message);
        }
    }
}

// Ejecutar cambio de periodo (solo avanza al siguiente)
async function ejecutarCambioPeriodoSecuencial(siguientePeriodo) {
    try {
        console.log('=== INICIANDO CAMBIO DE PERIODO ===');
        console.log('Periodo actual:', periodoActualCarrera);
        console.log('Siguiente periodo:', siguientePeriodo);
        
        const infoPeriodo = document.getElementById('infoPeriodoActual');
        if (infoPeriodo) {
            infoPeriodo.innerHTML = `
                <div style="text-align: center; padding: 20px;">
                    <div style="font-size: 18px; font-weight: 600; margin-bottom: 10px;">Cambiando periodo...</div>
                    <div style="color: #666;">Por favor espera, esto puede tomar unos momentos.</div>
                </div>
            `;
        }

        let alumnosAvanzados = 0;
        let alumnosGraduados = 0;
        let asignacionesDesactivadas = 0;
        let calificacionesArchivadas = 0;

        // Obtener información de la carrera
        const carreraDoc = await db.collection('carreras').doc(usuarioActual.carreraId).get();
        if (!carreraDoc.exists) {
            throw new Error('No se encontró información de la carrera');
        }
        
        const carreraData = carreraDoc.data();
        const numeroPeriodos = carreraData.numeroPeriodos || 8;
        const codigoCarrera = carreraData.codigo || 'XXX';
        
        console.log('Carrera:', carreraData.nombre);
        console.log('Número de periodos:', numeroPeriodos);
        console.log('Código:', codigoCarrera);

        // ========== PASO 1: ARCHIVAR CALIFICACIONES DEL PERIODO ACTUAL ==========
        console.log('\n=== PASO 1: Archivando calificaciones ===');
        
        const calificacionesSnap = await db.collection('calificaciones')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('periodo', '==', periodoActualCarrera)
            .get();
        
        console.log('Calificaciones encontradas:', calificacionesSnap.size);
        
        for (const calDoc of calificacionesSnap.docs) {
            const calData = calDoc.data();
            
            // Archivar en historialCalificaciones
            await db.collection('historialCalificaciones').add({
                ...calData,
                periodoArchivado: periodoActualCarrera,
                fechaArchivado: firebase.firestore.FieldValue.serverTimestamp()
            });
            
            calificacionesArchivadas++;
        }
        
        console.log('Calificaciones archivadas:', calificacionesArchivadas);

        // ========== PASO 2: AVANZAR ALUMNOS ==========
        console.log('\n=== PASO 2: Avanzando alumnos ===');
        
        const alumnosSnap = await db.collection('usuarios')
            .where('rol', '==', 'alumno')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('activo', '==', true)
            .get();
        
        console.log('Alumnos encontrados:', alumnosSnap.size);

        for (const alumnoDoc of alumnosSnap.docs) {
            const alumno = alumnoDoc.data();
            
            // Verificar que tenga codigoGrupo
            if (!alumno.codigoGrupo) {
                console.log(`Alumno ${alumno.nombre} sin codigoGrupo, omitiendo`);
                continue;
            }
            
            const periodoActual = alumno.periodo || 1;
            const nuevoPeriodo = periodoActual + 1;
            
            console.log(`\nAlumno: ${alumno.nombre}`);
            console.log(`  codigoGrupo actual: ${alumno.codigoGrupo}`);
            console.log(`  periodo actual: ${periodoActual}`);
            console.log(`  nuevo periodo: ${nuevoPeriodo}`);
            
            // Verificar si debe graduarse
            if (nuevoPeriodo > numeroPeriodos) {
                console.log(`  -> GRADUANDO (superó ${numeroPeriodos} periodos)`);
                
                await alumnoDoc.ref.update({
                    activo: false,
                    graduado: true,
                    codigoGrupo: 'EGRESADO',
                    fechaGraduacion: firebase.firestore.FieldValue.serverTimestamp(),
                    periodoGraduacion: siguientePeriodo,
                    periodoAcademico: siguientePeriodo
                });
                
                alumnosGraduados++;
            } else {
                // Avanzar al siguiente periodo
                // Formato actual: CODIGO-TURNOPERIODOORDEN
                // Ejemplo: DE-1101 -> DE-1201
                
                const partes = alumno.codigoGrupo.split('-');
                if (partes.length !== 2) {
                    console.log(`  -> ERROR: formato de código incorrecto: ${alumno.codigoGrupo}`);
                    continue;
                }
                
                const codigo = partes[0]; // Ej: "DE"
                const grupoInfo = partes[1]; // Ej: "1101"
                
                // Extraer turno (primer dígito), periodo (segundo dígito), orden (últimos 2 dígitos)
                const turno = grupoInfo.charAt(0); // "1"
                const orden = grupoInfo.slice(-2); // "01"
                
                // Construir nuevo código con el nuevo periodo
                const nuevoCodigoGrupo = `${codigo}-${turno}${nuevoPeriodo}${orden}`;
                
                console.log(`  -> AVANZANDO a ${nuevoCodigoGrupo}`);
                
                await alumnoDoc.ref.update({
                    periodo: nuevoPeriodo,
                    codigoGrupo: nuevoCodigoGrupo,
                    periodoAcademico: siguientePeriodo,
                    ultimoCambio: firebase.firestore.FieldValue.serverTimestamp()
                });
                
                alumnosAvanzados++;
            }
        }

        // ========== PASO 3: DESACTIVAR ASIGNACIONES DEL PERIODO ANTERIOR ==========
        console.log('\n=== PASO 3: Desactivando asignaciones ===');
        
        const asignacionesSnap = await db.collection('profesorMaterias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('activa', '==', true)
            .get();
        
        console.log('Asignaciones encontradas:', asignacionesSnap.size);

        const batch = db.batch();
        asignacionesSnap.forEach(doc => {
            batch.update(doc.ref, {
                activa: false,
                fechaFin: firebase.firestore.FieldValue.serverTimestamp()
            });
            asignacionesDesactivadas++;
        });
        await batch.commit();
        
        console.log('Asignaciones desactivadas:', asignacionesDesactivadas);

        // ========== PASO 4: DESACTIVAR INSCRIPCIONES ESPECIALES ==========
        console.log('\n=== PASO 4: Desactivando inscripciones especiales ===');
        
        const inscripcionesSnap = await db.collection('inscripcionesEspeciales')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('activa', '==', true)
            .get();
        
        const batchInscripciones = db.batch();
        let inscripcionesDesactivadas = 0;
        
        inscripcionesSnap.forEach(doc => {
            batchInscripciones.update(doc.ref, {
                activa: false,
                fechaFin: firebase.firestore.FieldValue.serverTimestamp()
            });
            inscripcionesDesactivadas++;
        });
        
        await batchInscripciones.commit();
        console.log('Inscripciones especiales desactivadas:', inscripcionesDesactivadas);

        // ========== PASO 5: ACTUALIZAR PERIODO ACTUAL EN CONFIG ==========
        console.log('\n=== PASO 5: Actualizando configuración ===');
        
        await db.collection('config').doc('periodoActualCarrera').update({
            periodo: siguientePeriodo,
            periodoAnterior: periodoActualCarrera,
            fechaCambio: firebase.firestore.FieldValue.serverTimestamp()
        });

        // ========== PASO 6: ACTUALIZAR VARIABLE GLOBAL ==========
        periodoActualCarrera = siguientePeriodo;
        periodoActivo = siguientePeriodo;

        // ========== PASO 7: ACTUALIZAR DISPLAYS ==========
        const elementos = ['periodoActualDisplay', 'periodoUsuario', 'periodoFooter'];
        elementos.forEach(id => {
            const elem = document.getElementById(id);
            if (elem) elem.textContent = periodoActualCarrera;
        });

        // ========== PASO 8: MOSTRAR RESULTADO ==========
        console.log('\n=== CAMBIO DE PERIODO COMPLETADO ===');
        
        alert(
            `CAMBIO DE PERIODO COMPLETADO\n\n` +
            `Nuevo periodo: ${siguientePeriodo}\n\n` +
            `Estadísticas:\n` +
            `Alumnos avanzados: ${alumnosAvanzados}\n` +
            `Alumnos graduados: ${alumnosGraduados}\n` +
            `Calificaciones archivadas: ${calificacionesArchivadas}\n` +
            `Asignaciones desactivadas: ${asignacionesDesactivadas}\n` +
            `Inscripciones especiales desactivadas: ${inscripcionesDesactivadas}\n\n` +
            `IMPORTANTE:\n` +
            `- Los alumnos han avanzado al siguiente periodo\n` +
            `- Las asignaciones profesor-materia se han limpiado\n` +
            `- Debes volver a asignar profesores a las materias\n\n` +
            `La página se recargará para aplicar los cambios.`
        );

        // ========== PASO 9: RECARGAR PÁGINA ==========
        location.reload();

    } catch (error) {
        console.error('ERROR en cambio de periodo:', error);
        alert('Error al cambiar periodo: ' + error.message);

        const infoPeriodo = document.getElementById('infoPeriodoActual');
        if (infoPeriodo) {
            infoPeriodo.innerHTML = '<p style="color: red;">Error al cambiar periodo. Ver consola para detalles.</p>';
        }
    }
}
function incrementarCodigoGrupo(codigoActual, nuevoPeriodo) {
  if (!codigoActual || codigoActual === 'EGRESADO') {
    return codigoActual;
  }
  
  // Formato: DE-1801 → DE-1901 (incrementar dígito del periodo)
  const partes = codigoActual.split('-');
  if (partes.length !== 2) {
    return codigoActual;
  }
  
  const codigo = partes[0]; // "DE"
  const turnoYOrden = partes[1]; // "1801"
  
  const turno = turnoYOrden.charAt(0); // "1"
  const orden = turnoYOrden.slice(-2); // "01"
  
  const nuevoCodigoGrupo = `${codigo}-${turno}${nuevoPeriodo}${orden}`;
  
  return nuevoCodigoGrupo;
}
// Crear nuevo periodo
async function crearNuevoPeriodo() {
    const año = prompt('Año del periodo (ej: 2026-1 o 2026-2):');
    if (!año || isNaN(año)) return;

    const semestre = prompt('Semestre (1 o 2):');
    if (semestre !== '1' && semestre !== '2') {
        alert('Semestre inválido. Debe ser 1 o 2.');
        return;
    }

    const nuevoPeriodo = `${año}-${semestre}`;

    // Verificar si ya existe
    const snapshot = await db.collection('profesorMaterias')
        .where('carreraId', '==', usuarioActual.carreraId)
        .where('periodo', '==', nuevoPeriodo)
        .limit(1)
        .get();

    if (!snapshot.empty) {
        alert(`El periodo ${nuevoPeriodo} ya existe.`);
        return;
    }

    if (confirm(`¿Crear y activar el periodo ${nuevoPeriodo}?`)) {
        await db.collection('configuracion')
            .doc(`periodo_${usuarioActual.carreraId}`)
            .set({
                periodoActivo: nuevoPeriodo,
                carreraId: usuarioActual.carreraId,
                fechaActualizacion: firebase.firestore.FieldValue.serverTimestamp()
            }, {
                merge: true
            });

        periodoActivo = nuevoPeriodo;
        alert(`Periodo ${nuevoPeriodo} creado y activado.\n\nAhora puedes crear grupos y asignaciones para este periodo.`);

        await cargarPeriodos();
    }
}
// Cargar lista de periodos con estadísticas
async function cargarListaPeriodos() {
    const container = document.getElementById('listaPeriodos');
    if (!container) return;

    try {
        container.innerHTML = '<p style="text-align: center; color: #999;">Cargando...</p>';

        // Obtener periodos únicos
        const snapshot = await db.collection('profesorMaterias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .get();

        const periodoStats = {};

        snapshot.forEach(doc => {
            const periodo = doc.data().periodo;
            if (!periodo) return;

            if (!periodoStats[periodo]) {
                periodoStats[periodo] = {
                    asignaciones: 0,
                    activas: 0
                };
            }

            periodoStats[periodo].asignaciones++;
            if (doc.data().activa) periodoStats[periodo].activas++;
        });

        // Contar calificaciones por periodo
        const calificacionesSnap = await db.collection('calificaciones')
            .get();

        calificacionesSnap.forEach(doc => {
            const periodo = doc.data().periodo;
            if (periodo && periodoStats[periodo]) {
                periodoStats[periodo].calificaciones = (periodoStats[periodo].calificaciones || 0) + 1;
            }
        });

        // Ordenar periodos
        const periodos = Object.keys(periodoStats).sort().reverse();

        if (periodos.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: #999;">No hay periodos registrados.</p>';
            return;
        }

        let html = '<div style="display: grid; gap: 15px;">';

        periodos.forEach(periodo => {
            const stats = periodoStats[periodo];
            const esActivo = periodo === periodoActivo;
            const tamañoEstimado = (stats.calificaciones || 0) * 0.5; // KB aproximados

            html += `
 <div style="padding: 15px; border: 2px solid ${esActivo ? '#667eea' : '#ddd'}; border-radius: 10px; background: ${esActivo ? '#f0f4ff' : 'white'};">
 <div style="display: flex; justify-content: space-between; align-items: center;">
 <div>
 <h4 style="margin: 0 0 10px 0; color: #333;">
 ${periodo} ${esActivo ? '<span style="background: #667eea; color: white; padding: 2px 8px; border-radius: 4px; font-size: 0.8rem;">ACTIVO</span>' : ''}
 </h4>
 <p style="margin: 5px 0; color: #666; font-size: 0.9rem;">
 Asignaciones: ${stats.asignaciones} (${stats.activas} activas) | 
 Calificaciones: ${stats.calificaciones || 0} | 
 Tamaño: ~${tamañoEstimado.toFixed(1)} KB
 </p>
 </div>
 <div>
 ${!esActivo ? `<button onclick="eliminarPeriodo('${periodo}')" 
 style="padding: 8px 16px; background: #dc3545; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 0.9rem;">
 Eliminar
 </button>` : '<span style="color: #667eea; font-weight: 600;">En uso</span>'}
 </div>
 </div>
 </div>
 `;
        });

        html += '</div>';
        container.innerHTML = html;

    } catch (error) {
        console.error('Error:', error);
        container.innerHTML = '<p style="color: red;">Error al cargar periodos</p>';
    }
}
// Eliminar periodo completo
async function eliminarPeriodo(periodo) {
    if (periodo === periodoActivo) {
        alert('No puedes eliminar el periodo activo.');
        return;
    }

    const confirmacion = prompt(`ADVERTENCIA: Esto eliminará PERMANENTEMENTE:\n- Todas las asignaciones del periodo ${periodo}\n- Todas las calificaciones del periodo ${periodo}\n\nEscribe "ELIMINAR" para confirmar:`);

    if (confirmacion !== 'ELIMINAR') {
        return;
    }

    try {
        const batch = db.batch();
        let contador = 0;

        // Eliminar asignaciones
        const asignaciones = await db.collection('profesorMaterias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('periodo', '==', periodo)
            .get();

        asignaciones.forEach(doc => {
            batch.delete(doc.ref);
            contador++;
        });

        // Eliminar calificaciones
        const calificaciones = await db.collection('calificaciones')
            .where('periodo', '==', periodo)
            .get();

        calificaciones.forEach(doc => {
            batch.delete(doc.ref);
            contador++;
        });

        await batch.commit();

        alert(`Periodo ${periodo} eliminado.\n\n${contador} documentos eliminados de Firestore.`);
        await cargarPeriodos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al eliminar periodo');
    }
}
// ===== PROMOCIÓN DE SEMESTRE =====
function mostrarPromocionSemestre() {
    const html = `
 <div style="background: white; padding: 30px; border-radius: 15px; max-width: 600px; margin: 20px auto;">
 <h3 style="margin: 0 0 20px 0; color: #667eea;">Promover Alumnos de Semestre</h3>
 
 <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #ffc107;">
 <strong>Importante:</strong> Esta acción moverá TODOS los alumnos del semestre origen al destino.
 Los grupos se crearán automáticamente manteniendo el turno y número de grupo.
 </div>
 
 <form onsubmit="ejecutarPromocion(event)">
 <div style="margin-bottom: 20px;">
 <label style="display: block; margin-bottom: 5px; font-weight: 600;">Semestre Origen:</label>
 <select id="semestreOrigen" required style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
 <option value="">Seleccionar...</option>
 <option value="1">1° Semestre</option>
 <option value="2">2° Semestre</option>
 <option value="3">3° Semestre</option>
 <option value="4">4° Semestre</option>
 <option value="5">5° Semestre</option>
 <option value="6">6° Semestre</option>
 <option value="7">7° Semestre</option>
 <option value="8">8° Semestre</option>
 <option value="9">9° Semestre</option>
 </select>
 </div>
 
 <div style="margin-bottom: 20px;">
 <label style="display: block; margin-bottom: 5px; font-weight: 600;">Semestre Destino:</label>
 <select id="semestreDestino" required style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
 <option value="">Seleccionar...</option>
 <option value="2">2° Semestre</option>
 <option value="3">3° Semestre</option>
 <option value="4">4° Semestre</option>
 <option value="5">5° Semestre</option>
 <option value="6">6° Semestre</option>
 <option value="7">7° Semestre</option>
 <option value="8">8° Semestre</option>
 <option value="9">9° Semestre</option>
 </select>
 <small style="color: #666;">Ejemplo: 1° → 2°, o 3° → 4°</small>
 </div>
 
 <div id="vistaPrevia" style="margin: 20px 0; padding: 15px; background: #f8f9fa; border-radius: 8px; display: none;">
 <h4 style="margin: 0 0 10px 0;">Vista Previa:</h4>
 <div id="detallesPromocion"></div>
 </div>
 
 <div style="display: flex; gap: 10px; margin-top: 20px;">
 <button type="button" onclick="previsualizarPromocion()" 
 style="flex: 1; padding: 12px; background: #6c757d; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Vista Previa
 </button>
 <button type="submit" 
 style="flex: 1; padding: 12px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Ejecutar Promoción
 </button>
 <button type="button" onclick="cerrarModal()" 
 style="flex: 1; padding: 12px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Cancelar
 </button>
 </div>
 </form>
 </div>
 `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';
}
async function previsualizarPromocion() {
    const origen = document.getElementById('semestreOrigen').value;
    const destino = document.getElementById('semestreDestino').value;

    if (!origen || !destino) {
        alert('Selecciona ambos semestres');
        return;
    }

    if (parseInt(destino) <= parseInt(origen)) {
        alert('El semestre destino debe ser mayor que el origen');
        return;
    }

    try {
        // Buscar grupos del semestre origen
        const grupos = await db.collection('grupos')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('semestre', '==', parseInt(origen))
            .get();

        if (grupos.empty) {
            alert(`No hay grupos en ${origen}° semestre`);
            return;
        }

        let html = '<table style="width: 100%; border-collapse: collapse;">';
        html += '<tr style="background: #667eea; color: white;"><th style="padding: 8px; border: 1px solid #ddd;">Grupo Actual</th><th style="padding: 8px; border: 1px solid #ddd;">→</th><th style="padding: 8px; border: 1px solid #ddd;">Grupo Nuevo</th><th style="padding: 8px; border: 1px solid #ddd;">Alumnos</th></tr>';

        let totalAlumnos = 0;

        for (const doc of grupos.docs) {
            const grupoActual = doc.data();
            const nombreActual = grupoActual.nombre;

            // Generar nombre del nuevo grupo
            const nuevoNombre = generarNombreGrupoDestino(nombreActual, origen, destino);

            // Contar alumnos
            const alumnos = await db.collection('usuarios')
                .where('rol', '==', 'alumno')
                .where('grupoId', '==', doc.id)
                .get();

            totalAlumnos += alumnos.size;

            html += `<tr>
 <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${nombreActual}</td>
 <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">→</td>
 <td style="padding: 8px; border: 1px solid #ddd; text-align: center; font-weight: bold; color: #667eea;">${nuevoNombre}</td>
 <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${alumnos.size}</td>
 </tr>`;
        }

        html += '</table>';
        html += `<p style="margin-top: 15px; font-weight: bold; text-align: center;">Total: ${totalAlumnos} alumnos en ${grupos.size} grupos</p>`;

        document.getElementById('detallesPromocion').innerHTML = html;
        document.getElementById('vistaPrevia').style.display = 'block';

    } catch (error) {
        console.error('Error:', error);
        alert('Error al generar vista previa');
    }
}
function generarNombreGrupoDestino(nombreActual, semestreOrigen, semestreDestino) {
    // Formato: TSGG-SIGLAS
    // T = Turno, S = Semestre, GG = Grupo

    // Extraer partes del nombre
    const regex = /^([1-3])([0-9])([0-9]{2})(.*)$/;
    const match = nombreActual.match(regex);

    if (!match) {
        // Si no coincide con el formato, solo reemplazar el semestre
        return nombreActual.replace(semestreOrigen, semestreDestino);
    }

    const turno = match[1];
    const grupo = match[3];
    const siglas = match[4];

    return `${turno}${semestreDestino}${grupo}${siglas}`;
}
async function ejecutarPromocion(event) {
    event.preventDefault();

    const origen = document.getElementById('semestreOrigen').value;
    const destino = document.getElementById('semestreDestino').value;

    if (!origen || !destino) {
        alert('Selecciona ambos semestres');
        return;
    }

    if (parseInt(destino) <= parseInt(origen)) {
        alert('El semestre destino debe ser mayor que el origen');
        return;
    }

    const confirmacion = confirm(
        `CONFIRMAR PROMOCIÓN\n\n` +
        `Semestre: ${origen}° → ${destino}°\n\n` +
        `Esto creará nuevos grupos y moverá a TODOS los alumnos.\n\n` +
        `¿Continuar?`
    );

    if (!confirmacion) return;

    try {
        // Buscar grupos del semestre origen
        const gruposOrigen = await db.collection('grupos')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('semestre', '==', parseInt(origen))
            .get();

        if (gruposOrigen.empty) {
            alert(`No hay grupos en ${origen}° semestre`);
            return;
        }

        let gruposCreados = 0;
        let alumnosMovidos = 0;

        // Para cada grupo origen
        for (const grupoDoc of gruposOrigen.docs) {
            const grupoActual = grupoDoc.data();
            const nombreNuevo = generarNombreGrupoDestino(grupoActual.nombre, origen, destino);

            // Crear nuevo grupo
            const nuevoGrupoRef = await db.collection('grupos').add({
                nombre: nombreNuevo,
                carreraId: usuarioActual.carreraId,
                semestre: parseInt(destino),
                turno: grupoActual.turno,
                activo: true,
                fechaCreacion: firebase.firestore.FieldValue.serverTimestamp()
            });

            gruposCreados++;

            // Mover alumnos
            const alumnos = await db.collection('usuarios')
                .where('rol', '==', 'alumno')
                .where('grupoId', '==', grupoDoc.id)
                .get();

            const batch = db.batch();

            alumnos.forEach(alumnoDoc => {
                batch.update(alumnoDoc.ref, {
                    grupoId: nuevoGrupoRef.id
                });
                alumnosMovidos++;
            });

            await batch.commit();
        }

        alert(
            `Promoción completada\n\n` +
            `Grupos creados: ${gruposCreados}\n` +
            `Alumnos movidos: ${alumnosMovidos}\n\n` +
            `Los alumnos ahora están en ${destino}° semestre.`
        );

        cerrarModal();
        cargarAlumnos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al ejecutar promoción');
    }
}
// ===== GENERACIÓN AUTOMÁTICA DE GRUPOS =====
async function verificarYGenerarGrupos() {
    try {
        // Verificar si ya existen grupos para esta carrera
        const gruposExistentes = await db.collection('grupos')
            .where('carreraId', '==', usuarioActual.carreraId)
            .limit(1)
            .get();

        if (!gruposExistentes.empty) {
            // Ya existen grupos, mostrar gestión normal
            return false;
        }

        // No hay grupos, mostrar formulario de generación inicial
        mostrarFormularioGeneracionInicial();
        return true;

    } catch (error) {
        console.error('Error:', error);
        return false;
    }
}
function mostrarFormularioGeneracionInicial() {
    const html = `
 <div style="background: white; padding: 30px; border-radius: 15px; max-width: 700px; margin: 20px auto;">
 <h3 style="margin: 0 0 20px 0; color: #667eea;">Configuración Inicial de Grupos</h3>
 
 <div style="background: #d1ecf1; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #0c5460;">
 <strong>Primera vez:</strong> Configura la estructura de grupos para tu carrera.
 El sistema generará automáticamente todos los grupos siguiendo el formato estándar.
 </div>
 
 <form onsubmit="generarGruposIniciales(event)">
 <div style="margin-bottom: 20px;">
 <label style="display: block; margin-bottom: 5px; font-weight: 600;">Siglas de la Carrera:</label>
 <input type="text" id="siglasCarrera" required 
 placeholder="Ej: LI, MAT, HIS" 
 style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem; text-transform: uppercase;">
 <small style="color: #666;">Estas siglas aparecerán al final del nombre del grupo (Ej: 1101-LI)</small>
 </div>
 
<div style="margin-bottom: 20px;">
  <label style="display: block; margin-bottom: 5px; font-weight: 600;">Numero de Periodos:</label>
  <input type="number" id="numPeriodos" required min="1" max="12" value="8"
    style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
  <small style="color: #666;">Cuantos periodos tiene la carrera</small>
</div>
 
 <div style="margin-bottom: 20px;">
  <label style="display: block; margin-bottom: 10px; font-weight: 600;">Turnos a Crear:</label>   <div style="display: grid; gap: 10px;">
    <label style="display: flex; align-items: center; gap: 10px; padding: 10px; border: 2px solid #ddd; border-radius: 8px; cursor: pointer;">
       <input type="checkbox" id="turnoMatutino" value="1" checked style="width: 20px; height: 20px;">
       <span>Matutino (1000)</span>
     </label>
       <label style="display: flex; align-items: center; gap: 10px; padding: 10px; border: 2px solid #ddd; border-radius: 8px; cursor: pointer;">
       <input type="checkbox" id="turnoVespertino" value="2" style="width: 20px; height: 20px;">
       <span>Vespertino (2000)</span>
     </label>
       <label style="display: flex; align-items: center; gap: 10px; padding: 10px; border: 2px solid #ddd; border-radius: 8px; cursor: pointer;">
       <input type="checkbox" id="turnoNocturno" value="3" style="width: 20px; height: 20px;">
       <span>Nocturno (3000)</span>
     </label>
    <label style="display: flex; align-items: center; gap: 10px; padding: 10px; border: 2px solid #ddd; border-radius: 8px; cursor: pointer;">
      <input type="checkbox" id="turnoSabatino" value="4" style="width: 20px; height: 20px;">
      <span>Sabatino (4000)</span>
  </label>
  </div>
</div>
 
<div style="margin-bottom: 20px;">
  <label style="display: block; margin-bottom: 5px; font-weight: 600;">Grupos por Periodo/Turno:</label>
  <input type="number" id="gruposPorPeriodo" required min="1" max="9" value="3"
    style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
  <small style="color: #666;">Cuantos grupos paralelos por cada periodo (Ej: 1101, 1102, 1103)</small>
</div>
 
 <div id="vistaPreviewGrupos" style="margin: 20px 0; padding: 15px; background: #f8f9fa; border-radius: 8px; display: none;">
 <h4 style="margin: 0 0 10px 0;">Vista Previa:</h4>
 <div id="detallesGrupos"></div>
 </div>
 
 <div style="display: flex; gap: 10px; margin-top: 20px;">
 <button type="button" onclick="previsualizarGrupos()" 
 style="flex: 1; padding: 12px; background: #6c757d; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Vista Previa
 </button>
 <button type="submit" 
 style="flex: 1; padding: 12px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Generar Grupos
 </button>
 <button type="button" onclick="cerrarModal()" 
 style="flex: 1; padding: 12px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Cancelar
 </button>
 </div>
 </form>
 </div>
 `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';
}
function previsualizarGrupos() {
    const siglas = document.getElementById('siglasCarrera').value.trim().toUpperCase();
    const numPeriodos = parseInt(document.getElementById('numPeriodos').value);
    const gruposPorPeriodo = parseInt(document.getElementById('gruposPorPeriodo').value);

    if (!siglas || !numSemestres || !gruposPorSemestre) {
        alert('Completa todos los campos');
        return;
    }

    const turnos = [];
    if (document.getElementById('turnoMatutino').checked) turnos.push({
        cod: '1',
        nombre: 'Matutino'
    });
    if (document.getElementById('turnoVespertino').checked) turnos.push({
        cod: '2',
        nombre: 'Vespertino'
    });
    if (document.getElementById('turnoNocturno').checked) turnos.push({
        cod: '3',
        nombre: 'Nocturno'
    });

    if (turnos.length === 0) {
        alert('Selecciona al menos un turno');
        return;
    }

    let html = '<div style="max-height: 400px; overflow-y: auto;">';
    let totalGrupos = 0;

    turnos.forEach(turno => {
        html += `<div style="margin-bottom: 20px;">`;
        html += `<h4 style="margin: 0 0 10px 0; color: #667eea;">${turno.nombre}</h4>`;
        html += `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 10px;">`;

        for (let periodo = 1; periodo <= numPeriodos; periodo++) {
            for (let grupo = 1; grupo <= gruposPorPeriodo; grupo++) {
                const nombreGrupo = `${turno.cod}${periodo}${grupo.toString().padStart(2, '0')}-${siglas}`;

                html += `<div style="padding: 8px; background: white; border: 1px solid #ddd; border-radius: 5px; text-align: center; font-size: 0.9rem;">${nombreGrupo}</div>`;
                totalGrupos++;
            }
        }

        html += `</div></div>`;
    });

    html += `</div>`;
    html += `<p style="margin-top: 15px; font-weight: bold; text-align: center;">Total: ${totalGrupos} grupos</p>`;

    document.getElementById('detallesGrupos').innerHTML = html;
    document.getElementById('vistaPreviewGrupos').style.display = 'block';
}
async function generarGruposIniciales(event) {
    event.preventDefault();

    const siglas = document.getElementById('siglasCarrera').value.trim().toUpperCase();
    const numPeriodos = parseInt(document.getElementById('numPeriodos').value);
    const gruposPorPeriodo = parseInt(document.getElementById('gruposPorPeriodo').value);

    const turnos = [];
    const turnosNombres = {
        '1': 'Matutino',
        '2': 'Vespertino',
        '3': 'Nocturno',
        '4': 'Sabatino'
    };

    if (document.getElementById('turnoMatutino').checked) turnos.push('1');
    if (document.getElementById('turnoVespertino').checked) turnos.push('2');
    if (document.getElementById('turnoNocturno').checked) turnos.push('3');
    if (document.getElementById('turnoSabatino').checked) turnos.push('4');

    const totalGrupos = turnos.length * numPeriodos * gruposPorPeriodo;

    const confirmacion = confirm(
        `GENERAR GRUPOS INICIALES\n\n` +
        `Carrera: ${siglas}\n` +
        `Periodos: ${numPeriodos}\n` +
        `Turnos: ${turnos.map(t => turnosNombres[t]).join(', ')}\n` +
        `Grupos por semestre: ${gruposPorSemestre}\n\n` +
        `Total a crear: ${totalGrupos} grupos\n\n` +
        `¿Continuar?`
    );

    if (!confirmacion) return;

    try {
        let creados = 0;
        const batch = db.batch();

        for (const turno of turnos) {
            for (let periodo = 1; periodo <= numPeriodos; periodo++) {
                for (let grupo = 1; grupo <= gruposPorPeriodo; grupo++) {
                    const nombreGrupo = `${turno}${periodo}${grupo.toString().padStart(2, '0')}-${siglas}`;

                    const nuevoGrupo = {
                        nombre: nombreGrupo,
                        carreraId: usuarioActual.carreraId,
                        periodo: periodo,
                        turno: turnosNombres[turno],
                        activo: true,
                        fechaCreacion: firebase.firestore.FieldValue.serverTimestamp()
                    };

                    const ref = db.collection('grupos').doc();
                    batch.set(ref, nuevoGrupo);
                    creados++;

                    // Firestore batch tiene límite de 500 operaciones
                    if (creados % 400 === 0) {
                        await batch.commit();
                    }
                }
            }
        }

        // Commit final
        await batch.commit();

        // Guardar configuración
        await db.collection('configuracion').doc(`grupos_${usuarioActual.carreraId}`).set({
            siglas: siglas,
            numPeriodos: numPeriodos,
            gruposPorPeriodo: gruposPorPeriodo,
            turnos: turnos,
            fechaCreacion: firebase.firestore.FieldValue.serverTimestamp()
        });

        alert(
            `Grupos creados exitosamente\n\n` +
            `Total: ${creados} grupos\n\n` +
            `Ahora puedes activar/desactivar grupos según necesites.`
        );

        cerrarModal();
        cargarGrupos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al generar grupos');
    }
}



// ===== AJUSTAR ESTRUCTURA DE GRUPOS =====

async function gestionarEstructuraGrupos() {
    try {
        // Cargar configuración actual
        const configDoc = await db.collection('configuracion')
            .doc(`grupos_${usuarioActual.carreraId}`)
            .get();

        let config = {};
        if (configDoc.exists) {
            config = configDoc.data();
        }

        const html = `
 <div style="background: white; padding: 30px; border-radius: 15px; max-width: 600px; margin: 20px auto;">
 <h3 style="margin: 0 0 20px 0; color: #667eea;">Ajustar Estructura de Grupos</h3>
 
 <div style="background: #fff3cd; padding: 15px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid #ffc107;">
 <strong>Configuración actual:</strong><br>
 Siglas: ${config.siglas || 'No configurado'}<br>
 Semestres: ${config.numSemestres || 'No configurado'}<br>
 Grupos por semestre: ${config.gruposPorSemestre || 'No configurado'}
 </div>
 
 <form onsubmit="ajustarGrupos(event)">
 <div style="margin-bottom: 20px;">
 <label style="display: block; margin-bottom: 10px; font-weight: 600;">Acción:</label>
 <select id="accionAjuste" onchange="mostrarOpcionesAjuste()" 
 style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
 <option value="">Seleccionar...</option>
 <option value="agregar">Agregar más grupos a un semestre</option>
 <option value="desactivar">Desactivar grupos</option>
 <option value="regenerar">Regenerar toda la estructura</option>
 </select>
 </div>
 
 <div id="opcionesAjuste" style="display: none;"></div>
 
 <div style="display: flex; gap: 10px; margin-top: 20px;">
 <button type="submit" 
 style="flex: 1; padding: 12px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Aplicar
 </button>
 <button type="button" onclick="cerrarModal()" 
 style="flex: 1; padding: 12px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">
 Cancelar
 </button>
 </div>
 </form>
 </div>
 `;

        document.getElementById('contenidoModal').innerHTML = html;
        document.getElementById('modalGenerico').style.display = 'flex';

    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar configuración');
    }
}

function mostrarOpcionesAjuste() {
    const accion = document.getElementById('accionAjuste').value;
    const container = document.getElementById('opcionesAjuste');

    if (!accion) {
        container.style.display = 'none';
        return;
    }

    let html = '';

    if (accion === 'agregar') {
        html = `
 <div style="padding: 15px; background: #f8f9fa; border-radius: 8px;">
 <label style="display: block; margin-bottom: 5px; font-weight: 600;">Cuántos grupos agregar:</label>
 <input type="number" id="numGruposAgregar" min="1" max="5" value="1" required
 style="width: 100%; padding: 10px; border: 2px solid #ddd; border-radius: 8px;">
 <small style="color: #666; display: block; margin-top: 5px;">
 Ejemplo: Si tienes 1101, 1102, 1103 y agregas 2, creará 1104 y 1105
 </small>
 </div>
 `;
    } else if (accion === 'desactivar') {
        html = `
 <div style="padding: 15px; background: #f8f9fa; border-radius: 8px;">
 <p style="margin: 0;">Selecciona los grupos a desactivar en la lista principal.</p>
 <small style="color: #666;">Los grupos desactivados no aparecerán en asignaciones.</small>
 </div>
 `;
    } else if (accion === 'regenerar') {
        html = `
 <div style="padding: 15px; background: #f8f9fa; border-radius: 8px;">
 <p style="margin: 0; color: #dc3545; font-weight: bold;">ADVERTENCIA:</p>
 <p style="margin: 10px 0 0 0;">Esto eliminará TODOS los grupos actuales y creará nuevos.</p>
 <small style="color: #666;">Solo usa esto si cometiste un error en la configuración inicial.</small>
 </div>
 `;
    }

    container.innerHTML = html;
    container.style.display = 'block';
}

async function ajustarGrupos(event) {
    event.preventDefault();

    const accion = document.getElementById('accionAjuste').value;

    if (accion === 'agregar') {
        await agregarMasGrupos();
    } else if (accion === 'regenerar') {
        await regenerarEstructura();
    }
}

async function agregarMasGrupos() {
    const numGrupos = parseInt(document.getElementById('numGruposAgregar').value);

    if (!confirm(`¿Agregar ${numGrupos} grupo(s) más a cada semestre y turno?`)) {
        return;
    }

    try {
        // Cargar configuración
        const configDoc = await db.collection('configuracion')
            .doc(`grupos_${usuarioActual.carreraId}`)
            .get();

        if (!configDoc.exists) {
            alert('No hay configuración de grupos. Genera la estructura inicial primero.');
            return;
        }

        const config = configDoc.data();
        const siglas = config.siglas;
        const numSemestres = config.numSemestres;
        const gruposActuales = config.gruposPorSemestre;
        const turnos = config.turnos || ['1'];

        const turnosNombres = {
            '1': 'Matutino',
            '2': 'Vespertino',
            '3': 'Nocturno'
        };

        const batch = db.batch();
        let creados = 0;

        for (const turno of turnos) {
            for (let sem = 1; sem <= numSemestres; sem++) {
                for (let i = 1; i <= numGrupos; i++) {
                    const numeroGrupo = gruposActuales + i;
                    const nombreGrupo = `${turno}${sem}${numeroGrupo.toString().padStart(2, '0')}-${siglas}`;

                    const nuevoGrupo = {
                        nombre: nombreGrupo,
                        carreraId: usuarioActual.carreraId,
                        semestre: sem,
                        turno: turnosNombres[turno],
                        activo: true,
                        fechaCreacion: firebase.firestore.FieldValue.serverTimestamp()
                    };

                    const ref = db.collection('grupos').doc();
                    batch.set(ref, nuevoGrupo);
                    creados++;
                }
            }
        }

        await batch.commit();

        // Actualizar configuración
        await db.collection('configuracion')
            .doc(`grupos_${usuarioActual.carreraId}`)
            .update({
                gruposPorSemestre: gruposActuales + numGrupos
            });

        alert(`${creados} grupos agregados exitosamente`);
        cerrarModal();
        cargarGrupos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al agregar grupos');
    }
}

async function regenerarEstructura() {
    const confirmacion = prompt('Esto eliminará TODOS los grupos actuales.\n\nEscribe "REGENERAR" para confirmar:');

    if (confirmacion !== 'REGENERAR') {
        return;
    }

    try {
        // Eliminar todos los grupos
        const grupos = await db.collection('grupos')
            .where('carreraId', '==', usuarioActual.carreraId)
            .get();

        const batch = db.batch();
        grupos.forEach(doc => batch.delete(doc.ref));
        await batch.commit();

        // Eliminar configuración
        await db.collection('configuracion')
            .doc(`grupos_${usuarioActual.carreraId}`)
            .delete();

        alert('Grupos eliminados. Ahora configura la nueva estructura.');
        cerrarModal();
        cargarGrupos(); // Mostrará el formulario inicial

    } catch (error) {
        console.error('Error:', error);
        alert('Error al regenerar');
    }
}

// ===== GENERAR GRUPOS SIMPLE =====

function mostrarGenerarGrupos() {
    // Obtener la sigla de la carrera del coordinador
    const siglaCarrera = carreraActual?.codigo || 'Error';

    const html = `
    <div style="background: white; padding: 30px; border-radius: 15px; max-width: 500px; margin: 20px auto;">
      <h3 style="margin: 0 0 20px 0; color: #667eea;">Generar Grupos</h3>
      
      <form onsubmit="generarGruposSimple(event)">
        <div style="margin-bottom: 20px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Sigla de carrera:</label>
          <input type="text" id="siglaCarrera" required 
                 value="${siglaCarrera}"
                 readonly
                 style="width: 100%; padding: 12px; border: 2px solid #e0e0e0; border-radius: 8px; font-size: 1rem; text-transform: uppercase; background-color: #f5f5f5; color: #666; cursor: not-allowed;">
          <small style="display: block; margin-top: 5px; color: #666; font-size: 0.85rem;">
            Sigla automática de tu carrera (no editable)
          </small>
        </div>
        
        <div style="margin-bottom: 20px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Turno:</label>
          <select id="turnoGrupos" required style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
            <option value="">Seleccionar...</option>
            <option value="1">Matutino (1000)</option>
            <option value="2">Vespertino (2000)</option>
            <option value="3">Nocturno (3000)</option>
          </select>
        </div>
        
        <div style="margin-bottom: 20px;">
          <label style="display: block; margin-bottom: 5px; font-weight: 600;">Número de semestres en tu carrera:</label>
          <select id="numSemestres" required style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 1rem;">
            <option value="">Seleccionar...</option>
            <option value="4">4 semestres</option>
            <option value="5">5 semestres</option>
            <option value="6">6 semestres</option>
            <option value="7">7 semestres</option>
            <option value="8">8 semestres</option>
            <option value="9">9 semestres</option>
          </select>
        </div>
        
        <div style="display: flex; gap: 10px; margin-top: 20px;">
          <button type="submit" style="flex: 1; padding: 12px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
            Generar
          </button>
          <button type="button" onclick="cerrarModal()" style="flex: 1; padding: 12px; background: #f5f5f5; border: 2px solid #ddd; border-radius: 8px; font-weight: 600; cursor: pointer;">
            Cancelar
          </button>
        </div>
      </form>
    </div>
  `;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';
}

async function generarGruposSimple(event) {
    event.preventDefault();

    const sigla = document.getElementById('siglaCarrera').value.trim().toUpperCase();
    const turno = document.getElementById('turnoGrupos').value;
    const numSemestres = parseInt(document.getElementById('numSemestres').value);

    if (!sigla || !turno || !numSemestres) {
        alert('Completa todos los campos');
        return;
    }

    const turnosNombres = {
        '1': 'Matutino',
        '2': 'Vespertino',
        '3': 'Nocturno'
    };
    const turnoNombre = turnosNombres[turno];

    // Verificar si ya existen grupos
    const gruposExistentes = await db.collection('grupos')
        .where('carreraId', '==', usuarioActual.carreraId)
        .limit(1)
        .get();

    if (!gruposExistentes.empty) {
        const confirmacion = confirm('Ya existen grupos para esta carrera.\n\n¿Deseas agregar más grupos?');
        if (!confirmacion) {
            return;
        }
    }

    const confirmacion = confirm(
        `Se generarán ${numSemestres} grupos ${turnoNombre}:\n\n` +
        `${turno}101-${sigla}\n` +
        `${turno}201-${sigla}\n` +
        `...\n` +
        `${turno}${numSemestres}01-${sigla}\n\n` +
        `¿Continuar?`
    );

    if (!confirmacion) return;

    try {
        const batch = db.batch();

        for (let sem = 1; sem <= numSemestres; sem++) {
            const nombreGrupo = `${turno}${sem}01-${sigla}`;

            const nuevoGrupo = {
                nombre: nombreGrupo,
                carreraId: usuarioActual.carreraId,
                semestre: sem,
                turno: turnoNombre,
                activo: true,
                ordenamiento: parseInt(`${turno}${sem}01`),
                fechaCreacion: firebase.firestore.FieldValue.serverTimestamp()
            };

            // Usar el nombre del grupo como ID del documento
            const ref = db.collection('grupos').doc(nombreGrupo);
            batch.set(ref, nuevoGrupo);
        }

        await batch.commit();

        alert(`${numSemestres} grupos creados exitosamente`);

        cerrarModal();
        cargarGrupos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al generar grupos');
    }
}


// ===== ACTIVAR/DESACTIVAR GRUPOS =====

async function desactivarGrupo(grupoId) {
    if (!confirm('¿Desactivar este grupo?\n\nNo aparecerá en asignaciones nuevas.')) {
        return;
    }

    try {
        await db.collection('grupos').doc(grupoId).update({
            activo: false
        });

        alert('Grupo desactivado');
        cargarGrupos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al desactivar grupo');
    }
}

async function activarGrupo(grupoId) {
    try {
        await db.collection('grupos').doc(grupoId).update({
            activo: true
        });

        alert('Grupo activado');
        cargarGrupos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al activar grupo');
    }
}

async function eliminarGrupo(grupoId) {
    // Verificar que no tenga alumnos
    const alumnos = await db.collection('usuarios')
        .where('rol', '==', 'alumno')
        .where('grupoId', '==', grupoId)
        .get();

    if (!alumnos.empty) {
        alert(`No se puede eliminar.\n\nEste grupo tiene ${alumnos.size} alumno(s) asignado(s).`);
        return;
    }

    const confirmacion = confirm('¿Eliminar este grupo permanentemente?\n\nEsta acción no se puede deshacer.');

    if (!confirmacion) return;

    try {
        await db.collection('grupos').doc(grupoId).delete();
        alert('Grupo eliminado');
        cargarGrupos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al eliminar grupo');
    }
}



// ===== FINALIZAR CURSO (ELIMINAR ALUMNOS) =====

async function finalizarCursoAlumnos(semestre) {
    try {
        // Buscar grupos del semestre
        const gruposSnap = await db.collection('grupos')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('semestre', '==', parseInt(semestre))
            .get();

        if (gruposSnap.empty) {
            alert(`No hay grupos en ${semestre}° semestre`);
            return;
        }

        let alumnosEliminados = 0;
        let asignacionesDesactivadas = 0;

        // Por cada grupo
        for (const grupoDoc of gruposSnap.docs) {
            // Buscar alumnos
            const alumnosSnap = await db.collection('usuarios')
                .where('rol', '==', 'alumno')
                .where('grupoId', '==', grupoDoc.id)
                .get();

            // Eliminar alumnos
            const batch = db.batch();
            alumnosSnap.forEach(alumnoDoc => {
                batch.delete(alumnoDoc.ref);
                alumnosEliminados++;
            });

            if (alumnosSnap.size > 0) {
                await batch.commit();
            }
        }

        // Desactivar asignaciones del semestre
        const asignaciones = await db.collection('profesorMaterias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .get();

        const batchAsig = db.batch();

        for (const asigDoc of asignaciones.docs) {
            const asig = asigDoc.data();
            // Verificar si el grupo pertenece al semestre
            for (const grupoDoc of gruposSnap.docs) {
                if (asig.grupoId === grupoDoc.id && asig.activa) {
                    batchAsig.update(asigDoc.ref, {
                        activa: false,
                        fechaFin: firebase.firestore.FieldValue.serverTimestamp()
                    });
                    asignacionesDesactivadas++;
                    break;
                }
            }
        }

        if (asignacionesDesactivadas > 0) {
            await batchAsig.commit();
        }

        alert(
            `Curso finalizado\n\n` +
            `Alumnos eliminados: ${alumnosEliminados}\n` +
            `Asignaciones desactivadas: ${asignacionesDesactivadas}\n\n` +
            `Las calificaciones se conservan en el historial.`
        );

        cerrarModal();
        cargarAlumnos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al finalizar curso');
    }
}



// ===== ELIMINAR ALUMNO =====

async function eliminarAlumno(alumnoId) {
    const confirmacion = confirm(
        'ELIMINAR ALUMNO\n\n' +
        'ADVERTENCIA: Esta acción es PERMANENTE.\n\n' +
        'El alumno será eliminado pero sus calificaciones\n' +
        'se conservarán en el historial.\n\n' +
        '¿Continuar?'
    );

    if (!confirmacion) return;

    const confirmacion2 = prompt('Escribe "ELIMINAR" para confirmar:');

    if (confirmacion2 !== 'ELIMINAR') {
        return;
    }

    try {
        await db.collection('usuarios').doc(alumnoId).delete();
        alert('Alumno eliminado exitosamente');
        cargarAlumnos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al eliminar alumno');
    }
}


// ===== HISTORIAL DE ALUMNOS =====

function mostrarHistorialAlumnos() {
    const html = `
    <div style="background:white; padding:24px; border-radius:15px; max-width:860px; margin:20px auto;">
      <h3 style="margin:0 0 16px 0; color:#6A2135;">Historial de Alumnos</h3>

      <!-- Buscador -->
      <input type="text" id="busquedaHistorial" placeholder="Buscar por nombre o matrícula..."
             oninput="_renderHistorial()"
             style="width:100%; padding:10px 14px; border:2px solid #ddd; border-radius:8px;
                    font-size:0.95rem; margin-bottom:12px; box-sizing:border-box;"
             onfocus="this.style.borderColor='#6A2135'" onblur="this.style.borderColor='#ddd'">

      <!-- Filtros de estado -->
      <div style="display:flex; gap:8px; margin-bottom:14px; flex-wrap:wrap;">
        <button id="hFiltroTodos"     onclick="_setFiltroHistorial('todos')"    class="filtro-btn filtro-btn-activo">Todos</button>
        <button id="hFiltroActivo"    onclick="_setFiltroHistorial('activo')"   class="filtro-btn">Activo</button>
        <button id="hFiltroInactivo"  onclick="_setFiltroHistorial('inactivo')" class="filtro-btn">Inactivo</button>
        <button id="hFiltroGraduado"  onclick="_setFiltroHistorial('graduado')" class="filtro-btn">Egresado</button>
      </div>

      <!-- Contador -->
      <div id="contadorHistorial" style="font-size:0.82rem; color:#888; margin-bottom:10px;"></div>

      <!-- Lista -->
      <div id="listaHistorialAlumnos" style="max-height:480px; overflow-y:auto; border:1px solid #eee; border-radius:8px;"></div>

      <button onclick="cerrarModal()" style="width:100%; margin-top:16px; padding:11px; background:#f5f5f5;
              border:2px solid #ddd; border-radius:8px; font-weight:600; cursor:pointer;">Cerrar</button>
    </div>`;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';

    _hFiltroActual = 'todos';
    _renderHistorial();
    // Foco automático en el buscador
    setTimeout(() => document.getElementById('busquedaHistorial')?.focus(), 80);
}

let _hFiltroActual = 'todos';

function _setFiltroHistorial(val) {
    _hFiltroActual = val;
    ['Todos','Activo','Inactivo','Graduado'].forEach(f => {
        const btn = document.getElementById(`hFiltro${f}`);
        if (btn) btn.classList.remove('filtro-btn-activo');
    });
    const mapa = { todos:'Todos', activo:'Activo', inactivo:'Inactivo', graduado:'Graduado' };
    const btn = document.getElementById(`hFiltro${mapa[val]}`);
    if (btn) btn.classList.add('filtro-btn-activo');
    _renderHistorial();
}

function _renderHistorial() {
    const container  = document.getElementById('listaHistorialAlumnos');
    const contador   = document.getElementById('contadorHistorial');
    if (!container) return;

    const busqueda = (document.getElementById('busquedaHistorial')?.value || '').toLowerCase().trim();

    // Usar cache en memoria — cero lecturas Firestore
    let lista = (_alumnosCache || []).filter(item => {
        const a = item.data;
        if (_hFiltroActual === 'activo'   && (!a.activo || a.graduado))  return false;
        if (_hFiltroActual === 'inactivo' && (a.activo  || a.graduado))  return false;
        if (_hFiltroActual === 'graduado' && !a.graduado)                 return false;
        if (busqueda) {
            const nombre = (a.nombre || '').toLowerCase();
            const mat    = (a.matricula || '').toLowerCase();
            if (!nombre.includes(busqueda) && !mat.includes(busqueda)) return false;
        }
        return true;
    });

    lista.sort((a, b) => (a.data.nombre || '').localeCompare(b.data.nombre || '', 'es'));

    if (contador) contador.textContent = `${lista.length} alumno${lista.length !== 1 ? 's' : ''}`;

    if (!lista.length) {
        container.innerHTML = '<p style="text-align:center; color:#999; padding:30px;">Sin resultados</p>';
        return;
    }

    const badgeEstado = a =>
        a.graduado  ? `<span style="background:#e65100;color:white;padding:1px 7px;border-radius:10px;font-size:0.72rem;font-weight:700;">Egresado</span>`
        : a.activo  ? `<span style="background:#e8f5e9;color:#2e7d32;padding:1px 7px;border-radius:10px;font-size:0.72rem;font-weight:700;">Activo</span>`
                    : `<span style="background:#ffebee;color:#c62828;padding:1px 7px;border-radius:10px;font-size:0.72rem;font-weight:700;">Inactivo</span>`;

    const rows = lista.map(item => {
        const a  = item.data;
        const id = item.id;
        const grupo = a.codigoGrupo || (a.graduado ? 'Egresado' : 'Sin grupo');
        const rowBg = a.graduado ? '#fff8e1' : !a.activo ? '#fff5f5' : 'white';
        return `
        <div style="display:flex; justify-content:space-between; align-items:center;
                    padding:10px 14px; border-bottom:1px solid #eee; background:${rowBg};">
          <div>
            <span style="font-weight:600; color:#222;">${a.nombre}</span>
            &nbsp;${badgeEstado(a)}
            <div style="font-size:0.82rem; color:#666; margin-top:3px;">
              Matrícula: <strong>${a.matricula || '—'}</strong> &nbsp;·&nbsp; ${grupo}
            </div>
          </div>
          <button onclick="verDetalleHistorial('${id}', '${(a.nombre || '').replace(/'/g, "\\'")}')"
                  style="padding:7px 16px; background:#21596A; color:white; border:none;
                         border-radius:6px; font-weight:600; cursor:pointer; font-size:0.85rem; white-space:nowrap;">
            Ver Historial
          </button>
        </div>`;
    }).join('');

    container.innerHTML = rows;
}

// ===== LISTA COMPLETA DE ALUMNOS (PDF) =====
// Usa _alumnosCache (todos los alumnos de la carrera) — cero lecturas Firestore extra.

function _estadoAlumnoLista(a) {
    if (a.graduado) return 'Egresado';
    if (a.pasante)  return 'Pasante';
    return a.activo === false ? 'Inactivo' : 'Activo';
}

function _filtrarListaCompleta(tipo) {
    const lista = (_alumnosCache || []).filter(item => {
        const activo = item.data.activo !== false;
        if (tipo === 'activos')   return activo;
        if (tipo === 'inactivos') return !activo;
        return true;
    });
    return lista.sort((x, y) => (x.data.nombre || '').localeCompare(y.data.nombre || '', 'es'));
}

async function mostrarModalListaCompleta() {
    if (!_alumnosCache || !_alumnosCache.length) {
        await cargarAlumnos();
    }
    const nAct = _filtrarListaCompleta('activos').length;
    const nIna = _filtrarListaCompleta('inactivos').length;
    const nTod = _filtrarListaCompleta('todos').length;

    const opcion = (tipo, titulo, n, color) => `
      <button onclick="generarListaCompletaPDF('${tipo}', this)"
              style="flex:1; min-width:150px; padding:18px 12px; background:white; border:2px solid ${color};
                     border-radius:12px; cursor:pointer; text-align:center;">
        <div style="font-size:1.05rem; font-weight:700; color:${color};">${titulo}</div>
        <div style="font-size:0.85rem; color:#666; margin-top:6px;">${n} alumno${n !== 1 ? 's' : ''}</div>
        <div style="font-size:0.78rem; color:#999; margin-top:8px;">Descargar PDF</div>
      </button>`;

    const html = `
    <div style="background:white; padding:24px; border-radius:15px; max-width:620px; margin:20px auto;">
      <h3 style="margin:0 0 6px 0; color:#21596A;">Lista Completa de Alumnos</h3>
      <p style="margin:0 0 18px 0; color:#666; font-size:0.9rem;">Selecciona qué alumnos incluir en el PDF.</p>
      <div style="display:flex; gap:12px; flex-wrap:wrap;">
        ${opcion('activos',   'Activos',   nAct, '#2e7d32')}
        ${opcion('inactivos', 'Inactivos', nIna, '#c62828')}
        ${opcion('todos',     'Todos',     nTod, '#21596A')}
      </div>
      <button onclick="cerrarModal()" style="width:100%; margin-top:18px; padding:11px; background:#f5f5f5;
              border:2px solid #ddd; border-radius:8px; font-weight:600; cursor:pointer;">Cerrar</button>
    </div>`;

    document.getElementById('contenidoModal').innerHTML = html;
    document.getElementById('modalGenerico').style.display = 'flex';
}

function generarListaCompletaPDF(tipo, btn) {
    const lista = _filtrarListaCompleta(tipo);
    if (!lista.length) {
        alert('No hay alumnos para esta opción');
        return;
    }
    if (typeof window.jspdf === 'undefined') {
        alert('No se pudo cargar la librería de PDF. Recarga la página.');
        return;
    }

    const textoOriginal = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = 'Generando...'; }

    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
        const ancho = doc.internal.pageSize.getWidth();

        if (typeof agregarLogosAlPDF === 'function') agregarLogosAlPDF(doc);

        const titulos = { activos: 'ALUMNOS ACTIVOS', inactivos: 'ALUMNOS INACTIVOS', todos: 'LISTA COMPLETA DE ALUMNOS' };
        const carreraNombre = (typeof carreraActualData !== 'undefined' && carreraActualData?.nombre)
            ? carreraActualData.nombre : (usuarioActual.carreraId || '');
        const fecha = new Date().toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.text(titulos[tipo] || titulos.todos, ancho / 2, 20, { align: 'center' });
        doc.setFontSize(10);
        doc.setFont('helvetica', 'normal');
        doc.text(carreraNombre.toUpperCase(), ancho / 2, 27, { align: 'center' });
        doc.setFontSize(9);
        doc.text(`Fecha: ${fecha}    ·    Total: ${lista.length} alumno${lista.length !== 1 ? 's' : ''}`, ancho / 2, 33, { align: 'center' });

        const body = lista.map((item, i) => {
            const a = item.data;
            return [
                i + 1,
                a.matricula || '—',
                a.nombre || '—',
                a.codigoGrupo || (a.graduado ? 'Egresado' : 'Sin grupo'),
                a.periodo != null && a.periodo !== '' ? a.periodo : '—',
                _estadoAlumnoLista(a)
            ];
        });

        doc.autoTable({
            startY: 40,
            head: [['#', 'Matrícula', 'Nombre', 'Grupo', 'Periodo', 'Estado']],
            body,
            theme: 'grid',
            styles: { fontSize: 8.5, cellPadding: 1.8 },
            headStyles: { fillColor: [33, 89, 106], textColor: 255, halign: 'center' },
            columnStyles: {
                0: { halign: 'center', cellWidth: 9 },
                1: { halign: 'center', cellWidth: 25 },
                3: { halign: 'center', cellWidth: 28 },
                4: { halign: 'center', cellWidth: 16 },
                5: { halign: 'center', cellWidth: 20 }
            },
            didParseCell: data => {
                if (data.section === 'body' && data.column.index === 5 && data.cell.raw === 'Inactivo') {
                    data.cell.styles.textColor = [198, 40, 40];
                }
            },
            didDrawPage: () => {
                const n = doc.internal.getNumberOfPages();
                doc.setFontSize(8);
                doc.setTextColor(150);
                doc.text(`Página ${n}`, ancho - 15, doc.internal.pageSize.getHeight() - 8, { align: 'right' });
                doc.setTextColor(0);
            }
        });

        const sufijo = { activos: 'Activos', inactivos: 'Inactivos', todos: 'Todos' }[tipo] || 'Todos';
        doc.save(`Lista_Alumnos_${sufijo}_${(usuarioActual.carreraId || '').replace(/\s+/g, '_')}.pdf`);
    } catch (e) {
        console.error('Error al generar lista PDF:', e);
        alert('Error al generar el PDF');
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = textoOriginal; }
    }
}

// ===== verDetalleHistorial =====
async function verDetalleHistorial(alumnoId, nombreAlumno) {
    try {
        // Cargar usuario, calificaciones actuales e historial en paralelo
        const [aDocSnap, calSnap, histSnap] = await Promise.all([
            db.collection('usuarios').doc(alumnoId).get(),
            db.collection('calificaciones').where('alumnoId', '==', alumnoId).get(),
            db.collection('historialCalificaciones').where('alumnoId', '==', alumnoId).get()
        ]);

        if (calSnap.empty && histSnap.empty) {
            alert('Este alumno no tiene calificaciones registradas');
            return;
        }

        let tieneExamenFinalHistorial = false;
        if (aDocSnap.exists && aDocSnap.data().carreraId) {
            try { tieneExamenFinalHistorial = await obtenerTieneExamenFinal(aDocSnap.data().carreraId); } catch (_) {}
        }

        // Key: `${materiaId}_${periodoAcademico || '_actual'}`
        // historialCalificaciones (periodos cerrados) tiene prioridad sobre calificaciones activas
        const materiasMap = {};

        const procesarDoc = (cal, esCerrado) => {
            const periodoAcad = cal.periodoAcademico || null;
            const key = `${cal.materiaId}_${periodoAcad || '_actual'}`;

            // No pisar historial cerrado con el doc activo del mismo periodo
            if (materiasMap[key]?._cerrado && !esCerrado) return;

            // Doc activo sin ningún dato real → ignorar (periodo nuevo sin calificaciones aún)
            if (!esCerrado) {
                const tieneDatos =
                    cal.parciales?.parcial1 != null ||
                    cal.parciales?.parcial2 != null ||
                    cal.parciales?.parcial3 != null ||
                    cal.promedio != null || cal.ets != null || cal.extraordinario != null;
                if (!tieneDatos) return;
            }

            materiasMap[key] = {
                materiaNombre: cal.materiaNombre || 'Sin nombre',
                materiaCodigo: cal.materiaCodigo || '',
                materiaId: cal.materiaId,
                periodoDisplay: periodoAcad || 'Actual',
                periodoSort: periodoAcad || 'zzzz',
                parcial1: cal.parciales?.parcial1 ?? null,
                parcial2: cal.parciales?.parcial2 ?? null,
                parcial3: cal.parciales?.parcial3 ?? null,
                promedio: cal.promedio ?? null,
                ets: cal.ets ?? null,
                extraordinario: cal.extraordinario ?? null,
                acreditacion: cal.acreditacion || null,
                _cerrado: esCerrado
            };
        };

        // Primero historial (periodos cerrados, datos fiables), luego activos
        histSnap.forEach(doc => procesarDoc(doc.data(), true));
        calSnap.forEach(doc => procesarDoc(doc.data(), false));

        const entries = Object.values(materiasMap);
        if (!entries.length) {
            alert('Este alumno no tiene calificaciones con datos registrados');
            return;
        }

        // Ordenar: ciclo desc, luego nombre
        entries.sort((a, b) => {
            if (a.periodoSort !== b.periodoSort) return b.periodoSort.localeCompare(a.periodoSort);
            return a.materiaNombre.localeCompare(b.materiaNombre, 'es');
        });

        const nombreSeguro = nombreAlumno.replace(/'/g, "\\'");
        const fmtParcial = v => (v === null || v === undefined) ? '-' : String(v);
        const getColor = val => {
            if (val === 'NP' || val === '-' || val === null) return '#dc3545';
            const n = parseFloat(val);
            if (isNaN(n)) return '#000';
            return n < 6 ? '#dc3545' : n >= 8 ? '#4caf50' : '#000';
        };

        let filas = '';
        entries.forEach(m => {
            const toNum = v => (v !== null && v !== undefined && v !== 'NP') ? parseFloat(v) : (v === 'NP' ? 'NP' : null);
            const p1Num = toNum(m.parcial1), p2Num = toNum(m.parcial2), p3Num = toNum(m.parcial3);

            // Calificación efectiva: ETS > Extra > calculada desde parciales > promedio guardado
            let calDisplay = '-', colorCal = '#667eea';
            if (m.ets != null) {
                calDisplay = String(redondearCalificacion(m.ets));
                colorCal = parseFloat(calDisplay) >= 6 ? '#4caf50' : '#dc3545';
            } else if (m.extraordinario != null) {
                calDisplay = String(redondearCalificacion(m.extraordinario));
                colorCal = parseFloat(calDisplay) >= 6 ? '#4caf50' : '#dc3545';
            } else {
                const calNum = calcularCalificacion(p1Num, p2Num, p3Num, tieneExamenFinalHistorial);
                if (calNum === 'NP') { calDisplay = 'NP'; colorCal = '#dc3545'; }
                else if (calNum !== null) {
                    calDisplay = String(redondearCalificacion(calNum));
                    colorCal = parseFloat(calDisplay) < 6 ? '#dc3545' : parseFloat(calDisplay) >= 8 ? '#4caf50' : '#667eea';
                } else if (m.promedio !== null && m.promedio !== undefined) {
                    // Fallback: promedio guardado directamente (Boleta Global o sin parciales)
                    calDisplay = m.promedio === 'NP' ? 'NP' : String(redondearCalificacion(m.promedio));
                    colorCal = calDisplay === 'NP' ? '#dc3545' : parseFloat(calDisplay) < 6 ? '#dc3545' : '#667eea';
                }
            }

            // Columna Extra/ETS con chip de tipo acreditación
            let extraDisplay = '-';
            let acrChip = '';
            if (m.acreditacion && m.acreditacion !== 'ORD' && m.acreditacion !== 'ORD2') {
                const cols = { ETS: '#1565c0', EXT: '#e65100', REC: '#7b1fa2', EQUI: '#00695c', FINAL: '#006064' };
                const col = cols[m.acreditacion] || '#555';
                acrChip = `<span style="background:${col};color:white;padding:1px 6px;border-radius:8px;font-size:0.7rem;font-weight:700;display:inline-block;margin-bottom:2px;">${m.acreditacion}</span><br>`;
            }
            if (m.ets != null) extraDisplay = String(redondearCalificacion(m.ets));
            else if (m.extraordinario != null) extraDisplay = String(redondearCalificacion(m.extraordinario));

            filas += `
        <tr style="border-bottom: 1px solid #eee;">
          <td style="padding: 10px; border: 1px solid #ddd;">
            <strong>${m.materiaNombre}</strong>
            <br><small style="color: #666;">${m.materiaCodigo}</small>
          </td>
          <td style="padding: 10px; border: 1px solid #ddd; text-align: center; font-size:0.88rem; color:#555;">${m.periodoDisplay}</td>
          <td style="padding: 10px; border: 1px solid #ddd; text-align: center; font-weight: bold; color: ${getColor(fmtParcial(m.parcial1))};">${fmtParcial(m.parcial1)}</td>
          <td style="padding: 10px; border: 1px solid #ddd; text-align: center; font-weight: bold; color: ${getColor(fmtParcial(m.parcial2))};">${fmtParcial(m.parcial2)}</td>
          <td style="padding: 10px; border: 1px solid #ddd; text-align: center; font-weight: bold; color: ${getColor(fmtParcial(m.parcial3))};">${fmtParcial(m.parcial3)}</td>
          <td style="padding: 10px; border: 1px solid #ddd; text-align: center; font-weight: bold; font-size: 1.1rem; background: #f8f9fa; color: ${colorCal};">${calDisplay}</td>
          <td style="padding: 10px; border: 1px solid #ddd; text-align: center; font-weight: bold; color: #555;">${acrChip}${extraDisplay}</td>
        </tr>`;
        });

        const html = `
      <div style="background: white; padding: 30px; border-radius: 15px; max-width: 1000px; margin: 20px auto; max-height: 85vh; overflow-y: auto;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; padding-bottom: 15px; border-bottom: 2px solid #e0e0e0;">
          <h3 style="margin: 0; color: #6A2135;">Historial Academico: ${nombreAlumno}</h3>
          <div style="display:flex; gap:8px;">
            <button onclick="descargarHistorialAlumnoPDF('${alumnoId}', '${nombreSeguro}');"
                    style="background: #6c757d; color: white; border: none; padding: 10px 20px; border-radius: 8px; cursor: pointer; font-weight: 600;">
              Historial Académico
            </button>
            <button onclick="descargarInformeCalificacionesPDF('${alumnoId}', '${nombreSeguro}');"
                    style="background: #6A2135; color: white; border: none; padding: 10px 20px; border-radius: 8px; cursor: pointer; font-weight: 600;">
              Informe de Calificaciones
            </button>
          </div>
        </div>
        <div style="overflow-x: auto;">
          <table style="width: 100%; border-collapse: collapse;">
            <thead>
              <tr style="background: #667eea; color: white;">
                <th style="padding: 12px; border: 1px solid #ddd;">Materia</th>
                <th style="padding: 12px; border: 1px solid #ddd;">Ciclo</th>
                <th style="padding: 12px; border: 1px solid #ddd;">Parcial 1</th>
                <th style="padding: 12px; border: 1px solid #ddd;">Parcial 2</th>
                <th style="padding: 12px; border: 1px solid #ddd;">${tieneExamenFinalHistorial ? 'Examen Final' : 'Parcial 3'}</th>
                <th style="padding: 12px; border: 1px solid #ddd;">Calificación</th>
                <th style="padding: 12px; border: 1px solid #ddd;">Extra. / ETS</th>
              </tr>
            </thead>
            <tbody>${filas}</tbody>
          </table>
        </div>
        <div style="margin-top: 20px;">
          <button onclick="mostrarHistorialAlumnos()" style="width: 100%; padding: 12px; background: #667eea; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
            Volver
          </button>
        </div>
      </div>`;

        document.getElementById('contenidoModal').innerHTML = html;

    } catch (error) {
        console.error('Error:', error);
        alert('Error al cargar detalle del historial: ' + error.message);
    }
}

console.log('Funcion verDetalleHistorial corregida cargada');

// ===== Descargar PDF del historial del alumno =====
//muda a HistorialAlumnoPDF:js
///////////////////////////////

// ===== CARGAR GRUPOS EN SELECTORES =====
async function cargarGruposEnSelector(selectId) {
    try {
        const select = document.getElementById(selectId);
        if (!select) return;

        select.innerHTML = '<option value="">Cargando...</option>';

        const snapshot = await db.collection('grupos')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('activo', '==', true)
            .get();

        // Ordenar en cliente
        const grupos = [];
        snapshot.forEach(doc => {
            grupos.push({
                id: doc.id,
                data: doc.data()
            });
        });
        grupos.sort((a, b) => (a.data.ordenamiento || 0) - (b.data.ordenamiento || 0));

        if (snapshot.empty) {
            select.innerHTML = '<option value="">No hay grupos disponibles</option>';
            return;
        }

        select.innerHTML = '<option value="">Seleccionar grupo...</option>';

        grupos.forEach(item => {
            const option = document.createElement('option');
            option.value = item.id;
            option.textContent = item.data.nombre;
            option.dataset.nombre = item.data.nombre;
            select.appendChild(option);
        });

    } catch (error) {
        console.error('Error al cargar grupos:', error);
        const select = document.getElementById(selectId);
        if (select) {
            select.innerHTML = '<option value="">Error al cargar grupos</option>';
        }
    }
}



// ===== ELIMINAR ALUMNO DESDE EDICIÓN =====

async function eliminarAlumnoDesdeEdicion(alumnoId) {
    const confirmacion1 = confirm(
        'ELIMINAR ALUMNO\n\n' +
        'ADVERTENCIA: Esta acción es PERMANENTE.\n\n' +
        'El alumno será eliminado pero sus calificaciones\n' +
        'se conservarán en el historial.\n\n' +
        '¿Continuar?'
    );

    if (!confirmacion1) return;

    const confirmacion2 = confirm('¿Estás seguro? Esta acción no se puede deshacer.');

    if (!confirmacion2) return;

    try {
        await db.collection('usuarios').doc(alumnoId).delete();
        alert('Alumno eliminado exitosamente');
        cerrarModal();
        cargarAlumnos();

    } catch (error) {
        console.error('Error:', error);
        alert('Error al eliminar alumno');
    }
}

// =====================================================
// MÓDULO HORARIOS — Cloudinary + Firestore
// =====================================================
const CLOUDINARY_CLOUD = 'diaki2vi2';
const CLOUDINARY_PRESET = 'ilb_horarios';

async function mostrarModalHorario() {
    document.getElementById('tituloModal').textContent = 'Horarios de Grupo';
    document.getElementById('contenidoModal').innerHTML = '<p style="text-align:center;color:#666;padding:20px;">Cargando grupos...</p>';
    document.getElementById('modalGenerico').style.display = 'flex';

    try {
        const snap = await db.collection('profesorMaterias')
            .where('carreraId', '==', usuarioActual.carreraId)
            .where('activa', '==', true)
            .get();

        const gruposMap = {};
        snap.forEach(doc => {
            const d = doc.data();
            if (d.codigoGrupo) gruposMap[d.codigoGrupo] = d.turnoNombre || '';
        });

        const grupos = Object.keys(gruposMap).sort();

        if (grupos.length === 0) {
            document.getElementById('contenidoModal').innerHTML =
                '<p style="color:#999;text-align:center;padding:20px;">No hay grupos activos en este periodo.</p>';
            return;
        }

        const horarioDocs = await Promise.all(
            grupos.map(cg => db.collection('horarios').doc(cg).get())
        );

        let html = '<div style="display:flex;flex-direction:column;gap:10px;padding:4px 0;">';
        grupos.forEach((cg, i) => {
            const doc = horarioDocs[i];
            const tieneHorario = doc.exists;
            const turno = gruposMap[cg] ? ` <small style="color:#888;">(${gruposMap[cg]})</small>` : '';
            const badge = tieneHorario
                ? '<span style="font-size:0.75rem;background:#e8f5e9;color:#388e3c;padding:2px 10px;border-radius:12px;margin-left:8px;">&#10003; Cargado</span>'
                : '<span style="font-size:0.75rem;background:#fff3e0;color:#e65100;padding:2px 10px;border-radius:12px;margin-left:8px;">Sin horario</span>';
            const btnVer = tieneHorario
                ? `<button onclick="verHorarioCoord('${doc.data().url}')" style="background:#1976d2;color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">Ver</button>`
                : '';
            const btnBorrar = tieneHorario
                ? `<button onclick="borrarHorarioGrupo('${cg}')" style="background:#b71c1c;color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">Borrar</button>`
                : '';
            html += `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border:1px solid #e0e0e0;border-radius:8px;background:#fafafa;">
                <div><strong>${cg}</strong>${turno}${badge}</div>
                <div style="display:flex;gap:8px;">
                    ${btnVer}
                    <button onclick="subirHorarioGrupo('${cg}')" style="background:#6A2135;color:white;border:none;padding:6px 14px;border-radius:6px;cursor:pointer;font-size:0.85rem;">${tieneHorario ? 'Reemplazar' : 'Subir imagen'}</button>
                    ${btnBorrar}
                </div>
            </div>`;
        });
        html += '</div>';

        document.getElementById('contenidoModal').innerHTML = html;
    } catch (error) {
        console.error('Error al cargar grupos para horario:', error);
        document.getElementById('contenidoModal').innerHTML = '<p style="color:red;padding:20px;">Error al cargar grupos.</p>';
    }
}

function verHorarioCoord(url) {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.88);z-index:10000;display:flex;align-items:center;justify-content:center;cursor:zoom-out;';
    overlay.innerHTML = `<img src="${url}" style="max-width:95vw;max-height:92vh;border-radius:8px;box-shadow:0 4px 24px rgba(0,0,0,0.6);">
        <div style="position:absolute;top:16px;right:20px;color:white;font-size:1.5rem;cursor:pointer;" onclick="this.parentElement.remove()">&#x2715;</div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
}

async function subirHorarioGrupo(codigoGrupo) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;

        if (file.size > 5 * 1024 * 1024) {
            alert('La imagen es muy grande. Máximo 5 MB.');
            return;
        }

        try {
            document.getElementById('contenidoModal').innerHTML =
                `<div style="text-align:center;padding:40px;">
                    <div style="font-size:1.1rem;font-weight:600;margin-bottom:12px;">Subiendo horario del grupo ${codigoGrupo}...</div>
                    <div style="color:#666;font-size:0.9rem;">Por favor espera</div>
                </div>`;

            const formData = new FormData();
            formData.append('file', file);
            formData.append('upload_preset', CLOUDINARY_PRESET);
            formData.append('folder', 'ilb_horarios');

            const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/image/upload`, {
                method: 'POST',
                body: formData
            });

            if (!res.ok) throw new Error(`Cloudinary error ${res.status}`);
            const data = await res.json();

            await db.collection('horarios').doc(codigoGrupo).set({
                url: data.secure_url,
                codigoGrupo,
                carreraId: usuarioActual.carreraId,
                subidoPor: usuarioActual.uid,
                fechaSubida: firebase.firestore.FieldValue.serverTimestamp()
            });

            alert(`Horario del grupo ${codigoGrupo} guardado correctamente.`);
            mostrarModalHorario();
        } catch (error) {
            console.error('Error al subir horario:', error);
            alert('Error al subir el horario. Intenta de nuevo.');
            mostrarModalHorario();
        }
    };
    input.click();
}

async function borrarHorarioGrupo(codigoGrupo) {
    if (!confirm(`¿Borrar el horario del grupo ${codigoGrupo}?\nEl botón quedará deshabilitado para los alumnos.`)) return;
    try {
        await db.collection('horarios').doc(codigoGrupo).delete();
        mostrarModalHorario();
    } catch (error) {
        console.error('Error al borrar horario:', error);
        alert('Error al borrar el horario. Intenta de nuevo.');
    }
}

console.log('modules.js cargado');