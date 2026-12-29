import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../../../hooks/useEstadoRecordado';
import { MapPin, Pencil, Trash2, Power } from 'lucide-react';
import {
  activarControlPuesto,
  getConfigLlegadas,
  getPuestosConUbicacion,
  guardarConfigLlegadas,
  guardarUbicacionPuesto,
  quitarUbicacionPuesto,
} from '../../../../services/llegadas.service';
import type { PuestoConUbicacion } from '../../../../types/llegadas';
import ClearFiltersButton from '../../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../../components/common/ColumnFilter';
import ConfirmDialog from '../../../../components/common/ConfirmDialog';
import FormModal from '../../../../components/common/FormModal';
import RowActionsMenu from '../../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../../hooks/useResizableColumns';
import { mensajeError } from '../../../../utils/entregasCp';
import { fechaCorta } from '../../../../utils/bitacoras';

/** Tolerancia de la empresa y coordenadas de cada puesto (para la distancia al marcar). */
export default function LlegadaGuardia({ puedeEscribir }: { puedeEscribir: boolean }) {
  const tablaRef = useResizableColumns('op-puntualidad-puestos');
  const [tolerancia, setTolerancia] = useState('');
  const [guardada, setGuardada] = useState<number | null>(null);
  const [guardandoTol, setGuardandoTol] = useState(false);
  const [okTol, setOkTol] = useState('');
  const [puestos, setPuestos] = useState<PuestoConUbicacion[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [editando, setEditando] = useState<PuestoConUbicacion | null>(null);
  const [quitando, setQuitando] = useState<PuestoConUbicacion | null>(null);

  const cargarPuestos = () => getPuestosConUbicacion().then(setPuestos).catch((err) => setError(mensajeError(err, 'No se pudieron cargar los puestos.')));
  useEffect(() => {
    getConfigLlegadas().then((c) => { setTolerancia(String(c.toleranciaMin)); setGuardada(c.toleranciaMin); }).catch((err) => setError(mensajeError(err, 'No se pudo cargar la tolerancia.')));
    cargarPuestos();
  }, []);

  const guardarTolerancia = async () => {
    const n = Number(tolerancia);
    if (!Number.isInteger(n) || n < 0 || n > 180) { setError('La tolerancia debe ser un número entero de 0 a 180 minutos.'); return; }
    setGuardandoTol(true);
    setError('');
    try {
      const c = await guardarConfigLlegadas(n);
      setGuardada(c.toleranciaMin);
      setOkTol('Guardado.');
      window.setTimeout(() => setOkTol(''), 2500);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la tolerancia.'));
    } finally {
      setGuardandoTol(false);
    }
  };

  const cambiarControl = async (p: PuestoConUbicacion) => {
    setError('');
    try { await activarControlPuesto(p.puestoId, !p.controlActivoDesde); await cargarPuestos(); } catch (err) { setError(mensajeError(err, 'No se pudo cambiar el control de llegada del puesto.')); }
  };

  const cf = useColumnFilters<PuestoConUbicacion>(puestos ?? [], [
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (p) => p.puestoNombre },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'texto', getValue: (p) => p.entidadNombre },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'texto', getValue: (p) => p.contratoNumero },
    {
      key: 'control', etiqueta: 'Control de llegada', tipo: 'valores', orden: ['SI', 'NO'],
      getValues: (p) => (p.controlActivoDesde ? { valor: 'SI', etiqueta: 'Activo' } : { valor: 'NO', etiqueta: 'Apagado' }),
    },
    {
      key: 'ubicacion', etiqueta: 'Ubicación', tipo: 'valores', orden: ['SIN', 'CON'],
      getValues: (p) => (p.ubicacion ? { valor: 'CON', etiqueta: 'Con coordenadas' } : { valor: 'SIN', etiqueta: 'Sin coordenadas' }),
    },
  ]);
  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((p) => !q || `${p.puestoNombre} ${p.entidadNombre} ${p.contratoNumero}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="admin-section" style={{ padding: 16 }}>
        <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', color: 'var(--azul-oscuro)' }}>Tolerancia de llegada</h3>
        <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#718096' }}>
          Minutos que se esperan después de la hora de entrada. Pasado ese tiempo sin marcar, el turno queda «Tarde · sin marcar» y se avisa a quien escribe en Operaciones. Vale para toda la empresa.
        </p>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="tolerancia-llegada">Minutos</label>
            <input id="tolerancia-llegada" type="number" min={0} max={180} value={tolerancia} disabled={!puedeEscribir} onChange={(e) => setTolerancia(e.target.value)} style={{ width: 110 }} />
          </div>
          {puedeEscribir && (
            <button type="button" className="auth-btn" onClick={guardarTolerancia} disabled={guardandoTol || String(guardada) === tolerancia}>
              {guardandoTol ? 'Guardando…' : 'Guardar'}
            </button>
          )}
          {okTol && <span style={{ color: '#276749', fontSize: '0.9rem' }}>{okTol}</span>}
        </div>
      </div>

      <h3 style={{ margin: '18px 0 4px', fontSize: '1.05rem', color: 'var(--azul-oscuro)' }}>Puestos con control de llegada</h3>
      <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#718096' }}>
        Solo los puestos con el control <strong>activo</strong> usan la app del guardia (marcan llegada y salida desde el celular), salen en Puntualidad y avisan si alguien no marca (se cuenta desde el día en que se activa). Con las coordenadas y el radio, al marcar se calcula a cuántos metros del puesto estaba el guardia; sin ellas se guarda la ubicación pero no la distancia.
      </p>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar puesto, entidad o contrato..."
            style={{ flex: '1 1 260px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions"><ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} /></div>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="admin-section">
        {!puestos ? (
          <div className="loading-state">Cargando puestos…</div>
        ) : puestos.length === 0 ? (
          <div className="empty-state">No hay puestos en contratos activos.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef}>
              <thead>
                <tr>
                  <th style={{ width: '22%' }}>Puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                  <th>Entidad <ColumnFilter cf={cf} col="entidad" orden={cf.ordenDe('entidad')} /></th>
                  <th style={{ width: 180 }}>Contrato <ColumnFilter cf={cf} col="contrato" orden={cf.ordenDe('contrato')} /></th>
                  <th style={{ width: 210 }}>Control de llegada <ColumnFilter cf={cf} col="control" orden={cf.ordenDe('control')} /></th>
                  <th style={{ width: 270 }}>Ubicación <ColumnFilter cf={cf} col="ubicacion" orden={cf.ordenDe('ubicacion')} /></th>
                  <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={6} mensaje="No hay puestos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((p) => (
                  <tr key={p.puestoId}>
                    <td><span className="truncate" style={{ fontWeight: 600 }}>{p.puestoNombre}</span></td>
                    <td><span className="truncate">{p.entidadNombre}</span></td>
                    <td style={{ fontFamily: 'monospace' }}>{p.contratoNumero}</td>
                    <td>
                      {p.controlActivoDesde
                        ? <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Activo · {fechaCorta(p.controlActivoDesde)}</span>
                        : <span style={{ color: '#a0aec0' }}>Apagado</span>}
                    </td>
                    <td>
                      {p.ubicacion ? (
                        <a href={`https://www.google.com/maps?q=${p.ubicacion.latitud},${p.ubicacion.longitud}`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <MapPin size={14} /> {p.ubicacion.latitud.toFixed(5)}, {p.ubicacion.longitud.toFixed(5)} · {p.ubicacion.radioM} m
                        </a>
                      ) : <span style={{ color: '#a0aec0' }}>Sin coordenadas</span>}
                    </td>
                    <td className="col-acciones">
                      {puedeEscribir && (
                        <RowActionsMenu
                          label={`Acciones de ${p.puestoNombre}`}
                          actions={[
                            { label: p.controlActivoDesde ? 'Apagar control de llegada' : 'Activar control de llegada', icon: <Power size={16} />, onClick: () => cambiarControl(p) },
                            { label: p.ubicacion ? 'Cambiar ubicación' : 'Poner ubicación', icon: <Pencil size={16} />, onClick: () => setEditando(p) },
                            ...(p.ubicacion ? [{ label: 'Quitar ubicación', icon: <Trash2 size={16} />, danger: true, onClick: () => setQuitando(p) }] : []),
                          ]}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editando && <UbicacionPuestoModal puesto={editando} onClose={() => setEditando(null)} onSaved={() => { setEditando(null); cargarPuestos(); }} />}
      {quitando && (
        <ConfirmDialog
          title="Quitar ubicación del puesto"
          message={`Las llegadas a «${quitando.puestoNombre}» ya no tendrán distancia al puesto. Las marcas ya guardadas no cambian.`}
          confirmLabel="Quitar"
          danger
          onCancel={() => setQuitando(null)}
          onConfirm={async () => {
            const p = quitando;
            setQuitando(null);
            try { await quitarUbicacionPuesto(p.puestoId); cargarPuestos(); } catch (err) { setError(mensajeError(err, 'No se pudo quitar la ubicación.')); }
          }}
        />
      )}
    </>
  );
}

function UbicacionPuestoModal({ puesto, onClose, onSaved }: { puesto: PuestoConUbicacion; onClose: () => void; onSaved: () => void }) {
  const [lat, setLat] = useState(puesto.ubicacion ? String(puesto.ubicacion.latitud) : '');
  const [lng, setLng] = useState(puesto.ubicacion ? String(puesto.ubicacion.longitud) : '');
  const [radio, setRadio] = useState(String(puesto.ubicacion?.radioM ?? 150));
  const [saving, setSaving] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');

  const usarMiUbicacion = () => {
    if (!('geolocation' in navigator)) { setError('Este navegador no da la ubicación. Escribe las coordenadas.'); return; }
    setBuscando(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (p) => { setLat(p.coords.latitude.toFixed(6)); setLng(p.coords.longitude.toFixed(6)); setBuscando(false); },
      (err) => { setBuscando(false); setError(err.code === 1 ? 'No diste permiso de ubicación. Escribe las coordenadas o permite la ubicación.' : 'No se pudo tomar la ubicación. Escribe las coordenadas.'); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  // Acepta «-2.17, -79.92» pegado desde Google Maps en el campo de latitud.
  const alPegarLat = (v: string) => {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(v);
    if (m) { setLat(m[1]); setLng(m[2]); } else setLat(v);
  };

  const guardar = async () => {
    const la = Number(lat.replace(',', '.'));
    const lo = Number(lng.replace(',', '.'));
    const r = Number(radio);
    if (!lat.trim() || !Number.isFinite(la) || la < -90 || la > 90) { setError('La latitud va de -90 a 90 (p. ej. -2.170998).'); return; }
    if (!lng.trim() || !Number.isFinite(lo) || lo < -180 || lo > 180) { setError('La longitud va de -180 a 180 (p. ej. -79.922359).'); return; }
    if (!Number.isInteger(r) || r < 20 || r > 5000) { setError('El radio debe ser un número entero de 20 a 5000 metros.'); return; }
    setSaving(true);
    setError('');
    try {
      await guardarUbicacionPuesto(puesto.puestoId, { latitud: la, longitud: lo, radioM: r });
      onSaved();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la ubicación del puesto.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal
      title={`Ubicación de ${puesto.puestoNombre}`}
      descripcion="Pega las coordenadas desde Google Maps (clic derecho sobre el puesto) o, si estás en el puesto, usa tu ubicación actual."
      onClose={onClose} onSubmit={guardar} saving={saving} error={error}
    >
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="ubic-lat">Latitud</label>
          <input id="ubic-lat" inputMode="decimal" value={lat} onChange={(e) => alPegarLat(e.target.value)} placeholder="-2.170998" />
        </div>
        <div className="form-group">
          <label htmlFor="ubic-lng">Longitud</label>
          <input id="ubic-lng" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="-79.922359" />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="ubic-radio">Radio del puesto (metros)</label>
          <input id="ubic-radio" type="number" min={20} max={5000} value={radio} onChange={(e) => setRadio(e.target.value)} />
        </div>
        <div className="form-group" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={usarMiUbicacion} disabled={buscando} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <MapPin size={16} /> {buscando ? 'Buscando…' : 'Usar mi ubicación actual'}
          </button>
        </div>
      </div>
    </FormModal>
  );
}
