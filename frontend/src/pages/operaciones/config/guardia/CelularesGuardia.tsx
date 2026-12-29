import { useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../../../hooks/useEstadoRecordado';
import { Link2Off, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  crearCodigoCelularGuardia,
  desvincularCelularGuardia,
  eliminarCelularGuardia,
  getCelularesGuardia,
  getPuestosApp,
  vincularDeNuevoCelularGuardia,
} from '../../../../services/guardiaOficina.service';
import type { CelularGuardia, PuestoApp } from '../../../../types/guardia';
import ClearFiltersButton from '../../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../../components/common/ColumnFilter';
import ConfirmDialog from '../../../../components/common/ConfirmDialog';
import ErrorBanner from '../../../../components/common/ErrorBanner';
import FormModal from '../../../../components/common/FormModal';
import RowActionsMenu, { type RowAction } from '../../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../../hooks/useColumnFilters';
import { mensajeError } from '../../../../utils/entregasCp';
import { Buscador, CodigoVinculacionModal, cuando } from './comun';

/** Celulares vinculados a la app del guardia: el fijo de un puesto o uno personal. */
export default function CelularesGuardia({ puedeEscribir }: { puedeEscribir: boolean }) {
  const [celulares, setCelulares] = useState<CelularGuardia[] | null>(null);
  const [puestos, setPuestos] = useState<PuestoApp[]>([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [nuevo, setNuevo] = useState(false);
  const [codigo, setCodigo] = useState<{ nombre: string; codigo: string; expiraEn: string } | null>(null);
  const [desvinculando, setDesvinculando] = useState<CelularGuardia | null>(null);
  const [revinculando, setRevinculando] = useState<CelularGuardia | null>(null);
  const [eliminando, setEliminando] = useState<CelularGuardia | null>(null);

  const cargar = () => {
    getCelularesGuardia()
      .then((c) => { setCelulares(c); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los celulares.')));
  };
  useEffect(() => {
    cargar();
    getPuestosApp().then(setPuestos).catch(() => setPuestos([]));
  }, []);

  const cf = useColumnFilters<CelularGuardia>(celulares ?? [], [
    { key: 'nombre', etiqueta: 'Celular', tipo: 'texto', getValue: (c) => c.nombre },
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'valores', vacio: 'Personal', getValues: (c) => (c.puestoNombre ? { valor: String(c.puestoId), etiqueta: c.puestoNombre } : null) },
    { key: 'ultimoUso', etiqueta: 'Último uso', tipo: 'fecha', getValue: (c) => c.ultimoUso },
    { key: 'sesion', etiqueta: 'Sesión abierta de', tipo: 'texto', getValue: (c) => c.sesionDe ?? '' },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVO', 'DESVINCULADO'], getValues: (c) => (c.revocado ? { valor: 'DESVINCULADO', etiqueta: 'Desvinculado' } : { valor: 'ACTIVO', etiqueta: 'Vinculado' }) },
  ]);
  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((c) => !q || `${c.nombre} ${c.puestoNombre ?? 'personal'} ${c.sesionDe ?? ''}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const vincularDeNuevo = async (c: CelularGuardia) => {
    setError('');
    try {
      const r = await vincularDeNuevoCelularGuardia(c.id);
      setCodigo({ nombre: r.nombre || c.nombre, codigo: r.codigo, expiraEn: r.expiraEn });
      cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo crear el código para vincular de nuevo.'));
    }
  };
  const confirmarDesvincular = async () => {
    const c = desvinculando;
    setDesvinculando(null);
    if (!c) return;
    try {
      await desvincularCelularGuardia(c.id);
      cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo desvincular el celular.'));
    }
  };

  const confirmarEliminar = async () => {
    const c = eliminando;
    setEliminando(null);
    if (!c) return;
    setError('');
    try {
      await eliminarCelularGuardia(c.id);
      cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo eliminar el celular.'));
    }
  };

  // Las tres acciones aparecen siempre, vinculado o no (Desvincular solo si sigue vinculado).
  const acciones = (c: CelularGuardia): RowAction[] => {
    if (!puedeEscribir) return [];
    const lista: RowAction[] = [{
      label: 'Vincular de nuevo (nuevo código)', icon: <RefreshCw size={16} />,
      hint: 'Si el celular se reinició o se borró la app',
      // Si sigue vinculado, antes se confirma: la app deja de funcionar en ese celular hasta escribir el código nuevo.
      onClick: () => (c.revocado ? void vincularDeNuevo(c) : setRevinculando(c)),
    }];
    if (!c.revocado) {
      lista.push({ label: 'Desvincular', icon: <Link2Off size={16} />, danger: true, onClick: () => setDesvinculando(c), hint: 'Deja de funcionar en ese celular; sigue en la lista' });
    }
    lista.push({ label: 'Eliminar', icon: <Trash2 size={16} />, danger: true, onClick: () => setEliminando(c), hint: 'Lo saca de la lista; sus registros siguen mostrando su nombre' });
    return lista;
  };

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <Buscador value={search} onChange={setSearch} placeholder="Buscar celular, puesto o guardia..." />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
          {puedeEscribir && (
            <button type="button" className="auth-btn" onClick={() => setNuevo(true)} data-testid="cfg-guardia-vincular">
              <Plus size={16} /> Vincular celular
            </button>
          )}
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {!celulares ? (
          !error && <div className="loading-state">Cargando celulares…</div>
        ) : celulares.length === 0 ? (
          <div className="empty-state">Todavía no hay celulares vinculados. Pulsa «Vincular celular» y abre el enlace en el celular del puesto o del guardia.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table" data-testid="cfg-guardia-celulares">
              <thead>
                <tr>
                  <th style={{ width: '24%' }}>Celular <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  <th style={{ width: '22%' }}>Puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                  <th style={{ width: '16%' }}>Último uso <ColumnFilter cf={cf} col="ultimoUso" orden={cf.ordenDe('ultimoUso')} /></th>
                  <th style={{ width: '20%' }}>Sesión abierta de <ColumnFilter cf={cf} col="sesion" orden={cf.ordenDe('sesion')} /></th>
                  <th style={{ width: '12%' }}>Estado <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                  <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={6} mensaje="No hay celulares que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((c) => {
                  const acc = acciones(c);
                  return (
                    <tr key={c.id} style={c.revocado ? { opacity: 0.65 } : undefined}>
                      <td><span className="truncate" style={{ fontWeight: 600 }} title={`Vinculado el ${cuando(c.creadoEn)}`}>{c.nombre}</span></td>
                      <td><span className="truncate">{c.puestoNombre ?? <span style={{ color: '#718096' }}>Personal</span>}</span></td>
                      <td><span className="truncate">{cuando(c.ultimoUso)}</span></td>
                      <td><span className="truncate">{c.sesionDe ?? <span style={{ color: '#a0aec0' }}>Nadie</span>}</span></td>
                      <td>
                        {c.revocado
                          ? <span className="status-badge" style={{ background: '#e2e8f0', color: '#4a5568' }}>Desvinculado</span>
                          : <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Vinculado</span>}
                      </td>
                      <td className="col-acciones">{acc.length > 0 && <RowActionsMenu actions={acc} label={`Acciones de ${c.nombre}`} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {nuevo && (
        <VincularModal
          puestos={puestos.filter((p) => p.controlActivoDesde)}
          onClose={() => setNuevo(false)}
          onCreado={(r) => { setNuevo(false); setCodigo(r); cargar(); }}
        />
      )}
      {codigo && <CodigoVinculacionModal {...codigo} onClose={() => setCodigo(null)} />}
      {revinculando && (
        <ConfirmDialog
          title="Vincular de nuevo"
          message={`«${revinculando.nombre}» sigue vinculado. Al pedir un código nuevo se desvincula: la app dejará de funcionar en ese celular y quien tenga la sesión abierta saldrá, hasta que escribas el código nuevo en él. Lo que esté sin enviar en el celular se pierde.`}
          confirmLabel="Desvincular y crear código"
          danger
          onConfirm={() => { const c = revinculando; setRevinculando(null); void vincularDeNuevo(c); }}
          onCancel={() => setRevinculando(null)}
        />
      )}
      {eliminando && (
        <ConfirmDialog
          title="Eliminar celular"
          message={`«${eliminando.nombre}» ${eliminando.revocado ? '' : 'se desvinculará (la app dejará de funcionar en ese celular y quien tenga la sesión abierta saldrá) y '}dejará de mostrarse en esta lista. Los registros que hizo seguirán mostrando su nombre.`}
          confirmLabel="Eliminar"
          danger
          onConfirm={() => void confirmarEliminar()}
          onCancel={() => setEliminando(null)}
        />
      )}
      {desvinculando && (
        <ConfirmDialog
          title="Desvincular celular"
          message={`¿Desvincular «${desvinculando.nombre}»? La app dejará de funcionar en ese celular y quien tenga la sesión abierta saldrá. Lo que esté sin enviar en el celular se pierde.`}
          confirmLabel="Desvincular"
          danger
          onConfirm={() => void confirmarDesvincular()}
          onCancel={() => setDesvinculando(null)}
        />
      )}
    </>
  );
}

function VincularModal({ puestos, onClose, onCreado }: {
  puestos: PuestoApp[];
  onClose: () => void;
  onCreado: (r: { nombre: string; codigo: string; expiraEn: string }) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [puestoId, setPuestoId] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const ordenados = useMemo(() => [...puestos].sort((a, b) => `${a.entidadNombre} ${a.puestoNombre}`.localeCompare(`${b.entidadNombre} ${b.puestoNombre}`, 'es')), [puestos]);

  const guardar = async () => {
    setGuardando(true);
    setError('');
    try {
      const r = await crearCodigoCelularGuardia(nombre.trim(), puestoId ? Number(puestoId) : null);
      onCreado({ nombre: nombre.trim(), ...r });
    } catch (err) {
      setError(mensajeError(err, 'No se pudo crear el código.'));
      setGuardando(false);
    }
  };

  return (
    <FormModal
      title="Vincular celular"
      descripcion="Se crea un código de un solo uso (vence en 10 minutos) para abrir la app del guardia en ese celular."
      onClose={onClose}
      onSubmit={() => void guardar()}
      submitLabel="Crear código"
      saving={guardando}
      error={error}
      faltan={nombre.trim() ? [] : [{ id: 'cel-nombre', etiqueta: 'Nombre' }]}
    >
      <div className="form-group">
        <label htmlFor="cel-nombre">Nombre del celular</label>
        <input id="cel-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Celular garita norte" maxLength={80} data-testid="cfg-guardia-cel-nombre" />
      </div>
      <div className="form-group">
        <label htmlFor="cel-puesto">Puesto fijo (opcional)</label>
        <select id="cel-puesto" value={puestoId} onChange={(e) => setPuestoId(e.target.value)} data-testid="cfg-guardia-cel-puesto">
          <option value="">Personal (lo lleva un guardia)</option>
          {ordenados.map((p) => <option key={p.puestoId} value={p.puestoId}>{p.entidadNombre} — {p.puestoNombre}</option>)}
        </select>
        <small style={{ color: '#718096' }}>Si es el celular que se queda en el puesto, elígelo. Solo salen los puestos que usan la app.</small>
      </div>
    </FormModal>
  );
}
