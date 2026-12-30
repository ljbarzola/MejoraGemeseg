import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ConfirmDialog from '../common/ConfirmDialog';
import { Plus, Trash2 } from 'lucide-react';
import {
  buscarClientesCustodia, createCustodia, getCamposCustodia, getCustodia, getPinesCustodia,
  getConfigCustodias, getNumeracionGuias, getRutasCustodia, updateCustodia,
} from '../../services/custodia.service';
import EmpleadoSelect from './EmpleadoSelect';
import ClienteSelect, { mensajeDeError } from './ClienteSelect';
import CampoInput from './CampoInput';
import SellosDelContenedor, { type SelloFila } from './SellosDelContenedor';
import { nuevoUuid } from '../../utils/colaCampo';
import AvisoCampo from './AvisoCampo';
import { INTERVALOS_MARCACION_SUGERIDOS } from '../../types/custodiaSeguimiento';
import DateInput from '../common/DateInput';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import {
  MAX_CONTENEDORES, MAX_GUIA_CLIENTE, MAX_HACIENDAS, MAX_SELLOS, TIPOS_SELLO_DEFECTO, etiquetaMomento,
  type CampoGuia, type ConfigCustodias, type ContactoCliente, type EtiquetaCampo, type GuiaCustodia, type MomentoFirma,
  type RefCustodio, type RutaCustodia, type ValorCampo,
} from '../../types/custodiaGuia';
import type { PinCustodio, RolCustodio } from '../../types/custodiaCampo';
import { cedulaMostrable } from '../../utils/postulacionValidacion';
import { irAlCampo } from '../../utils/irAlCampo';
import { firmaConfigurada, fraseFirma, textoFirmaConfigurada } from '../../utils/firmaEfectiva';
import { avisoCedula, avisoContenedor, avisoPlaca, avisoTelefono } from '../../utils/validacionDatos';
import { borrarBorradorLocal, claveBorrador, guardarBorradorLocal, leerBorradorLocal } from '../../utils/borradorFormulario';
import { usadosDeTipo } from '../../utils/listasDelViaje';
import Selector from '../common/Selector';
import HoraInput from '../common/HoraInput';
import '../../styles/custodiaForm.css';
import SalidaViaje from './direcciones/SalidaViaje';
import type { PuntoSalida } from '../../services/custodiaDirecciones.service';

interface Persona { nombre: string; cedula: string }

interface ContenedorForm {
  numero: string;
  choferNombre: string;
  choferCedula: string;
  placaCabezal: string;
  guia: string;
  lote: string;
  cabinaCustodio: RefCustodio | '';
  cabinaPlaca: string;
  cabinaTipo: string;
  campos: Record<string, ValorCampo>;
  /** Los sellos de este contenedor (cualquier cantidad, de varios tipos; el número es opcional). */
  sellos: SelloFila[];
  /** Sello del formato anterior: pasa a la lista de sellos cuando se cargan los datos. */
  selloLegacy?: string;
}

interface HaciendaForm {
  nombre: string;
  guia: string;
  sacos: string;
  campos: Record<string, ValorCampo>;
}

interface FormState {
  tipoCustodia: string;
  /** N.º de guía o pedido del propio cliente (opcional), aparte del número automático. */
  numeroGuiaCliente: string;
  clienteId: number | null;
  clienteNombre: string;
  contactoNombre: string;
  contactoTelefono: string;
  /** Ya no se pide ni se muestra (la custodia es del chofer custodio): solo se conserva lo guardado en viajes anteriores. */
  supervisor: string;
  rutaId: number | null;
  patrulla: string;
  placa: string;
  fechaSalida: string;
  horaSalida: string;
  ciudadSalida: string;
  direccionSalida: string;
  fechaLlegada: string;
  horaLlegada: string;
  ciudadLlegada: string;
  direccionLlegada: string;
  chofer: Persona;
  /** Entre 2 y 4 custodios; el primero es el «Custodio 1». */
  custodios: Persona[];
  contenedores: ContenedorForm[];
  /** Sellos del viaje que no van en un contenedor en particular (los anota el custodio); se conservan tal cual. */
  sellosViaje: SelloFila[];
  furgonPlaca: string;
  furgonChoferNombre: string;
  furgonChoferCedula: string;
  haciendas: HaciendaForm[];
  camposGenerales: Record<string, ValorCampo>;
  firmaMomento: '' | MomentoFirma;
  observaciones: string;
  /** Quién del viaje va a cargo: chofer o uno de los custodios. */
  custodioACargo: '' | RolCustodio;
  /** «Marcar cada» (Fase C): '' = el intervalo configurado en la empresa; un número de la lista; o 'otro' (se escribe en `intervaloOtro`). */
  intervaloSel: string;
  intervaloOtro: string;
  /** Punto del mapa de la salida; sin definir = no se ha cambiado. */
  salidaPunto?: PuntoSalida;
}

const REFS: RefCustodio[] = ['custodio1', 'custodio2', 'custodio3', 'custodio4'];

const contenedorVacio = (): ContenedorForm => ({
  numero: '', choferNombre: '', choferCedula: '', placaCabezal: '', guia: '', lote: '',
  cabinaCustodio: '', cabinaPlaca: '', cabinaTipo: '', campos: {}, sellos: [],
});
const haciendaVacia = (): HaciendaForm => ({ nombre: '', guia: '', sacos: '', campos: {} });

const formularioNuevo = (): FormState => ({
  tipoCustodia: 'HACIENDA', numeroGuiaCliente: '', clienteId: null, clienteNombre: '', contactoNombre: '', contactoTelefono: '', supervisor: '',
  rutaId: null, patrulla: '', placa: '',
  fechaSalida: '', horaSalida: '', ciudadSalida: '', direccionSalida: '',
  fechaLlegada: '', horaLlegada: '', ciudadLlegada: '', direccionLlegada: '',
  chofer: { nombre: '', cedula: '' },
  custodios: [{ nombre: '', cedula: '' }, { nombre: '', cedula: '' }],
  contenedores: [contenedorVacio()], sellosViaje: [], furgonPlaca: '', furgonChoferNombre: '', furgonChoferCedula: '',
  haciendas: [haciendaVacia()], camposGenerales: {}, firmaMomento: '', observaciones: '',
  custodioACargo: '', intervaloSel: '', intervaloOtro: '',
});

// Las fechas se guardan como instante (UTC) y en pantalla se editan en hora de Ecuador (UTC-5), igual que al crear.
function aCampos(iso?: string | null): { fecha: string; hora: string } {
  if (!iso) return { fecha: '', hora: '' };
  const d = new Date(new Date(iso).getTime() - 5 * 3600 * 1000).toISOString();
  return { fecha: d.slice(0, 10), hora: d.slice(11, 16) };
}

// Los viajes viejos guardaban cada contenedor como texto «NUM (Sello:X) (Guía:Y) (BL:Z)»; al editar se separan de nuevo.
function contenedorViejo(texto: string): { numero: string; sello: string; guia: string; bl: string } {
  const sacar = (etiqueta: string) => new RegExp(`\\(${etiqueta}:([^)]*)\\)`).exec(texto)?.[1] ?? '';
  return {
    numero: texto.replace(/\s*\((Sello|Guía|BL):[^)]*\)/g, '').trim(),
    sello: sacar('Sello'),
    guia: sacar('Guía'),
    bl: sacar('BL'),
  };
}

/**
 * Los sellos de un viaje ya guardado, listos para el formulario (2026-12-09). Junta lo que hay en `guia.sellos` y los
 * sellos que la oficina había escrito en campos-sello (los 5 campos fijos de antes), que pasan a la lista nueva. Los que el
 * custodio quitó no vuelven.
 */
function sellosParaFormulario(g: GuiaCustodia): {
  porContenedor: Record<number, SelloFila[]>;
  delViaje: SelloFila[];
  camposSinSellos: Record<number, Record<string, ValorCampo>>;
} {
  const guardados: any[] = Array.isArray(g.sellos) ? (g.sellos as any[]) : [];
  const nCont = (g.contenedores ?? []).length;
  const porContenedor: Record<number, SelloFila[]> = {};
  const delViaje: SelloFila[] = [];
  const camposSinSellos: Record<number, Record<string, ValorCampo>> = {};
  const idsVistos = new Set<string>(guardados.map((s) => String(s.id)));
  for (const s of guardados) {
    if (s.eliminado || typeof s.id !== 'string') continue;
    const fila: SelloFila = { id: s.id, tipo: String(s.tipo ?? ''), numero: String(s.numero ?? '') };
    if (typeof s.contenedor === 'number' && s.contenedor >= 0 && s.contenedor < nCont) (porContenedor[s.contenedor] ??= []).push(fila);
    // Sello viejo sin contenedor: con un solo contenedor es de ese; con varios queda «sin asignar» hasta que la oficina elija.
    else if (nCont === 1) (porContenedor[0] ??= []).push(fila);
    else delViaje.push(fila);
  }
  const etiquetas = g.etiquetas ?? {};
  (g.contenedores ?? []).forEach((c, i) => {
    const resto: Record<string, ValorCampo> = {};
    for (const [campoId, valor] of Object.entries(c.campos ?? {})) {
      const e = etiquetas[campoId];
      if (!e?.esSello) { resto[campoId] = valor; continue; }
      const numero = valor === null || valor === undefined ? '' : String(valor).trim();
      // Ya tiene su versión en la lista (el custodio lo confirmó, lo corrigió o lo quitó): manda esa.
      if (!numero || idsVistos.has(`campo:${campoId}:${i}`)) continue;
      (porContenedor[i] ??= []).push({ id: nuevoUuid(), tipo: e.nombre, numero });
    }
    camposSinSellos[i] = resto;
  });
  return { porContenedor, delViaje, camposSinSellos };
}

/** ¿Es un viaje guardado antes de la guía digital? (tiene contenedores u hacienda en las columnas, pero no en `guia`). */
function esFormatoViejo(c: any): boolean {
  const g: GuiaCustodia = c.guia ?? {};
  const puertoViejo = c.tipoCustodia === 'PUERTO' && (c.contenedores ?? []).length > 0 && !(g.contenedores ?? []).length;
  const haciendaVieja = c.tipoCustodia === 'HACIENDA' && !!c.nombreHacienda && !(g.haciendas ?? []).length;
  return puertoViejo || haciendaVieja;
}

/** Apaga de una vez los campos que envuelve, sin cambiar cómo se acomodan. */
function Fijo({ si, children }: { si: boolean; children: ReactNode }) {
  return <fieldset className="custodia-fijo" disabled={si}>{children}</fieldset>;
}

function formularioDe(c: any): { form: FormState; avisoViejo: string } {
  const g: GuiaCustodia = c.guia ?? {};
  const salida = aCampos(c.fechaHoraSalida);
  const llegada = aCampos(c.fechaHoraLlegada);
  let observaciones: string = c.observaciones ?? '';
  const notasBl: string[] = [];

  let contenedores: ContenedorForm[];
  let sellosViaje: SelloFila[] = [];
  if ((g.contenedores ?? []).length) {
    const sellos = sellosParaFormulario(g);
    sellosViaje = sellos.delViaje;
    contenedores = g.contenedores!.map((x, i) => ({
      numero: x.numero ?? '', choferNombre: x.choferNombre ?? '', choferCedula: x.choferCedula ?? '',
      placaCabezal: x.placaCabezal ?? '', guia: x.guia ?? '', lote: x.lote ?? '',
      cabinaCustodio: x.cabina?.custodio ?? '', cabinaPlaca: x.cabina?.placa ?? '', cabinaTipo: x.cabina?.tipoVehiculo ?? '',
      campos: sellos.camposSinSellos[i] ?? { ...(x.campos ?? {}) },
      sellos: sellos.porContenedor[i] ?? [],
    }));
  } else if (c.tipoCustodia === 'PUERTO' && (c.contenedores ?? []).length) {
    contenedores = (c.contenedores as string[]).map((t) => {
      const v = contenedorViejo(t);
      if (v.bl) notasBl.push(`BL del contenedor ${v.numero}: ${v.bl}`);
      return { ...contenedorVacio(), numero: v.numero, guia: v.guia, selloLegacy: v.sello || undefined };
    });
  } else {
    contenedores = [contenedorVacio()];
  }

  let haciendas: HaciendaForm[];
  if ((g.haciendas ?? []).length) {
    haciendas = g.haciendas!.map((h) => ({
      nombre: h.nombre ?? '', guia: h.guia ?? '', sacos: h.sacos ? String(h.sacos) : '', campos: { ...(h.campos ?? {}) },
    }));
  } else if (c.nombreHacienda) {
    haciendas = [{ nombre: c.nombreHacienda, guia: '', sacos: c.cantidadSacos ? String(c.cantidadSacos) : '', campos: {} }];
  } else {
    haciendas = [haciendaVacia()];
  }

  const custodios: Persona[] = [
    { nombre: c.custodio1Name ?? '', cedula: c.custodio1Cedula ?? '' },
    { nombre: c.custodio2Name ?? '', cedula: c.custodio2Cedula ?? '' },
  ];
  if (c.custodio3Name) custodios.push({ nombre: c.custodio3Name, cedula: c.custodio3Cedula ?? '' });
  if (c.custodio4Name) custodios.push({ nombre: c.custodio4Name, cedula: c.custodio4Cedula ?? '' });

  if (notasBl.length) observaciones = [observaciones, ...notasBl].filter(Boolean).join('\n');

  const form: FormState = {
    tipoCustodia: c.tipoCustodia ?? 'HACIENDA',
    numeroGuiaCliente: g.numeroGuiaCliente ?? '',
    clienteId: c.clienteId ?? null,
    clienteNombre: c.cliente ?? '',
    contactoNombre: g.contactoSitio?.nombre ?? '',
    contactoTelefono: g.contactoSitio?.telefono ?? '',
    supervisor: g.supervisor ?? '',
    rutaId: c.rutaId ?? null,
    patrulla: c.patrulla ?? '',
    placa: c.placa ?? '',
    fechaSalida: salida.fecha, horaSalida: salida.hora,
    ciudadSalida: c.ciudadSalida ?? '', direccionSalida: c.direccionSalida ?? '',
    fechaLlegada: llegada.fecha, horaLlegada: llegada.hora,
    ciudadLlegada: c.ciudadLlegada ?? '', direccionLlegada: c.direccionLlegada ?? '',
    chofer: { nombre: c.choferName ?? '', cedula: c.choferCedula ?? '' },
    custodios,
    contenedores,
    sellosViaje: (g.contenedores ?? []).length ? sellosViaje : sellosParaFormulario(g).delViaje,
    furgonPlaca: g.furgon?.placa ?? '', furgonChoferNombre: g.furgon?.choferNombre ?? '', furgonChoferCedula: g.furgon?.choferCedula ?? '',
    haciendas,
    camposGenerales: { ...(g.campos ?? {}) },
    firmaMomento: g.firmaMomento ?? '',
    observaciones,
    // Puede ir a cargo el chofer o un custodio (2026-12-17, tercera ronda): solo quien va a cargo ve el viaje en el celular.
    // Un viaje de antes sin nadie a cargo toma al chofer, igual que uno nuevo.
    custodioACargo: c.custodioACargo ?? (c.choferName?.trim() ? 'chofer' : ''),
    ...intervaloDeViaje(c.intervaloMarcacionMin),
  };
  const avisoViejo = esFormatoViejo(c)
    ? 'Este viaje se guardó con el formato anterior. Sus datos se pasaron a los campos nuevos' +
      (notasBl.length ? ' y el BL quedó anotado en las observaciones.' : '.')
    : '';
  return { form, avisoViejo };
}

/** El intervalo propio de un viaje (null = el de la empresa) como lo edita el formulario. */
function intervaloDeViaje(n: unknown): { intervaloSel: string; intervaloOtro: string } {
  if (typeof n !== 'number') return { intervaloSel: '', intervaloOtro: '' };
  return (INTERVALOS_MARCACION_SUGERIDOS as readonly number[]).includes(n)
    ? { intervaloSel: String(n), intervaloOtro: '' }
    : { intervaloSel: 'otro', intervaloOtro: String(n) };
}
/** El número de minutos que se manda al servidor: null = «lo configurado». */
function intervaloAEnviar(f: FormState): number | null {
  if (f.intervaloSel === '') return null;
  return Number(f.intervaloSel === 'otro' ? f.intervaloOtro : f.intervaloSel);
}

const subtitulo: React.CSSProperties = {
  fontSize: '0.82rem', fontWeight: 700, color: '#1e3a5f', textTransform: 'uppercase', margin: '20px 0 10px',
};
const tarjeta: React.CSSProperties = { padding: 14, background: '#fff', borderRadius: 10, border: '1px solid #e2e8f0' };
const subtarjeta: React.CSSProperties = { padding: 12, background: '#f8fafc', borderRadius: 10, border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 };
const dosColumnas: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 };
const ayudaTxt: React.CSSProperties = { fontSize: '0.75rem', color: '#718096', margin: '0 0 10px' };
const grupo: React.CSSProperties = { minWidth: 150 };
// Chofer y custodios: el nombre y la cédula completos (en 4 columnas de 150 px se cortaban).
const grupoPersonal: React.CSSProperties = { minWidth: 240, flex: "1 1 240px" };

const ayudaChica: React.CSSProperties = { fontSize: '0.72rem', color: '#718096' };

/**
 * Cada grupo del formulario va en su propio bloque con el título adentro y un marco neutro.
 * Solo los bloques cuyo contenido cambia según el tipo de servicio (azul: Contenedores/Puerto,
 * amarillo: Furgón/Haciendas) llevan fondo de color; todos los demás van sin fondo.
 */
type TonoBloque = 'neutro' | 'azul' | 'amarillo';
const TONOS: Record<TonoBloque, { fondo: string; borde: string }> = {
  neutro: { fondo: 'transparent', borde: '#e2e8f0' },
  azul: { fondo: '#eff6ff', borde: '#3b82f640' },
  amarillo: { fondo: '#fefce8', borde: '#eab30840' },
};

function Bloque({ titulo, tono, ayuda, children }: { titulo: string; tono: TonoBloque; ayuda?: ReactNode; children: ReactNode }) {
  const t = TONOS[tono];
  return (
    <div style={{ padding: 16, background: t.fondo, borderRadius: 12, border: `1px solid ${t.borde}` }}>
      <h3 style={{ ...subtitulo, margin: ayuda ? '0 0 4px' : '0 0 10px' }}>{titulo}</h3>
      {ayuda && <p style={ayudaTxt}>{ayuda}</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>
    </div>
  );
}

/** ¿La llegada queda antes de la salida? Con fecha y hora compara el instante; si falta una hora, solo los días. */
function llegadaAntesDeSalida(f: Pick<FormState, 'fechaSalida' | 'horaSalida' | 'fechaLlegada' | 'horaLlegada'>): boolean {
  if (!f.fechaSalida || !f.fechaLlegada) return false;
  if (f.fechaLlegada !== f.fechaSalida) return f.fechaLlegada < f.fechaSalida;
  if (f.horaSalida && f.horaLlegada) return f.horaLlegada < f.horaSalida;
  return false;
}

const vacioValor = (v: ValorCampo | undefined) => v === undefined || v === null || v === '';

/** ¿La oficina tiene que llenar este campo? Los sellos y lo que completa el custodio en campo nunca se exigen en la oficina. */
const exigeOficina = (c: CampoGuia) => c.obligatorio && c.llenaQuien === 'OFICINA' && !c.esSello;

/** Los campos de la guía que se llenan de verdad (sin vacíos), listos para guardar. */
function limpiarCampos(campos: Record<string, ValorCampo>): Record<string, ValorCampo> {
  const salida: Record<string, ValorCampo> = {};
  for (const [k, v] of Object.entries(campos)) if (!vacioValor(v)) salida[k] = v;
  return salida;
}

// ───────────────────────────── Validación: todos los errores de una vez, en el orden en que se ven ─────────────────────────────

/** Un campo que falta o está mal: `id` es el del campo en pantalla (para llevar a la persona hasta él). */
interface ErrorCampo {
  id: string;
  mensaje: string;
  /** Nombre corto para «Falta: …» junto al botón. */
  etiqueta: string;
  /** `falta`: dato obligatorio vacío. `revisar`: dato escrito que no sirve. */
  tipo: 'falta' | 'revisar';
}

const ID = (clave: string) => `cust-campo-${clave}`;

interface ContextoValidacion {
  camposGenerales: CampoGuia[];
  camposContenedor: CampoGuia[];
  camposHacienda: CampoGuia[];
  /** Roles de las personas que tienen nombre en el viaje. */
  rolesDelViaje: RolCustodio[];
  nombresCustodios: string[];
}

const contenedorUsado = (c: ContenedorForm) =>
  [c.numero, c.choferNombre, c.choferCedula, c.placaCabezal, c.guia, c.lote, c.cabinaPlaca, c.cabinaTipo].some((x) => x.trim())
  || !!c.cabinaCustodio || Object.values(c.campos).some((v) => !vacioValor(v)) || (c.sellos ?? []).length > 0;

const haciendaUsada = (h: HaciendaForm) =>
  !!(h.nombre.trim() || h.guia.trim() || h.sacos.trim()) || Object.values(h.campos).some((v) => !vacioValor(v));

/**
 * Revisa TODO el formulario y devuelve cada campo que falta o está mal, en el mismo orden en que aparecen en la
 * ventana (así el primero es al que hay que ir). Las reglas finales son del servidor; esto las adelanta.
 */
function validarFormulario(f: FormState, ctx: ContextoValidacion): ErrorCampo[] {
  const errores: ErrorCampo[] = [];
  const tipo = f.tipoCustodia;
  const poner = (clave: string, mensaje: string, etiqueta: string, tipo: ErrorCampo['tipo'] = 'falta') =>
    errores.push({ id: ID(clave), mensaje, etiqueta, tipo });

  // Salida y llegada: la fecha y la hora van juntas (sin las dos, el instante no se guarda). La llegada solo se compara con fecha en las dos.
  if (f.fechaSalida && !f.horaSalida) poner('horaSalida', 'Falta la hora de salida.', 'Hora de salida');
  if (!f.fechaSalida && f.horaSalida) poner('fechaSalida', 'Falta la fecha de salida.', 'Fecha de salida');
  if (f.fechaLlegada && !f.horaLlegada) poner('horaLlegada', 'Falta la hora de llegada.', 'Hora de llegada');
  if (!f.fechaLlegada && f.horaLlegada) poner('fechaLlegada', 'Falta la fecha de llegada.', 'Fecha de llegada');
  if (llegadaAntesDeSalida(f)) poner('fechaLlegada', 'La llegada no puede ser antes de la salida.', 'Llegada antes de la salida', 'revisar');

  // Sin cliente el viaje no se puede facturar: se elige uno de la lista o se crea ahí mismo.
  if (!f.clienteNombre.trim()) poner('cliente', 'Elige el cliente de la lista o créalo desde ahí.', 'Cliente');

  // Personal
  if (!f.chofer.nombre.trim()) poner('chofer', 'Elige al chofer de la lista.', 'Chofer');
  f.custodios.forEach((c, i) => {
    if (!c.nombre.trim()) poner(`custodio-${i}`, i < 2 ? `Elige al custodio ${i + 1} de la lista.` : `Elige al custodio ${i + 1} o quítalo.`, `Custodio ${i + 1}`);
  });
  // La misma persona no puede ir dos veces: se reconoce por la cédula o, si aún no la tiene, por el nombre.
  const claves = [f.chofer, ...f.custodios]
    .filter((p) => p.nombre.trim() || p.cedula.trim())
    .map((p) => p.cedula.trim() || p.nombre.trim().toLowerCase());
  if (new Set(claves).size < claves.length) poner('personal', 'Chofer y custodios deben ser personas distintas.', 'Personal repetido', 'revisar');

  // Custodio a cargo (el chofer o un custodio): obligatorio en cuanto el viaje tiene a alguien, y tiene que seguir en el viaje.
  if (!f.custodioACargo && ctx.rolesDelViaje.length > 0) {
    poner('custodioACargo', 'Elige quién va a cargo: es quien ve y llena el viaje en el celular.', 'Custodio a cargo', 'falta');
  } else if (f.custodioACargo && !ctx.rolesDelViaje.includes(f.custodioACargo)) {
    poner('custodioACargo', 'Quien iba a cargo ya no está en el viaje. Elige a otra persona.', 'Custodio a cargo', 'revisar');
  }

  // «Marcar cada»: con «Otro» tiene que ser un número entero de minutos (el servidor revisa el mínimo de producción).
  if (f.intervaloSel === 'otro') {
    const t = f.intervaloOtro.trim();
    const n = Number(t);
    if (t === '') poner('intervaloOtro', 'Escribe cada cuántos minutos debe marcar.', 'Marcar cada');
    else if (!/^\d+$/.test(t) || n < 1 || n > 240) poner('intervaloOtro', 'Escribe un número entero de minutos entre 1 y 240.', 'Marcar cada', 'revisar');
  }

  // Contenedores (solo puerto): se ignoran las tarjetas totalmente vacías; el custodio puede completarlos en campo.
  // Si la configuración marca algún dato del contenedor como obligatorio para la oficina, la primera tarjeta se exige
  // aunque esté vacía (sin tarjeta no hay dónde escribirlo); si no hay datos obligatorios, se guarda sin contenedores.
  if (tipo === 'PUERTO') {
    const hayContenedor = f.contenedores.some(contenedorUsado);
    if (f.contenedores.length === 0 && ctx.camposContenedor.some(exigeOficina)) {
      poner('contenedor-agregar', 'Agrega el contenedor: tiene datos obligatorios.', 'Contenedor');
    }
    f.contenedores.forEach((c, i) => {
      const usado = contenedorUsado(c);
      if (!usado && !(i === 0 && !hayContenedor && ctx.camposContenedor.some(exigeOficina))) return;
      const n = i + 1;
      if (usado && !c.numero.trim()) poner(`contenedor-${i}-numero`, `Escribe el número del contenedor ${n} o quita ese contenedor.`, `N.º del contenedor ${n}`);
      if (c.cabinaCustodio && !ctx.nombresCustodios[REFS.indexOf(c.cabinaCustodio)]) {
        poner(`contenedor-${i}-cabina`, 'Ese custodio ya no está en el viaje. Elige otro.', `Cabina del contenedor ${n}`, 'revisar');
      }
      (c.sellos ?? []).forEach((s, j) => {
        if (!s.tipo.trim()) poner(`contenedor-${i}-sello-${j}-tipo`, 'Elige el tipo del sello o quítalo.', `Tipo del sello ${j + 1} (contenedor ${n})`);
      });
      for (const campo of ctx.camposContenedor) {
        if (exigeOficina(campo) && vacioValor(c.campos[String(campo.id)])) {
          poner(`contenedor-${i}-campo-${campo.id}`, 'Este dato es obligatorio.', `${campo.nombre} (contenedor ${n})`);
        }
      }
    });
  }

  // Haciendas (solo hacienda): se ignoran las tarjetas vacías; el custodio las completa en campo (nombre y sacos).
  // Igual que con los contenedores: solo si algún dato de la hacienda es obligatorio para la oficina se exige la primera.
  if (tipo === 'HACIENDA') {
    const hayHacienda = f.haciendas.some(haciendaUsada);
    if (f.haciendas.length === 0 && ctx.camposHacienda.some(exigeOficina)) {
      poner('hacienda-agregar', 'Agrega la hacienda: tiene datos obligatorios.', 'Hacienda');
    }
    f.haciendas.forEach((h, i) => {
      const usada = haciendaUsada(h);
      if (!usada && !(i === 0 && !hayHacienda && ctx.camposHacienda.some(exigeOficina))) return;
      const n = i + 1;
      if (usada && !h.nombre.trim()) poner(`hacienda-${i}-nombre`, `Escribe el nombre de la hacienda ${n} o quita esa hacienda.`, `Nombre de la hacienda ${n}`);
      const sacos = h.sacos.trim();
      if (sacos && (!Number.isInteger(Number(sacos)) || Number(sacos) <= 0)) {
        poner(`hacienda-${i}-sacos`, 'Los sacos deben ser un número entero mayor a 0.', `Sacos de la hacienda ${n}`, 'revisar');
      }
      for (const campo of ctx.camposHacienda) {
        if (exigeOficina(campo) && vacioValor(h.campos[String(campo.id)])) {
          poner(`hacienda-${i}-campo-${campo.id}`, 'Este dato es obligatorio.', `${campo.nombre} (hacienda ${n})`);
        }
      }
    });
  }

  // Otros datos de la guía (campos generales configurados).
  for (const campo of ctx.camposGenerales) {
    if (exigeOficina(campo) && vacioValor(f.camposGenerales[String(campo.id)])) {
      poner(`general-${campo.id}`, 'Este dato es obligatorio.', campo.nombre);
    }
  }
  return errores;
}

const MensajeError = ({ mensaje }: { mensaje?: string }) =>
  mensaje ? <span className="field-error" role="alert">{mensaje}</span> : null;

/** Un viaje se duplica con todo lo del servicio, pero sin lo que es propio de ESE viaje (fechas, número de guía del cliente, celular…). */
function formularioDeCopia(c: any): FormState {
  const { form } = formularioDe(c);
  return {
    ...form,
    fechaSalida: '', horaSalida: '', fechaLlegada: '', horaLlegada: '',
    numeroGuiaCliente: '',
    supervisor: '',
  };
}

/**
 * «Nueva custodia» y «Editar custodia» en una ventana sobre el listado de Viajes (2026-11-16). Desde Fase 1 de
 * «Custodias en campo» se arma por secciones, como la hoja de ruta en papel: servicio, salida y llegada, personal
 * (hasta 4 custodios), contenedores (puerto) o furgón y haciendas, campos configurados, firma y observaciones.
 * Sin `custodia` crea; con `custodia` edita ese viaje (el estado no se cambia aquí, sino desde el listado);
 * con `copiaDe` crea uno nuevo a partir de otro viaje («Duplicar»).
 *
 * Al guardar, se revisan todos los campos a la vez: cada uno que falta se marca en rojo con su mensaje y la
 * ventana va directo al primero (UX §2). Lo escrito se guarda solo como borrador en este navegador.
 */
export default function CustodiaFormModal({
  custodia,
  copiaDe,
  onClose,
  onGuardada,
}: {
  custodia?: any;
  /** Viaje a duplicar: se abre «Nueva custodia» con sus datos, sin fechas ni número de guía del cliente. */
  copiaDe?: any;
  onClose: () => void;
  onGuardada: (custodia: any, esNueva: boolean) => void;
}) {
  const editando = !!custodia;
  // Facturado o pagado: lo que mueve dinero (tipo, cliente, personal y fechas) no se toca; el servidor lo dice.
  const bloqueo: string | null = custodia?.bloqueo ?? null;
  const origen = custodia ?? copiaDe ?? null;
  const inicial = useMemo(
    () => (custodia
      ? formularioDe(custodia)
      : copiaDe
        ? { form: formularioDeCopia(copiaDe), avisoViejo: '' }
        : { form: formularioNuevo(), avisoViejo: '' }),
    [custodia, copiaDe],
  );
  const inicialJson = useMemo(() => JSON.stringify(inicial.form), [inicial]);

  // Borrador: lo que se escribió y no se guardó. Se ofrece solo si es del mismo viaje (o de uno nuevo) y distinto de lo de partida.
  const claveBorr = useMemo(
    () => claveBorrador('custodia', custodia ? custodia.id : copiaDe ? `copia-${copiaDe.id}` : 'nueva'),
    [custodia, copiaDe],
  );
  const baseBorr: string | null = custodia?.updatedAt ?? null;
  const [arranque] = useState(() => {
    // Con el viaje bloqueado no se recupera un borrador: podría traer cambios que ya no se pueden guardar.
    const b = custodia?.bloqueo ? null : leerBorradorLocal<FormState>(claveBorr, baseBorr);
    if (b && JSON.stringify(b) !== inicialJson) return { form: { ...inicial.form, ...b } as FormState, restaurado: true };
    return { form: inicial.form, restaurado: false };
  });
  const [form, setForm] = useState<FormState>(arranque.form);
  const [borradorRecuperado, setBorradorRecuperado] = useState(arranque.restaurado);
  const [confirmandoCierre, setConfirmandoCierre] = useState(false);
  const formRef = useRef(form);
  formRef.current = form;
  // Cuando ya se guardó o se descartó, no se vuelve a escribir un borrador.
  const sinBorradorRef = useRef(false);

  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [campos, setCampos] = useState<CampoGuia[]>([]);
  const [camposCargados, setCamposCargados] = useState(false);
  const [rutas, setRutas] = useState<RutaCustodia[]>([]);
  const [contactos, setContactos] = useState<ContactoCliente[]>([]);
  const [avisoCarga, setAvisoCarga] = useState('');
  const [pines, setPines] = useState<PinCustodio[] | null>(null);
  const [avisosServidor, setAvisosServidor] = useState<string[]>([]);
  // Configuración de firmas (por cliente, por tipo y general): solo se lee para decir qué vale cuando el viaje no lo ajusta.
  const [configFirmas, setConfigFirmas] = useState<ConfigCustodias | null>(null);
  // El número de guía lo asigna el servidor al guardar; aquí solo se muestra cuál será (vista previa).
  const [siguienteGuia, setSiguienteGuia] = useState('');
  // Tras el primer intento de guardar, los errores se recalculan en vivo: cada marca se quita en cuanto se corrige.
  const [intentado, setIntentado] = useState(false);

  // La llegada no puede ser antes de la salida: se marca en vivo desde que se escriben las dos fechas.
  const llegadaAntes = llegadaAntesDeSalida(form);

  const cambiar = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const onInput = (e: { target: { name: string; value: string } }) =>
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  // Autoguardado del borrador (con una pausa corta mientras se teclea); si el formulario vuelve a lo de partida, se borra.
  const escribirBorrador = (f: FormState) => {
    if (JSON.stringify(f) === inicialJson) borrarBorradorLocal(claveBorr);
    else guardarBorradorLocal(claveBorr, baseBorr, f);
  };
  useEffect(() => {
    const t = window.setTimeout(() => { if (!sinBorradorRef.current) escribirBorrador(form); }, 700);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);
  // Al cerrar la ventana se guarda lo último escrito aunque la pausa no haya terminado.
  useEffect(() => () => { if (!sinBorradorRef.current) escribirBorrador(formRef.current); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  function descartarBorrador() {
    sinBorradorRef.current = false;
    borrarBorradorLocal(claveBorr);
    setForm(inicial.form);
    setBorradorRecuperado(false);
    setIntentado(false);
    setError('');
  }

  // Cerrar con cambios sin guardar pregunta qué hacer con ellos; sin cambios, cierra directo.
  function pedirCierre() {
    if (saving) return;
    if (JSON.stringify(form) === inicialJson) { borrarBorradorLocal(claveBorr); sinBorradorRef.current = true; onClose(); return; }
    setConfirmandoCierre(true);
  }

  // Campos configurados (solo los activos) y rutas (las activas; la del viaje se muestra aunque ya esté apagada).
  useEffect(() => {
    let vigente = true;
    getCamposCustodia()
      .then((c) => { if (vigente) setCampos(c); })
      .catch(() => { if (vigente) setAvisoCarga('No se pudieron cargar los campos de la guía. Puedes guardar sin ellos.'); })
      .finally(() => { if (vigente) setCamposCargados(true); });
    getRutasCustodia(true)
      .then((r) => { if (vigente) setRutas(r.filter((x) => x.activo || x.id === origen?.rutaId)); })
      .catch(() => { /* la ruta es opcional: sin lista simplemente no se ofrece */ });
    return () => { vigente = false; };
  }, [origen?.rutaId]);

  useEffect(() => {
    let vigente = true;
    getConfigCustodias().then((c) => { if (vigente) setConfigFirmas(c); }).catch(() => { /* sin la configuración solo se pierde el aviso de qué firma corresponde */ });
    return () => { vigente = false; };
  }, []);

  useEffect(() => {
    if (editando) return;
    let vigente = true;
    getNumeracionGuias().then((n) => { if (vigente) setSiguienteGuia(n.siguiente); }).catch(() => { /* sin vista previa: el número se asigna igual al guardar */ });
    return () => { vigente = false; };
  }, [editando]);

  // PIN creados (Fase 2). Es opcional: sin la lista el viaje se guarda igual, solo no se avisa de PIN.
  useEffect(() => {
    let vigente = true;
    getPinesCustodia().then((l) => { if (vigente) setPines(l); }).catch(() => { /* sin lista de PIN no se avisa de PIN */ });
    // Los avisos del servidor (p. ej. «todavía no tiene PIN») vienen con el detalle del viaje.
    if (custodia?.id) {
      getCustodia(custodia.id).then((c) => { if (vigente) setAvisosServidor(Array.isArray(c?.avisos) ? c.avisos : []); }).catch(() => { /* se usan solo los avisos locales */ });
    }
    return () => { vigente = false; };
  }, [custodia?.id]);

  // Con un viaje que ya tiene cliente del Directorio, se traen sus contactos para ofrecerlos como contacto en sitio.
  useEffect(() => {
    if (!origen?.clienteId || !origen?.cliente) return;
    let vigente = true;
    buscarClientesCustodia(origen.cliente)
      .then((r) => { if (vigente) setContactos(r.find((c) => c.id === origen.clienteId)?.contactos ?? []); })
      .catch(() => { /* sin contactos del cliente: el contacto se escribe a mano */ });
    return () => { vigente = false; };
  }, [origen?.clienteId, origen?.cliente]);

  const aplicables = useMemo(
    () => campos.filter((c) => c.activo && (c.tipoServicio === 'TODOS' || c.tipoServicio === form.tipoCustodia)),
    [campos, form.tipoCustodia],
  );
  const ordenados = (bloque: string) =>
    aplicables.filter((c) => c.bloque === bloque).sort((a, b) => Number(b.esSello) - Number(a.esSello) || a.orden - b.orden);
  const camposGenerales = ordenados('GENERAL');
  // Los 5 campos-sello fijos de antes ya no se muestran: los sellos se agregan en la lista de cada contenedor.
  const camposContenedor = ordenados('CONTENEDOR').filter((c) => !c.esSello);
  const tiposSello = configFirmas?.tiposSello?.length ? configFirmas.tiposSello : TIPOS_SELLO_DEFECTO;
  const camposHacienda = ordenados('HACIENDA');

  // El sello del formato anterior pasa a la lista de sellos del contenedor.
  useEffect(() => {
    if (!camposCargados) return;
    setForm((f) => {
      if (!f.contenedores.some((c) => c.selloLegacy)) return f;
      const primerSello = campos.find((c) => c.activo && c.esSello && c.bloque === 'CONTENEDOR');
      const obs = f.observaciones;
      const contenedores = f.contenedores.map((c) => {
        if (!c.selloLegacy) return c;
        const { selloLegacy, ...resto } = c;
        return { ...resto, sellos: [...(resto.sellos ?? []), { id: nuevoUuid(), tipo: primerSello?.nombre ?? 'Sello', numero: selloLegacy }] };
      });
      return { ...f, contenedores, observaciones: obs };
    });
  }, [camposCargados, campos]);

  // Un viaje duplicado no arrastra lo que llena el custodio en ruta (sellos, etc.): eso es de cada viaje. Solo si no se recuperó un borrador.
  const copiaLimpiadaRef = useRef(false);
  useEffect(() => {
    if (!copiaDe || !camposCargados || copiaLimpiadaRef.current) return;
    copiaLimpiadaRef.current = true;
    if (arranque.restaurado) return;
    // Los sellos de un viaje son de ese viaje: el duplicado empieza sin ellos.
    setForm((f) => ({ ...f, contenedores: f.contenedores.map((c) => ({ ...c, sellos: [] })), sellosViaje: [] }));
    const delCustodio = new Set(campos.filter((c) => c.llenaQuien !== 'OFICINA').map((c) => String(c.id)));
    if (!delCustodio.size) return;
    const sinEsos = (valores: Record<string, ValorCampo>) =>
      Object.fromEntries(Object.entries(valores).filter(([id]) => !delCustodio.has(id)));
    setForm((f) => ({
      ...f,
      camposGenerales: sinEsos(f.camposGenerales),
      contenedores: f.contenedores.map((c) => ({ ...c, campos: sinEsos(c.campos) })),
      haciendas: f.haciendas.map((h) => ({ ...h, campos: sinEsos(h.campos) })),
    }));
  }, [copiaDe, camposCargados, campos, arranque.restaurado]);

  const nombresCustodios = form.custodios.map((c) => c.nombre.trim());

  // Quienes pueden ir a cargo: el chofer y los custodios, con el rol con que el servidor los reconoce.
  const personasDelViaje = useMemo(() => {
    const lista: { rol: RolCustodio; etiqueta: string; nombre: string; cedula: string }[] = [
      { rol: 'chofer', etiqueta: 'Chofer', nombre: form.chofer.nombre.trim(), cedula: form.chofer.cedula.trim() },
      ...form.custodios.map((c, i) => ({ rol: REFS[i] as RolCustodio, etiqueta: `Custodio ${i + 1}`, nombre: c.nombre.trim(), cedula: c.cedula.trim() })),
    ];
    return lista.filter((p) => p.nombre);
  }, [form.chofer, form.custodios]);
  const aCargo = personasDelViaje.find((p) => p.rol === form.custodioACargo);
  const avisosPin = useMemo(() => {
    const sinPunto = (t: string) => t.replace(/\.$/, '');
    const lista: string[] = [];
    if (aCargo) {
      if (!cedulaMostrable(aCargo.cedula)) lista.push(`${aCargo.nombre} no tiene cédula registrada: agrégala en Personal para darle un PIN.`);
      else if (pines && !pines.some((p) => p.cedula === aCargo.cedula)) lista.push(`${aCargo.nombre} todavía no tiene PIN.`);
    }
    for (const a of avisosServidor) if (!lista.some((x) => sinPunto(x) === sinPunto(a))) lista.push(a);
    return lista;
  }, [aCargo, pines, avisosServidor]);
  const custodiosConNombre = form.custodios.map((c, i) => ({ ref: REFS[i], etiqueta: `Custodio ${i + 1}`, nombre: c.nombre.trim() })).filter((c) => c.nombre);

  // ---- errores de campos (se recalculan en vivo después del primer intento de guardar) ----
  const contextoValidacion: ContextoValidacion = {
    camposGenerales, camposContenedor, camposHacienda,
    rolesDelViaje: personasDelViaje.map((p) => p.rol),
    nombresCustodios,
  };
  // Lo que no se puede tocar (viaje bloqueado) tampoco puede impedir guardar el resto.
  const todosLosErrores = validarFormulario(form, contextoValidacion)
    .filter((e) => !bloqueo || !/-(fecha|hora)(Salida|Llegada)$|-cliente$|-chofer$|-custodio-\d$|-personal$/.test(e.id));
  // Las marcas rojas de cada campo aparecen cuando la persona toca «Falta: …» (o intenta guardar con Enter).
  const errores = intentado ? todosLosErrores : [];
  // Lo que impide guardar, sin repetir un mismo campo.
  const faltan: FaltaFormulario[] = todosLosErrores
    .filter((e, i, todos) => todos.findIndex((x) => x.id === e.id && x.etiqueta === e.etiqueta) === i)
    .map((e) => ({ id: e.id, etiqueta: e.etiqueta, tipo: e.tipo }));
  const mensajeDe = (clave: string) => errores.find((e) => e.id === ID(clave))?.mensaje;
  /** `className` de un input o select con error. */
  const marca = (clave: string) => (mensajeDe(clave) ? 'input-error' : undefined);

  // ---- cambios de lista ----
  const setCustodio = (i: number, v: Persona) =>
    setForm((f) => ({ ...f, custodios: f.custodios.map((c, j) => (j === i ? v : c)) }));
  const agregarCustodio = () => setForm((f) => (f.custodios.length >= 4 ? f : { ...f, custodios: [...f.custodios, { nombre: '', cedula: '' }] }));
  const quitarUltimoCustodio = () =>
    setForm((f) => {
      if (f.custodios.length <= 2) return f;
      const ref = REFS[f.custodios.length - 1];
      return {
        ...f,
        custodios: f.custodios.slice(0, -1),
        // Si el custodio quitado era quien lleva el celular, queda sin elegir.
        custodioACargo: f.custodioACargo === ref ? '' : f.custodioACargo,
        // Una cabina que iba con el custodio quitado se queda sin elegir.
        contenedores: f.contenedores.map((c) => (c.cabinaCustodio === ref ? { ...c, cabinaCustodio: '' } : c)),
      };
    });

  const setContenedor = (i: number, patch: Partial<ContenedorForm>) =>
    setForm((f) => ({ ...f, contenedores: f.contenedores.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const setHacienda = (i: number, patch: Partial<HaciendaForm>) =>
    setForm((f) => ({ ...f, haciendas: f.haciendas.map((h, j) => (j === i ? { ...h, ...patch } : h)) }));

  function elegirRuta(valor: string) {
    const id = valor ? Number(valor) : null;
    const ruta = rutas.find((r) => r.id === id);
    setForm((f) => ({
      ...f,
      rutaId: id,
      // Origen y destino de la ruta rellenan las ciudades solo si están vacías: no pisan lo ya escrito.
      ciudadSalida: f.ciudadSalida || ruta?.origen || '',
      ciudadLlegada: f.ciudadLlegada || ruta?.destino || '',
    }));
  }

  function elegirContacto(valor: string) {
    const c = contactos.find((x) => String(x.id) === valor);
    if (c) cambiar({ contactoNombre: c.name, contactoTelefono: c.phones?.[0] ?? '' });
  }

  async function handleSubmit() {
    setError('');
    const f = form;
    const tipo = f.tipoCustodia;

    // Red de seguridad: el botón ya está desactivado mientras algo falta, pero Enter dentro de un campo también llega aquí.
    setIntentado(true);
    const faltantes = bloqueo ? todosLosErrores : validarFormulario(f, contextoValidacion);
    if (faltantes.length) { irAlCampo(faltantes[0].id); return; }

    // Contenedores (solo puerto): se descartan las tarjetas totalmente vacías.
    const contenedoresUsados = usadosDeTipo(tipo, 'PUERTO', f.contenedores, contenedorUsado);
    // Haciendas (solo hacienda).
    const haciendasUsadas = usadosDeTipo(tipo, 'HACIENDA', f.haciendas, haciendaUsada);

    // Foto de los campos usados: así el viaje se lee igual aunque luego se renombre u oculte un campo.
    const anteriores: Record<string, EtiquetaCampo> = custodia?.guia?.etiquetas ?? {};
    const etiquetas: Record<string, EtiquetaCampo> = {};
    const usarEtiquetas = (valores: Record<string, ValorCampo>) => {
      for (const id of Object.keys(valores)) {
        const c = campos.find((x) => String(x.id) === id);
        if (c) etiquetas[id] = { nombre: c.nombre, tipo: c.tipo, bloque: c.bloque, enPdf: c.enPdf, esSello: c.esSello, orden: c.orden };
        else if (anteriores[id]) etiquetas[id] = anteriores[id];
      }
    };
    const generalesLimpios = limpiarCampos(f.camposGenerales);
    usarEtiquetas(generalesLimpios);

    const guia: GuiaCustodia = {
      numeroGuiaCliente: f.numeroGuiaCliente.trim(),
      supervisor: f.supervisor.trim(),
      contactoSitio: f.contactoNombre.trim() || f.contactoTelefono.trim()
        ? { nombre: f.contactoNombre.trim(), telefono: f.contactoTelefono.trim() }
        : null,
      firmaMomento: f.firmaMomento || null,
      campos: generalesLimpios,
      contenedores: contenedoresUsados.map((c) => {
        const cc = limpiarCampos(c.campos);
        usarEtiquetas(cc);
        const hayCabina = c.cabinaCustodio || c.cabinaPlaca.trim() || c.cabinaTipo.trim();
        return {
          numero: c.numero.trim(), choferNombre: c.choferNombre.trim(), choferCedula: c.choferCedula.trim(),
          placaCabezal: c.placaCabezal.trim(), guia: c.guia.trim(), lote: c.lote.trim(),
          cabina: hayCabina ? { custodio: c.cabinaCustodio || null, placa: c.cabinaPlaca.trim(), tipoVehiculo: c.cabinaTipo.trim() } : null,
          campos: cc,
        };
      }),
      // Todos los sellos del viaje, cada uno con el n.º del contenedor donde va (o ninguno). Los sin tipo se descartan.
      sellos: [
        ...contenedoresUsados.flatMap((c, i) => (c.sellos ?? []).map((s) => ({ ...s, contenedor: i as number | null }))),
        ...(f.sellosViaje ?? []).map((s) => ({ ...s, contenedor: null as number | null })),
      ]
        .filter((s) => s.tipo.trim())
        .map((s) => ({ id: s.id, tipo: s.tipo.trim(), numero: s.numero.trim(), contenedor: s.contenedor })) as unknown as GuiaCustodia['sellos'],
      furgon: tipo === 'HACIENDA' && (f.furgonPlaca.trim() || f.furgonChoferNombre.trim() || f.furgonChoferCedula.trim())
        ? { placa: f.furgonPlaca.trim(), choferNombre: f.furgonChoferNombre.trim(), choferCedula: f.furgonChoferCedula.trim() }
        : null,
      haciendas: haciendasUsadas.map((h) => {
        const cc = limpiarCampos(h.campos);
        usarEtiquetas(cc);
        return { nombre: h.nombre.trim(), guia: h.guia.trim(), sacos: h.sacos ? Number(h.sacos) : null, campos: cc };
      }),
      etiquetas,
    };

    setSaving(true);
    try {
      const isoSalida = f.fechaSalida && f.horaSalida ? new Date(`${f.fechaSalida}T${f.horaSalida}:00-05:00`).toISOString() : null;
      const isoLlegada = f.fechaLlegada && f.horaLlegada ? new Date(`${f.fechaLlegada}T${f.horaLlegada}:00-05:00`).toISOString() : null;
      const cust = (i: number) => f.custodios[i] ?? { nombre: '', cedula: '' };

      const payload: any = {
        tipoCustodia: tipo,
        choferName: f.chofer.nombre,
        choferCedula: f.chofer.cedula,
        custodio1Name: cust(0).nombre, custodio1Cedula: cust(0).cedula,
        custodio2Name: cust(1).nombre, custodio2Cedula: cust(1).cedula,
        custodio3Name: cust(2).nombre, custodio3Cedula: cust(2).cedula,
        custodio4Name: cust(3).nombre, custodio4Cedula: cust(3).cedula,
        // El nombre del cliente se guarda también como texto: Contabilidad, el dashboard y el Agente lo leen así.
        cliente: f.clienteNombre,
        clienteId: f.clienteId,
        rutaId: f.rutaId,
        patrulla: f.patrulla,
        placa: f.placa,
        ciudadSalida: f.ciudadSalida,
        ciudadLlegada: f.ciudadLlegada,
        direccionSalida: f.direccionSalida,
        ...(f.salidaPunto
          ? { salidaDireccionId: f.salidaPunto.direccionId, salidaLat: f.salidaPunto.lat, salidaLng: f.salidaPunto.lng }
          : {}),
        direccionLlegada: f.direccionLlegada,
        fechaHoraSalida: isoSalida,
        fechaHoraLlegada: isoLlegada,
        observaciones: editando ? f.observaciones : f.observaciones || undefined,
        guia,
        custodioACargo: f.custodioACargo || null,
        // null = el intervalo configurado en la empresa (Configuración › Seguimiento).
        intervaloMarcacionMin: intervaloAEnviar(f),
      };
      // El nombre de la primera hacienda, los sacos y los números de contenedor NO se mandan aparte: el servidor los
      // deriva de `guia` (null o vacío si no hay), así una custodia se guarda igual sin haciendas ni contenedores.

      const guardada = editando ? await updateCustodia(custodia.id, payload) : await createCustodia(payload);
      // Guardado: el borrador ya no hace falta y no debe reaparecer.
      sinBorradorRef.current = true;
      borrarBorradorLocal(claveBorr);
      onGuardada(guardada, !editando);
    } catch (err: any) {
      // Un fallo del navegador (no del servidor) no llega a ninguna parte: queda en consola para poder diagnosticarlo.
      if (!err?.response) console.error('Error inesperado al guardar la custodia:', err);
      setError(mensajeDeError(err, 'No se pudo guardar la custodia. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  // Qué firma corresponde si el viaje no la ajusta: se lee de la configuración (cliente > tipo de servicio > general).
  const firmaDeConfig = useMemo(
    () => (configFirmas ? firmaConfigurada(configFirmas, form.clienteId, form.tipoCustodia) : null),
    [configFirmas, form.clienteId, form.tipoCustodia],
  );
  const esPuerto = form.tipoCustodia === 'PUERTO';
  const esHacienda = form.tipoCustodia === 'HACIENDA';
  /** Campos configurados de un bloque; `prefijo` arma el id de cada uno (para llevar a la persona hasta el que falta). */
  const bloqueCampos = (lista: CampoGuia[], valores: Record<string, ValorCampo>, poner: (id: string, v: ValorCampo) => void, prefijo: string) =>
    lista.length > 0 && (
      <div className="form-row">
        {lista.map((c) => (
          <CampoInput
            key={c.id} campo={c} valor={valores[String(c.id)]} onChange={(v) => poner(String(c.id), v)}
            id={ID(`${prefijo}-${c.id}`)} error={mensajeDe(`${prefijo}-${c.id}`)}
          />
        ))}
      </div>
    );

  const titulo = editando
    ? `Editar custodia ${custodia.numeroGuia}`
    : copiaDe ? `Nueva custodia (copia de ${copiaDe.numeroGuia})` : 'Nueva custodia';
  const descripcion = editando
    ? (custodia.estado === 'LLEGO' && !bloqueo
      ? 'Este viaje ya llegó: si cambias el tipo o el personal, cambia también lo que se paga en Contabilidad.'
      : 'Corrige los datos del viaje. Su estado se cambia desde el listado.')
    : copiaDe
      ? 'Se copiaron el cliente, la ruta, el personal y los datos del servicio. Las fechas y el número de guía del cliente quedan vacíos, y los sellos no se copian (los anota el custodio en cada viaje): complétalos para este viaje.'
      : 'Registra un viaje de custodia como en la hoja de ruta. Después de guardarlo podrás descargar su orden en PDF.';

  return (
    <FormModal
      title={titulo}
      descripcion={descripcion}
      onClose={pedirCierre}
      onSubmit={handleSubmit}
      submitLabel={editando ? 'Guardar cambios' : 'Registrar custodia'}
      saving={saving}
      error={error}
      ancho={940}
      faltan={faltan}
      onIrACampo={() => setIntentado(true)}
      alineado
    >
      {bloqueo && (
        <div className="custodia-bloqueo" role="status">
          {bloqueo} Mientras tanto puedes corregir los demás datos (observaciones, guía, placa, direcciones…).
        </div>
      )}
      {borradorRecuperado && (
        <div className="custodia-borrador" role="status">
          <span>Recuperamos lo que estabas escribiendo.</span>
          <button type="button" className="btn-secondary" style={{ padding: '4px 12px', fontSize: '0.8rem' }} onClick={descartarBorrador}>
            Descartar borrador
          </button>
        </div>
      )}
      {inicial.avisoViejo && <div style={{ fontSize: '0.8rem', color: '#2b6cb0', background: '#ebf4ff', borderRadius: 8, padding: '8px 12px' }}>{inicial.avisoViejo}</div>}
      {avisoCarga && <div style={{ fontSize: '0.8rem', color: '#b7791f', background: '#fffbeb', borderRadius: 8, padding: '8px 12px' }}>{avisoCarga}</div>}

      {/* 1. Servicio */}
      <Bloque titulo="Servicio" tono="neutro">
        <div className="form-row">
          <div className="form-group" style={{ minWidth: 190 }}>
            <label htmlFor={ID('tipo')}>Tipo de servicio *</label>
            <Fijo si={!!bloqueo}>
<Selector id={ID('tipo')} name="tipoCustodia" value={form.tipoCustodia} onChange={onInput}>
              <option value="HACIENDA">Hacienda</option>
              <option value="PUERTO">Contenedores</option>
              <option value="VIP">VIP</option>
            </Selector>
</Fijo>
          </div>
          <div className="form-group" style={grupo}>
            <label>Número de guía</label>
            <div
              aria-label="Número de guía"
              style={{
                display: 'flex', alignItems: 'center', minHeight: 48, boxSizing: 'border-box', padding: '0 16px',
                border: '2px solid #e2e8f0', borderRadius: 12, background: '#fff', color: '#1e3a5f', fontWeight: 700, letterSpacing: '0.02em',
              }}
            >
              {editando ? custodia.numeroGuia : siguienteGuia || 'Automático'}
            </div>
            {!editando && siguienteGuia && <span style={ayudaChica}>Automático: se asigna al guardar</span>}
          </div>
          <div className="form-group" style={grupo}>
            <label htmlFor={ID('numeroGuiaCliente')} title="El número que el propio cliente le da a este servicio">Guía del cliente</label>
            <input
              id={ID('numeroGuiaCliente')} name="numeroGuiaCliente" value={form.numeroGuiaCliente} onChange={onInput}
              maxLength={MAX_GUIA_CLIENTE} placeholder="Ej: PED-45821"
            />
          </div>
          <div className="form-group" style={grupo}>
            <label htmlFor={ID('patrulla')}>Patrulla</label>
            <input id={ID('patrulla')} name="patrulla" value={form.patrulla} onChange={onInput} placeholder="Ej: P-07" />
          </div>
          <div className="form-group" style={grupo}>
            <label htmlFor={ID('placa')} title="Placa del vehículo de Gemeseg">Placa del vehículo</label>
            <input id={ID('placa')} name="placa" value={form.placa} onChange={onInput} placeholder="Ej: GEM-101" />
            <AvisoCampo aviso={avisoPlaca(form.placa)} />
          </div>
        </div>
        <div className="form-row">
          <div id={ID('cliente')} className={`form-group${mensajeDe('cliente') ? ' campo-invalido' : ''}`} style={{ minWidth: 280 }}>
            <label>Cliente <span style={{ color: "#c53030" }}>*</span></label>
            <Fijo si={!!bloqueo}>
<ClienteSelect
              value={{ id: form.clienteId, nombre: form.clienteNombre }}
              onChange={(c) => {
                setContactos(c?.contactos ?? []);
                cambiar({ clienteId: c?.id ?? null, clienteNombre: c?.name ?? '' });
              }}
            />
</Fijo>
            {mensajeDe('cliente') && <MensajeError mensaje={mensajeDe('cliente')} />}
          </div>
          <div className="form-group" style={grupo}>
            <label htmlFor={ID('ruta')}>Ruta (opcional)</label>
            <Selector id={ID('ruta')} value={form.rutaId ?? ''} onChange={(e) => elegirRuta(e.target.value)}>
              <option value="">Sin ruta</option>
              {rutas.map((r) => <option key={r.id} value={r.id}>{r.nombre}{r.activo ? '' : ' (desactivada)'}</option>)}
            </Selector>
          </div>
        </div>
        <div className="form-row">
          {contactos.length > 0 && (
            <div className="form-group" style={grupo}>
              <label>Contacto del cliente</label>
              <Selector value="" onChange={(e) => elegirContacto(e.target.value)}>
                <option value="">Elegir un contacto...</option>
                {contactos.map((c) => <option key={c.id} value={c.id}>{c.name}{c.role ? ` (${c.role})` : ''}</option>)}
              </Selector>
            </div>
          )}
          <div className="form-group" style={grupo}>
            <label htmlFor={ID('contactoNombre')}>Contacto en sitio</label>
            <input id={ID('contactoNombre')} name="contactoNombre" value={form.contactoNombre} onChange={onInput} placeholder="Ej: María Pérez" />
          </div>
          <div className="form-group" style={grupo}>
            <label htmlFor={ID('contactoTelefono')}>Teléfono del contacto</label>
            <input id={ID('contactoTelefono')} name="contactoTelefono" value={form.contactoTelefono} onChange={onInput} placeholder="Ej: 0991234567" />
            <AvisoCampo aviso={avisoTelefono(form.contactoTelefono)} />
          </div>
        </div>
      </Bloque>

      {/* 2. Salida y llegada: dos tarjetas lado a lado */}
      <Bloque titulo="Salida y llegada" tono="neutro">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 12 }}>
          <div style={subtarjeta}>
            <strong style={{ fontSize: '0.85rem', color: '#1e3a5f' }}>Salida</strong>
            <Fijo si={!!bloqueo}>
<div style={dosColumnas}>
              <div className="form-group" style={{ minWidth: 0 }}>
                <label htmlFor={ID('fechaSalida')}>Fecha de salida</label>
                <DateInput id={ID('fechaSalida')} value={form.fechaSalida} onChange={(v) => cambiar({ fechaSalida: v })} className={marca('fechaSalida')} />
              </div>
              <div className="form-group" style={{ minWidth: 0 }}>
                <label htmlFor={ID('horaSalida')}>Hora de salida</label>
                <HoraInput id={ID('horaSalida')} name="horaSalida" value={form.horaSalida} onChange={(v) => cambiar({ horaSalida: v })} className={marca('horaSalida')} />
              </div>
            </div>
            {(mensajeDe('fechaSalida') || mensajeDe('horaSalida')) && <MensajeError mensaje={mensajeDe('fechaSalida') ?? mensajeDe('horaSalida')} />}
            </Fijo>
            <div className="form-group" style={{ minWidth: 0 }}>
              <label htmlFor={ID('ciudadSalida')}>Ciudad de salida</label>
              <input id={ID('ciudadSalida')} name="ciudadSalida" value={form.ciudadSalida} onChange={onInput} placeholder="Ej: Guayaquil" />
            </div>
            <SalidaViaje
              id={ID('direccionSalida')}
              clienteId={form.clienteId}
              valor={form.direccionSalida}
              punto={form.salidaPunto}
              esNuevo={!editando}
              viajeId={custodia?.id}
              copiaDeId={copiaDe?.id}
              onCambio={cambiar}
            />
          </div>
          <div style={subtarjeta}>
            <strong style={{ fontSize: '0.85rem', color: '#1e3a5f' }}>Llegada</strong>
            <span style={{ ...ayudaChica, marginTop: -8 }}>Si todavía no se sabe el destino, déjalo vacío: se puede completar después.</span>
            <Fijo si={!!bloqueo}>
<div style={dosColumnas}>
              <div className="form-group" style={{ minWidth: 0 }}>
                <label htmlFor={ID('fechaLlegada')}>Fecha de llegada</label>
                <DateInput
                  id={ID('fechaLlegada')}
                  value={form.fechaLlegada}
                  onChange={(v) => cambiar({ fechaLlegada: v })}
                  min={form.fechaSalida || undefined}
                  className={llegadaAntes || mensajeDe('fechaLlegada') ? 'input-error' : undefined}
                />
              </div>
              <div className="form-group" style={{ minWidth: 0 }}>
                <label htmlFor={ID('horaLlegada')}>Hora de llegada</label>
                <HoraInput id={ID('horaLlegada')} name="horaLlegada" value={form.horaLlegada} onChange={(v) => cambiar({ horaLlegada: v })} className={llegadaAntes || mensajeDe('horaLlegada') ? 'input-error' : undefined} />
              </div>
            </div>
            {llegadaAntes
              ? <span className="field-error" role="alert" style={{ marginTop: -4 }}>La llegada no puede ser antes de la salida.</span>
              : (mensajeDe('fechaLlegada') || mensajeDe('horaLlegada')) && <MensajeError mensaje={mensajeDe('fechaLlegada') ?? mensajeDe('horaLlegada')} />}
            </Fijo>
            <div className="form-group" style={{ minWidth: 0 }}>
              <label htmlFor={ID('ciudadLlegada')}>Ciudad de llegada (opcional)</label>
              <input id={ID('ciudadLlegada')} name="ciudadLlegada" value={form.ciudadLlegada} onChange={onInput} placeholder="Ej: Machala" />
            </div>
            <div className="form-group" style={{ minWidth: 0 }}>
              <label htmlFor={ID('direccionLlegada')}>Dirección de llegada (opcional)</label>
              <input id={ID('direccionLlegada')} name="direccionLlegada" value={form.direccionLlegada} onChange={onInput} placeholder="Ej: Av. Bolívar y Sucre, bodega 2" />
            </div>
          </div>
        </div>
      </Bloque>

      {/* 3. Personal */}
      <Bloque
        titulo="Personal asignado"
        tono="neutro"
        ayuda="Escribe para buscar por nombre o cédula entre los guardias del listado propio de Operaciones y Custodias (la cédula es opcional: quien aún no la tiene aparece como «Sin cédula»). Si alguien no está, usa «Créalo aquí» al pie de la lista. Puedes agregar hasta 4 custodios."
      >
        <Fijo si={!!bloqueo}>
        <div className="form-row" id={ID('personal')}>
          <div id={ID('chofer')} className={`form-group${mensajeDe('chofer') ? ' campo-invalido' : ''}`} style={grupoPersonal}>
            <EmpleadoSelect
              label="Chofer"
              cargoNuevo="Chofer"
              value={form.chofer}
              // El chofer queda a cargo por defecto; si ya se eligió a otro, se respeta.
              onChange={(v) => setForm((f) => ({ ...f, chofer: v, custodioACargo: f.custodioACargo || (v.nombre.trim() ? 'chofer' : '') }))}
              excludeCedulas={form.custodios.map((c) => c.cedula).filter(Boolean)}
              excludeNombres={nombresCustodios}
              permitirCrear
              required
            />
            <MensajeError mensaje={mensajeDe('chofer')} />
          </div>
          {form.custodios.map((c, i) => {
            const otros = [form.chofer, ...form.custodios.filter((_, j) => j !== i)];
            return (
              <div id={ID(`custodio-${i}`)} className={`form-group${mensajeDe(`custodio-${i}`) ? ' campo-invalido' : ''}`} style={grupoPersonal} key={i}>
                <EmpleadoSelect
                  label={`Custodio ${i + 1}`}
                  value={c}
                  onChange={(v) => setCustodio(i, v)}
                  excludeCedulas={otros.map((p) => p.cedula).filter(Boolean)}
                  excludeNombres={otros.map((p) => p.nombre)}
                  permitirCrear
                  required
                />
                <MensajeError mensaje={mensajeDe(`custodio-${i}`)} />
              </div>
            );
          })}
        </div>
        <MensajeError mensaje={mensajeDe('personal')} />
        <div style={{ display: 'flex', gap: 8 }}>
          {form.custodios.length < 4 && (
            <button type="button" className="btn-secondary" style={{ padding: '6px 14px', fontSize: '0.82rem' }} onClick={agregarCustodio}>
              <Plus size={14} /> Agregar custodio
            </button>
          )}
          {form.custodios.length > 2 && (
            <button type="button" className="btn-secondary" style={{ padding: '6px 14px', fontSize: '0.82rem' }} onClick={quitarUltimoCustodio}>
              Quitar custodio {form.custodios.length}
            </button>
          )}
        </div>
        </Fijo>
      </Bloque>

      {/* 3b. Custodio a cargo y marcaciones (Fase 2) */}
      <Bloque
        titulo="Custodio a cargo"
        tono="neutro"
        ayuda="Por defecto va a cargo el chofer; puedes cambiarlo por un custodio. Solo quien va a cargo ve y llena el viaje en su celular (entra con su cédula y su PIN). Si lo cambias, el anterior deja de verlo."
      >
        <div className="form-row">
          <div className="form-group" style={{ minWidth: 240 }}>
            <label htmlFor={ID('custodioACargo')}>Custodio a cargo <span style={{ color: '#c53030' }}>*</span></label>
            <Selector
              id={ID('custodioACargo')}
              className={marca('custodioACargo')}
              value={form.custodioACargo}
              onChange={(e) => cambiar({ custodioACargo: e.target.value as '' | RolCustodio })}
            >
              <option value="">Elegir...</option>
              {personasDelViaje.map((p) => <option key={p.rol} value={p.rol}>{p.etiqueta} · {p.nombre}{cedulaMostrable(p.cedula) ? ` (${p.cedula})` : ''}</option>)}
            </Selector>
            <MensajeError mensaje={mensajeDe('custodioACargo')} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group" style={{ minWidth: 240 }}>
            <label htmlFor={ID('intervaloSel')}>Marcar cada</label>
            <Selector
              id={ID('intervaloSel')}
              value={form.intervaloSel}
              onChange={(e) => cambiar({ intervaloSel: e.target.value, ...(e.target.value === 'otro' ? {} : { intervaloOtro: '' }) })}
            >
              <option value="">Lo configurado{configFirmas ? ` (${configFirmas.intervaloMarcacionMin} min)` : ''}</option>
              {INTERVALOS_MARCACION_SUGERIDOS.map((n) => <option key={n} value={String(n)}>{n} min</option>)}
              <option value="otro">Otro…</option>
            </Selector>
            <span style={{ fontSize: '0.72rem', color: '#a0aec0' }}>Cada cuántos minutos el custodio marca «todo en orden» mientras va en camino.</span>
          </div>
          {form.intervaloSel === 'otro' && (
            <div className="form-group" style={{ minWidth: 240 }}>
              <label htmlFor={ID('intervaloOtro')}>Minutos entre marcaciones *</label>
              <input
                id={ID('intervaloOtro')} className={marca('intervaloOtro')} type="number" inputMode="numeric" min={1} max={240} step={1}
                value={form.intervaloOtro} onChange={(e) => cambiar({ intervaloOtro: e.target.value })} placeholder="Ej: 45"
              />
              <MensajeError mensaje={mensajeDe('intervaloOtro')} />
            </div>
          )}
        </div>
        {avisosPin.map((a) => (
          <div key={a} style={{ fontSize: '0.8rem', color: '#b7791f', background: '#fffbeb', borderRadius: 8, padding: '8px 12px' }}>{a}</div>
        ))}
      </Bloque>

      {/* 4. Contenedores (puerto) */}
      {esPuerto && (
        <Bloque
          titulo="Contenedores"
          tono="azul"
          ayuda={`Hasta ${MAX_CONTENEDORES}. Puedes dejarlos vacíos: el custodio los anota en campo y es obligatorio que haya al menos uno antes de llegar. Si registras uno, su número es obligatorio. El chofer del cabezal no es personal de Gemeseg: se escribe a mano.`}
        >
          {(form.sellosViaje ?? []).length > 0 && form.contenedores.length > 1 && (
            <div style={{ ...tarjeta, borderColor: '#fbd38d', background: '#fffaf0' }} role="status" data-testid="sellos-sin-contenedor">
              <strong style={{ fontSize: '0.85rem', color: '#975a16' }}>Sellos sin contenedor asignado ({form.sellosViaje.length})</strong>
              <p style={{ ...ayudaChica, margin: '2px 0 8px' }}>Estos sellos se anotaron antes de que cada sello fuera de un contenedor. No se pierde ninguno: elige a qué contenedor pertenece cada uno.</p>
              {form.sellosViaje.map((s, k) => (
                <div key={s.id} className="form-row" style={{ alignItems: 'flex-end', marginBottom: 6 }}>
                  <div className="form-group" style={{ minWidth: 200 }}>
                    <label htmlFor={ID(`sello-suelto-${k}`)}>{s.tipo}{s.numero ? ` · ${s.numero}` : ''}</label>
                    <Selector
                      id={ID(`sello-suelto-${k}`)} value=""
                      onChange={(e) => {
                        const j = Number(e.target.value);
                        if (!Number.isInteger(j)) return;
                        setForm((f) => ({
                          ...f,
                          sellosViaje: f.sellosViaje.filter((x) => x.id !== s.id),
                          contenedores: f.contenedores.map((c, ci) => (ci === j ? { ...c, sellos: [...(c.sellos ?? []), s] } : c)),
                        }));
                      }}
                    >
                      <option value="">Elegir contenedor…</option>
                      {form.contenedores.map((c, ci) => <option key={ci} value={String(ci)}>{ci + 1} · {c.numero.trim() || 'sin número'}</option>)}
                    </Selector>
                  </div>
                </div>
              ))}
            </div>
          )}
          {form.contenedores.map((c, i) => (
            <div key={i} style={tarjeta}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: '0.85rem', color: '#1e3a5f' }}>Contenedor {i + 1}{i > 0 ? ' (opcional)' : ''}</strong>
                {(
                  <button
                    type="button" className="btn-secondary icon-btn" title={`Quitar contenedor ${i + 1}`} aria-label={`Quitar contenedor ${i + 1}`}
                    onClick={() => setForm((f) => ({ ...f, contenedores: f.contenedores.filter((_, j) => j !== i) }))}
                  >
                    <Trash2 size={14} color="#c53030" />
                  </button>
                )}
              </div>
              <p style={{ ...ayudaChica, margin: '-4px 0 8px' }}>Lo completa el custodio en campo: guía, lote, chofer del cabezal, cabina y sellos. Si ya lo sabes, puedes adelantarlo.</p>
              <div className="form-row">
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`contenedor-${i}-numero`)}>N.º de contenedor{contenedorUsado(c) ? ' *' : ''}</label>
                  <input
                    id={ID(`contenedor-${i}-numero`)} className={marca(`contenedor-${i}-numero`)}
                    value={c.numero} onChange={(e) => setContenedor(i, { numero: e.target.value })} placeholder="Ej: CSQU3054383"
                  />
                  <MensajeError mensaje={mensajeDe(`contenedor-${i}-numero`)} />
                  <AvisoCampo aviso={avisoContenedor(c.numero)} />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`contenedor-${i}-guia`)}>Guía</label>
                  <input id={ID(`contenedor-${i}-guia`)} value={c.guia} onChange={(e) => setContenedor(i, { guia: e.target.value })} placeholder="Ej: 0012345" />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`contenedor-${i}-lote`)}>Lote</label>
                  <input id={ID(`contenedor-${i}-lote`)} value={c.lote} onChange={(e) => setContenedor(i, { lote: e.target.value })} placeholder="Ej: L-2045" />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group" style={{ minWidth: 200 }}>
                  <label htmlFor={ID(`contenedor-${i}-chofer`)}>Chofer del cabezal</label>
                  <input id={ID(`contenedor-${i}-chofer`)} value={c.choferNombre} onChange={(e) => setContenedor(i, { choferNombre: e.target.value })} placeholder="Ej: Juan Pérez" />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`contenedor-${i}-cedula`)}>Cédula del chofer</label>
                  <input id={ID(`contenedor-${i}-cedula`)} value={c.choferCedula} onChange={(e) => setContenedor(i, { choferCedula: e.target.value })} placeholder="Ej: 0912345675" />
                  <AvisoCampo aviso={avisoCedula(c.choferCedula)} />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`contenedor-${i}-placa`)}>Placa del cabezal</label>
                  <input id={ID(`contenedor-${i}-placa`)} value={c.placaCabezal} onChange={(e) => setContenedor(i, { placaCabezal: e.target.value })} placeholder="Ej: ABC-1234" />
                  <AvisoCampo aviso={avisoPlaca(c.placaCabezal)} />
                </div>
              </div>
              {bloqueCampos(camposContenedor, c.campos, (id, v) => setContenedor(i, { campos: { ...c.campos, [id]: v } }), `contenedor-${i}-campo`)}
              <SellosDelContenedor
                sellos={c.sellos ?? []} tipos={tiposSello} idBase={ID(`contenedor-${i}-sello`)} nuevoId={nuevoUuid}
                maximoRestante={MAX_SELLOS - form.contenedores.reduce((n, x) => n + (x.sellos ?? []).length, 0) - (form.sellosViaje ?? []).length}
                onChange={(sellos) => setContenedor(i, { sellos })}
              />
              <div className="form-row" style={{ paddingTop: 10, borderTop: '1px dashed #e2e8f0' }}>
                <div className="form-group" style={{ minWidth: 200 }}>
                  <label htmlFor={ID(`contenedor-${i}-cabina`)}>Custodio de cabina interna</label>
                  <Selector
                    id={ID(`contenedor-${i}-cabina`)} className={marca(`contenedor-${i}-cabina`)}
                    value={c.cabinaCustodio} onChange={(e) => setContenedor(i, { cabinaCustodio: e.target.value as RefCustodio | '' })}
                  >
                    <option value="">Sin elegir</option>
                    {custodiosConNombre.map((x) => <option key={x.ref} value={x.ref}>{x.etiqueta}: {x.nombre}</option>)}
                  </Selector>
                  <MensajeError mensaje={mensajeDe(`contenedor-${i}-cabina`)} />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`contenedor-${i}-cabina-placa`)}>Placa del vehículo</label>
                  <input id={ID(`contenedor-${i}-cabina-placa`)} value={c.cabinaPlaca} onChange={(e) => setContenedor(i, { cabinaPlaca: e.target.value })} placeholder="Ej: GEM-102" />
                  <AvisoCampo aviso={avisoPlaca(c.cabinaPlaca)} />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`contenedor-${i}-cabina-tipo`)}>Tipo de vehículo</label>
                  <input id={ID(`contenedor-${i}-cabina-tipo`)} value={c.cabinaTipo} onChange={(e) => setContenedor(i, { cabinaTipo: e.target.value })} placeholder="Ej: Camioneta" />
                </div>
              </div>
            </div>
          ))}
          {form.contenedores.length < MAX_CONTENEDORES && (
            <button
              id={ID('contenedor-agregar')} type="button" className="btn-secondary" style={{ alignSelf: 'flex-start', padding: '6px 14px', fontSize: '0.82rem' }}
              onClick={() => setForm((f) => ({ ...f, contenedores: [...f.contenedores, contenedorVacio()] }))}
            >
              <Plus size={14} /> Agregar contenedor
            </button>
          )}
        </Bloque>
      )}

      {/* 5. Furgón y haciendas */}
      {esHacienda && (
        <Bloque titulo="Furgón" tono="amarillo">
          <div className="form-row">
            <div className="form-group" style={grupo}>
              <label htmlFor={ID('furgonPlaca')}>Placa del furgón</label>
              <input id={ID('furgonPlaca')} name="furgonPlaca" value={form.furgonPlaca} onChange={onInput} placeholder="Ej: ABC-1234" />
              <AvisoCampo aviso={avisoPlaca(form.furgonPlaca)} />
            </div>
            <div className="form-group" style={{ minWidth: 200 }}>
              <label htmlFor={ID('furgonChoferNombre')}>Chofer del furgón</label>
              <input id={ID('furgonChoferNombre')} name="furgonChoferNombre" value={form.furgonChoferNombre} onChange={onInput} placeholder="Ej: Juan Pérez" />
            </div>
            <div className="form-group" style={grupo}>
              <label htmlFor={ID('furgonChoferCedula')}>Cédula del chofer</label>
              <input id={ID('furgonChoferCedula')} name="furgonChoferCedula" value={form.furgonChoferCedula} onChange={onInput} placeholder="Ej: 0912345675" />
              <AvisoCampo aviso={avisoCedula(form.furgonChoferCedula)} />
            </div>
          </div>

          <h3 style={{ ...subtitulo, margin: '8px 0 -6px' }}>Haciendas</h3>
          <p style={{ ...ayudaTxt, margin: 0 }}>Hasta {MAX_HACIENDAS}. Puedes dejarlas vacías: el custodio las anota en campo (nombre y sacos) y debe haber al menos una antes de llegar.</p>
          {form.haciendas.map((h, i) => (
            <div key={i} style={tarjeta}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: '0.85rem', color: '#1e3a5f' }}>Hacienda {i + 1}{i > 0 ? ' (opcional)' : ''}</strong>
                {(
                  <button
                    type="button" className="btn-secondary icon-btn" title={`Quitar hacienda ${i + 1}`} aria-label={`Quitar hacienda ${i + 1}`}
                    onClick={() => setForm((f) => ({ ...f, haciendas: f.haciendas.filter((_, j) => j !== i) }))}
                  >
                    <Trash2 size={14} color="#c53030" />
                  </button>
                )}
              </div>
              <p style={{ ...ayudaChica, margin: '-4px 0 8px' }}>Lo completa el custodio en campo: guía y demás datos de la carga. Si ya lo sabes, puedes adelantarlo.</p>
              <div className="form-row">
                <div className="form-group" style={{ minWidth: 220 }}>
                  <label htmlFor={ID(`hacienda-${i}-nombre`)}>Nombre de la hacienda{haciendaUsada(h) ? ' *' : ''}</label>
                  <input
                    id={ID(`hacienda-${i}-nombre`)} className={marca(`hacienda-${i}-nombre`)}
                    value={h.nombre} onChange={(e) => setHacienda(i, { nombre: e.target.value })} placeholder="Ej: La Esperanza"
                  />
                  <MensajeError mensaje={mensajeDe(`hacienda-${i}-nombre`)} />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`hacienda-${i}-guia`)}>Guía</label>
                  <input id={ID(`hacienda-${i}-guia`)} value={h.guia} onChange={(e) => setHacienda(i, { guia: e.target.value })} placeholder="Ej: 0012345" />
                </div>
                <div className="form-group" style={grupo}>
                  <label htmlFor={ID(`hacienda-${i}-sacos`)}>Sacos</label>
                  <input
                    id={ID(`hacienda-${i}-sacos`)} className={marca(`hacienda-${i}-sacos`)}
                    type="number" min="0" value={h.sacos} onChange={(e) => setHacienda(i, { sacos: e.target.value })} placeholder="Ej: 120"
                  />
                  <MensajeError mensaje={mensajeDe(`hacienda-${i}-sacos`)} />
                </div>
              </div>
              {bloqueCampos(camposHacienda, h.campos, (id, v) => setHacienda(i, { campos: { ...h.campos, [id]: v } }), `hacienda-${i}-campo`)}
            </div>
          ))}
          {form.haciendas.length < MAX_HACIENDAS && (
            <button
              id={ID('hacienda-agregar')} type="button" className="btn-secondary" style={{ alignSelf: 'flex-start', padding: '6px 14px', fontSize: '0.82rem' }}
              onClick={() => setForm((f) => ({ ...f, haciendas: [...f.haciendas, haciendaVacia()] }))}
            >
              <Plus size={14} /> Agregar hacienda
            </button>
          )}
        </Bloque>
      )}

      {/* 6. Campos generales configurados */}
      {camposGenerales.length > 0 && (
        <Bloque titulo="Otros datos de la guía" tono="neutro">
          {bloqueCampos(camposGenerales, form.camposGenerales, (id, v) => setForm((f) => ({ ...f, camposGenerales: { ...f.camposGenerales, [id]: v } })), 'general')}
        </Bloque>
      )}

      {/* 7. Firma */}
      <Bloque titulo="Firma del cliente" tono="neutro">
        <div className="form-row">
          <div className="form-group" style={{ minWidth: 260, maxWidth: 360 }}>
            <label htmlFor={ID('firmaMomento')}>Momento de la firma</label>
            <Selector id={ID('firmaMomento')} name="firmaMomento" value={form.firmaMomento} onChange={onInput}>
              <option value="">{firmaDeConfig ? `${etiquetaMomento(firmaDeConfig.momento)} (lo configurado)` : 'Lo configurado'}</option>
              <option value="SALIDA">Al salir</option>
              <option value="LLEGADA">Al llegar</option>
              <option value="AMBOS">En los dos momentos</option>
            </Selector>
            {form.firmaMomento ? (
              <span style={ayudaChica}>
                Solo para este viaje.{firmaDeConfig && ` Lo configurado sería: ${fraseFirma(firmaDeConfig.momento)}.`}
              </span>
            ) : (
              <span style={ayudaChica}>
                {firmaDeConfig
                  ? `${textoFirmaConfigurada(firmaDeConfig, form.clienteNombre, form.tipoCustodia)}. Cámbialo solo si este viaje es distinto.`
                  : 'Se aplica la configuración del cliente, del tipo de servicio o de la empresa.'}
              </span>
            )}
          </div>
        </div>
      </Bloque>

      {/* 8. Observaciones */}
      <div className="form-group">
        <label htmlFor={ID('observaciones')}>Observaciones (opcional)</label>
        <textarea id={ID('observaciones')} name="observaciones" value={form.observaciones} onChange={onInput} rows={2} placeholder="Ej: El cliente pide llamar 30 minutos antes de llegar." />
      </div>

      {/* El mismo aviso «¿Descartar lo escrito?» que en todo el módulo. «Seguir editando» conserva el borrador. */}
      {confirmandoCierre && (
        <ConfirmDialog
          title="¿Descartar lo escrito?"
          message="Si sales ahora, lo que escribiste no se guardará."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { sinBorradorRef.current = true; borrarBorradorLocal(claveBorr); setConfirmandoCierre(false); onClose(); }}
          onCancel={() => setConfirmandoCierre(false)}
        />
      )}
    </FormModal>
  );
}
