import BuscadorSelect, { type OpcionBuscador } from './BuscadorSelect';

export interface OpcionSelector {
  value: string;
  label: string;
  detalle?: string;
}

/**
 * Lista desplegable propia de la app para elegir UNA opción de una lista corta (reemplaza al <select> nativo, que se ve distinto
 * en cada navegador). Por dentro usa el mismo desplegable con buscador que el resto de la app, así que se comporta igual.
 * `onChange` recibe el texto elegido (como el <select> de antes) y `''` si se quita (solo con `vacio`).
 */
export default function SelectorPropio({
  value,
  onChange,
  options,
  id,
  placeholder = 'Elige una opción…',
  vacio,
  sinOpciones,
  disabled,
}: {
  value: string;
  onChange: (valor: string) => void;
  options: OpcionSelector[];
  id?: string;
  placeholder?: string;
  /** Texto de la opción «ninguna»: permite dejar el campo sin elegir. */
  vacio?: string;
  sinOpciones?: string;
  disabled?: boolean;
}) {
  return (
    <BuscadorSelect
      id={id}
      value={value}
      options={options as OpcionBuscador[]}
      onChange={(v) => onChange(String(v))}
      placeholder={placeholder}
      vacio={vacio}
      sinOpciones={sinOpciones}
      disabled={disabled}
    />
  );
}
