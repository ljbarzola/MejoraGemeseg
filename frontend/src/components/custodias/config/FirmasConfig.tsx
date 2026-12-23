import { useEffect, useState } from 'react';
import { Pencil, PenLine, Plus, Trash2 } from 'lucide-react';
import { quitarFirmaCliente, setFirmaCliente, updateConfigCustodias } from '../../../services/custodia.service';
import {
  FIRMA_POR_TIPO_DEFECTO, MOMENTOS_FIRMA, MOMENTOS_FIRMA_TIPO, TIPOS_FIRMA, etiquetaMomento,
  type ConfigCustodias, type FirmaPorCliente, type FirmaPorTipo, type FirmaTipoValor, type MomentoFirma, type TipoFirma,
} from '../../../types/custodiaGuia';
import ConfirmDialog from '../../common/ConfirmDialog';
import ErrorBanner from '../../common/ErrorBanner';
import FormModal from '../../common/FormModal';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import CajaBuscar, { coincideBusqueda } from './CajaBuscar';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../common/RowActionsMenu';
import ClienteSelect, { mensajeDeError } from '../ClienteSelect';
import BloqueConfig from './BloqueConfig';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import Selector from '../../common/Selector';
import '../../common/controlesPropios.css';
import '../listas/listas.css';

/** Ventana para dar de alta o cambiar el momento de firma de UN cliente. */
function FirmaClienteModal({
  existente, onClose, onGuardada,
}: {
  existente: FirmaPorCliente | null;
  onClose: () => void;
  onGuardada: () => void;
}) {
  const [cliente, setCliente] = useState<{ id: number | null; nombre: string }>(
    existente ? { id: existente.salesClientId, nombre: existente.cliente } : { id: null, nombre: '' },
  );
  const [momento, setMomento] = useState<MomentoFirma>(existente?.firmaMomento ?? 'LLEGADA');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function guardar() {
    setError('');
    if (!cliente.id) return;
    setSaving(true);
    try {
      await setFirmaCliente(cliente.id, momento);
      onGuardada();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo guardar el cambio. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={existente ? 'Cambiar momento de firma' : 'Agregar cliente'}
      descripcion="Para este cliente, la firma se pide en el momento que elijas en lugar del general."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Guardar"
      saving={saving}
      error={error}
      ancho={520}
      faltan={cliente.id ? [] : [{ id: 'firma-cliente', etiqueta: 'Cliente' }]}
      alineado
    >
      <div className="form-group" id="firma-cliente">
        <label>Cliente{existente ? '' : ' *'}</label>
        {existente
          ? <div style={{ fontWeight: 600 }}>{existente.cliente}</div>
          : <ClienteSelect value={cliente} permitirCrear={false} onChange={(c) => setCliente({ id: c?.id ?? null, nombre: c?.name ?? '' })} />}
      </div>
      <div className="form-group">
        <label htmlFor="firma-momento">Momento de la firma</label>
        <Selector id="firma-momento" value={momento} onChange={(e) => setMomento(e.target.value as MomentoFirma)}>
          {MOMENTOS_FIRMA.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
        </Selector>
      </div>
    </FormModal>
  );
}

/**
 * Pestaña «Firmas» de la Configuración de Custodias: en qué momento firma el cliente (al salir, al llegar o en los
 * dos), si la firma es obligatoria para marcar la salida o la llegada, y los clientes que tienen su propio acuerdo.
 */
export default function FirmasConfig({
  config, soloLectura, onConfig, onRecargar,
}: {
  config: ConfigCustodias;
  soloLectura: boolean;
  /** Entrega la configuración ya guardada. */
  onConfig: (c: ConfigCustodias) => void;
  /** Vuelve a pedir la configuración (cuando cambia la lista de clientes). */
  onRecargar: () => void;
}) {
  const [busca, setBusca] = useState('');
  const [momento, setMomento] = useState<MomentoFirma>(config.firmaMomento);
  const [obligatoria, setObligatoria] = useState(config.firmaObligatoria);
  const [porTipo, setPorTipo] = useState<FirmaPorTipo>(config.firmaPorTipo ?? FIRMA_POR_TIPO_DEFECTO);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [modal, setModal] = useState<{ existente: FirmaPorCliente | null } | null>(null);
  const [quitando, setQuitando] = useState<FirmaPorCliente | null>(null);

  const porTipoGuardado = config.firmaPorTipo ?? FIRMA_POR_TIPO_DEFECTO;
  useEffect(() => {
    setMomento(config.firmaMomento);
    setObligatoria(config.firmaObligatoria);
    setPorTipo(config.firmaPorTipo ?? FIRMA_POR_TIPO_DEFECTO);
  }, [config.firmaMomento, config.firmaObligatoria, config.firmaPorTipo]);
  const cambio = momento !== config.firmaMomento || obligatoria !== config.firmaObligatoria
    || TIPOS_FIRMA.some((t) => porTipo[t.valor] !== porTipoGuardado[t.valor]);

  async function guardar() {
    setError('');
    setAviso('');
    setGuardando(true);
    try {
      onConfig(await updateConfigCustodias({ firmaMomento: momento, firmaObligatoria: obligatoria, firmaPorTipo: porTipo }));
      setAviso('Cambios guardados.');
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudieron guardar los cambios. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  async function confirmarQuitar() {
    if (!quitando) return;
    const f = quitando;
    setQuitando(null);
    setError('');
    try {
      await quitarFirmaCliente(f.salesClientId);
      onRecargar();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo quitar el cambio. Inténtalo de nuevo.'));
    }
  }

  const filasBase = config.firmasPorCliente;
  const cf = useColumnFilters<FirmaPorCliente>(filasBase, [
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'texto', getValue: (f) => f.cliente },
    { key: 'momento', etiqueta: 'Momento', tipo: 'valores', orden: MOMENTOS_FIRMA.map((m) => m.valor), getValues: (f) => ({ valor: f.firmaMomento, etiqueta: etiquetaMomento(f.firmaMomento) }) },
  ]);
  const filas = cf.filas.filter((f) => coincideBusqueda(busca, f.cliente));
  const hayFiltros = cf.hayFiltros || busca.trim() !== '';
  const limpiar = () => { cf.limpiar(); setBusca(''); };
  const tablaRef = useResizableColumns('custodias-config-firmas', ['cliente', 'momento', 'acciones']);

  const acciones = (f: FirmaPorCliente): RowAction[] => [
    { label: 'Cambiar momento', icon: <Pencil size={14} />, onClick: () => setModal({ existente: f }) },
    { label: 'Quitar cambio', icon: <Trash2 size={14} />, danger: true, onClick: () => setQuitando(f) },
  ];

  return (
    <BloqueConfig
      id="firmas" titulo="Firmas" icono={PenLine}
      descripcion="Cuándo firma el cliente la guía de custodia. Si un viaje, un cliente o un tipo de servicio tiene el suyo, ese manda, en este orden: el viaje, el cliente, el tipo de servicio y, al final, el acuerdo general."
    >
      <div className="cfgb-sub">
        <h4>Acuerdo general</h4>
        <p>Vale para todo lo que no tenga un acuerdo propio.</p>
        <ErrorBanner mensaje={error} />
        <div className="firma-momentos" role="radiogroup" aria-label="Momento de la firma" style={{ marginBottom: 14 }}>
          {MOMENTOS_FIRMA.map((m) => (
            <button
              key={m.valor} type="button" role="radio" aria-checked={momento === m.valor} className="firma-momento"
              disabled={soloLectura} onClick={() => setMomento(m.valor)}
            >
              {m.etiqueta}
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: soloLectura ? 'default' : 'pointer' }}>
          <input type="checkbox" className="chk-propio" checked={obligatoria} disabled={soloLectura} onChange={(e) => setObligatoria(e.target.checked)} />
          La firma es obligatoria para marcar la salida o la llegada
        </label>

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #e2e8f0' }}>
          <h4 className="cfgb-subtitulo">Según el tipo de servicio</h4>
          <p className="cfgb-subtexto">
            Cada tipo de servicio puede tener su propio momento de firma. Los viajes y los clientes que ya tienen el suyo no cambian.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {TIPOS_FIRMA.map((t) => (
              <div className="form-group" key={t.valor} style={{ minWidth: 0 }}>
                <label htmlFor={`firma-tipo-${t.valor}`}>{t.etiqueta}</label>
                <Selector
                  id={`firma-tipo-${t.valor}`}
                  value={porTipo[t.valor]}
                  disabled={soloLectura}
                  onChange={(e) => setPorTipo((p) => ({ ...p, [t.valor as TipoFirma]: e.target.value as FirmaTipoValor }))}
                >
                  {MOMENTOS_FIRMA_TIPO.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
                </Selector>
              </div>
            ))}
          </div>
        </div>
        {!soloLectura && (
          <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" className="auth-btn" disabled={!cambio || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
            {aviso && !cambio && <span style={{ fontSize: '0.82rem', color: '#276749' }}>{aviso}</span>}
          </div>
        )}
      </div>

      <div className="cfgb-sub" style={{ marginBottom: 0 }}>
      <h4>Cambios por cliente</h4>
      <p>
        Clientes que firman en un momento distinto al general. Los demás usan el acuerdo de arriba.
      </p>
      <div className="filter-bar cus-barra">
        <div className="filter-bar-fields">
          <CajaBuscar value={busca} onChange={setBusca} placeholder="Buscar cliente…" />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
          {!soloLectura && (
            <button type="button" className="btn-secondary" onClick={() => setModal({ existente: null })} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Plus size={15} /> Agregar cliente
            </button>
          )}
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="admin-section cfgb-tabla">
        {filasBase.length === 0 ? (
          <div className="empty-state"><div>Ningún cliente tiene un cambio: todos firman según el acuerdo general.</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef}>
              <thead>
                <tr>
                  <th style={{ width: 320 }}>Cliente <ColumnFilter cf={cf} col="cliente" orden={cf.ordenDe('cliente')} /></th>
                  <th style={{ width: 200 }}>Momento <ColumnFilter cf={cf} col="momento" orden={cf.ordenDe('momento')} /></th>
                  {!soloLectura && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={soloLectura ? 2 : 3} mensaje="No hay clientes que coincidan con la búsqueda o los filtros." onLimpiar={limpiar} />
                )}
                {filas.map((f) => (
                  <tr key={f.salesClientId}>
                    <td><span className="truncate">{f.cliente}</span></td>
                    <td>{etiquetaMomento(f.firmaMomento)}</td>
                    {!soloLectura && <td className="col-acciones"><RowActionsMenu actions={acciones(f)} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      </div>

      {modal && (
        <FirmaClienteModal existente={modal.existente} onClose={() => setModal(null)} onGuardada={() => { setModal(null); onRecargar(); }} />
      )}
      {quitando && (
        <ConfirmDialog
          title="Quitar cambio"
          message={`${quitando.cliente} volverá a firmar según el acuerdo general. ¿Continuar?`}
          confirmLabel="Quitar"
          danger
          onConfirm={confirmarQuitar}
          onCancel={() => setQuitando(null)}
        />
      )}
    </BloqueConfig>
  );
}
