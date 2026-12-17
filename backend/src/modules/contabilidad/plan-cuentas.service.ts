import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { PrismaService } from '../../prisma/prisma.service';
import { asegurarEsquemaContabilidad } from './emisores.schema';
import { EmisoresService } from './emisores.service';
import { CATEGORIAS_GASTO } from './gastos.util';
import {
  MAX_NOMBRE, TIPOS_CUENTA, TOPE_LISTA_PREVIA, compararCodigos, filasDePlan, leerMatrizPlan, planificarImportacion, problemaCodigo, sugerirCuenta,
  tipoDeTexto, type CuentaExistente,
} from './plan-cuentas.util';

type Db = Pick<PrismaService, '$queryRawUnsafe' | '$executeRawUnsafe'>;

/** Foto de una cuenta: lo que se guarda en el historial para poder deshacer. */
interface Foto { codigo: string; nombre: string; tipo: string; nivel: number; padreId: number | null; esGrupo: boolean; activa: boolean; clase: string | null }
interface CuentaFila extends Foto { id: number }

export interface CuentaDto { emisorId?: unknown; codigo?: unknown; nombre?: unknown; tipo?: unknown; padreId?: unknown; esGrupo?: unknown; clase?: unknown }

const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const COLUMNAS = `"id", "codigo", "nombre", "tipo", "nivel", "padreId", "esGrupo", "activa", "clase"`;

function tipoOError(v: unknown): string {
  const t = tipoDeTexto(v);
  if (!t) throw new BadRequestException('El tipo de cuenta no es válido.');
  return t;
}

/**
 * Plan de cuentas por empresa emisora (M-060). Todo se filtra por la cuenta de la sesión (`companyId`) y por la empresa
 * emisora elegida; el servidor valida cada regla (nada se confía a la pantalla). Una cuenta no se borra: se desactiva.
 * Cada alta, edición, desactivación o importación queda como UN lote en el historial y el último se puede deshacer.
 */
@Injectable()
export class PlanCuentasService implements OnModuleInit {
  private readonly logger = new Logger(PlanCuentasService.name);

  constructor(private readonly prisma: PrismaService, private readonly emisores: EmisoresService) {}

  async onModuleInit() {
    await asegurarEsquemaContabilidad(this.prisma);
  }

  // ───────────── Apoyos ─────────────

  /** La empresa emisora de la sesión: la pedida, o la principal si no se indica. */
  private async empresa(companyId: number, emisorId?: unknown) {
    if (emisorId === undefined || emisorId === null || emisorId === '') return this.emisores.principal(companyId);
    const id = Number(emisorId);
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Elige la empresa.');
    return this.emisores.fila(companyId, id).catch(() => { throw new BadRequestException('La empresa elegida no existe en tu cuenta.'); });
  }

  private async todas(db: Db, emisorId: number): Promise<CuentaFila[]> {
    return db.$queryRawUnsafe<CuentaFila[]>(`SELECT ${COLUMNAS} FROM "ContabCuenta" WHERE "emisorId" = $1`, emisorId);
  }

  /** Serializa los cambios de una misma empresa (dos personas importando a la vez no se pisan). */
  private async bloquear(db: Db, emisorId: number) {
    await db.$queryRawUnsafe(`SELECT "id" FROM "ContabEmisor" WHERE "id" = $1 FOR UPDATE`, emisorId);
  }

  private foto(c: CuentaFila): Foto {
    return { codigo: c.codigo, nombre: c.nombre, tipo: c.tipo, nivel: c.nivel, padreId: c.padreId, esGrupo: c.esGrupo, activa: c.activa, clase: c.clase };
  }

  /** Deja por escrito el lote (lo que había antes de cada cuenta tocada; null = la cuenta se creó en este lote). */
  private async registrar(db: Db, companyId: number, emisorId: number, userId: number | null, accion: string, resumen: string, antes: Map<number, Foto | null>) {
    const cambios = [...antes.entries()].map(([id, f]) => ({ id, antes: f }));
    await db.$executeRawUnsafe(
      `INSERT INTO "ContabCuentaCambio" ("companyId", "emisorId", "accion", "resumen", "cambios", "createdBy") VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      companyId, emisorId, accion, resumen.slice(0, 300), JSON.stringify(cambios), userId);
  }

  /** Niveles = profundidad real en el árbol; reescribe solo los que cambian (guardando lo anterior para poder deshacer). */
  private async recalcularNiveles(db: Db, emisorId: number, antes: Map<number, Foto | null>) {
    const todas = await this.todas(db, emisorId);
    const porId = new Map(todas.map((c) => [c.id, c]));
    const nivel = (c: CuentaFila): number => {
      let n = 1;
      let p = c.padreId ? porId.get(c.padreId) : undefined;
      for (let i = 0; p && i < 100; i++) { n++; p = p.padreId ? porId.get(p.padreId) : undefined; }
      return n;
    };
    for (const c of todas) {
      const n = nivel(c);
      if (n === c.nivel) continue;
      if (!antes.has(c.id)) antes.set(c.id, this.foto(c));
      await db.$executeRawUnsafe(`UPDATE "ContabCuenta" SET "nivel" = $1, "updatedAt" = NOW() WHERE "id" = $2`, n, c.id);
    }
  }

  private async categoriasDe(db: Db, cuentaId: number): Promise<string[]> {
    const filas = await db.$queryRawUnsafe<{ categoria: string }[]>(`SELECT "categoria" FROM "ContabCuentaCategoria" WHERE "cuentaId" = $1`, cuentaId);
    return filas.map((f) => CATEGORIAS_GASTO[f.categoria] ?? f.categoria);
  }

  // ───────────── Lectura ─────────────

  async plan(companyId: number, emisorId?: unknown) {
    const e = await this.empresa(companyId, emisorId);
    const filas = await this.prisma.$queryRawUnsafe<(CuentaFila & { categorias: number })[]>(
      `SELECT c."id", c."codigo", c."nombre", c."tipo", c."nivel", c."padreId", c."esGrupo", c."activa", c."clase",
         (SELECT COUNT(*)::int FROM "ContabCuentaCategoria" k WHERE k."cuentaId" = c."id") AS "categorias"
       FROM "ContabCuenta" c WHERE c."emisorId" = $1`, e.id);
    filas.sort((a, b) => compararCodigos(a.codigo, b.codigo));
    const hijas = new Map<number, { total: number; activas: number }>();
    for (const c of filas) {
      if (!c.padreId) continue;
      const h = hijas.get(c.padreId) ?? { total: 0, activas: 0 };
      h.total++;
      if (c.activa) h.activas++;
      hijas.set(c.padreId, h);
    }
    const porId = new Map(filas.map((c) => [c.id, c]));
    const cuentas = filas.map((c) => ({
      ...c, tipoEtiqueta: TIPOS_CUENTA[c.tipo] ?? c.tipo, padreCodigo: c.padreId ? porId.get(c.padreId)?.codigo ?? null : null,
      hijas: hijas.get(c.id)?.total ?? 0, hijasActivas: hijas.get(c.id)?.activas ?? 0,
    }));
    const [ultimo = null] = await this.prisma.$queryRawUnsafe<{ id: number; accion: string; resumen: string; fecha: string }[]>(
      `SELECT "id", "accion", "resumen", "createdAt"::text AS "fecha" FROM "ContabCuentaCambio" WHERE "emisorId" = $1 AND NOT "deshecho" ORDER BY "id" DESC LIMIT 1`, e.id);
    return {
      empresa: { id: e.id, nombre: e.nombre, activo: e.activo },
      tipos: Object.entries(TIPOS_CUENTA).map(([clave, etiqueta]) => ({ clave, etiqueta })),
      cuentas,
      resumen: {
        total: cuentas.length, grupos: cuentas.filter((c) => c.esGrupo).length, movimiento: cuentas.filter((c) => !c.esGrupo).length,
        inactivas: cuentas.filter((c) => !c.activa).length,
      },
      ultimoCambio: ultimo,
    };
  }

  // ───────────── Alta, edición, desactivar ─────────────

  /** Reglas de una cuenta (alta o edición) frente al resto del plan. Lanza el motivo corto si algo no se cumple. */
  private async validar(db: Db, todas: CuentaFila[], actual: CuentaFila | null, p: { codigo: string; nombre: string; tipo: string | null; padreId: number | null; esGrupo: boolean }) {
    const err = problemaCodigo(p.codigo);
    if (err) throw new BadRequestException(err);
    if (!p.nombre) throw new BadRequestException('Falta el nombre de la cuenta.');
    if (p.nombre.length > MAX_NOMBRE) throw new BadRequestException(`El nombre es muy largo (máximo ${MAX_NOMBRE} caracteres).`);
    if (todas.some((c) => c.codigo === p.codigo && c.id !== actual?.id)) throw new BadRequestException(`Ya existe una cuenta con el código ${p.codigo} en esta empresa.`);
    const porId = new Map(todas.map((c) => [c.id, c]));
    const padre = p.padreId ? porId.get(p.padreId) ?? null : null;
    if (p.padreId && !padre) throw new BadRequestException('La cuenta padre no existe en esta empresa.');
    if (padre) {
      if (!padre.esGrupo) throw new BadRequestException(`«${padre.codigo}» es una cuenta de movimiento: solo un grupo puede tener cuentas dentro.`);
      if (!padre.activa && (actual === null || actual.activa)) throw new BadRequestException(`La cuenta padre «${padre.codigo}» está desactivada.`);
      if (actual) {
        let c: CuentaFila | undefined = padre;
        for (let i = 0; c && i < 100; i++) {
          if (c.id === actual.id) throw new BadRequestException('No se puede mover una cuenta dentro de sus propias cuentas.');
          c = c.padreId ? porId.get(c.padreId) : undefined;
        }
      }
    }
    const tipo = p.tipo ?? padre?.tipo ?? null;
    if (!tipo) throw new BadRequestException('Elige el tipo de cuenta.');
    if (padre && padre.tipo !== tipo) throw new BadRequestException(`El tipo debe ser el de su cuenta padre (${TIPOS_CUENTA[padre.tipo]}).`);
    if (actual) {
      const hijas = todas.filter((c) => c.padreId === actual.id);
      if (hijas.length && !p.esGrupo) throw new BadRequestException('Tiene cuentas dentro: tiene que seguir siendo un grupo.');
      if (hijas.length && tipo !== actual.tipo) throw new BadRequestException('Tiene cuentas dentro: no se le puede cambiar el tipo. Cámbialo en el grupo de arriba o muévelas antes.');
      const usos = await this.categoriasDe(db, actual.id);
      if (usos.length && p.esGrupo) throw new BadRequestException(`Está asignada a la categoría «${usos[0]}»: tiene que seguir siendo de movimiento. Cambia esa categoría primero.`);
      if (usos.length && tipo !== 'COSTOS_GASTOS') throw new BadRequestException(`Está asignada a la categoría «${usos[0]}»: tiene que seguir siendo de costos y gastos.`);
    }
    return { tipo, padre };
  }

  async crear(companyId: number, userId: number, dto: CuentaDto) {
    const e = await this.empresa(companyId, dto.emisorId);
    const padreId = dto.padreId ? Number(dto.padreId) : null;
    if (padreId !== null && !Number.isInteger(padreId)) throw new BadRequestException('La cuenta padre no es válida.');
    const p = {
      codigo: texto(dto.codigo, 60), nombre: texto(dto.nombre, MAX_NOMBRE + 1), tipo: dto.tipo ? tipoOError(dto.tipo) : null,
      padreId, esGrupo: dto.esGrupo === true, clase: texto(dto.clase, 10).toUpperCase() || null,
    };
    const id = await this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, e.id);
      const todas = await this.todas(tx, e.id);
      const { tipo, padre } = await this.validar(tx, todas, null, p);
      const [{ id: nuevo }] = await tx.$queryRawUnsafe<{ id: number }[]>(
        `INSERT INTO "ContabCuenta" ("companyId", "emisorId", "codigo", "nombre", "tipo", "nivel", "padreId", "esGrupo", "clase", "createdBy")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING "id"`,
        companyId, e.id, p.codigo, p.nombre, tipo, (padre?.nivel ?? 0) + 1, p.padreId, p.esGrupo, p.clase, userId);
      await this.registrar(tx, companyId, e.id, userId, 'CREAR', `Cuenta creada: ${p.codigo} ${p.nombre}`, new Map([[nuevo, null]]));
      return nuevo;
    }, { timeout: 30000 });
    return this.una(companyId, e.id, id);
  }

  async editar(companyId: number, userId: number, id: number, dto: CuentaDto) {
    const e = await this.empresa(companyId, dto.emisorId);
    await this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, e.id);
      const todas = await this.todas(tx, e.id);
      const actual = todas.find((c) => c.id === id);
      if (!actual) throw new NotFoundException('Cuenta no encontrada.');
      const padreId = dto.padreId === undefined ? actual.padreId : dto.padreId ? Number(dto.padreId) : null;
      if (padreId !== null && !Number.isInteger(padreId)) throw new BadRequestException('La cuenta padre no es válida.');
      const p = {
        codigo: dto.codigo === undefined ? actual.codigo : texto(dto.codigo, 60),
        nombre: dto.nombre === undefined ? actual.nombre : texto(dto.nombre, MAX_NOMBRE + 1),
        tipo: dto.tipo === undefined || dto.tipo === '' || dto.tipo === null ? actual.tipo : tipoOError(dto.tipo),
        padreId, esGrupo: dto.esGrupo === undefined ? actual.esGrupo : dto.esGrupo === true,
      };
      const clase = dto.clase === undefined ? actual.clase : texto(dto.clase, 10).toUpperCase() || null;
      const { tipo, padre } = await this.validar(tx, todas, actual, p);
      const antes = new Map<number, Foto | null>([[actual.id, this.foto(actual)]]);
      await tx.$executeRawUnsafe(
        `UPDATE "ContabCuenta" SET "codigo" = $1, "nombre" = $2, "tipo" = $3, "nivel" = $4, "padreId" = $5, "esGrupo" = $6, "clase" = $7, "updatedAt" = NOW() WHERE "id" = $8`,
        p.codigo, p.nombre, tipo, (padre?.nivel ?? 0) + 1, p.padreId, p.esGrupo, clase, actual.id);
      if (p.padreId !== actual.padreId) await this.recalcularNiveles(tx, e.id, antes);
      await this.registrar(tx, companyId, e.id, userId, 'EDITAR', `Cuenta editada: ${p.codigo} ${p.nombre}`, antes);
    }, { timeout: 30000 });
    return this.una(companyId, e.id, id);
  }

  async cambiarActiva(companyId: number, userId: number, id: number, activa: boolean, emisorId?: unknown) {
    const e = await this.empresa(companyId, emisorId);
    await this.prisma.$transaction(async (tx) => {
      await this.bloquear(tx, e.id);
      const todas = await this.todas(tx, e.id);
      const c = todas.find((x) => x.id === id);
      if (!c) throw new NotFoundException('Cuenta no encontrada.');
      if (c.activa === activa) return;
      if (!activa) {
        const abiertas = todas.filter((x) => x.padreId === c.id && x.activa).length;
        if (abiertas) throw new BadRequestException(`No se puede desactivar: tiene ${abiertas} ${abiertas === 1 ? 'cuenta activa' : 'cuentas activas'} dentro. Desactívalas primero.`);
        const usos = await this.categoriasDe(tx, c.id);
        if (usos.length) throw new BadRequestException(`Está asignada a la categoría «${usos[0]}». Cámbiala primero en «Cuentas por categoría de gasto».`);
      } else {
        const padre = c.padreId ? todas.find((x) => x.id === c.padreId) : null;
        if (padre && !padre.activa) throw new BadRequestException(`Primero activa la cuenta padre «${padre.codigo}».`);
      }
      await tx.$executeRawUnsafe(`UPDATE "ContabCuenta" SET "activa" = $1, "updatedAt" = NOW() WHERE "id" = $2`, activa, c.id);
      await this.registrar(tx, companyId, e.id, userId, activa ? 'ACTIVAR' : 'DESACTIVAR',
        `Cuenta ${activa ? 'activada' : 'desactivada'}: ${c.codigo} ${c.nombre}`, new Map([[c.id, this.foto(c)]]));
    }, { timeout: 30000 });
    return this.una(companyId, e.id, id);
  }

  private async una(companyId: number, emisorId: number, id: number) {
    const p = await this.plan(companyId, emisorId);
    return p.cuentas.find((c) => c.id === id) ?? null;
  }

  // ───────────── Deshacer ─────────────

  async deshacer(companyId: number, emisorId?: unknown) {
    const e = await this.empresa(companyId, emisorId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.bloquear(tx, e.id);
        const [lote] = await tx.$queryRawUnsafe<{ id: number; accion: string; resumen: string; cambios: { id: number; antes: Foto | null }[] }[]>(
          `SELECT "id", "accion", "resumen", "cambios" FROM "ContabCuentaCambio" WHERE "emisorId" = $1 AND NOT "deshecho" ORDER BY "id" DESC LIMIT 1`, e.id);
        if (!lote) throw new BadRequestException('No hay nada que deshacer.');
        const creadas = lote.cambios.filter((c) => c.antes === null).map((c) => c.id);
        if (creadas.length) {
          const [uso] = await tx.$queryRawUnsafe<{ categoria: string }[]>(
            `SELECT "categoria" FROM "ContabCuentaCategoria" WHERE "cuentaId" = ANY($1::int[]) LIMIT 1`, creadas);
          if (uso) throw new BadRequestException(`La categoría «${CATEGORIAS_GASTO[uso.categoria] ?? uso.categoria}» ya usa una cuenta de ese cambio. Cámbiala primero.`);
        }
        for (const c of lote.cambios.filter((x) => x.antes !== null)) {
          const f = c.antes!;
          await tx.$executeRawUnsafe(
            `UPDATE "ContabCuenta" SET "codigo" = $1, "nombre" = $2, "tipo" = $3, "nivel" = $4, "padreId" = $5, "esGrupo" = $6, "activa" = $7, "clase" = $8, "updatedAt" = NOW()
             WHERE "id" = $9 AND "emisorId" = $10`, f.codigo, f.nombre, f.tipo, f.nivel, f.padreId, f.esGrupo, f.activa, f.clase, c.id, e.id);
        }
        // Las hijas (ids mayores) primero para no chocar con la llave del padre.
        for (const id of [...creadas].sort((a, b) => b - a)) await tx.$executeRawUnsafe(`DELETE FROM "ContabCuenta" WHERE "id" = $1 AND "emisorId" = $2`, id, e.id);
        await tx.$executeRawUnsafe(`UPDATE "ContabCuentaCambio" SET "deshecho" = TRUE WHERE "id" = $1`, lote.id);
        return { deshecho: lote.resumen };
      }, { timeout: 60000 });
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`Deshacer plan de cuentas (empresa ${e.id}): ${(err as Error).message}`);
      throw new BadRequestException('No se pudo deshacer: hay cuentas que dependen de ese cambio.');
    }
  }

  // ───────────── Importación ─────────────

  private async planDeArchivo(db: Db, emisorId: number, buffer?: Buffer) {
    const matriz = await leerMatrizPlan(buffer);
    const { filas, ilegibles, hayPadre } = filasDePlan(matriz);
    if (!filas.length && !ilegibles.length) throw new BadRequestException('La hoja no trae cuentas debajo de los encabezados.');
    const todas = await this.todas(db, emisorId);
    const existentes: CuentaExistente[] = todas.map((c) => ({ id: c.id, codigo: c.codigo, nombre: c.nombre, tipo: c.tipo, padreId: c.padreId, esGrupo: c.esGrupo, activa: c.activa, clase: c.clase }));
    return planificarImportacion(existentes, filas, { hayPadre, ilegibles });
  }

  async vistaPreviaImportacion(companyId: number, emisorId: unknown, buffer?: Buffer) {
    const e = await this.empresa(companyId, emisorId);
    const plan = await this.planDeArchivo(this.prisma, e.id, buffer);
    const tope = <T>(l: T[]) => l.slice(0, TOPE_LISTA_PREVIA);
    return {
      empresa: { id: e.id, nombre: e.nombre },
      resumen: { filas: plan.filas, nuevas: plan.altas.length, cambios: plan.cambios.length, sinCambios: plan.sinCambios, errores: plan.errores.length },
      nuevas: tope(plan.altas.map((a) => ({ fila: a.fila, codigo: a.codigo, nombre: a.nombre, tipo: TIPOS_CUENTA[a.tipo], padre: a.padre, esGrupo: a.esGrupo }))),
      cambios: tope(plan.cambios.map((c) => ({ fila: c.fila, codigo: c.codigo, nombre: c.nombre, diferencias: c.diferencias }))),
      errores: tope(plan.errores),
      puedeAplicar: plan.altas.length + plan.cambios.length > 0,
    };
  }

  async importar(companyId: number, userId: number, emisorId: unknown, buffer?: Buffer) {
    const e = await this.empresa(companyId, emisorId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.bloquear(tx, e.id);
        const plan = await this.planDeArchivo(tx, e.id, buffer);
        if (!plan.altas.length && !plan.cambios.length) throw new BadRequestException('No hay nada que importar: no hay cuentas nuevas ni cambios.');
        const todas = await this.todas(tx, e.id);
        const idDe = new Map(todas.map((c) => [c.codigo, c.id]));
        const antes = new Map<number, Foto | null>();
        for (const a of plan.altas) {
          const padreId = a.padre ? idDe.get(a.padre) ?? null : null;
          const [{ id }] = await tx.$queryRawUnsafe<{ id: number }[]>(
            `INSERT INTO "ContabCuenta" ("companyId", "emisorId", "codigo", "nombre", "tipo", "nivel", "padreId", "esGrupo", "activa", "clase", "createdBy")
             VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8, $9, $10) RETURNING "id"`,
            companyId, e.id, a.codigo, a.nombre, a.tipo, padreId, a.esGrupo, a.activa, a.clase, userId);
          idDe.set(a.codigo, id);
          antes.set(id, null);
        }
        const porId = new Map(todas.map((c) => [c.id, c]));
        for (const c of plan.cambios) {
          antes.set(c.id, this.foto(porId.get(c.id)!));
          const padreId = c.nuevo.padre ? idDe.get(c.nuevo.padre) ?? null : null;
          await tx.$executeRawUnsafe(
            `UPDATE "ContabCuenta" SET "nombre" = $1, "tipo" = $2, "padreId" = $3, "esGrupo" = $4, "activa" = $5, "clase" = $6, "updatedAt" = NOW() WHERE "id" = $7`,
            c.nuevo.nombre, c.nuevo.tipo, padreId, c.nuevo.esGrupo, c.nuevo.activa, c.nuevo.clase, c.id);
        }
        await this.recalcularNiveles(tx, e.id, antes);
        const partes = [`${plan.altas.length} nuevas`, ...(plan.cambios.length ? [`${plan.cambios.length} con cambios`] : [])];
        await this.registrar(tx, companyId, e.id, userId, 'IMPORTAR', `Importación de la hoja: ${partes.join(', ')}`, antes);
        return { nuevas: plan.altas.length, cambios: plan.cambios.length, sinCambios: plan.sinCambios, errores: plan.errores.length };
      }, { timeout: 120000, maxWait: 20000 });
    } catch (err) {
      if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
      this.logger.error(`Importar plan de cuentas (empresa ${e.id}): ${(err as Error).message}`);
      throw new BadRequestException('No se pudo importar el plan. No se guardó nada. Revisa la hoja e inténtalo de nuevo.');
    }
  }

  // ───────────── Descarga ─────────────

  async excel(companyId: number, emisorId?: unknown): Promise<{ buffer: Buffer; nombre: string }> {
    const e = await this.empresa(companyId, emisorId);
    const todas = (await this.todas(this.prisma, e.id)).sort((a, b) => compararCodigos(a.codigo, b.codigo));
    const porId = new Map(todas.map((c) => [c.id, c]));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Plan de cuentas');
    ws.columns = [
      { header: 'Código', key: 'codigo', width: 18 }, { header: 'Nombre', key: 'nombre', width: 56 }, { header: 'Tipo', key: 'tipo', width: 18 },
      { header: 'Cuenta padre', key: 'padre', width: 18 }, { header: 'Es grupo', key: 'grupo', width: 10 }, { header: 'Activa', key: 'activa', width: 9 },
      { header: 'Clase', key: 'clase', width: 9 }, { header: 'Nivel', key: 'nivel', width: 8 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.getColumn('codigo').numFmt = '@';
    ws.getColumn('padre').numFmt = '@';
    for (const c of todas) {
      ws.addRow({
        codigo: c.codigo, nombre: c.nombre, tipo: TIPOS_CUENTA[c.tipo] ?? c.tipo, padre: c.padreId ? porId.get(c.padreId)?.codigo ?? '' : '',
        grupo: c.esGrupo ? 'Sí' : 'No', activa: c.activa ? 'Sí' : 'No', clase: c.clase ?? '', nivel: c.nivel,
      });
    }
    const ayuda = wb.addWorksheet('Cómo llenarla');
    ayuda.getColumn(1).width = 110;
    [
      `Plan de cuentas de ${e.nombre}.`,
      'Cada fila es una cuenta. Para cargar un plan nuevo o corregir el actual, llena la hoja «Plan de cuentas» y súbela con «Importar».',
      'Código y Nombre son obligatorios. El código va como texto (por ejemplo 5.01.02.09.02) y no se repite.',
      'Tipo: Activo, Pasivo, Patrimonio, Ingresos, Costos y gastos o Cuentas de orden. Si se deja vacío, toma el de su cuenta padre.',
      'Cuenta padre: el código del grupo al que pertenece. Si se deja vacío, se deduce del código (5.01.02.09 pertenece a 5.01.02).',
      'Es grupo: Sí para las cuentas que solo agrupan; No para las de movimiento (las que reciben gastos).',
      'Importar nunca borra cuentas: las que no estén en la hoja se quedan como están.',
    ].forEach((t) => ayuda.addRow([t]));
    ayuda.getRow(1).font = { bold: true };
    const slug = e.nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'empresa';
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), nombre: `plan-de-cuentas-${slug}` };
  }

  // ───────────── Cuenta contable por categoría de gasto ─────────────

  async categorias(companyId: number, emisorId?: unknown) {
    const e = await this.empresa(companyId, emisorId);
    const todas = await this.todas(this.prisma, e.id);
    const asignadas = await this.prisma.$queryRawUnsafe<{ categoria: string; cuentaId: number }[]>(
      `SELECT "categoria", "cuentaId" FROM "ContabCuentaCategoria" WHERE "emisorId" = $1`, e.id);
    const porId = new Map(todas.map((c) => [c.id, c]));
    const asign = new Map(asignadas.map((a) => [a.categoria, porId.get(a.cuentaId)]));
    const resumen = (c?: CuentaFila) => (c ? { id: c.id, codigo: c.codigo, nombre: c.nombre, activa: c.activa } : null);
    return {
      empresa: { id: e.id, nombre: e.nombre },
      hayPlan: todas.length > 0,
      categorias: Object.entries(CATEGORIAS_GASTO).map(([categoria, etiqueta]) => {
        const cuenta = asign.get(categoria);
        const sug = cuenta ? null : sugerirCuenta(categoria, todas);
        return { categoria, etiqueta, cuenta: resumen(cuenta), sugerida: sug ? { id: sug.id, codigo: sug.codigo, nombre: sug.nombre } : null };
      }),
    };
  }

  /** Guarda (o quita, con `cuentaId` vacío) la cuenta de cada categoría indicada. Todo o nada. */
  async guardarCategorias(companyId: number, userId: number, emisorId: unknown, asignaciones: unknown) {
    const e = await this.empresa(companyId, emisorId);
    if (!Array.isArray(asignaciones) || !asignaciones.length) throw new BadRequestException('No hay nada que guardar.');
    if (asignaciones.length > 50) throw new BadRequestException('Son demasiadas categorías a la vez.');
    const todas = await this.todas(this.prisma, e.id);
    const porId = new Map(todas.map((c) => [c.id, c]));
    const limpias: { categoria: string; cuentaId: number | null }[] = [];
    for (const a of asignaciones as { categoria?: unknown; cuentaId?: unknown }[]) {
      const categoria = typeof a?.categoria === 'string' ? a.categoria : '';
      if (!CATEGORIAS_GASTO[categoria]) throw new BadRequestException('Una de las categorías no es válida.');
      if (limpias.some((l) => l.categoria === categoria)) throw new BadRequestException('Una categoría viene repetida.');
      if (a.cuentaId === null || a.cuentaId === undefined || a.cuentaId === '') { limpias.push({ categoria, cuentaId: null }); continue; }
      const cuenta = porId.get(Number(a.cuentaId));
      const nombreCat = CATEGORIAS_GASTO[categoria];
      if (!cuenta) throw new BadRequestException(`La cuenta elegida para «${nombreCat}» no existe en ${e.nombre}.`);
      if (cuenta.esGrupo) throw new BadRequestException(`«${cuenta.codigo}» es un grupo: para «${nombreCat}» elige una cuenta de movimiento.`);
      if (!cuenta.activa) throw new BadRequestException(`«${cuenta.codigo}» está desactivada: elige otra para «${nombreCat}».`);
      if (cuenta.tipo !== 'COSTOS_GASTOS') throw new BadRequestException(`Para «${nombreCat}» elige una cuenta de costos y gastos.`);
      limpias.push({ categoria, cuentaId: cuenta.id });
    }
    await this.prisma.$transaction(async (tx) => {
      for (const l of limpias) {
        if (l.cuentaId === null) await tx.$executeRawUnsafe(`DELETE FROM "ContabCuentaCategoria" WHERE "emisorId" = $1 AND "categoria" = $2`, e.id, l.categoria);
        else await tx.$executeRawUnsafe(
          `INSERT INTO "ContabCuentaCategoria" ("companyId", "emisorId", "categoria", "cuentaId", "updatedBy") VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT ("emisorId", "categoria") DO UPDATE SET "cuentaId" = EXCLUDED."cuentaId", "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = NOW()`,
          companyId, e.id, l.categoria, l.cuentaId, userId);
      }
    }, { timeout: 30000 });
    return this.categorias(companyId, e.id);
  }
}
