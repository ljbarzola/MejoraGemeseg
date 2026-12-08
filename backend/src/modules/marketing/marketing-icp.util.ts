/**
 * Perfil de cliente ideal (ICP) y puntaje de encaje de un prospecto.
 *
 * El ICP es de la empresa (uno por empresa) y entra al contexto de TODOS los prompts del agente
 * de campañas. El puntaje se calcula sin IA (gratis) con los campos fijos del Directorio de Ventas:
 * tipo de negocio y público/privado (SalesClient.extra), dirección y ciudad/provincia de sus oportunidades.
 */

import type { PrismaService } from '../../prisma/prisma.service';

export interface OpcionDirectorio {
  key: string;
  label: string;
}

/** Opciones de «Tipo de negocio» y «Público / Privado» del Directorio de Ventas de la empresa. */
export async function opcionesDirectorio(
  prisma: PrismaService,
  companyId: number,
): Promise<{ tiposNegocio: OpcionDirectorio[]; sectores: OpcionDirectorio[]; etiqueta: (clave: string) => string }> {
  const campos = await prisma.salesClientField
    .findMany({ where: { companyId, key: { in: ['tipo_negocio', 'sector'] } }, select: { key: true, options: true } })
    .catch(() => [] as Array<{ key: string; options: unknown }>);
  const leer = (key: string): OpcionDirectorio[] =>
    ((campos.find((c) => c.key === key)?.options ?? []) as Array<{ key?: unknown; label?: unknown }>)
      .map((o) => ({ key: typeof o?.key === 'string' ? o.key : '', label: typeof o?.label === 'string' ? o.label : '' }))
      .filter((o) => o.key && o.label);
  const tiposNegocio = leer('tipo_negocio');
  const sectores = leer('sector');
  const mapa = new Map([...tiposNegocio, ...sectores].map((o) => [o.key, o.label]));
  return { tiposNegocio, sectores, etiqueta: (clave: string) => mapa.get(clave) ?? clave };
}

export const TAMANIOS_ICP = [
  { key: 'MICRO', label: 'Micro (1 a 9 personas)' },
  { key: 'PEQUENA', label: 'Pequeña (10 a 49)' },
  { key: 'MEDIANA', label: 'Mediana (50 a 199)' },
  { key: 'GRANDE', label: 'Grande (200 o más)' },
  { key: 'PERSONA', label: 'Persona natural / hogar' },
];

export interface IcpDatos {
  /** Claves de «Tipo de negocio» del Directorio o texto libre. */
  industrias: string[];
  /** PUBLICO / PRIVADO / MIXTO (claves de «Público / Privado» del Directorio). */
  sectores: string[];
  tamanios: string[];
  /** Ciudades o provincias, tal como se escriben. */
  zonas: string[];
  /** Cargo de quien decide la compra (y quién influye). */
  cargos: string[];
  /** Problemas que el cliente ideal quiere resolver, uno por línea. */
  dolores: string;
  /** Señales de que está listo para comprar, una por línea. */
  senales: string;
  /** A quién NO conviene venderle. */
  excluir: string;
}

export const ICP_VACIO: IcpDatos = {
  industrias: [],
  sectores: [],
  tamanios: [],
  zonas: [],
  cargos: [],
  dolores: '',
  senales: '',
  excluir: '',
};

const lista = (v: unknown, maxItems = 12, maxLargo = 80): string[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLargo))
    .filter((x, i, arr) => x && arr.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)
    .slice(0, maxItems);

const textoLargo = (v: unknown, max = 1500): string => String(v ?? '').trim().slice(0, max);

export function normalizarIcp(v: unknown): IcpDatos {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    industrias: lista(o.industrias),
    sectores: lista(o.sectores, 3, 20).map((s) => s.toUpperCase()),
    tamanios: lista(o.tamanios, 5, 20).filter((t) => TAMANIOS_ICP.some((x) => x.key === t)),
    zonas: lista(o.zonas, 15),
    cargos: lista(o.cargos, 8),
    dolores: textoLargo(o.dolores),
    senales: textoLargo(o.senales),
    excluir: textoLargo(o.excluir, 800),
  };
}

export function leerIcp(json: string | null | undefined): IcpDatos {
  if (!json) return { ...ICP_VACIO };
  try {
    return normalizarIcp(JSON.parse(json));
  } catch {
    return { ...ICP_VACIO };
  }
}

export const icpVacio = (icp: IcpDatos): boolean =>
  !icp.industrias.length && !icp.sectores.length && !icp.tamanios.length && !icp.zonas.length &&
  !icp.cargos.length && !icp.dolores && !icp.senales;

/** Texto del ICP para el contexto del agente. `etiqueta` traduce claves del Directorio a su nombre. */
export function icpComoTexto(icp: IcpDatos, etiqueta: (clave: string) => string = (c) => c): string {
  if (icpVacio(icp)) return '';
  const tam = icp.tamanios.map((t) => TAMANIOS_ICP.find((x) => x.key === t)?.label ?? t);
  return [
    'Perfil de cliente ideal (ICP) definido por la empresa — úsalo para elegir a quién le habla la campaña, salvo que la persona pida otro público:',
    icp.industrias.length ? `- Industrias o tipos de negocio: ${icp.industrias.map(etiqueta).join(', ')}` : '',
    icp.sectores.length ? `- Sector: ${icp.sectores.map(etiqueta).join(', ')}` : '',
    tam.length ? `- Tamaño: ${tam.join(', ')}` : '',
    icp.zonas.length ? `- Zona: ${icp.zonas.join(', ')}` : '',
    icp.cargos.length ? `- Quién decide la compra: ${icp.cargos.join(', ')}` : '',
    icp.dolores ? `- Dolores que quiere resolver: ${icp.dolores.replace(/\n+/g, '; ')}` : '',
    icp.senales ? `- Señales de compra: ${icp.senales.replace(/\n+/g, '; ')}` : '',
    icp.excluir ? `- No es cliente ideal: ${icp.excluir.replace(/\n+/g, '; ')}` : '',
  ].filter(Boolean).join('\n');
}

/** Minúsculas, sin tildes ni signos: para comparar zonas y nombres. */
export function plano(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface CandidatoEncaje {
  tipoNegocio: string | null;
  sector: string | null;
  /** Dirección de la ficha + ciudades/provincias de sus oportunidades, todo junto. */
  lugares: string;
  tieneContacto: boolean;
  fueCliente: boolean;
  tuvoPerdida: boolean;
}

/** Puntaje 0-100 y las razones en lenguaje sencillo. Sin IA. */
export function puntuarEncaje(
  icp: IcpDatos,
  c: CandidatoEncaje,
  etiqueta: (clave: string) => string = (x) => x,
): { encaje: number; razones: string[]; coincideClave: boolean } {
  let encaje = 0;
  const razones: string[] = [];
  let coincideClave = false;
  const industrias = icp.industrias.map(plano);
  if (c.tipoNegocio && industrias.length && industrias.includes(plano(c.tipoNegocio))) {
    encaje += 40;
    coincideClave = true;
    razones.push(`Es del tipo de negocio que buscas (${etiqueta(c.tipoNegocio)})`);
  }
  if (c.sector && icp.sectores.includes(c.sector.toUpperCase())) {
    encaje += 15;
    razones.push(`Sector ${etiqueta(c.sector).toLowerCase()}`);
  }
  const lugares = plano(c.lugares);
  const zona = icp.zonas.find((z) => plano(z) && lugares.includes(plano(z)));
  if (zona) {
    encaje += 25;
    coincideClave = true;
    razones.push(`Está en tu zona (${zona})`);
  }
  if (c.tieneContacto) {
    encaje += 10;
    razones.push('Tiene teléfono o correo para contactarlo');
  }
  if (c.fueCliente) {
    encaje += 10;
    razones.push('Fue cliente y su contrato ya venció');
  } else if (c.tuvoPerdida) {
    encaje += 5;
    razones.push('Ya cotizó antes y no cerró');
  }
  return { encaje: Math.min(100, encaje), razones, coincideClave };
}
