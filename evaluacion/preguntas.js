// Instrumento de evaluación docente — versión 1 (21 preguntas, 4 dimensiones)
// Si se cambian, quitan o reordenan preguntas: subir "version" aquí Y
// VERSION_INSTRUMENTO / NUM_PREGUNTAS en _funciones/evaluacion-docente/index.js.

const INSTRUMENTO = {
  version: 1,
  escala: [
    { valor: 1, texto: 'Totalmente en desacuerdo' },
    { valor: 2, texto: 'En desacuerdo' },
    { valor: 3, texto: 'Ni de acuerdo ni en desacuerdo' },
    { valor: 4, texto: 'De acuerdo' },
    { valor: 5, texto: 'Totalmente de acuerdo' }
  ],
  // icono: nombre de un dibujo de ICONOS en evaluacion.js
  // 0 = "No aplica" (se guarda como 0 y se excluye de los promedios)
  dimensiones: [
    {
      nombre: 'Responsabilidad',
      icono: 'reloj',
      descripcion: 'Puntualidad, asistencia y claridad sobre el programa.',
      preguntas: [
        'El docente cumplió con el horario de clase establecido (inicio y finalización).',
        'El docente asistió a todas las clases planificadas en el calendario académico.',
        'El docente presentó en tiempo y forma los resultados de las calificaciones de evaluaciones parciales y/o finales.',
        'El docente informó con claridad sobre el programa de la asignatura.',
        'El docente comunicó con claridad los criterios y forma de evaluación al inicio del periodo académico.',
        'El docente desarrolló todo el contenido descrito en el programa de su asignatura.'
      ]
    },
    {
      nombre: 'Didáctica',
      icono: 'libro',
      descripcion: 'Cómo explica, qué herramientas usa y cómo resuelve dudas.',
      preguntas: [
        'El docente utilizó tecnologías de la información adecuadas en clase (celular, aula virtual, sitios web, hojas de cálculo y similares).',
        'El docente respondió a las consultas con paciencia y en todas las ocasiones que necesité.',
        'El docente respondió con claridad y precisión a las consultas realizadas.',
        'El docente desarrolló los contenidos de la asignatura de manera equilibrada (teoría y práctica).',
        'El docente demostró conocimiento cabal de la asignatura.',
        'El docente explicó con claridad los contenidos usando ejemplos concretos y destacando temas importantes.',
        'El docente utilizó metodologías pertinentes que facilitaron el aprendizaje.'
      ]
    },
    {
      nombre: 'Evaluación',
      icono: 'examen',
      descripcion: 'Exámenes justos y retroalimentación.',
      preguntas: [
        'El nivel de las evaluaciones se ajusta de forma coherente al desarrollo de las clases.',
        'El tiempo asignado para las evaluaciones parciales y finales fue coherente con el nivel de exigencia del examen.',
        'Los resultados de las evaluaciones parciales fueron utilizados para retroalimentar temas de bajo rendimiento.'
      ]
    },
    {
      nombre: 'Promoción del Aprendizaje',
      icono: 'foco',
      descripcion: 'Participación, respeto e interés por la materia.',
      preguntas: [
        'El docente propició la participación de los estudiantes en clase (lluvia de ideas, preguntas, planteamiento de casos).',
        'El docente promovió el respeto, la armonía y la disciplina entre compañeros.',
        'El docente recibió con apertura la opinión de los estudiantes en relación con el aprendizaje propuesto en clase.',
        'El docente promovió el interés por la asignatura.',
        'El docente mantuvo una actitud respetuosa hacia los estudiantes.'
      ]
    }
  ],

  // Ejes para la gráfica de radar del panel del coordinador (fase 2).
  // Solo agrupa preguntas para mostrar resultados: NO cambia el cuestionario ni
  // los datos guardados (las 21 respuestas se guardan completas), así que se
  // puede reagrupar cuando se quiera sin subir "version".
  // Números = posición de la pregunta (1–21, en el orden de arriba).
  ejesRadar: [
    { nombre: 'Puntualidad y asistencia', preguntas: [1, 2] },
    { nombre: 'Claridad del programa',    preguntas: [4, 5, 6] },
    { nombre: 'Dominio y explicación',    preguntas: [11, 12] },
    { nombre: 'Métodos y recursos',       preguntas: [7, 10, 13] },
    { nombre: 'Atención a dudas',         preguntas: [8, 9] },
    { nombre: 'Evaluación justa',         preguntas: [3, 14, 15, 16] },
    { nombre: 'Participación e interés',  preguntas: [17, 20] },
    { nombre: 'Respeto y apertura',       preguntas: [18, 19, 21] }
  ]
};
