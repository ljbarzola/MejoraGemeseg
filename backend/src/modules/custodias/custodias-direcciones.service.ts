import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { exigirCoordenadas, leerPuntoSalida } from './custodias-direcciones.util';
import type { DireccionSalidaDto } from './dto/custodias-direcciones.dto';

export interface DireccionSalida {
  id: number;
  clienteId: number;
  nombre: string;
  direccion: string;
  lat: number | null;
  lng: number | null;
  porDefecto: boolean;
}

const MAX_POR_CLIENTE = 50;

/** Las direcciones de salida de cada cliente. Todo pasa por la empresa: ni el cliente ni la dirección se leen sin ella. */
@Injectable()
export class CustodiasDireccionesService {
  constructor(private readonly prisma: PrismaService) {}

  private empresa(companyId: number | null): number {
    if (!companyId) throw new BadRequestException('Elige una empresa para continuar.');
    return companyId;
  }

  private async exigirCliente(companyId: number, clienteId: number) {
    const c = await this.prisma.salesClient.findFirst({ where: { id: clienteId, companyId }, select: { id: true } });
    if (!c) throw new NotFoundException('No se encontró el cliente.');
  }

  private activas(companyId: number, clienteId: number) {
    return this.prisma.$queryRaw<DireccionSalida[]>`
      SELECT "id", "clienteId", "nombre", "direccion", "lat", "lng", "porDefecto" FROM "CustodiaClienteDireccion"
      WHERE "companyId" = ${companyId} AND "clienteId" = ${clienteId} AND "quitadaEn" IS NULL
      ORDER BY "orden", "id"`;
  }

  private async obtener(companyId: number, id: number) {
    const filas = await this.prisma.$queryRaw<{ id: number; clienteId: number }[]>`
      SELECT "id", "clienteId" FROM "CustodiaClienteDireccion" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!filas[0]) throw new NotFoundException('No se encontró esa dirección.');
    return filas[0];
  }

  private datos(dto: DireccionSalidaDto) {
    const nombre = dto.nombre.trim();
    const direccion = dto.direccion.trim();
    if (!nombre) throw new BadRequestException('Ponle un nombre corto a la dirección, por ejemplo «Bodega Norte».');
    if (!direccion) throw new BadRequestException('Escribe la dirección.');
    const punto = exigirCoordenadas(dto.lat, dto.lng);
    return { nombre, direccion, lat: punto?.lat ?? null, lng: punto?.lng ?? null };
  }

  // Exactamente una por defecto mientras el cliente tenga direcciones: la elegida o, si no hay, la primera de la lista.
  private async asegurarDefecto(companyId: number, clienteId: number, preferida?: number) {
    const lista = await this.activas(companyId, clienteId);
    const elegida = lista.find((d) => d.id === preferida) ?? lista.find((d) => d.porDefecto) ?? lista[0];
    await this.prisma.$executeRaw`
      UPDATE "CustodiaClienteDireccion" SET "porDefecto" = ("id" = ${elegida?.id ?? 0})
      WHERE "companyId" = ${companyId} AND "clienteId" = ${clienteId}`;
  }

  async listar(companyId: number | null, clienteId: number) {
    const empresa = this.empresa(companyId);
    await this.exigirCliente(empresa, clienteId);
    return this.activas(empresa, clienteId);
  }

  async crear(companyId: number | null, userId: number, clienteId: number, dto: DireccionSalidaDto) {
    const empresa = this.empresa(companyId);
    await this.exigirCliente(empresa, clienteId);
    const d = this.datos(dto);
    const actuales = await this.activas(empresa, clienteId);
    if (actuales.length >= MAX_POR_CLIENTE) throw new BadRequestException(`Un cliente puede tener hasta ${MAX_POR_CLIENTE} direcciones de salida.`);
    const [nueva] = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "CustodiaClienteDireccion" ("companyId", "clienteId", "nombre", "direccion", "lat", "lng", "orden", "actualizadoPor")
      VALUES (${empresa}, ${clienteId}, ${d.nombre}, ${d.direccion}, ${d.lat}, ${d.lng},
        (SELECT COALESCE(MAX("orden"), 0) + 1 FROM "CustodiaClienteDireccion" WHERE "companyId" = ${empresa} AND "clienteId" = ${clienteId}),
        ${userId})
      RETURNING "id"`;
    await this.asegurarDefecto(empresa, clienteId, dto.porDefecto ? nueva?.id : undefined);
    return this.activas(empresa, clienteId);
  }

  async editar(companyId: number | null, userId: number, id: number, dto: DireccionSalidaDto) {
    const empresa = this.empresa(companyId);
    const actual = await this.obtener(empresa, id);
    const d = this.datos(dto);
    await this.prisma.$executeRaw`
      UPDATE "CustodiaClienteDireccion" SET "nombre" = ${d.nombre}, "direccion" = ${d.direccion}, "lat" = ${d.lat}, "lng" = ${d.lng},
        "actualizadoPor" = ${userId}, "actualizadoEn" = now()
      WHERE "id" = ${id} AND "companyId" = ${empresa}`;
    await this.asegurarDefecto(empresa, actual.clienteId, dto.porDefecto ? id : undefined);
    return this.activas(empresa, actual.clienteId);
  }

  async porDefecto(companyId: number | null, id: number) {
    const empresa = this.empresa(companyId);
    const actual = await this.obtener(empresa, id);
    await this.asegurarDefecto(empresa, actual.clienteId, id);
    return this.activas(empresa, actual.clienteId);
  }

  /** No se borra: se marca, para poder deshacer. Los viajes que la usaron conservan su texto y su punto. */
  async quitar(companyId: number | null, userId: number, id: number) {
    const empresa = this.empresa(companyId);
    const actual = await this.obtener(empresa, id);
    await this.prisma.$executeRaw`
      UPDATE "CustodiaClienteDireccion" SET "quitadaEn" = now(), "actualizadoPor" = ${userId}
      WHERE "id" = ${id} AND "companyId" = ${empresa}`;
    await this.asegurarDefecto(empresa, actual.clienteId);
    return this.activas(empresa, actual.clienteId);
  }

  async restaurar(companyId: number | null, id: number, comoDefecto: boolean) {
    const empresa = this.empresa(companyId);
    const actual = await this.obtener(empresa, id);
    await this.prisma.$executeRaw`
      UPDATE "CustodiaClienteDireccion" SET "quitadaEn" = NULL, "porDefecto" = false WHERE "id" = ${id} AND "companyId" = ${empresa}`;
    await this.asegurarDefecto(empresa, actual.clienteId, comoDefecto ? id : undefined);
    return this.activas(empresa, actual.clienteId);
  }

  async ordenar(companyId: number | null, clienteId: number, ids: number[]) {
    const empresa = this.empresa(companyId);
    await this.exigirCliente(empresa, clienteId);
    await this.prisma.$transaction(
      ids.map((id, i) => this.prisma.$executeRaw`
        UPDATE "CustodiaClienteDireccion" SET "orden" = ${i + 1}
        WHERE "id" = ${id} AND "companyId" = ${empresa} AND "clienteId" = ${clienteId}`),
    );
    return this.activas(empresa, clienteId);
  }

  async deViaje(companyId: number | null, custodiaId: number) {
    const empresa = this.empresa(companyId);
    return (await leerPuntoSalida(this.prisma, empresa, custodiaId)) ?? { direccionId: null, lat: null, lng: null };
  }
}
