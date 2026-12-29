import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getContabilidadDashboard } from '../../services/contabilidad.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { Dona } from '../ventas/dashboard/DashboardGraficos';
import LineasGrafico from '../ventas/dashboard/LineasGrafico';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta, dinero } from '../ventas/dashboard/DashboardBits';
import ClearFiltersButton from '../common/ClearFiltersButton';
import { SelectFiltro, type Segmento } from './dashboardComun';
import { KPIS_SEIS, dineroCorto, dolaresLeyenda } from './graficos';

const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
const TIPO_COLOR: Record<string, string> = { HACIENDA: '#2f855a', PUERTO: '#2b6cb0', VIP: '#6b46c1' };

/**
 * Lo que se paga a chofer y custodios por los viajes que llegaron a su destino, en el periodo elegido en el Dashboard.
 * Filtros: los del cliente (público/privado, tipo de negocio; se enlazan por el nombre del cliente del viaje) y los suyos:
 * tipo de custodia y cliente. Con un filtro de viajes activo no se cuentan los extras y descuentos (son de las personas).
 */
export default function ResumenCustodias({ desde, hasta, segmento }: { desde: string; hasta: string; segmento: Segmento }) {
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState(false);
  const [tipo, setTipo] = useState('');
  const [cliente, setCliente] = useState('');
  // El filtro «Empresas» (arriba a la derecha) viaja solo en la consulta; aquí solo hay que volver a cargar cuando cambia.
  const { clave: claveEmpresas } = useEmpresasContab();

  const cargar = useCallback(async () => {
    setError(false);
    try {
      setData(await getContabilidadDashboard({
        desde, hasta, tipo: tipo || undefined, cliente: cliente || undefined,
        sector: segmento.sector || undefined, tipoNegocio: segmento.tipoNegocio || undefined,
      }));
    } catch {
      setError(true);
    }
  }, [desde, hasta, tipo, cliente, segmento.sector, segmento.tipoNegocio, claveEmpresas]);
  useEffect(() => { cargar(); }, [cargar]);

  const barra = (
    <div className="dash-barra dash-barra--filtros">
      <SelectFiltro etiqueta="Tipo de custodia" valor={tipo} onChange={setTipo} todos="Todos"
        opciones={Object.entries(TIPO_LABEL).map(([valor, etiqueta]) => ({ valor, etiqueta }))} />
      <SelectFiltro etiqueta="Cliente" valor={cliente} onChange={setCliente} todos="Todos los clientes"
        opciones={(data?.clientes_opciones ?? []).map((c: string) => ({ valor: c, etiqueta: c }))} ayuda="Clientes con viajes que llegaron en estas fechas" />
      <ClearFiltersButton onClear={() => { setTipo(''); setCliente(''); }} disabled={!tipo && !cliente} />
      {data?.empresas && (
        <p className="dash-barra-nota" title="Lo pagado y los extras o descuentos son de la empresa que los registró; los viajes aún sin pagar no tienen empresa">
          <strong>{data.empresas.texto}.</strong> Los viajes por pagar se reparten según la línea de servicio de su cliente; lo que no se puede asignar se suma aparte («por asignar»).
        </p>
      )}
    </div>
  );

  if (!data) return <div className="dash-pila">{barra}<Cargando error={error} onReintentar={cargar} /></div>;

  // Cada cifra abre Pagos con el mismo periodo (y cliente). Con tipo, sector o tipo de negocio puestos la lista no
  // podría mostrar exactamente lo mismo, así que entonces no se ofrece el enlace.
  const irAPagos = !tipo && !segmento.sector && !segmento.tipoNegocio
    ? (extra: Record<string, string> = {}) => navigate(`/contabilidad/pagos?${new URLSearchParams({ desde, hasta, ...(cliente ? { cliente } : {}), ...extra })}`)
    : null;
  const k = data.kpis;
  const maxCliente = Math.max(1, ...(data.por_cliente ?? []).map((c: any) => c.total_usd));
  const maxPersona = Math.max(1, ...(data.por_persona ?? []).map((p: any) => p.total_usd));

  return (
    <div className="dash-pila">
      {barra}
      {k.viajes_sin_tarifa > 0 && (
        <div className="dash-aviso" role="status">
          <span>
            <strong>{k.viajes_sin_tarifa} {k.viajes_sin_tarifa === 1 ? 'viaje' : 'viajes'} de este periodo ({k.pagos_sin_tarifa ?? k.viajes_sin_tarifa} {(k.pagos_sin_tarifa ?? k.viajes_sin_tarifa) === 1 ? 'pago' : 'pagos'}) no tienen tarifa definida</strong> y se cuentan como $0.
          </span>
          <button type="button" className="btn-secondary" onClick={() => navigate('/contabilidad/configuracion?pestana=tarifas')}>Definir tarifas</button>
        </div>
      )}

      <KpiFila className={KPIS_SEIS}>
        <Contador titulo="Total a pagar" valor={dinero(k.total_nomina_usd)} color="#2f855a" detalle="Viajes que llegaron, con ajustes" onClick={irAPagos ? () => irAPagos() : undefined} />
        <Contador titulo="Ya pagado" valor={dinero(k.pagado_usd ?? 0)} color="#6b46c1" detalle={[(k.por_pagar_usd ?? 0) > 0 ? `Falta pagar ${dinero(k.por_pagar_usd)}` : '', (k.por_asignar_usd ?? 0) > 0 ? `+ ${dinero(k.por_asignar_usd)} por asignar` : ''].filter(Boolean).join(' · ') || 'Todo registrado como pagado'} onClick={irAPagos ? () => irAPagos({ estado: 'Pagado' }) : undefined} />
        <Contador
          titulo="Ajustes" color="#718096" detalle="Extras menos descuentos del periodo"
          valor={k.ajustes_usd === 0 ? '$0' : `${k.ajustes_usd > 0 ? '+' : '−'}${dinero(Math.abs(k.ajustes_usd))}`}
        />
        <Contador titulo="Viajes que llegaron" valor={k.viajes_finalizados} color="#2b6cb0" detalle="Estado «Llegó»" />
        <Contador titulo="Personas a pagar" valor={k.personas_pagadas} color="#d97706" detalle="Choferes y custodios" />
        <Contador titulo="Promedio por viaje" valor={k.promedio_por_viaje === null ? '—' : dinero(k.promedio_por_viaje)} color="#6b46c1" detalle="Costo de las 3 personas, sin ajustes" />
      </KpiFila>

      <div className="dash-grid">
        <Tarjeta titulo="Total a pagar por mes" hint="Lo que corresponde pagar por los viajes de cada mes (pagado o no), en dólares" className="dash-span2">
          <LineasGrafico
            aria="Total a pagar por mes en dólares"
            etiquetas={data.por_mes.map((m: any) => m.etiqueta)}
            series={[{ nombre: 'Total a pagar', color: '#2b6cb0', valores: data.por_mes.map((m: any) => Math.round(m.total_usd)) }]}
            formato={dineroCorto} formatoLargo={dinero}
          />
        </Tarjeta>

        <Tarjeta titulo="Costo por tipo de custodia" hint="En el periodo">
          <Dona
            aria="Costo por tipo de custodia"
            centroValor={dineroCorto(k.total_viajes_usd)}
            centroCompleto={dinero(k.total_viajes_usd)}
            formato={dolaresLeyenda}
            centroTitulo="total"
            vacio="No hay viajes pagados en este periodo"
            segmentos={data.por_tipo.map((t: any) => ({
              key: t.tipo, etiqueta: `${TIPO_LABEL[t.tipo] ?? t.tipo} (${t.cantidad})`, valor: Math.round(t.total_costo), color: TIPO_COLOR[t.tipo] ?? '#94a3b8',
            }))}
          />
        </Tarjeta>
      </div>

      {/* Las dos listas van a medias (2026-12-29): en la rejilla de 3 quedaba un tercio vacío a su lado. */}
      <div className="dash-grid dash-grid--2">
        <Tarjeta titulo="Clientes que más cuestan" hint="Costo de los viajes en el periodo">
          {data.por_cliente.length === 0 ? (
            <SinDatos texto="No hay viajes pagados en este periodo." />
          ) : (
            data.por_cliente.map((c: any) => (
              <BarraH key={c.cliente} etiqueta={`${c.cliente} (${c.viajes})`} valor={c.total_usd} max={maxCliente} color="#6b46c1" detalle={dinero(c.total_usd)}
                titulo={`Ver sus viajes en Pagos`} onClick={irAPagos ? () => irAPagos({ cliente: c.cliente }) : undefined} />
            ))
          )}
        </Tarjeta>

        <Tarjeta titulo="A quién se le paga más" hint="Total de cada persona en el periodo">
          {data.por_persona.length === 0 ? (
            <SinDatos texto="No hay viajes pagados en este periodo." />
          ) : (
            data.por_persona.map((p: any) => (
              <BarraH key={p.cedula || p.nombre} etiqueta={`${p.nombre} (${p.viajes})`} valor={p.total_usd} max={maxPersona} color="#d97706" detalle={dinero(p.total_usd)}
                titulo={`Ver sus viajes en Pagos`} onClick={irAPagos ? () => irAPagos({ persona: p.cedula || p.nombre }) : undefined} />
            ))
          )}
        </Tarjeta>
      </div>
    </div>
  );
}
