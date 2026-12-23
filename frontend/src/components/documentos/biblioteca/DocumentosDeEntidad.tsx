import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Send } from 'lucide-react';
import { getDocumentosDeEntidad } from '../../../services/documentos.service';
import { getPedidosDeEntidad } from '../../../services/contratacion-publica.service';
import './documentos.css';

interface Cuentas { atrasados: number; porRevisar: number; esperando: number; porRenovar: number; guardados: number }

/**
 * «Documentos» en la ficha de la entidad (2026-12-18, Leidy: una sola puerta). No repite la lista: una línea con las cuentas
 * de esta entidad, «Ver en Documentos» (Documentos filtrado por la entidad) y «Pedir documento» con la entidad ya puesta.
 * Si falla la carga no se muestra nada (la ficha sigue igual).
 */
export default function DocumentosDeEntidad({ entidadId, onNuevo, recargar }: {
  entidadId: number;
  /** Abre «Pedir documento» con esta entidad elegida (solo si la persona puede pedir para entidades). */
  onNuevo?: () => void;
  recargar?: number;
}) {
  const navigate = useNavigate();
  const [c, setC] = useState<Cuentas | null>(null);

  useEffect(() => {
    let vivo = true;
    Promise.all([getPedidosDeEntidad(entidadId), getDocumentosDeEntidad(entidadId)])
      .then(([pedidos, docs]) => {
        if (!vivo) return;
        const abiertos = pedidos.filter((p) => p.estado !== 'APROBADO' && !p.borrador);
        setC({
          atrasados: abiertos.filter((p) => p.vencida && p.estado !== 'ENTREGADO').length,
          porRevisar: abiertos.filter((p) => p.estado === 'ENTREGADO').length,
          esperando: abiertos.filter((p) => !p.vencida && (p.estado === 'PENDIENTE' || p.estado === 'RECHAZADO')).length,
          porRenovar: docs.filter((d) => d.estado === 'POR_RENOVAR' || d.estado === 'VENCIDO').length,
          guardados: docs.filter((d) => d.versionId || !d.pedidoA).length,
        });
      })
      .catch((err) => { console.error(err); if (vivo) setC(null); });
    return () => { vivo = false; };
  }, [entidadId, recargar]);

  if (!c) return null;
  const partes: { n: number; texto: string; tono?: 'rojo' | 'azul' }[] = [
    { n: c.atrasados, texto: c.atrasados === 1 ? 'atrasado' : 'atrasados', tono: 'rojo' },
    { n: c.porRevisar, texto: 'por revisar', tono: 'azul' },
    { n: c.esperando, texto: 'esperando' },
    ...(c.porRenovar ? [{ n: c.porRenovar, texto: 'por renovar', tono: 'rojo' as const }] : []),
    { n: c.guardados, texto: c.guardados === 1 ? 'guardado' : 'guardados' },
  ];
  return (
    <section className="admin-section doc-linea-entidad" style={{ margin: 0 }} aria-label="Documentos de esta entidad">
      <strong>Documentos:</strong>
      <span className="doc-linea-cuentas">
        {partes.map((p, i) => (
          <span key={p.texto} className={p.n > 0 && p.tono ? `doc-tono-${p.tono === 'azul' ? 'azul' : 'rojo'}` : undefined}>
            {i > 0 && <span className="doc-linea-sep" aria-hidden>·</span>}<b>{p.n}</b> {p.texto}
          </span>
        ))}
      </span>
      <span className="doc-linea-acciones">
        <button type="button" className="doc-ver-todo" onClick={() => navigate(`/documentos?pestana=documentos&entidad=${entidadId}`)}>Ver en Documentos <ExternalLink size={14} aria-hidden /></button>
        {onNuevo && <button type="button" className="auth-btn btn-compacto" onClick={onNuevo}><Send size={14} /> Pedir documento</button>}
      </span>
    </section>
  );
}
