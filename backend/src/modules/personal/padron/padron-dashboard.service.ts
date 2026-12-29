import { BadRequestException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../utils/entidad-folder-format.util';
import { PadronCoreService } from './padron-core.service';
import { PadronPuestosService } from './padron-puestos.service';
import {
  AREA_ORG_ETIQUETA,
  DIAS_ENTRENAMIENTO_POR_VENCER,
  DOCUMENTOS_CLAVE,
  DocumentoLeido,
  TIPO_DOCUMENTO_ETIQUETA,
  documentosClaveFaltantes,
  periodosComoPersonas,
  MOTIVO_SIN_REGISTRAR,
  PeriodoLaboralFila,
  porcentajeRotacion,
  rangoDeMes,
} from './padron.util';

interface PersonaDash {
  id: number;
  nombre: string;
  cedula: string | null;
  claveRrhh: string | null;
  cargo: string | null;
  areaOrg: 'SEGURIDAD' | 'ADMINISTRATIVO';
  fechaIngreso: string | null;
  activo: boolean;
  fechaSalida: string | null;
  motivoSalidaId: number | null;
  provincia: string | null;
  driveCarpetaId: string | null;
  documentos: DocumentoLeido[] | null;
  induccionCompleta: boolean | null;
  nivelI: boolean | null;
  nivelII: boolean | null;
  entrenamientoVence: string | null;
  cuentaEntrenamiento: boolean;
}

interface Puesto {
  cedula: string;
  contratoId: number;
  contrato: string;
  entidad: string;
  provincia: string | null;
  tipo: string | null;
}

export interface FilaReparto {
  clave: string;
  etiqueta: string;
  activos: number;
  ingresos: number;
  salidas: number;
}

const SIN = 'Sin dato';
const hoyIso = () => new Date().toISOString().slice(0, 10);

/**
 * Dashboard de RRHH (2026-12-09): reemplaza el informe mensual. Todo sale del padrón único (OpGuardia) con sus fechas
 * reales de ingreso y salida, el motivo de cada salida, y los puestos/contratos de Operaciones. Sin histórico: arranca con
 * lo que haya (quien no tiene fecha de ingreso cuenta como activo desde siempre; quien salió sin fecha de salida no
 * cuenta en ningún mes y se avisa en «Datos por completar»).
 */
@Injectable()
export class PadronDashboardService {
  private readonly logger = new Logger(PadronDashboardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: PadronCoreService,
    private readonly puestosService: PadronPuestosService,
  ) {}

  async dashboard(companyId: number, mesCrudo?: string) {
    const rango = rangoDeMes(mesCrudo || hoyIso().slice(0, 7));
    if (!rango) throw new BadRequestException('El mes no es válido (usa AAAA-MM).');
    try {
      const motivos = await this.core.listarMotivos(companyId);
      const motivoPorId = new Map(motivos.map((m) => [m.id, m]));

      const personas = await this.prisma.$queryRaw<PersonaDash[]>`
        SELECT g."id", g."nombre", g."cedula", g."claveRrhh", g."cargo", g."areaOrg",
               to_char(g."fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", g."activo",
               to_char(g."fechaSalida", 'YYYY-MM-DD') AS "fechaSalida", g."motivoSalidaId", g."provincia",
               g."driveCarpetaId", c."documentos", g."induccionCompleta", g."nivelI", g."nivelII",
               to_char(g."entrenamientoVence", 'YYYY-MM-DD') AS "entrenamientoVence",
               COALESCE(rc."cuentaEntrenamiento", g."areaOrg" = 'SEGURIDAD') AS "cuentaEntrenamiento"
          FROM "OpGuardia" g
          LEFT JOIN "RrhhCargo" rc ON rc."companyId" = g."companyId" AND lower(rc."nombre") = lower(g."cargo")
          LEFT JOIN "RrhhDriveCarpeta" c ON c."companyId" = g."companyId" AND c."folderId" = g."driveCarpetaId"
         WHERE g."companyId" = ${companyId}`;

      const puestos = await this.prisma.$queryRaw<Puesto[]>`
        SELECT pg."cedula", ct."id" AS "contratoId", ct."numero" AS "contrato", e."nombre" AS "entidad", e."provincia", e."tipo"
          FROM "CPPuestoGuardia" pg
          JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
          JOIN "CPContrato" ct ON ct."id" = ps."contratoId"
          JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
         WHERE ps."companyId" = ${companyId} AND ct."estado" = 'ACTIVO'
         ORDER BY pg."id"`;
      const puestosPorClave = new Map<string, Puesto[]>();
      for (const p of puestos) puestosPorClave.set(p.cedula, [...(puestosPorClave.get(p.cedula) ?? []), p]);

      const asignaciones = await this.prisma.asignacionGuardia.findMany({
        where: { companyId, fechaFin: null },
        select: { cedula: true, entidad: { select: { nombre: true, tipo: true } } },
      });
      const asigPorClave = new Map(asignaciones.map((a) => [a.cedula, a.entidad]));

      // Movimientos del mes por PERIODO laboral (igual que «Altas y salidas» del Perfil): quien salió y volvió cuenta su salida pasada
      // y su reingreso. Así el Resumen y el Perfil dan la misma rotación. `personas` (una fila por persona) sigue para lo de «hoy».
      const periodosBd = await this.prisma.$queryRaw<PeriodoLaboralFila[]>`
        SELECT "personaId", to_char("fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", to_char("fechaSalida", 'YYYY-MM-DD') AS "fechaSalida", "motivoSalidaId"
          FROM "PersonaPeriodoLaboral" WHERE "companyId" = ${companyId}`;
      const filasPeriodo = periodosComoPersonas(personas, periodosBd);

      const cierre = rango.hasta;
      const activoEn = (p: PersonaDash, dia: string) => {
        if (p.fechaIngreso && p.fechaIngreso > dia) return false;
        if (p.activo) return true;
        return !!p.fechaSalida && p.fechaSalida > dia;
      };
      const ubicar = (p: PersonaDash) => {
        const colocaciones = [p.claveRrhh, p.cedula]
          .filter((k): k is string => !!k)
          .flatMap((k) => puestosPorClave.get(k) ?? []);
        const asig = [p.claveRrhh, p.cedula].map((k) => (k ? asigPorClave.get(k) : undefined)).find(Boolean);
        // Provincia: la de la entidad de su puesto (o la que encabeza su nombre); la escrita a mano en la persona queda de respaldo y,
        // al final, la de la asignación vieja de RRHH. Se deduce al leer: no se escribe nada y «Sin provincia» solo queda para quien no se puede deducir.
        const provincia = colocaciones.find((c) => c.provincia)?.provincia
          || (colocaciones[0] ? provinciaDeNombreEntidad(colocaciones[0].entidad) : null)
          || p.provincia
          || (asig ? provinciaDeNombreEntidad(asig.nombre) : null)
          || null;
        const tipo = colocaciones[0]?.tipo ?? asig?.tipo ?? null;
        return { colocaciones, provincia, tipo };
      };

      const activosInicio = filasPeriodo.filter((p) => activoEn(p, rango.cierreAnterior));
      const activosCierre = filasPeriodo.filter((p) => activoEn(p, cierre));
      const ingresos = filasPeriodo.filter((p) => p.fechaIngreso && p.fechaIngreso >= rango.desde && p.fechaIngreso <= cierre);
      const salidas = filasPeriodo.filter((p) => p.fechaSalida && p.fechaSalida >= rango.desde && p.fechaSalida <= cierre);
      const cuenta = (p: PersonaDash) => (p.motivoSalidaId ? (motivoPorId.get(p.motivoSalidaId)?.cuentaRotacion ?? true) : true);
      const salidasQueCuentan = salidas.filter(cuenta);
      const promedio = (activosInicio.length + activosCierre.length) / 2;

      // Salidas por motivo (incluye «Sin motivo» para las que no lo tienen).
      const porMotivo = new Map<string, { motivoId: number | null; nombre: string; cuentaRotacion: boolean; cantidad: number }>();
      for (const s of salidas) {
        const m = s.motivoSalidaId ? motivoPorId.get(s.motivoSalidaId) : null;
        const k = m ? String(m.id) : 'sin';
        const f = porMotivo.get(k) ?? { motivoId: m?.id ?? null, nombre: m?.nombre ?? 'Sin motivo registrado', cuentaRotacion: m?.cuentaRotacion ?? true, cantidad: 0 };
        f.cantidad++;
        porMotivo.set(k, f);
      }

      // Repartos: activos al cierre + ingresos y salidas del mes, por cada eje.
      const reparto = (clave: (p: PersonaDash) => string[]): FilaReparto[] => {
        const mapa = new Map<string, FilaReparto>();
        const f = (k: string) => {
          if (!mapa.has(k)) mapa.set(k, { clave: k, etiqueta: k, activos: 0, ingresos: 0, salidas: 0 });
          return mapa.get(k) as FilaReparto;
        };
        for (const p of activosCierre) for (const k of clave(p)) f(k).activos++;
        for (const p of ingresos) for (const k of clave(p)) f(k).ingresos++;
        for (const p of salidas) for (const k of clave(p)) f(k).salidas++;
        return [...mapa.values()].sort((a, b) => b.activos - a.activos || a.etiqueta.localeCompare(b.etiqueta, 'es'));
      };

      const porArea = reparto((p) => [AREA_ORG_ETIQUETA[p.areaOrg] ?? p.areaOrg]);
      const porCargo = reparto((p) => [p.cargo || 'Sin cargo']);
      const porProvincia = reparto((p) => [ubicar(p).provincia ?? SIN]);
      const porTipoNegocio = reparto((p) => {
        const t = ubicar(p).tipo;
        return [t === 'PUBLICA' ? 'Público' : t === 'PRIVADA' ? 'Privado' : SIN];
      });
      // Un guardia puede estar en más de un contrato: cuenta en cada uno (el total del eje puede superar a los activos).
      const porProyecto = reparto((p) => {
        const c = ubicar(p).colocaciones;
        if (!c.length) return [SIN];
        return [...new Set(c.map((x) => `${x.entidad} · ${x.contrato}`))];
      });

      // Documentación digital: sobre el personal de seguridad en servicio hoy (la misma base que la franja «con carpeta» de
      // Guardias; el personal administrativo tiene su propia carpeta en Personal Administrativo).
      const activosHoy = personas.filter((p) => p.activo && p.areaOrg !== 'ADMINISTRATIVO');
      const lectura = (
        await this.prisma.$queryRaw<{ terminadaEn: Date; conCarpeta: number; sinCarpeta: number; llamadasDrive: number; completa: boolean }[]>`
          SELECT "terminadaEn", "conCarpeta", "sinCarpeta", "llamadasDrive", "completa" FROM "RrhhDriveLectura"
           WHERE "companyId" = ${companyId} AND "estado" = 'LISTA' ORDER BY "id" DESC LIMIT 1`
      )[0];
      const conCarpeta = activosHoy.filter((p) => p.driveCarpetaId);
      const faltantesPorTipo = DOCUMENTOS_CLAVE.map((t) => ({ tipo: t, etiqueta: TIPO_DOCUMENTO_ETIQUETA[t], faltan: 0 }));
      const personasConFaltantes: { id: number; nombre: string; faltan: string[] }[] = [];
      for (const p of conCarpeta) {
        const faltan = documentosClaveFaltantes((p.documentos ?? []).map((d) => d.tipo));
        for (const t of faltan) faltantesPorTipo.find((x) => x.tipo === t)!.faltan++;
        if (faltan.length) personasConFaltantes.push({ id: p.id, nombre: p.nombre, faltan: faltan.map((t) => TIPO_DOCUMENTO_ETIQUETA[t]) });
      }
      const sinCarpeta = activosHoy.filter((p) => !p.driveCarpetaId);
      const documentacion = {
        leida: !!lectura,
        ultimaLectura: lectura?.terminadaEn ?? null,
        activos: activosHoy.length,
        conCarpeta: lectura ? conCarpeta.length : 0,
        sinCarpeta: lectura ? sinCarpeta.length : 0,
        porcentajeConCarpeta: lectura && activosHoy.length ? Math.round((conCarpeta.length / activosHoy.length) * 1000) / 10 : null,
        faltantesPorTipo,
        personasSinCarpeta: lectura ? sinCarpeta.map((p) => ({ id: p.id, nombre: p.nombre })).slice(0, 300) : [],
        personasConFaltantes: personasConFaltantes.slice(0, 300),
      };

      // Inducción: no hay registro por persona (queda para otra ronda); si hay capacitaciones de inducción del grupo, se muestran.
      const inducciones = await this.prisma.training.findMany({
        where: { companyId, type: { contains: 'INDUCCION', mode: 'insensitive' } },
        select: { id: true, name: true, completed: true, completedAt: true, dueDate: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      const induccion = {
        disponible: inducciones.length > 0,
        porPersona: false,
        total: inducciones.length,
        completadas: inducciones.filter((i) => i.completed).length,
        items: inducciones.map((i) => ({ id: i.id, nombre: i.name, completada: i.completed, fecha: (i.completedAt ?? i.dueDate)?.toISOString().slice(0, 10) ?? null })),
      };

      const fila = (p: PersonaDash) => {
        const u = ubicar(p);
        const m = p.motivoSalidaId ? motivoPorId.get(p.motivoSalidaId) : null;
        return {
          id: p.id,
          nombre: p.nombre,
          cedula: p.cedula && !/^(ID|TEMP|SC)-/i.test(p.cedula) ? p.cedula : '',
          cargo: p.cargo ?? '',
          area: AREA_ORG_ETIQUETA[p.areaOrg] ?? p.areaOrg,
          provincia: u.provincia ?? SIN,
          proyecto: u.colocaciones.length ? [...new Set(u.colocaciones.map((x) => `${x.entidad} · ${x.contrato}`))].join('; ') : '',
          fechaIngreso: p.fechaIngreso,
          fechaSalida: p.fechaSalida,
          motivo: m?.nombre ?? '',
          cuentaRotacion: p.fechaSalida ? cuenta(p) : null,
        };
      };

      // Capacitación por persona de los guardias ACTIVOS: solo entran quienes tienen al menos un dato (nulo = sin dato, no se inventa).
      const hoy = hoyIso();
      const en30 = new Date(Date.now() + DIAS_ENTRENAMIENTO_POR_VENCER * 86_400_000).toISOString().slice(0, 10);
      // Solo quienes tienen un cargo que cuenta para entrenamiento (Configuración de RRHH → Cargos).
      const paraEntrenar = personas.filter((p) => p.activo && p.cuentaEntrenamiento);
      const filasCap = paraEntrenar
        .filter((p) => (p.induccionCompleta !== null || p.nivelI !== null || p.nivelII !== null || p.entrenamientoVence !== null))
        .map((p) => ({
          personaId: p.id,
          induccion: p.induccionCompleta,
          nivelI: p.nivelI,
          nivelII: p.nivelII,
          entrenamientosVencidos: p.entrenamientoVence === null ? null : p.entrenamientoVence < hoy ? 1 : 0,
          entrenamientosPorVencer: p.entrenamientoVence === null ? null : p.entrenamientoVence >= hoy && p.entrenamientoVence <= en30 ? 1 : 0,
        }));
      const capacitacion = {
        disponible: filasCap.length > 0,
        columnas: ['induccion', 'nivelI', 'nivelII', 'entrenamientosVencidos', 'entrenamientosPorVencer'],
        filas: filasCap,
        enServicio: paraEntrenar.length,
      };

      const porPuesto = await this.puestosService
        .reparto(companyId)
        .then((r) => r.detalle.map((p) => ({ clave: `puesto-${p.puestoId}`, puesto: p.puesto, contrato: `${p.entidad} · ${p.contrato}`, sector: p.sector,
            provincia: p.provincia, tipoTurno: p.tipoTurno, tipo: p.tipo, requeridos: p.requeridos, asignados: p.asignados })))
        .catch(() => null);

      return {
        mes: rango.mes,
        desde: rango.desde,
        hasta: cierre,
        generadoEn: new Date().toISOString(),
        resumen: {
          ingresos: ingresos.length,
          salidas: salidas.length,
          salidasQueCuentan: salidasQueCuentan.length,
          balance: ingresos.length - salidas.length,
          activosInicio: activosInicio.length,
          activosCierre: activosCierre.length,
          promedioActivos: Math.round(promedio * 10) / 10,
          rotacionBruta: porcentajeRotacion(salidas.length, promedio),
          rotacionNeta: porcentajeRotacion(salidasQueCuentan.length, promedio),
        },
        salidasPorMotivo: [...porMotivo.values()].sort((a, b) => b.cantidad - a.cantidad),
        porArea,
        porCargo,
        porProvincia,
        porProyecto,
        porTipoNegocio,
        documentacion,
        induccion,
        detalle: { ingresos: ingresos.map(fila), salidas: salidas.map(fila) },
        // Lo que falta para que las cifras sean confiables (sin esto el Dashboard no miente, pero se queda corto).
        // Reparto por PUESTOS (no por persona): una fila por puesto de servicio de los contratos activos. El detalle por turno,
        // provincia, contrato y entidad está en GET dashboard/puestos. Si falla, el resto del Dashboard sigue.
        porPuesto,
        // Capacitación por persona: NO está en esta ronda. Se deja la forma lista y VACÍA (sin inventar datos) para cuando
        // exista: inducción, Nivel I y II y entrenamientos vencidos o por vencer, una fila por guardia.
        capacitacionPorPersona: capacitacion,
        porCompletar: {
          sinFechaIngreso: personas.filter((p) => p.activo && !p.fechaIngreso).length,
          bajasSinFechaSalida: personas.filter((p) => !p.activo && !p.fechaSalida).length,
          // Por salida (periodo), igual que «Sin motivo registrado» de Altas y salidas: cuenta el vacío y ese motivo de relleno.
          salidasSinMotivo: filasPeriodo.filter((p) => p.fechaSalida
            && (!p.motivoSalidaId || (motivoPorId.get(p.motivoSalidaId)?.nombre ?? MOTIVO_SIN_REGISTRAR) === MOTIVO_SIN_REGISTRAR)).length,
          sinCargo: personas.filter((p) => p.activo && !p.cargo).length,
        },
      };
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`dashboard de RRHH: ${(err as Error).message}`, (err as Error).stack);
      throw new InternalServerErrorException('No se pudo armar el Dashboard de RRHH. Inténtalo de nuevo.');
    }
  }
}
