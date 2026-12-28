import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { PermissionsService } from '../../../permissions/permissions.service';
import { hoyEcuador } from '../../../bitacora/bitacora-fecha.util';
import { CPDashboardService } from '../cp-dashboard.service';
import { CPConfigDashboardService } from './cp-config-dashboard.service';
import { CPCobrosService } from '../../cobros/cp-cobros.service';
import { indicePuestosPorNombre, puestoDeRegistro } from '../../../operaciones-inventario/inventario-puestos.util';
import { ciudadDeLugar, regionDeProvincia } from './cp-region.util';
import {
  type ContratoEco,
  type FiltroEco,
  type PuntoSerie,
  tiposArmaDe,
  concentracionAnio,
  entidadesDelMes,
  esPorCompletarEco,
  tieneFechas,
  servicioAl,
  vencimientosPorMes,
  estadoDeOrden,
  matrizAnual,
  mesDe,
  mesesHasta,
  nombreMes,
  pasaFiltro,
  puntoDeResumen,
  r2,
  resumenMes,
  serieMensual,
  sumarMeses,
  ultimoDia,
  valorMensual,
  vigenciaAl,
  duracionDe,
  mesCorto,
  cifraDelMes,
  acumuladoAnio,
  valeLoFacturado,
} from './cp-economista.util';

export interface ConsultaEco extends FiltroEco {
  mes?: string; // AAAA-MM
  corte?: string; // AAAA-MM-DD: día al que se miran vigentes y por iniciar (por defecto fin del mes, o hoy si es el mes en curso)
  meses?: number;
  desde?: string; // AAAA-MM: primer mes de la evolución (rango elegido)
}

type Usuario = { userId: number; role: string; companyId: number | null };

const diaDe = (d: Date) => d.toISOString().slice(0, 10);
const esRelleno = (numero: string, objeto: string | null) => /^POR COMPLETAR/i.test(numero) || /fechas provisionales/i.test(objeto ?? '');

/**
 * Informe mensual de Contratación Pública para Gerencia / Economista (2026-12-15): el mismo informe que el área armaba a mano
 * en Excel, calculado con los contratos de la plataforma. Solo lectura, salvo la «foto» del mes en curso (tabla propia).
 * Las cuentas viven en cp-economista.util.ts (puro, con pruebas).
 */
@Injectable()
export class CPEconomistaService {
  private readonly logger = new Logger(CPEconomistaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly dashboard: CPDashboardService,
    private readonly config: CPConfigDashboardService,
    private readonly cobros: CPCobrosService,
  ) {}

  /** Todos los contratos de la empresa con los datos económicos de la orden (si los tiene). */
  async cargarContratos(companyId: number, hoy: string): Promise<ContratoEco[]> {
    const filas = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT c.id, c."entidadId", e.nombre AS entidad, e.tipo AS "tipoEntidad", e.provincia AS "provinciaEntidad", e.sector,
              c.numero, c.objeto, c.estado, c."fechaInicio", c."fechaFin", c."valorTotal",
              x."lugarServicio", x.provincia, x.region, x."puestosContratados", x."horasServicio", x.armamento, x.supervisor,
              x."duracionMeses", CASE WHEN EXISTS (SELECT 1 FROM "CPCobroMes" m WHERE m."contratoId" = c.id) THEN (SELECT COUNT(*)::int FROM "CPCobroMes" m WHERE m."contratoId" = c.id) ELSE x."curDevengado" END AS "curDevengado", x.observacion, COALESCE(x.baja, false) AS baja,
              x."armaLetal", x."armaMovil", x."armaFogueo", x."armaTraumatica", x."sinArma", x.decomiso,
              x."facturaMensualArea", x."variacionEmisionCur", x."variacionDesembolso", x."estadoArea",
              (SELECT COUNT(*)::int FROM "CPPuestoServicio" p WHERE p."contratoId" = c.id) AS "puestosSistema"
         FROM "CPContrato" c
         JOIN "CPEntidadPublica" e ON e.id = c."entidadId"
         LEFT JOIN "CPContratoEconomia" x ON x."contratoId" = c.id
        WHERE c."companyId" = $1 AND e.archivada = false`,
      companyId,
    );
    const armasInventario = await this.armasPorOrden(companyId);
    return filas.map((f) => {
      const relleno = esRelleno(f.numero, f.objeto);
      const fin = diaDe(new Date(f.fechaFin));
      // Un contrato cerrado a mano antes de su fin deja de contar desde hoy (no se sabe el día exacto del cierre).
      const finEfectivo = f.estado === 'FINALIZADO' && fin > hoy ? hoy : fin;
      const provincia = f.provincia ?? f.provinciaEntidad ?? null;
      return {
        id: f.id,
        entidadId: f.entidadId,
        entidad: f.entidad,
        tipoEntidad: f.tipoEntidad,
        numero: f.numero,
        objeto: f.objeto,
        inicio: relleno ? null : diaDe(new Date(f.fechaInicio)),
        fin: relleno ? null : finEfectivo,
        valorTotal: f.valorTotal,
        region: f.region ?? regionDeProvincia(provincia),
        provincia,
        lugar: f.lugarServicio,
        puestos: f.puestosContratados ?? f.puestosSistema ?? 0,
        horas: f.horasServicio,
        armamento: f.armamento,
        ciudad: ciudadDeLugar(f.lugarServicio, provincia),
        // Las armas de la orden salen del inventario de Operaciones (las asignadas a sus puestos), no de lo que se escriba a mano (2026-12-18).
        tiposArma: tiposArmaDe(armasInventario.get(f.id)?.conteo ?? null, armasInventario.get(f.id)?.tipos, f.armamento),
        duracionMeses: f.duracionMeses,
        curDevengado: f.curDevengado,
        observacion: f.observacion,
        supervisor: f.supervisor,
        baja: !!f.baja,
        armasPorTipo: armasInventario.get(f.id)?.conteo ?? null,
        facturaMensualArea: f.facturaMensualArea,
        variacionEmisionCur: f.variacionEmisionCur,
        variacionDesembolso: f.variacionDesembolso,
        estadoArea: f.estadoArea,
        estadoContrato: f.estado,
        sector: f.sector ?? null,
      } as ContratoEco;
    });
  }

  /**
   * Tipos de las armas del inventario asignadas a los puestos de cada orden (categoría: letal, móvil, fogueo, traumática; clase: revólver,
   * pistola, escopeta). Solo lectura. Si el inventario no existe o falla, la orden se queda con lo de sus Datos de la orden.
   */
  private async armasPorOrden(companyId: number): Promise<Map<number, { tipos: Set<string>; conteo: NonNullable<ContratoEco['armasPorTipo']> }>> {
    const mapa = new Map<number, { tipos: Set<string>; conteo: NonNullable<ContratoEco['armasPorTipo']> }>();
    const CATEGORIA: Record<string, string> = { LETAL: 'LETAL', LETAL_MOVIL: 'MOVIL', FOGUEO: 'FOGUEO', TRAUMATICA: 'TRAUMATICO' };
    try {
      // Misma regla que el Inventario: arma ASIGNADA, y su puesto es el de su `puestoId` o, si solo trae el nombre del puesto (cargada de
      // un Excel), el puesto que se llama igual. Antes solo valía el `puestoId` y el Inventario decía 31 armas donde el Dashboard contaba 30.
      const [armas, puestos] = await Promise.all([
        this.prisma.$queryRawUnsafe<any[]>(
          `SELECT a.clase, a.categoria, a."puestoId", a."puestoNombre" FROM "InvArma" a WHERE a."companyId" = $1 AND a.estado = 'ASIGNADA'`,
          companyId,
        ),
        this.prisma.cPPuestoServicio.findMany({ where: { companyId }, select: { id: true, nombre: true, contratoId: true } }),
      ]);
      const indice = indicePuestosPorNombre(puestos);
      const contratoDe = new Map(puestos.map((p) => [p.id, p.contratoId]));
      const agrupadas = new Map<string, { contratoId: number; clase: string; categoria: string | null; n: number }>();
      for (const a of armas) {
        const pid = puestoDeRegistro(indice, a.puestoId, a.puestoNombre);
        const contratoId = pid != null ? contratoDe.get(pid) : undefined;
        if (contratoId == null) continue;
        const k = `${contratoId}|${a.clase}|${a.categoria ?? ''}`;
        const g = agrupadas.get(k) ?? { contratoId, clase: a.clase, categoria: a.categoria ?? null, n: 0 };
        g.n++;
        agrupadas.set(k, g);
      }
      const filas = [...agrupadas.values()];
      for (const f of filas) {
        const x = mapa.get(f.contratoId) ?? { tipos: new Set<string>(), conteo: { letal: 0, movil: 0, fogueo: 0, traumatica: 0, sinArma: null, decomiso: null } };
        const n = Number(f.n) || 0;
        if (f.categoria && CATEGORIA[f.categoria]) x.tipos.add(CATEGORIA[f.categoria]);
        if (f.categoria === 'LETAL') x.conteo.letal = (x.conteo.letal ?? 0) + n;
        else if (f.categoria === 'LETAL_MOVIL') x.conteo.movil = (x.conteo.movil ?? 0) + n;
        else if (f.categoria === 'FOGUEO') x.conteo.fogueo = (x.conteo.fogueo ?? 0) + n;
        else if (f.categoria === 'TRAUMATICA') x.conteo.traumatica = (x.conteo.traumatica ?? 0) + n;
        if (['REVOLVER', 'PISTOLA', 'ESCOPETA'].includes(f.clase)) x.tipos.add(f.clase);
        mapa.set(f.contratoId, x);
      }
    } catch (e) {
      this.logger.warn(`No se pudieron leer las armas del inventario para el filtro de arma: ${(e as Error).message}`);
    }
    return mapa;
  }

  private async facturadoArea(companyId: number): Promise<Map<string, number>> {
    const filas = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT mes, datos FROM "CPFotoMensual" WHERE "companyId" = $1 AND tipo = 'FACTURADO_AREA'`,
      companyId,
    );
    return new Map(filas.map((f) => [f.mes, Number(f.datos?.valor ?? 0)]));
  }

  private async fotos(companyId: number): Promise<Map<string, PuntoSerie>> {
    const filas = await this.prisma.$queryRawUnsafe<any[]>(`SELECT mes, datos FROM "CPFotoMensual" WHERE "companyId" = $1 AND tipo = 'FOTO'`, companyId);
    return new Map(filas.map((f) => [f.mes, f.datos as PuntoSerie]));
  }

  /**
   * Meses de órdenes públicas detenidos en factura, CUR o pago (el mismo cálculo del Dashboard «CUR y cobros»: ahí, el PDF y la hoja
   * de cálculo muestran lo mismo). Es la situación de HOY, no la de un mes pasado.
   */
  private async cobrosDetenidos(companyId: number, filtros: FiltroEco, hoy: string) {
    const r = await this.cobros.pendientes(companyId, { tipo: filtros.tipo, region: filtros.region }, hoy);
    const detenidos = r.items.filter((i) => i.detenido);
    const dinero = detenidos.filter((i) => i.paso !== 'CUR_POR_CONFIRMAR');
    return { items: detenidos, casos: detenidos.length, valor: r2(dinero.reduce((a, x) => a + x.valor, 0)), porPaso: r.totales, config: r.config };
  }

  /** Foto del mes en curso, sin filtros: las cifras del mes y los cobros detenidos de hoy. Cada visita la refresca; al cambiar el mes queda congelada. */
  private async guardarFotoDelMes(companyId: number, contratos: ContratoEco[], hoy: string) {
    const cur = await this.cobrosDetenidos(companyId, {}, hoy);
    await this.guardarFoto(companyId, { ...puntoDeResumen(resumenMes(contratos, mesDe(hoy), {}, hoy)), cur: { casos: cur.casos, valor: cur.valor } });
  }

  private async guardarFoto(companyId: number, punto: PuntoSerie & { cur?: { casos: number; valor: number } }) {
    try {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO "CPFotoMensual" ("companyId", mes, tipo, datos) VALUES ($1, $2, 'FOTO', $3::jsonb)
         ON CONFLICT ("companyId", mes, tipo) DO UPDATE SET datos = EXCLUDED.datos, "updatedAt" = now()`,
        companyId,
        punto.mes,
        JSON.stringify(punto),
      );
    } catch (e) {
      this.logger.warn(`No se pudo guardar la foto del mes: ${(e as Error).message}`);
    }
  }

  /** Series mes a mes de los 12 (o n) últimos meses, con los filtros. */
  async evolucion(user: Usuario, q: ConsultaEco) {
    const companyId = user.companyId;
    const hoy = hoyEcuador();
    const hasta = q.mes && /^\d{4}-\d{2}$/.test(q.mes) ? q.mes : mesDe(hoy);
    // Con «desde» (AAAA-MM) el rango lo elige la persona (máx. 48 meses); si no, los últimos `meses`.
    const desdeOk = q.desde && /^\d{4}-\d{2}$/.test(q.desde) && q.desde <= hasta ? q.desde : null;
    const n = desdeOk
      ? Math.min(48, (+hasta.slice(0, 4) - +desdeOk.slice(0, 4)) * 12 + (+hasta.slice(5, 7) - +desdeOk.slice(5, 7)) + 1)
      : Math.min(Math.max(q.meses ?? 12, 3), 36);
    // Hasta el mes en curso, la línea muestra además el mes siguiente como proyección (igual que las columnas).
    const meses = hasta === mesDe(hoy) ? [...mesesHasta(hasta, n), sumarMeses(hasta, 1)] : mesesHasta(hasta, n);
    if (!companyId) return { hasta, meses: [], puntos: [], facturadoArea: {}, notas: [] };
    const contratos = await this.cargarContratos(companyId, hoy);
    const filtros: FiltroEco = { tipo: q.tipo, region: q.region, horas: q.horas, armamento: q.armamento };
    const sinFiltro = !q.tipo && !q.region && !q.horas && !q.armamento;
    const conFacturado = valeLoFacturado(filtros);
    // La foto del mes en curso (sin filtros) se guarda siempre, para que la serie crezca sola.
    const mesActual = mesDe(hoy);
    await this.guardarFotoDelMes(companyId, contratos, hoy);
    const fotos = await this.fotos(companyId);
    const facturado = await this.facturadoArea(companyId);
    const primeraFoto = [...fotos.keys()].sort()[0] ?? null;
    const puntos = meses.map((m) => {
      const foto = sinFiltro && m < mesActual ? fotos.get(m) : undefined;
      const p = foto ?? puntoDeResumen(resumenMes(contratos, m, filtros, m === mesActual ? hoy : undefined));
      // «valor» = la misma cifra que «Facturación mes a mes» (cifraDelMes): facturado real en meses cerrados sin filtros o solo públicas
      // (null si no está cargado), cálculo con las órdenes con otros filtros, y proyección en el mes en curso.
      const c = cifraDelMes(m, mesActual, conFacturado, facturado, () => p.prorrateado);
      return { ...p, etiqueta: mesCorto(m), origen: foto ? 'foto' : 'reconstruido', facturadoArea: facturado.get(m) ?? null, valor: c.valor, cifra: c.origen, estimado: m >= mesActual };
    });
    return {
      hasta,
      meses,
      puntos,
      fotosGuardadas: fotos.size,
      primeraFoto,
      notas: [
        'Cada punto se reconstruye con las fechas de inicio y fin de los contratos y su valor mensual (monto ÷ duración).',
        `Desde ${primeraFoto ? nombreMes(primeraFoto) : 'este mes'} la plataforma además guarda una foto de cada mes (contratos, entidades, puestos y montos tal como estaban); sin filtros, esos meses se muestran con su foto.`,
        'Los meses antiguos solo incluyen las órdenes que están cargadas en la plataforma: las que ya terminaron y nunca se cargaron no se cuentan.',
      ],
    };
  }

  /** Datos completos del informe mensual de un mes. */
  async informe(user: Usuario, q: ConsultaEco) {
    const companyId = user.companyId;
    const hoy = hoyEcuador();
    // Por defecto el mes en curso: el Resumen del Dashboard es la portada del informe y siempre está al día.
    const mes = q.mes && /^\d{4}-\d{2}$/.test(q.mes) ? q.mes : mesDe(hoy);
    if (!companyId) throw new Error('Sin empresa');
    const filtros: FiltroEco = { tipo: q.tipo, region: q.region, horas: q.horas, armamento: q.armamento };
    const contratos = await this.cargarContratos(companyId, hoy);
    const anio = +mes.slice(0, 4);
    const corte = q.corte && /^\d{4}-\d{2}-\d{2}$/.test(q.corte) ? q.corte : mes === mesDe(hoy) ? hoy : ultimoDia(mes);
    const facturado = await this.facturadoArea(companyId);
    // Cada visita al informe sin filtros refresca la foto del mes en curso (así la serie real crece sola).
    if (!filtros.tipo && !filtros.region && !filtros.horas && !filtros.armamento) await this.guardarFotoDelMes(companyId, contratos, hoy);
    const fotosGuardadas = await this.fotos(companyId);

    const actual = resumenMes(contratos, mes, filtros, corte);
    const meses12 = mesesHasta(mes, 12);
    const conFacturado = valeLoFacturado(filtros);
    const serie = serieMensual(contratos, meses12, filtros).map((p) => ({ ...p, facturadoArea: facturado.get(p.mes) ?? null }));

    // Facturación del año hasta el mes elegido (decisión de la dueña, 2026-12-16; ver cifraDelMes): meses CERRADOS = lo facturado
    // de verdad (como el informe validado del área), «sin dato» si no está cargado; con filtros, el cálculo con las órdenes; el mes
    // EN CURSO = proyección con las órdenes, aparte: no se suma al acumulado ni cuenta para el promedio ni el mejor mes.
    const mesHoy = mesDe(hoy);
    const enCurso = mes === mesHoy;
    const mesesAnio = Array.from({ length: +mes.slice(5, 7) }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`);
    const calcular = (m: string) => resumenMes(contratos, m, filtros).prorrateado;
    const cifra = (m: string) => cifraDelMes(m, mesHoy, conFacturado, facturado, calcular);
    // Siempre un mes más que el presente (2026-12-28): con el mes en curso elegido se agrega el siguiente como proyección
    // (en diciembre cruza a enero). Las proyecciones no suman al acumulado (ver acumuladoAnio).
    const mesSiguiente = sumarMeses(mesHoy, 1);
    const ventasMes = (enCurso ? [...mesesAnio, mesSiguiente] : mesesAnio).map((m) => ({ mes: m, etiqueta: mesCorto(m), ...cifra(m) }));
    const acum = acumuladoAnio(ventasMes);
    // La cifra del mes es la misma que su columna en «Facturación mes a mes».
    const delMes = cifra(mes);
    const facturadoMes = delMes.valor;
    const previo = cifra(sumarMeses(mes, -1)).valor;
    const anioAntes = cifra(sumarMeses(mes, -12)).valor;
    // Conciliación: diferencia entre lo que calcula la plataforma y lo que anotó el área, en los meses del año que el área tiene.
    const conMeses = mesesAnio.filter((m) => facturado.has(m) && m < mesHoy && conFacturado);
    const sumaArea = r2(conMeses.reduce((a, m) => a + (facturado.get(m) ?? 0), 0));
    const sumaPlat = r2(conMeses.reduce((a, m) => a + resumenMes(contratos, m, filtros).prorrateado, 0));
    const conciliacion = conMeses.length ? { meses: conMeses.length, desde: conMeses[0], hasta: conMeses[conMeses.length - 1], area: sumaArea, plataforma: sumaPlat, diferencia: r2(sumaPlat - sumaArea), pct: sumaArea ? Math.round(((sumaPlat - sumaArea) / sumaArea) * 1000) / 10 : 0 } : null;

    const vigencia = vigenciaAl(contratos, corte, filtros);
    const cobros = await this.cobrosDetenidos(companyId, filtros, hoy);
    const matriz = matrizAnual(contratos, anio, filtros, anio === +mesHoy.slice(0, 4) ? sumarMeses(mesHoy, 1) : undefined);

    // Listado de órdenes (como la tabla «Listado maestro» del Excel)
    const ordenes = contratos
      .filter((c) => pasaFiltro(c, filtros))
      .map((c) => ({
        id: c.id, entidadId: c.entidadId, entidad: c.entidad, numero: c.numero, region: c.region, lugar: c.lugar, puestos: c.puestos,
        horas: c.horas, armamento: c.armamento, tiposArma: c.tiposArma ?? [], ciudad: c.ciudad ?? null, valorTotal: c.valorTotal, valorMensual: valorMensual(c) != null ? r2(valorMensual(c)!) : null,
        duracionMeses: duracionDe(c), inicio: c.inicio, fin: c.fin, curDevengado: c.curDevengado,
        curPendiente: duracionDe(c) != null && c.curDevengado != null ? Math.max(0, duracionDe(c)! - c.curDevengado) : null,
        estado: estadoDeOrden(c, corte), observacion: c.observacion, supervisor: c.supervisor,
        armasPorTipo: c.armasPorTipo, facturaMensualArea: c.facturaMensualArea ?? null, variacionEmisionCur: c.variacionEmisionCur ?? null,
        variacionDesembolso: c.variacionDesembolso ?? null, estadoArea: c.estadoArea ?? null, provincia: c.provincia,
        alerta: estadoDeOrden(c, corte) === 'VIGENTE' && c.fin! <= new Date(Date.parse(corte) + 30 * 86_400_000).toISOString().slice(0, 10) ? 'PROXIMO_A_FINALIZAR' : null,
      }));

    const PRIORIDAD: Record<string, number> = { VIGENTE: 0, PROXIMO_A_INICIAR: 1, FINALIZADO: 2, BAJA: 3, POR_COMPLETAR: 4 };
    ordenes.sort((a, b) => (PRIORIDAD[a.estado] ?? 9) - (PRIORIDAD[b.estado] ?? 9) || (a.fin ?? '').localeCompare(b.fin ?? '') || a.entidad.localeCompare(b.entidad, 'es'));

    // Faltantes de datos que impiden que el informe cuadre
    const datosFaltantes = {
      sinMonto: contratos.filter((c) => !c.baja && c.inicio && c.valorTotal == null).length,
      sinRegion: contratos.filter((c) => !c.baja && c.inicio && !c.region).length,
      sinHoras: contratos.filter((c) => !c.baja && c.inicio && !c.horas).length,
      porCompletar: contratos.filter((c) => (!filtros.tipo || c.tipoEntidad === filtros.tipo) && (!filtros.region || c.region === filtros.region) && esPorCompletarEco(c)).length,
      porCompletarIds: contratos.filter((c) => (!filtros.tipo || c.tipoEntidad === filtros.tipo) && (!filtros.region || c.region === filtros.region) && esPorCompletarEco(c)).map((c) => c.id),
      // Órdenes sin fechas reales (también las dadas de baja): no cuentan en ningún mes. Alimentan el aviso ámbar del Dashboard (2026-12-17).
      sinFechas: contratos
        .filter((c) => (!filtros.tipo || c.tipoEntidad === filtros.tipo) && (!filtros.region || c.region === filtros.region) && !tieneFechas(c))
        .map((c) => ({ id: c.id, numero: c.numero, entidad: c.entidad, baja: c.baja, finalizada: !c.baja && c.estadoContrato === 'FINALIZADO' })),
    };
    // Mes anterior (mismos filtros) para comparar regiones y entidades; y sector/tipo de cada entidad para la pestaña Entidades.
    const ant = resumenMes(contratos, sumarMeses(mes, -1), filtros);
    const listaAnt = new Map(ant.activos.map((a) => [a.entidadId, a.entidad]));
    const anterior = {
      mes: ant.mes, contratos: ant.contratos, entidades: ant.entidades, puestos: ant.puestos, prorrateado: ant.prorrateado, porRegion: ant.porRegion,
      lista: [...listaAnt.entries()].map(([entidadId, entidad]) => ({ entidadId, entidad })),
    };
    const entidadesInfo: Record<number, { tipo: string; sector: string | null }> = {};
    for (const c of contratos) entidadesInfo[c.entidadId] = { tipo: c.tipoEntidad, sector: c.sector ?? null };

    // Armas (inventario de Operaciones): solo si la persona también ve Operaciones.
    let armas: { total: number; porCategoria: { categoria: string; total: number; enBodega: number }[] } | null = null;
    if (await this.permissions.hasSectionAccess(user, 'OPERACIONES', 'view')) {
      try {
        const filas = await this.prisma.$queryRawUnsafe<any[]>(
          `SELECT COALESCE(categoria, 'SIN_CATEGORIA') AS categoria, COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE estado = 'DISPONIBLE')::int AS "enBodega"
             FROM "InvArma" WHERE "companyId" = $1 GROUP BY 1 ORDER BY 2 DESC`,
          companyId,
        );
        armas = { total: filas.reduce((a, f) => a + f.total, 0), porCategoria: filas.map((f) => ({ categoria: f.categoria, total: f.total, enBodega: f.enBodega })) };
      } catch {
        armas = null;
      }
    }

    // Alerta de asesor comercial (2026-12-17): provincias con N órdenes vigentes o más (N en Configuración). Cuenta todas las vigentes al
    // corte, sin los filtros de la pantalla: es un aviso de la empresa, no de la vista.
    const umbralProvincia = await this.config.umbralProvincia(companyId);
    const porProv = new Map<string, { provincia: string; contratos: number; puestos: number; ids: number[] }>();
    for (const c of contratos) {
      if (!c.provincia || estadoDeOrden(c, corte) !== 'VIGENTE') continue;
      const p = porProv.get(c.provincia) ?? { provincia: c.provincia, contratos: 0, puestos: 0, ids: [] };
      p.contratos++;
      p.puestos += c.puestos;
      p.ids.push(c.id);
      porProv.set(c.provincia, p);
    }
    const alertas = {
      umbralProvincia,
      provincias: [...porProv.values()].filter((p) => p.contratos >= umbralProvincia).sort((a, b) => b.contratos - a.contratos || a.provincia.localeCompare(b.provincia, 'es')),
    };

    return {
      mes,
      etiquetaMes: nombreMes(mes),
      corte,
      filtros,
      kpis: {
        ventasAnio: acum,
        mes: {
          facturado: facturadoMes, estimado: enCurso, origen: delMes.origen,
          prorrateado: actual.prorrateado, mensual: actual.mensual, contratos: actual.contratos, puestos: actual.puestos, entidades: actual.entidades,
          anterior: previo,
          variacion: facturadoMes != null && previo != null ? r2(facturadoMes - previo) : null,
          variacionPct: facturadoMes != null && previo ? r2(((facturadoMes - previo) / previo) * 100) : null,
          anioAnterior: anioAntes != null && anioAntes > 0 ? anioAntes : null,
          variacionAnioPct: facturadoMes != null && anioAntes != null && anioAntes > 0 ? r2(((facturadoMes - anioAntes) / anioAntes) * 100) : null,
        },
        vigencia,
        cobrosDetenidos: { casos: cobros.casos, valor: cobros.valor, porPaso: cobros.porPaso },
      },
      curHistorial: mesesHasta(mes, 12).flatMap((m) => { const c = (fotosGuardadas.get(m) as any)?.cur; return c ? [{ mes: m, casos: c.casos, valor: c.valor }] : []; }),
      resumenMes: actual,
      anterior,
      entidadesInfo,
      enCurso,
      conciliacion,
      servicio: servicioAl(contratos, mes, corte, filtros),
      vencimientos: vencimientosPorMes(contratos, corte, 6, filtros),
      entidadesMes: entidadesDelMes(actual),
      concentracion: concentracionAnio(contratos, anio, enCurso ? sumarMeses(mes, -1) : mes, filtros),
      // Órdenes y puestos vigentes al cierre de cada mes (al corte en el mes en curso): la misma cuenta que «vigentes» en todo el Dashboard.
      serieVigentes: meses12.map((m) => { const v = vigenciaAl(contratos, m === mes ? corte : ultimoDia(m), filtros); return { mes: m, etiqueta: mesCorto(m), ordenes: v.vigentes.ordenes, puestos: v.vigentes.puestos }; }),
      serie,
      ventasMes,
      cobros: cobros.items,
      matriz,
      ordenes,
      datosFaltantes,
      armas,
      alertas,
    };
  }

  /** Mismas cifras para exportar (Excel y PDF). */
  async paraExportar(user: Usuario, q: ConsultaEco) {
    const inf = await this.informe(user, q);
    // Lo de las demás pestañas del Dashboard (entidades, estado de contratos, puestos, entregas): el informe descargable lleva todo.
    let tablero: any = null;
    try {
      tablero = await this.dashboard.obtener(user, {
        tipo: q.tipo === 'PUBLICA' || q.tipo === 'PRIVADA' ? q.tipo : undefined,
        desde: `${inf.mes}-01`,
        hasta: ultimoDia(inf.mes),
      } as any);
    } catch (e) {
      this.logger.warn(`El informe se arma sin los datos de entidades y entregas: ${(e as Error).message}`);
    }
    return { informe: inf, tablero };
  }
}
