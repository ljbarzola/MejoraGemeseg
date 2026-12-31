import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import FormModal from '../common/FormModal';
import { getConfigCentral } from '../../services/central.service';
import { buscarCuentasManuales, generarEventoManual, type CuentaBusqueda } from '../../services/central-manual.service';
import { mensajeDeError } from '../custodias/ClienteSelect';
import type { CodigoCentral } from '../../types/central';

/** Registra un evento que no vino de un panel (p. ej. un cliente llamó por teléfono). */
export default function EventoManualModal({ onClose, onGenerado }: { onClose: () => void; onGenerado: (eventoId: number) => void }) {
  const [codigos, setCodigos] = useState<CodigoCentral[]>([]);
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [resultados, setResultados] = useState<CuentaBusqueda[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [fallaBusqueda, setFallaBusqueda] = useState(false);
  const [cuenta, setCuenta] = useState<CuentaBusqueda | null>(null);
  const [codigoId, setCodigoId] = useState('');
  const [zona, setZona] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [activa, setActiva] = useState(0);

  useEffect(() => {
    getConfigCentral()
      .then((cfg) => setCodigos(cfg.codigos.filter((c) => c.requiereAtencion)))
      .catch((e) => { console.error(e); setError('No se pudieron cargar los eventos.'); });
  }, []);

  // Busca con una pausa corta: hay más de mil cuentas, así que el servidor filtra y entrega solo 30.
  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    setBuscando(true);
    const t = window.setTimeout(() => {
      buscarCuentasManuales(texto.trim())
        .then((r) => { if (vigente) { setResultados(r); setActiva(0); setFallaBusqueda(false); } })
        .catch((e) => { console.error(e); if (vigente) { setResultados([]); setFallaBusqueda(true); } })
        .finally(() => { if (vigente) setBuscando(false); });
    }, 250);
    return () => { vigente = false; window.clearTimeout(t); };
  }, [texto, abierto]);

  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, []);

  function elegirCuenta(c: CuentaBusqueda) {
    setCuenta(c);
    setZona('');
    setTexto('');
    setAbierto(false);
    // El buscador desaparece: el foco sigue en el campo de al lado.
    window.setTimeout(() => document.getElementById('em-evento')?.focus(), 0);
  }

  useEffect(() => {
    if (abierto) document.getElementById(`em-op-${activa}`)?.scrollIntoView({ block: 'nearest' });
  }, [activa, abierto]);

  function alTeclearCuenta(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!abierto) return setAbierto(true);
      const n = resultados.length;
      if (n) setActiva((i) => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault(); // Enter en el buscador elige; no envía la ventana.
      if (abierto && resultados[activa]) elegirCuenta(resultados[activa]);
    } else if (e.key === 'Escape' && abierto) {
      e.stopPropagation(); // primero la lista; la ventana se cierra con otro Escape
      setAbierto(false);
    } else if (e.key === 'Tab') {
      setAbierto(false);
    }
  }

  const faltan = [
    ...(cuenta ? [] : [{ id: 'em-cuenta', etiqueta: 'Cuenta' }]),
    ...(codigoId ? [] : [{ id: 'em-evento', etiqueta: 'Evento' }]),
    ...(motivo.trim() ? [] : [{ id: 'em-motivo', etiqueta: 'Motivo' }]),
  ];

  async function generar() {
    if (!cuenta) return;
    setGuardando(true);
    setError('');
    try {
      const r = await generarEventoManual({
        cuentaId: cuenta.id,
        codigoId: Number(codigoId),
        zona: zona || undefined,
        motivo: motivo.trim(),
      });
      onGenerado(r.eventoId);
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo generar el evento. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  }

  return (
    <FormModal title="Generar evento" descripcion="Para lo que llega por teléfono o no viene de un panel. Al generarlo queda tomado por ti."
      onClose={onClose} onSubmit={generar} submitLabel="Generar evento" saving={guardando} error={error}
      faltan={faltan} onIrACampo={(id) => { if (id === 'em-cuenta') setAbierto(true); }} alineado>
      <div className="form-group" ref={ref} style={{ position: 'relative' }}>
        <label htmlFor="em-cuenta">Cuenta *</label>
        {cuenta ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '6px 12px', border: '2px solid var(--borde-input)', borderRadius: 10, background: '#f8fafc' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="truncate" style={{ fontWeight: 600, fontSize: '0.9rem' }}>{cuenta.numero} · {cuenta.nombre}</div>
              {cuenta.estado === 'PRUEBA' && <div style={{ fontSize: '0.72rem', color: '#b7791f' }}>Cuenta en prueba: el evento queda registrado sin sirena.</div>}
            </div>
            <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => { setCuenta(null); setAbierto(true); }}>Cambiar</button>
          </div>
        ) : (
          <>
            <input id="em-cuenta" value={texto} placeholder="Escribe el número o el nombre de la cuenta" autoComplete="off"
              role="combobox" aria-expanded={abierto} aria-controls="em-lista" aria-autocomplete="list"
              aria-activedescendant={abierto && resultados[activa] ? `em-op-${activa}` : undefined}
              onFocus={() => setAbierto(true)} onClick={() => setAbierto(true)} onKeyDown={alTeclearCuenta}
              onChange={(e) => { setTexto(e.target.value); setAbierto(true); }} />
            {abierto && (
              <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: '100%', marginTop: 4, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, boxShadow: '0 10px 30px rgba(0,0,0,0.12)', maxHeight: 260, overflowY: 'auto' }}>
                {buscando && resultados.length === 0 && <div style={{ padding: 12, fontSize: '0.82rem', color: '#718096' }}>Buscando...</div>}
                {fallaBusqueda && <div style={{ padding: 12, fontSize: '0.82rem', color: '#c53030' }}>No se pudo buscar. Inténtalo de nuevo.</div>}
                {!buscando && !fallaBusqueda && resultados.length === 0 && <div style={{ padding: 12, fontSize: '0.82rem', color: '#718096' }}>Ninguna cuenta coincide.</div>}
                <div id="em-lista" role="listbox" aria-label="Cuentas">
                  {resultados.map((c, i) => (
                    <button key={c.id} id={`em-op-${i}`} type="button" role="option" tabIndex={-1} aria-selected={i === activa}
                      onMouseEnter={() => setActiva(i)} onClick={() => elegirCuenta(c)}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 'none', borderBottom: '1px solid #f1f5f9', background: i === activa ? '#ebf8ff' : 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>{c.numero} · {c.nombre}</div>
                      {c.estado === 'PRUEBA' && <div style={{ fontSize: '0.74rem', color: '#b7791f' }}>En prueba</div>}
                    </button>
                  ))}
                </div>
                {resultados.length === 30 && <div style={{ padding: 8, fontSize: '0.74rem', color: '#718096' }}>Solo se muestran 30: escribe más para afinar.</div>}
              </div>
            )}
          </>
        )}
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="em-evento">Evento *</label>
          <select id="em-evento" value={codigoId} onChange={(e) => setCodigoId(e.target.value)}>
            <option value="">Elige el evento</option>
            {codigos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="em-zona">Zona</label>
          <select id="em-zona" value={zona} onChange={(e) => setZona(e.target.value)} disabled={!cuenta}>
            <option value="">Sin zona</option>
            {(cuenta?.zonas ?? []).map((z) => <option key={z.numero} value={z.numero}>{z.numero} · {z.nombre}</option>)}
          </select>
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="em-motivo">Motivo *</label>
        <textarea id="em-motivo" rows={3} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)}
          placeholder="Ej: El cliente llamó para avisar que se fue la luz" />
        <span style={{ fontSize: '0.74rem', color: '#718096' }}>Queda en el historial con tu nombre. Máximo 300 caracteres.</span>
      </div>
    </FormModal>
  );
}
