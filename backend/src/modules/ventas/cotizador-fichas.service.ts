import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AgentRunService } from '../agents/agent-run.service';
import { VertexChatClient } from '../ai/vertex-chat.client';
import { parsearJson } from './ventas-planificador.util';

// Fichas comerciales del Cotizador (2026-12-02). Una ficha explica un producto o una familia (subcategoría) SIN
// precios: qué es, para quién, cuándo conviene, qué ofrecer junto, qué preguntar y qué NO prometer. Sirve para
// que el Bot de WhatsApp oriente al cliente sin que nadie tenga que describir cada producto del catálogo.
//   - Los precios SIEMPRE salen del catálogo y del cálculo del Cotizador; la ficha nunca los trae.
//   - El bot solo usa las fichas APROBADAS. Un agente puede dejar un borrador, pero nada se publica sin que una
//     persona lo apruebe; editar una ficha aprobada la devuelve a «En revisión» hasta que se apruebe otra vez.
//   - Tabla `CotFicha` creada al arrancar (cotizador.schema.ts), sin modelo Prisma: se consulta con SQL.

export const ESTADOS_FICHA = ['BORRADOR', 'REVISION', 'APROBADA'] as const;
export type EstadoFicha = (typeof ESTADOS_FICHA)[number];
export const ALCANCES_FICHA = ['PRODUCTO', 'FAMILIA'] as const;
export type AlcanceFicha = (typeof ALCANCES_FICHA)[number];

/** Campos de texto de la ficha, en el orden en que se muestran. */
export const CAMPOS_FICHA = [
  'queEs',
  'paraQuien',
  'cuandoConviene',
  'ofrecerJunto',
  'preguntarAlCliente',
  'noPrometer',
] as const;
export type CampoFicha = (typeof CAMPOS_FICHA)[number];
export type TextosFicha = Record<CampoFicha, string>;

const MAX_CAMPO = 1200;
const SCOPE_FICHAS = 'VENTAS_FICHAS';
const NOMBRE_AGENTE_FICHAS = 'Agente de Fichas Comerciales';

export interface FichaFila extends TextosFicha {
  id: number;
  alcance: AlcanceFicha;
  productCode: string | null;
  familia: string | null;
  /** Nombre de lo que describe: el del producto o el de la familia. */
  titulo: string;
  /** Familia (subcategoría) a la que pertenece: la propia o la del producto. */
  subcategoria: string;
  estado: EstadoFicha;
  origen: string;
  aprobadaPorNombre: string | null;
  aprobadaEn: string | null;
  creadaPorNombre: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PendientesFichas {
  familias: { familia: string; productos: number; cotizado: number }[];
  productos: { code: string; name: string; subcategoria: string; cotizado: number }[];
}

export interface EntradaFicha extends Partial<TextosFicha> {
  alcance?: string;
  productCode?: string;
  familia?: string;
}

const limpiarTexto = (v: unknown): string =>
  typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, MAX_CAMPO) : '';

@Injectable()
export class CotizadorFichasService {
  private readonly logger = new Logger(CotizadorFichasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agentes: AgentRunService,
    private readonly vertex: VertexChatClient,
  ) {}

  // ---------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------

  private async filas(companyId: number, id?: number): Promise<FichaFila[]> {
    const filas = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT f.*, p."name" AS "productoNombre", p."subcategory" AS "productoSubcategoria",
              ua."fullName" AS "aprobadaPorNombre", uc."fullName" AS "creadaPorNombre"
         FROM "CotFicha" f
         LEFT JOIN "CotProduct" p ON p."companyId" = f."companyId" AND p."code" = f."productCode"
         LEFT JOIN "User" ua ON ua."id" = f."aprobadaPor"
         LEFT JOIN "User" uc ON uc."id" = f."creadaPor"
        WHERE f."companyId" = $1 ${id ? 'AND f."id" = $2' : ''}
        ORDER BY f."updatedAt" DESC`,
      ...(id ? [companyId, id] : [companyId]),
    );
    return filas.map((f) => ({
      id: f.id,
      alcance: f.alcance,
      productCode: f.productCode,
      familia: f.familia,
      titulo: f.alcance === 'PRODUCTO' ? (f.productoNombre ?? f.productCode ?? '') : (f.familia ?? ''),
      subcategoria: f.alcance === 'PRODUCTO' ? (f.productoSubcategoria ?? '') : (f.familia ?? ''),
      queEs: f.queEs,
      paraQuien: f.paraQuien,
      cuandoConviene: f.cuandoConviene,
      ofrecerJunto: f.ofrecerJunto,
      preguntarAlCliente: f.preguntarAlCliente,
      noPrometer: f.noPrometer,
      estado: f.estado,
      origen: f.origen,
      aprobadaPorNombre: f.aprobadaPorNombre ?? null,
      aprobadaEn: f.aprobadaEn ? new Date(f.aprobadaEn).toISOString() : null,
      creadaPorNombre: f.creadaPorNombre ?? null,
      createdAt: new Date(f.createdAt).toISOString(),
      updatedAt: new Date(f.updatedAt).toISOString(),
    }));
  }

  listar(companyId: number): Promise<FichaFila[]> {
    return this.filas(companyId);
  }

  private async una(companyId: number, id: number): Promise<FichaFila> {
    const [f] = await this.filas(companyId, id);
    if (!f) throw new NotFoundException('Esa ficha ya no existe.');
    return f;
  }

  /**
   * Lo que falta por describir, ordenado por lo que más se cotiza: familias sin ficha y los productos más
   * cotizados que no tienen ficha propia. «Cotizado» = veces que aparece en una cotización (kits incluidos).
   */
  async pendientes(companyId: number): Promise<PendientesFichas> {
    const [productos, vecesRows, fichas] = await Promise.all([
      this.prisma.$queryRawUnsafe<{ code: string; name: string; subcategory: string }[]>(
        `SELECT "code", "name", "subcategory" FROM "CotProduct" WHERE "companyId" = $1 AND "isActive" = true`,
        companyId,
      ),
      this.prisma.$queryRawUnsafe<{ code: string; n: number }[]>(
        `SELECT c."code", COUNT(*)::int AS n FROM (
           SELECT l->>'code' AS "code"
             FROM "CotQuote" q,
                  jsonb_array_elements(CASE WHEN jsonb_typeof(q."items") = 'array' THEN q."items" ELSE '[]'::jsonb END) l
            WHERE q."companyId" = $1 AND l ? 'code'
           UNION ALL
           SELECT k->>'code'
             FROM "CotQuote" q,
                  jsonb_array_elements(CASE WHEN jsonb_typeof(q."items") = 'array' THEN q."items" ELSE '[]'::jsonb END) l,
                  jsonb_array_elements(CASE WHEN jsonb_typeof(l->'kitComponents') = 'array' THEN l->'kitComponents' ELSE '[]'::jsonb END) k
            WHERE q."companyId" = $1 AND l ? 'kitComponents'
         ) c WHERE c."code" IS NOT NULL AND c."code" <> '' GROUP BY c."code"`,
        companyId,
      ),
      this.prisma.$queryRawUnsafe<{ productCode: string | null; familia: string | null }[]>(
        `SELECT "productCode", "familia" FROM "CotFicha" WHERE "companyId" = $1`,
        companyId,
      ),
    ]);
    const veces = new Map(vecesRows.map((r) => [r.code, r.n]));
    const familiasConFicha = new Set(fichas.filter((f) => !f.productCode && f.familia).map((f) => f.familia as string));
    const productosConFicha = new Set(fichas.filter((f) => f.productCode).map((f) => f.productCode as string));

    const porFamilia = new Map<string, { productos: number; cotizado: number }>();
    for (const p of productos) {
      const fam = (p.subcategory ?? '').trim();
      if (!fam || familiasConFicha.has(fam)) continue;
      const a = porFamilia.get(fam) ?? { productos: 0, cotizado: 0 };
      a.productos += 1;
      a.cotizado += veces.get(p.code) ?? 0;
      porFamilia.set(fam, a);
    }
    return {
      familias: [...porFamilia.entries()]
        .map(([familia, v]) => ({ familia, ...v }))
        .sort((a, b) => b.cotizado - a.cotizado || b.productos - a.productos || a.familia.localeCompare(b.familia, 'es')),
      productos: productos
        .filter((p) => !productosConFicha.has(p.code) && (veces.get(p.code) ?? 0) > 0)
        .map((p) => ({ code: p.code, name: p.name, subcategoria: p.subcategory ?? '', cotizado: veces.get(p.code) ?? 0 }))
        .sort((a, b) => b.cotizado - a.cotizado)
        .slice(0, 20),
    };
  }

  // ---------------------------------------------------------------------
  // Escritura
  // ---------------------------------------------------------------------

  /** Valida de qué trata la ficha (producto o familia) y devuelve la clave única. */
  private async destino(
    companyId: number,
    e: { alcance?: string; productCode?: string; familia?: string },
  ): Promise<{ alcance: AlcanceFicha; productCode: string | null; familia: string | null; nombre: string }> {
    if (e.alcance === 'PRODUCTO') {
      const code = (e.productCode ?? '').trim();
      if (!code) throw new BadRequestException('Elige el producto de la ficha.');
      const [p] = await this.prisma.$queryRawUnsafe<{ code: string; name: string }[]>(
        `SELECT "code", "name" FROM "CotProduct" WHERE "companyId" = $1 AND "code" = $2`,
        companyId,
        code,
      );
      if (!p) throw new BadRequestException('Ese producto ya no está en el catálogo.');
      return { alcance: 'PRODUCTO', productCode: p.code, familia: null, nombre: p.name };
    }
    if (e.alcance === 'FAMILIA') {
      const fam = (e.familia ?? '').trim();
      if (!fam) throw new BadRequestException('Elige la familia (subcategoría) de la ficha.');
      const [existe] = await this.prisma.$queryRawUnsafe<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM "CotProduct" WHERE "companyId" = $1 AND "subcategory" = $2`,
        companyId,
        fam,
      );
      if (!existe?.n) throw new BadRequestException('Esa familia no tiene productos en el catálogo.');
      return { alcance: 'FAMILIA', productCode: null, familia: fam, nombre: fam };
    }
    throw new BadRequestException('La ficha es de un producto o de una familia.');
  }

  private async buscarPorDestino(
    companyId: number,
    d: { productCode: string | null; familia: string | null },
  ): Promise<{ id: number; estado: EstadoFicha } | null> {
    const filas = d.productCode
      ? await this.prisma.$queryRawUnsafe<{ id: number; estado: EstadoFicha }[]>(
          `SELECT "id", "estado" FROM "CotFicha" WHERE "companyId" = $1 AND "productCode" = $2`,
          companyId,
          d.productCode,
        )
      : await this.prisma.$queryRawUnsafe<{ id: number; estado: EstadoFicha }[]>(
          `SELECT "id", "estado" FROM "CotFicha" WHERE "companyId" = $1 AND "productCode" IS NULL AND "familia" = $2`,
          companyId,
          d.familia,
        );
    return filas[0] ?? null;
  }

  async crear(companyId: number, userId: number, dto: EntradaFicha): Promise<FichaFila> {
    const d = await this.destino(companyId, dto);
    if (await this.buscarPorDestino(companyId, d)) {
      throw new ConflictException(`Ya existe una ficha de «${d.nombre}». Ábrela desde la lista para editarla.`);
    }
    const t = CAMPOS_FICHA.map((c) => limpiarTexto(dto[c]));
    const [fila] = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
      `INSERT INTO "CotFicha" ("companyId","alcance","productCode","familia","queEs","paraQuien","cuandoConviene","ofrecerJunto","preguntarAlCliente","noPrometer","estado","origen","creadaPor")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'BORRADOR','MANUAL',$11) RETURNING "id"`,
      companyId,
      d.alcance,
      d.productCode,
      d.familia,
      ...t,
      userId,
    );
    return this.una(companyId, fila.id);
  }

  async actualizar(companyId: number, id: number, dto: Partial<TextosFicha>): Promise<FichaFila> {
    const actual = await this.una(companyId, id);
    const t = CAMPOS_FICHA.map((c) => (dto[c] === undefined ? actual[c] : limpiarTexto(dto[c])));
    // Editar una ficha aprobada la saca del bot hasta que se apruebe de nuevo.
    const estado: EstadoFicha = actual.estado === 'APROBADA' ? 'REVISION' : actual.estado;
    await this.prisma.$executeRawUnsafe(
      `UPDATE "CotFicha" SET "queEs"=$3,"paraQuien"=$4,"cuandoConviene"=$5,"ofrecerJunto"=$6,"preguntarAlCliente"=$7,"noPrometer"=$8,
              "estado"=$9, "aprobadaPor"=CASE WHEN $9 = 'APROBADA' THEN "aprobadaPor" ELSE NULL END,
              "aprobadaEn"=CASE WHEN $9 = 'APROBADA' THEN "aprobadaEn" ELSE NULL END,
              "updatedAt"=CURRENT_TIMESTAMP
        WHERE "companyId"=$1 AND "id"=$2`,
      companyId,
      id,
      ...t,
      estado,
    );
    return this.una(companyId, id);
  }

  async cambiarEstado(companyId: number, userId: number, id: number, estado: string): Promise<FichaFila> {
    if (!ESTADOS_FICHA.includes(estado as EstadoFicha)) throw new BadRequestException('Estado no válido.');
    const actual = await this.una(companyId, id);
    if (estado === 'APROBADA' && !actual.queEs.trim()) {
      throw new BadRequestException('Para aprobarla, escribe al menos «Qué es».');
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE "CotFicha" SET "estado"=$3,
              "aprobadaPor"=CASE WHEN $3 = 'APROBADA' THEN $4::int ELSE NULL END,
              "aprobadaEn"=CASE WHEN $3 = 'APROBADA' THEN CURRENT_TIMESTAMP ELSE NULL END,
              "updatedAt"=CURRENT_TIMESTAMP
        WHERE "companyId"=$1 AND "id"=$2`,
      companyId,
      id,
      estado,
      userId,
    );
    return this.una(companyId, id);
  }

  async eliminar(companyId: number, id: number): Promise<{ ok: true }> {
    await this.una(companyId, id);
    await this.prisma.$executeRawUnsafe(`DELETE FROM "CotFicha" WHERE "companyId"=$1 AND "id"=$2`, companyId, id);
    return { ok: true };
  }

  // ---------------------------------------------------------------------
  // Borrador con IA
  // ---------------------------------------------------------------------

  private async contextoParaIA(
    companyId: number,
    d: { alcance: AlcanceFicha; productCode: string | null; familia: string | null; nombre: string },
  ): Promise<string> {
    // Nunca se le pasan costos ni precios: la ficha no los lleva y el modelo no debe poder repetirlos.
    type P = { code: string; name: string; model: string; unit: string; description: string; kind: string; subcategory: string; notes: string };
    const linea = (p: P) =>
      [p.name, p.model && `modelo ${p.model}`, p.unit && `unidad ${p.unit}`, p.description && p.description.replace(/\s+/g, ' ').slice(0, 220)]
        .filter(Boolean)
        .join(' | ');
    if (d.alcance === 'FAMILIA') {
      const ps = await this.prisma.$queryRawUnsafe<P[]>(
        `SELECT "code","name","model","unit","description","kind","subcategory","notes" FROM "CotProduct"
          WHERE "companyId"=$1 AND "subcategory"=$2 AND "isActive"=true ORDER BY "name" LIMIT 30`,
        companyId,
        d.familia,
      );
      return `FAMILIA: ${d.nombre} (${ps[0]?.kind ?? ''}). Productos de la familia (${ps.length}):\n${ps.map((p) => `- ${linea(p)}`).join('\n')}`;
    }
    const [p] = await this.prisma.$queryRawUnsafe<P[]>(
      `SELECT "code","name","model","unit","description","kind","subcategory","notes" FROM "CotProduct" WHERE "companyId"=$1 AND "code"=$2`,
      companyId,
      d.productCode,
    );
    const hermanos = await this.prisma.$queryRawUnsafe<P[]>(
      `SELECT "code","name","model","unit","description","kind","subcategory","notes" FROM "CotProduct"
        WHERE "companyId"=$1 AND "subcategory"=$2 AND "code"<>$3 AND "isActive"=true ORDER BY "name" LIMIT 8`,
      companyId,
      p?.subcategory ?? '',
      d.productCode,
    );
    return [
      `PRODUCTO: ${p ? linea(p) : d.nombre} (${p?.kind ?? ''}, familia «${p?.subcategory ?? ''}»)`,
      p?.notes ? `Notas internas: ${p.notes.slice(0, 300)}` : '',
      hermanos.length ? `Otros de la misma familia: ${hermanos.map((h) => h.name).join(' | ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  /**
   * Pide al modelo un BORRADOR de ficha. Nada se publica: queda en «Borrador» (origen Agente) para que una persona
   * lo revise. Si la ficha ya está en revisión o aprobada no se pisa.
   */
  async generarBorrador(
    companyId: number,
    userId: number,
    entrada: { alcance?: string; productCode?: string; familia?: string },
  ): Promise<FichaFila> {
    const d = await this.destino(companyId, entrada);
    const existente = await this.buscarPorDestino(companyId, d);
    if (existente && existente.estado !== 'BORRADOR') {
      throw new ConflictException(
        `La ficha de «${d.nombre}» ya está ${existente.estado === 'APROBADA' ? 'aprobada' : 'en revisión'}: no se reemplaza. Edítala a mano si algo cambió.`,
      );
    }
    if (!this.vertex.estaConfigurado()) {
      throw new ServiceUnavailableException('La IA no está configurada en este entorno. Puedes escribir la ficha a mano.');
    }
    const sistema = [
      'Eres un asesor comercial de una empresa ecuatoriana de seguridad y tecnología. Escribes FICHAS COMERCIALES internas que el equipo de ventas y un bot de WhatsApp usan para orientar a un cliente.',
      'Devuelve SOLO un objeto JSON válido, sin texto adicional ni markdown, con estas llaves de texto: "queEs", "paraQuien", "cuandoConviene", "ofrecerJunto", "preguntarAlCliente", "noPrometer".',
      '«queEs»: qué es y para qué sirve, en 1 o 2 frases simples. «paraQuien»: qué clientes o lugares lo necesitan. «cuandoConviene»: cuándo recomendarlo y cuándo NO. «ofrecerJunto»: qué más se suele ofrecer con esto. «preguntarAlCliente»: 3 a 5 preguntas cortas para entender lo que necesita, una por línea que empiece con «- ». «noPrometer»: lo que el asesor NO debe afirmar sin confirmarlo (por ejemplo instalación incluida, garantía, tiempos de entrega, alcance exacto).',
      'Reglas: NO escribas precios, descuentos ni montos. NO inventes especificaciones técnicas, marcas, medidas, garantías ni alcances que no estén en los datos: usa lenguaje general y, cuando algo dependa de confirmarlo, escribe «(por confirmar)». Cada campo máximo 400 caracteres. Español claro, sin jerga.',
    ].join('\n');
    const mensaje = await this.contextoParaIA(companyId, d);
    const t0 = Date.now();
    const registro = {
      agentId: null,
      agentNombre: NOMBRE_AGENTE_FICHAS,
      agentScope: SCOPE_FICHAS,
      companyId,
      userId,
      userNombre: null,
      accion: 'BORRADOR_FICHA',
      entidadTipo: 'CotFicha',
      entidadId: existente?.id ?? null,
    };
    let textos: TextosFicha;
    try {
      const modelo = this.vertex.modeloPara('fuerte');
      const r = await this.vertex.sendChat(sistema, [], mensaje, {
        nivel: 'fuerte',
        maxOutputTokens: 1800,
        // Sin fila en la tabla Agent: clave fija en la Oficina de agentes.
        registro: {
          agenteClave: 'cotizador-fichas',
          agenteNombre: NOMBRE_AGENTE_FICHAS,
          area: 'Ventas',
          accion: 'Redactando una ficha comercial',
          companyId,
          userId,
          modelo,
        },
      });
      const json = parsearJson(r.reply) as Record<string, unknown> | null;
      const t = Object.fromEntries(CAMPOS_FICHA.map((c) => [c, limpiarTexto(json?.[c])])) as TextosFicha;
      if (!t.queEs) throw new Error('Respuesta sin contenido');
      textos = t;
      await this.agentes.registrar({
        ...registro,
        resumen: `Borrador de ficha de «${d.nombre}».`,
        modelo,
        tokensEntrada: r.tokensUsed,
        duracionMs: Date.now() - t0,
        exito: true,
      });
    } catch (e) {
      this.logger.warn(`Borrador de ficha «${d.nombre}»: ${(e as Error).message}`);
      await this.agentes.registrar({
        ...registro,
        resumen: `No se pudo generar el borrador de «${d.nombre}».`,
        duracionMs: Date.now() - t0,
        exito: false,
        error: (e as Error).message,
      });
      throw new ServiceUnavailableException('No se pudo generar el borrador. Intenta de nuevo en un momento o escríbela a mano.');
    }
    const t = CAMPOS_FICHA.map((c) => textos[c]);
    if (existente) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE "CotFicha" SET "queEs"=$3,"paraQuien"=$4,"cuandoConviene"=$5,"ofrecerJunto"=$6,"preguntarAlCliente"=$7,"noPrometer"=$8,
                "origen"='AGENTE',"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=$1 AND "id"=$2`,
        companyId,
        existente.id,
        ...t,
      );
      return this.una(companyId, existente.id);
    }
    const [fila] = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
      `INSERT INTO "CotFicha" ("companyId","alcance","productCode","familia","queEs","paraQuien","cuandoConviene","ofrecerJunto","preguntarAlCliente","noPrometer","estado","origen","creadaPor")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'BORRADOR','AGENTE',$11) RETURNING "id"`,
      companyId,
      d.alcance,
      d.productCode,
      d.familia,
      ...t,
      userId,
    );
    return this.una(companyId, fila.id);
  }

  /** Borradores de las familias que más se cotizan y aún no tienen ficha (una a una, para no saturar al modelo). */
  async generarPendientes(
    companyId: number,
    userId: number,
    limite = 5,
  ): Promise<{ creadas: number; fallidas: string[] }> {
    const tope = Math.min(Math.max(Math.trunc(limite) || 1, 1), 10);
    const { familias } = await this.pendientes(companyId);
    let creadas = 0;
    const fallidas: string[] = [];
    for (const f of familias.slice(0, tope)) {
      try {
        await this.generarBorrador(companyId, userId, { alcance: 'FAMILIA', familia: f.familia });
        creadas += 1;
      } catch (e) {
        fallidas.push(f.familia);
        this.logger.warn(`Borrador de la familia «${f.familia}» no salió: ${(e as Error).message}`);
      }
    }
    return { creadas, fallidas };
  }
}
