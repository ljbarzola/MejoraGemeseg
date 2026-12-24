import { useState, useEffect } from 'react';
import { Printer } from 'lucide-react';
import { getVisits, getVendedoresVisitas, ClientVisit } from '../../services/ventas.service';
import { getUser } from '../../services/auth.service';
import DateInput from '../../components/common/DateInput';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FilterField from '../../components/common/FilterField';
import { useToast } from '../../contexts/ToastContext';
import ExportTableButton from '../../components/common/ExportTableButton';
import { diaCorto } from '../../utils/contratoComercial';
import { ESTADO_VISITA_LABEL, RESULTADO_VISITA_LABEL } from '../../utils/visitasVentas';

// Pestaña «Resultados» de VisitasPage (antes era la pantalla «Reportes»): resumen
// de visitas, monto cotizado y detalle exportable (Excel, PDF o CSV).
const COLUMNAS_EXPORTAR = [
  { key: 'cliente', label: 'Cliente' },
  { key: 'vendedor', label: 'Vendedor' },
  { key: 'fecha', label: 'Fecha' },
  { key: 'estado', label: 'Estado' },
  { key: 'checkin', label: 'Check-in' },
  { key: 'oferta', label: 'Oferta comercial' },
  { key: 'monto', label: 'Monto cotizado' },
  { key: 'resultado', label: 'Resultado' },
];

export default function ResultadosVisitas() {
  const { showToast } = useToast();
  const [visits, setVisits] = useState<ClientVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  // Solo gerencia (ADMIN/MANAGER) elige vendedor; «Todos» por defecto. Un vendedor recibe solo sus visitas del servidor.
  const yo = getUser();
  const esGerencia = yo?.role === 'ADMIN' || yo?.role === 'MANAGER';
  const [vendedor, setVendedor] = useState('');
  const [vendedores, setVendedores] = useState<{ id: number; nombre: string }[]>([]);
  useEffect(() => {
    if (esGerencia) getVendedoresVisitas().then(setVendedores).catch(() => setVendedores([]));
  }, [esGerencia]);

  const loadData = () => {
    setLoading(true);
    getVisits({ startDate, endDate, userId: esGerencia && vendedor ? Number(vendedor) : undefined })
      .then(setVisits)
      .catch((err: any) => {
        showToast(err?.response?.data?.message || 'No se pudo cargar el reporte', 'error');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadData(); }, [startDate, endDate, vendedor]);

  const completedVisits = visits.filter((v) => v.status === 'COMPLETED');
  // Solo cuenta el check-in comparado con el lugar de la visita y a menos de 500 m (2026-10-20). Los de antes
  // quedaron con `isVerified` pero nunca se comprobó el lugar, así que no se cuentan.
  const verifiedVisits = visits.filter((v) => v.checkInResult === 'EN_SITIO');
  const estadoCheckIn = (v: ClientVisit) =>
    v.checkInResult === 'EN_SITIO' ? '✅ En el sitio'
      : v.checkInResult === 'FUERA_DEL_SITIO' ? '⚠ Fuera del sitio'
        : v.checkInResult === 'SIN_GPS' || v.checkInResult === 'SIN_UBICACION' ? 'Sin verificar'
          : v.checkInTime ? 'Check-in anterior (sin comprobar)' : 'Pendiente';
  const totalQuoted = completedVisits.reduce((acc, v) => acc + (v.quotedAmount || 0), 0);

  const valorExportar = (v: ClientVisit, key: string): string | number => {
    switch (key) {
      case 'cliente': return v.clientName;
      case 'vendedor': return v.user?.fullName || '';
      // El día de la visita se guarda a medianoche UTC: se lee tal cual, sin pasarlo por la zona horaria (salía un día antes).
      case 'fecha': return diaCorto(v.visitDate) || '';
      case 'estado': return ESTADO_VISITA_LABEL[v.status] ?? v.status;
      case 'checkin': return estadoCheckIn(v).replace(/^[^\p{L}]+/u, '');
      case 'oferta': return v.commercialOffer || '';
      case 'monto': return v.quotedAmount || 0;
      case 'resultado': return v.outcome ? RESULTADO_VISITA_LABEL[v.outcome] ?? v.outcome : '';
      default: return '';
    }
  };

  return (
    <div>
      <div className="header-actions no-print" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <ExportTableButton
          etiqueta="Exportar"
          titulo="Visitas de ventas"
          columns={COLUMNAS_EXPORTAR}
          defaultKeys={COLUMNAS_EXPORTAR.map((c) => c.key)}
          rows={visits}
          getValue={valorExportar}
          disabled={loading}
          disabledTitle="Cargando las visitas"
        />
        <button className="auth-btn" onClick={() => window.print()}>
          <Printer size={16} /> Imprimir
        </button>
      </div>

      {/* Filtros: el mismo patrón de barra que el resto de Ventas */}
      <div className="filter-bar no-print" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields filter-bar-fields--etiquetas">
          <FilterField label="Desde">
            <DateInput value={startDate} onChange={(v) => { setStartDate(v); if (endDate && v && v > endDate) setEndDate(v); }} max={endDate || undefined} />
          </FilterField>
          <FilterField label="Hasta">
            <DateInput value={endDate} onChange={(v) => { setEndDate(v); if (startDate && v && v < startDate) setStartDate(v); }} min={startDate || undefined} />
          </FilterField>
          {esGerencia && (
            <FilterField label="Vendedor">
              <select className="filter-select" value={vendedor} onChange={(e) => setVendedor(e.target.value)} aria-label="Vendedor">
                <option value="">Todos</option>
                {vendedores.map((v) => <option key={v.id} value={String(v.id)}>{v.nombre}</option>)}
              </select>
            </FilterField>
          )}
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={() => { setStartDate(''); setEndDate(''); setVendedor(''); }} disabled={!startDate && !endDate && !vendedor} />
        </div>
      </div>

      {/* EXECUTIVE SUMMARY */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginTop: '16px' }}>
        <div className="admin-section" style={{ padding: '14px', background: '#ebf8ff' }}>
          <div style={{ fontSize: '0.78rem', color: '#2b6cb0', fontWeight: 700 }}>VISITAS REALIZADAS</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#2b6cb0' }}>{completedVisits.length}</div>
          <div style={{ fontSize: '0.72rem', color: '#718096' }}>de {visits.length} totales agendadas</div>
        </div>

        <div className="admin-section" style={{ padding: '14px', background: '#f0fff4' }}>
          <div style={{ fontSize: '0.78rem', color: '#276749', fontWeight: 700 }}>CHECK-INS EN EL SITIO</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#276749' }}>{verifiedVisits.length}</div>
          <div style={{ fontSize: '0.72rem', color: '#718096' }}>A menos de 500 m del lugar de la visita</div>
        </div>

        <div className="admin-section" style={{ padding: '14px', background: '#fefcbf' }}>
          <div style={{ fontSize: '0.78rem', color: '#744210', fontWeight: 700 }}>MONTO TOTAL COTIZADO</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#744210' }}>
            ${totalQuoted.toLocaleString('es-EC', { minimumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: '0.72rem', color: '#718096' }}>en ofertas comerciales</div>
        </div>

      </div>

      {/* VISITS DETAIL TABLE */}
      <div className="admin-section" style={{ marginTop: '20px' }}>
        <h3 style={{ margin: '0 0 16px', color: 'var(--azul-oscuro)', fontSize: '1rem' }}>
          Detalle de Visitas de Campo
        </h3>

        {loading ? (
          <div className="loading-state">Cargando reporte...</div>
        ) : visits.length === 0 ? (
          <div className="empty-state">No se encontraron registros de visitas para el rango seleccionado.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Vendedor</th>
                  <th>Fecha</th>
                  <th>Check-In GPS</th>
                  <th>Oferta Comercial</th>
                  <th>Cotizado ($)</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {visits.map((v) => (
                  <tr key={v.id}>
                    <td style={{ fontWeight: 600 }}>{v.clientName}</td>
                    <td>{v.user?.fullName || '—'}</td>
                    <td>{diaCorto(v.visitDate) || '—'}</td>
                    <td>{estadoCheckIn(v)}</td>
                    <td>{v.commercialOffer || '—'}</td>
                    <td style={{ fontWeight: 600 }}>${(v.quotedAmount || 0).toFixed(2)}</td>
                    <td>{v.outcome ? RESULTADO_VISITA_LABEL[v.outcome] ?? v.outcome : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
