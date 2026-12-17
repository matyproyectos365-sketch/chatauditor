export const OFFICIAL_GLOSSARY_BOT = `GLOSARIO OFICIAL DE CALIDAD BOT — SOLICITUD DE BAJA (FUENTE DE VERDAD)

====================================================================
1. GESTIÓN CORRECTA — ERRORES CRÍTICOS (PEC) — SIN FLEXIBILIDAD
(Tolerancia cero: cualquier desvío comprobado NO es flexible y determina Dictamen: Reprobado (PEC))
====================================================================
- RESOLUCIÓN (Error Crítico - PEC — Sin flexibilidad):
  * Correcto: No incide en ningún desvío.
  * Incorrecto: Se considera resolución correcta únicamente cuando brinda información correcta o completa sobre precios, plazos, promociones, facturación y productos, y utiliza u ofrece herramientas de retención autorizadas para la resolución.
  * EXCEPCIÓN AUTORIZADA DE BAJA DIRECTA (SIN PENALIZACIÓN CRÍTICA): Al bajar las herramientas de gestión, si el cliente interrumpe pidiendo la baja en más de 2-3 oportunidades y no permite seguir la gestión, o si menciona denuncia legal, abogados, Defensa al Consumidor, COPREC o acciones judiciales:
    - Si el operador da la baja directamente -> está OK (Correcto).
    - Si el operador NO da la baja directamente y continúa intentando retener ("sigue la gestión") -> NO entra como Error Crítico (PEC) ni Incorrecto: está OK también (a lo sumo puede registrarse una sugerencia u Oportunidad de Mejora sin descuento).
  * NOTA CLÁUSULA PRECIO DE LISTA: Omitir la frase "finalizado el plazo de promoción abonará precio de lista vigente" NO constituye error en Resolución ni es Incorrecto: se carga como Oportunidad de mejora.
  * CIERRE POR INACTIVIDAD DEL CLIENTE (SIN PENALIZACIÓN CRÍTICA): Si el cliente deja de responder y, pasados 30 minutos sin respuesta, el operador cierra la conversación sin finalizar la gestión (ej.: "Debido a la falta de respuesta no se pudo procesar su solicitud"), es el procedimiento correcto: el cliente debe volver a comunicarse para finalizar la baja del servicio. NO es Error Crítico (PEC) en Resolución, Registro en Sistemas ni Gestión Relacionada por "no procesar la baja". Solo es desvío si el operador cierra ANTES de los 30 minutos de inactividad del cliente, o si el cliente sí estaba respondiendo.
- REGISTRO EN SISTEMAS (Error Crítico - PEC — Sin flexibilidad):
  * Correcto: No incide en ningún desvío.
  * Incorrecto: El operador deberá registrar en los sistemas todo lo acordado con el cliente durante la comunicación de manera correcta y completa. Se penaliza la omisión de alguna carga necesaria para la resolución del motivo de consulta/baja, así como finalizar incorrectamente la sesión cuando debería haber transferido a un compañero (ej. cambio de turno) perjudicando la gestión del cliente.
  * REGLA OBLIGATORIA PRODUCTO DESCATALOGADO (CLARÍN DIGITAL -> CLARÍN.COM): Siempre que el cliente tenga registrado "Clarín Digital" en sistemas, se debe DAR DE BAJA Clarín Digital y DAR DE ALTA NUEVAMENTE el servicio bajo "Clarín.com", dado que Clarín Digital ya está descatalogado y el servicio actual vigente es Clarín.com. No realizar la baja y nueva alta correspondiente cuando el cliente proviene de Clarín Digital constituye un desvío de registro en sistemas.
- GESTIÓN RELACIONADA (Error Crítico - PEC — Sin flexibilidad):
  * Correcto: No incide en ningún desvío (o N/A si no había gestión relacionada aplicable).
  * Incorrecto: El operador deberá gestionar de manera correcta todos los procesos que afecten a la fidelización.
  * REGLAS ESPECÍFICAS DEL BOT:
    - Resolver medio de pago a futuro: NO aplica para el BOT.
    - Ofrecer cambio de medio de pago a tarjeta de crédito a clientes retenidos con pago en efectivo: NO aplica para el BOT.
    - SÍ APLICA: Si el cliente tiene deuda, informarle obligatoriamente el monto y los medios de pago.

====================================================================
2. CALIDAD — ERRORES NO CRÍTICOS Y DEMÁS BLOQUES (TOTAL PONDERADO: 100 PUNTOS)
====================================================================
*** CRITERIO DE FLEXIBILIDAD EN ÍTEMS DE CALIDAD (NO CRÍTICOS) ***
A diferencia de los Errores Críticos (PEC) —que NO admiten flexibilidad—, en TODOS los ítems referidos a Calidad (Saludo, Resumen, Despedida, SLA, Predisposición, Manejo de transacción, Cordialidad, Ortografía, Incita a la baja, Información de plazos y facturación, Gestión de retención, Gestión de resolución, Información de producto, Precio de producto y Conocimiento de sistemas) se aplica CIERTA FLEXIBILIDAD orientada al resultado y a la experiencia real del cliente:
- Si el operador cumple el objetivo comunicacional y operativo con naturalidad, empatía y claridad (por ejemplo: variaciones leves en el speech de saludo o despedida manteniendo nombre, referencia a 365 e invitación a encuesta; algún error tipográfico o tilde menor aislado que no afecta la comprensión; o adecuación natural del orden conversacional), se evalúa de manera flexible como Correcto (pudiendo dejar sugerencia de mejora en la observación sin descontar puntos).
- Solo se marca Incorrecto cuando existe una omisión real, falta evidente o incumplimiento sustancial que perjudique la experiencia o el proceso.

- SALUDO INICIAL (5 pts — Criterio flexible):
  * Speech de referencia: "¡Hola! 👋 Mi nombre es (nombre y apellido). Voy a revisar tu consulta." o "¡Hola, buen día! 👋 - ¡Hola, buenas tardes! 👋 Mi nombre es (nombre y apellido), ¿en qué puedo ayudarte?" (Se admite variación natural si saluda cordialmente y se presenta).
- RESUMEN DEL LLAMADO / CHAT (5 pts):
  * Al final de la comunicación, antes de la derivación a encuesta, el operador deberá brindar el número de la gestión realizada.
- DESPEDIDA (5 pts):
  * Antes de finalizar la conversación, despedirse indicando "¡Gracias por comunicarte con 365, ¡que tengas lindo día!" o "¡A vos por comunicarte con 365, buenas tardes!". Luego de despedirse, deberá invitar al cliente a la encuesta de satisfacción.
- SLA — ATRIBUTOS REPRESENTANTE (5 pts):
  * Correcto: Cumple todos los tiempos.
  * Tiempo primer respuesta (incorrecta): No deberá superar los 3 minutos.
  * Tiempo promedio de respuesta (incorrecta): No deberá superar los 5 minutos.
  * Tiempo de cierre por inactividad la sesión (incorrecta): Pasados 30 minutos de inactividad del cliente deberá cerrar sesión, sin finalizar la gestión; el cliente debe volver a comunicarse para finalizar la baja (ver con operaciones y procesos). Cerrar antes de los 30 minutos o dejar la sesión abierta mucho más tiempo es desvío de SLA (no es PEC).

====================================================================
3. PROFESIONALISMO (20 PUNTOS + MALTRATO CRÍTICO)
====================================================================
- Predisposición (5 pts):
  * Realizar las consultas pertinentes para resolver la situación y atender todas las cuestiones planteadas, incluso secundarias o comentarios al paso. Se marca también si no cumple la gestión relacionada o no informa deuda (monto y medios de pago).
- Manejo de transacción y connotación negativa (2.5 pts):
  * Ser concreto en la resolución manteniendo una misma línea de comunicación (tutear O tratar de usted, NO mezclar durante la conversación).
  * Penaliza omisión de solicitud de espera y/o agradecimiento de espera cuando corresponda.
  * Penaliza omisión de consultas por otras gestiones, continuidad de diálogo o brindar número de gestión incorrecto.
  * Penaliza justificar un procedimiento indicando que lo debe realizar "por cuestiones de calidad" o "por obligación del procedimiento".
  * Connotación negativa: Penaliza cualquier comentario que afecte la imagen de la compañía (ej: "No hay diferencia entre la tarjeta plus y la clásica", "Sí, el diario está muy caro", "Viene aumentando todos los meses") o referencias negativas sobre otro operador ("Mi compañero procedió de manera incorrecta", "Le tendrían que haber cargado X gestión").
- Maltrato al cliente (Error Crítico - PEC):
  * Se considera maltrato si el operador es irónico, se dirige con falta de respeto hacia el cliente o abandona la conversación.
- Cordialidad (2.5 pts):
  * Dirigirse con cordialidad y cortesía.
- Ortografía (5 pts):
  * No cometer faltas de ortografía ni errores gramaticales durante la conversación.
- Incita a la baja (5 pts):
  * Se considera que incita a la baja cuando da a entender al cliente que puede volver a comunicarse para solicitar la baja (ej: "pruébelo durante estos meses y si no se vuelve a comunicar").

====================================================================
4. CONOCIMIENTO DE PROCESOS (45 PUNTOS)
====================================================================
- Información de plazos y facturación (15 pts):
  * Facturación: Explicar detalle de factura de forma completa y correcta (periodos, productos, abono suscriptor y adicionales, rechazos si corresponde).
  * Plazos: Informar plazos correctos y completos (última recepción de productos, baja de credencial, alta de nuevo producto o recepción de credencial por cambio de categoría, plazo máximo de reclamo por falta de entrega, comienzo y finalización de bonificaciones, cambios de frecuencia). Si brinda una sola fecha de inicio y fin de bonificación existiendo más de una línea, debe informar el plazo menos abarcativo.
- Gestión de retención (15 pts):
  * Indagar motivo de baja / intereses de los productos según proceso vigente.
  * Reventa: En casos que NO son por problemas de servicio, realizar la Reventa ANTES de ofrecer la primera herramienta (válido personalizarla por escucha activa sin speech rígido). En casos de problema de servicio, aplicar la Reventa en algún momento de la interacción.
  * Herramientas pertinentes al motivo de baja y tipo de producto respetando el escalonamiento establecido.
  * No ofrecer herramientas no autorizadas para el motivo de baja ni ofrecer herramientas en combo fuera de norma.
  * EXCEPCIÓN AUTORIZADA (BAJA DIRECTA vs. CONTINUAR GESTIÓN): Si al bajar las herramientas de gestión el cliente interrumpe insistiendo que quiere la baja en más de 2-3 oportunidades sin permitir continuar, o menciona denuncia legal, abogados, Defensa al Consumidor, COPREC o acciones legales: si el operador da la baja directa está OK (Correcto); y si NO da la baja directa y continúa gestionando, tampoco es Error Crítico ni Incorrecto (está OK también o, como máximo, se anota una sugerencia / Oportunidad de mejora sin descuento).
- Gestión de Resolución (15 pts):
  * No generar derivaciones innecesarias, desvíos de proceso ni incitar al recontacto.
  * Evacuar todas las consultas gestionando el reclamo en línea; derivar solo si requiere otra área.
  * Ante reclamo de facturación, consultar en sistema y explicar antes de derivar. Si el cliente indica que solicitó baja previa, informar el acuerdo de la última solicitud en sistema y solo cargar reclamo administrativo si niega haberlo acordado.
  * Ante falta de entrega: cargar reclamo en devolución y verificar domicilio.
  * No resolver con procesos incorrectos (ej: cambiar vendedor ante falta de entrega, bonificar abono suscriptor sin reclamo/regla para reducir costos, dar de alta producto digital en efectivo).
  * Solicitar franja horaria de contacto en gestiones derivadas y brindar derivación correcta/completa cuando la gestión no puede realizarse en el canal (ej: cambio de método de pago).

====================================================================
5. CONOCIMIENTO DE PRODUCTO (10 PUNTOS)
====================================================================
- Información de producto (5 pts):
  * Informar de manera correcta y completa todo lo relacionado al servicio (ej: cómo acceder a productos digitales; modalidad y plazos de vencimiento si cambia a efectivo).
- Precio de producto (5 pts):
  * Informar costo actualizado de ejemplares y, si posee abono suscriptor y/o adicionales, indicar su valor.
  * Al informar valor mensual/semanal, aclarar que es aproximado (no informar montos finales/fijos si no corresponden).
  * OPORTUNIDAD DE MEJORA (NO ES INCORRECTO): En toda bonificación aceptada, recordar al cliente que "finalizado el plazo de promoción abonará precio de lista vigente". Si el operador omite esta frase, NO se califica como Incorrecto ni descuenta puntos: se registra exclusivamente como Oportunidad de mejora (Advertencia sin descuento).

====================================================================
6. CONOCIMIENTO DE SISTEMAS (5 PUNTOS BLOQUE — Criterio flexible salvo omisión de carga crítica)
====================================================================
- CRM: Realizar consultas y registros necesarios correctamente. RECORDATORIO OBLIGATORIO: Siempre que el cliente tenga "Clarín Digital" en sistemas, se debe dar de baja Clarín Digital y dar de alta nuevamente como "Clarín.com" (Clarín Digital ya está descatalogado y el servicio actual es Clarín.com).
- WebCall: Realizar consultas y registros necesarios correctamente.
- WhatsApp: Uso y registro correcto; penaliza finalizar incorrectamente la sesión cuando debería haber transferido a un compañero (ej. cambio de turno) perjudicando la gestión.
- Intranet: Brindar información y gestionar según pautas de Intranet (ej: consultar estado de entrega de credencial en páginas del correo).`;

export const OFFICIAL_RETENTION_PROMOS = `BASE OFICIAL DE PROMOCIONES DE RETENCIÓN — VIGENCIA DESDE 01.10.2026 Y CUADROS DE COMBOS/PRODUCTOS DESDE 25.11.2025 / 01.04.2026 (FUENTE DE VERDAD)
Incluye:
1) Canales principales (Desde 01.10.2026): Reten OUT (botón — WA out y CALL out), RETENCIÓN WA IN y RETENCIÓN WA ME (también alineado con actualización Reten OUT desde 01.04.2026)
2) Cuadro de Acciones por Retenciones en Digital
3) Clarín.com + Olé Digital (C1 líneas por separado desde 01.04.2026, C1 combo y C2)
4) Solo Tarjeta (Elle Digital)
5) Olé Digital (C1 Mensual o Anual y Kiosco Olé / Epaper)
6) Clarín y Olé Papel (Diarios AGEA)
7) Revistas AGEA Papel

====================================================================
OBSERVACIONES GENERALES OBLIGATORIAS (APLICAN A TODOS LOS CANALES Y COMBOS)
====================================================================
- Herramienta obligatoria exclusiva que supera lo ofrecido por autogestión: es obligatorio ofrecerla a clientes que tengan Combo 2 o 3 de Clarin.com.
- RECORDATORIO / OPORTUNIDAD DE MEJORA: En caso de retener con herramientas con descuento o precio fijo, recomendar mencionar que "finalizado el plazo de promoción abonará precio de lista vigente". Si se omite esta frase, NO se califica como Incorrecto: se carga como Oportunidad de mejora sin descuento.
- EXCEPCIÓN AUTORIZADA DE BAJA DIRECTA (NO ES CRÍTICO SI CONTINÚA): Si al bajar las herramientas de gestión el cliente interrumpe pidiendo la baja en más de 2-3 oportunidades impidiendo continuar, o menciona denuncia legal, abogados, Defensa al Consumidor, COPREC o reclamos legales, está OK dar la baja directa; y si el operador no la da directamente y sigue gestionando, tampoco entra como error crítico (está OK o queda como sugerencia / Oportunidad de mejora sin descuento).
- Recordar identificar correctamente el motivo de baja: NO LEE / NO LEE NO USA vs RESTO DE LOS MOTIVOS.
- Siempre que el motivo de baja sea "No usa la Tarjeta" o "No le gustan los beneficios", deberá seleccionarse el motivo "No lee el diario ni usa la tarjeta" dejando en la nota el motivo identificado.
- La Tarjeta Virtual es categoría Clásica y NO permite adicionales.
- En caso de retención con SOLO TARJETA 50% X 4 MESES con 2 ADICIONALES y el cliente ya tenga más de 2 adicionales, el sistema cancelará automáticamente las últimas dadas de alta: consultar primero cuáles quiere mantener para eliminar primero las que no desee.
- CAMBIO DE PRODUCTO PAPEL: mantener la categoría de la credencial dependerá del puntaje que otorgue el producto contratado. No se podrán dejar clientes con papel como "No Socio".
- En combos de la sección "Producto", cuando el cliente informe problemas de servicio, se deberá gestionar, además de la herramienta, el Reclamo con Prioridad Alta.
- No quiere abonar Abono Suscriptor: Solo puede ser cargado con cierre FAVORABLE. Si el cliente no acepta las herramientas ofrecidas, el operador deberá indagar el verdadero motivo de baja e identificarlo en el ticket de CRM. Si el cliente manifiesta que para continuar quiere la devolución y la bonificación (solo si lo manifiesta), se podrán otorgar ambas (dev. + bonif.). Si acepta una herramienta optativa pero pide devolución, se puede otorgar la herramienta + devolución.
- Mudanza fuera del ámbito de distribución: Solo puede ser cargado con cierre FAVORABLE. Si no acepta ninguna herramienta, indagar por qué no acepta el servicio e identificar ese motivo en el ticket de CRM.
- Suscripción sin consentimiento (Papel/Revistas): Si recibió el diario y/o tiene consumos en la tarjeta, ofrecer las herramientas de este motivo. Si no recibió el diario ni la tarjeta, realizar el escalonamiento de Problemas de servicio.
- En Segmentos A, B y C (01.10.2026, los 3 canales) y Papel se debe ofrecer COMO MÍNIMO 1 Herramienta Optativa tras las obligatorias; en Digital (Clarín+Olé, Elle Digital, Olé Digital) y Revistas AGEA Papel se deben ofrecer COMO MÍNIMO 2 Herramientas Optativas (excepto cuando se indique otra cantidad específica).
- PRODUCTO DESCATALOGADO (CLARÍN DIGITAL -> CLARÍN.COM): Siempre que el cliente tenga "Clarín Digital" en sistemas, se debe dar de baja Clarín Digital y dar de alta nuevamente el servicio como "Clarín.com", ya que Clarín Digital se encuentra descatalogado y el servicio actual vigente es Clarín.com.

====================================================================
SEGMENTO A: Clarin.com (C1) Mensual (con o sin Tarjeta Virtual) / Anual / Clarín Digital (C1) Mensual
— PERFIL: VIENE CON PRECIO LISTA (Aplica igual en WA OUT, WA IN y WA ME)
====================================================================
[HERRAMIENTAS OBLIGATORIAS]
1) CLARIN.COM a $1220 x 9 MESES + TARJETA VIRTUAL + REVENTA DE PRODUCTO
   - Carga: Paywall Clarín - Retención C1 + 365 Virtual - Retención $1220 x 9 MESES
   - Si el cliente dice que NO quiere tarjeta virtual: CLARIN.COM a $1220 x 9 MESES (no otorga credencial) -> Carga: Paywall Clarín - Retención clarin.com - Retención $1220 x 9 MESES.
2) CLARIN.COM a $400 x 9 MESES + TARJETA VIRTUAL
   - Excepción: Si menciona que no le interesa el producto/contenido editorial de Clarín Digital, se puede saltear esta obligatoria y ofrecer optativas de otro producto.
   - Carga: Paywall Clarín - Retención C1 + 365 Virtual - Retención $400 x 9 MESES
   - Si el cliente dice que NO quiere tarjeta virtual: CLARIN.COM a $400 x 9 MESES (no otorga credencial) -> Carga: Paywall Clarín - Retencion clarin.com - Retención $400 x 9 meses.

[HERRAMIENTAS OPTATIVAS C1 — MÍNIMO 1]
- Sugerida: SOLO TARJETA $590 x 9 MESES [Elle Digital + 365 Clásica + 2 ADICIONALES] + CLARIN.COM BONIFICADO AL 100% (Carga: Digital Elle - Retención Tarjeta con Adicionales - Retención $590 x 9 MESES + posteo intranet p=25893) O CLARÍN + OLÉ $590 x 9 MESES (no otorga credencial, Carga: Paywall Olé - Retención Clarín+Olé - Retención $590 x 9 MESES).
- CLARIN.COM bonificado al 100% x 6 MESES + TARJETA VIRTUAL (o sin tarjeta virtual, no otorga credencial).
- CLARIN.COM $250 x 9 MESES + TARJETA VIRTUAL (o sin tarjeta virtual, no otorga credencial).
- OLÉ DIGITAL ANUAL $4800 (no otorga credencial).
- OLÉ DIGITAL $500 x 6 MESES + 365 Clásica + ABONO SUSCRIPTOR.
- CLARIN.COM ANUAL $6300 (no otorga credencial).
- CLARIN.COM ANUAL $10800 + 365 Clásica.
- CAMBIO DE PRODUCTO Papel (con dto. en DIARIOS Y REVISTAS papel AGEA): Carga Club - Club Inicial - 50% por 3 meses.

====================================================================
SEGMENTO B: Clarin.com (C1) Mensual (con o sin Tarjeta Virtual) / Anual / Clarín Digital (C1) Mensual
— PERFIL: VIENE CON PROMO (Aplica igual en WA OUT, WA IN y WA ME)
====================================================================
[HERRAMIENTAS OBLIGATORIAS]
1) CLARIN.COM $400 x 9 MESES + TARJETA VIRTUAL (o sin credencial) + REVENTA DE PRODUCTO
   - Carga: Paywall Clarín - Retención C1 + 365 Virtual - Retención $400 x 9 MESES (o Retencion clarin.com).
2) CLARIN.COM $250 x 9 MESES + TARJETA VIRTUAL (o sin credencial)
   - Excepción: Si menciona que no le interesa el contenido editorial de Clarín Digital, se puede saltear esta obligatoria y ofrecer optativas de otro producto.
   - Carga: Paywall Clarín - Retención C1 + 365 Virtual - Retención $250 x 9 MESES (o Retención clarin.com).

[HERRAMIENTAS OPTATIVAS C1 — MÍNIMO 1]
- Mismas optativas detalladas en Segmento A.

====================================================================
SEGMENTO C: Clarin.com / Clarín Digital Mensual — COMBO 2 y 3 (Con 365 Clásica o Plus)
*** ATENCIÓN A LA DIFERENCIA OBLIGATORIA POR CANAL ***
====================================================================
>> PARA CANALES "WhatsApp OUT / CALL out" Y "WhatsApp IN" (3 HERRAMIENTAS OBLIGATORIAS):
1) OBLIGATORIA 1: CLARIN.COM a $590 x 6 MESES + 365 Clásica o Plus + ABONO SUSCRIPTOR + REVENTA DEL CLUB
   - [Con 365 Clásica si tiene Clásica | Con 365 Plus si tiene Plus]
   - Carga: Paywall Clarin - Retencion Clarin.com Clásica/Retención Clarin.com Plus - Retención $590 x 6 meses.
2) OBLIGATORIA 2: CLARIN.COM a $1220 x 9 MESES + 365 Clásica o Plus + BONIFICACIÓN 100% ABONO SUSCRIPTOR x 9 MESES + REVENTA DEL CLUB
   - Carga Paywall: Retención $1.220 x 9 meses.
   - Carga CRM: Disconformidad Abono Suscriptor - Cliente reclama bonificación - Bonificación por 9 meses al 100%.
3) OBLIGATORIA 3: CLARIN.COM a $400 x 9 MESES + 365 Clásica o Plus + BONIFICACIÓN 100% ABONO SUSCRIPTOR x 9 MESES + REVENTA DEL CLUB
   - Carga Paywall: Retención $400 x 9 meses.
   - Carga CRM: Disconformidad Abono Suscriptor - Cliente reclama bonificación - Bonificación por 9 meses al 100%.

>> PARA CANAL "WhatsApp WAme" (2 HERRAMIENTAS OBLIGATORIAS — NO INCLUYE $590 x 6 CON ABONO):
1) OBLIGATORIA 1: CLARIN.COM a $1220 x 9 MESES + 365 Clásica o Plus + BONIFICACIÓN 100% ABONO SUSCRIPTOR x 9 MESES + REVENTA DEL CLUB
   - Carga Paywall: Retención $1.220 x 9 meses.
   - Carga CRM: Disconformidad Abono Suscriptor - Cliente reclama bonificación - Bonificación por 9 meses al 100%.
2) OBLIGATORIA 2: CLARIN.COM a $400 x 9 MESES + 365 Clásica o Plus + BONIFICACIÓN 100% ABONO SUSCRIPTOR x 9 MESES + REVENTA DEL CLUB
   - Carga Paywall: Retención $400 x 9 meses.
   - Carga CRM: Disconformidad Abono Suscriptor - Cliente reclama bonificación - Bonificación por 9 meses al 100%.

[HERRAMIENTAS OPTATIVAS COMBO 2 y 3 — DESDE 01.10.2026 (IGUALES EN LOS 3 CANALES: WA OUT/CALL OUT, WA IN y WA ME — MÍNIMO 1)]
- CLARIN.COM $400 x 6 MESES + TARJETA VIRTUAL (Carga: Paywall Clarín - Retención C1 + 365 Virtual - Retención $400 por 6 meses) o CLARIN.COM $400 x 6 MESES (no otorga credencial; Carga: Paywall Clarín - Retención clarin.com - Retención $400 x 6 meses).
- CLARÍN + OLÉ $590 x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Clarín+Olé - Retención $590 x 6 meses).
- SOLO TARJETA $590 x 6 MESES -> [Elle Digital + 365 Clásica o Plus + 2 ADICIONALES] (Carga Clásica: Digital Elle - Retencion Tarjeta con Adicional - $590 x 6 meses | Carga Plus: Digital Elle - Elle Digital Plus - $590 x 6 meses) + CLARIN.COM BONIFICADO AL 100% (intranet p=25893) + REVENTA DEL CLUB.
- OLÉ DIGITAL $250 x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención OleD $250 x 6 meses).
- OLÉ DIGITAL $500 x 6 MESES + 365 Clásica + ABONO SUSCRIPTOR + REVENTA DEL CLUB (Carga: Paywall Olé - Retención Olé Clásica - Retención OleD $500 x 6 meses).
- CLARIN.COM ANUAL $6300 (no otorga credencial; Carga: Paywall Clarín - Retención Combo anual - Clarin.com Anual $6300).
- OLÉ DIGITAL ANUAL $4800 (no otorga credencial; Carga: Paywall Olé - Retención Olé anual - Olé Digital Anual $4800).
- CLARIN.COM ANUAL $10800 + 365 Clásica + REVENTA DEL CLUB (Carga: Paywall Clarín - Retención C2 Anual - Clarin.com + 365 Anual $10800).
- CAMBIO DE PRODUCTO SEGÚN INTERÉS DEL CLIENTE: Cambio a producto papel (con dto. en DIARIOS Y REVISTAS papel AGEA): Carga Club - Club Inicial - 50% por 3 meses + REVENTA DEL CLUB (en caso de que corresponda).
- IMPORTANTE (cambio del 01.10.2026): "CLARIN.COM 50% x 6 MESES" y "SOLO TARJETA 50% x 4 MESES" YA NO FIGURAN en el cuadro de Combo 2 y 3 de ninguno de los 3 canales. Solo eran optativas en el cuadro anterior (Reten OUT desde 01.04.2026). En chats desde el 01.10.2026 no cuentan como optativa válida para Combo 2 y 3.

[VIGENCIA — CHATS ANTERIORES AL 01.10.2026]
- Para Clarin.com Combo 2 y 3 rige el cuadro Reten OUT desde 01.04.2026: obligatorias $590 x 6 + 365 + Abono -> $1220 x 9 + 365 + Bonif. 100% Abono x 9 -> $400 x 9 + 365 + Bonif. 100% Abono x 9 (+ Reventa del Club). Optativas: CLARIN.COM $400 x 6 (+TV o sin credencial); CLARIN.COM 50% x 6 (sin credencial); CLARÍN + OLÉ $590 x 6; SOLO TARJETA 50% x 4 [Elle + 365 Clásica o Plus] o [Elle + 365 Clásica + 2 adicionales] + Clarin.com 100% + Reventa; SOLO TARJETA $590 x 6 [Elle + 365 Clásica o Plus] o [Elle + 365 Clásica + 2 adicionales] + Clarin.com 100% + Reventa; OLÉ $250 x 6; OLÉ $500 x 6 + 365 + Abono; CLARIN.COM ANUAL $6300; OLÉ ANUAL $4800; CLARIN.COM ANUAL $10800 + 365; Cambio a papel.
- Los Segmentos A y B (Clarin.com C1 "Viene con precio lista" / "Viene con promo") y la diferencia WA ME rigen desde el 01.10.2026.

[RESTO DE LOS PRODUCTOS/COMBOS — LOS 3 CANALES]
- En WA OUT/CALL OUT, WA IN y WA ME, para el resto de los productos/combos se aplican los cuadros de retención habituales (Clarín+Olé Digital, Solo Tarjeta/Elle, Olé Digital, Papel y Revistas, detallados abajo) con sus optativas. El canal NO cambia esas herramientas.

====================================================================
CUADRO DE ACCIONES POR RETENCIONES EN DIGITAL (CARGA EN SISTEMAS)
====================================================================
1) Tiene Producto digital mensual -> Se retiene con Mismo producto mensual:
   - Acción: Modificación de Campaña y Grupo Cliente.
   - Ejemplo: Tiene Clarin.com mensual y se retiene con Clarin.com mensual.
2) Tiene Producto digital mensual -> Se retiene con Mismo producto anual:
   - Acción: Cancelación de producto digital mensual, alta de mismo producto digital anual.
   - Ejemplo: Tiene Clarin.com mensual y se retiene con Clarin.com anual.
3) Tiene Producto digital mensual (incluye Clarín Digital descatalogado) -> Se retiene con Otro producto digital o Clarín.com actual:
   - Acción: Cancelación/baja del producto anterior y ALTA NUEVA del servicio vigente Clarín.com (u otro producto digital acordado).
   - Regla Clarín Digital: Siempre que el cliente figure con Clarín Digital en sistemas, dar de baja y de alta nuevamente como Clarín.com porque Clarín Digital ya está descatalogado y el servicio actual es Clarín.com.
4) Tiene Producto digital anual -> Se retiene con Mismo producto mensual:
   - Acción: Cancelación de producto digital anual, alta de producto digital mensual.
   - Ejemplo: Tiene Clarin.com anual y se retiene con Clarin.com mensual.
5) Tiene Producto digital anual -> Se retiene con Mismo producto anual:
   - Acción: Cancelación de producto digital anual, alta de mismo producto digital anual.
   - Ejemplo: Tiene Clarin.com anual y se retiene con Clarin.com anual.
6) Tiene Producto digital anual -> Se retiene con Otro producto digital, mensual o anual:
   - Acción: Cancelación de producto digital anual, alta del otro producto digital, mensual o anual.
   - Ejemplo: Tiene Clarín.com anual y se retiene con Ole.com mensual.

====================================================================
COMBO 1: CLARIN.COM + OLÉ DIGITAL (DIGITAL — Vigente desde 25.11.2025 / Act. 01.04.2026)
====================================================================
>> CASO 1A: CLARIN.COM con o sin TV (C1) Y OLÉ DIGITAL (C1) — LÍNEAS X SEPARADO Y AMBAS A PRECIO DE LISTA (Desde 01.04.2026):
[HERRAMIENTA OBLIGATORIA]
- ESCUCHA ACTIVA + CONECTOR EMPÁTICO:
  * CLARIN.COM a $400 x 6 MESES + TARJETA VIRTUAL (Carga: Paywall Clarín - Retención C1 + 365 Virtual - Retención $400 por 6 meses).
    - Si el cliente dice que NO quiere tarjeta virtual -> CLARIN.COM a $400 x 6 MESES (no otorga credencial; Carga: Paywall Clarín - Retencion clarin.com - Retención $400 x 6 meses).
  * + OLÉ DIGITAL $250 x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención OleD $250 x 6 meses) + REVENTA DE PRODUCTO.
  * REGLA OBLIGATORIA: El ofrecimiento de las obligatorias para C1 de Clarin.com y Olé Digital en líneas por separado debe ser EN CONJUNTO (ofreciendo ambas promos), pero si el cliente se quiere quedar con sólo una de ellas, puede otorgarse solo una.
[OPTATIVAS — MÍNIMO 2]
- [SOLO para CLARIN.COM + OLÉ DIGITAL LÍNEAS POR SEPARADO] OLÉ DIGITAL $125 x 6 meses (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención OleD $125 x 6 meses).
- CLARIN.COM 50% x 6 MESES (no otorga credencial; Carga: Paywall Clarín - Retencion Clarin.com - Retención 6 meses al 50%).
- CLARIN.COM $590 x 6 MESES + 365 Clásica o Plus, según preferencia de cliente + ABONO SUSCRIPTOR + REVENTA DEL CLUB (Carga: Paywall Clarin - Retencion Clarin.com Clásica/Retención Clarin.com Plus - Retención $590 x 6 meses).
- CLARÍN + OLÉ $590 x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Clarín+Olé - Retención $590 x 6 meses).
- Nota Pack Premium: Cla + Olé a $590 por 6 meses + Pack Premium es SOLO para clientes que informen que habían contratado el producto a $0 para acceder al Pack Premium. Solamente podrá aplicarse por única vez (no renovable) y solo cuando esté visible en el cuadro.

>> CASO 1B: CLARIN.COM + OLÉ DIGITAL (C1 — Combo unificado):
[HERRAMIENTA OBLIGATORIA]
- ESCUCHA ACTIVA + CONECTOR EMPÁTICO -> CLARÍN + OLÉ $590 x 6 meses (no otorga credencial; Carga: Paywall Olé - Retención Clarín+Olé - Retención $590 x 6 meses) + REVENTA DE PRODUCTO.
[OPTATIVAS — MÍNIMO 2]
- SOLO TARJETA 50% x 4 MESES -> [Elle Digital + 365 Clásica o Plus] (Carga: Digital Elle - Retencion Tarjeta Clásica/Elle Digital Plus - 50% x 4 meses) o [Elle Digital + 365 Clásica + 2 ADICIONALES] (Carga: Digital Elle - Retención Tarjeta con Adicional - 50% x 4 meses) + CLARIN.COM bonificado al 100% (intranet p=25893) + REVENTA DEL CLUB.
- SOLO TARJETA $590 x 6 MESES -> [Elle Digital + 365 Clásica o Plus] o [Elle Digital + 365 Clásica + 2 ADICIONALES] + CLARIN.COM BONIFICADO AL 100% (intranet p=25893) + REVENTA DEL CLUB.
- OLÉ DIGITAL $250 x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención OleD $250 x 6 meses).
- OLÉ DIGITAL $500 x 6 MESES + 365 Clásica + ABONO SUSCRIPTOR + REVENTA DEL CLUB (Carga: Paywall Olé - Retención Olé Clásica - Retención OleD $500 x 6 meses).
- CLARIN.COM ANUAL $6300 (no otorga credencial; Carga: Paywall Clarín - Retención Combo anual - Clarin.com Anual $6300).
- OLÉ DIGITAL ANUAL $4800 (no otorga credencial; Carga Olé: Paywall Olé - Retención Olé anual - Olé Digital Anual $4800).

>> CASO 1C: CLARIN.COM + OLÉ DIGITAL (C2):
[HERRAMIENTA OBLIGATORIA]
- ESCUCHA ACTIVA + CONECTOR EMPÁTICO -> Se podrá ofrecer cualquier herramienta (obligatoria de otro producto u optativas, a excepción del 100%).
[OPTATIVAS — MÍNIMO 2]
- CLARIN.COM ANUAL $10800 + 365 Clásica + REVENTA DEL CLUB (Carga: Paywall Clarín - Retención C2 Anual - Clarin.com + 365 Anual $10800).
- CAMBIO DE PRODUCTO SEGÚN INTERÉS DEL CLIENTE: Cambio a producto papel (con dto. en DIARIOS Y REVISTAS papel AGEA; Carga: Club - Club Inicial - 50% por 3 meses) + REVENTA DEL CLUB.
[CORPORATIVA + PAGA (Clarín+Olé Digital)]
- Ofrecer como mínimo 2 herramientas optativas, adecuando al caso y priorizando descuentos sobre el producto pago que el suscriptor tiene.

====================================================================
COMBO 2: SOLO TARJETA (ELLE DIGITAL — Vigente desde 25.11.2025)
====================================================================
[HERRAMIENTA OBLIGATORIA — Solo Tarjeta (Elle Digital)]
- ESCUCHA ACTIVA + CONECTOR EMPÁTICO ->
  * SOLO TARJETA 50% x 4 MESES -> [Elle Digital + 365 Clásica o Plus] (Carga: Digital Elle - Retencion Tarjeta Clásica/Elle Digital Plus - 50% x 4 meses)
    O SOLO TARJETA 50% x 4 MESES -> [Elle Digital + 365 Clásica + 2 ADICIONALES] (Carga: Digital Elle - Retención Tarjeta con Adicional - 50% x 4 meses)
  * + CLARIN.COM BONIFICADO AL 100% (Carga: http://intranet365.agea.com.ar/?p=25893) + REVENTA DEL CLUB.
  * REGLA CLARIN.COM 100%: Si el cliente YA tiene CLARIN.COM bonificado al 100%, se deberá mencionar este beneficio como parte de la Reventa del Club; de no tenerlo, deberá ofrecerse junto a la 1ra herramienta.
[OPTATIVAS — MÍNIMO 2]
- SOLO TARJETA $590 x 6 MESES -> [Elle Digital + 365 Clásica o Plus] o [Elle Digital + 365 Clásica + 2 ADICIONALES] + CLARIN.COM BONIFICADO AL 100% + REVENTA DEL CLUB.
- CLARIN.COM $590 x 6 MESES + 365 Clásica o Plus (según preferencia) + ABONO SUSCRIPTOR + REVENTA DEL CLUB.
- CLARÍN + OLÉ $590 x 6 MESES (no otorga credencial).
- CLARIN.COM 50% x 6 MESES (no otorga credencial).
- CLARIN.COM a $400 x 6 MESES + TARJETA VIRTUAL o CLARIN.COM a $400 x 6 MESES (no otorga credencial).
- OLÉ DIGITAL $250 x 6 MESES (no otorga credencial).
- OLÉ DIGITAL $500 x 6 MESES + 365 Clásica + ABONO SUSCRIPTOR + REVENTA DE CLUB.
- COMBO ANUAL CLARÍN A $6300 (no otorga credencial).
- OLÉ DIGITAL ANUAL $4800 (no otorga credencial).
- CLARIN.COM ANUAL $10800 + 365 Clásica.
- CAMBIO DE PRODUCTO Papel (Club - Club Inicial - 50% por 3 meses) + REVENTA DEL CLUB.
[CORPORATIVA + PAGA (Elle Digital)]
- Ofrecer mínimo 2 herramientas optativas priorizando descuentos sobre el producto pago.

====================================================================
COMBO 3: OLÉ DIGITAL (C1) MENSUAL O ANUAL (Vigente desde 25.11.2025)
====================================================================
- NOTA KIOSCO OLÉ (Olé Epaper): Como no hay descuentos para ese producto, usar este cuadro aplicando el escalonamiento según motivo de baja; el descuento se aplica en el nuevo producto.
>> POR PRODUCTO (Olé Digital C1 Mensual o Anual):
  [OBLIGATORIA] ESCUCHA ACTIVA + CONECTOR EMPÁTICO -> OLÉ DIGITAL $250 x 6 meses (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención OleD $250 x 6 meses) + REVENTA DE PRODUCTO.
  [OPTATIVAS — MÍNIMO 2]
  - OLÉ DIGITAL $125 x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención OleD $125 x 6 meses).
  - OLÉ DIGITAL 50% x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención 6 meses al 50%).
  - OLÉ DIGITAL $500 x 6 MESES + 365 Clásica + ABONO SUSCRIPTOR (Carga: Paywall Olé - Retención Olé Clásica - Retención OleD $500 x 6 meses).
  - OLÉ DIGITAL bonificado al 100% x 3 MESES (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención Olé 100% x 3 meses).
  - OLÉ DIGITAL bonificado al 100% x 6 MESES (no otorga credencial; Carga: Paywall Olé - Retención Olé - Retención 100% x 6 meses).
  - CLARÍN + OLÉ $590 x 6 MESES (no otorga credencial).
  - CLARIN.COM $590 x 6 MESES + 365 Clásica o Plus + ABONO SUSCRIPTOR.
  - CLARIN.COM 50% x 6 MESES (no otorga credencial).
  - CLARIN.COM $400 x 6 MESES (no otorga credencial).
  - SOLO TARJETA 50% x 4 MESES [Elle Digital + 365 Clásica/Plus o +2 Adicionales] + CLARIN.COM 100%.
  - SOLO TARJETA $590 x 6 MESES [Elle Digital + 365 Clásica/Plus o +2 Adicionales] + CLARIN.COM 100%.
  - CLARIN.COM ANUAL $6300 (no otorga credencial).
  - OLÉ DIGITAL ANUAL $4800 (no otorga credencial).
  - CLARIN.COM ANUAL $10800 + 365 Clásica.
  - CAMBIO DE PRODUCTO Papel (Club - Club Inicial - 50% por 3 meses).
>> POR MOTIVO DE BAJA EN OLÉ DIGITAL:
  - No lee el diario / No lee ni usa tarjeta / No usa tarjeta / No le gustan beneficios / Problemas económicos / Incremento de costo:
    * Obligatoria: OLÉ DIGITAL $500 x 6 meses + 365 Clásica + ABONO SUSCRIPTOR + REVENTA DEL CLUB.
    * Optativas (MÍNIMO 2): OLÉ DIGITAL 50% x 6 MESES + 365 Clásica (Carga: Retención 6 meses al 50%) + 50% BONIF ABONO SUSCRIPTOR (Carga CRM: "Disconformidad abono suscriptor" - "Cliente reclama bonif" - "Bonificación por 6 meses al 50%") + REVENTA DEL CLUB; CLARÍN + OLÉ $590 x 6m; CLARIN.COM $590 x 6m + 365 Clásica/Plus + Abono + Reventa; CLARIN.COM 50% x 6m; CLARIN.COM $400 x 6m.
  - Problemas con Beneficios / Facturación / Tarjeta No recibida / Problemas técnicos:
    * Obligatorias: 1) RECLAMO PRIORIDAD ALTA + REVENTA DEL CLUB; 2) OLÉ DIGITAL $500 x 6 MESES + 365 Clásica + ABONO SUSCRIPTOR + REVENTA DEL CLUB.
    * Optativas (MÍNIMO 2): SOLO TARJETA 50% x 4m (+ Clarin.com 100% + Reventa); SOLO TARJETA $590 x 6m (+ Clarin.com 100% + Reventa); CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800; CLARIN.COM ANUAL $10800 + 365 Clásica + Reventa; OLÉ DIGITAL $250 x 6m; CAMBIO A PRODUCTO PAPEL (Club Inicial 50% x 3m + Reventa).
  - No quiere abonar Abono Suscriptor:
    * Obligatorias: 1) DEVOLUCIÓN ABONO SUSCRIPTOR 2 MESES (CRM) + REVENTA DEL CLUB; 2) BONIFICACIÓN ABONO SUSCRIPTOR 100% X 3 MESES o 100% X 6 MESES (CRM) + REVENTA DEL CLUB.
    * Optativas (MÍNIMO 2): SOLO TARJETA 50% x 4m (+ Clarin.com 100%); SOLO TARJETA $590 x 6m (+ Clarin.com 100%); CLARIN.COM 50% x 6m; CLARIN.COM $400 x 6m; OLÉ DIGITAL $250 x 6m; CLARÍN + OLÉ $590 x 6m; CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800.
  - Corporativa + Paga: Ofrecer mínimo 2 herramientas optativas **A EXCEPCIÓN DE 100% por 3 y 6 meses**.

====================================================================
COMBO 4: CLARÍN Y OLÉ PAPEL — DIARIOS AGEA (Vigente desde 25.11.2025)
(En Papel se debe ofrecer COMO MÍNIMO 1 Herramienta Optativa)
====================================================================
- Motivo: No lee el diario / No lee el diario ni usa la tarjeta / No usa la tarjeta / No le gustan los beneficios:
  * Obligatorias:
    1) 50% x 12 MESES (SOLO DIARIOS AGEA) + 365 Clásica o Plus + 50% BONIF ABONO SUSCRIPTOR x 12 MESES + REVENTA DEL CLUB (Carga WCC: Club - Retención/Retención Plus - "Retención 50% por 12 meses" | Carga CRM: "Disconformidad abono suscriptor" - "Cliente reclama bonif" - "Bonificación por 12 meses al 50%").
    2) OFRECER DIGITAL CON O SIN 365 SEGÚN PRODUCTO Y VOZ DEL CLIENTE: Si tiene DIARIO CLARÍN -> CLARIN.COM MENSUAL (combo 1, 2 o 3) o ANUAL (combo 1); Si tiene DIARIO OLÉ -> OLÉ DIGITAL MENSUAL (combo 1 o 2) o ANUAL (combo 1) + REVENTA DEL CLUB (si ofrece Tarjeta).
  * Optativas (MÍNIMO 1): SOLO TARJETA 50% x 4 MESES [Elle Digital + 365 Clásica/Plus o +2 Adicionales] + CLARIN.COM bonificado 100% + REVENTA DEL CLUB.
- Motivo: Problemas económicos / Incremento costo / Suscripción sin consentimiento / Promoción mal informada:
  * Obligatorias:
    1) 50% x 6 MESES (SOLO DIARIOS AGEA) + 365 Clásica o Plus + 50% BONIF ABONO SUSCRIPTOR x 6 MESES + REVENTA DEL CLUB (Carga WCC: Club - Retención/Retención Plus - Retención 6 meses al 50% | CRM: Bonificación por 6 meses al 50%).
    2) 50% x 12 MESES (SOLO DIARIOS AGEA) + 365 Clásica o Plus + 50% BONIF ABONO SUSCRIPTOR x 12 MESES + REVENTA DEL CLUB.
  * Optativas (MÍNIMO 1): SOLO TARJETA $590 x 6m (+ Clarin.com 100% + Reventa); CLARIN.COM a $590 x 6m + 365 Clásica/Plus + Abono + Reventa; CLARIN.COM 50% x 6m (sin credencial).
- Motivo: Problemas con Beneficios / Vendedor / Facturación / Falta de entrega / Tarjeta no recibida:
  * Obligatorias:
    1) RECLAMO PRIORIDAD ALTA + REVENTA DEL CLUB.
    2) 50% x 6 MESES (SOLO DIARIOS AGEA) + 365 Clásica o Plus + 50% BONIF ABONO SUSCRIPTOR x 6 MESES + REVENTA DEL CLUB.
    3) 50% x 12 MESES (SOLO DIARIOS AGEA) + 365 Clásica o Plus + 50% BONIF ABONO SUSCRIPTOR x 12 MESES + REVENTA DEL CLUB.
  * Optativas (MÍNIMO 1): OLÉ DIGITAL $125 x 6m; OLÉ DIGITAL $250 x 6m; OLÉ DIGITAL $500 x 6m + 365 Clásica + Abono + Reventa; CLARIN.COM $400 x 6m; CAMBIO DE PRODUCTO (Cambio de Frecuencia sin dto. o Cambio a producto papel Club Inicial 50% x 3m + Reventa); CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800; CLARIN.COM ANUAL $10800 + 365 Clásica + Reventa.
- Motivo: No quiere abonar Abono Suscriptor:
  * Obligatorias: 1) DEVOLUCIÓN ABONO SUSCRIPTOR 2 MESES (CRM) + REVENTA DEL CLUB; 2) BONIFICACIÓN ABONO SUSCRIPTOR 100% X 3 MESES o 100% X 6 MESES (CRM) + REVENTA DEL CLUB.
  * Optativas (MÍNIMO 1): SOLO TARJETA 50% x 4m; SOLO TARJETA $590 x 6m; CLARIN.COM 50% x 6m; CLARIN.COM $400 x 6m; CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800; CLARIN.COM ANUAL $10800 + 365 Clásica + Reventa.
- Motivo: Mudanza Fuera del ámbito de distribución:
  * Obligatorias: Mudanza fuera del país -> CLARIN.COM a $400 x 6 MESES (no otorga credencial); Mudanza dentro del país -> CLARIN.COM a $590 x 6 MESES + 365 Clásica o Plus + ABONO SUSCRIPTOR + REVENTA DEL CLUB.
  * Optativas (MÍNIMO 1): CLARIN.COM $590 x 6m + 365 + Abono; SOLO TARJETA 50% x 4m; SOLO TARJETA $590 x 6m; CLARIN.COM 50% x 6m; CAMBIO DE Frecuencia/Producto Papel (Club Inicial 50% x 3m); CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800; CLARIN.COM ANUAL $10800 + 365 Clásica + Reventa.
- Corporativa + Paga: Ofrecer mínimo 2 herramientas optativas **A EXCEPCIÓN DE 100% por 3 y 6 meses**.

====================================================================
COMBO 5: REVISTAS AGEA PAPEL (Vigente desde 25.11.2025)
(En Revistas AGEA Papel se debe ofrecer COMO MÍNIMO 2 Herramientas Optativas)
====================================================================
- Motivo: Problemas económicos / Incremento costo / Suscripción sin consentimiento / Promoción mal informada / No lee el diario ni usa la tarjeta / No lee el diario / No usa la tarjeta o no le gustan los beneficios:
  * Obligatoria: SOLO SOBRE REVISTAS AGEA -> 40% x 6 MESES + 365 Clásica o Plus + ABONO SUSCRIPTOR + REVENTA DEL CLUB (Carga WCC: Club - Retención Revistas/Retención Revistas Plus - Retención 40% x 6 meses).
  * Optativas (MÍNIMO 2): CLARIN.COM a $590 x 6m + 365 Clásica/Plus + Abono + Reventa; SOLO TARJETA 50% x 4m (+ Clarin.com 100% + Reventa); SOLO TARJETA $590 x 6m (+ Clarin.com 100% + Reventa); CLARIN.COM 50% x 6m (sin credencial).
- Motivo: Problemas con Beneficios / Vendedor / Facturación / Falta de entrega / Tarjeta no recibida:
  * Obligatorias:
    1) RECLAMO PRIORIDAD ALTA + REVENTA DEL CLUB.
    2) SOLO SOBRE REVISTAS AGEA -> 50% x 6 MESES + 365 Clásica o Plus (Carga WCC: Club - Retención Revistas/Retención Revistas Plus - Retención 6 meses al 50%) + 50% BONIF ABONO SUSCRIPTOR (Carga CRM: "Disconformidad abono suscriptor" - "Cliente reclama bonif" - "Bonificación por 6 meses al 50%") + REVENTA DEL CLUB.
  * Optativas (MÍNIMO 2): CLARIN.COM $400 x 6m (sin credencial); CAMBIO DE PRODUCTO (Cambio de Frecuencia sin dto. o Cambio a producto papel Club Inicial 50% x 3m + Reventa); CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800.
- Motivo: No quiere abonar Abono Suscriptor:
  * Obligatorias: 1) DEVOLUCIÓN ABONO SUSCRIPTOR 2 MESES (CRM) + REVENTA DEL CLUB; 2) BONIFICACIÓN ABONO SUSCRIPTOR 100% X 3 MESES o 100% X 6 MESES (CRM) + REVENTA DEL CLUB.
  * Optativas (MÍNIMO 2): CLARIN.COM 50% x 6m; CLARIN.COM $400 x 6m; CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800; SOLO TARJETA 50% x 4m (+ Clarin.com 100%); SOLO TARJETA $590 x 6m (+ Clarin.com 100%).
- Motivo: Mudanza Fuera del ámbito de distribución:
  * Obligatorias: Mudanza fuera del país -> CLARIN.COM a $400 x 6 MESES (sin credencial); Mudanza dentro del país -> CLARIN.COM a $590 x 6 MESES + 365 Clásica o Plus + ABONO SUSCRIPTOR + REVENTA DEL CLUB.
  * Optativas (MÍNIMO 2): CLARIN.COM $590 x 6m + 365 + Abono; SOLO TARJETA 50% x 4m; SOLO TARJETA $590 x 6m; CLARIN.COM 50% x 6m; CAMBIO DE Frecuencia/Producto Papel (Club Inicial 50% x 3m); CLARIN.COM ANUAL $6300; OLÉ DIGITAL ANUAL $4800.
- Corporativa + Paga: Ofrecer mínimo 2 herramientas optativas **A EXCEPCIÓN DE 100% por 3 y 6 meses**.`;
