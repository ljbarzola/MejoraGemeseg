import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { liberarConciliacion, conciliadaSql } from './conciliacion-liberar.util';
import { PrismaService } from '../../prisma/prisma.service';
import { asegurarContabilidad } from './contabilidad.schema';
import { asegurarEsquemaContabilidad } from './emisores.schema';
import { EmisoresService } from './emisores.service';
import {
  PERSONAS_POR_VIAJE,
  TIPOS_CUSTODIA,
  esDiaValido,
  esTipoValido,
  tarifaVigente,
  tarifasDeHoy,
  type TarifaFila,
} from './tarifas.util';
import {
  diaDDMMAAAA,
  diaEcuador,
  diasDelMes,
  dondeFechaViaje,
  esMesValido,
  etiquetaMes,
  fechaDeViaje,
  mesActualEcuador,
  mesDeViaje,
  resolverPeriodo,
  rangoDiasEcuador,
  ultimosMeses,
} from '../../common/utils/viaje-fechas.util';

const TIPO_LABELS: Record<string, string> = {
  HACIENDA: 'Hacienda',
  PUERTO: 'Contenedores',
  VIP: 'VIP',
};

export interface CrearTarifaDto {
  tipo: string;
  valorPorPersona: number;
  vigenteDesde: string;
}

export interface AjusteDto {
  /** EXTRA suma a lo que se le paga a la persona; DESCUENTO resta. */
  tipo: string;
  persona: string;
  cedula?: string;
  /** Día del ajuste. Si va ligado a un viaje se toma el día de ese viaje. */
  fecha?: string;
  /** Siempre positivo: el signo lo da el tipo. */
  monto: number;
  concepto: string;
  /** Viaje al que aplica (opcional). */
  custodiaId?: number | null;
  /** Empresa a la que pertenece el ajuste (obligatoria al crear; al editar, si falta se conserva la de antes). */
  emisorId?: number | null;
}

export interface RegistrarPagosDto {
  /** Pagos que se registran como pagados: un viaje y el rol de la persona en él. */
  items: { custodiaId: number; rol: string }[];
  /** Día en que se pagó (no puede ser futuro). Por defecto, hoy. */
  fecha?: string;
  referencia?: string;
  /** Empresa que paga (obligatoria): todos los pagos del lote quedan a su nombre. */
  emisorId?: number | null;
}

interface PagoRegistrado {
  conciliado?: boolean;
  id: number;
  custodiaId: number;
  rol: string;
  monto: number;
  ajuste: number;
  total: number;
  pagadoEn: string;
  referencia: string | null;
  /** Empresa a la que pertenece el pago registrado. */
  emisorId: number | null;
  emisorNombre: string | null;
}

// Custodio 3 y 4 (2026-11-24): cobran como custodios, pero solo cuentan si el viaje los tiene con nombre.
const ROLES_VIAJE = ['Chofer', 'Custodio 1', 'Custodio 2', 'Custodio 3', 'Custodio 4'];

/** Las personas que cobran en un viaje, con su rol. El chofer y los custodios 1 y 2 siempre; el 3 y el 4 solo si van. */
function personasDeViaje(c: any): { nombre: string; cedula: string; rol: string }[] {
  const todas = [
    { nombre: c.choferName, cedula: c.choferCedula, rol: 'Chofer' },
    { nombre: c.custodio1Name, cedula: c.custodio1Cedula, rol: 'Custodio 1' },
    { nombre: c.custodio2Name, cedula: c.custodio2Cedula, rol: 'Custodio 2' },
    { nombre: c.custodio3Name, cedula: c.custodio3Cedula, rol: 'Custodio 3' },
    { nombre: c.custodio4Name, cedula: c.custodio4Cedula, rol: 'Custodio 4' },
  ];
  return todas.filter((p, i) => i < 3 || (p.nombre ?? '').trim() !== '');
}

/** Etiqueta corta del rol para la matriz: «Cust. 3». */
const etiquetaRolCorta = (rol: string) => rol.replace('Custodio', 'Cust.');

interface AjusteFila {
  id: number;
  tipo: string;
  cedula: string;
  persona: string;
  fecha: string;
  monto: number;
  concepto: string;
  custodiaId: number | null;
  numeroGuia: string | null;
  emisorId: number | null;
  emisorNombre: string | null;
}

/** Texto de empresas que abarca un documento o una cifra («Todas las empresas» / «Empresas: Megamont, Adasmeg»). */
export interface EmpresasAbarcadas {
  ids: number[];
  nombres: string[];
  todas: boolean;
  /** Hay más de una marcada: los listados llevan una columna «Empresa». */
  varias: boolean;
  texto: string;
}

/**
 * Un pago registrado se ve si su empresa está marcada. Lo que todavía no está pagado se ve con la empresa SUGERIDA (la del
 * pilar de los servicios de su cliente); si no se puede deducir, queda «Por asignar» y se ve siempre (salvo que quien
 * llama lo cuente aparte con `incluirPorAsignar = false`).
 */
const visibleEnFiltro = (
  pago: { emisorId: number | null } | undefined, ids?: number[], sugerida?: number | null, incluirPorAsignar = true,
) => {
  if (!ids) return true;
  if (pago) return pago.emisorId === null || ids.includes(pago.emisorId);
  if (sugerida === null || sugerida === undefined) return incluirPorAsignar;
  return ids.includes(sugerida);
};

const redondear = (n: number) => Math.round(n * 100) / 100;
/** Lo que el ajuste suma (+) o resta (−) a la persona. */
const firmado = (a: { tipo: string; monto: number }) => (a.tipo === 'DESCUENTO' ? -a.monto : a.monto);
/** Una persona se reconoce por su cédula; si no la tiene, por su nombre. */
const clavePersona = (cedula: string | null | undefined, nombre: string | null | undefined) =>
  (cedula ?? '').trim() || (nombre ?? '').trim().toLowerCase();

/**
 * Exige un día real del calendario. Si el texto tiene forma de fecha pero no existe (2026-02-31) lo dice claro
 * (antes salía un 500 genérico al llegar a Postgres: hallazgo B1).
 */
function exigirDia(valor: unknown, queFalta: string, nombre: string): string {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) && !esDiaValido(valor)) {
    throw new BadRequestException(`La fecha ${nombre} no existe en el calendario (${valor}). Revisa el día y el mes.`);
  }
  if (!esDiaValido(valor)) throw new BadRequestException(queFalta);
  return valor;
}

/**
 * Contabilidad (2026-11-16): el dinero de las custodias. Antes vivía mezclado en el módulo
 * Custodias (tarifas escritas en el código, nómina, ganancias por persona). Custodias ahora solo
 * registra el viaje; aquí se le pone precio.
 *
 * Cada viaje se paga con la tarifa vigente el día del viaje (ver tarifas.util.ts). Si un tipo no
 * tiene tarifa definida, el viaje se cuenta pero con monto 0 y se avisa (no se inventa un valor).
 */
@Injectable()
export class ContabilidadService implements OnModuleInit {
  private readonly logger = new Logger(ContabilidadService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
  ) {}

  /** Qué empresas abarca una consulta (para el encabezado de los documentos y la nota de las cifras). Sin filtro = todas. */
  async empresasAbarcadas(companyId: number, ids?: number[]): Promise<EmpresasAbarcadas> {
    if (!ids) return { ids: [], nombres: [], todas: true, varias: false, texto: 'Todas las empresas' };
    const filas = await this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
      SELECT "id", "nombre" FROM "ContabEmisor" WHERE "companyId" = ${companyId} ORDER BY "esPrincipal" DESC, "orden", "id"`;
    const todos = Array.isArray(filas) ? filas : [];
    const elegidas = todos.filter((e) => ids.includes(e.id));
    const todas = elegidas.length === todos.length;
    const nombres = elegidas.map((e) => e.nombre);
    return {
      ids, nombres, todas, varias: ids.length > 1,
      texto: todas ? 'Todas las empresas' : `Empresas: ${nombres.join(', ')}`,
    };
  }

  async onModuleInit() {
    try {
      await asegurarEsquemaContabilidad(this.prisma);
      const sembrada = await asegurarContabilidad(this.prisma as any);
      if (sembrada) {
        this.logger.log('Tarifas de custodia sembradas para las empresas que ya tenían viajes.');
      }
    } catch (err) {
      this.logger.warn(
        `No se pudieron asegurar las tablas de Contabilidad: ${(err as Error).message}`,
      );
    }
  }

  // ───────────────────────────── Tarifas ─────────────────────────────

  private async cargarTarifas(companyId: number): Promise<TarifaFila[]> {
    return this.prisma.$queryRaw<TarifaFila[]>`
      SELECT "tipo", "valorPorPersona"::float8 AS "valorPorPersona", "vigenteDesde"::text AS "vigenteDesde"
      FROM "ContabTarifaCustodia"
      WHERE "companyId" = ${companyId}`;
  }

  async getTarifas(companyId: number) {
    const hoy = diaEcuador(new Date());
    const historial = await this.prisma.$queryRaw<
      { id: number; tipo: string; valorPorPersona: number; vigenteDesde: string; creadaEn: Date }[]
    >`
      SELECT "id", "tipo", "valorPorPersona"::float8 AS "valorPorPersona",
             "vigenteDesde"::text AS "vigenteDesde", "creadaEn"
      FROM "ContabTarifaCustodia"
      WHERE "companyId" = ${companyId}
      ORDER BY "vigenteDesde" DESC, "tipo" ASC`;
    const filas: TarifaFila[] = historial;
    return {
      hoy,
      personasPorViaje: PERSONAS_POR_VIAJE,
      vigentes: tarifasDeHoy(filas, hoy),
      // Toda tarifa se puede corregir o quitar (2026-11-16): lo ya registrado como pagado no cambia porque guarda su
      // monto; lo pendiente se recalcula. `rige` avisa a la pantalla si la tarifa ya está en uso.
      historial: historial.map((t) => ({ ...t, rige: t.vigenteDesde <= hoy })),
    };
  }

  async crearTarifa(companyId: number, userId: number, dto: CrearTarifaDto) {
    if (!esTipoValido(dto?.tipo)) {
      throw new BadRequestException('El tipo debe ser Hacienda, Contenedores o VIP.');
    }
    const valor = Number(dto.valorPorPersona);
    if (!Number.isFinite(valor) || valor <= 0 || valor > 100000) {
      throw new BadRequestException('La tarifa debe ser un valor mayor a 0.');
    }
    exigirDia(dto.vigenteDesde, 'Indica desde qué día rige la tarifa.', 'de inicio de la tarifa');
    const valorRedondeado = Math.round(valor * 100) / 100;
    await this.prisma.$executeRaw`
      INSERT INTO "ContabTarifaCustodia" ("companyId", "tipo", "valorPorPersona", "vigenteDesde", "creadaPorId")
      VALUES (${companyId}, ${dto.tipo}, ${valorRedondeado}, ${dto.vigenteDesde}::date, ${userId})
      ON CONFLICT ("companyId", "tipo", "vigenteDesde")
      DO UPDATE SET "valorPorPersona" = EXCLUDED."valorPorPersona", "creadaPorId" = EXCLUDED."creadaPorId"`;
    return this.getTarifas(companyId);
  }

  async eliminarTarifa(companyId: number, id: number) {
    const borradas = await this.prisma.$executeRaw`
      DELETE FROM "ContabTarifaCustodia" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!borradas) throw new NotFoundException('Tarifa no encontrada.');
    return this.getTarifas(companyId);
  }

  /**
   * Corrige el valor y/o el día de inicio de una tarifa, rija ya o no (2026-11-16: «que se pueda editar siempre»).
   * Los pagos YA REGISTRADOS conservan su monto; los pendientes de esos viajes se recalculan con el valor nuevo.
   */
  async actualizarTarifa(companyId: number, id: number, dto: Partial<CrearTarifaDto>) {
    const filas = await this.prisma.$queryRaw<{ tipo: string; vigenteDesde: string }[]>`
      SELECT "tipo", "vigenteDesde"::text AS "vigenteDesde" FROM "ContabTarifaCustodia"
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (filas.length === 0) throw new NotFoundException('Tarifa no encontrada.');
    const actual = filas[0];
    const valor = Number(dto?.valorPorPersona);
    if (!Number.isFinite(valor) || valor <= 0 || valor > 100000) {
      throw new BadRequestException('La tarifa debe ser un valor mayor a 0.');
    }
    const desde = dto?.vigenteDesde ?? actual.vigenteDesde;
    exigirDia(desde, 'Indica desde qué día rige la tarifa.', 'de inicio de la tarifa');
    const repetida = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabTarifaCustodia"
      WHERE "companyId" = ${companyId} AND "tipo" = ${actual.tipo}
        AND "vigenteDesde" = ${desde}::date AND "id" <> ${id}`;
    if (repetida.length > 0) {
      throw new BadRequestException('Ya hay una tarifa de ese tipo que rige desde ese día.');
    }
    await this.prisma.$executeRaw`
      UPDATE "ContabTarifaCustodia"
      SET "valorPorPersona" = ${redondear(valor)}, "vigenteDesde" = ${desde}::date
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.getTarifas(companyId);
  }

  // ───────────────────────────── Ajustes (extras y descuentos) ─────────────────────────────

  /** Ajustes de la empresa, opcionalmente solo los de un rango de días. Se ignoran filas con un tipo que no es EXTRA/DESCUENTO. */
  private async cargarAjustes(companyId: number, desde?: string, hasta?: string, ids?: number[]): Promise<AjusteFila[]> {
    const filas = await this.prisma.$queryRaw<AjusteFila[]>`
      SELECT a."id", a."tipo", a."cedula", a."persona", a."fecha"::text AS "fecha", a."monto"::float8 AS "monto",
             a."concepto", a."custodiaId", a."numeroGuia", a."emisorId", e."nombre" AS "emisorNombre"
      FROM "ContabAjusteCustodia" a
      LEFT JOIN "ContabEmisor" e ON e."id" = a."emisorId"
      WHERE a."companyId" = ${companyId}
        AND (${desde ?? null}::date IS NULL OR a."fecha" >= ${desde ?? null}::date)
        AND (${hasta ?? null}::date IS NULL OR a."fecha" <= ${hasta ?? null}::date)
      ORDER BY a."fecha" DESC, a."id" DESC`;
    // El filtro de empresas se aplica aquí (los ajustes siempre tienen empresa: se asigna al crearlos y al arrancar).
    return (filas ?? []).filter(
      (a) => (a.tipo === 'EXTRA' || a.tipo === 'DESCUENTO') && (!ids || (a.emisorId !== null && a.emisorId !== undefined && ids.includes(a.emisorId))),
    );
  }

  async getAjustes(companyId: number, ids?: number[]) {
    const ajustes = await this.cargarAjustes(companyId, undefined, undefined, ids);
    return { ajustes: ajustes.map((a) => ({ ...a, emisorId: a.emisorId ?? null, emisorNombre: a.emisorNombre ?? null, firmado: firmado(a) })) };
  }

  /** ¿La persona ya cobró por este viaje (pago registrado)? Un ajuste ligado a ese pago no se puede crear, cambiar ni quitar. */
  private async pagoRegistrado(companyId: number, custodiaId: number | null, cedula: string, persona: string): Promise<boolean> {
    if (!custodiaId) return false;
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabPagoCustodia"
      WHERE "companyId" = ${companyId} AND "custodiaId" = ${custodiaId} AND "clave" = ${clavePersona(cedula, persona)}`;
    return (filas ?? []).length > 0;
  }

  /** Valida y normaliza un ajuste (el mismo trato al crearlo y al editarlo). */
  private async validarAjuste(companyId: number, dto: AjusteDto, emisorActual?: number | null) {
    if (dto?.tipo !== 'EXTRA' && dto?.tipo !== 'DESCUENTO') {
      throw new BadRequestException('El ajuste debe ser un extra o un descuento.');
    }
    const persona = (dto.persona ?? '').trim();
    if (!persona) throw new BadRequestException('Elige a quién se le aplica el ajuste.');
    const monto = Number(dto.monto);
    if (!Number.isFinite(monto) || monto <= 0 || monto > 100000) {
      throw new BadRequestException('El monto debe ser un valor mayor a 0.');
    }
    const concepto = (dto.concepto ?? '').trim();
    if (!concepto) throw new BadRequestException('Escribe el motivo del ajuste.');
    if (concepto.length > 200) throw new BadRequestException('El motivo es muy largo (máximo 200 letras).');
    const cedula = (dto.cedula ?? '').trim();

    let fecha = dto.fecha;
    let custodiaId: number | null = null;
    let numeroGuia: string | null = null;
    if (dto.custodiaId) {
      const viaje = await this.prisma.custodia.findFirst({ where: { id: Number(dto.custodiaId), companyId } });
      if (!viaje) throw new BadRequestException('El viaje elegido no existe.');
      const participa = personasDeViaje(viaje).some(
        (p) => clavePersona(p.cedula, p.nombre) === clavePersona(cedula, persona),
      );
      if (!participa) throw new BadRequestException('Esa persona no participó en el viaje elegido.');
      custodiaId = viaje.id;
      numeroGuia = viaje.numeroGuia;
      fecha = this.diaDelViaje(viaje); // un ajuste de un viaje cuenta en el día de ese viaje
    }
    exigirDia(fecha, 'Indica la fecha del ajuste.', 'del ajuste');
    if (await this.pagoRegistrado(companyId, custodiaId, cedula, persona)) {
      throw new BadRequestException(
        'Ese pago ya está registrado como pagado. Deshaz el pago en «Pagos» para cambiar sus extras o descuentos.',
      );
    }
    // La empresa del ajuste es obligatoria; al editar, si no llega se conserva la de antes.
    const emisor = await this.emisores.exigir(
      companyId, dto.emisorId === undefined || dto.emisorId === null ? emisorActual ?? null : dto.emisorId, 'la empresa del ajuste',
    );
    return { tipo: dto.tipo, persona, cedula, monto: redondear(monto), concepto, fecha, custodiaId, numeroGuia, emisorId: emisor.id };
  }

  async crearAjuste(companyId: number, userId: number, dto: AjusteDto) {
    const a = await this.validarAjuste(companyId, dto);
    await this.prisma.$executeRaw`
      INSERT INTO "ContabAjusteCustodia"
        ("companyId", "tipo", "cedula", "persona", "fecha", "monto", "concepto", "custodiaId", "numeroGuia", "creadoPorId", "emisorId")
      VALUES (${companyId}, ${a.tipo}, ${a.cedula}, ${a.persona}, ${a.fecha}::date, ${a.monto}, ${a.concepto},
              ${a.custodiaId}, ${a.numeroGuia}, ${userId}, ${a.emisorId})`;
    return this.getAjustes(companyId);
  }

  async actualizarAjuste(companyId: number, id: number, dto: AjusteDto) {
    const existe = await this.prisma.$queryRaw<{ id: number; custodiaId: number | null; cedula: string; persona: string; emisorId: number | null }[]>`
      SELECT "id", "custodiaId", "cedula", "persona", "emisorId" FROM "ContabAjusteCustodia" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (existe.length === 0) throw new NotFoundException('Ajuste no encontrado.');
    // También el ajuste de antes: si estaba ligado a un pago ya registrado, no se mueve.
    if (await this.pagoRegistrado(companyId, existe[0].custodiaId ?? null, existe[0].cedula ?? '', existe[0].persona ?? '')) {
      throw new BadRequestException(
        'Ese pago ya está registrado como pagado. Deshaz el pago en «Pagos» para cambiar sus extras o descuentos.',
      );
    }
    const a = await this.validarAjuste(companyId, dto, existe[0].emisorId ?? null);
    await this.prisma.$executeRaw`
      UPDATE "ContabAjusteCustodia"
      SET "tipo" = ${a.tipo}, "cedula" = ${a.cedula}, "persona" = ${a.persona}, "fecha" = ${a.fecha}::date,
          "monto" = ${a.monto}, "concepto" = ${a.concepto}, "custodiaId" = ${a.custodiaId}, "numeroGuia" = ${a.numeroGuia},
          "emisorId" = ${a.emisorId}
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.getAjustes(companyId);
  }

  async eliminarAjuste(companyId: number, id: number) {
    const previo = await this.prisma.$queryRaw<{ custodiaId: number | null; cedula: string; persona: string }[]>`
      SELECT "custodiaId", "cedula", "persona" FROM "ContabAjusteCustodia" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if ((previo ?? []).length > 0 && (await this.pagoRegistrado(companyId, previo[0].custodiaId ?? null, previo[0].cedula ?? '', previo[0].persona ?? ''))) {
      throw new BadRequestException(
        'Ese pago ya está registrado como pagado. Deshaz el pago en «Pagos» para cambiar sus extras o descuentos.',
      );
    }
    const borradas = await this.prisma.$executeRaw`
      DELETE FROM "ContabAjusteCustodia" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!borradas) throw new NotFoundException('Ajuste no encontrado.');
    return this.getAjustes(companyId);
  }

  // ───────────────────────────── Viajes y pagos ─────────────────────────────

  private diaDelViaje(c: { fechaHoraSalida: Date | null; createdAt: Date }): string {
    return diaEcuador(fechaDeViaje(c));
  }

  /** Viajes que llegaron a su destino (los únicos que se pagan), con su fecha de viaje entre los días dados. */
  private async viajesLlego(companyId: number, desde?: string, hasta?: string) {
    const viajes = await this.prisma.custodia.findMany({
      where: {
        companyId,
        estado: 'LLEGO',
        ...dondeFechaViaje(rangoDiasEcuador(desde, hasta)),
      },
      orderBy: { createdAt: 'desc' },
    });
    // Cada viaje lleva la empresa sugerida (la de la línea de servicio de su cliente); null = por asignar.
    const sugeridas = await this.emisores.sugeridasDeViajes(companyId, viajes);
    return viajes.map((c) => Object.assign(c, { empresaSugeridaId: sugeridas.get(c.id) ?? null }));
  }

  /** Nombre de cada empresa, para rotular la sugerida de los viajes por pagar. */
  private async nombresEmpresas(companyId: number): Promise<Map<number, string>> {
    return new Map((await this.emisores.basicos(companyId)).map((e) => [e.id, e.nombre]));
  }

  /** Pagos ya registrados como pagados, por viaje y rol (con el monto congelado al registrarlos). */
  private async cargarPagados(companyId: number): Promise<Map<string, PagoRegistrado>> {
    const filas = await this.prisma.$queryRaw<PagoRegistrado[]>`
      SELECT p."id", p."custodiaId", p."rol", p."monto"::float8 AS "monto", p."ajuste"::float8 AS "ajuste",
             p."total"::float8 AS "total", p."pagadoEn"::text AS "pagadoEn", p."referencia", p."emisorId", e."nombre" AS "emisorNombre",
             ${conciliadaSql('PAGO_CUSTODIA', Prisma.sql`p."id"`)} AS "conciliado"
      FROM "ContabPagoCustodia" p
      LEFT JOIN "ContabEmisor" e ON e."id" = p."emisorId"
      WHERE p."companyId" = ${companyId}`;
    const m = new Map<string, PagoRegistrado>();
    for (const f of filas ?? []) {
      if (f && f.custodiaId !== undefined && f.rol) m.set(`${f.custodiaId}|${f.rol}`, f);
    }
    return m;
  }

  /** Las personas de un viaje que entran en el filtro de empresas: las pagadas por su empresa, las pendientes por la empresa sugerida; lo que no tiene sugerida es «Por asignar». */
  private personasVisibles(c: any, pagados?: Map<string, PagoRegistrado>, ids?: number[], incluirPorAsignar = true) {
    return personasDeViaje(c).filter((p) => visibleEnFiltro(pagados?.get(`${c.id}|${p.rol}`), ids, c.empresaSugeridaId, incluirPorAsignar));
  }

  /**
   * Las tres personas que cobran en un viaje, con lo que cobra cada una (null = el tipo no tiene tarifa ese día).
   * Si el pago ya se registró como pagado, se usa el monto que se congeló en ese momento.
   */
  private pagosDeViaje(c: any, tarifas: TarifaFila[], pagados?: Map<string, PagoRegistrado>, ids?: number[], incluirPorAsignar = true) {
    const tarifa = tarifaVigente(tarifas, c.tipoCustodia, this.diaDelViaje(c));
    return this.personasVisibles(c, pagados, ids, incluirPorAsignar).map((p) => {
      const congelado = pagados?.get(`${c.id}|${p.rol}`);
      return {
        ...p,
        nombre: (p.nombre ?? '').trim(),
        cedula: (p.cedula ?? '').trim(),
        tarifa: congelado ? congelado.monto : tarifa,
      };
    });
  }

  /**
   * El listado de Contabilidad (2026-11-16): UNA FILA POR PAGO, o sea por persona y viaje, de todos los viajes
   * que llegaron. Se entrega completo y la pantalla filtra por columna (fecha, persona, tipo…), como el resto
   * de las listas de la app; no hay que buscar por fechas.
   */
  async getPagos(companyId: number, ids?: number[]) {
    // Los ajustes se cargan TODOS: una fila pendiente (sin empresa todavía) muestra su ajuste completo sea cual sea el filtro.
    const [tarifas, viajes, ajustes, pagados] = await Promise.all([
      this.cargarTarifas(companyId),
      this.viajesLlego(companyId),
      this.cargarAjustes(companyId),
      this.cargarPagados(companyId),
    ]);
    // Los ajustes ligados a un viaje se muestran en la fila de esa persona en ese viaje (una sola vez, aunque la
    // persona aparezca en dos roles del mismo viaje). Los sueltos solo cuentan en el rol de pago y en el dashboard.
    const ajusteDe = new Map<string, number>();
    for (const a of ajustes) {
      if (!a.custodiaId) continue;
      const k = `${a.custodiaId}|${clavePersona(a.cedula, a.persona)}`;
      ajusteDe.set(k, redondear((ajusteDe.get(k) ?? 0) + firmado(a)));
    }
    // Desde qué día existe tarifa para cada tipo (para explicar por qué un viaje quedó «sin tarifa»: o no hay ninguna
    // o la primera empieza después del viaje).
    const primeraTarifa = new Map<string, string>();
    for (const t of tarifas) {
      const previa = primeraTarifa.get(t.tipo);
      if (!previa || t.vigenteDesde < previa) primeraTarifa.set(t.tipo, t.vigenteDesde);
    }
    const nombresEmp = await this.nombresEmpresas(companyId);
    const pagos = viajes
      .map((c) =>
        this.pagosDeViaje(c, tarifas, pagados, ids).map((p) => {
          const k = `${c.id}|${clavePersona(p.cedula, p.nombre)}`;
          const congelado = pagados.get(`${c.id}|${p.rol}`);
          // Un pago registrado muestra lo que se pagó (monto, ajuste y total congelados), no lo que hoy daría el cálculo.
          const ajuste = congelado ? congelado.ajuste : (ajusteDe.get(k) ?? 0);
          ajusteDe.delete(k);
          const monto = p.tarifa ?? 0;
          return {
            id: `${c.id}-${p.rol}`,
            custodiaId: c.id,
            fecha: fechaDeViaje(c),
            numeroGuia: c.numeroGuia,
            tipo: c.tipoCustodia,
            rol: p.rol,
            persona: p.nombre,
            cedula: p.cedula,
            cliente: c.cliente,
            placa: c.placa,
            monto,
            ajuste,
            total: congelado ? congelado.total : redondear(monto + ajuste),
            sinTarifa: p.tarifa === null,
            diaViaje: this.diaDelViaje(c),
            tarifaDesde: p.tarifa === null ? (primeraTarifa.get(c.tipoCustodia) ?? null) : null,
            pagado: !!congelado,
            pagoId: congelado?.id ?? null,
            conciliado: congelado?.conciliado ?? false,
            pagadoEn: congelado?.pagadoEn ?? null,
            referencia: congelado?.referencia ?? null,
            /** Empresa a la que se pagó; si aún no se paga, la sugerida por la línea de servicio del cliente; null = «Por asignar». */
            emisorId: congelado ? congelado.emisorId ?? null : c.empresaSugeridaId,
            emisorNombre: congelado ? congelado.emisorNombre ?? null : (c.empresaSugeridaId ? nombresEmp.get(c.empresaSugeridaId) ?? null : null),
            /** true = la empresa es solo una sugerencia (se confirma al registrar el pago). */
            empresaSugerida: !congelado && c.empresaSugeridaId !== null,
          };
        }),
      )
      .flat()
      .sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
    return {
      pagos,
      tarifasHoy: tarifasDeHoy(tarifas, diaEcuador(new Date())),
    };
  }

  // ───────────────────────────── Registro de pagos (pagado / deshacer) ─────────────────────────────

  /**
   * Registra como PAGADOS los pagos indicados (viaje + rol). Se congela lo que valía cada uno en ese momento
   * (tarifa, ajuste del viaje y total). Un pago ya registrado se salta; uno sin tarifa no se puede registrar
   * (no hay nada que pagar hasta definirla). Devuelve cuántos se registraron.
   */
  async registrarPagos(companyId: number, userId: number, dto: RegistrarPagosDto) {
    const items = Array.isArray(dto?.items) ? dto.items : [];
    if (items.length === 0) throw new BadRequestException('Elige al menos un pago para registrar.');
    if (items.length > 500) throw new BadRequestException('Son demasiados pagos a la vez (máximo 500). Filtra y registra por partes.');
    const hoy = diaEcuador(new Date());
    const fecha = dto.fecha === undefined || dto.fecha === null || dto.fecha === '' ? hoy : dto.fecha;
    exigirDia(fecha, 'Indica el día en que se pagó.', 'del pago');
    if (fecha > hoy) throw new BadRequestException('El día del pago no puede ser futuro.');
    const referencia = (dto.referencia ?? '').trim().slice(0, 120) || null;
    // La empresa que paga es obligatoria y tiene que ser de la cuenta y estar activa (nunca se confía en lo que manda la pantalla).
    const emisor = await this.emisores.exigir(companyId, dto.emisorId, 'la empresa que paga');

    const { pagos } = await this.getPagos(companyId);
    const porClave = new Map(pagos.map((p) => [`${p.custodiaId}|${p.rol}`, p]));

    // M1 (auditoría 2026-12-07): «todo o nada». Primero se valida CADA fila y solo si todas están bien se registra,
    // y se registra en una sola transacción. Antes se iban registrando las primeras y recién entonces fallaba una
    // fila sin tarifa: la persona veía un error pero parte de los pagos ya había quedado como pagada.
    const porRegistrar: (typeof pagos)[number][] = [];
    const vistos = new Set<string>();
    let yaPagados = 0;
    for (const it of items) {
      const clave = `${Number(it?.custodiaId)}|${it?.rol}`;
      const p = porClave.get(clave);
      if (!p || !ROLES_VIAJE.includes(it.rol)) {
        throw new BadRequestException('Uno de los pagos elegidos ya no existe. Recarga la lista.');
      }
      if (vistos.has(clave)) continue; // la misma fila repetida cuenta una sola vez
      vistos.add(clave);
      if (p.pagado) { yaPagados++; continue; }
      if (p.sinTarifa) {
        throw new BadRequestException(
          `El viaje ${p.numeroGuia} no tiene tarifa definida: defínela antes de registrar su pago. No se registró ningún pago.`,
        );
      }
      porRegistrar.push(p);
    }

    // Un extra o descuento ligado a un viaje es de UNA empresa: si no es la que paga, no se mezcla (todo o nada).
    if (porRegistrar.length > 0) {
      const ligados = (await this.cargarAjustes(companyId)).filter((a) => a.custodiaId);
      for (const p of porRegistrar) {
        const clave = clavePersona(p.cedula, p.persona);
        const ajena = ligados.find(
          (a) => a.custodiaId === p.custodiaId && clavePersona(a.cedula, a.persona) === clave
            && a.emisorId !== null && a.emisorId !== undefined && a.emisorId !== emisor.id,
        );
        if (ajena) {
          throw new BadRequestException(
            `El viaje ${p.numeroGuia} tiene un extra o descuento de ${ajena.emisorNombre || 'otra empresa'}: edítalo para que sea de ${emisor.nombre} o registra el pago con esa empresa. No se registró ningún pago.`,
          );
        }
      }
    }

    let registrados = 0;
    if (porRegistrar.length > 0) {
      registrados = await this.prisma.$transaction(async (tx) => {
        let n = 0;
        for (const p of porRegistrar) {
          const clave = clavePersona(p.cedula, p.persona);
          n += await tx.$executeRaw`
            INSERT INTO "ContabPagoCustodia"
              ("companyId", "custodiaId", "rol", "clave", "persona", "cedula", "monto", "ajuste", "total", "pagadoEn", "referencia", "creadoPorId", "emisorId")
            VALUES (${companyId}, ${p.custodiaId}, ${p.rol}, ${clave}, ${p.persona}, ${p.cedula}, ${p.monto}, ${p.ajuste},
                    ${p.total}, ${fecha}::date, ${referencia}, ${userId}, ${emisor.id})
            ON CONFLICT ("custodiaId", "rol") DO NOTHING`;
        }
        return n;
      });
    }
    return { registrados, yaPagados: yaPagados + (porRegistrar.length - registrados) };
  }

  /** Corrige el día y la referencia de un pago registrado (el monto no cambia: para eso se deshace el pago). */
  async editarPagoRegistrado(companyId: number, id: number, dto: { fecha?: string; referencia?: string }) {
    const hoy = diaEcuador(new Date());
    const fechaPago = exigirDia(dto?.fecha, 'Indica el día en que se pagó.', 'del pago');
    if (fechaPago > hoy) throw new BadRequestException('El día del pago no puede ser futuro.');
    const referencia = (dto.referencia ?? '').trim().slice(0, 120) || null;
    const n = await this.prisma.$executeRaw`
      UPDATE "ContabPagoCustodia" SET "pagadoEn" = ${fechaPago}::date, "referencia" = ${referencia}
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!n) throw new NotFoundException('Pago no encontrado.');
    return { ok: true };
  }

  /** Deshace pagos registrados: vuelven a «Pendiente» y a calcularse con la tarifa de hoy. */
  async deshacerPagos(companyId: number, ids: number[]) {
    const lista = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (lista.length === 0) throw new BadRequestException('Elige al menos un pago para deshacer.');
    const n = await this.prisma.$transaction(async (tx) => {
      await liberarConciliacion(tx, companyId, 'PAGO_CUSTODIA', Prisma.sql`SELECT unnest(${lista}::int[])`);
      return tx.$executeRaw`DELETE FROM "ContabPagoCustodia" WHERE "companyId" = ${companyId} AND "id" = ANY(${lista}::int[])`;
    });
    if (!n) throw new NotFoundException('Pago no encontrado.');
    return { deshechos: n };
  }

  // ───────────────────────────── Nómina (matriz y roles de pago en PDF y Excel) ─────────────────────────────

  async getNomina(companyId: number, fechaInicio: string, fechaFin: string, ids?: number[]) {
    exigirDia(fechaInicio, 'Indica el período (fecha de inicio y de fin).', 'de inicio del período');
    exigirDia(fechaFin, 'Indica el período (fecha de inicio y de fin).', 'de fin del período');
    const [tarifas, pagablesSinOrden, ajustes, pagados] = await Promise.all([
      this.cargarTarifas(companyId),
      this.viajesLlego(companyId, fechaInicio, fechaFin),
      this.cargarAjustes(companyId, fechaInicio, fechaFin, ids),
      this.cargarPagados(companyId),
    ]);
    // Filtro de empresas: lo pagado cuenta solo si es de una empresa marcada; lo pendiente (sin empresa) siempre.
    const empresas = await this.empresasAbarcadas(companyId, ids);
    const nombresEmp = await this.nombresEmpresas(companyId);
    // M4 (auditoría 2026-12-07): la matriz y el rol van en orden de FECHA DEL VIAJE (antes, por fecha de registro del
    // viaje, así que un viaje cargado tarde salía fuera de lugar). A igual fecha, por número de guía.
    const pagables = [...pagablesSinOrden].filter((c) => this.personasVisibles(c, pagados, ids).length > 0).sort(
      (a, b) => fechaDeViaje(a).getTime() - fechaDeViaje(b).getTime() || a.numeroGuia.localeCompare(b.numeroGuia),
    );

    const tarifaDe = (c: (typeof pagables)[number]): number | null =>
      tarifaVigente(tarifas, c.tipoCustodia, this.diaDelViaje(c));
    // Lo que cobra una persona en un viaje: si ya está pagado, lo congelado; si no, la tarifa de ese día.
    const montoDe = (c: (typeof pagables)[number], rol: string): number =>
      pagados.get(`${c.id}|${rol}`)?.monto ?? tarifaDe(c) ?? 0;
    // M5: una persona queda «sin tarifa» en un viaje si no está pagado (monto congelado) y el tipo no tiene tarifa ese día.
    const sinTarifaDe = (c: (typeof pagables)[number], rol: string): boolean =>
      !pagados.has(`${c.id}|${rol}`) && tarifaDe(c) === null;
    let viajesSinTarifa = 0;
    const tiposSinTarifa = new Set<string>();
    for (const c of pagables) {
      if (tarifaDe(c) === null) {
        viajesSinTarifa++;
        tiposSinTarifa.add(c.tipoCustodia);
      }
    }

    const empleadosMap = new Map<
      string,
      {
        /** Clave de persona (cédula o, si falta, nombre normalizado): la misma de pagos, dashboard, rol y matriz. */
        clave: string;
        nombre: string;
        cedula: string;
        total_viajes: number;
        por_tipo: Record<string, number>;
        subtotales: Record<string, number>;
        /** Lo de los viajes, sin ajustes. */
        subtotal_viajes_usd: number;
        /** Extras menos descuentos del período. */
        ajustes_usd: number;
        ajustes: AjusteFila[];
        /** Neto a pagar: viajes + ajustes. */
        total_usd: number;
        /** Viajes de esta persona sin tarifa definida (salen con $0 y el documento debe avisarlo). */
        viajes_sin_tarifa: number;
        detalle: any[];
      }
    >();

    const nuevoEmpleado = (nombre: string, cedula: string) => ({
      clave: clavePersona(cedula, nombre),
      nombre: nombre.trim(),
      cedula: cedula?.trim() || '',
      total_viajes: 0,
      por_tipo: { HACIENDA: 0, PUERTO: 0, VIP: 0 } as Record<string, number>,
      subtotales: { HACIENDA: 0, PUERTO: 0, VIP: 0 } as Record<string, number>,
      subtotal_viajes_usd: 0,
      ajustes_usd: 0,
      ajustes: [] as AjusteFila[],
      total_usd: 0,
      viajes_sin_tarifa: 0,
      detalle: [] as any[],
    });

    const registrar = (nombre: string, cedula: string, rol: string, custodia: any) => {
      const key = clavePersona(cedula, nombre);
      if (!empleadosMap.has(key)) empleadosMap.set(key, nuevoEmpleado(nombre, cedula));
      const emp = empleadosMap.get(key)!;
      const tarifa = montoDe(custodia, rol);
      emp.total_viajes++;
      emp.por_tipo[custodia.tipoCustodia] = (emp.por_tipo[custodia.tipoCustodia] || 0) + 1;
      emp.subtotales[custodia.tipoCustodia] = redondear((emp.subtotales[custodia.tipoCustodia] || 0) + tarifa);
      emp.subtotal_viajes_usd = redondear(emp.subtotal_viajes_usd + tarifa);
      emp.total_usd = redondear(emp.total_usd + tarifa);
      const sinTarifa = sinTarifaDe(custodia, rol);
      if (sinTarifa) emp.viajes_sin_tarifa++;
      emp.detalle.push({
        empresa: pagados.get(`${custodia.id}|${rol}`)?.emisorNombre
          || (!pagados.has(`${custodia.id}|${rol}`) && custodia.empresaSugeridaId ? nombresEmp.get(custodia.empresaSugeridaId) : '')
          || 'Por asignar',
        numero_guia: custodia.numeroGuia,
        rol,
        tipo_custodia: custodia.tipoCustodia,
        monto: tarifa,
        sin_tarifa: sinTarifa,
        cliente: custodia.cliente,
        placa: custodia.placa,
        direccion_salida: custodia.direccionSalida,
        direccion_llegada: custodia.direccionLlegada,
        fecha_hora_salida: custodia.fechaHoraSalida,
        fecha_hora_llegada: custodia.fechaHoraLlegada,
        fecha_registro: custodia.createdAt,
      });
    };

    for (const c of pagables) {
      for (const p of this.personasVisibles(c, pagados, ids)) registrar(p.nombre, p.cedula, p.rol, c);
    }

    // Extras y descuentos del período: se suman al neto de cada persona (aunque no haya hecho viajes en el período).
    for (const a of ajustes) {
      const key = clavePersona(a.cedula, a.persona);
      if (!empleadosMap.has(key)) empleadosMap.set(key, nuevoEmpleado(a.persona, a.cedula));
      const emp = empleadosMap.get(key)!;
      emp.ajustes.push(a);
      emp.ajustes_usd = redondear(emp.ajustes_usd + firmado(a));
      emp.total_usd = redondear(emp.total_usd + firmado(a));
    }

    const empleados = Array.from(empleadosMap.values()).sort((a, b) =>
      a.nombre.localeCompare(b.nombre),
    );
    const total_pagado = redondear(empleados.reduce((sum, e) => sum + e.total_usd, 0));
    const ajustes_usd = redondear(ajustes.reduce((sum, a) => sum + firmado(a), 0));

    const totales_por_tipo: Record<string, number> = { HACIENDA: 0, PUERTO: 0, VIP: 0 };
    for (const c of pagables) totales_por_tipo[c.tipoCustodia]++;

    // Matriz cronológica: filas = viajes, columnas = las personas que hicieron viajes en el período (2026-11-17: antes
    // eran las del padrón de custodios y quien no estaba en él, como una persona recién creada o de prueba, no tenía
    // columna ni suma). El nombre de la columna es el mismo del resumen, para que cuadre persona por persona.
    // 2026-12-29: también quien solo tiene extras o descuentos, para que la matriz cuadre con «Matriz de todo el personal».
    const columnasTrabajadores = empleados.map((e) => e.nombre);
    const totalesMatrix: Record<string, number> = {};
    for (const t of columnasTrabajadores) totalesMatrix[t] = 0;
    const nombreDe = (nombre: string, cedula: string) =>
      empleadosMap.get(clavePersona(cedula, nombre))?.nombre ?? nombre.trim();

    // Extras y descuentos en la matriz (2026-12-29: antes solo salían al pie y la celda mostraba la tarifa sola). El
    // ligado a un viaje de esa persona va en su celda (tarifa + ajuste = lo que cobra); el resto, en la fila
    // «Extras y descuentos» antes del total. Así el total de cada persona es su neto, igual que en el resumen.
    const ajustesDeViaje = new Map<string, AjusteFila[]>();
    for (const a of ajustes) {
      if (!a.custodiaId) continue;
      const k = `${a.custodiaId}|${clavePersona(a.cedula, a.persona)}`;
      ajustesDeViaje.set(k, [...(ajustesDeViaje.get(k) ?? []), a]);
    }
    const ajustesUsados = new Set<AjusteFila>();
    const filas = [];
    for (const c of pagables) {
      const participantes = this.personasVisibles(c, pagados, ids).map((p) => ({
        nombre: nombreDe(p.nombre, p.cedula),
        clave: clavePersona(p.cedula, p.nombre),
        rol: p.rol,
      }));
      const celdas: Record<string, any> = {};
      for (const p of participantes) {
        const tarifa = montoDe(c, p.rol);
        const tipoTxt = TIPO_LABELS[c.tipoCustodia] || c.tipoCustodia;
        const sinTarifa = sinTarifaDe(c, p.rol);
        const label = sinTarifa
          ? `${p.rol === 'Chofer' ? 'Chofer' : etiquetaRolCorta(p.rol)}-${tipoTxt}: SIN TARIFA`
          : p.rol === 'Chofer'
            ? `Chofer-${tipoTxt}: ${tarifa}`
            : `${etiquetaRolCorta(p.rol)} ${c.tipoCustodia} ${tarifa} dolares`;
        // Un mismo ajuste cuenta una sola vez aunque la persona tenga dos roles en el viaje.
        const propios = (ajustesDeViaje.get(`${c.id}|${p.clave}`) ?? []).filter((a) => !ajustesUsados.has(a));
        propios.forEach((a) => ajustesUsados.add(a));
        const ajuste = redondear(propios.reduce((sum, a) => sum + firmado(a), 0));
        celdas[p.nombre] = {
          tipo: c.tipoCustodia, monto: tarifa, rol: p.rol, label, sin_tarifa: sinTarifa,
          /** Extras menos descuentos de esta persona en este viaje, y lo que cobra en total (tarifa + ajuste). */
          ajuste, total: redondear(tarifa + ajuste),
          ajustes_detalle: propios.map((a) => ({ tipo: a.tipo, monto: a.monto, concepto: a.concepto })),
        };
        if (totalesMatrix[p.nombre] !== undefined) totalesMatrix[p.nombre] = redondear(totalesMatrix[p.nombre] + tarifa + ajuste);
      }
      filas.push({
        fecha: diaDDMMAAAA(this.diaDelViaje(c)),
        fecha_hora: fechaDeViaje(c),
        numero_guia: c.numeroGuia,
        cliente: c.cliente,
        placa: c.placa,
        celdas,
      });
    }

    const ajustesSueltos: Record<string, number> = {};
    for (const a of ajustes) {
      if (ajustesUsados.has(a)) continue;
      const nombre = nombreDe(a.persona, a.cedula);
      ajustesSueltos[nombre] = redondear((ajustesSueltos[nombre] ?? 0) + firmado(a));
      if (totalesMatrix[nombre] !== undefined) totalesMatrix[nombre] = redondear(totalesMatrix[nombre] + firmado(a));
    }

    const matriz = {
      columnas_fijas: ['fecha', 'guia'],
      columnas_trabajadores: columnasTrabajadores,
      filas,
      totales_por_trabajador: totalesMatrix,
      /** Neto del período (viajes + extras y descuentos): cuadra con la suma de «Matriz de todo el personal». */
      gran_total: redondear(Object.values(totalesMatrix).reduce((s, v) => s + v, 0)),
      /** Extras y descuentos que no son de un viaje de la persona, por persona (fila aparte antes del total). */
      ajustes_sueltos: ajustesSueltos,
      // Extras y descuentos del período, aparte: la matriz solo muestra lo de los viajes.
      ajustes_usd,
    };

    return {
      periodo: { fecha_inicio: fechaInicio, fecha_fin: fechaFin },
      /** Qué empresas abarca el documento (los viajes por pagar aún no tienen empresa: se cuentan siempre). */
      empresas,
      resumen: {
        total_custodias: pagables.length,
        total_pagado,
        ajustes_usd,
        empleados: empleados.length,
        totales_por_tipo,
        tarifas: tarifasDeHoy(tarifas, diaEcuador(new Date())),
        viajes_sin_tarifa: viajesSinTarifa,
        tipos_sin_tarifa: Array.from(tiposSinTarifa),
        nota: 'Solo incluye custodias en estado LLEGÓ. Cada viaje se paga con la tarifa vigente el día del viaje.',
      },
      empleados: empleados.map(({ detalle, ...rest }) => rest),
      empleados_detalle: empleados,
      matriz,
      trabajadores_catalogo: columnasTrabajadores,
    };
  }

  // ───────────────────────────── Dashboard de montos ─────────────────────────────

  /**
   * Cifras del mes elegido (lo que se paga) y de los últimos 6 meses (tendencia), más quiénes y qué clientes
   * concentran el gasto. Todo con la tarifa vigente el día de cada viaje.
   */
  async getDashboard(
    companyId: number, mes?: string, desdeIn?: string, hastaIn?: string,
    filtros: { tipo?: string; cliente?: string; sector?: string; tipoNegocio?: string } = {},
    ids?: number[],
  ) {
    // Periodo medido: un rango de días (como en los demás dashboards) o, sin rango, el mes. La tendencia son los 6 meses hasta el último.
    const periodo = resolverPeriodo(mes, desdeIn, hastaIn);
    const mesObjetivo = periodo.hasta.slice(0, 7);
    const meses = ultimosMeses(mesObjetivo, 6);
    const cargaDesde = diasDelMes(meses[0]).desde < periodo.desde ? diasDelMes(meses[0]).desde : periodo.desde;
    const [tarifas, viajesTodos, ajustesTodos, pagados] = await Promise.all([
      this.cargarTarifas(companyId),
      this.viajesLlego(companyId, cargaDesde, periodo.hasta),
      this.cargarAjustes(companyId, cargaDesde, periodo.hasta, ids),
      this.cargarPagados(companyId),
    ]);
    const empresas = await this.empresasAbarcadas(companyId, ids);
    // Filtros: tipo de custodia, cliente y las caracteristicas del cliente del Directorio (publico/privado, tipo de negocio),
    // que se enlazan por el nombre del cliente del viaje. Con un filtro de viajes activo, los ajustes (de personas) no se cuentan.
    const norm = (s: string) => s.trim().toLowerCase();
    let nombresPermitidos: Set<string> | null = null;
    if (filtros.sector || filtros.tipoNegocio) {
      const filas = await this.prisma.$queryRaw<{ name: string; razon: string | null }[]>`
        SELECT "name", "razonSocial" AS "razon" FROM "SalesClient"
        WHERE "companyId" = ${companyId}
          AND (${filtros.sector ?? null}::text IS NULL OR "extra"->>'sector' = ${filtros.sector ?? null})
          AND (${filtros.tipoNegocio ?? null}::text IS NULL OR "extra"->>'tipo_negocio' = ${filtros.tipoNegocio ?? null})`;
      nombresPermitidos = new Set(filas.flatMap((c) => [norm(c.name), ...(c.razon ? [norm(c.razon)] : [])]));
    }
    // Con solo algunas empresas marcadas, lo que no se puede asignar a ninguna se cuenta APARTE («+ $X por asignar»), sin mezclarlo.
    const separar = !empresas.todas;
    const hayFiltroViajes = !!(filtros.tipo || filtros.cliente || nombresPermitidos);
    const clientesOpciones = [...new Set(viajesTodos.map((c) => (c.cliente ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const pasaFiltrosViaje = (c: (typeof viajesTodos)[number]) =>
      (!filtros.tipo || c.tipoCustodia === filtros.tipo)
      && (!filtros.cliente || norm(c.cliente ?? '') === norm(filtros.cliente))
      && (!nombresPermitidos || nombresPermitidos.has(norm(c.cliente ?? '')));
    // Filtro de empresas: un viaje cuenta si tiene algún pago de una empresa marcada (pagado por ella o sugerido para ella).
    const viajes = viajesTodos.filter((c) => pasaFiltrosViaje(c) && this.personasVisibles(c, pagados, ids, !separar).length > 0);
    const ajustes = hayFiltroViajes ? [] : ajustesTodos;
    const enPeriodo = (dia: string) => dia >= periodo.desde && dia <= periodo.hasta;
    const hoy = diaEcuador(new Date());

    // `total_usd` = costo del personal del mes (lo que corresponde pagar); `pagado_usd` = lo de ese mes que YA se registró como pagado.
    const porMesMap = new Map(meses.map((m) => [m, { mes: m, etiqueta: etiquetaMes(m), total_usd: 0, pagado_usd: 0, viajes: 0 }]));
    /** Lo congelado (monto + ajuste) de los pagos ya registrados de un viaje. */
    const pagadoDeViaje = (c: any) =>
      this.personasVisibles(c, pagados, ids, !separar).reduce((sum, p) => sum + (pagados.get(`${c.id}|${p.rol}`)?.total ?? 0), 0);
    const delMes = viajes.filter((c) => enPeriodo(diaEcuador(fechaDeViaje(c))));
    for (const c of viajes) {
      const fila = porMesMap.get(mesDeViaje(c));
      if (!fila) continue;
      fila.viajes++;
      fila.total_usd += this.pagosDeViaje(c, tarifas, pagados, ids, !separar).reduce((s, p) => s + (p.tarifa ?? 0), 0);
      fila.pagado_usd = redondear(fila.pagado_usd + pagadoDeViaje(c));
    }
    // Los ajustes cuentan en el mes de su fecha (los de un viaje, en el mes de ese viaje).
    for (const a of ajustes) {
      const fila = porMesMap.get(a.fecha.slice(0, 7));
      if (fila) fila.total_usd = redondear(fila.total_usd + firmado(a));
    }

    const porTipo = TIPOS_CUSTODIA.map((tipo) => ({
      tipo: tipo as string,
      cantidad: 0,
      total_costo: 0,
      tarifa_persona: tarifaVigente(tarifas, tipo, hoy),
    }));
    const porTipoMap = new Map(porTipo.map((t) => [t.tipo, t]));
    const clientes = new Map<string, { cliente: string; viajes: number; total_usd: number }>();
    const personas = new Map<string, { nombre: string; cedula: string; viajes: number; total_usd: number }>();

    let total_viajes_usd = 0;
    let pagado_usd = 0;
    let viajes_sin_tarifa = 0;
    // Misma unidad que la pantalla Pagos (una fila por persona y viaje): cuántos pagos pendientes no tienen tarifa.
    let pagos_sin_tarifa = 0;
    for (const c of delMes) {
      const pagos = this.pagosDeViaje(c, tarifas, pagados, ids, !separar);
      const costo = pagos.reduce((s, p) => s + (p.tarifa ?? 0), 0);
      if (pagos[0].tarifa === null) viajes_sin_tarifa++;
      pagos_sin_tarifa += pagos.filter((p) => p.tarifa === null).length;
      total_viajes_usd += costo;
      pagado_usd = redondear(pagado_usd + pagadoDeViaje(c));
      const t = porTipoMap.get(c.tipoCustodia);
      if (t) {
        t.cantidad++;
        t.total_costo += costo;
      }
      const nombreCliente = (c.cliente ?? '').trim() || 'Sin cliente';
      const cl = clientes.get(nombreCliente) ?? { cliente: nombreCliente, viajes: 0, total_usd: 0 };
      cl.viajes++;
      cl.total_usd += costo;
      clientes.set(nombreCliente, cl);
      for (const p of pagos) {
        // M2: la MISMA clave de persona que usan los pagos, el rol y la matriz (cédula o, si falta, el nombre normalizado).
        const clave = clavePersona(p.cedula, p.nombre);
        if (!clave) continue;
        const pe = personas.get(clave) ?? { nombre: p.nombre, cedula: p.cedula, viajes: 0, total_usd: 0 };
        pe.viajes++;
        pe.total_usd += p.tarifa ?? 0;
        personas.set(clave, pe);
      }
    }

    // Extras y descuentos del mes: suman al total y a lo que gana cada persona (aunque no haya viajado ese mes).
    let ajustes_usd = 0;
    for (const a of ajustes) {
      if (!enPeriodo(a.fecha.slice(0, 10))) continue;
      ajustes_usd = redondear(ajustes_usd + firmado(a));
      const clave = clavePersona(a.cedula, a.persona);
      const pe = personas.get(clave) ?? { nombre: a.persona, cedula: a.cedula, viajes: 0, total_usd: 0 };
      pe.total_usd = redondear(pe.total_usd + firmado(a));
      personas.set(clave, pe);
    }
    // «Clientes que más cuestan» suma lo mismo que la lista que abre (Pagos filtrada por el cliente): tarifa más los extras y
    // descuentos ligados a sus viajes.
    const clienteDeViaje = new Map(delMes.map((c) => [c.id, (c.cliente ?? '').trim() || 'Sin cliente']));
    for (const a of ajustesTodos) {
      const cl = a.custodiaId ? clientes.get(clienteDeViaje.get(a.custodiaId) ?? '') : undefined;
      if (cl) cl.total_usd = redondear(cl.total_usd + firmado(a));
    }
    const total_nomina_usd = redondear(total_viajes_usd + ajustes_usd);
    // M3: «pagado» es lo REGISTRADO como pagado de los viajes del periodo; «por pagar» es el resto (incluye los extras y
    // descuentos sueltos, que no se marcan como pagados). Pagado + por pagar = total a pagar.
    const por_pagar_usd = redondear(total_nomina_usd - pagado_usd);
    // Lo pendiente de los viajes del mes que no se puede asignar a ninguna empresa: va aparte (solo cuando no están todas marcadas).
    let por_asignar_usd = 0;
    let por_asignar_viajes = 0;
    if (separar) {
      for (const c of viajesTodos) {
        if (!pasaFiltrosViaje(c) || !enPeriodo(diaEcuador(fechaDeViaje(c)))) continue;
        const pendientes = personasDeViaje(c).filter((p) => !pagados.has(`${c.id}|${p.rol}`) && c.empresaSugeridaId === null);
        if (!pendientes.length) continue;
        por_asignar_viajes++;
        por_asignar_usd = redondear(por_asignar_usd + pendientes.length * (tarifaVigente(tarifas, c.tipoCustodia, this.diaDelViaje(c)) ?? 0));
      }
    }

    const top = <T extends { total_usd: number }>(m: Map<string, T>) =>
      [...m.values()].sort((a, b) => b.total_usd - a.total_usd).slice(0, 6);

    return {
      periodo: { mes: mesObjetivo, ...periodo },
      /** Qué empresas abarcan las cifras (los viajes por pagar aún no tienen empresa: se cuentan siempre). */
      empresas,
      kpis: {
        viajes_finalizados: delMes.length,
        total_nomina_usd,
        pagado_usd,
        por_pagar_usd,
        por_asignar_usd,
        por_asignar_viajes,
        // Lo de los viajes y lo de los ajustes (extras − descuentos) por separado: el promedio por viaje usa solo lo primero.
        total_viajes_usd: redondear(total_viajes_usd),
        ajustes_usd,
        personas_pagadas: personas.size,
        promedio_por_viaje: delMes.length > 0 ? total_viajes_usd / delMes.length : null,
        viajes_sin_tarifa,
        pagos_sin_tarifa,
      },
      por_tipo: porTipo,
      por_mes: [...porMesMap.values()],
      por_cliente: top(clientes),
      por_persona: top(personas),
      clientes_opciones: clientesOpciones,
    };
  }
}
