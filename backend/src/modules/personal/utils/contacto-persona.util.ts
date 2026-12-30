/**
 * Un solo correo y un solo teléfono por persona (2026-12-30): manda el listado compartido («OpGuardia»).
 * La ficha y el contacto de Cumplimiento quedan como copias y respaldo: se leen solo si el listado está vacío, y cada
 * guardado actualiza las tres, para que una copia vieja no reaparezca ni pise a la nueva.
 */
export interface ContactoPersona {
  correo?: string | null;
  telefono?: string | null;
}

const texto = (v: unknown): string => String(v ?? '').trim();

async function claveYContacto(prisma: any, companyId: number, clave: string) {
  const filas = await prisma.$queryRaw`
    SELECT "id", "correo", "telefono" FROM "OpGuardia"
     WHERE "companyId" = ${companyId} AND ("claveRrhh" = ${clave} OR "cedula" = ${clave})
     ORDER BY ("claveRrhh" = ${clave}) DESC NULLS LAST, "id" LIMIT 1`;
  return (filas as { id: number; correo: string | null; telefono: string | null }[] | undefined)?.[0];
}

/** Lo que dice el listado; `null` en lo que esté vacío (ahí el que llama usa su respaldo). */
export async function leerContactoListado(prisma: any, companyId: number, clave: string): Promise<{ correo: string | null; telefono: string | null }> {
  const fila = clave ? await claveYContacto(prisma, companyId, clave) : undefined;
  return { correo: texto(fila?.correo) || null, telefono: texto(fila?.telefono) || null };
}

/** Pone sobre los campos de una ficha el correo y el teléfono del listado, cuando los tiene. */
export async function aplicarContactoListado<T extends Record<string, string>>(prisma: any, companyId: number, clave: string, campos: T): Promise<T> {
  const { correo, telefono } = await leerContactoListado(prisma, companyId, clave);
  const destino = campos as Record<string, string>;
  if (correo) destino.email = correo;
  if (telefono) destino.telefono = telefono;
  return campos;
}

/** Guarda el mismo dato en el listado, en la ficha (guardia o administrativo) y en Cumplimiento. `undefined` = no tocar. */
export async function guardarContacto(prisma: any, companyId: number, clave: string, datos: ContactoPersona): Promise<void> {
  if (!clave || (datos.correo === undefined && datos.telefono === undefined)) return;
  const correo = datos.correo === undefined ? undefined : texto(datos.correo) || null;
  const telefono = datos.telefono === undefined ? undefined : texto(datos.telefono) || null;

  const persona = await claveYContacto(prisma, companyId, clave);
  if (persona) {
    await prisma.$executeRaw`
      UPDATE "OpGuardia" SET
        "correo" = CASE WHEN ${correo !== undefined} THEN ${correo ?? null} ELSE "correo" END,
        "telefono" = CASE WHEN ${telefono !== undefined} THEN ${telefono ?? null} ELSE "telefono" END,
        "actualizadoEn" = now()
      WHERE "id" = ${persona.id} AND "companyId" = ${companyId}`;
  }

  const where = { companyId_cedula: { companyId, cedula: clave } };
  // La ficha del administrativo no tiene columna de correo: solo el campo.
  for (const [tabla, conColumnaCorreo] of [['guardiaFichaPersonal', true], ['administrativeStaffFicha', false]] as const) {
    const ficha = await prisma[tabla].findUnique({ where, select: { camposPersonalizados: true } });
    if (!ficha) continue;
    const campos = { ...((ficha.camposPersonalizados ?? {}) as Record<string, unknown>) };
    if (correo !== undefined) campos.email = correo ?? '';
    if (telefono !== undefined) campos.telefono = telefono ?? '';
    await prisma[tabla].update({
      where,
      data: {
        camposPersonalizados: campos,
        ...(correo !== undefined && conColumnaCorreo ? { email: correo } : {}),
        ...(telefono !== undefined ? { telefono } : {}),
      },
    });
  }

  if (correo) {
    await prisma.guardiaContacto.upsert({ where, create: { companyId, cedula: clave, email: correo }, update: { email: correo } });
  } else if (correo === null) {
    await prisma.guardiaContacto.deleteMany({ where: { companyId, cedula: clave } });
  }
}

const PARES = [['email', 'correo'], ['telefono', 'telefono']] as const;

/**
 * Al guardar una ficha: solo cuenta como cambio lo que la persona dejó distinto de lo que la pantalla mostraba.
 * Lo que no cambió se deja en la ficha tal como estaba guardado (en `guardados`), y no se copia ni se borra en otro lado.
 */
export function cambiosDeContacto(
  enviados: Record<string, unknown>,
  visible: Record<string, unknown>,
  crudo: Record<string, unknown> | null | undefined,
  guardados: Record<string, unknown>,
): ContactoPersona {
  const cambios: ContactoPersona = {};
  for (const [campo, dato] of PARES) {
    if (campo in enviados && texto(enviados[campo]) !== texto(visible[campo])) {
      cambios[dato] = texto(enviados[campo]);
    } else if (crudo && campo in crudo) {
      guardados[campo] = crudo[campo];
    } else {
      delete guardados[campo];
    }
  }
  return cambios;
}

/**
 * Al contratar: el correo y el teléfono de la ficha (o de la postulación) pasan al listado solo donde está vacío.
 * No borra ni reemplaza nada.
 */
export async function completarListado(prisma: any, companyId: number, clave: string, postulacion: ContactoPersona = {}): Promise<void> {
  const persona = clave ? await claveYContacto(prisma, companyId, clave) : undefined;
  if (!persona) return;
  const where = { companyId_cedula: { companyId, cedula: clave } };
  const select = { camposPersonalizados: true };
  const ficha =
    (await prisma.guardiaFichaPersonal.findUnique({ where, select })) ??
    (await prisma.administrativeStaffFicha.findUnique({ where, select }));
  const campos = (ficha?.camposPersonalizados ?? {}) as Record<string, unknown>;
  const candidatoCorreo = texto(campos.email) || texto(postulacion.correo);
  const correo = !texto(persona.correo) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidatoCorreo) ? candidatoCorreo : null;
  const telefono = !texto(persona.telefono) ? (texto(campos.telefono) || texto(postulacion.telefono)).slice(0, 30) || null : null;
  if (!correo && !telefono) return;
  await prisma.$executeRaw`
    UPDATE "OpGuardia" SET
      "correo" = COALESCE(NULLIF(trim("correo"), ''), ${correo}),
      "telefono" = COALESCE(NULLIF(trim("telefono"), ''), ${telefono}),
      "actualizadoEn" = now()
    WHERE "id" = ${persona.id} AND "companyId" = ${companyId}`;
}
