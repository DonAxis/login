# Ventanilla de evaluación docente (evaluacion-docente) — Pasos

## ¿Qué es?
La misma idea que `consultar-boleta`: un programa en las computadoras de Google que
recibe matrícula + correo, verifica al alumno y guarda su evaluación **sin su nombre ni matrícula**.
La página `ilbcontrol.mx/evaluacion/` no funciona (salvo en modo de prueba) hasta hacer estos pasos.

- **No cambia nada de lo actual.** La boleta, los paneles y la otra ventanilla siguen igual.
- **No hay que tocar las reglas de Firestore.** Las colecciones nuevas (`evaluacionesDocentes`,
  `evaluacionesHechas`) quedan cerradas por la regla general: solo el superadmin y esta ventanilla
  pueden verlas. (Para que los coordinadores vean resultados se abrirá lectura más adelante.)
- **Para deshacer:** Cloud Run → `evaluacion-docente` → Borrar.

## Costo
Igual que la otra ventanilla: nivel gratuito, esperado **$0**. Máximo 5 copias simultáneas.
Escrituras: 1 por materia evaluada + 1 marca por alumno (≈ 10 por alumno, una vez por ciclo).

## Antes: probar la página sin servidor
1. En la carpeta del proyecto: `python -m http.server 8000`
2. En el celular (misma red Wi-Fi) o en la computadora: `http://localhost:8000/evaluacion/?demo=1`
   (desde el celular usar la IP de la computadora en lugar de `localhost`).
3. Escribe cualquier dato. Usa profesores inventados y **no envía nada**.

## Paso 1 — Crear la función
Igual que los pasos 2 y 3 de `_funciones/PASOS.md`, con estos cambios:
- **Nombre del servicio:** `evaluacion-docente`
- **Región:** `northamerica-south1` · **Runtime:** Node.js 24 · **Permitir acceso público**
- Instancias mín. `0`, máx. `5`, memoria `256 MiB`

## Paso 2 — Pegar el código
1. `index.js` ← contenido de `_funciones/evaluacion-docente/index.js`
2. `package.json` ← contenido de `_funciones/evaluacion-docente/package.json`
3. **Punto de entrada:** `evaluacionDocente` (no `helloHttp`)
4. Guardar y volver a implementar (2–4 min).

> ✅ **Desplegada el 2026-12-09.** URL: `https://evaluacion-docente-1094486519116.northamerica-south1.run.app` · punto de entrada `evaluacionDocente`.
> En la consola de Cloud Run, al crear, dejar marcada la opción **Función** (editor intercalado) — si pide "URL de la imagen del contenedor" es que no está seleccionada.

## Paso 3 — Revisar la URL
Debe ser `https://evaluacion-docente-1094486519116.northamerica-south1.run.app`.
Si Google da otra distinta, avísame: hay que cambiarla en `evaluacion/evaluacion.js`
(`URL_EVALUACION`) y en `evaluacion/index.html` (`preconnect`).

## Paso 4 — Probar con un alumno real
1. Abre `http://localhost:8000/evaluacion/` (sin `?demo=1`) con matrícula y correo de prueba.
2. Debe mostrar sus profesores. Contesta y envía.
3. En la consola de Firebase → Firestore: aparecen docs en `evaluacionesDocentes` (sin alumno)
   y uno en `evaluacionesHechas` con id `{alumnoId}_{ciclo}`.
4. Vuelve a entrar con el mismo alumno: debe decir "Ya evaluaste este ciclo".
5. Para repetir la prueba con ese alumno: borra su doc en `evaluacionesHechas` y los docs de prueba
   en `evaluacionesDocentes`.
