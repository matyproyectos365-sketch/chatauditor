# Publicar AuditIA en Render

El repo trae un `render.yaml` que crea todo de una vez: la app web y la base PostgreSQL, ya conectadas.

## Antes de empezar

Necesitás dos cosas:

1. **Clave de Gemini.** Se saca en https://aistudio.google.com/apikey.
2. **Contraseña inicial del super root.** Inventá una de 10 caracteres o más. Se usa una sola vez: al entrar, AuditIA te pide cambiarla.

## Pasos

1. Entrá a https://dashboard.render.com y registrate con tu cuenta de GitHub.
2. Arriba a la derecha: **New → Blueprint**.
3. Conectá GitHub si te lo pide y elegí el repo **chatauditor**.
4. Render lee el `render.yaml` y muestra lo que va a crear: el servicio web `auditia` y la base `auditia-db`.
5. Te pide los valores secretos:
   - `GEMINI_API_KEY`: la clave de Gemini.
   - `SUPERADMIN_INITIAL_PASSWORD`: la contraseña inicial del root.
   - `BOTMAKER_ACCESS_TOKEN`: dejalo vacío si todavía no lo tenés.
6. Tocá **Deploy Blueprint** (o **Apply**). La primera vez tarda unos minutos, porque instala y compila.
7. Cuando el servicio diga **Live**, abrí la dirección que muestra (algo como `https://auditia-xxxx.onrender.com`).
8. Entrá con usuario `root` y la contraseña inicial. Cambiala y desde **Usuarios** creá al resto.

Estos valores secretos quedan guardados en Render, nunca en GitHub. Para cambiarlos después: servicio `auditia` → **Environment**.

Cada vez que se actualiza `main` en GitHub, Render vuelve a publicar solo.

## Qué tiene el plan gratis

- **La app se duerme** después de 15 minutos sin uso. El primer ingreso después de eso tarda alrededor de un minuto en despertarla.
- **750 horas por mes** de servicio, que alcanza para tenerla prendida todo el mes.
- **La base de datos gratis vence a los 30 días.** Después hay 14 días para pasarla a un plan pago; si no, Render la **borra con todos los datos**: usuarios, auditorías y aprendizajes. Sirve para probar, no para trabajar en serio.

Condiciones de Render a diciembre de 2026: https://render.com/docs/free

## Base de datos que no vence

Para trabajar en serio, hay dos caminos:

- **Pasar la base de Render a un plan pago:** en `auditia-db` → **Upgrade**. No hay que cambiar nada más.
- **Usar una base gratis de otro proveedor** (por ejemplo Neon, https://neon.tech, cuyo plan gratis no vence):
  1. Creá la base en Neon y copiá su *connection string* (termina en `?sslmode=require`).
  2. En Render, servicio `auditia` → **Environment** → editá `DATABASE_URL` y pegá esa dirección.
  3. Guardá. La app se reinicia y crea sus tablas sola en la base nueva.
  4. Borrá `auditia-db` en Render para que no te avise del vencimiento.

## Si algo falla

- **No arranca:** servicio `auditia` → **Logs**. Si dice algo de la base de datos, revisá `DATABASE_URL`.
- **Perdiste la contraseña del root:** en **Environment** cargá una nueva `SUPERADMIN_INITIAL_PASSWORD` y agregá `SUPERADMIN_RESET_ON_START` = `true`. Guardá; al reiniciar, el root queda con esa contraseña y te pide cambiarla. Después de entrar, **borrá `SUPERADMIN_RESET_ON_START`**, porque si no se restablece en cada reinicio.
- **Las auditorías con IA no funcionan:** revisá que `GEMINI_API_KEY` esté cargada.
