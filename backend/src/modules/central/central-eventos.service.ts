import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CentralSenalesService } from './central-senales.service';
import {
  esDemorado,
  promedioSegundos,
  sinSenalDePrueba,
} from './central-motor.util';
import { contratosDeClientes } from './central-servicios.util';
import type {
  CerrarDto,
  CerrarVariosDto,
  LlamadaDto,
  RecategorizarDto,
} from './dto/central.dto';
import type { CuentaFila, EventoFila, UsuarioCentral } from './central.types';

const SELECT_EVENTO = Prisma.sql`
  SELECT e.*, c."nombre" AS "cuentaNombre", c."estado" AS "cuentaEstado"
  FROM "CentralEvento" e LEFT JOIN "CentralCuenta" c ON c."id" = e."cuentaId"`;

type Tx = Prisma.TransactionClient;

@Injectable()
export class CentralEventosService {
  private readonly logger = new Logger(CentralEventosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly senales: CentralSenalesService,
  ) {}

  async tiempos(companyId: number) {
    const filas = await this.prisma.$queryRaw<
      { minutosDemorado: number; minutosAvisoSupervisor: number }[]
    >`
      SELECT "minutosDemorado", "minutosAvisoSupervisor" FROM "CentralConfig" WHERE "companyId" = ${companyId}`;
    return filas[0] ?? { minutosDemorado: 10, minutosAvisoSupervisor: 5 };
  }

  private conDemora(eventos: EventoFila[], minutos: number, ahora: Date) {
    return eventos.map((e) => ({
      ...e,
      demorado: esDemorado(e, minutos, ahora),
    }));
  }

  /** Abiertos, lo urgente y lo más antiguo primero. */
  private abiertos(companyId: number) {
    return this.prisma.$queryRaw<EventoFila[]>(Prisma.sql`
      ${SELECT_EVENTO} WHERE e."companyId" = ${companyId} AND e."estado" <> 'CERRADO'
      ORDER BY e."prioridad", e."creadoEn", e."id"`);
  }

  async bandeja(user: UsuarioCentral) {
    await this.senales.revisar(user.companyId);
    const ahora = new Date();
    const [eventos, tiempos, supervisores, puedeConfigurar] = await Promise.all(
      [
        this.abiertos(user.companyId),
        this.tiempos(user.companyId),
        this.senales.supervisores(user.companyId),
        this.senales.puedeConfigurar(user),
      ],
    );
    return {
      ahora,
      ...tiempos,
      yo: {
        userId: user.userId,
        esSupervisor:
          user.role === 'ADMIN' || supervisores.includes(user.userId),
        puedeConfigurar,
        esAdmin: user.role === 'ADMIN',
      },
      eventos: this.conDemora(eventos, tiempos.minutosDemorado, ahora),
    };
  }

  /** Vista en vivo: todo lo abierto y lo cerrado en las últimas 24 horas. */
  async supervision(companyId: number) {
    await this.senales.revisar(companyId);
    const ahora = new Date();
    const tiempos = await this.tiempos(companyId);
    const eventos = await this.prisma.$queryRaw<EventoFila[]>(Prisma.sql`
      ${SELECT_EVENTO} WHERE e."companyId" = ${companyId}
        AND (e."estado" <> 'CERRADO' OR e."cerradoEn" > ${new Date(ahora.getTime() - 86_400_000)})
      ORDER BY (e."estado" = 'CERRADO'), e."prioridad", e."creadoEn", e."id"`);
    return {
      ahora,
      ...tiempos,
      eventos: this.conDemora(eventos, tiempos.minutosDemorado, ahora),
    };
  }

  async resumen(companyId: number, dias: number) {
    await this.senales.revisar(companyId);
    const ahora = new Date();
    const tiempos = await this.tiempos(companyId);
    const desde = new Date(ahora.getTime() - dias * 86_400_000);
    const [abiertos, delPeriodo, cuentas, pruebas, pasos, bajaEnviando] =
      await Promise.all([
        this.abiertos(companyId),
        this.prisma.$queryRaw<
          { creadoEn: Date; tomadoEn: Date | null; cerradoEn: Date | null }[]
        >`
        SELECT "creadoEn", "tomadoEn", "cerradoEn" FROM "CentralEvento"
        WHERE "companyId" = ${companyId} AND "creadoEn" >= ${desde}`,
        this.prisma.$queryRaw<CuentaFila[]>`
        SELECT * FROM "CentralCuenta" WHERE "companyId" = ${companyId} AND "estado" <> 'BAJA' ORDER BY "numero"`,
        this.senales.ultimasPruebas(companyId),
        this.prisma.$queryRaw<
          {
            codigos: number;
            resoluciones: number;
            categorias: number;
            resultados: number;
            cuentas: number;
          }[]
        >`
        SELECT
          (SELECT count(*) FROM "CentralCodigo" WHERE "companyId" = ${companyId})::int AS "codigos",
          (SELECT count(*) FROM "CentralCatalogo" WHERE "companyId" = ${companyId} AND "tipo" = 'RESOLUCION' AND "activo")::int AS "resoluciones",
          (SELECT count(*) FROM "CentralCatalogo" WHERE "companyId" = ${companyId} AND "tipo" = 'CATEGORIA' AND "activo")::int AS "categorias",
          (SELECT count(*) FROM "CentralCatalogo" WHERE "companyId" = ${companyId} AND "tipo" = 'RESULTADO_LLAMADA' AND "activo")::int AS "resultados",
          (SELECT count(*) FROM "CentralCuenta" WHERE "companyId" = ${companyId})::int AS "cuentas"`,
        this.senales.deCuentasDeBaja(companyId, desde),
      ]);
    return {
      ahora,
      dias,
      ...tiempos,
      pendientes: [1, 2, 3, 4].map((prioridad) => ({
        prioridad,
        total: abiertos.filter((e) => e.prioridad === prioridad).length,
        sinTomar: abiertos.filter(
          (e) => e.prioridad === prioridad && e.estado === 'PENDIENTE',
        ).length,
      })),
      demorados: abiertos.filter((e) =>
        esDemorado(e, tiempos.minutosDemorado, ahora),
      ).length,
      segundosHastaTomar: promedioSegundos(
        delPeriodo.map((e) => ({ desde: e.creadoEn, hasta: e.tomadoEn })),
      ),
      segundosHastaCerrar: promedioSegundos(
        delPeriodo.map((e) => ({ desde: e.creadoEn, hasta: e.cerradoEn })),
      ),
      eventosDelPeriodo: delPeriodo.length,
      sinPrueba: cuentas
        .filter((c) => sinSenalDePrueba(c, pruebas.get(c.id) ?? null, ahora))
        .map((c) => ({
          id: c.id,
          numero: c.numero,
          nombre: c.nombre,
          estado: c.estado,
          pruebaCadaHoras: c.pruebaCadaHoras,
          ultimaPrueba: pruebas.get(c.id) ?? null,
        })),
      bajaEnviando,
      pasos: pasos[0],
    };
  }

  private async buscar(companyId: number, id: number): Promise<EventoFila> {
    const filas = await this.prisma.$queryRaw<EventoFila[]>(Prisma.sql`
      ${SELECT_EVENTO} WHERE e."id" = ${id} AND e."companyId" = ${companyId}`);
    if (!filas[0]) throw new NotFoundException('Ese evento no existe.');
    return filas[0];
  }

  async detalle(companyId: number, id: number) {
    const evento = await this.buscar(companyId, id);
    const tiempos = await this.tiempos(companyId);
    const [cuentas, historial, ultimos] = await Promise.all([
      evento.cuentaId
        ? this.prisma.$queryRaw<
            CuentaFila[]
          >`SELECT * FROM "CentralCuenta" WHERE "id" = ${evento.cuentaId} AND "companyId" = ${companyId}`
        : Promise.resolve([] as CuentaFila[]),
      this.prisma.$queryRaw`
        SELECT "id", "tipo", "usuarioNombre", "detalle", "creadoEn" FROM "CentralHistorial"
        WHERE "eventoId" = ${id} AND "companyId" = ${companyId} ORDER BY "id"`,
      this.prisma.$queryRaw`
        SELECT "id", "titulo", "estado", "creadoEn", "resolucion", "prioridad" FROM "CentralEvento"
        WHERE "companyId" = ${companyId} AND "id" <> ${id} AND upper("cuentaNumero") = upper(${evento.cuentaNumero})
        ORDER BY "creadoEn" DESC LIMIT 8`,
    ]);
    const cliente = cuentas[0]?.salesClientId;
    const contratos = cliente
      ? ((await contratosDeClientes(this.prisma, companyId, [cliente])).get(
          cliente,
        ) ?? [])
      : [];
    return {
      evento: this.conDemora([evento], tiempos.minutosDemorado, new Date())[0],
      cuenta: cuentas[0] ? { ...cuentas[0], contratos } : null,
      historial,
      ultimos,
    };
  }

  private async nombreDe(userId: number): Promise<string> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    });
    return u?.fullName ?? 'Usuario';
  }

  private anotar(
    tx: Tx,
    companyId: number,
    eventoId: number,
    tipo: string,
    userId: number,
    nombre: string,
    detalle: string,
  ) {
    return tx.$executeRaw`
      INSERT INTO "CentralHistorial" ("companyId", "eventoId", "tipo", "usuarioId", "usuarioNombre", "detalle")
      VALUES (${companyId}, ${eventoId}, ${tipo}, ${userId}, ${nombre}, ${detalle})`;
  }

  /** Explica por qué no se pudo: otro lo tomó, ya se cerró o no existe. */
  private async conflicto(
    companyId: number,
    id: number,
    userId: number,
  ): Promise<never> {
    const e = await this.buscar(companyId, id);
    if (e.estado === 'CERRADO')
      throw new ConflictException('Este evento ya está cerrado.');
    if (e.operadorId && e.operadorId !== userId) {
      throw new ConflictException(`Lo está atendiendo ${e.operadorNombre}.`);
    }
    throw new ConflictException('El evento cambió. Vuelve a abrirlo.');
  }

  /**
   * Tomar (o retomar uno propio en espera). Es atómico: la base solo actualiza la fila si sigue libre, así que de dos
   * operadores a la vez gana uno solo y el otro recibe quién lo tiene.
   */
  async tomar(user: UsuarioCentral, id: number) {
    await this.tomarUno(user, await this.nombreDe(user.userId), id);
    return this.detalle(user.companyId, id);
  }

  private async tomarUno(
    user: UsuarioCentral,
    nombre: string,
    id: number,
  ): Promise<void> {
    const hecho = await this.prisma.$transaction(async (tx) => {
      const libre = await tx.$executeRaw`
        UPDATE "CentralEvento" SET "estado" = 'EN_ATENCION', "operadorId" = ${user.userId}, "operadorNombre" = ${nombre},
          "tomadoEn" = COALESCE("tomadoEn", now())
        WHERE "id" = ${id} AND "companyId" = ${user.companyId} AND "estado" = 'PENDIENTE'`;
      if (libre) {
        await this.anotar(
          tx,
          user.companyId,
          id,
          'TOMADO',
          user.userId,
          nombre,
          'Tomó el evento',
        );
        return true;
      }
      const propio = await tx.$executeRaw`
        UPDATE "CentralEvento" SET "estado" = 'EN_ATENCION'
        WHERE "id" = ${id} AND "companyId" = ${user.companyId} AND "estado" = 'EN_ESPERA' AND "operadorId" = ${user.userId}`;
      if (propio) {
        await this.anotar(
          tx,
          user.companyId,
          id,
          'RETOMADO',
          user.userId,
          nombre,
          'Retomó el evento',
        );
        return true;
      }
      return false;
    });
    if (!hecho) {
      const e = await this.buscar(user.companyId, id);
      // Doble clic propio: ya es mío, no es un error.
      if (!(e.operadorId === user.userId && e.estado === 'EN_ATENCION'))
        await this.conflicto(user.companyId, id, user.userId);
    }
  }

  /** Solo quien lo tiene (la fila queda bloqueada mientras se anota, para que no se cierre a media llamada). */
  private async exigirMio(
    tx: Tx,
    user: UsuarioCentral,
    id: number,
  ): Promise<boolean> {
    const filas = await tx.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CentralEvento" WHERE "id" = ${id} AND "companyId" = ${user.companyId}
        AND "operadorId" = ${user.userId} AND "estado" IN ('EN_ATENCION', 'EN_ESPERA') FOR UPDATE`;
    return filas.length > 0;
  }

  private async catalogo(
    companyId: number,
    id: number,
    tipo: string,
    faltante: string,
  ): Promise<string> {
    const filas = await this.prisma.$queryRaw<{ nombre: string }[]>`
      SELECT "nombre" FROM "CentralCatalogo" WHERE "id" = ${id} AND "companyId" = ${companyId} AND "tipo" = ${tipo} AND "activo"`;
    if (!filas[0]) throw new BadRequestException(faltante);
    return filas[0].nombre;
  }

  async llamada(user: UsuarioCentral, id: number, dto: LlamadaDto) {
    const resultado = await this.catalogo(
      user.companyId,
      dto.resultadoId,
      'RESULTADO_LLAMADA',
      'Elige el resultado de la llamada.',
    );
    const nombre = await this.nombreDe(user.userId);
    const telefono = dto.telefono?.trim() ? ` (${dto.telefono.trim()})` : '';
    const nota = dto.nota?.trim() ? ` · ${dto.nota.trim()}` : '';
    const hecho = await this.prisma.$transaction(async (tx) => {
      if (!(await this.exigirMio(tx, user, id))) return false;
      await this.anotar(
        tx,
        user.companyId,
        id,
        'LLAMADA',
        user.userId,
        nombre,
        `Llamó a ${dto.contacto.trim()}${telefono}: ${resultado}${nota}`,
      );
      return true;
    });
    if (!hecho) await this.conflicto(user.companyId, id, user.userId);
    return this.detalle(user.companyId, id);
  }

  async espera(user: UsuarioCentral, id: number, motivo?: string) {
    const nombre = await this.nombreDe(user.userId);
    const hecho = await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE "CentralEvento" SET "estado" = 'EN_ESPERA'
        WHERE "id" = ${id} AND "companyId" = ${user.companyId} AND "operadorId" = ${user.userId} AND "estado" = 'EN_ATENCION'`;
      if (!n) return false;
      await this.anotar(
        tx,
        user.companyId,
        id,
        'ESPERA',
        user.userId,
        nombre,
        motivo?.trim() ? `Puso en espera: ${motivo.trim()}` : 'Puso en espera',
      );
      return true;
    });
    if (!hecho) await this.conflicto(user.companyId, id, user.userId);
    return this.detalle(user.companyId, id);
  }

  /** Vuelve a la bandeja. Lo hace quien lo tiene; un supervisor o administrador puede soltar el de otra persona. */
  async soltar(user: UsuarioCentral, id: number, motivo?: string) {
    const nombre = await this.nombreDe(user.userId);
    const puedeAjeno =
      user.role === 'ADMIN' ||
      (await this.senales.supervisores(user.companyId)).includes(user.userId);
    const antes = await this.buscar(user.companyId, id);
    const hecho = await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE "CentralEvento" SET "estado" = 'PENDIENTE', "operadorId" = NULL, "operadorNombre" = NULL,
          "pendienteDesde" = now(), "avisoSupervisorEn" = NULL
        WHERE "id" = ${id} AND "companyId" = ${user.companyId} AND "estado" IN ('EN_ATENCION', 'EN_ESPERA')
          AND ("operadorId" = ${user.userId} OR ${puedeAjeno}::boolean)`;
      if (!n) return false;
      const ajeno =
        antes.operadorId !== user.userId
          ? ` (lo tenía ${antes.operadorNombre})`
          : '';
      await this.anotar(
        tx,
        user.companyId,
        id,
        'SOLTADO',
        user.userId,
        nombre,
        `Soltó el evento${ajeno}${motivo?.trim() ? `: ${motivo.trim()}` : ''}`,
      );
      return true;
    });
    if (!hecho) await this.conflicto(user.companyId, id, user.userId);
    return this.detalle(user.companyId, id);
  }

  async cerrar(user: UsuarioCentral, id: number, dto: CerrarDto) {
    await this.cerrarUno(user, await this.datosCierre(user, dto), id);
    return this.detalle(user.companyId, id);
  }

  /**
   * Corrige la resolución y la categorización de un evento cerrado (no lo reabre). Solo quien lo cerró, un supervisor o
   * un administrador. Lo que decía antes queda en el historial, que no se puede cambiar.
   */
  async recategorizar(user: UsuarioCentral, id: number, dto: RecategorizarDto) {
    const { resolucion, categoria, nombre } = await this.datosCierre(user, dto);
    const deCualquiera = await this.senales.puedeConfigurar(user);
    await this.prisma.$transaction(async (tx) => {
      const [antes] = await tx.$queryRaw<
        {
          estado: string;
          cerradoPorId: number | null;
          resolucion: string | null;
          categorizacion: string | null;
        }[]
      >`
        SELECT "estado", "cerradoPorId", "resolucion", "categorizacion" FROM "CentralEvento"
        WHERE "id" = ${id} AND "companyId" = ${user.companyId} FOR UPDATE`;
      if (!antes) throw new NotFoundException('Ese evento no existe.');
      if (antes.estado !== 'CERRADO')
        throw new ConflictException(
          'Este evento sigue abierto: la categorización se elige al cerrarlo.',
        );
      if (!deCualquiera && antes.cerradoPorId !== user.userId) {
        throw new ForbiddenException(
          'Solo quien cerró el evento o un supervisor puede corregir la categorización.',
        );
      }
      const cambios = [
        ...(antes.resolucion !== resolucion
          ? [`Resolución: ${antes.resolucion ?? 'sin dato'} → ${resolucion}`]
          : []),
        ...(antes.categorizacion !== categoria
          ? [
              `Categorización: ${antes.categorizacion ?? 'sin dato'} → ${categoria}`,
            ]
          : []),
      ];
      if (!cambios.length)
        throw new BadRequestException(
          'No cambiaste nada: elige otra resolución o categorización.',
        );
      await tx.$executeRaw`
        UPDATE "CentralEvento" SET "resolucion" = ${resolucion}, "categorizacion" = ${categoria}
        WHERE "id" = ${id} AND "companyId" = ${user.companyId}`;
      await this.anotar(
        tx,
        user.companyId,
        id,
        'RECATEGORIZADO',
        user.userId,
        nombre,
        `Recategorizó · ${cambios.join(' · ')} · Motivo: ${dto.motivo.trim()}`,
      );
    });
    return this.detalle(user.companyId, id);
  }

  /** Comentario sobre un evento cerrado. Se agrega al historial; no se edita ni se borra. */
  async comentar(user: UsuarioCentral, id: number, comentario: string) {
    const nombre = await this.nombreDe(user.userId);
    const e = await this.buscar(user.companyId, id);
    if (e.estado !== 'CERRADO')
      throw new ConflictException(
        'Este evento sigue abierto: comenta cuando esté cerrado.',
      );
    await this.anotar(
      this.prisma,
      user.companyId,
      id,
      'COMENTARIO',
      user.userId,
      nombre,
      `Comentó: ${comentario.trim()}`,
    );
    return this.detalle(user.companyId, id);
  }

  /** Cada evento va por separado (su propio historial): los que otro ya tiene no frenan a los demás. */
  tomarVarios(user: UsuarioCentral, ids: number[]) {
    return this.nombreDe(user.userId).then((nombre) =>
      this.porCada(ids, (id) => this.tomarUno(user, nombre, id)),
    );
  }

  /** Mismas reglas que cerrar uno: solo los que tiene quien cierra, con resolución y categorización. */
  async cerrarVarios(user: UsuarioCentral, dto: CerrarVariosDto) {
    const datos = await this.datosCierre(user, dto);
    const junto =
      dto.ids.length > 1 ? ` · Cerrado en grupo de ${dto.ids.length}` : '';
    return this.porCada(dto.ids, (id) =>
      this.cerrarUno(user, { ...datos, junto }, id),
    );
  }

  private async porCada(ids: number[], hacer: (id: number) => Promise<void>) {
    const hechos: number[] = [];
    const fallidos: { id: number; motivo: string }[] = [];
    for (const id of ids) {
      try {
        await hacer(id);
        hechos.push(id);
      } catch (err) {
        if (!(err instanceof HttpException))
          this.logger.error(
            `Proceso múltiple: falló el evento ${id}`,
            (err as Error).stack,
          );
        fallidos.push({
          id,
          motivo:
            err instanceof HttpException
              ? err.message
              : 'No se pudo. Inténtalo de nuevo.',
        });
      }
    }
    return { hechos, fallidos };
  }

  private async datosCierre(user: UsuarioCentral, dto: CerrarDto) {
    const resolucion = await this.catalogo(
      user.companyId,
      dto.resolucionId,
      'RESOLUCION',
      'Elige la resolución.',
    );
    const categoria = await this.catalogo(
      user.companyId,
      dto.categoriaId,
      'CATEGORIA',
      'Elige la categorización.',
    );
    const nombre = await this.nombreDe(user.userId);
    return {
      resolucion,
      categoria,
      nombre,
      observacion: dto.observacion?.trim() || null,
      junto: '',
    };
  }

  private async cerrarUno(
    user: UsuarioCentral,
    {
      resolucion,
      categoria,
      nombre,
      observacion,
      junto,
    }: Awaited<ReturnType<CentralEventosService['datosCierre']>>,
    id: number,
  ): Promise<void> {
    const hecho = await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE "CentralEvento" SET "estado" = 'CERRADO', "cerradoEn" = now(), "cerradoPorId" = ${user.userId},
          "cerradoPorNombre" = ${nombre}, "resolucion" = ${resolucion}, "categorizacion" = ${categoria},
          "observacion" = ${observacion}::text
        WHERE "id" = ${id} AND "companyId" = ${user.companyId} AND "operadorId" = ${user.userId}
          AND "estado" IN ('EN_ATENCION', 'EN_ESPERA')`;
      if (!n) return false;
      await this.anotar(
        tx,
        user.companyId,
        id,
        'CERRADO',
        user.userId,
        nombre,
        `Cerró · Resolución: ${resolucion} · Categorización: ${categoria}${observacion ? ` · ${observacion}` : ''}${junto}`,
      );
      return true;
    });
    if (!hecho) await this.conflicto(user.companyId, id, user.userId);
  }
}
