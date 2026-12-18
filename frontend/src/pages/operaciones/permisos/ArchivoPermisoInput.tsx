import { useRef } from 'react';
import { Upload } from 'lucide-react';
import { MAX_ARCHIVO_BYTES, TIPOS_ACEPTADOS } from '../../../utils/procedimientos';
import { formatBytes } from '../../../utils/formatoCampo';

/** Revisa el archivo en el navegador (el servidor vuelve a revisarlo): tipo y peso. Devuelve el mensaje o null. */
export function errorDeArchivoPermiso(f: File): string | null {
  const nombre = f.name.toLowerCase();
  const tipoOk = ['application/pdf', 'image/jpeg', 'image/png'].includes(f.type) || /\.(pdf|jpe?g|png)$/.test(nombre);
  if (!tipoOk) return 'Solo se aceptan archivos PDF, JPG o PNG.';
  if (f.size > MAX_ARCHIVO_BYTES) return 'El archivo pesa más de 10 MB. Reduce su tamaño e inténtalo de nuevo.';
  if (f.size === 0) return 'El archivo está vacío.';
  return null;
}

/** Botón «Elegir archivo» con el nombre y el peso del elegido (el campo nativo del navegador queda oculto). */
export default function ArchivoPermisoInput({
  id,
  archivo,
  onChange,
  onError,
  textoAyuda = 'PDF, JPG o PNG, hasta 10 MB.',
}: {
  id?: string;
  archivo: File | null;
  onChange: (f: File | null) => void;
  onError: (mensaje: string) => void;
  textoAyuda?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div id={id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <input
        ref={ref}
        type="file"
        accept={TIPOS_ACEPTADOS}
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = '';
          if (!f) return;
          const err = errorDeArchivoPermiso(f);
          if (err) { onError(err); return; }
          onChange(f);
        }}
      />
      <button type="button" className="btn-secondary" onClick={() => ref.current?.click()}>
        <Upload size={15} /> {archivo ? 'Cambiar archivo' : 'Elegir archivo'}
      </button>
      {archivo ? (
        <>
          <span style={{ fontSize: '0.85rem', fontWeight: 600, wordBreak: 'break-all' }}>{archivo.name}</span>
          <span style={{ fontSize: '0.78rem', color: '#718096' }}>{formatBytes(archivo.size)}</span>
          <button type="button" className="btn-secondary btn-compacto" onClick={() => onChange(null)}>Quitar</button>
        </>
      ) : (
        <span style={{ fontSize: '0.78rem', color: '#718096' }}>{textoAyuda}</span>
      )}
    </div>
  );
}
