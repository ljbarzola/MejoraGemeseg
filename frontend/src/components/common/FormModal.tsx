import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import ConfirmDialog from './ConfirmDialog';
import ErrorBanner from './ErrorBanner';
import FaltaLista, { type FaltaFormulario } from './FaltaLista';
import { conFechasInvalidas, RegistroFechasContext, useFechasInvalidas } from './fechasInvalidas';

export type { FaltaFormulario };

interface FormModalProps {
  title: string;
  /** Una frase bajo el título que explica para qué sirve lo que se va a guardar. */
  descripcion?: string;
  onClose: () => void;
  /** Se llama al pulsar el botón principal o la tecla Enter dentro de un campo. */
  onSubmit: () => void;
  submitLabel?: string;
  saving?: boolean;
  /** Error ya traducido a un mensaje corto; se muestra arriba y se trae a la vista. */
  error?: string;
  /** Ancho máximo del cuadro en px (por defecto 520). */
  ancho?: number;
  /** Tamaño de UX §30 (`modal-ventas-sm|md|lg`); si se indica, manda sobre `ancho`. */
  tamano?: 'sm' | 'md' | 'lg';
  /**
   * Lo que todavía impide guardar (UX §33): mientras haya algo, el botón principal queda desactivado y al lado
   * se lista «Falta: Cliente, Fecha de salida», cada nombre es un botón que lleva hasta ese campo.
   */
  faltan?: FaltaFormulario[];
  /** Se llama al pulsar un nombre de «Falta: …», justo antes de llevar a la persona al campo (p. ej. para marcarlos en rojo). */
  onIrACampo?: (id: string) => void;
  /** Alinea los campos de una misma fila: etiquetas de una sola línea y filas con `align-items: start` (UX §33). */
  alineado?: boolean;
  /** Solo consulta (p. ej. la ficha abierta desde Contratación Pública): sin botón de guardar y «Cancelar» pasa a «Cerrar». */
  soloLectura?: boolean;
  /** Oculta «Cancelar» (p. ej. en el resultado de algo que ya se guardó: queda solo el botón principal). */
  sinCancelar?: boolean;
  /** Otro texto para «Cancelar» (p. ej. «Volver» en un aviso antes de continuar). */
  cancelarTexto?: string;
  /**
   * «Cancelar» a la izquierda de la barra y las acciones juntas a la derecha (2026-12-30, Leidy: «Cancelar en medio de
   * los dos Descargar no tiene sentido»). Para ventanas con una acción secundaria en `resumen` además del botón principal.
   */
  cancelarALaIzquierda?: boolean;
  /**
   * Si la persona ya escribió o eligió algo, cerrar (Esc, ✕, Cancelar o clic fuera) pregunta «¿Descartar lo que escribiste?»
   * con el diálogo de la app. Es opt-in: las demás pantallas se comportan como siempre (Contabilidad lo activa en todas sus ventanas).
   */
  avisarAlDescartar?: boolean;
  /**
   * Hay datos escritos que se perderían (lo decide la pantalla, 2026-12-22): igual que `avisarAlDescartar`, pero la pantalla indica
   * cuándo hay cambios. Con cualquiera de las dos, esta ventana pregunta ella misma y se excluye del aviso global
   * (`cierreDeModales`, `data-sin-esc`) para no preguntar dos veces. Sin ninguna, el aviso global se encarga.
   */
  conCambios?: boolean;
  /** Clase extra del cuadro (p. ej. `cc-modal` de Cacao, que compacta los campos). */
  className?: string;
  /** Resultado calculado que debe verse siempre (peso neto, total): va fijo en la barra de abajo, a la izquierda de los botones. */
  resumen?: ReactNode;
  children: ReactNode;
}

/**
 * Ventana para CREAR o EDITAR un registro sin salir de la lista (2026-10-28): antes cada pantalla de
 * Cacao abría un formulario suelto encima de la tabla, que empujaba el listado hacia abajo y dejaba
 * el error fuera de pantalla. Aquí el foco cae en el primer campo, Enter guarda, Escape cierra y el
 * error aparece dentro de la ventana. Los campos van dentro como `.form-group` / `.form-row`.
 */
export default function FormModal({
  title, descripcion, onClose, onSubmit, submitLabel = 'Guardar', saving = false, error = '', ancho = 520, tamano, faltan = [], onIrACampo, alineado = false, soloLectura = false, sinCancelar = false, cancelarTexto, cancelarALaIzquierda = false, avisarAlDescartar = false, conCambios = false, className, resumen, children,
}: FormModalProps) {
  const titleId = useId();
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const superficieRef = useRef<HTMLDivElement>(null);
  const preguntaPropia = avisarAlDescartar || conCambios;
  // «Sucio» = la persona tocó algo (el evento `input` sube desde campos, casillas y listas propias). Solo se mira si el modal lo pide.
  const [sucio, setSucio] = useState(false);
  const [descartando, setDescartando] = useState(false);
  // Fechas imposibles o a medias dentro de esta ventana: desactivan el botón principal como cualquier otro «Revisar: …».
  const fechas = useFechasInvalidas();
  const pendientes = conFechasInvalidas(faltan, fechas.malas);
  const pedirCierre = () => {
    if (saving) return;
    if (((avisarAlDescartar && sucio) || conCambios) && !soloLectura) setDescartando(true);
    else onClose();
  };

  // El primer campo editable recibe el foco para poder escribir de inmediato.
  useEffect(() => {
    cuerpoRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])')?.focus();
  }, []);

  const cierreRef = useRef(pedirCierre);
  cierreRef.current = pedirCierre;
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (descartando) { setDescartando(false); return; }
      // Con otra ventana abierta encima (p. ej. «Crear cliente» sobre el viaje) Escape solo actúa en la de arriba.
      const ventanas = document.querySelectorAll('.modal-overlay');
      const ultima = ventanas[ventanas.length - 1];
      if (ultima && !(superficieRef.current === ultima)) return;
      cierreRef.current();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [descartando]);

  const alEnviar = (e: FormEvent) => {
    e.preventDefault();
    if (!saving && pendientes.length === 0) onSubmit();
  };

  return (
    <>
    <div className="modal-overlay" ref={superficieRef} data-sin-esc={preguntaPropia ? '' : undefined} onClick={pedirCierre}>
      <div className={`${tamano ? `modal modal-ventas-${tamano}` : 'modal'}${className ? ` ${className}` : ''}`} style={tamano ? undefined : { maxWidth: ancho }} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={alEnviar} noValidate onInput={avisarAlDescartar ? () => setSucio(true) : undefined}>
          <div className="modal-header">
            <h3 id={titleId}>{title}</h3>
            <button type="button" className="modal-close" onClick={pedirCierre} disabled={saving} aria-label="Cerrar">✕</button>
          </div>
          <div className={alineado ? 'modal-body form-alineado' : 'modal-body'} ref={cuerpoRef}>
            {descripcion && <p style={{ margin: 0, color: '#718096', fontSize: '13px' }}>{descripcion}</p>}
            <ErrorBanner mensaje={error} />
            <RegistroFechasContext.Provider value={fechas.registrar}>{children}</RegistroFechasContext.Provider>
          </div>
          <div className="modal-actions">
            {cancelarALaIzquierda && !sinCancelar && (
              <button type="button" className="btn-secondary" onClick={pedirCierre} disabled={saving} style={{ marginRight: 'auto' }}>{cancelarTexto ?? (soloLectura ? 'Cerrar' : 'Cancelar')}</button>
            )}
            {resumen && <div className="form-modal-resumen" style={cancelarALaIzquierda ? { marginRight: 0 } : undefined}>{resumen}</div>}
            <FaltaLista faltan={pendientes} onIrACampo={onIrACampo} />
            {!sinCancelar && !cancelarALaIzquierda && <button type="button" className="btn-secondary" onClick={pedirCierre} disabled={saving}>{cancelarTexto ?? (soloLectura ? 'Cerrar' : 'Cancelar')}</button>}
            {!soloLectura && <button type="submit" className="auth-btn" disabled={saving || pendientes.length > 0}>{saving ? 'Guardando…' : submitLabel}</button>}
          </div>
        </form>
      </div>
    </div>
    {descartando && (
      <ConfirmDialog
        title="¿Descartar lo que escribiste?"
        message="Si cierras ahora, se pierde lo que llevas escrito en esta ventana."
        confirmLabel="Descartar" cancelLabel="Seguir escribiendo" danger
        onConfirm={() => { setDescartando(false); onClose(); }}
        onCancel={() => setDescartando(false)}
      />
    )}
    </>
  );
}
