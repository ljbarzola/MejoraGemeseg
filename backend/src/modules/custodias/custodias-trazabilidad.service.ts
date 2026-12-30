import { leerPuntoSalida, lineasSalida } from './custodias-direcciones.util';
import { Injectable, Logger } from '@nestjs/common';
import { descargarMapaBase } from './custodias-mapa-base.descarga';
import { planearMapaBase } from './custodias-mapa-base.util';
import { ALTO_MAPA_PDF, ANCHO_MAPA_PDF } from './custodias-trazabilidad.pdf';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import { CustodiaArchivosService } from './custodia-archivos.storage';
import { CustodiasService } from './custodias.service';
import { CustodiasConfigService } from './custodias-config.service';
import { CustodiasSeguimientoService } from './custodias-seguimiento.service';
import { personasDelViaje } from './custodias-dispositivos.service';
import { lineaControlDocumento } from './custodias-documentos.util';
import type { GuiaCustodia } from './custodia-guia.types';
import {
  generarPdfTrazabilidad,
  type DatosTrazabilidad,
} from './custodias-trazabilidad.pdf';
import { identificacionDelCliente } from './custodias-cliente-id.util';
import {
  MAX_FOTOS_TRAZABILIDAD,
  construirBitacora,
  marcacionesEsperadas,
  nombreArchivoTrazabilidad,
  type EventoBitacora,
} from './custodias-trazabilidad.util';

/** Una foto original pesa como mucho esto para entrar al PDF tal cual; si pesa más (o se acaba el presupuesto) va su miniatura. */
const MAX_BYTES_FOTO_ORIGINAL = 260 * 1024;
/** Tope de peso de todas las fotos del PDF: así el correo con la guía y el reporte se mantiene liviano. */
const PRESUPUESTO_FOTOS_BYTES = 6 * 1024 * 1024;
const LOTE_LECTURA_FOTOS = 5;

// Igual que la guía (pdf.service.ts): el logo viaja dentro del código (src/assets, que Nest copia a dist al compilar).
const LOGO_GEMESEG = path.join(
  __dirname,
  '..',
  '..',
  'assets',
  'logo-gemeseg.png',
);

interface FotoFila {
  tomadaEn: Date;
  momento: string;
  etiqueta: string | null;
  puntoNombre: string | null;
  lat: number | null;
  lng: number | null;
  claveArchivo: string;
  claveMiniatura: string;
  bytes: number;
}

const MOMENTO_FOTO: Record<string, string> = {
  SALIDA: 'Salida',
  PUNTO: 'Punto de control',
  LLEGADA: 'Llegada',
  NOVEDAD: 'Novedad',
  LIBRE: 'Foto',
  SELLO: 'Sello',
  MARCACION: 'Marcación',
  CARGA: 'Carga',
};

/** Reporte de trazabilidad de una custodia en PDF: reúne lo que pasó en campo y lo pasa al generador. */
@Injectable()
export class CustodiasTrazabilidadService {
  private readonly logger = new Logger(CustodiasTrazabilidadService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly custodias: CustodiasService,
    private readonly config: CustodiasConfigService,
    private readonly seguimiento: CustodiasSeguimientoService,
    private readonly archivos: CustodiaArchivosService,
  ) {}

  /** El logo de la empresa para fondo blanco, o null (se imprime el nombre). */
  private async logoEmpresa(empresa: {
    name: string;
    logoUrl: string | null;
  }): Promise<Buffer | null> {
    // Gemeseg usa su logo para fondo blanco, como la guía y el Cotizador; el resto, el que subió la empresa (PNG o JPEG).
    if (/gemeseg/i.test(empresa.name)) {
      try {
        return fs.readFileSync(LOGO_GEMESEG);
      } catch {
        // sigue con el de la empresa
      }
    }
    if (!empresa.logoUrl?.startsWith('/uploads/logos/')) return null;
    try {
      const archivo = await this.prisma.storedFile.findUnique({
        where: { key: `companies/logos/${path.basename(empresa.logoUrl)}` },
        select: { data: true, contentType: true },
      });
      if (
        !archivo ||
        !['image/png', 'image/jpeg'].includes(archivo.contentType)
      )
        return null;
      return Buffer.from(archivo.data);
    } catch (err) {
      this.logger.warn(
        `No se pudo leer el logo de la empresa para el reporte: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /** Las fotos del viaje (hasta 25) con su imagen lista: la original si es liviana, si no la miniatura. */
  private async fotosDelViaje(custodiaId: number, companyId: number) {
    const [filas, total] = await Promise.all([
      this.prisma.$queryRaw<FotoFila[]>`
        SELECT f."tomadaEn", f."momento", f."etiqueta", COALESCE(p."nombre", e."puntoNombre") AS "puntoNombre",
               f."lat", f."lng", f."claveArchivo", f."claveMiniatura", f."bytes"
        FROM "CustodiaFoto" f
        LEFT JOIN "CustodiaRutaPunto" p ON p."id" = f."puntoId"
        LEFT JOIN "CustodiaEvento" e ON e."clientUuid" = f."eventoUuid" AND e."custodiaId" = f."custodiaId"
        WHERE f."custodiaId" = ${custodiaId} AND f."companyId" = ${companyId} AND f."borradaEn" IS NULL
        ORDER BY f."tomadaEn" ASC, f."id" ASC LIMIT ${MAX_FOTOS_TRAZABILIDAD}`,
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "CustodiaFoto"
        WHERE "custodiaId" = ${custodiaId} AND "companyId" = ${companyId} AND "borradaEn" IS NULL`,
    ]);
    const leer = (clave: string) =>
      this.archivos.leer(clave, 'image/jpeg').catch((err) => {
        this.logger.warn(
          `No se pudo leer ${clave} para el reporte: ${(err as Error).message}`,
        );
        return null;
      });
    const fotos: DatosTrazabilidad['fotos'] = [];
    let usado = 0;
    // Por lotes pequeños y en orden: se controla el peso acumulado y no se carga todo a la vez en memoria.
    for (let i = 0; i < filas.length; i += LOTE_LECTURA_FOTOS) {
      const lote = filas.slice(i, i + LOTE_LECTURA_FOTOS);
      const leidas = await Promise.all(
        lote.map(async (f) => {
          const cabeOriginal =
            f.bytes <= MAX_BYTES_FOTO_ORIGINAL &&
            usado + f.bytes <= PRESUPUESTO_FOTOS_BYTES;
          const buffer =
            (cabeOriginal ? await leer(f.claveArchivo) : null) ??
            (await leer(f.claveMiniatura));
          return { f, buffer };
        }),
      );
      for (const { f, buffer } of leidas) {
        if (!buffer) continue;
        usado += buffer.length;
        fotos.push({
          buffer,
          tomadaEn: f.tomadaEn,
          detalle: [
            MOMENTO_FOTO[f.momento] ?? f.momento,
            f.puntoNombre,
            f.etiqueta,
          ]
            .filter(Boolean)
            .join(' · '),
          lat: f.lat,
          lng: f.lng,
        });
      }
    }
    return { fotos, total: total[0]?.n ?? 0 };
  }

  /** El PDF del reporte de trazabilidad de un viaje de la empresa. */
  async generar(
    custodiaId: number,
    companyId: number,
    opciones: { incluirNoRealizadas: boolean },
  ) {
    const viaje = await this.custodias.findOne(custodiaId, companyId);
    const ahora = new Date();
    const [empresa, cfg, eventos, segFilas, alertas, foto, mapa] =
      await Promise.all([
        this.prisma.company.findUnique({
          where: { id: companyId },
          select: {
            name: true,
            logoUrl: true,
            primaryColor: true,
            accentColor: true,
          },
        }),
        this.config.leerConfig(companyId),
        this.prisma.$queryRaw<
          (EventoBitacora & { autorNombre: string | null })[]
        >`
        SELECT "clientUuid", "tipo", "novedadTipo", "puntoNombre", "texto", "ocurridoEn", "lat", "lng", "datos",
               "autorNombre"
        FROM "CustodiaEvento"
        WHERE "custodiaId" = ${custodiaId} AND "companyId" = ${companyId} AND "tipo" <> 'OBSERVACION'
        ORDER BY "ocurridoEn" ASC, "id" ASC`,
        this.prisma.$queryRaw<
          { intervaloMin: number; toleranciaMin: number }[]
        >`
        SELECT "intervaloMin", "toleranciaMin" FROM "CustodiaSeguimiento" WHERE "custodiaId" = ${custodiaId}`,
        this.prisma.$queryRaw<{ venceEn: Date | null }[]>`
        SELECT "venceEn" FROM "CustodiaAlerta"
        WHERE "custodiaId" = ${custodiaId} AND "companyId" = ${companyId} AND "tipo" = 'MARCACION_ATRASADA'
        ORDER BY "venceEn" ASC`,
        this.fotosDelViaje(custodiaId, companyId),
        this.seguimiento.mapa(companyId, custodiaId),
      ]);

    const salidaEn = viaje.fechaHoraSalida ?? null;
    const llegadaEn = viaje.fechaHoraLlegada ?? null;
    const enCurso = String(viaje.estado) === 'EN_CAMINO';
    const intervaloMin =
      segFilas[0]?.intervaloMin ??
      viaje.intervaloMarcacionMin ??
      cfg.intervaloMarcacionMin;
    const toleranciaMin =
      segFilas[0]?.toleranciaMin ?? cfg.toleranciaMarcacionMin;

    const esperadas = marcacionesEsperadas({
      salidaEn,
      hastaEn: llegadaEn ?? (enCurso ? ahora : null),
      marcaciones: eventos
        .filter((e) => e.tipo === 'MARCACION')
        .map((e) => e.ocurridoEn),
      intervaloMin,
      toleranciaMin,
      alertasVenceEn: alertas
        .map((a) => a.venceEn)
        .filter((v): v is Date => !!v),
    });
    const noRealizadas = esperadas
      .filter((e) => !e.cumplida)
      .map((e) => e.esperadaEn);

    const guia: GuiaCustodia =
      viaje.guia && typeof viaje.guia === 'object' && !Array.isArray(viaje.guia)
        ? viaje.guia
        : {};
    const personas = personasDelViaje(viaje);
    const aCargo = viaje.custodioACargo
      ? (personas.find((p) => p.rol === viaje.custodioACargo)?.nombre ?? '')
      : '';
    const eventoSalida = eventos.find((e) => e.tipo === 'SALIDA');
    const eventoLlegada = eventos.find((e) => e.tipo === 'LLEGADA');
    // Quien marcó la salida o la llegada: el custodio en el celular; si la marcó la oficina no queda su nombre.
    const iniciadoPor =
      eventoSalida?.autorNombre ?? (salidaEn ? 'Oficina' : '');
    const finalizadoPor =
      eventoLlegada?.autorNombre ?? (llegadaEn ? 'Oficina' : '');

    const duracionMs = salidaEn
      ? (llegadaEn ?? (enCurso ? ahora : salidaEn)).getTime() -
        salidaEn.getTime()
      : 0;

    const puntoSalida = await leerPuntoSalida(this.prisma, companyId, custodiaId);

    const datos: DatosTrazabilidad = {
      empresa: {
        nombre: empresa?.name ?? '',
        logo: empresa ? await this.logoEmpresa(empresa) : null,
        colorPrimario: empresa?.primaryColor ?? '',
        colorAcento: empresa?.accentColor ?? '',
      },
      control: lineaControlDocumento(cfg.controlDocumentos.TRAZABILIDAD),
      codigoDocumento:
        cfg.controlDocumentos.TRAZABILIDAD.mostrar &&
        cfg.controlDocumentos.TRAZABILIDAD.codigo
          ? cfg.controlDocumentos.TRAZABILIDAD.codigo
          : null,
      generadoEn: ahora,
      viaje: {
        numeroGuia: viaje.numeroGuia,
        cliente: (viaje.cliente ?? '').trim(),
        clienteIdentificacion: await identificacionDelCliente(this.prisma, companyId, viaje),
        numeroPedido:
          typeof guia.numeroGuiaCliente === 'string'
            ? guia.numeroGuiaCliente.trim()
            : '',
        estado: String(viaje.estado),
        creadoEn: viaje.createdAt,
        salidaEn,
        llegadaEn,
        iniciadoPor,
        finalizadoPor,
        patrulla: (viaje.patrulla ?? '').trim(),
        aCargo,
        placa: (viaje.placa ?? '').trim(),
        custodios: personas.map((p) => p.nombre),
        salida: {
          direccion: (viaje.direccionSalida ?? '').trim(),
          puntos: lineasSalida(viaje.direccionSalida, puntoSalida, eventoSalida),
        },
      },
      duracionMs,
      enCurso,
      marcacionesCumplidas: eventos.filter((e) => e.tipo === 'MARCACION')
        .length,
      marcacionesEsperadas: opciones.incluirNoRealizadas
        ? esperadas.length
        : null,
      incluirNoRealizadas: opciones.incluirNoRealizadas,
      filas: construirBitacora({
        eventos,
        salidaEn,
        intervaloMin,
        toleranciaMin,
        noRealizadas: opciones.incluirNoRealizadas ? noRealizadas : [],
        alertasVenceEn: alertas
          .map((a) => a.venceEn)
          .filter((v): v is Date => !!v),
      }),
      fotos: foto.fotos,
      totalFotos: foto.total,
      mapa: {
        puntos: mapa.puntos.map((p) => ({
          clase: p.clase,
          lat: p.lat,
          lng: p.lng,
        })),
      },
    };

    // Calles de OpenStreetMap bajo los puntos del mapa; si no se pueden bajar, el PDF sale con la cuadrícula de siempre.
    const puntosMapa = datos.mapa.puntos;
    const base = await descargarMapaBase(
      planearMapaBase(puntosMapa, { ancho: ANCHO_MAPA_PDF, alto: ALTO_MAPA_PDF, margen: 42 }),
    ).catch(() => null);
    datos.mapa.base = base;

    const buffer = await generarPdfTrazabilidad(datos);
    return {
      viaje,
      buffer,
      nombreArchivo: nombreArchivoTrazabilidad(
        viaje.numeroGuia,
        viaje.cliente ?? '',
      ),
    };
  }
}
