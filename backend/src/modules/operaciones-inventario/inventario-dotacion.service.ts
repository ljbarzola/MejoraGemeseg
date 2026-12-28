import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ActorInventario, InventarioService } from './inventario.service';
import { claseEquipo, indicePuestosPorNombre, puestoDeRegistro, puestoDeTenedor } from './inventario-puestos.util';
import { armaSirve, planDotacion, type ArmaEntregada, type FilaGuardada, type MaterialEntregado } from './inventario-dotacion.util';
import type { AgregarDotacionDto, ArmaDeFilaDto, ArmaNuevaDeFilaDto, CorregirArmaDeFilaDto, DeshacerDevolucionDto, EditarDotacionDto } from './dto/inventario.dto';

type Fila = FilaGuardada & { marca: string | null; modelo: string | null; vence: Date | null };
type ArmaVista = Awaited<ReturnType<InventarioService['listarArmas']>>[number];

const hoyEcuador = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
/** Tiempo para deshacer una asignación o devolución hecha desde el listado (el aviso en pantalla dura 10 s; margen por la red). */
const VENTANA_DESHACER_MS = 2 * 60 * 1000;
const limpio = (v: string | null | undefined) => (v ?? '').trim() || null;
const CLASE_TXT: Record<string, string> = { LETAL: 'letal', NO_LETAL: 'no letal', LETAL_MOVIL: 'letal móvil', TRAUMATICA: 'traumática', FOGUEO: 'de fogueo' };
const TIPO_TXT: Record<string, string> = { PISTOLA: 'pistola', REVOLVER: 'revólver', ESCOPETA: 'escopeta', OTRA: 'otra' };
/** «Arma (pistola, letal)», «Chaleco», «200 municiones»: para el historial. */
const describirRequisito = (f: { articulo: string; categoria: string | null; clase: string | null; cantidad: number }) =>
  f.articulo === 'MUNICION' ? `${f.cantidad} municiones`
  : f.articulo === 'CHALECO' ? 'Chaleco'
  : `Arma${f.clase || f.categoria ? ` (${[f.clase ? TIPO_TXT[f.clase] : null, f.categoria ? CLASE_TXT[f.categoria] : null].filter(Boolean).join(', ')})` : ''}`;
/** «Serie: vacío → 123; Marca: A → B» con solo lo que cambió, o '' si nada. */
const diferencias = (pares: [string, string | null, string | null][]) =>
  pares.filter(([, a, b]) => (a ?? '') !== (b ?? '')).map(([n, a, b]) => `${n}: ${a ?? 'vacío'} → ${b ?? 'vacío'}`).join('; ');

/**
 * El listado «Dotación del contrato»: lo ven y lo completan Contratación Pública y Operaciones. Las armas no se duplican: cada fila
 * apunta a un arma del inventario, y poner o quitar la serie es entregar o devolver esa arma.
 */
@Injectable()
export class DotacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventario: InventarioService,
  ) {}

  /** Una sola puesta al día a la vez por empresa: así nunca se repite una fila. */
  private conBloqueo<T>(companyId: number, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(72018, ${companyId}::int)`;
        return fn(tx);
      },
      { timeout: 30000, maxWait: 30000 },
    );
  }

  private leerFilas(tx: Prisma.TransactionClient, companyId: number) {
    return tx.$queryRaw<Fila[]>`
      SELECT "id", "contratoId", "puestoId", "articulo", "categoria", "clase", "armaId", "cantidad", "serie", "marca", "modelo", "vence", "origen"
        FROM "InvDotacion" WHERE "companyId" = ${companyId} ORDER BY "id"`;
  }

  /** Pone las filas al día con lo entregado y las devuelve con lo necesario para mostrarlas. */
  private async sincronizar(tx: Prisma.TransactionClient, companyId: number) {
    const [puestos, armas, tenencias] = await Promise.all([
      this.prisma.cPPuestoServicio.findMany({ where: { companyId }, select: { id: true, nombre: true, contratoId: true }, orderBy: { nombre: 'asc' } }),
      this.inventario.listarArmas(companyId, 'ASIGNADA'),
      this.inventario.tenencias(companyId),
    ]);
    const indice = indicePuestosPorNombre(puestos);
    const contratoDePuesto = new Map(puestos.map((p) => [p.id, p.contratoId]));
    const entregadas: ArmaEntregada[] = [];
    const puestoDeArma = new Map<number, number>();
    for (const a of armas) {
      const puestoId = puestoDeRegistro(indice, a.puestoId, a.puestoNombre);
      const contratoId = puestoId != null ? contratoDePuesto.get(puestoId) : undefined;
      if (puestoId == null || contratoId == null) continue;
      puestoDeArma.set(a.id, puestoId);
      entregadas.push({ id: a.id, contratoId, puestoId, categoria: a.categoria ?? null, clase: a.clase });
    }
    const material: MaterialEntregado[] = [];
    for (const t of tenencias) {
      if (t.tenedorTipo !== 'PUESTO') continue;
      const articulo = claseEquipo(t.articulo, t.tipoArticulo);
      const puestoId = puestoDeTenedor(indice, t.tenedor, t.puestoNombre);
      const contratoId = puestoId != null ? contratoDePuesto.get(puestoId) : undefined;
      if (articulo === 'OTRO' || puestoId == null || contratoId == null) continue;
      material.push({ contratoId, puestoId, articulo, cantidad: t.cantidad });
    }

    let filas = await this.leerFilas(tx, companyId);
    const plan = planDotacion(filas, entregadas, material, contratoDePuesto);
    if (plan.borrar.length) await tx.$executeRaw`DELETE FROM "InvDotacion" WHERE "companyId" = ${companyId} AND "id" = ANY(${plan.borrar}::int[])`;
    if (plan.desligar.length) await tx.$executeRaw`UPDATE "InvDotacion" SET "armaId" = NULL, "updatedAt" = NOW() WHERE "id" = ANY(${plan.desligar}::int[])`;
    for (const l of plan.ligar) await tx.$executeRaw`UPDATE "InvDotacion" SET "armaId" = ${l.armaId}, "updatedAt" = NOW() WHERE "id" = ${l.id}`;
    for (const c of plan.cantidades) await tx.$executeRaw`UPDATE "InvDotacion" SET "cantidad" = ${c.cantidad}, "updatedAt" = NOW() WHERE "id" = ${c.id}`;
    for (const n of plan.insertar)
      await tx.$executeRaw`
        INSERT INTO "InvDotacion" ("companyId", "contratoId", "puestoId", "articulo", "armaId", "cantidad", "origen")
        VALUES (${companyId}, ${n.contratoId}, ${n.puestoId}::int, ${n.articulo}, ${n.armaId}::int, ${n.cantidad}, ${n.origen})`;
    if (plan.borrar.length || plan.desligar.length || plan.ligar.length || plan.cantidades.length || plan.insertar.length) filas = await this.leerFilas(tx, companyId);
    return { filas, puestos, armas: new Map(armas.map((a) => [a.id, a])), puestoDeArma };
  }

  private vista(f: Fila, ctx: { puestos: { id: number; nombre: string }[]; armas: Map<number, ArmaVista>; puestoDeArma: Map<number, number> }, fichas: Map<string, string>, articulos: { id: number; clase: string }[]) {
    const a = f.armaId != null ? ctx.armas.get(f.armaId) : undefined;
    const puestoId = a ? (ctx.puestoDeArma.get(a.id) ?? f.puestoId) : f.puestoId;
    // Marca, serie y caducidad que se anotaron al entregar el chaleco desde Operaciones.
    const detalle = f.articulo === 'CHALECO' && f.origen === 'ENTREGA' && !f.serie
      ? (articulos.filter((x) => x.clase === 'CHALECO').map((x) => fichas.get(`${x.id}|${puestoId}`)).find(Boolean) ?? null)
      : null;
    return {
      id: f.id,
      contratoId: f.contratoId,
      puestoId,
      puestoNombre: ctx.puestos.find((p) => p.id === puestoId)?.nombre ?? null,
      articulo: f.articulo,
      categoria: a ? (a.categoria ?? f.categoria) : f.categoria,
      clase: a ? a.clase : f.clase,
      cantidad: f.cantidad,
      origen: f.origen,
      serie: a ? a.serie : f.serie,
      marca: a ? a.marca : f.marca,
      modelo: a ? a.modelo : f.modelo,
      vence: f.vence ? f.vence.toISOString().slice(0, 10) : null,
      detalle,
      arma: a
        ? { id: a.id, serie: a.serie, clase: a.clase, categoria: a.categoria ?? null, marca: a.marca, modelo: a.modelo, calibre: a.calibre, permisoVence: a.permisoVence, permiso: a.permiso, diasParaVencer: a.diasParaVencer, situacionMantenimiento: a.situacionMantenimiento, municiones: a.municiones, ciudad: a.ciudad }
        : null,
    };
  }

  /** Todas las filas de la empresa, ya al día. */
  private async todas(companyId: number) {
    const [ctx, fichas, articulos] = await Promise.all([
      this.conBloqueo(companyId, (tx) => this.sincronizar(tx, companyId)),
      this.inventario.fichasDeDotacion(companyId),
      this.inventario.listarArticulos(companyId),
    ]);
    const clases = articulos.map((x) => ({ id: x.id, clase: claseEquipo(x.nombre, x.tipo) as string }));
    return { puestos: ctx.puestos, filas: ctx.filas.map((f) => this.vista(f, ctx, fichas, clases)) };
  }

  async deContrato(companyId: number, contratoId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({ where: { id: contratoId, companyId }, select: { id: true, numero: true, entidad: { select: { nombre: true } } } });
    if (!contrato) throw new NotFoundException('Contrato no encontrado.');
    const { puestos, filas } = await this.todas(companyId);
    return {
      contratoId,
      numero: contrato.numero,
      entidad: contrato.entidad.nombre,
      puestos: puestos.filter((p) => p.contratoId === contratoId).map((p) => ({ id: p.id, nombre: p.nombre })),
      filas: filas
        .filter((f) => f.contratoId === contratoId)
        .sort((x, y) => (x.puestoNombre ?? '').localeCompare(y.puestoNombre ?? '', 'es') || x.articulo.localeCompare(y.articulo) || (x.serie ? 0 : 1) - (y.serie ? 0 : 1) || x.id - y.id),
    };
  }

  /** Pestaña Inventario de Contratación Pública: los conteos por contrato salen de las filas del listado. */
  async armasPorContratoCP(companyId: number, filtros: { tipo?: string; region?: string }) {
    const { filas } = await this.todas(companyId);
    return this.inventario.armasPorContratoCP(companyId, filtros, filas);
  }

  async agregar(actor: ActorInventario, dto: AgregarDotacionDto) {
    const companyId = actor.companyId;
    const contrato = await this.prisma.cPContrato.findFirst({ where: { id: dto.contratoId, companyId }, select: { id: true } });
    if (!contrato) throw new NotFoundException('Contrato no encontrado.');
    const puestoId = dto.puestoId ?? null;
    if (puestoId != null) {
      const puesto = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId, contratoId: dto.contratoId }, select: { id: true } });
      if (!puesto) throw new NotFoundException('Ese puesto no es de este contrato.');
    }
    const esArma = dto.articulo === 'ARMA';
    const filas = dto.articulo === 'MUNICION' ? 1 : dto.cantidad;
    if (filas > 200) throw new BadRequestException('Agrega como máximo 200 filas a la vez.');
    await this.conBloqueo(companyId, async (tx) => {
      await this.sincronizar(tx, companyId);
      for (let i = 0; i < filas; i++)
        await tx.$executeRaw`
          INSERT INTO "InvDotacion" ("companyId", "contratoId", "puestoId", "articulo", "categoria", "clase", "cantidad", "origen")
          VALUES (${companyId}, ${dto.contratoId}, ${puestoId}::int, ${dto.articulo}, ${esArma ? dto.categoria || null : null}, ${esArma ? dto.clase || null : null},
                  ${dto.articulo === 'MUNICION' ? dto.cantidad : 1}, 'REQUISITO')`;
      const que = dto.articulo === 'MUNICION' ? describirRequisito({ ...dto, categoria: null, clase: null }) : `${filas} × ${describirRequisito({ articulo: dto.articulo, categoria: esArma ? dto.categoria ?? null : null, clase: esArma ? dto.clase ?? null : null, cantidad: 1 })}`;
      await this.anotar(tx, actor, { id: null, contratoId: dto.contratoId, puestoId }, 'AGREGAR', `Agregó ${que}.`);
    });
    return this.deContrato(companyId, dto.contratoId);
  }

  private async fila(tx: Prisma.TransactionClient, companyId: number, id: number) {
    const { filas } = await this.sincronizar(tx, companyId);
    const f = filas.find((x) => x.id === id);
    if (!f) throw new NotFoundException('Esa fila ya no existe. Actualiza la lista.');
    return f;
  }

  /** Deja anotado en el historial del listado qué se hizo y quién (no aplica a entregas y devoluciones: esas quedan en el arma). */
  private async anotar(tx: Prisma.TransactionClient, actor: ActorInventario, f: { id: number | null; contratoId: number; puestoId: number | null }, tipo: string, detalle: string) {
    const puesto = f.puestoId != null ? await this.prisma.cPPuestoServicio.findFirst({ where: { id: f.puestoId }, select: { nombre: true } }) : null;
    await tx.$executeRaw`
      INSERT INTO "InvDotacionEvento" ("companyId", "contratoId", "filaId", "tipo", "puestoNombre", "detalle", "porNombre")
      VALUES (${actor.companyId}, ${f.contratoId}, ${f.id}::int, ${tipo}, ${puesto?.nombre ?? 'Todo el contrato'}, ${detalle}, ${actor.nombre})`;
  }

  /**
   * Editar una fila. Lo que exige el contrato (puesto, artículo, clase, tipo y, en municiones, la cantidad) solo se cambia en filas
   * anotadas por una persona y sin nada asignado. Un chaleco además lleva serie, marca, modelo y caducidad: los completa o corrige
   * Contratación Pública u Operaciones, venga la fila de quien venga, y cada cambio queda en el historial con el valor anterior.
   */
  async editar(actor: ActorInventario, id: number, dto: EditarDotacionDto) {
    const companyId = actor.companyId;
    const contratoId = await this.conBloqueo(companyId, async (tx) => {
      const f = await this.fila(tx, companyId, id);
      let articuloFinal = f.articulo;
      const cambiaRequisito = dto.puestoId !== undefined || dto.articulo !== undefined || dto.categoria !== undefined || dto.clase !== undefined;
      if (cambiaRequisito) {
        if (f.armaId != null) throw new BadRequestException('Esta fila ya tiene un arma asignada: para cambiarla, pídeselo a Operaciones.');
        if (f.origen === 'ENTREGA') throw new BadRequestException('Esto viene de lo entregado por Operaciones: se cambia desde el inventario.');
        const puestoId = dto.puestoId === undefined ? f.puestoId : dto.puestoId;
        if (puestoId != null) {
          const puesto = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId, contratoId: f.contratoId }, select: { id: true } });
          if (!puesto) throw new BadRequestException('Ese puesto no es de este contrato.');
        }
        const articulo = dto.articulo ?? f.articulo;
        articuloFinal = articulo;
        const esArma = articulo === 'ARMA';
        const categoria = esArma ? (dto.categoria === undefined ? f.categoria : dto.categoria || null) : null;
        const clase = esArma ? (dto.clase === undefined ? f.clase : dto.clase || null) : null;
        const cantidad = articulo === 'MUNICION' ? (dto.cantidad ?? (f.articulo === 'MUNICION' ? f.cantidad : 1)) : 1;
        // Al dejar de ser chaleco se borran sus datos para que no queden escondidos.
        const sigueChaleco = articulo === 'CHALECO' && f.articulo === 'CHALECO';
        await tx.$executeRaw`
          UPDATE "InvDotacion" SET "puestoId" = ${puestoId}::int, "articulo" = ${articulo}, "categoria" = ${categoria}, "clase" = ${clase}, "cantidad" = ${cantidad},
                 "serie" = ${sigueChaleco ? f.serie : null}, "marca" = ${sigueChaleco ? f.marca : null}, "modelo" = ${sigueChaleco ? f.modelo : null},
                 "vence" = ${sigueChaleco ? f.vence : null}::date, "updatedAt" = NOW()
           WHERE "id" = ${id}`;
        const antes = describirRequisito(f);
        const despues = describirRequisito({ articulo, categoria, clase, cantidad });
        const cambios = [antes !== despues ? `${antes} → ${despues}` : null, puestoId !== f.puestoId ? 'cambió de puesto' : null].filter(Boolean);
        if (cambios.length) await this.anotar(tx, actor, { id, contratoId: f.contratoId, puestoId }, 'EDICION', `Editó la fila: ${cambios.join('; ')}.`);
      } else if (dto.cantidad != null && f.articulo === 'MUNICION') {
        if (f.origen === 'ENTREGA') throw new BadRequestException('Esta cantidad viene de lo entregado: cámbiala en Operaciones, en el inventario.');
        if (dto.cantidad !== f.cantidad) {
          await tx.$executeRaw`UPDATE "InvDotacion" SET "cantidad" = ${dto.cantidad}, "updatedAt" = NOW() WHERE "id" = ${id}`;
          await this.anotar(tx, actor, f, 'EDICION', `Municiones: ${f.cantidad} → ${dto.cantidad}.`);
        }
      }
      const tocaDatos = dto.serie !== undefined || dto.marca !== undefined || dto.modelo !== undefined || dto.vence !== undefined;
      if (tocaDatos && articuloFinal === 'CHALECO') {
        const vence = dto.vence === undefined ? f.vence : dto.vence ? new Date(`${dto.vence}T00:00:00.000Z`) : null;
        const serie = dto.serie === undefined ? f.serie : limpio(dto.serie);
        const marca = dto.marca === undefined ? f.marca : limpio(dto.marca);
        const modelo = dto.modelo === undefined ? f.modelo : limpio(dto.modelo);
        if (serie) {
          const repetida = await tx.$queryRaw<{ id: number }[]>`
            SELECT "id" FROM "InvDotacion" WHERE "companyId" = ${companyId} AND "articulo" = 'CHALECO' AND UPPER("serie") = UPPER(${serie}) AND "id" <> ${id} LIMIT 1`;
          if (repetida.length) throw new BadRequestException('Ya hay un chaleco con esa serie.');
        }
        await tx.$executeRaw`UPDATE "InvDotacion" SET "serie" = ${serie}, "marca" = ${marca}, "modelo" = ${modelo}, "vence" = ${vence}::date, "updatedAt" = NOW() WHERE "id" = ${id}`;
        const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10).split('-').reverse().join('/') : null);
        const cambios = diferencias([['Serie', f.serie, serie], ['Marca', f.marca, marca], ['Modelo', f.modelo, modelo], ['Caducidad', iso(f.vence), iso(vence)]]);
        if (cambios) await this.anotar(tx, actor, f, 'DATOS', `Datos del chaleco: ${cambios}.`);
      } else if (tocaDatos && articuloFinal === 'ARMA') {
        throw new BadRequestException('Los datos de un arma se corrigen con «Corregir datos del arma».');
      }
      return f.contratoId;
    });
    return this.deContrato(companyId, contratoId);
  }

  /**
   * Corregir marca, modelo, calibre o caducidad del arma ya asignada a la fila (Contratación Pública u Operaciones). La serie no: cambiarla
   * sería devolver un arma y asignar otra. Queda en el historial del arma con el valor anterior y el nuevo.
   */
  async corregirArma(actor: ActorInventario, id: number, dto: CorregirArmaDeFilaDto) {
    const contratoId = await this.conBloqueo(actor.companyId, async (tx) => {
      const f = await this.fila(tx, actor.companyId, id);
      if (f.armaId == null) throw new BadRequestException('Esa fila no tiene arma asignada.');
      const arma = await this.prisma.invArma.findFirst({ where: { id: f.armaId, companyId: actor.companyId } });
      if (!arma) throw new NotFoundException('Arma no encontrada.');
      const fechaTxt = (d: Date | string | null) => (d ? (typeof d === 'string' ? d : d.toISOString().slice(0, 10)).split('-').reverse().join('/') : null);
      const marca = dto.marca === undefined ? arma.marca : limpio(dto.marca);
      const modelo = dto.modelo === undefined ? arma.modelo : limpio(dto.modelo);
      const calibre = dto.calibre === undefined ? arma.calibre : limpio(dto.calibre);
      const vence = dto.permisoVence === undefined ? arma.permisoVence : dto.permisoVence ? new Date(`${dto.permisoVence}T00:00:00.000Z`) : null;
      const cambios = diferencias([['Marca', arma.marca, marca], ['Modelo', arma.modelo, modelo], ['Calibre', arma.calibre, calibre], ['Caducidad del permiso', fechaTxt(arma.permisoVence), fechaTxt(vence)]]);
      if (!cambios) return f.contratoId;
      await tx.invArma.update({
        where: { id: arma.id },
        data: { marca, modelo, calibre, permisoVence: vence, eventos: { create: { tipo: 'EDICION', detalle: `Corrección desde la dotación del contrato: ${cambios}.`, puestoNombre: arma.puestoNombre, porNombre: actor.nombre } } },
      });
      return f.contratoId;
    });
    return this.deContrato(actor.companyId, contratoId);
  }

  /**
   * Quitar una fila. Sin nada asignado: Contratación Pública u Operaciones. Con un arma asignada solo Operaciones (`puedeRastrillo`):
   * el arma vuelve al rastrillo y la fila se borra.
   */
  async quitarFila(actor: ActorInventario, id: number, puedeRastrillo: boolean) {
    const companyId = actor.companyId;
    const contratoId = await this.conBloqueo(companyId, async (tx) => {
      const f = await this.fila(tx, companyId, id);
      if (f.armaId != null) {
        if (!puedeRastrillo) throw new ForbiddenException('Esta fila tiene un arma asignada: quitarla lo hace Operaciones.');
        await this.inventario.devolverArma(actor, f.armaId, 'Se quitó la fila de la dotación del contrato: vuelve al rastrillo.');
        if (f.origen === 'ENTREGA') return f.contratoId; // la fila desaparece sola al ponerse al día
      } else if (f.origen === 'ENTREGA') throw new BadRequestException('Esto está entregado: devuélvelo desde Operaciones, en el inventario.');
      await tx.$executeRaw`DELETE FROM "InvDotacion" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      await this.anotar(tx, actor, f, 'QUITAR', `Quitó la fila: ${describirRequisito(f)}${f.serie ? ` (serie ${f.serie})` : ''}.`);
      return f.contratoId;
    });
    return this.deContrato(companyId, contratoId);
  }

  /** La fila vacía de arma y el puesto al que se entregará. */
  private async filaPorCompletar(tx: Prisma.TransactionClient, companyId: number, id: number, puestoPedido: number | null | undefined) {
    const f = await this.fila(tx, companyId, id);
    if (f.articulo !== 'ARMA') throw new BadRequestException('Esa fila no es de un arma.');
    if (f.armaId != null) throw new BadRequestException('Esa fila ya tiene arma. Quita la serie primero.');
    const puestoId = f.puestoId ?? puestoPedido ?? null;
    if (puestoId == null) throw new BadRequestException('Elige el puesto donde queda el arma.');
    const puesto = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId, contratoId: f.contratoId }, select: { id: true } });
    if (!puesto) throw new BadRequestException('Ese puesto no es de este contrato.');
    return { f, puestoId };
  }

  private async entregar(tx: Prisma.TransactionClient, actor: ActorInventario, filaId: number, armaId: number, puestoId: number) {
    await this.inventario.asignarArma(actor, armaId, { puestoId });
    await tx.$executeRaw`UPDATE "InvDotacion" SET "armaId" = NULL WHERE "companyId" = ${actor.companyId} AND "armaId" = ${armaId}`;
    await tx.$executeRaw`UPDATE "InvDotacion" SET "armaId" = ${armaId}, "updatedAt" = NOW() WHERE "id" = ${filaId}`;
  }

  async elegirArma(actor: ActorInventario, id: number, dto: ArmaDeFilaDto) {
    const contratoId = await this.conBloqueo(actor.companyId, async (tx) => {
      const { f, puestoId } = await this.filaPorCompletar(tx, actor.companyId, id, dto.puestoId);
      const arma = await this.prisma.invArma.findFirst({ where: { id: dto.armaId, companyId: actor.companyId } });
      if (!arma || arma.estado !== 'DISPONIBLE') throw new BadRequestException('Esa arma ya no está libre en el rastrillo. Actualiza la lista.');
      if (!armaSirve(f, arma)) throw new BadRequestException('Esa arma no es de la clase o el tipo que pide la fila.');
      await this.entregar(tx, actor, id, arma.id, puestoId);
      return f.contratoId;
    });
    return this.deContrato(actor.companyId, contratoId);
  }

  async crearArma(actor: ActorInventario, id: number, dto: ArmaNuevaDeFilaDto) {
    const contratoId = await this.conBloqueo(actor.companyId, async (tx) => {
      const { f, puestoId } = await this.filaPorCompletar(tx, actor.companyId, id, dto.puestoId);
      // Se comprueba antes de crear: si no se puede entregar, no queda un arma suelta a medias.
      if (dto.permisoVence && dto.permisoVence < hoyEcuador()) throw new BadRequestException('El permiso está vencido: con esa fecha el arma no se puede entregar.');
      if (!armaSirve(f, { categoria: dto.categoria ?? null, clase: dto.clase ?? 'PISTOLA' })) throw new BadRequestException('La clase o el tipo no coincide con lo que pide la fila.');
      const arma = await this.inventario.crearArma(actor, {
        serie: dto.serie, clase: dto.clase, categoria: dto.categoria ?? f.categoria, marca: dto.marca, modelo: dto.modelo, calibre: dto.calibre,
        permisoVence: dto.permisoVence, municiones: dto.municiones,
      });
      await this.entregar(tx, actor, id, arma.id, puestoId);
      return f.contratoId;
    });
    return this.deContrato(actor.companyId, contratoId);
  }

  /** Quitar la serie = el arma vuelve al rastrillo. Si la fila venía de un requisito queda vacía; si no, desaparece. */
  async quitarArma(actor: ActorInventario, id: number) {
    const contratoId = await this.conBloqueo(actor.companyId, async (tx) => {
      const f = await this.fila(tx, actor.companyId, id);
      if (f.armaId == null) throw new BadRequestException('Esa fila no tiene arma.');
      await this.inventario.devolverArma(actor, f.armaId, 'Se quitó de la dotación del contrato: vuelve al rastrillo.');
      return f.contratoId;
    });
    return this.deContrato(actor.companyId, contratoId);
  }

  /** El último movimiento del arma, si lo hizo esta persona hace menos de VENTANA_DESHACER_MS. */
  private async ultimoEventoPropio(tx: Prisma.TransactionClient, armaId: number, tipo: string, actor: ActorInventario) {
    const eventos = await tx.invArmaEvento.findMany({ where: { armaId }, orderBy: { id: 'desc' }, take: 3 });
    const ultimo = eventos[0];
    if (!ultimo || ultimo.tipo !== tipo || ultimo.porNombre !== actor.nombre || Date.now() - ultimo.createdAt.getTime() > VENTANA_DESHACER_MS)
      throw new BadRequestException('Ya no se puede deshacer: pasó el tiempo o alguien más movió el arma.');
    return eventos;
  }

  /**
   * Deshacer una asignación recién hecha desde el listado (la persona que la hizo, en los 2 minutos siguientes). Si el arma se creó en esa
   * misma acción, se borra (era un arma escrita por error); si no, vuelve al rastrillo y la fila queda otra vez sin serie.
   */
  async deshacerAsignacion(actor: ActorInventario, filaId: number, armaId: number) {
    const contratoId = await this.conBloqueo(actor.companyId, async (tx) => {
      const f = await this.fila(tx, actor.companyId, filaId);
      if (f.armaId !== armaId) throw new BadRequestException('Ya no se puede deshacer: la fila cambió. Actualiza la lista.');
      const eventos = await this.ultimoEventoPropio(tx, armaId, 'ASIGNACION', actor);
      const recienCreada = eventos.length === 2 && eventos[1].tipo === 'ALTA' && eventos[1].porNombre === actor.nombre && Date.now() - eventos[1].createdAt.getTime() < VENTANA_DESHACER_MS;
      if (recienCreada) {
        const [mant, insp] = await Promise.all([
          tx.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "InvArmaMantenimiento" WHERE "armaId" = ${armaId}`,
          tx.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "InvArmaInspeccion" WHERE "armaId" = ${armaId}`,
        ]);
        if (!mant[0]?.n && !insp[0]?.n) {
          await tx.$executeRaw`UPDATE "InvDotacion" SET "armaId" = NULL, "updatedAt" = NOW() WHERE "id" = ${filaId}`;
          const borrada = await tx.invArma.delete({ where: { id: armaId } });
          await this.anotar(tx, actor, f, 'DESHACER', `Deshizo el registro del arma nueva serie ${borrada.serie}: se borró y la fila quedó sin arma.`);
          return f.contratoId;
        }
      }
      await this.inventario.devolverArma(actor, armaId, 'Se deshizo la asignación hecha desde la dotación del contrato.');
      return f.contratoId;
    });
    return this.deContrato(actor.companyId, contratoId);
  }

  /** Deshacer una devolución (solo Operaciones, en los 2 minutos siguientes): el arma vuelve al mismo puesto y, si sigue vacía, a la misma fila. */
  async deshacerDevolucion(actor: ActorInventario, dto: DeshacerDevolucionDto) {
    const contratoId = await this.conBloqueo(actor.companyId, async (tx) => {
      const arma = await this.prisma.invArma.findFirst({ where: { id: dto.armaId, companyId: actor.companyId } });
      if (!arma || arma.estado !== 'DISPONIBLE') throw new BadRequestException('Ya no se puede deshacer: el arma ya no está en el rastrillo.');
      await this.ultimoEventoPropio(tx, arma.id, 'DEVOLUCION', actor);
      const puesto = await this.prisma.cPPuestoServicio.findFirst({ where: { id: dto.puestoId, companyId: actor.companyId }, select: { id: true, contratoId: true } });
      if (!puesto) throw new BadRequestException('Ese puesto ya no existe.');
      const { filas } = await this.sincronizar(tx, actor.companyId);
      const f = dto.filaId != null ? filas.find((x) => x.id === dto.filaId) : undefined;
      if (f && f.articulo === 'ARMA' && f.armaId == null && armaSirve(f, arma)) await this.entregar(tx, actor, f.id, arma.id, puesto.id);
      else await this.inventario.asignarArma(actor, arma.id, { puestoId: puesto.id }); // la fila «entregada» se vuelve a crear sola
      return puesto.contratoId;
    });
    return this.deContrato(actor.companyId, contratoId);
  }

  /**
   * Historial del listado: entregas, devoluciones y correcciones de las armas de los puestos del contrato (eventos del arma, los mismos
   * de la ficha en Inventario) y lo anotado en el listado (filas agregadas, editadas o quitadas, datos de chalecos). Lo más nuevo primero.
   */
  async historial(companyId: number, contratoId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({ where: { id: contratoId, companyId }, select: { id: true } });
    if (!contrato) throw new NotFoundException('Contrato no encontrado.');
    const [puestos, filasArma] = await Promise.all([
      this.prisma.cPPuestoServicio.findMany({ where: { companyId, contratoId }, select: { nombre: true } }),
      this.prisma.$queryRaw<{ armaId: number }[]>`SELECT "armaId" FROM "InvDotacion" WHERE "companyId" = ${companyId} AND "contratoId" = ${contratoId} AND "armaId" IS NOT NULL`,
    ]);
    const nombres = puestos.map((p) => p.nombre);
    const armas = filasArma.map((x) => x.armaId);
    const [deArmas, deListado] = await Promise.all([
      nombres.length || armas.length
        ? this.prisma.invArmaEvento.findMany({
            where: {
              arma: { companyId },
              OR: [
                { tipo: { in: ['ASIGNACION', 'DEVOLUCION', 'TRASLADO'] }, puestoNombre: { in: nombres } },
                { tipo: 'EDICION', armaId: { in: armas } },
              ],
            },
            orderBy: { id: 'desc' },
            take: 150,
            include: { arma: { select: { serie: true } } },
          })
        : Promise.resolve([]),
      this.prisma.$queryRaw<{ id: number; tipo: string; createdAt: Date; porNombre: string; puestoNombre: string | null; detalle: string }[]>`
        SELECT "id", "tipo", "createdAt", "porNombre", "puestoNombre", "detalle" FROM "InvDotacionEvento"
         WHERE "companyId" = ${companyId} AND "contratoId" = ${contratoId} ORDER BY "id" DESC LIMIT 150`,
    ]);
    return [
      ...deArmas.map((e) => ({ clave: `a${e.id}`, tipo: e.tipo, fecha: e.createdAt.toISOString(), porNombre: e.porNombre, puestoNombre: e.puestoNombre, detalle: e.detalle, serie: e.arma.serie })),
      ...deListado.map((e) => ({ clave: `l${e.id}`, tipo: e.tipo, fecha: e.createdAt.toISOString(), porNombre: e.porNombre, puestoNombre: e.puestoNombre, detalle: e.detalle, serie: null })),
    ].sort((x, y) => y.fecha.localeCompare(x.fecha)).slice(0, 200);
  }
}
