import { useCallback, useEffect, useState } from 'react';
import { Dona } from '../ventas/dashboard/DashboardGraficos';
import LineasGrafico from '../ventas/dashboard/LineasGrafico';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta, dinero, formatoDia } from '../ventas/dashboard/DashboardBits';
import { getContabilidadDashboard, getFacturacionDashboard, type FacturacionDashboard } from '../../services/contabilidad.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { usePerm } from '../../contexts/PermissionsContext';
import { COBRO_COLOR, COBRO_LABEL } from '../../utils/facturacion';
import { mesCorto, type FiltrosLista } from './ResumenFacturacion';
import { COLOR_SECTOR, etiquetaOpcion, type OpcionesSegmento, type Segmento } from './dashboardComun';
import { KPIS_SEIS, dineroCorto, dolaresLeyenda } from './graficos';
import PanelPendientes from '../common/PanelPendientes';
import ExportTableButton from '../common/ExportTableButton';
import DiasCobro from './DiasCobro';
import BalanceAproximado from './BalanceAproximado';
import { getPendientesContabilidad } from '../../services/contabilidad.service';

/**
 * Vista de todo Contabilidad en un vistazo: lo que se factura y se cobra (clientes) junto a lo que se paga
 * a chofer y custodios (personal). Cada pestaña del Dashboard tiene el detalle.
 */
/** «Falta pagar $X · + $Y por asignar»: lo por asignar (viajes sin empresa deducible) va aparte, sin mezclarse con la cifra de la empresa. */
function textoFaltaPagar(porPagar: number, porAsignar: number): string | null {
  const partes = [porPagar > 0 ? `Falta pagar ${dinero(porPagar)}` : '', porAsignar > 0 ? `+ ${dinero(porAsignar)} por asignar` : ''].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}

export default function ResumenGeneral({
  desde, hasta, segmento, opciones, onVerLista, onPorFacturar, onDetalle,
}: {
  desde: string;
  hasta: string;
  segmento: Segmento;
  opciones: OpcionesSegmento;
  onVerLista: (filtros: FiltrosLista) => void;
  onPorFacturar: () => void;
  onDetalle: (pestana: 'facturacion' | 'custodias') => void;
}) {
  const [fact, setFact] = useState<FacturacionDashboard | null>(null);
  const [cust, setCust] = useState<any>(null);
  const [error, setError] = useState(false);
  const { clave: claveEmpresas } = useEmpresasContab();
  // Lo del personal de custodia y las ventas ganadas solo se muestra si la empresa tiene esos módulos (2026-12-18);
  // Gemeseg los tiene y ve lo mismo de siempre.
  const { tieneModulo } = usePerm();
  const conCustodias = tieneModulo('CUSTODIAS');
  const conVentas = tieneModulo('VENTAS');

  const cargar = useCallback(async () => {
    setError(false);
    const f = { desde, hasta, sector: segmento.sector || undefined, tipoNegocio: segmento.tipoNegocio || undefined };
    try {
      const [a, b] = await Promise.all([getFacturacionDashboard(f), getContabilidadDashboard(f)]);
      setFact(a);
      setCust(b);
    } catch {
      setError(true);
    }
  }, [desde, hasta, segmento.sector, segmento.tipoNegocio, claveEmpresas]);
  useEffect(() => { cargar(); }, [cargar]);

  if (!fact || !cust) return <Cargando error={error} onReintentar={cargar} />;

  const k = cust.kpis;
  // «Pagado» = lo que ya se registró como pagado de los viajes del periodo (no lo que corresponde pagar).
  const pagado: number = k.pagado_usd ?? 0;
  const porPagar: number = k.por_pagar_usd ?? 0;
  const saldo = Math.round((fact.cobradoMes - pagado) * 100) / 100;
  const maxSaldo = Math.max(1, ...fact.topSaldos.map((c) => c.saldo));
  const maxTipo = Math.max(1, ...fact.porTipoNegocio.map((t) => t.monto));

  // Lo que se ve en el dashboard, en filas de texto para bajarlo a Excel o PDF (M-052): primero las cifras del periodo y luego mes a mes.
  const f2 = (n: number) => n.toFixed(2);
  const filasExport: { grupo: string; concepto: string; valor: string; detalle: string }[] = [
    { grupo: `Periodo ${formatoDia(desde)} – ${formatoDia(hasta)}`, concepto: 'Facturado', valor: f2(fact.facturadoMes), detalle: `${fact.nFacturasMes} factura(s) emitidas` },
    { grupo: 'Periodo', concepto: 'Cobrado', valor: f2(fact.cobradoMes), detalle: 'Lo que los clientes pagaron en el periodo' },
    { grupo: 'Hoy', concepto: 'Por cobrar', valor: f2(fact.porCobrar), detalle: 'Lo que se debe hoy' },
    { grupo: 'Hoy', concepto: 'Vencido', valor: f2(fact.vencido), detalle: 'Ya pasó su fecha de pago' },
    ...(conCustodias ? [{ grupo: 'Periodo', concepto: 'Pagado al personal', valor: f2(pagado), detalle: `Falta pagar ${f2(porPagar)}` }] : []),
    ...(conVentas ? [{ grupo: 'Hoy', concepto: 'Ventas ganadas por facturar', valor: String(fact.nPorFacturar), detalle: '' }] : []),
    ...(conCustodias ? [{ grupo: 'Periodo', concepto: 'Cobrado menos pagado al personal', valor: f2(saldo), detalle: '' }] : []),
    ...fact.porEstadoCobro.map((e) => ({ grupo: 'Estado de cobro', concepto: COBRO_LABEL[e.estado as keyof typeof COBRO_LABEL] ?? e.estado, valor: f2(e.monto), detalle: `${e.cantidad} factura(s)` })),
    ...fact.porSector.map((s) => ({ grupo: 'Público y privado', concepto: etiquetaOpcion(opciones.sector, s.clave), valor: f2(s.monto), detalle: `${s.cantidad} factura(s)` })),
    ...fact.topSaldos.map((c) => ({ grupo: 'Clientes que más deben', concepto: c.clienteNombre, valor: f2(c.saldo), detalle: `${c.nFacturas} factura(s)` })),
    ...fact.serie.map((s, i) => ({ grupo: 'Por mes', concepto: mesCorto(s.mes), valor: f2(s.facturado), detalle: conCustodias ? `Cobrado ${f2(s.cobrado)} · Costo del personal ${f2(cust.por_mes[i]?.total_usd ?? 0)} · Pagado al personal ${f2(cust.por_mes[i]?.pagado_usd ?? 0)}` : `Cobrado ${f2(s.cobrado)}` })),
  ];

  return (
    <div className="dash-pila">
      <PanelPendientes cargar={getPendientesContabilidad} recarga={claveEmpresas} />
      <div className="filter-bar" style={{ marginTop: 0 }}>
        <div className="filter-bar-fields"><span style={{ fontSize: 13, color: '#718096' }}>Baja las cifras de este resumen a Excel o PDF.</span></div>
        <div className="filter-bar-actions">
          <ExportTableButton
            titulo="Dashboard de Contabilidad"
            columns={[{ key: 'grupo', label: 'Grupo' }, { key: 'concepto', label: 'Concepto' }, { key: 'valor', label: 'Valor (USD o cantidad)' }, { key: 'detalle', label: 'Detalle' }]}
            defaultKeys={['grupo', 'concepto', 'valor', 'detalle']} rows={filasExport} getValue={(r, k) => r[k as 'grupo']}
          />
        </div>
      </div>
      {conCustodias && k.viajes_sin_tarifa > 0 && (
        <div className="dash-aviso" role="status">
          <span><strong>{k.viajes_sin_tarifa} viaje(s) de este periodo no tienen tarifa definida</strong> y se cuentan como $0 en lo que se paga al personal.</span>
        </div>
      )}

      <KpiFila className={conCustodias && conVentas ? KPIS_SEIS : 'dash-kpis--cuatro'}>
        <Contador titulo="Facturado" valor={dinero(fact.facturadoMes)} color="#2b6cb0" detalle={`${fact.nFacturasMes} factura(s) en el periodo`} onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Cobrado" valor={dinero(fact.cobradoMes)} color="#2f855a" detalle="Lo que los clientes pagaron en el periodo" onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Por cobrar" valor={dinero(fact.porCobrar)} color="#d97706" detalle="Lo que se debe hoy" onClick={() => onVerLista({ cobro: ['PENDIENTE', 'PARCIAL', 'VENCIDA'] })} />
        <Contador titulo="Vencido" valor={dinero(fact.vencido)} color="#c53030" detalle="Ya pasó su fecha de pago" onClick={() => onVerLista({ cobro: ['VENCIDA'] })} />
        {conCustodias && <Contador titulo="Pagado al personal" valor={dinero(pagado)} color="#6b46c1" detalle={textoFaltaPagar(porPagar, k.por_asignar_usd ?? 0) ?? `${k.viajes_finalizados} viaje(s), todo pagado`} onClick={() => onDetalle('custodias')} />}
        {conVentas && <Contador titulo="Por facturar" valor={fact.nPorFacturar} color="#718096" detalle="Ventas ganadas sin factura" onClick={onPorFacturar} />}
      </KpiFila>

      <div className="dash-grid">
        <Tarjeta titulo="Lo que entra y lo que sale por mes" hint="Los 6 meses hasta el final del periodo" className="dash-span2">
          <LineasGrafico
            aria={conCustodias ? 'Facturado, cobrado, costo del personal y pagado al personal por mes en dólares' : 'Facturado y cobrado por mes en dólares'}
            etiquetas={fact.serie.map((s) => mesCorto(s.mes))}
            series={[
              { nombre: 'Facturado', color: '#2b6cb0', valores: fact.serie.map((s) => Math.round(s.facturado)) },
              { nombre: 'Cobrado', color: '#2f855a', valores: fact.serie.map((s) => Math.round(s.cobrado)) },
              ...(conCustodias
                ? [
                    { nombre: 'Costo del personal', color: '#a0aec0', valores: cust.por_mes.map((m: any) => Math.round(m.total_usd)) },
                    { nombre: 'Pagado al personal', color: '#6b46c1', valores: cust.por_mes.map((m: any) => Math.round(m.pagado_usd ?? 0)) },
                  ]
                : []),
            ]}
          />
        </Tarjeta>

        <DiasCobro desde={desde} hasta={hasta} />

        <BalanceAproximado />

        <Tarjeta titulo="Estado de cobro" hint="Facturas emitidas, por su valor total">
          <Dona
            aria="Estado de cobro de las facturas emitidas"
            centroValor={dineroCorto(fact.porEstadoCobro.reduce((s, e) => s + e.monto, 0))}
            centroCompleto={dinero(fact.porEstadoCobro.reduce((s, e) => s + e.monto, 0))}
            formato={dolaresLeyenda}
            centroTitulo="emitidas"
            vacio="Todavía no hay facturas emitidas"
            segmentos={fact.porEstadoCobro.map((e) => {
              const clave = e.estado as keyof typeof COBRO_LABEL;
              return { key: e.estado, etiqueta: `${COBRO_LABEL[clave] ?? e.estado} (${e.cantidad})`, valor: Math.round(e.monto), color: COBRO_COLOR[clave] ?? '#94a3b8' };
            })}
          />
        </Tarjeta>

        <Tarjeta titulo="Público y privado" hint="Lo facturado en el periodo, según el cliente">
          <Dona
            aria="Facturado por sector del cliente"
            centroValor={dineroCorto(fact.facturadoMes)}
            centroCompleto={dinero(fact.facturadoMes)}
            formato={dolaresLeyenda}
            centroTitulo="facturado"
            vacio="No hay facturas en este periodo"
            segmentos={fact.porSector.map((s) => ({
              key: s.clave, etiqueta: `${etiquetaOpcion(opciones.sector, s.clave)} (${s.cantidad})`, valor: Math.round(s.monto), color: COLOR_SECTOR[s.clave] ?? '#94a3b8',
            }))}
          />
        </Tarjeta>

        <Tarjeta titulo="Tipo de negocio" hint="Lo facturado en el periodo, según el cliente">
          {fact.porTipoNegocio.length === 0 ? (
            <SinDatos texto="No hay facturas en este periodo." />
          ) : (
            fact.porTipoNegocio.slice(0, 7).map((t) => (
              <BarraH key={t.clave} etiqueta={`${etiquetaOpcion(opciones.tipoNegocio, t.clave)} (${t.cantidad})`} valor={t.monto} max={maxTipo} color={t.clave === 'SIN_DEFINIR' ? '#cbd5e1' : '#2b6cb0'} detalle={dinero(t.monto)} />
            ))
          )}
        </Tarjeta>

        <Tarjeta titulo="Clientes que más deben" hint="Los 8 mayores saldos por cobrar">
          {fact.topSaldos.length === 0 ? (
            <SinDatos texto="No hay saldos por cobrar." />
          ) : (
            fact.topSaldos.slice(0, 8).map((c) => (
              <BarraH key={c.clienteNombre} etiqueta={`${c.clienteNombre} (${c.nFacturas})`} valor={c.saldo} max={maxSaldo} color="#c53030" detalle={dinero(c.saldo)} />
            ))
          )}
        </Tarjeta>

        {conCustodias && <Tarjeta titulo="Cobrado menos pagado al personal" hint="Solo lo ya pagado de los viajes del periodo; no incluye otros gastos de la empresa">
          <p style={{ margin: 0, fontSize: '2.2rem', fontWeight: 800, color: saldo >= 0 ? '#2f855a' : '#c53030' }}>
            {saldo < 0 ? '−' : ''}{dinero(Math.abs(saldo))}
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: '#718096' }}>
            Cobrado {dinero(fact.cobradoMes)} − pagado al personal {dinero(pagado)}.
          </p>
          {porPagar > 0 && (
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#b7791f' }}>
              Todavía falta pagar {dinero(porPagar)} al personal por los viajes de este periodo.
            </p>
          )}
        </Tarjeta>}
      </div>
    </div>
  );
}
