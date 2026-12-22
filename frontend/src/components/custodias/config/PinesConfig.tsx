import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Copy, KeyRound, Shuffle, Trash2 } from 'lucide-react';
import { darPinCustodio, getPinesCustodia, quitarPinCustodio } from '../../../services/custodia.service';
import type { PinCreado, PinCustodio } from '../../../types/custodiaCampo';
import ConfirmDialog from '../../common/ConfirmDialog';
import ErrorBanner from '../../common/ErrorBanner';
import FormModal, { type FaltaFormulario } from '../../common/FormModal';
import PasswordInput from '../../common/PasswordInput';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import CajaBuscar, { coincideBusqueda } from './CajaBuscar';
import BloqueConfig from './BloqueConfig';
import ColumnPickerMenu from '../../common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../common/RowActionsMenu';
import EmpleadoSelect from '../EmpleadoSelect';
import { mensajeDeError } from '../ClienteSelect';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { cedulaMostrable } from '../../../utils/postulacionValidacion';
import { fechaHoraEC } from '../../../utils/formatoCampo';
import '../listas/listas.css';

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'cedula', label: 'Cédula' },
  { key: 'creado', label: 'PIN creado' },
  { key: 'actualizado', label: 'Actualizado' },
];
const COLUMNAS_POR_DEFECTO = COLUMNAS.map((c) => c.key);
const ANCHO: Record<string, number> = { cedula: 140, creado: 160, actualizado: 160 };

const SIN_CEDULA = 'Esta persona no tiene cédula registrada; agrégala en Personal antes de darle un PIN';

/** Misma regla que el servidor: 4 números iguales o seguidos (1234, 4321, 7890) son fáciles de adivinar. */
/** El enlace de la app del custodio (`/campo`), visible y copiable para pasárselo con su cédula y su PIN. */
function EnlaceCelular() {
  const enlace = `${window.location.origin}/campo`;
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(enlace);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch (err) {
      console.error(err);
      setCopiado(false);
    }
  };
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '0 0 12px', fontSize: '0.86rem' }} data-testid="enlace-app-custodio">
      <span style={{ color: '#4a5568' }}>Enlace para el celular del custodio:</span>
      <code style={{ padding: '4px 10px', background: '#fff', border: '1px solid #cbd5e0', borderRadius: 8, fontWeight: 700, color: '#1e3a5f', userSelect: 'all' }}>{enlace}</code>
      <button type="button" className="btn-secondary" style={{ padding: '5px 12px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => { void copiar(); }}>
        <Copy size={14} aria-hidden="true" /> {copiado ? 'Copiado' : 'Copiar enlace'}
      </button>
    </div>
  );
}

function motivoPinDebil(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'El PIN debe tener exactamente 4 números.';
  const d = pin.split('').map(Number);
  if (d.every((x) => x === d[0])) return 'Ese PIN es muy fácil de adivinar (los 4 números iguales). Elige otro.';
  const sube = d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10);
  const baja = d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10);
  if (sube || baja) return 'Ese PIN es muy fácil de adivinar (números seguidos, como 1234). Elige otro.';
  return null;
}

function pinAlAzar(): string {
  for (let i = 0; i < 50; i++) {
    const n = new Uint32Array(1);
    crypto.getRandomValues(n);
    const pin = String(n[0] % 10000).padStart(4, '0');
    if (!motivoPinDebil(pin)) return pin;
  }
  return '7351';
}

/** Muestra el PIN recién creado UNA sola vez: el servidor solo guarda su huella y no puede volver a decirlo. */
function PinMostrado({ pin, onClose }: { pin: PinCreado; onClose: () => void }) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);
  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-label="PIN creado" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header"><h3>PIN de {pin.nombre}</h3></div>
        <div className="modal-body" style={{ textAlign: 'center' }}>
          <div style={{ fontFamily: 'monospace', fontSize: '3rem', fontWeight: 800, letterSpacing: '0.3em', color: '#1e3a5f', paddingLeft: '0.3em' }}>{pin.pin}</div>
          <p style={{ margin: '8px 0 0', fontSize: '0.95rem', color: '#1e3a5f', fontWeight: 700, lineHeight: 1.5 }}>
            Díselo a la persona; no se volverá a mostrar.
          </p>
          <p style={{ margin: '8px 0 0', fontSize: '0.88rem', color: '#4a5568', lineHeight: 1.5 }}>
            Si lo olvida, crea uno nuevo desde la lista.
          </p>
          <p style={{ margin: '8px 0 0', fontSize: '0.88rem', color: '#4a5568', lineHeight: 1.5 }}>
            La persona lo usa con su cédula, desde cualquier celular, para entrar al viaje donde va a cargo.
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Ya lo anoté</button>
        </div>
      </div>
    </div>
  );
}

/**
 * «Dar PIN» / «Nuevo PIN»: se elige a la persona (con cédula) y el PIN de 4 números lo escribe la oficina o lo genera
 * el botón «Generar». Con `fija` la persona ya viene elegida (Nuevo PIN desde la lista).
 */
function DarPinModal({ fija, onClose, onCreado }: { fija?: PinCustodio; onClose: () => void; onCreado: (p: PinCreado) => void }) {
  const [persona, setPersona] = useState({ nombre: fija?.nombre ?? '', cedula: fija?.cedula ?? '' });
  const [pin, setPin] = useState('');
  const [textoPersona, setTextoPersona] = useState('');
  // Se ve mientras se escribe (pedido de Leidy, 2026-12-07): la oficina se lo dicta al custodio; el ojo lo oculta.
  const [ver, setVer] = useState(true);
  const [error, setError] = useState('');
  const [errorPin, setErrorPin] = useState('');
  const [saving, setSaving] = useState(false);

  // Lo que impide guardar: el botón queda desactivado y se lista al lado («Falta: …»).
  const sinPersona = !persona.nombre.trim();
  const sinCedula = !sinPersona && !cedulaMostrable(persona.cedula);
  const motivoPin = pin ? motivoPinDebil(pin) : null;
  const faltan: FaltaFormulario[] = [
    ...(sinPersona ? [{ id: 'pin-persona', etiqueta: 'Persona' }] : []),
    ...(sinCedula ? [{ id: 'pin-persona', etiqueta: 'Cédula de la persona', tipo: 'revisar' as const }] : []),
    ...(motivoPin ? [{ id: 'pin-nuevo', etiqueta: pin.length === 4 ? 'PIN (muy fácil de adivinar)' : 'PIN (4 números)', tipo: 'revisar' as const }] : []),
  ];

  async function guardar() {
    setError('');
    setErrorPin('');
    if (faltan.length) return;
    setSaving(true);
    try {
      onCreado(await darPinCustodio({ cedula: persona.cedula.trim(), nombre: persona.nombre.trim(), ...(pin ? { pin } : {}) }));
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo crear el PIN. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={fija ? 'Nuevo PIN' : 'Dar PIN'}
      descripcion={fija
        ? `El PIN anterior de ${fija.nombre} deja de servir. Escribe uno nuevo de 4 números o toca «Generar».`
        : 'Con su cédula y este PIN de 4 números, la persona entra a su viaje desde cualquier celular. Todo lo que haga queda a su nombre.'}
      onClose={onClose}
      conCambios={!fija ? (persona.nombre.trim() !== '' || persona.cedula.trim() !== '' || textoPersona.trim() !== '' || pin !== '') : pin !== ''}
      onSubmit={guardar}
      submitLabel={fija ? 'Guardar PIN nuevo' : 'Crear PIN'}
      saving={saving}
      error={error}
      ancho={520}
      faltan={faltan}
      onIrACampo={(id) => { if (id === 'pin-nuevo') setErrorPin(motivoPin ?? ''); }}
      alineado
    >
      {fija ? (
        <div className="form-group">
          <label>Persona</label>
          <div style={{ fontWeight: 600 }}>{fija.nombre} <span style={{ fontFamily: 'monospace', fontWeight: 400, color: '#718096' }}>· {fija.cedula}</span></div>
        </div>
      ) : (
        <>
          <EmpleadoSelect label="Persona" value={persona} onChange={setPersona} onTexto={setTextoPersona} permitirCrear required inputId="pin-persona" />
          {persona.nombre && !cedulaMostrable(persona.cedula) && (
            <span style={{ fontSize: '0.78rem', color: '#c05621' }}>{SIN_CEDULA}.</span>
          )}
        </>
      )}
      <div className="form-group">
        <label htmlFor="pin-nuevo">PIN (4 números)</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
          <div className="password-field" style={{ flex: 1 }}>
            <PasswordInput
              id="pin-nuevo" nombreDato="PIN" visible={ver} onVisibleChange={setVer} inputMode="numeric" maxLength={4}
              autoComplete="off" placeholder="Ej: 4819" value={pin}
              onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 4)); setErrorPin(''); }}
              style={(errorPin || (pin.length === 4 && motivoPin)) ? { borderColor: '#c53030' } : undefined}
              aria-invalid={!!(errorPin || (pin.length === 4 && motivoPin))}
            />
          </div>
          <button type="button" className="btn-secondary" onClick={() => { setPin(pinAlAzar()); setVer(true); setErrorPin(''); }} title="Escribe un PIN al azar">
            <Shuffle size={16} /> Generar
          </button>
        </div>
        {(errorPin || (pin.length === 4 && motivoPin))
          ? <span style={{ fontSize: '0.78rem', color: '#c53030' }} role="alert">{errorPin || motivoPin}</span>
          : <span style={{ fontSize: '0.78rem', color: '#718096' }}>Escríbelo tú o toca «Generar». Si lo dejas vacío, se crea uno al azar. Evita números seguidos o repetidos (1234, 0000).</span>}
      </div>
    </FormModal>
  );
}

/** Pestaña «Custodios con PIN» de la Configuración de Custodias. */
export default function PinesConfig({ soloLectura, solicitudNueva, botones }: { soloLectura: boolean; solicitudNueva: number; botones?: ReactNode }) {
  const [busca, setBusca] = useState('');
  const [pines, setPines] = useState<PinCustodio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [dando, setDando] = useState(false);
  const [mostrado, setMostrado] = useState<PinCreado | null>(null);
  const [renovando, setRenovando] = useState<PinCustodio | null>(null);
  const [quitando, setQuitando] = useState<PinCustodio | null>(null);

  const cargar = useCallback(() => {
    getPinesCustodia()
      .then((l) => { setPines(l); setError(''); })
      .catch(() => setError('No se pudieron cargar los PIN. Inténtalo de nuevo.'))
      .finally(() => setCargando(false));
  }, []);
  useEffect(cargar, [cargar]);
  useEffect(() => { if (solicitudNueva > 0 && !soloLectura) setDando(true); }, [solicitudNueva, soloLectura]);

  const columnPrefs = useColumnPreferences('custodias-config-pines', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('custodias-config-pines', ['nombre', ...visibles, 'acciones']);

  const cf = useColumnFilters<PinCustodio>(pines, [
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (p) => p.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (p) => p.cedula },
    { key: 'creado', etiqueta: 'PIN creado', tipo: 'fecha', getValue: (p) => p.creadoEn },
    { key: 'actualizado', etiqueta: 'Actualizado', tipo: 'fecha', getValue: (p) => p.actualizadoEn },
  ]);
  const filas = cf.filas.filter((x) => coincideBusqueda(busca, x.nombre, x.cedula));
  const hayFiltros = cf.hayFiltros || busca.trim() !== '';
  const limpiar = () => { cf.limpiar(); setBusca(''); };


  async function quitar(p: PinCustodio) {
    setError('');
    try {
      await quitarPinCustodio(p.cedula);
      cargar();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo quitar el PIN. Inténtalo de nuevo.'));
    }
  }

  const acciones = (p: PinCustodio): RowAction[] => [
    { label: 'Nuevo PIN', icon: <KeyRound size={14} />, hint: 'El PIN actual deja de servir', onClick: () => setRenovando(p) },
    { label: 'Quitar PIN', icon: <Trash2 size={14} />, danger: true, onClick: () => setQuitando(p) },
  ];

  const celda = (k: string, p: PinCustodio) => {
    switch (k) {
      case 'cedula': return <span style={{ fontFamily: 'monospace' }}>{p.cedula}</span>;
      case 'creado': return fechaHoraEC(p.creadoEn);
      case 'actualizado': return fechaHoraEC(p.actualizadoEn);
      default: return null;
    }
  };

  return (
    <BloqueConfig id="pines" titulo="Custodios con PIN" icono={KeyRound} descripcion="Quién puede entrar a su viaje desde cualquier celular: cada persona usa su cédula y un PIN de 4 dígitos, que se muestra una sola vez al crearlo. Todo lo que hace en el celular queda a su nombre.">
      <ErrorBanner mensaje={error} />
      <EnlaceCelular />
      <div className="filter-bar cus-barra">
        <div className="filter-bar-fields">
          <CajaBuscar value={busca} onChange={setBusca} placeholder="Buscar custodio…" />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Nombre"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
          {botones}
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="admin-section cfgb-tabla-sola">
        {cargando && pines.length === 0 ? (
          <div className="loading-state">Cargando PIN...</div>
        ) : pines.length === 0 ? (
          <div className="empty-state"><div>Todavía nadie tiene PIN.{!soloLectura ? ' Usa «Dar PIN» para crear el primero y pásale al custodio el enlace de arriba junto con su cédula y su PIN.' : ''}</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 260 }}>Nombre <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>{COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>
                  ))}
                  {!soloLectura && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + (soloLectura ? 1 : 2)} mensaje="Nadie coincide con la búsqueda o los filtros." onLimpiar={limpiar} />
                )}
                {filas.map((p) => (
                  <tr key={p.cedula}>
                    <td><span className="truncate" style={{ fontWeight: 600 }}>{p.nombre}</span></td>
                    {visibles.map((k) => <td key={k}>{celda(k, p)}</td>)}
                    {!soloLectura && <td className="col-acciones"><RowActionsMenu actions={acciones(p)} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dando && <DarPinModal onClose={() => setDando(false)} onCreado={(p) => { setDando(false); setMostrado(p); cargar(); }} />}
      {mostrado && <PinMostrado pin={mostrado} onClose={() => setMostrado(null)} />}
      {renovando && <DarPinModal fija={renovando} onClose={() => setRenovando(null)} onCreado={(p) => { setRenovando(null); setMostrado(p); cargar(); }} />}
      {quitando && (
        <ConfirmDialog
          title="Quitar PIN"
          message={`${quitando.nombre} ya no podrá entrar a su viaje hasta que le des un PIN nuevo. Lo que ya registró en los viajes se conserva.`}
          confirmLabel="Quitar PIN"
          danger
          onConfirm={() => { const p = quitando; setQuitando(null); quitar(p); }}
          onCancel={() => setQuitando(null)}
        />
      )}
    </BloqueConfig>
  );
}
