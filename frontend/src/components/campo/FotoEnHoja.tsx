import { useEffect, useRef, useState } from 'react';
import BotonFoto, { type FotoElegida } from './BotonFoto';
import { Req } from './Campo';

/** Una foto elegida dentro de una hoja (punto, novedad, sello, foto libre): ya comprimida y con su miniatura local. */
export type FotoLocal = FotoElegida & { url: string };

/**
 * Una foto elegida dentro de una hoja: se ve antes de guardarla. Con `id`, la foto puede recibir el aviso de que
 * falta y llevar la vista hasta ella. `urlActual` es la miniatura de una foto que ya estaba guardada (por ejemplo la
 * de un sello que se está corrigiendo): se ve hasta que se tome otra.
 */
export function FotoEnHoja({ foto, onFoto, onError, texto = 'Tomar foto', id, etiqueta, obligatoria, error, urlActual }: {
  foto: FotoLocal | null;
  onFoto: (f: FotoElegida) => void;
  onError: (m: string) => void;
  texto?: string;
  id?: string;
  etiqueta?: string;
  obligatoria?: boolean;
  error?: string;
  urlActual?: string | null;
}) {
  const url = foto?.url ?? urlActual ?? null;
  return (
    <div className={`cp-campo${error ? ' cp-campo--error' : ''}`} id={id} tabIndex={id ? -1 : undefined}>
      {etiqueta && <label>{etiqueta}{obligatoria && <Req />}</label>}
      {url && <img src={url} alt="Foto tomada" style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 12, border: '2px solid #15803d' }} />}
      <BotonFoto texto={url ? 'Tomar otra' : texto} hecha={!!url} ancha onFotos={(l) => { if (l[0]) onFoto(l[0]); }} onError={onError} />
      {error && <span className="cp-campo-error" role="alert">{error}</span>}
    </div>
  );
}

/** La foto que se está eligiendo en una hoja, con su dirección local liberada al cerrar. */
export function useFotoLocal() {
  const [foto, setFoto] = useState<FotoLocal | null>(null);
  const ref = useRef<string | null>(null);
  useEffect(() => () => { if (ref.current) URL.revokeObjectURL(ref.current); }, []);
  const poner = (f: FotoElegida) => {
    if (ref.current) URL.revokeObjectURL(ref.current);
    const url = URL.createObjectURL(f.miniatura);
    ref.current = url;
    setFoto({ ...f, url });
  };
  return { foto, poner };
}
