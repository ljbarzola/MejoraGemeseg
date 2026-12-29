import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../../../hooks/useEstadoRecordado';
import { KeyRound, Trash2 } from 'lucide-react';
import { crearPinGuardia, getGuardiasParaPin, quitarPinGuardia } from '../../../../services/guardiaOficina.service';
import type { GuardiaParaPin } from '../../../../types/guardia';
import ClearFiltersButton from '../../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../../components/common/ColumnFilter';
import ConfirmDialog from '../../../../components/common/ConfirmDialog';
import FormModal from '../../../../components/common/FormModal';
import RowActionsMenu, { type RowAction } from '../../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../../hooks/useColumnFilters';
import { mensajeError } from '../../../../utils/entregasCp';
import { cedulaMostrable } from '../../../../utils/postulacionValidacion';
import { Buscador } from './comun';

/** PIN de 4 dígitos con el que cada guardia entra a la app (los guardias con turno en los puestos que la usan). */
export default function PinesGuardia({ puedeEscribir }: { puedeEscribir: boolean }) {
  const [guardias, setGuardias] = useState<GuardiaParaPin[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [dando, setDando] = useState<GuardiaParaPin | null>(null);
  const [mostrado, setMostrado] = useState<{ nombre: string; pin: string } | null>(null);
  const [quitando, setQuitando] = useState<GuardiaParaPin | null>(null);

  const cargar = () => {
    getGuardiasParaPin()
      .then((g) => { setGuardias(g); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar la lista de guardias.')));
  };
  useEffect(cargar, []);

  const cf = useColumnFilters<GuardiaParaPin>(guardias ?? [], [
    { key: 'nombre', etiqueta: 'Guardia', tipo: 'texto', getValue: (g) => g.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (g) => g.cedula },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'valores', vacio: 'Sin puesto', getValues: (g) => g.puestos },
    { key: 'pin', etiqueta: 'PIN', tipo: 'valores', orden: ['NO', 'SI'], getValues: (g) => (g.tienePin ? { valor: 'SI', etiqueta: 'Tiene PIN' } : { valor: 'NO', etiqueta: 'Sin PIN' }) },
  ]);
  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((g) => !q || `${g.nombre} ${g.cedula} ${g.puestos.join(' ')}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const confirmarQuitar = async () => {
    const g = quitando;
    setQuitando(null);
    if (!g) return;
    try {
      await quitarPinGuardia(g.cedula);
      cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo quitar el PIN.'));
    }
  };

  const acciones = (g: GuardiaParaPin): RowAction[] => {
    if (!puedeEscribir) return [];
    const a: RowAction[] = [{ label: g.tienePin ? 'Cambiar PIN' : 'Dar PIN', icon: <KeyRound size={16} />, onClick: () => setDando(g) }];
    if (g.tienePin) a.push({ label: 'Quitar PIN', icon: <Trash2 size={16} />, danger: true, onClick: () => setQuitando(g), hint: 'Ya no podrá entrar a la app' });
    return a;
  };

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <Buscador value={search} onChange={setSearch} placeholder="Buscar guardia, cédula o puesto..." />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <p style={{ margin: '0 0 8px', fontSize: '0.82rem', color: '#718096' }}>
        Cada guardia entra a la app con su cédula y un PIN de 4 dígitos. El PIN se ve una sola vez al crearlo: anótalo y entrégaselo en persona.
      </p>

      <div className="admin-section">
        {!guardias ? (
          !error && <div className="loading-state">Cargando guardias…</div>
        ) : guardias.length === 0 ? (
          <div className="empty-state">No hay guardias para dar PIN. Agrégalos en Operaciones › Guardias o activa el control de llegada de un puesto en la pestaña Llegada.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table" data-testid="cfg-guardia-pines">
              <thead>
                <tr>
                  <th style={{ width: '28%' }}>Guardia <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  <th style={{ width: '14%' }}>Cédula <ColumnFilter cf={cf} col="cedula" orden={cf.ordenDe('cedula')} /></th>
                  <th style={{ width: '38%' }}>Puestos <ColumnFilter cf={cf} col="puestos" orden={cf.ordenDe('puestos')} /></th>
                  <th style={{ width: '12%' }}>PIN <ColumnFilter cf={cf} col="pin" orden={cf.ordenDe('pin')} /></th>
                  <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={5} mensaje="No hay guardias que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((g) => {
                  const acc = acciones(g);
                  return (
                    <tr key={g.cedula}>
                      <td><span className="truncate" style={{ fontWeight: 600 }}>{g.nombre}</span></td>
                      <td><span className="truncate">{cedulaMostrable(g.cedula) || g.cedula}</span></td>
                      <td><span className="truncate" title={g.puestos.join(', ')}>{g.puestos.join(', ') || '—'}</span></td>
                      <td>
                        {g.tienePin
                          ? <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Tiene PIN</span>
                          : <span className="status-badge" style={{ background: '#feebc8', color: '#c05621' }}>Sin PIN</span>}
                      </td>
                      <td className="col-acciones">{acc.length > 0 && <RowActionsMenu actions={acc} label={`Acciones de ${g.nombre}`} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dando && (
        <PinModal
          guardia={dando}
          onClose={() => setDando(null)}
          onCreado={(r) => { setDando(null); setMostrado(r); cargar(); }}
        />
      )}
      {mostrado && (
        <ConfirmDialog
          title={`PIN de ${mostrado.nombre}`}
          message={
            <span style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', textAlign: 'center' }}>
              <span style={{ fontSize: '2.6rem', fontWeight: 800, letterSpacing: '0.3em', color: 'var(--azul-oscuro)' }} data-testid="cfg-guardia-pin-valor">{mostrado.pin}</span>
              <span style={{ color: '#c05621', fontWeight: 600 }}>Anótalo ahora: no se volverá a mostrar. Si se pierde, dale uno nuevo con «Cambiar PIN».</span>
            </span>
          }
          confirmLabel="Ya lo anoté"
          hideCancel
          onConfirm={() => setMostrado(null)}
          onCancel={() => setMostrado(null)}
        />
      )}
      {quitando && (
        <ConfirmDialog
          title="Quitar PIN"
          message={`¿Quitar el PIN de ${quitando.nombre}? No podrá entrar a la app hasta que le des uno nuevo.`}
          confirmLabel="Quitar PIN"
          danger
          onConfirm={() => void confirmarQuitar()}
          onCancel={() => setQuitando(null)}
        />
      )}
    </>
  );
}

function PinModal({ guardia, onClose, onCreado }: { guardia: GuardiaParaPin; onClose: () => void; onCreado: (r: { nombre: string; pin: string }) => void }) {
  const [pin, setPin] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const invalido = pin !== '' && !/^\d{4}$/.test(pin);

  const guardar = async () => {
    setGuardando(true);
    setError('');
    try {
      const r = await crearPinGuardia(guardia.cedula, guardia.nombre, pin || undefined);
      onCreado({ nombre: r.nombre || guardia.nombre, pin: r.pin });
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el PIN.'));
      setGuardando(false);
    }
  };

  return (
    <FormModal
      title={guardia.tienePin ? `Cambiar PIN de ${guardia.nombre}` : `Dar PIN a ${guardia.nombre}`}
      descripcion={guardia.tienePin ? 'El PIN anterior deja de servir.' : undefined}
      onClose={onClose}
      onSubmit={() => void guardar()}
      submitLabel={pin ? 'Guardar PIN' : 'Generar PIN'}
      saving={guardando}
      error={error}
      faltan={invalido ? [{ id: 'pin-guardia', etiqueta: 'PIN de 4 dígitos', tipo: 'revisar' }] : []}
    >
      <div className="form-group">
        <label htmlFor="pin-guardia">PIN (opcional)</label>
        <input
          id="pin-guardia" value={pin} inputMode="numeric" maxLength={4} autoComplete="off" placeholder="Vacío = se genera solo"
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} data-testid="cfg-guardia-pin-input"
        />
        <small style={{ color: invalido ? '#c53030' : '#718096' }}>{invalido ? 'El PIN lleva 4 dígitos.' : 'Escribe 4 dígitos o déjalo vacío para que se genere uno.'}</small>
      </div>
    </FormModal>
  );
}
