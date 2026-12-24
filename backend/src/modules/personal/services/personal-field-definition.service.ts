import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  CreatePersonalFieldDefinitionDto,
  UpdatePersonalFieldDefinitionDto,
  DEFAULT_FIELDS_BY_SCOPE,
  CLAVES_FIJAS_EN_FICHA,
} from '../dto/personal-field-definition.dto';

/** El correo y la fecha de ingreso (Guardias) tienen un lugar fijo en la ficha: solo se les cambia «Requerido». */
function esFijoEnFicha(scope: string, key: string): boolean {
  return (CLAVES_FIJAS_EN_FICHA[scope as keyof typeof CLAVES_FIJAS_EN_FICHA] ?? []).includes(key);
}

/** Opciones de un campo tipo Lista: sin vacíos ni repetidas, máximo 30. */
function limpiarOpciones(opciones: string[] | undefined): string[] {
  const vistas = new Set<string>();
  const salida: string[] = [];
  for (const o of opciones ?? []) {
    const t = String(o ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!t || vistas.has(t.toLowerCase())) continue;
    vistas.add(t.toLowerCase());
    salida.push(t);
  }
  return salida.slice(0, 30);
}

// Campos personalizados de la Ficha Personal, creables desde la UI por
// cualquier usuario con acceso al módulo (sin requerir un cambio de código).
@Injectable()
export class PersonalFieldDefinitionService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(companyId: number, scope: string = 'GUARDIA') {
    await this.ensureDefaults(companyId, scope);
    return this.prisma.personalFieldDefinition.findMany({
      where: { companyId, scope },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
  }

  // Crea, la primera vez que se piden los campos de una empresa+scope, los
  // campos que antes eran columnas fijas no editables (ver
  // DEFAULT_FIELDS_BY_SCOPE) — idempotente por `key` fijo, así que es seguro
  // llamarla en cada findAll. Nunca toca campos ya creados (a mano o por una
  // corrida anterior de este mismo bootstrap).
  async ensureDefaults(companyId: number, scope: string) {
    const defaults =
      DEFAULT_FIELDS_BY_SCOPE[scope as keyof typeof DEFAULT_FIELDS_BY_SCOPE];
    if (!defaults?.length) return;

    // El campo de correo se creó con la etiqueta "Email". En la ficha se
    // llama "Correo de contacto" (es el que usa Cumplimiento). Solo se
    // renombra si nadie le cambió la etiqueta a mano.
    await this.prisma.personalFieldDefinition.updateMany({
      where: { companyId, scope, key: 'email', label: 'Email' },
      data: { label: 'Correo de contacto' },
    });

    const existentes = await this.prisma.personalFieldDefinition.findMany({
      where: { companyId, scope, key: { in: defaults.map((d) => d.key) } },
      select: { key: true },
    });
    const existentesKeys = new Set(existentes.map((e) => e.key));
    let faltantes = defaults.filter((d) => !existentesKeys.has(d.key));
    if (!faltantes.length) return;
    // Lo que la empresa borró no se vuelve a sembrar.
    const borrados = await this.camposBorrados(companyId, scope);
    faltantes = faltantes.filter((d) => !borrados.has(d.key));
    if (!faltantes.length) return;

    const ultimo = await this.prisma.personalFieldDefinition.findFirst({
      where: { companyId, scope },
      orderBy: { order: 'desc' },
      select: { order: true },
    });
    let order = (ultimo?.order ?? -1) + 1;
    for (const def of faltantes) {
      try {
        await this.prisma.personalFieldDefinition.create({
          data: {
            companyId,
            scope,
            category: def.category,
            key: def.key,
            label: def.label,
            type: def.type,
            required: false,
            order: order++,
          },
        });
      } catch {
        // Carrera entre dos requests concurrentes creando el mismo default a
        // la vez — la unique constraint [companyId, scope, key] gana, se
        // ignora y ya queda creado por la otra.
      }
    }
  }

  async create(companyId: number, dto: CreatePersonalFieldDefinitionDto) {
    const scope = dto.scope || 'GUARDIA';
    const category = dto.category || 'PERSONAL';
    const opciones = limpiarOpciones(dto.options);
    if (dto.type === 'LIST' && opciones.length === 0) {
      throw new BadRequestException('Escribe al menos una opción para la lista.');
    }
    const key = await this.buildUniqueKey(companyId, scope, dto.label);
    const ultimo = await this.prisma.personalFieldDefinition.findFirst({
      where: { companyId, scope },
      orderBy: { order: 'desc' },
      select: { order: true },
    });
    return this.prisma.personalFieldDefinition.create({
      data: {
        companyId,
        scope,
        category,
        key,
        label: dto.label.trim(),
        type: dto.type,
        required: dto.required ?? false,
        ...(dto.type === 'LIST' ? { options: opciones } : {}),
        order: (ultimo?.order ?? -1) + 1,
      },
    });
  }

  async update(
    id: number,
    companyId: number,
    dto: UpdatePersonalFieldDefinitionDto,
  ) {
    const actual = await this.findOne(id, companyId);
    if (esFijoEnFicha(actual.scope, actual.key)) {
      const cambiaOtraCosa =
        (dto.label !== undefined && dto.label.trim() !== actual.label) ||
        (dto.type !== undefined && dto.type !== actual.type) ||
        (dto.category !== undefined && dto.category !== actual.category);
      if (cambiaOtraCosa) {
        throw new BadRequestException(`«${actual.label}» tiene un lugar fijo en la ficha: solo se puede marcar o desmarcar como requerido.`);
      }
    }
    const tipoFinal = dto.type ?? actual.type;
    const opciones = dto.options !== undefined ? limpiarOpciones(dto.options) : undefined;
    if (tipoFinal === 'LIST') {
      const finales = opciones ?? (Array.isArray(actual.options) ? (actual.options as string[]) : []);
      if (finales.length === 0) throw new BadRequestException('Escribe al menos una opción para la lista.');
    }
    return this.prisma.personalFieldDefinition.update({
      where: { id },
      data: {
        label: dto.label?.trim(),
        order: dto.order,
        required: dto.required,
        category: dto.category,
        // Ver nota en UpdatePersonalFieldDefinitionDto: cambiar el tipo no
        // toca los valores ya guardados en camposPersonalizados.
        type: dto.type as never,
        ...(opciones !== undefined && tipoFinal === 'LIST' ? { options: opciones } : {}),
      },
    });
  }

  // No borra los valores ya guardados en GuardiaFichaPersonal.camposPersonalizados
  // (quedan huérfanos bajo esa key, invisibles porque ya no hay definición que
  // los muestre) — mismo criterio de "nunca destruir datos" que el resto del
  // módulo (ver drive.service.ts, syncEntidadesFolder).
  async remove(id: number, companyId: number) {
    const def = await this.findOne(id, companyId);
    if (esFijoEnFicha(def.scope, def.key)) {
      throw new BadRequestException(`«${def.label}» tiene un lugar fijo en la ficha y no se puede quitar.`);
    }
    const deFabrica = DEFAULT_FIELDS_BY_SCOPE[def.scope as keyof typeof DEFAULT_FIELDS_BY_SCOPE];
    if (deFabrica?.some((d) => d.key === def.key)) {
      await this.asegurarTablaBorrados();
      await this.prisma.$executeRaw`
        INSERT INTO "PersonalFieldBorrado" ("companyId", "scope", "key")
        VALUES (${companyId}, ${def.scope}, ${def.key}) ON CONFLICT DO NOTHING`;
    }
    return this.prisma.personalFieldDefinition.delete({ where: { id } });
  }

  private tablaBorrados?: Promise<unknown>;

  /** Campos de fábrica que la empresa borró: sin esta lista, `ensureDefaults` los volvía a crear en la siguiente carga. */
  private asegurarTablaBorrados() {
    this.tablaBorrados ??= this.prisma.$executeRawUnsafe(
      'CREATE TABLE IF NOT EXISTS "PersonalFieldBorrado" ("companyId" INTEGER NOT NULL, "scope" TEXT NOT NULL, "key" TEXT NOT NULL, PRIMARY KEY ("companyId", "scope", "key"))',
    );
    return this.tablaBorrados;
  }

  private async camposBorrados(companyId: number, scope: string) {
    await this.asegurarTablaBorrados();
    const filas = await this.prisma.$queryRaw<{ key: string }[]>`
      SELECT "key" FROM "PersonalFieldBorrado" WHERE "companyId" = ${companyId} AND "scope" = ${scope}`;
    return new Set(filas.map((f) => f.key));
  }

  private async findOne(id: number, companyId: number) {
    const def = await this.prisma.personalFieldDefinition.findFirst({
      where: { id, companyId },
    });
    if (!def) throw new NotFoundException('Campo personalizado no encontrado');
    return def;
  }

  private async buildUniqueKey(
    companyId: number,
    scope: string,
    label: string,
  ) {
    const base =
      label
        .toLowerCase()
        .normalize('NFD')
        .replace(new RegExp('[\\u0300-\\u036f]', 'g'), '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'campo';
    let key = base;
    let suffix = 1;
    while (
      await this.prisma.personalFieldDefinition.findUnique({
        where: { companyId_scope_key: { companyId, scope, key } },
      })
    ) {
      suffix += 1;
      key = `${base}_${suffix}`;
    }
    return key;
  }
}
