import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { CustodiasService } from './custodias.service';
import { CustodiasConfigService, type CampoGuia } from './custodias-config.service';
import { CustodiasGuiaService } from './custodias-guia.service';
import { CustodiasSeguimientoService, type AlertaNueva } from './custodias-seguimiento.service';
import { CustodiasEnvioService } from './custodias-envio.service';
import { CustodiasInicioService } from './custodias-inicio.service';
import { MAX_MOTIVO_PARADA } from './custodias-seguimiento.util';
import { segundosParaVerDetalle } from './custodias-detalle-campo.util';
import { CustodiaArchivosService } from './custodia-archivos.storage';
import { CustodiasCampoAuthService, type SesionAutenticada } from './custodias-campo-auth.service';
import { personaACargo, personasDelViaje } from './custodias-dispositivos.service';
import { leerJson } from './custodias-campo.util';
import { fotosPedidasDeViaje } from './custodias-fotos-pedidas.util';
import {
  MAX_CONTENEDORES,
  MAX_HACIENDAS,
  ID_GUIA_CLIENTE,
  MAX_GUIA_CLIENTE,
  MAX_NUMERO_SELLO,
  MAX_SELLOS,
  MAX_TIPO_SELLO,
  type GuiaCustodia,
  type GuiaSello,
  type ValorCampo,
} from './custodia-guia.types';
import { esIdSelloCampo, sellosEfectivos, sellosGuardados } from './custodias-sellos.util';
import { cargaFaltante, guiaConCargaDeColumnas } from './custodias-carga.util';
import {
  ETIQUETA_ROL,
  MAX_FIRMA_BYTES,
  MENSAJE_FIRMA_PESADA,
  MAX_FOTO_BYTES,
  MAX_ITEMS_EVENTOS,
  MAX_MINIATURA_BYTES,
  MOMENTOS_FIRMA_CAMPO,
  momentoFirmaEquipo,
  etiquetaACargo,
  MOMENTOS_FOTO,
  ORIGENES_FOTO,
  TIPOS_EVENTO,
  TIPOS_NOVEDAD,
  claveFirma,
  claveFoto,
  decodificarBase64,
  errorDeHora,
  esClientUuid,
  esJpeg,
  esPng,
  fechaDe,
  latitud,
  longitud,
  precision,
  tokenSesionDeCabecera,
  texto,
  textoOpcional,
} from './custodias-campo-seguridad.util';

const MAX_FOTOS_POR_VIAJE = 300;
/** Lo que se tomó antes de la llegada pero llega tarde (sin señal) se acepta hasta este margen después de ella. */
const MARGEN_TRAS_LLEGADA_MS = 10 * 60_000;
/** Las observaciones sobre los datos del viaje se aceptan hasta un día después de la llegada. */
import { ETIQUETA_NOVEDAD } from './custodias-cobro-hechos.util';
import { anotarSalidaDeCampo, direccionesParaElegir } from './custodias-direcciones.util';

const MARGEN_OBSERVACION_MS = 24 * 3600_000;
/** Operaciones de carga (contenedores, haciendas, sellos) que se aceptan en un solo envío. */
const MAX_OPERACIONES_CARGA = 30;
const ENLACE_VIAJES = '/custodias/viajes';

interface ViajeFila {
  id: number;
  companyId: number;
  numeroGuia: string;
  tipo: string;
  estado: string;
  createdAt: Date;
  updatedAt: Date;
  fechaHoraSalida: Date | null;
  fechaHoraLlegada: Date | null;
  rutaId: number | null;
  clienteId: number | null;
  guia: unknown;
  direccionLlegada: string | null;
  ciudadLlegada: string | null;
  contenedores: string[] | null;
  nombreHacienda: string | null;
  cantidadSacos: number | null;
  intervaloMarcacionMin: number | null;
  /** Fase 2: el viaje arrancó solo con la primera foto y la salida del celular aún no lo confirmó. */
  inicioAutomaticoEn?: Date | null;
}

interface EntradaEvento {
  clientUuid: string;
  tipo: string;
  ocurridoEn: Date;
  lat: number | null;
  lng: number | null;
  precisionM: number | null;
  puntoId: number | null;
  texto: string | null;
  novedadTipo: string | null;
  /** Solo en la LLEGADA: dónde llegaron, si el custodio lo escribió (Operaciones a veces no conoce el destino). */
  direccionLlegada: string | null;
  ciudadLlegada: string | null;
  /** Solo en la LLEGADA: por qué se cerró sin la firma del cliente (2026-12-22). */
  sinFirmaMotivo: string | null;
  /** {intacta} en MARCACION; {motivo, autorizada} en NOVEDAD con novedadTipo PARADA; null en los demás. */
  datos: Record<string, unknown> | null;
}

export interface ArchivoSubido {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

const tieneValor = (v: ValorCampo | undefined): boolean =>
  v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');

const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Los campos obligatorios que llena el custodio y siguen vacíos (con su nombre y dónde), para exigirlos al llegar. */
export function camposFaltantes(guia: GuiaCustodia | null | undefined, tipo: string, campos: CampoGuia[]): string[] {
  const g = guia ?? {};
  const faltan: string[] = [];
  for (const c of campos) {
    // AMBOS (oficina y custodio) no se exige al llegar: la oficina también puede completarlo después.
    if (!c.activo || !c.obligatorio || c.llenaQuien !== 'CUSTODIO') continue;
    if (c.tipoServicio !== tipo && c.tipoServicio !== 'TODOS') continue;
    // Los sellos ya no se exigen como campos: el custodio los registra en la lista «Sellos» del celular (2026-12-03).
    if (c.esSello) continue;
    const id = String(c.id);
    if (c.bloque === 'GENERAL') {
      if (!tieneValor(g.campos?.[id])) faltan.push(`«${c.nombre}»`);
    } else if (c.bloque === 'CONTENEDOR') {
      (g.contenedores ?? []).forEach((x, i) => {
        if (!tieneValor(x.campos?.[id])) faltan.push(`«${c.nombre}» (contenedor ${i + 1})`);
      });
    } else if (c.bloque === 'HACIENDA') {
      (g.haciendas ?? []).forEach((x, i) => {
        if (!tieneValor(x.campos?.[id])) faltan.push(`«${c.nombre}» (hacienda ${i + 1})`);
      });
    }
  }
  return faltan;
}

/** Un viaje terminado todavía acepta lo que se tomó durante el recorrido y llegó tarde por falta de señal. */
export function aceptaTrasLlegada(
  viaje: { estado: string; fechaHoraLlegada: Date | null; updatedAt: Date },
  instante: Date,
  margenMs: number = MARGEN_TRAS_LLEGADA_MS,
): boolean {
  if (viaje.estado !== 'LLEGO') return true;
  const llegada = (viaje.fechaHoraLlegada ?? viaje.updatedAt).getTime();
  return instante.getTime() <= llegada + margenMs;
}

/**
 * Lo que hace el celular del custodio (2026-11-24, Fase 2): ver su viaje, marcar salida/puntos/novedades/llegada,
 * subir fotos y firmas y completar datos de la guía. El servidor revalida TODO: la hora que vale es la del momento
 * en el celular, y cada elemento lleva un `clientUuid` para que reenviarlo no duplique nada.
 */
@Injectable()
export class CustodiasCampoService {
  private readonly logger = new Logger(CustodiasCampoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: CustodiasCampoAuthService,
    private readonly config: CustodiasConfigService,
    private readonly guias: CustodiasGuiaService,
    private readonly custodias: CustodiasService,
    private readonly archivos: CustodiaArchivosService,
    private readonly permissions: PermissionsService,
    private readonly notificaciones: NotificationsService,
    private readonly seguimiento: CustodiasSeguimientoService,
    private readonly envio: CustodiasEnvioService,
    // Fase 2: la primera foto de SALIDA inicia sola un viaje que ya pasó de hora. Opcional por los specs.
    @Optional() private readonly inicio?: CustodiasInicioService,
  ) {}

  // ───────────────────────────── Estado y viaje ─────────────────────────────

  /**
   * Lo que la pantalla pregunta al abrir: si su sesión (cédula y PIN) sigue valiendo, el viaje que ve y el teléfono de
   * Operaciones de la empresa. Sin sesión válida no se sabe de qué empresa es nadie: responde todo vacío.
   */
  async estado(cabeceraSesion: unknown) {
    const token = tokenSesionDeCabecera(cabeceraSesion);
    const sesion = token ? await this.auth.autenticarSesion(token) : null;
    if (!sesion) return { telefonoOperaciones: null, viaje: null, sesion: null };
    // 2026-12-22: el viaje que se ve es el de la sesión (no siempre el «elegido»): así el custodio con dos viajes en el día
    // puede pasar del que terminó al siguiente. `viajes` es «Mis viajes de hoy».
    const { lista } = await this.auth.viajesDePersona(sesion.companyId, sesion.cedula);
    const viaje = lista.find((v) => v.id === sesion.custodiaId) ?? null;
    const cfg = await this.config.leerConfig(sesion.companyId);
    const ids = lista.map((v) => v.id);
    const sinFirma = ids.length
      ? await this.prisma.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "Custodia" WHERE "id" = ANY(${ids}::int[]) AND "companyId" = ${sesion.companyId}
            AND "cierreSinFirmaMotivo" IS NOT NULL`
      : [];
    const sinFirmaIds = new Set(sinFirma.map((f) => f.id));
    return {
      telefonoOperaciones: cfg.telefonoOperaciones ?? null,
      viaje: viaje
        ? {
            id: viaje.id,
            numeroGuia: viaje.numeroGuia,
            tipo: viaje.tipoCustodia,
            estado: viaje.estado,
            cliente: (viaje.cliente ?? '').trim(),
          }
        : null,
      viajes: lista.map((v) => {
        const segundosParaVer = segundosParaVerDetalle(v.estado, v.fechaHoraSalida, cfg.horasDetalleCampo);
        const oculto = segundosParaVer > 0;
        return {
          id: v.id,
          numeroGuia: v.numeroGuia,
          tipo: v.tipoCustodia,
          estado: v.estado,
          cliente: (v.cliente ?? '').trim(),
          // Muy antes de la salida no se dice la hora (misma regla que el detalle del viaje).
          fechaHoraSalida: oculto ? null : (v.fechaHoraSalida?.toISOString() ?? null),
          fechaHoraLlegada: v.fechaHoraLlegada?.toISOString() ?? null,
          cerradoSinFirma: sinFirmaIds.has(v.id),
          verDesdeEnSegundos: segundosParaVer,
        };
      }),
      sesion: { nombre: sesion.nombre, rol: sesion.rol },
    };
  }

  /** «Pasar a mi siguiente viaje»: la sesión sigue igual y apunta al viaje elegido (que debe ser uno de los suyos). */
  cambiarViaje(sesion: SesionAutenticada, cuerpo: unknown) {
    const id = esObjeto(cuerpo) ? cuerpo.custodiaId : undefined;
    return this.auth.cambiarViaje(sesion, id);
  }

  private async cargarViaje(sesion: SesionAutenticada) {
    const viaje = await this.prisma.custodia.findFirst({ where: { id: sesion.custodiaId, companyId: sesion.companyId } });
    if (!viaje) throw this.auth.mensajeSesionInvalida();
    return viaje;
  }

  /** La vista RESTRINGIDA del viaje para el celular: sin cédulas, correos, montos ni otros viajes. */
  async viaje(sesion: SesionAutenticada) {
    const v = await this.cargarViaje(sesion);
    const tipo = String(v.tipoCustodia);
    // Un viaje de antes de la guía digital muestra su carga desde las columnas de siempre.
    const guia = guiaConCargaDeColumnas((esObjeto(v.guia) ? v.guia : {}) as GuiaCustodia, tipo, v);

    const [ruta, cfg, firmaMomento, campos, eventos, fotos, firmas, sinFirmaFilas] = await Promise.all([
      this.guias.rutaDeViaje(sesion.companyId, v.rutaId),
      this.config.leerConfig(sesion.companyId),
      this.guias.firmaEfectiva(sesion.companyId, v.guia, v.clienteId, String(v.tipoCustodia)),
      this.config.listarCampos(sesion.companyId, false),
      this.prisma.$queryRaw<
        {
          clientUuid: string;
          tipo: string;
          puntoId: number | null;
          novedadTipo: string | null;
          texto: string | null;
          ocurridoEn: Date;
          autorNombre: string | null;
        }[]
      >`
        SELECT "clientUuid", "tipo", "puntoId", "novedadTipo", "texto", "ocurridoEn", "autorNombre" FROM "CustodiaEvento"
        WHERE "custodiaId" = ${v.id} ORDER BY "ocurridoEn" ASC, "id" ASC`,
      this.prisma.$queryRaw<
        {
          clientUuid: string;
          momento: string;
          puntoId: number | null;
          eventoUuid: string | null;
          etiqueta: string | null;
          tomadaEn: Date;
        }[]
      >`
        SELECT "clientUuid", "momento", "puntoId", "eventoUuid", "etiqueta", "tomadaEn" FROM "CustodiaFoto"
        WHERE "custodiaId" = ${v.id} AND "borradaEn" IS NULL ORDER BY "tomadaEn" ASC, "id" ASC`,
      this.prisma.$queryRaw<{ momento: string; nombre: string; cargo: string | null; firmadaEn: Date }[]>`
        SELECT "momento", "nombre", "cargo", "firmadaEn" FROM "CustodiaFirma"
        WHERE "custodiaId" = ${v.id} ORDER BY "firmadaEn" ASC`,
      this.prisma.$queryRaw<{ motivo: string | null }[]>`
        SELECT "cierreSinFirmaMotivo" AS "motivo" FROM "Custodia" WHERE "id" = ${v.id} AND "companyId" = ${sesion.companyId}`,
    ]);
    // Si la llegada se cerró sin la firma del cliente, el celular lo dice en el resumen del viaje terminado.
    const cerradoSinFirmaMotivo = String(v.estado) === 'LLEGO' ? (sinFirmaFilas[0]?.motivo ?? null) : null;

    // M-087: muy antes de la salida el celular no recibe la ruta, el contenedor ni la hora (solo guía, cliente y personal).
    const segundosParaVer = segundosParaVerDetalle(String(v.estado), v.fechaHoraSalida, cfg.horasDetalleCampo);
    if (segundosParaVer > 0) {
      return {
        id: v.id,
        numeroGuia: v.numeroGuia,
        tipo,
        estado: v.estado,
        creadoEn: v.createdAt,
        fechaHoraSalida: null,
        fechaHoraLlegada: null,
        cliente: { nombre: (v.cliente ?? '').trim() },
        contactoSitio: null,
        salida: { ciudad: '', direccion: '' },
        llegada: { ciudad: '', direccion: '' },
        patrulla: '',
        placa: '',
        personal: personasDelViaje(v).map((p) => ({ rol: p.rol, etiqueta: ETIQUETA_ROL[p.rol], nombre: p.nombre })),
        // Quien va a cargo es el único que firma por el equipo (decisión de Leidy, 2026-12-18).
        aCargo: personaACargo(v)?.rol ?? null,
        ruta: null,
        guia: { numeroGuiaCliente: '', campos: {}, contenedores: [], furgon: null, haciendas: [], sellos: [] },
        tiposSello: cfg.tiposSello,
        campos: [],
        firmaMomento,
        firmaObligatoria: cfg.firmaObligatoria,
        telefonoOperaciones: cfg.telefonoOperaciones,
        fotosPedidas: { SALIDA: [], LLEGADA: [] },
        fotos: [],
        firmas: [],
        novedades: [],
        observaciones: [],
        puntosLibres: [],
        soloLectura: true,
        // La pantalla muestra «aún no disponible» y vuelve a preguntar cuando falte este tiempo.
        detalleOculto: true,
        horasDetalle: cfg.horasDetalleCampo,
        segundosParaVer,
      };
    }

    // Marcaciones periódicas: cada cuánto, cuándo toca la próxima y las ya hechas (sin cédulas ni teléfonos).
    const seguimiento = await this.seguimiento.bloqueCelular(v, cfg);

    // La última marca de cada punto de la ruta.
    const marcas = new Map<number, Date>();
    for (const e of eventos) {
      if (e.tipo === 'PUNTO' && e.puntoId) marcas.set(e.puntoId, e.ocurridoEn);
    }

    return {
      id: v.id,
      numeroGuia: v.numeroGuia,
      tipo,
      estado: v.estado,
      // Para que el celular sepa desde cuándo vale la fecha de una foto de la galería.
      creadoEn: v.createdAt,
      fechaHoraSalida: v.fechaHoraSalida,
      fechaHoraLlegada: v.fechaHoraLlegada,
      cliente: { nombre: (v.cliente ?? '').trim() },
      contactoSitio: guia.contactoSitio ?? null,
      salida: { ciudad: v.ciudadSalida ?? '', direccion: v.direccionSalida ?? '' },
      // Solo si el viaje se creó sin lugar de salida: las del cliente, para elegir en el celular.
      direccionesSalida: !(v.direccionSalida ?? '').trim() && v.estado !== 'LLEGO' && v.estado !== 'ANULADO'
        ? await direccionesParaElegir(this.prisma, sesion.companyId, v.clienteId)
        : [],
      llegada: { ciudad: v.ciudadLlegada ?? '', direccion: v.direccionLlegada ?? '' },
      patrulla: v.patrulla ?? '',
      placa: v.placa ?? '',
      // Sin cédulas: solo el puesto y el nombre.
      personal: personasDelViaje(v).map((p) => ({ rol: p.rol, etiqueta: ETIQUETA_ROL[p.rol], nombre: p.nombre })),
      // Quien va a cargo es el único que firma por el equipo (decisión de Leidy, 2026-12-18).
      aCargo: personaACargo(v)?.rol ?? null,
      ruta: ruta
        ? {
            nombre: ruta.nombre,
            puntos: ruta.puntos.map((p) => ({
              id: p.id,
              orden: p.orden,
              nombre: p.nombre,
              minutosDesdeAnterior: p.minutosDesdeAnterior,
              // Las coordenadas del punto (si la oficina las puso) ayudan a no preguntar «¿Estás detenido?» cerca de él.
              lat: p.lat,
              lng: p.lng,
              marcadoEn: marcas.get(p.id)?.toISOString() ?? null,
            })),
          }
        : null,
      guia: {
        numeroGuiaCliente: guia.numeroGuiaCliente ?? '',
        campos: guia.campos ?? {},
        // Del chofer del cabezal y del furgón solo el nombre: la cédula se queda en la oficina.
        contenedores: (guia.contenedores ?? []).map((c) => ({
          numero: c.numero,
          choferNombre: c.choferNombre,
          placaCabezal: c.placaCabezal,
          guia: c.guia,
          lote: c.lote,
          cabina: c.cabina ?? null,
          campos: c.campos ?? {},
        })),
        furgon: guia.furgon ? { placa: guia.furgon.placa, choferNombre: guia.furgon.choferNombre } : null,
        haciendas: (guia.haciendas ?? []).map((h) => ({
          nombre: h.nombre,
          guia: h.guia,
          sacos: h.sacos,
          campos: h.campos ?? {},
        })),
        // Los de la oficina (por confirmar) y los que registró el custodio, ya juntos; ver custodias-sellos.util.ts.
        sellos: sellosEfectivos(guia),
      },
      // Los tipos de sello que se ofrecen (sin «Otro», que el celular siempre agrega al final).
      tiposSello: cfg.tiposSello,
      campos: campos
        .filter((c) => c.activo && (c.tipoServicio === tipo || c.tipoServicio === 'TODOS'))
        .map((c) => ({
          id: c.id,
          bloque: c.bloque,
          nombre: c.nombre,
          tipo: c.tipo,
          opciones: c.opciones,
          obligatorio: c.obligatorio,
          llenaQuien: c.llenaQuien,
          esSello: c.esSello,
          orden: c.orden,
        })),
      firmaMomento,
      firmaObligatoria: cfg.firmaObligatoria,
      telefonoOperaciones: cfg.telefonoOperaciones,
      // Las fotos que se piden en este tipo de viaje, al salir y al llegar (la pantalla no las tiene escritas).
      fotosPedidas: fotosPedidasDeViaje(cfg.fotosPedidas, tipo),
      fotos: fotos.map((f) => ({
        clientUuid: f.clientUuid,
        momento: f.momento,
        puntoId: f.puntoId,
        eventoUuid: f.eventoUuid,
        etiqueta: f.etiqueta,
        tomadaEn: f.tomadaEn,
      })),
      // Solo el nombre y el cargo de quien firmó: la cédula de esa persona se queda en la oficina.
      firmas: firmas.map((f) => ({ momento: f.momento, nombre: f.nombre, cargo: f.cargo ?? '', firmadaEn: f.firmadaEn })),
      novedades: eventos
        .filter((e) => e.tipo === 'NOVEDAD')
        .map((e) => ({ clientUuid: e.clientUuid, novedadTipo: e.novedadTipo, texto: e.texto, ocurridoEn: e.ocurridoEn })),
      // Lo que el custodio avisó que está mal o distinto en los datos del viaje (solo para la oficina; no sale en el PDF).
      observaciones: eventos
        .filter((e) => e.tipo === 'OBSERVACION')
        .map((e) => ({ clientUuid: e.clientUuid, texto: e.texto, ocurridoEn: e.ocurridoEn, autorNombre: e.autorNombre })),
      // Puntos no previstos que el custodio anotó (sin punto de la ruta).
      puntosLibres: eventos
        .filter((e) => e.tipo === 'PUNTO' && !e.puntoId)
        .map((e) => ({ clientUuid: e.clientUuid, texto: e.texto, ocurridoEn: e.ocurridoEn })),
      soloLectura: v.estado === 'LLEGO' || v.estado === 'ANULADO',
      cerradoSinFirmaMotivo,
      seguimiento,
    };
  }

  // ───────────────────────────── Eventos ─────────────────────────────

  private validarEvento(crudo: unknown): EntradaEvento {
    if (!esObjeto(crudo)) throw new BadRequestException('El registro no es válido.');
    if (!esClientUuid(crudo.clientUuid)) throw new BadRequestException('El registro no es válido.');
    const tipo = typeof crudo.tipo === 'string' ? crudo.tipo : '';
    if (!(TIPOS_EVENTO as readonly string[]).includes(tipo)) throw new BadRequestException('El tipo de registro no es válido.');
    const ocurridoEn = fechaDe(crudo.ocurridoEn);
    if (!ocurridoEn) throw new BadRequestException('La hora del registro no es válida.');
    let puntoId: number | null = null;
    if (crudo.puntoId !== undefined && crudo.puntoId !== null) {
      if (typeof crudo.puntoId !== 'number' || !Number.isInteger(crudo.puntoId) || crudo.puntoId <= 0) {
        throw new BadRequestException('El punto no es válido.');
      }
      puntoId = crudo.puntoId;
    }
    let novedadTipo: string | null = null;
    if (tipo === 'NOVEDAD') {
      novedadTipo = typeof crudo.novedadTipo === 'string' ? crudo.novedadTipo : '';
      if (!(TIPOS_NOVEDAD as readonly string[]).includes(novedadTipo)) {
        throw new BadRequestException('Elige el tipo de novedad.');
      }
    }
    const textoEvento = textoOpcional(crudo.texto, 500);
    if (tipo === 'OBSERVACION' && !textoEvento) throw new BadRequestException('Escribe la observación.');
    // Datos extra de la marcación periódica y de la parada (Fase C).
    let datos: Record<string, unknown> | null = null;
    const crudoDatos = esObjeto(crudo.datos) ? crudo.datos : {};
    if (tipo === 'MARCACION') {
      if (typeof crudoDatos.intacta !== 'boolean') {
        throw new BadRequestException('Indica si la carga y los sellos se ven intactos.');
      }
      if (!crudoDatos.intacta && !textoEvento) throw new BadRequestException('Cuenta qué encontraste en la carga.');
      datos = { intacta: crudoDatos.intacta };
    } else if (tipo === 'NOVEDAD' && novedadTipo === 'PARADA') {
      const motivo = texto(crudoDatos.motivo, MAX_MOTIVO_PARADA);
      if (!motivo) throw new BadRequestException('Elige el motivo de la parada.');
      if (typeof crudoDatos.autorizada !== 'boolean') {
        throw new BadRequestException('Indica si la parada estaba autorizada.');
      }
      datos = { motivo, autorizada: crudoDatos.autorizada };
    }
    const esLlegada = tipo === 'LLEGADA';
    return {
      clientUuid: crudo.clientUuid,
      tipo,
      ocurridoEn,
      lat: latitud(crudo.lat),
      lng: longitud(crudo.lng),
      precisionM: precision(crudo.precisionM),
      puntoId,
      texto: textoEvento,
      novedadTipo,
      direccionLlegada: esLlegada ? textoOpcional(crudo.direccionLlegada, 200) : null,
      ciudadLlegada: esLlegada ? textoOpcional(crudo.ciudadLlegada, 100) : null,
      sinFirmaMotivo: esLlegada ? textoOpcional(crudo.sinFirmaMotivo, 300) : null,
      datos,
    };
  }

  /** Procesa un lote de registros. Cada uno responde aparte; reenviar uno ya guardado responde ok sin duplicar. */
  async eventos(sesion: SesionAutenticada, cuerpo: unknown) {
    const items = esObjeto(cuerpo) ? cuerpo.items : undefined;
    if (!Array.isArray(items) || items.length === 0) throw new BadRequestException('No hay registros para guardar.');
    if (items.length > MAX_ITEMS_EVENTOS) {
      throw new BadRequestException(`Máximo ${MAX_ITEMS_EVENTOS} registros por envío.`);
    }

    // Se guardan en el orden en que pasaron (salida, puntos, llegada), no en el que llegaron.
    const orden: Record<string, number> = { SALIDA: 0, PUNTO: 1, NOVEDAD: 1, OBSERVACION: 1, MARCACION: 1, LLEGADA: 2 };
    const preparados = items.map((crudo, indice) => {
      try {
        return { indice, ok: true as const, entrada: this.validarEvento(crudo), clientUuid: undefined as string | undefined };
      } catch (err) {
        const uuid = esObjeto(crudo) && typeof crudo.clientUuid === 'string' ? crudo.clientUuid : '';
        return { indice, ok: false as const, error: this.mensajeDe(err), clientUuid: uuid };
      }
    });
    const validos = preparados
      .filter((p): p is Extract<(typeof preparados)[number], { ok: true }> => p.ok)
      .sort(
        (a, b) =>
          a.entrada.ocurridoEn.getTime() - b.entrada.ocurridoEn.getTime() ||
          orden[a.entrada.tipo] - orden[b.entrada.tipo] ||
          a.indice - b.indice,
      );

    const contexto = await this.contextoDeEventos(sesion);
    const resultados = new Map<number, { clientUuid: string; ok: boolean; error?: string }>();
    for (const p of preparados) {
      if (!p.ok) resultados.set(p.indice, { clientUuid: p.clientUuid ?? '', ok: false, error: p.error });
    }
    for (const p of validos) {
      try {
        await this.procesarEvento(sesion, p.entrada, contexto);
        resultados.set(p.indice, { clientUuid: p.entrada.clientUuid, ok: true });
      } catch (err) {
        if (err instanceof HttpException && err.getStatus() < 500) {
          resultados.set(p.indice, { clientUuid: p.entrada.clientUuid, ok: false, error: this.mensajeDe(err) });
        } else {
          // Algo del servidor: no se responde «ok:false» (el celular lo quitaría de su cola); que reintente el lote.
          this.logger.error(`No se pudo guardar el registro ${p.entrada.clientUuid}: ${(err as Error).message}`);
          throw new ServiceUnavailableException('No se pudo guardar. Se reintentará más tarde.');
        }
      }
    }
    return { resultados: items.map((_, i) => resultados.get(i)!) };
  }

  private mensajeDe(err: unknown): string {
    if (err instanceof HttpException) {
      const r = err.getResponse();
      const m = typeof r === 'string' ? r : (r as { message?: unknown }).message;
      return Array.isArray(m) ? 'El registro no es válido.' : String(m ?? err.message);
    }
    return 'No se pudo guardar.';
  }

  /** Lo que se consulta una vez por lote: si la firma es obligatoria y cuándo, y los datos que debe llenar el custodio. */
  private async contextoDeEventos(sesion: SesionAutenticada) {
    const v = await this.cargarViaje(sesion);
    const [cfg, firmaMomento, campos] = await Promise.all([
      this.config.leerConfig(sesion.companyId),
      this.guias.firmaEfectiva(sesion.companyId, v.guia, v.clienteId, String(v.tipoCustodia)),
      this.config.listarCampos(sesion.companyId, false),
    ]);
    return { firmaObligatoria: cfg.firmaObligatoria, firmaMomento, campos };
  }

  private async procesarEvento(
    sesion: SesionAutenticada,
    e: EntradaEvento,
    ctx: { firmaObligatoria: boolean; firmaMomento: string; campos: CampoGuia[] },
  ) {
    // Alertas nuevas que salieron de este registro (carga alterada, parada no autorizada): se avisan al terminar.
    const alertas: AlertaNueva[] = [];
    const aviso = await this.prisma.$transaction(async (tx) => {
      // El viaje se bloquea mientras se decide: dos envíos a la vez no pueden marcar dos veces la salida.
      const filas = await tx.$queryRaw<ViajeFila[]>`
        SELECT "id", "companyId", "numeroGuia", "tipoCustodia"::text AS "tipo", "estado"::text AS "estado",
               "createdAt", "updatedAt", "fechaHoraSalida", "fechaHoraLlegada", "rutaId", "clienteId", "guia",
               "direccionLlegada", "ciudadLlegada", "contenedores", "nombreHacienda", "cantidadSacos",
               "intervaloMarcacionMin", "inicioAutomaticoEn"
        FROM "Custodia" WHERE "id" = ${sesion.custodiaId} AND "companyId" = ${sesion.companyId} FOR UPDATE`;
      const v = filas[0];
      if (!v) throw this.auth.mensajeSesionInvalida();

      const previo = await tx.$queryRaw<{ custodiaId: number }[]>`
        SELECT "custodiaId" FROM "CustodiaEvento" WHERE "clientUuid" = ${e.clientUuid}`;
      if (previo[0]) {
        if (previo[0].custodiaId !== v.id) throw new BadRequestException('Ese registro no corresponde a este viaje.');
        return null; // ya estaba guardado: repetirlo es ok
      }

      const errHora = errorDeHora(e.ocurridoEn, v.createdAt);
      if (errHora) throw new BadRequestException(errHora);
      if (v.estado === 'ANULADO') throw new BadRequestException('La oficina anuló este viaje.');
      // Con el viaje terminado solo se acepta una observación sobre sus datos, hasta un día después de la llegada.
      if (v.estado === 'LLEGO' && (e.tipo !== 'OBSERVACION' || !aceptaTrasLlegada(v, e.ocurridoEn, MARGEN_OBSERVACION_MS))) {
        throw new BadRequestException('El viaje ya terminó.');
      }

      let puntoNombre: string | null = null;
      let cambio: Record<string, any> | null = null;
      // Fase 2: la salida del celular confirma un viaje que ya había arrancado solo con la primera foto (no es un error).
      const confirmaInicioAuto = e.tipo === 'SALIDA' && v.estado === 'EN_CAMINO' && !!v.inicioAutomaticoEn;

      if (e.tipo === 'SALIDA') {
        if (v.estado !== 'LISTO_PARA_CUSTODIAR' && !confirmaInicioAuto) throw new BadRequestException('El viaje ya salió.');
        if (ctx.firmaObligatoria && ['SALIDA', 'AMBOS'].includes(ctx.firmaMomento)) {
          if (!(await this.hayFirma(tx, v.id, 'SALIDA'))) throw new BadRequestException('Falta la firma de entrega en origen');
        }
        if (confirmaInicioAuto) {
          // Se queda la hora real que marcó el custodio y se quita la marca de «inicio automático».
          if (e.ocurridoEn.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('La fecha y hora no pueden ser futuras.');
          cambio = { fechaHoraSalida: e.ocurridoEn };
          await tx.$executeRaw`UPDATE "Custodia" SET "inicioAutomaticoEn" = NULL WHERE "id" = ${v.id}`;
        } else {
          // Fase 2: antes de sobrescribirla con la real, se asegura la hora programada.
          await tx.$executeRaw`
            UPDATE "Custodia" SET "horaProgramadaSalida" = "fechaHoraSalida" AT TIME ZONE 'UTC'
            WHERE "id" = ${v.id} AND "horaProgramadaSalida" IS NULL AND "fechaHoraSalida" IS NOT NULL`;
          cambio = this.custodias.datosCambioEstado(v, 'EN_CAMINO', e.ocurridoEn.toISOString());
        }
      } else if (e.tipo === 'PUNTO') {
        if (v.estado !== 'EN_CAMINO') throw new BadRequestException('Primero marca la salida del viaje.');
        if (e.puntoId) {
          puntoNombre = await this.nombreDePunto(tx, v.rutaId, e.puntoId);
          if (!puntoNombre) throw new BadRequestException('Ese punto no es de la ruta de este viaje.');
        } else if (!e.texto) {
          throw new BadRequestException('Escribe dónde estás para anotar un punto no previsto.');
        } else {
          puntoNombre = e.texto;
        }
      } else if (e.tipo === 'LLEGADA') {
        if (v.estado !== 'EN_CAMINO') throw new BadRequestException('Primero marca la salida del viaje.');
        if (ctx.firmaObligatoria && ['LLEGADA', 'AMBOS'].includes(ctx.firmaMomento)) {
          if (!(await this.hayFirma(tx, v.id, 'LLEGADA'))) throw new BadRequestException('Falta la firma de recepción en destino');
        }
        const guia = leerJson<GuiaCustodia>(v.guia, {});
        // La carga (contenedores u haciendas) la registra el custodio: sin ella no se puede llegar.
        const faltan = [...cargaFaltante(guia, v.tipo, v), ...camposFaltantes(guia, v.tipo, ctx.campos)];
        if (faltan.length) throw new BadRequestException(`Faltan datos por completar: ${faltan.join(', ')}.`);
        cambio = this.custodias.datosCambioEstado(v, 'LLEGO', e.ocurridoEn.toISOString());
        // El lugar de llegada que escribió el custodio solo se guarda si la oficina no lo tenía: lo de la oficina manda.
        if (e.direccionLlegada && !(v.direccionLlegada ?? '').trim()) cambio.direccionLlegada = e.direccionLlegada;
        if (e.ciudadLlegada && !(v.ciudadLlegada ?? '').trim()) cambio.ciudadLlegada = e.ciudadLlegada;
        // Cerrado sin la firma del cliente (no estaba, no quiso): queda el motivo y la oficina lo ve marcado. Si la firma sí
        // está guardada, el motivo no aplica.
        if (e.sinFirmaMotivo && !(await this.hayFirma(tx, v.id, 'LLEGADA'))) cambio.cierreSinFirmaMotivo = e.sinFirmaMotivo;
      } else if (e.tipo === 'MARCACION') {
        if (v.estado !== 'EN_CAMINO') throw new BadRequestException('Primero marca la salida del viaje.');
      } else if (e.tipo === 'NOVEDAD') {
        if (e.novedadTipo === 'OTRO' && !e.texto) throw new BadRequestException('Cuenta qué pasó en la novedad.');
      }

      await tx.$executeRaw`
        INSERT INTO "CustodiaEvento"
          ("custodiaId", "companyId", "clientUuid", "tipo", "puntoId", "puntoNombre", "novedadTipo", "texto",
           "ocurridoEn", "lat", "lng", "precisionM", "autorCedula", "autorNombre", "dispositivoId", "datos")
        VALUES (${v.id}, ${v.companyId}, ${e.clientUuid}, ${e.tipo}, ${e.puntoId}, ${puntoNombre}, ${e.novedadTipo},
                ${e.texto}, ${e.ocurridoEn}, ${e.lat}, ${e.lng}, ${e.precisionM}, ${sesion.cedula}, ${sesion.nombre},
                ${sesion.dispositivoId}, ${e.datos ? JSON.stringify(e.datos) : null}::jsonb)
        ON CONFLICT ("clientUuid") DO NOTHING`;
      if (cambio) await tx.custodia.update({ where: { id: v.id }, data: cambio });

      // Marcaciones y alarmas (Fase C): la salida abre el seguimiento; todo evento con coordenadas alimenta el mapa y
      // la «última señal»; la marcación adelanta la próxima; la llegada cierra el seguimiento.
      const salida = { id: v.id, companyId: v.companyId };
      if (e.tipo === 'SALIDA' && !confirmaInicioAuto) {
        await this.seguimiento.iniciar(tx, { ...salida, intervaloMarcacionMin: v.intervaloMarcacionMin }, e.ocurridoEn);
      }
      if (e.tipo !== 'OBSERVACION') await this.seguimiento.alRegistrarEventoConUbicacion(tx, salida, e);
      if (e.tipo === 'MARCACION') {
        await this.seguimiento.asegurarAbierto(tx, { ...salida, intervaloMarcacionMin: v.intervaloMarcacionMin }, e.ocurridoEn);
        await this.seguimiento.alRegistrarMarcacion(tx, v.id, e.ocurridoEn);
        if (e.datos?.intacta === false) {
          const a = await this.seguimiento.alertaDeEvento(tx, {
            companyId: v.companyId,
            custodiaId: v.id,
            tipo: 'CARGA_ALTERADA',
            eventoUuid: e.clientUuid,
            lat: e.lat,
            lng: e.lng,
          });
          if (a) alertas.push(a);
        }
      }
      if (e.tipo === 'NOVEDAD' && e.novedadTipo === 'PARADA') {
        await this.seguimiento.alRegistrarParada(tx, v.id);
        if (e.datos?.autorizada === false) {
          const a = await this.seguimiento.alertaDeEvento(tx, {
            companyId: v.companyId,
            custodiaId: v.id,
            tipo: 'PARADA_NO_AUTORIZADA',
            eventoUuid: e.clientUuid,
            lat: e.lat,
            lng: e.lng,
          });
          if (a) alertas.push(a);
        }
      }
      if (e.tipo === 'LLEGADA') await this.seguimiento.cerrar(tx, v.id, e.ocurridoEn);

      // Una parada autorizada solo queda anotada; la no autorizada avisa con su alerta.
      if (e.tipo === 'NOVEDAD' && e.novedadTipo === 'PARADA') return null;
      if (e.tipo === 'NOVEDAD') return { clase: 'NOVEDAD' as const, guia: v.numeroGuia, tipo: e.novedadTipo!, texto: e.texto };
      if (e.tipo === 'OBSERVACION') return { clase: 'OBSERVACION' as const, guia: v.numeroGuia, tipo: '', texto: e.texto };
      return null;
    });

    if (aviso?.clase === 'NOVEDAD') await this.avisarNovedad(sesion, aviso);
    if (aviso?.clase === 'OBSERVACION') await this.avisarObservacion(sesion, aviso);
    await this.seguimiento.notificarAlertas(alertas);
    // Fase D: al llegar, el servidor envía solo los documentos al cliente (según la configuración de la empresa). No
    // espera nada del cliente ni falla la llegada: `alLlegar` captura todo y envía una sola vez por viaje.
    if (e.tipo === 'LLEGADA') await this.envio.alLlegar(sesion.custodiaId, sesion.companyId);
  }

  private async hayFirma(tx: { $queryRaw: PrismaService['$queryRaw'] }, custodiaId: number, momento: string) {
    const f = await tx.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CustodiaFirma" WHERE "custodiaId" = ${custodiaId} AND "momento" = ${momento} LIMIT 1`;
    return f.length > 0;
  }

  private async nombreDePunto(tx: { $queryRaw: PrismaService['$queryRaw'] }, rutaId: number | null, puntoId: number) {
    if (!rutaId) return null;
    const f = await tx.$queryRaw<{ nombre: string }[]>`
      SELECT "nombre" FROM "CustodiaRutaPunto" WHERE "id" = ${puntoId} AND "rutaId" = ${rutaId}`;
    return f[0]?.nombre ?? null;
  }

  /** Aviso en la app a quienes pueden escribir en Operaciones. Si falla, el registro ya quedó guardado. */
  private async avisarNovedad(
    sesion: SesionAutenticada,
    n: { guia: string; tipo: string; texto: string | null },
  ) {
    try {
      const destinos = await this.permissions.getCompanyUserIdsWithWriteAccess(sesion.companyId, 'CUSTODIAS');
      const detalle = n.texto ? ` — ${n.texto}` : '';
      for (const userId of destinos) {
        await this.notificaciones.create({
          userId,
          companyId: sesion.companyId,
          title: `Novedad en la custodia ${n.guia}`,
          message: `${sesion.nombre} reportó: ${ETIQUETA_NOVEDAD[n.tipo] ?? n.tipo}${detalle}`.slice(0, 600),
          link: `${ENLACE_VIAJES}?ver=${encodeURIComponent(n.guia)}`,
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar la novedad de la custodia ${n.guia}: ${(err as Error).message}`);
    }
  }

  /** Aviso en la app: el custodio dice que algo de los datos del viaje está mal o distinto. */
  private async avisarObservacion(sesion: SesionAutenticada, o: { guia: string; texto: string | null }) {
    try {
      const destinos = await this.permissions.getCompanyUserIdsWithWriteAccess(sesion.companyId, 'CUSTODIAS');
      for (const userId of destinos) {
        await this.notificaciones.create({
          userId,
          companyId: sesion.companyId,
          title: `Observación del custodio en la custodia ${o.guia}`,
          message: `${sesion.nombre} dice: ${o.texto ?? ''}`.slice(0, 600),
          link: `${ENLACE_VIAJES}?ver=${encodeURIComponent(o.guia)}`,
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar la observación de la custodia ${o.guia}: ${(err as Error).message}`);
    }
  }

  // ───────────────────────────── Ubicación ─────────────────────────────

  /** Puntos de ubicación automáticos del celular (y latido); la regla de quietud vive en el servicio de seguimiento. */
  ubicaciones(sesion: SesionAutenticada, cuerpo: unknown) {
    return this.seguimiento.recibirUbicaciones(sesion, cuerpo);
  }

  // ───────────────────────────── Fotos ─────────────────────────────

  async subirFoto(
    sesion: SesionAutenticada,
    foto: ArchivoSubido | undefined,
    miniatura: ArchivoSubido | undefined,
    datosCrudo: unknown,
  ) {
    let datos: unknown = datosCrudo;
    if (typeof datosCrudo === 'string') {
      try {
        datos = JSON.parse(datosCrudo);
      } catch {
        throw new BadRequestException('Los datos de la foto no son válidos.');
      }
    }
    if (!esObjeto(datos)) throw new BadRequestException('Los datos de la foto no son válidos.');
    if (!esClientUuid(datos.clientUuid)) throw new BadRequestException('Los datos de la foto no son válidos.');
    const momento = typeof datos.momento === 'string' ? datos.momento : '';
    if (!(MOMENTOS_FOTO as readonly string[]).includes(momento)) throw new BadRequestException('El momento de la foto no es válido.');
    const tomadaEn = fechaDe(datos.tomadaEn);
    if (!tomadaEn) throw new BadRequestException('La hora de la foto no es válida.');
    let puntoId: number | null = null;
    if (datos.puntoId !== undefined && datos.puntoId !== null) {
      if (typeof datos.puntoId !== 'number' || !Number.isInteger(datos.puntoId) || datos.puntoId <= 0) {
        throw new BadRequestException('El punto de la foto no es válido.');
      }
      puntoId = datos.puntoId;
    }
    const eventoUuid = esClientUuid(datos.eventoUuid) ? datos.eventoUuid : null;
    // Sin dato (celular que aún no manda el origen) se entiende que fue con la cámara.
    let origen: string = 'CAMARA';
    if (datos.origen !== undefined && datos.origen !== null) {
      if (typeof datos.origen !== 'string' || !(ORIGENES_FOTO as readonly string[]).includes(datos.origen)) {
        throw new BadRequestException('El origen de la foto no es válido.');
      }
      origen = datos.origen;
    }

    const v = await this.cargarViaje(sesion);
    let tomadaEfectiva = tomadaEn;
    // La fecha de una foto de la galería es la del archivo y puede ser muy vieja: si es anterior al viaje se usa la de ahora.
    if (origen === 'GALERIA' && tomadaEn.getTime() < v.createdAt.getTime() - 24 * 3600_000) tomadaEfectiva = new Date();
    const errHora = errorDeHora(tomadaEfectiva, v.createdAt);
    if (errHora) throw new BadRequestException(errHora);
    if (!aceptaTrasLlegada(v, tomadaEfectiva)) throw new BadRequestException('El viaje ya terminó.');
    if (puntoId && !(await this.nombreDePunto(this.prisma, v.rutaId, puntoId))) {
      throw new BadRequestException('Ese punto no es de la ruta de este viaje.');
    }

    // Reenviar una foto ya guardada no la duplica.
    const previo = await this.prisma.$queryRaw<{ custodiaId: number }[]>`
      SELECT "custodiaId" FROM "CustodiaFoto" WHERE "clientUuid" = ${datos.clientUuid}`;
    if (previo[0]) {
      if (previo[0].custodiaId !== v.id) throw new BadRequestException('Esa foto no corresponde a este viaje.');
      return { ok: true };
    }
    const total = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS "n" FROM "CustodiaFoto" WHERE "custodiaId" = ${v.id}`;
    if ((total[0]?.n ?? 0) >= MAX_FOTOS_POR_VIAJE) {
      throw new BadRequestException('Se alcanzó el máximo de fotos de este viaje.');
    }

    if (!foto || !miniatura) throw new BadRequestException('Falta la foto o su miniatura.');
    if (foto.size > MAX_FOTO_BYTES || !esJpeg(foto.buffer)) throw new BadRequestException('La foto debe ser una imagen JPEG de hasta 1,5 MB.');
    if (miniatura.size > MAX_MINIATURA_BYTES || !esJpeg(miniatura.buffer)) {
      throw new BadRequestException('La miniatura debe ser una imagen JPEG de hasta 200 KB.');
    }

    const claveArchivo = claveFoto(v.companyId, v.id, datos.clientUuid, false);
    const claveMiniatura = claveFoto(v.companyId, v.id, datos.clientUuid, true);
    try {
      await this.archivos.guardar(claveArchivo, foto.buffer, 'image/jpeg');
      await this.archivos.guardar(claveMiniatura, miniatura.buffer, 'image/jpeg');
    } catch (err) {
      this.logger.error(`No se pudo guardar la foto ${datos.clientUuid}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('No se pudo guardar la foto. Se reintentará más tarde.');
    }
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaFoto"
        ("custodiaId", "companyId", "clientUuid", "momento", "puntoId", "eventoUuid", "etiqueta", "comentario",
         "claveArchivo", "claveMiniatura", "contentType", "bytes", "bytesMiniatura", "tomadaEn", "lat", "lng",
         "precisionM", "autorCedula", "autorNombre", "dispositivoId", "origen")
      VALUES (${v.id}, ${v.companyId}, ${datos.clientUuid}, ${momento}, ${puntoId}, ${eventoUuid},
              ${textoOpcional(datos.etiqueta, 60)}, ${textoOpcional(datos.comentario, 500)},
              ${claveArchivo}, ${claveMiniatura}, 'image/jpeg', ${foto.size}, ${miniatura.size}, ${tomadaEfectiva},
              ${latitud(datos.lat)}, ${longitud(datos.lng)}, ${precision(datos.precisionM)},
              ${sesion.cedula}, ${sesion.nombre}, ${sesion.dispositivoId}, ${origen})
      ON CONFLICT ("clientUuid") DO NOTHING`;
    // Fase 2: si ya pasó la hora programada y el viaje no se había iniciado, esta primera foto lo inicia.
    await this.inicio?.alSubirFoto({ id: v.id, companyId: v.companyId }, momento, tomadaEfectiva);
    return { ok: true };
  }

  // ───────────────────────────── Firmas ─────────────────────────────

  async subirFirma(sesion: SesionAutenticada, cuerpo: unknown) {
    if (!esObjeto(cuerpo) || !esClientUuid(cuerpo.clientUuid)) throw new BadRequestException('La firma no es válida.');
    const momentoPedido = typeof cuerpo.momento === 'string' ? cuerpo.momento : '';
    // «EQUIPO»: firma del custodio a cargo (puede ser el chofer). Sigue la MISMA configuración que la del cliente (al
    // salir, al llegar o en los dos; viaje → cliente → tipo de servicio → general) y nunca es obligatoria. El servidor
    // pone su nombre y su cédula (salen del viaje, nunca del celular) y la guarda como `EQUIPO:SALIDA` o `EQUIPO:LLEGADA`.
    const esEquipo = momentoPedido === 'EQUIPO';
    const cuando = typeof cuerpo.cuando === 'string' ? cuerpo.cuando : '';
    const rolEquipo = typeof cuerpo.rol === 'string' ? cuerpo.rol : '';
    if (esEquipo ? !(MOMENTOS_FIRMA_CAMPO as readonly string[]).includes(cuando) : !(MOMENTOS_FIRMA_CAMPO as readonly string[]).includes(momentoPedido)) {
      throw new BadRequestException('El momento de la firma no es válido.');
    }
    let nombre = texto(cuerpo.nombre, 120);
    if (!nombre && !esEquipo) throw new BadRequestException('Escribe el nombre de quien firma.');
    let cedula = texto(cuerpo.cedula, 30);
    let cargo = texto(cuerpo.cargo, 80);
    const firmadaEn = fechaDe(cuerpo.firmadaEn);
    if (!firmadaEn) throw new BadRequestException('La hora de la firma no es válida.');
    // Más pesada que el límite: 413 con un mensaje claro (el celular lo muestra y la firma no se queda en la cola).
    if (typeof cuerpo.imagenPng === 'string' && cuerpo.imagenPng.length > Math.ceil((MAX_FIRMA_BYTES * 4) / 3) + 8) {
      throw new PayloadTooLargeException(MENSAJE_FIRMA_PESADA);
    }
    const imagen = decodificarBase64(cuerpo.imagenPng, MAX_FIRMA_BYTES);
    if (!imagen || !esPng(imagen)) throw new BadRequestException('La imagen de la firma no es válida o es muy grande.');

    const v = await this.cargarViaje(sesion);
    const errHora = errorDeHora(firmadaEn, v.createdAt);
    if (errHora) throw new BadRequestException(errHora);
    if (!aceptaTrasLlegada(v, firmadaEn)) throw new BadRequestException('El viaje ya terminó.');
    let momento = momentoPedido;
    if (esEquipo) {
      // Solo firma quien va a cargo del viaje (puede ser el chofer): los demás custodios no firman.
      const persona = personaACargo(v);
      if (!persona || (rolEquipo && persona.rol !== rolEquipo)) throw new BadRequestException('Solo firma quien va a cargo del viaje.');
      // Solo en el momento que el viaje pide para la firma del cliente (sin firma del cliente, tampoco esta).
      const pide = await this.guias.firmaEfectiva(v.companyId, v.guia, v.clienteId, String(v.tipoCustodia));
      if (pide !== 'AMBOS' && pide !== cuando) throw new BadRequestException('Este viaje no pide la firma del custodio a cargo en ese momento.');
      momento = momentoFirmaEquipo(cuando);
      nombre = persona.nombre;
      cedula = persona.cedula;
      cargo = etiquetaACargo(persona.rol);
    }

    const uuid = cuerpo.clientUuid;
    const otra = await this.prisma.$queryRaw<{ custodiaId: number }[]>`
      SELECT "custodiaId" FROM "CustodiaFirma" WHERE "clientUuid" = ${uuid}`;
    if (otra[0]) {
      if (otra[0].custodiaId !== v.id) throw new BadRequestException('Esa firma no corresponde a este viaje.');
      return { ok: true };
    }
    const existentes = await this.prisma.$queryRaw<{ id: number; claveImagen: string; firmadaEn: Date }[]>`
      SELECT "id", "claveImagen", "firmadaEn" FROM "CustodiaFirma" WHERE "custodiaId" = ${v.id} AND "momento" = ${momento}`;
    // Un reenvío atrasado de una firma vieja no pisa a la más nueva.
    if (existentes.some((x) => x.firmadaEn.getTime() > firmadaEn.getTime())) return { ok: true };

    const clave = claveFirma(v.companyId, v.id, uuid);
    try {
      await this.archivos.guardar(clave, imagen, 'image/png');
    } catch (err) {
      this.logger.error(`No se pudo guardar la firma ${uuid}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('No se pudo guardar la firma. Se reintentará más tarde.');
    }
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaFirma"
        ("custodiaId", "companyId", "clientUuid", "momento", "nombre", "cedula", "cargo", "claveImagen", "firmadaEn",
         "lat", "lng", "autorCedula", "autorNombre", "dispositivoId")
      VALUES (${v.id}, ${v.companyId}, ${uuid}, ${momento}, ${nombre}, ${cedula}, ${cargo}, ${clave}, ${firmadaEn},
              ${latitud(cuerpo.lat)}, ${longitud(cuerpo.lng)}, ${sesion.cedula}, ${sesion.nombre}, ${sesion.dispositivoId})
      ON CONFLICT ("clientUuid") DO NOTHING`;
    // Una firma por momento: la nueva reemplaza a la anterior (su fila y su imagen).
    for (const vieja of existentes) {
      await this.prisma.$executeRaw`DELETE FROM "CustodiaFirma" WHERE "id" = ${vieja.id}`;
      await this.archivos
        .borrar(vieja.claveImagen)
        .catch((err) => this.logger.warn(`No se pudo borrar la firma anterior: ${(err as Error).message}`));
    }
    return { ok: true };
  }

  // ───────────────────────────── Datos de la guía ─────────────────────────────

  /** El custodio completa SOLO los campos que la configuración le asigna; lo demás lo completa la oficina. */
  async completarGuia(sesion: SesionAutenticada, cuerpo: unknown) {
    const cambios = esObjeto(cuerpo) ? cuerpo.cambios : undefined;
    if (!Array.isArray(cambios) || cambios.length === 0) throw new BadRequestException('No hay datos para guardar.');
    if (cambios.length > 100) throw new BadRequestException('Son demasiados datos a la vez.');

    const campos = await this.config.listarCampos(sesion.companyId, true);
    const porId = new Map(campos.map((c) => [String(c.id), c]));
    const v = await this.cargarViaje(sesion);
    const tipo = String(v.tipoCustodia);
    if (v.estado === 'LLEGO') throw new BadRequestException('El viaje ya terminó.');

    // Primero se revisan todos (un dato ajeno rechaza el envío completo); luego se aplican.
    const revisados = cambios.map((c) => {
      if (!esObjeto(c)) throw new BadRequestException('Un dato no es válido.');
      const bloque = typeof c.bloque === 'string' ? c.bloque : '';
      if (!['GENERAL', 'CONTENEDOR', 'HACIENDA'].includes(bloque)) throw new BadRequestException('Un dato no es válido.');
      // El n.º de guía del cliente (campoId «-1») lo puede completar el custodio: el cliente suele entregar su guía en campo.
      if (String(c.campoId) === String(ID_GUIA_CLIENTE)) {
        if (bloque !== 'GENERAL') throw new BadRequestException('Un dato no es válido.');
        const t = texto(c.valor, 1000);
        if (t.length > MAX_GUIA_CLIENTE) throw new BadRequestException(`El número de guía del cliente puede tener hasta ${MAX_GUIA_CLIENTE} caracteres.`);
        return { campo: null, bloque, indice: null as number | null, valor: (t || null) as ValorCampo };
      }
      const campo = typeof c.campoId === 'string' || typeof c.campoId === 'number' ? porId.get(String(c.campoId)) : undefined;
      if (!campo) throw new BadRequestException('Un dato no es válido.');
      if (
        !campo.activo ||
        campo.llenaQuien === 'OFICINA' ||
        campo.bloque !== bloque ||
        (campo.tipoServicio !== tipo && campo.tipoServicio !== 'TODOS')
      ) {
        throw new ForbiddenException('Ese dato lo completa la oficina');
      }
      let indice: number | null = null;
      if (bloque !== 'GENERAL') {
        if (typeof c.indice !== 'number' || !Number.isInteger(c.indice) || c.indice < 0) {
          throw new BadRequestException('Un dato no es válido.');
        }
        indice = c.indice;
      }
      const valor = this.guias.valorDeCampo(campo, c.valor === undefined ? null : c.valor) ?? null;
      if (campo.tipo === 'LISTA' && typeof valor === 'string' && valor && !campo.opciones.includes(valor)) {
        throw new BadRequestException(`«${campo.nombre}»: elige una de las opciones.`);
      }
      return { campo, bloque, indice, valor };
    });

    await this.prisma.$transaction(async (tx) => {
      const filas = await tx.$queryRaw<{ guia: unknown }[]>`
        SELECT "guia" FROM "Custodia" WHERE "id" = ${v.id} AND "companyId" = ${sesion.companyId} FOR UPDATE`;
      if (!filas[0]) throw new NotFoundException('Viaje no encontrado.');
      const guia = leerJson<GuiaCustodia>(filas[0].guia, {});
      const antes = JSON.parse(JSON.stringify(guia)) as GuiaCustodia;
      guia.campos = guia.campos ?? {};
      guia.etiquetas = guia.etiquetas ?? {};
      for (const r of revisados) {
        if (!r.campo) {
          if (r.valor) guia.numeroGuiaCliente = String(r.valor);
          else delete guia.numeroGuiaCliente;
          continue;
        }
        const id = String(r.campo.id);
        if (r.bloque === 'GENERAL') {
          guia.campos[id] = r.valor;
        } else if (r.bloque === 'CONTENEDOR') {
          const destino = guia.contenedores?.[r.indice!];
          if (!destino) throw new BadRequestException('Ese contenedor no existe en el viaje.');
          destino.campos = { ...(destino.campos ?? {}), [id]: r.valor };
        } else {
          const destino = guia.haciendas?.[r.indice!];
          if (!destino) throw new BadRequestException('Esa hacienda no existe en el viaje.');
          destino.campos = { ...(destino.campos ?? {}), [id]: r.valor };
        }
        // La foto de la etiqueta, para que el viaje se lea igual aunque luego se renombre el campo.
        guia.etiquetas[id] = guia.etiquetas[id] ?? {
          nombre: r.campo.nombre,
          tipo: r.campo.tipo,
          bloque: r.campo.bloque,
          enPdf: r.campo.enPdf,
          esSello: r.campo.esSello,
          orden: r.campo.orden,
        };
      }
      await tx.$executeRaw`
        UPDATE "Custodia" SET "guia" = ${JSON.stringify(guia)}::jsonb, "updatedAt" = now() WHERE "id" = ${v.id}`;
      // Historial: quién cambió qué y cuándo (el custodio que usó el celular).
      await this.guias.registrarCambiosGuia(tx, {
        companyId: sesion.companyId, custodiaId: v.id, origen: 'CAMPO', autor: sesion.nombre, antes, despues: guia, campos,
      });
    });
    return { ok: true };
  }

  // ───────────────────────────── Carga: contenedores, haciendas y sellos ─────────────────────────────

  /**
   * El custodio completa la carga desde el celular (2026-12-03): agrega o corrige contenedores y haciendas, y registra,
   * corrige o quita sellos. Cada operación dice cómo debe QUEDAR la cosa (no «suma uno»), así que reenviar un lote
   * que ya llegó no duplica nada. Todo el lote se aplica o no se aplica nada. Solo mientras el viaje no ha llegado.
   */
  async completarCarga(sesion: SesionAutenticada, cuerpo: unknown) {
    const operaciones = esObjeto(cuerpo) ? cuerpo.operaciones : undefined;
    if (!Array.isArray(operaciones) || operaciones.length === 0) throw new BadRequestException('No hay datos para guardar.');
    if (operaciones.length > MAX_OPERACIONES_CARGA) throw new BadRequestException('Son demasiados datos a la vez.');

    const v = await this.cargarViaje(sesion);
    if (v.estado === 'LLEGO') throw new BadRequestException('El viaje ya terminó.');
    const tipo = String(v.tipoCustodia);

    await this.prisma.$transaction(async (tx) => {
      const filas = await tx.$queryRaw<{ guia: unknown; estado: string }[]>`
        SELECT "guia", "estado"::text AS "estado" FROM "Custodia"
        WHERE "id" = ${v.id} AND "companyId" = ${sesion.companyId} FOR UPDATE`;
      if (!filas[0]) throw new NotFoundException('Viaje no encontrado.');
      if (filas[0].estado === 'LLEGO') throw new BadRequestException('El viaje ya terminó.');
      const guia = leerJson<GuiaCustodia>(filas[0].guia, {});
      let tocoContenedores = false;
      let tocoHaciendas = false;
      // Destino que el custodio anota en el camino (2026-12-07): muchas veces nadie lo sabe al salir, se sabe siguiendo
      // a los camiones. Lo que escribe el custodio reemplaza al de la oficina (es el dato real del viaje).
      let destino: { ciudad: string; direccion: string } | null = null;

      for (const op of operaciones) {
        if (!esObjeto(op)) throw new BadRequestException('Un dato no es válido.');
        switch (op.op) {
          // Lugar de salida de un viaje creado sin él (2026-12-30).
          case 'SALIDA_LUGAR':
            await anotarSalidaDeCampo(tx, {
              companyId: sesion.companyId, custodiaId: v.id, direccionId: op.direccionId, direccion: texto(op.direccion, 200),
            });
            break;
          case 'DESTINO': {
            const ciudad = texto(op.ciudad, 100);
            const direccion = texto(op.direccion, 200);
            if (!ciudad && !direccion) throw new BadRequestException('Escribe la ciudad o la dirección del destino.');
            destino = { ciudad, direccion };
            break;
          }
          case 'SELLO':
            // Los sellos son de los contenedores (2026-12-17): en otros servicios se ignoran, sin frenar la cola del celular.
            if (tipo !== 'PUERTO') break;
            await this.ponerSello(tx, guia, op, v.id, sesion.nombre);
            break;
          case 'SELLO_QUITAR':
            this.quitarSello(guia, op, sesion.nombre);
            break;
          case 'CONTENEDOR':
            this.ponerContenedor(guia, op, tipo);
            tocoContenedores = true;
            break;
          case 'HACIENDA':
            this.ponerHacienda(guia, op, tipo);
            tocoHaciendas = true;
            break;
          default:
            throw new BadRequestException('Un dato no es válido.');
        }
      }

      const data: Record<string, any> = { guia };
      // Las columnas de siempre (lista de contenedores, hacienda y sacos) siguen la guía, como al guardar desde la oficina.
      if (tocoContenedores) data.contenedores = (guia.contenedores ?? []).map((c) => c.numero).filter(Boolean);
      if (tocoHaciendas) {
        const sacos = (guia.haciendas ?? []).reduce((suma, h) => suma + (h.sacos ?? 0), 0);
        data.nombreHacienda = guia.haciendas?.[0]?.nombre || null;
        data.cantidadSacos = sacos > 0 ? sacos : null;
      }
      if (destino) {
        // Solo lo que escribió: un campo vacío no borra lo que ya tenía el viaje.
        if (destino.ciudad) data.ciudadLlegada = destino.ciudad;
        if (destino.direccion) data.direccionLlegada = destino.direccion;
      }
      await tx.custodia.update({ where: { id: v.id }, data });
    });
    return { ok: true };
  }

  /** El texto de la operación, o el valor anterior si no vino (así una operación parcial no borra lo demás). */
  private textoDeOperacion(op: Record<string, unknown>, clave: string, max: number, previo: string): string {
    return op[clave] === undefined ? previo : texto(op[clave], max);
  }

  private indiceDeOperacion(op: Record<string, unknown>): number {
    const i = op.indice;
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i > 20) throw new BadRequestException('Un dato no es válido.');
    return i;
  }

  private async ponerSello(
    tx: { $queryRaw: PrismaService['$queryRaw'] },
    guia: GuiaCustodia,
    op: Record<string, unknown>,
    custodiaId: number,
    quien: string,
  ) {
    const id = typeof op.id === 'string' ? op.id : '';
    if (!esClientUuid(id) && !esIdSelloCampo(id)) throw new BadRequestException('Un sello no es válido.');
    const tipoSello = texto(op.tipo, MAX_TIPO_SELLO).replace(/\s+/g, ' ');
    if (!tipoSello) throw new BadRequestException('Elige el tipo de sello.');
    const numero = texto(op.numero, MAX_NUMERO_SELLO);
    // El número es opcional (2026-12-09): un sello puede anotarse solo por su tipo.
    let contenedor: number | null = null;
    if (op.contenedor !== undefined && op.contenedor !== null) {
      if (
        typeof op.contenedor !== 'number' ||
        !Number.isInteger(op.contenedor) ||
        op.contenedor < 0 ||
        op.contenedor >= (guia.contenedores ?? []).length
      ) {
        throw new BadRequestException('El contenedor del sello no existe en el viaje.');
      }
      contenedor = op.contenedor;
    }

    const lista = sellosGuardados(guia);
    const previo = lista.find((s) => s.id === id);
    // Cada sello va en un contenedor (2026-12-22): con uno solo se asigna solo; con varios hay que elegirlo, salvo en un sello
    // viejo que ya estaba sin contenedor (no se frena la cola del celular por datos antiguos).
    const nCont = (guia.contenedores ?? []).length;
    if (contenedor === null && nCont === 1) contenedor = 0;
    if (contenedor === null && nCont > 1 && (previo?.contenedor ?? null) !== null) {
      // El sello ya tenía contenedor y se intenta dejarlo suelto.
      throw new BadRequestException('Elige el contenedor del sello.');
    }
    if (contenedor === null && nCont > 1 && !previo) throw new BadRequestException('Elige el contenedor del sello.');
    // Sin `fotoUuid` en la operación se conserva la foto que ya tenía; con null se quita; con un uuid se cambia
    // (si esa foto no llegó al servidor, se conserva la anterior: la foto se envía antes que el sello, en orden).
    let fotoUuid = previo?.fotoUuid ?? null;
    if ('fotoUuid' in op) {
      if (op.fotoUuid === null) {
        fotoUuid = null;
      } else if (esClientUuid(op.fotoUuid)) {
        const f = await tx.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "CustodiaFoto" WHERE "clientUuid" = ${op.fotoUuid} AND "custodiaId" = ${custodiaId}`;
        if (f[0]) fotoUuid = op.fotoUuid;
      } else {
        throw new BadRequestException('Un sello no es válido.');
      }
    }
    if (!previo && lista.filter((s) => !s.eliminado).length >= MAX_SELLOS) {
      throw new BadRequestException(`Un viaje puede llevar hasta ${MAX_SELLOS} sellos.`);
    }
    const nuevo: GuiaSello = {
      id,
      tipo: tipoSello,
      numero,
      contenedor,
      fotoUuid,
      ...(esIdSelloCampo(id) ? { campoId: id.split(':')[1] } : {}),
      registradoPor: quien,
      registradoEn: previo?.registradoEn ?? new Date().toISOString(),
      // Un sello que escribió la oficina en el formulario: el custodio lo confirma o lo corrige.
      ...(previo?.origen === 'OFICINA'
        ? {
            origen: 'OFICINA' as const,
            revision:
              previo.tipo === tipoSello && previo.numero === numero && previo.contenedor === contenedor
                ? ('CONFIRMADO' as const)
                : ('CORREGIDO' as const),
          }
        : {}),
    };
    guia.sellos = previo ? lista.map((s) => (s.id === id ? nuevo : s)) : [...lista, nuevo];
  }

  private quitarSello(guia: GuiaCustodia, op: Record<string, unknown>, quien: string) {
    const id = typeof op.id === 'string' ? op.id : '';
    if (!esClientUuid(id) && !esIdSelloCampo(id)) throw new BadRequestException('Un sello no es válido.');
    const lista = sellosGuardados(guia);
    if (esIdSelloCampo(id)) {
      // Un sello que escribió la oficina no se borra de su campo: se anota que el custodio lo quitó.
      const marca: GuiaSello = {
        id, tipo: '', numero: '', contenedor: null, fotoUuid: null, campoId: id.split(':')[1],
        eliminado: true, registradoPor: quien, registradoEn: new Date().toISOString(),
      };
      guia.sellos = lista.some((s) => s.id === id) ? lista.map((s) => (s.id === id ? marca : s)) : [...lista, marca];
    } else {
      guia.sellos = lista.filter((s) => s.id !== id);
    }
  }

  private ponerContenedor(guia: GuiaCustodia, op: Record<string, unknown>, tipo: string) {
    if (tipo !== 'PUERTO') throw new BadRequestException('Este viaje no lleva contenedores.');
    const indice = this.indiceDeOperacion(op);
    const lista = (guia.contenedores = guia.contenedores ?? []);
    if (indice > lista.length) throw new BadRequestException('Ese contenedor no existe en el viaje.');
    const previo = lista[indice];
    if (!previo && lista.length >= MAX_CONTENEDORES) {
      throw new BadRequestException(`Un viaje puede llevar hasta ${MAX_CONTENEDORES} contenedores.`);
    }
    const numero = this.textoDeOperacion(op, 'numero', 60, previo?.numero ?? '');
    if (!numero) throw new BadRequestException('Escribe el número del contenedor.');
    const datos = {
      numero,
      choferNombre: this.textoDeOperacion(op, 'choferNombre', 120, previo?.choferNombre ?? ''),
      placaCabezal: this.textoDeOperacion(op, 'placaCabezal', 30, previo?.placaCabezal ?? ''),
      guia: this.textoDeOperacion(op, 'guia', 60, previo?.guia ?? ''),
      lote: this.textoDeOperacion(op, 'lote', 60, previo?.lote ?? ''),
    };
    // La cédula del chofer, la cabina y los campos de la oficina no los toca el celular: se conservan.
    lista[indice] = previo ? { ...previo, ...datos } : { ...datos, choferCedula: '', cabina: null, campos: {} };
  }

  private ponerHacienda(guia: GuiaCustodia, op: Record<string, unknown>, tipo: string) {
    if (tipo !== 'HACIENDA') throw new BadRequestException('Este viaje no lleva haciendas.');
    const indice = this.indiceDeOperacion(op);
    const lista = (guia.haciendas = guia.haciendas ?? []);
    if (indice > lista.length) throw new BadRequestException('Esa hacienda no existe en el viaje.');
    const previa = lista[indice];
    if (!previa && lista.length >= MAX_HACIENDAS) {
      throw new BadRequestException(`Un viaje puede llevar hasta ${MAX_HACIENDAS} haciendas.`);
    }
    const nombre = this.textoDeOperacion(op, 'nombre', 150, previa?.nombre ?? '');
    if (!nombre) throw new BadRequestException('Escribe el nombre de la hacienda.');
    let sacos: number | null = previa?.sacos ?? null;
    if (op.sacos !== undefined) {
      if (op.sacos === null || op.sacos === '') {
        sacos = null;
      } else {
        sacos = Number(op.sacos);
        if (!Number.isInteger(sacos) || sacos <= 0 || sacos > 10_000_000) {
          throw new BadRequestException('Los sacos deben ser un número entero mayor a 0.');
        }
      }
    }
    const datos = { nombre, guia: this.textoDeOperacion(op, 'guia', 60, previa?.guia ?? ''), sacos };
    lista[indice] = previa ? { ...previa, ...datos } : { ...datos, campos: {} };
  }
}
