import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { cedulaPersonaValida } from '../../personal/utils/identidad-persona.util';
import { esCedulaSintetica } from '../../personal/utils/postulacion-validacion.util';
import { normalizarNombrePersona } from '../../personal/utils/nombre-persona.util';
import { normalizarTexto } from '../horarios/horarios-importar.util';
import { personasParecidas } from '../shared/personas-parecidas.util';
import { GUARDIAS_LISTADO_DDL } from './guardias-listado.schema';
import { PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL } from '../../../prisma/persona-puesto-historial.schema';
import { PadronCoreService } from '../../personal/padron/padron-core.service';
import { MovimientoPersonalService } from '../../personal/services/movimiento-personal.service';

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
  /** Casilla «Es custodio» de la ficha (2026-12-14). */
  esCustodio: boolean;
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
  /** PUBLICA / PRIVADA de los puestos donde está (para el filtro «Tipo»). */
  tiposPuesto?: string[];
  tienePin: boolean;
  /** Tiene PIN para la app de Custodias (el mismo dato de «Configuración › Custodios con PIN»). */
  tienePinCustodia: boolean;
}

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
  if (/^\d{10}$/.test(limpia) && !cedulaPersonaValida(limpia)) {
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
    private readonly movimientos: MovimientoPersonalService,
  ) {}

  // Tabla nueva (aditiva): se asegura al arrancar y un fallo aquí no tumba el servidor.
  async onModuleInit() {
    try {
      for (const sql of GUARDIAS_LISTADO_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudo asegurar la tabla del listado de guardias: ${(err as Error).message}`);
    }
    // Historial de puestos: carga inicial de las asignaciones que ya existen (idempotente; necesita el listado para el id de la persona).
    try {
      await this.prisma.$executeRawUnsafe(PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL);
    } catch (err) {
      this.logger.warn(`No se pudo cargar el historial inicial de puestos: ${(err as Error).message}`);
    }
  }

  private falla(err: unknown, que: string): never {
    if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException) throw err;
    this.logger.error(`${que}: ${(err as Error).message}`, (err as Error).stack);
    throw new InternalServerErrorException(`No se pudo ${que}. Inténtalo de nuevo.`);
  }

  // ───────────────────────────── Lectura ─────────────────────────────

  async lista(companyId: number): Promise<OpGuardiaFila[]> {
    const filas = await this.prisma.$queryRaw<(Omit<OpGuardiaFila, 'puestos'> & { puestos: string[] | null })[]>`
      SELECT g."id", g."cedula", g."nombre", g."telefono", g."correo", g."esCustodio", to_char(g."fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso",
             g."activo", g."bajaEn", g."bajaMotivo", to_char(g."fechaSalida", 'YYYY-MM-DD') AS "fechaSalida", mo."nombre" AS "motivoSalida", g."cargo", g."notas", g."origen", g."creadoEn",
             (SELECT array_agg(DISTINCT ps."nombre" ORDER BY ps."nombre")
                FROM "CPPuestoGuardia" pg JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
               WHERE ps."companyId" = g."companyId"
                 AND ((g."cedula" IS NOT NULL AND pg."cedula" = g."cedula")
                      OR (g."cedula" IS NULL AND lower(btrim(pg."nombreGuardia")) = lower(btrim(g."nombre"))))) AS "puestos",
             (SELECT array_agg(DISTINCT coalesce(e."tipo", 'PUBLICA'))
                FROM "CPPuestoGuardia" pg JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
                JOIN "CPContrato" c ON c."id" = ps."contratoId" JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
               WHERE ps."companyId" = g."companyId"
                 AND ((g."cedula" IS NOT NULL AND pg."cedula" = g."cedula")
                      OR (g."cedula" IS NULL AND lower(btrim(pg."nombreGuardia")) = lower(btrim(g."nombre"))))) AS "tiposPuesto",
             (g."cedula" IS NOT NULL AND EXISTS (SELECT 1 FROM "GuardiaPin" p WHERE p."companyId" = g."companyId" AND p."cedula" = g."cedula")) AS "tienePin",
             (g."cedula" IS NOT NULL AND EXISTS (SELECT 1 FROM "CustodiaPin" cp WHERE cp."companyId" = g."companyId" AND cp."cedula" = upper(regexp_replace(g."cedula", '\\s+', '', 'g')))) AS "tienePinCustodia"
        FROM "OpGuardia" g
        LEFT JOIN "RrhhMotivoSalida" mo ON mo."id" = g."motivoSalidaId" AND mo."companyId" = g."companyId"
       WHERE g."companyId" = ${companyId} AND (g."areaOrg" = 'SEGURIDAD' OR g."esCustodio" = true)
       ORDER BY lower(g."nombre")`;
    return filas.map((f) => ({ ...f, puestos: f.puestos ?? [] }));
  }

  /** Activos para los selectores (puestos, viajes, armas…): mismo formato que ya usaban. */
  async opciones(companyId: number) {
    const filas = await this.prisma.$queryRaw<{ nombre: string; cedula: string | null; esCustodio: boolean }[]>`
      SELECT "nombre", "cedula", "esCustodio" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "activo" = true AND "areaOrg" = 'SEGURIDAD' ORDER BY lower("nombre")`;
    return filas.map((f) => ({
      name: f.nombre,
      cedula: f.cedula ?? '',
      sinCedula: !f.cedula,
      status: 'Inscrito',
      esCustodio: f.esCustodio,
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

  // El alta y la edición de una persona ya no son de este servicio (2026-12-11): Operaciones y Custodias usan el mismo
  // formulario y el mismo servicio que RRHH (PadronService.crear/editar, ruta `personal/padron`), con la misma prevención
  // de duplicados (personasParecidas). Aquí quedan la baja, la reactivación, la importación y «Traer de puestos y viajes».

  /**
   * Baja con la fecha REAL de salida y un motivo del catálogo de RRHH (2026-12-09): es la misma salida que registra RRHH,
   * sobre la misma persona. Si tenía la app abierta en un celular, la sesión se cierra. Desde 2026-12-14 también abre el MISMO
   * trámite de salida (IESS, SUT…) que abre la baja de RRHH (MovimientoPersonalService), para que nada dependa de quién la dé.
   */
  async darDeBaja(actor: ActorListado, id: number, b: { fecha?: unknown; motivoId?: unknown; notas?: unknown }) {
    const companyId = actor.companyId;
    try {
      await this.porId(companyId, id);
      const r = await this.core.registrarSalida(companyId, id, b);
      const movimiento = await this.movimientos.crearSalidaDePadron(companyId, actor.userId, r.persona);
      return { ok: true, movimientoId: movimiento.id };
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
        const n = await this.prisma.$executeRaw`
          INSERT INTO "OpGuardia" ("companyId", "cedula", "nombre", "origen", "creadoPor", "cargo")
          VALUES (${companyId}, ${c.cedula}, ${c.nombre}, 'SEMBRADO', ${actor.userId}, 'Guardia')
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
