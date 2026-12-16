import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ASUNTO_CORREO_DEFECTO,
  TEXTO_CORREO_DEFECTO,
} from './custodias.schema';
import {
  esMomentoFirma,
  leerJson,
  normalizarCorreos,
  type MomentoFirma,
} from './custodias-campo.util';
import type { GuiaCustodia } from './custodia-guia.types';
import { normalizarFotosPedidas, resolverFotosPedidas, type FotosPedidas } from './custodias-fotos-pedidas.util';
import { normalizarTiposSello, resolverTiposSello } from './custodias-sellos.util';
import { HORAS_DETALLE_CAMPO_DEFECTO, horasDetalleValidas } from './custodias-detalle-campo.util';
import {
  CONFIG_SEGUIMIENTO_DEFECTO,
  aplicarConfigSeguimiento,
  resolverMotivosParada,
  type ConfigSeguimiento,
} from './custodias-seguimiento.util';
import {
  firmaDelTipo,
  normalizarFirmaPorTipo,
  resolverFirmaPorTipo,
  type FirmaPorTipo,
  type MomentoFirmaEfectivo,
} from './custodias-firma-tipo.util';
import {
  normalizarControlDocumentos,
  normalizarDocumentos,
  resolverControlDocumentos,
  resolverDocumentosAutomaticos,
  type ControlDocumentos,
  type TipoDocumento,
} from './custodias-documentos.util';

export const TIPOS_SERVICIO = ['PUERTO', 'HACIENDA', 'VIP', 'TODOS'] as const;
export const BLOQUES_CAMPO = ['GENERAL', 'CONTENEDOR', 'HACIENDA'] as const;
export const TIPOS_CAMPO = ['TEXTO', 'NUMERO', 'FECHA', 'LISTA', 'SI_NO'] as const;
// AMBOS (2026-12-09): lo pueden llenar y corregir la oficina y el custodio (por ejemplo, los datos de la guía del cliente).
export const LLENA_QUIEN = ['OFICINA', 'CUSTODIO', 'AMBOS'] as const;

const MAX_PUNTOS_RUTA = 30;
const MAX_COPIAS = 20;

/** Los cinco sellos que trae cada empresa de entrada (bloque CONTENEDOR, solo Puerto). */
const SELLOS_INICIALES = [
  'Sello plástico',
  'Sello botella',
  'Sello alambre',
  'Candado satelital',
  'Sello adhesivo',
];

export interface CampoGuia {
  id: number;
  tipoServicio: string;
  bloque: string;
  nombre: string;
  tipo: string;
  opciones: string[];
  obligatorio: boolean;
  llenaQuien: string;
  orden: number;
  enPdf: boolean;
  esSello: boolean;
  activo: boolean;
}

export interface RutaConPuntos {
  id: number;
  nombre: string;
  origen: string;
  destino: string;
  activo: boolean;
  minutosTotal: number;
  /** `lat`/`lng` son opcionales (Rutas: «Ubicar en el mapa»); con ellos no se alerta una parada cerca del punto. */
  puntos: { id: number; orden: number; nombre: string; minutosDesdeAnterior: number; lat: number | null; lng: number | null }[];
}

interface ConfigFila {
  firmaMomento: string;
  firmaObligatoria: boolean;
  correoCopias: unknown;
  correoAsunto: string;
  correoTexto: string;
  telefonoOperaciones: string | null;
  diasEnlaceFotos: number;
  fotosPedidas: unknown;
  firmaPorTipo: unknown;
  tiposSello: unknown;
  intervaloMarcacionMin: number;
  ubicacionAutoMin: number;
  toleranciaMarcacionMin: number;
  paradaMinutos: number;
  paradaRadioM: number;
  puntoRutaRadioM: number;
  paradaMotivos: unknown;
  horasDetalleCampo: number | null;
  controlDocumentos: unknown;
  envioAutomaticoLlegada: boolean;
  documentosAutomaticos: unknown;
  incluirNoRealizadasAutomatico: boolean;
}

export interface ConfigCustodias extends ConfigSeguimiento {
  firmaMomento: MomentoFirma;
  firmaObligatoria: boolean;
  correoCopias: string[];
  correoAsunto: string;
  correoTexto: string;
  telefonoOperaciones: string | null;
  /** Días que dura el enlace de fotos que se manda al cliente. */
  diasEnlaceFotos: number;
  /** Fotos que se piden al salir y al llegar, por tipo de servicio (ya con lo de por defecto donde no se guardó nada). */
  fotosPedidas: FotosPedidas;
  /** Cuándo firma el cliente según el tipo de servicio (HACIENDA, PUERTO, VIP); «GENERAL» = como el acuerdo general. */
  firmaPorTipo: FirmaPorTipo;
  /** Tipos de sello que ofrece el celular (sin «Otro», que siempre se ofrece al final con texto libre). */
  tiposSello: string[];
  /** Código, versión y vigencia (BASC/ISO) de la guía y del reporte de trazabilidad; salen en la cabecera del PDF. */
  controlDocumentos: ControlDocumentos;
  /**
   * M-087 (2026-12-15): el celular del custodio muestra la ruta, el contenedor y la hora del viaje solo desde estas
   * horas antes de la salida (0 = siempre visibles). Por defecto 2.
   */
  horasDetalleCampo: number;
  /** Al llegar el viaje (celular u oficina) el servidor envía solo los documentos al cliente. */
  envioAutomaticoLlegada: boolean;
  /** Qué documentos van en ese envío automático. */
  documentosAutomaticos: TipoDocumento[];
  /** Si el reporte automático lista también las marcaciones que no se hicieron. */
  incluirNoRealizadasAutomatico: boolean;
}

/** Configuración de las custodias en campo: firmas, rutas, campos de la guía y correo. Todo por empresa. */
@Injectable()
export class CustodiasConfigService {
  constructor(private readonly prisma: PrismaService) {}

  /** Los super admin sin empresa no tienen configuración propia: deben elegir una. */
  exigirEmpresa(companyId: number | null | undefined): number {
    if (!companyId) throw new BadRequestException('Elige una empresa.');
    return companyId;
  }

  // ───────────────────────────── Sembrado perezoso ─────────────────────────────

  /**
   * La primera vez que se pide la configuración de una empresa: crea su fila y los 5 sellos iniciales, todo en una
   * transacción. La marca `camposSembrados` evita volver a crearlos si alguien los desactiva o los renombra.
   */
  async asegurarSembrado(companyId: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "CustodiaConfig" ("companyId") VALUES (${companyId})
        ON CONFLICT ("companyId") DO NOTHING`;
      const filas = await tx.$queryRaw<{ camposSembrados: boolean }[]>`
        SELECT "camposSembrados" FROM "CustodiaConfig" WHERE "companyId" = ${companyId} FOR UPDATE`;
      if (filas[0]?.camposSembrados) return;
      let orden = 1;
      for (const nombre of SELLOS_INICIALES) {
        await tx.$executeRaw`
          INSERT INTO "CustodiaCampo"
            ("companyId", "tipoServicio", "bloque", "nombre", "tipo", "opciones", "obligatorio", "llenaQuien",
             "orden", "enPdf", "esSello", "activo")
          VALUES (${companyId}, 'PUERTO', 'CONTENEDOR', ${nombre}, 'TEXTO', '[]'::jsonb, false, 'CUSTODIO',
                  ${orden}, true, true, true)`;
        orden++;
      }
      await tx.$executeRaw`
        UPDATE "CustodiaConfig" SET "camposSembrados" = true, "updatedAt" = now() WHERE "companyId" = ${companyId}`;
    });
  }

  // ───────────────────────────── Firmas y correo ─────────────────────────────

  private mapearConfig(f: ConfigFila | undefined): ConfigCustodias {
    return {
      firmaMomento: esMomentoFirma(f?.firmaMomento) ? f.firmaMomento : 'LLEGADA',
      firmaObligatoria: !!f?.firmaObligatoria,
      correoCopias: leerJson<string[]>(f?.correoCopias, []),
      correoAsunto: f?.correoAsunto || ASUNTO_CORREO_DEFECTO,
      correoTexto: f?.correoTexto || TEXTO_CORREO_DEFECTO,
      telefonoOperaciones: f?.telefonoOperaciones ?? null,
      diasEnlaceFotos: Number.isInteger(f?.diasEnlaceFotos) && f!.diasEnlaceFotos > 0 ? f!.diasEnlaceFotos : 90,
      fotosPedidas: resolverFotosPedidas(f?.fotosPedidas),
      firmaPorTipo: resolverFirmaPorTipo(f?.firmaPorTipo),
      tiposSello: resolverTiposSello(f?.tiposSello),
      // Marcaciones y alarmas (Fase C): sin fila o con valores raros se usa lo de por defecto.
      intervaloMarcacionMin: f?.intervaloMarcacionMin ?? CONFIG_SEGUIMIENTO_DEFECTO.intervaloMarcacionMin,
      ubicacionAutoMin: f?.ubicacionAutoMin ?? CONFIG_SEGUIMIENTO_DEFECTO.ubicacionAutoMin,
      toleranciaMarcacionMin: f?.toleranciaMarcacionMin ?? CONFIG_SEGUIMIENTO_DEFECTO.toleranciaMarcacionMin,
      paradaMinutos: f?.paradaMinutos ?? CONFIG_SEGUIMIENTO_DEFECTO.paradaMinutos,
      paradaRadioM: f?.paradaRadioM ?? CONFIG_SEGUIMIENTO_DEFECTO.paradaRadioM,
      puntoRutaRadioM: f?.puntoRutaRadioM ?? CONFIG_SEGUIMIENTO_DEFECTO.puntoRutaRadioM,
      paradaMotivos: resolverMotivosParada(f?.paradaMotivos),
      horasDetalleCampo: horasDetalleValidas(f?.horasDetalleCampo) ?? HORAS_DETALLE_CAMPO_DEFECTO,
      // Documentos para el cliente (Fase D): sin fila o sin guardar, el envío automático está activo con los dos documentos.
      controlDocumentos: resolverControlDocumentos(f?.controlDocumentos),
      envioAutomaticoLlegada: f?.envioAutomaticoLlegada !== false,
      documentosAutomaticos: resolverDocumentosAutomaticos(f?.documentosAutomaticos),
      incluirNoRealizadasAutomatico: !!f?.incluirNoRealizadasAutomatico,
    };
  }

  /** La configuración general de la empresa (sin la lista de cambios por cliente). */
  async leerConfig(companyId: number): Promise<ConfigCustodias> {
    await this.asegurarSembrado(companyId);
    const filas = await this.prisma.$queryRaw<ConfigFila[]>`
      SELECT "firmaMomento", "firmaObligatoria", "correoCopias", "correoAsunto", "correoTexto", "telefonoOperaciones",
             "diasEnlaceFotos", "fotosPedidas", "firmaPorTipo", "tiposSello", "intervaloMarcacionMin",
             "ubicacionAutoMin", "toleranciaMarcacionMin", "paradaMinutos", "paradaRadioM", "puntoRutaRadioM",
             "paradaMotivos", "horasDetalleCampo", "controlDocumentos", "envioAutomaticoLlegada", "documentosAutomaticos",
             "incluirNoRealizadasAutomatico"
      FROM "CustodiaConfig" WHERE "companyId" = ${companyId}`;
    const cfg = this.mapearConfig(filas[0]);
    // Sin una lista propia de tipos de sello (hoy no hay pantalla para editarla), los tipos son los campos-sello de
    // «Campos de la guía» (Sello plástico, Sello botella…): los mismos que ve la oficina al armar el viaje y los que
    // se leen en el PDF. Así un cambio en esos campos se refleja en la oficina y en el celular a la vez (2026-12-09).
    if (filas[0]?.tiposSello === null || filas[0]?.tiposSello === undefined) {
      const campos = await this.listarCampos(companyId);
      const nombres = campos.filter((c) => c.activo && c.esSello && c.bloque === 'CONTENEDOR').map((c) => c.nombre.trim()).filter(Boolean);
      if (nombres.length) cfg.tiposSello = resolverTiposSello([...new Set(nombres)]);
    }
    return cfg;
  }

  async getConfig(companyId: number) {
    const config = await this.leerConfig(companyId);
    const firmasPorCliente = await this.prisma.$queryRaw<
      { salesClientId: number; cliente: string; firmaMomento: string }[]
    >`
      SELECT f."salesClientId", c."name" AS "cliente", f."firmaMomento"
      FROM "CustodiaFirmaCliente" f
      JOIN "SalesClient" c ON c."id" = f."salesClientId"
      WHERE f."companyId" = ${companyId}
      ORDER BY lower(c."name") ASC`;
    return { ...config, firmasPorCliente };
  }

  async updateConfig(
    companyId: number,
    dto: {
      firmaMomento?: string;
      firmaObligatoria?: boolean;
      correoCopias?: unknown;
      correoAsunto?: string;
      correoTexto?: string;
      telefonoOperaciones?: string | null;
      diasEnlaceFotos?: number;
      fotosPedidas?: unknown;
      firmaPorTipo?: unknown;
      tiposSello?: unknown;
      intervaloMarcacionMin?: unknown;
      ubicacionAutoMin?: unknown;
      toleranciaMarcacionMin?: unknown;
      paradaMinutos?: unknown;
      paradaRadioM?: unknown;
      puntoRutaRadioM?: unknown;
      paradaMotivos?: unknown;
      horasDetalleCampo?: number;
      controlDocumentos?: unknown;
      envioAutomaticoLlegada?: boolean;
      documentosAutomaticos?: unknown;
      incluirNoRealizadasAutomatico?: boolean;
    },
  ) {
    const actual = await this.leerConfig(companyId);
    let firmaMomento = actual.firmaMomento;
    if (dto.firmaMomento !== undefined) {
      if (!esMomentoFirma(dto.firmaMomento)) {
        throw new BadRequestException('El momento de la firma debe ser al salir, al llegar o en los dos.');
      }
      firmaMomento = dto.firmaMomento;
    }
    const copias =
      dto.correoCopias !== undefined
        ? normalizarCorreos(dto.correoCopias, { max: MAX_COPIAS, etiqueta: 'las copias' })
        : actual.correoCopias;
    let asunto = actual.correoAsunto;
    if (dto.correoAsunto !== undefined) {
      asunto = dto.correoAsunto.trim();
      if (!asunto) throw new BadRequestException('Escribe el asunto del correo.');
    }
    let texto = actual.correoTexto;
    if (dto.correoTexto !== undefined) {
      texto = dto.correoTexto.trim();
      if (!texto) throw new BadRequestException('Escribe el texto del correo.');
    }
    let telefono = actual.telefonoOperaciones;
    if (dto.telefonoOperaciones !== undefined) {
      telefono = (dto.telefonoOperaciones ?? '').trim().slice(0, 60) || null;
    }
    let dias = actual.diasEnlaceFotos;
    if (dto.diasEnlaceFotos !== undefined) {
      if (!Number.isInteger(dto.diasEnlaceFotos) || dto.diasEnlaceFotos < 1 || dto.diasEnlaceFotos > 730) {
        throw new BadRequestException('Los días del enlace de fotos deben estar entre 1 y 730.');
      }
      dias = dto.diasEnlaceFotos;
    }
    // Solo se escribe si llegó (guardar las firmas o el correo no fija las fotos de por defecto).
    const fotosPedidas = dto.fotosPedidas !== undefined ? JSON.stringify(normalizarFotosPedidas(dto.fotosPedidas)) : null;
    // Igual: solo se escribe si llegó, así guardar el momento general no fija lo de cada tipo.
    const firmaPorTipo =
      dto.firmaPorTipo !== undefined ? JSON.stringify(normalizarFirmaPorTipo(dto.firmaPorTipo, actual.firmaPorTipo)) : null;
    // Igual: solo se escribe si llegó.
    const tiposSello = dto.tiposSello !== undefined ? JSON.stringify(normalizarTiposSello(dto.tiposSello)) : null;
    // Marcaciones y alarmas: se valida lo que llegó (intervalos de menos de 5 minutos solo fuera de producción).
    let seg: ConfigSeguimiento;
    try {
      seg = aplicarConfigSeguimiento(actual, dto, process.env.NODE_ENV === 'production');
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    const paradaMotivos = dto.paradaMotivos !== undefined ? JSON.stringify(seg.paradaMotivos) : null;
    let horasDetalle = actual.horasDetalleCampo;
    if (dto.horasDetalleCampo !== undefined) {
      const h = horasDetalleValidas(dto.horasDetalleCampo);
      if (h === null) throw new BadRequestException('Las horas para mostrar el viaje al custodio deben estar entre 0 y 72.');
      horasDetalle = h;
    }
    // Documentos para el cliente (Fase D): control BASC/ISO y envío automático. Solo se escribe lo que llegó.
    let controlDocumentos: string | null = null;
    if (dto.controlDocumentos !== undefined) {
      try {
        controlDocumentos = JSON.stringify(normalizarControlDocumentos(dto.controlDocumentos, actual.controlDocumentos));
      } catch (err) {
        throw new BadRequestException((err as Error).message);
      }
    }
    let documentosAutomaticos: string | null = null;
    if (dto.documentosAutomaticos !== undefined) {
      try {
        documentosAutomaticos = JSON.stringify(normalizarDocumentos(dto.documentosAutomaticos));
      } catch (err) {
        throw new BadRequestException(`Envío automático: ${(err as Error).message}`);
      }
    }
    await this.prisma.$executeRaw`
      UPDATE "CustodiaConfig"
      SET "firmaMomento" = ${firmaMomento},
          "firmaObligatoria" = ${dto.firmaObligatoria ?? actual.firmaObligatoria},
          "correoCopias" = ${JSON.stringify(copias)}::jsonb,
          "correoAsunto" = ${asunto},
          "correoTexto" = ${texto},
          "telefonoOperaciones" = ${telefono},
          "diasEnlaceFotos" = ${dias},
          "fotosPedidas" = COALESCE(${fotosPedidas}::jsonb, "fotosPedidas"),
          "firmaPorTipo" = COALESCE(${firmaPorTipo}::jsonb, "firmaPorTipo"),
          "tiposSello" = COALESCE(${tiposSello}::jsonb, "tiposSello"),
          "intervaloMarcacionMin" = ${seg.intervaloMarcacionMin},
          "ubicacionAutoMin" = ${seg.ubicacionAutoMin},
          "toleranciaMarcacionMin" = ${seg.toleranciaMarcacionMin},
          "paradaMinutos" = ${seg.paradaMinutos},
          "paradaRadioM" = ${seg.paradaRadioM},
          "puntoRutaRadioM" = ${seg.puntoRutaRadioM},
          "paradaMotivos" = COALESCE(${paradaMotivos}::jsonb, "paradaMotivos"),
          "horasDetalleCampo" = ${horasDetalle},
          "controlDocumentos" = COALESCE(${controlDocumentos}::jsonb, "controlDocumentos"),
          "envioAutomaticoLlegada" = ${dto.envioAutomaticoLlegada ?? actual.envioAutomaticoLlegada},
          "documentosAutomaticos" = COALESCE(${documentosAutomaticos}::jsonb, "documentosAutomaticos"),
          "incluirNoRealizadasAutomatico" = ${dto.incluirNoRealizadasAutomatico ?? actual.incluirNoRealizadasAutomatico},
          "updatedAt" = now()
      WHERE "companyId" = ${companyId}`;
    return this.getConfig(companyId);
  }

  private async exigirClienteDirectorio(companyId: number, salesClientId: number) {
    const cliente = await this.prisma.salesClient.findFirst({
      where: { id: salesClientId, companyId },
      select: { id: true, name: true },
    });
    if (!cliente) throw new NotFoundException('Ese cliente no está en el Directorio.');
    return cliente;
  }

  async guardarFirmaCliente(companyId: number, salesClientId: number, firmaMomento: string) {
    if (!esMomentoFirma(firmaMomento)) {
      throw new BadRequestException('El momento de la firma debe ser al salir, al llegar o en los dos.');
    }
    await this.leerConfig(companyId);
    await this.exigirClienteDirectorio(companyId, salesClientId);
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaFirmaCliente" ("companyId", "salesClientId", "firmaMomento")
      VALUES (${companyId}, ${salesClientId}, ${firmaMomento})
      ON CONFLICT ("companyId", "salesClientId") DO UPDATE SET "firmaMomento" = EXCLUDED."firmaMomento"`;
    return this.getConfig(companyId);
  }

  async quitarFirmaCliente(companyId: number, salesClientId: number) {
    await this.leerConfig(companyId);
    await this.prisma.$executeRaw`
      DELETE FROM "CustodiaFirmaCliente" WHERE "companyId" = ${companyId} AND "salesClientId" = ${salesClientId}`;
    return this.getConfig(companyId);
  }

  /**
   * Cuándo se firma un viaje: lo que se ajustó en el viaje, o lo del cliente, o lo del tipo de servicio, o lo general de
   * la empresa. Sin `tipo` se salta el paso del tipo (como antes). El resultado puede ser «NINGUNA» (sin firma).
   */
  async firmaMomentoEfectivo(
    companyId: number,
    guia: GuiaCustodia | null | undefined,
    clienteId: number | null | undefined,
    tipo?: string | null,
  ): Promise<MomentoFirmaEfectivo> {
    if (esMomentoFirma(guia?.firmaMomento)) return guia.firmaMomento;
    if (clienteId) {
      const filas = await this.prisma.$queryRaw<{ firmaMomento: string }[]>`
        SELECT "firmaMomento" FROM "CustodiaFirmaCliente"
        WHERE "companyId" = ${companyId} AND "salesClientId" = ${clienteId}`;
      if (esMomentoFirma(filas[0]?.firmaMomento)) return filas[0].firmaMomento;
    }
    const config = await this.leerConfig(companyId);
    return firmaDelTipo(config.firmaPorTipo, tipo) ?? config.firmaMomento;
  }

  // ───────────────────────────── Rutas ─────────────────────────────

  async listarRutas(companyId: number, incluirInactivas = false): Promise<RutaConPuntos[]> {
    const rutas = await this.prisma.$queryRaw<
      { id: number; nombre: string; origen: string; destino: string; activo: boolean }[]
    >`
      SELECT "id", "nombre", "origen", "destino", "activo" FROM "CustodiaRuta"
      WHERE "companyId" = ${companyId} AND (${incluirInactivas}::boolean OR "activo" = true)
      ORDER BY lower("nombre") ASC, "id" ASC`;
    if (rutas.length === 0) return [];
    const ids = rutas.map((r) => r.id);
    const puntos = await this.prisma.$queryRaw<
      {
        id: number;
        rutaId: number;
        orden: number;
        nombre: string;
        minutosDesdeAnterior: number;
        lat: number | null;
        lng: number | null;
      }[]
    >`
      SELECT "id", "rutaId", "orden", "nombre", "minutosDesdeAnterior", "lat", "lng" FROM "CustodiaRutaPunto"
      WHERE "rutaId" = ANY(${ids}::int[]) ORDER BY "rutaId" ASC, "orden" ASC`;
    return rutas.map((r) => {
      const suyos = puntos.filter((p) => p.rutaId === r.id);
      return {
        ...r,
        minutosTotal: suyos.reduce((s, p) => s + p.minutosDesdeAnterior, 0),
        puntos: suyos.map(({ id, orden, nombre, minutosDesdeAnterior, lat, lng }) => ({
          id,
          orden,
          nombre,
          minutosDesdeAnterior,
          lat,
          lng,
        })),
      };
    });
  }

  /** Una ruta con sus puntos (activa o no). Null si no es de la empresa. */
  async obtenerRuta(companyId: number, id: number): Promise<RutaConPuntos | null> {
    const todas = await this.listarRutas(companyId, true);
    return todas.find((r) => r.id === id) ?? null;
  }

  private validarRuta(dto: {
    nombre?: string;
    origen?: string;
    destino?: string;
    puntos?: { nombre?: string; minutosDesdeAnterior?: number; lat?: number | null; lng?: number | null }[];
  }) {
    const nombre = (dto?.nombre ?? '').trim();
    if (!nombre) throw new BadRequestException('Escribe el nombre de la ruta.');
    const puntosEntrada = dto.puntos ?? [];
    if (!Array.isArray(puntosEntrada)) throw new BadRequestException('Los puntos de la ruta no son válidos.');
    if (puntosEntrada.length > MAX_PUNTOS_RUTA) {
      throw new BadRequestException(`Una ruta puede tener hasta ${MAX_PUNTOS_RUTA} puntos.`);
    }
    const puntos = puntosEntrada.map((p, i) => {
      const nombrePunto = (p?.nombre ?? '').trim();
      if (!nombrePunto) throw new BadRequestException(`Escribe el nombre del punto ${i + 1}.`);
      const minutos = Number(p?.minutosDesdeAnterior ?? 0);
      if (!Number.isInteger(minutos) || minutos < 0 || minutos > 10000) {
        throw new BadRequestException(`Los minutos del punto ${i + 1} deben ser un número entero de 0 en adelante.`);
      }
      // Coordenadas opcionales: las dos o ninguna, y reales del planeta.
      const lat = p?.lat ?? null;
      const lng = p?.lng ?? null;
      const conCoords = lat !== null || lng !== null;
      if (
        conCoords &&
        (typeof lat !== 'number' ||
          typeof lng !== 'number' ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          Math.abs(lat) > 90 ||
          Math.abs(lng) > 180)
      ) {
        throw new BadRequestException(`La ubicación del punto ${i + 1} en el mapa no es válida.`);
      }
      return {
        nombre: nombrePunto.slice(0, 150),
        minutosDesdeAnterior: minutos,
        lat: conCoords ? Math.round((lat as number) * 1e6) / 1e6 : null,
        lng: conCoords ? Math.round((lng as number) * 1e6) / 1e6 : null,
      };
    });
    return {
      nombre: nombre.slice(0, 150),
      origen: (dto.origen ?? '').trim().slice(0, 200),
      destino: (dto.destino ?? '').trim().slice(0, 200),
      puntos,
    };
  }

  async crearRuta(companyId: number, dto: Parameters<CustodiasConfigService['validarRuta']>[0]) {
    const r = this.validarRuta(dto);
    const id = await this.prisma.$transaction(async (tx) => {
      const filas = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "CustodiaRuta" ("companyId", "nombre", "origen", "destino")
        VALUES (${companyId}, ${r.nombre}, ${r.origen}, ${r.destino}) RETURNING "id"`;
      const rutaId = filas[0].id;
      let orden = 1;
      for (const p of r.puntos) {
        await tx.$executeRaw`
          INSERT INTO "CustodiaRutaPunto" ("rutaId", "orden", "nombre", "minutosDesdeAnterior", "lat", "lng")
          VALUES (${rutaId}, ${orden}, ${p.nombre}, ${p.minutosDesdeAnterior}, ${p.lat}, ${p.lng})`;
        orden++;
      }
      return rutaId;
    });
    return this.obtenerRuta(companyId, id);
  }

  async actualizarRuta(companyId: number, id: number, dto: Parameters<CustodiasConfigService['validarRuta']>[0]) {
    const r = this.validarRuta(dto);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE "CustodiaRuta" SET "nombre" = ${r.nombre}, "origen" = ${r.origen}, "destino" = ${r.destino},
               "updatedAt" = now()
        WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      if (!n) throw new NotFoundException('Ruta no encontrada.');
      await tx.$executeRaw`DELETE FROM "CustodiaRutaPunto" WHERE "rutaId" = ${id}`;
      let orden = 1;
      for (const p of r.puntos) {
        await tx.$executeRaw`
          INSERT INTO "CustodiaRutaPunto" ("rutaId", "orden", "nombre", "minutosDesdeAnterior", "lat", "lng")
          VALUES (${id}, ${orden}, ${p.nombre}, ${p.minutosDesdeAnterior}, ${p.lat}, ${p.lng})`;
        orden++;
      }
    });
    return this.obtenerRuta(companyId, id);
  }

  async activarRuta(companyId: number, id: number, activo: boolean) {
    const n = await this.prisma.$executeRaw`
      UPDATE "CustodiaRuta" SET "activo" = ${activo === true}, "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!n) throw new NotFoundException('Ruta no encontrada.');
    return this.obtenerRuta(companyId, id);
  }

  // ───────────────────────────── Campos de la guía ─────────────────────────────

  private mapearCampo(f: Omit<CampoGuia, 'opciones'> & { opciones: unknown }): CampoGuia {
    return { ...f, opciones: leerJson<string[]>(f.opciones, []) };
  }

  async listarCampos(companyId: number, incluirInactivos = false): Promise<CampoGuia[]> {
    await this.asegurarSembrado(companyId);
    const filas = await this.prisma.$queryRaw<(Omit<CampoGuia, 'opciones'> & { opciones: unknown })[]>`
      SELECT "id", "tipoServicio", "bloque", "nombre", "tipo", "opciones", "obligatorio", "llenaQuien", "orden",
             "enPdf", "esSello", "activo"
      FROM "CustodiaCampo"
      WHERE "companyId" = ${companyId} AND (${incluirInactivos}::boolean OR "activo" = true)
      ORDER BY CASE "bloque" WHEN 'GENERAL' THEN 1 WHEN 'CONTENEDOR' THEN 2 ELSE 3 END, "orden" ASC, "id" ASC`;
    return filas.map((f) => this.mapearCampo(f));
  }

  private validarCampo(dto: {
    nombre?: string;
    tipoServicio?: string;
    bloque?: string;
    tipo?: string;
    opciones?: unknown;
    obligatorio?: boolean;
    llenaQuien?: string;
    enPdf?: boolean;
    esSello?: boolean;
  }) {
    const nombre = (dto?.nombre ?? '').trim();
    if (!nombre) throw new BadRequestException('Escribe el nombre del campo.');
    if (!(TIPOS_SERVICIO as readonly string[]).includes(dto.tipoServicio ?? '')) {
      throw new BadRequestException('Elige el tipo de servicio del campo.');
    }
    if (!(BLOQUES_CAMPO as readonly string[]).includes(dto.bloque ?? '')) {
      throw new BadRequestException('Elige dónde va el campo en la guía.');
    }
    if (!(TIPOS_CAMPO as readonly string[]).includes(dto.tipo ?? '')) {
      throw new BadRequestException('Elige el tipo de dato del campo.');
    }
    if (dto.bloque === 'CONTENEDOR' && dto.tipoServicio !== 'PUERTO') {
      throw new BadRequestException('Los campos del contenedor solo existen en el servicio de Contenedores.');
    }
    if (dto.bloque === 'HACIENDA' && dto.tipoServicio !== 'HACIENDA') {
      throw new BadRequestException('Los campos de la hacienda solo existen en el servicio de Hacienda.');
    }
    const llenaQuien = dto.llenaQuien ?? 'OFICINA';
    if (!(LLENA_QUIEN as readonly string[]).includes(llenaQuien)) {
      throw new BadRequestException('Elige quién llena el campo.');
    }
    let opciones: string[] = [];
    if (dto.tipo === 'LISTA') {
      if (!Array.isArray(dto.opciones)) throw new BadRequestException('Escribe las opciones de la lista.');
      const vistas = new Set<string>();
      for (const o of dto.opciones) {
        const texto = typeof o === 'string' ? o.trim().slice(0, 80) : '';
        if (!texto || vistas.has(texto.toLowerCase())) continue;
        vistas.add(texto.toLowerCase());
        opciones.push(texto);
      }
      if (opciones.length === 0) throw new BadRequestException('Escribe al menos una opción para la lista.');
      if (opciones.length > 50) throw new BadRequestException('La lista puede tener hasta 50 opciones.');
    } else {
      opciones = [];
    }
    return {
      nombre: nombre.slice(0, 100),
      tipoServicio: dto.tipoServicio as string,
      bloque: dto.bloque as string,
      tipo: dto.tipo as string,
      opciones,
      obligatorio: dto.obligatorio === true,
      llenaQuien,
      enPdf: dto.enPdf !== false,
      esSello: dto.bloque === 'CONTENEDOR' && dto.esSello === true,
    };
  }

  /** No puede haber dos campos activos con el mismo nombre en el mismo bloque y servicio. */
  private async exigirNombreLibre(
    companyId: number,
    c: { nombre: string; tipoServicio: string; bloque: string },
    ignorarId?: number,
  ) {
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CustodiaCampo"
      WHERE "companyId" = ${companyId} AND "activo" = true AND "bloque" = ${c.bloque}
        AND "tipoServicio" = ${c.tipoServicio} AND lower("nombre") = lower(${c.nombre})
        AND "id" <> ${ignorarId ?? 0}`;
    if (filas.length > 0) {
      throw new BadRequestException(`Ya existe un campo «${c.nombre}» en ese lugar de la guía.`);
    }
  }

  async crearCampo(companyId: number, dto: Parameters<CustodiasConfigService['validarCampo']>[0]) {
    await this.asegurarSembrado(companyId);
    const c = this.validarCampo(dto);
    await this.exigirNombreLibre(companyId, c);
    const ult = await this.prisma.$queryRaw<{ max: number | null }[]>`
      SELECT MAX("orden")::int AS "max" FROM "CustodiaCampo"
      WHERE "companyId" = ${companyId} AND "bloque" = ${c.bloque}`;
    const orden = (ult[0]?.max ?? 0) + 1;
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "CustodiaCampo"
        ("companyId", "tipoServicio", "bloque", "nombre", "tipo", "opciones", "obligatorio", "llenaQuien", "orden",
         "enPdf", "esSello")
      VALUES (${companyId}, ${c.tipoServicio}, ${c.bloque}, ${c.nombre}, ${c.tipo}, ${JSON.stringify(c.opciones)}::jsonb,
              ${c.obligatorio}, ${c.llenaQuien}, ${orden}, ${c.enPdf}, ${c.esSello})
      RETURNING "id"`;
    return this.campoPorId(companyId, filas[0].id);
  }

  async actualizarCampo(companyId: number, id: number, dto: Parameters<CustodiasConfigService['validarCampo']>[0]) {
    const existente = await this.campoPorId(companyId, id);
    const c = this.validarCampo(dto);
    if (existente.activo) await this.exigirNombreLibre(companyId, c, id);
    await this.prisma.$executeRaw`
      UPDATE "CustodiaCampo"
      SET "tipoServicio" = ${c.tipoServicio}, "bloque" = ${c.bloque}, "nombre" = ${c.nombre}, "tipo" = ${c.tipo},
          "opciones" = ${JSON.stringify(c.opciones)}::jsonb, "obligatorio" = ${c.obligatorio},
          "llenaQuien" = ${c.llenaQuien}, "enPdf" = ${c.enPdf}, "esSello" = ${c.esSello}, "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.campoPorId(companyId, id);
  }

  /** «Borrar» un campo es desactivarlo: los viajes ya guardados siguen mostrando su valor. */
  async activarCampo(companyId: number, id: number, activo: boolean) {
    const existente = await this.campoPorId(companyId, id);
    if (activo === true) await this.exigirNombreLibre(companyId, existente, id);
    await this.prisma.$executeRaw`
      UPDATE "CustodiaCampo" SET "activo" = ${activo === true}, "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.campoPorId(companyId, id);
  }

  async ordenarCampos(companyId: number, ids: number[]) {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500) {
      throw new BadRequestException('El orden de los campos no es válido.');
    }
    const unicos = [...new Set(ids.map((n) => Number(n)))];
    if (unicos.some((n) => !Number.isInteger(n))) {
      throw new BadRequestException('El orden de los campos no es válido.');
    }
    const propios = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CustodiaCampo" WHERE "companyId" = ${companyId} AND "id" = ANY(${unicos}::int[])`;
    if (propios.length !== unicos.length) {
      throw new BadRequestException('Uno de los campos ya no existe. Recarga la lista.');
    }
    await this.prisma.$transaction(async (tx) => {
      let orden = 1;
      for (const id of unicos) {
        await tx.$executeRaw`
          UPDATE "CustodiaCampo" SET "orden" = ${orden}, "updatedAt" = now()
          WHERE "id" = ${id} AND "companyId" = ${companyId}`;
        orden++;
      }
    });
    return this.listarCampos(companyId, true);
  }

  private async campoPorId(companyId: number, id: number): Promise<CampoGuia> {
    const filas = await this.prisma.$queryRaw<(Omit<CampoGuia, 'opciones'> & { opciones: unknown })[]>`
      SELECT "id", "tipoServicio", "bloque", "nombre", "tipo", "opciones", "obligatorio", "llenaQuien", "orden",
             "enPdf", "esSello", "activo"
      FROM "CustodiaCampo" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (filas.length === 0) throw new NotFoundException('Campo no encontrado.');
    return this.mapearCampo(filas[0]);
  }
}
