/** Foto de la base (solo nombres y cantidades) para saber si una mejora automática borró algo en producción. */

export interface FotoDatos {
  /** tabla → filas y columnas («nombre:tipo») */
  tablas: Record<string, { filas: number; columnas: string[] }>;
}

export interface FilaFoto {
  tabla: string;
  filas: number;
  columnas: string[];
}

/** Cuenta todas las tablas en UNA consulta de solo lectura. No lee el contenido de ninguna fila. */
export const SQL_FOTO = `
  SELECT t.table_name AS "tabla",
         (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', t.table_schema, t.table_name), false, true, '')))[1]::text::int AS "filas",
         (SELECT array_agg(c.column_name || ':' || c.udt_name ORDER BY c.column_name)
            FROM information_schema.columns c
           WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name)::text[] AS "columnas"
    FROM information_schema.tables t
   WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'`;

export function armarFoto(filas: FilaFoto[]): FotoDatos {
  return {
    tablas: Object.fromEntries(
      filas.map((f) => [
        f.tabla,
        { filas: Number(f.filas) || 0, columnas: f.columnas ?? [] },
      ]),
    ),
  };
}

/**
 * Qué se perdió entre las dos fotos. Entre ambas la gente sigue trabajando y puede borrar cosas a propósito, así que
 * unas pocas filas menos no son alarma: sí lo son una tabla o columna que falta, una tabla que quedó vacía o una caída grande.
 */
export function compararFotos(antes: FotoDatos, despues: FotoDatos): string[] {
  const problemas: string[] = [];
  for (const [tabla, a] of Object.entries(antes.tablas)) {
    const d = despues.tablas[tabla];
    if (!d) {
      problemas.push(`desapareció la tabla ${tabla}`);
      continue;
    }
    const faltan = a.columnas
      .filter((c) => !d.columnas.includes(c))
      .map((c) => c.split(':')[0]);
    if (faltan.length > 0)
      problemas.push(
        `${tabla}: faltan o cambiaron las columnas ${faltan.slice(0, 5).join(', ')}`,
      );
    const perdidas = a.filas - d.filas;
    if (a.filas > 0 && d.filas === 0) problemas.push(`${tabla} quedó vacía`);
    else if (perdidas > 20 && perdidas > a.filas * 0.1)
      problemas.push(`${tabla} perdió ${perdidas} registros`);
  }
  return problemas;
}
