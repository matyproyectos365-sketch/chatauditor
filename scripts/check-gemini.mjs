#!/usr/bin/env node
// Chequeo real con Gemini, en un comando, contra un AuditIA que ya está corriendo.
//
//   AUDITIA_URL=http://localhost:3000 AUDITIA_USER=supervisor1 AUDITIA_PASS='...' npm run check:gemini
//   ... npm run check:gemini -- --bench        (además corre el banco de pruebas, máx. 10 casos)
//
// Qué hace:
//   1. Inicia sesión con el usuario indicado (necesita permiso "auditar"; para --bench, "entrenar").
//   2. Muestra el estado del proveedor de IA (/api/llm/status).
//   3. Audita un chat de ejemplo (sin datos reales) y espera el resultado.
//   4. Muestra puntaje, dictamen, PEC, qué aprendizajes aprobados usó y si se aplicaron las reglas oficiales.
//   5. Con --bench: corre el banco de pruebas y muestra las métricas reales que devuelva.
// No inventa nada: si algo falla, muestra el error tal como lo devolvió el servidor y sale con código 1.

const base = (process.env.AUDITIA_URL || 'http://localhost:3000').replace(/\/$/, '');
const user = process.env.AUDITIA_USER;
const pass = process.env.AUDITIA_PASS;
const bench = process.argv.includes('--bench');

if (!user || !pass) {
  console.error('Faltan AUDITIA_USER y AUDITIA_PASS (un usuario de AuditIA con permiso para auditar).');
  process.exit(1);
}

let cookie = '';
async function call(method, path, body) {
  const headers = { 'x-auditia': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}
const fail = (msg, extra) => {
  console.error(`\n✗ ${msg}`);
  if (extra !== undefined) console.error(typeof extra === 'string' ? extra : JSON.stringify(extra, null, 2));
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SAMPLE_CHAT = `[10:02] Cliente: Hola, quiero dar de baja la suscripción digital porque aumentó mucho.
[10:03] Operador: Hola, gracias por escribirnos. ¿Me confirmás tu DNI para ubicar la cuenta?
[10:03] Cliente: Sí, 00999888.
[10:05] Operador: Gracias. Antes de avanzar, te puedo ofrecer 50% de descuento por 6 meses. Finalizado el plazo de la promoción abonarás el precio de lista vigente.
[10:06] Cliente: Bueno, si es así me quedo.
[10:07] Operador: Perfecto, ya quedó aplicado el descuento. ¿Te puedo ayudar en algo más?
[10:07] Cliente: No, gracias.`;

console.log(`AuditIA: ${base}`);
const login = await call('POST', '/api/auth/login', { username: user, password: pass });
if (login.status !== 200) fail(`Login rechazado (HTTP ${login.status})`, login.data);
if (login.data?.mustChangePassword) fail('El usuario tiene contraseña temporal: entrá una vez por la pantalla y elegí una propia.');
const me = await call('GET', '/api/me');
console.log(`✓ Sesión iniciada como ${me.data?.username} (${me.data?.role})`);

const llm = await call('GET', '/api/llm/status');
const providers = Array.isArray(llm.data?.providers) ? llm.data.providers : [];
console.log('Proveedores de IA:', providers.map((p) => `${p.name}: ${p.configured ? 'configurado' : 'SIN CONFIGURAR'} (${p.model})`).join(' · ') || JSON.stringify(llm.data));
if (!providers.some((p) => p.configured)) {
  fail('El servidor no tiene ningún proveedor de IA configurado. Definí GEMINI_API_KEY en el entorno del servidor y reinicialo.');
}

const start = await call('POST', '/api/audit/start', {
  chatTranscript: SAMPLE_CHAT,
  metadata: { canalAuditado: 'WhatsApp IN', motivoAuditoria: 'Chequeo técnico', dniCliente: '00999888' }
});
if (start.status !== 202) fail(`No se pudo iniciar la auditoría (HTTP ${start.status})`, start.data);
const jobId = start.data.jobId;
process.stdout.write(`Auditando con IA (trabajo ${jobId})`);
const t0 = Date.now();
let job;
while (Date.now() - t0 < 5 * 60_000) {
  await sleep(3000);
  job = await call('GET', `/api/audit/status/${jobId}`);
  if (job.data?.status !== 'processing') break;
  process.stdout.write('.');
}
console.log('');
if (!job || job.data?.status !== 'completed') {
  fail(`La auditoría no terminó bien: ${job?.data?.status || 'sin respuesta'}`, job?.data);
}
const r = job.data.result || {};
console.log(`✓ Auditoría completada en ${Math.round((Date.now() - t0) / 1000)} s`);
console.log(`  Puntaje: ${r.overallScore}`);
console.log(`  Dictamen: ${r.qaReport?.dictamenFinal ?? '(sin dictamen)'}`);
console.log(`  PEC: ${r.tuvoCritico ?? '(sin dato)'}`);
console.log(`  Proveedor usado: ${r.llmProviderUsed ?? '(no informado)'}`);
console.log(`  Referencia (auditRef): ${r.auditRef ?? '(no informada)'}`);
const used = Array.isArray(r.learningUsed) ? r.learningUsed : [];
console.log(`  Aprendizajes aprobados usados: ${used.length}${used.length ? ' → ' + used.map((u) => u.id ?? u).join(', ') : ''}`);
const ev = Array.isArray(r.revisionHumana?.evidencia) ? r.revisionHumana.evidencia : [];
const evCount = (st) => ev.filter((e) => e.estado === st).length;
console.log(
  `  Evidencia por criterio: ${evCount('verificada')} verificadas en el chat, ${evCount('omision')} omisiones, ` +
    `${evCount('no_encontrada')} citas que NO aparecen en el chat, ${evCount('sin_evidencia')} sin evidencia`
);
const motivos = Array.isArray(r.revisionHumana?.motivos) ? r.revisionHumana.motivos : [];
console.log(`  Puntos para revisión humana: ${motivos.length}`);
for (const m of motivos.slice(0, 10)) console.log(`    - ${m.label}: ${m.motivo}`);
if (r.auditRef) {
  const usage = await call('GET', `/api/learning/usage/${encodeURIComponent(r.auditRef)}`);
  console.log(`  Guardada para aprendizaje: ${usage.status === 200 ? 'sí' : `no (HTTP ${usage.status})`}`);
}

if (bench) {
  console.log('\nBanco de pruebas…');
  const run = await call('POST', '/api/learning/eval/run', { maxCases: 10 });
  if (run.status !== 202 && run.status !== 200) fail(`No se pudo correr el banco (HTTP ${run.status})`, run.data);
  const runId = run.data?.run?.id;
  let last = run.data?.run;
  const t1 = Date.now();
  while (last && ['corriendo', 'pendiente', 'en_curso', 'running'].includes(last.status) && Date.now() - t1 < 20 * 60_000) {
    await sleep(5000);
    const runs = await call('GET', '/api/learning/eval/runs');
    last = (runs.data?.runs || []).find((x) => x.id === runId) || last;
    process.stdout.write('.');
  }
  console.log('');
  console.log(`Estado: ${last?.status}`);
  console.log(JSON.stringify(last?.metrics ?? null, null, 2));
}
console.log('\nListo.');
