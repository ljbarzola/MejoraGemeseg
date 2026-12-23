import './contabilidad-ux.css';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HandCoins, Plus } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import CajaChicaFormModal from '../../components/contabilidad/CajaChicaFormModal';
import CajaChicaDetalle from '../../components/contabilidad/CajaChicaDetalle';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { dinero } from '../../components/ventas/dashboard/DashboardBits';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { getCajasChicas, type CajaChica } from '../../services/contabilidad-caja-chica.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';
import './gastos.css';
import './cajachica.css';

/**
 * Caja chica (Contabilidad, Etapa 2): fondos fijos de efectivo para gastos menores. Cada caja es una tarjeta con su saldo;
 * al abrirla se registran los gastos menores (con o sin factura) y se repone el fondo, lo que crea los gastos en Gastos.
 */
export default function CajaChicaPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  // Filtro «Empresas»: viaja solo en la consulta; aquí se vuelve a cargar cuando cambia. Cada caja es de UNA empresa.
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();
  const [params, setParams] = useSearchParams();
  const abierta = Number(params.get('caja')) || null;
  const [cajas, setCajas] = useState<CajaChica[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [nueva, setNueva] = useState(false);

  const cargar = useCallback(() => {
    getCajasChicas().then((d) => { setCajas(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las cajas chicas. Inténtalo de nuevo.')))
      .finally(() => setCargando(false));
  }, [claveEmpresas]);
  useEffect(cargar, [cargar]);

  if (abierta) {
    return <CajaChicaDetalle cajaId={abierta} puedeEscribir={puedeEscribir} onVolver={() => setParams({}, { replace: true })} onCambio={cargar} />;
  }

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Caja chica"
        description="El efectivo para gastos menores. Cada gasto baja el saldo; al reponer el fondo, los que tienen factura pasan a Gastos."
        actions={(
          <>
            <FiltroEmpresas />
            {puedeEscribir && (
              <button className="auth-btn" onClick={() => setNueva(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Plus size={16} /> Nueva caja chica
              </button>
            )}
          </>
        )}
      />
      <ErrorBanner mensaje={error} />

      {cargando ? (
        <div className="loading-state">Cargando cajas chicas...</div>
      ) : cajas.length === 0 && !error ? (
        <div className="admin-section" style={{ marginTop: 16 }}>
          <div className="empty-state">
            <div>{puedeEscribir ? 'Aún no hay cajas chicas. Crea la primera con «Nueva caja chica»: pon el responsable y el fondo en efectivo.' : 'Aún no hay cajas chicas.'}</div>
          </div>
        </div>
      ) : (
        <div className="cc-grid">
          {cajas.map((c) => {
            const pct = c.montoFondo > 0 ? Math.max(0, Math.min(100, (c.saldo / c.montoFondo) * 100)) : 0;
            const nivel = pct <= 20 ? 'bajo' : pct <= 50 ? 'medio' : 'alto';
            return (
              <article key={c.id} className={`cc-card${c.estado === 'CERRADA' ? ' cc-card--cerrada' : ''}`}>
                <div className="cc-card-cab">
                  <div>
                    <h3>{c.nombre}</h3>
                    <p className="cc-card-resp">{c.responsableNombre}{c.responsableCedula ? ` · C.I. ${c.responsableCedula}` : ''}</p>
                    {variasMarcadas && c.emisorNombre && <p className="cc-card-resp" title="Empresa de la caja"><strong>{c.emisorNombre}</strong></p>}
                  </div>
                  <span className="gasto-pastilla" style={{ background: c.estado === 'ABIERTA' ? '#2f855a' : '#718096' }}>{c.estado === 'ABIERTA' ? 'Abierta' : 'Cerrada'}</span>
                </div>
                <div className="cc-cifras">
                  <div><span>Fondo</span><strong>{dinero(c.montoFondo)}</strong></div>
                  <div><span>Gastado</span><strong>{dinero(c.gastado)}</strong></div>
                  {c.ingresos > 0 && <div><span>Ingresos</span><strong>{dinero(c.ingresos)}</strong></div>}
                  <div><span>Saldo</span><strong style={{ color: nivel === 'bajo' ? '#c53030' : undefined }}>{dinero(c.saldo)}</strong></div>
                </div>
                <div className={`cc-barra${nivel === 'alto' ? '' : ` cc-barra--${nivel}`}`} role="img" aria-label={`Queda el ${Math.round(pct)} % del fondo`}><div style={{ width: `${pct}%` }} /></div>
                <div className="cc-pie">
                  <span>{c.pendientes > 0 ? `${c.pendientes} ${c.pendientes === 1 ? 'gasto pendiente' : 'gastos pendientes'} de reponer` : 'Sin gastos pendientes'}</span>
                  <span>{c.ultimaReposicion ? `Última reposición ${textoDia(c.ultimaReposicion)}` : 'Sin reposiciones'}</span>
                </div>
                <button type="button" className="btn-secondary" onClick={() => setParams({ caja: String(c.id) })} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <HandCoins size={15} /> Abrir caja
                </button>
              </article>
            );
          })}
        </div>
      )}

      {nueva && (
        <CajaChicaFormModal onClose={() => setNueva(false)} onGuardado={(c) => { setNueva(false); showToast('Caja chica creada', 'success'); cargar(); setParams({ caja: String(c.id) }); }} />
      )}
    </div>
  );
}
