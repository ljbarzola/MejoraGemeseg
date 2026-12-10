import type { ReactNode } from 'react';
import type { DetalleLecturaDrive, TipoProblemaCarpeta } from '../../../services/padron.service';
import { ORDEN_PROBLEMAS, PROBLEMAS, TEXTO_AMBIGUAS, TEXTO_HUERFANAS } from './LecturaDriveTextos';

const gris = '#718096';

function Grupo({ titulo, explicacion, cantidad, children, tono = 'ambar' }: { titulo: string; explicacion: string; cantidad: number; children: ReactNode; tono?: 'ambar' | 'rojo' }) {
  const colores = tono === 'rojo' ? { fondo: '#fed7d7', texto: '#9b2c2c' } : { fondo: '#feebc8', texto: '#975a16' };
  return (
    <details open style={{ border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff' }}>
      <summary style={{ cursor: 'pointer', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontWeight: 700, fontSize: '0.88rem', color: 'var(--azul-oscuro)' }}>
        <span>{titulo}</span>
        <span className="status-badge" style={{ background: colores.fondo, color: colores.texto }}>{cantidad}</span>
      </summary>
      <div style={{ padding: '0 14px 12px' }}>
        <p style={{ margin: '0 0 8px', fontSize: '0.8rem', color: gris, lineHeight: 1.4 }}>{explicacion}</p>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.82rem', color: '#4a5568', display: 'flex', flexDirection: 'column', gap: 6 }}>{children}</ul>
      </div>
    </details>
  );
}

const entidad = (e?: string | null) => (e ? ` (${e})` : '');

/** Lo que está mal, agrupado por tipo. Los grupos sin casos no se dibujan. */
export default function LecturaDriveInconsistencias({ detalle }: { detalle: DetalleLecturaDrive }) {
  const porTipo = new Map<TipoProblemaCarpeta, { nombre: string; carpeta: string; detalle: string }[]>();
  for (const f of detalle.conCarpeta) {
    for (const p of f.problemas) {
      const lista = porTipo.get(p.tipo) ?? [];
      lista.push({ nombre: f.nombre, carpeta: f.carpeta, detalle: p.detalle });
      porTipo.set(p.tipo, lista);
    }
  }

  const grupos: ReactNode[] = [];
  for (const tipo of ORDEN_PROBLEMAS) {
    const lista = porTipo.get(tipo) ?? [];
    const extra = tipo === 'SIN_ACCESO' ? detalle.sinAcceso : [];
    const cantidad = lista.length + extra.length;
    if (cantidad === 0) continue;
    grupos.push(
      <Grupo key={tipo} titulo={PROBLEMAS[tipo].titulo} explicacion={PROBLEMAS[tipo].explicacion} cantidad={cantidad} tono={tipo === 'ENTIDAD_DISTINTA' || tipo === 'CEDULA_DISTINTA' || tipo === 'SIN_ACCESO' ? 'rojo' : 'ambar'}>
        {lista.map((x, i) => (
          <li key={`${x.nombre}-${i}`}><strong>{x.nombre}</strong>{x.carpeta && x.carpeta !== x.nombre ? <span style={{ color: gris }}> · carpeta «{x.carpeta}»</span> : null}<br />{x.detalle}</li>
        ))}
        {extra.map((x) => (
          <li key={x.carpetaId}><strong>{x.carpeta}</strong>{entidad(x.entidadCarpeta)}<br />{x.motivo}</li>
        ))}
      </Grupo>,
    );
  }

  if (detalle.duplicadas.length > 0) {
    grupos.push(
      <Grupo key="dup" titulo={PROBLEMAS.DUPLICADA.titulo} explicacion={PROBLEMAS.DUPLICADA.explicacion} cantidad={detalle.duplicadas.length} tono="rojo">
        {detalle.duplicadas.map((g) => (
          <li key={g.clave}>
            <strong>{g.nombre}</strong> · {g.carpetas.length} carpetas
            <ul style={{ margin: '2px 0 0', paddingLeft: 16, color: gris }}>
              {g.carpetas.map((c) => <li key={c.carpetaId}>«{c.carpeta}»{c.entidadCarpeta ? ` en ${c.entidadCarpeta}` : ' (sin entidad)'}</li>)}
            </ul>
          </li>
        ))}
      </Grupo>,
    );
  }

  if (detalle.huerfanas.length > 0) {
    grupos.push(
      <Grupo key="huerf" titulo={TEXTO_HUERFANAS.titulo} explicacion={TEXTO_HUERFANAS.explicacion} cantidad={detalle.huerfanas.length}>
        {detalle.huerfanas.map((h) => <li key={h.carpetaId}><strong>{h.carpeta}</strong>{h.entidadCarpeta ? <span style={{ color: gris }}> · {h.entidadCarpeta}</span> : <span style={{ color: gris }}> · sin entidad</span>}</li>)}
      </Grupo>,
    );
  }

  if (detalle.ambiguas.length > 0) {
    grupos.push(
      <Grupo key="ambig" titulo={TEXTO_AMBIGUAS.titulo} explicacion={TEXTO_AMBIGUAS.explicacion} cantidad={detalle.ambiguas.length}>
        {detalle.ambiguas.map((a) => <li key={a.carpetaId}><strong>{a.carpeta}</strong>{entidad(a.entidadCarpeta)}<br />Podría ser de: {a.personas.join(', ')}</li>)}
      </Grupo>,
    );
  }

  if (grupos.length === 0) {
    return <p style={{ margin: 0, fontSize: '0.88rem', color: '#276749' }}>Todo en orden: no hay inconsistencias en esta lectura.</p>;
  }
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{grupos}</div>;
}
