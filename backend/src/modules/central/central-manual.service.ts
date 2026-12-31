import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CentralSenalesService } from './central-senales.service';
import type { EventoManualDto } from './dto/central-manual.dto';
import type { UsuarioCentral } from './central.types';

/** Cuenta que devuelve el buscador de la ventana «Generar evento». */
export interface CuentaBusqueda {
  id: number;
  numero: string;
  nombre: string;
  estado: 'ACTIVA' | 'PRUEBA';
  zonas: { numero: string; nombre: string }[];
}

@Injectable()
export class CentralManualService {
  private readonly logger = new Logger(CentralManualService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly senales: CentralSenalesService,
  ) {}

  /** Cuentas que no están de baja, por número o nombre (30 como máximo). */
  buscarCuentas(companyId: number, texto: string): Promise<CuentaBusqueda[]> {
    const q = texto
      .trim()
      .slice(0, 60)
      .replace(/[\\%_]/g, (c) => `\\${c}`);
    const patron = `%${q}%`;
    return this.prisma.$queryRaw<CuentaBusqueda[]>`
      SELECT "id", "numero", "nombre", "estado", "zonas" FROM "CentralCuenta"
      WHERE "companyId" = ${companyId} AND "estado" <> 'BAJA'
        AND ("numero" ILIKE ${patron} OR "nombre" ILIKE ${patron})
      ORDER BY "numero" LIMIT 30`;
  }

  /**
   * Genera un evento a mano. Pasa por la misma entrada que las señales reales (origen MANUAL, idExterno aleatorio)
   * y deja constancia en el historial con quién lo hizo y por qué.
   */
  async generar(
    user: UsuarioCentral,
    dto: EventoManualDto,
  ): Promise<{ eventoId: number }> {
    const motivo = dto.motivo.trim();
    const zona = dto.zona?.trim() || null;
    try {
      const cuentas = await this.prisma.$queryRaw<
        {
          id: number;
          numero: string;
          estado: string;
          zonas: { numero: string }[];
        }[]
      >`SELECT "id", "numero", "estado", "zonas" FROM "CentralCuenta" WHERE "id" = ${dto.cuentaId} AND "companyId" = ${user.companyId}`;
      const cuenta = cuentas[0];
      if (!cuenta)
        throw new NotFoundException('La cuenta no existe en esta empresa.');
      if (cuenta.estado === 'BAJA') {
        throw new BadRequestException(
          'La cuenta está de baja: no se le pueden generar eventos.',
        );
      }

      const codigos = await this.prisma.$queryRaw<
        { codigo: string; requiereAtencion: boolean }[]
      >`
        SELECT "codigo", "requiereAtencion" FROM "CentralCodigo" WHERE "id" = ${dto.codigoId} AND "companyId" = ${user.companyId}`;
      const codigo = codigos[0];
      if (!codigo)
        throw new NotFoundException('El código no existe en esta empresa.');
      if (!codigo.requiereAtencion) {
        throw new BadRequestException(
          'Ese código es informativo y no genera eventos. Elige uno que requiera atención.',
        );
      }

      if (zona && !cuenta.zonas.some((z) => z.numero === zona)) {
        throw new BadRequestException('Esa zona no existe en la cuenta.');
      }

      const resultado = await this.senales.recibir(user.companyId, {
        cuenta: cuenta.numero,
        codigo: codigo.codigo,
        zona,
        hora: new Date(),
        origen: 'MANUAL',
        idExterno: randomUUID(),
      });
      if (!resultado.eventoId) {
        this.logger.error(
          `El evento manual no generó evento (empresa ${user.companyId}, cuenta ${cuenta.id})`,
        );
        throw new InternalServerErrorException(
          'No se pudo generar el evento. Inténtalo de nuevo.',
        );
      }
      const eventoId = resultado.eventoId;

      // El evento ya existe: si el historial falla, se registra en el log y no se pide de nuevo (evitaría duplicarlo).
      try {
        const nombre = await this.nombreDe(user.userId);
        await this.prisma.$executeRaw`
          INSERT INTO "CentralHistorial" ("companyId", "eventoId", "tipo", "usuarioId", "usuarioNombre", "detalle")
          VALUES (${user.companyId}, ${eventoId}, 'MANUAL', ${user.userId}, ${nombre}, ${`Generó el evento a mano: ${motivo}`})`;
      } catch (err) {
        this.logger.error(
          `No se pudo anotar el evento manual ${eventoId} en el historial`,
          (err as Error).stack,
        );
      }

      return { eventoId };
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.error(
        `No se pudo generar el evento manual (empresa ${user.companyId}, cuenta ${dto.cuentaId})`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException(
        'No se pudo generar el evento. Inténtalo de nuevo.',
      );
    }
  }

  private async nombreDe(userId: number): Promise<string> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    });
    return u?.fullName ?? 'Usuario';
  }
}
