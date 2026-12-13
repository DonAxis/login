// Instrumento de evaluación docente — versión 2 (24 preguntas, 4 áreas)
// Base: encuesta propuesta por la academia (P), con preguntas de la versión 1 (A)
// y dos nuevas (reglas de IA; explicar sin leer/dictar). Aprobada por el usuario 2026-12-11.
// Si se cambian, quitan o reordenan preguntas: subir "version" aquí Y
// VERSION_INSTRUMENTO / NUM_PREGUNTAS en _funciones/evaluacion-docente/index.js.
// (Las respuestas de otra versión quedan separadas: no se mezclan en los promedios.)
// 2026-12-13: sin "No aplica" (todas las preguntas aplican a cualquier materia) y
// redacción ajustada de 4, 11, 17 y 18 SIN subir versión (ya había 6 evaluaciones reales;
// con nueva versión quedarían fuera de los resultados). Los 0 viejos no cuentan en promedios.

const INSTRUMENTO = {
  version: 2,
  // Frecuencia: 5 = lo mejor. (El 0 = "No aplica" ya no se ofrece; los guardados no cuentan en promedios)
  escala: [
    { valor: 1, texto: 'Nunca' },
    { valor: 2, texto: 'Casi nunca' },
    { valor: 3, texto: 'A veces' },
    { valor: 4, texto: 'Casi siempre' },
    { valor: 5, texto: 'Siempre' }
  ],
  // icono: nombre de un dibujo de ICONOS en evaluacion.js (se anima en la pantalla de cada área)
  dimensiones: [
    {
      nombre: 'Responsabilidad y organización',
      icono: 'reloj',
      descripcion: 'Puntualidad, asistencia y orden en el curso.',
      preguntas: [
        'Cumple con el horario de clase (inicio y finalización) y asiste a sus clases.',          // 1  A1+A2
        'Planifica su tiempo de clase de forma eficaz.',                                           // 2  P7
        'Lee, revisa y califica los trabajos y tareas, tanto físicos como digitales.',             // 3  P3
        'Informa desde el primer ordinario el alcance de la materia y los trabajos o proyectos que se realizarán.' // 4 P17
      ]
    },
    {
      nombre: 'Enseñanza',
      icono: 'libro',
      descripcion: 'Cómo explica, qué sabe y qué herramientas usa.',
      preguntas: [
        'Se mantiene actualizado a nivel técnico.',                                                // 5  P4
        'Transmite el conocimiento con claridad y de manera didáctica, explicando el porqué o la finalidad del tema.', // 6 P5
        'Propone nuevas formas de trabajo para mejorar su enseñanza.',                             // 7  P8
        'Muestra la aplicación práctica del tema en la vida cotidiana o en algún empleo.',         // 8  P9
        'Te enseña a razonar y analizar dentro y fuera del contexto académico.',                   // 9  P12
        'Responde a tus dudas con paciencia, todas las veces que lo necesitas.',                   // 10 A8
        'Explica los temas con sus propias palabras.',                                            // 11 nueva
        'Hace uso de herramientas tecnológicas.',                                                  // 12 P2
        'Explica cuándo se permite usar inteligencia artificial en tareas y trabajos, y cómo usarla de forma responsable.' // 13 nueva (IA)
      ]
    },
    {
      nombre: 'Prácticas, evaluación y proyectos',
      icono: 'examen',
      descripcion: 'Prácticas, exámenes y acompañamiento en proyectos.',
      preguntas: [
        'Solicita prácticas congruentes con lo que explicó en clase.',                             // 14 P16
        'El nivel de los exámenes corresponde a lo visto en clase.',                               // 15 A14
        'Usa los resultados de los parciales para repasar los temas de bajo rendimiento.',         // 16 A16
        'Da seguimiento a los trabajos y proyectos, apoyándote en su desarrollo.',                 // 17 P18
        'Al revisar trabajos o proyectos, te explica qué corregir o cómo mejorar.'                 // 18 (antes P20)
      ]
    },
    {
      nombre: 'Motivación y ambiente',
      icono: 'foco',
      descripcion: 'Interés por aprender, participación y respeto.',
      preguntas: [
        'Participa con el grupo cuando la situación lo requiere.',                                 // 19 P1
        'Pide actividades que fomentan tu interés en el área de estudio.',                         // 20 P6
        'Provoca y motiva tu deseo de aprender.',                                                  // 21 P10
        'Hace interesante y dinámica la asignatura.',                                              // 22 P11
        'Recibe con apertura la opinión de los estudiantes.',                                      // 23 A19
        'Mantiene una actitud respetuosa hacia los estudiantes.'                                   // 24 A21
      ]
    }
  ],

  // Ejes de la gráfica de radar (coordinador, profesor, alumno).
  // Solo agrupa preguntas para mostrar resultados: NO cambia el cuestionario ni
  // los datos guardados, así que se puede reagrupar sin subir "version".
  // Números = posición de la pregunta (1–24, en el orden de arriba).
  ejesRadar: [
    { nombre: 'Puntualidad y organización', preguntas: [1, 2] },
    { nombre: 'Claridad al explicar',       preguntas: [6, 10, 11] },
    { nombre: 'Dominio y aplicación',       preguntas: [5, 7, 8, 9] },
    { nombre: 'Tecnología e IA',            preguntas: [12, 13] },
    { nombre: 'Prácticas y evaluación',     preguntas: [3, 14, 15, 16] },
    { nombre: 'Trabajos y proyectos',       preguntas: [4, 17, 18] },
    { nombre: 'Motivación',                 preguntas: [19, 20, 21, 22] },
    { nombre: 'Trato y apertura',           preguntas: [23, 24] }
  ]
};
