import { useCallback, useEffect, useState } from 'react';
import '../../../components/common/select-flecha.css';
import { useSearchParams } from 'react-router-dom';
import { Wallet, Plus } from 'lucide-react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FormModal from '../../../components/common/FormModal';
import BuscadorSelect from '../../../components/common/BuscadorSelect';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { getAnticiposResumen, getSuppliers, type ResumenAnticipo } from '../../../services/cacao.service';
import { usePerm } from '../../../contexts/PermissionsContext';
import { getUser } from '../../../services/auth.service';
import { useTablaCacao } from '../useTablaCacao';
import { apiErrorMessage, formatDateEc, formatMoney } from '../utils';
import SupplierAdvancesModal from '../suppliers/SupplierAdvancesModal';
import { Codigo, Rejilla, Campo } from '../ui';
import '../cacao-pagos.css';

interface ProveedorLista { id: number; name: string; idNumber?: string | null }

/**
 * Anticipos a proveedores (2026-12-18): antes solo se veían dentro de cada proveedor. Aquí está todo junto:
 * quién tiene saldo a favor, cuánto se le adelantó y cuánto ya se le descontó en liquidaciones. El detalle
 * de cada proveedor y el registro de un anticipo nuevo usan la misma ventana de siempre.
 */
export default function AnticiposPage() {
  const { canWrite } = usePerm();
  const [params, setParams] = useSearchParams();
  const [filas, setFilas] = useState<ResumenAnticipo[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorLista[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [eligiendo, setEligiendo] = useState(false);
  const [elegido, setElegido] = useState('');
  const [errorElegir, setErrorElegir] = useState('');
  // Proveedor cuya ventana de anticipos está abierta.
  const [abierto, setAbierto] = useState<{ id: number; nombre: string } | null>(null);

  // Registrar y anular es del administrador (el servidor lo exige); quien solo ve, ve la ventana sin poder escribir.
  const puedeEditar = canWrite('CACAO_PAGOS') && getUser()?.role === 'ADMIN';

  const cargar = useCallback(() => {
    setError('');
    Promise.all([getAnticiposResumen(), getSuppliers()])
      .then(([r, p]) => { setFilas(r); setProveedores(Array.isArray(p) ? p : []); })
      .catch((err) => {
        console.error(err);
        setError(apiErrorMessage(err, 'No se pudieron cargar los anticipos. Revisa tu conexión e inténtalo de nuevo.'));
      })
      .finally(() => setCargando(false));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  // Enlace desde un proveedor: /cacao/anticipos?proveedor=<id> abre su ventana directamente.
  useEffect(() => {
    const id = Number(params.get('proveedor'));
    if (!id || proveedores.length === 0) return;
    const p = proveedores.find((x) => x.id === id);
    if (p) setAbierto({ id: p.id, nombre: p.name });
    setParams({}, { replace: true });
  }, [params, proveedores, setParams]);

  const t = useTablaCacao<ResumenAnticipo>({
    clave: 'anticipos',
    filas,
    idFila: (f) => f.supplierId,
    ordenInicial: 'saldo',
    direccionInicial: 'desc',
    principal: { key: 'proveedor', ancho: 210, label: 'Proveedor', clase: 'tasks-table-title', filtro: { tipo: 'texto', getValue: (f) => f.nombre }, orden: (f) => f.nombre, celda: (f) => f.nombre },
    columnas: [
      { key: 'identificacion', ancho: 120, label: 'Cédula/RUC', filtro: { tipo: 'texto', getValue: (f) => f.idNumber }, orden: (f) => f.idNumber, celda: (f) => <Codigo>{f.idNumber}</Codigo> },
      { key: 'anticipado', ancho: 110, label: 'Anticipado', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.anticipado, formato: (n: number) => formatMoney(n) }, orden: (f) => f.anticipado, excel: { tipo: 'moneda', titulo: 'Anticipado ($)' }, celda: (f) => formatMoney(f.anticipado) },
      { key: 'descontado', ancho: 110, label: 'Descontado', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.descontado, formato: (n: number) => formatMoney(n) }, orden: (f) => f.descontado, excel: { tipo: 'moneda', titulo: 'Descontado en liquidaciones ($)' }, celda: (f) => formatMoney(f.descontado) },
      { key: 'saldo', ancho: 100, label: 'Saldo', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.saldo, formato: (n: number) => formatMoney(n) }, orden: (f) => f.saldo, excel: { tipo: 'moneda', titulo: 'Saldo a favor ($)' }, celda: (f) => <strong className={f.saldo > 0 ? 'cc-pos' : 'cc-vacio'}>{formatMoney(f.saldo)}</strong> },
      { key: 'ultima', ancho: 140, label: 'Último anticipo', filtro: { tipo: 'fecha', soloDia: true, getValue: (f) => f.ultimaFecha?.slice(0, 10) }, orden: (f) => f.ultimaFecha, excel: { tipo: 'fecha', titulo: 'Último anticipo' }, celda: (f) => (f.ultimaFecha ? formatDateEc(f.ultimaFecha) : '—') },
      { key: 'movimientos', ancho: 110, label: 'Registros', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.movimientos }, orden: (f) => f.movimientos, celda: (f) => f.movimientos },
    ],
    acciones: (f) => (
      <div className="tools-actions-cell">
        <button className="btn-secondary icon-btn" onClick={() => setAbierto({ id: f.supplierId, nombre: f.nombre })} title="Ver movimientos y registrar anticipo" aria-label={`Anticipos de ${f.nombre}`}><Wallet size={14} /></button>
      </div>
    ),
  });

  function continuarElegido() {
    const p = proveedores.find((x) => String(x.id) === elegido);
    if (!p) { setErrorElegir('Elige el proveedor al que le vas a dar el anticipo.'); return; }
    setEligiendo(false);
    setElegido('');
    setErrorElegir('');
    setAbierto({ id: p.id, nombre: p.name });
  }

  const totalSaldo = filas.reduce((s, f) => s + (f.saldo > 0 ? f.saldo : 0), 0);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Anticipos"
        description={filas.length > 0
          ? `Dinero adelantado a proveedores y lo que ya se les descontó. Saldo a favor de todos: ${formatMoney(totalSaldo)}.`
          : 'Dinero que le adelantas a un proveedor y se le descuenta cuando le liquidas.'}
        actions={<button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => { setErrorElegir(''); setEligiendo(true); }}><Plus size={16} aria-hidden /> Nuevo anticipo</button>}
      />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{t.buscador}</div>
        <div className="filter-bar-actions">
          {t.selectorColumnas}
          {t.botonExportar}
          <ClearFiltersButton onClear={t.limpiarBusqueda} disabled={!t.hayBusqueda} />
        </div>
      </div>

      <ErrorBanner mensaje={error} />

      <div className="admin-section">
      {cargando ? (
        <div className="loading-state">Cargando anticipos...</div>
      ) : filas.length === 0 && !error ? (
        <div className="empty-state">Todavía no le has dado anticipos a ningún proveedor. Pulsa «Nuevo anticipo» para registrar el primero.</div>
      ) : (
        t.tabla
      )}
      </div>

      {eligiendo && (
        <FormModal
          title="Nuevo anticipo"
          tamano="sm"
          className="cc-modal"
          descripcion="Elige el proveedor; en la siguiente ventana pones el monto, la fecha y cómo se entregó."
          submitLabel="Continuar"
          error={errorElegir}
          onClose={() => setEligiendo(false)}
          onSubmit={continuarElegido}
        >
          <Rejilla>
            <Campo etiqueta="Proveedor" htmlFor="ant-proveedor" obligatorio ancho={12}>
              <BuscadorSelect
                id="ant-proveedor"
                value={elegido}
                options={proveedores.map((p) => ({ value: String(p.id), label: p.name, detalle: p.idNumber || 'Sin identificación' }))}
                onChange={(v) => setElegido(String(v))}
                placeholder="Busca por nombre o RUC / cédula"
                sinOpciones="No hay proveedores: créalos en Proveedores"
              />
            </Campo>
          </Rejilla>
        </FormModal>
      )}

      {abierto && (
        <SupplierAdvancesModal
          supplierId={abierto.id}
          supplierName={abierto.nombre}
          puedeEditar={puedeEditar}
          onClose={() => setAbierto(null)}
          onChange={cargar}
        />
      )}
    </div>
  );
}
