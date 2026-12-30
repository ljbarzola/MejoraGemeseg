import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { DriveService } from './drive.service';
import {
  errorValorDatoContrato,
  esTipoDatoContrato,
  opcionesListaValidas,
  type TipoDatoContrato,
} from '../utils/dato-contrato-tipo.util';
import { leerContactoListado } from '../utils/contacto-persona.util';
import { hardcodedFolderId } from '../constants/hardcoded-drive-folders';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  downloadDocxFromDrive,
  detectDocxVariables,
  fillDocxTemplate,
} from '../../../common/docx-templating/docx-merge.util';
import {
  detectarFormatoDocumento,
  type FormatoDocumento,
} from '../../../common/docx-templating/documento-word.util';
import { DEFAULT_FIELDS_BY_SCOPE } from '../dto/personal-field-definition.dto';
import { esCedulaSintetica } from '../utils/postulacion-validacion.util';
import { diaEcuador } from '../../../common/utils/viaje-fechas.util';
import { puestoYHorarioDelContrato } from './contrato-puesto-horario.util';
import {
  fechaEnLetras,
  mesEnLetras,
} from '../../../common/utils/numero-a-letras.util';
import {
  saveStoredFile,
  readStoredFile,
  deleteStoredFile,
} from '../../../common/utils/stored-file.util';
import { leerDatosSriEmpresa } from '../../../common/utils/datos-legales-empresa.util';
import { datosPadronPorClave } from './padron-por-clave.util';

const execFileAsync = promisify(execFile);

// Nombre de guardia/cédula usados en el nombre del PDF — solo alfanumérico,
// guion y guion bajo (evita que un valor con "/", ".." u otros caracteres
// termine escribiendo fuera de CONTRACTS_DIR o rompiendo el nombre del
// archivo).
function sanitizeForFilename(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || 'documento';
}

// OJO: en produccion (Cloud Run) estos directorios son EFIMEROS. El
// contenedor se apaga al quedar inactivo (--min-instances=0) y vuelve a
// arrancar con el disco vacio, y ademas varias instancias no comparten
// filesystem: el archivo que escribio una puede no existir para la siguiente
// peticion. Por eso nada aqui puede asumir que un archivo escrito antes
// sigue estando: son una CACHE, no un almacen.
//   - La plantilla .docx se vuelve a bajar de Drive sola (ensureDocxLocal).
//   - El PDF generado se vuelve a armar solo (ensureContractFile), porque
//     plantilla + fieldValues guardados en BD bastan para reproducirlo.
const TEMPLATES_DIR = path.resolve(process.cwd(), 'uploads', 'hr-templates');
const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
// Tope del archivo que se sube a mano (igual que las plantillas de Ventas).
export const MAX_TEMPLATE_DOCX_BYTES = 10 * 1024 * 1024;
const CONTRACTS_DIR = path.resolve(process.cwd(), 'uploads', 'hr-contracts');

// Grupos en que se muestran los datos de «Autocompletar con»: la persona, su trabajo y el propio
// documento (fecha, ciudad, empresa).
export type GrupoDatoSistema = 'PERSONAL' | 'LABORAL' | 'CONTRATO';

// Datos que el sistema ya conoce y puede ofrecer para autocompletar una plantilla — ver
// buildAutoFillValues(). Cualquier variable de la plantilla que no se mapee a uno de estos
// códigos queda como campo manual en el formulario de generación.
export const SYSTEM_FIELDS: {
  code: string;
  label: string;
  grupo: GrupoDatoSistema;
}[] = [
  { code: 'NOMBRE', label: 'Nombre completo del guardia', grupo: 'PERSONAL' },
  { code: 'CEDULA', label: 'Cédula', grupo: 'PERSONAL' },
  { code: 'FECHA_NACIMIENTO', label: 'Fecha de nacimiento', grupo: 'PERSONAL' },
  { code: 'TELEFONO', label: 'Teléfono', grupo: 'PERSONAL' },
  { code: 'EMAIL', label: 'Correo electrónico', grupo: 'PERSONAL' },
  { code: 'DIRECCION', label: 'Dirección', grupo: 'PERSONAL' },
  { code: 'CONTACTO_EMERGENCIA_NOMBRE', label: 'Nombre de contacto de emergencia', grupo: 'PERSONAL' },
  { code: 'CONTACTO_EMERGENCIA_TELEFONO', label: 'Teléfono de contacto de emergencia', grupo: 'PERSONAL' },
  { code: 'PUESTO', label: 'Puesto', grupo: 'LABORAL' },
  { code: 'ENTIDAD', label: 'Entidad / cliente asignado', grupo: 'LABORAL' },
  { code: 'HORARIO', label: 'Horario de trabajo', grupo: 'LABORAL' },
  { code: 'SALARIO', label: 'Salario acordado', grupo: 'LABORAL' },
  // El código FECHA_INICIO ya existía (guardado en plantillas): se conserva, solo cambia la etiqueta.
  { code: 'FECHA_INICIO', label: 'Fecha de hoy (dd/mm/aaaa)', grupo: 'CONTRATO' },
  { code: 'FECHA_LETRAS', label: 'Fecha de hoy en letras', grupo: 'CONTRATO' },
  { code: 'DIA', label: 'Día de hoy (número)', grupo: 'CONTRATO' },
  { code: 'MES', label: 'Mes (número)', grupo: 'CONTRATO' },
  { code: 'MES_LETRAS', label: 'Mes en letras', grupo: 'CONTRATO' },
  { code: 'ANIO', label: 'Año', grupo: 'CONTRATO' },
  { code: 'CIUDAD_FIRMA', label: 'Ciudad de firma (de la plantilla)', grupo: 'CONTRATO' },
  { code: 'EMPRESA', label: 'Empresa (razón social)', grupo: 'CONTRATO' },
  { code: 'EMPRESA_RUC', label: 'RUC de la empresa', grupo: 'CONTRATO' },
  { code: 'EMPRESA_REPRESENTANTE', label: 'Representante legal de la empresa', grupo: 'CONTRATO' },
];

// Prefijo del código de «Autocompletar con» para un campo que la empresa
// agregó a la ficha del guardia (PersonalFieldDefinition): `CAMPO:<key>`.
export const CAMPO_PERSONALIZADO = 'CAMPO:';

// Prefijo del código de «Autocompletar con» para un dato propio del contrato que la empresa definió
// (ContractDataDefinition sin `sistemaCode`): `CONTRATO:<key>`. Su valor sale de `ContractTemplate.datosContrato`.
export const CONTRATO_PERSONALIZADO = 'CONTRATO:';

/** Máximo de caracteres del nombre de un dato del contrato (el largo del valor depende de su tipo). */
export const MAX_LABEL_DATO_CONTRATO = 100;

function claveDesdeEtiqueta(label: string): string {
  return (
    label
      .toLowerCase()
      .normalize('NFD')
      .replace(new RegExp('[\\u0300-\\u036f]', 'g'), '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'dato'
  );
}

// Los valores de la ficha se guardan como texto; aquí se llevan al formato que
// se imprime en un documento (fecha dd/mm/aaaa, Sí/No).
export function formatearValorCampo(valor: string, tipo: string): string {
  if (!valor) return '';
  if (tipo === 'DATE') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
  }
  if (tipo === 'BOOLEAN') {
    if (/^(true|1|si|sí)$/i.test(valor)) return 'Sí';
    if (/^(false|0|no)$/i.test(valor)) return 'No';
  }
  return valor;
}

const dosDigitos = (n: number) => String(n).padStart(2, '0');

/**
 * Valores de fecha de un documento, con el DÍA DE ECUADOR (UTC-5) y no el del servidor (Cloud
 * Run corre en UTC: pasadas las 19:00 de Ecuador el servidor ya estaría en el día siguiente).
 */
export function datosDeFecha(ahora: Date = new Date()) {
  const [anio, mes, dia] = diaEcuador(ahora).split('-').map(Number);
  return {
    FECHA_INICIO: `${dosDigitos(dia)}/${dosDigitos(mes)}/${anio}`,
    FECHA_LETRAS: fechaEnLetras(dia, mes, anio),
    DIA: String(dia),
    MES: String(mes),
    MES_LETRAS: mesEnLetras(mes),
    ANIO: String(anio),
  };
}

@Injectable()
export class ContractService {
  private readonly logger = new Logger(ContractService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly driveService: DriveService,
  ) {
    if (!fs.existsSync(TEMPLATES_DIR))
      fs.mkdirSync(TEMPLATES_DIR, { recursive: true });
    if (!fs.existsSync(CONTRACTS_DIR))
      fs.mkdirSync(CONTRACTS_DIR, { recursive: true });
  }

  // Para cualquier error que NO sea uno de los BadRequestException/
  // NotFoundException ya lanzados a propósito más arriba (validaciones
  // conocidas) — típicamente un error de base de datos o de una librería.
  // Se registra completo en el log del servidor (con stack trace) para que
  // se pueda diagnosticar, y al usuario se le da un mensaje corto pero
  // accionable con la hora exacta, en vez del "Internal server error" en
  // inglés y sin contexto que da Nest por defecto cuando un error escapa sin
  // convertirse en una HttpException.
  private handleUnexpectedError(err: unknown, action: string): never {
    this.logger.error(`Error inesperado al ${action}`, (err as Error)?.stack || String(err));
    const timestamp = new Date().toLocaleString('es-EC');
    throw new BadRequestException(
      `Ocurrió un error inesperado al ${action}. Repórtalo a soporte con esta hora exacta: ${timestamp} (revisa los registros del servidor para el detalle técnico).`,
    );
  }

  /**
   * Datos que se pueden elegir en «Autocompletar con»: los fijos del sistema
   * más los campos que la empresa agregó a la ficha del guardia en
   * «Configurar campos» (código `CAMPO:<key>`). Los campos de fábrica de la
   * ficha (teléfono, correo, dirección…) ya están entre los fijos, así que no
   * se repiten.
   */
  async getSystemFields(companyId: number) {
    const fijos = SYSTEM_FIELDS.filter((f) => f.grupo !== 'CONTRATO').map(
      (f) => ({ ...f, personalizado: false }),
    );
    // Datos del contrato: solo los que creó la empresa, en su orden.
    const contrato = (await this.listarDatosContrato(companyId)).map((d) => ({
      code: `${CONTRATO_PERSONALIZADO}${d.key}`,
      label: d.label,
      grupo: 'CONTRATO' as GrupoDatoSistema,
      personalizado: true,
    }));
    const defs = await this.prisma.personalFieldDefinition.findMany({
      where: { companyId, scope: 'GUARDIA' },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
    const deFabrica = new Set(DEFAULT_FIELDS_BY_SCOPE.GUARDIA.map((d) => d.key));
    const personalizados = defs
      .filter((d) => !deFabrica.has(d.key))
      .map((d) => ({
        code: `${CAMPO_PERSONALIZADO}${d.key}`,
        label: d.label,
        // La categoría de la ficha es PERSONAL o LABORAL; cualquier otra cosa se trata como personal.
        grupo: (d.category === 'LABORAL' ? 'LABORAL' : 'PERSONAL') as GrupoDatoSistema,
        personalizado: true,
      }));
    return [...fijos, ...contrato, ...personalizados];
  }

  // ==================== DATOS DEL CONTRATO (por empresa) ====================
  // Solo los que crea RRHH: la lista empieza vacía (pedido de Leidy, 2026-12-08). Las filas con
  // `sistemaCode` que se crearon solas entre el 2026-12-08 y este cambio se ignoran en todo (no se
  // listan, ni se ofrecen, ni se editan); sus códigos (FECHA_INICIO, EMPRESA…) se siguen llenando
  // al generar solo en las plantillas que ya los tenían enlazados (buildAutoFillValues).

  private aDatoContrato(d: {
    id: number;
    key: string;
    label: string;
    order: number;
    valorHabitual?: string | null;
    tipo?: string | null;
    opciones?: unknown;
  }) {
    const tipo = this.tipoDe(d);
    return {
      id: d.id,
      key: d.key,
      label: d.label,
      order: d.order,
      valorHabitual: d.valorHabitual ?? null,
      tipo,
      opciones: tipo === 'LISTA' ? this.opcionesDe(d) : null,
    };
  }

  /** Tipo guardado; uno desconocido (o el de una fila vieja) se trata como texto, que acepta todo. */
  private tipoDe(d: { tipo?: string | null }): TipoDatoContrato {
    return esTipoDatoContrato(d.tipo) ? d.tipo : 'TEXTO';
  }

  private opcionesDe(d: { opciones?: unknown }): string[] {
    return Array.isArray(d.opciones)
      ? d.opciones.filter((o): o is string => typeof o === 'string')
      : [];
  }

  /** Valor habitual recortado, o error si no encaja con el tipo del dato. */
  private valorHabitualValido(
    valor: unknown,
    tipo: TipoDatoContrato = 'TEXTO',
    opciones?: string[] | null,
  ): string | null {
    const texto = typeof valor === 'string' ? valor.trim() : '';
    const error = errorValorDatoContrato(tipo, texto, opciones);
    if (error) throw new BadRequestException(`El valor habitual ${error}`);
    return texto || null;
  }

  /** Tipo y opciones válidos para crear o cambiar un dato. Las opciones solo cuentan si es lista. */
  private tipoYOpciones(
    tipoCrudo: unknown,
    opcionesCrudas: unknown,
  ): { tipo: TipoDatoContrato; opciones: string[] | null } {
    if (tipoCrudo !== undefined && !esTipoDatoContrato(tipoCrudo))
      throw new BadRequestException('Elige un tipo de dato de la lista.');
    const tipo: TipoDatoContrato = esTipoDatoContrato(tipoCrudo) ? tipoCrudo : 'TEXTO';
    if (tipo !== 'LISTA') return { tipo, opciones: null };
    const { opciones, error } = opcionesListaValidas(opcionesCrudas);
    if (error) throw new BadRequestException(error);
    return { tipo, opciones };
  }

  /** Cuántas plantillas de la empresa tienen en este dato un valor que no encaja con su tipo. */
  private async plantillasQueNoEncajan(
    companyId: number,
    key: string,
    tipo: TipoDatoContrato,
    opciones: string[] | null,
  ): Promise<number> {
    if (tipo === 'TEXTO' || tipo === 'TEXTO_LARGO') return 0;
    const plantillas = await this.prisma.contractTemplate.findMany({
      where: { companyId },
      select: { datosContrato: true },
    });
    return plantillas.filter((p) => {
      const datos = p.datosContrato as Record<string, unknown> | null;
      const v = datos && typeof datos === 'object' ? datos[key] : undefined;
      return typeof v === 'string' && !!errorValorDatoContrato(tipo, v, opciones);
    }).length;
  }

  /**
   * El primer valor que se escribe en una plantilla para un dato propio se vuelve su valor habitual (así
   * la siguiente plantilla ya lo trae puesto). Nunca pisa un valor habitual que ya existe.
   */
  private async recordarValoresHabituales(
    companyId: number,
    datos: Record<string, string>,
  ) {
    const conValor = Object.entries(datos).filter(([, v]) => v);
    if (!conValor.length) return;
    for (const [key, valor] of conValor) {
      await this.prisma.contractDataDefinition.updateMany({
        where: { companyId, key, sistemaCode: null, valorHabitual: null },
        data: { valorHabitual: valor },
      });
    }
  }

  /** Los datos del contrato que creó la empresa, en su orden. */
  async listarDatosContrato(companyId: number) {
    const defs = await this.prisma.contractDataDefinition.findMany({
      where: { companyId, sistemaCode: null },
      orderBy: [{ order: 'asc' }, { id: 'asc' }],
    });
    return defs.map((d) => this.aDatoContrato(d));
  }

  private async buildUniqueKeyDato(companyId: number, label: string) {
    // También cuenta una fila vieja con `sistemaCode` (misma unique companyId + key).
    const base = claveDesdeEtiqueta(label);
    let key = base;
    let sufijo = 1;
    while (
      (await this.prisma.contractDataDefinition.findUnique({
        where: { companyId_key: { companyId, key } },
      }))
    ) {
      sufijo += 1;
      key = `${base}_${sufijo}`;
    }
    return key;
  }

  private etiquetaDatoValida(label: unknown): string {
    const texto = typeof label === 'string' ? label.trim() : '';
    if (!texto) throw new BadRequestException('Escribe el nombre del dato.');
    if (texto.length > MAX_LABEL_DATO_CONTRATO)
      throw new BadRequestException(
        `El nombre del dato admite hasta ${MAX_LABEL_DATO_CONTRATO} caracteres.`,
      );
    return texto;
  }

  /** Crea un dato propio de la empresa (al final de la lista y visible). */
  async crearDatoContrato(
    companyId: number,
    label: string,
    valorHabitual?: string,
    tipoCrudo?: string,
    opcionesCrudas?: unknown,
  ) {
    const texto = this.etiquetaDatoValida(label);
    const { tipo, opciones } = this.tipoYOpciones(tipoCrudo, opcionesCrudas);
    const habitual = this.valorHabitualValido(valorHabitual, tipo, opciones);
    const ultimo = await this.prisma.contractDataDefinition.findFirst({
      where: { companyId },
      orderBy: { order: 'desc' },
      select: { order: true },
    });
    const order = (ultimo?.order ?? -1) + 1;
    // Si dos peticiones eligen la misma clave a la vez, la unique rechaza a la segunda: se reintenta con otra.
    let ultimoError: unknown;
    for (let intento = 0; intento < 3; intento++) {
      const key = await this.buildUniqueKeyDato(companyId, texto);
      try {
        const creado = await this.prisma.contractDataDefinition.create({
          data: {
            companyId,
            key,
            label: texto,
            order,
            activo: true,
            valorHabitual: habitual,
            tipo,
            opciones: opciones ?? Prisma.DbNull,
          },
        });
        return this.aDatoContrato(creado);
      } catch (err) {
        ultimoError = err;
      }
    }
    this.handleUnexpectedError(ultimoError, 'crear el dato del contrato');
  }

  /**
   * Cambia el nombre, el valor habitual, el tipo o las opciones de un dato. Cambiar el tipo no toca los valores ya escritos en las
   * plantillas: se cuenta cuántas quedaron con un valor que no encaja (`plantillasQueNoEncajan`) y cada
   * plantilla lo marca al abrirla para corregirlo.
   */
  async actualizarDatoContrato(
    id: number,
    companyId: number,
    data: {
      label?: string;
      valorHabitual?: string;
      tipo?: string;
      opciones?: unknown;
    },
  ) {
    const def = await this.prisma.contractDataDefinition.findFirst({
      where: { id, companyId, sistemaCode: null },
    });
    if (!def) throw new NotFoundException('Dato del contrato no encontrado');
    const cambios: Prisma.ContractDataDefinitionUpdateInput = {};
    if (data.label !== undefined) cambios.label = this.etiquetaDatoValida(data.label);

    let cambiaTipo = false;
    let tipoFinal = this.tipoDe(def);
    let opcionesFinal: string[] | null = tipoFinal === 'LISTA' ? this.opcionesDe(def) : null;
    if (data.tipo !== undefined || data.opciones !== undefined) {
      const r = this.tipoYOpciones(
        data.tipo ?? tipoFinal,
        data.opciones !== undefined ? data.opciones : opcionesFinal,
      );
      cambiaTipo =
        r.tipo !== tipoFinal || JSON.stringify(r.opciones) !== JSON.stringify(opcionesFinal);
      tipoFinal = r.tipo;
      opcionesFinal = r.opciones;
      if (cambiaTipo) {
        cambios.tipo = tipoFinal;
        cambios.opciones = opcionesFinal ?? Prisma.DbNull;
      }
    }
    // El valor habitual (el nuevo, o el que ya tenía si cambia el tipo) debe encajar con el tipo final.
    if (data.valorHabitual !== undefined)
      cambios.valorHabitual = this.valorHabitualValido(data.valorHabitual, tipoFinal, opcionesFinal);
    else if (cambiaTipo && def.valorHabitual)
      this.valorHabitualValido(def.valorHabitual, tipoFinal, opcionesFinal);
    const actualizado = Object.keys(cambios).length
      ? await this.prisma.contractDataDefinition.update({ where: { id }, data: cambios })
      : def;
    const plantillasQueNoEncajan = cambiaTipo
      ? await this.plantillasQueNoEncajan(companyId, def.key, tipoFinal, opcionesFinal)
      : 0;
    return { ...this.aDatoContrato(actualizado), plantillasQueNoEncajan };
  }

  /** Elimina un dato: se borra de verdad y su valor sale de las plantillas. */
  async eliminarDatoContrato(id: number, companyId: number) {
    const def = await this.prisma.contractDataDefinition.findFirst({
      where: { id, companyId, sistemaCode: null },
    });
    if (!def) throw new NotFoundException('Dato del contrato no encontrado');
    await this.prisma.contractDataDefinition.delete({ where: { id } });
    // Se quita su valor de las plantillas de la empresa: si luego se crea otro dato con el
    // mismo nombre (misma key), no debe heredar un valor viejo sin que nadie lo vea.
    await this.prisma.$executeRaw`
      UPDATE "ContractTemplate"
      SET "datosContrato" = "datosContrato" - ${def.key}
      WHERE "companyId" = ${companyId} AND "datosContrato" ? ${def.key}`;
    return { success: true };
  }

  /**
   * Valores de los datos propios de una plantilla. Solo se guardan las keys de datos propios que la
   * empresa tiene definidos (se descartan las demás y lo que no sea texto); los valores se recortan.
   */
  private async limpiarDatosContrato(
    companyId: number,
    crudos: unknown,
  ): Promise<Record<string, string>> {
    if (!crudos || typeof crudos !== 'object' || Array.isArray(crudos)) return {};
    const propios = await this.prisma.contractDataDefinition.findMany({
      where: { companyId, sistemaCode: null },
      select: { key: true, label: true, tipo: true, opciones: true },
    });
    const porKey = new Map(propios.map((p) => [p.key, p]));
    const limpio: Record<string, string> = {};
    for (const [key, valor] of Object.entries(crudos as Record<string, unknown>)) {
      const def = porKey.get(key);
      if (!def || typeof valor !== 'string') continue;
      const texto = valor.trim();
      const tipo = this.tipoDe(def);
      const error = errorValorDatoContrato(
        tipo,
        texto,
        tipo === 'LISTA' ? this.opcionesDe(def) : null,
      );
      if (error) throw new BadRequestException(`En «${def.label}»: ${error}`);
      limpio[key] = texto;
    }
    return limpio;
  }

  /**
   * Valores de los campos personalizados de la ficha del guardia, por código
   * `CAMPO:<key>`, ya con el formato que se imprime en el documento.
   */
  private async valoresCamposPersonalizados(
    companyId: number,
    camposGuardados: unknown,
  ): Promise<Record<string, string>> {
    const guardados = (camposGuardados || {}) as Record<string, unknown>;
    const defs = await this.prisma.personalFieldDefinition.findMany({
      where: { companyId, scope: 'GUARDIA' },
    });
    const valores: Record<string, string> = {};
    for (const d of defs) {
      const crudo = String(guardados[d.key] ?? '').trim();
      valores[`${CAMPO_PERSONALIZADO}${d.key}`] = formatearValorCampo(
        crudo,
        d.type,
      );
    }
    return valores;
  }

  // ==================== TEMPLATES CRUD ====================

  async getTemplates(companyId: number) {
    return this.prisma.contractTemplate.findMany({
      where: { companyId },
      include: {
        fields: { orderBy: { order: 'asc' } },
        _count: { select: { contracts: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getTemplate(id: number, companyId: number) {
    const template = await this.prisma.contractTemplate.findFirst({
      where: { id, companyId },
      include: { fields: { orderBy: { order: 'asc' } } },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');
    return template;
  }

  async getUsedTypes(companyId: number) {
    const templates = await this.prisma.contractTemplate.findMany({
      where: { companyId },
      select: { type: true },
      distinct: ['type'],
      orderBy: { type: 'asc' },
    });
    return templates.map((t) => t.type);
  }

  async createTemplate(
    data: {
      name: string;
      type: string;
      driveUrl?: string;
      ciudadFirma?: string;
      datosContrato?: Record<string, string>;
    },
    companyId: number,
    userId: number,
  ) {
    const name = data.name.trim();
    const type = data.type.trim();
    if (!name) throw new BadRequestException('El nombre es requerido');
    if (!type) throw new BadRequestException('El tipo de documento es requerido');
    const datosContrato =
      data.datosContrato !== undefined
        ? await this.limpiarDatosContrato(companyId, data.datosContrato)
        : undefined;

    const creada = await this.prisma.contractTemplate.create({
      data: {
        name,
        type,
        driveUrl: data.driveUrl?.trim() || null,
        ciudadFirma: data.ciudadFirma?.trim() || null,
        ...(datosContrato !== undefined ? { datosContrato } : {}),
        companyId,
        createdBy: userId,
      },
    });
    if (datosContrato) await this.recordarValoresHabituales(companyId, datosContrato);
    return creada;
  }

  async updateTemplate(
    id: number,
    companyId: number,
    data: {
      name?: string;
      type?: string;
      driveUrl?: string;
      ciudadFirma?: string;
      datosContrato?: Record<string, string>;
    },
  ) {
    const template = await this.prisma.contractTemplate.findFirst({
      where: { id, companyId },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    if (data.name !== undefined && !data.name.trim()) {
      throw new BadRequestException('El nombre es requerido');
    }
    if (data.type !== undefined && !data.type.trim()) {
      throw new BadRequestException('El tipo de documento es requerido');
    }
    const datosContrato =
      data.datosContrato !== undefined
        ? await this.limpiarDatosContrato(companyId, data.datosContrato)
        : undefined;

    const actualizada = await this.prisma.contractTemplate.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.type !== undefined ? { type: data.type.trim() } : {}),
        ...(data.driveUrl !== undefined
          ? { driveUrl: data.driveUrl.trim() || null }
          : {}),
        ...(data.ciudadFirma !== undefined
          ? { ciudadFirma: data.ciudadFirma.trim() || null }
          : {}),
        ...(datosContrato !== undefined ? { datosContrato } : {}),
      },
    });
    if (datosContrato) await this.recordarValoresHabituales(companyId, datosContrato);
    return actualizada;
  }

  async deleteTemplate(id: number, companyId: number) {
    const t = await this.prisma.contractTemplate.findFirst({
      where: { id, companyId },
    });
    if (!t) throw new NotFoundException('Plantilla no encontrada');

    const contractCount = await this.prisma.contract.count({
      where: { templateId: id },
    });
    if (contractCount > 0) {
      throw new BadRequestException(
        'No se puede eliminar: tiene contratos generados asociados',
      );
    }

    if (t.docxPath) {
      await deleteStoredFile(this.prisma, this.templateKey(t.docxPath), t.docxPath);
    }
    return this.prisma.contractTemplate.delete({ where: { id } });
  }

  // ==================== DRIVE DOWNLOAD + DETECCIÓN DE VARIABLES ====================

  async downloadFromDrive(templateId: number, companyId: number) {
    const template = await this.prisma.contractTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');
    if (!template.driveUrl)
      throw new BadRequestException('No hay link de Drive configurado');

    let buffer: Buffer;
    try {
      buffer = await downloadDocxFromDrive(template.driveUrl, {
        validarDocx: false,
      });
    } catch (err: any) {
      throw new BadRequestException(
        `Error al descargar de Drive: ${err.message}`,
      );
    }
    // Si en Drive hay un .doc, .odt, .rtf… se convierte a Word; si no es un
    // documento, se avisa en vez de guardar algo inservible.
    buffer = await this.normalizarAWord(buffer);

    const filePath = await this.saveTemplateDocx(buffer);
    const previous = template.docxPath;

    await this.prisma.contractTemplate.update({
      where: { id: templateId },
      data: { docxPath: filePath },
    });
    if (previous && previous !== filePath) {
      await deleteStoredFile(this.prisma, this.templateKey(previous), previous);
    }

    return { success: true, fileName: path.basename(filePath), size: buffer.length };
  }

  /**
   * Alternativa a pegar un enlace de Drive: la persona sube el .docx desde su
   * computadora. Se guarda en StoredFile (el disco de Cloud Run se borra al
   * reciclarse la instancia). El enlace de Drive, si lo había, se quita: si se
   * conservara, tras un reinicio la plantilla podría volver a bajarse de Drive
   * y pisar justo el archivo que se acaba de subir.
   */
  async uploadDocx(
    templateId: number,
    companyId: number,
    file: { buffer?: Buffer } | undefined,
  ) {
    if (!file) throw new BadRequestException('No se recibió ningún archivo');
    const template = await this.prisma.contractTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    let buffer = file.buffer;
    if (!buffer || buffer.length < 100) {
      throw new BadRequestException('El archivo subido es demasiado pequeño');
    }
    // Acepta .docx y también .doc, .dotx, .docm, .odt y .rtf (se convierten).
    buffer = await this.normalizarAWord(buffer);

    const filePath = await this.saveTemplateDocx(buffer);
    const previous = template.docxPath;
    await this.prisma.contractTemplate.update({
      where: { id: templateId },
      data: { docxPath: filePath, driveUrl: null },
    });
    if (previous && previous !== filePath) {
      await deleteStoredFile(this.prisma, this.templateKey(previous), previous);
    }

    return { success: true, fileName: path.basename(filePath), size: buffer.length };
  }

  /**
   * Deja el archivo como un .docx normal. Reconoce el formato por su
   * contenido; si ya es .docx lo devuelve igual y si es .doc/.dotx/.docm/.odt/
   * .rtf lo convierte con LibreOffice (las plantillas se rellenan siempre
   * sobre un .docx). Lanza un mensaje claro si no es un documento editable.
   */
  private async normalizarAWord(buffer: Buffer): Promise<Buffer> {
    const formato: FormatoDocumento = await detectarFormatoDocumento(buffer);
    if (formato === 'docx') return buffer;
    if (formato === 'pdf') {
      throw new BadRequestException(
        'Un PDF no sirve como plantilla porque no se puede editar. Sube el documento en Word (.docx, .doc), LibreOffice (.odt) o RTF.',
      );
    }
    if (!formato) {
      throw new BadRequestException(
        'No reconozco este archivo como documento. Formatos válidos: Word (.docx, .doc, .dotx, .docm), LibreOffice (.odt) o RTF.',
      );
    }
    try {
      return await this.convertirADocx(buffer, formato);
    } catch (err) {
      this.logger.error(
        `No se pudo convertir una plantilla ${formato} a .docx`,
        (err as Error)?.stack || String(err),
      );
      throw new BadRequestException(
        'No pude convertir el archivo a Word. Ábrelo en Word, guárdalo como .docx e inténtalo de nuevo.',
      );
    }
  }

  private async convertirADocx(
    buffer: Buffer,
    formato: Exclude<FormatoDocumento, 'docx' | 'pdf' | null>,
  ): Promise<Buffer> {
    const sofficePath = process.env.LIBREOFFICE_PATH || 'soffice';
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-plantilla-'));
    const outDir = path.join(workDir, 'out');
    const profileDir = path.join(workDir, 'profile');
    const entrada = path.join(workDir, `entrada.${formato}`);
    fs.writeFileSync(entrada, buffer);

    try {
      await execFileAsync(
        sofficePath,
        [
          '--headless',
          '--norestore',
          `-env:UserInstallation=file:///${profileDir.replace(/\\/g, '/')}`,
          '--convert-to',
          'docx:MS Word 2007 XML',
          '--outdir',
          outDir,
          entrada,
        ],
        { timeout: 60000 },
      );
      const salida = path.join(outDir, 'entrada.docx');
      if (!fs.existsSync(salida)) {
        throw new Error('LibreOffice no generó el .docx esperado');
      }
      return fs.readFileSync(salida);
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  // Clave lógica y permanente (en la tabla StoredFile) del .docx de una
  // plantilla; docxPath es solo la caché en disco de esta instancia.
  private templateKey(docxPath: string): string {
    return `rrhh/templates/${path.basename(docxPath)}`;
  }

  /** Guarda el .docx en disco + StoredFile y devuelve la ruta de disco (docxPath). */
  private async saveTemplateDocx(buffer: Buffer): Promise<string> {
    const filePath = path.join(TEMPLATES_DIR, `${Date.now()}.docx`);
    await saveStoredFile(
      this.prisma,
      this.templateKey(filePath),
      filePath,
      buffer,
      DOCX_MIME,
    );
    return filePath;
  }

  async detectVariables(templateId: number, companyId: number) {
    const template = await this.prisma.contractTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');
    // Se recupera de Drive si la copia local ya no esta (ver ensureDocxLocal).
    const docxBuffer = await this.ensureDocxLocal(template);
    try {
      return await detectDocxVariables(docxBuffer);
    } catch (err) {
      this.handleUnexpectedError(err, 'detectar las variables del documento');
    }
  }

  // ==================== CAMPOS DE LA PLANTILLA ====================

  async saveFields(templateId: number, companyId: number, fields: any[]) {
    const template = await this.prisma.contractTemplate.findFirst({
      where: { id: templateId, companyId },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    await this.prisma.contractField.deleteMany({ where: { templateId } });

    return Promise.all(
      fields.map((f, i) =>
        this.prisma.contractField.create({
          data: {
            templateId,
            variableName: f.variableName.trim(),
            label: (f.label || f.variableName).trim(),
            isRequired: f.isRequired !== false,
            systemField: f.systemField || null,
            order: f.order ?? i,
          },
        }),
      ),
    );
  }

  // ==================== AUTOCOMPLETADO ====================

  /**
   * `cedula` vacía = modo «llenar a mano» (documento para alguien fuera del padrón): no se busca
   * ficha ni asignación, y los datos del guardia salen vacíos (salvo el nombre, si llega); los del
   * contrato (fecha, ciudad, empresa) siempre se llenan.
   */
  private async buildAutoFillValues(
    companyId: number,
    cedula: string,
    nombreGuardia: string,
    ciudadFirma?: string | null,
    datosContrato?: unknown,
  ) {
    const cedulaLimpia = (cedula || '').trim();
    const [ficha, asignacion, company, sri] = await Promise.all([
      cedulaLimpia
        ? this.prisma.guardiaFichaPersonal.findUnique({
            where: { companyId_cedula: { companyId, cedula: cedulaLimpia } },
          })
        : null,
      cedulaLimpia
        ? this.prisma.asignacionGuardia.findFirst({
            where: { companyId, cedula: cedulaLimpia, fechaFin: null },
            include: { entidad: true },
            orderBy: { fechaInicio: 'desc' },
          })
        : null,
      this.prisma.company.findUnique({ where: { id: companyId } }),
      leerDatosSriEmpresa(this.prisma, companyId),
    ]);

    const salario = ficha?.salarioAcordado ?? null;
    // Correo y teléfono salen del listado compartido; la ficha solo de respaldo.
    const listado = await leerContactoListado(this.prisma, companyId, cedulaLimpia);
    const enFicha = (ficha?.camposPersonalizados ?? {}) as Record<string, unknown>;
    // PUESTO y HORARIO ya no se escriben en la ficha: salen del cargo y del turno del puesto asignado (el texto viejo es respaldo).
    const puestoHorario = await this.puestoYHorarioAutomaticos(companyId, cedulaLimpia, ficha);
    const cedulaReal = cedulaLimpia
      ? ((await datosPadronPorClave(this.prisma, companyId, [cedulaLimpia])).get(cedulaLimpia)?.cedulaReal ?? '')
      : '';
    const personalizados = await this.valoresCamposPersonalizados(
      companyId,
      ficha?.camposPersonalizados,
    );

    // Datos propios del contrato, por código `CONTRATO:<key>`. Los datos del sistema se calculan siempre,
    // estén ocultos o no (una plantilla vieja que ya los usa no debe romperse).
    // Si la plantilla dejó un dato propio vacío, se usa su valor habitual.
    const propios: Record<string, string> = {};
    const definidos = await this.prisma.contractDataDefinition.findMany({
      where: { companyId, sistemaCode: null },
      select: { key: true, valorHabitual: true },
    });
    for (const d of definidos) {
      if (d.valorHabitual) propios[`${CONTRATO_PERSONALIZADO}${d.key}`] = d.valorHabitual;
    }
    if (datosContrato && typeof datosContrato === 'object' && !Array.isArray(datosContrato)) {
      for (const [key, valor] of Object.entries(datosContrato as Record<string, unknown>)) {
        const texto = typeof valor === 'string' ? valor.trim() : '';
        if (texto || !propios[`${CONTRATO_PERSONALIZADO}${key}`])
          propios[`${CONTRATO_PERSONALIZADO}${key}`] = texto;
      }
    }
    // Sin ciudad en la plantilla: la última que la empresa usó en otra plantilla.
    let ciudad = (ciudadFirma || '').trim();
    if (!ciudad) {
      const otra = await this.prisma.contractTemplate.findFirst({
        where: { companyId, ciudadFirma: { not: null } },
        orderBy: { id: 'desc' },
        select: { ciudadFirma: true },
      });
      ciudad = (otra?.ciudadFirma || '').trim();
    }

    return {
      ...personalizados,
      ...propios,
      NOMBRE: nombreGuardia || '',
      // `cedula` puede ser el id sintético `ID-<folderId>`/`TEMP-...` que usa
      // Drive/Guardias cuando la carpeta no trae una cédula real (ver
      // parsePersonalAdminFolderName en drive.service.ts) — eso es un
      // identificador interno, nunca debe imprimirse en un documento legal
      // como si fuera la cédula. Mismo criterio que `cedulaVisible` usa en
      // el listado de Guardias (frontend/src/utils/postulacionValidacion.ts).
      // Si el padrón sí tiene la cédula real de esa persona, se usa; si no, queda vacía y obligatoria (nunca el texto «Sin cédula»).
      CEDULA: esCedulaSintetica(cedulaLimpia) ? cedulaReal : cedulaLimpia,
      PUESTO: puestoHorario.puesto,
      ENTIDAD: asignacion?.entidad?.nombre || '',
      HORARIO: puestoHorario.horario,
      SALARIO: salario != null ? String(salario) : '',
      ...datosDeFecha(),
      CIUDAD_FIRMA: ciudad,
      // Razón social y RUC: lo escrito en Mi Empresa manda; si falta, lo de Facturación electrónica
      // (no se pide el mismo dato dos veces). Si no está en ninguno, queda vacío sin avisos.
      EMPRESA: sri.razonSocial || company?.name || '',
      EMPRESA_RUC: company?.ruc || sri.ruc || '',
      EMPRESA_REPRESENTANTE: company?.representanteLegal || '',
      // La fecha de nacimiento se guarda como día (medianoche UTC): se lee en UTC para no
      // retroceder un día al llevarla a la hora de Ecuador.
      FECHA_NACIMIENTO: ficha?.fechaNacimiento
        ? formatearValorCampo(
            ficha.fechaNacimiento.toISOString().slice(0, 10),
            'DATE',
          )
        : '',
      TELEFONO: listado.telefono || String(enFicha.telefono ?? '').trim() || ficha?.telefono || '',
      EMAIL: listado.correo || String(enFicha.email ?? '').trim() || ficha?.email || '',
      DIRECCION: ficha?.direccion || '',
      CONTACTO_EMERGENCIA_NOMBRE: ficha?.contactoEmergenciaNombre || '',
      CONTACTO_EMERGENCIA_TELEFONO: ficha?.contactoEmergenciaTelefono || '',
    } as Record<string, string>;
  }

  private async puestoYHorarioAutomaticos(
    companyId: number,
    clave: string,
    ficha: { puestoFormal?: string | null; horario?: string | null; camposPersonalizados?: unknown } | null,
  ): Promise<{ puesto: string; horario: string }> {
    const campos = (ficha?.camposPersonalizados ?? {}) as Record<string, unknown>;
    const textoViejo = {
      puesto: String(campos.puesto_formal ?? '').trim() || ficha?.puestoFormal,
      horario: String(campos.horario ?? '').trim() || ficha?.horario,
    };
    if (!clave) return puestoYHorarioDelContrato(null, null, textoViejo);
    const persona = (
      await this.prisma.$queryRaw<{ cargo: string | null; cedula: string | null; claveRrhh: string | null }[]>`
        SELECT "cargo", "cedula", "claveRrhh" FROM "OpGuardia"
         WHERE "companyId" = ${companyId} AND ("cedula" = ${clave} OR "claveRrhh" = ${clave}) ORDER BY "id" LIMIT 1`
    )?.[0];
    const claves = [...new Set([clave, persona?.cedula, persona?.claveRrhh].filter((c): c is string => !!c))];
    // El puesto de un contrato activo primero; si hay varios, el más reciente.
    const turno = (
      await this.prisma.$queryRaw<{ tipoTurno: string }[]>`
        SELECT ps."tipoTurno" FROM "CPPuestoGuardia" pg
          JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
          JOIN "CPContrato" c ON c."id" = ps."contratoId"
         WHERE ps."companyId" = ${companyId} AND pg."cedula" = ANY(${claves}::text[])
         ORDER BY (c."estado" = 'ACTIVO') DESC, pg."createdAt" DESC LIMIT 1`
    )?.[0];
    return puestoYHorarioDelContrato(persona?.cargo, turno?.tipoTurno, textoViejo);
  }

  // Devuelve, por cada campo de la plantilla, el valor sugerido (si su
  // systemField coincide con algo conocido) para prellenar el formulario de
  // generación en el frontend — el usuario lo revisa/edita antes de generar.
  // Sin cédula (modo «llenar a mano») devuelve los datos del documento y de la
  // empresa llenos y los del guardia vacíos.
  async getAutofill(
    templateId: number,
    companyId: number,
    cedula: string | undefined,
    nombreGuardia: string,
  ) {
    const template = await this.getTemplate(templateId, companyId);

    let systemValues: Record<string, string>;
    try {
      systemValues = await this.buildAutoFillValues(
        companyId,
        cedula || '',
        nombreGuardia,
        template.ciudadFirma,
        template.datosContrato,
      );
    } catch (err) {
      this.handleUnexpectedError(err, 'cargar los datos del guardia');
    }

    // El grupo de cada dato (personal, laboral o contrato), para que «Generar documento» ponga cada
    // campo en su sección también cuando es un campo agregado a la ficha o un dato propio del contrato.
    const grupos = new Map<string, string>();
    try {
      for (const sf of await this.getSystemFields(companyId)) grupos.set(sf.code, sf.grupo);
    } catch {
      // Sin grupos el formulario los ordena por el nombre de la etiqueta, como antes.
    }

    return template.fields.map((f) => ({
      variableName: f.variableName,
      label: f.label,
      isRequired: f.isRequired,
      systemField: f.systemField,
      grupo: f.systemField
        ? (grupos.get(f.systemField) ??
          (f.systemField.startsWith(CONTRATO_PERSONALIZADO) ? 'CONTRATO' : null))
        : null,
      value: f.systemField ? systemValues[f.systemField] || '' : '',
    }));
  }

  // ==================== GENERAR CONTRATO (PDF) ====================

  async generateContract(
    dto: {
      templateId: number;
      cedula?: string;
      nombreGuardia: string;
      fieldValues?: Record<string, string>;
      guardarEn?: 'general' | 'guardia';
    },
    companyId: number,
    userId: number,
  ) {
    // Sin cédula = modo manual (documento para alguien fuera del padrón de
    // guardias). Lo único imprescindible es el nombre: es lo que identifica
    // el documento en el listado de Documentos Generados.
    const cedula = (dto.cedula || '').trim();
    const nombreGuardia = dto.nombreGuardia.trim();
    if (!nombreGuardia)
      throw new BadRequestException(
        'Escribe a nombre de quién se genera el documento.',
      );

    const template = await this.prisma.contractTemplate.findFirst({
      where: { id: dto.templateId, companyId },
      include: { fields: true },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    // Rellena SOLO con los campos que la plantilla realmente tiene
    // configurados (nunca lo que venga suelto en el body), recortando
    // espacios — evita que valores no declarados en ContractField se cuelen
    // en el documento y descarta espacios en blanco accidentales.
    const fieldValues: Record<string, string> = {};
    for (const f of template.fields) {
      fieldValues[f.variableName] = (dto.fieldValues?.[f.variableName] ?? '')
        .toString()
        .trim();
    }

    const missingRequired = template.fields.filter(
      (f) => f.isRequired && !fieldValues[f.variableName],
    );
    if (missingRequired.length > 0) {
      throw new BadRequestException(
        `Faltan campos requeridos: ${missingRequired.map((f) => f.label).join(', ')}`,
      );
    }

    try {
      const carpetaDestino = await this.carpetaDestino(companyId, cedula, dto.guardarEn);
      // Se baja de Drive sola si la copia local ya no esta (ver ensureDocxLocal).
      const docxBuffer = await this.ensureDocxLocal(template);
      const filledDocxBuffer = await fillDocxTemplate(docxBuffer, fieldValues);

      // Red de seguridad: si la plantilla tiene variables que no están en
      // ContractField (docx editado después de "Detectar variables", o
      // campos desconfigurados), fillDocxTemplate las deja tal cual —
      // mejor bloquear con un mensaje claro que entregar un PDF con
      // "[VARIABLE]" literal impreso en un documento legal.
      const sinReemplazar = await detectDocxVariables(filledDocxBuffer);
      if (sinReemplazar.length > 0) {
        throw new BadRequestException(
          `La plantilla tiene variable(s) sin configurar: ${sinReemplazar.map((v) => `[${v}]`).join(', ')}. Vuelve a "Detectar variables" en la plantilla y guárdala de nuevo.`,
        );
      }

      const pdfBuffer = await this.convertDocxToPdf(filledDocxBuffer);

      const pdfFileName = `${sanitizeForFilename(cedula || nombreGuardia)}_${Date.now()}.pdf`;
      fs.writeFileSync(path.join(CONTRACTS_DIR, pdfFileName), pdfBuffer);
      const generatedUrl = `/api/personal/contracts/file/${pdfFileName}`;

      // Copia permanente en Drive. El disco del servidor se recicla, así que
      // esta es la que de verdad guarda el documento entregado. Si falla, la
      // generación NO se cae: el PDF ya está hecho y servido desde disco, y
      // el fallo queda en el log del servidor para revisarlo.
      const nombreLegible = `${nombreGuardia || cedula} - ${template.name} - ${datosDeFecha().FECHA_INICIO}.pdf`;
      let driveFileId: string | null = null;
      let driveUrl: string | null = null;
      try {
        const carpeta = carpetaDestino;
        if (carpeta) {
          const subido = await this.driveService.uploadFile(
            carpeta,
            pdfBuffer,
            nombreLegible,
            'application/pdf',
          );
          driveFileId = subido.id;
          driveUrl = subido.url;
        } else {
          this.logger.warn(
            'RRHH_DOCUMENTOS no tiene carpeta de Drive configurada en código: el PDF quedó solo en disco.',
          );
        }
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        this.logger.error(
          `No se pudo subir a Drive el documento "${nombreLegible}"`,
          (err as Error)?.stack || String(err),
        );
      }

      return this.prisma.contract.create({
        data: {
          cedula,
          nombreGuardia,
          templateId: dto.templateId,
          fieldValues,
          status: 'READY',
          generatedUrl,
          driveFileId,
          driveUrl,
          companyId,
          createdBy: userId,
        },
        include: { template: { select: { id: true, name: true, type: true } } },
      });
    } catch (err) {
      if (err instanceof BadRequestException || err instanceof NotFoundException) {
        throw err;
      }
      this.handleUnexpectedError(err, 'generar el documento');
    }
  }

  getContractFilePath(fileName: string): string {
    return path.join(CONTRACTS_DIR, fileName);
  }

  // "Llenar a mano" no trae cédula, así que aunque pidan la carpeta del
  // guardia se usa la general. Con un guardia elegido, la carpeta es la que
  // el sync de Listado de Guardias ya vinculó a esa cédula.
  private async carpetaDestino(
    companyId: number,
    cedula: string,
    guardarEn?: 'general' | 'guardia',
  ): Promise<string | null> {
    if (guardarEn === 'guardia' && cedula) {
      const folder = await this.prisma.employeeDriveFolder.findFirst({
        where: { companyId, cedula, folderType: 'CUSTODIAS' },
      });
      if (!folder?.folderId) {
        throw new BadRequestException(
          'Este guardia no tiene carpeta en Drive. Sincroniza el Listado de Guardias, o guarda el documento en la carpeta general.',
        );
      }
      return folder.folderId;
    }
    return hardcodedFolderId('RRHH_DOCUMENTOS');
  }

  /**
   * Devuelve el .docx de la plantilla como buffer, bajandolo de Drive si la
   * copia local ya no esta (instancia reciclada, ver comentario de
   * TEMPLATES_DIR). Asi RRHH no tiene que volver a pulsar "Descargar de
   * Drive" cada vez que el servidor se reinicia, ni el flujo depende de que
   * el archivo lo haya bajado una maquina en particular.
   */
  private async ensureDocxLocal(template: {
    id: number;
    docxPath: string | null;
    driveUrl: string | null;
  }): Promise<Buffer> {
    // Disco primero y, si la instancia se reciclo, la copia permanente.
    if (template.docxPath) {
      const guardado = await readStoredFile(
        this.prisma,
        this.templateKey(template.docxPath),
        template.docxPath,
        DOCX_MIME,
      );
      if (guardado) return guardado;
    }
    if (!template.driveUrl) {
      throw new BadRequestException(
        'Esta plantilla no tiene un documento cargado en el servidor. Edita la plantilla y sube el archivo .docx o pega el enlace de Drive.',
      );
    }

    let buffer: Buffer;
    try {
      buffer = await downloadDocxFromDrive(template.driveUrl, {
        validarDocx: false,
      });
      buffer = await this.normalizarAWord(buffer);
    } catch (err: any) {
      throw new BadRequestException(
        `El documento de la plantilla no esta en el servidor y no se pudo recuperar de Drive: ${err.message}`,
      );
    }

    const filePath = await this.saveTemplateDocx(buffer);
    await this.prisma.contractTemplate.update({
      where: { id: template.id },
      data: { docxPath: filePath },
    });
    return buffer;
  }

  /**
   * Garantiza que el PDF ya generado exista en disco antes de servirlo. Si la
   * instancia que lo genero ya no esta, se rehace a partir de la plantilla y
   * de los fieldValues guardados en el Contract: el resultado es identico,
   * asi que el enlace de "Documentos Generados" nunca se rompe.
   * Devuelve null si ese archivo no corresponde a ningun contrato.
   */
  async ensureContractFile(fileName: string): Promise<string | null> {
    const filePath = path.join(CONTRACTS_DIR, fileName);
    if (fs.existsSync(filePath)) return filePath;

    const contract = await this.prisma.contract.findFirst({
      where: { generatedUrl: `/api/personal/contracts/file/${fileName}` },
      include: { template: true },
    });
    if (!contract?.template) return null;

    // 1) Drive primero: es el documento REAL que se entregó. Regenerarlo
    // daría uno distinto si la plantilla cambió desde entonces, y eso en un
    // documento firmado no es aceptable.
    if (contract.driveFileId) {
      try {
        const buffer = await this.driveService.downloadFileBuffer(
          contract.driveFileId,
        );
        fs.writeFileSync(filePath, buffer);
        return filePath;
      } catch (err) {
        this.logger.warn(
          `No se pudo recuperar de Drive el PDF ${fileName}, se regenerará: ${(err as Error)?.message}`,
        );
      }
    }

    // 2) Último recurso: rehacerlo con la plantilla y los datos guardados.
    try {
      const docxBuffer = await this.ensureDocxLocal(contract.template);
      const filled = await fillDocxTemplate(
        docxBuffer,
        (contract.fieldValues as Record<string, string>) || {},
      );
      const pdfBuffer = await this.convertDocxToPdf(filled);
      fs.writeFileSync(filePath, pdfBuffer);
      return filePath;
    } catch (err) {
      this.logger.error(
        `No se pudo regenerar el PDF ${fileName} del contrato ${contract.id}`,
        (err as Error)?.stack || String(err),
      );
      return null;
    }
  }

  private async convertDocxToPdf(docxBuffer: Buffer): Promise<Buffer> {
    const sofficePath = process.env.LIBREOFFICE_PATH || 'soffice';
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-contract-pdf-'));
    const docxPath = path.join(workDir, 'input.docx');
    const profileDir = path.join(workDir, 'profile');
    fs.writeFileSync(docxPath, docxBuffer);

    try {
      await execFileAsync(
        sofficePath,
        [
          '--headless',
          '--norestore',
          `-env:UserInstallation=file:///${profileDir.replace(/\\/g, '/')}`,
          '--convert-to',
          'pdf',
          '--outdir',
          workDir,
          docxPath,
        ],
        { timeout: 60000 },
      );

      const pdfPath = path.join(workDir, 'input.pdf');
      if (!fs.existsSync(pdfPath)) {
        throw new Error('LibreOffice no generó el PDF esperado');
      }
      return fs.readFileSync(pdfPath);
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  async getContracts(companyId: number) {
    const contratos = await this.prisma.contract.findMany({
      where: { companyId },
      include: { template: { select: { id: true, name: true, type: true } } },
      orderBy: { createdAt: 'desc' },
    });
    // Un documento antiguo se guardó con la clave interna de la persona («ID-…»): la cédula de verdad se lee del padrón
    // al mostrarlo (el documento ya generado no se toca).
    const datos = await datosPadronPorClave(this.prisma, companyId, contratos.map((c) => c.cedula));
    return contratos.map((c) => ({ ...c, cedulaReal: datos.get(c.cedula)?.cedulaReal ?? null }));
  }

  async updateContract(id: number, data: any, companyId: number) {
    const c = await this.prisma.contract.findFirst({
      where: { id, companyId },
    });
    if (!c) throw new NotFoundException('Contrato no encontrado');
    return this.prisma.contract.update({ where: { id }, data });
  }

  // Elimina un documento generado: la copia de Drive, el PDF en disco (solo
  // es caché) y la fila. Si Drive falla por algo distinto a "ya no existe",
  // NO se borra nada — así no queda un PDF huérfano en la carpeta del guardia
  // sin rastro en el sistema.
  async deleteContract(id: number, companyId: number) {
    const c = await this.prisma.contract.findFirst({
      where: { id, companyId },
    });
    if (!c) throw new NotFoundException('Contrato no encontrado');

    if (c.driveFileId) {
      try {
        await this.driveService.deleteFileById(c.driveFileId);
      } catch (err) {
        const status =
          (err as { code?: number; response?: { status?: number } })?.code ??
          (err as { response?: { status?: number } })?.response?.status;
        if (status !== 404) {
          this.logger.error(
            `No se pudo borrar de Drive el documento ${id}: ${(err as Error).message}`,
          );
          throw new ServiceUnavailableException(
            'No se pudo borrar el documento de Google Drive, así que no se eliminó. Inténtalo de nuevo en unos minutos.',
          );
        }
      }
    }

    const fileName = c.generatedUrl ? path.basename(c.generatedUrl) : '';
    if (/^[A-Za-z0-9_-]+\.pdf$/.test(fileName)) {
      try {
        fs.rmSync(path.join(CONTRACTS_DIR, fileName), { force: true });
      } catch (err) {
        this.logger.warn(
          `No se pudo borrar el PDF local ${fileName}: ${(err as Error).message}`,
        );
      }
    }

    await this.prisma.contract.delete({ where: { id } });
    return { success: true };
  }
}
