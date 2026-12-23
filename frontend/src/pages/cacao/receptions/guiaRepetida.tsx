import { useEffect, useRef, useState } from 'react';
import { api } from '../../../services/auth.service';

/**
 * Guía de remisión repetida (ronda 10): un mismo proveedor puede traer la misma guía en dos pesadas, así que el sistema
 * NO bloquea: avisa y pide confirmar. El servidor responde 409 con el aviso listo; esta consulta ligera permite avisar
 * antes, al escribir la guía.
 */
export interface GuiaRepetida {
  repetida: boolean;
  veces: number;
  ultimaFecha: string | null;
  kg: number;
  mensaje: string | null;
}

export const consultarGuiaRepetida = (supplierId: number, guideNumber: string, excludeId?: number): Promise<GuiaRepetida> =>
  api.get('/cacao/receptions/guia-repetida', { params: { supplierId, guideNumber, excludeId } }).then((r) => r.data);

/** ¿El error es el aviso de «guía repetida» del servidor? Devuelve su texto; si es otro error, null. */
export function avisoDeGuiaRepetida(err: any): string | null {
  if (err?.response?.status !== 409) return null;
  // Otros 409 con código propio (p. ej. «valor inusual») no son una guía repetida.
  const codigo = err?.response?.data?.code;
  if (codigo && codigo !== 'GUIA_REPETIDA') return null;
  const m = err?.response?.data?.message;
  return typeof m === 'string' && m.trim() ? m : null;
}

/** Mientras se escribe: consulta (con una pausa) si el proveedor ya tiene esa guía. Devuelve el aviso o null. */
export function useGuiaRepetida(supplierId: string | number | '', guia: string, excluirId?: number, activo = true): GuiaRepetida | null {
  const [info, setInfo] = useState<GuiaRepetida | null>(null);
  useEffect(() => {
    setInfo(null);
    const g = guia.trim();
    const proveedor = Number(supplierId);
    if (!activo || !g || !Number.isInteger(proveedor) || proveedor <= 0) return;
    let vigente = true;
    const t = window.setTimeout(() => {
      consultarGuiaRepetida(proveedor, g, excluirId)
        .then((r) => { if (vigente) setInfo(r.repetida ? r : null); })
        .catch(() => { /* sin respuesta: el servidor igual avisará al guardar */ });
    }, 500);
    return () => { vigente = false; window.clearTimeout(t); };
  }, [supplierId, guia, excluirId, activo]);
  return info;
}

/** El aviso de una guía repetida, sin la pregunta final: sirve de nota bajo el campo. */
export const notaGuiaRepetida = (g: GuiaRepetida) =>
  `${(g.mensaje ?? '').replace(/\s*¿Es otra pesada.*$/, '')} Si es otra pesada, confírmalo al guardar.`;

/**
 * Aviso dentro del formulario (no un diálogo aparte): dice qué guía se repite y deja elegir entre guardar igual
 * («es otra pesada de la misma guía») o revisar. Se trae a la vista solo, porque la persona suele estar abajo, en el botón.
 */
export function AvisoGuiaRepetida({ mensaje, guardando, onConfirmar, onRevisar }: { mensaje: string; guardando?: boolean; onConfirmar: () => void; onRevisar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [mensaje]);
  return (
    <div ref={ref} className="cc-aviso cc-aviso--guia" role="alert">
      <strong>Guía repetida</strong>
      <span style={{ flex: '1 1 100%' }}>{mensaje}</span>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
        <button type="button" className="auth-btn" disabled={guardando} onClick={onConfirmar}>{guardando ? 'Guardando…' : 'Sí, es otra pesada: guardar'}</button>
        <button type="button" className="btn-secondary" disabled={guardando} onClick={onRevisar}>Revisar</button>
      </span>
    </div>
  );
}
