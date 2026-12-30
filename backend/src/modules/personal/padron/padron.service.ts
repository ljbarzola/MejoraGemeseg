import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { GUARDIAS_LISTADO_DDL } from '../../contratacion-publica/guardias-listado/guardias-listado.schema';
import { claveNombre, texto, validarCorreo, validarDocumentoGuardia, validarFecha, validarNombre } from '../../contratacion-publica/guardias-listado/guardias-listado.service';
import { personasParecidas } from '../../contratacion-publica/shared/personas-parecidas.util';
import { separarNombre } from '../utils/separar-nombre.util';
import { MIGRACION_DATOS_DDL, SQL_MARCAR_MIGRACION } from '../../permissions/operaciones-seccion.schema';
import { PADRON_DDL } from './padron.schema';
import { DATOS_PENDIENTES_DDL } from '../../datos-pendientes/datos-pendientes.schema';
import { PadronCoreService } from './padron-core.service';
import { CustodiasPersonalService } from '../../custodias/custodias-personal.service';
import { esCedulaSintetica } from '../utils/postulacion-validacion.util';
import { UbicacionPuesto, cargarUbicacionesPuesto, ubicacionesDe } from './padron-ubicacion.util';
import { provinciaDeNombreEntidad } from '../utils/entidad-folder-format.util';
import {
  AREAS_ORG, AreaOrg, CARGOS_NUEVOS_HEADCOUNT, DocumentoLeido, ESTADOS_CIVILES, MESES_VIGENCIA_ENTRENAMIENTO, MOTIVOS_NUEVOS_HEADCOUNT, SEXOS,
  diaValido, esDocumentoReal, parecidoNombres, documentosClaveFaltantes, sumarMesesDia,
  cuentaEntrenamientoPorDefecto,
} from './padron.util';
import { completarListado, guardarContacto } from '../utils/contacto-persona.util';

export interface ActorPadron {
  userId: number;
  companyId: number;
}

export interface PersonaFila {
  id: number;
  nombre: string;
  apellidos: string;
  nombres: string;
  nombreSeparadoExacto: boolean;
  /** Cédula de verdad (vacía si la persona aún no la tiene). */
  cedula: string | null;
  /** Clave con la que se identifica en ficha, documentos y movimientos de RRHH (puede ser interna: no se muestra). */
  clave: string;
  cargo: string | null;
  areaOrg: AreaOrg;
  /** false = su cargo no entra en las cifras ni alertas de entrenamiento (gerencia, administrativo…). */
  cuentaEntrenamiento: boolean;
  telefono: string | null;
  correo: string | null;
  /** Casilla «Es custodio» de la ficha: Custodias filtra por ella y los selectores de viaje ponen primero a los marcados. */
  esCustodio: boolean;
  /** Masculino | Femenino (null = sin dato). */
  sexo: string | null;
  /** Soltero/a | Casado/a | Unión de hecho | Divorciado/a | Viudo/a (null = sin dato). */
  estadoCivil: string | null;
  lugarResidencia: string | null;
  /** Fecha de nacimiento (AAAA-MM-DD) de la ficha personal; null si no se ha escrito. De aquí sale la edad. */
  fechaNacimiento: string | null;
  /** Último entrenamiento y su vencimiento (AAAA-MM-DD); el vencimiento se calcula a 24 meses al guardar el último entrenamiento o se escribe a mano. */
  ultimoEntrenamiento: string | null;
  entrenamientoVence: string | null;
  nivelI: boolean | null;
  nivelII: boolean | null;
  /** Bachiller: Sí / No / sin dato. Nivel I y Nivel II no vencen; su fecha es opcional (AAAA-MM-DD). */
  bachiller: boolean | null;
  nivelIFecha: string | null;
  nivelIIFecha: string | null;
  /** Fecha de ingreso del periodo ACTUAL (ver los periodos en `GET :id/periodos`). */
  fechaIngreso: string | null;
  activo: boolean;
  fechaSalida: string | null;
  motivoSalidaId: number | null;
  motivoSalida: string | null;
  motivoCuentaRotacion: boolean | null;
  /**
   * Provincia que se muestra: la de la entidad de su puesto en Operaciones (se deduce al leer, no se guarda) y, si no tiene puesto,
   * la que se le escribió a mano (`provinciaPropia`, solo respaldo: el formulario ya no la pide).
   */
  provincia: string | null;
  provinciaPropia: string | null;
  provinciaDeducida: boolean;
  /** Sector de la entidad de su puesto (Ministerio, GAD, Salud…); null si no tiene puesto o la entidad no lo indica. */
  sector: string | null;
  /**
   * Dónde trabaja según OPERACIONES: su puesto en un contrato activo (entidad, contrato y tipo público/privado). null si no tiene
   * puesto; en ese caso la pantalla usa como respaldo la asignación vieja de RRHH.
   */
  asignacion: AsignacionPuestoFila | null;
  /** TODOS sus puestos actuales (contratos activos): el bloque «Puestos» de la ficha. Se asignan y quitan desde la ficha (RRHH y Operaciones). */
  puestos: PuestoFichaFila[];
  notas: string | null;
  origen: string;
  creadoEn: Date;
  carpeta: {
    /** ENCONTRADA | SIN_CARPETA | SIN_LEER */
    estado: 'ENCONTRADA' | 'SIN_CARPETA' | 'SIN_LEER';
    folderId: string | null;
    url: string | null;
    nombre: string | null;
    vinculo: string | null;
    leidaEn: Date | null;
    documentos: DocumentoLeido[];
    faltantes: string[];
  };
}

export interface PuestoFichaFila {
  /** Id de la asignación (CPPuestoGuardia). */
  asignacionId: number;
  puestoId: number;
  puesto: string;
  contratoId: number;
  contrato: string;
  entidadId: number;
  entidad: string;
}

export interface AsignacionPuestoFila {
  origen: 'PUESTO';
  /** Id de la entidad en Operaciones (CPEntidadPublica), no el de la tabla vieja de RRHH. */
  entidadId: number;
  entidad: string;
  tipo: 'PUBLICA' | 'PRIVADA';
  contratoId: number;
  contrato: string;
  puesto: string;
  /** Provincia y cantón de la entidad (null si no los tiene). */
  provincia: string | null;
  canton: string | null;
  /** Cuántos puestos activos tiene (si son varios, aquí va el primero). */
  puestosTotal: number;
}

type FilaBd = Omit<PersonaFila, 'apellidos' | 'nombres' | 'nombreSeparadoExacto' | 'clave' | 'carpeta' | 'motivoSalida' | 'provinciaPropia' | 'provinciaDeducida' | 'sector' | 'asignacion' | 'puestos'> & {
  claveRrhh: string | null;
  motivoNombre: string | null;
  driveCarpetaId: string | null;
  driveVinculo: string | null;
  carpetaNombre: string | null;
  carpetaLeidaEn: Date | null;
  carpetaDocs: DocumentoLeido[] | null;
};

const URL_CARPETA = (id: string) => `https://drive.google.com/drive/folders/${id}`;

/**
 * Padrón único de personal, dueño RRHH (2026-12-09). La persona vive en la tabla «OpGuardia» (ver
 * guardias-listado.schema.ts): Operaciones la lee y la escribe por su API de siempre, sin duplicar. Este servicio es
 * la cara de RRHH: lista con carpeta de Drive y documentos, alta/edición, salida con motivo, y la unión con los datos
 * que RRHH ya tenía por cédula (carpetas, fichas, salidas) sin pisar nada: lo que no cuadra queda como «conflicto».
 */
/** Fecha de ingreso a la empresa: un día real, entre 1950 y 2100 (por ahora se admiten futuras; se irá restringiendo). Vacía = sin fecha. */
export function validarFechaIngreso(valor: unknown): string | null {
  const f = validarFecha(valor);
  if (!f) return null;
  if (f < '1950-01-01') throw new BadRequestException('La fecha de ingreso no puede ser anterior a 1950.');
  if (f > '2100-12-31') throw new BadRequestException('La fecha de ingreso no puede ser posterior a 2100.');
  return f;
}

/** Valor de una lista cerrada (sexo, estado civil): vacío = sin dato; cualquier otro valor se rechaza. */
function validarLista(valor: unknown, lista: readonly string[], que: string): string | null {
  const t = texto(valor, 40);
  if (!t) return null;
  const ok = lista.find((x) => x.toLowerCase() === t.toLowerCase());
  if (!ok) throw new BadRequestException(`${que}: elige una opción de la lista.`);
  return ok;
}

/** Fecha de entrenamiento: un día real entre 2000 y 2100. Vacía = sin dato. */
function validarFechaEntrenamiento(valor: unknown, que: string): string | null {
  let f: string | null;
  try {
    f = validarFecha(valor);
  } catch {
    throw new BadRequestException(`${que}: la fecha no es válida (usa día/mes/año).`);
  }
  if (!f) return null;
  if (f < '2000-01-01' || f > '2100-12-31') throw new BadRequestException(`${que}: escribe una fecha entre 2000 y 2100.`);
  return f;
}

/** Nivel I / II: sí, no o sin dato. */
const logicoONulo = (v: unknown): boolean | null => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null);

@Injectable()
export class PadronService implements OnModuleInit {
  private readonly logger = new Logger(PadronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: PadronCoreService,
    private readonly personalOperaciones: CustodiasPersonalService,
  ) {}

  // Tablas y columnas nuevas (todo aditivo). Un fallo no tumba el servidor: el módulo queda sin padrón y lo dice el log.
  async onModuleInit() {
    try {
      for (const sql of [...GUARDIAS_LISTADO_DDL, ...PADRON_DDL, ...DATOS_PENDIENTES_DDL]) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudo asegurar el esquema del padrón de personal: ${(err as Error).message}`);
      return;
    }
    // La unión con los datos de RRHH se hace en segundo plano y es idempotente: no retrasa el arranque.
    setTimeout(() => {
      void this.migrarTodas().catch((err) => this.logger.warn(`Unión del padrón al arrancar: ${(err as Error).message}`));
      void this.migrarHeadcount().catch((err) => this.logger.warn(`Migración del headcount al arrancar: ${(err as Error).message}`));
    }, 4000);
  }

  private falla(err: unknown, que: string): never {
    if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException) throw err;
    this.logger.error(`${que}: ${(err as Error).message}`, (err as Error).stack);
    throw new InternalServerErrorException(`No se pudo ${que}. Inténtalo de nuevo.`);
  }

  private esCedulaRepetida(err: unknown): boolean {
    return /OpGuardia_company_cedula_idx|OpGuardia_company_clave_idx|23505/.test(String((err as Error)?.message ?? ''));
  }

  // ───────────────────────────── Lectura ─────────────────────────────

  async listar(companyId: number, conUbicacion = true): Promise<{ personas: PersonaFila[]; lecturaCompletaHecha: boolean }> {
    try {
      const filas = await this.prisma.$queryRaw<FilaBd[]>`
        SELECT g."id", g."cedula", g."claveRrhh", g."nombre", g."cargo", g."areaOrg", g."telefono", g."correo", g."esCustodio", COALESCE(rc."cuentaEntrenamiento", g."areaOrg" = 'SEGURIDAD') AS "cuentaEntrenamiento",
               g."sexo", g."estadoCivil", g."lugarResidencia", g."nivelI", g."nivelII", g."bachiller",
               to_char(g."nivelIFecha", 'YYYY-MM-DD') AS "nivelIFecha", to_char(g."nivelIIFecha", 'YYYY-MM-DD') AS "nivelIIFecha",
               COALESCE(NULLIF(trim(fp."camposPersonalizados"->>'fecha_nacimiento'), ''), to_char(fp."fechaNacimiento" AT TIME ZONE 'UTC', 'YYYY-MM-DD')) AS "fechaNacimiento",
               to_char(g."ultimoEntrenamiento", 'YYYY-MM-DD') AS "ultimoEntrenamiento", to_char(g."entrenamientoVence", 'YYYY-MM-DD') AS "entrenamientoVence",
               to_char(g."fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", g."activo",
               to_char(g."fechaSalida", 'YYYY-MM-DD') AS "fechaSalida", g."motivoSalidaId", m."nombre" AS "motivoNombre",
               m."cuentaRotacion" AS "motivoCuentaRotacion", g."provincia", g."notas", g."origen", g."creadoEn",
               g."driveCarpetaId", g."driveVinculo", c."nombre" AS "carpetaNombre", c."leidaEn" AS "carpetaLeidaEn", c."documentos" AS "carpetaDocs"
          FROM "OpGuardia" g
          LEFT JOIN "RrhhMotivoSalida" m ON m."id" = g."motivoSalidaId" AND m."companyId" = g."companyId"
          LEFT JOIN "RrhhCargo" rc ON rc."companyId" = g."companyId" AND lower(rc."nombre") = lower(g."cargo")
          LEFT JOIN "RrhhDriveCarpeta" c ON c."companyId" = g."companyId" AND c."folderId" = g."driveCarpetaId"
          LEFT JOIN "GuardiaFichaPersonal" fp ON fp."companyId" = g."companyId" AND fp."cedula" = COALESCE(g."claveRrhh", g."cedula")
         WHERE g."companyId" = ${companyId}
         ORDER BY lower(g."nombre")`;
      const hayLectura = (
        await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "RrhhDriveLectura" WHERE "companyId" = ${companyId} AND "estado" = 'LISTA' AND "completa" = true`
      )[0]?.n > 0;
      const fichas = await this.prisma.guardiaFichaPersonal.findMany({
        where: { companyId, cedula: { in: filas.map((f) => f.claveRrhh ?? f.cedula ?? '').filter(Boolean) } },
        select: { cedula: true, camposPersonalizados: true },
      });
      const camposPorClave = new Map(fichas.map((f) => [f.cedula, f.camposPersonalizados as Record<string, unknown> | null]));
      const ubicaciones = conUbicacion ? await cargarUbicacionesPuesto(this.prisma, companyId) : new Map<string, UbicacionPuesto[]>();
      const personas = filas.map((f) => this.aFila(f, hayLectura, camposPorClave, ubicacionesDe(ubicaciones, [f.claveRrhh, f.cedula])));
      return { personas, lecturaCompletaHecha: hayLectura };
    } catch (err) {
      return this.falla(err, 'cargar el listado de personal');
    }
  }

  /**
   * Poner la cédula a quien aún no la tiene, desde su ficha (2026-12-10; sustituye al botón suelto «Poner cédula»). Hace
   * EXACTAMENTE lo mismo que hacía ese botón (`CustodiasPersonalService.ponerCedula`, en una transacción): pone la cédula en su fila
   * del listado y la cambia donde Operaciones la guardaba con la clave interna (puestos, horarios, rotaciones, bitácoras, faltas,
   * inventario, viajes sin documento y pagos de Contabilidad), y avisa si esa cédula ya es de otra persona. La clave con la que RRHH
   * guarda su ficha, documentos y movimientos (`claveRrhh`) NO cambia, así que no se mueve ni se pierde nada de RRHH. No escribe en Drive.
   */
  async ponerCedula(actor: ActorPadron, id: number, cedulaCruda: unknown): Promise<PersonaFila> {
    const fila = (
      await this.prisma.$queryRaw<{ id: number; nombre: string; cedula: string | null; claveRrhh: string | null }[]>`
        SELECT "id", "nombre", "cedula", "claveRrhh" FROM "OpGuardia" WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`
    )[0];
    if (!fila) throw new NotFoundException('No se encontró a esa persona.');
    if (esDocumentoReal(fila.cedula)) throw new BadRequestException('Esa persona ya tiene cédula. La cédula ya puesta no se cambia aquí.');
    const cedula = validarDocumentoGuardia(typeof cedulaCruda === 'string' ? cedulaCruda : '');
    if (!cedula) throw new BadRequestException('Escribe la cédula o el documento.');
    try {
      // Dos personas con el mismo nombre y sin cédula: la operación busca por nombre y podría escoger a la otra; mejor frenar.
      const homonimas = (
        await this.prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM "OpGuardia" WHERE "companyId" = ${actor.companyId} AND "id" <> ${id} AND "cedula" IS NULL AND lower("nombre") = lower(${fila.nombre})`
      )[0]?.n;
      if (homonimas > 0) throw new ConflictException('Hay otra persona con el mismo nombre y también sin cédula. Ponles la cédula desde Operaciones o corrige primero uno de los nombres.');
      // Una clave interna guardada como cédula (SC-…, TEMP-…) pasa a ser clave de RRHH y la fila queda sin cédula, como las demás.
      if (fila.cedula && esCedulaSintetica(fila.cedula)) {
        await this.prisma.$executeRaw`UPDATE "OpGuardia" SET "claveRrhh" = COALESCE("claveRrhh", ${fila.cedula}), "cedula" = NULL WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
      }
      const claveActual = fila.claveRrhh ?? fila.cedula ?? `ID-P${id}`;
      await this.personalOperaciones.ponerCedula(actor.companyId, { nombre: fila.nombre, cedula, ...(esCedulaSintetica(claveActual) ? { claveActual } : {}) });
      // El nombre de la fila no cambia; si no había clave de RRHH (persona antigua sin ficha) se fija una para que el vínculo no dependa de la cédula.
      await this.prisma.$executeRaw`UPDATE "OpGuardia" SET "claveRrhh" = ${cedula} WHERE "id" = ${id} AND "companyId" = ${actor.companyId} AND "claveRrhh" IS NULL`;
    } catch (err) {
      return this.falla(err, 'guardar la cédula');
    }
    return this.obtener(actor.companyId, id, null);
  }

  /**
   * Una sola persona del padrón, por id o por la clave con la que RRHH la conoce (la cédula o una interna «ID-…»). Es lo que usa
   * la ventana «Ficha de la persona» para abrirse desde cualquier pantalla con solo uno de los dos.
   */
  async obtener(companyId: number, id: number | null, clave: string | null): Promise<PersonaFila> {
    try {
      if (id === null && !clave) throw new BadRequestException('Indica el id o la clave de la persona.');
      const filas = await this.prisma.$queryRaw<FilaBd[]>`
        SELECT g."id", g."cedula", g."claveRrhh", g."nombre", g."cargo", g."areaOrg", g."telefono", g."correo", g."esCustodio", COALESCE(rc."cuentaEntrenamiento", g."areaOrg" = 'SEGURIDAD') AS "cuentaEntrenamiento",
               g."sexo", g."estadoCivil", g."lugarResidencia", g."nivelI", g."nivelII", g."bachiller",
               to_char(g."nivelIFecha", 'YYYY-MM-DD') AS "nivelIFecha", to_char(g."nivelIIFecha", 'YYYY-MM-DD') AS "nivelIIFecha",
               to_char(g."ultimoEntrenamiento", 'YYYY-MM-DD') AS "ultimoEntrenamiento", to_char(g."entrenamientoVence", 'YYYY-MM-DD') AS "entrenamientoVence",
               to_char(g."fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", g."activo",
               to_char(g."fechaSalida", 'YYYY-MM-DD') AS "fechaSalida", g."motivoSalidaId", m."nombre" AS "motivoNombre",
               m."cuentaRotacion" AS "motivoCuentaRotacion", g."provincia", g."notas", g."origen", g."creadoEn",
               g."driveCarpetaId", g."driveVinculo", c."nombre" AS "carpetaNombre", c."leidaEn" AS "carpetaLeidaEn", c."documentos" AS "carpetaDocs"
          FROM "OpGuardia" g
          LEFT JOIN "RrhhMotivoSalida" m ON m."id" = g."motivoSalidaId" AND m."companyId" = g."companyId"
          LEFT JOIN "RrhhCargo" rc ON rc."companyId" = g."companyId" AND lower(rc."nombre") = lower(g."cargo")
          LEFT JOIN "RrhhDriveCarpeta" c ON c."companyId" = g."companyId" AND c."folderId" = g."driveCarpetaId"
         WHERE g."companyId" = ${companyId}
           AND (g."id" = ${id}::int OR g."claveRrhh" = ${clave} OR g."cedula" = ${clave})
         ORDER BY (g."id" = ${id}::int) DESC, g."id"
         LIMIT 1`;
      if (!filas[0]) throw new NotFoundException('No se encontró a esa persona.');
      const f = filas[0];
      const hayLectura = (
        await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "RrhhDriveLectura" WHERE "companyId" = ${companyId} AND "estado" = 'LISTA' AND "completa" = true`
      )[0]?.n > 0;
      const clavePersona = f.claveRrhh ?? f.cedula ?? `ID-P${f.id}`;
      const ficha = await this.prisma.guardiaFichaPersonal.findUnique({
        where: { companyId_cedula: { companyId, cedula: clavePersona } },
        select: { cedula: true, camposPersonalizados: true },
      });
      const ubicaciones = await cargarUbicacionesPuesto(this.prisma, companyId);
      return this.aFila(f, hayLectura, new Map([[clavePersona, (ficha?.camposPersonalizados as Record<string, unknown> | null) ?? null]]), ubicacionesDe(ubicaciones, [f.claveRrhh, f.cedula]));
    } catch (err) {
      return this.falla(err, 'cargar a la persona');
    }
  }

  private aFila(f: FilaBd, hayLectura: boolean, camposPorClave: Map<string, Record<string, unknown> | null>, puestos: UbicacionPuesto[]): PersonaFila {
    const clave = f.claveRrhh ?? f.cedula ?? `ID-P${f.id}`;
    const sep = separarNombre(f.nombre, camposPorClave.get(clave) ?? null);
    const docs = Array.isArray(f.carpetaDocs) ? f.carpetaDocs : [];
    const estado: PersonaFila['carpeta']['estado'] = f.driveCarpetaId ? 'ENCONTRADA' : hayLectura ? 'SIN_CARPETA' : 'SIN_LEER';
    const { claveRrhh: _c, motivoNombre, driveCarpetaId, driveVinculo, carpetaNombre, carpetaLeidaEn, carpetaDocs: _d, ...resto } = f;
    void _c;
    void _d;
    // Provincia y sector se toman de la entidad del puesto SOLO al leer (no se escribe nada en la base de datos).
    const primero = puestos[0] ?? null;
    const propia = f.provincia?.trim() || null;
    // La de la entidad manda; la escrita a mano solo vale cuando la persona no tiene puesto (o su entidad no indica provincia).
    const deducida = puestos.find((u) => u.provincia)?.provincia ?? (primero ? provinciaDeNombreEntidad(primero.entidad) : null);
    return {
      ...resto,
      provincia: deducida ?? propia,
      provinciaPropia: propia,
      provinciaDeducida: !!deducida,
      sector: puestos.find((u) => u.sector)?.sector ?? null,
      puestos: puestos.map((u) => ({ asignacionId: u.asignacionId, puestoId: u.puestoId, puesto: u.puesto, contratoId: u.contratoId, contrato: u.contrato, entidadId: u.entidadId, entidad: u.entidad })),
      asignacion: primero
        ? { origen: 'PUESTO', entidadId: primero.entidadId, entidad: primero.entidad, tipo: primero.tipo, contratoId: primero.contratoId, contrato: primero.contrato, puesto: primero.puesto, provincia: deducida, canton: primero.canton, puestosTotal: puestos.length }
        : null,
      cedula: esDocumentoReal(f.cedula) ? f.cedula : null,
      fechaNacimiento: diaValido(f.fechaNacimiento),
      apellidos: sep.apellidos,
      nombres: sep.nombres,
      nombreSeparadoExacto: sep.exacto,
      clave,
      motivoSalida: motivoNombre,
      carpeta: {
        estado,
        folderId: driveCarpetaId,
        url: driveCarpetaId ? URL_CARPETA(driveCarpetaId) : null,
        nombre: carpetaNombre,
        vinculo: driveVinculo,
        leidaEn: carpetaLeidaEn,
        documentos: docs,
        faltantes: estado === 'ENCONTRADA' ? documentosClaveFaltantes(docs.map((d) => d.tipo)) : [],
      },
    };
  }

  /**
   * Forma de siempre de `GET /personal/guardias` (la usan RRHH y Operaciones): una fila por persona de SEGURIDAD, con
   * `cedula` = la clave con la que RRHH la conoce y `fuera` = salió (por su fecha de salida o por un movimiento de salida
   * completado). Ahora sale del padrón único, así que incluye también a quien Operaciones dio de alta.
   */
  async guardiasCompat(companyId: number, cedulasFueraPorMovimiento: Set<string>) {
    const { personas } = await this.listar(companyId, false);
    const carpetas = await this.prisma.employeeDriveFolder.findMany({
      where: { companyId, folderType: 'CUSTODIAS' },
      select: { cedula: true, folderId: true, lastSyncAt: true },
    });
    const porClave = new Map(carpetas.map((c) => [c.cedula, c]));
    return personas
      .filter((p) => p.areaOrg === 'SEGURIDAD')
      .map((p) => {
        const edf = porClave.get(p.clave);
        return {
          name: p.nombre,
          apellidos: p.apellidos,
          nombres: p.nombres,
          nombreSeparadoExacto: p.nombreSeparadoExacto,
          cedula: p.clave,
          // Cédula de verdad (la clave de arriba puede ser interna «ID-…»): es la que se muestra y por la que se busca.
          cedulaReal: p.cedula,
          lastSyncAt: p.carpeta.leidaEn ?? edf?.lastSyncAt ?? null,
          sinCarpeta: !(edf?.folderId || p.carpeta.folderId),
          fechaIngreso: p.fechaIngreso,
          fuera: !p.activo || cedulasFueraPorMovimiento.has(p.clave),
          id: p.id,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // ───────────────────────────── Alta y edición ─────────────────────────────

  private async cargoYArea(companyId: number, cargoCrudo: unknown, areaCruda: unknown): Promise<{ cargo: string | null; areaOrg: AreaOrg }> {
    const cargo = texto(cargoCrudo, 80) || null;
    if (cargo) {
      const area = await this.core.areaDeCargo(companyId, cargo);
      if (!area) throw new BadRequestException('Ese cargo no está en el catálogo. Elígelo de la lista o créalo en Configuración.');
      return { cargo, areaOrg: area };
    }
    const a = texto(areaCruda, 20).toUpperCase() as AreaOrg;
    return { cargo: null, areaOrg: AREAS_ORG.includes(a) ? a : 'SEGURIDAD' };
  }

  async crear(actor: ActorPadron, b: Record<string, unknown>) {
    try {
      const nombre = validarNombre(b.nombre);
      const cedula = validarDocumentoGuardia(b.cedula);
      const correo = validarCorreo(b.correo);
      const fechaIngreso = validarFechaIngreso(b.fechaIngreso);
      const telefono = texto(b.telefono, 30) || null;
      const notas = texto(b.notas, 500) || null;
      const provincia = texto(b.provincia, 60) || null;
      const esCustodio = b.esCustodio === true;
      const sexo = validarLista(b.sexo, SEXOS, 'Sexo');
      const estadoCivil = validarLista(b.estadoCivil, ESTADOS_CIVILES, 'Estado civil');
      const lugarResidencia = texto(b.lugarResidencia, 120) || null;
      const ultimoEntrenamiento = validarFechaEntrenamiento(b.ultimoEntrenamiento, 'Último entrenamiento');
      const entrenamientoVence = validarFechaEntrenamiento(b.entrenamientoVence, 'Vencimiento del entrenamiento')
        ?? (ultimoEntrenamiento ? sumarMesesDia(ultimoEntrenamiento, MESES_VIGENCIA_ENTRENAMIENTO) : null);
      const nivelI = logicoONulo(b.nivelI);
      const nivelII = logicoONulo(b.nivelII);
      const bachiller = logicoONulo(b.bachiller);
      const nivelIFecha = validarFechaEntrenamiento(b.nivelIFecha, 'Fecha del Nivel I');
      const nivelIIFecha = validarFechaEntrenamiento(b.nivelIIFecha, 'Fecha del Nivel II');
      // Esta alta es la de «Guardias»: solo personal de seguridad. El área sale del cargo y no se elige aquí; el personal
      // administrativo se da de alta en su propio submódulo.
      const { cargo, areaOrg } = await this.cargoYArea(actor.companyId, b.cargo, undefined);
      if (areaOrg !== 'SEGURIDAD') {
        throw new BadRequestException('Ese cargo es de personal administrativo. Aquí solo se agrega personal de seguridad: elige un cargo de seguridad o agrégalo en Personal Administrativo.');
      }
      await this.exigirLibre(actor.companyId, cedula, nombre, null);
      const fila = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "OpGuardia" ("companyId", "cedula", "claveRrhh", "nombre", "telefono", "correo", "fechaIngreso", "notas", "origen", "creadoPor", "cargo", "areaOrg", "provincia", "esCustodio",
                                 "sexo", "estadoCivil", "lugarResidencia", "ultimoEntrenamiento", "entrenamientoVence", "nivelI", "nivelII", "bachiller", "nivelIFecha", "nivelIIFecha")
        VALUES (${actor.companyId}, ${cedula}, ${cedula}, ${nombre}, ${telefono}, ${correo}, ${fechaIngreso}::date, ${notas}, 'RRHH', ${actor.userId}, ${cargo}, ${areaOrg}, ${provincia}, ${esCustodio},
                ${sexo}, ${estadoCivil}, ${lugarResidencia}, ${ultimoEntrenamiento}::date, ${entrenamientoVence}::date, ${nivelI}, ${nivelII}, ${bachiller}, ${nivelIFecha}::date, ${nivelIIFecha}::date)
        RETURNING "id"`;
      const id = fila[0].id;
      await this.prisma.$executeRaw`
        INSERT INTO "PersonaPeriodoLaboral" ("companyId", "personaId", "fechaIngreso", "cargo") VALUES (${actor.companyId}, ${id}, ${fechaIngreso}::date, ${cargo})`;
      // Clave con la que RRHH guarda su ficha: la cédula, o una interna fija si aún no la tiene (así la ficha no se
      // pierde cuando después se le ponga la cédula).
      const clave = cedula ?? `ID-P${id}`;
      if (!cedula) {
        await this.prisma.$executeRaw`UPDATE "OpGuardia" SET "claveRrhh" = ${clave} WHERE "id" = ${id} AND "companyId" = ${actor.companyId} AND "claveRrhh" IS NULL`;
      }
      return { id, clave };
    } catch (err) {
      if (this.esCedulaRepetida(err)) throw new ConflictException('Ya existe una persona con esa cédula.');
      return this.falla(err, 'guardar a la persona');
    }
  }

  async editar(actor: ActorPadron, id: number, b: Record<string, unknown>) {
    try {
      const actual = (await this.prisma.$queryRaw<{ id: number; nombre: string; cedula: string | null; cargo: string | null; areaOrg: AreaOrg; correo: string | null; telefono: string | null; fechaIngreso: string | null; ultimoEntrenamiento: string | null; entrenamientoVence: string | null }[]>`
        SELECT "id", "nombre", "cedula", "cargo", "areaOrg", "correo", "telefono", to_char("fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso",
               to_char("ultimoEntrenamiento", 'YYYY-MM-DD') AS "ultimoEntrenamiento", to_char("entrenamientoVence", 'YYYY-MM-DD') AS "entrenamientoVence"
          FROM "OpGuardia" WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`)[0];
      if (!actual) throw new NotFoundException('No se encontró a esa persona.');
      const nombre = 'nombre' in b ? validarNombre(b.nombre) : actual.nombre;
      // El formato se exige al cambiar el correo; uno viejo mal escrito ya guardado no impide corregir otros datos.
      const correo = 'correo' in b ? (actual.correo && texto(b.correo, 120) === actual.correo ? actual.correo : validarCorreo(b.correo)) : undefined;
      let fechaIngreso: string | null | undefined = 'fechaIngreso' in b ? validarFecha(b.fechaIngreso) : undefined;
      // El rango (1950 a hoy) se exige al cambiar la fecha; una fecha vieja ya guardada no impide corregir otros datos.
      if (fechaIngreso && fechaIngreso !== actual.fechaIngreso) fechaIngreso = validarFechaIngreso(fechaIngreso);
      const telefono = 'telefono' in b ? texto(b.telefono, 30) || null : undefined;
      const notas = 'notas' in b ? texto(b.notas, 500) || null : undefined;
      const provincia = 'provincia' in b ? texto(b.provincia, 60) || null : undefined;
      const esCustodio = 'esCustodio' in b ? b.esCustodio === true : undefined;
      const sexo = 'sexo' in b ? validarLista(b.sexo, SEXOS, 'Sexo') : undefined;
      const estadoCivil = 'estadoCivil' in b ? validarLista(b.estadoCivil, ESTADOS_CIVILES, 'Estado civil') : undefined;
      const lugarResidencia = 'lugarResidencia' in b ? texto(b.lugarResidencia, 120) || null : undefined;
      const nivelI = 'nivelI' in b ? logicoONulo(b.nivelI) : undefined;
      const nivelII = 'nivelII' in b ? logicoONulo(b.nivelII) : undefined;
      const bachiller = 'bachiller' in b ? logicoONulo(b.bachiller) : undefined;
      const nivelIFecha = 'nivelIFecha' in b ? validarFechaEntrenamiento(b.nivelIFecha, 'Fecha del Nivel I') : undefined;
      const nivelIIFecha = 'nivelIIFecha' in b ? validarFechaEntrenamiento(b.nivelIIFecha, 'Fecha del Nivel II') : undefined;
      // Entrenamiento: al cambiar el último entrenamiento el vencimiento se recalcula (+24 meses), salvo que en el mismo guardado se haya
      // escrito a mano otro vencimiento distinto del que ya tenía. Sin reentrenamiento el vencimiento también se puede escribir solo.
      const ultimoEntrenamiento: string | null | undefined = 'ultimoEntrenamiento' in b ? validarFechaEntrenamiento(b.ultimoEntrenamiento, 'Último entrenamiento') : undefined;
      let entrenamientoVence: string | null | undefined = 'entrenamientoVence' in b ? validarFechaEntrenamiento(b.entrenamientoVence, 'Vencimiento del entrenamiento') : undefined;
      if (ultimoEntrenamiento !== undefined && ultimoEntrenamiento !== null && ultimoEntrenamiento !== actual.ultimoEntrenamiento
        && (entrenamientoVence === undefined || entrenamientoVence === actual.entrenamientoVence)) {
        entrenamientoVence = sumarMesesDia(ultimoEntrenamiento, MESES_VIGENCIA_ENTRENAMIENTO);
      }
      let cargo: string | null | undefined;
      let areaOrg: AreaOrg | undefined;
      if ('cargo' in b || 'areaOrg' in b) {
        const r = await this.cargoYArea(actor.companyId, 'cargo' in b ? b.cargo : actual.cargo, 'areaOrg' in b ? b.areaOrg : actual.areaOrg);
        cargo = r.cargo;
        areaOrg = r.areaOrg;
      }
      if (nombre !== actual.nombre) await this.exigirLibre(actor.companyId, actual.cedula, nombre, id);
      await this.prisma.$executeRaw`
        UPDATE "OpGuardia" SET
          "nombre" = ${nombre},
          "telefono" = CASE WHEN ${telefono !== undefined} THEN ${telefono ?? null} ELSE "telefono" END,
          "correo" = CASE WHEN ${correo !== undefined} THEN ${correo ?? null} ELSE "correo" END,
          "fechaIngreso" = CASE WHEN ${fechaIngreso !== undefined} THEN ${fechaIngreso ?? null}::date ELSE "fechaIngreso" END,
          "notas" = CASE WHEN ${notas !== undefined} THEN ${notas ?? null} ELSE "notas" END,
          "provincia" = CASE WHEN ${provincia !== undefined} THEN ${provincia ?? null} ELSE "provincia" END,
          "esCustodio" = CASE WHEN ${esCustodio !== undefined} THEN ${esCustodio ?? false} ELSE "esCustodio" END,
          "sexo" = CASE WHEN ${sexo !== undefined} THEN ${sexo ?? null} ELSE "sexo" END,
          "estadoCivil" = CASE WHEN ${estadoCivil !== undefined} THEN ${estadoCivil ?? null} ELSE "estadoCivil" END,
          "lugarResidencia" = CASE WHEN ${lugarResidencia !== undefined} THEN ${lugarResidencia ?? null} ELSE "lugarResidencia" END,
          "ultimoEntrenamiento" = CASE WHEN ${ultimoEntrenamiento !== undefined} THEN ${ultimoEntrenamiento ?? null}::date ELSE "ultimoEntrenamiento" END,
          "entrenamientoVence" = CASE WHEN ${entrenamientoVence !== undefined} THEN ${entrenamientoVence ?? null}::date ELSE "entrenamientoVence" END,
          "nivelI" = CASE WHEN ${nivelI !== undefined} THEN ${nivelI ?? null} ELSE "nivelI" END,
          "nivelII" = CASE WHEN ${nivelII !== undefined} THEN ${nivelII ?? null} ELSE "nivelII" END,
          "bachiller" = CASE WHEN ${bachiller !== undefined} THEN ${bachiller ?? null} ELSE "bachiller" END,
          "nivelIFecha" = CASE WHEN ${nivelIFecha !== undefined} THEN ${nivelIFecha ?? null}::date ELSE "nivelIFecha" END,
          "nivelIIFecha" = CASE WHEN ${nivelIIFecha !== undefined} THEN ${nivelIIFecha ?? null}::date ELSE "nivelIIFecha" END,
          "cargo" = CASE WHEN ${cargo !== undefined} THEN ${cargo ?? null} ELSE "cargo" END,
          "areaOrg" = CASE WHEN ${areaOrg !== undefined} THEN ${areaOrg ?? 'SEGURIDAD'} ELSE "areaOrg" END,
          "actualizadoEn" = now()
        WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
      // La ficha y Cumplimiento quedan con el mismo correo y teléfono que se acaba de guardar en el listado.
      // Solo lo que de verdad cambió: un guardado sin cambios (o de quien no ve la ficha) no borra nada en otro lado.
      const correoNuevo = correo !== undefined && texto(correo, 120) !== texto(actual.correo, 120) ? correo : undefined;
      const telefonoNuevo = telefono !== undefined && texto(telefono, 30) !== texto(actual.telefono, 30) ? telefono : undefined;
      if (correoNuevo !== undefined || telefonoNuevo !== undefined) {
        const [p] = (await this.prisma.$queryRaw<{ clave: string | null }[]>`
          SELECT COALESCE("claveRrhh", "cedula") AS "clave" FROM "OpGuardia" WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`) ?? [];
        if (p?.clave) await guardarContacto(this.prisma, actor.companyId, p.clave, { correo: correoNuevo, telefono: telefonoNuevo });
      }
      // Corregir la fecha de ingreso corrige el periodo laboral más reciente (el actual, o el último si ya salió).
      if (fechaIngreso !== undefined && fechaIngreso !== actual.fechaIngreso) {
        await this.prisma.$executeRaw`
          UPDATE "PersonaPeriodoLaboral" SET "fechaIngreso" = ${fechaIngreso ?? null}::date
           WHERE "id" = (SELECT "id" FROM "PersonaPeriodoLaboral" WHERE "personaId" = ${id} AND "companyId" = ${actor.companyId} ORDER BY "fechaIngreso" DESC NULLS LAST, "id" DESC LIMIT 1)`;
      }
      return { ok: true };
    } catch (err) {
      if (this.esCedulaRepetida(err)) throw new ConflictException('Ya existe una persona con esa cédula.');
      return this.falla(err, 'guardar los cambios');
    }
  }

  private async exigirLibre(companyId: number, cedula: string | null, nombre: string, excepto: number | null) {
    if (cedula) {
      const otro = await this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
        SELECT "id", "nombre" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND ("cedula" = ${cedula} OR "claveRrhh" = ${cedula}) AND "id" <> ${excepto ?? 0} LIMIT 1`;
      // Se dice de quién es (2026-12-22) para que la oficina pueda elegirla en vez de crearla otra vez.
      if (otro.length) throw new ConflictException(`Ya existe una persona con esa cédula: ${otro[0].nombre}.`);
      return;
    }
    // Sin cédula se compara por nombre contra TODO el listado (con o sin cédula) y aunque falten palabras o vengan en otro
    // orden: es la misma regla (personasParecidas) que tenía el alta de Operaciones, ahora única para RRHH, Operaciones y Custodias.
    const nombres = await this.prisma.$queryRaw<{ nombre: string }[]>`
      SELECT "nombre" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "id" <> ${excepto ?? 0}`;
    const parecida = personasParecidas(nombre, nombres)[0];
    if (parecida) throw new ConflictException(`Ya existe «${parecida.nombre}» en el listado y parece ser la misma persona. Búscala en la lista y ponle su cédula en lugar de crearla otra vez.`);
  }

  // ───────────────────────────── Conflictos de la unión ─────────────────────────────

  /**
   * Cierra solos los conflictos que ya no tienen qué revisar (2026-12-11): una de las personas ya no existe (se unió con otra y
   * se borró la repetida) o, en un «posible duplicado», una de las dos ya está dada de baja. Antes el aviso «N conflictos por
   * revisar» seguía mostrando esos casos aunque ya estuvieran resueltos, porque nada los volvía a mirar. Solo marca; no borra.
   */
  private async cerrarConflictosResueltos(companyId: number) {
    try {
      await this.prisma.$executeRaw`
        UPDATE "RrhhPersonaConflicto" c SET "resuelto" = true
         WHERE c."companyId" = ${companyId} AND c."resuelto" = false
           AND (
             (c."personaId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "OpGuardia" g WHERE g."id" = c."personaId" AND g."companyId" = c."companyId"))
             OR (c."otraPersonaId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "OpGuardia" g WHERE g."id" = c."otraPersonaId" AND g."companyId" = c."companyId"))
             OR (c."tipo" = 'POSIBLE_DUPLICADO' AND EXISTS (
                  SELECT 1 FROM "OpGuardia" g WHERE g."companyId" = c."companyId" AND g."activo" = false AND g."id" IN (c."personaId", c."otraPersonaId")))
           )`;
    } catch (err) {
      this.logger.warn(`No se pudieron cerrar los conflictos ya resueltos: ${(err as Error).message}`);
    }
  }

  async listarConflictos(companyId: number, incluirResueltos = false) {
    await this.cerrarConflictosResueltos(companyId);
    try {
      return await this.prisma.$queryRaw<
        { id: number; tipo: string; detalle: string; resuelto: boolean; creadoEn: Date; personaId: number | null; personaNombre: string | null; otraPersonaId: number | null; otraPersonaNombre: string | null }[]
      >`
        SELECT c."id", c."tipo", c."detalle", c."resuelto", c."creadoEn", c."personaId", p."nombre" AS "personaNombre",
               c."otraPersonaId", o."nombre" AS "otraPersonaNombre"
          FROM "RrhhPersonaConflicto" c
          LEFT JOIN "OpGuardia" p ON p."id" = c."personaId"
          LEFT JOIN "OpGuardia" o ON o."id" = c."otraPersonaId"
         WHERE c."companyId" = ${companyId} AND (${incluirResueltos} OR c."resuelto" = false)
         ORDER BY c."resuelto", c."creadoEn" DESC, c."id" DESC`;
    } catch (err) {
      return this.falla(err, 'cargar los conflictos');
    }
  }

  async marcarConflicto(companyId: number, id: number, resuelto: boolean) {
    try {
      const n = await this.prisma.$executeRaw`UPDATE "RrhhPersonaConflicto" SET "resuelto" = ${resuelto} WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      if (!n) throw new NotFoundException('No se encontró ese conflicto.');
      return { ok: true };
    } catch (err) {
      return this.falla(err, 'actualizar el conflicto');
    }
  }

  /**
   * Un dato que no cuadra al unir los listados es un problema de RRHH (los datos de la persona), no «entre» áreas: se anota como
   * aviso de datos pendientes de RRHH (`DatoPendiente`, con acceso rápido a la ficha). La tabla vieja `RrhhPersonaConflicto` ya
   * no se escribe ni se muestra, pero no se borra: si una clave ya estaba allí (resuelta o no) no se vuelve a avisar.
   */
  private async conflicto(companyId: number, tipo: string, clave: string, personaId: number | null, otraPersonaId: number | null, detalle: string, resuelto = false) {
    await this.prisma.$executeRaw`
      INSERT INTO "DatoPendiente" ("companyId", "area", "tipo", "clave", "cedula", "nombre", "detalle", "datos", "resuelto", "resueltoEn")
      SELECT ${companyId}, 'RRHH', ${tipo}, ${clave}, g."cedula", COALESCE(g."nombre", ''), ${detalle},
             jsonb_build_object('personaId', ${personaId}::int, 'otraPersonaId', ${otraPersonaId}::int, 'origen', 'union-padron'),
             ${resuelto}::boolean, CASE WHEN ${resuelto}::boolean THEN now() END
        FROM (SELECT ${personaId}::int AS id) p LEFT JOIN "OpGuardia" g ON g."id" = p.id AND g."companyId" = ${companyId}
       WHERE NOT EXISTS (SELECT 1 FROM "RrhhPersonaConflicto" o WHERE o."companyId" = ${companyId} AND o."tipo" = ${tipo} AND o."clave" = ${clave})
      ON CONFLICT ("companyId", "tipo", "clave") DO NOTHING`;
  }

  // ───────────────────────────── Unión con lo que RRHH ya tenía ─────────────────────────────

  async migrarTodas() {
    const empresas = await this.prisma.$queryRaw<{ companyId: number }[]>`
      SELECT DISTINCT "companyId" FROM "EmployeeDriveFolder" UNION SELECT DISTINCT "companyId" FROM "OpGuardia"`;
    for (const e of empresas) await this.migrarEmpresa(e.companyId);
  }

  /**
   * Une, por cédula, las personas de las carpetas de RRHH (`EmployeeDriveFolder` + su ficha y sus salidas) con el padrón
   * (`OpGuardia`). Idempotente: se puede correr las veces que haga falta (al arrancar, tras cada sincronización de RRHH
   * y a mano). NUNCA pisa un dato ya cargado: lo que no cuadra queda en `RrhhPersonaConflicto`.
   *  1. Misma clave RRHH o misma cédula real → es la misma persona: se enlaza (`claveRrhh`) y solo se rellenan los vacíos.
   *  2. Sin coincidencia por cédula → persona nueva (`origen = 'RRHH'`). Si su nombre es igual al de otra persona del
   *     padrón, NO se unen (la cédula manda): se avisa como posible duplicado.
   */
  /** Al contratar: correo y teléfono del candidato al listado, solo si ahí están vacíos. Nunca detiene la contratación. */
  async completarContacto(companyId: number, clave: string, postulacion: { correo?: string | null; telefono?: string | null }) {
    try {
      await completarListado(this.prisma, companyId, clave, postulacion);
    } catch (err) {
      this.logger.warn(`No se pudo completar el contacto del listado: ${(err as Error).message}`);
    }
  }

  async migrarEmpresa(companyId: number) {
    const resumen = { revisadas: 0, enlazadas: 0, creadas: 0, conflictos: 0 };
    const nuevoConflicto = async (...args: Parameters<PadronService['conflicto']>) => {
      await this.conflicto(...args);
      resumen.conflictos++;
    };
    try {
      const carpetas = await this.prisma.employeeDriveFolder.findMany({ where: { companyId } });
      if (carpetas.length === 0) return resumen;
      const personas = await this.prisma.$queryRaw<
        { id: number; cedula: string | null; claveRrhh: string | null; nombre: string; fechaIngreso: string | null; activo: boolean; telefono: string | null; correo: string | null }[]
      >`
        SELECT "id", "cedula", "claveRrhh", "nombre", to_char("fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", "activo", "telefono", "correo"
          FROM "OpGuardia" WHERE "companyId" = ${companyId}`;
      const porClave = new Map(personas.filter((p) => p.claveRrhh).map((p) => [p.claveRrhh as string, p]));
      const porCedula = new Map(personas.filter((p) => p.cedula).map((p) => [p.cedula as string, p]));
      const porNombre = new Map<string, typeof personas>();
      for (const p of personas) porNombre.set(claveNombre(p.nombre), [...(porNombre.get(claveNombre(p.nombre)) ?? []), p]);

      const fichas = await this.prisma.guardiaFichaPersonal.findMany({
        where: { companyId, cedula: { in: carpetas.map((c) => c.cedula) } },
        select: { cedula: true, camposPersonalizados: true, telefono: true, email: true, puestoFormal: true },
      });
      const fichaPorClave = new Map(fichas.map((f) => [f.cedula, f]));
      const movimientos = await this.prisma.movimientoPersonal.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        select: { cedula: true, tipo: true, estado: true, completadoAt: true, createdAt: true },
      });
      const ultimo = new Map<string, (typeof movimientos)[number]>();
      for (const m of movimientos) if (!ultimo.has(m.cedula)) ultimo.set(m.cedula, m);
      const cargos = await this.core.listarCargos(companyId);
      const cargoPorNombre = new Map(cargos.map((c) => [c.nombre.toLowerCase(), c]));
      const diaIngreso = (f?: { camposPersonalizados: unknown } | null) => {
        const v = (f?.camposPersonalizados as Record<string, unknown> | null)?.fecha_ingreso;
        return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null;
      };

      for (const c of carpetas) {
        resumen.revisadas++;
        const clave = c.cedula;
        const real = esDocumentoReal(clave);
        const ficha = fichaPorClave.get(clave);
        const fechaFicha = diaIngreso(ficha);
        const mov = ultimo.get(clave);
        const fuera = !!mov && mov.tipo === 'SALIDA' && mov.estado === 'COMPLETADO';
        let existente = porClave.get(clave) ?? (real ? porCedula.get(clave) : undefined);

        // Sin cédula en ninguno de los dos lados (la clave de RRHH es interna, «ID-OP-…» si la creó Operaciones desde un
        // viaje) y un solo candidato con ese mismo nombre: es la misma persona. No se toca ninguna cédula; solo se enlaza.
        if (!existente && !real) {
          const k = claveNombre(c.employeeName);
          const candidatos = (porNombre.get(k) ?? []).filter((p) => !p.cedula && !p.claveRrhh);
          const carpetasIgual = carpetas.filter((x) => !esDocumentoReal(x.cedula) && claveNombre(x.employeeName) === k).length;
          if (candidatos.length === 1 && carpetasIgual === 1) {
            existente = candidatos[0];
            await nuevoConflicto(companyId, 'ENLAZADO_POR_NOMBRE', String(existente.id), existente.id, null, `Se enlazó con el registro de RRHH solo por el nombre (ninguno tenía cédula): confirmar que es la misma persona.`, true);
          }
        }

        if (existente) {
          // Misma persona: solo se enlaza y se rellenan los vacíos.
          if (!existente.claveRrhh) {
            await this.prisma.$executeRaw`UPDATE "OpGuardia" SET "claveRrhh" = ${clave}, "actualizadoEn" = now() WHERE "id" = ${existente.id} AND "claveRrhh" IS NULL`;
            existente.claveRrhh = clave;
            porClave.set(clave, existente);
            resumen.enlazadas++;
          }
          await this.prisma.$executeRaw`
            UPDATE "OpGuardia" SET
              "fechaIngreso" = COALESCE("fechaIngreso", ${fechaFicha}::date),
              "telefono" = COALESCE("telefono", ${ficha?.telefono ?? null}),
              "correo" = COALESCE("correo", ${ficha?.email ?? null})
            WHERE "id" = ${existente.id}`;
          if (parecidoNombres(existente.nombre, c.employeeName) < 0.5) {
            await nuevoConflicto(companyId, 'NOMBRE_DISTINTO', String(existente.id), existente.id, null, `El nombre no coincide: figura como «${existente.nombre}» y como «${c.employeeName}». Confirmar la grafía correcta.`);
          }
          if (fechaFicha && existente.fechaIngreso && fechaFicha !== existente.fechaIngreso) {
            await nuevoConflicto(companyId, 'FECHA_INGRESO_DISTINTA', String(existente.id), existente.id, null, `La fecha de ingreso no coincide: figura el ${existente.fechaIngreso} y el ${fechaFicha}. Confirmar la correcta (se conserva ${existente.fechaIngreso}).`);
          }
          if (fuera && existente.activo) {
            await nuevoConflicto(companyId, 'ESTADO_DISTINTO', String(existente.id), existente.id, null, 'Tiene una salida registrada pero sigue activo: confirmar si debe darse de baja.');
          }
          if (!fuera && !existente.activo) {
            await nuevoConflicto(companyId, 'ESTADO_DISTINTO', `${existente.id}-baja`, existente.id, null, 'Está dado de baja pero no tiene registrada su salida: registrarla (fecha y motivo).');
          }
          continue;
        }

        // Persona nueva en el padrón.
        const cargoCrudo = (c.puesto || ficha?.puestoFormal || '').trim();
        const cargoCat = cargoPorNombre.get(cargoCrudo.toLowerCase());
        const esAdmin = c.folderType === 'PERSONAL_ADMIN';
        const areaOrg: AreaOrg = cargoCat?.area ?? (esAdmin ? 'ADMINISTRATIVO' : 'SEGURIDAD');
        const cargo = cargoCat?.nombre ?? (esAdmin ? (cargoCrudo || 'Administrativo') : 'Guardia');
        const nombre = c.employeeName.replace(/\s+/g, ' ').trim();
        const fechaSalida = fuera ? (mov?.completadoAt ?? mov?.createdAt ?? new Date()).toISOString().slice(0, 10) : null;
        const ins = await this.prisma.$queryRaw<{ id: number }[]>`
          INSERT INTO "OpGuardia" ("companyId", "cedula", "claveRrhh", "nombre", "telefono", "correo", "fechaIngreso", "activo", "fechaSalida", "bajaEn", "origen", "cargo", "areaOrg")
          VALUES (${companyId}, ${real ? clave : null}, ${clave}, ${nombre}, ${ficha?.telefono ?? null}, ${ficha?.email ?? null}, ${fechaFicha}::date, ${!fuera}, ${fechaSalida}::date,
                  ${fechaSalida ? `${fechaSalida}T12:00:00-05:00` : null}::timestamptz, 'RRHH', ${cargo}, ${areaOrg})
          ON CONFLICT DO NOTHING
          RETURNING "id"`;
        if (!ins.length) continue; // otra instancia la creó al mismo tiempo
        resumen.creadas++;
        const nueva = { id: ins[0].id, cedula: real ? clave : null, claveRrhh: clave, nombre, fechaIngreso: fechaFicha, activo: !fuera, telefono: null, correo: null };
        porClave.set(clave, nueva);
        const iguales = (porNombre.get(claveNombre(nombre)) ?? []).filter((p) => p.id !== nueva.id);
        for (const otra of iguales) {
          await nuevoConflicto(companyId, 'POSIBLE_DUPLICADO', `${Math.min(nueva.id, otra.id)}-${Math.max(nueva.id, otra.id)}`, nueva.id, otra.id, `Hay dos personas con el mismo nombre («${nombre}») y cédulas distintas (o una sin cédula). Si son la misma, revisar la cédula correcta y registrar la salida de la repetida.`);
        }
        porNombre.set(claveNombre(nombre), [...(porNombre.get(claveNombre(nombre)) ?? []), nueva]);
      }
      if (resumen.creadas || resumen.enlazadas || resumen.conflictos) {
        this.logger.log(`Unión del padrón (empresa ${companyId}): ${JSON.stringify(resumen)}`);
      }
      return resumen;
    } catch (err) {
      this.logger.warn(`Unión del padrón (empresa ${companyId}): ${(err as Error).message}`);
      return resumen;
    }
  }

  // ───────────────────────────── Periodos laborales y catálogos nuevos (headcount, 2026-12-14) ─────────────────────────────

  /**
   * Periodos de una persona, del más reciente al más antiguo. Quien aún no tiene (alta de otra pantalla) recibe el suyo con sus fechas
   * actuales. `primerIngreso` es el ingreso más antiguo; `ingresoActual` el del periodo abierto (null si ya salió): de ahí sale la antigüedad.
   */
  async periodos(companyId: number, personaId: number) {
    try {
      const p = (
        await this.prisma.$queryRaw<{ id: number; activo: boolean }[]>`SELECT "id", "activo" FROM "OpGuardia" WHERE "id" = ${personaId} AND "companyId" = ${companyId}`
      )[0];
      if (!p) throw new NotFoundException('No se encontró a esa persona.');
      await this.prisma.$executeRaw`
        INSERT INTO "PersonaPeriodoLaboral" ("companyId", "personaId", "fechaIngreso", "fechaSalida", "motivoSalidaId", "cargo")
        SELECT g."companyId", g."id", g."fechaIngreso", g."fechaSalida", g."motivoSalidaId", g."cargo" FROM "OpGuardia" g
         WHERE g."id" = ${personaId} AND NOT EXISTS (SELECT 1 FROM "PersonaPeriodoLaboral" x WHERE x."personaId" = g."id")`;
      const periodos = await this.prisma.$queryRaw<
        { id: number; fechaIngreso: string | null; fechaSalida: string | null; motivoSalidaId: number | null; motivo: string | null; cargo: string | null; notas: string | null }[]
      >`
        SELECT x."id", to_char(x."fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", to_char(x."fechaSalida", 'YYYY-MM-DD') AS "fechaSalida",
               x."motivoSalidaId", m."nombre" AS "motivo", x."cargo", x."notas"
          FROM "PersonaPeriodoLaboral" x
          LEFT JOIN "RrhhMotivoSalida" m ON m."id" = x."motivoSalidaId" AND m."companyId" = x."companyId"
         WHERE x."personaId" = ${personaId} AND x."companyId" = ${companyId}
         ORDER BY x."fechaIngreso" DESC NULLS LAST, x."id" DESC`;
      const ingresos = periodos.map((x) => x.fechaIngreso).filter((f): f is string => !!f).sort();
      const abierto = periodos.find((x) => !x.fechaSalida);
      return {
        periodos: periodos.map((x) => ({ ...x, actual: !x.fechaSalida })),
        primerIngreso: ingresos[0] ?? null,
        ingresoActual: p.activo ? (abierto?.fechaIngreso ?? null) : null,
      };
    } catch (err) {
      return this.falla(err, 'cargar los periodos en la empresa');
    }
  }

  /**
   * Migración del headcount de RRHH (2026-12-14), idempotente y solo aditiva, anotada en `MigracionDatos`:
   *  1. Siembra: por cada persona sin periodos, un periodo con su fecha de ingreso/salida actuales.
   *  2. Catálogos: agrega a cada empresa que ya tenía el suyo los motivos de salida y cargos nuevos, solo si no existen por nombre.
   */
  async migrarHeadcount() {
    const sembradas = await this.prisma.$executeRaw`
      INSERT INTO "PersonaPeriodoLaboral" ("companyId", "personaId", "fechaIngreso", "fechaSalida", "motivoSalidaId", "cargo")
      SELECT g."companyId", g."id", g."fechaIngreso", g."fechaSalida", g."motivoSalidaId", g."cargo" FROM "OpGuardia" g
       WHERE NOT EXISTS (SELECT 1 FROM "PersonaPeriodoLaboral" x WHERE x."personaId" = g."id")`;
    await this.prisma.$executeRawUnsafe(MIGRACION_DATOS_DDL);
    const marca = async (clave: string) => this.prisma.$executeRawUnsafe(SQL_MARCAR_MIGRACION, clave);
    if (await marca('periodos-laborales-2026-12')) this.logger.log(`Periodos laborales sembrados: ${sembradas}`);
    const empresas = await this.prisma.$queryRaw<{ companyId: number }[]>`
      SELECT DISTINCT "companyId" FROM "OpGuardia" UNION SELECT DISTINCT "companyId" FROM "RrhhMotivoSalida" UNION SELECT DISTINCT "companyId" FROM "RrhhCargo"`;
    for (const e of empresas) {
      // Una sola vez por empresa: si después RRHH borra uno de estos motivos o cargos, no vuelve a aparecer solo.
      if (!(await marca(`headcount-catalogos-2026-12-c${e.companyId}`))) continue;
      await this.core.listarMotivos(e.companyId); // si la empresa aún no tenía catálogo, se siembra el de fábrica (ya incluye los nuevos)
      await this.core.listarCargos(e.companyId);
      let ordenM = (await this.prisma.$queryRaw<{ n: number }[]>`SELECT COALESCE(max("orden") + 1, 0)::int AS n FROM "RrhhMotivoSalida" WHERE "companyId" = ${e.companyId}`)[0].n;
      for (const m of MOTIVOS_NUEVOS_HEADCOUNT) {
        await this.prisma.$executeRaw`
          INSERT INTO "RrhhMotivoSalida" ("companyId", "nombre", "cuentaRotacion", "orden") VALUES (${e.companyId}, ${m.nombre}, ${m.cuentaRotacion}, ${ordenM++}) ON CONFLICT DO NOTHING`;
      }
      let ordenC = (await this.prisma.$queryRaw<{ n: number }[]>`SELECT COALESCE(max("orden") + 1, 0)::int AS n FROM "RrhhCargo" WHERE "companyId" = ${e.companyId}`)[0].n;
      for (const c of CARGOS_NUEVOS_HEADCOUNT) {
        await this.prisma.$executeRaw`
          INSERT INTO "RrhhCargo" ("companyId", "nombre", "area", "orden", "cuentaEntrenamiento")
          VALUES (${e.companyId}, ${c.nombre}, ${c.area}, ${ordenC++}, ${cuentaEntrenamientoPorDefecto(c.nombre, c.area)}) ON CONFLICT DO NOTHING`;
      }
    }
  }

  // ───────────────────────────── Salida (la usa RRHH) ─────────────────────────────

  registrarSalida(companyId: number, id: number, b: Record<string, unknown>) {
    return this.core.registrarSalida(companyId, id, b);
  }

  reactivar(companyId: number, id: number, fecha?: unknown) {
    return this.core.reactivar(companyId, id, fecha);
  }
}
