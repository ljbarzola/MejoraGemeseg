import { Repeat } from 'lucide-react';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import { aplicaDe, textoRepite } from './documentosComun';

/** Celda «Aplica a»: la clase en pequeño (Entidad, Provincia, Arma) y debajo cuál; «General» va solo. */
export function AplicaCelda({ f }: { f: CPDocumentoBandeja }) {
  const a = aplicaDe(f);
  if (!a.cual) return <span>{a.clase}</span>;
  return (
    <>
      <span className="doc-clase">{a.clase}</span>
      <span className="truncate" title={a.cual}>{a.cual}</span>
    </>
  );
}

/** Marca gris «Cada mes» / «Cada año» de lo que se pide solo cada período. */
export function MarcaRepite({ cadaMeses }: { cadaMeses: number | null | undefined }) {
  const t = textoRepite(cadaMeses);
  if (!t) return null;
  return <span className="doc-repite" title="Se pide solo cada período"><Repeat size={11} aria-hidden /> {t}</span>;
}
