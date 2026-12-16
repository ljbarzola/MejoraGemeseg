import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';
import {
  type OrigenPunto, type PuntoMes, mesAnterior, mesesConAnioAnterior, normalizarMeses, ultimoDiaDelMes,
} from '../../common/utils/serie-mensual.util';
import { esMesValido, mesActualEcuador } from '../../common/utils/viaje-fechas.util';
import { EVOLUCION_DDL } from './evolucion.schema';
import { INDICADORES, buscarIndicador } from './series';
import type { CtxSerie, IndicadorDef, IndicadorRespuesta, ResultadoSerie } from './evolucion.types';

interface UsuarioJwt { userId: number; role: string; companyId: number | null }
interface FilaFoto { clave: string; mes: string; dimension: string; valor: number; origen: string }

const MENSAJE_EMPRESA = 'Elige una empresa para ver la evolución.';

@Injectable()
export class EvolucionService implements OnModuleInit {
  private readonly logger = new Logger(EvolucionService.name);

  constructor(private readonly prisma: PrismaService, private readonly permisos: PermissionsService) {}

  async onModuleInit() {
    // Cada sentencia en su try/catch: un fallo aquí no debe impedir que arranque el resto de la app.
    for (const ddl of EVOLUCION_DDL) {
      try {
        await this.prisma.$executeRawUnsafe(ddl);
      } catch (err) {
        this.logger.warn(`No se pudo asegurar un objeto de los históricos: ${(err as Error).message}`);
      }
    }
  }

  // ───────────────────────────── Permisos ─────────────────────────────

  /** Gerencia es un módulo como cualquier otro: la empresa lo tiene activo y la persona tiene «Ver» en Permisos usuarios. */
  private async puedeVerGerencia(user: UsuarioJwt): Promise<boolean> {
    return this.permisos.hasSectionAccess(user, 'GERENCIA', 'view');
  }

  /** Además de Gerencia, cada gráfico pide el permiso del módulo al que pertenece (Contabilidad, RRHH…). */
  private async puedeVer(user: UsuarioJwt, def: IndicadorDef): Promise<boolean> {
    return (await this.puedeVerGerencia(user)) && (await this.permisos.hasSectionAccess(user, def.seccion, 'view'));
  }

  /**
   * Empresa de la que se calculan las cifras: la de la persona. El super administrador no tiene empresa, así que
   * elige una con `companyId` (la pantalla se lo pide); si no manda ninguna o no existe, mensaje corto.
   */
  private async empresa(user: UsuarioJwt, pedida?: unknown): Promise<number> {
    if (user.companyId) return user.companyId;
    const id = Number(pedida);
    if (!this.permisos.isSuperAdmin(user) || !Number.isInteger(id) || id <= 0) throw new BadRequestException(MENSAJE_EMPRESA);
    const existe = await this.prisma.company.findUnique({ where: { id }, select: { id: true } });
    if (!existe) throw new BadRequestException(MENSAJE_EMPRESA);
    return id;
  }

  /** Metadatos de los indicadores que esta persona puede ver (sin calcular nada). */
  async catalogo(user: UsuarioJwt) {
    if (!(await this.puedeVerGerencia(user))) return [];
    const visibles: IndicadorDef[] = [];
    for (const def of INDICADORES) if (await this.puedeVer(user, def)) visibles.push(def);
    return visibles.map((d) => ({
      modulo: d.modulo, clave: d.clave, titulo: d.titulo, unidad: d.unidad, tipo: d.tipo, ruta: d.ruta, principal: !!d.principal,
    }));
  }

  // ───────────────────────────── Series ─────────────────────────────

  async serie(user: UsuarioJwt, modulo: string, clave: string, mesesRaw?: unknown, empresaPedida?: unknown): Promise<IndicadorRespuesta> {
    const def = buscarIndicador(modulo, clave);
    if (!def) throw new NotFoundException('Ese gráfico no existe.');
    if (!(await this.puedeVer(user, def))) throw new ForbiddenException('No tienes acceso a esta información');
    return this.armar(def, await this.empresa(user, empresaPedida), normalizarMeses(mesesRaw));
  }

  /** Las mini-líneas de la Dashboard de Gerencia: solo los módulos a los que la persona tiene acceso. */
  async resumen(user: UsuarioJwt, empresaPedida?: unknown) {
    if (!(await this.puedeVerGerencia(user))) throw new ForbiddenException('No tienes acceso a esta información');
    const companyId = await this.empresa(user, empresaPedida);
    const lista: IndicadorDef[] = [];
    for (const def of INDICADORES) if (def.principal && (await this.puedeVer(user, def))) lista.push(def);
    lista.sort((a, b) => a.principal!.orden - b.principal!.orden);
    const resultados = await Promise.all(
      lista.map(async (def) => {
        try {
          return { serieResumen: def.principal!.serieResumen, ...(await this.armar(def, companyId, 12)) };
        } catch (err) {
          this.logger.warn(`Resumen de evolución ${def.modulo}.${def.clave}: ${(err as Error).message}`);
          return null;
        }
      }),
    );
    return resultados.filter((r) => r !== null);
  }

  private contexto(companyId: number, meses: string[]): CtxSerie {
    return {
      prisma: this.prisma, companyId, meses, desde: `${meses[0]}-01`, hasta: ultimoDiaDelMes(meses[meses.length - 1]),
      mesActual: mesActualEcuador(),
    };
  }

  private async armar(def: IndicadorDef, companyId: number, n: number): Promise<IndicadorRespuesta> {
    const { visibles, todos } = mesesConAnioAnterior(n);
    const ctx = this.contexto(companyId, todos);
    const origenes = new Map<string, OrigenPunto>(); // `${serie}|${mes}`
    let mapas: ResultadoSerie;
    let cuentaDesde: string | null = null;

    if (def.foto) {
      await this.anotarFotoActual(def, ctx);
      const filas = await this.leerFotos(def, companyId, todos);
      mapas = {};
      for (const f of filas) {
        (mapas[f.dimension] ??= new Map()).set(f.mes, f.valor);
        origenes.set(`${f.dimension}|${f.mes}`, f.origen === 'RECONSTRUIDO' ? 'RECONSTRUIDO' : 'FOTO');
        if (!cuentaDesde || f.mes < cuentaDesde) cuentaDesde = f.mes;
      }
    } else {
      if (def.congelar) {
        // Si todos los meses cerrados ya están guardados solo se calcula el mes en curso (rápido); si falta alguno, se reconstruye todo.
        const cerrados = todos.filter((m) => m < ctx.mesActual);
        const guardados = await this.leerFotos(def, companyId, cerrados);
        const hay = new Set(guardados.map((f) => `${f.dimension}|${f.mes}`));
        const completo = def.series.every((s) => cerrados.every((m) => hay.has(`${s.clave}|${m}`)));
        mapas = await def.calcular(completo ? this.contexto(companyId, [ctx.mesActual]) : ctx);
        await this.aplicarCongelado(def, ctx, mapas, origenes, guardados);
      } else {
        mapas = await def.calcular(ctx);
      }
    }

    const punto = (serie: string, mes: string): PuntoMes => {
      const v = mapas[serie]?.get(mes);
      const valor = v === undefined ? (def.vacio === 'cero' ? 0 : null) : v;
      const origen = origenes.get(`${serie}|${mes}`);
      return origen && valor !== null ? { mes, valor, origen } : { mes, valor };
    };
    const anteriores = todos.slice(0, n);
    return {
      modulo: def.modulo, clave: def.clave, titulo: def.titulo, ayuda: def.ayuda ?? null, unidad: def.unidad, tipo: def.tipo,
      valor: def.valor, ruta: def.ruta, mesActual: ctx.mesActual, meses: n,
      aproximada: [...origenes.values()].includes('RECONSTRUIDO'),
      cuentaDesde,
      series: def.series.map((s) => ({
        clave: s.clave, nombre: s.nombre, color: s.color,
        puntos: visibles.map((m) => punto(s.clave, m)),
        anioAnterior: anteriores.map((m) => punto(s.clave, m)),
      })),
    };
  }

  // ───────────────────────────── KpiFotoMensual ─────────────────────────────

  private claveKpi(def: IndicadorDef) { return `${def.modulo}.${def.clave}`; }

  private leerFotos(def: IndicadorDef, companyId: number, meses: string[]): Promise<FilaFoto[]> {
    return this.prisma.$queryRaw<FilaFoto[]>`
      SELECT "clave", "mes", "dimension", "valor", "origen" FROM "KpiFotoMensual"
      WHERE "companyId" = ${companyId} AND "modulo" = ${def.modulo} AND "clave" = ${this.claveKpi(def)}
        AND "mes" = ANY(${meses}::text[])`;
  }

  /** Indicador de foto: anota el estado de hoy en el mes en curso (se actualiza cada vez que se abre, hasta que el mes cierre). */
  private async anotarFotoActual(def: IndicadorDef, ctx: CtxSerie) {
    const valores = await def.foto!.calcularAhora(ctx);
    for (const [dimension, valor] of Object.entries(valores)) {
      await this.guardarFoto(ctx.companyId, def, ctx.mesActual, dimension, valor, 'FOTO', true);
    }
  }

  private async guardarFoto(companyId: number, def: IndicadorDef, mes: string, dimension: string, valor: number, origen: OrigenPunto, sobrescribir: boolean) {
    const clave = this.claveKpi(def);
    if (sobrescribir) {
      await this.prisma.$executeRaw`
        INSERT INTO "KpiFotoMensual" ("companyId", "modulo", "clave", "mes", "dimension", "valor", "origen")
        VALUES (${companyId}, ${def.modulo}, ${clave}, ${mes}, ${dimension}, ${valor}, ${origen})
        ON CONFLICT ("companyId", "modulo", "clave", "mes", "dimension") DO UPDATE SET "valor" = EXCLUDED."valor", "origen" = EXCLUDED."origen", "creadoAt" = CURRENT_TIMESTAMP`;
    } else {
      await this.prisma.$executeRaw`
        INSERT INTO "KpiFotoMensual" ("companyId", "modulo", "clave", "mes", "dimension", "valor", "origen")
        VALUES (${companyId}, ${def.modulo}, ${clave}, ${mes}, ${dimension}, ${valor}, ${origen})
        ON CONFLICT ("companyId", "modulo", "clave", "mes", "dimension") DO NOTHING`;
    }
  }

  /**
   * R+F: los meses ya cerrados salen de KpiFotoMensual. Si un mes cerrado aún no está, se guarda lo reconstruido hoy
   * (origen RECONSTRUIDO) y así queda congelado: editar un dato viejo después ya no mueve la línea del pasado.
   * El mes en curso se calcula siempre en vivo y no se guarda.
   */
  private async aplicarCongelado(def: IndicadorDef, ctx: CtxSerie, mapas: ResultadoSerie, origenes: Map<string, OrigenPunto>, guardados: FilaFoto[]) {
    const cerrados = ctx.meses.filter((m) => m < ctx.mesActual);
    if (cerrados.length === 0) return;
    const hay = new Set(guardados.map((f) => `${f.dimension}|${f.mes}`));
    for (const f of guardados) {
      (mapas[f.dimension] ??= new Map()).set(f.mes, f.valor);
      origenes.set(`${f.dimension}|${f.mes}`, f.origen === 'RECONSTRUIDO' ? 'RECONSTRUIDO' : 'FOTO');
    }
    const meses: string[] = [], dims: string[] = [], vals: number[] = [];
    for (const s of def.series) {
      for (const m of cerrados) {
        if (hay.has(`${s.clave}|${m}`)) continue;
        const v = mapas[s.clave]?.get(m);
        if (v === undefined) continue;
        meses.push(m); dims.push(s.clave); vals.push(v);
        origenes.set(`${s.clave}|${m}`, 'RECONSTRUIDO');
      }
    }
    if (meses.length === 0) return;
    await this.prisma.$executeRaw`
      INSERT INTO "KpiFotoMensual" ("companyId", "modulo", "clave", "mes", "dimension", "valor", "origen")
      SELECT ${ctx.companyId}, ${def.modulo}, ${this.claveKpi(def)}, t.m, t.d, t.v, 'RECONSTRUIDO'
      FROM unnest(${meses}::text[], ${dims}::text[], ${vals}::float8[]) AS t(m, d, v)
      ON CONFLICT ("companyId", "modulo", "clave", "mes", "dimension") DO NOTHING`;
  }

  // ───────────────────────────── Cierre mensual ─────────────────────────────

  /**
   * Cierre de mes (lo llama un endpoint con clave, ver EvolucionCronController): anota la foto del mes que acaba de
   * terminar de los indicadores de foto y congela el cierre de los R+F. Idempotente: repetirlo no duplica nada;
   * `rehacer` reescribe los meses ya guardados con la reconstrucción de hoy (nunca toca las fotos reales de indicadores de foto).
   */
  async cerrarMes(mesIn?: string, rehacer = false) {
    const actual = mesActualEcuador();
    const mes = mesIn && esMesValido(mesIn) ? mesIn : mesAnterior(actual);
    if (mes >= actual) throw new BadRequestException('Solo se puede cerrar un mes que ya terminó.');
    const empresas = await this.prisma.company.findMany({ select: { id: true } });
    const resumen: { companyId: number; foto: number; congelados: number; omitidos: number }[] = [];
    for (const { id: companyId } of empresas) {
      const habilitadas = new Set((await this.permisos.getCompanySections(companyId)).filter((s) => s.enabled).map((s) => s.key));
      const fila = { companyId, foto: 0, congelados: 0, omitidos: 0 };
      for (const def of INDICADORES) {
        if (!(def.foto || def.congelar)) continue;
        if (!habilitadas.has(def.seccion)) { fila.omitidos++; continue; }
        try {
          const ctx = this.contexto(companyId, [mes]);
          if (def.foto) {
            // El estado de hoy solo vale como cierre del mes inmediatamente anterior (se corre el día 1).
            if (mes !== mesAnterior(actual)) { fila.omitidos++; continue; }
            const valores = await def.foto.calcularAhora(ctx);
            for (const [dim, v] of Object.entries(valores)) await this.guardarFoto(companyId, def, mes, dim, v, 'FOTO', true);
            fila.foto++;
          } else {
            const mapas = await def.calcular(ctx);
            for (const s of def.series) {
              const v = mapas[s.clave]?.get(mes);
              if (v === undefined) continue;
              await this.guardarFoto(companyId, def, mes, s.clave, v, 'FOTO', rehacer);
            }
            fila.congelados++;
          }
        } catch (err) {
          this.logger.warn(`Cierre ${mes} ${def.modulo}.${def.clave} (empresa ${companyId}): ${(err as Error).message}`);
          fila.omitidos++;
        }
      }
      resumen.push(fila);
    }
    return { mes, rehacer, empresas: resumen };
  }
}
