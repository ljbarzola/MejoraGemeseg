import { useCallback, useEffect, useState } from 'react';
import { Dona } from '../ventas/dashboard/DashboardGraficos';
import LineasGrafico from '../ventas/dashboard/LineasGrafico';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta, dinero } from '../ventas/dashboard/DashboardBits';
import { getContabilidadDashboard, getFacturacionDashboard, type FacturacionDashboard } from '../../services/contabilidad.service';
import { COBRO_COLOR, COBRO_LABEL } from '../../utils/facturacion';
import { mesCorto, type FiltrosLista } from './ResumenFacturacion';
import { COLOR_SECTOR, etiquetaOpcion, type OpcionesSegmento, type Segmento } from './dashboardComun';

/**
 * Vista de todo Contabilidad en un vistazo: lo que se factura y se cobra (clientes) junto a lo que se paga
 * a chofer y custodios (personal). Cada pestaña del Dashboard tiene el detalle.
 */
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
  }, [desde, hasta, segmento.sector, segmento.tipoNegocio]);
  useEffect(() => { cargar(); }, [cargar]);

  if (!fact || !cust) return <Cargando error={error} onReintentar={cargar} />;

  const k = cust.kpis;
  const saldo = Math.round((fact.cobradoMes - k.total_nomina_usd) * 100) / 100;
  const maxSaldo = Math.max(1, ...fact.topSaldos.map((c) => c.saldo));
  const maxTipo = Math.max(1, ...fact.porTipoNegocio.map((t) => t.monto));

  return (
    <div className="dash-pila">
      {k.viajes_sin_tarifa > 0 && (
        <div className="dash-aviso" role="status">
          <span><strong>{k.viajes_sin_tarifa} viaje(s) de este periodo no tienen tarifa definida</strong> y se cuentan como $0 en lo que se paga al personal.</span>
        </div>
      )}

      <KpiFila>
        <Contador titulo="Facturado" valor={dinero(fact.facturadoMes)} color="#2b6cb0" detalle={`${fact.nFacturasMes} factura(s) en el periodo`} onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Cobrado" valor={dinero(fact.cobradoMes)} color="#2f855a" detalle="Lo que los clientes pagaron en el periodo" onClick={() => onDetalle('facturacion')} />
        <Contador titulo="Por cobrar" valor={dinero(fact.porCobrar)} color="#d97706" detalle="Lo que se debe hoy" onClick={() => onVerLista({ cobro: ['PENDIENTE', 'PARCIAL', 'VENCIDA'] })} />
        <Contador titulo="Vencido" valor={dinero(fact.vencido)} color="#c53030" detalle="Ya pasó su fecha de pago" onClick={() => onVerLista({ cobro: ['VENCIDA'] })} />
        <Contador titulo="Pagado al personal" valor={dinero(k.total_nomina_usd)} color="#6b46c1" detalle={`${k.viajes_finalizados} viaje(s), ${k.personas_pagadas} persona(s)`} onClick={() => onDetalle('custodias')} />
        <Contador titulo="Por facturar" valor={fact.nPorFacturar} color="#718096" detalle="Ventas ganadas sin factura" onClick={onPorFacturar} />
      </KpiFila>

      <div className="dash-grid">
        <Tarjeta titulo="Lo que entra y lo que sale por mes" hint="Los 6 meses hasta el final del periodo" className="dash-span2">
          <LineasGrafico
            aria="Facturado, cobrado y pagado al personal por mes en dólares"
            etiquetas={fact.serie.map((s) => mesCorto(s.mes))}
            series={[
              { nombre: 'Facturado', color: '#2b6cb0', valores: fact.serie.map((s) => Math.round(s.facturado)) },
              { nombre: 'Cobrado', color: '#2f855a', valores: fact.serie.map((s) => Math.round(s.cobrado)) },
              { nombre: 'Pagado al personal', color: '#6b46c1', valores: cust.por_mes.map((m: any) => Math.round(m.total_usd)) },
            ]}
          />
        </Tarjeta>

        <Tarjeta titulo="Estado de cobro" hint="Facturas emitidas, por su valor total">
          <Dona
            aria="Estado de cobro de las facturas emitidas"
            centroValor={dinero(fact.porEstadoCobro.reduce((s, e) => s + e.monto, 0))}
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
            centroValor={dinero(fact.facturadoMes)}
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

        <Tarjeta titulo="Cobrado menos pagado al personal" hint="Solo del periodo; no incluye otros gastos de la empresa">
          <p style={{ margin: 0, fontSize: '2.2rem', fontWeight: 800, color: saldo >= 0 ? '#2f855a' : '#c53030' }}>
            {saldo < 0 ? '−' : ''}{dinero(Math.abs(saldo))}
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: '#718096' }}>
            Cobrado {dinero(fact.cobradoMes)} − pagado al personal {dinero(k.total_nomina_usd)}.
          </p>
        </Tarjeta>
      </div>
    </div>
  );
}
