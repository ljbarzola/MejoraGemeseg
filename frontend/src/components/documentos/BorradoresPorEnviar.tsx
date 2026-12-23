import { useEffect, useRef, useState } from 'react';
import { FileText, Pencil, Send } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import { enviarSolicitud } from '../../services/contratacion-publica.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import { mensajeError } from './biblioteca/documentosUi';
import { textoAplica } from './documentosComun';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

interface Borrador { solicitudId: number; entidadId: number | null; para: string; periodo: string; docs: CPDocumentoBandeja[] }

/**
 * Borradores sin enviar (2026-12-21, Leidy): arriba de «Por aprobar», uno por pedido del mes, con «Enviar» a la vista y
 * «Abrir» para agregar o quitar documentos (en la solicitud de la entidad). Hasta «Enviar» no le llega nada a nadie.
 */
export default function BorradoresPorEnviar({ filas, onAbrir, onEnviado }: {
  filas: CPDocumentoBandeja[];
  onAbrir?: (f: CPDocumentoBandeja) => void;
  onEnviado: (texto: string) => void;
}) {
  const [enviando, setEnviando] = useState<number | null>(null);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  const grupos = new Map<number, Borrador>();
  for (const f of filas) {
    if (!f.borrador) continue;
    const g = grupos.get(f.solicitudId) ?? { solicitudId: f.solicitudId, entidadId: f.entidadId, para: f.entidadId !== null ? f.entidadNombre : textoAplica(f), periodo: `${MESES[f.mes - 1] ?? ''} ${f.anio}`.trim(), docs: [] };
    g.docs.push(f);
    grupos.set(f.solicitudId, g);
  }
  const lista = [...grupos.values()];
  if (lista.length === 0) return null;

  const enviar = async (b: Borrador) => {
    setEnviando(b.solicitudId);
    setError('');
    try {
      await enviarSolicitud(b.solicitudId);
      onEnviado(`Pedido de ${b.para} (${b.periodo}) enviado: cada responsable recibió su aviso.`);
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo enviar el borrador. Inténtalo de nuevo.'));
    } finally {
      setEnviando(null);
    }
  };

  return (
    <section className="admin-section doc-borradores" aria-label="Borradores sin enviar">
      <div ref={errorRef}><ErrorBanner mensaje={error} /></div>
      <p className="doc-borradores-titulo"><b>{lista.length === 1 ? '1 borrador sin enviar' : `${lista.length} borradores sin enviar`}</b> · todavía no le llegan a nadie.</p>
      <ul>
        {lista.map((b) => {
          const primero = b.docs[0];
          return (
            <li key={b.solicitudId}>
              <FileText size={16} aria-hidden />
              <span className="doc-borradores-que">
                <b title={b.para}>{b.para}</b>
                <small>{b.periodo} · {b.docs.length === 1 ? '1 documento' : `${b.docs.length} documentos`}: {b.docs.map((d) => d.nombre).join(', ')}</small>
              </span>
              {onAbrir && primero && (
                <button type="button" className="btn-secondary btn-compacto" onClick={() => onAbrir(primero)} title="Agregar, cambiar o quitar documentos"><Pencil size={14} aria-hidden /> Abrir</button>
              )}
              <button type="button" className="auth-btn btn-compacto" onClick={() => enviar(b)} disabled={enviando !== null}>
                <Send size={14} aria-hidden /> {enviando === b.solicitudId ? 'Enviando…' : 'Enviar'}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
