import { BadRequestException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { VertexChatClient } from '../../ai/vertex-chat.client';
import { personasParecidas } from '../../contratacion-publica/shared/personas-parecidas.util';
import { PersonalFieldDefinitionService } from '../services/personal-field-definition.service';
import { formatNombrePersona } from '../utils/nombre-persona.util';
import { PadronCoreService } from './padron-core.service';
import { MESES_VIGENCIA_ENTRENAMIENTO, hoyEcuadorDia, sumarMesesDia } from './padron.util';
import {
  CAMPOS_FIJOS_IMPORT, CAMPOS_NOMBRE_JUNTO, CLAVE_PERSONALIZADO, CORREO_VALIDO, CampoImport, ColumnaLeida,
  celdaATexto, emparejarColumnas, emparejarEntidad, enmascararMuestra, leerCedula, leerCsv, leerEstadoCivil, leerFecha,
  leerRespuestaFilas, leerRespuestaMapa, leerSexo, leerSiNo, leerTelefono, normalizar, repartirNombre,
} from './padron-importar.util';
import { DecisionFila, FilaHoja, FilaPersona, FilaSaltada, ajustarMapa, armarHoja } from './padron-importar-bloques.util';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_FILAS = 2000;
const MAX_COLUMNAS = 60;
const LOTE = 40;
/** Campos de la ficha que ya viajan en columnas propias: no se ofrecen como «campo personalizado». */
const CLAVES_PROPIAS = ['telefono', 'email', 'fecha_ingreso', 'puesto_formal', 'horario'];

export type AccionExiste = 'ACTUALIZAR_VACIOS' | 'ACTUALIZAR_TODO' | 'SALTAR';
export type EstadoFilaImport = 'NUEVO' | 'EXISTE' | 'DUPLICADO_ARCHIVO' | 'ERROR' | 'EXCLUIDA';

export interface FilaEntrada {
  /** Número propio de la fila en el borrador (no cambia aunque se excluyan otras). */
  n: number;
  /** Fila en la hoja del archivo, para que RRHH la encuentre. */
  fila: number;
  hoja: string;
  valores: Record<string, string>;
  incluir: boolean;
  accion?: AccionExiste;
}

export interface FilaRevisada extends FilaEntrada {
  estado: EstadoFilaImport;
  errores: { campo: string; mensaje: string }[];
  avisos: { campo?: string; mensaje: string }[];
  existe?: { id: number; nombre: string; cargo: string | null; activo: boolean; area: AreaLista };
  /** En qué lista queda con el cargo del archivo (o el de por defecto). */
  lista?: AreaLista;
  duplicadaDe?: number;
  /** Entidad del sistema que corresponde al texto de `valores.grupo`; null si no se encontró. */
  entidad?: string | null;
}

export interface HojaLeida {
  indice: number;
  nombre: string;
  encabezados: string[];
  /** Filas de personas (texto), con su número de fila en la hoja y el grupo (entidad) bajo el que venían. */
  filas: FilaPersona[];
  /** Filas que no se toman como personas (títulos, totales, notas), para que RRHH pueda rescatarlas. */
  saltadas: FilaSaltada[];
  grupos: string[];
  mapa: (string | null)[];
  usar: boolean;
}

type AreaLista = 'SEGURIDAD' | 'ADMINISTRATIVO';

interface ContextoRevision {
  hoy: string;
  /** Catálogo cargo → área, con el nombre normalizado como clave. */
  cargos: Map<string, { nombre: string; area: AreaLista }>;
  cargoDefecto: string | null;
  personalizados: Map<string, CampoImport>;
  /** Nombres de las entidades del sistema. */
  entidades: string[];
}

/** Área de un cargo según el catálogo; sin cargo o fuera del catálogo, SEGURIDAD. */
function areaDe(cargos: ContextoRevision['cargos'], cargo: string | null | undefined): AreaLista {
  return (cargo ? cargos.get(normalizar(cargo))?.area : undefined) ?? 'SEGURIDAD';
}

function anotarEntidad(actuales: string | null, nota: string | null, reemplazar: boolean): string | null {
  if (!nota) return actuales;
  if (!actuales?.trim()) return nota;
  const linea = /^Entidad: .*$/m;
  const previa = linea.test(actuales);
  if (previa && !reemplazar) return actuales;
  const nuevas = previa ? actuales.replace(linea, () => nota) : `${actuales}\n${nota}`;
  return nuevas.length > 500 ? actuales : nuevas;
}

/** Importar guardias desde un Excel o CSV: lee, empareja columnas (IA o por nombres), arma el borrador y crea las fichas en masa. No toca Drive. */
@Injectable()
export class PadronImportarService {
  private readonly logger = new Logger(PadronImportarService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly core: PadronCoreService,
    private readonly vertex: VertexChatClient,
    private readonly definiciones: PersonalFieldDefinitionService,
  ) {}

  private falla(err: unknown, que: string): never {
    if (err instanceof BadRequestException) throw err;
    this.logger.error(`${que}: ${(err as Error).message}`, (err as Error).stack);
    throw new InternalServerErrorException(`No se pudo ${que}. Inténtalo de nuevo.`);
  }

  // ───────────────────────────── Campos disponibles ─────────────────────────────

  /** Campos fijos + los personalizados de la ficha (Datos personales, Laborales y Entrenamientos). */
  async camposDisponibles(companyId: number): Promise<{ fijos: CampoImport[]; personalizados: CampoImport[] }> {
    const defs = await this.definiciones.findAll(companyId, 'GUARDIA');
    const personalizados: CampoImport[] = defs
      .filter((d) => !CLAVES_PROPIAS.includes(d.key))
      .map((d) => {
        const opciones = Array.isArray(d.options) ? (d.options as unknown[]).map(String) : undefined;
        const tipo: CampoImport['tipo'] = d.type === 'NUMBER' ? 'numero' : d.type === 'DATE' ? 'fecha' : d.type === 'BOOLEAN' ? 'sino' : d.type === 'LIST' ? 'lista' : 'texto';
        return { clave: `${CLAVE_PERSONALIZADO}${d.key}`, etiqueta: d.label, tipo, opciones, personalizado: true };
      });
    return { fijos: CAMPOS_FIJOS_IMPORT, personalizados };
  }

  // ───────────────────────────── Paso 1 y 2: leer y emparejar ─────────────────────────────

  async analizar(actor: { companyId: number; userId: number }, archivo: { buffer: Buffer; originalname: string } | undefined) {
    if (!archivo?.buffer?.length) throw new BadRequestException('Elige un archivo de Excel (.xlsx) o CSV.');
    if (archivo.buffer.length > MAX_BYTES) throw new BadRequestException('El archivo pesa más de 5 MB. Divídelo en partes.');
    const nombre = archivo.originalname || 'archivo';
    const ext = nombre.toLowerCase().split('.').pop() ?? '';
    if (ext === 'xls') throw new BadRequestException('Ese formato es muy antiguo. Ábrelo en Excel y guárdalo como .xlsx.');
    if (!['xlsx', 'xlsm', 'csv', 'txt'].includes(ext)) throw new BadRequestException('Solo se aceptan archivos .xlsx o .csv.');

    try {
      const matrices = ext === 'csv' || ext === 'txt' ? this.hojasDeCsv(archivo.buffer) : await this.hojasDeExcel(archivo.buffer);
      const campos = await this.camposDisponibles(actor.companyId);
      const conIA = this.vertex.estaConfigurado();
      const hojas: HojaLeida[] = [];
      let total = 0;
      for (const [indice, m] of matrices.entries()) {
        let armada = armarHoja(m.filas, campos.personalizados);
        // Las filas que pueden ser persona o título de grupo se le preguntan a la IA; sin respuesta quedan como las dejaron las reglas.
        if (conIA && armada.dudosas.length && indice < 6) {
          const decisiones = await this.filasConIA(actor, m.nombre, armada.dudosas);
          if (decisiones.size) armada = armarHoja(m.filas, campos.personalizados, decisiones);
        }
        if (armada.filas.length === 0) continue;
        total += armada.filas.length;
        const columnas: ColumnaLeida[] = armada.encabezados.map((e, c) => ({
          indice: c,
          encabezado: /^Columna \d+$/.test(e) ? '' : e,
          muestras: armada.filas.slice(0, 15).map((f) => f.celdas[c]).filter((x) => x.trim() !== ''),
        }));
        const mapa = ajustarMapa(emparejarColumnas(columnas, campos.personalizados), armada.encabezados, armada.filas);
        hojas.push({ indice, nombre: m.nombre, encabezados: armada.encabezados, filas: armada.filas, saltadas: armada.saltadas, grupos: armada.grupos, mapa, usar: false });
      }
      if (hojas.length === 0) throw new BadRequestException('No se encontraron filas con personas en el archivo.');
      if (total > MAX_FILAS) throw new BadRequestException(`El archivo tiene más de ${MAX_FILAS} personas, que es el máximo. Divídelo en partes.`);

      // La IA identifica las columnas; si no está disponible o falla, queda el emparejamiento por nombres y por la forma del dato.
      const validos = new Set<string>([...CAMPOS_FIJOS_IMPORT, ...CAMPOS_NOMBRE_JUNTO, ...campos.personalizados].map((c) => c.clave));
      let usadaIA = false;
      let ia: 'no-disponible' | 'usada' | 'fallo' = 'no-disponible';
      if (conIA) {
        ia = 'fallo';
        for (const h of hojas.slice(0, 6)) {
          const mapaIA = await this.mapaConIA(actor, h, campos, validos);
          if (mapaIA) {
            h.mapa = this.combinarMapas(mapaIA, h.mapa);
            usadaIA = true;
          }
        }
        if (usadaIA) ia = 'usada';
      }
      for (const h of hojas) {
        const m = new Set(h.mapa.filter(Boolean));
        h.usar = m.has('cedula') || m.has('apellidos') || m.has('nombres') || m.has('apellidosNombres') || m.has('nombresApellidos');
      }
      return {
        archivo: nombre,
        hojas,
        campos: { fijos: campos.fijos, nombreJunto: CAMPOS_NOMBRE_JUNTO, personalizados: campos.personalizados },
        ia,
        usadaIA,
      };
    } catch (err) {
      return this.falla(err, 'leer el archivo');
    }
  }

  /** Filas dudosas (una sola cosa escrita): ¿nombre de persona, título de grupo u otra cosa? Solo viaja ese texto, con las cifras ocultas. */
  private async filasConIA(
    actor: { companyId: number; userId: number },
    hoja: string,
    dudosas: { fila: number; texto: string }[],
  ): Promise<Map<number, DecisionFila>> {
    const sistema = [
      'Ayudas a Recursos Humanos de una empresa de seguridad en Ecuador a leer una lista de guardias en Excel.',
      'Te paso filas que tienen una sola cosa escrita. Di para cada una si es el nombre de una persona ("persona"), el título de un grupo de guardias',
      'como una entidad, cliente o lugar de trabajo ("grupo"), o una nota, firma o total ("nota").',
      'Responde SOLO con JSON: {"filas": {"12": "grupo", "15": "persona"}} con el número de fila como clave.',
    ].join('\n');
    const mensaje = JSON.stringify({ hoja, filas: dudosas.slice(0, 40).map((d) => ({ fila: d.fila, texto: enmascararMuestra(d.texto).slice(0, 60) })) });
    try {
      const r = await this.vertex.sendChat(sistema, [], mensaje, {
        nivel: 'ligero',
        maxOutputTokens: 900,
        registro: {
          agenteClave: 'rrhh-importar-guardias',
          agenteNombre: 'Importador de guardias desde Excel',
          area: 'RRHH',
          accion: 'Revisando filas dudosas de un Excel',
          companyId: actor.companyId,
          userId: actor.userId,
        },
      });
      return leerRespuestaFilas(r.reply, new Set(dudosas.map((d) => d.fila)));
    } catch (err) {
      this.logger.warn(`Importar guardias: la IA no pudo revisar las filas dudosas (${(err as Error).message}); quedan las reglas.`);
      return new Map();
    }
  }

  private async hojasDeExcel(buffer: Buffer): Promise<{ nombre: string; filas: FilaHoja[] }[]> {
    // exceljs se carga al usarlo: pesa y solo lo necesita esta pantalla.
    const ExcelJS = (await import('exceljs')).default;
    const libro = new ExcelJS.Workbook();
    try {
      await libro.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new BadRequestException('No se pudo abrir el archivo. Comprueba que sea un .xlsx válido y sin contraseña.');
    }
    const salida: { nombre: string; filas: FilaHoja[] }[] = [];
    libro.eachSheet((ws) => {
      if (ws.state && ws.state !== 'visible') return;
      const filas: FilaHoja[] = [];
      const maxFila = Math.min(ws.rowCount, MAX_FILAS * 2);
      const maxCol = Math.min(ws.columnCount, MAX_COLUMNAS);
      for (let r = 1; r <= maxFila; r++) {
        const fila = ws.getRow(r);
        const celdas: string[] = [];
        let combinada = false;
        for (let c = 1; c <= maxCol; c++) {
          const celda = fila.getCell(c);
          // Una celda combinada a lo ancho repetiría el texto en cada columna: solo cuenta la primera.
          // (Combinada hacia abajo, como una entidad para varios guardias, sí se repite en cada fila.)
          if (celda.isMerged && Number(celda.master.col) !== Number(celda.col)) { combinada = true; celdas.push(''); continue; }
          celdas.push(celdaATexto(celda.value));
        }
        if (celdas.some((c) => c !== '')) filas.push({ fila: r, celdas, combinada });
      }
      salida.push({ nombre: ws.name, filas });
    });
    return salida;
  }

  private hojasDeCsv(buffer: Buffer): { nombre: string; filas: FilaHoja[] }[] {
    let texto = buffer.toString('utf8');
    if (texto.includes('\uFFFD')) texto = buffer.toString('latin1');
    const filas = leerCsv(texto)
      .map((f, i) => ({ fila: i + 1, celdas: f.slice(0, MAX_COLUMNAS) }))
      .filter((f) => f.celdas.some((c) => c !== ''));
    return [{ nombre: 'Archivo CSV', filas }];
  }

  private combinarMapas(ia: (string | null)[], heuristico: (string | null)[]): (string | null)[] {
    const res = ia.map((c, i) => c ?? heuristico[i] ?? null);
    const vistos = new Set<string>();
    return res.map((c) => {
      if (!c) return null;
      const repetible = c === 'apellidos' || c === 'nombres';
      if (!repetible && vistos.has(c)) return null;
      vistos.add(c);
      return c;
    });
  }

  private async mapaConIA(
    actor: { companyId: number; userId: number },
    hoja: HojaLeida,
    campos: { fijos: CampoImport[]; personalizados: CampoImport[] },
    validos: Set<string>,
  ): Promise<(string | null)[] | null> {
    const lista = [...CAMPOS_FIJOS_IMPORT, ...CAMPOS_NOMBRE_JUNTO, ...campos.personalizados].map((c) => `- ${c.clave}: ${c.etiqueta}`).join('\n');
    const sistema = [
      'Ayudas a Recursos Humanos de una empresa de seguridad en Ecuador a importar una lista de guardias desde un Excel.',
      'Te paso los encabezados de una hoja y unas filas de ejemplo (las cifras largas están ocultas con 9). Di a qué campo corresponde cada columna.',
      'Campos permitidos (usa exactamente la clave):',
      lista,
      'Reglas: cada campo se usa en una sola columna, salvo apellidos y nombres que pueden venir en varias. Si una columna trae apellidos y nombres juntos usa apellidosNombres (apellidos primero) o nombresApellidos (nombres primero) según el encabezado.',
      'Las columnas de vencimiento o estado calculado (por ejemplo «Vence» o «Estado») no corresponden a ningún campo: null.',
      'Responde SOLO con JSON: {"mapa": {"0": "cedula", "1": null, ...}} con el número de columna como clave.',
    ].join('\n');
    const ejemplo = hoja.filas.slice(0, 4).map((f) => f.celdas.map((c) => enmascararMuestra(c).slice(0, 40)));
    const mensaje = JSON.stringify({ hoja: hoja.nombre, encabezados: hoja.encabezados.map((e, i) => ({ columna: i, encabezado: e })), ejemplo });
    try {
      const r = await this.vertex.sendChat(sistema, [], mensaje, {
        nivel: 'ligero',
        maxOutputTokens: 900,
        registro: {
          agenteClave: 'rrhh-importar-guardias',
          agenteNombre: 'Importador de guardias desde Excel',
          area: 'RRHH',
          accion: 'Identificando las columnas de un Excel',
          companyId: actor.companyId,
          userId: actor.userId,
        },
      });
      return leerRespuestaMapa(r.reply, hoja.encabezados.length, validos);
    } catch (err) {
      this.logger.warn(`Importar guardias: la IA no pudo emparejar las columnas (${(err as Error).message}); se usa el emparejamiento por nombres.`);
      return null;
    }
  }

  // ───────────────────────────── Paso 3: borrador ─────────────────────────────

  /** Arma el borrador a partir de las hojas elegidas y su emparejamiento de columnas. */
  async borrador(
    actor: { companyId: number; userId: number },
    hojas: { nombre: string; mapa: (string | null)[]; filas: FilaPersona[] }[],
  ): Promise<{ filas: FilaRevisada[]; entidades: string[] }> {
    if (!Array.isArray(hojas) || hojas.length === 0) throw new BadRequestException('Elige al menos una hoja para importar.');
    const entrada: FilaEntrada[] = [];
    let n = 1;
    for (const h of hojas) {
      if (!Array.isArray(h.mapa) || !Array.isArray(h.filas)) continue;
      for (const f of h.filas) {
        const v: Record<string, string> = {};
        const sueltos: Record<string, string[]> = {};
        h.mapa.forEach((campo, c) => {
          const texto = String(f.celdas?.[c] ?? '').trim();
          if (!campo || texto === '') return;
          if (campo === 'apellidos' || campo === 'nombres') (sueltos[campo] ??= []).push(texto);
          else if (campo === 'apellidosNombres' || campo === 'nombresApellidos') {
            const r = repartirNombre(texto, campo === 'apellidosNombres');
            if (!v.apellidos) v.apellidos = r.apellidos;
            if (!v.nombres) v.nombres = r.nombres;
          } else if (!(campo in v)) v[campo] = texto;
        });
        if (sueltos.apellidos) v.apellidos = sueltos.apellidos.join(' ');
        if (sueltos.nombres) v.nombres = sueltos.nombres.join(' ');
        if (Object.keys(v).length === 0) continue;
        // Una columna de entidad del propio archivo manda sobre el título del bloque.
        const grupo = v.grupo || String(f.grupo ?? '').trim();
        if (grupo) v.grupo = grupo;
        entrada.push({ n: n++, fila: f.fila, hoja: h.nombre, valores: v, incluir: true, accion: 'ACTUALIZAR_VACIOS' });
      }
    }
    if (entrada.length > MAX_FILAS) throw new BadRequestException(`Son ${entrada.length} filas y el máximo es ${MAX_FILAS}. Divídelo en partes.`);
    return { filas: await this.revisar(actor, entrada), entidades: await this.entidades(actor.companyId) };
  }

  // ───────────────────────────── Revisión (errores, duplicados, existentes) ─────────────────────────────

  /** El catálogo de entidades (Contratación Pública) más las de RRHH que aún no están enlazadas. Solo lee. */
  private async entidades(companyId: number): Promise<string[]> {
    const filas = await this.prisma.$queryRaw<{ nombre: string }[]>`
      SELECT c."nombre" FROM "CPEntidadPublica" c WHERE c."companyId" = ${companyId} AND c."archivada" = false
        -- sin las que solo tienen órdenes terminadas (ver entidad-historica.util): no estorban al emparejar
        AND (NOT EXISTS (SELECT 1 FROM "CPContrato" k WHERE k."entidadId" = c."id")
             OR EXISTS (SELECT 1 FROM "CPContrato" k WHERE k."entidadId" = c."id" AND k."estado" <> 'FINALIZADO'))
      UNION
      SELECT "nombre" FROM "Entidad" WHERE "companyId" = ${companyId} AND "activo" = true AND "cpEntidadId" IS NULL`;
    return filas.map((f) => f.nombre).sort((a, b) => a.localeCompare(b, 'es'));
  }

  private async contexto(companyId: number): Promise<ContextoRevision> {
    const cargos = await this.core.listarCargos(companyId, true);
    const campos = await this.camposDisponibles(companyId);
    return {
      hoy: hoyEcuadorDia(),
      cargos: new Map(cargos.map((c) => [normalizar(c.nombre), { nombre: c.nombre, area: c.area === 'ADMINISTRATIVO' ? 'ADMINISTRATIVO' : 'SEGURIDAD' }])),
      cargoDefecto: cargos.find((c) => c.area === 'SEGURIDAD' && normalizar(c.nombre) === 'guardia')?.nombre ?? null,
      personalizados: new Map(campos.personalizados.map((c) => [c.clave, c])),
      entidades: await this.entidades(companyId),
    };
  }

  /** Normaliza cada celda y anota sus errores y avisos. No consulta la base. */
  private revisarCeldas(f: FilaEntrada, ctx: ContextoRevision): Pick<FilaRevisada, 'valores' | 'errores' | 'avisos'> {
    const errores: FilaRevisada['errores'] = [];
    const avisos: FilaRevisada['avisos'] = [];
    const v: Record<string, string> = {};
    const crudo = f.valores ?? {};
    const err = (campo: string, mensaje: string) => errores.push({ campo, mensaje });
    const avi = (campo: string, mensaje: string) => avisos.push({ campo, mensaje });
    const txt = (k: string) => String(crudo[k] ?? '').replace(/\s+/g, ' ').trim();

    // Cédula
    const ced = leerCedula(crudo.cedula);
    v.cedula = ced.valor;
    if (!ced.valor) err('cedula', 'Falta la cédula.');
    else if (ced.error) err('cedula', ced.error);
    if (ced.aviso) avi('cedula', ced.aviso);

    // Nombre
    for (const [k, et] of [['apellidos', 'los apellidos'], ['nombres', 'los nombres']] as const) {
      v[k] = txt(k);
      if (!v[k]) err(k, `Faltan ${et}.`);
      else if (!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(v[k])) err(k, `${k === 'apellidos' ? 'Los apellidos' : 'Los nombres'} no parecen un nombre.`);
    }

    // Contacto
    const tel = leerTelefono(crudo.telefono);
    v.telefono = tel.valor;
    if (tel.error) err('telefono', tel.error);
    const correo = txt('correo').toLowerCase();
    v.correo = correo;
    if (correo && !CORREO_VALIDO.test(correo)) err('correo', 'El correo no es válido.');

    // Cargo (vacío = Guardia al crear)
    const cargo = txt('cargo');
    v.cargo = '';
    if (cargo) {
      const n = normalizar(cargo);
      let hallado = ctx.cargos.get(n)?.nombre;
      if (!hallado) {
        // «Guardia de seguridad», «Guardias»… se leen como el cargo de seguridad del catálogo que empieza igual.
        const candidato = [...ctx.cargos.entries()].find(([k, c]) => c.area === 'SEGURIDAD' && (n.startsWith(`${k} `) || n === `${k}s` || n.startsWith(`${k}s `)));
        hallado = candidato?.[1].nombre;
      }
      if (hallado) v.cargo = hallado;
      else { v.cargo = cargo; err('cargo', `El cargo «${cargo}» no está en el catálogo. Corrígelo o créalo en Configuración → Cargos y áreas.`); }
    }

    // Fechas
    const fecha = (k: string, et: string, min: string, max: string, futuraAviso: boolean) => {
      const t = txt(k);
      v[k] = '';
      if (!t) return;
      const r = leerFecha(t, ctx.hoy);
      if (r.ilegible || !r.iso) { v[k] = t; err(k, `Fecha ilegible en «${et}»: «${t}». Escríbela como día/mes/año.`); return; }
      v[k] = r.iso;
      if (r.iso < min || r.iso > max) err(k, `«${et}»: la fecha ${r.iso.split('-').reverse().join('/')} está fuera de rango.`);
      else if (futuraAviso && r.iso > ctx.hoy) avi(k, `«${et}» es una fecha futura.`);
      if (r.aviso) avi(k, r.aviso);
    };
    fecha('fechaIngreso', 'Fecha de ingreso', '1950-01-01', '2100-12-31', false);
    fecha('ultimoEntrenamiento', 'Reentrenamiento', '2000-01-01', '2100-12-31', true);
    fecha('nivelIFecha', 'Nivel I: fecha', '2000-01-01', '2100-12-31', true);
    fecha('nivelIIFecha', 'Nivel II: fecha', '2000-01-01', '2100-12-31', true);

    // Sí / No (los niveles aceptan una fecha en la misma celda: significa «hecho» y esa fecha)
    const sino = (k: string, et: string, aceptaFecha: boolean) => {
      const t = txt(k);
      v[k] = '';
      if (!t) return;
      const r = leerSiNo(t);
      if (r === 'ambiguo') {
        if (aceptaFecha) {
          const fd = leerFecha(t, ctx.hoy);
          if (fd.iso && !fd.ilegible) {
            v[k] = 'Sí';
            if (!v[`${k}Fecha`]) v[`${k}Fecha`] = fd.iso;
            return;
          }
        }
        v[k] = t;
        err(k, `Sí/No ambiguo en «${et}»: «${t}». Escribe Sí o No.`);
      } else v[k] = r === true ? 'Sí' : r === false ? 'No' : '';
    };
    sino('bachiller', 'Bachiller', false);
    sino('nivelI', 'Nivel I', true);
    sino('nivelII', 'Nivel II', true);
    for (const [k, f2, et] of [['nivelI', 'nivelIFecha', 'Nivel I'], ['nivelII', 'nivelIIFecha', 'Nivel II']] as const) {
      if (v[f2] && !v[k]) v[k] = 'Sí';
      if (v[f2] && v[k] === 'No') avi(k, `${et}: trae fecha pero dice «No».`);
    }

    // Listas cerradas
    const sexo = leerSexo(crudo.sexo);
    v.sexo = sexo === null ? '' : sexo === 'ambiguo' ? txt('sexo') : sexo;
    if (sexo === 'ambiguo') err('sexo', `Sexo no reconocido: «${txt('sexo')}». Usa Masculino o Femenino.`);
    const civil = leerEstadoCivil(crudo.estadoCivil);
    v.estadoCivil = civil === null ? '' : civil === 'ambiguo' ? txt('estadoCivil') : civil;
    if (civil === 'ambiguo') err('estadoCivil', `Estado civil no reconocido: «${txt('estadoCivil')}».`);
    v.lugarResidencia = txt('lugarResidencia').slice(0, 120);
    v.grupo = txt('grupo').slice(0, 120);

    // Campos personalizados de la ficha
    for (const [clave, def] of ctx.personalizados) {
      const t = txt(clave);
      v[clave] = '';
      if (!t) continue;
      if (def.tipo === 'fecha') {
        const r = leerFecha(t, ctx.hoy);
        if (r.ilegible || !r.iso) { v[clave] = t; err(clave, `Fecha ilegible en «${def.etiqueta}»: «${t}».`); } else { v[clave] = r.iso; if (r.aviso) avi(clave, r.aviso); }
      } else if (def.tipo === 'sino') {
        const r = leerSiNo(t);
        if (r === 'ambiguo') { v[clave] = t; err(clave, `Sí/No ambiguo en «${def.etiqueta}»: «${t}».`); } else v[clave] = r === true ? 'Sí' : r === false ? 'No' : '';
      } else if (def.tipo === 'numero') {
        const num = Number(t.replace(/\s/g, '').replace(',', '.'));
        if (!Number.isFinite(num)) { v[clave] = t; err(clave, `«${def.etiqueta}» debe ser un número.`); } else v[clave] = String(num);
      } else if (def.tipo === 'lista') {
        const op = (def.opciones ?? []).find((o) => normalizar(o) === normalizar(t));
        if (op) v[clave] = op;
        else { v[clave] = t; err(clave, `«${t}» no está en las opciones de «${def.etiqueta}»${def.opciones?.length ? ` (${def.opciones.join(', ')})` : ''}.`); }
      } else v[clave] = t.slice(0, 300);
    }
    return { valores: v, errores, avisos };
  }

  /** Revisa todas las filas del borrador: celdas, duplicados dentro del archivo y personas que ya existen. */
  async revisar(actor: { companyId: number }, filas: FilaEntrada[]): Promise<FilaRevisada[]> {
    if (!Array.isArray(filas)) throw new BadRequestException('No hay filas para revisar.');
    if (filas.length > MAX_FILAS) throw new BadRequestException(`Son ${filas.length} filas y el máximo es ${MAX_FILAS}.`);
    try {
      const ctx = await this.contexto(actor.companyId);
      const revisadas: FilaRevisada[] = filas.map((f) => {
        const r = this.revisarCeldas(f, ctx);
        const entidad = r.valores.grupo ? emparejarEntidad(r.valores.grupo, ctx.entidades) : null;
        return { ...f, incluir: f.incluir !== false, accion: f.accion ?? 'ACTUALIZAR_VACIOS', ...r, entidad, estado: 'NUEVO' as EstadoFilaImport };
      });
      // Cédulas ya en el sistema (por cédula o por la clave con la que RRHH conoce a la persona).
      const cedulas = [...new Set(revisadas.filter((r) => r.valores.cedula && !r.errores.some((e) => e.campo === 'cedula')).map((r) => r.valores.cedula))];
      const existentes = cedulas.length
        ? await this.prisma.$queryRaw<{ id: number; nombre: string; cargo: string | null; activo: boolean; cedula: string | null; claveRrhh: string | null; areaOrg: string | null }[]>`
            SELECT "id", "nombre", "cargo", "activo", "cedula", "claveRrhh", "areaOrg" FROM "OpGuardia"
             WHERE "companyId" = ${actor.companyId} AND ("cedula" = ANY(${cedulas}::text[]) OR "claveRrhh" = ANY(${cedulas}::text[]))`
        : [];
      const porCedula = new Map<string, (typeof existentes)[number]>();
      for (const e of existentes) {
        if (e.cedula) porCedula.set(e.cedula, e);
        if (e.claveRrhh) porCedula.set(e.claveRrhh, e);
      }
      const nombres = await this.prisma.$queryRaw<{ nombre: string; cedula: string | null }[]>`SELECT "nombre", "cedula" FROM "OpGuardia" WHERE "companyId" = ${actor.companyId}`;
      const primera = new Map<string, number>();
      for (const r of revisadas) {
        const sinCedulaValida = r.errores.some((e) => e.campo === 'cedula') || !r.valores.cedula;
        r.lista = areaDe(ctx.cargos, r.valores.cargo || ctx.cargoDefecto);
        if (!r.incluir) { r.estado = 'EXCLUIDA'; continue; }
        // Una persona que YA está en el sistema no necesita nombre en el archivo (p. ej. una lista de solo cédula + Nivel I): no se bloquea por eso.
        if (!sinCedulaValida && porCedula.has(r.valores.cedula) && r.errores.length && r.errores.every((e) => (e.campo === 'apellidos' || e.campo === 'nombres') && /^Faltan /.test(e.mensaje))) r.errores = [];
        if (r.errores.length) { r.estado = 'ERROR'; continue; }
        if (!sinCedulaValida && primera.has(r.valores.cedula)) {
          r.estado = 'DUPLICADO_ARCHIVO';
          r.duplicadaDe = primera.get(r.valores.cedula);
          continue;
        }
        primera.set(r.valores.cedula, r.n);
        const ya = porCedula.get(r.valores.cedula);
        if (ya) {
          r.estado = 'EXISTE';
          r.existe = { id: ya.id, nombre: ya.nombre, cargo: ya.cargo, activo: ya.activo, area: ya.areaOrg === 'ADMINISTRATIVO' ? 'ADMINISTRATIVO' : 'SEGURIDAD' };
          if (!ya.activo) r.avisos.push({ mensaje: 'Esta persona figura como fuera (ya salió).' });
        } else {
          const nombre = formatNombrePersona(r.valores.apellidos, r.valores.nombres);
          const parecida = personasParecidas(nombre, nombres)[0];
          if (!r.valores.fechaIngreso) r.avisos.push({ campo: 'fechaIngreso', mensaje: 'Falta la fecha de ingreso: la ficha se crea sin ella; complétala después en la ficha.' });
          if (parecida) r.avisos.push({ campo: 'apellidos', mensaje: `Se parece a «${parecida.nombre}», que ya está en el listado${parecida.cedula ? ` con la cédula ${parecida.cedula}` : ' sin cédula'}.` });
        }
      }
      return revisadas;
    } catch (err) {
      return this.falla(err, 'revisar el borrador');
    }
  }

  // ───────────────────────────── Paso 4: crear las fichas ─────────────────────────────

  async crear(actor: { companyId: number; userId: number }, filas: FilaEntrada[]) {
    const revisadas = await this.revisar(actor, filas);
    const ctx = await this.contexto(actor.companyId);

    type Detalle = { n: number; fila: number; hoja: string; nombre: string; mensaje: string };
    const resumen = {
      creadas: 0,
      actualizadas: 0,
      sinCambios: 0,
      saltadas: 0,
      excluidas: 0,
      conErrores: [] as Detalle[],
      fallidas: [] as Detalle[],
    };
    const nombreDe = (r: FilaRevisada) => formatNombrePersona(r.valores.apellidos, r.valores.nombres) || r.valores.cedula || `Fila ${r.fila}`;
    const trabajo: FilaRevisada[] = [];
    for (const r of revisadas) {
      if (r.estado === 'EXCLUIDA') resumen.excluidas++;
      else if (r.estado === 'ERROR') resumen.conErrores.push({ n: r.n, fila: r.fila, hoja: r.hoja, nombre: nombreDe(r), mensaje: r.errores[0]?.mensaje ?? 'Tiene errores.' });
      else if (r.estado === 'DUPLICADO_ARCHIVO') resumen.saltadas++;
      else if (r.estado === 'EXISTE' && r.accion === 'SALTAR') resumen.saltadas++;
      else trabajo.push(r);
    }

    type Res = 'creada' | 'actualizada' | 'sinCambios';
    const aplicar = async (lote: FilaRevisada[]): Promise<Res[]> => {
      const resultados: Res[] = [];
      await this.prisma.$transaction(async (tx) => {
        for (const r of lote) resultados.push(await this.guardarFila(tx as unknown as PrismaService, actor, r, ctx));
      }, { timeout: 60_000 });
      return resultados;
    };
    const contar = (res: Res[]) => {
      for (const x of res) {
        if (x === 'creada') resumen.creadas++;
        else if (x === 'actualizada') resumen.actualizadas++;
        else resumen.sinCambios++;
      }
    };

    for (let i = 0; i < trabajo.length; i += LOTE) {
      const lote = trabajo.slice(i, i + LOTE);
      try {
        contar(await aplicar(lote));
      } catch (errLote) {
        // Un lote que falla se deshace completo; se reintenta fila por fila para que solo queden fuera las que de verdad fallan.
        this.logger.warn(`Importar guardias: falló un lote (${(errLote as Error).message}); se reintenta fila por fila.`);
        for (const r of lote) {
          try {
            contar(await aplicar([r]));
          } catch (errFila) {
            this.logger.warn(`Importar guardias: fila ${r.fila} de «${r.hoja}»: ${(errFila as Error).message}`);
            const repetida = /OpGuardia_company_(cedula|clave)_idx|23505/.test(String((errFila as Error).message));
            resumen.fallidas.push({ n: r.n, fila: r.fila, hoja: r.hoja, nombre: nombreDe(r), mensaje: repetida ? 'Esa cédula ya existe en el sistema.' : 'No se pudo guardar esta fila.' });
          }
        }
      }
    }
    return resumen;
  }

  /** Crea o actualiza a UNA persona dentro de la transacción del lote. Nunca toca Drive. */
  private async guardarFila(
    tx: PrismaService,
    actor: { companyId: number; userId: number },
    r: FilaRevisada,
    ctx: ContextoRevision,
  ): Promise<'creada' | 'actualizada' | 'sinCambios'> {
    const v = r.valores;
    const nombre = formatNombrePersona(v.apellidos, v.nombres);
    const lo = (k: string): boolean | null => (v[k] === 'Sí' ? true : v[k] === 'No' ? false : null);
    const dia = (k: string): string | null => (v[k] ? v[k] : null);
    const camposFicha: Record<string, string> = {};
    for (const k of Object.keys(v)) {
      if (!k.startsWith(CLAVE_PERSONALIZADO) || !v[k]) continue;
      const def = k.slice(CLAVE_PERSONALIZADO.length);
      camposFicha[def] = v[k] === 'Sí' ? 'true' : v[k] === 'No' ? 'false' : v[k];
    }
    const telFicha: Record<string, string> = v.telefono ? { telefono: v.telefono } : {};
    const mailFicha: Record<string, string> = v.correo ? { email: v.correo } : {};
    const ingresoFicha: Record<string, string> = v.fechaIngreso ? { fecha_ingreso: v.fechaIngreso } : {};
    // La entidad queda anotada en la ficha: no hay un campo directo del guardia (la del listado sale de su puesto en un contrato).
    const nota = v.grupo ? `Entidad: ${r.entidad ?? v.grupo}` : null;

    if (r.estado === 'NUEVO') {
      const cargo = v.cargo || ctx.cargoDefecto;
      const vence = v.ultimoEntrenamiento ? sumarMesesDia(v.ultimoEntrenamiento, MESES_VIGENCIA_ENTRENAMIENTO) : null;
      const fila = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "OpGuardia" ("companyId", "cedula", "claveRrhh", "nombre", "telefono", "correo", "fechaIngreso", "origen", "creadoPor", "cargo", "areaOrg",
                                 "sexo", "estadoCivil", "lugarResidencia", "ultimoEntrenamiento", "entrenamientoVence", "nivelI", "nivelII", "bachiller", "nivelIFecha", "nivelIIFecha", "notas")
        VALUES (${actor.companyId}, ${v.cedula}, ${v.cedula}, ${nombre}, ${v.telefono || null}, ${v.correo || null}, ${dia('fechaIngreso')}::date, 'IMPORTADO', ${actor.userId}, ${cargo}, ${areaDe(ctx.cargos, cargo)},
                ${v.sexo || null}, ${v.estadoCivil || null}, ${v.lugarResidencia || null}, ${dia('ultimoEntrenamiento')}::date, ${vence}::date, ${lo('nivelI')}, ${lo('nivelII')}, ${lo('bachiller')}, ${dia('nivelIFecha')}::date, ${dia('nivelIIFecha')}::date, ${nota})
        RETURNING "id"`;
      await tx.$executeRaw`
        INSERT INTO "PersonaPeriodoLaboral" ("companyId", "personaId", "fechaIngreso", "cargo") VALUES (${actor.companyId}, ${fila[0].id}, ${dia('fechaIngreso')}::date, ${cargo})`;
      await tx.guardiaFichaPersonal.upsert({
        where: { companyId_cedula: { companyId: actor.companyId, cedula: v.cedula } },
        create: { companyId: actor.companyId, cedula: v.cedula, camposPersonalizados: { ...camposFicha, apellidos: v.apellidos, nombres: v.nombres, ...telFicha, ...mailFicha, ...ingresoFicha } },
        update: {},
      });
      if (v.correo) {
        await tx.guardiaContacto.upsert({
          where: { companyId_cedula: { companyId: actor.companyId, cedula: v.cedula } },
          create: { companyId: actor.companyId, cedula: v.cedula, email: v.correo },
          update: { email: v.correo },
        });
      }
      return 'creada';
    }

    // Ya existe: se completa lo vacío o se pisa con lo del archivo (nunca se borra un dato por una celda vacía).
    const todo = r.accion === 'ACTUALIZAR_TODO';
    const actual = (await tx.$queryRaw<Record<string, unknown>[]>`
      SELECT "id", "nombre", "cedula", "claveRrhh", "telefono", "correo", "cargo", "areaOrg", "sexo", "estadoCivil", "lugarResidencia", "nivelI", "nivelII", "bachiller", "notas",
             to_char("fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso", to_char("ultimoEntrenamiento", 'YYYY-MM-DD') AS "ultimoEntrenamiento",
             to_char("entrenamientoVence", 'YYYY-MM-DD') AS "entrenamientoVence", to_char("nivelIFecha", 'YYYY-MM-DD') AS "nivelIFecha", to_char("nivelIIFecha", 'YYYY-MM-DD') AS "nivelIIFecha"
        FROM "OpGuardia" WHERE "id" = ${r.existe!.id} AND "companyId" = ${actor.companyId} FOR UPDATE`)[0];
    if (!actual) throw new Error('La persona ya no existe.');
    const clave = (actual.claveRrhh as string | null) ?? (actual.cedula as string | null) ?? v.cedula;

    let cambios = 0;
    const decide = <T>(actualV: T | null, nuevo: T | null): T | null => {
      if (nuevo === null || nuevo === '') return actualV;
      const hayActual = actualV !== null && actualV !== undefined && actualV !== '';
      if (hayActual && !todo) return actualV;
      if (hayActual && actualV === nuevo) return actualV;
      cambios++;
      return nuevo;
    };
    const finalNombre = todo && v.apellidos && v.nombres ? decide(actual.nombre as string, nombre) : (actual.nombre as string);
    const telefono = decide(actual.telefono as string | null, v.telefono || null);
    const correo = decide(actual.correo as string | null, v.correo || null);
    const cargo = decide(actual.cargo as string | null, v.cargo || null);
    // El área sale siempre del catálogo de cargos (como en la ficha): si no, alguien de Gerencia quedaría en Guardias.
    let areaOrg = (actual.areaOrg as string | null) ?? 'SEGURIDAD';
    if (cargo !== (actual.cargo as string | null) || (v.cargo && cargo === v.cargo)) {
      const area = areaDe(ctx.cargos, cargo);
      if (area !== areaOrg) { areaOrg = area; cambios++; }
    }
    const sexo = decide(actual.sexo as string | null, v.sexo || null);
    const estadoCivil = decide(actual.estadoCivil as string | null, v.estadoCivil || null);
    const lugar = decide(actual.lugarResidencia as string | null, v.lugarResidencia || null);
    const bachiller = decide(actual.bachiller as boolean | null, lo('bachiller'));
    const nivelI = decide(actual.nivelI as boolean | null, lo('nivelI'));
    const nivelII = decide(actual.nivelII as boolean | null, lo('nivelII'));
    const nivelIFecha = decide(actual.nivelIFecha as string | null, dia('nivelIFecha'));
    const nivelIIFecha = decide(actual.nivelIIFecha as string | null, dia('nivelIIFecha'));
    const fechaIngreso = decide(actual.fechaIngreso as string | null, dia('fechaIngreso'));
    const antesEntrena = actual.ultimoEntrenamiento as string | null;
    const ultimoEntrenamiento = decide(antesEntrena, dia('ultimoEntrenamiento'));
    const vence = ultimoEntrenamiento && ultimoEntrenamiento !== antesEntrena ? sumarMesesDia(ultimoEntrenamiento, MESES_VIGENCIA_ENTRENAMIENTO) : (actual.entrenamientoVence as string | null);

    // Las notas son texto libre de RRHH: la entidad se agrega en su propia línea sin pisar lo escrito; una ya anotada solo se cambia al reemplazar.
    const notas = anotarEntidad(actual.notas as string | null, nota, todo);
    if (notas !== (actual.notas as string | null)) cambios++;

    // Ficha: se mezclan los campos personalizados, el teléfono y el correo.
    const ficha = await tx.guardiaFichaPersonal.findUnique({ where: { companyId_cedula: { companyId: actor.companyId, cedula: clave } }, select: { camposPersonalizados: true } });
    const guardados = (ficha?.camposPersonalizados ?? {}) as Record<string, string>;
    const mezclados: Record<string, string> = { ...guardados };
    const candidatos: Record<string, string> = { ...camposFicha, ...telFicha, ...mailFicha, ...ingresoFicha };
    if (v.apellidos && v.nombres) { candidatos.apellidos = v.apellidos; candidatos.nombres = v.nombres; }
    let cambiosFicha = 0;
    for (const [k, val] of Object.entries(candidatos)) {
      const hay = String(mezclados[k] ?? '').trim() !== '';
      if (hay && (!todo || mezclados[k] === val)) continue;
      mezclados[k] = val;
      cambiosFicha++;
    }

    if (cambios === 0 && cambiosFicha === 0) return 'sinCambios';
    await tx.$executeRaw`
      UPDATE "OpGuardia" SET "nombre" = ${finalNombre}, "telefono" = ${telefono}, "correo" = ${correo}, "cargo" = ${cargo}, "areaOrg" = ${areaOrg}, "sexo" = ${sexo}, "estadoCivil" = ${estadoCivil},
             "lugarResidencia" = ${lugar}, "bachiller" = ${bachiller}, "nivelI" = ${nivelI}, "nivelII" = ${nivelII}, "nivelIFecha" = ${nivelIFecha}::date, "nivelIIFecha" = ${nivelIIFecha}::date,
             "fechaIngreso" = ${fechaIngreso}::date, "ultimoEntrenamiento" = ${ultimoEntrenamiento}::date, "entrenamientoVence" = ${vence}::date, "notas" = ${notas}, "actualizadoEn" = now()
       WHERE "id" = ${r.existe!.id} AND "companyId" = ${actor.companyId}`;
    if (fechaIngreso !== (actual.fechaIngreso as string | null)) {
      await tx.$executeRaw`
        UPDATE "PersonaPeriodoLaboral" SET "fechaIngreso" = ${fechaIngreso}::date
         WHERE "id" = (SELECT "id" FROM "PersonaPeriodoLaboral" WHERE "personaId" = ${r.existe!.id} AND "companyId" = ${actor.companyId} ORDER BY "fechaIngreso" DESC NULLS LAST, "id" DESC LIMIT 1)`;
    }
    if (cambiosFicha > 0) {
      await tx.guardiaFichaPersonal.upsert({
        where: { companyId_cedula: { companyId: actor.companyId, cedula: clave } },
        create: { companyId: actor.companyId, cedula: clave, camposPersonalizados: mezclados },
        update: { camposPersonalizados: mezclados },
      });
    }
    if (correo && correo !== (actual.correo as string | null)) {
      await tx.guardiaContacto.upsert({
        where: { companyId_cedula: { companyId: actor.companyId, cedula: clave } },
        create: { companyId: actor.companyId, cedula: clave, email: correo },
        update: { email: correo },
      });
    }
    return 'actualizada';
  }
}
