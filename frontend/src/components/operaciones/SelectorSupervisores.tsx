import { useState } from 'react';
import { X } from 'lucide-react';
import BuscadorSelect, { type OpcionBuscador } from '../common/BuscadorSelect';
import type { PersonaSupervisor } from '../../types/supervision';

/** Opciones del padrón en dos grupos: primero quienes tienen el cargo de supervisor, después los guardias. */
export function opcionesDePersonas(personas: PersonaSupervisor[], provincia?: string): OpcionBuscador[] {
  const cerca = (p: PersonaSupervisor) => (provincia && p.provincia === provincia ? 0 : 1);
  return [...personas]
    .sort((a, b) => Number(b.esSupervisor) - Number(a.esSupervisor) || cerca(a) - cerca(b) || a.nombre.localeCompare(b.nombre, 'es'))
    .map((p) => ({
      value: p.id,
      label: p.nombre,
      detalle: [p.cedula ? `CI ${p.cedula}` : null, p.provincia].filter(Boolean).join(' · ') || undefined,
      grupo: p.esSupervisor ? 'Supervisores' : 'Guardias',
    }));
}

/**
 * Elegir de la lista uno o dos supervisores (sin rango entre ellos). No se escribe el nombre a mano. Lo que trae el Excel y no
 * coincide con nadie sale en gris («sin enlazar») hasta que alguien lo reemplace por una persona de la lista o lo quite.
 */
export default function SelectorSupervisores({
  value,
  onChange,
  personas,
  provincia,
  max = 2,
  disabled,
  id,
  sinEnlazar = [],
  onSinEnlazar,
}: {
  value: number[];
  onChange: (ids: number[]) => void;
  personas: PersonaSupervisor[];
  /** Los de esta provincia salen primero dentro de su grupo. */
  provincia?: string;
  max?: number;
  disabled?: boolean;
  id?: string;
  /** Texto del Excel sin enlazar. */
  sinEnlazar?: string[];
  onSinEnlazar?: (nombres: string[]) => void;
}) {
  const porId = new Map(personas.map((p) => [p.id, p]));
  const [reemplaza, setReemplaza] = useState<string | null>(null);
  const ocupados = value.length + sinEnlazar.length;
  const libres = personas.filter((p) => !value.includes(p.id));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      {value.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {value.map((v) => {
            const p = porId.get(v);
            return (
              <span key={v} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#ebf4ff', color: '#1a365d', borderRadius: 8, padding: '4px 8px', fontSize: '0.82rem', fontWeight: 600 }}>
                {p?.nombre ?? 'Cargando…'}
                {p && !p.esSupervisor && <span style={{ fontWeight: 400, color: '#4a5568' }}>(guardia)</span>}
                {!disabled && (
                  <button type="button" aria-label={`Quitar a ${p?.nombre ?? 'esta persona'}`} title="Quitar" onClick={() => onChange(value.filter((x) => x !== v))} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#4a5568' }}>
                    <X size={13} />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
      {sinEnlazar.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {sinEnlazar.map((n) => (
            <span key={n} title={`Supervisor según el Excel: ${n}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#edf2f7', color: '#4a5568', borderRadius: 8, padding: '4px 8px', fontSize: '0.82rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
              {n} <span style={{ fontWeight: 400 }}>(sin enlazar)</span>
              {!disabled && onSinEnlazar && (
                <>
                  <button type="button" onClick={() => setReemplaza(reemplaza === n ? null : n)} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: '#2b6cb0', fontWeight: 600, fontSize: '0.78rem' }}>Reemplazar</button>
                  <button type="button" aria-label={`Quitar ${n}`} title="Quitar" onClick={() => onSinEnlazar(sinEnlazar.filter((x) => x !== n))} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#4a5568' }}>
                    <X size={13} />
                  </button>
                </>
              )}
            </span>
          ))}
        </div>
      )}
      {reemplaza !== null && sinEnlazar.includes(reemplaza) && !disabled && (
        <BuscadorSelect
          value=""
          options={opcionesDePersonas(libres, provincia)}
          onChange={(v) => {
            if (v === '') return;
            onChange([...value, Number(v)]);
            onSinEnlazar?.(sinEnlazar.filter((x) => x !== reemplaza));
            setReemplaza(null);
          }}
          placeholder={`¿Quién es ${reemplaza}?`}
          sinOpciones="No hay personal de seguridad activo en el padrón."
        />
      )}
      {ocupados < max && !disabled && (
        <BuscadorSelect
          id={id}
          value=""
          options={opcionesDePersonas(libres, provincia)}
          onChange={(v) => { if (v !== '') onChange([...value, Number(v)]); }}
          placeholder={value.length ? 'Agregar otro supervisor…' : 'Elegir supervisor…'}
          sinOpciones="No hay personal de seguridad activo en el padrón."
        />
      )}
      {disabled && ocupados === 0 && <span style={{ color: '#a0aec0' }}>Sin supervisor</span>}
    </div>
  );
}
