import './franja-guardias.css';

export interface CifraFranja { valor: number; etiqueta: string; color: string; titulo?: string }

/** Cifras de Guardias en una línea compacta (en vez de tarjetas altas): blanca, con punto de color, número y etiqueta corta. */
export default function FranjaKpisGuardias({ cifras }: { cifras: CifraFranja[] }) {
  return (
    <div className="franja-guardias" role="group" aria-label="Resumen de guardias">
      {cifras.map((c) => (
        <div key={c.etiqueta} className="franja-guardias-item" style={{ ['--kpi' as string]: c.color }} title={c.titulo}>
          <span className="franja-guardias-v">{c.valor}</span>
          <span className="franja-guardias-t">{c.etiqueta}</span>
        </div>
      ))}
    </div>
  );
}
