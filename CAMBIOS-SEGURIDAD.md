# Cambios de seguridad

## 1. Login, superusuario y roles (2026-12-01)
- Todas las rutas `/api/*` (salvo `/api/health`) exigen sesión de Google (Firebase) y una cuenta con rol.
- **Superusuario:** se define en el servidor con `SUPERADMIN_EMAILS="vos@empresa.com"`. Puede todo, incluido crear administradores. No se puede crear ni borrar desde la app.
- **Pestaña "Usuarios"** (visible para superusuario y administradores): crear usuarios por mail de Google, cambiar el rol, activar/desactivar y borrar. Se guardan en la tabla `app_users` de Postgres, que se crea sola al primer uso.
- **Roles:**

  | Rol | Ver reportes | Auditar chats | Entrenar IA | Motor autónomo | Gestionar usuarios |
  |---|---|---|---|---|---|
  | Superusuario | ✓ | ✓ | ✓ | ✓ | ✓ (también administradores) |
  | Administrador | ✓ | ✓ | ✓ | ✓ | ✓ (menos administradores) |
  | Supervisor | ✓ | ✓ | ✓ | ✓ | |
  | Auditor | ✓ | ✓ | | | |
  | Solo lectura | ✓ | | | | |

  "Entrenar IA" = glosario, promociones, ejemplos de autoalimentación y backup de conocimiento.
- Nadie puede modificarse ni borrarse a sí mismo. Un usuario desactivado no entra aunque su dominio esté en `ALLOWED_DOMAINS`.
- Opcional: `ALLOWED_EMAILS` / `ALLOWED_DOMAINS` dejan entrar a cuentas no cargadas con `ALLOWED_DEFAULT_ROLE` (por defecto "lector").
- Si no hay superusuario, ni usuarios cargados, ni lista ALLOWED_*, **nadie entra** (falla cerrado).
- El servidor controla cada permiso; la app además oculta las pestañas y botones que el rol no puede usar.
- Un cambio de rol se aplica al instante en el mismo servidor; si hay varias instancias, puede tardar hasta 30 segundos.
- Archivos: `src/auth/roles.ts`, `src/middleware/auth.ts`, `src/db/appUsers.ts`, `src/db/schema.ts`, `server.ts`, `src/contexts/AuthContext.tsx`, `src/components/UserManagementPanel.tsx`, `src/App.tsx`, `src/lib/apiFetch.ts`.

## 2. Datos personales enmascarados antes de la IA
- `src/utils/piiMask.ts` reemplaza DNI, CUIT/CUIL, teléfonos, mails, tarjetas, CBU y domicilios por marcadores (`[DNI_1]`, `[TEL_1]`, …) antes de mandar el chat, los metadatos, el contexto de CRM/Botmaker y los ejemplos de entrenamiento a Gemini/Copilot.
- Los números de reclamo / CTR / ticket / gestión **no** se enmascaran, porque la auditoría los necesita.
- La IA ya no extrae el DNI: lo completa el servidor desde el formulario o desde el chat original.
- La transcripción que vuelve al navegador y se guarda en la auditoría queda enmascarada.
- En pantalla, PDF y CSV el DNI se ve como `34.***.890`, y ya no va en el nombre de los archivos exportados.

## Límites conocidos
- PDF y capturas se mandan como imagen a Gemini para extraer el texto; ese paso no se puede enmascarar antes del envío.
- Nombres de clientes no se enmascaran.
- El enmascarado es por patrones: un número de 7-8 dígitos sin etiqueta ("reclamo", "CTR", "ticket"…) se trata como DNI.
- Cada usuario sigue viendo solo las auditorías que guardó él en la base (como antes); los roles no comparten auditorías entre usuarios.
