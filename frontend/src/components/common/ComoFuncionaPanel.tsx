import { useState } from 'react';
import { X, ArrowDown, HelpCircle } from 'lucide-react';

/**
 * Ventana «Cómo funciona» COMÚN a todos los módulos (2026-12-11). Cada módulo solo escribe su contenido
 * (`AyudaContenido`): quién lo hace, de 4 a 7 pasos «pantalla → acción → resultado» y, si hace falta, una
 * línea de «También». Todas las ventanas muestran además el flujo acordado entre módulos y, al final, cómo
 * reportar un error o una mejora. Mantener los textos cortos: la ayuda se lee de un vistazo, no se estudia.
 */

export interface PasoAyuda {
  /** Pantallas del módulo desde las que este paso se marca con «Estás aquí». */
  claves?: string[];
  /** Nombre de la pantalla, tal como aparece en el menú. */
  pantalla: string;
  /** Dónde está en el menú (opcional), p. ej. «Operaciones → Horarios». */
  menu?: string;
  /** Qué hace la persona en esa pantalla. */
  accion: string;
  /** Qué queda o qué pasa después. */
  resultado: string;
}

export interface AyudaContenido {
  titulo: string;
  /** Módulo que se marca en el recuadro de trabajo en conjunto. */
  modulo: 'RRHH' | 'CP' | 'OPERACIONES' | 'CUSTODIAS' | 'CONTABILIDAD';
  /** Línea «Quién lo hace». */
  quien: string;
  /** De 4 a 7 pasos. */
  pasos: PasoAyuda[];
  /** Una línea extra para lo que no es un paso (se ajusta una vez, módulos aparte…). */
  tambien?: { claves?: string[]; texto: string };
}

const FLUJO: { modulo: AyudaContenido['modulo']; nombre: string; texto: string }[] = [
  { modulo: 'RRHH', nombre: 'Recursos Humanos', texto: 'registra a las personas. El listado es único y lo comparten Operaciones y Custodias.' },
  { modulo: 'CP', nombre: 'Contratación Pública', texto: 'gestiona las entidades, los contratos y los puestos que cada contrato requiere.' },
  { modulo: 'OPERACIONES', nombre: 'Operaciones', texto: 'hace los horarios y asigna los guardias a cada puesto.' },
];

const NARANJA = 'var(--naranja, #dd6b20)';

function Panel({ contenido, actual, onClose }: { contenido: AyudaContenido; actual?: string; onClose: () => void }) {
  const estaAqui = (claves?: string[]) => !!actual && !!claves && claves.includes(actual);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md rrhh-help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{contenido.titulo}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body rrhh-help-body">
          <p className="rrhh-help-intro" style={{ marginBottom: 12 }}>
            <strong>Quién lo hace:</strong> {contenido.quien}
          </p>

          <div style={{ border: '1px solid var(--gris-claro)', background: '#f7f9fc', borderRadius: 10, padding: '10px 14px', marginBottom: 16 }}>
            <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--azul-oscuro)', marginBottom: 6 }}>Es un trabajo en conjunto</div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.83rem', lineHeight: 1.5, color: '#4a5568' }}>
              {FLUJO.map((f) => (
                <li key={f.modulo}>
                  <strong style={f.modulo === contenido.modulo ? { color: 'var(--azul-oscuro)' } : undefined}>{f.nombre}</strong> {f.texto}
                  {f.modulo === contenido.modulo && <span style={{ marginLeft: 6, fontWeight: 600, color: NARANJA }}>· Este módulo</span>}
                </li>
              ))}
            </ul>
          </div>

          <div className="rrhh-help-timeline">
            {contenido.pasos.map((p, i) => (
              <div className="rrhh-help-timeline-step" key={p.pantalla}>
                <div className="rrhh-help-item open">
                  <div className="rrhh-help-item-header" style={{ cursor: 'default', flexWrap: 'wrap' }}>
                    <span className="rrhh-help-item-title">
                      {i + 1}. {p.pantalla}
                      {estaAqui(p.claves) && <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 600, color: NARANJA }}>· Estás aquí</span>}
                    </span>
                    {p.menu && <span style={{ fontSize: '0.75rem', color: '#718096' }}>{p.menu}</span>}
                  </div>
                  <div className="rrhh-help-item-body" style={{ maxHeight: 'none' }}>
                    <div className="rrhh-help-item-body-inner">
                      <p><strong>Qué haces:</strong> {p.accion}</p>
                      <p><strong>Qué queda:</strong> {p.resultado}</p>
                    </div>
                  </div>
                </div>
                {i < contenido.pasos.length - 1 && (
                  <div className="rrhh-help-connector" aria-hidden="true">
                    <ArrowDown size={16} />
                  </div>
                )}
              </div>
            ))}
          </div>

          {contenido.tambien && (
            <p className="rrhh-help-intro" style={{ marginTop: 14, marginBottom: 0 }}>
              <strong>También:</strong> {contenido.tambien.texto}
              {estaAqui(contenido.tambien.claves) && <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 600, color: NARANJA }}>· Estás aquí</span>}
            </p>
          )}

          <p className="rrhh-help-intro" style={{ marginTop: 14, marginBottom: 0, paddingTop: 12, borderTop: '1px solid var(--gris-claro)' }}>
            ¿Algo no funciona o se puede mejorar? Cuéntalo con el botón de la llave, abajo a la derecha de cualquier pantalla («Reportar a Sistemas»).
          </p>
        </div>

        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Solo la ventana (para quien abre la ayuda con su propio botón, como la de Recursos Humanos). */
export function ComoFuncionaVentana({ contenido, actual, onClose }: { contenido: AyudaContenido; actual?: string; onClose: () => void }) {
  return <Panel contenido={contenido} actual={actual} onClose={onClose} />;
}

/** Botón «Cómo funciona» + ventana. Va dentro de `.header-actions`, siempre el primero. */
export default function ComoFuncionaBoton({ contenido, actual, descripcion }: { contenido: AyudaContenido; actual?: string; descripcion: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn-secondary btn-como-funciona"
        onClick={() => setAbierto(true)}
        title={descripcion}
        aria-label="Cómo funciona"
        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
      >
        <HelpCircle size={15} /> <span className="btn-como-funciona-txt">Cómo funciona</span>
      </button>
      {abierto && <Panel contenido={contenido} actual={actual} onClose={() => setAbierto(false)} />}
    </>
  );
}
