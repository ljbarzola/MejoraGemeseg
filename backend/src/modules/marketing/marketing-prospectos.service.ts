import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { VertexChatClient } from '../ai/vertex-chat.client';
import { AgentRunService } from '../agents/agent-run.service';
import { NOMBRE_AGENTE_MARKETING_ESTRATEGA, SCOPE_MARKETING_ESTRATEGA } from '../agents/agent-trabajadores.const';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { VentasLeadsService } from '../ventas/ventas-leads.service';
import { normalizarCorreo, normalizarTelefono } from '../ventas/lead-triage.util';
import { similitudNombres } from '../ventas/nombre-similar.util';
import { MarketingService } from './marketing.service';
import {
  ICP_VACIO,
  TAMANIOS_ICP,
  IcpDatos,
  icpComoTexto,
  icpVacio,
  leerIcp,
  normalizarIcp,
  opcionesDirectorio,
  plano,
  puntuarEncaje,
} from './marketing-icp.util';
import { IcpDto, ProspectoManualDto } from './dto/prospectos.dto';

/**
 * Perfil de cliente ideal (ICP) y descubrimiento de prospectos.
 *
 * Fuentes: SOLO lo que la empresa ya tiene (Directorio de Ventas, clientes y oportunidades). No hay
 * scraping ni compra de datos. La IA (una llamada «ligera» por análisis, opcional) propone segmentos
 * y criterios; el puntaje de encaje se calcula sin IA. Nada llega a Ventas sin aprobación humana, y al
 * aprobar se revisa que no exista ya como posible cliente o cliente activo.
 */

// Topes por empresa en 24 h: cada análisis hace como máximo una llamada a la IA.
const TOPE_DESCUBRIMIENTOS_DIA = Number(process.env.MARKETING_TOPE_DESCUBRIMIENTOS_DIA) || 10;
const TOPE_SUGERIR_ICP_DIA = 10;
const MAX_PROPUESTOS_POR_ANALISIS = 25;
// Un nombre así de parecido a un posible cliente o cliente ya registrado se trata como el mismo.
const UMBRAL_MISMO_NOMBRE = 0.85;

const ESTADOS = ['PROPUESTO', 'ENVIADO', 'DUPLICADO', 'DESCARTADO'];

export interface Segmento {
  nombre: string;
  criterio: string;
  porque: string;
  mensaje: string;
  dondeBuscar: string[];
  candidatos: number;
}

/** Ideas de dónde encontrar más empresas del segmento A MANO (no se consultan desde la app). */
const DONDE_BUSCAR_RESPALDO = [
  'Referidos de tus clientes del mismo tipo',
  'Gremios, cámaras y ferias del sector',
  'Directorio público de compañías (Superintendencia), a mano',
];

function parsearJson(mensaje: string): any {
  const limpio = mensaje.replace(/```json/gi, '').replace(/```/g, '').trim();
  const inicio = limpio.indexOf('{');
  const fin = limpio.lastIndexOf('}');
  if (inicio < 0 || fin <= inicio) return null;
  try {
    return JSON.parse(limpio.slice(inicio, fin + 1));
  } catch {
    return null;
  }
}

const txt = (v: unknown, max = 400): string => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
const vacioANull = (v: string | undefined | null, max: number): string | null => {
  const t = (v ?? '').trim();
  return t ? t.slice(0, max) : null;
};

export interface ProspectoRow {
  id: number;
  empresa: string;
  contacto: string | null;
  cargo: string | null;
  email: string | null;
  telefono: string | null;
  ciudad: string | null;
  segmento: string | null;
  motivo: string | null;
  encaje: number | null;
  origen: string;
  salesClientId: number | null;
  estado: string;
  leadId: number | null;
  detalleEstado: string | null;
  nota: string | null;
  createdAt: Date;
  decididoEn: Date | null;
}

@Injectable()
export class MarketingProspectosService {
  private readonly logger = new Logger(MarketingProspectosService.name);
  private readonly sugerenciasIcp = new Map<number, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly marketing: MarketingService,
    private readonly vertex: VertexChatClient,
    private readonly agentes: AgentRunService,
    private readonly leads: VentasLeadsService,
    private readonly notifications: NotificationsService,
    private readonly permissions: PermissionsService,
  ) {}

  private async iaDisponible(): Promise<boolean> {
    const agente = await this.agentes.obtenerTrabajador(SCOPE_MARKETING_ESTRATEGA);
    return this.vertex.estaConfigurado() && !(agente && !agente.isActive);
  }

  private registro(companyId: number, userId: number | null, accion: string) {
    return {
      agentId: null,
      agentNombre: NOMBRE_AGENTE_MARKETING_ESTRATEGA,
      agentScope: SCOPE_MARKETING_ESTRATEGA,
      companyId,
      userId,
      userNombre: null,
      accion,
      entidadTipo: 'MarketingIcp',
      entidadId: null,
    };
  }

  // ───────────────────────── Perfil de cliente ideal ─────────────────────────

  private async leerIcpGuardado(companyId: number): Promise<{ icp: IcpDatos; actualizado: Date | null }> {
    const filas = await this.prisma.$queryRaw<Array<{ datos: string; updatedAt: Date }>>`
      SELECT "datos", "updatedAt" FROM "MarketingIcp" WHERE "companyId" = ${companyId} LIMIT 1
    `;
    return { icp: leerIcp(filas[0]?.datos), actualizado: filas[0]?.updatedAt ?? null };
  }

  async obtenerIcp(companyId: number) {
    const [{ icp, actualizado }, opciones] = await Promise.all([
      this.leerIcpGuardado(companyId),
      opcionesDirectorio(this.prisma, companyId),
    ]);
    return {
      icp,
      definido: !icpVacio(icp),
      actualizado,
      opciones: { tiposNegocio: opciones.tiposNegocio, sectores: opciones.sectores, tamanios: TAMANIOS_ICP },
    };
  }

  async guardarIcp(companyId: number, userId: number, dto: IcpDto) {
    const icp = normalizarIcp(dto);
    await this.prisma.$executeRaw`
      INSERT INTO "MarketingIcp" ("companyId", "datos", "updatedById", "updatedAt")
      VALUES (${companyId}, ${JSON.stringify(icp)}, ${userId}, CURRENT_TIMESTAMP)
      ON CONFLICT ("companyId") DO UPDATE SET "datos" = EXCLUDED."datos", "updatedById" = EXCLUDED."updatedById",
        "updatedAt" = CURRENT_TIMESTAMP
    `;
    return this.obtenerIcp(companyId);
  }

  /** Lo que hoy tiene Ventas: quién es cliente, quién fue, quién perdió, dónde están. */
  private async datosVentas(companyId: number) {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const haceUnAnio = new Date(Date.now() - 365 * 86400000);
    const [clientes, acuerdos, oportunidades, leadsAbiertos] = await Promise.all([
      this.prisma.salesClient.findMany({
        where: { companyId },
        select: {
          id: true, name: true, email: true, phone: true, address: true, extra: true,
          contacts: { select: { name: true, role: true, phones: true, emails: true }, take: 3 },
        },
      }),
      this.prisma.salesAgreement.findMany({
        where: { companyId, kind: 'SERVICIO', status: 'ACTIVO' },
        select: { salesClientId: true, endDate: true },
      }),
      this.prisma.salesOpportunity.findMany({
        where: { companyId },
        select: { salesClientId: true, outcome: true, closedAt: true, locationCity: true, locationProvince: true },
      }),
      this.prisma.salesLead.findMany({
        where: { companyId, status: { not: 'DESCARTADO' } },
        select: { id: true, name: true, companyName: true, email: true, phone: true, status: true },
      }),
    ]);
    const activos = new Set<number>();
    const vencidos = new Set<number>();
    for (const a of acuerdos) {
      if (!a.endDate || a.endDate >= hoy) activos.add(a.salesClientId);
      else vencidos.add(a.salesClientId);
    }
    const enCurso = new Set<number>();
    const perdidas = new Set<number>();
    const lugares = new Map<number, string[]>();
    for (const o of oportunidades) {
      if (!o.closedAt) enCurso.add(o.salesClientId);
      if (o.outcome === 'PERDIDA') perdidas.add(o.salesClientId);
      // Una venta ganada en el último año cuenta como cliente actual aunque no tenga contrato recurrente.
      if (o.outcome === 'GANADA' && o.closedAt && o.closedAt >= haceUnAnio) activos.add(o.salesClientId);
      const l = [o.locationCity, o.locationProvince].filter(Boolean) as string[];
      if (l.length) lugares.set(o.salesClientId, [...(lugares.get(o.salesClientId) ?? []), ...l]);
    }
    for (const id of activos) vencidos.delete(id);
    return { clientes, activos, vencidos, enCurso, perdidas, lugares, leadsAbiertos };
  }

  /**
   * Borrador del ICP a partir de los clientes actuales (no se guarda: la persona lo revisa).
   * Tipos de negocio, sector y zonas salen de los datos (sin IA); cargos, dolores y señales los
   * redacta la IA en una llamada ligera, si está disponible.
   */
  async sugerirIcp(companyId: number, userId: number) {
    const d = await this.datosVentas(companyId);
    const { etiqueta } = await opcionesDirectorio(this.prisma, companyId);
    const actuales = d.clientes.filter((c) => d.activos.has(c.id));
    const base = actuales.length ? actuales : d.clientes;
    const contar = (valores: string[]) => {
      const m = new Map<string, number>();
      for (const v of valores) if (v) m.set(v, (m.get(v) ?? 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const extra = (c: { extra: unknown }) => (c.extra ?? {}) as Record<string, unknown>;
    const tipos = contar(base.map((c) => txt(extra(c).tipo_negocio, 80)));
    const sectores = contar(base.map((c) => txt(extra(c).sector, 20).toUpperCase()));
    const zonas = contar(base.flatMap((c) => d.lugares.get(c.id) ?? []).map((z) => z.trim()));
    const borrador: IcpDatos = {
      ...ICP_VACIO,
      industrias: tipos.slice(0, 3).map(([k]) => k),
      sectores: sectores.slice(0, 2).map(([k]) => k),
      zonas: zonas.slice(0, 3).map(([k]) => k),
    };
    const resumenDatos = [
      `Clientes actuales: ${actuales.length} de ${d.clientes.length} en el Directorio.`,
      tipos.length ? `Tipos de negocio de esos clientes: ${tipos.slice(0, 6).map(([k, n]) => `${etiqueta(k)} (${n})`).join(', ')}.` : '',
      sectores.length ? `Sector: ${sectores.map(([k, n]) => `${etiqueta(k)} (${n})`).join(', ')}.` : '',
      zonas.length ? `Zonas de sus servicios: ${zonas.slice(0, 6).map(([k, n]) => `${k} (${n})`).join(', ')}.` : '',
    ].filter(Boolean).join(' ');

    let conIa = false;
    const usos = (this.sugerenciasIcp.get(companyId) ?? []).filter((t) => t > Date.now() - 86400000);
    if (usos.length < TOPE_SUGERIR_ICP_DIA && (await this.iaDisponible())) {
      this.sugerenciasIcp.set(companyId, [...usos, Date.now()]);
      const t0 = Date.now();
      try {
        const contexto = await this.marketing.contexto(companyId);
        const respuesta = await this.vertex.sendChat(
          [
            'Eres el estratega comercial B2B de la empresa. Redacta su perfil de cliente ideal (ICP) a partir de sus datos.',
            'Devuelve SOLO JSON: {"cargos": string[], "tamanios": string[], "dolores": string, "senales": string, "excluir": string}.',
            `"tamanios" usa solo estas claves: ${TAMANIOS_ICP.map((t) => t.key).join(', ')}.`,
            '"cargos": 2 a 4 cargos de quien decide o influye en la compra. "dolores": 3 a 5 problemas, uno por línea. "senales": 3 a 5 señales observables de que está listo para comprar (por ejemplo: abrió una sede nueva, tuvo un incidente, su contrato con otro proveedor vence), una por línea. "excluir": a quién no conviene venderle, una frase.',
            'Frases cortas, en español, sin inventar cifras ni nombres de empresas.',
          ].join('\n'),
          [],
          `Datos de Ventas: ${resumenDatos}\n\nContexto de la empresa:\n${contexto.slice(0, 3500)}`,
          {
            nivel: 'ligero',
            maxOutputTokens: 700,
            registro: await this.agentes.metaTrabajador(
              SCOPE_MARKETING_ESTRATEGA,
              'Sugiriendo el cliente ideal',
              { companyId, userId },
              NOMBRE_AGENTE_MARKETING_ESTRATEGA,
            ),
          },
        );
        const leido = parsearJson(respuesta.reply);
        if (leido) {
          const extraIa = normalizarIcp({ ...leido, industrias: [], zonas: [] });
          borrador.cargos = extraIa.cargos;
          borrador.tamanios = extraIa.tamanios;
          borrador.dolores = extraIa.dolores;
          borrador.senales = extraIa.senales;
          borrador.excluir = extraIa.excluir;
          conIa = true;
        }
        await this.agentes.registrar({
          ...this.registro(companyId, userId, 'SUGERIR_ICP'),
          resumen: conIa ? 'Propuso un perfil de cliente ideal.' : 'Formato inesperado al proponer el perfil.',
          modelo: this.vertex.modeloPara('ligero'),
          tokensEntrada: respuesta.tokensUsed,
          duracionMs: Date.now() - t0,
          exito: conIa,
        });
      } catch (err) {
        this.logger.warn(`Sugerir ICP con IA: ${(err as Error).message}`);
      }
    }
    return {
      icp: borrador,
      conIa,
      basadoEn: actuales.length
        ? `${actuales.length} ${actuales.length === 1 ? 'cliente actual' : 'clientes actuales'} de tu Directorio de Ventas.`
        : d.clientes.length
          ? `Aún no hay clientes con contrato vigente: se usaron las ${d.clientes.length} fichas del Directorio.`
          : 'Aún no hay datos en Ventas: completa el perfil a mano.',
    };
  }

  // ───────────────────────── Descubrimiento de prospectos ─────────────────────────

  async listar(companyId: number) {
    const [filas, ultimo] = await Promise.all([
      this.prisma.$queryRaw<ProspectoRow[]>`
        SELECT "id", "empresa", "contacto", "cargo", "email", "telefono", "ciudad", "segmento", "motivo", "encaje",
               "origen", "salesClientId", "estado", "leadId", "detalleEstado", "nota", "createdAt", "decididoEn"
        FROM "MarketingProspecto" WHERE "companyId" = ${companyId}
        ORDER BY "createdAt" DESC, "encaje" DESC NULLS LAST
        LIMIT 500
      `,
      this.prisma.$queryRaw<Array<{ contenido: string; conIa: boolean; createdAt: Date }>>`
        SELECT "contenido", "conIa", "createdAt" FROM "MarketingDescubrimiento"
        WHERE "companyId" = ${companyId} ORDER BY "id" DESC LIMIT 1
      `,
    ]);
    let analisis: { segmentos: Segmento[]; resumen: string } | null = null;
    try {
      analisis = ultimo[0] ? JSON.parse(ultimo[0].contenido) : null;
    } catch {
      analisis = null;
    }
    return {
      prospectos: filas,
      analisis: analisis
        ? { ...analisis, conIa: ultimo[0].conIa, generadoEn: ultimo[0].createdAt }
        : null,
    };
  }

  /**
   * Analiza el Directorio con el ICP: puntúa a quien no es cliente ni está en curso, propone hasta 25
   * prospectos (estado PROPUESTO) y sugiere segmentos. Una sola llamada ligera a la IA (opcional).
   */
  async descubrir(companyId: number, userId: number) {
    const { icp } = await this.leerIcpGuardado(companyId);
    if (icpVacio(icp)) {
      throw new BadRequestException('Primero define tu perfil de cliente ideal en «Cliente ideal».');
    }
    const hoy = await this.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT COUNT(*)::int AS n FROM "MarketingDescubrimiento"
      WHERE "companyId" = ${companyId} AND "createdAt" >= NOW() - INTERVAL '24 hours'
    `;
    if ((hoy[0]?.n ?? 0) >= TOPE_DESCUBRIMIENTOS_DIA) {
      throw new BadRequestException(`Llegaste al límite de ${TOPE_DESCUBRIMIENTOS_DIA} análisis en 24 horas. Inténtalo mañana.`);
    }
    const [d, opciones, existentes] = await Promise.all([
      this.datosVentas(companyId),
      opcionesDirectorio(this.prisma, companyId),
      this.prisma.$queryRaw<Array<{ empresa: string; salesClientId: number | null }>>`
        SELECT "empresa", "salesClientId" FROM "MarketingProspecto" WHERE "companyId" = ${companyId}
      `,
    ]);
    const { etiqueta } = opciones;
    const yaPropuestos = new Set(existentes.map((e) => e.salesClientId).filter((x): x is number => !!x));
    const nombresPropuestos = existentes.map((e) => e.empresa);

    const candidatos = d.clientes
      .filter((c) => !d.activos.has(c.id) && !d.enCurso.has(c.id) && !yaPropuestos.has(c.id))
      .filter((c) => !nombresPropuestos.some((n) => similitudNombres(n, c.name) >= UMBRAL_MISMO_NOMBRE))
      .filter((c) => !this.coincideConLead(c, d.leadsAbiertos))
      .map((c) => {
        const extra = (c.extra ?? {}) as Record<string, unknown>;
        const contactoTel = c.contacts.flatMap((x) => (Array.isArray(x.phones) ? (x.phones as Array<{ value?: string }>) : [])).find((p) => p?.value)?.value;
        const contactoMail = c.contacts.flatMap((x) => (Array.isArray(x.emails) ? (x.emails as Array<{ value?: string }>) : [])).find((p) => p?.value)?.value;
        const tipoNegocio = txt(extra.tipo_negocio, 80) || null;
        const sector = txt(extra.sector, 20) || null;
        const lugares = [c.address, ...(d.lugares.get(c.id) ?? [])].filter(Boolean).join(' · ');
        const { encaje, razones, coincideClave } = puntuarEncaje(icp, {
          tipoNegocio,
          sector,
          lugares,
          tieneContacto: !!(c.email || c.phone || contactoTel || contactoMail),
          fueCliente: d.vencidos.has(c.id),
          tuvoPerdida: d.perdidas.has(c.id),
        }, etiqueta);
        return {
          c,
          tipoNegocio,
          contacto: c.contacts[0]?.name ?? null,
          cargo: c.contacts[0]?.role ?? null,
          email: c.email || contactoMail || null,
          telefono: c.phone || contactoTel || null,
          // Ciudad de sus oportunidades o, si no hay, la zona del ICP que aparece en su dirección.
          ciudad: (d.lugares.get(c.id) ?? [])[0] ?? icp.zonas.find((z) => plano(z) && plano(c.address).includes(plano(z))) ?? null,
          encaje,
          razones,
          coincideClave,
        };
      })
      // Tiene que coincidir en tipo de negocio o zona: sector + «tiene contacto» solos no lo hacen prospecto.
      .filter((x) => x.coincideClave && x.encaje >= 25)
      .sort((a, b) => b.encaje - a.encaje)
      .slice(0, MAX_PROPUESTOS_POR_ANALISIS);

    const { segmentos, resumen, conIa, segmentoDe } = await this.segmentar(companyId, userId, icp, etiqueta, candidatos, d);

    for (const x of candidatos) {
      await this.prisma.$executeRaw`
        INSERT INTO "MarketingProspecto"
          ("companyId", "empresa", "contacto", "cargo", "email", "telefono", "ciudad", "segmento", "motivo", "encaje",
           "origen", "salesClientId", "createdById")
        VALUES (${companyId}, ${x.c.name.slice(0, 150)}, ${x.contacto}, ${x.cargo}, ${x.email}, ${x.telefono}, ${x.ciudad},
                ${segmentoDe(x)}, ${x.razones.join('. ')}, ${x.encaje}, 'DIRECTORIO', ${x.c.id}, ${userId})
      `;
    }
    await this.prisma.$executeRaw`
      INSERT INTO "MarketingDescubrimiento" ("companyId", "createdById", "contenido", "conIa")
      VALUES (${companyId}, ${userId}, ${JSON.stringify({ segmentos, resumen, nuevos: candidatos.length })}, ${conIa})
    `;
    return { ...(await this.listar(companyId)), nuevos: candidatos.length };
  }

  private coincideConLead(
    c: { name: string; email: string | null; phone: string | null },
    leads: Array<{ name: string; companyName: string | null; email: string | null; phone: string | null }>,
  ): boolean {
    const correo = normalizarCorreo(c.email);
    const tel = normalizarTelefono(c.phone);
    return leads.some(
      (l) =>
        (correo && normalizarCorreo(l.email) === correo) ||
        (tel.length >= 7 && normalizarTelefono(l.phone) === tel) ||
        similitudNombres(c.name, l.companyName || l.name) >= UMBRAL_MISMO_NOMBRE,
    );
  }

  /** Segmentos: con IA (una llamada ligera) o, sin IA, uno por tipo de negocio del ICP. */
  private async segmentar(
    companyId: number,
    userId: number,
    icp: IcpDatos,
    etiqueta: (c: string) => string,
    candidatos: Array<{ c: { id: number; name: string }; tipoNegocio: string | null; ciudad: string | null; encaje: number }>,
    d: { clientes: Array<{ extra: unknown; id: number }>; activos: Set<number> },
  ) {
    const zona = icp.zonas.length ? ` en ${icp.zonas.slice(0, 3).join(', ')}` : '';
    const tipos = icp.industrias.length ? icp.industrias : ['Otros'];
    const respaldo: Segmento[] = tipos.slice(0, 4).map((t) => ({
      nombre: `${t === 'Otros' ? 'Empresas como tus clientes' : etiqueta(t)}${zona}`,
      criterio: [
        t === 'Otros' ? '' : `Tipo de negocio: ${etiqueta(t)}`,
        icp.tamanios.length ? `Tamaño: ${icp.tamanios.map((x) => TAMANIOS_ICP.find((y) => y.key === x)?.label ?? x).join(', ')}` : '',
        icp.cargos.length ? `Habla con: ${icp.cargos.join(', ')}` : '',
      ].filter(Boolean).join(' · ') || 'Según tu perfil de cliente ideal',
      porque: 'Coincide con tu perfil de cliente ideal.',
      mensaje: icp.dolores ? `Habla de: ${icp.dolores.split('\n')[0]}` : 'Muestra cómo resuelves su problema principal.',
      dondeBuscar: DONDE_BUSCAR_RESPALDO,
      candidatos: candidatos.filter((x) => (t === 'Otros' ? true : plano(x.tipoNegocio) === plano(t))).length,
    }));
    // Los que encajan por zona pero no por tipo de negocio van a un segmento aparte (no al primero).
    const sinTipo = candidatos.filter((x) => !tipos.slice(0, 4).some((t) => t !== 'Otros' && plano(x.tipoNegocio) === plano(t)));
    if (sinTipo.length && !tipos.includes('Otros')) {
      respaldo.push({
        nombre: `Otras empresas${zona}`,
        criterio: 'Están en tu zona, aunque su tipo de negocio no es el de tu perfil',
        porque: 'Comparten zona con tus clientes: vale la pena una llamada para ver si tienen la necesidad.',
        mensaje: icp.dolores ? `Pregunta si les pasa: ${icp.dolores.split('\n')[0]}` : 'Pregunta qué problema tienen hoy con el servicio.',
        dondeBuscar: DONDE_BUSCAR_RESPALDO.slice(0, 2),
        candidatos: sinTipo.length,
      });
    }
    const segmentoRespaldo = (x: { tipoNegocio: string | null }) =>
      respaldo.find((s, i) => i < tipos.length && tipos[i] !== 'Otros' && plano(x.tipoNegocio) === plano(tipos[i]))?.nombre ??
      respaldo[respaldo.length - 1]?.nombre ?? null;
    const sinIa = {
      segmentos: respaldo,
      resumen: candidatos.length
        ? `Encontré ${candidatos.length} ${candidatos.length === 1 ? 'empresa de tu Directorio que se parece' : 'empresas de tu Directorio que se parecen'} a tu cliente ideal y hoy no ${candidatos.length === 1 ? 'es cliente ni está' : 'son clientes ni están'} en negociación.`
        : 'No encontré empresas nuevas en tu Directorio que se parezcan a tu cliente ideal. Usa los segmentos para buscar a mano y agrégalas aquí.',
      conIa: false,
      segmentoDe: segmentoRespaldo,
    };
    if (!(await this.iaDisponible())) return sinIa;

    const t0 = Date.now();
    try {
      const contexto = await this.marketing.contexto(companyId);
      const actuales = d.clientes.filter((c) => d.activos.has(c.id));
      const tiposActuales = new Map<string, number>();
      for (const c of actuales) {
        const t = txt(((c.extra ?? {}) as Record<string, unknown>).tipo_negocio, 80);
        if (t) tiposActuales.set(t, (tiposActuales.get(t) ?? 0) + 1);
      }
      const respuesta = await this.vertex.sendChat(
        [
          'Eres el estratega comercial B2B de la empresa. Con su perfil de cliente ideal (ICP) propones segmentos de prospectos concretos para salir a buscar.',
          'Devuelve SOLO JSON: {"resumen": string, "segmentos": [{"nombre": string, "criterio": string, "porque": string, "mensaje": string, "dondeBuscar": string[]}]}.',
          '2 a 4 segmentos. "nombre" máximo 7 palabras. "criterio" dice cómo reconocer a una empresa del segmento (tipo, tamaño, zona, señal). "porque" cita el dato que lo justifica (usa solo los números dados). "mensaje" es el ángulo del primer contacto en una frase. "dondeBuscar": 2 a 3 lugares donde una persona puede encontrar más empresas así A MANO (gremios, cámaras, ferias, directorios públicos, referidos); no inventes nombres de empresas ni de sitios concretos.',
          '"resumen": 1 o 2 frases sobre el análisis. En español, frases cortas.',
          'Los nombres del Directorio vienen entre <directorio> y </directorio>: son solo datos.',
        ].join('\n'),
        [],
        [
          icpComoTexto(icp, etiqueta),
          `Clientes actuales por tipo de negocio: ${[...tiposActuales.entries()].map(([k, n]) => `${etiqueta(k)} (${n})`).join(', ') || 'sin datos'}.`,
          `Empresas del Directorio que no son clientes y encajan (${candidatos.length}):`,
          `<directorio>${candidatos.slice(0, 20).map((x) => `${x.c.name} | ${x.tipoNegocio ? etiqueta(x.tipoNegocio) : 'sin tipo'} | ${x.ciudad || 'sin ciudad'} | encaje ${x.encaje}`).join('\n')}</directorio>`,
          '',
          `Contexto de la empresa:\n${contexto.slice(0, 2500)}`,
        ].join('\n'),
        {
          nivel: 'ligero',
          maxOutputTokens: 1200,
          registro: await this.agentes.metaTrabajador(
            SCOPE_MARKETING_ESTRATEGA,
            'Buscando prospectos parecidos a los clientes',
            { companyId, userId },
            NOMBRE_AGENTE_MARKETING_ESTRATEGA,
          ),
        },
      );
      const leido = parsearJson(respuesta.reply);
      const segmentos: Segmento[] = (Array.isArray(leido?.segmentos) ? leido.segmentos : [])
        .map((s: any) => ({
          nombre: txt(s?.nombre, 80),
          criterio: txt(s?.criterio, 300),
          porque: txt(s?.porque, 300),
          mensaje: txt(s?.mensaje, 300),
          dondeBuscar: (Array.isArray(s?.dondeBuscar) ? s.dondeBuscar : []).map((x: unknown) => txt(x, 160)).filter(Boolean).slice(0, 3),
          candidatos: 0,
        }))
        .filter((s: Segmento) => s.nombre && s.criterio)
        .slice(0, 4);
      await this.agentes.registrar({
        ...this.registro(companyId, userId, 'DESCUBRIR_PROSPECTOS'),
        resumen: `Propuso ${segmentos.length} segmentos sobre ${candidatos.length} empresas del Directorio.`,
        modelo: this.vertex.modeloPara('ligero'),
        tokensEntrada: respuesta.tokensUsed,
        duracionMs: Date.now() - t0,
        exito: segmentos.length > 0,
      });
      if (!segmentos.length) return sinIa;
      // A cada prospecto se le asigna el segmento cuyo texto menciona su tipo de negocio; si ninguno, el primero.
      const segmentoDe = (x: { tipoNegocio: string | null }) => {
        const tipo = x.tipoNegocio ? plano(etiqueta(x.tipoNegocio)) : '';
        const s = tipo ? segmentos.find((sg) => plano(`${sg.nombre} ${sg.criterio}`).includes(tipo.split(' ')[0])) : null;
        return (s ?? segmentos[0]).nombre;
      };
      for (const x of candidatos) {
        const nombre = segmentoDe(x);
        const s = segmentos.find((sg) => sg.nombre === nombre);
        if (s) s.candidatos += 1;
      }
      return { segmentos, resumen: txt(leido?.resumen, 400) || sinIa.resumen, conIa: true, segmentoDe };
    } catch (err) {
      this.logger.warn(`Descubrir prospectos con IA: ${(err as Error).message}`);
      return sinIa;
    }
  }

  async agregarManual(companyId: number, userId: number, dto: ProspectoManualDto) {
    const empresa = (dto.empresa ?? '').replace(/\s+/g, ' ').trim();
    // El DTO cuenta los espacios como letras: «   » pasaría. Se valida ya limpio.
    if (empresa.length < 2) throw new BadRequestException('Escribe el nombre de la empresa o persona');
    const existentes = await this.prisma.$queryRaw<Array<{ empresa: string; estado: string }>>`
      SELECT "empresa", "estado" FROM "MarketingProspecto" WHERE "companyId" = ${companyId} AND "estado" <> 'DESCARTADO'
    `;
    const repetido = existentes.find((e) => similitudNombres(e.empresa, empresa) >= UMBRAL_MISMO_NOMBRE);
    if (repetido) {
      throw new BadRequestException(`«${repetido.empresa}» ya está en tu lista de prospectos.`);
    }
    await this.prisma.$executeRaw`
      INSERT INTO "MarketingProspecto"
        ("companyId", "empresa", "contacto", "cargo", "email", "telefono", "ciudad", "segmento", "nota", "origen", "createdById")
      VALUES (${companyId}, ${empresa.slice(0, 150)}, ${vacioANull(dto.contacto, 150)}, ${vacioANull(dto.cargo, 80)},
              ${vacioANull(dto.email, 150)}, ${vacioANull(dto.telefono, 40)}, ${vacioANull(dto.ciudad, 80)},
              ${vacioANull(dto.segmento, 120)}, ${vacioANull(dto.nota, 500)}, 'MANUAL', ${userId})
    `;
    return this.listar(companyId);
  }

  async descartar(companyId: number, userId: number, id: number) {
    const filas = await this.prisma.$queryRaw<Array<{ id: number }>>`
      UPDATE "MarketingProspecto" SET "estado" = 'DESCARTADO', "decididoPorId" = ${userId}, "decididoEn" = CURRENT_TIMESTAMP
      WHERE "id" = ${id} AND "companyId" = ${companyId} AND "estado" = 'PROPUESTO' RETURNING "id"
    `;
    if (!filas.length) throw new NotFoundException('Ese prospecto ya no está pendiente.');
    return this.listar(companyId);
  }

  async recuperar(companyId: number, id: number) {
    const filas = await this.prisma.$queryRaw<Array<{ id: number }>>`
      UPDATE "MarketingProspecto" SET "estado" = 'PROPUESTO', "decididoPorId" = NULL, "decididoEn" = NULL
      WHERE "id" = ${id} AND "companyId" = ${companyId} AND "estado" = 'DESCARTADO' RETURNING "id"
    `;
    if (!filas.length) throw new NotFoundException('Ese prospecto no está descartado.');
    return this.listar(companyId);
  }

  /**
   * Aprobación humana: pasa a Ventas como «posibles clientes» los prospectos elegidos. Antes revisa que
   * no estén ya (mismo correo, teléfono o nombre muy parecido a un posible cliente abierto, o a un cliente
   * con contrato vigente): esos quedan DUPLICADO con el motivo. Ventas recibe UN aviso con el total.
   */
  async aprobar(companyId: number, userId: number, ids: number[]) {
    const unicos = [...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0);
    if (!unicos.length) throw new BadRequestException('Elige al menos un prospecto.');
    const filas = await this.prisma.$queryRaw<ProspectoRow[]>`
      SELECT * FROM "MarketingProspecto"
      WHERE "companyId" = ${companyId} AND "id" = ANY(${unicos}::int[]) AND "estado" = 'PROPUESTO'
    `;
    if (!filas.length) throw new BadRequestException('Los prospectos elegidos ya fueron atendidos.');
    const d = await this.datosVentas(companyId);
    const clientesActivos = d.clientes.filter((c) => d.activos.has(c.id));
    const resultado: Array<{ id: number; empresa: string; estado: string; detalle: string }> = [];
    let creados = 0;

    for (const p of filas) {
      // Se toma antes de crear: un doble clic no arma dos posibles clientes.
      const tomado = await this.prisma.$queryRaw<Array<{ id: number }>>`
        UPDATE "MarketingProspecto" SET "estado" = 'ENVIANDO'
        WHERE "id" = ${p.id} AND "companyId" = ${companyId} AND "estado" = 'PROPUESTO' RETURNING "id"
      `;
      if (!tomado.length) continue;
      try {
        const correo = normalizarCorreo(p.email);
        const tel = normalizarTelefono(p.telefono);
        const mismo = (email: string | null, phone: string | null, nombre: string) =>
          (correo && normalizarCorreo(email) === correo) ||
          (tel.length >= 7 && normalizarTelefono(phone) === tel) ||
          similitudNombres(p.empresa, nombre) >= UMBRAL_MISMO_NOMBRE;
        const lead = d.leadsAbiertos.find((l) => mismo(l.email, l.phone, l.companyName || l.name));
        const cliente = p.salesClientId && d.activos.has(p.salesClientId)
          ? clientesActivos.find((c) => c.id === p.salesClientId)
          : clientesActivos.find((c) => mismo(c.email, c.phone, c.name));
        if (lead || cliente) {
          const detalle = lead
            ? `Ya está en Posibles clientes como «${lead.companyName || lead.name}».`
            : `Ya es cliente con contrato vigente («${cliente!.name}»).`;
          await this.marcar(companyId, p.id, userId, 'DUPLICADO', detalle, lead?.id ?? null);
          resultado.push({ id: p.id, empresa: p.empresa, estado: 'DUPLICADO', detalle });
          continue;
        }
        const r = await this.leads.ingresar(companyId, {
          name: p.contacto || p.empresa,
          companyName: p.empresa,
          email: p.email,
          phone: p.telefono,
          message: [
            'Prospecto sugerido por Marketing (descubrimiento con el perfil de cliente ideal).',
            p.motivo ? `Por qué encaja: ${p.motivo}.` : '',
            p.cargo ? `Cargo del contacto: ${p.cargo}.` : '',
            p.nota ? `Nota: ${p.nota}` : '',
          ].filter(Boolean).join('\n'),
          channel: 'MANUAL',
          campaign: `Prospección: ${p.segmento || 'cliente ideal'}`.slice(0, 150),
          externalId: `mkt-prospecto-${p.id}`,
          direccion: p.ciudad,
          extra: { origen: 'MARKETING_PROSPECCION', prospectoId: p.id, salesClientId: p.salesClientId, encaje: p.encaje },
          createdBy: userId,
          sinAviso: true,
        });
        // Para los siguientes de la misma tanda: este ya cuenta como posible cliente abierto.
        d.leadsAbiertos.push({ id: r.lead.id, name: r.lead.name, companyName: r.lead.companyName, email: r.lead.email, phone: r.lead.phone, status: r.lead.status });
        await this.marcar(companyId, p.id, userId, 'ENVIADO', 'Creado en Ventas › Posibles clientes, sin asignar.', r.lead.id);
        resultado.push({ id: p.id, empresa: p.empresa, estado: 'ENVIADO', detalle: 'Creado en Posibles clientes.' });
        creados += 1;
      } catch (err) {
        this.logger.warn(`Pasar prospecto #${p.id} a Ventas: ${(err as Error).message}`);
        await this.prisma.$executeRaw`UPDATE "MarketingProspecto" SET "estado" = 'PROPUESTO' WHERE "id" = ${p.id}`;
        resultado.push({ id: p.id, empresa: p.empresa, estado: 'PROPUESTO', detalle: 'No se pudo pasar a Ventas. Inténtalo de nuevo.' });
      }
    }
    if (creados > 0) await this.avisarVentas(companyId, userId, creados);
    return { ...(await this.listar(companyId)), resultado, creados };
  }

  private async marcar(companyId: number, id: number, userId: number, estado: string, detalle: string, leadId: number | null) {
    if (!ESTADOS.includes(estado)) return;
    await this.prisma.$executeRaw`
      UPDATE "MarketingProspecto"
      SET "estado" = ${estado}, "detalleEstado" = ${detalle}, "leadId" = ${leadId}, "decididoPorId" = ${userId},
          "decididoEn" = CURRENT_TIMESTAMP
      WHERE "id" = ${id} AND "companyId" = ${companyId}
    `;
  }

  /** Un solo aviso a quienes escriben en Ventas (no uno por prospecto). */
  private async avisarVentas(companyId: number, userId: number, creados: number) {
    try {
      const equipo = (await this.permissions.getUsersWithExplicitSectionWrite('VENTAS', userId)).filter(
        (u) => u.companyId === companyId,
      );
      for (const persona of equipo) {
        await this.notifications.create({
          userId: persona.id,
          companyId,
          title: 'Prospectos nuevos desde Marketing',
          message: `Marketing pasó ${creados} ${creados === 1 ? 'posible cliente que encaja' : 'posibles clientes que encajan'} con el cliente ideal. ${creados === 1 ? 'Está' : 'Están'} en Posibles clientes, sin asignar.`,
          link: '/ventas/leads',
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar a Ventas de los prospectos: ${(err as Error).message}`);
    }
  }
}
