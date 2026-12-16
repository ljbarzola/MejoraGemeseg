import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { SinDatos, Tarjeta, dinero, formatoDia } from '../ventas/dashboard/DashboardBits';
import { getBalanceAproximado, type BalanceAproximado as Balance, type ItemBalance } from '../../services/contabilidad.service';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';

const COLORES_ACTIVO = ['#2b6cb0', '#0e7490', '#2f855a'];
const COLORES_PASIVO = ['#c53030', '#b7791f', '#6b46c1', '#718096'];

/** Una barra apilada: cada tramo es un rubro, su ancho es su parte del total. */
function Apilada({ items, colores, total, aria }: { items: ItemBalance[]; colores: string[]; total: number; aria: string }) {
  return (
    <>
      <div role="img" aria-label={aria} style={{ display: 'flex', height: 22, borderRadius: 6, overflow: 'hidden', background: '#edf2f7' }}>
        {items.filter((i) => i.monto > 0).map((i) => (
          <div key={i.clave} title={`${i.etiqueta}: ${dinero(i.monto)} (${total > 0 ? Math.round((i.monto / total) * 100) : 0} %)`}
            style={{ width: `${total > 0 ? (i.monto / total) * 100 : 0}%`, background: colores[items.indexOf(i) % colores.length], minWidth: 3 }} />
        ))}
      </div>
      <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {items.map((i, n) => (
          <li key={i.clave} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }} title={i.nota}>
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: colores[n % colores.length], flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.etiqueta}</span>
            <strong style={{ whiteSpace: 'nowrap' }}>{dinero(i.monto)}</strong>
            <span style={{ width: 38, textAlign: 'right', color: '#718096' }}>{total > 0 ? `${Math.round((i.monto / total) * 100)} %` : '—'}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Activo y pasivo APROXIMADOS (M-068): barras de composición con lo que la plataforma ya sabe. No es el balance contable;
 * el balance exacto llega con el plan de cuentas. Siempre rotulado así.
 */
export default function BalanceAproximado() {
  const { clave: claveEmpresas } = useEmpresasContab();
  const [datos, setDatos] = useState<Balance | null>(null);
  const [error, setError] = useState(false);
  const cargar = useCallback(() => {
    setError(false);
    getBalanceAproximado().then(setDatos).catch(() => setError(true));
  }, [claveEmpresas]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(cargar, [cargar]);

  return (
    <Tarjeta
      className="dash-span2"
      titulo="Activo y pasivo (aproximado)"
      hint={<>Aproximado — el balance exacto llegará con los asientos sobre el plan de cuentas.{datos ? ` Cifras al ${formatoDia(datos.fecha)}.` : ''}</>}
      accion={<button type="button" className="btn-secondary icon-btn" title="Volver a calcular" aria-label="Volver a calcular el balance aproximado" onClick={cargar}><RefreshCw size={14} /></button>}
    >
      {error && <p role="alert" style={{ margin: 0, color: '#c53030', fontSize: 13 }}>No se pudo calcular el balance aproximado. <button type="button" className="btn-secondary" onClick={cargar} style={{ marginLeft: 8 }}>Reintentar</button></p>}
      {!error && !datos && <SinDatos texto="Calculando…" />}
      {datos && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}><strong>Lo que se tiene (activo)</strong><strong style={{ color: '#2b6cb0' }}>{dinero(datos.activo.total)}</strong></div>
            <Apilada items={datos.activo.items} colores={COLORES_ACTIVO} total={datos.activo.total} aria="Composición aproximada del activo" />
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}><strong>Lo que se debe (pasivo)</strong><strong style={{ color: '#c53030' }}>{dinero(datos.pasivo.total)}</strong></div>
            <Apilada items={datos.pasivo.items} colores={COLORES_PASIVO} total={datos.pasivo.total} aria="Composición aproximada del pasivo" />
          </div>
        </div>
      )}
      {datos && (
        <p style={{ margin: '12px 0 0', fontSize: 12, color: '#718096', lineHeight: 1.45 }}>
          Activo menos pasivo: <strong>{dinero(datos.diferencia)}</strong>, pero NO es el patrimonio: no incluye {datos.noIncluye.charAt(0).toLowerCase() + datos.noIncluye.slice(1).replace(/\.$/, '')}.
          Pasa el cursor sobre cada rubro para ver de dónde sale.
        </p>
      )}
    </Tarjeta>
  );
}
