import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { mensajeFotoGuardia, prepararFotoGuardia } from '../../utils/imagenGuardia';

/** Botón para tomar UNA foto con la cámara trasera; la comprime en el celular y la muestra en miniatura. */
export default function FotoOpcional({ foto, onFoto, onError }: { foto: Blob | null; onFoto: (b: Blob | null) => void; onError: (m: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preparando, setPreparando] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!foto) { setUrl(null); return; }
    const u = URL.createObjectURL(foto);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [foto]);

  async function alElegir(archivo: File | undefined) {
    if (!archivo) return;
    setPreparando(true);
    try {
      onFoto(await prepararFotoGuardia(archivo));
    } catch (e) {
      onError(mensajeFotoGuardia(e));
    } finally {
      setPreparando(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="gd-foto">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="gd-oculto"
        aria-hidden="true"
        tabIndex={-1}
        data-testid="foto-input"
        onChange={(e) => { void alElegir(e.target.files?.[0]); }}
      />
      {url ? (
        <div className="gd-foto-vista">
          <img src={url} alt="Foto tomada" />
          <button type="button" className="gd-btn gd-btn--suave" onClick={() => onFoto(null)}><Trash2 size={20} /> Quitar foto</button>
        </div>
      ) : (
        <button type="button" className="gd-btn gd-btn--suave" onClick={() => inputRef.current?.click()} disabled={preparando}>
          {preparando ? <Loader2 size={20} className="gd-gira" /> : <Camera size={20} />}
          {preparando ? 'Preparando foto…' : 'Tomar foto (opcional)'}
        </button>
      )}
    </div>
  );
}
