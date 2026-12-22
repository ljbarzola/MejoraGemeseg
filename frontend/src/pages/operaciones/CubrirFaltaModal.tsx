import { useMemo, useState } from 'react';
import { Search, UserX, Users } from 'lucide-react';
import type { GuardiaDelDia, PuestoDelDia } from '../../types/bitacoras';
import { normalizar } from '../../utils/columnFilters';
import { useDescartarCambios } from '../../hooks/useDescartarCambios';

export interface FilaFalta {
  puesto: PuestoDelDia;
  guardia: GuardiaDelDia;
}

/**
 * «Cubrir una falta» (2026-12-22): el camino visible para quien no sabe en qué fila buscar. Lista primero las faltas que siguen
 * sin reemplazo (un clic en «Buscar reemplazo» abre quién está libre) y, escribiendo un nombre o un puesto, permite registrar que
 * otra persona no llegó. Las acciones son las mismas de las filas de «Hoy»: aquí solo se llega más rápido.
 */
export default function CubrirFaltaModal({
  fecha,
  puestos,
  yaLlego,
  onBuscarReemplazo,
  onCambiarReemplazo,
  onRegistrar,
  onClose,
}: {
  fecha: string;
  puestos: PuestoDelDia[];
  /** true si el guardia ya marcó su llegada en la app (entonces no se le registra una falta). */
  yaLlego: (g: GuardiaDelDia) => boolean;
  onBuscarReemplazo: (f: FilaFalta) => void;
  onCambiarReemplazo: (f: FilaFalta) => void;
  onRegistrar: (f: FilaFalta) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  // Esc, la X y el clic fuera cierran igual que «Cerrar»; si ya escribiste una búsqueda, antes pregunta.
  const { cerrar, dialogo } = useDescartarCambios({ q }, onClose);

  const todas = useMemo(() => {
    const lista: FilaFalta[] = [];
    for (const p of puestos) {
      if (p.cobertura === 'SIN_HORARIO') continue;
      for (const g of p.trabajando) lista.push({ puesto: p, guardia: g });
    }
    return lista;
  }, [puestos]);

  const sinReemplazo = todas.filter((f) => f.guardia.ausencia && f.guardia.ausencia.estado !== 'CUBIERTA');
  // Puestos «Falta cobertura» donde nadie faltó: el horario programó menos guardias de los que pide el contrato (no hay a quién cubrir).
  const pocosGuardias = puestos.filter((p) => p.cobertura === 'SIN_CUBRIR' && p.ausentesSinCubrir === 0);
  const conReemplazo = todas.filter((f) => f.guardia.ausencia?.estado === 'CUBIERTA');
  const t = normalizar(q.trim());
  const candidatas = t.length < 2
    ? []
    : todas
        .filter((f) => !f.guardia.ausencia && !yaLlego(f.guardia))
        .filter((f) => normalizar(`${f.guardia.nombre} ${f.puesto.puestoNombre} ${f.puesto.entidadNombre}`).includes(t))
        .slice(0, 12);

  const fila = (f: FilaFalta, accion: React.ReactNode, detalle?: React.ReactNode) => (
    <li key={`${f.puesto.puestoId}-${f.guardia.cedula}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #edf2f7' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{f.guardia.nombre}</div>
        <div style={{ fontSize: '0.76rem', color: '#718096' }}>{f.puesto.entidadNombre} · {f.puesto.puestoNombre}{detalle ? ` · ${detalle}` : ''}</div>
      </div>
      {accion}
    </li>
  );

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={cerrar}>
      <div className="modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()} data-testid="cubrir-falta-modal">
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Users size={18} aria-hidden /> Cubrir una falta</h3>
        </div>
        <div className="modal-body">
          <p style={{ margin: '0 0 12px', fontSize: '0.86rem', color: '#4a5568' }}>
            Elige a quién hay que cubrir ({fecha.split('-').reverse().join('/')}). Te mostramos quién está libre para ese turno y tú decides quién va.
          </p>

          <h4 style={{ margin: '0 0 4px', fontSize: '0.86rem' }}>Faltas sin reemplazo ({sinReemplazo.length})</h4>
          {sinReemplazo.length === 0 ? (
            <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: '#276749' }}>No hay faltas pendientes de cubrir.</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: '0 0 12px', padding: 0 }}>
              {sinReemplazo.map((f) => fila(f, <button type="button" className="auth-btn" style={{ padding: '6px 12px', fontSize: '0.8rem' }} onClick={() => onBuscarReemplazo(f)}>Buscar reemplazo</button>, f.guardia.ausencia ? 'No llegó' : undefined))}
            </ul>
          )}

          {pocosGuardias.length > 0 && (
            <>
              <h4 style={{ margin: '0 0 4px', fontSize: '0.86rem' }}>Puestos con menos guardias de los que pide el contrato ({pocosGuardias.length})</h4>
              <p style={{ margin: '0 0 12px', fontSize: '0.8rem', color: '#718096' }}>
                Aquí nadie faltó, así que no hay a quién cubrir: el horario programó menos guardias de los necesarios. Se arregla en el Horario del contrato.
                {' '}{pocosGuardias.slice(0, 5).map((p) => `${p.puestoNombre} (${p.entidadNombre})`).join(' · ')}{pocosGuardias.length > 5 ? ` y ${pocosGuardias.length - 5} más` : ''}.
              </p>
            </>
          )}

          {conReemplazo.length > 0 && (
            <>
              <h4 style={{ margin: '0 0 4px', fontSize: '0.86rem' }}>Ya tienen reemplazo ({conReemplazo.length})</h4>
              <ul style={{ listStyle: 'none', margin: '0 0 12px', padding: 0 }}>
                {conReemplazo.map((f) => fila(f, <button type="button" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.8rem' }} onClick={() => onCambiarReemplazo(f)}>Cambiar quién cubre</button>, `lo cubre ${f.guardia.ausencia?.reemplazoNombre ?? ''}`))}
              </ul>
            </>
          )}

          <h4 style={{ margin: '0 0 6px', fontSize: '0.86rem' }}>Otra persona no llegó</h4>
          <div style={{ position: 'relative', marginBottom: 6 }}>
            <Search size={14} aria-hidden style={{ position: 'absolute', left: 10, top: 11, color: '#94a3b8' }} />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Escribe el nombre del guardia o el puesto"
              aria-label="Buscar al guardia que no llegó"
              autoComplete="off"
              style={{ width: '100%', paddingLeft: 30 }}
            />
          </div>
          {t.length >= 2 && candidatas.length === 0 && <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>Nadie coincide (o ya marcó su llegada, o ya tiene la falta registrada).</p>}
          {candidatas.length > 0 && (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {candidatas.map((f) => fila(f, <button type="button" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: 5 }} onClick={() => onRegistrar(f)}><UserX size={13} aria-hidden />No llegó</button>, f.guardia.codigo))}
            </ul>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={cerrar}>Cerrar</button>
        </div>
        {dialogo}
      </div>
    </div>
  );
}
