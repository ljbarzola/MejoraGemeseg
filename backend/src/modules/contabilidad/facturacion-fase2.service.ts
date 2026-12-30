import { esFechaReal } from '../../common/utils/fecha-real';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GmailMailService } from '../mail/gmail-mail.service';
import { FacturacionService, inferirTipoId, type FacturaDto } from './facturacion.service';
import { FacturaPdfService } from './factura-pdf.service';
import { EmisoresService } from './emisores.service';
import { CobroViajesService } from './cobro-viajes.service';
import { empresaSugerida, pilarUnico } from './emisores.util';
import { correosPruebaPermitidos } from '../custodias/custodias-documentos.util';
import { diasDelMes, dondeFechaViaje, esMesValido, fechaDeViaje, diaEcuador, rangoDiasEcuador } from '../../common/utils/viaje-fechas.util';

const IVA_PCT = 15;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
const esDia = (s: unknown): s is string => esFechaReal(s) && s.length === 10;
const esCorreo = (s: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s);

/**
 * Fase 2 de la facturación: facturas de contratos (un borrador por contrato y mes), facturas desde los viajes de
 * custodia de un cliente y envío de la factura por correo con registro de cada intento (para ver cuáles fallaron).
 */
/** Fallo al mandar un correo: `causa` dice si el servidor rechazó la dirección o si falló el envío (credenciales, servidor caído…). */
export class EnvioCorreoError extends BadRequestException {
  constructor(readonly causa: 'RECHAZO' | 'FALLA', mensaje: string) { super(mensaje); }
}

/** El texto de error del servidor de correo, ¿habla de la dirección del destinatario? */
export const esRechazoDeDestinatario = (mensaje: string) =>
  /(recipient|destinatario|mailbox|no such user|user unknown|unknown user|invalid (to|address|email)|address rejected|rechaz|\b55[0-4]\b|5\.1\.[1-3])/i.test(mensaje);

@Injectable()
export class FacturacionFase2Service {
  private readonly logger = new Logger(FacturacionFase2Service.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly facturas: FacturacionService,
    private readonly pdf: FacturaPdfService,
    private readonly mail: GmailMailService,
    private readonly emisores: EmisoresService,
    // 2026-12-15: precio de cada viaje de custodia («Viajes por cobrar»).
    private readonly cobro: CobroViajesService,
  ) {}

  // ───────────── Contratos del mes ─────────────

  /** Contratos de servicio vigentes en el mes, con la factura de ese mes si ya existe. */
  async contratosDelMes(companyId: number, mesIn?: string, emisorIds?: number[]) {
    const mes = esMesValido(mesIn) ? mesIn : diaEcuador(new Date()).slice(0, 7);
    const { desde, hasta } = diasDelMes(mes);
    const contratos = await this.prisma.salesAgreement.findMany({
      where: {
        companyId, kind: 'SERVICIO', status: 'ACTIVO',
        startDate: { lte: new Date(`${hasta}T00:00:00Z`) },
        OR: [{ endDate: null }, { endDate: { gte: new Date(`${desde}T00:00:00Z`) } }],
      },
      include: { salesClient: { select: { id: true, name: true, razonSocial: true } }, services: { include: { service: { select: { name: true, pilar: true } } } } },
      orderBy: { id: 'asc' },
    });
    // «Ya facturado» NO se filtra por empresa: un contrato cubierto por la factura de cualquier empresa no se vuelve a ofrecer.
    const hechas = await this.prisma.$queryRaw<{ agreementId: number; id: number; numero: string | null; estado: string; emisorId: number | null; emisorNombre: string | null }[]>`
      SELECT x."agreementId", f."id", f."numero", f."estado", f."emisorId", (SELECT e."nombre" FROM "ContabEmisor" e WHERE e."id" = f."emisorId") AS "emisorNombre" FROM (
        SELECT "agreementId", "facturaId" FROM "ContabFacturaContrato" WHERE "companyId" = ${companyId} AND "periodo" = ${mes}
        UNION
        SELECT "agreementId", "id" FROM "ContabFactura" WHERE "companyId" = ${companyId} AND "periodo" = ${mes} AND "agreementId" IS NOT NULL
      ) x JOIN "ContabFactura" f ON f."id" = x."facturaId" AND f."estado" <> 'ANULADA'`;
    const porContrato = new Map(hechas.map((h) => [h.agreementId, h]));
    // Empresa de cada contrato: la de su factura del mes; si no hay, la del pilar de sus servicios; si no se sabe, queda «Por asignar».
    const basicos = await this.emisores.basicos(companyId);
    const nombres = new Map(basicos.map((e) => [e.id, e.nombre]));
    const filas = contratos.map((c) => {
        const f = porContrato.get(c.id);
        const empresaId = f ? f.emisorId : empresaSugerida(basicos, [], pilarUnico(c.services.map((s) => s.service.pilar)));
        return {
          agreementId: c.id,
          titulo: c.title ?? '',
          salesClientId: c.salesClientId,
          clienteNombre: c.salesClient.razonSocial || c.salesClient.name,
          servicios: c.services.map((s) => s.service.name),
          valorMensual: c.monthlyValue === null ? null : Number(c.monthlyValue),
          inicio: c.startDate.toISOString().slice(0, 10),
          fin: c.endDate ? c.endDate.toISOString().slice(0, 10) : null,
          factura: f ? { id: f.id, numero: f.numero, estado: f.estado, emisorNombre: f.emisorNombre } : null,
          emisorId: empresaId,
          emisorNombre: empresaId ? nombres.get(empresaId) ?? null : null,
          empresaSugerida: !f,
        };
    });
    // Con el filtro de empresas: los contratos de las empresas marcadas y los que aún no tienen una clara («Por asignar»).
    return { mes, contratos: filas.filter((c) => !emisorIds || c.emisorId === null || emisorIds.includes(c.emisorId)) };
  }

  /** Crea el borrador del mes de cada contrato pedido. Nada se emite: el borrador se revisa y se emite aparte. */
  async generarDeContratos(companyId: number, userId: number, mesIn: string, ids: number[], emisorId?: number | null) {
    if (!esMesValido(mesIn)) throw new BadRequestException('El mes no es válido.');
    // Todas las facturas de este lote son de la misma empresa: se valida una vez, antes de crear nada.
    const emisor = await this.emisores.exigir(companyId, emisorId, 'la empresa que factura');
    const lista = [...new Set((ids ?? []).filter((n) => Number.isInteger(n)))];
    if (!lista.length) throw new BadRequestException('Elige al menos un contrato.');
    const { contratos } = await this.contratosDelMes(companyId, mesIn);
    const creadas: { agreementId: number; facturaId: number }[] = [];
    const omitidas: { agreementId: number; clienteNombre: string; motivo: string }[] = [];
    for (const id of lista) {
      const c = contratos.find((x) => x.agreementId === id);
      if (!c) { omitidas.push({ agreementId: id, clienteNombre: '', motivo: 'No está vigente en ese mes.' }); continue; }
      const omitir = (motivo: string) => omitidas.push({ agreementId: id, clienteNombre: c.clienteNombre, motivo });
      if (c.factura) { omitir('Ya tiene factura de este mes.'); continue; }
      if (!c.valorMensual || c.valorMensual <= 0) { omitir('No tiene valor mensual: escríbelo en «Facturar el mes».'); continue; }
      const sc = await this.prisma.salesClient.findFirst({ where: { id: c.salesClientId, companyId } });
      if (!sc) { omitir('El cliente ya no existe.'); continue; }
      const identificacion = (sc.ruc || '').trim();
      const dto: FacturaDto = {
        emisorId: emisor.id,
        salesClientId: sc.id,
        clienteTipoId: sc.tipoIdentificacion || inferirTipoId(identificacion),
        clienteIdentificacion: identificacion,
        clienteNombre: sc.razonSocial || sc.name,
        clienteDireccion: sc.address || '',
        clienteEmail: sc.emailFacturacion || sc.email || '',
        clienteTelefono: sc.phone || '',
        observaciones: `Contrato #${id}${c.titulo ? ` «${c.titulo}»` : ''} · ${nombreMes(mesIn)}`,
        lineas: [{
          descripcion: `${c.titulo || c.servicios.join(', ') || 'Servicio'} — ${nombreMes(mesIn)}`,
          cantidad: 1, precioUnitario: c.valorMensual, ivaPct: IVA_PCT,
        }],
      };
      try {
        const f = await this.facturas.crear(companyId, userId, dto, { origen: 'CONTRATO', agreementId: id, periodo: mesIn });
        creadas.push({ agreementId: id, facturaId: f.id });
      } catch (e) {
        if (e instanceof BadRequestException) { omitir(String(e.message)); continue; }
        this.logger.error(`No se pudo crear la factura del contrato ${id}: ${(e as Error).message}`);
        omitir('No se pudo crear. Inténtalo de nuevo.');
      }
    }
    return { mes: mesIn, creadas, omitidas };
  }

  // ───────────── Viajes de custodia ─────────────

  /** Viajes que llegaron en el rango, sin facturar. Con `cliente` solo los de ese cliente; sin él, agrupa por cliente. */
  async viajesPorFacturar(companyId: number, desdeIn?: string, hastaIn?: string, cliente?: string, emisorIds?: number[]) {
    if (desdeIn && !esDia(desdeIn)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (hastaIn && !esDia(hastaIn)) throw new BadRequestException('La fecha «hasta» no es válida.');
    const viajes = await this.prisma.custodia.findMany({
      where: {
        companyId, estado: 'LLEGO',
        ...(cliente ? { cliente: { equals: cliente, mode: 'insensitive' as const } } : {}),
        ...dondeFechaViaje(rangoDiasEcuador(desdeIn, hastaIn)),
      },
      select: { id: true, clienteId: true, numeroGuia: true, tipoCustodia: true, cliente: true, direccionSalida: true, direccionLlegada: true, fechaHoraSalida: true, createdAt: true },
      orderBy: { id: 'asc' },
    });
    const ya = new Set(
      (await this.prisma.$queryRaw<{ custodiaId: number }[]>`SELECT "custodiaId" FROM "ContabFacturaViaje" WHERE "companyId" = ${companyId}`)
        .map((r) => r.custodiaId),
    );
    // Empresa sugerida de cada viaje: la de la línea de servicio de su cliente; si no se puede deducir, «Por asignar» (siempre visible).
    const pendientes = viajes.filter((v) => !ya.has(v.id));
    const sugeridas = await this.emisores.sugeridasDeViajes(companyId, pendientes);
    const nombres = new Map((await this.emisores.basicos(companyId)).map((e) => [e.id, e.nombre]));
    const hoja = await this.cobro.preciosDe(companyId, pendientes.map((v) => v.id));
    return pendientes
      .map((v) => {
        const sugerido = sugeridas.get(v.id) ?? null;
        return {
          id: v.id, numeroGuia: v.numeroGuia, tipo: v.tipoCustodia as string, cliente: v.cliente.trim() || 'Sin cliente',
          origen: v.direccionSalida, destino: v.direccionLlegada, fecha: diaEcuador(fechaDeViaje(v)),
          emisorSugeridoId: sugerido, emisorSugeridoNombre: sugerido ? nombres.get(sugerido) ?? null : null,
          // Precio que Contabilidad ya puso al viaje (null = sin precio todavía).
          precioBase: hoja.get(v.id)?.base ?? null, precioExtras: hoja.get(v.id)?.extras ?? 0,
        };
      })
      .filter((v) => !emisorIds || v.emisorSugeridoId === null || emisorIds.includes(v.emisorSugeridoId));
  }

  /**
   * Factura (borrador) con los viajes elegidos de UN cliente del Directorio. Por defecto usa el precio que Contabilidad puso
   * a cada viaje en «Viajes por cobrar»: una línea por tipo y valor base, y una línea por cada viaje con adicionales (espera,
   * km extra…). `precios` (un precio por tipo) queda solo por compatibilidad. El cliente es el VINCULADO a los viajes.
   */
  async facturarViajes(
    companyId: number, userId: number,
    body: { cliente?: string; custodiaIds?: number[]; precios?: Record<string, number>; emisorId?: number | null; usarHoja?: boolean },
  ) {
    const emisor = await this.emisores.exigir(companyId, body?.emisorId, 'la empresa que factura');
    const ids = [...new Set((body?.custodiaIds ?? []).filter((n) => Number.isInteger(n)))];
    if (!ids.length) throw new BadRequestException('Elige al menos un viaje.');
    const elegidos = await this.cobro.hoja(companyId, undefined, undefined, undefined, ids);
    if (elegidos.length !== ids.length || elegidos.some((v) => v.facturaId)) {
      throw new BadRequestException('Algún viaje ya se facturó o todavía no llegó. Actualiza la lista.');
    }
    const sinCliente = elegidos.filter((v) => !v.clienteFacturable);
    if (sinCliente.length) {
      throw new BadRequestException(`Elige o crea el cliente al que se le factura ${sinCliente.map((v) => v.numeroGuia).join(', ')}.`);
    }
    const clienteIds = [...new Set(elegidos.map((v) => v.clienteFacturable!.id))];
    if (clienteIds.length > 1) throw new BadRequestException('Una factura es de un solo cliente: elige viajes del mismo cliente.');
    const sc = await this.prisma.salesClient.findFirst({ where: { id: clienteIds[0], companyId } });
    if (!sc) throw new BadRequestException('El cliente de estos viajes ya no está en el Directorio. Vuelve a elegirlo.');

    const lineas: { descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number }[] = [];
    if (body?.precios && !body?.usarHoja) {
      // Compatibilidad: un mismo precio por tipo para todos los viajes.
      const porTipo = new Map<string, typeof elegidos>();
      for (const v of elegidos) porTipo.set(v.tipo, [...(porTipo.get(v.tipo) ?? []), v]);
      for (const [tipo, vs] of porTipo) {
        const precio = Number(body.precios[tipo]);
        if (!Number.isFinite(precio) || precio <= 0) throw new BadRequestException(`El precio debe ser mayor que $0. Indica el precio por viaje de ${TIPO_LABEL[tipo] ?? tipo}.`);
        lineas.push({ descripcion: `Custodia ${TIPO_LABEL[tipo] ?? tipo} (${vs.length} viaje${vs.length === 1 ? '' : 's'})`, cantidad: vs.length, precioUnitario: precio, ivaPct: IVA_PCT });
      }
    } else {
      const sinPrecio = elegidos.filter((v) => v.precioBase === null || !(v.precioBase > 0));
      if (sinPrecio.length) throw new BadRequestException(`Falta poner el precio de: ${sinPrecio.map((v) => v.numeroGuia).join(', ')}.`);
      const grupos = new Map<string, { tipo: string; precio: number; n: number }>();
      for (const v of elegidos) {
        const k = `${v.tipo}|${v.precioBase}`;
        const g = grupos.get(k) ?? { tipo: v.tipo, precio: v.precioBase as number, n: 0 };
        g.n += 1;
        grupos.set(k, g);
      }
      for (const g of grupos.values()) {
        lineas.push({ descripcion: `Custodia ${TIPO_LABEL[g.tipo] ?? g.tipo} (${g.n} viaje${g.n === 1 ? '' : 's'})`, cantidad: g.n, precioUnitario: g.precio, ivaPct: IVA_PCT });
      }
      for (const v of elegidos) {
        if (v.precioExtras > 0) {
          lineas.push({ descripcion: `Adicionales guía ${v.numeroGuia}${v.extrasDetalle ? `: ${v.extrasDetalle}` : ''}`.slice(0, 200), cantidad: 1, precioUnitario: v.precioExtras, ivaPct: IVA_PCT });
        }
      }
    }
    const identificacion = (sc.ruc || '').trim();
    const guias = elegidos.map((v) => `${v.numeroGuia} (${v.fecha.split('-').reverse().join('/')})`).join(', ');
    const f = await this.facturas.crear(companyId, userId, {
      emisorId: emisor.id,
      salesClientId: sc.id,
      clienteTipoId: sc.tipoIdentificacion || inferirTipoId(identificacion),
      clienteIdentificacion: identificacion,
      clienteNombre: sc.razonSocial || sc.name,
      clienteDireccion: sc.address || '',
      clienteEmail: sc.emailFacturacion || sc.email || '',
      clienteTelefono: sc.phone || '',
      observaciones: `Guías: ${guias}`.slice(0, 1900),
      lineas,
    }, { origen: 'VIAJES' });
    try {
      for (const v of elegidos) {
        await this.prisma.$executeRaw`INSERT INTO "ContabFacturaViaje" ("facturaId", "custodiaId", "companyId") VALUES (${f.id}, ${v.id}, ${companyId})`;
      }
    } catch {
      await this.prisma.$executeRaw`DELETE FROM "ContabFactura" WHERE "id" = ${f.id} AND "companyId" = ${companyId}`;
      throw new BadRequestException('Alguien más acaba de facturar uno de esos viajes. Actualiza la lista.');
    }
    return f;
  }

  // ───────────── Envío por correo ─────────────

  async envios(companyId: number, facturaId: number) {
    return this.prisma.$queryRaw<unknown[]>`
      SELECT e."id", e."destinatario", e."estado", e."error", e."createdAt"::text AS "createdAt", u."fullName" AS "enviadoPor"
      FROM "ContabFacturaEnvio" e LEFT JOIN "User" u ON u."id" = e."enviadoPor"
      WHERE e."companyId" = ${companyId} AND e."facturaId" = ${facturaId} ORDER BY e."id" DESC`;
  }

  /** En producción cualquier correo; fuera de producción solo las cuentas de prueba (CORREO_PRUEBA_PERMITIDOS). */
  private correoPermitido(correo: string): boolean {
    if (process.env.NODE_ENV === 'production') return true;
    return correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS).includes(correo.trim().toLowerCase());
  }

  // ───────────── Emitir y enviar en lote (2026-12-22) ─────────────

  private idsDeLote(ids: unknown): number[] {
    const lista = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!lista.length) throw new BadRequestException('Marca al menos una factura.');
    if (lista.length > 100) throw new BadRequestException('Se procesan hasta 100 facturas por vez.');
    return lista;
  }

  /**
   * Emite varios borradores de una vez, en orden de fecha (así la numeración sigue el orden de las fechas). Cada factura pasa por el mismo
   * procedimiento de siempre; si una falla (sin líneas, total en cero, fecha futura…) se cuenta como error y las demás siguen.
   */
  async emitirLote(companyId: number, userId: number, idsIn: unknown) {
    const ids = this.idsDeLote(idsIn);
    const orden = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabFactura" WHERE "companyId" = ${companyId} AND "id" = ANY(${ids}::int[])
      ORDER BY "fechaEmision" NULLS LAST, "id"`;
    const ordenados = [...orden.map((o) => o.id), ...ids.filter((i) => !orden.some((o) => o.id === i))];
    const resultados: { facturaId: number; estado: 'EMITIDA' | 'ERROR'; numero: string | null; cliente: string; total: number; mensaje: string }[] = [];
    for (const id of ordenados) {
      let cliente = '';
      let total = 0;
      try {
        const antes = await this.facturas.detalle(companyId, id);
        cliente = antes.clienteNombre;
        total = antes.total;
        const f = await this.facturas.emitir(companyId, userId, id);
        resultados.push({ facturaId: id, estado: 'EMITIDA', numero: f.numero ?? null, cliente, total: f.total ?? total, mensaje: 'Emitida.' });
      } catch (err) {
        const conocido = err instanceof BadRequestException || (err as { status?: number })?.status === 404;
        if (!conocido) this.logger.error(`No se pudo emitir la factura ${id} en lote: ${(err as Error).message}`);
        resultados.push({
          facturaId: id, estado: 'ERROR', numero: null, cliente, total,
          mensaje: conocido ? (err as Error).message : 'No se pudo emitir. Inténtalo de nuevo.',
        });
      }
    }
    const emitidas = resultados.filter((r) => r.estado === 'EMITIDA');
    return {
      resultados, emitidas: emitidas.length, conError: resultados.length - emitidas.length,
      totalEmitido: Math.round(emitidas.reduce((a, r) => a + r.total, 0) * 100) / 100,
    };
  }

  /**
   * Envía por correo varias facturas ya emitidas. No repite las que ya salieron (salvo que se pida), omite las que no tienen correo y,
   * fuera de producción, las que no son de una cuenta de prueba. Cada intento queda registrado como siempre.
   */
  async enviarLote(companyId: number, userId: number, idsIn: unknown, reenviar = false) {
    const ids = this.idsDeLote(idsIn);
    const resultados: { facturaId: number; estado: 'ENVIADA' | 'YA_ENVIADA' | 'SIN_CORREO' | 'OMITIDA' | 'RECHAZADA' | 'FALLA' | 'ERROR'; numero: string | null; cliente: string; destinatario: string; mensaje: string }[] = [];
    for (const id of ids) {
      let f;
      try { f = await this.facturas.detalle(companyId, id); } catch {
        resultados.push({ facturaId: id, estado: 'ERROR', numero: null, cliente: '', destinatario: '', mensaje: 'La factura no existe.' });
        continue;
      }
      const base = { facturaId: id, numero: f.numero ?? null, cliente: f.clienteNombre, destinatario: (f.clienteEmail ?? '').trim() };
      if (f.estado !== 'EMITIDA') { resultados.push({ ...base, estado: 'ERROR', mensaje: 'Solo se envían facturas emitidas.' }); continue; }
      if (!base.destinatario || !esCorreo(base.destinatario)) { resultados.push({ ...base, estado: 'SIN_CORREO', mensaje: 'El cliente no tiene un correo válido.' }); continue; }
      if (!this.correoPermitido(base.destinatario)) {
        resultados.push({ ...base, estado: 'OMITIDA', mensaje: 'Entorno de pruebas: solo se envía a cuentas de prueba.' });
        continue;
      }
      if (!reenviar) {
        const [ya] = await this.prisma.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "ContabFacturaEnvio" WHERE "companyId" = ${companyId} AND "facturaId" = ${id} AND "estado" = 'ENVIADO' LIMIT 1`;
        if (ya) { resultados.push({ ...base, estado: 'YA_ENVIADA', mensaje: 'Ya se le envió antes.' }); continue; }
      }
      try {
        await this.enviar(companyId, userId, id);
        resultados.push({ ...base, estado: 'ENVIADA', mensaje: 'Enviada.' });
      } catch (err) {
        if (err instanceof EnvioCorreoError) {
          resultados.push({ ...base, estado: err.causa === 'RECHAZO' ? 'RECHAZADA' : 'FALLA', mensaje: err.message });
          continue;
        }
        const conocido = err instanceof BadRequestException;
        if (!conocido) this.logger.error(`No se pudo enviar la factura ${id} en lote: ${(err as Error).message}`);
        resultados.push({ ...base, estado: 'FALLA', mensaje: conocido ? (err as Error).message : 'No se pudo enviar ahora; inténtalo más tarde o avisa a Sistemas.' });
      }
    }
    const cuenta = (e: string) => resultados.filter((r) => r.estado === e).length;
    return { resultados, enviadas: cuenta('ENVIADA'), yaEnviadas: cuenta('YA_ENVIADA'), sinCorreo: cuenta('SIN_CORREO'), omitidas: cuenta('OMITIDA'), rechazadas: cuenta('RECHAZADA'), fallas: cuenta('FALLA'), conError: cuenta('ERROR') };
  }

  /** Envía el PDF de una factura emitida. Cada intento queda registrado; si falla, se guarda un motivo corto y se avisa. */
  async enviar(companyId: number, userId: number, facturaId: number, destinatarioIn?: string) {
    const factura = await this.facturas.detalle(companyId, facturaId);
    if (factura.estado !== 'EMITIDA') throw new BadRequestException('Solo se envían facturas emitidas.');
    const para = (destinatarioIn ?? factura.clienteEmail ?? '').trim();
    if (!esCorreo(para)) throw new BadRequestException('Escribe un correo válido del cliente.');
    // Seguridad (2026-12-22): fuera de producción solo se escribe a las cuentas de prueba; nunca a clientes reales.
    if (!this.correoPermitido(para)) {
      throw new BadRequestException('Estás en el entorno de pruebas: solo se envían correos a las cuentas de prueba, no a clientes reales.');
    }
    const { empresa } = await this.facturas.datosParaPdf(companyId, facturaId);
    const pdf = await this.pdf.generar(factura, empresa);
    const registrar = (estado: string, error = '') => this.prisma.$executeRaw`
      INSERT INTO "ContabFacturaEnvio" ("companyId", "facturaId", "destinatario", "estado", "error", "enviadoPor")
      VALUES (${companyId}, ${facturaId}, ${para}, ${estado}, ${error.slice(0, 300)}, ${userId})`;
    try {
      await this.mail.sendMail({
        to: para,
        subject: `Factura ${factura.numero} — ${empresa.name}`,
        bodyText: `Estimados ${factura.clienteNombre},\n\nAdjuntamos la factura ${factura.numero} por ${factura.total.toFixed(2)} USD.\n\nSaludos,\n${empresa.name}`,
        fromName: empresa.name,
        // 2026-12-09: sale por la casilla de Contabilidad (Configuración → Correo de envío) y, si no tiene, por la general.
        companyId,
        modulo: 'CONTABILIDAD',
        attachments: [{ filename: `factura_${factura.numero}.pdf`, contentType: 'application/pdf', content: pdf }],
      });
      await registrar('ENVIADO');
      return { ok: true, destinatario: para };
    } catch (e) {
      this.logger.warn(`No se pudo enviar la factura ${factura.numero} a ${para}: ${(e as Error).message}`);
      await registrar('ERROR', (e as Error).message ?? 'Error desconocido');
      const msg = (e as Error).message ?? '';
      if (esRechazoDeDestinatario(msg)) throw new EnvioCorreoError('RECHAZO', 'El servidor de correo no aceptó esa dirección. Revisa que el correo del cliente esté bien escrito. El intento quedó registrado.');
      throw new EnvioCorreoError('FALLA', 'No se pudo enviar ahora; inténtalo más tarde o avisa a Sistemas. El intento quedó registrado.');
    }
  }
}
