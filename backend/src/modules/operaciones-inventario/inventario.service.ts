import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import {
  ActualizarArmaDto,
  ActualizarArticuloDto,
  AsignarArmaDto,
  CrearArmaDto,
  CrearArticuloDto,
  CrearMovimientoDto,
  InspeccionArmaDto,
  EnviarAPuestoDto,
  InspeccionLoteDto,
  MoverArmaDto,
  RetirarDePuestoDto,
  ListarMovimientosQueryDto,
  MantenimientoArmaDto,
  ReactivarArmaDto,
} from './dto/inventario.dto';
import {
  claveTenedor,
  cruzaMinimo,
  DIAS_PLAN_CADUCIDAD,
  diasEntre,
  efectoBodega,
  estadoCaducidad,
  estadoMantenimiento,
  estadoPermiso,
  fechaMantenimientoValida,
  ETIQUETA_ITEM_INSPECCION,
  ITEMS_INSPECCION,
  lotesDeCaducidad,
  MAX_PIEZAS_MANTENIMIENTO,
  MESES_MANTENIMIENTO_DEFECTO,
  MESES_INSPECCION_DEFECTO,
  ultimaRevision,
  diasDesde,
  inspeccionPendiente,
  sumarMeses,
  motivosNoOperativa,
  situacionMantenimiento,
  resultadoInspeccion,
  type MomentoInspeccion,
  proximoMantenimiento,
  estadoStock,
  motivoNoSePuede,
  requiereCorreccion,
  pluralUnidad,
  reposicionSugerida,
  saldoBodega,
  saldosPorTenedor,
  totalEntregado,
  type EstadoMantenimiento,
  type MovimientoCalculo,
} from './inventario.util';
import { esSinFechas } from '../contratacion-publica/contratos/contratos.service';
import { regionDeProvincia } from '../contratacion-publica/dashboard/economista/cp-region.util';
import { claseEquipo, indicePuestosPorNombre, normalizarPuesto, puestoDeRegistro, puestoDeTenedor, type ClaseEquipo } from './inventario-puestos.util';
import { lotesDeTenedor, lotesEnBodega, type MovLote } from './inventario-lotes.util';

/** Lo que un arma guarda en columnas que Prisma no conoce: permiso de porte y de dónde vino. */
export interface ExtraArma {
  permisoPorteNumero: string | null;
  permisoPorteVence: string | null;
  origen: string | null;
}

/** Lo que de una fila de «Dotación del contrato» necesita el resumen por contrato. */
export interface FilaDeDotacion {
  contratoId: number;
  articulo: string;
  categoria: string | null;
  clase: string | null;
  serie: string | null;
}

export interface ActorInventario {
  userId: number;
  companyId: number;
  nombre: string;
}

const aFecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const aISO = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
/** Hoy en Ecuador (UTC-5, sin horario de verano). */
const hoyEcuador = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);

const limpiar = (v: string | null | undefined) => {
  const t = (v ?? '').trim();
  return t ? t : null;
};

/** Código de error de Prisma sin importar su clase (varía entre versiones). */
const codigoPrisma = (err: unknown) => (err as { code?: string }).code;

type MovSimple = {
  tipo: string;
  cantidad: number;
  puestoId: number | null;
  puestoNombre: string | null;
  guardiaCedula: string | null;
};

const aCalculo = (m: MovSimple): MovimientoCalculo => ({
  tipo: m.tipo,
  cantidad: m.cantidad,
  tenedor: claveTenedor({ puestoId: m.puestoId, guardiaCedula: m.guardiaCedula, puestoNombre: m.puestoNombre }),
});

@Injectable()
export class InventarioService {
  private readonly logger = new Logger(InventarioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly permissions: PermissionsService,
  ) {}

  // ───────────────────────── Artículos (uniformes, implementos, municiones) ─────────────────────────

  private vistaArticulo(
    a: {
      id: number;
      tipo: string;
      nombre: string;
      variante: string;
      unidad: string;
      stockMinimo: number;
      stockMaximo: number | null;
      activo: boolean;
      movimientos: MovSimple[];
    },
  ) {
    const movs = a.movimientos.map(aCalculo);
    const enBodega = saldoBodega(movs);
    const entregado = totalEntregado(movs);
    const estado = estadoStock(enBodega, a.stockMinimo, a.stockMaximo);
    const huboEntradas = a.movimientos.some((m) => m.tipo === 'ENTRADA');
    const alerta = estado === 'BAJO_MINIMO' || (estado === 'SIN_STOCK' && (a.stockMinimo > 0 || huboEntradas));
    return {
      id: a.id,
      tipo: a.tipo,
      nombre: a.nombre,
      variante: a.variante,
      unidad: a.unidad,
      stockMinimo: a.stockMinimo,
      stockMaximo: a.stockMaximo,
      activo: a.activo,
      enBodega,
      entregado,
      total: enBodega + entregado,
      estado,
      alerta,
      reponer: alerta ? reposicionSugerida(enBodega, a.stockMinimo, a.stockMaximo) : 0,
    };
  }

  async listarArticulos(companyId: number) {
    const articulos = await this.prisma.invArticulo.findMany({
      where: { companyId },
      orderBy: [{ tipo: 'asc' }, { nombre: 'asc' }, { variante: 'asc' }],
      include: {
        movimientos: { select: { tipo: true, cantidad: true, puestoId: true, puestoNombre: true, guardiaCedula: true } },
      },
    });
    const vidas = await this.vidasUtiles(companyId);
    return articulos.map((a) => ({ ...this.vistaArticulo(a), vidaUtilMeses: vidas.get(a.id) ?? null }));
  }

  /** Meses de vida útil de cada artículo que caduca (columna nueva que Prisma no conoce: se lee con SQL). */
  private async vidasUtiles(companyId: number): Promise<Map<number, number>> {
    const filas = await this.prisma.$queryRaw<{ id: number; vidaUtilMeses: number }[]>`
      SELECT "id", "vidaUtilMeses" FROM "InvArticulo" WHERE "companyId" = ${companyId} AND "vidaUtilMeses" IS NOT NULL`;
    return new Map(filas.map((f) => [f.id, f.vidaUtilMeses]));
  }

  private async guardarVidaUtil(companyId: number, id: number, vidaUtilMeses: number | null) {
    await this.prisma.$executeRaw`UPDATE "InvArticulo" SET "vidaUtilMeses" = ${vidaUtilMeses} WHERE "id" = ${id} AND "companyId" = ${companyId}`;
  }

  async crearArticulo(companyId: number, dto: CrearArticuloDto) {
    const nombre = dto.nombre.trim();
    if (!nombre) throw new BadRequestException('Escribe el nombre del artículo.');
    this.validarMinMax(dto.stockMinimo ?? 0, dto.stockMaximo ?? null);
    try {
      const a = await this.prisma.invArticulo.create({
        data: {
          companyId,
          tipo: dto.tipo,
          nombre,
          variante: (dto.variante ?? '').trim(),
          unidad: (dto.unidad ?? '').trim() || 'unidad',
          stockMinimo: dto.stockMinimo ?? 0,
          stockMaximo: dto.stockMaximo ?? null,
        },
        include: { movimientos: { select: { tipo: true, cantidad: true, puestoId: true, puestoNombre: true, guardiaCedula: true } } },
      });
      if (dto.vidaUtilMeses) await this.guardarVidaUtil(companyId, a.id, dto.vidaUtilMeses);
      return { ...this.vistaArticulo(a), vidaUtilMeses: dto.vidaUtilMeses ?? null };
    } catch (err) {
      if (codigoPrisma(err) === 'P2002')
        throw new BadRequestException('Ya existe ese artículo con esa talla o variante.');
      throw err;
    }
  }

  async actualizarArticulo(companyId: number, id: number, dto: ActualizarArticuloDto) {
    const actual = await this.prisma.invArticulo.findFirst({ where: { id, companyId } });
    if (!actual) throw new NotFoundException('Artículo no encontrado.');
    const minimo = dto.stockMinimo ?? actual.stockMinimo;
    const maximo = dto.stockMaximo === undefined ? actual.stockMaximo : dto.stockMaximo;
    this.validarMinMax(minimo, maximo);
    if (dto.nombre !== undefined && !dto.nombre.trim()) throw new BadRequestException('Escribe el nombre del artículo.');
    try {
      const a = await this.prisma.invArticulo.update({
        where: { id },
        data: {
          ...(dto.nombre !== undefined ? { nombre: dto.nombre.trim() } : {}),
          ...(dto.variante !== undefined ? { variante: dto.variante.trim() } : {}),
          ...(dto.unidad !== undefined ? { unidad: dto.unidad.trim() || 'unidad' } : {}),
          stockMinimo: minimo,
          stockMaximo: maximo,
          ...(dto.activo !== undefined ? { activo: !!dto.activo } : {}),
        },
        include: { movimientos: { select: { tipo: true, cantidad: true, puestoId: true, puestoNombre: true, guardiaCedula: true } } },
      });
      if (dto.vidaUtilMeses !== undefined) await this.guardarVidaUtil(companyId, id, dto.vidaUtilMeses ?? null);
      const vida = (await this.vidasUtiles(companyId)).get(id) ?? null;
      return { ...this.vistaArticulo(a), vidaUtilMeses: vida };
    } catch (err) {
      if (codigoPrisma(err) === 'P2002')
        throw new BadRequestException('Ya existe ese artículo con esa talla o variante.');
      throw err;
    }
  }

  private validarMinMax(minimo: number, maximo: number | null) {
    if (maximo != null && maximo > 0 && maximo < minimo)
      throw new BadRequestException('El máximo no puede ser menor que el mínimo.');
  }

  // ───────────────────────── Movimientos (kardex) ─────────────────────────

  async listarMovimientos(companyId: number, q: ListarMovimientosQueryDto) {
    const filas = await this.prisma.invMovimiento.findMany({
      where: {
        companyId,
        ...(q.articuloId ? { articuloId: q.articuloId } : {}),
        ...(q.tipo ? { tipo: q.tipo } : {}),
        ...(q.desde || q.hasta
          ? { fecha: { ...(q.desde ? { gte: aFecha(q.desde) } : {}), ...(q.hasta ? { lte: aFecha(q.hasta) } : {}) } }
          : {}),
      },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      take: 500,
      include: { articulo: { select: { nombre: true, variante: true, tipo: true, unidad: true } } },
    });
    return filas.map((m) => ({
      id: m.id,
      articuloId: m.articuloId,
      articulo: m.articulo.nombre,
      variante: m.articulo.variante,
      tipoArticulo: m.articulo.tipo,
      unidad: m.articulo.unidad,
      tipo: m.tipo,
      cantidad: m.cantidad,
      fecha: aISO(m.fecha),
      puestoId: m.puestoId,
      puestoNombre: m.puestoNombre,
      guardiaNombre: m.guardiaNombre,
      guardiaCedula: m.guardiaCedula,
      estadoDevuelto: m.estadoDevuelto,
      motivo: m.motivo,
      documento: m.documento,
      porNombre: m.porNombre,
      createdAt: m.createdAt,
    }));
  }

  /** Registra un movimiento validando contra el saldo, todo dentro de una transacción con el artículo bloqueado. */
  async registrarMovimiento(actor: ActorInventario, dto: CrearMovimientoDto) {
    const hoy = hoyEcuador();
    const fecha = dto.fecha ?? hoy;
    if (fecha > hoy) throw new BadRequestException('La fecha del movimiento no puede ser futura.');

    const esAjuste = dto.tipo === 'AJUSTE';
    if (esAjuste) {
      if (dto.cantidad === 0) throw new BadRequestException('El ajuste no puede ser cero.');
      if (!limpiar(dto.motivo)) throw new BadRequestException('Explica el motivo del ajuste.');
    } else if (dto.cantidad <= 0) {
      throw new BadRequestException('La cantidad debe ser mayor que cero.');
    }
    if (dto.tipo === 'BAJA' && !limpiar(dto.motivo))
      throw new BadRequestException('Explica el motivo de la baja (dañado, perdido, consumido...).');
    // Caducidad del lote: solo tiene sentido al entrar mercadería (fecha real entre 1950 y 2100).
    const vence = dto.tipo === 'ENTRADA' && dto.vence ? dto.vence : null;
    if (vence && !fechaMantenimientoValida(vence)) throw new BadRequestException('La fecha de caducidad no es válida.');

    // Quien recibe o devuelve. Entrada y ajuste son de la bodega: no llevan tenedor.
    const usaTenedor = dto.tipo === 'ENTREGA' || dto.tipo === 'DEVOLUCION' || dto.tipo === 'BAJA';
    let puestoId: number | null = null;
    let puestoNombre: string | null = null;
    let guardiaCedula: string | null = null;
    let guardiaNombre: string | null = null;
    if (usaTenedor) {
      guardiaCedula = limpiar(dto.guardiaCedula);
      guardiaNombre = limpiar(dto.guardiaNombre);
      if (guardiaCedula && !guardiaNombre) throw new BadRequestException('Falta el nombre del guardia.');
      if (dto.puestoId != null) {
        const p = await this.prisma.cPPuestoServicio.findFirst({
          where: { id: dto.puestoId, companyId: actor.companyId },
          select: { id: true, nombre: true },
        });
        if (!p) throw new BadRequestException('El puesto elegido no existe.');
        puestoId = p.id;
        puestoNombre = p.nombre;
      }
      // Un puesto escrito solo con su nombre (inventario cargado del Excel sin enlazar): solo para devolver lo que ya tenía.
      if (puestoId == null && !guardiaCedula && dto.tipo === 'DEVOLUCION') puestoNombre = limpiar(dto.puestoNombre);
      if (!guardiaCedula && puestoId == null && !puestoNombre && dto.tipo !== 'BAJA')
        throw new BadRequestException('Elige a quién se entrega o quién devuelve: un guardia o un puesto.');
    }

    const resultado = await this.prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw<{ id: number }[]>`SELECT "id" FROM "InvArticulo" WHERE "id" = ${dto.articuloId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
      if (lock.length === 0) throw new NotFoundException('Artículo no encontrado.');
      const art = await tx.invArticulo.findUniqueOrThrow({ where: { id: dto.articuloId } });
      if (!art.activo && (dto.tipo === 'ENTRADA' || dto.tipo === 'ENTREGA'))
        throw new BadRequestException('Este artículo está desactivado: actívalo para registrar entradas o entregas.');

      const movs = (
        await tx.invMovimiento.findMany({
          where: { articuloId: art.id },
          select: { tipo: true, cantidad: true, puestoId: true, puestoNombre: true, guardiaCedula: true },
        })
      ).map(aCalculo);
      const antes = saldoBodega(movs);
      const tenedor = usaTenedor ? claveTenedor({ puestoId, guardiaCedula, puestoNombre }) : null;
      const unidad = art.unidad;

      if (dto.tipo === 'ENTREGA' && dto.cantidad > antes)
        throw new BadRequestException(`En el rastrillo solo hay ${antes} ${pluralUnidad(unidad, antes)} de ${art.nombre}.`);
      if (dto.tipo === 'AJUSTE' && antes + dto.cantidad < 0)
        throw new BadRequestException(`El ajuste dejaría el rastrillo en negativo (hay ${antes}).`);
      if (dto.tipo === 'BAJA' && !tenedor && dto.cantidad > antes)
        throw new BadRequestException(`En el rastrillo solo hay ${antes} ${pluralUnidad(unidad, antes)} de ${art.nombre}.`);
      if ((dto.tipo === 'DEVOLUCION' || (dto.tipo === 'BAJA' && tenedor)) && tenedor) {
        const tiene = saldosPorTenedor(movs).get(tenedor) ?? 0;
        if (dto.cantidad > tiene)
          throw new BadRequestException(
            `${guardiaNombre ?? puestoNombre ?? 'Quien indicaste'} solo tiene ${tiene} de ${art.nombre}.`,
          );
      }

      // Lote (Inventario UX): al entregar lo que caduca se descuenta de un lote concreto; al devolver o dar de baja lo que tenía
      // alguien, vuelve el lote más viejo que le queda. El lote queda anotado en la columna `vence` del movimiento.
      let venceMov: string | null = vence;
      const sacaDeLote = dto.tipo === 'ENTREGA' || ((dto.tipo === 'DEVOLUCION' || dto.tipo === 'BAJA') && !!tenedor);
      if (sacaDeLote) {
        const filas = await tx.$queryRaw<
          { tipo: string; cantidad: number; fecha: Date; vence: Date | null; puestoId: number | null; puestoNombre: string | null; guardiaCedula: string | null }[]
        >`
          SELECT "tipo", "cantidad", "fecha", "vence", "puestoId", "puestoNombre", "guardiaCedula" FROM "InvMovimiento"
          WHERE "articuloId" = ${art.id} AND "companyId" = ${actor.companyId} ORDER BY "fecha", "id"`;
        const movsLote: MovLote[] = filas.map((m) => ({
          tipo: m.tipo,
          cantidad: m.cantidad,
          fecha: aISO(m.fecha)!,
          vence: aISO(m.vence),
          tenedor: claveTenedor({ puestoId: m.puestoId, guardiaCedula: m.guardiaCedula, puestoNombre: m.puestoNombre }),
        }));
        const vidas = await tx.$queryRaw<{ v: number | null }[]>`SELECT "vidaUtilMeses" AS v FROM "InvArticulo" WHERE "id" = ${art.id} AND "companyId" = ${actor.companyId}`;
        if (dto.tipo === 'ENTREGA') {
          const lotes = lotesEnBodega(movsLote, vidas[0]?.v ?? null).filter((l) => l.disponible > 0);
          if (dto.lote) {
            const l = lotes.find((x) => x.vence === dto.lote);
            if (!l) throw new BadRequestException('Ese lote ya no tiene unidades en el rastrillo. Elige otro.');
            if (l.disponible < dto.cantidad)
              throw new BadRequestException(`El lote que vence el ${l.vence} solo tiene ${l.disponible} en el rastrillo.`);
            if (l.vence < hoy && !dto.confirmarVencido)
              throw new BadRequestException('Ese lote está vencido. Confirma que quieres entregarlo de todos modos.');
            venceMov = l.vence;
          } else if (lotes.length > 0) {
            const vigentes = lotes.filter((l) => l.vence >= hoy);
            const elegido = vigentes.find((l) => l.disponible >= dto.cantidad) ?? vigentes[0];
            if (!elegido) throw new BadRequestException('En el rastrillo solo quedan unidades vencidas. Elige el lote y confirma que las entregas.');
            venceMov = elegido.vence;
          }
        } else if (tenedor) {
          venceMov = dto.lote ?? lotesDeTenedor(movsLote, tenedor)[0]?.vence ?? null;
        }
      }

      const base = {
        companyId: actor.companyId,
        articuloId: art.id,
        fecha: aFecha(fecha),
        puestoId,
        puestoNombre,
        guardiaCedula,
        guardiaNombre,
        documento: limpiar(dto.documento),
        porId: actor.userId,
        porNombre: actor.nombre,
      };
      const creado = await tx.invMovimiento.create({
        data: {
          ...base,
          tipo: dto.tipo,
          cantidad: dto.cantidad,
          estadoDevuelto: dto.tipo === 'DEVOLUCION' ? (dto.estadoDevuelto ?? 'USADO') : null,
          motivo: limpiar(dto.motivo),
        },
      });
      if (venceMov) await tx.$executeRaw`UPDATE "InvMovimiento" SET "vence" = ${venceMov}::date WHERE "id" = ${creado.id} AND "companyId" = ${actor.companyId}`;
      let despues = antes + efectoBodega({ tipo: dto.tipo, cantidad: dto.cantidad, tenedor });

      // Lo devuelto dañado no sirve: vuelve a la bodega y sale de inmediato como baja, para que el kardex lo muestre.
      if (dto.tipo === 'DEVOLUCION' && dto.estadoDevuelto === 'DANADO') {
        await tx.invMovimiento.create({
          data: {
            companyId: actor.companyId,
            articuloId: art.id,
            tipo: 'BAJA',
            cantidad: dto.cantidad,
            fecha: aFecha(fecha),
            motivo: 'Devuelto dañado',
            porId: actor.userId,
            porNombre: actor.nombre,
          },
        });
        despues -= dto.cantidad;
      }

      return { movimientoId: creado.id, art, antes, despues, lote: venceMov };
    });

    if (cruzaMinimo(resultado.antes, resultado.despues, resultado.art.stockMinimo)) {
      await this.avisarBajoMinimo(actor, resultado.art, resultado.despues);
    }
    return {
      movimientoId: resultado.movimientoId,
      lote: resultado.lote,
      stock: resultado.despues,
      estado: estadoStock(resultado.despues, resultado.art.stockMinimo, resultado.art.stockMaximo),
    };
  }

  /** Aviso por la campana cuando un artículo llega al mínimo. Si falla, el movimiento ya quedó guardado. */
  private async avisarBajoMinimo(
    actor: ActorInventario,
    art: { id: number; nombre: string; variante: string; unidad: string; stockMinimo: number },
    stock: number,
  ) {
    try {
      const destinatarios = (
        await this.permissions.getCompanyUserIdsWithWriteAccess(actor.companyId, 'OPERACIONES')
      ).filter((u) => u !== actor.userId);
      if (destinatarios.length === 0) return;
      const nombre = art.variante ? `${art.nombre} (${art.variante})` : art.nombre;
      const message =
        stock <= 0
          ? `Se agotó ${nombre} en el rastrillo.`
          : `Quedan ${stock} ${pluralUnidad(art.unidad, stock)} de ${nombre} en el rastrillo; el mínimo es ${art.stockMinimo}.`;
      for (const userId of destinatarios) {
        await this.notifications.create({
          userId,
          companyId: actor.companyId,
          title: 'Inventario bajo el mínimo',
          message,
          link: '/operaciones/inventario?pestana=existencias',
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar del artículo ${art.id} bajo el mínimo: ${(err as Error).message}`);
    }
  }

  /** Quién tiene qué: lo entregado y aún no devuelto, por guardia o por puesto. */
  async tenencias(companyId: number, articuloId?: number) {
    const filas = await this.prisma.invMovimiento.findMany({
      where: { companyId, ...(articuloId ? { articuloId } : {}), tipo: { in: ['ENTREGA', 'DEVOLUCION', 'BAJA'] } },
      orderBy: { id: 'asc' },
      include: { articulo: { select: { nombre: true, variante: true, tipo: true, unidad: true } } },
    });
    // Lote de cada entrega (columna `vence`, que Prisma no conoce): sirve para decir cuándo caduca lo que tiene cada quien.
    const venceDe = new Map(
      (
        await this.prisma.$queryRaw<{ id: number; vence: Date }[]>`
          SELECT "id", "vence" FROM "InvMovimiento" WHERE "companyId" = ${companyId} AND "vence" IS NOT NULL AND "tipo" IN ('ENTREGA', 'DEVOLUCION', 'BAJA')`
      ).map((f) => [f.id, aISO(f.vence)!] as const),
    );
    const lotesPor = new Map<string, Map<string, number>>();
    const grupos = new Map<
      string,
      { articuloId: number; articulo: string; variante: string; tipoArticulo: string; unidad: string; tenedor: string; tenedorTipo: 'GUARDIA' | 'PUESTO'; nombre: string; cedula: string | null; puestoId: number | null; puestoNombre: string | null; cantidad: number; ultimaFecha: string | null }
    >();
    for (const m of filas) {
      const clave = claveTenedor({ puestoId: m.puestoId, guardiaCedula: m.guardiaCedula, puestoNombre: m.puestoNombre });
      if (!clave) continue;
      const k = `${m.articuloId}|${clave}`;
      const efecto = m.tipo === 'ENTREGA' ? m.cantidad : -m.cantidad;
      const g = grupos.get(k) ?? {
        articuloId: m.articuloId,
        articulo: m.articulo.nombre,
        variante: m.articulo.variante,
        tipoArticulo: m.articulo.tipo,
        unidad: m.articulo.unidad,
        tenedor: clave,
        tenedorTipo: clave.startsWith('G:') ? ('GUARDIA' as const) : ('PUESTO' as const),
        nombre: m.guardiaNombre ?? m.puestoNombre ?? '',
        cedula: m.guardiaCedula,
        puestoId: m.puestoId,
        puestoNombre: m.puestoNombre,
        cantidad: 0,
        ultimaFecha: null,
      };
      g.cantidad += efecto;
      const venceLote = venceDe.get(m.id);
      if (venceLote) {
        const lotes = lotesPor.get(k) ?? new Map<string, number>();
        lotes.set(venceLote, (lotes.get(venceLote) ?? 0) + efecto);
        lotesPor.set(k, lotes);
      }
      if (m.tipo === 'ENTREGA') g.ultimaFecha = aISO(m.fecha);
      if (m.guardiaNombre) g.nombre = m.guardiaNombre;
      grupos.set(k, g);
    }
    const hoy = hoyEcuador();
    return [...grupos.entries()]
      .filter(([, g]) => g.cantidad > 0)
      .map(([k, g]) => {
        // `caduca`: el lote que vence primero de lo que sigue en sus manos; `vencidas`: cuántas unidades suyas ya vencieron.
        const lotes = [...(lotesPor.get(k)?.entries() ?? [])].filter(([, c]) => c > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
        return {
          ...g,
          caduca: lotes[0]?.[0] ?? null,
          vencidas: lotes.filter(([v]) => v < hoy).reduce((n, [, c]) => n + c, 0),
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.articulo.localeCompare(b.articulo, 'es'));
  }

  /**
   * Lotes de un artículo que caduca con lo que hay en el rastrillo de cada uno (para elegir de cuál se entrega). Del que vence
   * antes al que vence después; solo los que tienen unidades. Un artículo sin vida útil ni fechas de lote devuelve la lista vacía.
   */
  async lotesDisponibles(companyId: number, articuloId: number) {
    const art = await this.prisma.$queryRaw<{ id: number; vidaUtilMeses: number | null }[]>`
      SELECT "id", "vidaUtilMeses" FROM "InvArticulo" WHERE "id" = ${articuloId} AND "companyId" = ${companyId}`;
    if (art.length === 0) throw new NotFoundException('Artículo no encontrado.');
    const filas = await this.prisma.$queryRaw<
      { tipo: string; cantidad: number; fecha: Date; vence: Date | null; puestoId: number | null; puestoNombre: string | null; guardiaCedula: string | null }[]
    >`
      SELECT "tipo", "cantidad", "fecha", "vence", "puestoId", "puestoNombre", "guardiaCedula" FROM "InvMovimiento"
      WHERE "articuloId" = ${articuloId} AND "companyId" = ${companyId} ORDER BY "fecha", "id"`;
    const hoy = hoyEcuador();
    const movs: MovLote[] = filas.map((m) => ({
      tipo: m.tipo,
      cantidad: m.cantidad,
      fecha: aISO(m.fecha)!,
      vence: aISO(m.vence),
      tenedor: claveTenedor({ puestoId: m.puestoId, guardiaCedula: m.guardiaCedula, puestoNombre: m.puestoNombre }),
    }));
    const lotes = lotesEnBodega(movs, art[0].vidaUtilMeses)
      .filter((l) => l.disponible > 0)
      .map((l) => ({ vence: l.vence, disponible: l.disponible, estado: estadoCaducidad(l.vence, hoy), dias: diasEntre(hoy, l.vence) }));
    return { fecha: hoy, caduca: art[0].vidaUtilMeses != null || lotes.length > 0, lotes };
  }

  // ───────────────────────── Armas ─────────────────────────

  private vistaArma(
    a: {
      id: number;
      serie: string;
      clase: string;
      marca: string | null;
      modelo: string | null;
      calibre: string | null;
      estado: string;
      puestoId: number | null;
      puestoNombre: string | null;
      guardiaCedula: string | null;
      guardiaNombre: string | null;
      asignadaAt: Date | null;
      permisoNumero: string | null;
      permisoVence: Date | null;
      notas: string | null;
      categoria: string | null;
      municiones: number | null;
      ciudad: string | null;
      uso: string | null;
    },
    hoy: string,
    mant?: { ultimo: string | null; ultimoResultado?: string | null; meses: number; mesesInsp?: number; creado?: Date | null },
    insp?: { resultado: string; momento: string; fecha: string; creado: Date } | null,
    extra?: ExtraArma | null,
  ) {
    const vence = aISO(a.permisoVence);
    const permiso = estadoPermiso(vence, hoy);
    const ultimo = mant?.ultimo ?? null;
    const meses = mant?.meses ?? MESES_MANTENIMIENTO_DEFECTO;
    const proximo = proximoMantenimiento(ultimo, meses);
    const mantenimiento = estadoMantenimiento(ultimo, meses, hoy) as EstadoMantenimiento;
    // Una inspección «no apta» deja el arma fuera de servicio hasta que se registre un mantenimiento o una inspección posterior.
    const inspeccionNoApta = !!insp && insp.resultado === 'NO_APTA' && (!mant?.creado || insp.creado > mant.creado);
    // Permiso de porte (el de tenencia es `permiso`) y última revisión: la inspección o el mantenimiento más reciente.
    const porteVence = extra?.permisoPorteVence ?? null;
    const porte = estadoPermiso(porteVence, hoy);
    const mesesInsp = mant?.mesesInsp ?? MESES_INSPECCION_DEFECTO;
    const rev = ultimaRevision(insp?.fecha ?? null, ultimo);
    const inspeccion = estadoMantenimiento(rev?.fecha ?? null, mesesInsp, hoy) as EstadoMantenimiento;
    const proximaInspeccion = rev ? sumarMeses(rev.fecha, mesesInsp) : null;
    const noOperativa = a.estado === 'BAJA'
      ? []
      : motivosNoOperativa({ estado: a.estado, permiso, porte, mantenimiento, ultimoResultadoMantenimiento: mant?.ultimoResultado ?? null, inspeccionNoApta });
    return {
      id: a.id,
      serie: a.serie,
      clase: a.clase,
      marca: a.marca,
      modelo: a.modelo,
      calibre: a.calibre,
      estado: a.estado,
      puestoId: a.puestoId,
      puestoNombre: a.puestoNombre,
      guardiaCedula: a.guardiaCedula,
      guardiaNombre: a.guardiaNombre,
      asignadaAt: a.asignadaAt,
      permisoNumero: a.permisoNumero,
      permisoVence: vence,
      permiso,
      diasParaVencer: vence ? diasEntre(hoy, vence) : null,
      notas: a.notas,
      requiereCorreccion: requiereCorreccion(a.notas),
      categoria: a.categoria,
      municiones: a.municiones,
      ciudad: a.ciudad,
      uso: a.uso,
      // Mantenimiento (revisión a fondo): separado de la vigencia del permiso.
      ultimoMantenimiento: ultimo,
      /** Cómo salió el último mantenimiento (APTA, APTA_OBSERVACIONES, NO_APTA) o null si no se anotó. */
      ultimoResultadoMantenimiento: mant?.ultimoResultado ?? null,
      proximoMantenimiento: proximo,
      mantenimiento,
      diasParaMantenimiento: proximo ? diasEntre(hoy, proximo) : null,
      /** Columna «Mantenimiento» (el permiso va aparte, en `permiso`). */
      situacionMantenimiento: situacionMantenimiento({ estado: a.estado, mantenimiento, ultimoResultadoMantenimiento: mant?.ultimoResultado ?? null, inspeccionNoApta }),
      // Fase 1: ¿está operativa? (no aplica a las dadas de baja) y su última inspección (recepción, entrega o revisión).
      operativa: a.estado === 'BAJA' ? null : noOperativa.length === 0,
      motivosNoOperativa: noOperativa,
      ultimaInspeccion: insp ? { resultado: insp.resultado, momento: insp.momento, fecha: insp.fecha } : null,
      // Inspección con plazo (inventario v2): `ultimaRevision` = la inspección o mantenimiento más reciente; sin fecha = nunca.
      ultimaRevision: rev?.fecha ?? null,
      origenRevision: rev?.origen ?? null,
      diasDesdeRevision: rev ? diasDesde(rev.fecha, hoy) : null,
      inspeccion,
      inspeccionPendiente: a.estado !== 'BAJA' && inspeccionPendiente(inspeccion),
      proximaInspeccion,
      diasParaInspeccion: proximaInspeccion ? diasEntre(hoy, proximaInspeccion) : null,
      // Permiso de porte (el de tenencia es permisoNumero/permisoVence) y de dónde vino el arma.
      permisoPorteNumero: extra?.permisoPorteNumero ?? null,
      permisoPorteVence: porteVence,
      permisoPorte: porte,
      diasParaVencerPorte: porteVence ? diasEntre(hoy, porteVence) : null,
      origen: extra?.origen ?? null,
    };
  }

  /** La vista de un arma con su último mantenimiento (para lo que devuelven las acciones sobre un arma). */
  private async vistaArmaCompleta(a: Parameters<InventarioService['vistaArma']>[0] & { companyId: number }) {
    const [ultimos, cfg, insps, extras] = await Promise.all([
      this.ultimosMantenimientos(a.companyId, [a.id]),
      this.configInventario(a.companyId),
      this.ultimasInspecciones(a.companyId, [a.id]),
      this.extrasArmas(a.companyId, [a.id]),
    ]);
    const u = ultimos.get(a.id);
    return this.vistaArma(
      a,
      hoyEcuador(),
      { ultimo: u?.fecha ?? null, ultimoResultado: u?.resultado ?? null, meses: cfg.mantenimientoMeses, mesesInsp: cfg.inspeccionMeses, creado: u?.creado ?? null },
      insps.get(a.id) ?? null,
      extras.get(a.id) ?? null,
    );
  }

  async listarArmas(companyId: number, estado?: string) {
    const hoy = hoyEcuador();
    const armas = await this.prisma.invArma.findMany({
      where: { companyId, ...(estado ? { estado } : {}) },
      orderBy: [{ estado: 'asc' }, { serie: 'asc' }],
    });
    const [ultimos, cfg, insps, extras] = await Promise.all([
      this.ultimosMantenimientos(companyId),
      this.configInventario(companyId),
      this.ultimasInspecciones(companyId),
      this.extrasArmas(companyId),
    ]);
    return armas.map((a) => {
      const u = ultimos.get(a.id);
      return this.vistaArma(
        a,
        hoy,
        { ultimo: u?.fecha ?? null, ultimoResultado: u?.resultado ?? null, meses: cfg.mantenimientoMeses, mesesInsp: cfg.inspeccionMeses, creado: u?.creado ?? null },
        insps.get(a.id) ?? null,
        extras.get(a.id) ?? null,
      );
    });
  }

  // ───────────────────────── Mantenimientos de armas ─────────────────────────

  /** Cada cuántos meses toca el mantenimiento en esta empresa (6 si nunca lo cambió). */
  async mesesMantenimiento(companyId: number): Promise<number> {
    const filas = await this.prisma.$queryRaw<{ mantenimientoMeses: number }[]>`
      SELECT "mantenimientoMeses" FROM "InvConfig" WHERE "companyId" = ${companyId}`;
    return filas[0]?.mantenimientoMeses ?? MESES_MANTENIMIENTO_DEFECTO;
  }

  /** Plazos de la empresa: mantenimiento a fondo e inspección rápida (6 meses los dos si nunca los cambió). */
  async configInventario(companyId: number) {
    const filas = await this.prisma.$queryRaw<{ mantenimientoMeses: number; inspeccionMeses: number | null }[]>`
      SELECT "mantenimientoMeses", "inspeccionMeses" FROM "InvConfig" WHERE "companyId" = ${companyId}`;
    return {
      mantenimientoMeses: filas[0]?.mantenimientoMeses ?? MESES_MANTENIMIENTO_DEFECTO,
      inspeccionMeses: filas[0]?.inspeccionMeses ?? MESES_INSPECCION_DEFECTO,
    };
  }

  async guardarConfigInventario(companyId: number, mantenimientoMeses: number, inspeccionMeses?: number) {
    const actual = await this.configInventario(companyId);
    const insp = inspeccionMeses ?? actual.inspeccionMeses;
    await this.prisma.$executeRaw`
      INSERT INTO "InvConfig" ("companyId", "mantenimientoMeses", "inspeccionMeses", "updatedAt")
      VALUES (${companyId}, ${mantenimientoMeses}, ${insp}, NOW())
      ON CONFLICT ("companyId") DO UPDATE SET "mantenimientoMeses" = EXCLUDED."mantenimientoMeses", "inspeccionMeses" = EXCLUDED."inspeccionMeses", "updatedAt" = NOW()`;
    return this.configInventario(companyId);
  }

  /** Permiso de porte y origen de cada arma (columnas que Prisma no conoce): todas las de la empresa o solo las indicadas. */
  private async extrasArmas(companyId: number, armaIds?: number[]): Promise<Map<number, ExtraArma>> {
    type Fila = { id: number; num: string | null; vence: Date | null; origen: string | null };
    const filas = armaIds
      ? await this.prisma.$queryRaw<Fila[]>`
          SELECT "id", "permisoPorteNumero" AS num, "permisoPorteVence" AS vence, "origen" FROM "InvArma"
          WHERE "companyId" = ${companyId} AND "id" = ANY(${armaIds}::int[])`
      : await this.prisma.$queryRaw<Fila[]>`
          SELECT "id", "permisoPorteNumero" AS num, "permisoPorteVence" AS vence, "origen" FROM "InvArma" WHERE "companyId" = ${companyId}`;
    return new Map(filas.map((f) => [f.id, { permisoPorteNumero: f.num, permisoPorteVence: aISO(f.vence), origen: f.origen }]));
  }

  /** El mantenimiento más reciente de cada arma (fecha y resultado): todas las de la empresa, o solo las indicadas. */
  private async ultimosMantenimientos(companyId: number, armaIds?: number[]): Promise<Map<number, { fecha: string; resultado: string | null; creado: Date }>> {
    const filas = armaIds
      ? await this.prisma.$queryRaw<{ armaId: number; fecha: Date; resultado: string | null; creado: Date }[]>`
          SELECT DISTINCT ON ("armaId") "armaId", "fecha", "resultado", "createdAt" AS "creado" FROM "InvArmaMantenimiento"
          WHERE "companyId" = ${companyId} AND "armaId" = ANY(${armaIds}::int[])
          ORDER BY "armaId", "fecha" DESC, "id" DESC`
      : await this.prisma.$queryRaw<{ armaId: number; fecha: Date; resultado: string | null; creado: Date }[]>`
          SELECT DISTINCT ON ("armaId") "armaId", "fecha", "resultado", "createdAt" AS "creado" FROM "InvArmaMantenimiento"
          WHERE "companyId" = ${companyId}
          ORDER BY "armaId", "fecha" DESC, "id" DESC`;
    return new Map(filas.map((f) => [f.armaId, { fecha: aISO(f.fecha)!, resultado: f.resultado, creado: f.creado }]));
  }

  /**
   * Valida y limpia lo que se anota de un mantenimiento. `exigirDetalle`: al registrar o corregir se piden el tipo y
   * el resultado; al volver del mantenimiento (reactivar) son opcionales.
   */
  private datosMantenimiento(
    dto: {
      fecha: string;
      realizadoPor?: string | null;
      observaciones?: string | null;
      tipo?: string | null;
      trabajos?: string[] | null;
      piezas?: string[] | null;
      resultado?: string | null;
      costo?: number | null;
    },
    exigirDetalle = true,
  ) {
    if (!fechaMantenimientoValida(dto.fecha))
      throw new BadRequestException('La fecha del mantenimiento no es válida: debe ser un día real entre 1950 y 2100.');
    const realizadoPor = limpiar(dto.realizadoPor);
    if (!realizadoPor) throw new BadRequestException('Escribe quién hizo el mantenimiento.');
    const tipo = limpiar(dto.tipo);
    const resultado = limpiar(dto.resultado);
    if (exigirDetalle && !tipo) throw new BadRequestException('Elige el tipo de mantenimiento.');
    if (exigirDetalle && !resultado) throw new BadRequestException('Elige el resultado del mantenimiento.');
    const trabajos = [...new Set(dto.trabajos ?? [])];
    // Las piezas solo cuentan si se marcó «Cambio de piezas»; entonces hace falta al menos una.
    const piezas = trabajos.includes('CAMBIO_PIEZAS') ? (dto.piezas ?? []).map((p) => p.trim()).filter(Boolean).slice(0, MAX_PIEZAS_MANTENIMIENTO) : [];
    if (trabajos.includes('CAMBIO_PIEZAS') && piezas.length === 0)
      throw new BadRequestException('Escribe qué piezas se cambiaron, o desmarca «Cambio de piezas».');
    const costo = dto.costo == null ? null : Math.round(dto.costo * 100) / 100;
    return { fecha: dto.fecha, realizadoPor, observaciones: limpiar(dto.observaciones), tipo, trabajos, piezas, resultado, costo };
  }

  /** Un mantenimiento solo se registra, corrige o borra en un arma vigente (no dada de baja). */
  private async armaVigente(companyId: number, id: number) {
    const arma = await this.armaDe(companyId, id);
    if (arma.estado === 'BAJA') throw new BadRequestException('Esta arma está dada de baja: ya no se registran mantenimientos.');
    return arma;
  }

  async mantenimientosArma(companyId: number, armaId: number) {
    await this.armaDe(companyId, armaId);
    const filas = await this.prisma.$queryRaw<
      {
        id: number;
        fecha: Date;
        realizadoPor: string;
        observaciones: string | null;
        registradoPorNombre: string;
        createdAt: Date;
        tipo: string | null;
        trabajos: string[];
        piezas: string[];
        resultado: string | null;
        costo: unknown;
      }[]
    >`
      SELECT "id", "fecha", "realizadoPor", "observaciones", "registradoPorNombre", "createdAt",
             "tipo", "trabajos", "piezas", "resultado", "costo"
      FROM "InvArmaMantenimiento" WHERE "companyId" = ${companyId} AND "armaId" = ${armaId}
      ORDER BY "fecha" DESC, "id" DESC`;
    return filas.map((f) => ({ ...f, fecha: aISO(f.fecha)!, costo: f.costo == null ? null : Number(f.costo) }));
  }

  async registrarMantenimiento(actor: ActorInventario, armaId: number, dto: MantenimientoArmaDto) {
    await this.armaVigente(actor.companyId, armaId);
    const d = this.datosMantenimiento(dto);
    await this.prisma.$executeRaw`
      INSERT INTO "InvArmaMantenimiento" ("companyId", "armaId", "fecha", "realizadoPor", "observaciones", "registradoPorId", "registradoPorNombre",
                                          "tipo", "trabajos", "piezas", "resultado", "costo")
      VALUES (${actor.companyId}, ${armaId}, ${d.fecha}::date, ${d.realizadoPor}, ${d.observaciones}, ${actor.userId}, ${actor.nombre},
              ${d.tipo}, ${d.trabajos}::text[], ${d.piezas}::text[], ${d.resultado}, ${d.costo})`;
    return this.armaActualizada(actor.companyId, armaId);
  }

  async corregirMantenimiento(actor: ActorInventario, armaId: number, id: number, dto: MantenimientoArmaDto) {
    await this.armaVigente(actor.companyId, armaId);
    const d = this.datosMantenimiento(dto);
    const n = await this.prisma.$executeRaw`
      UPDATE "InvArmaMantenimiento" SET "fecha" = ${d.fecha}::date, "realizadoPor" = ${d.realizadoPor}, "observaciones" = ${d.observaciones},
             "tipo" = ${d.tipo}, "trabajos" = ${d.trabajos}::text[], "piezas" = ${d.piezas}::text[], "resultado" = ${d.resultado}, "costo" = ${d.costo}
      WHERE "id" = ${id} AND "armaId" = ${armaId} AND "companyId" = ${actor.companyId}`;
    if (!n) throw new NotFoundException('Mantenimiento no encontrado.');
    return this.armaActualizada(actor.companyId, armaId);
  }

  async borrarMantenimiento(actor: ActorInventario, armaId: number, id: number) {
    await this.armaVigente(actor.companyId, armaId);
    const n = await this.prisma.$executeRaw`
      DELETE FROM "InvArmaMantenimiento" WHERE "id" = ${id} AND "armaId" = ${armaId} AND "companyId" = ${actor.companyId}`;
    if (!n) throw new NotFoundException('Mantenimiento no encontrado.');
    return this.armaActualizada(actor.companyId, armaId);
  }

  private async armaActualizada(companyId: number, armaId: number) {
    return this.vistaArmaCompleta(await this.armaDe(companyId, armaId));
  }

  /**
   * Armas y equipo de cada puesto de un contrato (para la pestaña «Puestos» del contrato en Operaciones).
   * Un arma o un artículo es de un puesto por su `puestoId` o, si fue cargado solo con el nombre (Excel de
   * Operaciones), por el puesto que se llame igual, siempre que ese nombre sea único en la empresa.
   * Solo lee: no cambia nada del inventario.
   */
  async inventarioPorContrato(companyId: number, contratoId: number) {
    const delContrato = await this.prisma.cPPuestoServicio.findMany({
      where: { companyId, contratoId },
      select: { id: true, nombre: true },
      orderBy: { nombre: 'asc' },
    });
    if (delContrato.length === 0) {
      // Sin puestos no hay nada que mostrar, pero un contrato que no existe no es lo mismo que uno vacío.
      const existe = await this.prisma.cPContrato.findFirst({ where: { id: contratoId, companyId }, select: { id: true } });
      if (!existe) throw new NotFoundException('Contrato no encontrado');
      return [];
    }
    const ids = new Set(delContrato.map((p) => p.id));
    const indice = indicePuestosPorNombre(
      await this.prisma.cPPuestoServicio.findMany({ where: { companyId }, select: { id: true, nombre: true } }),
    );

    const hoy = hoyEcuador();
    const armas = await this.prisma.invArma.findMany({
      where: {
        companyId,
        estado: 'ASIGNADA',
        OR: [{ puestoId: { in: [...ids] } }, { puestoId: null, puestoNombre: { not: null } }],
      },
      orderBy: { serie: 'asc' },
    });
    const tenencias = (await this.tenencias(companyId)).filter((t) => t.tenedorTipo === 'PUESTO');

    return delContrato.map((p) => {
      const armasDelPuesto = armas
        .filter((a) => puestoDeRegistro(indice, a.puestoId, a.puestoNombre) === p.id)
        .map((a) => {
          const v = this.vistaArma(a, hoy);
          return {
            id: v.id,
            serie: v.serie,
            clase: v.clase,
            marca: v.marca,
            modelo: v.modelo,
            calibre: v.calibre,
            categoria: v.categoria,
            municiones: v.municiones,
            permisoVence: v.permisoVence,
            permiso: v.permiso,
            requiereCorreccion: v.requiereCorreccion,
          };
        });
      // Lo entregado a este puesto, sumado por artículo (puede venir por `puestoId` y por nombre a la vez).
      const equipo = new Map<number, { articuloId: number; articulo: string; variante: string; unidad: string; clase: ClaseEquipo; cantidad: number }>();
      for (const t of tenencias) {
        if (puestoDeTenedor(indice, t.tenedor, t.puestoNombre) !== p.id) continue;
        const previo = equipo.get(t.articuloId);
        if (previo) previo.cantidad += t.cantidad;
        else {
          equipo.set(t.articuloId, {
            articuloId: t.articuloId,
            articulo: t.articulo,
            variante: t.variante,
            unidad: t.unidad,
            clase: claseEquipo(t.articulo, t.tipoArticulo),
            cantidad: t.cantidad,
          });
        }
      }
      const equipoLista = [...equipo.values()].sort((a, b) => a.articulo.localeCompare(b.articulo, 'es'));
      const suma = (c: ClaseEquipo) => equipoLista.filter((e) => e.clase === c).reduce((s, e) => s + e.cantidad, 0);
      return {
        puestoId: p.id,
        nombre: p.nombre,
        armas: armasDelPuesto,
        equipo: equipoLista,
        totalArmas: armasDelPuesto.length,
        totalEquipo: equipoLista.reduce((s, e) => s + e.cantidad, 0),
        chalecos: suma('CHALECO'),
        municion: suma('MUNICION'),
        otroEquipo: suma('OTRO'),
      };
    });
  }

  /**
   * Lo que sigue entregado (armas asignadas y equipo sin devolver) en una lista de puestos. Lo usa «Eliminar entidad» de
   * Contratación Pública para NO borrar puestos que aún tienen armas o equipo. Misma regla de enlace que `inventarioPorContrato`
   * (por `puestoId` o por el nombre único). Solo lee.
   */
  async entregadoEnPuestos(companyId: number, puestos: { id: number; nombre: string }[]) {
    if (puestos.length === 0) return { armas: [], equipo: [] };
    const ids = new Set(puestos.map((p) => p.id));
    const indice = indicePuestosPorNombre(
      await this.prisma.cPPuestoServicio.findMany({ where: { companyId }, select: { id: true, nombre: true } }),
    );
    const armasAsignadas = await this.prisma.invArma.findMany({
      where: {
        companyId,
        estado: 'ASIGNADA',
        OR: [{ puestoId: { in: [...ids] } }, { puestoId: null, puestoNombre: { not: null } }],
      },
      select: { id: true, serie: true, clase: true, puestoId: true, puestoNombre: true },
      orderBy: { serie: 'asc' },
    });
    const armas = armasAsignadas
      .map((a) => ({ id: a.id, serie: a.serie, clase: a.clase, puestoId: puestoDeRegistro(indice, a.puestoId, a.puestoNombre) }))
      .filter((a): a is { id: number; serie: string; clase: string; puestoId: number } => a.puestoId != null && ids.has(a.puestoId));
    const equipo = (await this.tenencias(companyId))
      .filter((t) => t.tenedorTipo === 'PUESTO')
      .map((t) => ({
        articuloId: t.articuloId,
        articulo: t.articulo,
        variante: t.variante,
        cantidad: t.cantidad,
        puestoId: puestoDeTenedor(indice, t.tenedor, t.puestoNombre),
      }))
      .filter((t): t is { articuloId: number; articulo: string; variante: string; cantidad: number; puestoId: number } => t.puestoId != null && ids.has(t.puestoId));
    return { armas, equipo };
  }

  /**
   * Al ELIMINAR un puesto (2026-12-22): todo lo que tenía vuelve al rastrillo y cada cosa deja su movimiento en el historial
   * (devolución del arma con motivo y puesto de origen; devolución del equipo al almacén). Sin revisión del arma: nadie la tuvo
   * en la mano, así que no se inventa una inspección. Devuelve cuántas armas y cuántas unidades de equipo volvieron.
   */
  async devolverTodoDePuesto(actor: ActorInventario, puesto: { id: number; nombre: string }) {
    const { armas, equipo } = await this.entregadoEnPuestos(actor.companyId, [puesto]);
    const motivo = `Se eliminó el puesto «${puesto.nombre}»: vuelve al rastrillo.`;
    let armasDevueltas = 0;
    let equipoDevuelto = 0;
    for (const a of armas) {
      await this.devolverArma(actor, a.id, motivo);
      armasDevueltas++;
    }
    for (const e of equipo) {
      await this.registrarMovimiento(actor, {
        articuloId: e.articuloId,
        tipo: 'DEVOLUCION',
        cantidad: e.cantidad,
        estadoDevuelto: 'USADO',
        puestoId: puesto.id,
        motivo,
      } as CrearMovimientoDto);
      equipoDevuelto += e.cantidad;
    }
    return { armas: armasDevueltas, equipo: equipoDevuelto };
  }

  /**
   * Inventario de TODOS los contratos en una sola pasada (pestaña «Por contrato» de Inventario): por contrato, cuántas
   * armas, chalecos, munición y otro equipo tiene en sus puestos; aparte, lo que no se puede atar a ningún puesto de
   * la aplicación («sin enlazar»: nombre que no coincide, entregado a un guardia) y lo que está guardado en el
   * rastrillo. Así la suma de todo cuadra con el total del Resumen. Un puesto se reconoce por `puestoId` o por
   * nombre único (igual que `inventarioPorContrato`). Solo lee.
   */
  async inventarioPorContratos(companyId: number) {
    const hoy = hoyEcuador();
    const [contratos, puestos, armas, tenencias, articulos] = await Promise.all([
      this.prisma.cPContrato.findMany({
        where: { companyId },
        select: { id: true, numero: true, estado: true, fechaInicio: true, fechaFin: true, entidad: { select: { nombre: true, tipo: true } } },
        orderBy: { numero: 'asc' },
      }),
      this.prisma.cPPuestoServicio.findMany({ where: { companyId }, select: { id: true, nombre: true, contratoId: true } }),
      this.prisma.invArma.findMany({ where: { companyId, estado: { not: 'BAJA' } }, orderBy: { serie: 'asc' } }),
      this.tenencias(companyId),
      this.listarArticulos(companyId),
    ]);

    const indice = indicePuestosPorNombre(puestos);
    const contratoDePuesto = new Map(puestos.map((p) => [p.id, p.contratoId]));
    const vacio = () => ({ armas: 0, armasPorVencer: 0, armasVencidas: 0, armasPorCorregir: 0, chalecos: 0, municion: 0, otroEquipo: 0 });
    const porContrato = new Map(contratos.map((c) => [c.id, vacio()]));
    const sinEnlazar = { armas: 0, chalecos: 0, municion: 0, otroEquipo: 0 };
    const nombresSinEnlazar = new Map<string, string>(); // normalizado → como viene escrito
    const rastrillo = { armas: 0, chalecos: 0, municion: 0, otroEquipo: 0 };
    const anotarNombre = (n: string | null | undefined) => {
      const t = (n ?? '').trim();
      if (t && !nombresSinEnlazar.has(t.toUpperCase())) nombresSinEnlazar.set(t.toUpperCase(), t);
    };
    const sumaEquipo = (acc: { chalecos: number; municion: number; otroEquipo: number }, clase: ClaseEquipo, n: number) => {
      if (clase === 'CHALECO') acc.chalecos += n;
      else if (clase === 'MUNICION') acc.municion += n;
      else acc.otroEquipo += n;
    };

    for (const a of armas) {
      if (a.estado !== 'ASIGNADA') {
        rastrillo.armas++;
        continue;
      }
      const pid = puestoDeRegistro(indice, a.puestoId, a.puestoNombre);
      const acc = pid != null ? porContrato.get(contratoDePuesto.get(pid) ?? -1) : undefined;
      if (!acc) {
        sinEnlazar.armas++;
        anotarNombre(a.puestoNombre);
        continue;
      }
      const v = this.vistaArma(a, hoy);
      acc.armas++;
      if (v.permiso === 'POR_VENCER') acc.armasPorVencer++;
      if (v.permiso === 'VENCIDO') acc.armasVencidas++;
      if (v.requiereCorreccion) acc.armasPorCorregir++;
    }

    for (const t of tenencias) {
      const clase = claseEquipo(t.articulo, t.tipoArticulo);
      const pid = t.tenedorTipo === 'PUESTO' ? puestoDeTenedor(indice, t.tenedor, t.puestoNombre) : null;
      const acc = pid != null ? porContrato.get(contratoDePuesto.get(pid) ?? -1) : undefined;
      if (acc) sumaEquipo(acc, clase, t.cantidad);
      else {
        sumaEquipo(sinEnlazar, clase, t.cantidad);
        if (t.tenedorTipo === 'PUESTO') anotarNombre(t.puestoNombre);
      }
    }

    for (const art of articulos) {
      if (art.enBodega > 0) sumaEquipo(rastrillo, claseEquipo(art.nombre, art.tipo), art.enBodega);
    }

    const puestosPorContrato = new Map<number, number>();
    for (const p of puestos) puestosPorContrato.set(p.contratoId, (puestosPorContrato.get(p.contratoId) ?? 0) + 1);

    const filas = contratos.map((c) => ({
      contratoId: c.id,
      numero: c.numero,
      entidad: c.entidad?.nombre ?? '',
      tipoEntidad: c.entidad?.tipo ?? 'PUBLICA',
      estado: c.estado,
      fechaInicio: aISO(c.fechaInicio),
      fechaFin: aISO(c.fechaFin),
      puestos: puestosPorContrato.get(c.id) ?? 0,
      ...porContrato.get(c.id)!,
    }));
    const suma = (k: 'armas' | 'chalecos' | 'municion' | 'otroEquipo') =>
      filas.reduce((s, f) => s + f[k], 0) + sinEnlazar[k] + rastrillo[k];
    return {
      contratos: filas,
      sinEnlazar: { ...sinEnlazar, puestos: [...nombresSinEnlazar.values()].sort((x, y) => x.localeCompare(y, 'es')) },
      rastrillo,
      // Lo que hay en total: contratos + sin enlazar + rastrillo (debe coincidir con el Resumen).
      totales: { armas: suma('armas'), chalecos: suma('chalecos'), municion: suma('municion'), otroEquipo: suma('otroEquipo') },
    };
  }

  async crearArma(actor: ActorInventario, dto: CrearArmaDto) {
    const serie = dto.serie.trim();
    if (!serie) throw new BadRequestException('Escribe el número de serie del arma.');
    try {
      const arma = await this.prisma.invArma.create({
        data: {
          companyId: actor.companyId,
          serie,
          clase: dto.clase ?? 'PISTOLA',
          marca: limpiar(dto.marca),
          modelo: limpiar(dto.modelo),
          calibre: limpiar(dto.calibre),
          permisoNumero: limpiar(dto.permisoNumero),
          permisoVence: dto.permisoVence ? aFecha(dto.permisoVence) : null,
          notas: limpiar(dto.notas),
          categoria: dto.categoria ?? null,
          municiones: dto.municiones ?? null,
          ciudad: limpiar(dto.ciudad),
          uso: limpiar(dto.uso),
          eventos: { create: { tipo: 'ALTA', detalle: limpiar(dto.origen) ? `Arma registrada. Origen: ${limpiar(dto.origen)}.` : 'Arma registrada.', porNombre: actor.nombre } },
        },
      });
      await this.guardarExtrasArma(actor.companyId, arma.id, dto);
      // Si se inspeccionó al recibirla, queda anotada su inspección de recepción (si el formulario la trajo).
      if (dto.inspeccion) await this.guardarInspeccion(actor, arma.id, 'RECEPCION', dto.inspeccion);
      return this.vistaArmaCompleta(arma);
    } catch (err) {
      if (codigoPrisma(err) === 'P2002') throw new BadRequestException('Ya hay un arma registrada con esa serie.');
      throw err;
    }
  }

  async actualizarArma(actor: ActorInventario, id: number, dto: ActualizarArmaDto) {
    const actual = await this.armaDe(actor.companyId, id);
    if (dto.serie !== undefined && !dto.serie.trim()) throw new BadRequestException('Escribe el número de serie del arma.');
    try {
      const arma = await this.prisma.invArma.update({
        where: { id: actual.id },
        data: {
          ...(dto.serie !== undefined ? { serie: dto.serie.trim() } : {}),
          ...(dto.clase !== undefined ? { clase: dto.clase } : {}),
          ...(dto.marca !== undefined ? { marca: limpiar(dto.marca) } : {}),
          ...(dto.modelo !== undefined ? { modelo: limpiar(dto.modelo) } : {}),
          ...(dto.calibre !== undefined ? { calibre: limpiar(dto.calibre) } : {}),
          ...(dto.permisoNumero !== undefined ? { permisoNumero: limpiar(dto.permisoNumero) } : {}),
          ...(dto.permisoVence !== undefined ? { permisoVence: dto.permisoVence ? aFecha(dto.permisoVence) : null } : {}),
          ...(dto.notas !== undefined ? { notas: limpiar(dto.notas) } : {}),
          ...(dto.categoria !== undefined ? { categoria: dto.categoria || null } : {}),
          ...(dto.municiones !== undefined ? { municiones: dto.municiones ?? null } : {}),
          ...(dto.ciudad !== undefined ? { ciudad: limpiar(dto.ciudad) } : {}),
          ...(dto.uso !== undefined ? { uso: limpiar(dto.uso) } : {}),
          eventos: { create: { tipo: 'EDICION', detalle: 'Datos del arma actualizados.', porNombre: actor.nombre } },
        },
      });
      await this.guardarExtrasArma(actor.companyId, arma.id, dto);
      return this.vistaArmaCompleta(arma);
    } catch (err) {
      if (codigoPrisma(err) === 'P2002') throw new BadRequestException('Ya hay un arma registrada con esa serie.');
      throw err;
    }
  }

  private async armaDe(companyId: number, id: number) {
    const arma = await this.prisma.invArma.findFirst({ where: { id, companyId } });
    if (!arma) throw new NotFoundException('Arma no encontrada.');
    return arma;
  }

  private validarAccionArma(
    accion: Parameters<typeof motivoNoSePuede>[0],
    arma: { estado: string; permisoVence: Date | null },
  ) {
    const motivo = motivoNoSePuede(accion, arma.estado, estadoPermiso(aISO(arma.permisoVence), hoyEcuador()));
    if (motivo) throw new BadRequestException(motivo);
  }

  async asignarArma(actor: ActorInventario, id: number, dto: AsignarArmaDto) {
    const arma = await this.armaDe(actor.companyId, id);
    this.validarAccionArma('ASIGNAR', arma);
    // Un arma disponible pero no operativa (mantenimiento vencido, última revisión «no apta»…) tampoco se entrega.
    const vista = await this.vistaArmaCompleta(arma);
    if (vista.operativa === false)
      throw new BadRequestException(`Esta arma no está operativa (${vista.motivosNoOperativa.join(', ').toLowerCase()}): no se puede asignar. Regístrale un mantenimiento o una inspección apta primero.`);

    const guardiaCedula = limpiar(dto.guardiaCedula);
    const guardiaNombre = limpiar(dto.guardiaNombre);
    if (guardiaCedula && !guardiaNombre) throw new BadRequestException('Falta el nombre del guardia.');
    let puestoId: number | null = null;
    let puestoNombre: string | null = null;
    if (dto.puestoId != null) {
      const p = await this.prisma.cPPuestoServicio.findFirst({
        where: { id: dto.puestoId, companyId: actor.companyId },
        select: { id: true, nombre: true },
      });
      if (!p) throw new BadRequestException('El puesto elegido no existe.');
      puestoId = p.id;
      puestoNombre = p.nombre;
    }
    if (!guardiaCedula && puestoId == null)
      throw new BadRequestException('Elige a quién se asigna el arma: un guardia, un puesto o ambos.');

    // Inspección al entregar: se revisa antes de asignar. Si sale «no apta» el arma no sale (la inspección se anota aparte).
    if (dto.inspeccion && this.datosInspeccion(dto.inspeccion).resultado === 'NO_APTA')
      throw new BadRequestException('La inspección salió «No apta»: el arma no se puede asignar. Anota la inspección y envíala a mantenimiento.');

    const quien = [guardiaNombre, puestoNombre ? `puesto ${puestoNombre}` : null].filter(Boolean).join(' · ');
    const actualizada = await this.prisma.invArma.update({
      where: { id },
      data: {
        estado: 'ASIGNADA',
        puestoId,
        puestoNombre,
        guardiaCedula,
        guardiaNombre,
        asignadaAt: new Date(),
        eventos: { create: { tipo: 'ASIGNACION', detalle: `Asignada a ${quien}.`, puestoNombre, guardiaNombre, porNombre: actor.nombre } },
      },
    });
    if (dto.inspeccion) await this.guardarInspeccion(actor, id, 'ASIGNACION', dto.inspeccion);
    return this.vistaArmaCompleta(actualizada);
  }

  async devolverArma(actor: ActorInventario, id: number, motivo?: string, inspeccion?: InspeccionArmaDto) {
    const arma = await this.armaDe(actor.companyId, id);
    this.validarAccionArma('DEVOLVER', arma);
    // La revisión al devolver se valida antes de mover el arma.
    if (inspeccion) this.datosInspeccion(inspeccion);
    const actualizada = await this.prisma.invArma.update({
      where: { id },
      data: {
        estado: 'DISPONIBLE',
        puestoId: null,
        puestoNombre: null,
        guardiaCedula: null,
        guardiaNombre: null,
        asignadaAt: null,
        eventos: {
          create: {
            tipo: 'DEVOLUCION',
            detalle: limpiar(motivo) ?? 'Devuelta al rastrillo.',
            puestoNombre: arma.puestoNombre,
            guardiaNombre: arma.guardiaNombre,
            porNombre: actor.nombre,
          },
        },
      },
    });
    // Si al devolverla salió «no apta», queda anotada y el arma pasa a no operativa (no se podrá volver a asignar).
    if (inspeccion) await this.guardarInspeccion(actor, id, 'DEVOLUCION', inspeccion);
    return this.vistaArmaCompleta(actualizada);
  }

  async cambiarEstadoArma(
    actor: ActorInventario,
    id: number,
    accion: 'MANTENIMIENTO' | 'REACTIVAR' | 'BAJA',
    motivo?: string,
    vuelta?: ReactivarArmaDto,
  ) {
    const arma = await this.armaDe(actor.companyId, id);
    this.validarAccionArma(accion, arma);
    if (accion !== 'REACTIVAR' && !limpiar(motivo))
      throw new BadRequestException(accion === 'BAJA' ? 'Explica el motivo de la baja.' : 'Explica qué mantenimiento necesita.');
    const nuevo = accion === 'MANTENIMIENTO' ? 'MANTENIMIENTO' : accion === 'REACTIVAR' ? 'DISPONIBLE' : 'BAJA';
    const tipo = accion === 'MANTENIMIENTO' ? 'MANTENIMIENTO' : accion === 'REACTIVAR' ? 'REACTIVACION' : 'BAJA';
    // Al volver del mantenimiento queda también el registro de la revisión (fecha de hoy si no se indica otra),
    // para no perderla del historial de mantenimientos.
    let mant: ReturnType<InventarioService['datosMantenimiento']> | null = null;
    if (accion === 'REACTIVAR') {
      mant = this.datosMantenimiento(
        {
          ...vuelta,
          fecha: vuelta?.fecha ?? hoyEcuador(),
          realizadoPor: limpiar(vuelta?.realizadoPor) ?? 'Sin indicar',
          observaciones: limpiar(vuelta?.observaciones) ?? 'Registrado al volver del mantenimiento.',
        },
        false,
      );
    }
    const actualizada = await this.prisma.$transaction(async (tx) => {
      const a = await tx.invArma.update({
        where: { id },
        data: {
          estado: nuevo,
          eventos: {
            create: {
              tipo,
              detalle: limpiar(motivo) ?? (accion === 'REACTIVAR' ? 'Volvió del mantenimiento.' : null),
              porNombre: actor.nombre,
            },
          },
        },
      });
      if (mant) {
        await tx.$executeRaw`
          INSERT INTO "InvArmaMantenimiento" ("companyId", "armaId", "fecha", "realizadoPor", "observaciones", "registradoPorId", "registradoPorNombre",
                                              "tipo", "trabajos", "piezas", "resultado", "costo")
          VALUES (${actor.companyId}, ${id}, ${mant.fecha}::date, ${mant.realizadoPor}, ${mant.observaciones}, ${actor.userId}, ${actor.nombre},
                  ${mant.tipo}, ${mant.trabajos}::text[], ${mant.piezas}::text[], ${mant.resultado}, ${mant.costo})`;
      }
      return a;
    });
    return this.vistaArmaCompleta(actualizada);
  }

  async eventosArma(companyId: number, id: number) {
    await this.armaDe(companyId, id);
    return this.prisma.invArmaEvento.findMany({
      where: { armaId: id },
      orderBy: { id: 'desc' },
      take: 100,
    });
  }

// ───────────────────────── Inspección del arma (Fase 1, M-111) ─────────────────────────

  /** Valida el formulario de inspección (los seis puntos, y qué se encontró si hay novedad) y calcula el resultado. */
  private datosInspeccion(dto: InspeccionArmaDto) {
    const items = ITEMS_INSPECCION.map((clave) => {
      const x = dto.items.find((i) => i.clave === clave);
      if (!x) throw new BadRequestException('Revisa los seis puntos de la inspección: falta alguno.');
      return { clave, ok: x.ok };
    });
    const observaciones = limpiar(dto.observaciones);
    const hayNovedad = items.some((i) => !i.ok) || !!dto.noApta;
    if (hayNovedad && !observaciones) throw new BadRequestException('Cuenta qué encontraste en el arma.');
    // Fecha de la revisión: un día anterior a hoy (Ecuador) se guarda a mediodía de ese día, para que el plazo cuente desde entonces.
    const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
    if (dto.fecha && dto.fecha > hoy) throw new BadRequestException('La fecha de la inspección no puede ser futura.');
    if (dto.fecha && dto.fecha < '2000-01-01') throw new BadRequestException('Revisa la fecha de la inspección.');
    const pasada = dto.fecha && dto.fecha < hoy ? { dia: dto.fecha, instante: new Date(`${dto.fecha}T17:00:00.000Z`) } : null;
    return { items, observaciones, resultado: resultadoInspeccion(items, !!dto.noApta), pasada };
  }

  private async guardarInspeccion(
    actor: ActorInventario,
    armaId: number,
    momento: MomentoInspeccion,
    dto: InspeccionArmaDto,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const d = this.datosInspeccion(dto);
    const creado = d.pasada?.instante ?? new Date();
    await db.$executeRaw`
      INSERT INTO "InvArmaInspeccion" ("companyId", "armaId", "momento", "items", "resultado", "observaciones", "porId", "porNombre", "createdAt")
      VALUES (${actor.companyId}, ${armaId}, ${momento}, ${JSON.stringify(d.items)}::jsonb, ${d.resultado}, ${d.observaciones}, ${actor.userId}, ${actor.nombre}, ${creado})`;
    const cuando = momento === 'RECEPCION' ? 'al recibirla' : momento === 'ASIGNACION' ? 'al asignarla' : momento === 'DEVOLUCION' ? 'al devolverla' : 'periódica';
    const novedades = d.items.filter((i) => !i.ok).map((i) => ETIQUETA_ITEM_INSPECCION[i.clave as keyof typeof ETIQUETA_ITEM_INSPECCION]).join(', ');
    const resultado = d.resultado === 'APTA' ? 'apta' : d.resultado === 'NO_APTA' ? 'no apta' : 'apta con observaciones';
    const delDia = d.pasada ? ` del ${d.pasada.dia.split('-').reverse().join('/')}` : '';
    await db.invArmaEvento.create({
      data: {
        armaId,
        tipo: 'INSPECCION',
        detalle: `Inspección ${cuando}${delDia}: ${resultado}.${novedades ? ` Novedad en ${novedades}.` : ''}${d.observaciones ? ` ${d.observaciones}` : ''}`,
        porNombre: actor.nombre,
        ...(d.pasada ? { createdAt: d.pasada.instante } : {}),
      },
    });
    return d.resultado;
  }

  /** La inspección más reciente de cada arma: todas las de la empresa, o solo las indicadas. */
  private async ultimasInspecciones(companyId: number, armaIds?: number[]) {
    type Fila = { armaId: number; resultado: string; momento: string; creado: Date };
    const filas = armaIds
      ? await this.prisma.$queryRaw<Fila[]>`
          SELECT DISTINCT ON ("armaId") "armaId", "resultado", "momento", "createdAt" AS "creado" FROM "InvArmaInspeccion"
          WHERE "companyId" = ${companyId} AND "armaId" = ANY(${armaIds}::int[])
          ORDER BY "armaId", "createdAt" DESC, "id" DESC`
      : await this.prisma.$queryRaw<Fila[]>`
          SELECT DISTINCT ON ("armaId") "armaId", "resultado", "momento", "createdAt" AS "creado" FROM "InvArmaInspeccion"
          WHERE "companyId" = ${companyId}
          ORDER BY "armaId", "createdAt" DESC, "id" DESC`;
    // La fecha es el día de Ecuador (UTC-5), no el de UTC: una inspección de las 20:00 es de ese día.
    return new Map(filas.map((f) => [f.armaId, { resultado: f.resultado, momento: f.momento, fecha: aISO(new Date(f.creado.getTime() - 5 * 3600000))!, creado: f.creado }]));
  }

  async inspeccionesArma(companyId: number, armaId: number) {
    await this.armaDe(companyId, armaId);
    const filas = await this.prisma.$queryRaw<
      { id: number; momento: string; items: { clave: string; ok: boolean }[]; resultado: string; observaciones: string | null; porNombre: string; createdAt: Date }[]
    >`
      SELECT "id", "momento", "items", "resultado", "observaciones", "porNombre", "createdAt"
      FROM "InvArmaInspeccion" WHERE "companyId" = ${companyId} AND "armaId" = ${armaId}
      ORDER BY "createdAt" DESC, "id" DESC LIMIT 50`;
    return filas;
  }

  /** Inspección suelta (recepción de matriz o revisión): queda en el historial y, si sale «no apta», el arma deja de contar como operativa. */
  async registrarInspeccion(actor: ActorInventario, armaId: number, dto: InspeccionArmaDto) {
    const arma = await this.armaVigente(actor.companyId, armaId);
    const momento = (dto.momento as MomentoInspeccion | undefined) ?? 'REVISION';
    await this.guardarInspeccion(actor, armaId, momento, dto);
    return this.vistaArmaCompleta(arma);
  }

  // ───────────────────────── Inventario v2 (2026-12-15): puestos, mover, retirar, inspección en lote ─────────────────────────

  /** Guarda lo de un arma que Prisma no conoce: permiso de porte y origen (solo los campos que vienen en la solicitud). */
  private async guardarExtrasArma(
    companyId: number,
    id: number,
    d: { permisoPorteNumero?: string | null; permisoPorteVence?: string | null; origen?: string | null },
  ) {
    if (d.permisoPorteNumero !== undefined)
      await this.prisma.$executeRaw`UPDATE "InvArma" SET "permisoPorteNumero" = ${limpiar(d.permisoPorteNumero)} WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (d.permisoPorteVence !== undefined)
      await this.prisma.$executeRaw`UPDATE "InvArma" SET "permisoPorteVence" = ${d.permisoPorteVence || null}::date WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (d.origen !== undefined)
      await this.prisma.$executeRaw`UPDATE "InvArma" SET "origen" = ${limpiar(d.origen)} WHERE "id" = ${id} AND "companyId" = ${companyId}`;
  }

  /**
   * Cambiar un arma ASIGNADA de guardia o de puesto sin pasar por el rastrillo. El destino se escribe completo (puesto y/o guardia);
   * queda un evento «Traslado» con de dónde y a dónde fue.
   */
  async moverArma(actor: ActorInventario, id: number, dto: MoverArmaDto) {
    const arma = await this.armaDe(actor.companyId, id);
    if (arma.estado !== 'ASIGNADA') throw new BadRequestException('Solo se puede mover un arma que está asignada. Si está en el rastrillo, asígnala.');
    const guardiaCedula = limpiar(dto.guardiaCedula);
    const guardiaNombre = limpiar(dto.guardiaNombre);
    if (guardiaCedula && !guardiaNombre) throw new BadRequestException('Falta el nombre del guardia.');
    let puestoId: number | null = null;
    let puestoNombre: string | null = null;
    if (dto.puestoId != null) {
      const p = await this.prisma.cPPuestoServicio.findFirst({ where: { id: dto.puestoId, companyId: actor.companyId }, select: { id: true, nombre: true } });
      if (!p) throw new BadRequestException('El puesto elegido no existe.');
      puestoId = p.id;
      puestoNombre = p.nombre;
    }
    if (!guardiaCedula && puestoId == null) throw new BadRequestException('Elige a quién pasa el arma: un guardia, un puesto o ambos.');
    const donde = (g: string | null, p: string | null) => [g, p ? `puesto ${p}` : null].filter(Boolean).join(' · ') || 'sin indicar';
    const antes = donde(arma.guardiaNombre, arma.puestoNombre);
    const despues = donde(guardiaNombre, puestoNombre);
    if (antes === despues) throw new BadRequestException('El arma ya está ahí: elige otro guardia u otro puesto.');
    const actualizada = await this.prisma.invArma.update({
      where: { id },
      data: {
        puestoId,
        puestoNombre,
        guardiaCedula,
        guardiaNombre,
        asignadaAt: new Date(),
        eventos: {
          create: {
            tipo: 'TRASLADO',
            detalle: `${descripcionTraslado(arma.guardiaNombre, arma.puestoNombre, guardiaNombre, puestoNombre)}${limpiar(dto.motivo) ? ` ${limpiar(dto.motivo)}` : ''}`,
            puestoNombre,
            guardiaNombre,
            porNombre: actor.nombre,
          },
        },
      },
    });
    return this.vistaArmaCompleta(actualizada);
  }

  /** La misma inspección para varias armas a la vez (típico: se revisaron todas en el rastrillo sin novedad). */
  async inspeccionarLote(actor: ActorInventario, dto: InspeccionLoteDto) {
    const ids = [...new Set(dto.armaIds ?? [])];
    if (ids.length === 0) throw new BadRequestException('Elige al menos un arma.');
    this.datosInspeccion(dto.inspeccion);
    const armas = await this.prisma.invArma.findMany({ where: { companyId: actor.companyId, id: { in: ids } }, select: { id: true, serie: true, estado: true } });
    if (armas.length !== ids.length) throw new BadRequestException('Alguna de las armas elegidas ya no existe. Actualiza la lista.');
    const deBaja = armas.filter((a) => a.estado === 'BAJA').map((a) => a.serie);
    if (deBaja.length) throw new BadRequestException(`Estas armas están dadas de baja y no se inspeccionan: ${deBaja.join(', ')}.`);
    await this.prisma.$transaction(
      async (tx) => {
        for (const a of armas) await this.guardarInspeccion(actor, a.id, (dto.inspeccion.momento as MomentoInspeccion | undefined) ?? 'REVISION', dto.inspeccion, tx);
      },
      { timeout: 30000 },
    );
    return { inspeccionadas: armas.length, resultado: resultadoInspeccion(this.datosInspeccion(dto.inspeccion).items, !!dto.inspeccion.noApta) };
  }

  /**
   * Enviar armas (solo las DISPONIBLES y operativas del rastrillo) y material a un puesto; las armas, además, a un guardia si se
   * indica. Todo se valida ANTES de mover nada (armas elegidas, existencias de cada material) para no dejar el envío a medias.
   */
  async enviarAPuesto(actor: ActorInventario, puestoId: number, dto: EnviarAPuestoDto) {
    const puesto = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId: actor.companyId }, select: { id: true, nombre: true } });
    if (!puesto) throw new NotFoundException('Puesto no encontrado.');
    const armaIds = [...new Set(dto.armas ?? [])];
    const material = (dto.material ?? []).filter((m) => m.cantidad > 0);
    if (armaIds.length === 0 && material.length === 0) throw new BadRequestException('Elige al menos un arma o un material para enviar.');
    if (dto.inspeccion && armaIds.length && this.datosInspeccion(dto.inspeccion).resultado === 'NO_APTA')
      throw new BadRequestException('La revisión salió «No apta»: no se envían armas así. Inspecciona y manda a mantenimiento las que fallen.');
    const guardiaCedula = limpiar(dto.guardiaCedula);
    const guardiaNombre = limpiar(dto.guardiaNombre);
    if (guardiaCedula && !guardiaNombre) throw new BadRequestException('Falta el nombre del guardia.');

    if (armaIds.length) {
      const vistas = (await this.listarArmas(actor.companyId)).filter((a) => armaIds.includes(a.id));
      if (vistas.length !== armaIds.length) throw new BadRequestException('Alguna de las armas elegidas ya no existe. Actualiza la lista.');
      const noEstan = vistas.filter((a) => a.estado !== 'DISPONIBLE').map((a) => a.serie);
      if (noEstan.length) throw new BadRequestException(`Estas armas ya no están en el rastrillo: ${noEstan.join(', ')}. Actualiza la lista.`);
      const noOp = vistas.filter((a) => a.operativa === false);
      if (noOp.length) throw new BadRequestException(`Estas armas no están operativas y no se envían: ${noOp.map((a) => `${a.serie} (${a.motivosNoOperativa.join(', ').toLowerCase()})`).join('; ')}.`);
    }
    if (material.length) {
      const arts = new Map((await this.listarArticulos(actor.companyId)).map((a) => [a.id, a]));
      const pedido = new Map<number, number>();
      for (const m of material) pedido.set(m.articuloId, (pedido.get(m.articuloId) ?? 0) + m.cantidad);
      for (const [aid, cant] of pedido) {
        const art = arts.get(aid);
        if (!art || !art.activo) throw new BadRequestException('Alguno de los materiales ya no está disponible. Actualiza la lista.');
        if (cant > art.enBodega) throw new BadRequestException(`En el rastrillo solo hay ${art.enBodega} ${pluralUnidad(art.unidad, art.enBodega)} de ${art.nombre}${art.variante ? ` (${art.variante})` : ''}.`);
      }
    }

    let armasEnviadas = 0;
    let materialEnviado = 0;
    try {
      for (const id of armaIds) {
        await this.asignarArma(actor, id, { puestoId, guardiaCedula, guardiaNombre, ...(dto.inspeccion ? { inspeccion: dto.inspeccion } : {}) });
        armasEnviadas++;
      }
      for (const m of material) {
        await this.registrarMovimiento(actor, { articuloId: m.articuloId, tipo: 'ENTREGA', cantidad: m.cantidad, puestoId, lote: m.lote ?? undefined, motivo: dto.motivo ?? undefined } as CrearMovimientoDto);
        materialEnviado++;
      }
    } catch (err) {
      const msg = err instanceof BadRequestException ? String(((err.getResponse() as { message?: string | string[] })?.message) ?? err.message) : 'No se pudo completar el envío.';
      const hecho = armasEnviadas + materialEnviado;
      throw new BadRequestException(hecho > 0 ? `${msg} Ya se enviaron ${armasEnviadas} armas y ${materialEnviado} materiales; revisa el puesto y envía lo que falta.` : msg);
    }
    return { puestoId, puesto: puesto.nombre, armas: armasEnviadas, material: materialEnviado };
  }

  /**
   * Retirar de un puesto lo que se indica (normalmente todo): cada arma vuelve al rastrillo con su revisión rápida y cada material con
   * su estado. El puesto puede ser uno de la app (`puestoId`) o un nombre escrito (inventario cargado sin enlazar).
   */
  async retirarDePuesto(actor: ActorInventario, dto: RetirarDePuestoDto) {
    const armasPedidas = dto.armas ?? [];
    const materialPedido = dto.material ?? [];
    if (armasPedidas.length === 0 && materialPedido.length === 0) throw new BadRequestException('Este puesto no tiene nada que retirar.');
    const puestos = await this.prisma.cPPuestoServicio.findMany({ where: { companyId: actor.companyId }, select: { id: true, nombre: true } });
    const indice = indicePuestosPorNombre(puestos);
    let destino: { id: number | null; nombre: string };
    if (dto.puestoId != null) {
      const p = puestos.find((x) => x.id === dto.puestoId);
      if (!p) throw new NotFoundException('Puesto no encontrado.');
      destino = { id: p.id, nombre: p.nombre };
    } else if (limpiar(dto.puestoNombre)) destino = { id: null, nombre: limpiar(dto.puestoNombre)! };
    else throw new BadRequestException('Indica de qué puesto se retira.');
    const esDelPuesto = (pid: number | null, pnombre: string | null) => {
      const resuelto = puestoDeRegistro(indice, pid, pnombre);
      return destino.id != null ? resuelto === destino.id : resuelto == null && normalizarPuesto(pnombre) === normalizarPuesto(destino.nombre);
    };

    // 1) Se valida todo antes de mover nada.
    const armasBD = armasPedidas.length
      ? await this.prisma.invArma.findMany({ where: { companyId: actor.companyId, id: { in: armasPedidas.map((a) => a.id) } } })
      : [];
    for (const r of armasPedidas) {
      const arma = armasBD.find((a) => a.id === r.id);
      if (!arma) throw new BadRequestException('Alguna de las armas ya no existe. Actualiza la lista.');
      if (arma.estado !== 'ASIGNADA' || !esDelPuesto(arma.puestoId, arma.puestoNombre))
        throw new BadRequestException(`El arma ${arma.serie} ya no está en este puesto. Actualiza la lista.`);
      if (r.revision !== 'BIEN' && !limpiar(r.observaciones)) throw new BadRequestException(`Cuenta qué encontraste en el arma ${arma.serie}.`);
    }
    const tenencias = materialPedido.length ? (await this.tenencias(actor.companyId)).filter((t) => {
          if (t.tenedorTipo !== 'PUESTO') return false;
          const resuelto = puestoDeTenedor(indice, t.tenedor, t.puestoNombre);
          return destino.id != null ? resuelto === destino.id : resuelto == null && normalizarPuesto(t.puestoNombre) === normalizarPuesto(destino.nombre);
        }) : [];
    const aDevolver: { articuloId: number; cantidad: number; estado: string; tenedor: (typeof tenencias)[number] }[] = [];
    for (const m of materialPedido) {
      let falta = m.cantidad;
      for (const t of tenencias.filter((x) => x.articuloId === m.articuloId)) {
        const tomar = Math.min(falta, t.cantidad - aDevolver.filter((d) => d.tenedor === t).reduce((n, d) => n + d.cantidad, 0));
        if (tomar > 0) {
          aDevolver.push({ articuloId: m.articuloId, cantidad: tomar, estado: m.estadoDevuelto, tenedor: t });
          falta -= tomar;
        }
        if (falta <= 0) break;
      }
      if (falta > 0) throw new BadRequestException('Alguno de los materiales ya no está en este puesto o hay menos de lo indicado. Actualiza la lista.');
    }

    // 2) Se mueve.
    let armas = 0;
    let material = 0;
    let noAptas = 0;
    try {
      for (const r of armasPedidas) {
        const obs = limpiar(r.observaciones);
        const inspeccion: InspeccionArmaDto = {
          items: ITEMS_INSPECCION.map((clave) => ({ clave, ok: r.revision === 'BIEN' || (r.revision === 'NOVEDAD' && clave !== 'ESTADO_GENERAL') })),
          noApta: r.revision === 'NO_APTA',
          observaciones: obs,
        };
        await this.devolverArma(actor, r.id, limpiar(dto.motivo) ?? `Retirada del puesto ${destino.nombre}.`, inspeccion);
        armas++;
        if (r.revision === 'NO_APTA') noAptas++;
      }
      for (const d of aDevolver) {
        const t = d.tenedor;
        await this.registrarMovimiento(actor, {
          articuloId: d.articuloId,
          tipo: 'DEVOLUCION',
          cantidad: d.cantidad,
          estadoDevuelto: d.estado,
          ...(t.tenedor.startsWith('P:') ? { puestoId: Number(t.tenedor.slice(2)) } : { puestoNombre: t.puestoNombre }),
          motivo: limpiar(dto.motivo) ?? `Retirado del puesto ${destino.nombre}.`,
        } as CrearMovimientoDto);
        material++;
      }
    } catch (err) {
      const msg = err instanceof BadRequestException ? String(((err.getResponse() as { message?: string | string[] })?.message) ?? err.message) : 'No se pudo completar el retiro.';
      throw new BadRequestException(armas + material > 0 ? `${msg} Ya volvieron ${armas} armas y ${material} materiales al rastrillo; actualiza el puesto y repite lo que falta.` : msg);
    }
    return { puesto: destino.nombre, armas, material, noAptas };
  }

  /**
   * Los puestos con lo que tienen hoy (armas y material), agrupables por entidad y contrato, para la pestaña «Puestos». Un puesto
   * se reconoce por `puestoId` o por nombre único. Aparte, lo cargado con un nombre de puesto que no existe en la app
   * (`sinRegistrar`). Solo lee.
   */
  async inventarioPorPuestos(companyId: number) {
    const hoy = hoyEcuador();
    const [contratos, puestos, armasTodas, tenencias] = await Promise.all([
      this.prisma.cPContrato.findMany({
        where: { companyId },
        select: { id: true, numero: true, objeto: true, estado: true, fechaInicio: true, fechaFin: true, entidad: { select: { id: true, nombre: true, tipo: true } } },
      }),
      this.prisma.cPPuestoServicio.findMany({ where: { companyId }, select: { id: true, nombre: true, contratoId: true }, orderBy: { nombre: 'asc' } }),
      this.listarArmas(companyId),
      this.tenencias(companyId),
    ]);
    const indice = indicePuestosPorNombre(puestos);
    const contratoPor = new Map(contratos.map((c) => [c.id, c]));
    const categoria = (nombre: string, tipo: string) => {
      const c = claseEquipo(nombre, tipo);
      return c === 'OTRO' && tipo === 'UNIFORME' ? 'UNIFORME' : c;
    };
    type Fila = {
      key: string;
      puestoId: number | null;
      nombre: string;
      contratoId: number | null;
      contratoNumero: string | null;
      contratoEstado: string | null;
      contratoFechaFin: string | null;
      contratoTerminado: boolean;
      /** Contrato activo cuya fecha de inicio aún no llega: todavía no está en servicio (2026-12-22). */
      contratoPorIniciar: boolean;
      /** Orden cargada sin fechas reales («POR COMPLETAR…»): sus fechas son de relleno, no está terminada. */
      contratoSinFechas: boolean;
      entidad: string;
      tipoEntidad: string | null;
      armas: ReturnType<InventarioService['vistaArma']>[];
      equipo: { articuloId: number; articulo: string; variante: string; unidad: string; categoria: string; cantidad: number; tipoArticulo: string }[];
    };
    const filas = new Map<string, Fila>();
    for (const p of puestos) {
      const c = contratoPor.get(p.contratoId);
      const fin = aISO(c?.fechaFin);
      filas.set(`P:${p.id}`, {
        key: `P:${p.id}`,
        puestoId: p.id,
        nombre: p.nombre,
        contratoId: c?.id ?? null,
        contratoNumero: c?.numero ?? null,
        contratoEstado: c?.estado ?? null,
        contratoFechaFin: fin,
        contratoSinFechas: !!c && esSinFechas(c),
        contratoTerminado: !!c && (c.estado === 'FINALIZADO' || (!esSinFechas(c) && !!fin && fin < hoy)),
        contratoPorIniciar: !!c && c.estado === 'ACTIVO' && !esSinFechas(c) && !!aISO(c.fechaInicio) && aISO(c.fechaInicio)! > hoy,
        entidad: c?.entidad?.nombre ?? 'Sin entidad',
        tipoEntidad: c?.entidad?.tipo ?? null,
        armas: [],
        equipo: [],
      });
    }
    const sinRegistrar = (nombre: string): Fila => {
      const k = `N:${normalizarPuesto(nombre)}`;
      let f = filas.get(k);
      if (!f)
        filas.set(
          k,
          (f = {
            key: k, puestoId: null, nombre, contratoId: null, contratoNumero: null, contratoEstado: null, contratoFechaFin: null,
            contratoTerminado: false, contratoPorIniciar: false, contratoSinFechas: false, entidad: 'Puestos sin registrar en la aplicación', tipoEntidad: null, armas: [], equipo: [],
          }),
        );
      return f;
    };
    for (const a of armasTodas) {
      if (a.estado !== 'ASIGNADA') continue;
      const pid = puestoDeRegistro(indice, a.puestoId, a.puestoNombre);
      if (pid != null) filas.get(`P:${pid}`)?.armas.push(a);
      else if (limpiar(a.puestoNombre)) sinRegistrar(a.puestoNombre!).armas.push(a);
    }
    for (const t of tenencias) {
      if (t.tenedorTipo !== 'PUESTO') continue;
      const pid = puestoDeTenedor(indice, t.tenedor, t.puestoNombre);
      const f = pid != null ? filas.get(`P:${pid}`) : limpiar(t.puestoNombre) ? sinRegistrar(t.puestoNombre!) : undefined;
      if (!f) continue;
      const previo = f.equipo.find((e) => e.articuloId === t.articuloId);
      if (previo) previo.cantidad += t.cantidad;
      else f.equipo.push({ articuloId: t.articuloId, articulo: t.articulo, variante: t.variante, unidad: t.unidad, categoria: categoria(t.articulo, t.tipoArticulo), cantidad: t.cantidad, tipoArticulo: t.tipoArticulo });
    }
    const lista = [...filas.values()].map((f) => {
      const suma = (c: string) => f.equipo.filter((e) => e.categoria === c).reduce((n, e) => n + e.cantidad, 0);
      return {
        ...f,
        totalArmas: f.armas.length,
        armasSinInspeccion: f.armas.filter((a) => a.inspeccionPendiente).length,
        chalecos: suma('CHALECO'),
        uniformes: suma('UNIFORME'),
        municion: suma('MUNICION'),
        otroEquipo: suma('OTRO'),
        totalEquipo: f.equipo.reduce((n, e) => n + e.cantidad, 0),
      };
    });
    lista.sort((x, y) => (x.puestoId == null ? 1 : 0) - (y.puestoId == null ? 1 : 0) || x.entidad.localeCompare(y.entidad, 'es') || (x.contratoNumero ?? '').localeCompare(y.contratoNumero ?? '', 'es') || x.nombre.localeCompare(y.nombre, 'es'));
    return {
      puestos: lista,
      // Armas y material en puestos de contratos que ya terminaron: hay que retirarlos.
      contratosTerminados: lista
        .filter((f) => f.contratoTerminado && (f.totalArmas > 0 || f.totalEquipo > 0))
        .map((f) => ({ puestoId: f.puestoId, puesto: f.nombre, contratoNumero: f.contratoNumero, entidad: f.entidad, armas: f.totalArmas, equipo: f.totalEquipo })),
    };
  }

  /**
   * Armas entregadas que no están en ningún puesto de la aplicación (solo lee; para la vista de Contratación Pública).
   * Cada una lleva su observación (la nota o lo que se anotó al dejarla sin puesto) y, si esa anotación nombra la orden,
   * la orden y la entidad.
   */
  async armasSinPuesto(companyId: number) {
    const [armasTodas, puestos, contratos] = await Promise.all([
      this.listarArmas(companyId, 'ASIGNADA'),
      this.prisma.cPPuestoServicio.findMany({ where: { companyId }, select: { id: true, nombre: true } }),
      this.prisma.cPContrato.findMany({ where: { companyId }, select: { numero: true, entidad: { select: { nombre: true } } } }),
    ]);
    const indice = indicePuestosPorNombre(puestos);
    const sueltas = armasTodas.filter((a) => puestoDeRegistro(indice, a.puestoId, a.puestoNombre) == null);
    const ids = sueltas.map((a) => a.id);
    const eventos = ids.length
      ? await this.prisma.$queryRaw<{ armaId: number; detalle: string | null }[]>`
          SELECT DISTINCT ON ("armaId") "armaId", "detalle" FROM "InvArmaEvento"
          WHERE "armaId" = ANY(${ids}::int[]) AND "tipo" = 'EDICION' AND "detalle" ILIKE '%sin puesto%'
          ORDER BY "armaId", "createdAt" DESC, "id" DESC`
      : [];
    const detalle = new Map(eventos.map((e) => [e.armaId, e.detalle ?? '']));
    const porNumero = new Map(contratos.map((c) => [c.numero.toUpperCase(), c.entidad?.nombre ?? null]));
    // Texto corto para la tabla (el completo va en el tooltip): «Falta indicar el puesto (desde 17/12/2026)» o la primera frase de la nota.
    const resumenObservacion = (t: string | null): string | null => {
      const x = limpio(t);
      if (!x) return null;
      if (/queda sin puesto/i.test(x)) {
        const desde = x.match(/(\d{2}\/\d{2}\/\d{4})/)?.[1];
        return desde ? `Falta indicar el puesto (desde ${desde})` : 'Falta indicar el puesto';
      }
      if (/^Nombre del puesto corregido/i.test(x)) return 'Nombre del puesto corregido';
      const frase = x.replace(/^CORREGIR\s*(\([^)]*\))?:?\s*/i, '').split(/[;.]/)[0].trim();
      const corta = frase.length > 60 ? `${frase.slice(0, 57).trim()}…` : frase;
      return corta ? corta.charAt(0).toUpperCase() + corta.slice(1) : null;
    };
    // El inventario no debe mencionar de dónde salieron los datos: se quita la mención del archivo en las notas.
    const limpio = (t: string | null) =>
      (t ?? '').replace(/\s*\((?:leído|cargado)[^)]*\)/gi, '').replace(/\b(?:del|el)\s+Excel(?:\s+de\s+Operaciones)?/gi, 'la carga').trim() || null;
    return sueltas
      .map((a) => {
        const texto = detalle.get(a.id) ?? null;
        const numero = texto?.match(/\borden\s+([A-Za-z0-9-]+)/i)?.[1]?.toUpperCase() ?? null;
        const conocido = numero != null && porNumero.has(numero);
        return {
          id: a.id,
          serie: a.serie,
          clase: a.clase,
          categoria: a.categoria ?? null,
          marca: a.marca,
          modelo: a.modelo,
          calibre: a.calibre,
          puestoNombre: a.puestoNombre,
          ciudad: a.ciudad,
          guardiaNombre: a.guardiaNombre,
          contratoNumero: conocido ? numero : null,
          entidad: conocido ? (porNumero.get(numero!) ?? null) : null,
          observacion: limpio(texto) ?? limpio(a.notas),
          observacionCorta: resumenObservacion(texto) ?? resumenObservacion(a.notas),
        };
      })
      // Primero las que se pudieron ligar a una orden (por entidad y orden); después las demás, por el nombre de puesto anotado.
      .sort((x, y) => (x.contratoNumero ? 0 : 1) - (y.contratoNumero ? 0 : 1) || (x.entidad ?? '').localeCompare(y.entidad ?? '', 'es') || (x.contratoNumero ?? '').localeCompare(y.contratoNumero ?? '', 'es') || (x.puestoNombre ?? '').localeCompare(y.puestoNombre ?? '', 'es'));
  }

  /**
   * Armas por tipo y por contrato, para la pestaña Inventario del Dashboard de Contratación Pública (solo lee; reutiliza las mismas
   * lecturas que el inventario de Operaciones). Tres cifras por tipo de arma: entregadas en contratos, libres en el rastrillo
   * (disponibles y operativas, las que se pueden asignar) y entregadas sin puesto. Los filtros de tipo de entidad y región solo
   * recortan lo entregado en contratos: el rastrillo y las armas sin puesto no pertenecen a un contrato.
   */
  async armasPorContratoCP(companyId: number, filtros: { tipo?: string; region?: string }, filas: FilaDeDotacion[]) {
    // «SIN_TIPO»: filas sin serie que no piden un tipo concreto.
    const CLASES = ['REVOLVER', 'PISTOLA', 'ESCOPETA', 'OTRA', 'SIN_TIPO'] as const;
    // Clase de poder del arma (letal, letal móvil, fogueo, traumática): InvArma.categoria. Sin dato = «SIN_CLASE» (nunca se inventa).
    const CATEGORIAS = ['LETAL', 'LETAL_MOVIL', 'TRAUMATICA', 'FOGUEO', 'NO_LETAL', 'SIN_CLASE'] as const;
    const [porPuestos, rastrillo, sinPuesto, datos, fichas] = await Promise.all([
      this.inventarioPorPuestos(companyId),
      this.listarArmas(companyId, 'DISPONIBLE'),
      this.armasSinPuesto(companyId),
      this.prisma.$queryRaw<{ id: number; region: string | null; provincia: string | null; provinciaEntidad: string | null }[]>`
        SELECT c.id, x.region, x.provincia, e.provincia AS "provinciaEntidad"
          FROM "CPContrato" c
          JOIN "CPEntidadPublica" e ON e.id = c."entidadId"
          LEFT JOIN "CPContratoEconomia" x ON x."contratoId" = c.id
         WHERE c."companyId" = ${companyId}`.catch(() => [] as { id: number; region: string | null; provincia: string | null; provinciaEntidad: string | null }[]),
      this.fichasDeDotacion(companyId),
    ]);
    // Dotación de un puesto, con la marca, serie y caducidad que se anotaron al entregarla.
    const dotacionDe = (p: (typeof porPuestos.puestos)[number]) =>
      p.equipo.map((e) => ({
        articulo: e.articulo, variante: e.variante, unidad: e.unidad, categoria: e.categoria, cantidad: e.cantidad,
        detalle: fichas.get(`${e.articuloId}|${p.puestoId ?? normalizarPuesto(p.nombre)}`) ?? null,
      }));
    const regionDe = new Map(datos.map((d) => [d.id, d.region ?? regionDeProvincia(d.provincia ?? d.provinciaEntidad) ?? 'SIN_REGION']));
    const claseDe = (c: string) => ((CLASES as readonly string[]).includes(c) ? c : 'OTRA');
    const vacioClases = () => Object.fromEntries(CLASES.map((c) => [c, 0])) as Record<string, number>;
    const categoriaDe = (c: string | null | undefined) => ((CATEGORIAS as readonly string[]).includes(c ?? '') ? (c as string) : 'SIN_CLASE');
    const vacioCategorias = () => Object.fromEntries(CATEGORIAS.map((c) => [c, 0])) as Record<string, number>;

    type Contrato = {
      contratoId: number; numero: string | null; entidad: string; tipoEntidad: string | null; region: string; terminado: boolean; porIniciar: boolean; sinFechas: boolean;
      total: number; porClase: Record<string, number>; porCategoria: Record<string, number>;
      armas: { id: number; serie: string; clase: string; categoria: string; marca: string | null; modelo: string | null; calibre: string | null; puestoNombre: string; permisoVence: string | null; permiso: string; diasParaVencer: number | null; situacionMantenimiento: string; municiones: number | null; ciudad: string | null }[];
      /** Puestos del contrato que tienen dotación (chalecos, uniformes, munición…). */
      dotacion: { puestoNombre: string; equipo: ReturnType<typeof dotacionDe> }[];
      /** El listado «Dotación del contrato». Los totales por tipo y clase salen de sus filas de armas. */
      filas: FilaDeDotacion[];
    };
    const contratos = new Map<number, Contrato>();
    // Dotación anotada en lugares que no son un puesto de la aplicación: no es de ningún contrato, pero se ve.
    const dotacionSinContrato: Contrato['dotacion'] = [];
    for (const p of porPuestos.puestos) {
      if (p.contratoId == null) {
        if (p.equipo.length && !filtros.tipo && !filtros.region) dotacionSinContrato.push({ puestoNombre: p.nombre, equipo: dotacionDe(p) });
        continue;
      }
      if (p.armas.length === 0 && p.equipo.length === 0 && !filas.some((f) => f.contratoId === p.contratoId)) continue;
      const region = regionDe.get(p.contratoId) ?? 'SIN_REGION';
      if (filtros.tipo && p.tipoEntidad !== filtros.tipo) continue;
      if (filtros.region && region !== filtros.region) continue;
      let c = contratos.get(p.contratoId);
      if (!c) {
        c = { contratoId: p.contratoId, numero: p.contratoNumero, entidad: p.entidad, tipoEntidad: p.tipoEntidad, region, terminado: p.contratoTerminado, porIniciar: p.contratoPorIniciar, sinFechas: !!p.contratoSinFechas, total: 0, porClase: vacioClases(), porCategoria: vacioCategorias(), armas: [], dotacion: [], filas: [] };
        contratos.set(p.contratoId, c);
      }
      if (p.equipo.length) c.dotacion.push({ puestoNombre: p.nombre, equipo: dotacionDe(p) });
      for (const a of p.armas) {
        const clase = claseDe(a.clase);
        const categoria = categoriaDe(a.categoria);
        c.armas.push({ id: a.id, serie: a.serie, clase, categoria, marca: a.marca, modelo: a.modelo, calibre: a.calibre, puestoNombre: p.nombre, permisoVence: a.permisoVence, permiso: a.permiso, diasParaVencer: a.diasParaVencer, situacionMantenimiento: a.situacionMantenimiento, municiones: a.municiones, ciudad: a.ciudad });
      }
    }
    // Un contrato sin puestos también puede tener filas (todavía sin serie).
    const sinPuestos = [...new Set(filas.map((f) => f.contratoId))].filter((id) => !contratos.has(id) && !porPuestos.puestos.some((p) => p.contratoId === id));
    if (sinPuestos.length) {
      const otros = await this.prisma.cPContrato.findMany({
        where: { companyId, id: { in: sinPuestos } },
        select: { id: true, numero: true, objeto: true, estado: true, fechaInicio: true, fechaFin: true, entidad: { select: { nombre: true, tipo: true } } },
      });
      const hoy = hoyEcuador();
      for (const x of otros) {
        const region = regionDe.get(x.id) ?? 'SIN_REGION';
        const tipoEntidad = x.entidad?.tipo ?? null;
        if ((filtros.tipo && tipoEntidad !== filtros.tipo) || (filtros.region && region !== filtros.region)) continue;
        const sinFechas = esSinFechas(x);
        const terminado = x.estado === 'FINALIZADO' || (!sinFechas && !!x.fechaFin && aISO(x.fechaFin)! < hoy);
        const porIniciar = x.estado === 'ACTIVO' && !sinFechas && !!x.fechaInicio && aISO(x.fechaInicio)! > hoy;
        contratos.set(x.id, { contratoId: x.id, numero: x.numero, entidad: x.entidad?.nombre ?? 'Sin entidad', tipoEntidad, region, terminado, porIniciar, sinFechas, total: 0, porClase: vacioClases(), porCategoria: vacioCategorias(), armas: [], dotacion: [], filas: [] });
      }
    }
    const lista = [...contratos.values()].sort((a, b) => a.entidad.localeCompare(b.entidad, 'es') || (a.numero ?? '').localeCompare(b.numero ?? '', 'es'));
    for (const c of lista) c.armas.sort((a, b) => a.clase.localeCompare(b.clase) || a.serie.localeCompare(b.serie, 'es'));

    for (const c of lista) {
      c.filas = filas.filter((f) => f.contratoId === c.contratoId);
      for (const f of c.filas) {
        if (f.articulo !== 'ARMA') continue;
        c.total += 1;
        c.porClase[f.clase ? claseDe(f.clase) : 'SIN_TIPO'] += 1;
        c.porCategoria[categoriaDe(f.categoria)] += 1;
      }
    }

    const entregadas = vacioClases();
    for (const c of lista) for (const k of CLASES) entregadas[k] += c.porClase[k];
    const libres = vacioClases();
    const fuera = vacioClases();
    for (const a of rastrillo) (a.operativa !== false ? libres : fuera)[claseDe(a.clase)] += 1;
    const sueltas = vacioClases();
    for (const a of sinPuesto) sueltas[claseDe(a.clase)] += 1;
    // Lo mismo por clase de poder. Todo arma cae en una sola ficha de cada vista: así la suma de las fichas siempre cuadra con el total.
    const entC = vacioCategorias(); const libC = vacioCategorias(); const fueC = vacioCategorias(); const sueC = vacioCategorias();
    for (const c of lista) for (const k of CATEGORIAS) entC[k] += c.porCategoria[k];
    for (const a of rastrillo) (a.operativa !== false ? libC : fueC)[categoriaDe(a.categoria)] += 1;
    for (const a of sinPuesto) sueC[categoriaDe(a.categoria)] += 1;
    const suma = (o: Record<string, number>) => Object.values(o).reduce((n, v) => n + v, 0);
    return {
      tipos: CLASES.map((clase) => ({ clase, entregadas: entregadas[clase], libres: libres[clase], fuera: fuera[clase], sinPuesto: sueltas[clase] })),
      categorias: CATEGORIAS.map((categoria) => ({ categoria, entregadas: entC[categoria], libres: libC[categoria], fuera: fueC[categoria], sinPuesto: sueC[categoria] })),
      totales: {
        entregadas: suma(entregadas),
        libres: suma(libres),
        fuera: suma(fuera),
        sinPuesto: suma(sueltas),
        contratos: lista.filter((c) => c.total > 0).length,
        sinSerie: lista.reduce((n, c) => n + c.filas.filter((f) => f.articulo === 'ARMA' && !f.serie).length, 0),
      },
      contratos: lista,
      dotacionSinContrato,
    };
  }

  /**
   * Las armas libres en el rastrillo (estado DISPONIBLE), con lo justo para mirarlas desde Contratación Pública. Es la misma lectura de
   * `listarArmas` que usa el Dashboard: «operativa» = true cuenta como «Libres en rastrillo»; las demás están en el rastrillo pero fuera de servicio.
   */
  async rastrilloCP(companyId: number) {
    const armas = await this.listarArmas(companyId, 'DISPONIBLE');
    return armas.map((a) => ({
      id: a.id, serie: a.serie, clase: a.clase, marca: a.marca, modelo: a.modelo, calibre: a.calibre,
      categoria: a.categoria, permisoVence: a.permisoVence, permiso: a.permiso, diasParaVencer: a.diasParaVencer, situacionMantenimiento: a.situacionMantenimiento, municiones: a.municiones, ciudad: a.ciudad, uso: a.uso,
      operativa: a.operativa !== false, motivos: a.motivosNoOperativa ?? [],
    }));
  }

  /** Armas en mantenimiento (no están libres en el rastrillo, pero tampoco entregadas) y el material guardado en la armería. Solo lee. */
  async materialRastrillo(companyId: number) {
    const [articulos, enMantenimiento] = await Promise.all([
      this.listarArticulos(companyId),
      this.prisma.invArma.count({ where: { companyId, estado: 'MANTENIMIENTO' } }),
    ]);
    return {
      enMantenimiento,
      material: articulos
        .filter((a) => a.enBodega > 0)
        .map((a) => ({ id: a.id, tipo: a.tipo, nombre: a.nombre, variante: a.variante, unidad: a.unidad, cantidad: a.enBodega })),
    };
  }

  /** Marca, serie y caducidad que quedaron anotadas al entregar un chaleco u otro material, por artículo y puesto. */
  async fichasDeDotacion(companyId: number): Promise<Map<string, string>> {
    const filas = await this.prisma.invMovimiento.findMany({
      where: { companyId, tipo: 'ENTREGA', motivo: { not: null } },
      orderBy: { id: 'asc' },
      select: { articuloId: true, puestoId: true, puestoNombre: true, motivo: true },
    });
    const out = new Map<string, string>();
    for (const f of filas) {
      const partes = [...(f.motivo ?? '').matchAll(/(?:^|\. )(Marca|Serie|Caduca) (.+?)(?=\.(?: |$))/g)].map((m) => `${m[1].toLowerCase()} ${m[2]}`);
      const lugar = f.puestoId ?? (f.puestoNombre ? normalizarPuesto(f.puestoNombre) : null);
      if (!partes.length || lugar == null) continue;
      const k = `${f.articuloId}|${lugar}`;
      const texto = partes.join(', ');
      const previo = out.get(k);
      out.set(k, previo && !previo.includes(texto) ? `${previo}; ${texto}` : texto);
    }
    return out;
  }

  // ───────────────────────── Caducidad y plan de reposición (Fase 1, M-112) ─────────────────────────

  /**
   * Lotes que vencen (chalecos…), por artículo: cuántas unidades están vencidas, vencen en 30 días y en 31 a 90, y cuántas hay que
   * reponer (vencidas + las que vencen en 90 días). Solo artículos con vida útil o con alguna entrada con fecha de caducidad. Solo lee.
   */
  async caducidad(companyId: number) {
    const hoy = hoyEcuador();
    const articulos = await this.prisma.$queryRaw<
      { id: number; nombre: string; variante: string; tipo: string; unidad: string; vidaUtilMeses: number | null }[]
    >`
      SELECT a."id", a."nombre", a."variante", a."tipo", a."unidad", a."vidaUtilMeses" FROM "InvArticulo" a
      WHERE a."companyId" = ${companyId} AND a."activo" = true
        AND (a."vidaUtilMeses" IS NOT NULL OR EXISTS (SELECT 1 FROM "InvMovimiento" m WHERE m."articuloId" = a."id" AND m."vence" IS NOT NULL))
      ORDER BY a."nombre", a."variante"`;
    const vacio = { vencidas: 0, vencen30: 0, vencen90: 0, vigentes: 0, reponer: 0 };
    if (articulos.length === 0) return { fecha: hoy, articulos: [], totales: vacio };
    const ids = articulos.map((a) => a.id);
    const movs = await this.prisma.$queryRaw<{ articuloId: number; tipo: string; cantidad: number; fecha: Date; vence: Date | null }[]>`
      SELECT "articuloId", "tipo", "cantidad", "fecha", "vence" FROM "InvMovimiento"
      WHERE "companyId" = ${companyId} AND "articuloId" = ANY(${ids}::int[]) ORDER BY "fecha", "id"`;
    const totales = { ...vacio };
    const lista = articulos.map((a) => {
      const propios = movs.filter((m) => m.articuloId === a.id);
      const entradas = propios.filter((m) => m.tipo === 'ENTRADA').map((m) => ({ fecha: aISO(m.fecha)!, cantidad: m.cantidad, vence: aISO(m.vence) }));
      const salidas = propios.reduce((n, m) => n + (m.tipo === 'BAJA' ? m.cantidad : m.tipo === 'AJUSTE' && m.cantidad < 0 ? -m.cantidad : 0), 0);
      const lotes = lotesDeCaducidad(entradas, salidas, a.vidaUtilMeses).map((l) => ({
        ...l,
        estado: estadoCaducidad(l.vence, hoy),
        dias: diasEntre(hoy, l.vence),
      }));
      const suma = (e: string) => lotes.filter((l) => l.estado === e).reduce((n, l) => n + l.cantidad, 0);
      const r = { vencidas: suma('VENCIDO'), vencen30: suma('POR_VENCER_30'), vencen90: suma('POR_VENCER_90'), vigentes: suma('VIGENTE') };
      const reponer = r.vencidas + r.vencen30 + r.vencen90;
      totales.vencidas += r.vencidas;
      totales.vencen30 += r.vencen30;
      totales.vencen90 += r.vencen90;
      totales.vigentes += r.vigentes;
      totales.reponer += reponer;
      return { ...a, ...r, reponer, proximoVence: lotes[0]?.vence ?? null, lotes };
    });
    // Lo más urgente primero: más unidades vencidas, luego las que vencen antes.
    lista.sort((x, y) => y.vencidas - x.vencidas || y.vencen30 - x.vencen30 || y.reponer - x.reponer || x.nombre.localeCompare(y.nombre));
    return { fecha: hoy, articulos: lista, totales, diasPlan: DIAS_PLAN_CADUCIDAD };
  }

  // ───────────────────────── Resumen ─────────────────────────

  /** Lo que pide atención: artículos por reponer y permisos de armas vencidos o por vencer. Solo lee. */
  async resumen(companyId: number) {
    const hoy = hoyEcuador();
    const [articulos, armas, caducidad, cfg, porPuestos] = await Promise.all([
      this.listarArticulos(companyId),
      this.listarArmas(companyId),
      this.caducidad(companyId),
      this.configInventario(companyId),
      this.inventarioPorPuestos(companyId),
    ]);
    const activos = articulos.filter((a) => a.activo);
    const reposicion = activos
      .filter((a) => a.alerta)
      .sort((a, b) => a.enBodega - b.enBodega)
      .map((a) => ({
        id: a.id,
        tipo: a.tipo,
        nombre: a.nombre,
        variante: a.variante,
        unidad: a.unidad,
        enBodega: a.enBodega,
        stockMinimo: a.stockMinimo,
        reponer: a.reponer,
        estado: a.estado,
      }));
    const vigentes = armas.filter((a) => a.estado !== 'BAJA');
    // Permisos de tenencia y de porte vencidos o por vencer (cada permiso es una fila).
    const porVencer = (e: string) => e === 'VENCIDO' || e === 'POR_VENCER';
    // Quién tiene el arma: se lee en la misma lista, sin abrir cada ficha.
    const tieneDe = (a: (typeof armas)[number]) => (a.estado === 'ASIGNADA' ? [a.guardiaNombre, a.puestoNombre].filter(Boolean).join(' · ') : 'En el rastrillo');
    const permisos = vigentes
      .flatMap((a) => [
        ...(porVencer(a.permiso)
          ? [{ tipo: 'TENENCIA' as const, id: a.id, serie: a.serie, clase: a.clase, marca: a.marca, modelo: a.modelo, estado: a.estado, permisoNumero: a.permisoNumero, permisoVence: a.permisoVence, permiso: a.permiso, diasParaVencer: a.diasParaVencer, tiene: tieneDe(a) }]
          : []),
        ...(porVencer(a.permisoPorte)
          ? [{ tipo: 'PORTE' as const, id: a.id, serie: a.serie, clase: a.clase, marca: a.marca, modelo: a.modelo, estado: a.estado, permisoNumero: a.permisoPorteNumero, permisoVence: a.permisoPorteVence, permiso: a.permisoPorte, diasParaVencer: a.diasParaVencerPorte, tiene: tieneDe(a) }]
          : []),
      ])
      .sort((a, b) => (a.diasParaVencer ?? 0) - (b.diasParaVencer ?? 0));
    const sinPermiso = vigentes.filter((a) => a.permiso === 'SIN_PERMISO').length;
    // Armas operativas (M-110): sin mantenimiento ni permiso vencido, sin «no apta» pendiente y fuera de mantenimiento.
    const noOperativas = vigentes
      .filter((a) => a.operativa === false)
      .map((a) => ({ id: a.id, serie: a.serie, clase: a.clase, marca: a.marca, modelo: a.modelo, estado: a.estado, motivos: a.motivosNoOperativa }));
    const operativas = vigentes.length - noOperativas.length;
    // Rastrillo = la bodega o armería de Gemeseg: armas disponibles y material sin entregar.
    const enRastrillo = vigentes.filter((a) => a.estado === 'DISPONIBLE');
    const operativasRastrillo = enRastrillo.filter((a) => a.operativa !== false);
    const porClase: Record<string, number> = {};
    for (const a of operativasRastrillo) porClase[a.clase] = (porClase[a.clase] ?? 0) + 1;
    const materialRastrillo = activos
      .filter((a) => a.enBodega > 0)
      .map((a) => {
        const c = claseEquipo(a.nombre, a.tipo);
        return { id: a.id, nombre: a.nombre, variante: a.variante, unidad: a.unidad, enBodega: a.enBodega, categoria: c === 'OTRO' && a.tipo === 'UNIFORME' ? 'UNIFORME' : c };
      });
    const sumaCat = (c: string) => materialRastrillo.filter((m) => m.categoria === c).reduce((n, m) => n + m.enBodega, 0);
    // Inspecciones pendientes: nunca inspeccionadas o con el plazo vencido (cuenta también un mantenimiento reciente).
    const pendientes = vigentes
      .filter((a) => a.inspeccionPendiente)
      .sort((a, b) => (b.diasDesdeRevision ?? 1e9) - (a.diasDesdeRevision ?? 1e9))
      .map((a) => ({ id: a.id, serie: a.serie, clase: a.clase, estado: a.estado, ultima: a.ultimaRevision, dias: a.diasDesdeRevision, origen: a.origenRevision, tiene: a.estado === 'ASIGNADA' ? [a.guardiaNombre, a.puestoNombre].filter(Boolean).join(' · ') : 'En el rastrillo' }));
    return {
      fecha: hoy,
      articulos: {
        total: activos.length,
        porReponer: reposicion.length,
        sobreMaximo: activos.filter((a) => a.estado === 'SOBRE_MAXIMO').length,
      },
      armas: {
        total: vigentes.length,
        // De baja: no cuentan en el total ni en el % de operativas; se muestran aparte.
        bajas: armas.length - vigentes.length,
        asignadas: vigentes.filter((a) => a.estado === 'ASIGNADA').length,
        disponibles: vigentes.filter((a) => a.estado === 'DISPONIBLE').length,
        mantenimiento: vigentes.filter((a) => a.estado === 'MANTENIMIENTO').length,
        permisosVencidos: permisos.filter((p) => p.permiso === 'VENCIDO').length,
        permisosPorVencer: permisos.filter((p) => p.permiso === 'POR_VENCER').length,
        sinPermiso,
        operativas,
        porcentajeOperativas: vigentes.length ? Math.round((operativas / vigentes.length) * 1000) / 10 : null,
        sinMantenimiento: vigentes.filter((a) => a.mantenimiento === 'SIN_REGISTRO').length,
      },
      rastrillo: {
        armasOperativas: operativasRastrillo.length,
        armasNoOperativas: enRastrillo.length - operativasRastrillo.length,
        armasEnMantenimiento: vigentes.filter((a) => a.estado === 'MANTENIMIENTO').length,
        porClase,
        chalecos: sumaCat('CHALECO'),
        uniformes: sumaCat('UNIFORME'),
        municion: sumaCat('MUNICION'),
        otroEquipo: sumaCat('OTRO'),
        material: materialRastrillo,
      },
      inspecciones: {
        plazoMeses: cfg.inspeccionMeses,
        pendientes: pendientes.length,
        nunca: pendientes.filter((p) => p.ultima == null).length,
        vencidas: pendientes.filter((p) => p.ultima != null).length,
        porVencer: vigentes.filter((a) => a.inspeccion === 'POR_VENCER').length,
        lista: pendientes,
      },
      contratosTerminados: porPuestos.contratosTerminados,
      reposicion,
      permisos,
      noOperativas,
      caducidad: caducidad.totales,
    };
  }
}

/** «Pasó del puesto A al puesto B (sigue con Juan)» en lenguaje de Operaciones: dice solo lo que cambió. */
function descripcionTraslado(guardiaAntes: string | null, puestoAntes: string | null, guardiaDespues: string | null, puestoDespues: string | null): string {
  const cambios: string[] = [];
  if ((guardiaAntes ?? '') !== (guardiaDespues ?? '')) {
    cambios.push(`pasó de ${guardiaAntes ?? 'ningún guardia'} a ${guardiaDespues ?? 'ningún guardia'}`);
  }
  if ((puestoAntes ?? '') !== (puestoDespues ?? '')) {
    cambios.push(`${puestoAntes ? `salió del puesto ${puestoAntes}` : 'sin puesto antes'} y ${puestoDespues ? `quedó en el puesto ${puestoDespues}` : 'quedó sin puesto'}`);
  }
  const sigue = guardiaAntes && guardiaAntes === guardiaDespues ? ` (sigue con ${guardiaDespues})` : '';
  const texto = cambios.join('; ');
  return `${texto.charAt(0).toUpperCase()}${texto.slice(1)}${sigue}.`;
}
