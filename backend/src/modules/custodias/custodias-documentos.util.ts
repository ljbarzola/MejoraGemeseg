// Reglas puras de los documentos que recibe el cliente (2026-12-03, Fase D): control de documentos (BASC/ISO), qué
// documentos se envían y la protección de correos fuera de producción. Sin base de datos, para poder probarlas.

export const TIPOS_DOCUMENTO = ['GUIA', 'TRAZABILIDAD'] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];

export const ETIQUETA_DOCUMENTO: Record<TipoDocumento, string> = {
  GUIA: 'Guía de custodia',
  TRAZABILIDAD: 'Reporte de trazabilidad',
};

export const esTipoDocumento = (v: unknown): v is TipoDocumento =>
  typeof v === 'string' && (TIPOS_DOCUMENTO as readonly string[]).includes(v);

// ───────────────────────────── Control de documentos ─────────────────────────────

export interface ControlDocumento {
  codigo: string;
  version: string;
  /** «aaaa-mm-dd» o null. */
  vigenteDesde: string | null;
  mostrar: boolean;
}

export type ControlDocumentos = Record<TipoDocumento, ControlDocumento>;

export const MAX_CODIGO_DOCUMENTO = 40;
export const MAX_VERSION_DOCUMENTO = 20;

export const CONTROL_DOCUMENTO_VACIO: ControlDocumento = {
  codigo: '',
  version: '',
  vigenteDesde: null,
  mostrar: true,
};

export const controlDocumentosVacio = (): ControlDocumentos => ({
  GUIA: { ...CONTROL_DOCUMENTO_VACIO },
  TRAZABILIDAD: { ...CONTROL_DOCUMENTO_VACIO },
});

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** «aaaa-mm-dd» que además es un día real del calendario. */
export function esDiaValido(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [a, m, d] = v.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return (
    f.getUTCFullYear() === a &&
    f.getUTCMonth() === m - 1 &&
    f.getUTCDate() === d
  );
}

/** Lo guardado en la columna JSONB (nulo o roto = vacío). Nunca lanza: lo leído de la base se toma con tolerancia. */
export function resolverControlDocumentos(
  guardado: unknown,
): ControlDocumentos {
  const r = controlDocumentosVacio();
  if (!esObjeto(guardado)) return r;
  for (const tipo of TIPOS_DOCUMENTO) {
    const g = guardado[tipo];
    if (!esObjeto(g)) continue;
    r[tipo] = {
      codigo:
        typeof g.codigo === 'string'
          ? g.codigo.trim().slice(0, MAX_CODIGO_DOCUMENTO)
          : '',
      version:
        typeof g.version === 'string'
          ? g.version.trim().slice(0, MAX_VERSION_DOCUMENTO)
          : '',
      vigenteDesde: esDiaValido(g.vigenteDesde) ? g.vigenteDesde : null,
      mostrar: g.mostrar !== false,
    };
  }
  return r;
}

/**
 * Aplica lo que llegó en un PUT sobre lo que ya había: solo cambian los tipos y los campos que vienen. Lanza Error con
 * un mensaje en español (el servicio lo convierte en 400).
 */
export function normalizarControlDocumentos(
  entrada: unknown,
  actual: ControlDocumentos,
): ControlDocumentos {
  if (!esObjeto(entrada))
    throw new Error('El control de documentos no es válido.');
  const r: ControlDocumentos = {
    GUIA: { ...actual.GUIA },
    TRAZABILIDAD: { ...actual.TRAZABILIDAD },
  };
  for (const [clave, valor] of Object.entries(entrada)) {
    if (!esTipoDocumento(clave))
      throw new Error('Ese tipo de documento no existe.');
    if (!esObjeto(valor))
      throw new Error('El control de documentos no es válido.');
    const nombre = ETIQUETA_DOCUMENTO[clave].toLowerCase();
    const c = r[clave];
    if (valor.codigo !== undefined) {
      if (valor.codigo !== null && typeof valor.codigo !== 'string')
        throw new Error(`El código de la ${nombre} no es válido.`);
      const t = (valor.codigo ?? '').trim();
      if (t.length > MAX_CODIGO_DOCUMENTO) {
        throw new Error(
          `El código de la ${nombre} puede tener hasta ${MAX_CODIGO_DOCUMENTO} caracteres.`,
        );
      }
      c.codigo = t;
    }
    if (valor.version !== undefined) {
      if (
        valor.version !== null &&
        typeof valor.version !== 'string' &&
        typeof valor.version !== 'number'
      ) {
        throw new Error(`La versión de la ${nombre} no es válida.`);
      }
      const t = String(valor.version ?? '').trim();
      if (t.length > MAX_VERSION_DOCUMENTO) {
        throw new Error(
          `La versión de la ${nombre} puede tener hasta ${MAX_VERSION_DOCUMENTO} caracteres.`,
        );
      }
      c.version = t;
    }
    if (valor.vigenteDesde !== undefined) {
      if (valor.vigenteDesde === null || valor.vigenteDesde === '')
        c.vigenteDesde = null;
      else if (esDiaValido(valor.vigenteDesde))
        c.vigenteDesde = valor.vigenteDesde;
      else
        throw new Error(`La fecha de vigencia de la ${nombre} no es válida.`);
    }
    if (valor.mostrar !== undefined) {
      if (typeof valor.mostrar !== 'boolean')
        throw new Error(`«Mostrar» de la ${nombre} no es válido.`);
      c.mostrar = valor.mostrar;
    }
  }
  return r;
}

/** «aaaa-mm-dd» → «dd/mm/aaaa». */
export function diaLegible(dia: string | null): string {
  if (!dia || !esDiaValido(dia)) return '';
  const [a, m, d] = dia.split('-');
  return `${d}/${m}/${a}`;
}

/**
 * La línea de la cabecera: «Código: FOR-SC-119 · Versión 02 · Vigente desde 01/03/2026». Null si no se debe mostrar o
 * no hay nada escrito (solo se imprime lo que está puesto).
 */
export function lineaControlDocumento(
  c: ControlDocumento | null | undefined,
): string | null {
  if (!c || !c.mostrar) return null;
  const partes = [
    c.codigo ? `Código: ${c.codigo}` : '',
    c.version ? `Versión ${c.version}` : '',
    c.vigenteDesde ? `Vigente desde ${diaLegible(c.vigenteDesde)}` : '',
  ].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}

// ───────────────────────────── Qué documentos se envían ─────────────────────────────

/**
 * Limpia la lista de documentos de un envío: sin repetidos, en el orden de siempre (guía primero) y al menos uno.
 * `undefined` = el valor por defecto. Lanza Error con un mensaje en español.
 */
export function normalizarDocumentos(
  valor: unknown,
  defecto: TipoDocumento[] = ['GUIA'],
): TipoDocumento[] {
  if (valor === undefined || valor === null) return [...defecto];
  if (!Array.isArray(valor))
    throw new Error('La lista de documentos no es válida.');
  const vistos = new Set<TipoDocumento>();
  for (const v of valor) {
    if (!esTipoDocumento(v)) throw new Error('Ese documento no existe.');
    vistos.add(v);
  }
  if (vistos.size === 0) throw new Error('Elige al menos un documento.');
  return TIPOS_DOCUMENTO.filter((t) => vistos.has(t));
}

/** Lo guardado en la columna JSONB de la configuración (nulo o roto = los dos). */
export function resolverDocumentosAutomaticos(
  guardado: unknown,
): TipoDocumento[] {
  if (Array.isArray(guardado)) {
    const lista = TIPOS_DOCUMENTO.filter((t) => guardado.includes(t));
    if (lista.length > 0) return lista;
  }
  return [...TIPOS_DOCUMENTO];
}

/** «Guía de custodia», «Guía de custodia y reporte de trazabilidad». */
export function listaDocumentos(docs: TipoDocumento[]): string {
  const nombres = docs.map((d) => ETIQUETA_DOCUMENTO[d]);
  if (nombres.length <= 1) return nombres[0] ?? '';
  return `${nombres[0]} y ${nombres[1].charAt(0).toLowerCase()}${nombres[1].slice(1)}`;
}

/** Asunto del correo según lo que se adjunta: solo la guía conserva el asunto configurado por la empresa. */
export function asuntoPorDocumentos(
  docs: TipoDocumento[],
  asuntoConfigurado: string,
): string {
  if (docs.length === 1 && docs[0] === 'GUIA') return asuntoConfigurado;
  return `${listaDocumentos(docs)} {guia}`;
}

// ───────────────────────────── Correos fuera de producción ─────────────────────────────

/** Cuentas de prueba a las que se puede enviar fuera de producción si no se configura la variable. */
export const CORREOS_PRUEBA_DEFECTO = ['test@gemeseg.com'];

/** La lista permitida: variable `CORREO_PRUEBA_PERMITIDOS` (separada por comas) o la de por defecto. En minúsculas. */
export function correosPruebaPermitidos(
  variable: string | undefined | null,
): string[] {
  const lista = (variable ?? '')
    .split(/[,;\s]+/)
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  return lista.length ? [...new Set(lista)] : [...CORREOS_PRUEBA_DEFECTO];
}

/**
 * Seguridad: fuera de producción solo se envía a las cuentas de prueba permitidas; cualquier otra dirección se omite.
 * En producción no se filtra nada.
 */
export function filtrarCorreosPorEntorno(
  correos: string[],
  opciones: { produccion: boolean; permitidos: string[] },
): { enviar: string[]; omitidos: string[] } {
  if (opciones.produccion) return { enviar: [...correos], omitidos: [] };
  const ok = new Set(opciones.permitidos.map((c) => c.toLowerCase()));
  const enviar: string[] = [];
  const omitidos: string[] = [];
  for (const c of correos)
    (ok.has(c.trim().toLowerCase()) ? enviar : omitidos).push(c);
  return { enviar, omitidos };
}

// ───────────────────────────── Destinatarios sugeridos ─────────────────────────────

export type OrigenDestinatario = 'CLIENTE' | 'CONTACTO' | 'HISTORIAL';

export interface DestinatarioSugerido {
  correo: string;
  nombre: string;
  etiqueta: string;
  origen: OrigenDestinatario;
  marcadoPorDefecto: boolean;
}

/** Junta fuentes en una sola lista sin repetidos (el primero que llega manda, sin importar mayúsculas). */
export function unirDestinatarios(
  fuentes: DestinatarioSugerido[][],
): DestinatarioSugerido[] {
  const vistos = new Set<string>();
  const lista: DestinatarioSugerido[] = [];
  for (const fuente of fuentes) {
    for (const d of fuente) {
      const correo = d.correo.trim().toLowerCase();
      if (!correo || vistos.has(correo)) continue;
      vistos.add(correo);
      lista.push({ ...d, correo });
    }
  }
  return lista;
}
