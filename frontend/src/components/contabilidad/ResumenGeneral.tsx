import { useCallback, useEffect, useState } from 'react';
import { Dona } from '../ventas/dashboard/DashboardGraficos';
import LineasGrafico from '../ventas/dashboard/LineasGrafico';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta, dinero, formatoDia } from '../ventas/dashboard/DashboardBits';
import { getContabilidadDashboard, getFacturacionDashboard, type FacturacionDashboard } from '../../services/contabilidad.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { usePerm } from '../../contexts/PermissionsContext';
import { COBRO_COLOR, COBRO_LABEL, plural } from '../../utils/facturacion';
import { mesCorto, type FiltrosLista } from './ResumenFacturacion';
import { COLOR_SECTOR, etiquetaOpcion, type OpcionesSegmento, type Segmento } from './dashboardComun';
import { KPIS_SEIS, KPIS_SIETE, dineroCorto, dolaresLeyenda } from './graficos';
import { getReporteGastos } from '../../services/contabilidad-gastos.service';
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
function textoFaltaPagar(porPagar: number, porAsignar: number, sinTarifa = 0): string | null {
  const partes = [
    porPagar > 0 ? `Falta pagar ${dinero(porPagar)}` : '',
    sinTarifa > 0 ? `${sinTarifa} pendiente${sinTarifa === 1 ? '' : 's'} sin tarifa` : '',
    porAsignar > 0 ? `+ ${dinero(porAsignar)} por asignar` : '',
  ].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}

/** Los 6 meses que termina el periodo (los mismos de la gráfica): «2026-07» … «2026-12». */
function seisMeses(hasta: string): string[] {
  const [y, m] = hasta.split('-').map(Number);
  return Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(y, m - 1 - (5 - i), 1)).toISOString().slice(0, 7));
}

export default function ResumenGeneral({
  desde, hasta, segmento, opciones, onVerLista, onPorFacturar, onDetalle, onGastos,
}: {
  desde: string;
  hasta: string;
  segmento: Segmento;
  opciones: OpcionesSegmento;
  onVerLista: (filtros: FiltrosLista) => void;
  onPorFacturar: () => void;
  onDetalle: (pestana: 'facturacion' | 'custodias') => void;
  onGastos?: () => void;
}) {
  const [fact, setFact] = useState<FacturacionDashboard | null>(null);
  const [cust, setCust] = useState<any>(null);
  // Gastos registrados (sin anular, con IVA como lo facturado): del periodo y mes a mes. Si no cargan, el resto del dashboard sigue.
  const [gastos, setGastos] = useState<{ periodo: number; cantidad: number; porMes: Record<string, number> } | null>(null);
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
      const meses = seisMeses(hasta);
      const [a, b, g] = await Promise.all([
        getFacturacionDashboard(f), getContabilidadDashboard(f),
        getReporteGastos({ desde: `${meses[0]}-01` < desde ? `${meses[0]}-01` : desde, hasta }).catch((err) => { console.error(err); return null; }),
      ]);
      setFact(a);
      setCust(b);
      if (g) {
        const delPeriodo = (g.detalle ?? []).filter((x) => x.fechaEmision.slice(0, 10) >= desde && x.fechaEmision.slice(0, 10) <= hasta);
        setGastos({
          periodo: Math.round(delPeriodo.reduce((s, x) => s + x.total, 0) * 100) / 100,
          cantidad: delPeriodo.length,
          porMes: Object.fromEntries(g.meses.map((x) => [x.mes, x.total])),
        });
      } else setGastos(null);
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
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const filasExport: { grupo: string; concepto: string; valor: number; detalle: string }[] = [
    { grupo: `Periodo ${formatoDia(desde)} – ${formatoDia(hasta)}`, concepto: 'Facturado', valor: r2(fact.facturadoMes), detalle: `${fact.nFacturasMes} ${plural(fact.nFacturasMes, 'factura')} emitidas` },
    { grupo: 'Periodo', concepto: 'Cobrado', valor: r2(fact.cobradoMes), detalle: 'Lo que los clientes pagaron en el periodo' },
    { grupo: 'Hoy', concepto: 'Por cobrar', valor: r2(fact.porCobrar), detalle: 'Lo que se debe hoy' },
    { grupo: 'Hoy', concepto: 'Vencido', valor: r2(fact.vencido), detalle: 'Ya pasó su fecha de pago' },
    ...(conCustodias ? [{ grupo: 'Periodo', concepto: 'Pagado al personal', valor: r2(pagado), detalle: `Falta pagar ${f2(porPagar)}${(k.pagos_sin_tarifa ?? 0) > 0 ? ` · ${k.pagos_sin_tarifa} pendientes sin tarifa` : ''}` }] : []),
    ...(conVentas ? [{ grupo: 'Hoy', concepto: 'Ventas ganadas por facturar', valor: fact.nPorFacturar, detalle: '' }] : []),
    ...(conCustodias ? [{ grupo: 'Periodo', concepto: 'Cobrado menos pagado al personal', valor: r2(saldo), detalle: '' }] : []),
    ...(gastos ? [{ grupo: 'Periodo', concepto: 'Gastos', valor: r2(gastos.periodo), detalle: `${gastos.cantidad} ${plural(gastos.cantidad, 'gasto')} registrados, con IVA, sin anulados` }] : []),
    ...fact.porEstadoCobro.map((e) => ({ grupo: 'Estado de cobro', concepto: COBRO_LABEL[e.estado as keyof typeof COBRO_LABEL] ?? e.estado, valor: r2(e.monto), detalle: `${e.cantidad} ${plural(e.cantidad, 'factura')}` })),
    ...fact.porSector.map((s) => ({ grupo: 'Público y privado', concepto: etiquetaOpcion(opciones.sector, s.clave), valor: r2(s.monto), detalle: `${s.cantidad} ${plural(s.cantidad, 'factura')}` })),
    ...fact.topSaldos.map((c) => ({ grupo: 'Clientes que más deben', concepto: c.clienteNombre, valor: r2(c.saldo), detalle: `${c.nFacturas} ${plural(c.nFacturas, 'factura')}` })),
    ...fact.serie.map((s, i) => ({ grupo: 'Por mes', concepto: mesCorto(s.mes), valor: r2(s.facturado), detalle: conCustodias ? `Cobrado ${f2(s.cobrado)} · Costo del personal ${f2(cust.por_mes[i]?.total_usd ?? 0)} · Pagado al personal ${f2(cust.por_mes[i]?.pagado_usd ?? 0)}` : `Cobrado ${f2(s.cobrado)}` })),
  ];

  // Cuántas tarjetas hay arriba (4 fijas + las que dependen de los módulos de la empresa + Gastos): decide el ancho de la fila.
  const nKpis = 4 + (conCustodias ? 1 : 0) + (conVentas ? 1 : 0) + (gastos ? 1 : 0);

  return (
    <div className="dash-pila">
      <KpiFila className={nKpis === 7 ? KPIS_SIETE : nKpis === 6 ? KPIS_SEIS : 'dash-kpis--cuatro'}>
        <Contador titulo="Facturado" valor={dinero(fact.facturadoMes)} color="#2b6cb0" detalle={`${fact.nFacturasMes} ${plural(fact.nFacturasMes, 'factura')} en el periodo · con IVA`} onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Cobrado" valor={dinero(fact.cobradoMes)} color="#2f855a" detalle="Lo que los clientes pagaron en el periodo" onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Por cobrar" valor={dinero(fact.porCobrar)} color="#d97706" detalle="Lo que se debe hoy" onClick={() => onVerLista({ cobro: ['PENDIENTE', 'PARCIAL', 'VENCIDA'] })} />
        <Contador titulo="Vencido" valor={dinero(fact.vencido)} color="#c53030" detalle="Ya pasó su fecha de pago" onClick={() => onVerLista({ cobro: ['VENCIDA'] })} />
        {conCustodias && <Contador titulo="Pagado al personal" valor={dinero(pagado)} color="#6b46c1" detalle={textoFaltaPagar(porPagar, k.por_asignar_usd ?? 0, k.pagos_sin_tarifa ?? 0) ?? (k.viajes_finalizados === 0 ? 'Sin viajes en el periodo' : `${k.viajes_finalizados} viaje${k.viajes_finalizados === 1 ? '' : 's'}, todo pagado`)} onClick={() => onDetalle('custodias')} />}
        {conVentas && <Contador titulo="Por facturar" valor={fact.nPorFacturar} color="#718096" detalle="Ventas ganadas sin factura" onClick={onPorFacturar} />}
        {gastos && <Contador titulo="Gastos" valor={dinero(gastos.periodo)} color="#b7791f" detalle={`${gastos.cantidad} registrado${gastos.cantidad === 1 ? '' : 's'} en el periodo`} onClick={onGastos} />}
      </KpiFila>

      <PanelPendientes cargar={getPendientesContabilidad} recarga={claveEmpresas} maxVisibles={2} />

      <div className="dash-grid">
        <Tarjeta titulo="Lo que entra y lo que sale por mes" hint="Los 6 meses hasta el final del periodo" className="dash-span2">
          <LineasGrafico
            aria={`Facturado, cobrado${conCustodias ? ', costo del personal, pagado al personal' : ''} y gastos por mes en dólares`}
            etiquetas={fact.serie.map((s) => mesCorto(s.mes))} formato={dineroCorto} formatoLargo={dinero}
            series={[
              { nombre: 'Facturado', color: '#2b6cb0', valores: fact.serie.map((s) => Math.round(s.facturado)) },
              { nombre: 'Cobrado', color: '#2f855a', valores: fact.serie.map((s) => Math.round(s.cobrado)) },
              ...(conCustodias
                ? [
                    { nombre: 'Costo del personal', color: '#a0aec0', valores: cust.por_mes.map((m: any) => Math.round(m.total_usd)) },
                    { nombre: 'Pagado al personal', color: '#6b46c1', valores: cust.por_mes.map((m: any) => Math.round(m.pagado_usd ?? 0)) },
                  ]
                : []),
              ...(gastos ? [{ nombre: 'Gastos', color: '#b7791f', valores: fact.serie.map((s) => Math.round(gastos.porMes[s.mes] ?? 0)) }] : []),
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
          {gastos && gastos.periodo > 0 && (
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#718096' }}>
              Aparte, en el periodo se registraron gastos por {dinero(gastos.periodo)} (tarjeta «Gastos»): no se restan en esta cifra.
            </p>
          )}
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#718096' }}>
            No es el «Resultado de gestión» de Reportes → Gastos: ese compara lo facturado sin IVA con los gastos del mes.
          </p>
        </Tarjeta>}
      </div>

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
    </div>
  );
}
