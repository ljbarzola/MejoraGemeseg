import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

interface CopyLinkButtonProps {
  url: string;
  title?: string;
  size?: number;
  /** Texto visible junto al ícono (por ejemplo «Copiar enlace»). Sin él, el botón es solo el ícono (con su título y etiqueta para lectores). */
  etiqueta?: string;
  /** Clase propia del botón (p. ej. para seguir el estilo del pie de una ventana). Con ella no se aplican los estilos en línea. */
  className?: string;
  /** Clase extra mientras se muestra «Copiado». */
  classNameCopiado?: string;
}

// Botón de copiar enlace (no ID) al portapapeles, reutilizable en cualquier
// lugar que ya muestre un folderUrl/fileUrl de Drive.
export default function CopyLinkButton({ url, title = 'Copiar enlace', size = 14, etiqueta, className, classNameCopiado }: CopyLinkButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Si el portapapeles no está disponible, no hacer nada visible más
      // que dejar el botón sin cambiar de estado.
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={title}
      aria-label={title}
      className={className ? `${className}${copied && classNameCopiado ? ` ${classNameCopiado}` : ''}` : undefined}
      style={className ? undefined : {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        ...(etiqueta ? { minHeight: size + 14, padding: '0 10px', fontSize: '0.8rem', fontWeight: 600, color: '#4a5568' } : { width: size + 14, height: size + 14, padding: 0 }),
        borderRadius: '6px',
        border: '1px solid #e2e8f0', background: copied ? '#f0fff4' : 'white',
        cursor: 'pointer', flexShrink: 0,
      }}
    >
      {className
        ? (copied ? <Check size={size} /> : <Copy size={size} />)
        : (copied ? <Check size={size} color="#276749" /> : <Copy size={size} color="#718096" />)}
      {etiqueta && <span>{copied ? 'Copiado' : etiqueta}</span>}
    </button>
  );
}
