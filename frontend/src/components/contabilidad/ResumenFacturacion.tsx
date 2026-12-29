import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dona } from '../ventas/dashboard/DashboardGraficos';
import LineasGrafico from '../ventas/dashboard/LineasGrafico';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta, dinero } from '../ventas/dashboard/DashboardBits';
import ClearFiltersButton from '../common/ClearFiltersButton';
import { getFacturacionDashboard, type FacturacionDashboard } from '../../services/contabilidad.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { COBRO_COLOR, COBRO_LABEL, plural } from '../../utils/facturacion';
import { COLOR_SECTOR, SelectFiltro, etiquetaOpcion, type OpcionesSegmento, type Segmento } from './dashboardComun';
import { dineroCorto, dolaresLeyenda } from './graficos';
import DiasCobro from './DiasCobro';

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const mesCorto = (m: string) => `${MES_CORTO[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

/** Filtros que un KPI aplica al abrir la lista de facturas (los lee FacturasPage desde la URL). */
export interface FiltrosLista { cobro?: string[]; estado?: string[]; cliente?: string; origen?: string; desde?: string; hasta?: string; atraso?: string }

/** Cada tramo de «Antigüedad de la cartera», como filtro de la lista de Facturas. */
const FILTRO_TRAMO: Record<string, FiltrosLista> = {
  'Al día': { cobro: ['PENDIENTE', 'PARCIAL'] },
  '1-30': { cobro: ['VENCIDA'], atraso: '1-30' },
  '31-60': { cobro: ['VENCIDA'], atraso: '31-60' },
  '61-90': { cobro: ['VENCIDA'], atraso: '61-90' },
  'Más de 90': { cobro: ['VENCIDA'], atraso: '91-' },
};

/** Las facturas que todavía tienen saldo. */
export const COBRO_CON_SALDO = ['PENDIENTE', 'PARCIAL', 'VENCIDA'];

const ORIGEN_LABEL: Record<string, string> = { OPORTUNIDAD: 'Oportunidad', MANUAL: 'A mano', CONTRATO: 'Contrato', VIAJES: 'Viajes' };

/**
 * Cifras de facturación del periodo elegido en el Dashboard (facturas emitidas, cobros y cartera por cobrar), con los
 * filtros de cliente (público/privado, tipo de negocio) de la barra de arriba y los suyos: cliente y origen de la factura.
 * Los saldos y vencidos son de todas las fechas: hablan de lo que se debe HOY, no de lo que se emitió en el periodo.
 */
export default function ResumenFacturacion({
  desde, hasta, segmento, opciones, onVerLista, onPorFacturar,
}: {
  desde: string;
  hasta: string;
  segmento: Segmento;
  opciones: OpcionesSegmento;
  onVerLista: (filtros: FiltrosLista) => void;
  onPorFacturar: () => void;
}) {
  const [data, setData] = useState<FacturacionDashboard | null>(null);
  const [error, setError] = useState(false);
  const [clienteId, setClienteId] = useState('');
  const [origen, setOrigen] = useState('');
  const navigate = useNavigate();
  const { clave: claveEmpresas } = useEmpresasContab();

  const cargar = useCallback(async () => {
    setError(false);
    try {
      setData(await getFacturacionDashboard({
        desde, hasta, sector: segmento.sector || undefined, tipoNegocio: segmento.tipoNegocio || undefined,
        origen: origen || undefined, clienteId: clienteId ? Number(clienteId) : undefined,
      }));
    } catch {
      setError(true);
    }
  }, [desde, hasta, segmento.sector, segmento.tipoNegocio, origen, clienteId, claveEmpresas]);
  useEffect(() => { cargar(); }, [cargar]);

  const hayFiltros = !!(clienteId || origen);

  return (
    <div className="dash-pila">
      <div className="dash-barra dash-barra--filtros">
        <SelectFiltro etiqueta="Cliente" valor={clienteId} onChange={setClienteId} todos="Todos los clientes"
          opciones={(data?.clientes ?? []).map((c) => ({ valor: String(c.id), etiqueta: c.nombre }))} ayuda="Clientes que tienen facturas emitidas" />
        <SelectFiltro etiqueta="Origen de la factura" valor={origen} onChange={setOrigen} todos="Todos"
          opciones={Object.entries(ORIGEN_LABEL).map(([valor, etiqueta]) => ({ valor, etiqueta }))} ayuda="De dónde salió la factura: una venta ganada, un contrato, viajes de custodia o a mano" />
        <ClearFiltersButton onClear={() => { setClienteId(''); setOrigen(''); }} disabled={!hayFiltros} />
      </div>

      {!data ? <Cargando error={error} onReintentar={cargar} /> : (
        <Contenido
          desde={desde} hasta={hasta} data={data} opciones={opciones} onPorFacturar={onPorFacturar}
          // La lista se abre con el mismo cliente y origen que se están mirando aquí, para que cuadre con la cifra.
          onVerLista={(f) => onVerLista({ cliente: data.clientes.find((c) => String(c.id) === clienteId)?.nombre, origen: origen || undefined, ...f })}
          // Público/privado y tipo de negocio no son columnas de la lista: con ellos puestos estas dos cifras no abren nada.
          conPeriodo={!segmento.sector && !segmento.tipoNegocio}
          onVerCobros={!segmento.sector && !segmento.tipoNegocio && !origen
            ? () => {
              const q = new URLSearchParams({ desde, hasta });
              const nombre = data.clientes.find((c) => String(c.id) === clienteId)?.nombre;
              if (nombre) q.set('cliente', nombre);
              navigate(`/contabilidad/cobros?${q.toString()}`);
            }
            : undefined}
        />
      )}
    </div>
  );
}

function Contenido({
  desde, hasta, data, opciones, onVerLista, onPorFacturar, conPeriodo, onVerCobros,
}: {
  conPeriodo: boolean;
  onVerCobros?: () => void;
  desde: string;
  hasta: string;
  data: FacturacionDashboard;
  opciones: OpcionesSegmento;
  onVerLista: (filtros: FiltrosLista) => void;
  onPorFacturar: () => void;
}) {
  const maxSaldo = Math.max(1, ...data.topSaldos.map((c) => c.saldo));
  const maxAntig = Math.max(1, ...data.antiguedad.map((a) => a.monto));
  const maxTipo = Math.max(1, ...data.porTipoNegocio.map((t) => t.monto));
  const etiquetas = data.serie.map((s) => mesCorto(s.mes));

  return (
    <>
      <KpiFila className="conta-kpis-cinco">
        <Contador titulo="Facturado" valor={dinero(data.facturadoMes)} color="#2b6cb0" detalle={`${data.nFacturasMes} ${plural(data.nFacturasMes, 'factura')} ${plural(data.nFacturasMes, 'emitida')}`} onClick={conPeriodo ? () => onVerLista({ estado: ['EMITIDA'], desde, hasta }) : undefined} />
        <Contador titulo="Cobrado" valor={dinero(data.cobradoMes)} color="#2f855a" detalle="Abonos recibidos" onClick={onVerCobros} />
        <Contador titulo="Por cobrar" valor={dinero(data.porCobrar)} color="#d97706" detalle={data.vencido > 0 ? `${dinero(data.vencido)} vencido` : 'Nada vencido'} onClick={() => onVerLista({ cobro: COBRO_CON_SALDO })} />
        <Contador titulo="Borradores" valor={data.nBorradores} color="#718096" detalle="Sin emitir todavía" onClick={() => onVerLista({ estado: ['BORRADOR'] })} />
        <Contador titulo="Por facturar" valor={data.nPorFacturar} color="#6b46c1" detalle="Ventas ganadas sin factura" onClick={onPorFacturar} />
      </KpiFila>

      {/* Filas parejas (2026-12-29, «desalineadas»), igual que la pestaña Resumen: cada fila lleva una tarjeta ancha (2/3) y una
          angosta (1/3) de alto parecido y la rejilla las iguala. «Por empresa», si hay varias, va a todo el ancho. */}
      <div className="dash-grid dash-grid--3 dash-grid--parejo">
        <Tarjeta titulo="Facturado y cobrado por mes" hint="Los 6 meses hasta el final del periodo" className="dash-span2">
          <LineasGrafico
            aria="Facturado y cobrado por mes en dólares" etiquetas={etiquetas} formato={dineroCorto} formatoLargo={dinero}
            series={[
              { nombre: 'Facturado', color: '#2b6cb0', valores: data.serie.map((s) => Math.round(s.facturado)) },
              { nombre: 'Cobrado', color: '#2f855a', valores: data.serie.map((s) => Math.round(s.cobrado)) },
            ]}
          />
        </Tarjeta>

        <Tarjeta titulo="Clientes que más deben" hint="Los 8 mayores saldos por cobrar">
          {data.topSaldos.length === 0 ? (
            <SinDatos texto="No hay saldos por cobrar." />
          ) : (
            data.topSaldos.slice(0, 8).map((c) => (
              <BarraH key={c.clienteNombre} etiqueta={`${c.clienteNombre} (${c.nFacturas})`} valor={c.saldo} max={maxSaldo} color="#c53030" detalle={dinero(c.saldo)}
                titulo={`Ver las facturas por cobrar de ${c.clienteNombre}`} onClick={() => onVerLista({ cliente: c.clienteNombre, cobro: COBRO_CON_SALDO })} />
            ))
          )}
        </Tarjeta>

        {(data.porEmisor?.length ?? 0) > 1 && (
          <Tarjeta titulo="Por empresa" hint="Lo facturado y cobrado en el periodo y lo que se debe hoy, de cada empresa marcada" className="dash-span3">
            {data.porEmisor!.map((e) => (
              <BarraH key={e.emisorId} etiqueta={`${e.nombre} (${e.nFacturas})`} valor={Math.max(0, e.facturado)} max={Math.max(1, ...data.porEmisor!.map((x) => x.facturado))} color="#2b6cb0"
                detalle={`Facturado ${dinero(e.facturado)} · Cobrado ${dinero(e.cobrado)} · Por cobrar ${dinero(e.porCobrar)}`} />
            ))}
          </Tarjeta>
        )}

        <Tarjeta titulo="Estado de cobro" hint="Facturas emitidas, por su valor total" className="dash-span2">
          <Dona
            aria="Estado de cobro de las facturas emitidas"
            centroValor={dineroCorto(data.porEstadoCobro.reduce((s, e) => s + e.monto, 0))}
            centroCompleto={dinero(data.porEstadoCobro.reduce((s, e) => s + e.monto, 0))}
            formato={dolaresLeyenda}
            centroTitulo="emitidas"
            vacio="Todavía no hay facturas emitidas"
            segmentos={data.porEstadoCobro.map((e) => {
              const clave = e.estado as keyof typeof COBRO_LABEL;
              return { key: e.estado, etiqueta: `${COBRO_LABEL[clave] ?? e.estado} (${e.cantidad})`, valor: Math.round(e.monto), color: COBRO_COLOR[clave] ?? '#94a3b8', onClick: e.cantidad ? () => onVerLista({ cobro: [e.estado] }) : undefined };
            })}
          />
        </Tarjeta>

        <Tarjeta titulo="Antigüedad de la cartera" hint="Lo que falta cobrar, según cuánto lleva vencido">
          {data.antiguedad.every((a) => a.monto === 0) ? (
            <SinDatos texto="No hay saldos por cobrar." />
          ) : (
            data.antiguedad.map((a) => (
              <BarraH key={a.rango} etiqueta={`${a.rango} (${a.cantidad})`} valor={a.monto} max={maxAntig} color="#d97706" detalle={dinero(a.monto)}
                titulo="Ver estas facturas"
                onClick={conPeriodo && a.cantidad ? () => onVerLista(FILTRO_TRAMO[a.rango] ?? {}) : undefined} />
            ))
          )}
        </Tarjeta>

        <Tarjeta titulo="Lo facturado en el periodo" hint="Según el cliente (sector y tipo de negocio) y según de dónde sale la factura" className="dash-ancho2">
          <div className="dash-par dash-par--3">
          <div>
          <p className="dash-par-t">Público y privado</p>
          <Dona
            aria="Facturado por sector del cliente"
            centroValor={dineroCorto(data.facturadoMes)}
            centroCompleto={dinero(data.facturadoMes)}
            formato={dolaresLeyenda}
            centroTitulo="facturado"
            vacio="No hay facturas en este periodo"
            segmentos={data.porSector.map((s) => ({
              key: s.clave, etiqueta: `${etiquetaOpcion(opciones.sector, s.clave)} (${s.cantidad})`, valor: Math.round(s.monto), color: COLOR_SECTOR[s.clave] ?? '#94a3b8',
            }))}
          />
          </div>
          <div>
          <p className="dash-par-t">Tipo de negocio</p>
          {data.porTipoNegocio.length === 0 ? (
            <SinDatos texto="No hay facturas en este periodo." />
          ) : (
            data.porTipoNegocio.slice(0, 7).map((t) => (
              <BarraH key={t.clave} etiqueta={`${etiquetaOpcion(opciones.tipoNegocio, t.clave)} (${t.cantidad})`} valor={t.monto} max={maxTipo} color={t.clave === 'SIN_DEFINIR' ? '#cbd5e1' : '#2b6cb0'} detalle={dinero(t.monto)} />
            ))
          )}
          </div>
          <div>
          <p className="dash-par-t">De dónde salen</p>
          <Dona
            aria="Facturado por origen de la factura"
            centroValor={dineroCorto(data.facturadoMes)}
            centroCompleto={dinero(data.facturadoMes)}
            formato={dolaresLeyenda}
            centroTitulo="facturado"
            vacio="No hay facturas en este periodo"
            segmentos={data.porOrigen.map((o, i) => ({
              key: o.clave, etiqueta: `${ORIGEN_LABEL[o.clave] ?? o.clave} (${o.cantidad})`, valor: Math.round(o.monto), color: ['#2b6cb0', '#6b46c1', '#0e7490', '#94a3b8'][i % 4],
            }))}
          />
          </div>
          </div>
        </Tarjeta>

        <DiasCobro desde={desde} hasta={hasta} />
      </div>
    </>
  );
}
