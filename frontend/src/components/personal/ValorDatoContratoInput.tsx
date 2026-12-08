import DateInput from '../common/DateInput';
import { maxValorDeTipo, type TipoDatoContrato } from '../../utils/datoContratoTipo';

/** dd/mm/aaaa (lo que se guarda y va al documento) ↔ aaaa-mm-dd (lo que usa el calendario). */
const aIso = (v: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
const desdeIso = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
};

/** Pone los dos puntos de hh:mm mientras se escriben los dígitos. */
const mascaraHora = (raw: string) => {
  const d = raw.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};

const PLACEHOLDER: Partial<Record<TipoDatoContrato, string>> = {
  TEXTO: 'Valor para esta plantilla',
  TEXTO_LARGO: 'Escribe el texto (puede tener varias líneas)',
  NUMERO: 'Ej: 12',
  DINERO: 'Ej: 480,00',
  PORCENTAJE: 'Ej: 15%',
  HORA: 'hh:mm',
  CORREO: 'nombre@empresa.com',
  TELEFONO: 'Ej: 099 123 4567',
};

interface Props {
  tipo?: TipoDatoContrato | null;
  opciones?: string[] | null;
  value: string;
  onChange: (valor: string) => void;
  placeholder?: string;
  /** Marca el campo en rojo (el valor no encaja con el tipo). */
  invalido?: boolean;
  id?: string;
  inputRef?: (el: HTMLElement | null) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}

/**
 * Campo para escribir el valor de un dato propio del contrato según su tipo. Lo que se guarda (y va al
 * documento) es lo que se ve: la fecha como dd/mm/aaaa, la hora como hh:mm, el resto tal como se escribe.
 */
export default function ValorDatoContratoInput({ tipo, opciones, value, onChange, placeholder, invalido, id, inputRef, onKeyDown }: Props) {
  const t: TipoDatoContrato = tipo ?? 'TEXTO';
  const estilo: React.CSSProperties | undefined = invalido ? { borderColor: '#c53030', background: '#fff5f5' } : undefined;
  const ph = placeholder ?? PLACEHOLDER[t];

  if (t === 'FECHA') {
    return (
      <div ref={inputRef as React.Ref<HTMLDivElement>}>
        <DateInput id={id} value={aIso(value)} onChange={(iso) => onChange(desdeIso(iso))} style={estilo} />
      </div>
    );
  }

  if (t === 'LISTA' || t === 'SI_NO') {
    const lista = t === 'SI_NO' ? ['Sí', 'No'] : (opciones ?? []);
    // Un valor guardado que ya no está en la lista se sigue viendo, para que se note y se cambie.
    const fuera = value && !lista.includes(value);
    return (
      <select id={id} ref={inputRef as React.Ref<HTMLSelectElement>} value={value} onChange={(e) => onChange(e.target.value)} style={estilo}>
        <option value="">Elige…</option>
        {fuera && <option value={value}>{value} (ya no está en la lista)</option>}
        {lista.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }

  if (t === 'TEXTO_LARGO') {
    return (
      <textarea
        id={id}
        ref={inputRef as React.Ref<HTMLTextAreaElement>}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={ph}
        maxLength={maxValorDeTipo(t)}
        rows={3}
        style={{ resize: 'vertical', ...estilo }}
        onKeyDown={(e) => { if (e.key !== 'Enter') onKeyDown?.(e); }}
      />
    );
  }

  const inputMode: React.HTMLAttributes<HTMLInputElement>['inputMode'] =
    t === 'NUMERO' || t === 'DINERO' || t === 'PORCENTAJE' ? 'decimal'
      : t === 'HORA' ? 'numeric'
        : t === 'TELEFONO' ? 'tel'
          : t === 'CORREO' ? 'email'
            : 'text';
  return (
    <input
      id={id}
      ref={inputRef as React.Ref<HTMLInputElement>}
      type="text"
      inputMode={inputMode}
      value={value}
      onChange={(e) => onChange(t === 'HORA' ? mascaraHora(e.target.value) : e.target.value)}
      placeholder={ph}
      maxLength={t === 'HORA' ? 5 : maxValorDeTipo(t)}
      style={estilo}
      onKeyDown={onKeyDown}
    />
  );
}
