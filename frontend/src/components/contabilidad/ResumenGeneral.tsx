import { useCallback, useEffect, useState } from 'react';
import { Dona } from '../ventas/dashboard/DashboardGraficos';
import LineasGrafico from '../ventas/dashboard/LineasGrafico';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta, dinero, formatoDia } from '../ventas/dashboard/DashboardBits';
import { getContabilidadDashboard, getFacturacionDashboard, type FacturacionDashboard } from '../../services/contabilidad.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { usePerm } from '../../contexts/PermissionsContext';
import { COBRO_COLOR, COBRO_LABEL, plural } from '../../utils/facturacion';
import { COBRO_CON_SALDO, mesCorto, type FiltrosLista } from './ResumenFacturacion';
import { COLOR_SECTOR, etiquetaOpcion, type OpcionesSegmento, type Segmento } from './dashboardComun';
import { dineroCorto, dolaresLeyenda } from './graficos';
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
/** Los 6 meses que termina el periodo (los mismos de la gráfica): «2026-07» … «2026-12». */
function seisMeses(hasta: string): string[] {
  const [y, m] = hasta.split('-').map(Number);
  return Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(y, m - 1 - (5 - i), 1)).toISOString().slice(0, 7));
}

export default function ResumenGeneral({
  desde, hasta, segmento, opciones, onVerLista, onDetalle, onGastos,
}: {
  desde: string;
  hasta: string;
  segmento: Segmento;
  opciones: OpcionesSegmento;
  onVerLista: (filtros: FiltrosLista) => void;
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
  // La tarjeta de custodias resta solo lo cobrado por viajes (no lo cobrado a todos los clientes).
  const cobradoCustodias = fact.cobradoCustodiasMes ?? 0;
  const saldo = Math.round((cobradoCustodias - pagado) * 100) / 100;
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
    ...(conCustodias ? [{ grupo: 'Periodo', concepto: 'Pagado al personal de custodia', valor: r2(pagado), detalle: `Falta pagar ${f2(porPagar)}${(k.pagos_sin_tarifa ?? 0) > 0 ? ` · ${k.pagos_sin_tarifa} pendientes sin tarifa` : ''}` }] : []),
    ...(conVentas ? [{ grupo: 'Hoy', concepto: 'Ventas ganadas por facturar', valor: fact.nPorFacturar, detalle: '' }] : []),
    ...(conCustodias ? [{ grupo: 'Periodo', concepto: 'Custodias: cobrado menos pagado al personal', valor: r2(saldo), detalle: `Cobrado por custodias, sin IVA, ${f2(cobradoCustodias)} − pagado al personal de custodia ${f2(pagado)}` }] : []),
    ...(gastos ? [{ grupo: 'Periodo', concepto: 'Gastos', valor: r2(gastos.periodo), detalle: `${gastos.cantidad} ${plural(gastos.cantidad, 'gasto')} registrados, con IVA, sin anulados` }] : []),
    ...fact.porEstadoCobro.map((e) => ({ grupo: 'Estado de cobro', concepto: COBRO_LABEL[e.estado as keyof typeof COBRO_LABEL] ?? e.estado, valor: r2(e.monto), detalle: `${e.cantidad} ${plural(e.cantidad, 'factura')}` })),
    ...fact.porSector.map((s) => ({ grupo: 'Público y privado', concepto: etiquetaOpcion(opciones.sector, s.clave), valor: r2(s.monto), detalle: `${s.cantidad} ${plural(s.cantidad, 'factura')}` })),
    ...fact.topSaldos.map((c) => ({ grupo: 'Clientes que más deben', concepto: c.clienteNombre, valor: r2(c.saldo), detalle: `${c.nFacturas} ${plural(c.nFacturas, 'factura')}` })),
    ...fact.serie.map((s, i) => ({ grupo: 'Por mes', concepto: mesCorto(s.mes), valor: r2(s.facturado), detalle: conCustodias ? `Cobrado ${f2(s.cobrado)} · Costo del personal de custodia ${f2(cust.por_mes[i]?.total_usd ?? 0)} · Pagado al personal de custodia ${f2(cust.por_mes[i]?.pagado_usd ?? 0)}` : `Cobrado ${f2(s.cobrado)}` })),
  ];

  // Cinco cifras con una nota corta (2026-12-29, Leidy: «muy pegado todo, mucho texto»). «Vencido» va como nota de «Por cobrar»
  // y «Por facturar» queda en Pendientes y recomendaciones, que ya la lista con su botón (igual que las facturas vencidas).
  const notaPersonal = porPagar > 0 ? `Pagado · falta ${dinero(porPagar)}` : k.viajes_finalizados === 0 ? 'Sin viajes en el periodo' : 'Pagado · nada pendiente';

  return (
    <div className="dash-pila">
      <KpiFila className="conta-kpis-cinco">
        <Contador titulo="Facturado" valor={dinero(fact.facturadoMes)} color="#2b6cb0" detalle={`${fact.nFacturasMes} ${plural(fact.nFacturasMes, 'factura')} con IVA`} onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Cobrado" valor={dinero(fact.cobradoMes)} color="#2f855a" detalle="Pagos de clientes" onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Por cobrar" valor={dinero(fact.porCobrar)} color="#d97706" detalle={fact.vencido > 0 ? `${dinero(fact.vencido)} vencido` : 'Nada vencido'} onClick={() => onVerLista({ cobro: COBRO_CON_SALDO })} />
        {conCustodias && <Contador titulo="Personal de custodia" valor={dinero(pagado)} color="#6b46c1" detalle={notaPersonal} onClick={() => onDetalle('custodias')} />}
        {gastos && <Contador titulo="Gastos" valor={dinero(gastos.periodo)} color="#b7791f" detalle={`${gastos.cantidad} ${plural(gastos.cantidad, 'registro')}`} onClick={onGastos} />}
      </KpiFila>

      <PanelPendientes cargar={getPendientesContabilidad} recarga={claveEmpresas} maxVisibles={2} />

      {/* Filas parejas (2026-12-29, Leidy: «están como desalineadas»): rejilla de 3 columnas en la que cada fila lleva una tarjeta
          ancha (2/3) y una angosta (1/3) de alto parecido; la rejilla las iguala, así los bordes de arriba y de abajo coinciden.
          «Estado de cobro» va ancha con la dona al lado de la leyenda, y «Lo facturado según el cliente» cierra a todo el ancho. */}
      <div className="dash-grid dash-grid--3 dash-grid--parejo">
        <Tarjeta titulo="Lo que entra y lo que sale por mes" hint="Los 6 meses hasta el final del periodo" className="dash-span2">
          <LineasGrafico
            aria={`Facturado, cobrado${conCustodias ? ', costo y pagado al personal de custodia' : ''} y gastos por mes en dólares`}
            etiquetas={fact.serie.map((s) => mesCorto(s.mes))} formato={dineroCorto} formatoLargo={dinero}
            series={[
              { nombre: 'Facturado', color: '#2b6cb0', valores: fact.serie.map((s) => Math.round(s.facturado)) },
              { nombre: 'Cobrado', color: '#2f855a', valores: fact.serie.map((s) => Math.round(s.cobrado)) },
              ...(conCustodias
                ? [
                    { nombre: 'Costo del personal de custodia', color: '#a0aec0', valores: cust.por_mes.map((m: any) => Math.round(m.total_usd)) },
                    { nombre: 'Pagado al personal de custodia', color: '#6b46c1', valores: cust.por_mes.map((m: any) => Math.round(m.pagado_usd ?? 0)) },
                  ]
                : []),
              ...(gastos ? [{ nombre: 'Gastos', color: '#b7791f', valores: fact.serie.map((s) => Math.round(gastos.porMes[s.mes] ?? 0)) }] : []),
            ]}
          />
        </Tarjeta>

        <Tarjeta titulo="Clientes que más deben" hint="Los 8 mayores saldos por cobrar">
          {fact.topSaldos.length === 0 ? (
            <SinDatos texto="No hay saldos por cobrar." />
          ) : (
            fact.topSaldos.slice(0, 8).map((c) => (
              <BarraH key={c.clienteNombre} etiqueta={`${c.clienteNombre} (${c.nFacturas})`} valor={c.saldo} max={maxSaldo} color="#c53030" detalle={dinero(c.saldo)}
                titulo={`Ver las facturas por cobrar de ${c.clienteNombre}`} onClick={() => onVerLista({ cliente: c.clienteNombre, cobro: COBRO_CON_SALDO })} />
            ))
          )}
        </Tarjeta>

        <BalanceAproximado />

        {/* Pares de alto parecido: balance con «Cobrado menos pagado» y la dona de cobro con los días. Sin custodias, los días van junto al balance. */}
        {conCustodias && <Tarjeta titulo="Custodias: cobrado menos pagado al personal" hint="Cobros del periodo por viajes de custodia y lo ya pagado de los viajes del periodo; sin otros gastos. Sin IVA: el IVA cobrado se paga al SRI">
          <p style={{ margin: 0, fontSize: '2.2rem', fontWeight: 800, color: saldo >= 0 ? '#2f855a' : '#c53030' }}>
            {saldo < 0 ? '−' : ''}{dinero(Math.abs(saldo))}
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: '#718096' }}>
            Cobrado por custodias, sin IVA, {dinero(cobradoCustodias)} − pagado al personal de custodia {dinero(pagado)}.
          </p>
          {porPagar > 0 && (
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#b7791f' }}>
              Todavía falta pagar {dinero(porPagar)} al personal de custodia por los viajes de este periodo.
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
        {!conCustodias && <DiasCobro desde={desde} hasta={hasta} />}

        <Tarjeta titulo="Estado de cobro" hint="Facturas emitidas, por su valor total" className={conCustodias ? 'dash-span2' : 'dash-span2 dash-span3'}>
          <Dona
            aria="Estado de cobro de las facturas emitidas"
            centroValor={dineroCorto(fact.porEstadoCobro.reduce((s, e) => s + e.monto, 0))}
            centroCompleto={dinero(fact.porEstadoCobro.reduce((s, e) => s + e.monto, 0))}
            formato={dolaresLeyenda}
            centroTitulo="emitidas"
            vacio="Todavía no hay facturas emitidas"
            segmentos={fact.porEstadoCobro.map((e) => {
              const clave = e.estado as keyof typeof COBRO_LABEL;
              return { key: e.estado, etiqueta: `${COBRO_LABEL[clave] ?? e.estado} (${e.cantidad})`, valor: Math.round(e.monto), color: COBRO_COLOR[clave] ?? '#94a3b8', onClick: e.cantidad ? () => onVerLista({ cobro: [e.estado] }) : undefined };
            })}
          />
        </Tarjeta>


        {conCustodias && <DiasCobro desde={desde} hasta={hasta} />}

        <Tarjeta titulo="Lo facturado según el cliente" hint="En el periodo: por sector (público o privado) y por tipo de negocio" className="dash-span2 dash-span3">
          <div className="dash-par">
          <div>
          <p className="dash-par-t">Público y privado</p>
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
          </div>
          <div>
          <p className="dash-par-t">Tipo de negocio</p>
          {fact.porTipoNegocio.length === 0 ? (
            <SinDatos texto="No hay facturas en este periodo." />
          ) : (
            fact.porTipoNegocio.slice(0, 7).map((t) => (
              <BarraH key={t.clave} etiqueta={`${etiquetaOpcion(opciones.tipoNegocio, t.clave)} (${t.cantidad})`} valor={t.monto} max={maxTipo} color={t.clave === 'SIN_DEFINIR' ? '#cbd5e1' : '#2b6cb0'} detalle={dinero(t.monto)} />
            ))
          )}
          </div>
          </div>
        </Tarjeta>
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
