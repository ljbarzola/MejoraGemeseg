import { Filter } from 'lucide-react';
import './franja-guardias.css';

export interface CifraFranja {
  valor: number; etiqueta: string; color: string; titulo?: string;
  /** Si trae `onClick`, la cifra es un botón que filtra la tabla; `activa` dice si ese filtro ya está puesto. */
  onClick?: () => void; activa?: boolean;
}

/** Cifras de Guardias en una línea compacta (en vez de tarjetas altas): blanca, con punto de color, número y etiqueta corta. */
export default function FranjaKpisGuardias({ cifras }: { cifras: CifraFranja[] }) {
  return (
    <div className="franja-guardias" role="group" aria-label="Resumen de guardias">
      {cifras.map((c) => {
        const contenido = (<><span className="franja-guardias-v">{c.valor}</span><span className="franja-guardias-t">{c.etiqueta}</span></>);
        const estilo = { ['--kpi' as string]: c.color };
        return c.onClick ? (
          <button key={c.etiqueta} type="button" className={`franja-guardias-item franja-guardias-item--boton${c.activa ? ' activa' : ''}`} style={estilo} title={c.titulo} aria-pressed={!!c.activa} onClick={c.onClick}>{contenido}<Filter className="franja-guardias-embudo" size={13} aria-hidden fill={c.activa ? 'currentColor' : 'none'} /></button>
        ) : (
          <div key={c.etiqueta} className="franja-guardias-item" style={estilo} title={c.titulo}>{contenido}</div>
        );
      })}
    </div>
  );
}
