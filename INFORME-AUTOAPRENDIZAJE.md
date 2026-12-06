# AuditIA: informe de la corrección del autoaprendizaje, la seguridad y la persistencia

Fecha: 1/12/2026 (actualizado el mismo día con login propio). Base: `auditia-aprendizaje.zip` (incluye login, roles y enmascarado de datos). Gemini sigue siendo el motor de IA. No se quitaron formularios, criterios PEC, glosario, promociones, rankings, reportes ni el motor autónomo.

## 0000. Actualización del 5/12/2026: la IA toma el criterio de Calidad apenas se sube la planilla

Pedido: "no está funcionando bien la asimilación de casos con auditoría humana, hay mucha descalibración".

**Por qué no asimilaba.** La calibración anterior compara IA contra Calidad en el mismo chat. Para eso cada fila de la planilla tiene que procesarse: traer el chat de Botmaker y auditarlo con Gemini. Sin BOTMAKER_ACCESS_TOKEN (o una columna "Chat") las filas quedan pendientes y la IA no recibe nada de lo que decidió Calidad.

**Qué dice `casos.xlsx` (84 auditorías de Calidad):**
- 62 % de los chats no tiene ningún error; el promedio es 0,68 errores por chat.
- 15 de los 22 criterios no se marcaron nunca (Saludo, Resumen, Despedida, Cordialidad, Predisposición, sistemas, etc.). Manejo de transacción y Plazos, una vez cada uno.
- Lo que Calidad sí marca: Resolución PEC 21 %, Gestión de retención 15 %, SLA 12 % (demoras de 5 a 18 min en la primera respuesta), Ortografía 8 %, Información de producto 8 %.
- La Resolución PEC casi siempre es consecuencia de otra falla: en 12 de 18 casos también marcó Gestión de retención ("saltea herramienta obligatoria", "herramienta no autorizada") y en 7 Información de producto.

**Qué se cambió:**
1. **Perfil de Calidad** (`src/learning/humanProfile.ts`). Sale solo de las decisiones de Calidad, así que se usa apenas se sube la planilla, sin Botmaker ni Gemini. En cada auditoría la IA recibe:
   - la tasa de error por criterio y los motivos que escribió Calidad (con datos personales enmascarados y sin observaciones cortadas como "info p");
   - la lista de criterios que Calidad casi nunca marca, con la indicación de marcarlos solo ante una falla evidente, citada y con confianza alta (a los criterios PEC no se les pide ser más permisiva);
   - que la Resolución PEC suele venir de una falla de fondo en retención, producto o plazos, y que debe nombrarla.
2. **Ajuste al criterio de Calidad.** En criterios **no PEC** que Calidad marca menos del 2 % (con 20 auditorías o más), si la IA marca error sin evidencia firme (confianza no alta, cita que no aparece en el chat o sin cita), queda "Correcto" con advertencia sin descuento. Se avisa en "Conviene que una persona revise" con el motivo. Si la IA cita el chat con confianza alta, se respeta. Los PEC no se tocan nunca. Se apaga con `LEARNING_HUMAN_PRIOR=false`.
3. **Panel.** Autoalimentación IA → "Cómo audita Calidad": tasa y motivos por criterio. Ruta `GET /api/learning/human-profile` (permiso auditar).
4. Para medir honestamente, el perfil no usa los casos del grupo de prueba y no cuenta dos veces una fila que ya se convirtió en caso.

**Pruebas:** 75 de 75 pasan (4 nuevas: cálculo, texto para la IA sin datos personales, ajuste que nunca toca PEC ni errores con evidencia firme, y la ruta con PostgreSQL real). `tsc` limpio y build OK. Se revisó el panel con `casos.xlsx` en una base de prueba (que luego se borró).

**Sin probar:** cuánto mejora el acuerdo con Calidad usando Gemini real. Para medirlo hacen falta GEMINI_API_KEY y los chats (Botmaker o columna "Chat"), y después correr el banco de pruebas. El texto que recibe la IA con `casos.xlsx` se generó y revisó, pero no se envió a Gemini.

## 000. Actualización del 2/12/2026 (tarde): importar auditorías de Calidad desde Excel

Pedido: "¿existe una forma de que yo suba un Excel y se retroalimente con los links y auditorías?". Ahora sí.

**Dónde:** Autoalimentación IA → "Importar auditorías de Calidad (Excel)". Requiere el permiso de entrenar (supervisor, admin o super root). Los auditores ven el estado, pero no suben.

**Qué planilla acepta:** la de respuestas del formulario de Calidad, tal cual (se probó con `casos.xlsx`).
- Formatos: `.xlsx` o `.csv`, hasta 15 MB.
- Columnas de cabecera: operador, fecha, hora, link de Botmaker, canal, motivo, auditor y DNI.
- Para cada uno de los 22 criterios, el resultado y su observación.
- Tolera tildes, mayúsculas y encabezados con saltos de línea.
- Columna opcional **"Chat"** con el texto de la conversación: si está, no hace falta Botmaker.

**Qué pasa al subirla:**
1. Se lee y se valida cada fila. Nada se descarta en silencio. El reporte muestra:
   - Cuántas filas se importaron.
   - Qué filas se rechazaron y por qué (sin link, link inválido o repetido, sin ningún criterio válido).
   - Los valores que no se entendieron (por ejemplo "Regular", o "Incorrecto" en SLA sin decir qué tiempo falló).
   - Las columnas que no se usaron y los criterios que faltan.
   - Las filas ya importadas antes, porque el link no se repite.
2. Las filas quedan **pendientes**. Con "Procesar 20 pendientes", por cada fila:
   - Se trae el chat: de la columna "Chat" o de Botmaker por el link.
   - La IA lo audita.
   - Se crea el caso **IA vs. Calidad**. Eso alimenta enseguida la **calibración** y el **banco de pruebas** (alrededor del 20 % de los casos va al grupo de prueba).
   - Cada criterio donde la IA no coincidió con Calidad queda como corrección **pendiente de aprobación**. Su justificación es la observación de Calidad, o una nota si no había observación.
3. Lo que falla queda marcado ("sin chat" o "error", con el motivo) y se puede reintentar.

**Con `casos.xlsx`:**
- Se importan **84 de 85 filas**. La fila 38 repite el link de la fila 36.
- 18 auditorías tienen PEC.
- Errores que marcó Calidad: 18 en Resolución, 13 en Gestión de retención, 10 en SLA de primera respuesta, 7 en Ortografía, 7 en Información de producto, 1 en Plazos y facturación y 1 en Manejo de transacción.
- La planilla no trae el texto del chat, solo el link: **para procesarlas hacen falta Botmaker (`BOTMAKER_ACCESS_TOKEN`) y Gemini configurados**.

**Datos personales:**
- La planilla tiene DNI y mails. En la lista se muestra el DNI enmascarado, y el texto del chat no se devuelve.
- El chat se enmascara antes de ir a la IA, como en cualquier auditoría.
- `*.xlsx` y `*.csv` siguen en `.gitignore`. La planilla de ejemplo no está en el zip.

**Costo:** cada fila procesada es una auditoría de IA. Por eso se procesa de a 20.

**Pruebas:** `npm test` da **71 de 71**:
- 6 de lectura y validación con planillas sintéticas en .xlsx y .csv.
- 4 por HTTP con Postgres real: permisos, rechazos, links ya importados, "sin chat" sin gastar IA, uso del link y la metadata, y caso IA vs. Calidad con correcciones pendientes que ya aparecen en la calibración.
- En esas 4, la IA es un doble de prueba, porque acá no hay Gemini.

También se subió `casos.xlsx` por la pantalla real, contra el servidor compilado: 84 de 85 filas importadas, con el reporte correcto. Esas filas se borraron después de la base de prueba.

**Sin probar:** traer el chat desde Botmaker por el link y auditarlo con Gemini real, porque este entorno no tiene ni Botmaker ni Gemini.

## 00. Actualización del 2/12/2026: auditoría más cercana a la de un auditor humano

Pedido: "seguí mejorando la IA para afinar la auditoría a lo más cercano a un ser humano". Gemini sigue siendo el motor y las reglas oficiales (glosario, PEC, pesos) no cambiaron. **Todavía no hay medición con Gemini real** (este entorno no tiene `GEMINI_API_KEY`), así que no se puede afirmar cuánto mejoró: los cambios están pensados para medirse con el banco de pruebas.

**1. Método de decisión de auditor humano (prompt).** La IA ahora sigue estos pasos:
- Lee el chat completo antes de evaluar.
- Ubica la evidencia antes de decidir cada criterio.
- Sin evidencia concreta de una falla, el criterio es "Correcto".
- Juzga el fondo y no la letra.
- Si duda, elige el estado que puede sostener con una cita.
- Mantiene coherentes la observación y el estado.

**2. Evidencia y confianza por criterio.** Para cada uno de los 22 criterios, la IA devuelve además:
- `evidencia`: la frase exacta del chat entre comillas, o "OMISIÓN: …" si el error es algo que el operador no hizo.
- `confianza`: alta, media o baja.

**3. Control de evidencia sin IA** (`src/utils/evidenceCheck.ts`). El servidor verifica que cada cita exista de verdad en el chat. Tolera tildes, mayúsculas, puntuación y alguna palabra cambiada. Así detecta cuando la IA marca un error con una frase que nadie escribió.

**4. "Conviene que una persona revise".** Al terminar la auditoría aparece un aviso con los criterios dudosos y el motivo de cada uno:
- Error con una cita que no está en el chat.
- Error sin evidencia.
- Confianza baja en un error o en un PEC.
- La observación dice una cosa y el estado otra.
- Un error en un criterio donde Calidad suele anular a la IA.
- Un PEC dado por bueno en un criterio donde la IA suele dejar pasar errores.

**No cambia el puntaje**: decide la persona. Si corrige, lo envía con "Entrenar IA con este chat" y la IA aprende de eso.

**5. Calibración por criterio contra Calidad** (`src/learning/calibration.ts`). Con las auditorías que Calidad ya revisó, se mide en cada criterio si la IA es **más estricta** que Calidad (marca errores que Calidad anula) o **más permisiva** (no ve errores que Calidad marca). Los criterios con sesgo se le avisan a la IA en cada auditoría, por ejemplo: "en Saludo inicial Calidad anuló 4 de tus 5 errores: exigí una cita concreta". Funciona así:
- Usa solo el grupo de entrenamiento, para que el banco de pruebas mida si sirve.
- Necesita 8 casos por criterio y un sesgo de 30 % o más.
- Se ve en Autoalimentación IA, en la tabla "Calibración".
- Se apaga con `LEARNING_CALIBRATION=false`.

**6. Banco de pruebas con medidas de "cercanía al humano".**
- Kappa de Cohen: el acuerdo con Calidad corregido por azar, donde 1 es idéntico. Se calcula en total y por criterio.
- Utilidad de las alertas de revisión: qué porcentaje de las alertas señalaba un desacuerdo real, y qué porcentaje de los desacuerdos quedó cubierto.

**7. `npm run check:gemini`** ahora muestra cuántas citas se verificaron, cuántas no aparecen en el chat y los puntos para revisión.

**Pruebas:** `npm test` da **61 de 61** (10 nuevas en `tests/calibration.test.ts`, más la calibración en la prueba con el servidor real). Cubren:
- El kappa contra un ejemplo de manual.
- La detección de sesgo estricto y permisivo, y que ignora el grupo de prueba.
- Que con pocos datos no opina.
- Citas literales, casi literales e inventadas.
- Cada motivo de revisión.
- La métrica de utilidad de las alertas.
- Que el aviso se arma antes de las reglas oficiales y no toca el puntaje.

Además: `tsc` y build limpios, y la tabla de calibración revisada en el navegador (escritorio y celular, sin scroll horizontal).

**Sin probar:**
- La respuesta real de Gemini a las nuevas instrucciones: si devuelve bien `evidencia` y `confianza`, y si eso sube el acuerdo con Calidad.
- El aviso de revisión en la pantalla de resultado, que solo aparece tras una auditoría real con IA.

**Cómo medirlo:** cargar auditorías revisadas por Calidad (al menos unas 10 en el grupo de prueba) y correr `npm run check:gemini -- --bench` o "Correr prueba". Se comparan la IA original y la IA con aprendizajes y calibración: hay que mirar el kappa, los falsos positivos y negativos, y la utilidad de las alertas.

## 0. Actualización del 1/12/2026: login propio, super root y pendientes resueltos

**Qué cambió en esta entrega** (sobre `auditia-integral.zip`):

- **Se sacó el login con Google/Firebase.** Ahora se entra con **usuario y contraseña** propios de AuditIA. Se borraron `src/lib/firebase.ts`, `src/lib/firebase-admin.ts`, `firebase-applet-config.json` y las dependencias `firebase` y `firebase-admin`.
- **Super root.** Al arrancar, el servidor crea el usuario `root` (o el nombre de `SUPERADMIN_USERNAME`) con la contraseña de `SUPERADMIN_INITIAL_PASSWORD`. Si no se define, genera una y la muestra **una sola vez** en el log del servidor. En el primer ingreso AuditIA obliga a cambiarla. Los reinicios no la vuelven a pisar. Si se pierde: `SUPERADMIN_INITIAL_PASSWORD='...' npm run root:reset`.
- **Alta de usuarios desde adentro** (pestaña "Usuarios"): usuario, nombre, rol y contraseña temporal (si se deja vacía, se genera una y se muestra una vez para entregarla). Cada persona la cambia en su primer ingreso. También: cambiar rol, activar/desactivar, **restablecer contraseña** (botón de llave) y borrar. Se mantienen las reglas: el superusuario no se asigna desde la pantalla, y un administrador no puede tocar a otros administradores ni al root.
- **Cómo se protege:**
  - Contraseñas con scrypt (sal propia por usuario). Nunca se guardan ni se devuelven en claro.
  - Sesión en una cookie HttpOnly, SameSite=Strict, y Secure en producción. En Postgres (tabla `app_sessions`) se guarda solo el hash del token, así que las sesiones sobreviven a un reinicio.
  - Todo pedido que modifica algo exige el encabezado `x-auditia: 1` (protección CSRF).
  - Bloqueo de la cuenta por 15 minutos tras 5 intentos fallidos, y límite de intentos por IP.
  - Mínimo 10 caracteres, sin incluir el nombre de usuario.
  - Cambiar la contraseña cierra las otras sesiones. Restablecerla o desactivar al usuario lo saca en el acto.
  - Botón de llave en la barra superior para cambiar la propia contraseña.
- **Migración desde Google:** los usuarios cargados antes (por mail) quedan en la tabla, pero **sin contraseña**. El root les da una con "Restablecer contraseña" y entran con su mail como usuario. Sus auditorías, ejemplos y respaldos guardados con la cuenta de Google pasan solos a su usuario nuevo la primera vez que entra, siempre que el usuario sea el mismo mail (probado en E2E 7).
- **Pendientes del informe anterior que se resolvieron:**
  - `npm test` **se niega a correr** si `SQL_DB_NAME` no contiene "test". Así no puede borrar datos reales por error (probado: con `auditia_ui` corta antes de tocar nada).
  - **Prueba de punta a punta con el servidor real** (`tests/e2e.test.ts`): levanta `server.ts` en otro proceso con `NODE_ENV=production`, hace login real y usa permisos reales por HTTP. Además lo **apaga y lo vuelve a levantar** de verdad: usuarios, sesiones y aprendizajes siguen ahí.
  - Login real probado de punta a punta (ya no hay Google que no se pudiera probar).
  - Pantallas probadas con sesión iniciada en un navegador headless: login, cambio obligatorio, alta de usuario con contraseña temporal y cambio de contraseña. Sin errores de consola (salvo los 401 esperados antes de entrar) y sin scroll horizontal en celular. En la pestaña Usuarios había un desborde horizontal en celular que venía de antes; se corrigió.
  - `PORT` ahora se lee del entorno (antes estaba fijo en 3000).
  - **Chequeo con Gemini en un comando:** `npm run check:gemini` (ver sección 8).
- **Archivos.**
  - Nuevos: `src/auth/password.ts`, `src/components/LoginScreen.tsx`, `scripts/reset-root.ts`, `scripts/check-gemini.mjs` y `tests/e2e.test.ts`.
  - Reescritos: `src/middleware/auth.ts`, `src/contexts/AuthContext.tsx`, `src/lib/apiFetch.ts` y `src/db/appUsers.ts`.
  - Modificados: `server.ts` (rutas `/api/auth/*`, restablecer contraseña, alta con contraseña, `PORT`, super root al arrancar), `src/App.tsx` (pantallas de acceso y botón de cambio de contraseña), `src/components/UserManagementPanel.tsx`, `src/db/schema.ts`, `src/db/users.ts` (migración de datos de Google), `src/auth/roles.ts`, `tests/helpers.ts`, `tests/api.test.ts`, `tests/permissions.test.ts`, `scripts/check-sensitive.mjs`, `.env.example` y `package.json`.
- **Base de datos.** Se agregan a `app_users` las columnas `password_hash`, `must_change_password`, `failed_attempts` y `locked_until`, y se crea la tabla `app_sessions`. Todo con `IF NOT EXISTS` al arrancar, sin borrar nada.
- **Lo que sigue sin poder probarse acá:** la auditoría real con Gemini y el banco de pruebas con resultados, porque este entorno no tiene `GEMINI_API_KEY`. El comando `check:gemini` se probó contra el servidor real: inicia sesión, detecta que no hay proveedor configurado y lo informa sin inventar resultados.

## 1. Problemas encontrados

**Autoaprendizaje**
1. La IA aprendía de sus propias respuestas. "Entrenar IA con este chat" guardaba las fortalezas y debilidades que había escrito la propia IA. Además, las "lecciones" del backup se obtenían de auditorías hechas por la IA y se inyectaban en cada auditoría como si fueran conocimiento validado.
2. No había aprobación. Cualquier caso guardado se usaba enseguida y no quedaba registro de quién lo cargó.
3. El aprendizaje era por caso, no por criterio. Una corrección de "Precio de producto" viajaba mezclada con el resto del chat.
4. Los casos se guardaban en el navegador (localStorage, con tope de 60), en un archivo `data/training_examples.json` que se pierde en cada despliegue y en una tabla por usuario. Al prompt llegaban los 10 más recientes, aunque no tuvieran relación con el chat.
5. No había forma de medir si la IA coincidía con Calidad ni si mejoraba.

**Seguridad (revisión de las 50 rutas /api)**
6. `GET /api/training-examples` y `GET /api/knowledge-backup` los podía leer cualquier usuario, incluso "Solo lectura". Ambos contienen chats.
7. `PUT /api/db/settings` y `POST /api/db/bootstrap` estaban abiertos a cualquier rol y **pisaban la configuración global del motor autónomo** (glosario, promociones, rigidez, presupuesto). Bastaba con que un lector iniciara sesión.
8. `bootstrap` además dejaba que cualquier rol escribiera casos de entrenamiento y backups.
9. Al auditar, el navegador podía mandar su propio glosario, sus promociones y sus reglas de rigidez, y el servidor los aceptaba. Un auditor podía cambiar así las reglas oficiales. También podía inyectar "ejemplos de entrenamiento" propios.
10. El servidor **publicaba sin login** la carpeta `public/assets/aistudio/`, que tenía las planillas de promociones y capturas de chats reales, una de ellas con un DNI visible.
11. Los errores 500 devolvían el mensaje interno del servidor.
12. El `.gitignore` no excluía PDF, CSV, capturas, backups, `data/` ni `.aistudio/`. Los datos de demostración del código tenían DNIs con formato real.

## 2. Archivos modificados

**Nuevos**
- `src/db/learningStore.ts`: base de aprendizajes en Postgres.
- `server/learningRoutes.ts`: API `/api/learning/*`.
- `src/learning/features.ts`, `retrieval.ts`, `stats.ts`, `evalMetrics.ts`, `types.ts`: similitud, recuperación por criterio, errores repetidos y métricas.
- `src/middleware/routePermissions.ts`: permisos por ruta.
- `src/utils/officialRules.ts`: reglas oficiales y PEC aplicadas al final.
- `src/components/LearningGovernancePanel.tsx` y `src/components/LearningSubmitDialog.tsx`.
- `scripts/check-sensitive.mjs`: control antes de publicar.
- `tests/*.test.ts`: 42 pruebas.

**Modificados**
- `server.ts`, `src/App.tsx`, `src/components/SelfTrainingPanel.tsx`, `src/utils/trainingExamples.ts`, `src/utils/learningFeedback.ts`, `src/types.ts`, `src/db/schema.ts`, `src/db/repository.ts`.
- Datos de demostración con DNI en `App.tsx`, `AutonomousEnginePanel.tsx`, `SystemIntegrationsPanel.tsx`, `PerformanceTrendChart.tsx`, `ExecutiveMonthlyReport.tsx` y `auditStorage.ts`.
- `.gitignore`, `.env.example`, `package.json` (nuevos scripts `test` y `check:publish`).

**Movidos**
- `public/assets/aistudio/*` → `datos-reales/aistudio-assets/`. Ya no se publica y está excluido de git. La app no lo usaba.

**Borrado**
- `LearningMetricsCard.tsx`, del paso anterior. Medía con los mismos casos con los que entrenaba; ahora lo reemplaza el banco de pruebas.

## 3. Funcionalidades implementadas

- **Respuesta original de la IA guardada en el servidor.** Cada auditoría guarda en Postgres lo que devolvió la IA (estados antes y después de las reglas oficiales, observaciones, puntaje, PEC y dictamen) y recibe un `auditRef`. La comparación con la corrección humana se hace contra ese dato, no contra lo que mande el navegador.
- **Corrección por criterio.** "Entrenar IA con este chat" abre un formulario con cada criterio que el auditor cambió. Para cada uno pide justificación (obligatoria), evidencia del chat, regla del glosario y si es una excepción autorizada. Cada criterio corregido se guarda como un **aprendizaje independiente**. Aprobar, editar o revertir uno no toca a los demás.
- **Tipos de resultado.** Correcto, Incorrecto, No aplica, Error crítico y Excepción autorizada. **No se permite registrar una excepción sobre un criterio PEC**: esas excepciones solo se definen en el glosario oficial.
- **Aprobación humana.** Los estados son Pendiente, Aprobado, Rechazado, En observación y Desactivado. Solo los aprobados se usan. Aprobar, rechazar, editar y revertir requiere el permiso "entrenar" (supervisor o más). Rechazar y poner en observación piden un motivo. Queda registrado quién hizo cada cosa y cuándo. Con `LEARNING_REQUIRE_SECOND_APPROVER=true`, nadie puede aprobar lo que cargó.
- **Contradicciones.** Si una corrección contradice un aprendizaje aprobado del mismo criterio en un contexto parecido, entra "En observación" y para aprobarla hay que escribir una nota.
- **Recuperación inteligente por criterio.** Para cada criterio se buscan hasta 2 aprendizajes aprobados parecidos al chat, con un máximo de 12 y unos 8.000 caracteres. El parecido combina:
  - texto (TF-IDF): 50 %
  - intención del cliente: 18 % (baja por precio, por uso o por servicio, reclamo de cobro, mención legal…)
  - comportamiento del operador: 17 % (ofrece promoción, insiste, da la baja, registra CTR, informa el precio de lista…)
  - canal: 10 %
  - tipo de gestión: 5 %

  Debajo del 22 % de parecido no se manda nada, y el prompt le indica a la IA que evalúe con las reglas oficiales sin inventar antecedentes. Ya no existen los topes de 60 y 10.
- **Las reglas oficiales mandan.**
  - El bloque de antecedentes declara que el glosario, los PEC, la anulación del puntaje, los criterios obligatorios y las promociones vigentes prevalecen, y que un antecedente no es una excepción.
  - Lo más importante: el puntaje, el PEC y el dictamen se calculan **después** de la IA con la lógica oficial de siempre (`finalizeOfficialScoring`), que ningún aprendizaje puede cambiar.
  - El glosario, las promociones y la rigidez que manda el navegador solo se aceptan de quien tiene permiso "entrenar".
- **La IA no aprende de sí misma.** Ya no se precargan los textos de la IA como caso de entrenamiento. Las lecciones destiladas de auditorías de la IA no se inyectan, salvo que se active `LEARNING_INJECT_AI_DISTILLED_LESSONS=true`.
- **Errores repetidos.** Se detecta cuando el mismo criterio, en el mismo canal y en el mismo sentido, se corrige 3 o más veces. Se clasifica como penalización incorrecta, error no detectado, PEC no detectado o confusión entre Correcto y No aplica. También se informan las excepciones no reconocidas y las reglas del glosario más citadas. El botón "Sugerir correcciones" crea sugerencias **pendientes**: el sistema propone y Calidad aprueba.
- **Banco de pruebas.** Cada caso cae de forma estable en "entrenamiento" o en "prueba" (20 % por defecto, configurable, y se puede mover a mano). Lo del grupo de prueba nunca se usa para entrenar.
  - La prueba audita cada caso dos veces: sin aprendizajes y con aprendizajes.
  - Mide coincidencia exacta por criterio, precisión, recall, falsos positivos y negativos, coincidencia de PEC, PEC no detectados, coincidencia del veredicto y diferencia de puntaje.
  - Sin IA configurada, la corrida queda "pendiente" y no muestra resultados.
- **Versiones.** Cada cambio crea una versión con la foto completa, la acción, quién la hizo y una nota. Se puede ver el historial, comparar versiones y revertir; revertir crea una versión nueva y no borra nada. Cada auditoría registra qué aprendizajes usó (`GET /api/learning/usage/:auditRef`), y se muestran en el resultado.
- **Panel ampliado (pestaña Autoalimentación IA).**
  - Totales por estado, coincidencia con auditores y coincidencia PEC.
  - Precisión y tipo de error por criterio, evolución mensual, coincidencia por canal y errores recurrentes.
  - Banco de pruebas "antes y después" y lista de aprendizajes con acciones e historial.
  - Filtros por canal, formulario, criterio, auditor, estado y período.
  - El panel clásico de casos cargados a mano se conserva debajo.

## 4. Cambios en la base de datos

Se crean solas al primer uso (`CREATE TABLE IF NOT EXISTS`); no hace falta correr drizzle-kit.

| Tabla | Contenido |
|---|---|
| `ai_audit_outputs` | Respuesta original de la IA por auditoría: chat enmascarado, canal, estados finales y crudos, observaciones, puntaje, PEC, dictamen y aprendizajes usados. |
| `learning_cases` | Conversación revisada: estados de la IA y de Calidad (referencia), puntajes, PEC, dictámenes y grupo (entrenamiento/prueba). |
| `learning_entries` | Un aprendizaje por criterio: ID, caso, criterio, tipo de resultado, estado y observación de Gemini, corrección del auditor, justificación, evidencia, regla del glosario, canal, formulario, tipo de gestión, extracto del chat, origen, estado de aprobación, versión, contradicciones, quién lo creó, quién decidió y fechas. |
| `learning_entry_versions` | Historial completo de cada aprendizaje. |
| `learning_eval_runs` | Corridas del banco de pruebas con sus métricas. |

Además, `training_examples` suma la columna `learning_feedback` (jsonb), que se agrega sola. Los textos se enmascaran (DNI, teléfono, mail…) antes de guardarse.

## 5. Pruebas ejecutadas y resultados

`npm test`: **51 de 51 pasan**, contra un **PostgreSQL 16 real** (42 anteriores más 9 de punta a punta con el servidor real).

| Pedido | Prueba | Resultado |
|---|---|---|
| 1. Guardado | Se guarda una corrección, con enmascarado | OK |
| 2. Recuperación | Se lee de la base y se recupera para un chat parecido | OK |
| 3. Persistencia | Se cierra la conexión y se abre una nueva; además, **reinicio real del proceso del servidor** (E2E 8): usuarios, sesiones y aprendizajes siguen, y se aprueba después del reinicio un aprendizaje enviado antes | OK |
| 4. Por criterio | Una corrección crea un solo aprendizaje y el resto de los criterios no cambia | OK |
| 5. Aprobación y rechazo | Solo los aprobados se usan; motivo obligatorio; desactivar; segundo aprobador | OK |
| 6. Casos similares | Por criterio, umbral sin antecedentes, peso de canal e intención, tope por criterio, pendientes excluidos | OK |
| 7. Protección de endpoints | Sin sesión o con una cookie falsa devuelve 401. Sin el encabezado anti-CSRF devuelve 403. Con contraseña temporal solo se puede cambiarla. Cerrar sesión invalida la cookie en el servidor (E2E 1, 2 y 9) | OK |
| 8. Permisos | Las 54 rutas del servidor se comparan con la política esperada (una ruta nueva sin política hace fallar la prueba). Además, usuarios reales de cada rol creados por el root, con login real contra el servidor real (E2E 3 a 6) | OK |
| 9. Lógica PEC | Cada uno de los 4 PEC anula el puntaje y reprueba; error no crítico descuenta 15; la regla del precio de lista nunca es PEC; la palabra clave crítica escala a PEC; las reglas oficiales corren después de los aprendizajes | OK |
| 10. Gemini | Banco sin IA configurada: queda "pendiente" y no inventa resultados | OK (la auditoría real con Gemini no se pudo probar) |
| 11. Reportes | Historial, métricas, churn mensual y PDF del dictamen (sin DNI en el nombre) | OK (prueba de lógica, no de pantalla) |
| 12. Build | `tsc --noEmit` sin errores, `npm run build` OK, el servidor arranca | OK |

**Login propio (E2E, servidor real)**: el root se crea al arrancar; cookie HttpOnly/SameSite=Strict/Secure; se rechazan contraseñas cortas o que contienen el usuario; alta de cada rol; un admin no puede crear admins ni tocar al root; nadie se modifica a sí mismo; restablecer contraseña cierra las sesiones viejas; desactivar corta el acceso al instante; bloqueo tras 5 fallos aunque después se ponga la contraseña correcta; el hash nunca se devuelve; los datos de una cuenta de Google pasan al usuario local con el mismo mail; el reinicio no pisa la contraseña del root. Todo OK.

**Otros controles**
- Contradicciones, versiones y reversión, separación entrenamiento/prueba, sugerencias sin duplicados, métricas del banco y estadísticas con filtros: OK.
- Pantallas de login, cambio obligatorio de contraseña, usuarios y cambio de contraseña, con sesión real en un navegador headless (escritorio y celular): sin errores de consola fuera de los 401 esperados y sin scroll horizontal en celular.
- `npm run root:reset` probado con y sin `SUPERADMIN_INITIAL_PASSWORD`.
- `npm run check:gemini` probado contra el servidor real sin clave: inicia sesión y avisa que no hay proveedor de IA configurado.
- `npm run check:publish` con un repositorio git de prueba: "nada sensible detectado".
- Las capturas que estaban en `public/` ya no se sirven.

## 6. Pruebas pendientes, y por qué

- **Auditoría real con Gemini y banco de pruebas con resultados**: este entorno no tiene `GEMINI_API_KEY`. No se puede afirmar todavía que la IA mejoró. Con la clave, se corre en un comando: `npm run check:gemini -- --bench` (sección 8). Para que el banco dé métricas hacen falta al menos 10 casos en el grupo de prueba.
- **Despliegue real en Cloud Run**: el reinicio se probó de verdad con el proceso del servidor y Postgres local. Que los datos sobrevivan en la nube depende de que la base sea un Postgres persistente (Cloud SQL o similar).
- **Pantallas de ranking, tendencias y reporte ejecutivo con datos reales**: se probó su lógica y que la app carga con sesión, no cada reporte con datos de producción.
- **Calibración de los pesos de similitud** (50/18/17/10/5, umbral 22 %): son una estimación inicial. Se ajustan con el banco de pruebas cuando haya datos.
- **Similitud semántica**: es por palabras y reglas, no por embeddings. Dos chats con el mismo problema dicho con otras palabras pueden no emparejarse.
- **Recuperación de contraseña por mail**: no existe (no hay envío de mails). La contraseña la restablece un administrador, y la del root con `npm run root:reset` en el servidor.

## 7. Variables de entorno

| Variable | Obligatoria | Uso |
|---|---|---|
| `GEMINI_API_KEY` | Sí | Auditorías y banco de pruebas |
| `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` (y `PGPORT` si no es 5432) | Sí | Postgres. Sin base no hay aprendizaje: la auditoría funciona, pero no se puede enviar a Calidad |
| `SUPERADMIN_USERNAME` | Opcional (`root`) | Usuario del super root que se crea al arrancar |
| `SUPERADMIN_INITIAL_PASSWORD` | Recomendada | Contraseña inicial del root (mínimo 10). Sin ella se genera una y sale una vez en el log. Conviene borrarla del entorno después del primer ingreso |
| `SESSION_HOURS` | Opcional (12) | Duración de la sesión |
| `AUTH_MAX_FAILED_ATTEMPTS`, `AUTH_LOCK_MINUTES` | Opcional (5, 15) | Bloqueo por intentos fallidos |
| `AUTH_MAX_PER_IP` | Opcional (30) | Intentos de login por IP cada 15 minutos |
| `COOKIE_SECURE` | Opcional | Vacío: cookie Secure solo con `NODE_ENV=production`. `false` si se sirve por http sin TLS |
| `TRUST_PROXY` | Opcional | `1` detrás de un balanceador (Cloud Run), para leer la IP real en el límite por IP |
| `PORT` | Opcional (3000) | Puerto del servidor |
| `LEARNING_TEST_SPLIT_PCT` | Opcional (20) | % de casos reservados para medir |
| `LEARNING_REQUIRE_SECOND_APPROVER` | Opcional (false) | Que apruebe otra persona |
| `LEARNING_INJECT_AI_DISTILLED_LESSONS` | Opcional (false) | No recomendado |
| `LEARNING_CALIBRATION` | Opcional (true) | Avisa a la IA en qué criterios se aparta de Calidad |
| `LEARNING_CALIBRATION_MIN_CASES` | Opcional (8) | Casos revisados por criterio antes de calibrar |

Las de Botmaker, los CRM y Copilot no cambian (ver `.env.example`). Las claves van solo en los secretos del servidor, nunca en el repositorio.

Ya no se usan (eran del login con Google y se ignoran): `SUPERADMIN_EMAILS`, `ALLOWED_EMAILS`, `ALLOWED_DOMAINS`, `ALLOWED_DEFAULT_ROLE`. `firebase-applet-config.json` se borró.

## 8. Cómo desplegar

1. Descomprimir el zip. **No subir** la carpeta `datos-reales/` a ningún repositorio (ya está en `.gitignore`).
2. Configurar las variables de la sección 7. La base tiene que ser persistente. Definir `SUPERADMIN_INITIAL_PASSWORD` (y `TRUST_PROXY=1` en Cloud Run).
3. `npm ci` y `npm run build`.
4. Pruebas: crear una base aparte cuyo nombre tenga "test" (ej. `auditia_test`), crear ahí las tablas de la app con `npx drizzle-kit push --config src/db/drizzle.config.ts` y correr `npm test` con `SQL_DB_NAME=auditia_test`. Con otro nombre, las pruebas no arrancan a propósito.
5. Antes de subir a GitHub: `git init` (si hace falta) y `npm run check:publish`. Tiene que decir "nada sensible detectado".
6. Desplegar como siempre (`npm start`). Las tablas nuevas (`app_sessions` y las columnas de contraseña de `app_users`) se crean solas.
7. Primer ingreso:
   - Entrar con `root` y la contraseña inicial. AuditIA pide elegir una propia.
   - Borrar `SUPERADMIN_INITIAL_PASSWORD` del entorno.
   - En "Usuarios", crear a cada persona con su rol y entregarle la contraseña temporal por un canal privado.
   - Los usuarios que ya estaban cargados por mail necesitan "Restablecer contraseña".
8. Chequeo real con Gemini (una vez configurada `GEMINI_API_KEY` en el servidor):
   ```
   AUDITIA_URL=https://tu-auditia AUDITIA_USER=supervisor1 AUDITIA_PASS='...' npm run check:gemini
   AUDITIA_URL=... AUDITIA_USER=... AUDITIA_PASS='...' npm run check:gemini -- --bench   # además corre el banco
   ```
   Audita un chat de ejemplo sin datos reales. Muestra puntaje, dictamen, PEC, proveedor usado y aprendizajes aplicados. Con `--bench` muestra las métricas que devuelva el banco. Si algo falla, muestra el error tal cual y sale con código 1.
9. Aprendizaje, primera puesta en marcha:
   - Auditar algunos chats, corregir criterios y enviarlos a Calidad.
   - Un supervisor aprueba o rechaza desde Autoalimentación IA.
   - Cuando haya unos 10 casos en el grupo de prueba, correr el banco para tener la primera comparación real.
10. Los casos cargados a mano antes de esta versión siguen funcionando como "casos generales". Las auditorías anteriores a esta versión no tienen guardada la respuesta original de la IA, así que no se pueden enviar como corrección por criterio.
