import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';
import {
  cambiosDeCuenta,
  finDePrueba,
  sinSenalDePrueba,
  type CuentaComparable,
} from './central-motor.util';
import { CentralSenalesService } from './central-senales.service';
import { contratosDeClientes } from './central-servicios.util';
import type {
  CatalogoDto,
  CodigoDto,
  CuentaDto,
  TiemposDto,
} from './dto/central.dto';
import type { CuentaFila, UsuarioCentral } from './central.types';

const texto = (t?: string | null) => t?.trim() || null;

/** Cuentas y catálogos de la Central (todo vacío para una empresa nueva). */
@Injectable()
export class CentralDatosService {
  private readonly logger = new Logger(CentralDatosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly senales: CentralSenalesService,
  ) {}

  // ───────────── Cuentas ─────────────

  /** Las pruebas vencidas se cierran antes de leer; si falla, la consulta sigue. */
  private async vencerPruebas(companyId: number) {
    await this.senales
      .vencerPruebas(companyId)
      .catch((err: Error) =>
        this.logger.error(
          `No se pudieron cerrar las pruebas vencidas (empresa ${companyId})`,
          err.stack,
        ),
      );
  }

  async cuentas(companyId: number) {
    await this.vencerPruebas(companyId);
    const ahora = new Date();
    const [filas, pruebas, clientes] = await Promise.all([
      this.prisma.$queryRaw<
        CuentaFila[]
      >`SELECT * FROM "CentralCuenta" WHERE "companyId" = ${companyId} ORDER BY "numero"`,
      this.senales.ultimasPruebas(companyId),
      this.clientes(companyId),
    ]);
    const nombres = new Map(clientes.map((c) => [c.id, c.name]));
    const contratos = await contratosDeClientes(
      this.prisma,
      companyId,
      filas.flatMap((c) => (c.salesClientId ? [c.salesClientId] : [])),
    );
    return filas.map((c) => ({
      ...c,
      ultimaPrueba: pruebas.get(c.id) ?? null,
      sinSenalPrueba: sinSenalDePrueba(c, pruebas.get(c.id) ?? null, ahora),
      clienteNombre: c.salesClientId
        ? (nombres.get(c.salesClientId) ?? null)
        : null,
      contratos: c.salesClientId ? (contratos.get(c.salesClientId) ?? []) : [],
    }));
  }

  /** Los clientes que ya existen en el Directorio (solo nombre), para enlazar una cuenta sin duplicarlos. */
  clientes(companyId: number) {
    return this.prisma.salesClient.findMany({
      where: { companyId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async contratosDeCliente(companyId: number, clienteId: number) {
    return (
      (await contratosDeClientes(this.prisma, companyId, [clienteId])).get(
        clienteId,
      ) ?? []
    );
  }

  /** Las 100 anotaciones más recientes de la cuenta. */
  async bitacora(companyId: number, cuentaId: number) {
    const existe = await this.prisma.$queryRaw<unknown[]>`
      SELECT 1 FROM "CentralCuenta" WHERE "id" = ${cuentaId} AND "companyId" = ${companyId}`;
    if (!existe.length) throw new NotFoundException('Esa cuenta no existe.');
    await this.vencerPruebas(companyId);
    return this.prisma.$queryRaw`
      SELECT "id", "usuarioNombre", "detalle", "creadoEn" FROM "CentralCuentaBitacora"
      WHERE "companyId" = ${companyId} AND "cuentaId" = ${cuentaId} ORDER BY "id" DESC LIMIT 100`;
  }

  async guardarCuenta(user: UsuarioCentral, dto: CuentaDto, id?: number) {
    const { companyId, userId } = user;
    if ((dto.lat == null) !== (dto.lng == null)) {
      throw new BadRequestException('Escribe las dos coordenadas o ninguna.');
    }
    if (dto.salesClientId) {
      const existe = await this.prisma.salesClient.findFirst({
        where: { id: dto.salesClientId, companyId },
        select: { id: true },
      });
      if (!existe) throw new BadRequestException('Ese cliente no existe.');
    }
    const numero = dto.numero.trim();
    const repetida = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CentralCuenta" WHERE "companyId" = ${companyId} AND upper("numero") = upper(${numero}) AND "id" <> ${id ?? 0}`;
    if (repetida[0])
      throw new ConflictException(`Ya existe la cuenta ${numero}.`);

    // Primero lo vencido, para que quede anotado como del sistema y no como cambio de quien guarda.
    if (id) await this.vencerPruebas(companyId);
    const autor = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    });
    const nombreAutor = autor?.fullName ?? 'Usuario';
    const clientes = await this.clientes(companyId);
    const conCliente = (clienteId: number | null | undefined) =>
      clienteId
        ? {
            id: clienteId,
            nombre:
              clientes.find((c) => c.id === clienteId)?.name ??
              'Cliente que ya no existe',
          }
        : null;

    const limpiar = <T extends object>(lista: T[]) => JSON.stringify(lista);
    const v = {
      nombre: dto.nombre.trim(),
      direccion: texto(dto.direccion),
      palabraClave: texto(dto.palabraClave),
      notas: texto(dto.notas),
      horaApertura: texto(dto.horaApertura),
      horaCierre: texto(dto.horaCierre),
      dias: limpiar([...new Set(dto.dias)].sort() as unknown as object[]),
      zonas: limpiar(dto.zonas),
      contactos: limpiar(dto.contactos),
      usuarios: limpiar(dto.usuariosPanel),
      equipos: limpiar(dto.equipos),
    };
    return this.prisma.$transaction(async (tx) => {
      let antes: CuentaFila | null = null;
      if (id) {
        const filas = await tx.$queryRaw<CuentaFila[]>`
          SELECT * FROM "CentralCuenta" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
        antes = filas[0] ?? null;
        if (!antes) throw new NotFoundException('Esa cuenta no existe.');
      }
      const prueba = finDePrueba(
        antes,
        dto.estado,
        dto.pruebaHasta ? new Date(dto.pruebaHasta) : null,
        new Date(),
      );
      if (prueba.error) throw new BadRequestException(prueba.error);
      const despues: CuentaComparable = {
        ...dto,
        numero,
        nombre: v.nombre,
        direccion: v.direccion,
        lat: dto.lat ?? null,
        lng: dto.lng ?? null,
        palabraClave: v.palabraClave,
        notas: v.notas,
        pruebaHasta: prueba.hasta,
        horaApertura: v.horaApertura,
        horaCierre: v.horaCierre,
        pruebaCadaHoras: dto.pruebaCadaHoras ?? null,
        cliente: conCliente(dto.salesClientId),
      };
      const cambios = cambiosDeCuenta(
        antes ? { ...antes, cliente: conCliente(antes.salesClientId) } : null,
        despues,
      );
      const anotar = async (cuentaId: number) => {
        if (!cambios.length) return;
        await tx.$executeRaw`
          INSERT INTO "CentralCuentaBitacora" ("companyId", "cuentaId", "usuarioId", "usuarioNombre", "detalle")
          VALUES (${companyId}, ${cuentaId}, ${userId}, ${nombreAutor}, ${cambios.join('\n')})`;
      };
      if (id) {
        const n = await tx.$executeRaw`
          UPDATE "CentralCuenta" SET "numero" = ${numero}, "nombre" = ${v.nombre}, "direccion" = ${v.direccion}::text,
            "lat" = ${dto.lat ?? null}::float8, "lng" = ${dto.lng ?? null}::float8, "palabraClave" = ${v.palabraClave}::text,
            "notas" = ${v.notas}::text, "estado" = ${dto.estado}, "horaApertura" = ${v.horaApertura}::text,
            "horaCierre" = ${v.horaCierre}::text, "dias" = ${v.dias}::jsonb, "toleranciaMin" = ${dto.toleranciaMin},
            "pruebaCadaHoras" = ${dto.pruebaCadaHoras ?? null}::int, "zonas" = ${v.zonas}::jsonb,
            "contactos" = ${v.contactos}::jsonb, "usuariosPanel" = ${v.usuarios}::jsonb, "equipos" = ${v.equipos}::jsonb,
            "salesClientId" = ${dto.salesClientId ?? null}::int, "pruebaHasta" = ${prueba.hasta}::timestamptz,
            "actualizadoEn" = now()
          WHERE "id" = ${id} AND "companyId" = ${companyId}`;
        if (!n) throw new NotFoundException('Esa cuenta no existe.');
        await anotar(id);
        // Lo que ya estaba abierto sigue en la bandeja para cerrarlo, pero deja de sonar.
        if (dto.estado === 'BAJA') {
          await tx.$executeRaw`
            UPDATE "CentralEvento" SET "suena" = false
            WHERE "companyId" = ${companyId} AND "cuentaId" = ${id} AND "estado" <> 'CERRADO' AND "suena"`;
        }
        return { id };
      }
      const [creada] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "CentralCuenta" ("companyId", "numero", "nombre", "direccion", "lat", "lng", "palabraClave", "notas", "estado",
          "horaApertura", "horaCierre", "dias", "toleranciaMin", "pruebaCadaHoras", "zonas", "contactos", "usuariosPanel", "equipos", "salesClientId", "pruebaHasta")
        VALUES (${companyId}, ${numero}, ${v.nombre}, ${v.direccion}::text, ${dto.lat ?? null}::float8, ${dto.lng ?? null}::float8,
          ${v.palabraClave}::text, ${v.notas}::text, ${dto.estado}, ${v.horaApertura}::text, ${v.horaCierre}::text, ${v.dias}::jsonb,
          ${dto.toleranciaMin}, ${dto.pruebaCadaHoras ?? null}::int, ${v.zonas}::jsonb, ${v.contactos}::jsonb, ${v.usuarios}::jsonb, ${v.equipos}::jsonb,
          ${dto.salesClientId ?? null}::int, ${prueba.hasta}::timestamptz)
        RETURNING "id"`;
      await anotar(creada.id);
      return creada;
    });
  }

  // ───────────── Configuración ─────────────

  async config(companyId: number) {
    const [codigos, catalogos, tiempos, supervisores, usuarios] =
      await Promise.all([
        this.prisma
          .$queryRaw`SELECT "id", "codigo", "nombre", "funcion", "prioridad", "suena", "requiereAtencion"
        FROM "CentralCodigo" WHERE "companyId" = ${companyId} ORDER BY "prioridad", "codigo"`,
        this.prisma
          .$queryRaw`SELECT "id", "tipo", "nombre", "activo" FROM "CentralCatalogo"
        WHERE "companyId" = ${companyId} ORDER BY "tipo", "nombre"`,
        this.prisma.$queryRaw<
          { minutosDemorado: number; minutosAvisoSupervisor: number }[]
        >`
        SELECT "minutosDemorado", "minutosAvisoSupervisor" FROM "CentralConfig" WHERE "companyId" = ${companyId}`,
        this.prisma.$queryRaw<
          { userId: number }[]
        >`SELECT "userId" FROM "CentralSupervisor" WHERE "companyId" = ${companyId}`,
        this.usuariosConCentral(companyId),
      ]);
    return {
      codigos,
      catalogos,
      minutosDemorado: tiempos[0]?.minutosDemorado ?? 10,
      minutosAvisoSupervisor: tiempos[0]?.minutosAvisoSupervisor ?? 5,
      supervisores: supervisores.map((s) => s.userId),
      usuarios,
    };
  }

  private async usuariosConCentral(companyId: number) {
    const users = await this.prisma.user.findMany({
      where: { companyId, isActive: true },
      select: { id: true, fullName: true, role: true, companyId: true },
      orderBy: { fullName: 'asc' },
    });
    const con: { id: number; fullName: string }[] = [];
    for (const u of users) {
      if (
        await this.permissions.hasSectionAccess(
          { userId: u.id, role: u.role, companyId: u.companyId },
          'CENTRAL',
          'view',
        )
      ) {
        con.push({ id: u.id, fullName: u.fullName });
      }
    }
    return con;
  }

  async guardarCodigo(companyId: number, dto: CodigoDto, id?: number) {
    const codigo = dto.codigo.trim().toUpperCase();
    const repetido = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CentralCodigo" WHERE "companyId" = ${companyId} AND upper("codigo") = ${codigo} AND "id" <> ${id ?? 0}`;
    if (repetido[0])
      throw new ConflictException(`Ya existe el código ${codigo}.`);
    const nombre = dto.nombre.trim();
    if (id) {
      const n = await this.prisma.$executeRaw`
        UPDATE "CentralCodigo" SET "codigo" = ${codigo}, "nombre" = ${nombre}, "funcion" = ${dto.funcion},
          "prioridad" = ${dto.prioridad}, "suena" = ${dto.suena}, "requiereAtencion" = ${dto.requiereAtencion}
        WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      if (!n) throw new NotFoundException('Ese código no existe.');
    } else {
      await this.prisma.$executeRaw`
        INSERT INTO "CentralCodigo" ("companyId", "codigo", "nombre", "funcion", "prioridad", "suena", "requiereAtencion")
        VALUES (${companyId}, ${codigo}, ${nombre}, ${dto.funcion}, ${dto.prioridad}, ${dto.suena}, ${dto.requiereAtencion})`;
    }
    return { ok: true };
  }

  async borrarCodigo(companyId: number, id: number) {
    await this.prisma
      .$executeRaw`DELETE FROM "CentralCodigo" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return { ok: true };
  }

  async guardarCatalogo(companyId: number, dto: CatalogoDto, id?: number) {
    const nombre = dto.nombre.trim();
    const repetido = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CentralCatalogo" WHERE "companyId" = ${companyId} AND "tipo" = ${dto.tipo}
        AND lower("nombre") = lower(${nombre}) AND "id" <> ${id ?? 0}`;
    if (repetido[0])
      throw new ConflictException(`«${nombre}» ya está en la lista.`);
    if (id) {
      const n = await this.prisma.$executeRaw`
        UPDATE "CentralCatalogo" SET "nombre" = ${nombre}, "activo" = ${dto.activo}
        WHERE "id" = ${id} AND "companyId" = ${companyId} AND "tipo" = ${dto.tipo}`;
      if (!n) throw new NotFoundException('Ese registro no existe.');
    } else {
      await this.prisma.$executeRaw`
        INSERT INTO "CentralCatalogo" ("companyId", "tipo", "nombre", "activo")
        VALUES (${companyId}, ${dto.tipo}, ${nombre}, ${dto.activo})`;
    }
    return { ok: true };
  }

  /** Los eventos cerrados guardan el nombre en texto: borrar de la lista no cambia el historial. */
  async borrarCatalogo(companyId: number, id: number) {
    await this.prisma
      .$executeRaw`DELETE FROM "CentralCatalogo" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return { ok: true };
  }

  async guardarTiempos(user: UsuarioCentral, dto: TiemposDto) {
    const { companyId } = user;
    if (user.role !== 'ADMIN') {
      // Un supervisor cambia los minutos, pero no puede nombrar ni quitar supervisores.
      const actuales = await this.prisma.$queryRaw<
        { userId: number }[]
      >`SELECT "userId" FROM "CentralSupervisor" WHERE "companyId" = ${companyId}`;
      const pedidos = new Set(dto.supervisores);
      if (
        pedidos.size !== actuales.length ||
        actuales.some((s) => !pedidos.has(s.userId))
      ) {
        throw new ForbiddenException(
          'Solo un administrador puede cambiar la lista de supervisores.',
        );
      }
    }
    const validos = await this.prisma.user.findMany({
      where: { companyId, id: { in: dto.supervisores } },
      select: { id: true },
    });
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "CentralConfig" ("companyId", "minutosDemorado", "minutosAvisoSupervisor")
        VALUES (${companyId}, ${dto.minutosDemorado}, ${dto.minutosAvisoSupervisor})
        ON CONFLICT ("companyId") DO UPDATE SET "minutosDemorado" = EXCLUDED."minutosDemorado",
          "minutosAvisoSupervisor" = EXCLUDED."minutosAvisoSupervisor"`;
      await tx.$executeRaw`DELETE FROM "CentralSupervisor" WHERE "companyId" = ${companyId}`;
      for (const u of validos) {
        await tx.$executeRaw`INSERT INTO "CentralSupervisor" ("companyId", "userId") VALUES (${companyId}, ${u.id})`;
      }
    });
    return { ok: true };
  }
}
