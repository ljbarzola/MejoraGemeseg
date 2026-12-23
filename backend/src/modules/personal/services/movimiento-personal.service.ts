import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { datosPadronPorClave } from './padron-por-clave.util';
import {
  TipoMovimientoPersonal,
  EstadoMovimientoPersonal,
} from '@prisma/client';

interface CrearMovimientoInput {
  cedula: string;
  nombreGuardia: string;
  companyId: number;
  userId: number;
  origen: string;
}

@Injectable()
export class MovimientoPersonalService implements OnModuleInit {
  private readonly logger = new Logger(MovimientoPersonalService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Estado «No aplica» de un ítem (IESS, SUT, Isyplus, Sicosep…; headcount de RRHH, 2026-12-14): columna aditiva y nula que NO está en el
  // modelo Prisma (una revisión anterior del servidor sigue funcionando). Un ítem «No aplica» cuenta como resuelto para cerrar el caso.
  async onModuleInit() {
    try {
      await this.prisma.$executeRawUnsafe(`ALTER TABLE "MovimientoPersonalItem" ADD COLUMN IF NOT EXISTS "noAplica" BOOLEAN NOT NULL DEFAULT false`);
    } catch (err) {
      this.logger.warn(`No se pudo asegurar la columna «No aplica» de los movimientos: ${(err as Error).message}`);
    }
  }

  /** Suma `noAplica` a los ítems (la columna se lee aparte porque no está en el modelo Prisma). */
  private async conNoAplica<T extends { id: number; items: { id: number }[] }>(movimientos: T[]): Promise<T[]> {
    const ids = movimientos.flatMap((m) => m.items.map((i) => i.id));
    if (ids.length === 0) return movimientos;
    let marcados = new Set<number>();
    try {
      const filas = await this.prisma.$queryRaw<{ id: number }[]>`SELECT "id" FROM "MovimientoPersonalItem" WHERE "id" = ANY(${ids}::int[]) AND "noAplica" = true`;
      marcados = new Set(filas.map((f) => f.id));
    } catch {
      // Sin la columna todos salen como antes (noAplica = false).
    }
    return movimientos.map((m) => ({ ...m, items: m.items.map((i) => ({ ...i, noAplica: marcados.has(i.id) })) }));
  }

  async findAll(
    companyId: number,
    filters: { tipo?: string; estado?: string; cedula?: string },
  ) {
    const movimientos = await this.prisma.movimientoPersonal.findMany({
      where: {
        companyId,
        ...(filters.tipo
          ? { tipo: filters.tipo as TipoMovimientoPersonal }
          : {}),
        ...(filters.estado
          ? { estado: filters.estado as EstadoMovimientoPersonal }
          : {}),
        ...(filters.cedula ? { cedula: filters.cedula } : {}),
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });
    const conItems = await this.conNoAplica(movimientos);
    // Cédula real del padrón (la clave interna «ID-…» no es una cédula): así se ve igual que en Guardias.
    const padron = await datosPadronPorClave(this.prisma, companyId, conItems.map((m) => m.cedula));
    return conItems.map((m) => ({ ...m, cedulaReal: padron.get(m.cedula)?.cedulaReal ?? null }));
  }

  async findOne(id: number, companyId: number) {
    const movimiento = await this.prisma.movimientoPersonal.findFirst({
      where: { id, companyId },
      include: {
        items: { orderBy: { id: 'asc' } },
        creator: { select: { id: true, fullName: true } },
      },
    });
    if (!movimiento) throw new NotFoundException('Movimiento no encontrado');
    const [conItems] = await this.conNoAplica([movimiento]);
    const padron = await datosPadronPorClave(this.prisma, companyId, [movimiento.cedula]);
    return { ...conItems, cedulaReal: padron.get(movimiento.cedula)?.cedulaReal ?? null };
  }

  // Solo se puede cancelar/eliminar un caso mientras sigue EN_PROCESO — un
  // caso COMPLETADO ya pudo haber disparado efectos de negocio (cierre de
  // AsignacionGuardia en cerrarAsignacionSiSalidaCompletada) y es parte del
  // histórico de RRHH, así que no se toca. Es borrado físico (no un estado
  // CANCELADO): mientras está EN_PROCESO el caso todavía no tuvo ningún
  // efecto de negocio, así que no hace falta dejar rastro — y borrarlo libera
  // a la cédula para que un ENTRADA/SALIDA nuevo se pueda volver a crear (la
  // idempotencia de crear() reutiliza el caso EN_PROCESO existente si no se
  // elimina primero).
  async remove(id: number, companyId: number) {
    const movimiento = await this.prisma.movimientoPersonal.findFirst({
      where: { id, companyId },
    });
    if (!movimiento) throw new NotFoundException('Movimiento no encontrado');
    if (movimiento.estado !== 'EN_PROCESO') {
      throw new BadRequestException(
        'Solo se puede cancelar/eliminar un movimiento mientras está en proceso. Este ya fue completado.',
      );
    }
    await this.prisma.movimientoPersonal.delete({ where: { id } });
    return { success: true };
  }

  async crearEntrada(input: CrearMovimientoInput) {
    return this.crear('ENTRADA', input);
  }

  async crearSalida(input: CrearMovimientoInput) {
    return this.crear('SALIDA', input);
  }

  /**
   * Trámite de salida de una persona del padrón dada de baja (IESS, SUT…). Es el MISMO que abre la baja de RRHH y ahora también la
   * de Operaciones y Custodias (2026-12-14): un solo lugar para armar la clave y el origen. Idempotente (ya hay uno abierto → lo devuelve).
   */
  async crearSalidaDePadron(
    companyId: number,
    userId: number,
    persona: { id: number; nombre: string; cedula: string | null; claveRrhh: string | null },
  ) {
    return this.crearSalida({
      cedula: persona.claveRrhh ?? persona.cedula ?? `ID-P${persona.id}`,
      nombreGuardia: persona.nombre,
      companyId,
      userId,
      origen: 'PADRON_SALIDA',
    });
  }

  private async crear(
    tipo: TipoMovimientoPersonal,
    input: CrearMovimientoInput,
  ) {
    const abierto = await this.prisma.movimientoPersonal.findFirst({
      where: {
        companyId: input.companyId,
        cedula: input.cedula,
        tipo,
        estado: 'EN_PROCESO',
      },
      include: { items: true },
    });
    if (abierto) return abierto;

    const sistemas = await this.prisma.sistemaVerificacion.findMany({
      where: { companyId: input.companyId, activo: true },
      orderBy: { orden: 'asc' },
    });

    // Sin sistemas configurados no hay nada que marcar — el caso nace
    // COMPLETADO de una vez en vez de quedar EN_PROCESO para siempre sin
    // ningún ítem que tocar (antes se quedaba trabado ahí: ver
    // MovimientoDetalleModal, que ya avisa "no hay sistemas configurados").
    const estadoInicial = sistemas.length === 0 ? 'COMPLETADO' : 'EN_PROCESO';

    const movimiento = await this.prisma.movimientoPersonal.create({
      data: {
        cedula: input.cedula,
        nombreGuardia: input.nombreGuardia,
        tipo,
        estado: estadoInicial,
        completadoAt: estadoInicial === 'COMPLETADO' ? new Date() : null,
        origen: input.origen,
        companyId: input.companyId,
        createdBy: input.userId,
        items: {
          create: sistemas.map((s) => ({
            sistemaVerificacionId: s.id,
            nombreSistema: s.nombre,
          })),
        },
      },
      include: { items: true },
    });

    if (estadoInicial === 'COMPLETADO') {
      await this.cerrarAsignacionSiSalidaCompletada(
        input.companyId,
        input.cedula,
        tipo,
      );
    }

    return movimiento;
  }

  // Un guardia con una SALIDA ya completada ya no trabaja para la empresa —
  // su asignación a entidad (si seguía activa porque el sync de Drive todavía
  // no reflejó que salió) se cierra aquí mismo, en vez de esperar a que
  // alguien borre su carpeta de Drive y corra una sincronización. Nunca se
  // reabre sola si luego se desmarca un ítem — reabrir requiere una ENTRADA
  // nueva o que el sync la detecte de nuevo en una carpeta.
  private async cerrarAsignacionSiSalidaCompletada(
    companyId: number,
    cedula: string,
    tipo: TipoMovimientoPersonal,
  ) {
    if (tipo !== 'SALIDA') return;
    await this.prisma.asignacionGuardia.updateMany({
      where: { companyId, cedula, fechaFin: null },
      data: { fechaFin: new Date() },
    });
  }

  // Cédulas cuyo movimiento MÁS RECIENTE es una SALIDA ya COMPLETADA — se
  // consideran "fuera" y se ocultan por defecto en Listado de Guardias
  // (mientras la salida está EN_PROCESO, o si lo último fue una ENTRADA,
  // el guardia se sigue mostrando como activo).
  async getCedulasFuera(companyId: number): Promise<string[]> {
    const movimientos = await this.prisma.movimientoPersonal.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      select: { cedula: true, tipo: true, estado: true },
    });

    const vistas = new Set<string>();
    const fuera: string[] = [];
    for (const m of movimientos) {
      if (vistas.has(m.cedula)) continue;
      vistas.add(m.cedula);
      if (m.tipo === 'SALIDA' && m.estado === 'COMPLETADO') {
        fuera.push(m.cedula);
      }
    }
    return fuera;
  }

  // Misma regla que getCedulasFuera pero para una sola cédula (usado por la
  // Ficha Personal para mostrar "Activo: Sí/No") — comparte el criterio en
  // vez de reimplementarlo, para que ambas vistas nunca diverjan.
  async isActivo(companyId: number, cedula: string): Promise<boolean> {
    const ultimo = await this.prisma.movimientoPersonal.findFirst({
      where: { companyId, cedula },
      orderBy: { createdAt: 'desc' },
      select: { tipo: true, estado: true },
    });
    if (!ultimo) return true;
    return !(ultimo.tipo === 'SALIDA' && ultimo.estado === 'COMPLETADO');
  }

  async toggleItem(
    movimientoId: number,
    itemId: number,
    data: { completado: boolean; notas?: string; noAplica?: boolean },
    companyId: number,
    userId: number,
  ) {
    const movimiento = await this.prisma.movimientoPersonal.findFirst({
      where: { id: movimientoId, companyId },
      include: { items: true },
    });
    if (!movimiento) throw new NotFoundException('Movimiento no encontrado');
    const item = movimiento.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Ítem no encontrado');

    await this.prisma.movimientoPersonalItem.update({
      where: { id: itemId },
      data: {
        completado: data.completado,
        notas: data.notas ?? item.notas,
        completadoPor: data.completado ? userId : null,
        completadoAt: data.completado ? new Date() : null,
      },
    });
    // «No aplica» solo vale marcado como resuelto; al desmarcar el ítem (o marcarlo «Hecho») se quita.
    if (data.noAplica !== undefined || !data.completado) {
      const noAplica = data.completado && data.noAplica === true;
      await this.prisma.$executeRaw`UPDATE "MovimientoPersonalItem" SET "noAplica" = ${noAplica} WHERE "id" = ${itemId}`;
    }

    const items = await this.prisma.movimientoPersonalItem.findMany({
      where: { movimientoId },
    });
    const todoCompletado = items.length > 0 && items.every((i) => i.completado);
    const nuevoEstado = todoCompletado ? 'COMPLETADO' : 'EN_PROCESO';
    if (nuevoEstado !== movimiento.estado) {
      await this.prisma.movimientoPersonal.update({
        where: { id: movimientoId },
        data: {
          estado: nuevoEstado,
          completadoAt: todoCompletado ? new Date() : null,
        },
      });
      if (nuevoEstado === 'COMPLETADO') {
        await this.cerrarAsignacionSiSalidaCompletada(
          companyId,
          movimiento.cedula,
          movimiento.tipo,
        );
      }
    }

    return this.findOne(movimientoId, companyId);
  }
}
