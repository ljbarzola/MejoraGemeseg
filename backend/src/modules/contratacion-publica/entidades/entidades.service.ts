import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';
import { DriveService } from '../../personal/services/drive.service';
import { CreateEntidadDto } from './dto/create-entidad.dto';
import { UpdateEntidadDto } from './dto/update-entidad.dto';
import {
  DRIVE_FOLDER_TYPE_ENTREGAS,
  claveNombre,
  NOMBRE_CARPETA_PEDIDOS,
  NOMBRE_CARPETA_EMPRESA,
  nombreCarpeta,
} from './entidad-folder.util';
import { normalizarCamposExtra } from './entidad-campos.util';
import { normalizarClasificacion, sectoresDe } from './entidad-clasificacion.util';
import { idsSoloHistoricas } from './entidad-historica.util';

export interface SyncEntidadesDriveResult {
  /** false = todavía no hay carpeta raíz elegida. */
  configurada: boolean;
  /** Si Drive no se pudo leer o falta configurar: mensaje para mostrar (no es una excepción). */
  warning?: string;
  sincronizadoAt: string;
  /** Carpetas de Drive que no son ninguna entidad: la persona decide si crea la entidad. */
  carpetasSinEntidad: { carpetaId: string; nombre: string }[];
  /** Entidades (no archivadas) sin carpeta en Drive: la persona decide si se crea. */
  entidadesSinCarpeta: { entidadId: number; nombre: string }[];
  /** El nombre de la carpeta en Drive ya no coincide con el de la entidad: lo decide la persona. */
  renombradas: { entidadId: number; nombreSistema: string; nombreDrive: string }[];
  /** La carpeta de la entidad ya no está en la carpeta raíz: lo decide la persona. */
  ausentes: { entidadId: number; nombre: string }[];
  /** Cosas que no se pudieron resolver solas (carpetas con el mismo nombre, etc.). */
  avisos: string[];
}

@Injectable()
export class CPEntidadesService {
  private readonly logger = new Logger(CPEntidadesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly driveService: DriveService,
  ) {}

  /**
   * Estado CALCULADO de la entidad (2026-12-17): «ACTIVA» si hoy tiene al menos una orden o contrato vigente: activo y con hoy
   * entre su inicio y su fin, o activo «por completar» (sin fechas reales pero en servicio, p. ej. privados cargados con
   * horarios); si no, «INACTIVA». Una orden sin fechas dada de baja (FINALIZADO) no la activa. No se guarda: se calcula al pedir la lista o la ficha.
   * «Archivada» sigue siendo la marca manual para esconderla; no cambia este cálculo.
   */
  private async entidadesVigentes(companyId: number, entidadIds?: number[]): Promise<Set<number>> {
    const hoy = new Date(`${hoyEcuador()}T00:00:00Z`);
    const activos = await this.prisma.cPContrato.findMany({
      where: { companyId, estado: 'ACTIVO', ...(entidadIds ? { entidadId: { in: entidadIds } } : {}) },
      select: { entidadId: true, numero: true, objeto: true, fechaInicio: true, fechaFin: true },
    });
    const sinFechas = (c: { numero: string; objeto: string | null }) =>
      /^POR COMPLETAR/i.test(c.numero.trim()) || /fechas provisionales/i.test(c.objeto ?? '');
    return new Set(
      activos
        .filter((c) => sinFechas(c) || (c.fechaInicio <= hoy && c.fechaFin >= hoy))
        .map((c) => c.entidadId),
    );
  }

  /** Número, nombre y tipo de todas (también las archivadas, que siguen apareciendo en lo ya hecho). */
  async tipos(companyId: number) {
    return this.prisma.cPEntidadPublica.findMany({ where: { companyId }, select: { id: true, nombre: true, tipo: true } });
  }

  /** Cada puesto con el tipo de su entidad, para el filtro «Tipo» de las listas que solo traen el puesto. */
  async tiposPorPuesto(companyId: number) {
    const puestos = await this.prisma.cPPuestoServicio.findMany({
      where: { companyId },
      select: { id: true, contrato: { select: { entidad: { select: { tipo: true } } } } },
    });
    return puestos.map((p) => ({ id: p.id, tipo: p.contrato.entidad.tipo }));
  }

  /** Las archivadas solo salen si se piden (checkbox "Mostrar archivadas"). */
  async findAll(companyId: number, incluirArchivadas = false) {
    const [entidades, vigentes, historicas] = await Promise.all([
      this.prisma.cPEntidadPublica.findMany({
        where: incluirArchivadas ? { companyId } : { companyId, archivada: false },
        orderBy: { nombre: 'asc' },
      }),
      this.entidadesVigentes(companyId),
      idsSoloHistoricas(this.prisma, companyId),
    ]);
    return entidades.map((e) => ({ ...e, estadoCalculado: vigentes.has(e.id) ? 'ACTIVA' : 'INACTIVA', soloHistorica: historicas.has(e.id) }));
  }

  async findOne(id: number, companyId: number) {
    const entidad = await this.prisma.cPEntidadPublica.findFirst({
      where: { id, companyId },
    });
    if (!entidad) throw new NotFoundException('Entidad pública no encontrada');
    const vigentes = await this.entidadesVigentes(companyId, [id]);
    return { ...entidad, estadoCalculado: vigentes.has(id) ? 'ACTIVA' : 'INACTIVA' };
  }

  /** Un RUC escrito tiene que ser de 13 números (se aceptan espacios y guiones). Vacío = sin RUC. Revisión 2026-12-22: «123» se aceptaba. */
  private async assertRuc(ruc: string | null | undefined, companyId: number, exceptoId?: number) {
    const limpio = (ruc ?? '').trim().replace(/[\s\-.]/g, '');
    if (!limpio) return;
    if (!/^\d{13}$/.test(limpio)) {
      throw new BadRequestException('El RUC debe tener 13 números, sin letras. Revísalo o déjalo en blanco.');
    }
    // Sin duplicados en la empresa (incluye archivadas: se reactivan, no se vuelven a crear).
    const repetida = await this.prisma.cPEntidadPublica.findFirst({
      where: { companyId, ruc: limpio, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
      select: { nombre: true, archivada: true },
    });
    if (repetida) {
      throw new BadRequestException(`Ya existe la entidad «${repetida.nombre}»${repetida.archivada ? ' (archivada)' : ''} con ese RUC. Búscala en la lista en lugar de crearla otra vez.`);
    }
  }

  async create(dto: CreateEntidadDto, companyId: number) {
    await this.assertRuc(dto.ruc, companyId);
    if (dto.ruc !== undefined && dto.ruc !== null) dto.ruc = dto.ruc.trim().replace(/[\s\-.]/g, '');
    await this.assertNombreLibre(dto.nombre, companyId);
    const { camposExtra, sector, provincia, canton, ...resto } = dto;
    const clasificacion = this.clasificacion({ sector, provincia, canton }, dto.tipo ?? 'PUBLICA');
    const extra = await this.valoresDeCampos(camposExtra, companyId, null);
    const entidad = await this.prisma.cPEntidadPublica.create({
      data: { ...resto, ...clasificacion, camposExtra: extra, companyId },
    });
    const advertenciaDrive = await this.asegurarCarpeta(entidad, companyId);
    const actual = await this.findOne(entidad.id, companyId);
    return { ...actual, advertenciaDrive };
  }

  async update(id: number, dto: UpdateEntidadDto, companyId: number) {
    const antes = await this.findOne(id, companyId);
    // Solo se revisa si el RUC cambió: una entidad antigua con un RUC raro se puede seguir editando sin tocarlo.
    if (dto.ruc !== undefined && (dto.ruc ?? '').trim() !== (antes.ruc ?? '').trim()) {
      await this.assertRuc(dto.ruc, companyId, id);
      if (dto.ruc) dto.ruc = dto.ruc.trim().replace(/[\s\-.]/g, '');
    }
    if (dto.nombre !== undefined) {
      await this.assertNombreLibre(dto.nombre, companyId, id);
    }
    const { camposExtra, sector, provincia, canton, ...resto } = dto;
    const tipoFinal = dto.tipo ?? antes.tipo;
    const data: Record<string, unknown> = {
      ...resto,
      ...this.clasificacion({ sector, provincia, canton }, tipoFinal),
    };
    // Si cambió el tipo y el sector guardado ya no es de ese tipo (p. ej. «Ministerio» en una
    // privada), se deja sin sector en vez de guardar una combinación imposible.
    if (sector === undefined && antes.sector && !sectoresDe(tipoFinal).includes(antes.sector)) {
      data.sector = null;
    }
    if (camposExtra !== undefined) {
      data.camposExtra = await this.valoresDeCampos(
        camposExtra,
        companyId,
        antes.camposExtra as Record<string, unknown> | null,
      );
    }
    await this.prisma.cPEntidadPublica.update({ where: { id }, data });

    // Si cambió el nombre, la carpeta de Drive sigue a la entidad (misma
    // carpeta, otro nombre): nada de carpetas duplicadas ni huérfanas.
    let advertenciaDrive: string | null = null;
    const nombreCambio =
      dto.nombre !== undefined &&
      claveNombre(dto.nombre) !== claveNombre(antes.nombre);
    const actual = await this.findOne(id, companyId);
    // Una entidad sin carpeta NO la recibe al editarla: la sincronización con
    // Drive le ofrece "Crear carpeta" y la persona decide.
    if (nombreCambio && antes.driveFolderId) {
      advertenciaDrive = await this.renombrarCarpeta(actual, companyId);
    }
    return { ...(await this.findOne(id, companyId)), advertenciaDrive };
  }

  private clasificacion(
    dto: { sector?: string | null; provincia?: string | null; canton?: string | null },
    tipo: string,
  ) {
    const { error, ...r } = normalizarClasificacion(dto, tipo);
    if (error) throw new BadRequestException(error);
    return r;
  }

  /** Valida y deja listos los valores de los campos configurables. */
  private async valoresDeCampos(
    enviados: Record<string, unknown> | undefined,
    companyId: number,
    existentes: Record<string, unknown> | null,
  ) {
    const campos = await this.prisma.cPEntidadCampo.findMany({
      where: { companyId },
    });
    return normalizarCamposExtra(enviados, campos, existentes, true);
  }

  // Eliminar la entidad en su totalidad vive en entidad-eliminacion.service.ts (2026-12-16; antes, decisión 2026-10-05, solo se
  // archivaba). La carpeta de Drive nunca se toca: solo deja de estar enlazada.

  /** Oculta la entidad de la lista sin borrar nada (ni sus datos ni su carpeta). */
  async archivar(id: number, companyId: number) {
    await this.findOne(id, companyId);
    return this.prisma.cPEntidadPublica.update({
      where: { id },
      data: { archivada: true },
    });
  }

  async reactivar(id: number, companyId: number) {
    await this.findOne(id, companyId);
    return this.prisma.cPEntidadPublica.update({
      where: { id },
      data: { archivada: false },
    });
  }

  // -------------------------------------------------------------- resumen (2026-12-09)

  /** Resumen de la vista de una entidad: contratos, documentos por resolver e historial reciente. */
  async resumen(id: number, companyId: number) {
    const entidad = await this.findOne(id, companyId);
    const [contratos, documentos, historial] = await Promise.all([
      this.prisma.cPContrato.findMany({
        where: { entidadId: id, companyId },
        orderBy: [{ estado: 'asc' }, { fechaFin: 'desc' }],
        select: {
          id: true, numero: true, objeto: true, estado: true, fechaInicio: true, fechaFin: true, valorTotal: true,
          administradorNombre: true, tipoCompra: true, _count: { select: { puestos: true } },
        },
      }),
      this.prisma.cPEntregaDocumento.findMany({
        where: {
          estado: { in: ['PENDIENTE', 'RECHAZADO', 'ENTREGADO'] },
          solicitud: { entidadId: id, companyId, estado: 'ENVIADA' },
        },
        orderBy: { fechaLimite: 'asc' },
        take: 30,
        select: {
          id: true, nombre: true, estado: true, fechaLimite: true,
          solicitud: { select: { id: true, anio: true, mes: true } },
          responsables: { select: { userId: true } },
        },
      }),
      this.prisma.cPEntregaHistorial.findMany({
        where: { entrega: { solicitud: { entidadId: id, companyId } } },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: {
          id: true, accion: true, motivo: true, usuarioNombre: true, createdAt: true,
          entrega: { select: { id: true, nombre: true, solicitud: { select: { id: true, anio: true, mes: true } } } },
        },
      }),
    ]);
    // «Baja por mutuo acuerdo» de «Datos de la orden»: la misma palabra que Contratos y el Dashboard (2026-12-21).
    const bajas = new Set<number>();
    if (contratos.length > 0) {
      try {
        const f = await this.prisma.$queryRawUnsafe<{ contratoId: number }[]>(
          `SELECT "contratoId" FROM "CPContratoEconomia" WHERE baja = true AND "contratoId" = ANY($1::int[])`, contratos.map((c) => c.id));
        for (const x of f) bajas.add(x.contratoId);
      } catch {
        // sin la tabla de datos de la orden no hay bajas
      }
    }
    const hoy = hoyEcuador();
    return {
      entidad,
      contratos: contratos.map((c) => ({
        baja: bajas.has(c.id),
        id: c.id, numero: c.numero, objeto: c.objeto, estado: c.estado,
        fechaInicio: c.fechaInicio.toISOString().slice(0, 10), fechaFin: c.fechaFin.toISOString().slice(0, 10),
        valorTotal: c.valorTotal, administradorNombre: c.administradorNombre, tipoCompra: c.tipoCompra, puestos: c._count.puestos,
      })),
      documentos: documentos.map((d) => {
        const limite = d.fechaLimite.toISOString().slice(0, 10);
        return {
          id: d.id, nombre: d.nombre, estado: d.estado, fechaLimite: limite,
          vencida: d.estado !== 'ENTREGADO' && limite < hoy,
          solicitudId: d.solicitud.id, anio: d.solicitud.anio, mes: d.solicitud.mes,
          responsables: d.responsables.length,
        };
      }),
      historial: historial.map((h) => ({
        id: h.id, accion: h.accion, motivo: h.motivo, quien: h.usuarioNombre, cuando: h.createdAt.toISOString(),
        documento: h.entrega.nombre, solicitudId: h.entrega.solicitud.id, anio: h.entrega.solicitud.anio, mes: h.entrega.solicitud.mes,
      })),
    };
  }

  // -------------------------------------------------------------- Drive: ayudas

  /**
   * Devuelve la subcarpeta de la entidad en Drive, creándola (o enlazando la
   * que ya existe con ese nombre) si todavía no la tiene. Lo usan las entregas
   * al subir un archivo.
   */
  async carpetaDeEntidad(id: number, companyId: number): Promise<string> {
    const entidad = await this.findOne(id, companyId);
    if (entidad.driveFolderId) return entidad.driveFolderId;
    const raiz = await this.driveService.getConfig(
      companyId,
      DRIVE_FOLDER_TYPE_ENTREGAS,
    );
    if (!raiz?.driveFolderId) {
      throw new BadRequestException(
        'Aún no se configuró la carpeta de Google Drive de Contratación Pública. Configúrala en Entidades (ícono de carpeta), o pega un enlace.',
      );
    }
    return this.crearOEnlazarCarpeta(entidad, raiz.driveFolderId);
  }

  /** Crea/enlaza la carpeta sin interrumpir: devuelve un mensaje si no se pudo. */
  private async asegurarCarpeta(
    entidad: { id: number; nombre: string; driveFolderId: string | null },
    companyId: number,
  ): Promise<string | null> {
    if (entidad.driveFolderId) return null;
    try {
      const raiz = await this.driveService.getConfig(
        companyId,
        DRIVE_FOLDER_TYPE_ENTREGAS,
      );
      // Sin carpeta raíz no hay nada que crear; la lista ya avisa que falta.
      if (!raiz?.driveFolderId) return null;
      await this.crearOEnlazarCarpeta(entidad, raiz.driveFolderId);
      return null;
    } catch (err) {
      this.logger.error(
        `No se pudo crear la carpeta de Drive de la entidad ${entidad.id}: ${(err as Error).message}`,
      );
      return 'La entidad se guardó, pero no se pudo crear su carpeta en Google Drive. Se reintentará al sincronizar.';
    }
  }

  private async renombrarCarpeta(
    entidad: { id: number; nombre: string; driveFolderId: string | null },
    companyId: number,
  ): Promise<string | null> {
    if (!entidad.driveFolderId) return null;
    try {
      const raiz = await this.driveService.getConfig(
        companyId,
        DRIVE_FOLDER_TYPE_ENTREGAS,
      );
      if (!raiz?.driveFolderId) return null;
      await this.driveService.relocateFolder(
        entidad.driveFolderId,
        raiz.driveFolderId,
        nombreCarpeta(entidad.nombre),
      );
      return null;
    } catch (err) {
      this.logger.error(
        `No se pudo renombrar la carpeta de Drive de la entidad ${entidad.id}: ${(err as Error).message}`,
      );
      return 'La entidad se guardó, pero no se pudo cambiar el nombre de su carpeta en Google Drive. Al sincronizar verás un aviso para decidir.';
    }
  }

  private async crearOEnlazarCarpeta(
    entidad: { id: number; nombre: string },
    raizId: string,
  ): Promise<string> {
    const nombre = nombreCarpeta(entidad.nombre);
    const existente = await this.driveService.findChildFolderByName(
      raizId,
      nombre,
    );
    const folderId =
      existente?.id ?? (await this.driveService.createSubfolder(raizId, nombre));
    await this.prisma.cPEntidadPublica.update({
      where: { id: entidad.id },
      data: { driveFolderId: folderId },
    });
    return folderId;
  }

  private async assertNombreLibre(
    nombre: string,
    companyId: number,
    exceptoId?: number,
  ) {
    const clave = claveNombre(nombre);
    const todas = await this.prisma.cPEntidadPublica.findMany({
      where: { companyId },
      select: { id: true, nombre: true },
    });
    if (todas.some((e) => e.id !== exceptoId && claveNombre(e.nombre) === clave)) {
      throw new BadRequestException(
        'Ya existe una entidad con ese nombre. Usa otro nombre o abre la entidad existente en la lista.',
      );
    }
  }

  // ------------------------------------------------------------- Drive: sync

  /**
   * Compara la lista de entidades con las subcarpetas de la carpeta raíz de
   * Contratación Pública y devuelve las diferencias. NO crea ni borra nada,
   * ni en la base ni en Drive: la persona decide en cada aviso (crear la
   * entidad, crear la carpeta, renombrar...). Lo único que hace solo es
   * enlazar una entidad sin carpeta con la carpeta que ya se llama igual,
   * porque no crea nada nuevo. Las entidades archivadas no generan avisos.
   * Un fallo de Drive no lanza: se devuelve como `warning`.
   */
  async sincronizarConDrive(companyId: number): Promise<SyncEntidadesDriveResult> {
    const resultado: SyncEntidadesDriveResult = {
      configurada: false,
      sincronizadoAt: new Date().toISOString(),
      carpetasSinEntidad: [],
      entidadesSinCarpeta: [],
      renombradas: [],
      ausentes: [],
      avisos: [],
    };

    let raizId: string;
    try {
      const raiz = await this.driveService.getConfig(
        companyId,
        DRIVE_FOLDER_TYPE_ENTREGAS,
      );
      if (!raiz?.driveFolderId) {
        resultado.warning =
          'Falta elegir la carpeta de Google Drive de Contratación Pública.';
        return resultado;
      }
      raizId = raiz.driveFolderId;
      resultado.configurada = true;
    } catch (err) {
      this.logger.error(`Sync CP: no se pudo leer la configuración: ${(err as Error).message}`);
      resultado.warning = 'No se pudo leer la configuración de la carpeta de Drive.';
      return resultado;
    }

    let carpetas: { id: string; name: string }[];
    try {
      carpetas = await this.driveService.listSubFolders(raizId);
    } catch (err) {
      this.logger.error(`Sync CP: no se pudo leer la carpeta de Drive: ${(err as Error).message}`);
      resultado.warning =
        'No se pudo leer la carpeta de Google Drive. Revisa que siga compartida con la cuenta del sistema y vuelve a intentar.';
      return resultado;
    }

    const entidades = await this.prisma.cPEntidadPublica.findMany({
      where: { companyId },
    });
    const idsEnDrive = new Set(carpetas.map((c) => c.id));
    const ancladas = new Map(
      entidades.filter((e) => e.driveFolderId).map((e) => [e.driveFolderId as string, e]),
    );
    // Nombres ya ocupados (para no proponer dos entidades con el mismo nombre).
    const clavesUsadas = new Set(entidades.map((e) => claveNombre(e.nombre)));
    const sinCarpeta = entidades.filter((e) => !e.driveFolderId);

    for (const carpeta of carpetas) {
      // «Documentos solicitados» guarda los pedidos generales y de procesos: no es una entidad.
      if (claveNombre(carpeta.name) === claveNombre(NOMBRE_CARPETA_PEDIDOS)) continue;
      // «Documentación de la empresa» guarda los permisos y pólizas de la empresa: tampoco es una entidad.
      if (claveNombre(carpeta.name) === claveNombre(NOMBRE_CARPETA_EMPRESA)) continue;
      const duena = ancladas.get(carpeta.id);
      if (duena) {
        if (!duena.archivada && claveNombre(duena.nombre) !== claveNombre(carpeta.name)) {
          resultado.renombradas.push({
            entidadId: duena.id,
            nombreSistema: duena.nombre,
            nombreDrive: carpeta.name,
          });
        }
        continue;
      }

      // Entidad existente sin carpeta, con el mismo nombre: se enlaza.
      const clave = claveNombre(carpeta.name);
      const candidatas = sinCarpeta.filter((e) => claveNombre(e.nombre) === clave);
      if (candidatas.length === 1) {
        const e = candidatas[0];
        await this.prisma.cPEntidadPublica.update({
          where: { id: e.id },
          data: { driveFolderId: carpeta.id },
        });
        sinCarpeta.splice(sinCarpeta.indexOf(e), 1);
        continue;
      }
      if (candidatas.length > 1) {
        resultado.avisos.push(
          `Hay ${candidatas.length} entidades llamadas "${carpeta.name}"; no se pudo enlazar su carpeta. Deja un solo nombre.`,
        );
        continue;
      }

      // Carpeta sin entidad: se ofrece crearla (no se crea sola).
      if (clavesUsadas.has(clave)) {
        resultado.avisos.push(
          `La carpeta "${carpeta.name}" está repetida en Drive; solo se tomó en cuenta una.`,
        );
        continue;
      }
      clavesUsadas.add(clave);
      resultado.carpetasSinEntidad.push({
        carpetaId: carpeta.id,
        nombre: carpeta.name.trim(),
      });
    }

    // Entidades con carpeta anclada que ya no está en la carpeta raíz.
    for (const e of entidades) {
      if (!e.archivada && e.driveFolderId && !idsEnDrive.has(e.driveFolderId)) {
        resultado.ausentes.push({ entidadId: e.id, nombre: e.nombre });
      }
    }

    // Entidades que siguen sin carpeta: se ofrece crearla (no se crea sola). Las que solo tienen órdenes terminadas no avisan.
    const historicas = await idsSoloHistoricas(this.prisma, companyId);
    for (const e of sinCarpeta) {
      if (!e.archivada && !historicas.has(e.id)) {
        resultado.entidadesSinCarpeta.push({ entidadId: e.id, nombre: e.nombre });
      }
    }

    return resultado;
  }

  /** Aviso "carpeta sin entidad" → "Crear entidad": la entidad toma el nombre de la carpeta y queda enlazada a ella. */
  async crearEntidadDesdeCarpeta(folderId: string, companyId: number) {
    const raiz = await this.driveService.getConfig(
      companyId,
      DRIVE_FOLDER_TYPE_ENTREGAS,
    );
    if (!raiz?.driveFolderId) {
      throw new BadRequestException(
        'Falta elegir la carpeta de Google Drive de Contratación Pública.',
      );
    }
    let carpetas: { id: string; name: string }[];
    try {
      carpetas = await this.driveService.listSubFolders(raiz.driveFolderId);
    } catch (err) {
      this.logger.error(`No se pudo leer la carpeta de Drive: ${(err as Error).message}`);
      throw new BadRequestException(
        'No se pudo leer la carpeta de Google Drive. Intenta de nuevo.',
      );
    }
    // El id lo manda el navegador: solo vale si de verdad es una subcarpeta de la raíz.
    const carpeta = carpetas.find((c) => c.id === folderId);
    if (!carpeta) {
      throw new BadRequestException(
        'Esa carpeta ya no está en Drive. Sincroniza de nuevo para ver el estado actual.',
      );
    }
    const yaEnlazada = await this.prisma.cPEntidadPublica.findFirst({
      where: { companyId, driveFolderId: folderId },
    });
    if (yaEnlazada) {
      throw new BadRequestException('Esa carpeta ya pertenece a una entidad.');
    }
    const nombre = carpeta.name.trim();
    await this.assertNombreLibre(nombre, companyId);
    return this.prisma.cPEntidadPublica.create({
      data: { nombre, companyId, driveFolderId: folderId },
    });
  }

  /** Aviso "entidad sin carpeta" → "Crear carpeta". */
  async crearCarpeta(id: number, companyId: number) {
    const entidad = await this.findOne(id, companyId);
    if (entidad.driveFolderId) return entidad;
    try {
      await this.carpetaDeEntidad(id, companyId);
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(
        `No se pudo crear la carpeta de la entidad ${id}: ${(err as Error).message}`,
      );
      throw new BadRequestException(
        'No se pudo crear la carpeta en Google Drive. Intenta de nuevo.',
      );
    }
    return this.findOne(id, companyId);
  }

  /** "Actualizar nombre": la entidad toma el nombre que tiene su carpeta en Drive. */
  async usarNombreDeDrive(id: number, companyId: number) {
    const entidad = await this.findOne(id, companyId);
    if (!entidad.driveFolderId) {
      throw new BadRequestException('Esta entidad no tiene carpeta en Drive.');
    }
    let nombreDrive: string;
    try {
      const meta = await this.driveService.getFolderMetadata(entidad.driveFolderId);
      nombreDrive = (meta.name || '').trim();
    } catch (err) {
      this.logger.error(`No se pudo leer la carpeta de la entidad ${id}: ${(err as Error).message}`);
      throw new BadRequestException(
        'No se pudo leer la carpeta en Google Drive. Sincroniza de nuevo para ver su estado.',
      );
    }
    if (!nombreDrive) {
      throw new BadRequestException('La carpeta de Drive no tiene nombre.');
    }
    await this.assertNombreLibre(nombreDrive, companyId, id);
    return this.prisma.cPEntidadPublica.update({
      where: { id },
      data: { nombre: nombreDrive },
    });
  }

  /** "Mantener el del sistema": la carpeta de Drive vuelve a llamarse como la entidad. */
  async usarNombreDelSistema(id: number, companyId: number) {
    const entidad = await this.findOne(id, companyId);
    if (!entidad.driveFolderId) {
      throw new BadRequestException('Esta entidad no tiene carpeta en Drive.');
    }
    const aviso = await this.renombrarCarpeta(entidad, companyId);
    if (aviso) {
      throw new BadRequestException(
        'No se pudo cambiar el nombre de la carpeta en Google Drive. Intenta de nuevo.',
      );
    }
    return entidad;
  }

  /** "Volver a crearla": la carpeta de la entidad ya no existe, se crea una nueva. */
  async recrearCarpeta(id: number, companyId: number) {
    const entidad = await this.findOne(id, companyId);
    const raiz = await this.driveService.getConfig(
      companyId,
      DRIVE_FOLDER_TYPE_ENTREGAS,
    );
    if (!raiz?.driveFolderId) {
      throw new BadRequestException(
        'Falta elegir la carpeta de Google Drive de Contratación Pública.',
      );
    }
    try {
      // Se suelta el ancla vieja y se busca/crea por nombre.
      await this.prisma.cPEntidadPublica.update({
        where: { id },
        data: { driveFolderId: null },
      });
      await this.crearOEnlazarCarpeta(entidad, raiz.driveFolderId);
    } catch (err) {
      await this.prisma.cPEntidadPublica.update({
        where: { id },
        data: { driveFolderId: entidad.driveFolderId },
      });
      this.logger.error(`No se pudo recrear la carpeta de la entidad ${id}: ${(err as Error).message}`);
      throw new BadRequestException(
        'No se pudo crear la carpeta en Google Drive. Intenta de nuevo.',
      );
    }
    return this.findOne(id, companyId);
  }
}
