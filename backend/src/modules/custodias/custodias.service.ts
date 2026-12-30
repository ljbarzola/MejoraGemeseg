import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CustodiasGuiaService } from './custodias-guia.service';
import { guardarPuntoSalida, type EntradaPuntoSalida } from './custodias-direcciones.util';
import { FacturaDeViaje, mismoMinuto, motivoBloqueo } from './custodias-bloqueo.util';
import { CustodiasDispositivosService } from './custodias-dispositivos.service';
import { CustodiaArchivosService } from './custodia-archivos.storage';
import { CustodiasNumeracionService } from './custodias-numeracion.service';
import { CustodiasSeguimientoService } from './custodias-seguimiento.service';
import { errorIntervaloMarcacion } from './custodias-seguimiento.util';
import type { RefCustodio } from './custodia-guia.types';
import { claveEstadoViaje } from './custodias-estado-etiqueta.util';
import { CreateCustodiaDto } from './dto/create-custodia.dto';
import { UpdateCustodiaDto } from './dto/update-custodia.dto';
import {
  diasDelMes,
  dondeFechaViaje,
  esMesValido,
  etiquetaMes,
  mesActualEcuador,
  mesDeViaje,
  rangoDiasEcuador,
  ultimosMeses,
} from '../../common/utils/viaje-fechas.util';

/** A qué estados puede pasar un viaje desde cada uno: avanzar un paso, o volver al inicio. */
const TRANSICIONES: Record<string, string[]> = {
  LISTO_PARA_CUSTODIAR: ['EN_CAMINO'],
  EN_CAMINO: ['LLEGO', 'LISTO_PARA_CUSTODIAR'],
  LLEGO: ['LISTO_PARA_CUSTODIAR'],
};

@Injectable()
export class CustodiasService {
  private readonly logger = new Logger(CustodiasService.name);

  // `dispositivos` y `archivos` son de la Fase 2 (celular del custodio); opcionales para que los specs que arman
  // el servicio a mano sigan funcionando. En la app siempre llegan.
  constructor(
    private readonly prisma: PrismaService,
    private readonly guias: CustodiasGuiaService,
    @Optional() private readonly dispositivos?: CustodiasDispositivosService,
    @Optional() private readonly archivos?: CustodiaArchivosService,
    // Número de guía automático (2026-11-24). Opcional por los specs que arman el servicio a mano: sin él se usa
    // el número que llega en el DTO (comportamiento anterior).
    @Optional() private readonly numeracion?: CustodiasNumeracionService,
    // Marcaciones y alarmas (Fase C): arranca el seguimiento al salir y lo cierra al llegar. Opcional por los specs.
    @Optional() private readonly seguimiento?: CustodiasSeguimientoService,
  ) {}

  /** «Marcar cada» de un viaje: entero de 1 a 240 (en producción desde 5) o null = el de la empresa. */
  private exigirIntervaloMarcacion(valor: number | null | undefined) {
    const error = errorIntervaloMarcacion(valor, process.env.NODE_ENV === 'production');
    if (error) throw new BadRequestException(error);
  }

  /** Los nombres de los cuatro custodios de un viaje, para validar el custodio de cabina de cada contenedor. */
  private nombresCustodios(v: {
    custodio1Name?: string | null;
    custodio2Name?: string | null;
    custodio3Name?: string | null;
    custodio4Name?: string | null;
  }): Record<RefCustodio, string> {
    return {
      custodio1: (v.custodio1Name ?? '').trim(),
      custodio2: (v.custodio2Name ?? '').trim(),
      custodio3: (v.custodio3Name ?? '').trim(),
      custodio4: (v.custodio4Name ?? '').trim(),
    };
  }

  // El custodio 4 solo existe si hay un custodio 3: así los puestos se llenan en orden.
  private exigirCustodiosEnOrden(c3?: string | null, c4?: string | null) {
    if ((c4 ?? '').trim() && !(c3 ?? '').trim()) {
      throw new BadRequestException('Para agregar el custodio 4 primero agrega el custodio 3.');
    }
  }

  // Las horas programadas del viaje (las que se escriben en el formulario): la llegada no puede ser antes de la salida.
  private exigirLlegadaDespuesDeSalida(salida?: Date | string | null, llegada?: Date | string | null) {
    if (!salida || !llegada) return;
    if (new Date(llegada).getTime() < new Date(salida).getTime()) {
      throw new BadRequestException('La llegada no puede ser antes de la salida.');
    }
  }

  async create(dto: CreateCustodiaDto, companyId: number, userId: number) {
    const normalizedType = dto.tipoCustodia
      .toUpperCase()
      .replace(/\s+/g, '_') as any;

    // Con la numeración automática el número NO viene del formulario: lo asigna el servidor al guardar.
    if (!this.numeracion) {
      const manual = (dto.numeroGuia ?? '').trim();
      if (!manual) throw new BadRequestException('El número de guía es requerido.');
      const existing = await this.prisma.custodia.findUnique({ where: { numeroGuia: manual } });
      if (existing) {
        throw new BadRequestException('El número de guía ya existe.');
      }
    }
    this.exigirLlegadaDespuesDeSalida(dto.fechaHoraSalida, dto.fechaHoraLlegada);
    this.exigirIntervaloMarcacion(dto.intervaloMarcacionMin);
    this.exigirCustodiosEnOrden(dto.custodio3Name, dto.custodio4Name);
    this.exigirPersonasDistintas([
      { nombre: dto.choferName, cedula: dto.choferCedula },
      { nombre: dto.custodio1Name, cedula: dto.custodio1Cedula },
      { nombre: dto.custodio2Name, cedula: dto.custodio2Cedula },
      { nombre: dto.custodio3Name, cedula: dto.custodio3Cedula },
      { nombre: dto.custodio4Name, cedula: dto.custodio4Cedula },
    ]);

    // Sin cliente el viaje no se puede facturar: se elige uno del Directorio o se escribe el nombre.
    if (!dto.clienteId && !(dto.cliente ?? '').trim()) throw new BadRequestException('Elige el cliente del viaje.');

    // Cliente del Directorio, ruta y guía en campo (la ruta y la guía son opcionales; el servidor revisa lo que llega).
    const extra = await this.guias.preparar(companyId, {
      tipo: normalizedType,
      clienteId: dto.clienteId,
      clienteTexto: dto.cliente,
      rutaId: dto.rutaId,
      guia: dto.guia,
      custodios: this.nombresCustodios(dto),
    });
    // Custodio a cargo (Fase 2): debe ser una persona del viaje.
    const asignacion = await this.dispositivos?.validarAsignacion(companyId, {
      custodioACargo: dto.custodioACargo,
      personal: dto,
    });

    const datos = {
      tipoCustodia: normalizedType,
      choferName: dto.choferName.trim(),
      choferCedula: dto.choferCedula?.trim() || '',
      custodio1Name: dto.custodio1Name.trim(),
      custodio1Cedula: dto.custodio1Cedula?.trim() || '',
      custodio2Name: dto.custodio2Name.trim(),
      custodio2Cedula: dto.custodio2Cedula?.trim() || '',
      custodio3Name: dto.custodio3Name?.trim() || '',
      custodio3Cedula: dto.custodio3Cedula?.trim() || '',
      custodio4Name: dto.custodio4Name?.trim() || '',
      custodio4Cedula: dto.custodio4Cedula?.trim() || '',
      cliente: extra.cliente ?? (dto.cliente?.trim() || ''),
      clienteId: extra.clienteId,
      rutaId: extra.rutaId,
      patrulla: dto.patrulla?.trim() || null,
      ciudadSalida: dto.ciudadSalida?.trim() || null,
      ciudadLlegada: dto.ciudadLlegada?.trim() || null,
      guia: extra.guia as any,
      custodioACargo: asignacion?.custodioACargo ?? null,
      placa: dto.placa?.trim() || '',
      direccionSalida: dto.direccionSalida?.trim() || '',
      direccionLlegada: dto.direccionLlegada?.trim() || '',
      fechaHoraSalida: dto.fechaHoraSalida
        ? new Date(dto.fechaHoraSalida)
        : null,
      fechaHoraLlegada: dto.fechaHoraLlegada
        ? new Date(dto.fechaHoraLlegada)
        : null,
      observaciones: dto.observaciones?.trim() || null,
      // Con guía digital, estas columnas se sincronizan desde ella (primera hacienda, suma de sacos, n.º de contenedores).
      nombreHacienda: extra.columnas ? extra.columnas.nombreHacienda : dto.nombreHacienda?.trim() || null,
      cantidadSacos: extra.columnas ? extra.columnas.cantidadSacos : dto.cantidadSacos || null,
      contenedores: extra.columnas ? extra.columnas.contenedores : dto.contenedores || [],
      ...(dto.intervaloMarcacionMin !== undefined ? { intervaloMarcacionMin: dto.intervaloMarcacionMin } : {}),
      companyId,
      createdBy: userId,
    };
    const creada = !this.numeracion
      ? await this.prisma.custodia.create({ data: { ...datos, numeroGuia: (dto.numeroGuia ?? '').trim() } })
      : await this.numeracion.crearConNumero(companyId, (tx, numeroGuia) =>
          tx.custodia.create({ data: { ...datos, numeroGuia } }),
        );
    await this.guardarHoraProgramada(creada.id, creada.fechaHoraSalida);
    await this.anotarPuntoSalida(companyId, creada.id, creada.clienteId, dto);
    return creada;
  }

  /**
   * Fase 2: la hora PROGRAMADA de salida se guarda aparte (`horaProgramadaSalida`): `fechaHoraSalida` pasa a ser la real
   * al marcar «Salió». Columna sin modelo de Prisma: se escribe con SQL. Un fallo aquí no debe impedir guardar el viaje.
   */
  private async guardarHoraProgramada(id: number, fecha: Date | null) {
    try {
      await this.prisma.$executeRaw`UPDATE "Custodia" SET "horaProgramadaSalida" = ${fecha}::timestamptz WHERE "id" = ${id}`;
    } catch (err) {
      this.logger.warn(`No se pudo guardar la hora programada del viaje ${id}: ${(err as Error).message}`);
    }
  }

  // Punto de salida (columnas sin modelo de Prisma). Un fallo aquí no debe impedir guardar el viaje.
  private async anotarPuntoSalida(companyId: number, id: number, clienteId: number | null, entrada: EntradaPuntoSalida, cambioCliente = false) {
    try {
      await guardarPuntoSalida(this.prisma, { companyId, custodiaId: id, clienteId, entrada, cambioCliente });
    } catch (err) {
      this.logger.warn(`No se pudo guardar el punto de salida del viaje ${id}: ${(err as Error).message}`);
    }
  }

  async findAll(
    companyId: number,
    filters?: {
      fechaInicio?: string;
      fechaFin?: string;
      tipo?: string;
      estado?: string;
    },
  ) {
    const where: any = { companyId };
    if (filters?.fechaInicio || filters?.fechaFin) {
      where.createdAt = {};
      if (filters.fechaInicio)
        where.createdAt.gte = new Date(`${filters.fechaInicio}T00:00:00.000Z`);
      if (filters.fechaFin)
        where.createdAt.lte = new Date(`${filters.fechaFin}T23:59:59.999Z`);
    }
    if (filters?.tipo) {
      where.tipoCustodia = filters.tipo.toUpperCase().replace(/\s+/g, '_');
    }
    if (filters?.estado) {
      where.estado = filters.estado;
    }
    const viajes = await this.prisma.custodia.findMany({
      where,
      // El id desempata viajes registrados en el mismo instante: sin él, el orden cambiaba al editar uno.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    // `bloqueo`: por qué no se puede deshacer ni cambiar (facturado o pagado); la pantalla lo muestra.
    const bloqueos = await this.bloqueosDe((viajes ?? []).map((v) => v.id));
    return (viajes ?? []).map((v) => ({ ...v, bloqueo: bloqueos.get(v.id) ?? null }));
  }

  async findOne(id: number, companyId: number) {
    const custodia = await this.prisma.custodia.findFirst({
      where: { id, companyId },
    });
    if (!custodia) throw new NotFoundException('Custodia no encontrada.');
    return custodia;
  }

  // El detalle de un viaje para la pantalla: el viaje más su ruta con puntos, el cliente del Directorio y cuándo se firma.
  async detalle(id: number, companyId: number) {
    const custodia = await this.findOne(id, companyId);
    const [ruta, clienteDirectorio, firmaMomentoEfectivo, avisos] = await Promise.all([
      this.guias.rutaDeViaje(companyId, custodia.rutaId),
      this.guias.clienteDirectorio(companyId, custodia.clienteId),
      this.guias.firmaEfectiva(companyId, custodia.guia, custodia.clienteId, custodia.tipoCustodia),
      this.dispositivos?.avisos(companyId, custodia) ?? Promise.resolve([] as string[]),
    ]);
    return { ...custodia, ruta, clienteDirectorio, firmaMomentoEfectivo, avisos, bloqueo: await this.motivoBloqueoDe(id) };
  }

  // Facturado o pagado al personal (ver custodias-bloqueo.util.ts). Si las tablas de Contabilidad aún no existen (el
  // servidor no terminó de arrancar), se asume que no hay ni factura ni pagos.
  private async tienePagosRegistrados(id: number): Promise<boolean> {
    try {
      const filas = await this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "ContabPagoCustodia" WHERE "custodiaId" = ${id}`;
      return (filas?.[0]?.n ?? 0) > 0;
    } catch {
      return false;
    }
  }

  private async facturaVigente(id: number): Promise<FacturaDeViaje | null> {
    try {
      const filas = await this.prisma.$queryRaw<{ numero: string | null; estado: string }[]>`
        SELECT f."numero", f."estado" FROM "ContabFacturaViaje" v JOIN "ContabFactura" f ON f."id" = v."facturaId"
        WHERE v."custodiaId" = ${id} AND f."estado" <> 'ANULADA' LIMIT 1`;
      return filas?.[0]?.estado ? filas[0] : null;
    } catch {
      return null;
    }
  }

  private async motivoBloqueoDe(id: number): Promise<string | null> {
    const pagado = await this.tienePagosRegistrados(id);
    return motivoBloqueo(await this.facturaVigente(id), pagado);
  }

  private async exigirEditable(id: number) {
    const motivo = await this.motivoBloqueoDe(id);
    if (motivo) throw new BadRequestException(motivo);
  }

  /** El motivo de bloqueo de cada viaje de una lista, con dos consultas en total. */
  private async bloqueosDe(ids: number[]): Promise<Map<number, string>> {
    const mapa = new Map<number, string>();
    if (!ids.length) return mapa;
    try {
      const facturas = await this.prisma.$queryRaw<{ custodiaId: number; numero: string | null }[]>`
        SELECT v."custodiaId", f."numero" FROM "ContabFacturaViaje" v JOIN "ContabFactura" f ON f."id" = v."facturaId"
        WHERE v."custodiaId" = ANY(${ids}::int[]) AND f."estado" <> 'ANULADA'`;
      const pagos = await this.prisma.$queryRaw<{ custodiaId: number }[]>`
        SELECT DISTINCT "custodiaId" FROM "ContabPagoCustodia" WHERE "custodiaId" = ANY(${ids}::int[])`;
      const porViaje = new Map((facturas ?? []).map((f) => [f.custodiaId, f]));
      const pagados = new Set((pagos ?? []).map((p) => p.custodiaId));
      for (const id of ids) {
        const motivo = motivoBloqueo(porViaje.get(id), pagados.has(id));
        if (motivo) mapa.set(id, motivo);
      }
    } catch (err) {
      this.logger.warn(`No se pudo revisar qué viajes están facturados o pagados: ${(err as Error).message}`);
    }
    return mapa;
  }

  // Editar un viaje (2026-11-16): antes solo se podía crear, cambiar de estado o eliminar. Se corrige lo que llega;
  // el estado NO se toca aquí (tiene su propia ruta). Lo que ya no aplica al tipo final se limpia: un viaje que
  // deja de ser de hacienda pierde la hacienda y los sacos, y uno que deja de ser de puerto, sus contenedores.
  async update(id: number, dto: UpdateCustodiaDto, companyId: number, userId?: number) {
    const actual = await this.findOne(id, companyId);
    if (actual.estado === 'ANULADO') {
      throw new BadRequestException('Este viaje está anulado y no se edita. Reactívalo primero si hace falta.');
    }
    const data: Record<string, any> = {};

    // Facturado o pagado: no se cambia lo que mueve dinero (tipo, cliente, personal, fechas). El formulario manda todos
    // los campos, así que solo cuenta lo que de verdad cambia.
    const igual = (nuevo: unknown, viejo: unknown) => String(nuevo ?? '').trim() === String(viejo ?? '').trim();
    const clienteIdFinal = dto.clienteId !== undefined ? (dto.clienteId ?? null) : (actual.clienteId ?? null);
    const cambiaDinero =
      (dto.tipoCustodia !== undefined &&
        dto.tipoCustodia.toUpperCase().replace(/\s+/g, '_') !== actual.tipoCustodia) ||
      clienteIdFinal !== (actual.clienteId ?? null) ||
      // Sin cliente del Directorio, el cliente es el nombre escrito.
      (clienteIdFinal === null && dto.cliente !== undefined && !igual(dto.cliente, actual.cliente)) ||
      (
        [
          'choferName', 'custodio1Name', 'custodio2Name', 'custodio3Name', 'custodio4Name',
          'choferCedula', 'custodio1Cedula', 'custodio2Cedula', 'custodio3Cedula', 'custodio4Cedula',
        ] as const
      ).some((k) => dto[k] !== undefined && !igual(dto[k], (actual as any)[k])) ||
      (['fechaHoraSalida', 'fechaHoraLlegada'] as const).some((k) => k in dto && !mismoMinuto(dto[k], actual[k]));
    const motivo = await this.motivoBloqueoDe(id);
    if (motivo && cambiaDinero) throw new BadRequestException(motivo);

    // El número de guía lo asigna el servidor al crear y no se cambia al editar (con la numeración automática).
    // Sin ella (specs que arman el servicio a mano) se conserva la edición anterior.
    if (!this.numeracion && dto.numeroGuia !== undefined) {
      const guia = dto.numeroGuia.trim();
      if (!guia) throw new BadRequestException('El número de guía es requerido.');
      if (guia !== actual.numeroGuia) {
        const repetida = await this.prisma.custodia.findUnique({ where: { numeroGuia: guia } });
        if (repetida && repetida.id !== id) {
          throw new BadRequestException('El número de guía ya existe.');
        }
      }
      data.numeroGuia = guia;
    }
    if (dto.tipoCustodia !== undefined) {
      data.tipoCustodia = dto.tipoCustodia.toUpperCase().replace(/\s+/g, '_');
    }
    for (const campo of [
      'choferName', 'custodio1Name', 'custodio2Name',
    ] as const) {
      if (dto[campo] !== undefined) {
        const v = dto[campo]!.trim();
        if (!v) throw new BadRequestException('Chofer y custodios no pueden quedar vacíos.');
        data[campo] = v;
      }
    }
    // Custodios 3 y 4: pueden quedar vacíos (quitar al custodio).
    for (const campo of ['custodio3Name', 'custodio4Name'] as const) {
      if (dto[campo] !== undefined) data[campo] = (dto[campo] ?? '').trim();
    }
    for (const campo of [
      'choferCedula', 'custodio1Cedula', 'custodio2Cedula', 'custodio3Cedula', 'custodio4Cedula',
      'placa', 'direccionSalida', 'direccionLlegada',
    ] as const) {
      if (dto[campo] !== undefined) data[campo] = (dto[campo] ?? '').trim();
    }
    for (const campo of ['patrulla', 'ciudadSalida', 'ciudadLlegada'] as const) {
      if (dto[campo] !== undefined) data[campo] = (dto[campo] ?? '').trim() || null;
    }
    if ('fechaHoraSalida' in dto) {
      data.fechaHoraSalida = dto.fechaHoraSalida ? new Date(dto.fechaHoraSalida) : null;
    }
    if ('fechaHoraLlegada' in dto) {
      data.fechaHoraLlegada = dto.fechaHoraLlegada ? new Date(dto.fechaHoraLlegada) : null;
    }
    if ('fechaHoraSalida' in dto || 'fechaHoraLlegada' in dto) {
      this.exigirLlegadaDespuesDeSalida(
        'fechaHoraSalida' in data ? data.fechaHoraSalida : actual.fechaHoraSalida,
        'fechaHoraLlegada' in data ? data.fechaHoraLlegada : actual.fechaHoraLlegada,
      );
    }
    if ('observaciones' in dto) data.observaciones = dto.observaciones?.trim() || null;
    if (dto.intervaloMarcacionMin !== undefined) {
      this.exigirIntervaloMarcacion(dto.intervaloMarcacionMin);
      data.intervaloMarcacionMin = dto.intervaloMarcacionMin ?? null;
    }

    const tipoFinal = data.tipoCustodia ?? actual.tipoCustodia;
    if (tipoFinal === 'HACIENDA') {
      if ('nombreHacienda' in dto) data.nombreHacienda = dto.nombreHacienda?.trim() || null;
      if ('cantidadSacos' in dto) data.cantidadSacos = dto.cantidadSacos || null;
    } else {
      data.nombreHacienda = null;
      data.cantidadSacos = null;
    }
    if (tipoFinal === 'PUERTO') {
      if ('contenedores' in dto) data.contenedores = dto.contenedores || [];
    } else {
      data.contenedores = [];
    }

    // Chofer y custodios deben ser personas distintas (misma regla que en el formulario).
    this.exigirCustodiosEnOrden(
      data.custodio3Name ?? actual.custodio3Name,
      data.custodio4Name ?? actual.custodio4Name,
    );
    this.exigirPersonasDistintas([
      { nombre: data.choferName ?? actual.choferName, cedula: data.choferCedula ?? actual.choferCedula },
      { nombre: data.custodio1Name ?? actual.custodio1Name, cedula: data.custodio1Cedula ?? actual.custodio1Cedula },
      { nombre: data.custodio2Name ?? actual.custodio2Name, cedula: data.custodio2Cedula ?? actual.custodio2Cedula },
      { nombre: data.custodio3Name ?? actual.custodio3Name, cedula: data.custodio3Cedula ?? actual.custodio3Cedula },
      { nombre: data.custodio4Name ?? actual.custodio4Name, cedula: data.custodio4Cedula ?? actual.custodio4Cedula },
    ]);

    // El cliente no se puede dejar vacío al editar (un viaje viejo sin cliente puede seguir editándose sin tocarlo).
    if ((dto.clienteId !== undefined || dto.cliente !== undefined) && !dto.clienteId && !(dto.cliente ?? '').trim()) {
      throw new BadRequestException('Elige el cliente del viaje.');
    }

    // Cliente del Directorio, ruta y guía en campo.
    const extra = await this.guias.preparar(companyId, {
      tipo: tipoFinal,
      actual: { clienteId: actual.clienteId, rutaId: actual.rutaId, guia: actual.guia },
      clienteId: dto.clienteId,
      clienteTexto: dto.cliente,
      rutaId: dto.rutaId,
      guia: dto.guia,
      custodios: this.nombresCustodios({
        custodio1Name: data.custodio1Name ?? actual.custodio1Name,
        custodio2Name: data.custodio2Name ?? actual.custodio2Name,
        custodio3Name: data.custodio3Name ?? actual.custodio3Name,
        custodio4Name: data.custodio4Name ?? actual.custodio4Name,
      }),
    });
    if (dto.clienteId !== undefined) data.clienteId = extra.clienteId;
    if ((dto.clienteId !== undefined || dto.cliente !== undefined) && extra.cliente !== undefined) {
      data.cliente = extra.cliente;
    }
    if (dto.rutaId !== undefined) data.rutaId = extra.rutaId;
    // Custodio a cargo (Fase 2), revisado con el personal final del viaje.
    const asignacion = await this.dispositivos?.validarAsignacion(companyId, {
      custodioACargo: dto.custodioACargo,
      actual: { custodioACargo: actual.custodioACargo },
      personal: {
        choferName: data.choferName ?? actual.choferName,
        choferCedula: data.choferCedula ?? actual.choferCedula,
        custodio1Name: data.custodio1Name ?? actual.custodio1Name,
        custodio1Cedula: data.custodio1Cedula ?? actual.custodio1Cedula,
        custodio2Name: data.custodio2Name ?? actual.custodio2Name,
        custodio2Cedula: data.custodio2Cedula ?? actual.custodio2Cedula,
        custodio3Name: data.custodio3Name ?? actual.custodio3Name,
        custodio3Cedula: data.custodio3Cedula ?? actual.custodio3Cedula,
        custodio4Name: data.custodio4Name ?? actual.custodio4Name,
        custodio4Cedula: data.custodio4Cedula ?? actual.custodio4Cedula,
      },
    });
    if (asignacion?.custodioACargo !== undefined) data.custodioACargo = asignacion.custodioACargo;
    if (dto.guia !== undefined || tipoFinal !== actual.tipoCustodia) data.guia = extra.guia as any;
    if (extra.columnas) {
      data.nombreHacienda = extra.columnas.nombreHacienda;
      data.cantidadSacos = extra.columnas.cantidadSacos;
      data.contenedores = extra.columnas.contenedores;
    }

    // Bloqueado: lo que mueve dinero se deja exactamente como está (ni segundos ni el nombre del cliente).
    if (motivo) {
      for (const k of ['fechaHoraSalida', 'fechaHoraLlegada', 'cliente', 'clienteId']) delete data[k];
    }

    const actualizada = await this.prisma.custodia.update({ where: { id }, data });
    await this.anotarPuntoSalida(companyId, id, actualizada.clienteId, dto, actualizada.clienteId !== actual.clienteId);
    // Mientras el viaje no sale, la hora que se edita es la programada; ya en camino se corrige la real y la programada se conserva.
    if ('fechaHoraSalida' in data && actual.estado === 'LISTO_PARA_CUSTODIAR') {
      await this.guardarHoraProgramada(id, actualizada.fechaHoraSalida);
    }
    // Historial: qué datos de la guía del cliente cambió la oficina (si el viaje ya está en curso, el custodio también lo ve).
    if (dto.guia !== undefined) {
      try {
        const u = userId ? await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } }) : null;
        await this.guias.registrarCambiosGuia(this.prisma, {
          companyId, custodiaId: id, origen: 'OFICINA', autor: u?.fullName ?? 'Oficina', antes: actual.guia, despues: extra.guia,
        });
      } catch (err) {
        this.logger.warn(`No se pudo anotar el historial de cambios de la guía ${actual.numeroGuia}: ${(err as Error).message}`);
      }
    }
    // Cambiar «Marcar cada» con el viaje en camino reajusta la próxima marcación del seguimiento abierto.
    if (dto.intervaloMarcacionMin !== undefined && actualizada.estado === 'EN_CAMINO') {
      await this.seguimiento?.cambiarIntervalo(id, companyId, dto.intervaloMarcacionMin ?? null);
    }
    return actualizada;
  }

  // La misma persona no puede ir dos veces en un viaje. Se identifica por la cédula y, si no la tiene (la cédula es
  // opcional, 2026-11-17), por el nombre sin importar mayúsculas: igual que Contabilidad (`clavePersona`).
  private exigirPersonasDistintas(personas: { nombre?: string | null; cedula?: string | null }[]) {
    const claves = personas
      .map((p) => (p.cedula ?? '').trim() || (p.nombre ?? '').trim().toLowerCase())
      .filter(Boolean);
    if (new Set(claves).size < claves.length) {
      throw new BadRequestException('Chofer y custodios deben ser personas distintas.');
    }
  }

  // Un viaje solo AVANZA al paso siguiente o VUELVE al inicio (2026-11-16, pedido de Leidy): no se salta pasos
  // ni retrocede de a uno. Volver al inicio saca el viaje de lo que se paga en Contabilidad (solo cuenta «Llegó»).
  // Al marcar «Salió» o «Llegó» se guarda la hora REAL (la que elige la persona, que no siempre alcanza a marcar a
  // tiempo; por defecto, ahora). Esa hora decide a qué día y mes cuenta el viaje en Contabilidad. Al volver al
  // inicio se borra la hora de llegada: el viaje todavía no llegó.
  async updateEstado(id: number, estado: string, companyId: number, fecha?: string) {
    const validEstados = ['LISTO_PARA_CUSTODIAR', 'EN_CAMINO', 'LLEGO'];
    if (!validEstados.includes(estado)) {
      throw new BadRequestException(
        `Estado inválido. Opciones: ${validEstados.join(', ')}`,
      );
    }
    const actual = await this.findOne(id, companyId);
    if (actual.estado === 'ANULADO') {
      throw new BadRequestException('Este viaje está anulado. Reactívalo primero para cambiar su estado.');
    }
    if (estado === 'LISTO_PARA_CUSTODIAR') await this.exigirEditable(id);
    const data = this.datosCambioEstado(actual, estado, fecha);
    // Antes de que «Salió» sobrescriba la hora, se asegura la programada (viajes anteriores a la columna que no la tengan).
    if (estado === 'EN_CAMINO') {
      await this.prisma.$executeRaw`
        UPDATE "Custodia" SET "horaProgramadaSalida" = "fechaHoraSalida" AT TIME ZONE 'UTC'
        WHERE "id" = ${id} AND "horaProgramadaSalida" IS NULL AND "fechaHoraSalida" IS NOT NULL`.catch(() => 0);
    }
    // Una persona puede tener viajes programados, pero solo uno en camino (2026-12-07; antes por celular).
    if (estado === 'EN_CAMINO' && this.dispositivos) {
      await this.dispositivos.exigirPersonalLibre(companyId, id);
    }
    if (!this.seguimiento) return this.prisma.custodia.update({ where: { id }, data });
    // Al salir arranca el seguimiento (marcaciones y alarmas); al llegar o volver al inicio se cierra. Todo junto.
    const seguimiento = this.seguimiento;
    return this.prisma.$transaction(async (tx) => {
      const actualizada = await tx.custodia.update({ where: { id }, data });
      if (estado === 'EN_CAMINO') {
        await seguimiento.iniciar(tx, actualizada, actualizada.fechaHoraSalida ?? new Date());
      } else {
        await seguimiento.cerrar(tx, id);
      }
      return actualizada;
    });
  }

  /**
   * Las reglas de un cambio de estado y lo que hay que guardar (estado + hora real). Las usan la oficina
   * (`updateEstado`) y el celular del custodio (eventos SALIDA y LLEGADA), para que sean una sola.
   */
  datosCambioEstado(
    actual: { estado: string; fechaHoraSalida: Date | null },
    estado: string,
    fecha?: string,
  ): Record<string, any> {
    const permitidos = TRANSICIONES[actual.estado] ?? [];
    if (!permitidos.includes(estado)) {
      throw new BadRequestException(
        actual.estado === estado
          ? 'El viaje ya está en ese estado.'
          : 'Un viaje solo puede pasar al paso siguiente o volver al inicio.',
      );
    }
    const data: Record<string, any> = { estado };
    if (estado === 'LISTO_PARA_CUSTODIAR') {
      data.fechaHoraLlegada = null;
    } else {
      const momento = fecha ? new Date(fecha) : new Date();
      if (Number.isNaN(momento.getTime())) {
        throw new BadRequestException('La fecha y hora no son válidas.');
      }
      // Un margen de 5 minutos por relojes desfasados; más allá, sería registrar algo que aún no pasa.
      if (momento.getTime() > Date.now() + 5 * 60 * 1000) {
        throw new BadRequestException('La fecha y hora no pueden ser futuras.');
      }
      if (estado === 'EN_CAMINO') {
        data.fechaHoraSalida = momento;
      } else {
        if (actual.fechaHoraSalida && momento < actual.fechaHoraSalida) {
          throw new BadRequestException('La llegada no puede ser anterior a la salida.');
        }
        data.fechaHoraLlegada = momento;
      }
    }
    return data;
  }

  private async clavesDeArchivos(id: number): Promise<string[]> {
    if (!this.archivos) return [];
    try {
      const fotos = await this.prisma.$queryRaw<{ claveArchivo: string; claveMiniatura: string }[]>`
        SELECT "claveArchivo", "claveMiniatura" FROM "CustodiaFoto" WHERE "custodiaId" = ${id} AND "borradaEn" IS NULL`;
      const firmas = await this.prisma.$queryRaw<{ claveImagen: string }[]>`
        SELECT "claveImagen" FROM "CustodiaFirma" WHERE "custodiaId" = ${id}`;
      return [...fotos.flatMap((f) => [f.claveArchivo, f.claveMiniatura]), ...firmas.map((f) => f.claveImagen)];
    } catch (err) {
      // Si las tablas de campo aún no existen no hay nada que borrar.
      this.logger.warn(`No se pudieron listar los archivos del viaje ${id}: ${(err as Error).message}`);
      return [];
    }
  }

  private async borrarArchivos(claves: string[]) {
    for (const clave of claves) {
      try {
        await this.archivos!.borrar(clave);
      } catch (err) {
        this.logger.warn(`No se pudo borrar el archivo ${clave}: ${(err as Error).message}`);
      }
    }
  }

  /** Cuántas filas hay en una tabla de campo/cobro para este viaje (0 si la tabla aún no existe). */
  private async contarFilas(tabla: string, id: number, extra = ''): Promise<number> {
    try {
      const filas = await this.prisma.$queryRawUnsafe<{ n: number }[]>(
        `SELECT COUNT(*)::int AS "n" FROM "${tabla}" WHERE "custodiaId" = $1 ${extra}`,
        id,
      );
      return filas?.[0]?.n ?? 0;
    } catch {
      return 0;
    }
  }

  /**
   * Qué pasa si se quita este viaje (2026-12-22): con movimiento (salió, llegó, tiene fotos, firmas, registros de ruta o
   * un cobro) no se elimina, se ANULA con motivo. Eliminar queda para el que todavía no empezó.
   */
  async infoAnulacion(id: number, companyId: number) {
    const v = await this.findOne(id, companyId);
    const [pagos, facturado, cobro, eventos, fotos, firmas] = await Promise.all([
      this.contarFilas('ContabPagoCustodia', id),
      this.contarFilas('ContabFacturaViaje', id),
      this.contarFilas('ContabCobroViaje', id),
      this.contarFilas('CustodiaEvento', id),
      this.contarFilas('CustodiaFoto', id, 'AND "borradaEn" IS NULL'),
      this.contarFilas('CustodiaFirma', id),
    ]);
    const llego = v.estado === 'LLEGO';
    const conMovimiento =
      v.estado !== 'LISTO_PARA_CUSTODIAR' || eventos + fotos + firmas + cobro + pagos + facturado > 0;
    return {
      estado: v.estado,
      anulado: v.estado === 'ANULADO',
      conMovimiento,
      /** Llegó y todavía no está facturado ni pagado: aparece en «Viajes por cobrar». */
      cobroPendiente: llego && facturado === 0 && pagos === 0,
      pagos,
      facturado: facturado > 0,
      fotos,
      firmas,
    };
  }

  /** Anula el viaje con un motivo: queda visible como «Anulado», sin cobro y fuera de las cifras. */
  async anular(id: number, companyId: number, userId: number | undefined, motivoCrudo: unknown) {
    const v = await this.findOne(id, companyId);
    if (v.estado === 'ANULADO') throw new BadRequestException('Este viaje ya está anulado.');
    const motivo = typeof motivoCrudo === 'string' ? motivoCrudo.trim().slice(0, 300) : '';
    if (motivo.length < 3) throw new BadRequestException('Escribe el motivo de la anulación (mínimo 3 letras).');
    await this.exigirEditable(id);
    const antes = v.estado;
    const seguimiento = this.seguimiento;
    return this.prisma.$transaction(async (tx) => {
      const actualizada = await tx.custodia.update({
        where: { id },
        data: {
          estado: 'ANULADO',
          anuladoMotivo: motivo,
          anuladoEn: new Date(),
          anuladoPor: userId ?? null,
          anuladoEstadoPrevio: antes,
        },
      });
      if (seguimiento) await seguimiento.cerrar(tx, id);
      return actualizada;
    });
  }

  /**
   * A qué estado vuelve un viaje anulado: EXACTAMENTE al que tenía antes de anularlo (`anuladoEstadoPrevio`). Un viaje
   * anulado antes de que se guardara ese dato se deduce de lo que se registró en el celular (llegada, salida o nada).
   */
  private async estadoAlReactivar(v: { id: number; anuladoEstadoPrevio?: string | null }): Promise<'LISTO_PARA_CUSTODIAR' | 'EN_CAMINO' | 'LLEGO'> {
    const previo = String(v.anuladoEstadoPrevio ?? '');
    if (previo === 'LISTO_PARA_CUSTODIAR' || previo === 'EN_CAMINO' || previo === 'LLEGO') return previo;
    if ((await this.contarFilas('CustodiaEvento', v.id, "AND \"tipo\" = 'LLEGADA'")) > 0) return 'LLEGO';
    if ((await this.contarFilas('CustodiaEvento', v.id, "AND \"tipo\" = 'SALIDA'")) > 0) return 'EN_CAMINO';
    return 'LISTO_PARA_CUSTODIAR';
  }

  /**
   * Deshace una anulación (2026-12-22): el viaje vuelve al estado que tenía antes de anularlo, con su hora de salida y su
   * hora de llegada intactas. Si iba en camino, el seguimiento se abre de nuevo desde ahora (la próxima marcación toca
   * dentro de un intervalo completo: no suena una alarma de golpe). Si estaba listo para salir queda como estaba.
   */
  async reactivar(id: number, companyId: number) {
    const v = await this.findOne(id, companyId);
    if (v.estado !== 'ANULADO') throw new BadRequestException('Este viaje no está anulado.');
    const destino = await this.estadoAlReactivar(v as { id: number; anuladoEstadoPrevio?: string | null });
    const seguimiento = this.seguimiento;
    return this.prisma.$transaction(async (tx) => {
      const actualizada = await tx.custodia.update({
        where: { id },
        data: {
          estado: destino,
          anuladoMotivo: null,
          anuladoEn: null,
          anuladoPor: null,
          anuladoEstadoPrevio: null,
        },
      });
      if (destino === 'EN_CAMINO' && seguimiento) await seguimiento.iniciar(tx, actualizada, new Date());
      return actualizada;
    });
  }

  /**
   * Eliminar (2026-12-22): se puede con cualquier viaje, porque a menudo son pruebas. Un viaje CON movimiento (salió, llegó,
   * fotos, firmas, registros de ruta o cobro) pide además escribir su guía (`confirmarGuia`). Si tiene pagos o factura NO se
   * borra: hay que deshacerlos primero en Contabilidad (así no quedan pagos ni facturas apuntando a un viaje que ya no existe).
   * Se borra también el precio anotado para el cobro, que no tiene llave al viaje y quedaría huérfano.
   */
  async remove(id: number, companyId: number, confirmarGuia?: string) {
    const v = await this.findOne(id, companyId);
    const info = await this.infoAnulacion(id, companyId);
    await this.exigirEditable(id);
    if (info.conMovimiento && (confirmarGuia ?? '').trim().toUpperCase() !== String(v.numeroGuia).trim().toUpperCase()) {
      throw new BadRequestException(
        `Este viaje ya tuvo movimiento (salió, llegó, tiene fotos, firmas o cobro). Para eliminarlo escribe su guía (${v.numeroGuia}) para confirmar.`,
      );
    }
    // Las filas de fotos y firmas se van con el viaje (ON DELETE CASCADE); sus archivos hay que borrarlos aparte.
    const claves = await this.clavesDeArchivos(id);
    try {
      await this.prisma.$executeRaw`DELETE FROM "ContabCobroViajeLog" WHERE "custodiaId" = ${id}`;
      await this.prisma.$executeRaw`DELETE FROM "ContabCobroViaje" WHERE "custodiaId" = ${id}`;
    } catch (err) {
      // Si las tablas del cobro aún no existen en esta base, no hay nada que limpiar.
      this.logger.warn(`No se pudo limpiar el precio del cobro del viaje ${id}: ${(err as Error).message}`);
    }
    const borrado = await this.prisma.custodia.delete({ where: { id } });
    await this.borrarArchivos(claves);
    return borrado;
  }

  /**
   * Guardias para elegir chofer y custodios (2026-12-08): salen del listado PROPIO de Operaciones y Custodias
   * (tabla "OpGuardia"), ya no del padrón de RRHH ni de Drive. Solo los activos. La cédula es opcional: quien aún no la
   * tiene llega con la cédula vacía y `sinCedula: true`. El `status` fijo 'Inscrito' conserva el formato de siempre.
   */
  async getAvailableCustodios(companyId: number) {
    // Primero quienes tienen marcada la casilla «Es custodio» de su ficha y después el resto del personal, cada grupo por nombre.
    // Nunca se bloquea armar un viaje: cualquiera de los dos grupos se puede elegir (2026-12-14).
    const filas = await this.prisma.$queryRaw<{ nombre: string; cedula: string | null; esCustodio: boolean }[]>`
      SELECT "nombre", "cedula", "esCustodio" FROM "OpGuardia"
      WHERE "companyId" = ${companyId} AND "activo" = true AND ("areaOrg" = 'SEGURIDAD' OR "esCustodio" = true) AND btrim("nombre") <> ''
      ORDER BY "esCustodio" DESC, lower("nombre")`;
    // La base ya los trae en ese orden; se separa también aquí para que el orden no dependa de ella.
    const ordenadas = [...filas.filter((f) => f.esCustodio), ...filas.filter((f) => !f.esCustodio)];
    return ordenadas.map((f) => ({
      name: f.nombre,
      cedula: f.cedula ?? '',
      sinCedula: !f.cedula,
      esCustodio: !!f.esCustodio,
      status: 'Inscrito',
      lastSyncAt: null as Date | null,
    }));
  }

  // Dashboard OPERATIVO (2026-11-16): cifras del mes elegido (viajes, estados, tipos, personal, clientes), la
  // tendencia de los últimos 6 meses y quiénes y qué clientes concentran los viajes. Sin dinero: eso vive en
  // Contabilidad. Un viaje cuenta en el mes de su salida (o, sin hora de salida, de su registro), día de Ecuador.
  async getDashboardStats(companyId: number, mes?: string) {
    const mesObjetivo = esMesValido(mes) ? mes : mesActualEcuador();
    const meses = ultimosMeses(mesObjetivo, 6);
    const viajes = await this.prisma.custodia.findMany({
      where: {
        companyId,
        // Los viajes anulados no cuentan en ninguna cifra.
        estado: { not: 'ANULADO' },
        ...dondeFechaViaje(
          rangoDiasEcuador(diasDelMes(meses[0]).desde, diasDelMes(mesObjetivo).hasta),
        ),
      },
    });
    const delMes = viajes.filter((c) => mesDeViaje(c) === mesObjetivo);
    const finalizadas = delMes.filter((c) => c.estado === 'LLEGO');

    const porTipoMap: Record<string, { tipo: string; cantidad: number }> = {
      HACIENDA: { tipo: 'HACIENDA', cantidad: 0 },
      PUERTO: { tipo: 'PUERTO', cantidad: 0 },
      VIP: { tipo: 'VIP', cantidad: 0 },
    };
    // «Programado» (salida futura) y «Listo para salir» son el mismo estado guardado (LISTO_PARA_CUSTODIAR): se separan por la hora.
    const porEstadoMap: Record<string, number> = {
      PROGRAMADO: 0,
      LISTO: 0,
      EN_CAMINO: 0,
      LLEGO: 0,
    };
    const ahora = new Date();
    for (const c of delMes) {
      const clave = claveEstadoViaje(c.estado, c.fechaHoraSalida, ahora);
      if (porEstadoMap[clave] !== undefined) porEstadoMap[clave]++;
      if (porTipoMap[c.tipoCustodia]) porTipoMap[c.tipoCustodia].cantidad++;
    }

    // Tendencia: viajes por mes y tipo.
    const porMes = meses.map((m) => ({
      mes: m,
      etiqueta: etiquetaMes(m),
      total: 0,
      HACIENDA: 0,
      PUERTO: 0,
      VIP: 0,
    }));
    const porMesMap = new Map(porMes.map((f) => [f.mes, f]));
    for (const c of viajes) {
      const f = porMesMap.get(mesDeViaje(c));
      if (!f) continue;
      f.total++;
      if (c.tipoCustodia in f) (f as any)[c.tipoCustodia]++;
    }

    // Personal y clientes del mes.
    const personas = new Map<string, { nombre: string; viajes: number }>();
    const clientes = new Map<string, number>();
    for (const c of delMes) {
      const nombreCliente = (c.cliente ?? '').trim() || 'Sin cliente';
      clientes.set(nombreCliente, (clientes.get(nombreCliente) ?? 0) + 1);
      for (const [nombre, cedula] of [
        [c.choferName, c.choferCedula],
        [c.custodio1Name, c.custodio1Cedula],
        [c.custodio2Name, c.custodio2Cedula],
        [c.custodio3Name, c.custodio3Cedula],
        [c.custodio4Name, c.custodio4Cedula],
      ]) {
        const clave = (cedula || nombre || '').trim();
        if (!clave) continue;
        const p = personas.get(clave) ?? { nombre: (nombre ?? '').trim() || clave, viajes: 0 };
        p.viajes++;
        personas.set(clave, p);
      }
    }

    return {
      periodo: { mes: mesObjetivo, ...diasDelMes(mesObjetivo) },
      kpis: {
        total_viajes: delMes.length,
        viajes_finalizados: finalizadas.length,
        en_camino: porEstadoMap.EN_CAMINO,
        empleados_activos: personas.size,
        clientes_atendidos: clientes.size,
      },
      por_tipo: Object.values(porTipoMap),
      por_estado: Object.entries(porEstadoMap).map(([estado, cantidad]) => ({
        estado,
        cantidad,
      })),
      por_mes: porMes,
      por_cliente: [...clientes.entries()]
        .map(([cliente, n]) => ({ cliente, viajes: n }))
        // Todos: la pantalla muestra los 6 primeros y deja ver el resto.
        .sort((a, b) => b.viajes - a.viajes),
      por_persona: [...personas.values()].sort((a, b) => b.viajes - a.viajes).slice(0, 6),
    };
  }
}
