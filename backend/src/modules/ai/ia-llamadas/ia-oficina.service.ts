import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { esAgenteSinChat } from '../../agents/agent-trabajadores.const';
import { AREAS_OFICINA, areaDeScope } from './ia-llamadas.service';

// ───────────── Tipos del contrato con la pantalla (frontend) ─────────────

export type EstadoAgente = 'trabajando' | 'espera' | 'fallo' | 'libre';

export interface AgenteOficina {
  clave: string;
  nombre: string;
  area: string;
  tipo: 'CHAT' | 'TRABAJADOR' | 'FUNCION' | 'RUTINA';
  estado: EstadoAgente;
  haciendo: string | null;
  enCurso: number;
  desde: string | null;
  ultima: { inicio: string; accion: string; ok: boolean; error: string | null; duracionMs: number | null } | null;
  modelo: string | null;
  hoy: { llamadas: number; errores: number };
  mes: {
    llamadas: number;
    errores: number;
    tokensEntrada: number;
    tokensSalida: number;
    unidades: number;
    costoUsd: number | null;
  };
  esperando: { cantidad: number; texto: string; enlace: string } | null;
  enlaceDetalle: string | null;
}

export interface OficinaAgentes {
  generado: string;
  puedeVerContenido: boolean;
  puedeEditarPrecios: boolean;
  areas: string[];
  agentes: AgenteOficina[];
  resumen: {
    trabajando: number;
    esperando: number;
    fallaronHoy: number;
    costoMesUsd: number | null;
    modelosSinPrecio: string[];
  };
}

export interface PrecioModelo {
  modelo: string;
  entradaPorMillon: number | null;
  salidaPorMillon: number | null;
  porUnidad: number | null;
  actualizadoPor?: string | null;
  updatedAt?: string | null;
}

export interface UsuarioOficina {
  userId: number;
  role: string;
  companyId: number | null;
}

interface AccesoOficina {
  /** Abre las otras pestañas de Sistemas → Agentes (historial): solo con SISTEMAS o super admin. */
  puedeAbrirHistorial: boolean;
  puedeVer: boolean;
  puedeVerContenido: boolean;
  puedeEditarPrecios: boolean;
}

// Funciones de IA que no tienen fila en la tabla Agent: aparecen siempre en la oficina.
const FUNCIONES_FIJAS: { clave: string; nombre: string; area: string; tipo: 'FUNCION' | 'RUTINA' }[] = [
  { clave: 'whatsapp-bot', nombre: 'Bot de WhatsApp', area: 'Ventas', tipo: 'FUNCION' },
  { clave: 'whatsapp-medios', nombre: 'Lector de audios e imágenes de WhatsApp', area: 'Ventas', tipo: 'FUNCION' },
  { clave: 'cotizador-fichas', nombre: 'Agente de Fichas Comerciales', area: 'Ventas', tipo: 'FUNCION' },
  { clave: 'contabilidad-extractos', nombre: 'Lector de extractos bancarios', area: 'Contabilidad', tipo: 'FUNCION' },
  { clave: 'rrhh-reclutamiento', nombre: 'Reclutamiento con IA', area: 'RRHH', tipo: 'FUNCION' },
  { clave: 'rrhh-documentos', nombre: 'Lector de fechas de documentos', area: 'RRHH', tipo: 'FUNCION' },
  { clave: 'rrhh-importar-guardias', nombre: 'Importador de guardias desde Excel', area: 'RRHH', tipo: 'FUNCION' },
  { clave: 'marketing-asistente', nombre: 'Asistente de campañas', area: 'Marketing', tipo: 'FUNCION' },
  { clave: 'mejora-continua', nombre: 'Mejora continua', area: 'Sistemas', tipo: 'RUTINA' },
];

// Sección de permisos que enciende cada sala (Sistemas no se filtra: el Agente Gemeseg es de todos).
const SECCION_DE_AREA: Record<string, string[]> = {
  Ventas: ['VENTAS'],
  Operaciones: ['OPERACIONES'],
  Custodias: ['CUSTODIAS'],
  Cacao: ['CACAO'],
  RRHH: ['RRHH'],
  Contabilidad: ['CONTABILIDAD'],
  'Contratación pública': ['CONTRATACION_PUBLICA', 'OPERACIONES'],
  Marketing: ['MARKETING'],
};

const HORAS_ECUADOR_MS = 5 * 3600 * 1000;
const DIA_MS = 24 * 3600 * 1000;
const QUINCE_MIN_MS = 15 * 60 * 1000;
const MAX_PRECIOS = 200;

const iso = (ms: number) => new Date(ms).toISOString();

interface FilaClave {
  clave: string;
  nombre: string;
  area: string;
  hoyLlamadas: number;
  hoyErrores: number;
  mesLlamadas: number;
  mesErrores: number;
  enCurso: number;
  desde: Date | null;
}
interface FilaUso {
  clave: string;
  modelo: string | null;
  te: number;
  ts: number;
  un: number;
}
interface FilaUltima {
  clave: string;
  inicio: Date;
  accion: string;
  estado: string;
  error: string | null;
  duracionMs: number | null;
  modelo: string | null;
}
interface FilaEnCurso {
  clave: string;
  accion: string;
  modelo: string | null;
  inicio: Date;
}

/**
 * Lectura de la «Oficina de agentes»: arma, con consultas agregadas en SQL, el estado de cada agente o
 * función de IA de la empresa de quien mira (el super admin ve todas). El costo en dólares no se guarda:
 * se calcula aquí con los precios de ahora.
 */
@Injectable()
export class IaOficinaService {
  private readonly logger = new Logger(IaOficinaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermissionsService,
  ) {}

  // ───────────── Permisos ─────────────

  /**
   * La ven: quien tenga Sistemas (ver), el ADMIN de empresa, el MANAGER (Gerencia) y el super admin.
   * Contenido de conversaciones: solo con Sistemas (ver), ADMIN o super admin (el MANAGER ve cifras).
   * Precios: solo con Sistemas (escribir) o super admin.
   */
  async acceso(user: UsuarioOficina): Promise<AccesoOficina> {
    if (this.permisos.isSuperAdmin(user)) {
      return { puedeVer: true, puedeVerContenido: true, puedeEditarPrecios: true, puedeAbrirHistorial: true };
    }
    const sistemasVer = await this.permisos.hasSectionAccess(user, 'SISTEMAS', 'view');
    const sistemasEscribir = sistemasVer ? await this.permisos.hasSectionAccess(user, 'SISTEMAS', 'write') : false;
    const esAdmin = user.role === 'ADMIN';
    const esGerencia = user.role === 'MANAGER';
    return {
      puedeVer: sistemasVer || esAdmin || esGerencia,
      puedeVerContenido: sistemasVer || esAdmin,
      puedeEditarPrecios: sistemasEscribir,
      puedeAbrirHistorial: sistemasVer,
    };
  }

  async exigirAcceso(user: UsuarioOficina): Promise<AccesoOficina> {
    const a = await this.acceso(user);
    if (!a.puedeVer) throw new ForbiddenException('No tienes acceso a la Oficina de agentes');
    return a;
  }

  // ───────────── Oficina ─────────────

  async oficina(user: UsuarioOficina): Promise<OficinaAgentes> {
    const acceso = await this.exigirAcceso(user);
    const superAdmin = this.permisos.isSuperAdmin(user);
    const companyId = superAdmin ? null : user.companyId;
    const ahora = Date.now();
    const desde30 = iso(ahora - 30 * DIA_MS);
    const desde15 = iso(ahora - QUINCE_MIN_MS);
    const desde24h = ahora - DIA_MS;
    const inicioHoy = iso(Math.floor((ahora - HORAS_ECUADOR_MS) / DIA_MS) * DIA_MS + HORAS_ECUADOR_MS);
    const filtro = companyId === null ? Prisma.empty : Prisma.sql`AND "companyId" = ${companyId}`;
    // Una llamada «en curso» de hace más de 15 minutos se da por abandonada: cuenta como error.
    const esError = Prisma.sql`("estado" = 'ERROR' OR ("estado" = 'EN_CURSO' AND "inicio" < ${desde15}::timestamp))`;
    const vigente = Prisma.sql`("estado" = 'EN_CURSO' AND "inicio" >= ${desde15}::timestamp)`;

    const [claves, usos, ultimas, enCursoFilas, precios, seccionesActivas, esperas] = await Promise.all([
      this.prisma.$queryRaw<FilaClave[]>`
        SELECT "agenteClave" AS "clave", MAX("agenteNombre") AS "nombre", MAX("area") AS "area",
               (COUNT(*) FILTER (WHERE "inicio" >= ${inicioHoy}::timestamp))::int AS "hoyLlamadas",
               (COUNT(*) FILTER (WHERE "inicio" >= ${inicioHoy}::timestamp AND ${esError}))::int AS "hoyErrores",
               COUNT(*)::int AS "mesLlamadas",
               (COUNT(*) FILTER (WHERE ${esError}))::int AS "mesErrores",
               (COUNT(*) FILTER (WHERE ${vigente}))::int AS "enCurso",
               MIN("inicio") FILTER (WHERE ${vigente}) AS "desde"
          FROM "IaLlamada"
         WHERE "inicio" >= ${desde30}::timestamp ${filtro}
         GROUP BY "agenteClave"`,
      this.prisma.$queryRaw<FilaUso[]>`
        SELECT "agenteClave" AS "clave", "modelo",
               COALESCE(SUM("tokensEntrada"), 0)::float8 AS "te",
               COALESCE(SUM("tokensSalida"), 0)::float8 AS "ts",
               COALESCE(SUM("unidades"), 0)::float8 AS "un"
          FROM "IaLlamada"
         WHERE "inicio" >= ${desde30}::timestamp ${filtro}
         GROUP BY "agenteClave", "modelo"`,
      this.prisma.$queryRaw<FilaUltima[]>`
        SELECT DISTINCT ON ("agenteClave") "agenteClave" AS "clave", "inicio", "accion", "estado", "error", "duracionMs", "modelo"
          FROM "IaLlamada"
         WHERE "inicio" >= ${desde30}::timestamp ${filtro} AND NOT ${vigente}
         ORDER BY "agenteClave", "inicio" DESC, "id" DESC`,
      this.prisma.$queryRaw<FilaEnCurso[]>`
        SELECT "agenteClave" AS "clave", "accion", "modelo", "inicio"
          FROM "IaLlamada"
         WHERE ${vigente} ${filtro}
         ORDER BY "inicio" ASC
         LIMIT 1000`,
      this.leerPrecios(),
      companyId === null ? Promise.resolve(null) : this.seccionesActivas(companyId),
      this.esperas(companyId),
    ]);

    const porClave = new Map(claves.map((c) => [c.clave, c]));
    const usosPorClave = new Map<string, FilaUso[]>();
    for (const u of usos) {
      const l = usosPorClave.get(u.clave) ?? [];
      l.push(u);
      usosPorClave.set(u.clave, l);
    }
    const ultimaPorClave = new Map(ultimas.map((u) => [u.clave, u]));
    const enCursoPorClave = new Map<string, FilaEnCurso[]>();
    for (const f of enCursoFilas) {
      const l = enCursoPorClave.get(f.clave) ?? [];
      l.push(f);
      enCursoPorClave.set(f.clave, l);
    }

    const plantilla = await this.plantilla(companyId, seccionesActivas);
    // Cualquier clave vista en 30 días entra aunque no esté en la plantilla (agente apagado, función nueva…).
    for (const c of claves) {
      if (!plantilla.has(c.clave)) {
        plantilla.set(c.clave, {
          clave: c.clave,
          nombre: c.nombre,
          area: (AREAS_OFICINA as readonly string[]).includes(c.area) ? c.area : 'Sistemas',
          tipo: c.clave.startsWith('agente:') ? 'CHAT' : 'FUNCION',
        });
      }
    }

    const modelosSinPrecio = new Set<string>();
    let costoTotal = 0;
    let costoTotalNull = false;

    const agentes: AgenteOficina[] = [...plantilla.values()].map((p) => {
      const c = porClave.get(p.clave);
      const ult = ultimaPorClave.get(p.clave);
      const vivas = enCursoPorClave.get(p.clave) ?? [];
      const enCurso = c?.enCurso ?? 0;
      const espera = esperas.get(p.clave) ?? null;

      const ultima = ult
        ? {
            inicio: ult.inicio.toISOString(),
            accion: ult.accion,
            ok: ult.estado === 'OK',
            error: ult.estado === 'OK' ? null : (ult.error ?? 'La llamada no terminó'),
            duracionMs: ult.duracionMs ?? null,
          }
        : null;

      let estado: EstadoAgente = 'libre';
      if (enCurso > 0) estado = 'trabajando';
      else if (espera && espera.cantidad > 0) estado = 'espera';
      else if (ult && ult.estado !== 'OK' && ult.inicio.getTime() >= desde24h) estado = 'fallo';

      let haciendo: string | null = null;
      if (estado === 'trabajando') haciendo = this.textoHaciendo(p.clave, vivas, enCurso);
      else if (estado === 'espera') haciendo = espera!.texto;
      else if (estado === 'fallo') haciendo = `Falló: ${ultima?.error ?? 'La llamada no terminó'}`;

      const costo = this.costo(usosPorClave.get(p.clave) ?? [], precios);
      costo.faltan.forEach((m) => modelosSinPrecio.add(m));
      if (costo.costo === null) costoTotalNull = true;
      else costoTotal += costo.costo;

      let tokensEntrada = 0;
      let tokensSalida = 0;
      let unidades = 0;
      for (const u of usosPorClave.get(p.clave) ?? []) {
        tokensEntrada += u.te;
        tokensSalida += u.ts;
        unidades += u.un;
      }

      return {
        clave: p.clave,
        nombre: p.nombre,
        area: p.area,
        tipo: p.tipo,
        estado,
        haciendo,
        enCurso,
        desde: c?.desde ? c.desde.toISOString() : null,
        ultima,
        modelo: ult?.modelo ?? vivas[vivas.length - 1]?.modelo ?? null,
        hoy: { llamadas: c?.hoyLlamadas ?? 0, errores: c?.hoyErrores ?? 0 },
        mes: {
          llamadas: c?.mesLlamadas ?? 0,
          errores: c?.mesErrores ?? 0,
          tokensEntrada: Math.round(tokensEntrada),
          tokensSalida: Math.round(tokensSalida),
          unidades: Math.round(unidades),
          costoUsd: costo.costo,
        },
        esperando: espera,
        enlaceDetalle: acceso.puedeAbrirHistorial ? '/sistemas/agentes?pestana=preguntas' : null,
      };
    });

    const orden = (a: string) => {
      const i = (AREAS_OFICINA as readonly string[]).indexOf(a);
      return i === -1 ? AREAS_OFICINA.length : i;
    };
    agentes.sort((a, b) => orden(a.area) - orden(b.area) || a.nombre.localeCompare(b.nombre, 'es'));

    return {
      generado: new Date(ahora).toISOString(),
      puedeVerContenido: acceso.puedeVerContenido,
      puedeEditarPrecios: acceso.puedeEditarPrecios,
      // Una empresa cliente solo ve las salas de los módulos que tiene activos (sin salas vacías de Ventas, Marketing, etc.).
      areas: AREAS_OFICINA.filter((area) => {
        if (!seccionesActivas) return true;
        const req = SECCION_DE_AREA[area];
        return !req || req.some((s) => seccionesActivas.has(s));
      }),
      agentes,
      resumen: {
        trabajando: agentes.filter((a) => a.estado === 'trabajando').length,
        esperando: agentes.filter((a) => a.estado === 'espera').length,
        fallaronHoy: agentes.filter((a) => a.hoy.errores > 0).length,
        costoMesUsd: costoTotalNull || modelosSinPrecio.size > 0 ? null : redondear(costoTotal),
        modelosSinPrecio: [...modelosSinPrecio].sort(),
      },
    };
  }

  private textoHaciendo(clave: string, vivas: FilaEnCurso[], enCurso: number): string | null {
    if (vivas.length === 0) return null;
    if (enCurso <= 1) return vivas[0].accion;
    if (clave === 'whatsapp-bot') return `Atendiendo a ${enCurso} personas`;
    const distintas = new Set(vivas.map((v) => v.accion));
    return distintas.size === 1 ? `${vivas[0].accion} (${enCurso} a la vez)` : `${enCurso} tareas a la vez`;
  }

  /** Costo del mes de un agente; null si algún modelo con uso no tiene precio (y cuáles faltan). */
  private costo(grupos: FilaUso[], precios: Map<string, PrecioModelo>): { costo: number | null; faltan: string[] } {
    let total = 0;
    let incompleto = false;
    const faltan = new Set<string>();
    for (const g of grupos) {
      if (g.te + g.ts + g.un <= 0) continue;
      if (!g.modelo) {
        incompleto = true;
        continue;
      }
      const p = precios.get(g.modelo);
      let falta = false;
      let c = 0;
      if (g.te > 0) {
        if (p?.entradaPorMillon == null) falta = true;
        else c += (g.te / 1e6) * p.entradaPorMillon;
      }
      if (g.ts > 0) {
        if (p?.salidaPorMillon == null) falta = true;
        else c += (g.ts / 1e6) * p.salidaPorMillon;
      }
      if (g.un > 0) {
        if (p?.porUnidad == null) falta = true;
        else c += g.un * p.porUnidad;
      }
      if (falta) {
        incompleto = true;
        faltan.add(g.modelo);
      } else {
        total += c;
      }
    }
    return { costo: incompleto ? null : redondear(total), faltan: [...faltan] };
  }

  // ───────────── Plantilla (quién tiene escritorio) ─────────────

  private async seccionesActivas(companyId: number): Promise<Set<string>> {
    try {
      const s = await this.permisos.getCompanySections(companyId);
      return new Set(s.filter((x) => x.enabled).map((x) => x.key));
    } catch (err) {
      this.logger.warn(`Oficina: no se pudieron leer las secciones de la empresa: ${(err as Error).message}`);
      return new Set(Object.values(SECCION_DE_AREA).flat().concat('SISTEMAS'));
    }
  }

  private async plantilla(companyId: number | null, secciones: Set<string> | null) {
    const mapa = new Map<string, { clave: string; nombre: string; area: string; tipo: AgenteOficina['tipo'] }>();
    // Con empresa: los agentes del sistema (sin dueño) y los que crearon las personas de esa empresa.
    let propios: number[] | null = null;
    if (companyId !== null) {
      const us = await this.prisma.user.findMany({ where: { companyId }, select: { id: true } });
      propios = us.map((u) => u.id);
    }
    const agentes = await this.prisma.agent.findMany({
      where: {
        isActive: true,
        ...(propios !== null ? { OR: [{ createdBy: null }, { createdBy: { in: propios } }] } : {}),
      },
      select: { id: true, name: true, scope: true },
      orderBy: { id: 'asc' },
    });
    const visible = (area: string) => {
      if (!secciones) return true;
      const req = SECCION_DE_AREA[area];
      return !req || req.some((s) => secciones.has(s));
    };
    for (const a of agentes) {
      const area = areaDeScope(a.scope);
      if (!visible(area)) continue;
      mapa.set(`agente:${a.id}`, {
        clave: `agente:${a.id}`,
        nombre: a.name,
        area,
        tipo: esAgenteSinChat(a.scope) ? 'TRABAJADOR' : 'CHAT',
      });
    }
    for (const f of FUNCIONES_FIJAS) {
      if (!visible(f.area)) continue;
      if (f.clave === 'mejora-continua' && secciones && !secciones.has('SISTEMAS')) continue;
      mapa.set(f.clave, { ...f });
    }
    return mapa;
  }

  // ───────────── «Te espera» ─────────────

  private async esperas(companyId: number | null) {
    const mapa = new Map<string, { cantidad: number; texto: string; enlace: string }>();
    const filtro = companyId === null ? Prisma.empty : Prisma.sql`AND "companyId" = ${companyId}`;
    try {
      const f = await this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "AgentPropuesta" WHERE "estado" = 'PENDIENTE' ${filtro}`;
      const n = f[0]?.n ?? 0;
      if (n > 0) {
        mapa.set('mejora-continua', {
          cantidad: n,
          texto: n === 1 ? '1 propuesta espera tu decisión' : `${n} propuestas esperan tu decisión`,
          enlace: '/sistemas/mejora-continua',
        });
      }
    } catch (err) {
      this.logger.warn(`Oficina: no se pudieron contar las propuestas pendientes: ${(err as Error).message}`);
    }
    try {
      const f = await this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "WaMessage"
         WHERE "estado" = 'PROPUESTO' AND "cotizacion" IS NOT NULL ${filtro}`;
      const n = f[0]?.n ?? 0;
      if (n > 0) {
        mapa.set('whatsapp-bot', {
          cantidad: n,
          texto: n === 1 ? '1 cotización del bot espera revisión' : `${n} cotizaciones del bot esperan revisión`,
          enlace: '/ventas/conversaciones',
        });
      }
    } catch (err) {
      this.logger.warn(`Oficina: no se pudieron contar las cotizaciones del bot: ${(err as Error).message}`);
    }
    return mapa;
  }

  // ───────────── Precios ─────────────

  private async leerPrecios(): Promise<Map<string, PrecioModelo>> {
    try {
      const filas = await this.prisma.$queryRaw<
        {
          modelo: string;
          entradaPorMillon: number | null;
          salidaPorMillon: number | null;
          porUnidad: number | null;
          actualizadoPor: string | null;
          updatedAt: Date | null;
        }[]
      >`SELECT "modelo", "entradaPorMillon"::float8 AS "entradaPorMillon", "salidaPorMillon"::float8 AS "salidaPorMillon",
               "porUnidad"::float8 AS "porUnidad", "actualizadoPor", "updatedAt"
          FROM "IaPrecioModelo"`;
      return new Map(
        filas.map((f) => [
          f.modelo,
          {
            modelo: f.modelo,
            entradaPorMillon: f.entradaPorMillon,
            salidaPorMillon: f.salidaPorMillon,
            porUnidad: f.porUnidad,
            actualizadoPor: f.actualizadoPor,
            updatedAt: f.updatedAt ? f.updatedAt.toISOString() : null,
          },
        ]),
      );
    } catch (err) {
      this.logger.warn(`Oficina: no se pudieron leer los precios: ${(err as Error).message}`);
      return new Map();
    }
  }

  /** Precios guardados + una fila vacía por cada modelo visto en 30 días que aún no tiene precio. */
  async precios(user: UsuarioOficina): Promise<{ precios: PrecioModelo[] }> {
    await this.exigirAcceso(user);
    const companyId = this.permisos.isSuperAdmin(user) ? null : user.companyId;
    const filtro = companyId === null ? Prisma.empty : Prisma.sql`AND "companyId" = ${companyId}`;
    const desde30 = iso(Date.now() - 30 * DIA_MS);
    const [guardados, vistos] = await Promise.all([
      this.leerPrecios(),
      this.prisma.$queryRaw<{ modelo: string }[]>`
        SELECT DISTINCT "modelo" FROM "IaLlamada"
         WHERE "modelo" IS NOT NULL AND "inicio" >= ${desde30}::timestamp ${filtro}`,
    ]);
    const lista = new Map(guardados);
    for (const v of vistos) {
      if (!lista.has(v.modelo)) {
        lista.set(v.modelo, { modelo: v.modelo, entradaPorMillon: null, salidaPorMillon: null, porUnidad: null });
      }
    }
    return { precios: [...lista.values()].sort((a, b) => a.modelo.localeCompare(b.modelo)) };
  }

  async guardarPrecios(user: UsuarioOficina, body: unknown): Promise<{ precios: PrecioModelo[] }> {
    const acceso = await this.exigirAcceso(user);
    if (!acceso.puedeEditarPrecios) throw new ForbiddenException('No tienes permiso para cambiar los precios');
    const lista = (body as { precios?: unknown } | null)?.precios;
    if (!Array.isArray(lista)) throw new BadRequestException('Falta la lista de precios');
    if (lista.length > MAX_PRECIOS) throw new BadRequestException('Demasiados modelos en una sola vez');

    const numero = (v: unknown, modelo: string): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN;
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
        throw new BadRequestException(`El precio de ${modelo} debe ser un número mayor o igual a 0`);
      }
      return Math.round(n * 1e6) / 1e6;
    };

    const limpios: PrecioModelo[] = [];
    for (const item of lista as Record<string, unknown>[]) {
      const modelo = typeof item?.modelo === 'string' ? item.modelo.trim().slice(0, 120) : '';
      if (!modelo) throw new BadRequestException('Cada precio debe indicar el modelo');
      limpios.push({
        modelo,
        entradaPorMillon: numero(item.entradaPorMillon, modelo),
        salidaPorMillon: numero(item.salidaPorMillon, modelo),
        porUnidad: numero(item.porUnidad, modelo),
      });
    }

    const persona = await this.prisma.user.findUnique({ where: { id: user.userId }, select: { fullName: true } });
    const por = (persona?.fullName ?? 'Sistemas').slice(0, 200);
    const ahora = iso(Date.now());
    for (const p of limpios) {
      await this.prisma.$executeRaw`
        INSERT INTO "IaPrecioModelo" ("modelo", "entradaPorMillon", "salidaPorMillon", "porUnidad", "actualizadoPor", "updatedAt")
        VALUES (${p.modelo}, ${p.entradaPorMillon}::numeric, ${p.salidaPorMillon}::numeric, ${p.porUnidad}::numeric,
                ${por}, ${ahora}::timestamp)
        ON CONFLICT ("modelo") DO UPDATE
           SET "entradaPorMillon" = EXCLUDED."entradaPorMillon",
               "salidaPorMillon" = EXCLUDED."salidaPorMillon",
               "porUnidad" = EXCLUDED."porUnidad",
               "actualizadoPor" = EXCLUDED."actualizadoPor",
               "updatedAt" = EXCLUDED."updatedAt"`;
    }
    return this.precios(user);
  }
}

function redondear(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
