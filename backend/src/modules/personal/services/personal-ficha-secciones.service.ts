import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { MIGRACION_DATOS_DDL, SQL_MARCAR_MIGRACION } from '../../permissions/operaciones-seccion.schema';
import {
  CAMPOS_SISTEMA_OCULTABLES,
  CLAVES_FIJAS_EN_FICHA,
  OcultarCampoSistemaDto,
  ReordenarCamposDto,
} from '../dto/personal-field-definition.dto';

/**
 * «Configurar campos» como espejo de la ficha (2026-12-24): orden y sección de cada campo, cuántas fichas tienen dato en
 * un campo (para avisar antes de quitarlo) y qué datos propios de la ficha están ocultos.
 *
 * Al arrancar, UNA SOLA VEZ (queda anotado en `MigracionDatos`), pone en su sección los campos que estaban mal ubicados:
 *   1. «Contacto de emergencia — nombre / teléfono» pasan a la sección nueva Contacto de emergencia (antes se agrupaban por
 *      su clave dentro de Datos personales; en la ficha se ven igual que antes).
 *   2. Guardias: los campos de Datos personales que por su nombre son de formación (Nivel, Curso, Capacitación,
 *      Entrenamiento, Bachiller, Certificado, Tiro…) pasan a Formación y entrenamientos.
 *   3. Los de Datos personales que por su nombre son laborales (Salario, Sueldo, Contrato, Cargo, Puesto, Horario, Ingreso,
 *      Departamento, IESS) y el «Activo» de Administrativo pasan a Laborales.
 * Solo cambia la sección (ni nombres ni datos guardados). Como corre una vez, lo que la persona mueva después se respeta.
 * Se revierte con `UPDATE "PersonalFieldDefinition" SET category = 'PERSONAL' WHERE ...` sobre los campos que se listan en el log.
 */
export const MIGRACION_CAMPOS_SECCIONES = 'rrhh-campos-secciones-2026-12';

/** Nombre sin tildes y en minúsculas, para comparar con las palabras clave. */
const ETIQUETA_PLANA = `translate(lower(label), 'áéíóúüñ', 'aeiouun')`;

export const SQL_CAMPOS_A_EMERGENCIA = `UPDATE "PersonalFieldDefinition" SET category = 'EMERGENCIA', "updatedAt" = CURRENT_TIMESTAMP
  WHERE category = 'PERSONAL' AND key IN ('contacto_emergencia_nombre', 'contacto_emergencia_telefono')
  RETURNING "companyId", scope, label, category`;

export const SQL_CAMPOS_A_FORMACION = `UPDATE "PersonalFieldDefinition" SET category = 'ENTRENAMIENTO', "updatedAt" = CURRENT_TIMESTAMP
  WHERE scope = 'GUARDIA' AND category = 'PERSONAL'
    AND ${ETIQUETA_PLANA} ~ '\\m(nivel|reentrenamiento|entrenamiento|capacitaci|curso|bachiller|certificad|certificaci|formacion|tiro|poligono)'
  RETURNING "companyId", scope, label, category`;

export const SQL_CAMPOS_A_LABORAL = `UPDATE "PersonalFieldDefinition" SET category = 'LABORAL', "updatedAt" = CURRENT_TIMESTAMP
  WHERE category = 'PERSONAL'
    AND (${ETIQUETA_PLANA} ~ '\\m(salario|sueldo|contrato|cargo|puesto|horario|ingreso|departamento|iess)'
         OR (scope = 'PERSONAL_ADMIN' AND key = 'activo'))
  RETURNING "companyId", scope, label, category`;

const DDL_OCULTOS = `CREATE TABLE IF NOT EXISTS "PersonalFichaOculto" (
  "companyId" INTEGER NOT NULL,
  "scope" TEXT NOT NULL,
  "clave" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("companyId", "scope", "clave")
)`;

interface Movido { companyId: number; scope: string; label: string; category: string }

@Injectable()
export class PersonalFichaSeccionesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PersonalFichaSeccionesService.name);
  private tablaOcultos?: Promise<unknown>;

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap() {
    // Nunca impide arrancar: si falla, los campos se quedan donde estaban y se reintenta en el próximo arranque.
    try {
      const movidos = await this.ubicarCamposEnSuSeccion();
      if (movidos) this.logger.log(`Campos de la ficha puestos en su sección: ${JSON.stringify(movidos)}`);
    } catch (e) {
      this.logger.error(`No se pudo ubicar los campos de la ficha en su sección: ${(e as Error).message}`);
    }
  }

  /** Devuelve los campos movidos ahora, o null si ya se había hecho. */
  async ubicarCamposEnSuSeccion(): Promise<Movido[] | null> {
    await this.prisma.$executeRawUnsafe(MIGRACION_DATOS_DDL);
    return this.prisma.$transaction(async (tx) => {
      const marcadas = await tx.$executeRawUnsafe(SQL_MARCAR_MIGRACION, MIGRACION_CAMPOS_SECCIONES);
      if (marcadas === 0) return null;
      const movidos: Movido[] = [];
      for (const sql of [SQL_CAMPOS_A_EMERGENCIA, SQL_CAMPOS_A_FORMACION, SQL_CAMPOS_A_LABORAL]) {
        movidos.push(...(await tx.$queryRawUnsafe<Movido[]>(sql)));
      }
      return movidos;
    });
  }

  /** Nuevo orden (y sección) de los campos de un grupo. El orden es la posición en la lista recibida. */
  async reordenar(companyId: number, dto: ReordenarCamposDto) {
    const ids = dto.campos.map((c) => c.id);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('La lista de campos trae un campo repetido.');
    const actuales = await this.prisma.personalFieldDefinition.findMany({
      where: { companyId, scope: dto.scope, id: { in: ids } },
      select: { id: true, key: true, category: true },
    });
    if (actuales.length !== ids.length) {
      throw new BadRequestException('La lista de campos cambió mientras la ordenabas. Cierra y vuelve a abrir «Configurar campos».');
    }
    const fijos = CLAVES_FIJAS_EN_FICHA[dto.scope as keyof typeof CLAVES_FIJAS_EN_FICHA] ?? [];
    const porId = new Map(actuales.map((a) => [a.id, a]));
    await this.prisma.$transaction(
      dto.campos.map((c, i) => {
        const actual = porId.get(c.id)!;
        // Un campo con lugar fijo en la ficha conserva su sección aunque llegue otra.
        const category = fijos.includes(actual.key) ? actual.category : c.category;
        return this.prisma.personalFieldDefinition.update({ where: { id: c.id }, data: { order: i, category } });
      }),
    );
    return this.prisma.personalFieldDefinition.findMany({
      where: { companyId, scope: dto.scope },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
  }

  /** Cuántas fichas tienen algo escrito en el campo (para el aviso antes de quitarlo). */
  async uso(id: number, companyId: number): Promise<{ conDato: number }> {
    const def = await this.prisma.personalFieldDefinition.findFirst({ where: { id, companyId }, select: { key: true, scope: true } });
    if (!def) throw new NotFoundException('Campo personalizado no encontrado');
    const tabla = def.scope === 'PERSONAL_ADMIN' ? '"AdministrativeStaffFicha"' : '"GuardiaFichaPersonal"';
    const filas = await this.prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${tabla} WHERE "companyId" = $1 AND coalesce(btrim("camposPersonalizados"->>$2), '') <> ''`,
      companyId,
      def.key,
    );
    return { conDato: filas[0]?.n ?? 0 };
  }

  private asegurarTablaOcultos() {
    this.tablaOcultos ??= this.prisma.$executeRawUnsafe(DDL_OCULTOS);
    return this.tablaOcultos;
  }

  /** Datos propios de la ficha que la empresa ocultó (p. ej. «estado_civil»). */
  async ocultos(companyId: number, scope: string): Promise<string[]> {
    await this.asegurarTablaOcultos();
    const filas = await this.prisma.$queryRaw<{ clave: string }[]>`
      SELECT "clave" FROM "PersonalFichaOculto" WHERE "companyId" = ${companyId} AND "scope" = ${scope}`;
    return filas.map((f) => f.clave);
  }

  async ocultar(companyId: number, dto: OcultarCampoSistemaDto): Promise<string[]> {
    const permitidos = CAMPOS_SISTEMA_OCULTABLES[dto.scope as keyof typeof CAMPOS_SISTEMA_OCULTABLES] ?? [];
    if (!permitidos.includes(dto.clave)) throw new BadRequestException('Ese dato de la ficha no se puede ocultar.');
    await this.asegurarTablaOcultos();
    if (dto.oculto) {
      await this.prisma.$executeRaw`
        INSERT INTO "PersonalFichaOculto" ("companyId", "scope", "clave") VALUES (${companyId}, ${dto.scope}, ${dto.clave})
        ON CONFLICT DO NOTHING`;
    } else {
      await this.prisma.$executeRaw`
        DELETE FROM "PersonalFichaOculto" WHERE "companyId" = ${companyId} AND "scope" = ${dto.scope} AND "clave" = ${dto.clave}`;
    }
    return this.ocultos(companyId, dto.scope);
  }
}
