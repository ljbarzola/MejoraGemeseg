import { useEffect, useRef, useState } from 'react';
import { FileText, Pencil, Send, Trash2 } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ConfirmDialog from '../common/ConfirmDialog';
import ChipNoEnviado from './ChipNoEnviado';
import { eliminarPedido, enviarSolicitud } from '../../services/contratacion-publica.service';
import { getUser } from '../../services/auth.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import { mensajeError } from './biblioteca/documentosUi';
import { textoAplica } from './documentosComun';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

interface Borrador { solicitudId: number; entidadId: number | null; para: string; periodo: string; docs: CPDocumentoBandeja[] }

/**
 * Borradores sin enviar (2026-12-21, Leidy): arriba de «Por aprobar», uno por pedido del mes, con «Enviar» a la vista y
 * «Abrir» para agregar o quitar documentos (en la solicitud de la entidad). Hasta «Enviar» no le llega nada a nadie.
 * Desde 2026-12-24 dice quién lo creó, qué le falta (quién lo entrega) y se puede eliminar.
 */
export default function BorradoresPorEnviar({ filas, onAbrir, onEnviado }: {
  filas: CPDocumentoBandeja[];
  onAbrir?: (f: CPDocumentoBandeja) => void;
  /** Se envió o se eliminó un borrador: se recargan las listas. */
  onEnviado: (texto: string) => void;
}) {
  const [enviando, setEnviando] = useState<number | null>(null);
  const [eliminando, setEliminando] = useState<Borrador | null>(null);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);
  const miNombre = getUser()?.fullName;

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

  const eliminar = async () => {
    const b = eliminando;
    if (!b) return;
    setEliminando(null);
    setError('');
    try {
      // Al quitar el último documento el servidor borra también el borrador vacío.
      for (const d of b.docs) await eliminarPedido(d.id, !!d.repiteCadaMeses);
      onEnviado(`Borrador de ${b.para} (${b.periodo}) eliminado.`);
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo eliminar el borrador. Inténtalo de nuevo.'));
    }
  };

  return (
    <section className="admin-section doc-borradores" aria-label="Borradores sin enviar">
      <div ref={errorRef}><ErrorBanner mensaje={error} /></div>
      <p className="doc-borradores-titulo"><b>{lista.length === 1 ? '1 pedido en borrador' : `${lista.length} pedidos en borrador`}</b> · {lista.length === 1 ? 'falta enviarlo: todavía no le llega a nadie.' : 'falta enviarlos: todavía no le llegan a nadie.'}</p>
      <ul>
        {lista.map((b) => {
          const primero = b.docs[0];
          const sinPersona = b.docs.filter((d) => !(d.responsablesNombres ?? []).length).length;
          const autor = primero?.pedidoPorNombre && primero.pedidoPorNombre !== miNombre ? primero.pedidoPorNombre : null;
          return (
            <li key={b.solicitudId}>
              <FileText size={16} aria-hidden />
              <span className="doc-borradores-que">
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}><b title={b.para}>{b.para}</b> <ChipNoEnviado /></span>
                <small>{b.periodo} · {b.docs.length === 1 ? '1 documento' : `${b.docs.length} documentos`}: {b.docs.map((d) => d.nombre).join(', ')}{autor ? ` · Creado por ${autor}` : ''}</small>
                {sinPersona > 0 && <small className="doc-borradores-falta">Antes de enviar, elige quién {b.docs.length === 1 ? 'lo entrega' : 'entrega cada documento'} (botón «Abrir»).</small>}
              </span>
              {onAbrir && primero && (
                <button type="button" className="btn-secondary btn-compacto" onClick={() => onAbrir(primero)} title="Agregar, cambiar o quitar documentos"><Pencil size={14} aria-hidden /> Abrir</button>
              )}
              <button type="button" className="auth-btn btn-compacto" onClick={() => enviar(b)} disabled={enviando !== null || sinPersona > 0} title={sinPersona > 0 ? 'Falta elegir quién lo entrega' : undefined}>
                <Send size={14} aria-hidden /> {enviando === b.solicitudId ? 'Enviando…' : 'Enviar ahora'}
              </button>
              {b.docs.every((d) => d.puedeEliminar) && (
                <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => setEliminando(b)} aria-label={`Eliminar el borrador de ${b.para}`} title="Eliminar borrador"><Trash2 size={15} /></button>
              )}
            </li>
          );
        })}
      </ul>
      {eliminando && (
        <ConfirmDialog
          title="Eliminar el borrador"
          danger
          confirmLabel="Eliminar"
          message={`Se elimina el borrador de ${eliminando.para} (${eliminando.periodo}) con ${eliminando.docs.length === 1 ? 'su documento' : `sus ${eliminando.docs.length} documentos`}. Nadie había recibido aviso. Esto no se puede deshacer.`}
          onCancel={() => setEliminando(null)}
          onConfirm={() => void eliminar()}
        />
      )}
    </section>
  );
}
