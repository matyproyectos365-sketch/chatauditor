// Recuperación del super root: vuelve a poner la contraseña inicial, lo reactiva,
// lo desbloquea y cierra sus sesiones. Uso:
//   SUPERADMIN_INITIAL_PASSWORD='una-clave-larga' npm run root:reset
// Sin SUPERADMIN_INITIAL_PASSWORD genera una temporal y la muestra acá.
// En ambos casos pide cambiarla al entrar.
import 'dotenv/config';
import { ensureSuperRoot } from '../src/db/appUsers.ts';

try {
  const r = await ensureSuperRoot({ force: true, log: (m) => console.log(m) });
  console.log(`Listo. Usuario: ${r.username}`);
  process.exit(0);
} catch (err: any) {
  console.error('No se pudo restablecer el super root:', err?.message || err);
  process.exit(1);
}
