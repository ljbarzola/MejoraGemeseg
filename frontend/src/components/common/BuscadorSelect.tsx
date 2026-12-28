import { Fragment, useEffect, useMemo, useRef, useState } from 'react';

export interface OpcionBuscador {
  value: number | string;
  /** Texto principal (lo que se busca y se muestra). */
  label: string;
  /** Línea pequeña debajo: contexto que ayuda a distinguir opciones parecidas. */
  detalle?: string;
  /** Encabezado bajo el que sale (las opciones de un mismo grupo deben venir seguidas). */
  grupo?: string;
}

interface Props {
  value: number | string | '';
  options: OpcionBuscador[];
  onChange: (v: number | string | '') => void;
  placeholder?: string;
  /** Texto de la opción «ninguna» (permite quitar lo elegido). */
  vacio?: string;
  /** Mensaje cuando no hay opciones. */
  sinOpciones?: string;
  id?: string;
  disabled?: boolean;
}

/**
 * Lista desplegable con buscador: reemplaza al <select> nativo cuando hay muchas opciones y se necesita
 * encontrar una escribiendo. Las opciones llegan ya ordenadas por quien la usa.
 */
export default function BuscadorSelect({ value, options, onChange, placeholder = 'Buscar…', vacio, sinOpciones = 'No hay opciones', id, disabled }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState('');
  const [activo, setActivo] = useState(0);
  // Borró el texto a mano: al salir, con «vacio» el campo queda vacío de verdad (antes seguía con lo elegido, 2026-12-21).
  const [borro, setBorro] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  const elegida = options.find((o) => o.value === value);
  const visibles = useMemo(() => {
    const t = q.toLowerCase().trim();
    if (!t) return options;
    return options.filter((o) => `${o.label} ${o.detalle ?? ''}`.toLowerCase().includes(t));
  }, [options, q]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) cerrar();
    };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, q, borro, value]);

  function cerrar() {
    if (borro && vacio !== undefined && !q.trim() && value !== '') onChange('');
    setAbierto(false);
    setQ('');
    setBorro(false);
  }

  const elegir = (v: number | string | '') => {
    onChange(v);
    setAbierto(false);
    setQ('');
    setBorro(false);
  };

  const alTeclear = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true); setActivo((a) => Math.min(a + 1, visibles.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && abierto && visibles[activo]) { e.preventDefault(); elegir(visibles[activo].value); }
    else if (e.key === 'Escape' && abierto) { e.stopPropagation(); setAbierto(false); setQ(''); setBorro(false); }
    else if (e.key === 'Tab' && abierto) cerrar();
  };

  return (
    <div ref={caja} className="form-group" style={{ position: 'relative', margin: 0 }}>
      <input
        id={id}
        type="text"
        disabled={disabled}
        role="combobox"
        aria-expanded={abierto}
        autoComplete="off"
        value={abierto ? q : elegida?.label ?? ''}
        // Abierto y sin escribir se sigue viendo lo elegido (no parece vacío). Se abre al pulsar o al escribir, no al recibir
        // el foco solo: al abrir un modal ya no aparece desplegado (2026-12-21).
        placeholder={elegida && !borro ? elegida.label : placeholder}
        onClick={() => { if (!abierto) { setAbierto(true); setActivo(0); } }}
        onChange={(e) => { setQ(e.target.value); setBorro(e.target.value.trim() === ''); setAbierto(true); setActivo(0); }}
        onKeyDown={alTeclear}
      />
      {abierto && (
        <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: '100%', marginTop: 4, background: '#fff', border: '1px solid #cbd5e0', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,.12)', maxHeight: 260, overflowY: 'auto' }}>
          {vacio && (
            <button type="button" className="cot-link" style={filaStyle(false)} onClick={() => elegir('')}>
              <span style={{ color: '#718096' }}>{vacio}</span>
            </button>
          )}
          {options.length === 0 && <div style={{ padding: '10px 12px', color: '#718096', fontSize: 13 }}>{sinOpciones}</div>}
          {options.length > 0 && visibles.length === 0 && <div style={{ padding: '10px 12px', color: '#718096', fontSize: 13 }}>Nada coincide con «{q}».</div>}
          {visibles.map((o, i) => (
            <Fragment key={o.value}>
              {o.grupo && o.grupo !== visibles[i - 1]?.grupo && <div style={{ padding: '7px 12px 4px', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#4a5568', background: '#f7fafc' }}>{o.grupo}</div>}
              <button type="button" className="cot-link" style={filaStyle(i === activo || o.value === value)} onMouseEnter={() => setActivo(i)} onClick={() => elegir(o.value)}>
                <span style={{ display: 'block', fontSize: 14 }}>{o.label}</span>
                {o.detalle && <span style={{ display: 'block', fontSize: 12, color: '#718096' }}>{o.detalle}</span>}
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

const filaStyle = (marcada: boolean): React.CSSProperties => ({
  display: 'block', width: '100%', textAlign: 'left', padding: '7px 12px', border: 'none', borderBottom: '1px solid #edf2f7',
  background: marcada ? '#edf2f7' : '#fff', cursor: 'pointer', fontFamily: 'inherit',
});
