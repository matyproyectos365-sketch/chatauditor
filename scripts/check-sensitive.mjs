#!/usr/bin/env node
// Revisa qué archivos se publicarían en GitHub y avisa si alguno parece sensible.
// Uso: npm run check:publish   (sale con código 1 si encuentra algo)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const IGNORE_DIRS = new Set(['node_modules', 'dist', '.git']);

function listFiles() {
  try {
    const out = execSync('git ls-files --cached --others --exclude-standard', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
    return { files: out.toString().split('\n').filter(Boolean), viaGit: true };
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir)) {
        if (IGNORE_DIRS.has(name)) continue;
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        if (st.isDirectory()) walk(full);
        else files.push(path.relative(root, full));
      }
    };
    walk(root);
    return { files, viaGit: false };
  }
}

const BAD_NAME = [
  { re: /(^|\/)\.env(\.|$)(?!example)/, why: 'archivo de entorno' },
  { re: /\.(pem|key|p12)$/i, why: 'clave privada' },
  { re: /(service-account|adminsdk|credentials).*\.json$/i, why: 'credenciales' },
  { re: /\.(pdf|csv|xlsx?|eml)$/i, why: 'posible auditoría / chat / planilla con datos reales' },
  { re: /\.(png|jpe?g|webp)$/i, why: 'posible captura de conversación' },
  { re: /(^|\/)(data|datos-reales|backups|\.aistudio)\//, why: 'carpeta de datos reales o backups' },
  { re: /(backup|training_examples).*\.json$/i, why: 'backup / casos de entrenamiento' }
];
const BAD_CONTENT = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: 'clave privada' },
  { re: /"private_key"\s*:/, why: 'credencial de servicio' },
  { re: /\bDNI[\s:#-]*(?!00)\d{1,2}\.?\d{3}\.?\d{3}\b/i, why: 'DNI (los de demostración empiezan con 00)' },
  { re: /\b(?:AIza[0-9A-Za-z_-]{35})\b/, why: 'clave de API de Google' }
];
// Archivos de configuración de ejemplo o de dependencias (no contienen secretos).
const ALLOW = new Set(['.env.example', 'package-lock.json', 'bun.lock']);

const { files, viaGit } = listFiles();
const findings = [];
for (const f of files) {
  const norm = f.replace(/\\/g, '/');
  if (ALLOW.has(norm) || norm.startsWith('scripts/') || norm.startsWith('tests/')) continue;
  for (const r of BAD_NAME) if (r.re.test(norm)) findings.push(`${norm}: ${r.why}`);
  if (/\.(ts|tsx|js|mjs|json|md|txt|html)$/.test(norm)) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    for (const r of BAD_CONTENT) if (r.re.test(text)) findings.push(`${norm}: contiene ${r.why}`);
  }
}

console.log(viaGit ? 'Archivos que se publicarían (según git y .gitignore):' : 'Sin git: se revisaron todos los archivos (no se aplicó .gitignore).');
if (findings.length === 0) {
  console.log(`OK: ${files.length} archivos revisados, nada sensible detectado.`);
} else {
  console.log(`ATENCIÓN: ${findings.length} posible(s) dato(s) sensible(s):`);
  for (const f of findings) console.log(' - ' + f);
  process.exit(1);
}
