import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { cedulaValida } from '../../contabilidad/gastos.util';
import { esCedulaSintetica } from '../../personal/utils/postulacion-validacion.util';
import { normalizarNombrePersona } from '../../personal/utils/nombre-persona.util';
import { normalizarTexto } from '../horarios/horarios-importar.util';
import { personasParecidas } from '../shared/personas-parecidas.util';
import { GUARDIAS_LISTADO_DDL } from './guardias-listado.schema';
import { PadronCoreService } from '../../personal/padron/padron-core.service';

export const AREAS_GUARDIA = ['PUESTOS', 'CUSTODIAS', 'AMBOS'] as const;
export type AreaGuardia = (typeof AREAS_GUARDIA)[number];
export type OrigenGuardia = 'MANUAL' | 'IMPORTADO' | 'SEMBRADO';

export interface ActorListado {
  userId: number;
  companyId: number;
}

export interface OpGuardiaFila {
  id: number;
  cedula: string | null;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  area: AreaGuardia;
  fechaIngreso: string | null;
  activo: boolean;
  bajaEn: Date | null;
  bajaMotivo: string | null;
  /** Salida real (AAAA-MM-DD) y su motivo del catálogo de RRHH. */
  fechaSalida: string | null;
  motivoSalida: string | null;
  cargo: string | null;
  notas: string | null;
  origen: OrigenGuardia;
  creadoEn: Date;
  puestos: string[];
  tienePin: boolean;
}

export interface FilaImportar {
  nombre?: unknown;
  cedula?: unknown;
  telefono?: unknown;
  correo?: unknown;
  area?: unknown;
  fechaIngreso?: unknown;
}

export interface DetalleImportacion {
  fila: number;
  nombre: string;
  cedula: string;
  accion: 'CREAR' | 'ACTUALIZAR' | 'OMITIR';
  motivo?: string;
}

const MAX_FILAS_IMPORTAR = 2000;
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export const texto = (v: unknown, max: number): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
/** Clave de comparación de nombres sin importar el orden de las palabras, tildes ni mayúsculas. */
export const claveNombre = (n: string): string => normalizarTexto(n).split(' ').filter(Boolean).sort().join(' ');

/**
 * Documento de un guardia: vacío = sin cédula (null). Cédula ecuatoriana de 10 dígitos: se verifica el dígito
 * verificador. Cualquier otro documento (pasaporte, etc.) vale de 5 a 20 caracteres. Las claves internas (ID-, SC-,
 * TEMP-) no son un documento. Pública: la usa también «Poner cédula» de Custodias.
 */
export function validarDocumentoGuardia(valor: unknown): string | null {
  const limpia = texto(valor, 60).replace(/\s+/g, '').toUpperCase();
  if (!limpia) return null;
  if (esCedulaSintetica(limpia) || !/^[A-Z0-9-]{5,20}$/.test(limpia)) {
    throw new BadRequestException('La cédula o documento no es válido: usa de 5 a 20 letras, números o guion, sin espacios.');
  }
  if (/^\d{10}$/.test(limpia) && !cedulaValida(limpia)) {
    throw new BadRequestException('La cédula no es válida: revisa los números (el último es un dígito verificador).');
  }
  return limpia;
}

export function validarCorreo(valor: unknown): string | null {
  const c = texto(valor, 120);
  if (!c) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)) throw new BadRequestException('El correo no es válido.');
  return c;
}

export function validarNombre(valor: unknown): string {
  const n = normalizarNombrePersona(texto(valor, 120));
  if (n.length < 3) throw new BadRequestException('Escribe los apellidos y nombres.');
  return n;
}

function validarArea(valor: unknown): AreaGuardia | null {
  const t = normalizarTexto(texto(valor, 30));
  if (!t) return null;
  const mapa: Record<string, AreaGuardia> = { PUESTOS: 'PUESTOS', PUESTO: 'PUESTOS', CUSTODIAS: 'CUSTODIAS', CUSTODIA: 'CUSTODIAS', AMBOS: 'AMBOS', AMBAS: 'AMBOS' };
  const a = mapa[t];
  if (!a) throw new BadRequestException('«Trabaja en» debe ser Puestos, Custodias o Ambos.');
  return a;
}

/** Acepta 2025-03-01 o 01/03/2025; devuelve ISO o null si viene vacía. */
export function validarFecha(valor: unknown): string | null {
  const t = texto(valor, 30);
  if (!t) return null;
  let iso = t;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const sinHora = iso.slice(0, 10);
  const d = new Date(`${sinHora}T00:00:00Z`);
  if (!FECHA_ISO.test(sinHora) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== sinHora) {
    throw new BadRequestException('La fecha de ingreso no es válida (usa día/mes/año).');
  }
  return sinHora;
}

/** Listado propio de guardias de Operaciones y Custodias (sin Drive ni padrón de RRHH). La cédula es la clave para unirlo con RRHH. */
@Injectable()
export class GuardiasListadoService implements OnModuleInit {
  private readonly logger = new Logger(GuardiasListadoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: PadronCoreService,
  ) {}

  // Tabla nueva (aditiva): se asegura al arrancar y un fallo aquí no tumba el servidor.
  async onModuleInit() {
    try {
      for (const sql of GUARDIAS_LISTADO_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudo asegurar la tabla del listado de guardias: ${(err as Error).message}`);
    }
  }

  private falla(err: unknown, que: string): never {
    if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException) throw err;
    this.logger.error(`${que}: ${(err as Error).message}`, (err as Error).stack);
    throw new InternalServerErrorException(`No se pudo ${que}. Inténtalo de nuevo.`);
  }

  private esCedulaRepetida(err: unknown): boolean {
    return /OpGuardia_company_cedula_idx|23505/.test(String((err as Error)?.message ?? ''));
  }

  // ───────────────────────────── Lectura ─────────────────────────────

  async lista(companyId: number): Promise<OpGuardiaFila[]> {
    const filas = await this.prisma.$queryRaw<(Omit<OpGuardiaFila, 'puestos'> & { puestos: string[] | null })[]>`
      SELECT g."id", g."cedula", g."nombre", g."telefono", g."correo", g."area", to_char(g."fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso",
             g."activo", g."bajaEn", g."bajaMotivo", to_char(g."fechaSalida", 'YYYY-MM-DD') AS "fechaSalida", mo."nombre" AS "motivoSalida", g."cargo", g."notas", g."origen", g."creadoEn",
             (SELECT array_agg(DISTINCT ps."nombre" ORDER BY ps."nombre")
                FROM "CPPuestoGuardia" pg JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
               WHERE ps."companyId" = g."companyId"
                 AND ((g."cedula" IS NOT NULL AND pg."cedula" = g."cedula")
                      OR (g."cedula" IS NULL AND lower(btrim(pg."nombreGuardia")) = lower(btrim(g."nombre"))))) AS "puestos",
             (g."cedula" IS NOT NULL AND EXISTS (SELECT 1 FROM "GuardiaPin" p WHERE p."companyId" = g."companyId" AND p."cedula" = g."cedula")) AS "tienePin"
        FROM "OpGuardia" g
        LEFT JOIN "RrhhMotivoSalida" mo ON mo."id" = g."motivoSalidaId" AND mo."companyId" = g."companyId"
       WHERE g."companyId" = ${companyId} AND g."areaOrg" = 'SEGURIDAD'
       ORDER BY lower(g."nombre")`;
    return filas.map((f) => ({ ...f, puestos: f.puestos ?? [] }));
  }

  /** Activos para los selectores (puestos, viajes, armas…): mismo formato que ya usaban. */
  async opciones(companyId: number) {
    const filas = await this.prisma.$queryRaw<{ nombre: string; cedula: string | null; area: string }[]>`
      SELECT "nombre", "cedula", "area" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "activo" = true AND "areaOrg" = 'SEGURIDAD' ORDER BY lower("nombre")`;
    return filas.map((f) => ({
      name: f.nombre,
      cedula: f.cedula ?? '',
      sinCedula: !f.cedula,
      status: 'Inscrito',
      area: f.area,
      lastSyncAt: null as Date | null,
    }));
  }

  private async porId(companyId: number, id: number) {
    const f = (
      await this.prisma.$queryRaw<{ id: number; cedula: string | null; nombre: string; activo: boolean }[]>`
        SELECT "id", "cedula", "nombre", "activo" FROM "OpGuardia" WHERE "id" = ${id} AND "companyId" = ${companyId}`
    )[0];
    if (!f) throw new NotFoundException('No se encontró a ese guardia.');
    return f;
  }

  // ───────────────────────────── Alta, edición, baja ─────────────────────────────

  async crear(actor: ActorListado, b: Record<string, unknown>) {
    try {
      const nombre = validarNombre(b.nombre);
      const cedula = validarDocumentoGuardia(b.cedula);
      const correo = validarCorreo(b.correo);
      const area = validarArea(b.area) ?? 'AMBOS';
      const fechaIngreso = validarFecha(b.fechaIngreso);
      const telefono = texto(b.telefono, 30) || null;
      const notas = texto(b.notas, 500) || null;
      await this.exigirLibre(actor.companyId, cedula, nombre, null);
      const fila = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "OpGuardia" ("companyId", "cedula", "nombre", "telefono", "correo", "area", "fechaIngreso", "notas", "origen", "creadoPor", "cargo", "areaOrg")
        VALUES (${actor.companyId}, ${cedula}, ${nombre}, ${telefono}, ${correo}, ${area}, ${fechaIngreso}::date, ${notas}, 'MANUAL', ${actor.userId}, 'Guardia', 'SEGURIDAD')
        RETURNING "id"`;
      return { id: fila[0].id };
    } catch (err) {
      if (this.esCedulaRepetida(err)) throw new ConflictException('Ya existe un guardia con esa cédula.');
      return this.falla(err, 'guardar al guardia');
    }
  }

  async editar(actor: ActorListado, id: number, b: Record<string, unknown>) {
    try {
      const actual = await this.porId(actor.companyId, id);
      const nombre = 'nombre' in b ? validarNombre(b.nombre) : actual.nombre;
      const cedula = 'cedula' in b ? validarDocumentoGuardia(b.cedula) : actual.cedula;
      const correo = 'correo' in b ? validarCorreo(b.correo) : undefined;
      const area = 'area' in b ? (validarArea(b.area) ?? 'AMBOS') : undefined;
      const fechaIngreso = 'fechaIngreso' in b ? validarFecha(b.fechaIngreso) : undefined;
      const telefono = 'telefono' in b ? texto(b.telefono, 30) || null : undefined;
      const notas = 'notas' in b ? texto(b.notas, 500) || null : undefined;
      // Solo si cambia el nombre o la cédula: editar el teléfono de alguien ya repetido no debe bloquearse.
      if (nombre !== actual.nombre || cedula !== actual.cedula) await this.exigirLibre(actor.companyId, cedula, nombre, id);
      await this.prisma.$executeRaw`
        UPDATE "OpGuardia" SET
          "nombre" = ${nombre},
          "cedula" = ${cedula},
          "telefono" = CASE WHEN ${telefono !== undefined} THEN ${telefono ?? null} ELSE "telefono" END,
          "correo" = CASE WHEN ${correo !== undefined} THEN ${correo ?? null} ELSE "correo" END,
          "area" = CASE WHEN ${area !== undefined} THEN ${area ?? 'AMBOS'} ELSE "area" END,
          "fechaIngreso" = CASE WHEN ${fechaIngreso !== undefined} THEN ${fechaIngreso ?? null}::date ELSE "fechaIngreso" END,
          "notas" = CASE WHEN ${notas !== undefined} THEN ${notas ?? null} ELSE "notas" END,
          "actualizadoEn" = now()
        WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
      return { ok: true };
    } catch (err) {
      if (this.esCedulaRepetida(err)) throw new ConflictException('Ya existe un guardia con esa cédula.');
      return this.falla(err, 'guardar los cambios');
    }
  }

  /** Cédula repetida (o, sin cédula, mismo nombre) dentro de la empresa; `excepto` = el guardia que se está editando. */
  private async exigirLibre(companyId: number, cedula: string | null, nombre: string, excepto: number | null) {
    if (cedula) {
      const otro = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "cedula" = ${cedula} AND "id" <> ${excepto ?? 0} LIMIT 1`;
      if (otro.length) throw new ConflictException('Ya existe un guardia con esa cédula.');
      return;
    }
    // Sin cédula se compara por nombre contra TODO el listado (con o sin cédula) y aunque falten palabras o vengan en otro
    // orden: crear a «JEFFERSON ALVARADO» cuando ya existe «ALVARADO SERNAQUE JEFFERSON BLADIMIR» deja a la misma persona dos veces.
    const nombres = await this.prisma.$queryRaw<{ nombre: string }[]>`
      SELECT "nombre" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "id" <> ${excepto ?? 0}`;
    const parecida = personasParecidas(nombre, nombres)[0];
    if (parecida) throw new ConflictException(`Ya existe «${parecida.nombre}» en el listado y parece ser la misma persona. Búscala en la lista y ponle su cédula en lugar de crearla otra vez.`);
  }

  /**
   * Baja con la fecha REAL de salida y un motivo del catálogo de RRHH (2026-12-09): es la misma salida que registra RRHH,
   * sobre la misma persona. Si tenía la app abierta en un celular, la sesión se cierra.
   */
  async darDeBaja(companyId: number, id: number, b: { fecha?: unknown; motivoId?: unknown; notas?: unknown }) {
    try {
      await this.porId(companyId, id);
      await this.core.registrarSalida(companyId, id, b);
      return { ok: true };
    } catch (err) {
      return this.falla(err, 'dar de baja al guardia');
    }
  }

  async reactivar(companyId: number, id: number) {
    try {
      await this.porId(companyId, id);
      await this.core.reactivar(companyId, id);
      return { ok: true };
    } catch (err) {
      return this.falla(err, 'reactivar al guardia');
    }
  }

  /** Motivos de salida activos (el catálogo lo edita RRHH en su Configuración). */
  motivosSalida(companyId: number) {
    return this.core.listarMotivos(companyId, true);
  }

  // ───────────────────────────── Importar desde Excel ─────────────────────────────

  /**
   * Las filas ya vienen leídas del Excel en el navegador. Inserta o actualiza por cédula; sin cédula se reconoce por
   * nombre y no se duplica. Con `simular` solo dice qué haría (vista previa) sin escribir.
   */
  async importar(actor: ActorListado, filas: unknown, simular: boolean) {
    if (!Array.isArray(filas) || filas.length === 0) throw new BadRequestException('El archivo no trae filas para importar.');
    if (filas.length > MAX_FILAS_IMPORTAR) throw new BadRequestException(`El archivo trae demasiadas filas (máximo ${MAX_FILAS_IMPORTAR}).`);
    try {
      const existentes = await this.prisma.$queryRaw<{ id: number; cedula: string | null; nombre: string }[]>`
        SELECT "id", "cedula", "nombre" FROM "OpGuardia" WHERE "companyId" = ${actor.companyId}`;
      const porCedula = new Map(existentes.filter((e) => e.cedula).map((e) => [e.cedula as string, e]));
      const porNombre = new Map(existentes.filter((e) => !e.cedula).map((e) => [claveNombre(e.nombre), e]));
      const vistasCedula = new Set<string>();
      const vistasNombre = new Set<string>();
      const detalle: DetalleImportacion[] = [];

      for (let i = 0; i < filas.length; i++) {
        const f = (filas[i] ?? {}) as FilaImportar;
        const fila = i + 2; // la 1 es el encabezado del Excel
        const nombreCrudo = texto(f.nombre, 120);
        const cedulaCruda = texto(f.cedula, 60);
        const base = { fila, nombre: nombreCrudo, cedula: cedulaCruda };
        // Una fila totalmente vacía no cuenta.
        if (!nombreCrudo && !cedulaCruda && !texto(f.telefono, 30) && !texto(f.correo, 120)) continue;
        try {
          const nombre = validarNombre(f.nombre);
          let cedula = cedulaCruda.replace(/\s+/g, '');
          // Excel borra el cero inicial de una cédula escrita como número.
          if (/^\d{9}$/.test(cedula)) cedula = `0${cedula}`;
          const doc = validarDocumentoGuardia(cedula);
          const correo = validarCorreo(f.correo);
          const area = validarArea(f.area);
          const fechaIngreso = validarFecha(f.fechaIngreso);
          const telefono = texto(f.telefono, 30) || null;
          const k = claveNombre(nombre);
          if (doc ? vistasCedula.has(doc) : vistasNombre.has(k)) {
            detalle.push({ ...base, accion: 'OMITIR', motivo: doc ? 'Cédula repetida en el archivo' : 'Nombre repetido en el archivo' });
            continue;
          }
          if (doc) vistasCedula.add(doc);
          else vistasNombre.add(k);

          // Sin cédula se reconoce por nombre contra TODO el listado (aunque falten palabras o vengan en otro orden).
          const parecida = doc ? undefined : (porNombre.get(k) ?? personasParecidas(nombre, existentes)[0]);
          const previo = doc ? porCedula.get(doc) : parecida;
          if (!previo) {
            if (!simular) {
              await this.prisma.$executeRaw`
                INSERT INTO "OpGuardia" ("companyId", "cedula", "nombre", "telefono", "correo", "area", "fechaIngreso", "origen", "creadoPor", "cargo")
                VALUES (${actor.companyId}, ${doc}, ${nombre}, ${telefono}, ${correo}, ${area ?? 'AMBOS'}, ${fechaIngreso}::date, 'IMPORTADO', ${actor.userId}, 'Guardia')`;
            }
            detalle.push({ ...base, nombre, cedula: doc ?? '', accion: 'CREAR' });
          } else if (!doc) {
            detalle.push({ ...base, nombre, accion: 'OMITIR', motivo: `Ya existe un guardia con ese nombre: «${previo.nombre}»` });
          } else {
            if (!simular) {
              // Solo se pisa lo que el archivo trae: una celda vacía no borra el dato guardado.
              await this.prisma.$executeRaw`
                UPDATE "OpGuardia" SET
                  "nombre" = ${nombre},
                  "telefono" = COALESCE(${telefono}, "telefono"),
                  "correo" = COALESCE(${correo}, "correo"),
                  "area" = COALESCE(${area}, "area"),
                  "fechaIngreso" = COALESCE(${fechaIngreso}::date, "fechaIngreso"),
                  "actualizadoEn" = now()
                WHERE "id" = ${previo.id} AND "companyId" = ${actor.companyId}`;
            }
            detalle.push({ ...base, nombre, cedula: doc, accion: 'ACTUALIZAR' });
          }
        } catch (err) {
          if (err instanceof BadRequestException || err instanceof ConflictException) {
            const m = (err.getResponse() as { message?: string | string[] })?.message;
            detalle.push({ ...base, accion: 'OMITIR', motivo: (Array.isArray(m) ? m[0] : m) || 'Fila no válida' });
          } else {
            throw err;
          }
        }
      }
      return {
        simulacion: simular,
        creados: detalle.filter((d) => d.accion === 'CREAR').length,
        actualizados: detalle.filter((d) => d.accion === 'ACTUALIZAR').length,
        omitidos: detalle.filter((d) => d.accion === 'OMITIR').length,
        detalle,
      };
    } catch (err) {
      return this.falla(err, 'importar el archivo');
    }
  }

  // ───────────────────────────── «Traer de puestos y viajes» ─────────────────────────────

  /**
   * Siembra el listado con las personas que ya figuran en Operaciones: guardias de los puestos, celdas de los
   * horarios y chofer/custodios de los viajes. No duplica por cédula ni, sin cédula, por nombre. Lo ya existente no se toca.
   */
  async sembrar(actor: ActorListado) {
    try {
      const companyId = actor.companyId;
      const candidatos = new Map<string, { cedula: string | null; nombre: string; puestos: boolean; custodias: boolean }>();
      const porNombre = new Map<string, string>(); // claveNombre → clave en candidatos (solo los que tienen cédula)

      const agregar = (cedulaCruda: string | null | undefined, nombreCrudo: string | null | undefined, de: 'puestos' | 'custodias') => {
        const nombre = normalizarNombrePersona(nombreCrudo);
        if (nombre.length < 3) return;
        const c = (cedulaCruda ?? '').replace(/\s+/g, '').toUpperCase();
        const cedula = c && !esCedulaSintetica(c) && /^[A-Z0-9-]{5,20}$/.test(c) ? c : null;
        const k = claveNombre(nombre);
        const clave = cedula ? `c:${cedula}` : porNombre.get(k) ?? `n:${k}`;
        const previo = candidatos.get(clave);
        if (previo) {
          previo[de] = true;
          return;
        }
        candidatos.set(clave, { cedula, nombre, puestos: de === 'puestos', custodias: de === 'custodias' });
        if (cedula && !porNombre.has(k)) porNombre.set(k, clave);
      };

      const guardiasPuesto = await this.prisma.$queryRaw<{ cedula: string; nombre: string }[]>`
        SELECT pg."cedula", pg."nombreGuardia" AS "nombre" FROM "CPPuestoGuardia" pg
          JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId" WHERE ps."companyId" = ${companyId}
        UNION
        SELECT c."cedula", c."nombreGuardia" FROM "CPHorarioCelda" c
          JOIN "CPPuestoServicio" ps ON ps."id" = c."puestoId" WHERE ps."companyId" = ${companyId}`;
      const viajes = await this.prisma.$queryRaw<{ cedula: string; nombre: string }[]>`
        SELECT "choferCedula" AS "cedula", "choferName" AS "nombre" FROM "Custodia" WHERE "companyId" = ${companyId}
        UNION SELECT "custodio1Cedula", "custodio1Name" FROM "Custodia" WHERE "companyId" = ${companyId}
        UNION SELECT "custodio2Cedula", "custodio2Name" FROM "Custodia" WHERE "companyId" = ${companyId}
        UNION SELECT "custodio3Cedula", "custodio3Name" FROM "Custodia" WHERE "companyId" = ${companyId}
        UNION SELECT "custodio4Cedula", "custodio4Name" FROM "Custodia" WHERE "companyId" = ${companyId}`;

      // Primero los que traen cédula, para que los repetidos sin cédula se unan a ellos por nombre.
      const ordenar = (a: { cedula: string }, b: { cedula: string }) => Number(!!b.cedula?.trim()) - Number(!!a.cedula?.trim());
      for (const g of [...guardiasPuesto].sort(ordenar)) agregar(g.cedula, g.nombre, 'puestos');
      for (const g of [...viajes].sort(ordenar)) agregar(g.cedula, g.nombre, 'custodias');

      const existentes = await this.prisma.$queryRaw<{ nombre: string; cedula: string | null }[]>`
        SELECT "nombre", "cedula" FROM "OpGuardia" WHERE "companyId" = ${companyId}`;
      const nombresYa = new Set(existentes.map((e) => claveNombre(e.nombre)));

      let creados = 0;
      let yaExistian = 0;
      const parecidos: string[] = [];
      for (const c of candidatos.values()) {
        // Sin cédula, el mismo nombre (aunque sea de alguien con cédula) cuenta como ya existente; también si al nombre le
        // faltan palabras o vienen en otro orden («JEFFERSON ALVARADO» ya está como «ALVARADO SERNAQUE JEFFERSON BLADIMIR»).
        if (!c.cedula && (nombresYa.has(claveNombre(c.nombre)) || personasParecidas(c.nombre, existentes).length > 0)) {
          yaExistian++;
          continue;
        }
        // Con cédula que no está en el listado pero su nombre ya está SIN cédula: es la misma persona que ya figura; no se
        // crea otra. Se avisa para ponerle la cédula a la que ya existe (Guardias → editar).
        if (c.cedula && !existentes.some((e) => e.cedula === c.cedula)) {
          const mismaSinCedula = personasParecidas(c.nombre, existentes.filter((e) => !e.cedula))[0];
          if (mismaSinCedula) {
            parecidos.push(`${mismaSinCedula.nombre} (cédula ${c.cedula})`);
            yaExistian++;
            continue;
          }
        }
        const area: AreaGuardia = c.puestos && c.custodias ? 'AMBOS' : c.puestos ? 'PUESTOS' : 'CUSTODIAS';
        const n = await this.prisma.$executeRaw`
          INSERT INTO "OpGuardia" ("companyId", "cedula", "nombre", "area", "origen", "creadoPor", "cargo")
          VALUES (${companyId}, ${c.cedula}, ${c.nombre}, ${area}, 'SEMBRADO', ${actor.userId}, 'Guardia')
          ON CONFLICT ("companyId", "cedula") WHERE "cedula" IS NOT NULL DO NOTHING`;
        if (n > 0) {
          creados++;
          nombresYa.add(claveNombre(c.nombre));
        } else yaExistian++;
      }
      return { creados, yaExistian, revisados: candidatos.size, parecidos };
    } catch (err) {
      return this.falla(err, 'traer a los guardias de puestos y viajes');
    }
  }
}
