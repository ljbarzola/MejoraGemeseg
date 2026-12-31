import { useEffect, useRef, type RefObject } from 'react';
import type { EstadoCuenta, EstadoEvento, EventoCentral, FuncionCodigo, TipoCatalogo, TipoEquipo } from '../types/central';

export const PRIORIDADES = [1, 2, 3, 4];
export const ETIQUETA_PRIORIDAD: Record<number, string> = { 1: 'Urgente', 2: 'Alta', 3: 'Media', 4: 'Baja' };
export const COLOR_PRIORIDAD: Record<number, { color: string; fondo: string }> = {
  1: { color: '#ffffff', fondo: '#c53030' },
  2: { color: '#9c4221', fondo: '#feebc8' },
  3: { color: '#744210', fondo: '#fefcbf' },
  4: { color: '#2c5282', fondo: '#ebf4ff' },
};
export const ETIQUETA_ESTADO: Record<EstadoEvento, string> = {
  PENDIENTE: 'Sin tomar', EN_ATENCION: 'En atención', EN_ESPERA: 'En espera', CERRADO: 'Cerrado',
};
export const COLOR_ESTADO: Record<EstadoEvento, { color: string; fondo: string }> = {
  PENDIENTE: { color: '#9b2c2c', fondo: '#fed7d7' },
  EN_ATENCION: { color: '#2c5282', fondo: '#bee3f8' },
  EN_ESPERA: { color: '#744210', fondo: '#fefcbf' },
  CERRADO: { color: '#276749', fondo: '#c6f6d5' },
};
/** Las bandejas de la consola de SoftGuard, en su orden. «Lista» es todo lo abierto. */
export type Bandeja = 'pendientes' | 'mios' | 'espera' | 'espera-mia' | 'otros' | 'lista';
export const BANDEJAS: { key: Bandeja; label: string; vacio: string; incluye: (e: EventoCentral, yo?: number) => boolean }[] = [
  { key: 'pendientes', label: 'Pendientes', vacio: 'No hay eventos sin tomar.', incluye: (e) => e.estado === 'PENDIENTE' },
  { key: 'mios', label: 'Mis eventos', vacio: 'No estás atendiendo ningún evento. Toma uno en «Pendientes».', incluye: (e, yo) => e.estado === 'EN_ATENCION' && e.operadorId === yo },
  { key: 'espera', label: 'En espera', vacio: 'No hay eventos en espera.', incluye: (e) => e.estado === 'EN_ESPERA' },
  { key: 'espera-mia', label: 'En espera propios', vacio: 'No tienes eventos en espera.', incluye: (e, yo) => e.estado === 'EN_ESPERA' && e.operadorId === yo },
  { key: 'otros', label: 'Otros operadores', vacio: 'Nadie más está atendiendo eventos.', incluye: (e, yo) => e.estado !== 'PENDIENTE' && e.operadorId !== yo },
  { key: 'lista', label: 'Lista', vacio: 'La bandeja está vacía: no hay nada por atender.', incluye: () => true },
];
export type CriterioGrupo = '' | 'evento' | 'prioridad' | 'cuenta';
/** A qué grupo pertenece un evento (undefined = sin agrupar). */
export function grupoDe(criterio: CriterioGrupo): ((e: EventoCentral) => { clave: string; etiqueta: string }) | undefined {
  if (criterio === 'evento') return (e) => ({ clave: e.titulo, etiqueta: e.titulo });
  if (criterio === 'prioridad') return (e) => ({ clave: String(e.prioridad), etiqueta: `Prioridad ${ETIQUETA_PRIORIDAD[e.prioridad].toLowerCase()}` });
  if (criterio === 'cuenta') return (e) => ({ clave: e.cuentaNumero.toUpperCase(), etiqueta: `${e.cuentaNumero} · ${e.cuentaNombre ?? 'Sin registrar'}` });
  return undefined;
}
export const ORDEN_ESTADO: EstadoEvento[] = ['PENDIENTE', 'EN_ATENCION', 'EN_ESPERA', 'CERRADO'];
export const ETIQUETA_CUENTA: Record<EstadoCuenta, string> = { ACTIVA: 'Activa', PRUEBA: 'En prueba', BAJA: 'De baja' };
export const ETIQUETA_FUNCION: Record<FuncionCodigo, string> = {
  NORMAL: 'Alarma o aviso', APERTURA: 'Apertura', CIERRE: 'Cierre', PRUEBA: 'Señal de prueba',
};
export const ETIQUETA_CATALOGO: Record<TipoCatalogo, string> = {
  RESOLUCION: 'Resoluciones', CATEGORIA: 'Categorizaciones', RESULTADO_LLAMADA: 'Resultados de llamada',
};
export const TIPOS_EQUIPO: TipoEquipo[] = ['PANEL', 'CAMARA', 'SENSOR', 'GPS', 'BOTON', 'OTRO'];
export const ETIQUETA_EQUIPO: Record<TipoEquipo, string> = {
  PANEL: 'Panel', CAMARA: 'Cámara', SENSOR: 'Sensor', GPS: 'GPS', BOTON: 'Botón de pánico', OTRO: 'Otro',
};
/** Igual que `ENLACE_CAMARA` del servidor: http(s) y sin credenciales. Vacío = sin enlace. */
export const enlaceCamaraValido = (t?: string) => !t?.trim()
  || /^(?!.*[?&#](?:user(?:name)?|usuario|pass(?:word)?|pwd|clave)=)https?:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/i.test(t.trim());
/** Día de una columna DATE («2027-05-23…»), sin correrlo por la zona horaria. */
export const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/** «hace 3 min», «hace 2 h 5 min», «hace 3 días». */
export function antiguedad(iso: string, ahoraMs: number): string {
  const min = Math.max(0, Math.floor((ahoraMs - Date.parse(iso)) / 60_000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  if (min < 1440) return `hace ${Math.floor(min / 60)} h ${min % 60} min`;
  const d = Math.floor(min / 1440);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

/** Duración promedio: «45 s», «3 min 20 s», «1 h 10 min». */
export function duracion(segundos: number | null): string {
  if (segundos === null) return '—';
  if (segundos < 60) return `${segundos} s`;
  if (segundos < 3600) return `${Math.floor(segundos / 60)} min ${segundos % 60} s`;
  return `${Math.floor(segundos / 3600)} h ${Math.floor((segundos % 3600) / 60)} min`;
}

// --- Foco de las ventanas de la Central (ficha y alarma emergente) ---

const ENFOCABLES = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const pilaDeFoco: symbol[] = [];
/** Lo último que se usó fuera de una ventana: un botón que se deshabilita mientras trabaja pierde el foco. */
let ultimoUsado: HTMLElement | null = null;

if (typeof document !== 'undefined') {
  const anotar = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(ENFOCABLES);
    if (el && !el.closest('.modal-overlay, .central-alarma-capa')) ultimoUsado = el;
  };
  document.addEventListener('pointerdown', anotar, true);
  document.addEventListener('keydown', anotar, true);
}

/**
 * El foco entra en la ventana (`[data-foco]`), Tab no sale al fondo y al cerrar vuelve a donde estaba. Si hay varias,
 * manda la última abierta; dentro de `ref`, la última `.modal-overlay` (los diálogos abiertos encima de la ficha).
 * `onEscape` devuelve true si se ocupó de la tecla y nadie más debe verla.
 */
export function useFocoAtrapado(ref: RefObject<HTMLElement | null>, activo: boolean, onEscape: (hayDialogoEncima: boolean) => boolean) {
  const escape = useRef(onEscape);
  useEffect(() => { escape.current = onEscape; });

  useEffect(() => {
    const raiz = ref.current;
    if (!activo || !raiz) return;
    const yo = Symbol('foco');
    pilaDeFoco.push(yo);
    const actual = document.activeElement as HTMLElement | null;
    const origen = actual && actual !== document.body ? actual : ultimoUsado;
    raiz.querySelector<HTMLElement>('[data-foco]')?.focus({ preventScroll: true });

    const alTeclear = (e: KeyboardEvent) => {
      if (pilaDeFoco[pilaDeFoco.length - 1] !== yo) return;
      const capas = raiz.querySelectorAll<HTMLElement>('.modal-overlay');
      if (e.key === 'Escape') {
        if (escape.current(capas.length > 1)) e.stopPropagation();
        return;
      }
      if (e.key !== 'Tab') return;
      const tope = capas.length ? capas[capas.length - 1] : raiz;
      const lista = [...tope.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((el) => el.getClientRects().length > 0);
      const i = lista.indexOf(document.activeElement as HTMLElement);
      if (i === -1 || (e.shiftKey ? i === 0 : i === lista.length - 1)) {
        e.preventDefault();
        lista[e.shiftKey ? lista.length - 1 : 0]?.focus();
      }
    };
    // En captura: se mira qué hay abierto ANTES de que un diálogo de encima se cierre con la misma tecla.
    window.addEventListener('keydown', alTeclear, true);
    return () => {
      window.removeEventListener('keydown', alTeclear, true);
      pilaDeFoco.splice(pilaDeFoco.indexOf(yo), 1);
      if (origen?.isConnected) origen.focus({ preventScroll: true });
    };
  }, [ref, activo]);
}
