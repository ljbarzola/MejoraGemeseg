import { useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';

/**
 * Selector de archivo PROPIO de la app (el del navegador dice «Choose File / No file chosen» en inglés y no se puede traducir).
 * El `<input type="file">` queda oculto: el botón lo abre y al lado se ve el nombre elegido o «Ningún archivo elegido».
 */
export default function ArchivoInput({
  id, accept, onChange, disabled, etiqueta = 'Elegir archivo', cambiar = 'Elegir otro archivo',
}: {
  id?: string;
  accept?: string;
  onChange: (archivo: File | null) => void;
  disabled?: boolean;
  etiqueta?: string;
  cambiar?: string;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [nombre, setNombre] = useState('');
  return (
    <div className="archivo-input">
      <input
        ref={entrada} type="file" hidden accept={accept} tabIndex={-1} aria-hidden="true" disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          setNombre(f?.name ?? '');
          onChange(f);
        }}
      />
      <button id={id} type="button" className="btn-secondary" disabled={disabled} onClick={() => entrada.current?.click()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Paperclip size={15} aria-hidden="true" /> {nombre ? cambiar : etiqueta}
      </button>
      <span className={`archivo-input-nombre${nombre ? '' : ' archivo-input-nombre--vacio'}`} title={nombre || undefined}>{nombre || 'Ningún archivo elegido'}</span>
    </div>
  );
}
