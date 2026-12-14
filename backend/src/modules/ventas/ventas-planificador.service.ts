import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AgentRunService, type RegistroDeAgente } from '../agents/agent-run.service';
import {
  INSTRUCCIONES_VENTAS_PLANIFICADOR_POR_DEFECTO,
  NOMBRE_AGENTE_VENTAS_PLANIFICADOR,
  SCOPE_VENTAS_PLANIFICADOR,
} from '../agents/agent-trabajadores.const';
import { VertexChatClient } from '../ai/vertex-chat.client';
import { metaDeAgente } from '../ai/ia-llamadas/ia-llamadas.service';
import { filterKnowledgeBase, parseKnowledgeBase } from '../ai/knowledge-base.util';
import { ALL_SECTIONS } from '../permissions/permissions.service';
import { hoyEcuador } from './agreement-status.util';
import { VentasMetasService } from './ventas-metas.service';
import { VentasService } from './ventas.service';
import { VentasUbicacionesService } from './ventas-ubicaciones.service';
import { estaEnEcuador, normalizarProvincia, provinciaMasCercana } from './ubicacion.util';
import { VENTAS_PLANIFICADOR_DDL } from './ventas-planificador.schema';
import {
  type AjustePlanificador,
  type BaseVendedor,
  type Candidato,
  type PropuestaBorrador,
  type ProspectoVerificado,
  distanciaKm,
  filtrarPorZona,
  inferirZonaDeTexto,
  nombreDeSede,
  interpretarAjuste,
  MAX_CANDIDATOS,
  MAX_PROPUESTAS_SEMANA,
  diasHabiles,
  esDia,
  lunesDe,
  ordenarCandidatos,
  parsearJson,
  propuestasPorReglas,
  motivoPorReglas,
  repartirBorradores,
  sumarDias,
  validarProspecciones,
  topeDeNuevos,
  variantesDeNombre,
  leerDatosWeb,
  type DatosWeb,
  validarSalidaIA,
} from './ventas-planificador.util';

export interface PropuestaFila {
  id: number;
  companyId: number;
  userId: number;
  semanaInicio: Date;
  visitaDia: Date;
  salesClientId: number | null;
  opportunityId: number | null;
  clienteNombre: string;
  /** CLIENTE = ya está en el CRM; NUEVO = cliente verificado en el mapa, aún sin ficha de cliente. */
  tipo: string;
  /** Perfil que la IA quiso repetir (banca, cooperativa, etc.); solo en prospecciones nuevas. */
  perfil: string | null;
  /** JSON con lo que la IA encontró en internet (solo negocios nuevos). */
  datosWeb: string | null;
  motivo: string;
  ofrecer: string | null;
  preguntar: string | null;
  locationName: string | null;
  locationAddress: string | null;
  locationLat: number | null;
  locationLng: number | null;
  locationCity: string | null;
  locationProvince: string | null;
  locationOsmId: string | null;
  origen: string;
  estado: string;
  motivoRechazo: string | null;
  decididoPorId: number | null;
  decididoAt: Date | null;
  visitId: number | null;
  createdAt: Date;
}

const OUTCOME_TEXTO: Record<string, string> = {
  INTERESTED: 'quedó interesado',
  QUOTED: 'se le cotizó',
  CLOSED_SALE: 'se cerró la venta',
  NOT_INTERESTED: 'no le interesó',
  FOLLOW_UP: 'pidió seguimiento',
};

const dia = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

type LugarPropuesta = {
  nombre: string;
  lugarNombre: string | null;
  direccion: string | null;
  lat: number | null;
  lng: number | null;
  ciudad: string | null;
  provincia: string | null;
  osmId: string | null;
};

/**
 * Por qué la semana no salió (o salió incompleta) del agente: no respondió / respondió mal, o respondió pero
 * ninguno de los negocios nuevos que propuso se encontró en el mapa.
 */
type PlanB = 'SIN_RESPUESTA' | 'NUEVOS_NO_CONFIRMADOS' | null;

interface ResultadoAgente {
  borradores: PropuestaBorrador[];
  planB: PlanB;
  /** Negocios nuevos que propuso el agente y no se pudieron confirmar en el mapa. */
  nuevosDescartados: string[];
}

/** Lo que se le entrega a la IA para que infiera el perfil de cliente a prospeccionar. */
interface ContextoProspeccion {
  lineas: string;
  conocimiento: string;
  nombresConocidos: string[];
}

/**
 * Agente Planificador de Visitas (Ventas → Planificación y campo). Para cada vendedor arma una semana de
 * visitas PROPUESTAS (cliente, día, por qué ahora, qué ofrecer, qué preguntar). Nada se agenda solo:
 * la persona acepta (se crea la visita de verdad) o rechaza con un motivo, y esas decisiones se vuelven la
 * «memoria» que el agente lee la próxima vez. Si la IA falla, la semana sale con reglas fijas.
 */
@Injectable()
export class VentasPlanificadorService implements OnModuleInit {
  private readonly logger = new Logger(VentasPlanificadorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agentes: AgentRunService,
    private readonly vertex: VertexChatClient,
    private readonly metas: VentasMetasService,
    private readonly ventas: VentasService,
    private readonly ubicaciones: VentasUbicacionesService,
  ) {}

  async onModuleInit() {
    try {
      for (const sql of VENTAS_PLANIFICADOR_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudo asegurar la tabla del planificador: ${(err as Error).message}`);
    }
  }

  // ───────────────────────── Lectura ─────────────────────────

  /**
   * Propuestas de una persona en una semana (la actual si no se indica). Con `userId` null (solo lo pide la
   * pantalla de gerencia, ya validado en el controlador) trae las de TODOS los vendedores de la empresa.
   */
  async listar(companyId: number | null, userId: number | null, semana?: string) {
    const lunes = lunesDe(semana && esDia(semana) ? semana : hoyEcuador());
    // El super admin no tiene empresa (companyId null): ve las de todas.
    const deLaEmpresa = companyId ? Prisma.sql`AND p."companyId" = ${companyId}` : Prisma.empty;
    const deLaPersona = userId === null ? Prisma.empty : Prisma.sql`AND p."userId" = ${userId}`;
    const filas = await this.prisma.$queryRaw<(PropuestaFila & { vendedorNombre: string | null })[]>`
      SELECT p.*, u."fullName" AS "vendedorNombre"
      FROM "VentasPlanPropuesta" p
      LEFT JOIN "User" u ON u."id" = p."userId"
      WHERE TRUE ${deLaEmpresa} ${deLaPersona} AND p."semanaInicio" = ${lunes}::date
        AND p."estado" NOT IN ('VENCIDA', 'ELIMINADA')
      ORDER BY p."visitaDia" ASC, p."id" ASC
    `;
    return { semanaInicio: lunes, semanaFin: sumarDias(lunes, 4), propuestas: filas.map((f) => this.salida(f)) };
  }

  private salida(f: PropuestaFila & { vendedorNombre?: string | null }) {
    return {
      id: f.id,
      userId: f.userId,
      vendedorNombre: f.vendedorNombre ?? null,
      semanaInicio: dia(f.semanaInicio),
      visitaDia: dia(f.visitaDia),
      salesClientId: f.salesClientId,
      opportunityId: f.opportunityId,
      clienteNombre: f.clienteNombre,
      tipo: f.tipo ?? 'CLIENTE',
      perfil: f.perfil ?? null,
      datosWeb: leerDatosWeb(f.datosWeb),
      motivo: f.motivo,
      ofrecer: f.ofrecer,
      preguntar: f.preguntar,
      ubicacion:
        f.locationLat != null && f.locationLng != null
          ? {
              name: f.locationName,
              address: f.locationAddress,
              lat: f.locationLat,
              lng: f.locationLng,
              city: f.locationCity,
              province: f.locationProvince,
            }
          : null,
      direccion: f.locationAddress,
      ciudad: f.locationCity,
      origen: f.origen,
      estado: f.estado,
      motivoRechazo: f.motivoRechazo,
      visitId: f.visitId,
    };
  }

  // ───────────────────────── Generar ─────────────────────────

  /**
   * Arma (o rearma) la semana de una persona. Sin `regenerar`, si ya tiene ideas vigentes esa semana las
   * devuelve tal cual (no gasta IA ni cambia lo que ya vio). Con `regenerar`, las pendientes pasan a VENCIDA
   * y se piden nuevas; las aceptadas se respetan y su cliente no se vuelve a proponer.
   */
  async generarParaUsuario(
    companyId: number,
    userId: number,
    opciones: {
      regenerar?: boolean;
      pedidoPorId?: number | null;
      ajuste?: string;
    } = {},
  ) {
    const hoy = hoyEcuador();
    const lunes = lunesDe(hoy);
    const vigentes = await this.prisma.$queryRaw<{ estado: string }[]>`
      SELECT "estado" FROM "VentasPlanPropuesta"
      WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "semanaInicio" = ${lunes}::date
        AND "estado" IN ('PENDIENTE', 'ACEPTADA')
    `;
    if (vigentes.length && !opciones.regenerar) {
      return { ...(await this.listar(companyId, userId, lunes)), creadas: 0, yaExistia: true };
    }
    if (opciones.regenerar) {
      await this.prisma.$executeRaw`
        UPDATE "VentasPlanPropuesta" SET "estado" = 'VENCIDA'
        WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "semanaInicio" = ${lunes}::date
          AND "estado" = 'PENDIENTE'
      `;
    }

    const ajuste = interpretarAjuste(opciones.ajuste);
    const base = await this.resolverBase(companyId, userId);
    // Si la persona pidió algo distinto de una distancia («solo Loja»), su texto manda sobre el filtro de zona.
    const { candidatos, lejos, sinZona: listaSinZona, totalAsignados } = await this.candidatos(companyId, userId, lunes, base, ajuste);
    const fuera = lejos.length;
    const sinZona = listaSinZona.length;
    const infoBase = base ? { ciudad: base.ciudad, provincia: base.provincia, fuente: base.fuente } : null;
    const prospeccion = await this.contextoProspeccion(companyId, userId);
    // Sin clientes asignados ni historia de la que aprender no hay nada que planificar (no se gasta IA).
    if (!candidatos.length && !prospeccion.lineas && !prospeccion.conocimiento) {
      return {
        ...(await this.listar(companyId, userId, lunes)),
        creadas: 0,
        yaExistia: false,
        sinCandidatos: true,
        // Había clientes pero todos quedaron lejos de la ubicación de la persona.
        todosLejos: totalAsignados > 0 && fuera + sinZona > 0,
        fuera,
        sinUbicacion: sinZona,
        base: infoBase,
      };
    }

    const { borradores, planB, nuevosDescartados } = await this.pedirAlAgente(companyId, userId, candidatos, lunes, hoy, {
      ...opciones,
      base,
      prospeccion,
      ajusteInterpretado: ajuste,
    });
    const porCliente = new Map(candidatos.map((c) => [c.salesClientId, c]));
    for (const b of borradores) {
      const esNuevo = b.tipo === 'NUEVO';
      const p = b.prospecto;
      const c = esNuevo ? null : porCliente.get(b.salesClientId ?? -1) ?? null;
      const lugar: LugarPropuesta | null =
        esNuevo && p
          ? {
              nombre: p.nombre,
              lugarNombre: p.lugarNombre,
              direccion: p.direccion,
              lat: p.lat,
              lng: p.lng,
              ciudad: p.ciudad,
              provincia: p.provincia,
              osmId: p.osmId,
            }
          : c
            ? {
                nombre: c.clienteNombre,
                lugarNombre: c.lugarNombre,
                direccion: c.direccion,
                lat: c.lat,
                lng: c.lng,
                ciudad: c.ciudad,
                provincia: c.provincia,
                osmId: c.osmId,
              }
            : null;
      if (!lugar) continue;
      await this.prisma.$executeRaw`
        INSERT INTO "VentasPlanPropuesta"
          ("companyId", "userId", "semanaInicio", "visitaDia", "salesClientId", "opportunityId", "clienteNombre",
           "motivo", "ofrecer", "preguntar", "locationName", "locationAddress", "locationLat", "locationLng",
           "locationCity", "locationProvince", "locationOsmId", "origen", "tipo", "perfil", "datosWeb")
        VALUES
          (${companyId}, ${userId}, ${lunes}::date, ${b.dia}::date, ${esNuevo ? null : b.salesClientId}, ${b.opportunityId},
           ${lugar.nombre}, ${b.motivo}, ${b.ofrecer}, ${b.preguntar}, ${lugar.lugarNombre}, ${lugar.direccion},
           ${lugar.lat}, ${lugar.lng}, ${lugar.ciudad}, ${lugar.provincia}, ${lugar.osmId}, ${b.origen}, ${b.tipo}, ${b.perfil ?? null}, ${b.prospecto?.web ? JSON.stringify(b.prospecto.web) : null})
      `;
    }
    return {
      ...(await this.listar(companyId, userId, lunes)),
      creadas: borradores.length,
      yaExistia: false,
      fuera,
      sinUbicacion: sinZona,
      base: infoBase,
      // De dónde salió ESTA corrida (la lista puede traer ideas viejas ya agendadas de otro origen).
      origenGeneracion: borradores[0]?.origen ?? null,
      // Por qué faltan ideas: el agente no respondió, o propuso negocios nuevos que no se pudieron confirmar.
      planB,
      nuevosDescartados,
    };
  }

  /**
   * Lo que quedó fuera de la semana por la zona de la persona: oportunidades (o clientes con acción pendiente) lejos
   * de su Ubicación y los que no se pueden ubicar (sin dirección ni punto en el mapa). Se calcula con los mismos datos
   * que usa el planificador, sin llamar al modelo.
   */
  async listarFuera(companyId: number, userId: number) {
    const lunes = lunesDe(hoyEcuador());
    const base = await this.resolverBase(companyId, userId);
    const { lejos, sinZona } = await this.candidatos(companyId, userId, lunes, base, interpretarAjuste(undefined));
    const yaEnSemana = await this.clientesEnSemana(companyId, userId, lunes);
    const item = (c: Candidato) => ({
      salesClientId: c.salesClientId,
      opportunityId: c.opportunityId,
      tipoOrigen: c.opportunityId ? ('OPORTUNIDAD' as const) : ('CLIENTE' as const),
      clienteNombre: c.clienteNombre,
      titulo: c.titulo,
      etapa: c.etapa,
      montoCotizado: c.montoCotizado,
      ciudad: c.ciudad,
      provincia: c.provincia,
      direccion: c.direccion,
      distanciaKm: c.distanciaKm,
    });
    return {
      base: base ? { ciudad: base.ciudad, provincia: base.provincia, fuente: base.fuente } : null,
      lejos: lejos.filter((c) => !yaEnSemana.has(c.salesClientId)).map(item),
      sinUbicacion: sinZona.filter((c) => !yaEnSemana.has(c.salesClientId)).map(item),
    };
  }

  private async clientesEnSemana(companyId: number, userId: number, lunes: string): Promise<Set<number>> {
    const filas = await this.prisma.$queryRaw<{ salesClientId: number | null }[]>`
      SELECT "salesClientId" FROM "VentasPlanPropuesta"
      WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "semanaInicio" = ${lunes}::date
        AND "estado" NOT IN ('VENCIDA', 'ELIMINADA', 'RECHAZADA') AND "salesClientId" IS NOT NULL
    `;
    return new Set(filas.map((f) => f.salesClientId as number));
  }

  /**
   * La persona decide incluir en su semana algo que quedó fuera por la zona. Se crea una idea PENDIENTE (con el motivo
   * de las reglas fijas y la advertencia de la distancia) en el día con menos visitas; luego se aprueba o rechaza
   * como cualquier otra. Solo se acepta lo que de verdad quedó fuera (el cliente lo valida el servidor).
   */
  async incluirFuera(companyId: number, userId: number, salesClientId: number) {
    const hoy = hoyEcuador();
    const lunes = lunesDe(hoy);
    const base = await this.resolverBase(companyId, userId);
    const { lejos, sinZona } = await this.candidatos(companyId, userId, lunes, base, interpretarAjuste(undefined));
    const c = [...lejos, ...sinZona].find((x) => x.salesClientId === salesClientId);
    if (!c) throw new BadRequestException('Esa oportunidad ya no está en la lista de lo que quedó fuera.');
    if ((await this.clientesEnSemana(companyId, userId, lunes)).has(salesClientId)) {
      throw new BadRequestException('Ya está en tu semana.');
    }
    // Día con menos ideas (de hoy al viernes).
    const dias = diasHabiles(lunes).filter((d) => d >= hoy);
    const usables = dias.length ? dias : diasHabiles(lunes);
    const cuenta = await this.prisma.$queryRaw<{ dia: string; n: number }[]>`
      SELECT "visitaDia"::text AS dia, COUNT(*)::int AS n FROM "VentasPlanPropuesta"
      WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "semanaInicio" = ${lunes}::date
        AND "estado" NOT IN ('VENCIDA', 'ELIMINADA', 'RECHAZADA')
      GROUP BY 1
    `;
    const porDia = new Map(cuenta.map((x) => [x.dia.slice(0, 10), x.n]));
    const dia = [...usables].sort((a, b) => (porDia.get(a) ?? 0) - (porDia.get(b) ?? 0))[0];
    const regla = motivoPorReglas(c, hoy);
    const aviso = c.distanciaKm != null
      ? `Queda a ${c.distanciaKm} km de tu ubicación.`
      : c.ciudad || c.provincia
        ? `Está en ${[c.ciudad, c.provincia].filter(Boolean).join(', ')}, fuera de tu zona.`
        : 'No tiene dirección ni ubicación en el mapa: confirma dónde queda antes de ir.';
    await this.prisma.$executeRaw`
      INSERT INTO "VentasPlanPropuesta"
        ("companyId", "userId", "semanaInicio", "visitaDia", "salesClientId", "opportunityId", "clienteNombre",
         "motivo", "ofrecer", "preguntar", "locationName", "locationAddress", "locationLat", "locationLng",
         "locationCity", "locationProvince", "locationOsmId", "origen", "tipo")
      VALUES
        (${companyId}, ${userId}, ${lunes}::date, ${dia}::date, ${c.salesClientId}, ${c.opportunityId}, ${c.clienteNombre},
         ${`${regla.motivo} ${aviso}`.slice(0, 400)}, ${regla.ofrecer}, ${regla.preguntar}, ${c.lugarNombre}, ${c.direccion},
         ${c.lat}, ${c.lng}, ${c.ciudad}, ${c.provincia}, ${c.osmId}, 'MANUAL', 'CLIENTE')
    `;
    return this.listar(companyId, userId, lunes);
  }

  /**
   * Desde dónde se planifica: el campo «Ubicación» del usuario logueado (su sede, ej. «Quito» o «Gye»). Se busca en
   * el mapa para tener su punto y poder medir distancias; si el buscador no responde se usa solo el nombre. Si el
   * usuario no tiene Ubicación, respaldo: el punto de su última visita. Sin ninguno no se filtra por zona.
   */
  private async resolverBase(companyId: number, userId: number): Promise<BaseVendedor | null> {
    const usuario = await this.prisma.user
      .findUnique({ where: { id: userId }, select: { location: { select: { nombre: true } } } })
      .catch(() => null);
    const sede = nombreDeSede(usuario?.location?.nombre);
    if (sede) {
      let lat: number | null = null;
      let lng: number | null = null;
      let provincia: string | null = null;
      try {
        const encontrados = await Promise.race([
          this.ubicaciones.buscar(`${sede}, Ecuador`),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
        const primero = encontrados?.find((e) => estaEnEcuador(e.lat, e.lng));
        if (primero) {
          lat = primero.lat;
          lng = primero.lng;
          provincia = normalizarProvincia(primero.province) ?? provinciaMasCercana(primero.lat, primero.lng);
        }
      } catch {
        /* sin punto: se planifica con el nombre de la sede */
      }
      return { lat, lng, ciudad: sede, provincia: provincia ?? normalizarProvincia(sede), fuente: 'PERFIL' };
    }

    const ultima = await this.prisma.clientVisit
      .findFirst({
        where: { companyId, userId, OR: [{ checkInLat: { not: null } }, { locationLat: { not: null } }] },
        orderBy: { visitDate: 'desc' },
        select: { checkInLat: true, checkInLng: true, locationLat: true, locationLng: true },
      })
      .catch(() => null);
    const lat = ultima?.checkInLat ?? ultima?.locationLat;
    const lng = ultima?.checkInLng ?? ultima?.locationLng;
    if (lat == null || lng == null || !estaEnEcuador(lat, lng)) return null;
    let ciudad: string | null = null;
    let provincia: string | null = null;
    try {
      const u = await Promise.race([
        this.ubicaciones.inversa(String(lat), String(lng)),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      ciudad = u?.city ?? null;
      provincia = normalizarProvincia(u?.province) ?? null;
    } catch {
      /* sin ciudad: igual se planifica con la provincia */
    }
    return { lat, lng, ciudad, provincia: provincia ?? provinciaMasCercana(lat, lng), fuente: 'ULTIMA_VISITA' };
  }

  /** Candidatos reales del vendedor: lo único que el modelo puede elegir. */
  private async candidatos(
    companyId: number,
    userId: number,
    lunes: string,
    desde: BaseVendedor | null,
    ajuste: AjustePlanificador,
  ): Promise<{ candidatos: Candidato[]; lejos: Candidato[]; sinZona: Candidato[]; totalAsignados: number }> {
    const hoy = hoyEcuador();
    const viernes = sumarDias(lunes, 4);
    const ahora = Date.now();

    const [oportunidades, clientesConAccion, yaPropuestos] = await Promise.all([
      this.prisma.salesOpportunity.findMany({
        where: {
          companyId,
          assignedUserId: userId,
          closedAt: null,
          outcome: null,
          NOT: { originType: 'HISTORICO' },
        },
        select: {
          id: true,
          salesClientId: true,
          title: true,
          status: true,
          quotedAmount: true,
          updatedAt: true,
          locationName: true,
          locationAddress: true,
          locationLat: true,
          locationLng: true,
          locationCity: true,
          locationProvince: true,
          locationOsmId: true,
          salesClient: { select: { name: true, address: true, nextActionText: true, nextActionDate: true } },
        },
        orderBy: { updatedAt: 'asc' },
        take: 80,
      }),
      this.prisma.salesClient.findMany({
        where: { companyId, assignedUserId: userId, nextActionDate: { lte: new Date(`${viernes}T00:00:00.000Z`) } },
        select: { id: true, name: true, address: true, nextActionText: true, nextActionDate: true, updatedAt: true },
        take: 40,
      }),
      // Clientes que esta semana ya tienen una propuesta aceptada o una visita planificada: no se repiten.
      this.prisma.$queryRaw<{ salesClientId: number }[]>`
        SELECT "salesClientId" FROM "VentasPlanPropuesta"
        WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "semanaInicio" = ${lunes}::date
          AND "estado" = 'ACEPTADA'
      `,
    ]);

    const idsClientes = new Set<number>([
      ...oportunidades.map((o) => o.salesClientId),
      ...clientesConAccion.map((c) => c.id),
    ]);
    const visitas = idsClientes.size
      ? await this.prisma.clientVisit.findMany({
          where: { companyId, salesClientId: { in: [...idsClientes] } },
          select: {
            salesClientId: true,
            visitDate: true,
            status: true,
            outcome: true,
            userId: true,
            locationName: true,
            locationAddress: true,
            locationLat: true,
            locationLng: true,
            locationCity: true,
            locationProvince: true,
            locationOsmId: true,
          },
          orderBy: { visitDate: 'desc' },
          take: 400,
        })
      : [];

    const excluidos = new Set<number>(yaPropuestos.map((p) => p.salesClientId));
    const ultima = new Map<number, (typeof visitas)[number]>();
    for (const v of visitas) {
      if (v.salesClientId == null) continue;
      const d = dia(v.visitDate) as string;
      // Ya hay una visita agendada (sin cumplir ni cancelar) dentro de esta semana: no se propone otra.
      if (v.status === 'PLANNED' && d >= lunes && d <= viernes) excluidos.add(v.salesClientId);
      if (!ultima.has(v.salesClientId) && v.status !== 'CANCELLED') ultima.set(v.salesClientId, v);
    }

    const lista: Candidato[] = [];
    const vistos = new Set<number>();
    const armar = (
      base: {
        salesClientId: number;
        opportunityId: number | null;
        nombre: string;
        direccionCliente: string | null;
        etapa: string | null;
        titulo: string | null;
        monto: number | null;
        accionTexto: string | null;
        accionDia: string | null;
        movimiento: Date;
      },
      lugar: {
        locationName?: string | null;
        locationAddress?: string | null;
        locationLat?: number | null;
        locationLng?: number | null;
        locationCity?: string | null;
        locationProvince?: string | null;
        locationOsmId?: string | null;
      },
    ) => {
      if (excluidos.has(base.salesClientId) || vistos.has(base.salesClientId)) return;
      vistos.add(base.salesClientId);
      const u = ultima.get(base.salesClientId);
      // Lugar: el de la oportunidad; si no tiene punto, el de la última visita (así el vendedor sabe adónde ir).
      const conPunto = lugar.locationLat != null && lugar.locationLng != null ? lugar : u ?? lugar;
      // Sin punto en el mapa pero con la dirección escrita («…, Quito»): de ahí se deduce la ciudad.
      const zonaEscrita =
        conPunto.locationCity || conPunto.locationProvince
          ? null
          : inferirZonaDeTexto(conPunto.locationAddress ?? lugar.locationAddress ?? base.direccionCliente);
      lista.push({
        salesClientId: base.salesClientId,
        opportunityId: base.opportunityId,
        clienteNombre: base.nombre,
        etapa: base.etapa,
        titulo: base.titulo,
        montoCotizado: base.monto,
        proximaAccion: base.accionTexto,
        proximaAccionDia: base.accionDia,
        ultimaVisitaDia: u ? dia(u.visitDate) : null,
        ultimaVisitaResultado: u?.outcome ?? null,
        diasSinMovimiento: Math.max(0, Math.floor((ahora - base.movimiento.getTime()) / 86_400_000)),
        ciudad: conPunto.locationCity ?? zonaEscrita?.ciudad ?? null,
        provincia: conPunto.locationProvince ?? zonaEscrita?.provincia ?? null,
        direccion: conPunto.locationAddress ?? lugar.locationAddress ?? base.direccionCliente,
        lugarNombre: conPunto.locationName ?? null,
        lat: conPunto.locationLat ?? null,
        lng: conPunto.locationLng ?? null,
        osmId: conPunto.locationOsmId ?? null,
        distanciaKm:
          desde?.lat != null && desde.lng != null && conPunto.locationLat != null && conPunto.locationLng != null
            ? distanciaKm({ lat: desde.lat, lng: desde.lng }, { lat: conPunto.locationLat, lng: conPunto.locationLng })
            : null,
      });
    };

    for (const o of oportunidades) {
      armar(
        {
          salesClientId: o.salesClientId,
          opportunityId: o.id,
          nombre: o.salesClient.name,
          direccionCliente: o.salesClient.address,
          etapa: o.status,
          titulo: o.title,
          monto: o.quotedAmount != null ? Number(o.quotedAmount) : null,
          accionTexto: o.salesClient.nextActionText,
          accionDia: dia(o.salesClient.nextActionDate),
          movimiento: o.updatedAt,
        },
        o,
      );
    }
    for (const c of clientesConAccion) {
      armar(
        {
          salesClientId: c.id,
          opportunityId: null,
          nombre: c.name,
          direccionCliente: c.address,
          etapa: null,
          titulo: null,
          monto: null,
          accionTexto: c.nextActionText,
          accionDia: dia(c.nextActionDate),
          movimiento: c.updatedAt,
        },
        {},
      );
    }
    // Solo lo que queda cerca de la persona: no se mezcla Quito con Guayaquil en una misma semana.
    // La «Ubicación» del usuario manda siempre: solo un «hasta N km» del ajuste cambia el radio.
    const { cercanos, lejos, sinZona } = filtrarPorZona(lista, desde, ajuste.radioKm ?? undefined);
    return {
      candidatos: ordenarCandidatos(cercanos, hoy).slice(0, MAX_CANDIDATOS),
      lejos,
      sinZona,
      totalAsignados: lista.length,
    };
  }

  // ───────────────────────── IA ─────────────────────────

  private async pedirAlAgente(
    companyId: number,
    userId: number,
    candidatos: Candidato[],
    lunes: string,
    hoy: string,
    opciones: {
      pedidoPorId?: number | null;
      ajuste?: string;
      base?: BaseVendedor | null;
      prospeccion: ContextoProspeccion;
      ajusteInterpretado: AjustePlanificador;
    },
  ): Promise<ResultadoAgente> {
    // Plan B. Si la persona pidió SOLO clientes nuevos no se rellena con clientes actuales: sería lo contrario de lo pedido.
    const fijas = (planB: PlanB, nuevosDescartados: string[] = []): ResultadoAgente => ({
      borradores: opciones.ajusteInterpretado.modo === 'SOLO_NUEVOS' ? [] : propuestasPorReglas(candidatos, lunes, hoy),
      planB,
      nuevosDescartados,
    });
    const agente = await this.agentes.obtenerTrabajador(SCOPE_VENTAS_PLANIFICADOR);
    const registro = {
      agentId: agente?.id ?? null,
      agentNombre: agente?.name ?? NOMBRE_AGENTE_VENTAS_PLANIFICADOR,
      agentScope: SCOPE_VENTAS_PLANIFICADOR,
      companyId,
      userId: opciones.pedidoPorId ?? null,
      userNombre: null,
      accion: 'PLANIFICAR_SEMANA',
      entidadTipo: 'User',
      entidadId: userId,
    };
    if (!this.vertex.estaConfigurado() || (agente && !agente.isActive)) {
      await this.agentes.registrar({
        ...registro,
        resumen: 'IA no configurada o agente apagado: se armó la semana con reglas fijas.',
        exito: false,
        error: 'IA no disponible',
      });
      return fijas('SIN_RESPUESTA');
    }

    const propias = (agente?.instructions ?? '').trim();
    const ajusteI = opciones.ajusteInterpretado;
    // Por defecto se mezcla: pocos clientes nuevos y el resto de la cartera. «Solo nuevos» o «N nuevos» lo cambian.
    // Sin clientes actuales cerca, toda la semana puede ser de clientes nuevos.
    const topeNuevos = candidatos.length || ajusteI.maxNuevos != null ? topeDeNuevos(ajusteI) : MAX_PROPUESTAS_SEMANA;
    const ajusteEf = { ...ajusteI, maxNuevos: topeNuevos };
    // Se piden más nombres de los que caben: algunos no se encuentran en el mapa y se descartan.
    const nombresAPedir = Math.min(topeNuevos + 4, MAX_PROPUESTAS_SEMANA + 4);
    const modoTexto =
      ajusteI.modo === 'SOLO_NUEVOS'
        ? `La persona pidió SOLO clientes nuevos: no elijas clientes de la lista. Deja «propuestas» vacío y da ${nombresAPedir} opciones en «prospecciones» (el servidor se queda con hasta ${topeNuevos} que confirme en el mapa).`
        : ajusteI.modo === 'SOLO_CLIENTES'
          ? 'La persona pidió SOLO clientes actuales: elige de la lista y deja «prospecciones» vacío.'
          : !candidatos.length
            ? `No hay clientes actuales cerca: deja «propuestas» vacío y da ${nombresAPedir} opciones de clientes NUEVOS en «prospecciones» (el servidor se queda con hasta ${topeNuevos} que confirme en el mapa).`
            : `Mezcla las dos cosas: da ${nombresAPedir} opciones de clientes NUEVOS en «prospecciones» (el servidor se queda con hasta ${topeNuevos} que confirme en el mapa) y elige al menos ${Math.max(0, MAX_PROPUESTAS_SEMANA - topeNuevos)} CLIENTES ACTUALES de la lista, priorizando cotizaciones sin respuesta y próximas acciones vencidas.`;
    const sistema = [
      'Eres el planificador de visitas comerciales de un vendedor en Ecuador. Devuelve SOLO un objeto JSON válido, sin texto adicional ni markdown.',
      `Formato: {"propuestas":[{"salesClientId":number,"dia":"YYYY-MM-DD","motivo":"...","ofrecer":"...","preguntar":"..."}],"prospecciones":[{"nombre":"...","nombreCorto":"...","perfil":"...","dia":"YYYY-MM-DD","motivo":"...","ofrecer":"...","preguntar":"..."}]}`,
      '«nombreCorto» es la marca tal como aparece en Google Maps o en el letrero, sin razón social, sin «S.A.», sin sucursal ni ciudad (ej.: nombre «Almacenes De Prati Luque» → nombreCorto «De Prati»; «Agripac S.A. Pascuales» → «Agripac»). Con ese nombre se busca en el mapa.',
      `Elige como máximo ${MAX_PROPUESTAS_SEMANA} clientes SOLO de la lista que se te da (usa su salesClientId exacto), uno por cliente, y reparte los días de lunes a viernes de la semana indicada con máximo 2 visitas por día, agrupando la misma ciudad el mismo día cuando puedas.`,
      'En «motivo» explica en una frase concreta por qué visitarlo ahora (usa los datos: próxima acción vencida, cotización sin respuesta, días sin movimiento, última visita). En «ofrecer» di qué conviene ofrecerle y en «preguntar» qué preguntarle. Frases cortas, en español.',
      'La ubicación base del vendedor manda: planifica SOLO alrededor de ella, nunca mezcles ciudades lejanas en la misma semana y cada día debe quedarse en una sola ciudad o zona (prefiere los clientes más cercanos).',
      modoTexto,
      `Los clientes nuevos salen del perfil de las ventas ganadas y del contexto de la empresa (si cerraste con un banco, busca otro banco parecido). En «prospecciones» da el nombre REAL de un posible cliente de Ecuador, cerca de la zona del vendedor, que NO aparezca entre los nombres ya conocidos; el servidor lo verificará en el mapa y descartará los que no existan. Prefiere negocios conocidos con local físico visible (cadenas, plantas, hospitales, colegios, bodegas grandes): son los que se pueden confirmar. Los días se reparten en el servidor.`,
      ajusteI.radioKm != null ? `Distancia máxima pedida: ${ajusteI.radioKm} km desde la ubicación del vendedor.` : '',
      'Respeta las propuestas que la persona rechazó antes (con su motivo) y aprende de cómo terminaron las visitas anteriores. No inventes datos, precios, descuentos ni direcciones: los nombres que propongas deben ser clientes reales y serán verificados.',
      'Distribuye las visitas entre TODOS los días de lunes a viernes: no pongas la mayoría en lunes y martes. Como máximo 2 por día y, si puedes, una por día antes de repetir día, agrupando la misma ciudad.',
      propias && propias !== INSTRUCCIONES_VENTAS_PLANIFICADOR_POR_DEFECTO.trim()
        ? `Instrucciones de la empresa (no cambian las reglas anteriores): ${propias.slice(0, 1500)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const conocimiento = opciones.prospeccion.conocimiento;
    const [metas, memoria, descartadas] = await Promise.all([
      this.textoMetas(companyId, userId),
      this.memoria(companyId, userId),
      opciones.ajuste ? this.descartadasEstaSemana(companyId, userId, lunes) : Promise.resolve([] as string[]),
    ]);
    const lista = candidatos
      .map((c) =>
        [
          `- salesClientId ${c.salesClientId}: ${c.clienteNombre}`,
          c.titulo ? `oportunidad «${c.titulo}»` : 'sin oportunidad abierta',
          c.etapa ? `etapa ${c.etapa}` : null,
          c.montoCotizado ? `cotizado $${c.montoCotizado}` : null,
          c.proximaAccionDia ? `próxima acción ${c.proximaAccionDia}${c.proximaAccion ? ` («${c.proximaAccion}»)` : ''}` : null,
          `${c.diasSinMovimiento} días sin movimiento`,
          c.ultimaVisitaDia
            ? `última visita ${c.ultimaVisitaDia}${c.ultimaVisitaResultado ? ` (${OUTCOME_TEXTO[c.ultimaVisitaResultado] ?? c.ultimaVisitaResultado})` : ''}`
            : 'nunca visitado',
          c.ciudad || c.provincia ? `zona ${[c.ciudad, c.provincia].filter(Boolean).join(', ')}` : 'zona sin definir',
          c.distanciaKm != null ? `a ${c.distanciaKm} km de ti` : null,
        ]
          .filter(Boolean)
          .join('; '),
      )
      .join('\n');
    const mensaje = [
      `Semana: lunes ${lunes} a viernes ${sumarDias(lunes, 4)}. Hoy es ${hoy}. Días válidos: ${diasHabiles(lunes).join(', ')}.`,
      opciones.base
        ? `Ubicación base del vendedor: ${[opciones.base.ciudad, opciones.base.provincia].filter(Boolean).join(', ') || 'Ecuador'} (${opciones.base.fuente === 'PERFIL' ? 'la Ubicación de su usuario' : 'el lugar de su última visita'}).`
        : 'No se conoce la ubicación del vendedor: agrupa por ciudad.',
      conocimiento ? `Contexto de la empresa (Base de conocimiento):\n${conocimiento.slice(0, 3000)}` : '',
      opciones.prospeccion.lineas
        ? `Ventas ganadas anteriores (el perfil que conviene repetir):\n${opciones.prospeccion.lineas.slice(0, 1800)}`
        : '',
      opciones.prospeccion.lineas || conocimiento
        ? `Negocios ya registrados en el Directorio (NO proponerlos como nuevos): ${opciones.prospeccion.nombresConocidos.slice(0, 120).join(' | ').slice(0, 1800)}`
        : '',
      metas ? `Metas del vendedor:\n${metas}` : '',
      memoria ? `Memoria de este vendedor:\n${memoria}` : '',
      opciones.ajuste
        ? `Ajustes pedidos por la persona al volver a proponer (dales prioridad sobre todo lo demás):\n${opciones.ajuste.slice(0, 600)}`
        : '',
      descartadas.length
        ? `La propuesta anterior (descartada al volver a proponer) incluía a: ${descartadas.join(', ')}. No la repitas igual: cámbiala según el ajuste.`
        : '',
      `Clientes candidatos:\n${lista}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const t0 = Date.now();
    try {
      const modelo = this.vertex.modeloPara('fuerte');
      const respuesta = await this.vertex.sendChat(sistema, [], mensaje, {
        nivel: 'fuerte',
        maxOutputTokens: 3000,
        registro: metaDeAgente(
          { id: registro.agentId, name: registro.agentNombre, scope: registro.agentScope },
          'Armando la semana de visitas',
          { companyId: registro.companyId, userId: registro.userId, modelo },
        ),
      });
      const parsed = parsearJson(respuesta.reply);
      const pedidosNuevos = (parsed as { prospecciones?: unknown } | null)?.prospecciones;
      const nombresPedidos = Array.isArray(pedidosNuevos)
        ? pedidosNuevos
            .map((x) => (x as Record<string, unknown>)?.nombre)
            .filter((n): n is string => typeof n === 'string' && !!n.trim())
            .map((n) => n.trim().slice(0, 120))
        : [];
      const { verificados, descartados } =
        ajusteI.modo === 'SOLO_CLIENTES'
          ? { verificados: [] as ProspectoVerificado[], descartados: [] as string[] }
          : await this.verificarProspectos(
              (parsed as { prospecciones?: unknown } | null)?.prospecciones,
              opciones.prospeccion,
              opciones.base ?? null,
              ajusteEf,
            );
      // Los clientes nuevos tienen prioridad: reservan sus cupos y los clientes actuales solo rellenan.
      const clientesValidos =
        ajusteI.modo === 'SOLO_NUEVOS'
          ? []
          : validarSalidaIA(parsed, candidatos, lunes, hoy, Math.max(0, MAX_PROPUESTAS_SEMANA - verificados.length));
      const nuevos = validarProspecciones(
        parsed,
        verificados,
        clientesValidos,
        candidatos,
        lunes,
        hoy,
        topeNuevos,
      );
      // Investigación en internet de los negocios nuevos (dirección, teléfono, web). Si falla, la semana sigue sin ella.
      await this.investigarProspectos(nuevos.map((n) => n.prospecto).filter((p): p is NonNullable<typeof p> => !!p), opciones.base ?? null, registro);
      const validas = repartirBorradores(
        [...nuevos, ...clientesValidos].slice(0, MAX_PROPUESTAS_SEMANA),
        candidatos,
        lunes,
        hoy,
      );
      // Respondió con el formato pedido (aunque luego nada pasara la verificación del mapa).
      const respondio = !!parsed && typeof parsed === 'object';
      const noConfirmados = respondio && !validas.length && nombresPedidos.length > 0;
      await this.agentes.registrar({
        ...registro,
        resumen: validas.length
          ? `Semana propuesta con IA (${validas.length} visitas${nuevos.length ? `, ${nuevos.length} prospección(es) nueva(s) verificadas` : ''}${descartados.length ? `; ${descartados.length} no encontrada(s) en el mapa` : ''}).`
          : noConfirmados
            ? `Ninguno de los ${nombresPedidos.length} negocios nuevos propuestos se encontró en el mapa${ajusteI.modo === 'SOLO_NUEVOS' ? '' : ': se armó la semana con reglas fijas'}.`
            : 'Formato inesperado: se armó la semana con reglas fijas.',
        modelo,
        tokensEntrada: respuesta.tokensUsed,
        duracionMs: Date.now() - t0,
        exito: validas.length > 0,
        error: validas.length ? null : noConfirmados ? 'Negocios nuevos no confirmados en el mapa' : 'Formato inesperado',
        detalle: {
          ajuste: opciones.ajuste ?? null,
          base: opciones.base
            ? { ciudad: opciones.base.ciudad, provincia: opciones.base.provincia, fuente: opciones.base.fuente }
            : null,
          candidatos: candidatos.length,
          prospeccionesPedidas: nombresPedidos.length,
          prospeccionesVerificadas: verificados.length,
          prospeccionesAceptadas: nuevos.length,
          noEncontradasEnMapa: descartados.length ? descartados : undefined,
          // Si el formato no sirvió, se guarda lo que contestó el modelo para poder ver por qué.
          respuesta: validas.length ? undefined : respuesta.reply.slice(0, 1500),
        },
      });
      if (validas.length) {
        return { borradores: validas, planB: null, nuevosDescartados: descartados };
      }
      return fijas(noConfirmados ? 'NUEVOS_NO_CONFIRMADOS' : 'SIN_RESPUESTA', descartados);
    } catch (err) {
      this.logger.warn(`Planificador de visitas con IA: ${(err as Error).message}`);
      await this.agentes.registrar({
        ...registro,
        resumen: 'Fallo de IA: se armó la semana con reglas fijas.',
        duracionMs: Date.now() - t0,
        exito: false,
        error: (err as Error).message,
      });
      return fijas('SIN_RESPUESTA');
    }
  }

  private async descartadasEstaSemana(companyId: number, userId: number, lunes: string): Promise<string[]> {
    try {
      const filas = await this.prisma.$queryRaw<{ clienteNombre: string }[]>`
        SELECT "clienteNombre" FROM "VentasPlanPropuesta"
        WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "semanaInicio" = ${lunes}::date
          AND "estado" = 'VENCIDA'
      `;
      return filas.map((f) => f.clienteNombre).slice(0, 12);
    } catch {
      return [];
    }
  }

  private async conocimiento(companyId: number): Promise<string> {
    const kb = await this.prisma.companyKnowledgeBase
      .findUnique({ where: { companyId }, select: { content: true } })
      .catch(() => null);
    if (!kb?.content) return '';
    // Solo lo general y lo de VENTAS: el planificador no necesita el resto de la empresa.
    const secciones = parseKnowledgeBase(kb.content, ALL_SECTIONS.map((s) => s.key));
    return filterKnowledgeBase(secciones, ['VENTAS']);
  }

  /**
   * Lo pasado con lo que se aprende el perfil a prospeccionar: oportunidades GANADAS recientes y la sección
   * VENTAS de la Base de Conocimiento. También devuelve los nombres ya registrados para no proponerlos como
   * «clientes nuevos». Un fallo deja el contexto vacío: la semana se arma solo con lo que haya.
   */
  private async contextoProspeccion(companyId: number, userId: number): Promise<ContextoProspeccion> {
    const [ganadas, clientes, conocimiento] = await Promise.all([
      this.prisma.salesOpportunity
        .findMany({
          where: { companyId, outcome: 'GANADA', closedAt: { not: null }, NOT: { originType: 'HISTORICO' } },
          select: { title: true, quotedAmount: true, closedAt: true, salesClient: { select: { name: true } } },
          orderBy: { closedAt: 'desc' },
          take: 20,
        })
        .catch(() => []),
      this.prisma.salesClient.findMany({ where: { companyId }, select: { name: true }, take: 500 }).catch(() => []),
      this.conocimiento(companyId),
    ]);
    const lineas = ganadas
      .map(
        (o) =>
          `- ${o.salesClient.name}${o.title ? ` · ${o.title}` : ''}${o.quotedAmount != null ? ` · $${Number(o.quotedAmount)}` : ''}${o.closedAt ? ` · cerrada ${dia(o.closedAt)}` : ''}`,
      )
      .join('\n');
    // Los negocios nuevos que esta persona ya aceptó o rechazó (últimos 60 días) tampoco se vuelven a proponer
    // como «nuevos»: aceptarlos creó una visita, rechazarlos fue una decisión suya.
    const yaDecididos = await this.prisma
      .$queryRaw<{ clienteNombre: string }[]>`
        SELECT DISTINCT "clienteNombre" FROM "VentasPlanPropuesta"
        WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "tipo" = 'NUEVO'
          AND "estado" IN ('ACEPTADA', 'RECHAZADA') AND "createdAt" > NOW() - INTERVAL '60 days'
      `
      .catch(() => [] as { clienteNombre: string }[]);
    return {
      lineas,
      conocimiento,
      nombresConocidos: [...clientes.map((c) => c.name), ...yaDecididos.map((d) => d.clienteNombre)],
    };
  }

  /**
   * Verificación barata (sin IA): cada nombre que dio el modelo se busca en OpenStreetMap por el buscador
   * que ya usa el CRM. Solo pasa lo que existe en Ecuador y se parece al nombre propuesto; se descarta lo que
   * ya está en el Directorio. Nominatim tiene caché de 24 h y va a un ritmo de una consulta por segundo.
   */
  private async verificarProspectos(
    propuestos: unknown,
    prospeccion: ContextoProspeccion,
    base: BaseVendedor | null,
    ajuste: AjustePlanificador,
  ): Promise<{ verificados: ProspectoVerificado[]; descartados: string[] }> {
    if (!Array.isArray(propuestos)) return { verificados: [], descartados: [] };
    const tope = Math.min(ajuste.maxNuevos ?? MAX_PROPUESTAS_SEMANA, MAX_PROPUESTAS_SEMANA);
    // Cada búsqueda en el mapa va a 1 por segundo: se corta a los ~30 s para que la pantalla no espere de más.
    const limiteMs = Date.now() + 30_000;
    const descartados: string[] = [];
    const normalizar = (s: string | null | undefined) =>
      (s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const pareceElMismo = (a: string, b: string) => {
      const na = normalizar(a);
      const nb = normalizar(b);
      if (!na || !nb) return false;
      if (na.includes(nb) || nb.includes(na)) return true;
      const ta = na.split(' ').filter((t) => t.length > 3);
      const tb = nb.split(' ').filter((t) => t.length > 3);
      if (!ta.length || !tb.length) return false;
      return ta.filter((t) => tb.includes(t)).length / Math.max(ta.length, tb.length) >= 0.5;
    };
    const conocidos = prospeccion.nombresConocidos.map(normalizar);
    const verificados: ProspectoVerificado[] = [];
    const vistos = new Set<string>();
    const yaConocido = (clave: string) =>
      conocidos.some((n) => n === clave || (n.length > 5 && clave.includes(n)) || (clave.length > 5 && n.includes(clave)));
    for (const raw of propuestos.slice(0, MAX_PROPUESTAS_SEMANA + 6)) {
      if (verificados.length >= tope) break;
      const item = raw as Record<string, unknown>;
      const nombre = typeof item?.nombre === 'string' ? item.nombre.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
      const corto = typeof item?.nombreCorto === 'string' ? item.nombreCorto.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
      const clave = normalizar(nombre);
      if (clave.length < 4 || vistos.has(clave)) continue;
      if (yaConocido(clave) || (normalizar(corto).length > 3 && yaConocido(normalizar(corto)))) continue;
      vistos.add(clave);
      if (Date.now() > limiteMs) {
        descartados.push(nombre);
        continue;
      }
      try {
        // Se prueba el nombre corto, el completo y versiones sin razón social; vale el primero que aparezca en el mapa.
        const variantes = variantesDeNombre(nombre, corto, base?.ciudad);
        let lugar: Awaited<ReturnType<VentasUbicacionesService['buscar']>>[number] | null = null;
        for (const v of variantes) {
          if (Date.now() > limiteMs) break;
          const consulta = base?.ciudad ? `${v}, ${base.ciudad}, Ecuador` : `${v}, Ecuador`;
          const lugares = await this.ubicaciones.buscar(consulta).catch(() => []);
          // Se compara contra lo que dijo el agente (nombre o nombre corto), no contra las variantes recortadas.
          const parecido = (u: (typeof lugares)[number]) =>
            [nombre, corto].filter(Boolean).some((x) => pareceElMismo(x, u.name ?? '') || (!u.name && pareceElMismo(x, u.address ?? '')));
          lugar = lugares.find(parecido) ?? null;
          if (lugar) break;
        }
        if (!lugar) {
          descartados.push(nombre);
          continue;
        }
        const distancia =
          base?.lat != null && base.lng != null
            ? distanciaKm({ lat: base.lat, lng: base.lng }, { lat: lugar.lat, lng: lugar.lng })
            : null;
        if (ajuste.radioKm != null && distancia != null && distancia > ajuste.radioKm) {
          descartados.push(nombre);
          continue;
        }
        verificados.push({
          nombre,
          perfil: typeof item.perfil === 'string' ? item.perfil.trim().slice(0, 80) : null,
          dia: null,
          motivo: typeof item.motivo === 'string' ? item.motivo.trim().slice(0, 400) : null,
          ofrecer: typeof item.ofrecer === 'string' ? item.ofrecer.trim().slice(0, 400) : null,
          preguntar: typeof item.preguntar === 'string' ? item.preguntar.trim().slice(0, 400) : null,
          direccion: lugar.address,
          ciudad: lugar.city,
          provincia: lugar.province ?? null,
          lat: lugar.lat ?? null,
          lng: lugar.lng ?? null,
          osmId: lugar.osmId ?? null,
          lugarNombre: lugar.name ?? null,
          distanciaKm: distancia,
        });
      } catch {
        // Sin verificación no se muestra: nunca se propone un cliente que no se pudo confirmar.
        descartados.push(nombre);
      }
    }
    return { verificados, descartados };
  }

  /**
   * Investiga en internet (búsqueda de Google dentro de Gemini) los negocios nuevos que ya pasaron la verificación
   * del mapa: dirección, teléfono, sitio web y a qué se dedican, con su fuente. Es información GENERADA: la
   * pantalla siempre avisa que hay que verificarla. Una sola consulta para todos; si falla o no responde en 40 s
   * la semana se entrega igual, sin estos datos, y queda anotado en el registro del agente.
   */
  private async investigarProspectos(
    prospectos: NonNullable<PropuestaBorrador['prospecto']>[],
    base: BaseVendedor | null,
    registro: Omit<RegistroDeAgente, 'accion' | 'resumen' | 'exito'>,
  ): Promise<void> {
    if (!prospectos.length) return;
    const t0 = Date.now();
    const clave = (s: string | null | undefined) =>
      (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    try {
      const sistema = [
        'Eres un investigador comercial en Ecuador. Usa la búsqueda web para confirmar datos REALES de estos negocios.',
        'Devuelve SOLO un JSON: {"negocios":[{"nombre":"...","direccion":"...|null","telefono":"...|null","sitioWeb":"...|null","detalle":"una frase de a qué se dedica y su tamaño|null","fuente":"página donde lo encontraste|null","confirmado":true|false}]}.',
        'Si no encuentras un dato escribe null: NUNCA lo inventes. «confirmado» es false si no puedes asegurar que el negocio existe en la ciudad indicada.',
      ].join('\n');
      const lista = prospectos
        .map((p) => `- ${p.nombre} (${[p.ciudad, p.provincia].filter(Boolean).join(', ') || base?.ciudad || 'Ecuador'})${p.direccion ? `; dirección en el mapa: ${p.direccion}` : ''}`)
        .join('\n');
      const respuesta = await Promise.race([
        this.vertex.sendChat(sistema, [], `Investiga estos negocios:\n${lista}`, {
          nivel: 'fuerte',
          maxOutputTokens: 2500,
          busquedaWeb: true,
          registro: metaDeAgente(
            { id: registro.agentId, name: registro.agentNombre, scope: registro.agentScope },
            'Investigando negocios nuevos en internet',
            { companyId: registro.companyId, userId: registro.userId },
          ),
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 40_000)),
      ]);
      if (!respuesta) throw new Error('La búsqueda en internet tardó demasiado.');
      const leido = parsearJson(respuesta.reply) as { negocios?: unknown } | null;
      const negocios = Array.isArray(leido?.negocios) ? (leido?.negocios as Record<string, unknown>[]) : [];
      const texto = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim().slice(0, max) : null);
      let encontrados = 0;
      for (const p of prospectos) {
        const cp = clave(p.nombre);
        // El modelo a veces acorta o alarga el nombre («Clínica San Agustín» / «Clínica San Agustín Loja»):
        // se acepta el idéntico, el que contiene al otro o, si devolvió justo uno por negocio, el del mismo orden.
        const n =
          negocios.find((x) => clave(String(x?.nombre ?? '')) === cp) ??
          negocios.find((x) => {
            const cx = clave(String(x?.nombre ?? ''));
            return cx.length > 4 && (cx.includes(cp) || cp.includes(cx));
          }) ??
          (negocios.length === prospectos.length ? negocios[prospectos.indexOf(p)] : undefined);
        if (!n) continue;
        const web: DatosWeb = {
          direccion: texto(n.direccion, 200),
          telefono: texto(n.telefono, 60),
          sitioWeb: texto(n.sitioWeb, 200),
          detalle: texto(n.detalle, 300),
          fuente: texto(n.fuente, 200),
          confirmado: n.confirmado !== false,
        };
        p.web = web;
        if (web.confirmado) encontrados += 1;
      }
      await this.agentes.registrar({
        ...registro,
        accion: 'INVESTIGAR_NUEVOS',
        resumen: `Investigación en internet: ${encontrados} de ${prospectos.length} negocio(s) confirmados.`,
        modelo: this.vertex.modeloPara('fuerte'),
        tokensEntrada: respuesta.tokensUsed,
        duracionMs: Date.now() - t0,
        exito: true,
        // Para ver qué contestó el modelo cuando no se pudo cruzar con los negocios pedidos.
        detalle: {
          pedidos: prospectos.map((p) => p.nombre),
          devueltos: negocios.map((x) => String(x?.nombre ?? '')).slice(0, 8),
          respuesta: negocios.length ? undefined : respuesta.reply.slice(0, 800),
        },
      });
    } catch (err) {
      this.logger.warn(`Planificador: no se pudo investigar en internet: ${(err as Error).message}`);
      await this.agentes.registrar({
        ...registro,
        accion: 'INVESTIGAR_NUEVOS',
        resumen: 'No se pudo investigar en internet: los negocios nuevos quedan solo con la verificación del mapa.',
        duracionMs: Date.now() - t0,
        exito: false,
        error: (err as Error).message,
      });
    }
  }

  private async textoMetas(companyId: number, userId: number): Promise<string> {
    try {
      const r = (await this.metas.cumplimiento(companyId, { userId, role: 'EMPLOYEE' }, undefined, undefined, 'mes')) as {
        hayMetas?: boolean;
        etiquetaPeriodo?: string | null;
        tarjetas?: Record<string, { meta: number | null; avance: number } | undefined>;
      };
      if (!r?.hayMetas || !r.tarjetas) return '';
      const nombres: Record<string, string> = {
        MONTO: 'Monto vendido (USD)',
        CLIENTES_NUEVOS: 'Clientes nuevos',
        IMPACTOS: 'Impactos',
      };
      const lineas = Object.entries(r.tarjetas)
        .filter(([, t]) => t && t.meta != null)
        .map(([k, t]) => `- ${nombres[k] ?? k}: avance ${t?.avance} de ${t?.meta}`);
      return lineas.length ? `${r.etiquetaPeriodo ?? 'Periodo actual'}\n${lineas.join('\n')}` : '';
    } catch (err) {
      this.logger.warn(`Planificador: no se leyeron las metas: ${(err as Error).message}`);
      return '';
    }
  }

  /** Lo que se aprendió de esta persona: lo que rechazó (y por qué) y cómo terminaron las visitas aceptadas. */
  private async memoria(companyId: number, userId: number): Promise<string> {
    try {
      const rechazos = await this.prisma.$queryRaw<{ motivoRechazo: string | null; locationCity: string | null }[]>`
        SELECT "motivoRechazo", "locationCity" FROM "VentasPlanPropuesta"
        WHERE "companyId" = ${companyId} AND "userId" = ${userId} AND "estado" = 'RECHAZADA'
          AND "decididoAt" > NOW() - INTERVAL '60 days'
        ORDER BY "decididoAt" DESC LIMIT 8
      `;
      const aceptadas = await this.prisma.$queryRaw<{ status: string | null; outcome: string | null }[]>`
        SELECT v."status"::text AS "status", v."outcome"::text AS "outcome"
        FROM "VentasPlanPropuesta" p
        JOIN "ClientVisit" v ON v."id" = p."visitId"
        WHERE p."companyId" = ${companyId} AND p."userId" = ${userId} AND p."estado" = 'ACEPTADA'
          AND p."decididoAt" > NOW() - INTERVAL '60 days'
        ORDER BY p."decididoAt" DESC LIMIT 20
      `;
      const partes: string[] = [];
      if (rechazos.length) {
        partes.push(
          'Propuestas que rechazó últimamente:\n' +
            rechazos
              .map((r) => `- ${r.motivoRechazo ?? 'sin motivo'}${r.locationCity ? ` (zona ${r.locationCity})` : ''}`)
              .join('\n'),
        );
      }
      if (aceptadas.length) {
        const cuenta = new Map<string, number>();
        for (const a of aceptadas) {
          const k = a.outcome ? (OUTCOME_TEXTO[a.outcome] ?? a.outcome) : a.status === 'CANCELLED' ? 'no se cumplió' : 'sin cerrar';
          cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
        }
        partes.push(
          'Cómo terminaron las visitas que aceptó: ' + [...cuenta.entries()].map(([k, n]) => `${k} (${n})`).join(', ') + '.',
        );
      }
      return partes.join('\n');
    } catch (err) {
      this.logger.warn(`Planificador: no se leyó la memoria: ${(err as Error).message}`);
      return '';
    }
  }

  // ───────────────────────── Decidir ─────────────────────────

  private async cargar(id: number, companyId: number): Promise<PropuestaFila> {
    const filas = await this.prisma.$queryRaw<PropuestaFila[]>`
      SELECT * FROM "VentasPlanPropuesta" WHERE "id" = ${id} AND "companyId" = ${companyId} LIMIT 1
    `;
    if (!filas.length) throw new NotFoundException('La propuesta no existe.');
    return filas[0];
  }

  private soloDueno(f: PropuestaFila, actor: { userId: number; role: string }) {
    const privilegiado = actor.role === 'ADMIN' || actor.role === 'MANAGER';
    if (f.userId !== actor.userId && !privilegiado) {
      throw new ForbiddenException('Esta propuesta es de otra persona del equipo.');
    }
  }

  /** Acepta una idea: crea la visita real (del vendedor al que se le propuso) y la deja ligada a la propuesta. */
  async aceptar(id: number, companyId: number, actor: { userId: number; role: string }, diaElegido?: string) {
    const f = await this.cargar(id, companyId);
    this.soloDueno(f, actor);
    if (f.estado !== 'PENDIENTE') {
      throw new BadRequestException('Esta propuesta ya fue decidida.');
    }
    const visitaDia = diaElegido && esDia(diaElegido) ? diaElegido : (dia(f.visitaDia) as string);

    // Bloqueo contra doble clic: solo una petición pasa de PENDIENTE a ACEPTADA.
    const tomada = await this.prisma.$queryRaw<{ id: number }[]>`
      UPDATE "VentasPlanPropuesta"
      SET "estado" = 'ACEPTADA', "decididoPorId" = ${actor.userId}, "decididoAt" = NOW()
      WHERE "id" = ${id} AND "companyId" = ${companyId} AND "estado" = 'PENDIENTE'
      RETURNING "id"
    `;
    if (!tomada.length) throw new BadRequestException('Esta propuesta ya fue decidida.');

    try {
      const esNuevo = f.tipo === 'NUEVO';
      const web = leerDatosWeb(f.datosWeb);
      const notas = [
        `Propuesta del planificador: ${f.motivo}`,
        f.ofrecer ? `Ofrecer: ${f.ofrecer}` : null,
        f.preguntar ? `Preguntar: ${f.preguntar}` : null,
        esNuevo ? 'Negocio nuevo verificado en el mapa. Aún no tiene ficha en el Directorio de Clientes.' : null,
        esNuevo && web
          ? `Datos hallados en internet: ${[web.direccion && `dirección ${web.direccion}`, web.telefono && `tel. ${web.telefono}`, web.sitioWeb, web.detalle].filter(Boolean).join(' · ') || 'sin datos'}${web.fuente ? ` (fuente: ${web.fuente})` : ''}.`
          : null,
        f.origen === 'IA' ? 'Sugerencia generada por IA: verifica el nombre, la dirección y los datos antes de ir.' : null,
      ]
        .filter(Boolean)
        .join('\n');
      const visita = await this.ventas.createVisit(companyId, f.userId, {
        salesClientId: esNuevo ? null : f.salesClientId,
        opportunityId: f.opportunityId,
        clientName: esNuevo ? f.clienteNombre : undefined,
        clientAddress: esNuevo ? f.locationAddress ?? undefined : undefined,
        visitDate: visitaDia,
        notes: notas,
        ubicacion:
          f.locationLat != null && f.locationLng != null
            ? {
                name: f.locationName,
                address: f.locationAddress,
                lat: f.locationLat,
                lng: f.locationLng,
                city: f.locationCity,
                province: f.locationProvince,
                osmId: f.locationOsmId,
              }
            : null,
      });
      await this.prisma.$executeRaw`
        UPDATE "VentasPlanPropuesta" SET "visitId" = ${(visita as { id: number }).id}, "visitaDia" = ${visitaDia}::date
        WHERE "id" = ${id}
      `;
      return { ok: true, visita };
    } catch (err) {
      // Si no se pudo crear la visita, la idea vuelve a quedar pendiente (no se pierde).
      await this.prisma.$executeRaw`
        UPDATE "VentasPlanPropuesta" SET "estado" = 'PENDIENTE', "decididoPorId" = NULL, "decididoAt" = NULL
        WHERE "id" = ${id}
      `;
      throw err;
    }
  }

  /** Rechaza una idea. El motivo es obligatorio: es lo que el agente lee para no repetir el error. */
  async rechazar(id: number, companyId: number, actor: { userId: number; role: string }, motivo: string) {
    const limpio = (motivo ?? '').trim().replace(/\s+/g, ' ');
    if (limpio.length < 3) throw new BadRequestException('Cuéntanos en pocas palabras por qué no (mínimo 3 letras).');
    const f = await this.cargar(id, companyId);
    this.soloDueno(f, actor);
    const hecho = await this.prisma.$queryRaw<{ id: number }[]>`
      UPDATE "VentasPlanPropuesta"
      SET "estado" = 'RECHAZADA', "motivoRechazo" = ${limpio.slice(0, 300)},
          "decididoPorId" = ${actor.userId}, "decididoAt" = NOW()
      WHERE "id" = ${id} AND "companyId" = ${companyId} AND "estado" = 'PENDIENTE'
      RETURNING "id"
    `;
    if (!hecho.length) throw new BadRequestException('Esta propuesta ya fue decidida.');
    return { ok: true };
  }

  /**
   * Deshace una idea ya agendada. Si la visita sigue siendo solo una papelera PLANNED sin check-in ni
   * resultado, se borra también; si ya se ejecutó, se conserva y solo se oculta la propuesta de la semana.
   */
  async eliminar(id: number, companyId: number, actor: { userId: number; role: string }) {
    const f = await this.cargar(id, companyId);
    this.soloDueno(f, actor);
    if (f.estado !== 'ACEPTADA') {
      throw new BadRequestException('Solo puedes eliminar una visita que hayas agendado desde esta semana.');
    }
    let visitaEliminada = false;
    if (f.visitId != null) {
      const visita = await this.prisma.clientVisit.findFirst({
        where: { id: f.visitId, companyId },
        select: { status: true, checkInTime: true, outcome: true },
      });
      if (visita && visita.status === 'PLANNED' && !visita.checkInTime && !visita.outcome) {
        await this.prisma.clientVisit.delete({ where: { id: f.visitId } });
        visitaEliminada = true;
      }
    }
    await this.prisma.$executeRaw`
      UPDATE "VentasPlanPropuesta" SET "estado" = 'ELIMINADA'
      WHERE "id" = ${id} AND "companyId" = ${companyId}
    `;
    return {
      ok: true,
      visitaEliminada,
      aviso:
        visitaEliminada || f.visitId == null
          ? null
          : 'La visita ya tenía ejecución registrada: se conservó en tu lista de Visitas.',
    };
  }

  // ───────────────────────── Cron semanal ─────────────────────────

  /**
   * Lo llama Cloud Scheduler los lunes. Recorre las empresas y, por cada vendedor activo con clientes u
   * oportunidades asignadas, arma su semana. `dryRun` solo cuenta a quién se le armaría. Idempotente: quien
   * ya tiene ideas vigentes esa semana no se toca.
   */
  async generarParaTodos(opciones: { dryRun?: boolean } = {}) {
    const usuarios = await this.prisma.user.findMany({
      where: { isActive: true, companyId: { not: null } },
      select: { id: true, companyId: true },
    });
    const resultado = { personas: 0, creadas: 0, sinCandidatos: 0, yaTenian: 0, errores: 0 };
    for (const u of usuarios) {
      const companyId = u.companyId as number;
      const asignados = await this.prisma.salesOpportunity.count({
        where: { companyId, assignedUserId: u.id, closedAt: null, outcome: null },
      });
      const conAccion = asignados
        ? 0
        : await this.prisma.salesClient.count({ where: { companyId, assignedUserId: u.id, nextActionDate: { not: null } } });
      // Quien solo tiene ventas ganadas también puede recibir ideas de prospección nueva.
      const ganadas = asignados
        ? 0
        : await this.prisma.salesOpportunity.count({ where: { companyId, assignedUserId: u.id, outcome: 'GANADA' } });
      if (!asignados && !conAccion && !ganadas) continue;
      resultado.personas += 1;
      if (opciones.dryRun) continue;
      try {
        const r = await this.generarParaUsuario(companyId, u.id);
        if ((r as { yaExistia?: boolean }).yaExistia) resultado.yaTenian += 1;
        else if ((r as { sinCandidatos?: boolean }).sinCandidatos) resultado.sinCandidatos += 1;
        else resultado.creadas += (r as { creadas: number }).creadas;
      } catch (err) {
        resultado.errores += 1;
        this.logger.warn(`Planificador (cron) usuario ${u.id}: ${(err as Error).message}`);
      }
    }
    return { dryRun: !!opciones.dryRun, ...resultado };
  }
}
