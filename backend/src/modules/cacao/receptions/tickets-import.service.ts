import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  aFecha,
  aNumero,
  aTexto,
  crearPlantilla,
  empiezaComoFormula,
  leerTabla,
  normalizar,
  normalizarNombre,
  type Celda,
  type ColumnaImportacion,
  type FilaLeida,
} from '../common/cacao-import.util';
import type {
  FilaResultadoImportacion,
  ResultadoImportacion,
} from '../suppliers/suppliers-import.service';
import {
  CacaoRecepcionImportadaService,
  type TicketImportado,
} from './recepcion-importada.service';
import { proveedorSinProveedor } from '../common/proveedor-generico.util';

/** Hasta cuántos tickets entran en una importación (cada uno crea lote, recepción y kárdex). */
export const MAX_FILAS_TICKETS = 500;
const INTENTOS_CODIGO_DE_LOTE = 5;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

const UNIDADES: Record<string, string> = {
  qq: 'QQ',
  quintal: 'QQ',
  quintales: 'QQ',
  lb: 'LB',
  libra: 'LB',
  libras: 'LB',
  kg: 'KG',
  kilo: 'KG',
  kilos: 'KG',
  kilogramo: 'KG',
  kilogramos: 'KG',
  t: 'TON',
  ton: 'TON',
  tonelada: 'TON',
  toneladas: 'TON',
  saco: 'SACO',
  sacos: 'SACO',
};
const PERFILES: Record<string, string> = {
  bultos: 'BULTOS',
  porbultos: 'BULTOS',
  bascula: 'BASCULA',
  enbascula: 'BASCULA',
};

export const COLUMNAS_TICKETS: ColumnaImportacion[] = [
  { clave: 'ticketNumber', titulo: 'Número de ticket', requerida: true, ancho: 20, alias: ['Ticket', 'Nro. de ticket', 'N° ticket'], nota: 'El número que imprimió la báscula. No se puede repetir: si ya está registrado, la fila se salta. Hasta 40 caracteres.', ejemplo: 'EJEMPLO-T-0001' },
  { clave: 'date', titulo: 'Fecha', requerida: true, ancho: 14, alias: ['Fecha de recepción', 'Fecha de pesaje'], nota: 'Día de la entrega: dd/mm/aaaa (o una fecha de Excel). No puede ser futura.', ejemplo: '05/12/2026' },
  { clave: 'supplierId', titulo: 'Identificación del proveedor', ancho: 26, alias: ['Identificacion', 'Cédula/RUC', 'RUC', 'Cédula del proveedor'], nota: 'Cédula, RUC o pasaporte del proveedor tal como está en su ficha. El proveedor debe existir: impórtalo antes. Si el ticket llegó sin proveedor, déjala vacía: queda «Sin proveedor» hasta que se lo asignes en Recepciones.', ejemplo: '0912345678' },
  { clave: 'quality', titulo: 'Calidad', requerida: true, ancho: 22, nota: 'Nombre de una calidad ya creada en Configuración → Calidades.', ejemplo: 'Fino de aroma' },
  { clave: 'punto', titulo: 'Punto de acopio', ancho: 22, alias: ['Punto', 'Sucursal'], nota: 'Nombre del punto donde se recibió. Si tu empresa tiene varios puntos, es obligatorio; con uno solo se usa ese; sin puntos se deja vacío.', ejemplo: 'Centro de acopio' },
  { clave: 'unit', titulo: 'Unidad', requerida: true, ancho: 12, alias: ['Unidad de medida', 'UM'], lista: ['QQ', 'LB', 'KG', 'TON', 'SACO'], nota: 'Unidad en la que vienen el peso bruto y la tara: QQ (quintal = 100 libras), LB (libra), KG (kilo), TON (tonelada) o SACO (peso del saco configurado).', ejemplo: 'LB' },
  { clave: 'gross', titulo: 'Peso bruto', requerida: true, ancho: 14, alias: ['Bruto'], nota: 'Peso bruto en la unidad indicada. Mayor a cero.', ejemplo: '5000' },
  { clave: 'tare', titulo: 'Tara', ancho: 12, nota: 'Peso de los sacos o del vehículo, en la misma unidad. Si queda vacío, 0.', ejemplo: '100' },
  { clave: 'humidity', titulo: 'Humedad (%)', ancho: 14, alias: ['Humedad'], nota: 'De 0 a 100. Si queda vacío, 0.', ejemplo: '8,5' },
  { clave: 'impurities', titulo: 'Impurezas (%)', ancho: 15, alias: ['Impurezas'], nota: 'De 0 a 100. Si queda vacío, 0.', ejemplo: '1' },
  { clave: 'rating', titulo: 'Calificación (%)', ancho: 16, alias: ['Calificacion', 'Calificación %', 'Castigo'], nota: 'Opcional. Un solo porcentaje que descuenta peso al liquidar, además de humedad e impurezas (de 0 a 99,99). Si queda vacío, 0.', ejemplo: '0,5' },
  { clave: 'guide', titulo: 'Guía de remisión', ancho: 20, alias: ['Guia', 'Nro. guía'], nota: 'Opcional. Si queda vacía se usa el número de ticket.', ejemplo: 'GR-001-000123' },
  { clave: 'price', titulo: 'Precio provisional ($/kg)', ancho: 22, alias: ['Precio provisional', 'Precio'], nota: 'En dólares por KILO. Si la fila no trae precio se usa el precio fijo de la calidad; si la calidad tampoco tiene precio configurado, la fila NO se importa (nunca se crea un lote a costo $0).', ejemplo: '4,20' },
  { clave: 'profile', titulo: 'Perfil de pesaje', ancho: 16, alias: ['Perfil'], lista: ['Bultos', 'Báscula'], nota: 'Opcional: Bultos o Báscula.', ejemplo: 'Báscula' },
  { clave: 'driver', titulo: 'Chofer', ancho: 22, nota: 'Opcional. Hasta 80 letras.', ejemplo: 'Luis Mora' },
  { clave: 'plate', titulo: 'Placa', ancho: 12, nota: 'Opcional. Hasta 15 caracteres.', ejemplo: 'ABC-1234' },
];

type FilaAnalizada = FilaResultadoImportacion & { datos?: TicketImportado };

/** Hoy en Ecuador (UTC-5) como día. */
const hoyEcuador = () =>
  new Date(`${new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)}T00:00:00.000Z`);

const fechaCorta = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;

/** Texto con tope de largo y sin trucos de fórmula. */
function texto(celda: Celda, etiqueta: string, max: number): { valor: string | null; error?: string } {
  const t = aTexto(celda);
  if (t === null) return { valor: null };
  if (empiezaComoFormula(t)) return { valor: null, error: `${etiqueta} no puede empezar con = ni @` };
  if (t.length > max) return { valor: null, error: `${etiqueta} admite como máximo ${max} caracteres` };
  return { valor: t };
}

/** Datos que hacen falta de la empresa para validar los tickets. */
export interface CatalogosTickets {
  proveedores: Map<string, { id: number; name: string }>;
  calidades: Map<
    string,
    { id: number; name: string; isFixedPrice: boolean; fixedPrice: number | null; minPrice: number | null; maxPrice: number | null }
  >;
  puntosActivos: { id: number; nombre: string }[];
  puntosPorNombre: Map<string, { id: number; nombre: string; activo: boolean }>;
  /** Tickets que ya existen en la empresa (en mayúsculas) → fecha de esa recepción. */
  ticketsExistentes: Map<string, Date>;
}

/**
 * Valida una fila contra los catálogos de la empresa. Pura (sin base de datos): se prueba con mapas.
 * `hoy` y `factorDe` se inyectan; `factorDe` falla si la unidad es SACO y la empresa no configuró su saco.
 */
export function validarTicket(
  f: FilaLeida,
  cat: CatalogosTickets,
  vistos: Map<string, number>,
  hoy: Date,
): FilaAnalizada {
  const c = f.celdas;
  const ticketCrudo = aTexto(c.ticketNumber) ?? '';
  const base = { fila: f.fila, referencia: ticketCrudo || '(sin número)', detalle: '' };
  const error = (mensaje: string): FilaAnalizada => ({ ...base, estado: 'ERROR', mensaje });

  if (f.conFormula.length > 0) return error('Tiene una fórmula en una celda: escribe el valor y no la fórmula');

  const ticket = texto(c.ticketNumber, 'El número de ticket', 40);
  if (ticket.error) return error(ticket.error);
  if (!ticket.valor) return error('Falta el número de ticket');

  const idTexto = texto(c.supplierId, 'La identificación del proveedor', 40);
  if (idTexto.error) return error(idTexto.error);
  // Sin identificación: el ticket entra «Sin proveedor» (id 0 = se resuelve al guardar) y se asigna después.
  const sinProveedor = !idTexto.valor;
  const proveedor = sinProveedor
    ? { id: 0, name: 'Sin proveedor' }
    : cat.proveedores.get((idTexto.valor as string).replace(/\s/g, '').toUpperCase());

  const fecha = aFecha(c.date);
  if (fecha === null) return error('Falta la fecha');
  if (fecha === undefined) return error('La fecha no es válida: usa dd/mm/aaaa');
  if (fecha.getTime() > hoy.getTime() + 24 * 3600000) return error('La fecha es futura: revísala');

  const calidadTexto = texto(c.quality, 'La calidad', 120);
  if (calidadTexto.error) return error(calidadTexto.error);
  if (!calidadTexto.valor) return error('Falta la calidad');
  const calidad = cat.calidades.get(normalizarNombre(calidadTexto.valor));

  const detalle = `${proveedor?.name ?? idTexto.valor} · ${fechaCorta(fecha)}`;
  const conDetalle = { ...base, referencia: ticket.valor, detalle };
  const fallo = (mensaje: string): FilaAnalizada => ({ ...conDetalle, estado: 'ERROR', mensaje });

  if (!proveedor) {
    return fallo(`No existe un proveedor con la identificación ${idTexto.valor}: impórtalo o créalo antes`);
  }
  if (!calidad) {
    return fallo(`La calidad «${calidadTexto.valor}» no existe: créala en Configuración → Calidades o corrige el nombre`);
  }

  // Unidad y pesos
  const unidadTexto = texto(c.unit, 'La unidad', 30);
  if (unidadTexto.error) return fallo(unidadTexto.error);
  if (!unidadTexto.valor) return fallo('Falta la unidad (QQ, LB, KG, TON o SACO)');
  const unit = UNIDADES[normalizar(unidadTexto.valor)];
  if (!unit) return fallo(`La unidad «${unidadTexto.valor}» no es válida: usa QQ, LB, KG, TON o SACO`);

  const bruto = aNumero(c.gross);
  if (bruto === undefined) return fallo('El peso bruto no es un número');
  if (bruto === null || bruto <= 0) return fallo('El peso bruto debe ser mayor a cero');
  const tara = aNumero(c.tare);
  if (tara === undefined) return fallo('La tara no es un número');
  if ((tara ?? 0) < 0) return fallo('La tara no puede ser negativa');
  if ((tara ?? 0) >= bruto) return fallo('La tara es igual o mayor al peso bruto: el neto quedaría en cero');
  const humedad = aNumero(c.humidity);
  if (humedad === undefined) return fallo('La humedad no es un número');
  if ((humedad ?? 0) < 0 || (humedad ?? 0) > 100) return fallo('La humedad debe ir de 0 a 100');
  const impurezas = aNumero(c.impurities);
  if (impurezas === undefined) return fallo('Las impurezas no son un número');
  if ((impurezas ?? 0) < 0 || (impurezas ?? 0) > 100) return fallo('Las impurezas deben ir de 0 a 100');

  const calificacion = aNumero(c.rating);
  if (calificacion === undefined) return fallo('La calificación no es un número');
  if ((calificacion ?? 0) < 0 || (calificacion ?? 0) >= 100) return fallo('La calificación debe ir de 0 a menos de 100');
  if ((humedad ?? 0) + (impurezas ?? 0) + (calificacion ?? 0) >= 100) return fallo('Humedad, impurezas y calificación no pueden sumar 100% o más');

  const avisos: string[] = [];
  if (sinProveedor) avisos.push('Sin proveedor: se registra como «Sin proveedor» y se asigna en Recepciones');

  // Punto de acopio
  let puntoId: number | null = null;
  const puntoTexto = texto(c.punto, 'El punto de acopio', 120);
  if (puntoTexto.error) return fallo(puntoTexto.error);
  if (puntoTexto.valor) {
    const p = cat.puntosPorNombre.get(normalizarNombre(puntoTexto.valor));
    if (!p) return fallo(`El punto de acopio «${puntoTexto.valor}» no existe: revisa el nombre`);
    if (!p.activo) return fallo(`El punto de acopio «${p.nombre}» está desactivado`);
    puntoId = p.id;
  } else if (cat.puntosActivos.length === 1) {
    puntoId = cat.puntosActivos[0].id;
    avisos.push(`Sin punto: se usó «${cat.puntosActivos[0].nombre}»`);
  } else if (cat.puntosActivos.length > 1) {
    return fallo('Falta el punto de acopio (tu empresa tiene varios)');
  }

  // Precio ($/kg)
  const precioCrudo = aNumero(c.price);
  if (precioCrudo === undefined) return fallo('El precio no es un número');
  if ((precioCrudo ?? 0) < 0) return fallo('El precio no puede ser negativo');
  let precio = precioCrudo ?? 0;
  if (calidad.isFixedPrice) {
    precio = calidad.fixedPrice ?? 0;
    // Nunca se crea un lote a costo $0 por importación: sin precio de calidad, la fila no entra.
    if (!(precio > 0)) return fallo(`Falta el precio y la calidad ${calidad.name} no tiene precio configurado`);
    if (precioCrudo !== null && precioCrudo > 0 && Math.abs(precioCrudo - precio) > 0.00001) {
      avisos.push(`La calidad es de precio fijo: se usó $${precio}/kg y se ignoró el de la fila`);
    } else if (!(precioCrudo !== null && precioCrudo > 0)) {
      avisos.push(`Sin precio en la fila: se usó el precio de la calidad ${calidad.name} ($${precio}/kg)`);
    }
  } else if (precio > 0) {
    const bajo = calidad.minPrice != null && precio < calidad.minPrice;
    const alto = calidad.maxPrice != null && precio > calidad.maxPrice;
    if (bajo || alto) {
      return fallo(
        `El precio $${precio}/kg queda ${bajo ? 'por debajo del mínimo' : 'por encima del máximo'} de la calidad ${calidad.name} ($${bajo ? calidad.minPrice : calidad.maxPrice}/kg). Corrígelo o regístralo a mano confirmando`,
      );
    }
  } else {
    return fallo(`Falta el precio y la calidad ${calidad.name} no tiene precio configurado`);
  }

  // Opcionales
  const guia = texto(c.guide, 'La guía de remisión', 60);
  if (guia.error) return fallo(guia.error);
  const chofer = texto(c.driver, 'El chofer', 80);
  if (chofer.error) return fallo(chofer.error);
  const placa = texto(c.plate, 'La placa', 15);
  if (placa.error) return fallo(placa.error);
  let perfil: string | null = null;
  const perfilTexto = texto(c.profile, 'El perfil de pesaje', 30);
  if (perfilTexto.error) return fallo(perfilTexto.error);
  if (perfilTexto.valor) {
    perfil = PERFILES[normalizar(perfilTexto.valor)] ?? null;
    if (!perfil) return fallo(`El perfil «${perfilTexto.valor}» no es válido: usa Bultos o Báscula`);
  }

  // Duplicados: contra la base y contra el propio archivo (sin importar mayúsculas)
  const clave = ticket.valor.toUpperCase();
  const existente = cat.ticketsExistentes.get(clave);
  if (existente) {
    return { ...conDetalle, estado: 'DUPLICADA', mensaje: `El ticket ya está registrado (recepción del ${fechaCorta(existente)})` };
  }
  const antes = vistos.get(clave);
  if (antes) {
    return { ...conDetalle, estado: 'DUPLICADA', mensaje: `El ticket se repite: ya está en la fila ${antes} de este archivo` };
  }
  vistos.set(clave, f.fila);

  const neto = round4(bruto - (tara ?? 0));
  return {
    ...conDetalle,
    detalle: `${detalle} · neto ${neto.toLocaleString('es-EC')} ${unit}`,
    estado: 'VALIDA',
    mensaje: avisos.join('. '),
    datos: {
      ticketNumber: ticket.valor,
      fecha,
      supplierId: proveedor.id,
      qualityId: calidad.id,
      puntoId,
      unit,
      grossWeight: bruto,
      tare: tara ?? 0,
      humidity: humedad ?? 0,
      impurities: impurezas ?? 0,
      calificacionPct: calificacion ?? 0,
      provisionalPrice: precio,
      guideNumber: guia.valor,
      weighingProfile: perfil,
      driverName: chofer.valor,
      vehiclePlate: placa.valor ? placa.valor.toUpperCase() : null,
    },
  };
}

/**
 * Importa tickets de pesaje desde Excel (o CSV) como recepciones «Importado» (puente hasta tener la API de
 * la báscula). Misma mecánica que los proveedores: vista previa (válidas, con error, duplicadas por número
 * de ticket) y, al confirmar, todas las válidas en UNA transacción. Crear la recepción lo hace
 * `CacaoRecepcionImportadaService`, que es lo que reutilizará la API de báscula.
 */
@Injectable()
export class CacaoTicketsImportService {
  private readonly logger = new Logger(CacaoTicketsImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly importada: CacaoRecepcionImportadaService,
  ) {}

  plantilla(): Promise<Buffer> {
    return crearPlantilla({
      hoja: 'Tickets',
      columnas: COLUMNAS_TICKETS,
      instrucciones: [
        'Importar tickets de pesaje',
        'Escribe un ticket por fila debajo de los encabezados de la hoja «Tickets» y súbela en Cacao → Recepciones → Importar tickets.',
        'Cada ticket crea una recepción con su lote, marcada como «Importado»: su peso queda protegido (después solo se corrigen la tara y los descuentos, con motivo).',
        'El proveedor (por su identificación) y la calidad deben existir antes. No cambies los títulos ni uses fórmulas (se rechazan).',
        'Antes de guardar verás una vista previa: qué filas entran, cuáles tienen error y cuáles ya estaban registradas. No se crea nada hasta que confirmes.',
        'Un ticket ya registrado (mismo número) se salta: repetir la importación no duplica nada.',
        `Máximo ${MAX_FILAS_TICKETS} tickets por archivo y 2 MB. Se acepta también CSV con los mismos títulos.`,
        'Las unidades de entrada son QQ (quintal = 100 libras), LB (libra), KG, TON y SACO; todo se convierte a kilos y los quintales se calculan desde ahí.',
        '',
      ],
    });
  }

  private async catalogos(
    db: Prisma.TransactionClient | PrismaService,
    companyId: number,
    filas: FilaLeida[],
  ): Promise<CatalogosTickets> {
    const [proveedores, calidades, puntos] = await Promise.all([
      db.cacaoSupplier.findMany({ where: { companyId, idNumber: { not: null } }, select: { id: true, name: true, idNumber: true } }),
      db.cacaoQuality.findMany({ where: { companyId } }),
      db.cacaoPunto.findMany({ where: { companyId } }),
    ]);
    const numeros = [
      ...new Set(
        filas
          .map((f) => aTexto(f.celdas.ticketNumber))
          .filter((t): t is string => !!t)
          .map((t) => t.toUpperCase()),
      ),
    ];
    const existentes = numeros.length
      ? await db.$queryRaw<{ ticket: string; date: Date }[]>`
          SELECT UPPER("ticketNumber") AS ticket, "date" FROM "CacaoReception"
          WHERE "companyId" = ${companyId} AND UPPER("ticketNumber") = ANY(${numeros}::text[])`
      : [];
    return {
      proveedores: new Map(
        proveedores.map((p) => [(p.idNumber as string).toUpperCase(), { id: p.id, name: p.name }]),
      ),
      calidades: new Map(
        calidades.map((q) => [
          normalizarNombre(q.name),
          { id: q.id, name: q.name, isFixedPrice: q.isFixedPrice, fixedPrice: q.fixedPrice, minPrice: q.minPrice, maxPrice: q.maxPrice },
        ]),
      ),
      puntosActivos: puntos.filter((p) => p.activo).map((p) => ({ id: p.id, nombre: p.nombre })),
      puntosPorNombre: new Map(puntos.map((p) => [normalizarNombre(p.nombre), { id: p.id, nombre: p.nombre, activo: p.activo }])),
      ticketsExistentes: new Map(existentes.map((e) => [e.ticket, e.date])),
    };
  }

  private async analizar(
    db: Prisma.TransactionClient | PrismaService,
    companyId: number,
    filas: FilaLeida[],
  ): Promise<FilaAnalizada[]> {
    const cat = await this.catalogos(db, companyId, filas);
    const vistos = new Map<string, number>();
    const hoy = hoyEcuador();
    const resultado = filas.map((f) => validarTicket(f, cat, vistos, hoy));
    // Un saco necesita que la empresa haya configurado su peso; se avisa en la fila, no a mitad de la importación.
    const hayFilasSaco = resultado.some((r) => r.estado === 'VALIDA' && r.datos?.unit === 'SACO');
    if (hayFilasSaco) {
      try {
        await this.importada.factorDe('SACO', companyId);
      } catch {
        return resultado.map((r) =>
          r.estado === 'VALIDA' && r.datos?.unit === 'SACO'
            ? { ...r, estado: 'ERROR' as const, mensaje: 'La unidad SACO necesita el peso del saco: configúralo en Cacao → Configuración → Unidades de medida', datos: undefined }
            : r,
        );
      }
    }
    return resultado;
  }

  async importar(
    companyId: number,
    userId: number,
    buffer: Buffer,
    confirmar: boolean,
  ): Promise<ResultadoImportacion> {
    const tabla = await leerTabla(buffer, COLUMNAS_TICKETS, MAX_FILAS_TICKETS);

    let analizadas: FilaAnalizada[];
    let creadas = 0;
    if (!confirmar) {
      analizadas = await this.analizar(this.prisma, companyId, tabla.filas);
    } else {
      for (let intento = 1; ; intento++) {
        try {
          analizadas = await this.prisma.$transaction(
            async (tx) => {
              // Candado por empresa: dos importaciones a la vez no pueden registrar el mismo ticket.
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(7102, ${companyId})`;
              const resultado = await this.analizar(tx, companyId, tabla.filas);
              let n = 0;
              let sinProveedorId: number | null = null;
              for (const r of resultado) {
                if (r.estado !== 'VALIDA' || !r.datos) continue;
                if (r.datos.supplierId === 0) {
                  sinProveedorId ??= (await proveedorSinProveedor(tx, companyId)).id;
                  r.datos.supplierId = sinProveedorId;
                }
                await this.importada.crear(tx, companyId, userId, r.datos);
                n++;
              }
              creadas = n;
              return resultado;
            },
            { timeout: 180_000, maxWait: 10_000 },
          );
          break;
        } catch (err) {
          const codigo = (err as { code?: string }).code;
          const meta = JSON.stringify((err as { meta?: unknown }).meta ?? '');
          if (codigo === 'P2002' && meta.includes('ticketNumber')) {
            throw new BadRequestException(
              'Mientras importabas, otra persona registró uno de estos tickets. No se guardó nada: revisa el archivo de nuevo.',
            );
          }
          // El código de lote chocó con una recepción hecha a la vez: se reintenta todo el lote.
          if (codigo === 'P2002' && intento < INTENTOS_CODIGO_DE_LOTE) continue;
          if (err instanceof BadRequestException) throw err;
          this.logger.error(`Importación de tickets fallida (empresa ${companyId}): ${(err as Error).message}`);
          throw new BadRequestException('No se pudo importar: no se guardó ningún ticket. Inténtalo de nuevo.');
        }
      }
      this.logger.log(`Tickets importados (empresa ${companyId}, usuario ${userId}): ${creadas}`);
    }

    return {
      confirmado: confirmar,
      resumen: {
        total: analizadas.length,
        validas: analizadas.filter((r) => r.estado === 'VALIDA').length,
        conError: analizadas.filter((r) => r.estado === 'ERROR').length,
        duplicadas: analizadas.filter((r) => r.estado === 'DUPLICADA').length,
        creadas,
      },
      filas: analizadas.map(({ datos: _d, ...fila }) => fila),
      columnasIgnoradas: tabla.ignoradas,
    };
  }
}
