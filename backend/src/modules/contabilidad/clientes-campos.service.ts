import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Campos PROPIOS de Contabilidad para los clientes (2026-12-29, decisión de Leidy): «Código contable», «Días de crédito»,
 * «Contacto de pagos»… Van en tablas aparte: son de Contabilidad y Ventas no los ve ni los toca. Quitar un campo solo lo
 * oculta (`eliminadoEn`): lo escrito se conserva y se puede deshacer.
 */
export const TIPOS_CAMPO = ['TEXTO', 'NUMERO', 'FECHA', 'LISTA', 'SI_NO'] as const;
export type TipoCampo = (typeof TIPOS_CAMPO)[number];
export interface CampoPropio {
  id: number; nombre: string; tipo: TipoCampo; opciones: string[]; obligatorio: boolean; orden: number; visible: boolean; eliminado: boolean;
}

/** El valor como se guarda, o el motivo por el que no sirve. '' = sin dato. */
export function valorDeCampo(campo: Pick<CampoPropio, 'nombre' | 'tipo' | 'opciones'>, entrada: unknown): string {
  const t = typeof entrada === 'string' ? entrada.trim() : typeof entrada === 'number' ? String(entrada) : '';
  if (entrada !== null && entrada !== undefined && typeof entrada !== 'string' && typeof entrada !== 'number') {
    throw new BadRequestException(`«${campo.nombre}»: el dato no es válido.`);
  }
  if (!t) return '';
  if (t.length > 500) throw new BadRequestException(`«${campo.nombre}» es demasiado largo (máximo 500 letras).`);
  if (campo.tipo === 'NUMERO') {
    const n = Number(t.replace(',', '.'));
    if (!Number.isFinite(n)) throw new BadRequestException(`«${campo.nombre}» debe ser un número.`);
    return String(n);
  }
  if (campo.tipo === 'FECHA') {
    const d = new Date(`${t}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) {
      throw new BadRequestException(`«${campo.nombre}» debe ser una fecha válida.`);
    }
    return t;
  }
  if (campo.tipo === 'LISTA' && !campo.opciones.includes(t)) throw new BadRequestException(`«${campo.nombre}»: elige una de las opciones de la lista.`);
  if (campo.tipo === 'SI_NO' && t !== 'Sí' && t !== 'No') throw new BadRequestException(`«${campo.nombre}»: elige Sí o No.`);
  return t;
}

type Entrada = { nombre?: unknown; tipo?: unknown; opciones?: unknown; obligatorio?: unknown; visible?: unknown };

@Injectable()
export class ClientesCamposService implements OnModuleInit {
  private readonly logger = new Logger(ClientesCamposService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ContabClienteCampo" (
        "id" SERIAL PRIMARY KEY, "companyId" INTEGER NOT NULL, "nombre" TEXT NOT NULL, "tipo" TEXT NOT NULL,
        "opciones" JSONB NOT NULL DEFAULT '[]', "obligatorio" BOOLEAN NOT NULL DEFAULT false, "orden" INTEGER NOT NULL DEFAULT 0,
        "visible" BOOLEAN NOT NULL DEFAULT true, "eliminadoEn" TIMESTAMPTZ, "creadoEn" TIMESTAMPTZ NOT NULL DEFAULT now())`);
      await this.prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ContabClienteValor" (
        "salesClientId" INTEGER NOT NULL REFERENCES "SalesClient"("id") ON DELETE CASCADE,
        "campoId" INTEGER NOT NULL REFERENCES "ContabClienteCampo"("id") ON DELETE CASCADE,
        "companyId" INTEGER NOT NULL, "valor" TEXT NOT NULL, PRIMARY KEY ("salesClientId", "campoId"))`);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de los campos de clientes: ${(err as Error).message}`);
    }
  }

  private async campos(companyId: number): Promise<CampoPropio[]> {
    const filas = await this.prisma.$queryRaw<(Omit<CampoPropio, 'opciones'> & { opciones: unknown })[]>`
      SELECT "id", "nombre", "tipo", "opciones", "obligatorio", "orden", "visible", ("eliminadoEn" IS NOT NULL) AS "eliminado"
      FROM "ContabClienteCampo" WHERE "companyId" = ${companyId} ORDER BY "orden", "id"`;
    return filas.map((f) => ({ ...f, opciones: Array.isArray(f.opciones) ? (f.opciones as string[]) : [] }));
  }

  /** Los campos (también los quitados, para poder deshacer) y lo escrito en cada cliente. */
  async todo(companyId: number) {
    const [campos, filas] = await Promise.all([
      this.campos(companyId),
      this.prisma.$queryRaw<{ salesClientId: number; campoId: number; valor: string }[]>`
        SELECT "salesClientId", "campoId", "valor" FROM "ContabClienteValor" WHERE "companyId" = ${companyId}`,
    ]);
    const valores: Record<number, Record<number, string>> = {};
    for (const f of filas) (valores[f.salesClientId] ??= {})[f.campoId] = f.valor;
    return { campos, valores };
  }

  private async datos(companyId: number, dto: Entrada, actual?: CampoPropio) {
    const nombre = dto.nombre === undefined ? actual?.nombre ?? '' : String(dto.nombre ?? '').trim();
    if (nombre.length < 2 || nombre.length > 60) throw new BadRequestException('Escribe el nombre del campo (de 2 a 60 letras).');
    const tipo = (dto.tipo === undefined ? actual?.tipo : dto.tipo) as TipoCampo;
    if (!TIPOS_CAMPO.includes(tipo)) throw new BadRequestException('Elige el tipo de dato del campo.');
    const lista = dto.opciones === undefined ? actual?.opciones ?? [] : Array.isArray(dto.opciones) ? dto.opciones : [];
    const opciones = tipo === 'LISTA' ? [...new Set(lista.map((o) => String(o ?? '').trim().slice(0, 100)).filter(Boolean))].slice(0, 100) : [];
    if (tipo === 'LISTA' && opciones.length === 0) throw new BadRequestException('Escribe al menos una opción para la lista.');
    const repetido = (await this.campos(companyId)).some((c) => !c.eliminado && c.id !== actual?.id && c.nombre.toLowerCase() === nombre.toLowerCase());
    if (repetido) throw new BadRequestException(`Ya hay un campo llamado «${nombre}».`);
    return {
      nombre, tipo, opciones,
      obligatorio: dto.obligatorio === undefined ? actual?.obligatorio ?? false : dto.obligatorio === true,
      visible: dto.visible === undefined ? actual?.visible ?? true : dto.visible === true,
    };
  }

  private async uno(companyId: number, id: number) {
    const c = (await this.campos(companyId)).find((x) => x.id === id);
    if (!c) throw new NotFoundException('Ese campo ya no existe.');
    return c;
  }

  async crear(companyId: number, dto: Entrada) {
    const d = await this.datos(companyId, dto);
    await this.prisma.$executeRaw`
      INSERT INTO "ContabClienteCampo" ("companyId", "nombre", "tipo", "opciones", "obligatorio", "visible", "orden")
      VALUES (${companyId}, ${d.nombre}, ${d.tipo}, ${JSON.stringify(d.opciones)}::jsonb, ${d.obligatorio}, ${d.visible},
        (SELECT COALESCE(MAX("orden"), 0) + 1 FROM "ContabClienteCampo" WHERE "companyId" = ${companyId}))`;
    return this.todo(companyId);
  }

  async editar(companyId: number, id: number, dto: Entrada) {
    const actual = await this.uno(companyId, id);
    const d = await this.datos(companyId, dto, actual);
    if (d.tipo !== actual.tipo) {
      const [{ n }] = await this.prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS "n" FROM "ContabClienteValor" WHERE "campoId" = ${id}`;
      if (n > 0) throw new BadRequestException('Este campo ya tiene datos escritos: su tipo no se cambia. Crea otro campo.');
    }
    await this.prisma.$executeRaw`
      UPDATE "ContabClienteCampo" SET "nombre" = ${d.nombre}, "tipo" = ${d.tipo}, "opciones" = ${JSON.stringify(d.opciones)}::jsonb,
        "obligatorio" = ${d.obligatorio}, "visible" = ${d.visible} WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.todo(companyId);
  }

  /** Guarda el orden de los campos tal como llegan los ids. */
  async ordenar(companyId: number, ids: unknown) {
    const lista = Array.isArray(ids) ? ids.filter((n): n is number => Number.isInteger(n)) : [];
    for (const [i, id] of lista.entries()) {
      await this.prisma.$executeRaw`UPDATE "ContabClienteCampo" SET "orden" = ${i + 1} WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    }
    return this.todo(companyId);
  }

  async quitar(companyId: number, id: number, restaurar = false) {
    const c = await this.uno(companyId, id);
    if (restaurar) await this.datos(companyId, {}, c);
    await this.prisma.$executeRaw`
      UPDATE "ContabClienteCampo" SET "eliminadoEn" = CASE WHEN ${restaurar} THEN NULL ELSE now() END
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.todo(companyId);
  }

  /** Lo escrito en la ficha de un cliente. Solo toca los campos que están a la vista. */
  async guardarValores(companyId: number, salesClientId: number, entrada: unknown) {
    const cliente = await this.prisma.salesClient.findFirst({ where: { id: salesClientId, companyId }, select: { id: true } });
    if (!cliente) throw new NotFoundException('No se encontró en el Directorio');
    const valores = (entrada && typeof entrada === 'object' ? entrada : {}) as Record<string, unknown>;
    const activos = (await this.campos(companyId)).filter((c) => !c.eliminado && c.visible);
    // Primero se valida todo y después se guarda: nada queda a medias.
    const cambios = activos.filter((c) => valores[c.id] !== undefined).map((c) => ({ campo: c, valor: valorDeCampo(c, valores[c.id]) }));
    const [guardados] = await Promise.all([
      this.prisma.$queryRaw<{ campoId: number }[]>`SELECT "campoId" FROM "ContabClienteValor" WHERE "salesClientId" = ${salesClientId} AND "companyId" = ${companyId}`,
    ]);
    const vacio = activos.find((c) => {
      if (!c.obligatorio) return false;
      const nuevo = cambios.find((x) => x.campo.id === c.id);
      return nuevo ? !nuevo.valor : !guardados.some((g) => g.campoId === c.id);
    });
    if (vacio) throw new BadRequestException(`Falta «${vacio.nombre}»: es un dato obligatorio.`);
    await this.prisma.$transaction(async (tx) => {
      for (const { campo, valor } of cambios) {
        if (!valor) await tx.$executeRaw`DELETE FROM "ContabClienteValor" WHERE "salesClientId" = ${salesClientId} AND "campoId" = ${campo.id}`;
        else {
          await tx.$executeRaw`
            INSERT INTO "ContabClienteValor" ("salesClientId", "campoId", "companyId", "valor") VALUES (${salesClientId}, ${campo.id}, ${companyId}, ${valor})
            ON CONFLICT ("salesClientId", "campoId") DO UPDATE SET "valor" = ${valor}`;
        }
      }
    });
    return this.todo(companyId);
  }
}
