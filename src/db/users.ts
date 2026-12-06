import { and, eq, like, not } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    // Migración desde el login de Google: si ya hay datos guardados con el mismo
    // mail/usuario bajo un uid viejo de Firebase, se los asigna al usuario local
    // (así no se pierden sus auditorías, ejemplos ni respaldos).
    if (uid.startsWith('local:')) {
      const already = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid)).limit(1);
      if (!already[0]) {
        const legacy = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.email, email), not(like(users.uid, 'local:%'))))
          .limit(1);
        if (legacy[0]) {
          await db.update(users).set({ uid, updatedAt: new Date() }).where(eq(users.id, legacy[0].id));
        }
      }
    }
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || null
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName || null,
          updatedAt: new Date()
        }
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database error in getOrCreateUser:', error);
    throw new Error('No se pudo sincronizar el usuario con la base de datos.', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Database error in getUserByUid:', error);
    throw new Error('No se pudo consultar el usuario.', { cause: error });
  }
}
