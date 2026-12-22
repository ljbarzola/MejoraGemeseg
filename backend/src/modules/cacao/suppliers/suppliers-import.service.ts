import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { esCedulaORucValido, MENSAJE_IDENTIFICACION, problemaIdentificacion } from '../common/identificacion.util';
import {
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

/** Hasta cuántos proveedores entran en una importación (la empresa real tiene unos 150). */
export const MAX_FILAS_PROVEEDORES = 1000;

export type EstadoFilaImportada = 'VALIDA' | 'ERROR' | 'DUPLICADA';

/** Una fila del resultado; la misma forma sirve para proveedores y para tickets. */
export interface FilaResultadoImportacion {
  fila: number;
  estado: EstadoFilaImportada;
  /** Lo principal de la fila (nombre del proveedor, número de ticket). */
  referencia: string;
  /** Un dato que ayuda a reconocerla (identificación, proveedor y fecha). */
  detalle: string;
  /** Por qué es un error o un duplicado; en una válida, un aviso si lo hay. */
  mensaje: string;
}

export interface ResultadoImportacion {
  /** false = solo vista previa, no se escribió nada. */
  confirmado: boolean;
  resumen: { total: number; validas: number; conError: number; duplicadas: number; creadas: number };
  filas: FilaResultadoImportacion[];
  /** Columnas del archivo que no son de la plantilla (se ignoran). */
  columnasIgnoradas: string[];
}

const TIPOS_ID: Record<string, string> = {
  cedula: 'CEDULA',
  ruc: 'RUC',
  pasaporte: 'PASAPORTE',
  otro: 'OTRO',
};
const TIPOS_CUENTA: Record<string, string> = {
  ahorro: 'AHORRO',
  ahorros: 'AHORRO',
  corriente: 'CORRIENTE',
};

export const COLUMNAS_PROVEEDORES: ColumnaImportacion[] = [
  { clave: 'name', titulo: 'Nombre', requerida: true, ancho: 34, nota: 'Nombre del proveedor (persona, finca o empresa). Hasta 120 letras.', ejemplo: 'EJEMPLO Hacienda La Esperanza' },
  { clave: 'idType', titulo: 'Tipo de identificación', ancho: 22, alias: ['Tipo de ID', 'Tipo identificacion'], lista: ['Cédula', 'RUC', 'Pasaporte', 'Otro'], nota: 'Cédula, RUC, Pasaporte u Otro. Puede quedar vacío.', ejemplo: 'Cédula' },
  { clave: 'idNumber', titulo: 'Número de identificación', ancho: 24, alias: ['Identificación', 'Identificacion', 'Cédula/RUC', 'Cedula'], nota: 'Cédula: 10 dígitos; RUC: 13 (solo números). Pasaporte u Otro: letras, números y guion, hasta 20. No se puede repetir: si ya existe, la fila se salta.', ejemplo: '0912345678' },
  { clave: 'contact', titulo: 'Persona de contacto', ancho: 26, alias: ['Contacto'], nota: 'Hasta 120 letras.', ejemplo: 'Ana Pérez' },
  { clave: 'phone', titulo: 'Teléfono', ancho: 18, alias: ['Telefono', 'Celular'], nota: 'Hasta 40 caracteres.', ejemplo: '0991234567' },
  { clave: 'email', titulo: 'Correo', ancho: 28, alias: ['Email', 'Correo electrónico'], nota: 'Un correo válido, con @.', ejemplo: 'ana@ejemplo.com' },
  { clave: 'address', titulo: 'Dirección', ancho: 30, alias: ['Direccion'], nota: 'Finca, recinto o ciudad. Hasta 200 letras.', ejemplo: 'Recinto El Carmen' },
  { clave: 'paymentTerms', titulo: 'Condiciones de pago', ancho: 22, alias: ['Condiciones'], nota: 'Texto libre, hasta 120 letras.', ejemplo: '30 días' },
  { clave: 'bank', titulo: 'Banco', ancho: 22, nota: 'Nombre del banco, hasta 120 letras.', ejemplo: 'Banco de ejemplo' },
  { clave: 'bankAccountType', titulo: 'Tipo de cuenta', ancho: 16, lista: ['Ahorros', 'Corriente'], nota: 'Ahorros o Corriente.', ejemplo: 'Ahorros' },
  { clave: 'bankAccountNumber', titulo: 'Número de cuenta', ancho: 22, alias: ['Cuenta', 'Cuenta bancaria'], nota: 'Letras, números y guion, hasta 30.', ejemplo: '2200123456' },
  { clave: 'bankAccountHolder', titulo: 'Titular de la cuenta', ancho: 28, alias: ['Titular'], nota: 'A nombre de quién está la cuenta.', ejemplo: 'Ana Pérez' },
  { clave: 'rating', titulo: 'Calificación (1 a 5)', ancho: 18, alias: ['Calificación', 'Calificacion'], nota: 'Un número entero del 1 al 5.', ejemplo: '4' },
];

interface Proveedor {
  name: string;
  idType: string | null;
  idNumber: string | null;
  contact: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  paymentTerms: string | null;
  bank: string | null;
  bankAccountType: string | null;
  bankAccountNumber: string | null;
  bankAccountHolder: string | null;
  rating: number | null;
}

type FilaAnalizada = FilaResultadoImportacion & { datos?: Proveedor };

/** Texto de una celda con su tope de largo y sin trucos de fórmula; devuelve el error si no sirve. */
function texto(celda: Celda, etiqueta: string, max: number): { valor: string | null; error?: string } {
  const t = aTexto(celda);
  if (t === null) return { valor: null };
  if (empiezaComoFormula(t)) return { valor: null, error: `${etiqueta} no puede empezar con = ni @` };
  if (t.length > max) return { valor: null, error: `${etiqueta} admite como máximo ${max} caracteres` };
  return { valor: t };
}

/** Valida y normaliza una fila; las mismas reglas que la ficha del proveedor. */
export function validarProveedor(f: FilaLeida): { datos?: Proveedor; error?: string } {
  if (f.conFormula.length > 0) {
    return { error: 'Tiene una fórmula en una celda: escribe el valor y no la fórmula' };
  }
  const c = f.celdas;
  const nombre = texto(c.name, 'El nombre', 120);
  if (nombre.error) return { error: nombre.error };
  if (!nombre.valor) return { error: 'Falta el nombre' };

  const p: Proveedor = {
    name: nombre.valor,
    idType: null,
    idNumber: null,
    contact: null,
    phone: null,
    email: null,
    address: null,
    paymentTerms: null,
    bank: null,
    bankAccountType: null,
    bankAccountNumber: null,
    bankAccountHolder: null,
    rating: null,
  };

  for (const [clave, etiqueta, max] of [
    ['contact', 'La persona de contacto', 120],
    ['phone', 'El teléfono', 40],
    ['address', 'La dirección', 200],
    ['paymentTerms', 'Las condiciones de pago', 120],
    ['bank', 'El banco', 120],
    ['bankAccountHolder', 'El titular de la cuenta', 120],
  ] as const) {
    const r = texto(c[clave], etiqueta, max);
    if (r.error) return { error: r.error };
    p[clave] = r.valor;
  }

  const tipoId = texto(c.idType, 'El tipo de identificación', 40);
  if (tipoId.error) return { error: tipoId.error };
  if (tipoId.valor) {
    const t = TIPOS_ID[normalizar(tipoId.valor)];
    if (!t) return { error: `El tipo de identificación «${tipoId.valor}» no es válido: usa Cédula, RUC, Pasaporte u Otro` };
    p.idType = t;
  }

  const idNum = texto(c.idNumber, 'La identificación', 40);
  if (idNum.error) return { error: idNum.error };
  if (idNum.valor) {
    // Excel quita los ceros de la izquierda de una cédula escrita como número: se avisa en la fila, no se inventa.
    const num = idNum.valor.replace(/\s/g, '');
    if (num.length > 20) return { error: 'La identificación admite como máximo 20 caracteres' };
    if (!/^[A-Za-z0-9-]+$/.test(num)) return { error: 'La identificación solo admite letras, números y guion, sin espacios' };
    // Cédula y RUC llevan 10 o 13 dígitos (si Excel le quitó el cero de la izquierda, aquí se avisa).
    if ((p.idType === 'CEDULA' || p.idType === 'RUC') && !esCedulaORucValido(num)) return { error: MENSAJE_IDENTIFICACION };
    const problemaId = problemaIdentificacion(p.idType, num);
    if (problemaId) return { error: problemaId };
    p.idNumber = num.toUpperCase();
  }

  const correo = texto(c.email, 'El correo', 120);
  if (correo.error) return { error: correo.error };
  if (correo.valor) {
    if (!/^\S+@\S+\.\S+$/.test(correo.valor)) return { error: 'El correo no es válido: revisa que tenga @ y un dominio' };
    p.email = correo.valor.toLowerCase();
  }

  const tipoCuenta = texto(c.bankAccountType, 'El tipo de cuenta', 40);
  if (tipoCuenta.error) return { error: tipoCuenta.error };
  if (tipoCuenta.valor) {
    const t = TIPOS_CUENTA[normalizar(tipoCuenta.valor)];
    if (!t) return { error: `El tipo de cuenta «${tipoCuenta.valor}» no es válido: usa Ahorros o Corriente` };
    p.bankAccountType = t;
  }

  const cuenta = texto(c.bankAccountNumber, 'El número de cuenta', 60);
  if (cuenta.error) return { error: cuenta.error };
  if (cuenta.valor) {
    const num = cuenta.valor.replace(/\s/g, '');
    if (num.length > 30) return { error: 'El número de cuenta admite como máximo 30 caracteres' };
    if (!/^[0-9A-Za-z-]+$/.test(num)) return { error: 'El número de cuenta solo admite letras, números y guion' };
    p.bankAccountNumber = num;
  }

  if (c.rating !== null && c.rating !== undefined) {
    const n = aNumero(c.rating);
    if (n === undefined || n === null || !Number.isInteger(n) || n < 1 || n > 5) {
      return { error: 'La calificación debe ser un número entero del 1 al 5' };
    }
    p.rating = n;
  }
  return { datos: p };
}

/**
 * Importa proveedores desde Excel (o CSV). Primero se muestra una vista previa (válidas, con error y
 * duplicadas) y recién al confirmar se crean, todas las válidas en una sola transacción: si algo falla, no
 * se crea ninguna. Una fila es duplicada si su identificación ya existe en la empresa (o se repite en el
 * archivo); sin identificación, si ya hay un proveedor con ese mismo nombre. Repetir la importación no
 * duplica nada.
 */
@Injectable()
export class CacaoSuppliersImportService {
  private readonly logger = new Logger(CacaoSuppliersImportService.name);

  constructor(private readonly prisma: PrismaService) {}

  plantilla(): Promise<Buffer> {
    return crearPlantilla({
      hoja: 'Proveedores',
      columnas: COLUMNAS_PROVEEDORES,
      instrucciones: [
        'Importar proveedores',
        'Escribe un proveedor por fila debajo de los encabezados de la hoja «Proveedores» y súbela en Cacao → Proveedores → Importar.',
        'Solo el Nombre es obligatorio. No cambies los títulos de las columnas ni uses fórmulas (se rechazan).',
        'Antes de guardar verás una vista previa: qué filas entran, cuáles tienen error y cuáles ya existen. No se crea nada hasta que confirmes.',
        'Si la identificación ya existe en tu empresa, la fila se salta (no se duplica ni se pisa lo que ya tienes).',
        `Máximo ${MAX_FILAS_PROVEEDORES} proveedores por archivo y 2 MB.`,
        'Si escribes cédulas como número en Excel, se pierde el cero de la izquierda: da formato de Texto a esa columna antes de pegar.',
        '',
      ],
    });
  }

  /** Clasifica cada fila: válida, con error o duplicada (contra la base y contra el propio archivo). */
  private async analizar(
    db: Prisma.TransactionClient | PrismaService,
    companyId: number,
    filas: FilaLeida[],
  ): Promise<FilaAnalizada[]> {
    const existentes = await db.cacaoSupplier.findMany({
      where: { companyId },
      select: { name: true, idNumber: true },
    });
    const porId = new Map<string, string>();
    const porNombreSinId = new Map<string, string>();
    for (const e of existentes) {
      if (e.idNumber) porId.set(e.idNumber.toUpperCase(), e.name);
      else porNombreSinId.set(normalizarNombre(e.name), e.name);
    }
    // Nombres que ya existen aunque tengan identificación: solo sirven para filas sin identificación.
    const nombresExistentes = new Map(existentes.map((e) => [normalizarNombre(e.name), e.name]));

    const vistosId = new Map<string, number>();
    const vistosNombre = new Map<string, number>();
    return filas.map((f): FilaAnalizada => {
      const nombreCrudo = aTexto(f.celdas.name) ?? '';
      const idCrudo = aTexto(f.celdas.idNumber) ?? '';
      const base = { fila: f.fila, referencia: nombreCrudo || '(sin nombre)', detalle: idCrudo };
      const { datos, error } = validarProveedor(f);
      if (!datos) return { ...base, estado: 'ERROR', mensaje: error ?? 'La fila no es válida' };

      const nombreNorm = normalizarNombre(datos.name);
      if (datos.idNumber) {
        const enBase = porId.get(datos.idNumber);
        if (enBase) {
          return { ...base, detalle: datos.idNumber, estado: 'DUPLICADA', mensaje: `Ya existe un proveedor con esa identificación: ${enBase}` };
        }
        const antes = vistosId.get(datos.idNumber);
        if (antes) {
          return { ...base, detalle: datos.idNumber, estado: 'DUPLICADA', mensaje: `La identificación se repite: ya está en la fila ${antes} de este archivo` };
        }
        vistosId.set(datos.idNumber, f.fila);
        return { ...base, detalle: datos.idNumber, estado: 'VALIDA', mensaje: '', datos };
      }
      // Sin identificación no se puede comprobar por ella: se compara el nombre para no duplicar al repetir.
      const enBase = nombresExistentes.get(nombreNorm) ?? porNombreSinId.get(nombreNorm);
      if (enBase) {
        return { ...base, estado: 'DUPLICADA', mensaje: `Ya existe un proveedor con ese nombre (${enBase}) y esta fila no trae identificación` };
      }
      const antes = vistosNombre.get(nombreNorm);
      if (antes) {
        return { ...base, estado: 'DUPLICADA', mensaje: `El nombre se repite: ya está en la fila ${antes} de este archivo (sin identificación no se pueden distinguir)` };
      }
      vistosNombre.set(nombreNorm, f.fila);
      return { ...base, estado: 'VALIDA', mensaje: 'Sin identificación: no se puede comprobar si ya existe por ella', datos };
    });
  }

  async importar(companyId: number, buffer: Buffer, confirmar: boolean): Promise<ResultadoImportacion> {
    const tabla = await leerTabla(buffer, COLUMNAS_PROVEEDORES, MAX_FILAS_PROVEEDORES);

    let analizadas: FilaAnalizada[];
    let creadas = 0;
    if (!confirmar) {
      analizadas = await this.analizar(this.prisma, companyId, tabla.filas);
    } else {
      // Se vuelve a analizar DENTRO de la transacción y con un candado por empresa: dos importaciones
      // a la vez no pueden crear el mismo proveedor dos veces.
      analizadas = await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(7101, ${companyId})`;
          const resultado = await this.analizar(tx, companyId, tabla.filas);
          const validas = resultado.filter((r) => r.estado === 'VALIDA' && r.datos);
          if (validas.length > 0) {
            await tx.cacaoSupplier.createMany({
              data: validas.map((r) => ({ ...(r.datos as Proveedor), companyId })),
            });
          }
          creadas = validas.length;
          return resultado;
        },
        { timeout: 60_000, maxWait: 10_000 },
      ).catch((err: unknown) => {
        this.logger.error(`Importación de proveedores fallida (empresa ${companyId}): ${(err as Error).message}`);
        throw new BadRequestException('No se pudo importar: no se guardó ningún proveedor. Inténtalo de nuevo.');
      });
      this.logger.log(`Proveedores importados (empresa ${companyId}): ${creadas}`);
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
