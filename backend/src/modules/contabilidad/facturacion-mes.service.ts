import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { diasDelMes, diaEcuador, esMesValido } from '../../common/utils/viaje-fechas.util';
import { FacturacionService, inferirTipoId, problemaIdentificacionFiscal, type FacturaDto } from './facturacion.service';
import { r2 } from '../ventas/cotizador-precios.util';
import { EmisoresService } from './emisores.service';
import { empresaSugerida, pilarUnico } from './emisores.util';

const IVA_PCT = 15;
/** Sin RUC o cédula no se factura (no sirve para el SRI); la pantalla lo muestra desmarcado y sin poder marcarse. */
export const AVISO_SIN_IDENTIFICACION = 'Falta RUC o cédula: complétalo en Ventas → Directorio';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export interface ContratoPropuesta {
  agreementId: number;
  titulo: string;
  servicios: string[];
  valorMensual: number;
  inicio: string;
  fin: string | null;
}

export interface ClientePropuesta {
  salesClientId: number;
  clienteNombre: string;
  identificacion: string;
  email: string;
  /** Contratos que se facturarían (vigentes en el mes, con valor mensual y sin factura de ese mes). */
  contratos: ContratoPropuesta[];
  /** Contratos del cliente que ya tienen factura ese mes. */
  yaFacturados: { agreementId: number; facturaId: number; numero: string | null; estado: string }[];
  /** Falta algo para facturar (RUC o cédula: no se crea el borrador) o para enviar después (correo: el borrador se crea igual). */
  avisos: string[];
  /** Empresa que se propone para facturarle (la del pilar de sus servicios, o la única marcada en el filtro); null = elegirla a mano. */
  emisorSugeridoId: number | null;
  emisorSugeridoNombre: string | null;
}

/**
 * «Facturar el mes» (2026-12-09): propone un borrador por cliente con los contratos de servicio vigentes del mes y
 * los crea de una vez. Contabilidad SOLO LEE los contratos de Ventas (`SalesAgreement`: valor mensual, vigencia, cliente):
 * no los edita. Los borradores nunca se emiten ni se mandan al SRI desde aquí. El servidor vuelve a calcular todo.
 */
@Injectable()
export class FacturacionMesService {
  private readonly logger = new Logger(FacturacionMesService.name);

  constructor(private readonly prisma: PrismaService, private readonly facturas: FacturacionService, private readonly emisores: EmisoresService) {}

  /** Contratos ya cubiertos por una factura viva (no anulada) del mes: los de la tabla nueva y los de `agreementId`. */
  async cubiertosDelMes(companyId: number, mes: string) {
    const filas = await this.prisma.$queryRaw<{ agreementId: number; facturaId: number; numero: string | null; estado: string; emisorId: number | null }[]>`
      SELECT x."agreementId", f."id" AS "facturaId", f."numero", f."estado", f."emisorId" FROM (
        SELECT "agreementId", "facturaId" FROM "ContabFacturaContrato" WHERE "companyId" = ${companyId} AND "periodo" = ${mes}
        UNION
        SELECT "agreementId", "id" FROM "ContabFactura"
        WHERE "companyId" = ${companyId} AND "periodo" = ${mes} AND "agreementId" IS NOT NULL
      ) x JOIN "ContabFactura" f ON f."id" = x."facturaId" AND f."estado" <> 'ANULADA'`;
    return new Map(filas.map((f) => [f.agreementId, f]));
  }

  async propuesta(companyId: number, mesIn: string, emisorIds?: number[]) {
    if (!esMesValido(mesIn)) throw new BadRequestException('El mes no es válido.');
    const { desde, hasta } = diasDelMes(mesIn);
    const contratos = await this.prisma.salesAgreement.findMany({
      where: {
        companyId, kind: 'SERVICIO', status: 'ACTIVO',
        startDate: { lte: new Date(`${hasta}T00:00:00Z`) },
        OR: [{ endDate: null }, { endDate: { gte: new Date(`${desde}T00:00:00Z`) } }],
      },
      include: {
        salesClient: true,
        services: { include: { service: { select: { name: true, pilar: true } } } },
      },
      orderBy: { id: 'asc' },
    });
    const cubiertos = await this.cubiertosDelMes(companyId, mesIn);
    const clientes = new Map<number, ClientePropuesta>();
    const pilaresDe = new Map<number, (string | null)[]>();
    const sinValor: { agreementId: number; clienteNombre: string; titulo: string }[] = [];
    for (const c of contratos) {
      const sc = c.salesClient;
      const nombre = sc.razonSocial || sc.name;
      const valor = c.monthlyValue === null ? 0 : Number(c.monthlyValue);
      if (!valor || valor <= 0) {
        sinValor.push({ agreementId: c.id, clienteNombre: nombre, titulo: c.title ?? '' });
        continue;
      }
      let cli = clientes.get(sc.id);
      if (!cli) {
        const identificacion = (sc.ruc || '').trim();
        const avisos: string[] = [];
        const tipo = sc.tipoIdentificacion || inferirTipoId(identificacion);
        if (!identificacion) avisos.push(AVISO_SIN_IDENTIFICACION);
        else {
          const p = problemaIdentificacionFiscal(tipo, identificacion);
          if (p) avisos.push(p);
        }
        const email = (sc.emailFacturacion || sc.email || '').trim();
        if (!email) avisos.push('Falta el correo para enviar la factura');
        cli = { salesClientId: sc.id, clienteNombre: nombre, identificacion, email, contratos: [], yaFacturados: [], avisos, emisorSugeridoId: null, emisorSugeridoNombre: null };
        clientes.set(sc.id, cli);
      }
      pilaresDe.set(sc.id, [...(pilaresDe.get(sc.id) ?? []), ...c.services.map((s) => s.service.pilar)]);
      const hecha = cubiertos.get(c.id);
      if (hecha) {
        // «Ya facturado» solo se muestra si lo facturó una de las empresas marcadas; de todos modos el contrato no se vuelve a ofrecer (una factura por contrato y mes, de cualquier empresa).
        if (emisorIds && hecha.emisorId !== null && !emisorIds.includes(hecha.emisorId)) continue;
        cli.yaFacturados.push({ agreementId: c.id, facturaId: hecha.facturaId, numero: hecha.numero, estado: hecha.estado });
      } else {
        cli.contratos.push({
          agreementId: c.id, titulo: c.title ?? '', servicios: c.services.map((s) => s.service.name), valorMensual: r2(valor),
          inicio: c.startDate.toISOString().slice(0, 10), fin: c.endDate ? c.endDate.toISOString().slice(0, 10) : null,
        });
      }
    }
    // Cada cliente se propone con la empresa del pilar de sus servicios (si todos son del mismo pilar); siempre se puede cambiar.
    const basicos = await this.emisores.basicos(companyId);
    const nombres = new Map(basicos.map((e) => [e.id, e.nombre]));
    for (const cli of clientes.values()) {
      cli.emisorSugeridoId = empresaSugerida(basicos, [], pilarUnico(pilaresDe.get(cli.salesClientId) ?? []));
      cli.emisorSugeridoNombre = cli.emisorSugeridoId ? nombres.get(cli.emisorSugeridoId) ?? null : null;
    }
    // Con el filtro de empresas: los clientes de las empresas marcadas y los que no tienen una sugerida clara.
    const visibles = [...clientes.values()]
      .filter((c) => c.contratos.length > 0 || c.yaFacturados.length > 0)
      .filter((c) => !emisorIds || c.emisorSugeridoId === null || emisorIds.includes(c.emisorSugeridoId));
    return {
      mes: mesIn,
      clientes: visibles.sort((a, b) => a.clienteNombre.localeCompare(b.clienteNombre, 'es')),
      sinValor,
    };
  }

  /**
   * Crea un borrador por cliente. `clientes` lleva solo lo que la persona dejó marcado y el valor (antes de IVA) de cada
   * contrato, ya ajustado. Lo demás (cliente, descripción, IVA, totales) sale del servidor.
   */
  async generar(
    companyId: number, userId: number, mesIn: string,
    clientesIn: { salesClientId?: number; emisorId?: number | null; contratos?: { agreementId?: number; valor?: number }[] }[],
  ) {
    if (!esMesValido(mesIn)) throw new BadRequestException('El mes no es válido.');
    if (!Array.isArray(clientesIn) || !clientesIn.length) throw new BadRequestException('Deja al menos un cliente para facturar.');
    if (clientesIn.length > 300) throw new BadRequestException('Factura hasta 300 clientes por vez.');
    const { clientes } = await this.propuesta(companyId, mesIn);
    const creadas: { salesClientId: number; clienteNombre: string; facturaId: number; total: number }[] = [];
    const omitidas: { salesClientId: number; clienteNombre: string; motivo: string }[] = [];
    const vistos = new Set<number>();

    for (const pedido of clientesIn) {
      const id = Number(pedido?.salesClientId);
      const cli = clientes.find((c) => c.salesClientId === id);
      const nombre = cli?.clienteNombre ?? '';
      const omitir = (motivo: string) => omitidas.push({ salesClientId: id, clienteNombre: nombre, motivo });
      if (vistos.has(id)) { omitir('Estaba repetido en la lista.'); continue; }
      vistos.add(id);
      if (!cli) { omitir('Ya no tiene contratos por facturar en este mes.'); continue; }
      // Cada factura es de UNA empresa: la que se eligió para ese cliente (validada contra la cuenta y activa).
      let emisorId: number;
      try {
        emisorId = (await this.emisores.exigir(companyId, pedido.emisorId, 'la empresa que factura')).id;
      } catch (e) {
        omitir(e instanceof BadRequestException ? String(e.message) : 'Elige la empresa que factura.');
        continue;
      }
      // Una factura sin RUC o cédula no sirve para el SRI: no se crea ni siquiera como borrador desde aquí.
      if (!cli.identificacion) { omitir(AVISO_SIN_IDENTIFICACION); continue; }
      const pedidos = Array.isArray(pedido.contratos) ? pedido.contratos : [];
      const lineas: { agreementId: number; valor: number; c: ContratoPropuesta }[] = [];
      let problema = '';
      for (const p of pedidos) {
        const c = cli.contratos.find((x) => x.agreementId === Number(p?.agreementId));
        if (!c) { problema = 'Uno de los contratos ya tiene factura de este mes o dejó de estar vigente.'; break; }
        const valor = r2(Number(p?.valor));
        if (!Number.isFinite(valor) || valor <= 0 || valor > 1e8) { problema = `El valor de «${c.titulo || `contrato ${c.agreementId}`}» no es válido.`; break; }
        if (lineas.some((l) => l.agreementId === c.agreementId)) continue;
        lineas.push({ agreementId: c.agreementId, valor, c });
      }
      if (problema) { omitir(problema); continue; }
      if (!lineas.length) { omitir('No quedó ningún contrato para facturar.'); continue; }
      const sc = await this.prisma.salesClient.findFirst({ where: { id, companyId } });
      if (!sc) { omitir('El cliente ya no existe.'); continue; }
      const identificacion = (sc.ruc || '').trim();
      const dto: FacturaDto = {
        emisorId,
        salesClientId: sc.id,
        clienteTipoId: sc.tipoIdentificacion || inferirTipoId(identificacion),
        clienteIdentificacion: identificacion,
        clienteNombre: sc.razonSocial || sc.name,
        clienteDireccion: sc.address || '',
        clienteEmail: sc.emailFacturacion || sc.email || '',
        clienteTelefono: sc.phone || '',
        observaciones: `Facturación de ${nombreMes(mesIn)}. Contratos: ${lineas.map((l) => `#${l.agreementId}${l.c.titulo ? ` «${l.c.titulo}»` : ''}`).join(', ')}`.slice(0, 1900),
        lineas: lineas.map((l) => ({
          descripcion: `${l.c.titulo || l.c.servicios.join(', ') || 'Servicio'} — ${nombreMes(mesIn)}`,
          cantidad: 1, precioUnitario: l.valor, ivaPct: IVA_PCT,
        })),
      };
      let facturaId: number | null = null;
      try {
        const f = await this.facturas.crear(companyId, userId, dto, { origen: 'CONTRATO', agreementId: lineas[0].agreementId, periodo: mesIn });
        facturaId = f.id;
        for (const l of lineas) {
          await this.prisma.$executeRaw`
            INSERT INTO "ContabFacturaContrato" ("facturaId", "agreementId", "companyId", "periodo", "valor")
            VALUES (${f.id}, ${l.agreementId}, ${companyId}, ${mesIn}, ${l.valor})`;
        }
        creadas.push({ salesClientId: id, clienteNombre: nombre, facturaId: f.id, total: f.total });
      } catch (e) {
        if (facturaId) await this.prisma.$executeRaw`DELETE FROM "ContabFactura" WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
        if (e instanceof BadRequestException) { omitir(String(e.message)); continue; }
        // Casi siempre: otro usuario creó la factura de ese contrato un instante antes (índice único por contrato y mes).
        this.logger.error(`No se pudo crear la factura del mes de ${nombre}: ${(e as Error).message}`);
        omitir('No se pudo crear. Actualiza la lista (puede que ya tenga factura) e inténtalo de nuevo.');
      }
    }
    return { mes: mesIn, hoy: diaEcuador(new Date()), creadas, omitidas };
  }
}
