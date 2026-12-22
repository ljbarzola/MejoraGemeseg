import { useState } from 'react';
import { Camera, ChevronRight, Package, Plus, Tag } from 'lucide-react';
import type { CambioGuia, OperacionCarga } from '../../types/custodiaCampo';
import {
  MAX_CONTENEDORES, MAX_HACIENDAS, MAX_NUMERO_SELLO, MAX_SELLOS, MAX_TIPO_SELLO, TIPOS_SELLO_DEFECTO,
  type CampoGuia, type EstadoSello, type SelloGuia, type ValorCampo,
} from '../../types/custodiaGuia';
import { nuevoUuid } from '../../utils/colaCampo';
import { camposDeContenedor, camposDeHacienda, vacio } from '../../utils/guiaCampo';
import { avisoContenedor, avisoPlaca } from '../../utils/validacionDatos';
import type { VistaViaje } from './PantallaViaje';
import Campo, { Req } from './Campo';
import { FotoEnHoja, useFotoLocal, type FotoLocal } from './FotoEnHoja';
import Hoja from './Hoja';
import { AvisoBorrador, useBorrador } from './borrador';
import CampoTextoDictado from './Dictado';
import { Entrada } from './DatosGuia';
import Selector from '../common/Selector';

/**
 * La carga que llena el custodio desde el celular (2026-12-03): los contenedores y sus sellos (viajes de Puerto) y las
 * haciendas (viajes de Hacienda, con sus propios campos). Los sellos son de los contenedores: solo existen en Puerto (2026-12-17). Lo que la oficina ya escribió aparece lleno y se puede
 * corregir; lo que falta se agrega. Todo se guarda primero en la cola del celular, así que funciona sin señal.
 */

/** Qué hoja se abre desde la tarjeta (PantallaViaje la recuerda para volver a abrirla si la página se recarga). */
export type HojaCarga =
  /** `contenedor`: el contenedor donde se agrega el sello nuevo (se elige al tocar «Agregar sello» dentro del contenedor). */
  | { tipo: 'sello'; id: string | null; contenedor?: number }
  | { tipo: 'contenedor'; indice: number }
  | { tipo: 'hacienda'; indice: number };

/** Las fotos de los sellos se guardan junto con la operación; la hoja avisa si salió bien (si no, el borrador queda). */
export type GuardarCarga = (
  operaciones: OperacionCarga[],
  foto: { foto: FotoLocal; uuid: string; etiqueta: string } | null,
) => Promise<boolean>;

const MARCA_OTRO = '__otro__';

const CHIP_ESTADO: Partial<Record<EstadoSello, { texto: string; clase: string }>> = {
  POR_CONFIRMAR: { texto: 'De la oficina · por confirmar', clase: 'cp-chip cp-chip--aviso' },
  CONFIRMADO: { texto: 'Confirmado', clase: 'cp-chip cp-chip--ok' },
  CORREGIDO: { texto: 'Corregido', clase: 'cp-chip cp-chip--ok' },
};

/** La hacienda (o el contenedor) `i` tiene campos obligatorios sin llenar. */
function faltaCampos(vista: VistaViaje, i: number, bloque: 'HACIENDA' | 'CONTENEDOR' = 'HACIENDA'): boolean {
  const { campos, valores } = (bloque === 'HACIENDA' ? camposDeHacienda : camposDeContenedor)(vista.viaje.tipo, vista.viaje.campos ?? [], vista.guia, i);
  return campos.some((c) => c.obligatorio && vacio(valores[String(c.id)]));
}

/** «Contenedor 2 · MSCU1234565» o «Sin contenedor asignado» (sello viejo de un viaje con varios contenedores). */
export function dondeVaElSello(s: Pick<SelloGuia, 'contenedor'>, contenedores: { numero: string }[]): string {
  if (s.contenedor === null || s.contenedor === undefined) return contenedores.length ? 'Sin contenedor asignado' : '';
  const c = contenedores[s.contenedor];
  return `Contenedor ${s.contenedor + 1}${c?.numero ? ` · ${c.numero}` : ''}`;
}

// ───────────────────────────── La tarjeta de la pantalla ─────────────────────────────

export function TarjetaCarga({ vista, ocupado, onAbrir, onConfirmarOficina }: {
  vista: VistaViaje;
  ocupado: boolean;
  onAbrir: (h: HojaCarga) => void;
  onConfirmarOficina: (sellos: SelloGuia[]) => void;
}) {
  const tipo = vista.viaje.tipo;
  const contenedores = vista.guia.contenedores ?? [];
  const haciendas = vista.guia.haciendas ?? [];
  const sellos = vista.guia.sellos ?? [];
  const porConfirmar = sellos.filter((s) => s.estado === 'POR_CONFIRMAR');
  const conFoto = (s: SelloGuia) => !!s.fotoUuid;
  // Cada sello va dentro de su contenedor. Los viejos que no se pueden ubicar (varios contenedores) salen aparte, sin perderse.
  const sellosDe = (i: number) => sellos.filter((s) => s.contenedor === i);
  const sinAsignar = sellos.filter((s) => s.contenedor === null || s.contenedor === undefined || s.contenedor >= contenedores.length);
  const filaSello = (s: SelloGuia) => {
    const chip = CHIP_ESTADO[s.estado];
    return (
      <button key={s.id} type="button" className="cp-fila" disabled={ocupado} onClick={() => onAbrir({ tipo: 'sello', id: s.id })}>
        <Tag size={22} aria-hidden="true" />
        <span className="cp-fila-info">
          <strong>{s.numero ? `${s.tipo} · ${s.numero}` : `${s.tipo} · sin número`}</strong>
          {chip && <span className={chip.clase}>{chip.texto}</span>}
        </span>
        {conFoto(s) && <Camera size={20} color="#15803d" aria-label="Tiene foto" />}
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    );
  };
  const titulo = tipo === 'PUERTO' ? 'Contenedores y sellos' : tipo === 'HACIENDA' ? 'Haciendas' : 'Carga';

  return (
    <section className="cp-card" id="carga-sellos">
      <h2>{titulo}</h2>
      <p className="cp-texto">Anota lo que ves en la carga. Lo que la oficina ya escribió aparece lleno: corrígelo si no coincide.</p>

      {tipo === 'PUERTO' && (
        <div className="cp-lista">
          <h3>Contenedores ({contenedores.length} de {MAX_CONTENEDORES})</h3>
          {porConfirmar.length > 0 && (
            <div className="cp-msg cp-msg--aviso" role="status">
              La oficina ya anotó {porConfirmar.length === 1 ? '1 sello' : `${porConfirmar.length} sellos`}. Revisa que coincidan con lo que ves en cada contenedor.
              <div><button type="button" disabled={ocupado} onClick={() => onConfirmarOficina(porConfirmar)}>Coinciden, confirmar</button></div>
            </div>
          )}
          {contenedores.map((c, i) => {
            const delContenedor = sellosDe(i);
            return (
              <div key={i} className="cp-contenedor-bloque" data-testid={`contenedor-${i}`}>
                <button type="button" className="cp-fila" disabled={ocupado} onClick={() => onAbrir({ tipo: 'contenedor', indice: i })}>
                  <Package size={22} aria-hidden="true" />
                  <span className="cp-fila-info">
                    <strong>{i + 1}. {c.numero || 'Sin número'}</strong>
                    <small>{[c.choferNombre, c.placaCabezal, c.guia && `Guía ${c.guia}`, faltaCampos(vista, i, 'CONTENEDOR') && 'Faltan datos'].filter(Boolean).join(' · ') || 'Toca para completar'}</small>
                  </span>
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
                <div className="cp-lista cp-contenedor-sellos">
                  <h4>Sellos de este contenedor ({delContenedor.length})</h4>
                  {delContenedor.map(filaSello)}
                  {delContenedor.length === 0 && <p className="cp-texto">Todavía no tiene sellos. Agrégalos uno por uno: pueden ser de cualquier tipo.</p>}
                  <button type="button" className="cp-btn" disabled={ocupado || sellos.length >= MAX_SELLOS} onClick={() => onAbrir({ tipo: 'sello', id: null, contenedor: i })}>
                    <Plus size={22} /> Agregar sello
                  </button>
                </div>
              </div>
            );
          })}
          <button type="button" className="cp-btn" disabled={ocupado || contenedores.length >= MAX_CONTENEDORES} onClick={() => onAbrir({ tipo: 'contenedor', indice: contenedores.length })}>
            <Plus size={22} /> Agregar contenedor
          </button>
          {sinAsignar.length > 0 && (
            <div className="cp-contenedor-bloque cp-contenedor-bloque--aviso" data-testid="sellos-sin-contenedor">
              <div className="cp-lista cp-contenedor-sellos">
                <h4>Sellos sin contenedor asignado ({sinAsignar.length})</h4>
                <p className="cp-texto">Se anotaron antes de que cada sello fuera de un contenedor. Toca cada uno y elige el suyo.</p>
                {sinAsignar.map(filaSello)}
              </div>
            </div>
          )}
        </div>
      )}

      {tipo === 'HACIENDA' && (
        <div className="cp-lista">
          <h3>Haciendas ({haciendas.length} de {MAX_HACIENDAS})</h3>
          {haciendas.map((h, i) => (
            <button key={i} type="button" className="cp-fila" disabled={ocupado} onClick={() => onAbrir({ tipo: 'hacienda', indice: i })}>
              <Package size={22} aria-hidden="true" />
              <span className="cp-fila-info">
                <strong>{i + 1}. {h.nombre || 'Sin nombre'}</strong>
                <small>{[h.sacos ? `${h.sacos} sacos` : '', h.guia && `Guía ${h.guia}`, faltaCampos(vista, i) && 'Faltan datos'].filter(Boolean).join(' · ') || 'Toca para completar'}</small>
              </span>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          ))}
          <button type="button" className="cp-btn" disabled={ocupado || haciendas.length >= MAX_HACIENDAS} onClick={() => onAbrir({ tipo: 'hacienda', indice: haciendas.length })}>
            <Plus size={22} /> Agregar hacienda
          </button>
        </div>
      )}

    </section>
  );
}

// ───────────────────────────── Hoja: sello ─────────────────────────────

export function HojaSello({ vista, id, contenedorInicial, onClose, onGuardar, onError }: {
  vista: VistaViaje;
  /** null = sello nuevo. */
  id: string | null;
  /** Con un sello nuevo: el contenedor desde donde se tocó «Agregar sello». */
  contenedorInicial?: number;
  onClose: () => void;
  onGuardar: GuardarCarga;
  onError: (m: string) => void;
}) {
  const sello = id ? (vista.guia.sellos ?? []).find((s) => s.id === id) : undefined;
  const contenedores = vista.guia.contenedores ?? [];
  const tipos = vista.viaje.tiposSello?.length ? vista.viaje.tiposSello : TIPOS_SELLO_DEFECTO;
  const enLista = (t: string) => tipos.some((x) => x.toLowerCase() === t.toLowerCase());

  const inicial = {
    tipo: sello ? (enLista(sello.tipo) ? tipos.find((x) => x.toLowerCase() === sello.tipo.toLowerCase())! : MARCA_OTRO) : '',
    otro: sello && !enLista(sello.tipo) ? sello.tipo : '',
    numero: sello?.numero ?? '',
    contenedor: sello?.contenedor !== null && sello?.contenedor !== undefined
      ? String(sello.contenedor)
      : contenedorInicial !== undefined ? String(contenedorInicial) : contenedores.length === 1 ? '0' : '',
  };
  const control = useBorrador(`sello-${id ?? 'nuevo'}`, inicial);
  const { tipo, otro, numero, contenedor } = control.valor;
  const { foto, poner } = useFotoLocal();
  const [guardando, setGuardando] = useState(false);
  const [quitando, setQuitando] = useState(false);

  const tipoFinal = tipo === MARCA_OTRO ? otro.trim() : tipo;
  // El número o código es opcional: a veces el sello no tiene uno legible.
  const falta = [
    ...(tipoFinal ? [] : [tipo === MARCA_OTRO ? 'qué tipo de sello es' : 'el tipo']),
    // Cada sello va dentro de un contenedor.
    ...(contenedores.length > 0 && contenedor === '' ? ['el contenedor'] : []),
  ];
  const sinCambios = !!sello && !foto && tipoFinal === sello.tipo && numero.trim() === sello.numero && (contenedor === '' ? null : Number(contenedor)) === sello.contenedor;
  const urlFotoActual = sello?.fotoUuid ? vista.fotos.find((f) => f.uuid === sello.fotoUuid)?.url ?? null : null;

  async function guardar() {
    if (falta.length) return;
    setGuardando(true);
    try {
      const fotoUuid = foto ? nuevoUuid() : null;
      const ops: OperacionCarga[] = [{
        op: 'SELLO',
        id: sello?.id ?? nuevoUuid(),
        tipo: tipoFinal,
        numero: numero.trim(),
        contenedor: contenedor === '' ? null : Number(contenedor),
        ...(fotoUuid ? { fotoUuid } : {}),
      }];
      const ok = await onGuardar(ops, foto && fotoUuid ? { foto, uuid: fotoUuid, etiqueta: `${contenedor !== '' ? `Contenedor ${Number(contenedor) + 1} · ` : ''}Sello ${tipoFinal} ${numero.trim()}`.trim().slice(0, 60) } : null);
      if (ok) control.terminar();
    } finally {
      setGuardando(false);
    }
  }

  async function quitar() {
    if (!sello) return;
    setGuardando(true);
    try {
      const ok = await onGuardar([{ op: 'SELLO_QUITAR', id: sello.id }], null);
      if (ok) control.terminar();
    } finally {
      setGuardando(false);
    }
  }

  const titulo = !sello ? 'Agregar sello' : sello.estado === 'POR_CONFIRMAR' ? 'Sello de la oficina' : 'Sello';
  const boton = !sello ? 'Guardar sello' : sello.estado === 'POR_CONFIRMAR' && sinCambios ? 'Confirmar sello' : 'Guardar cambios';

  return (
    <Hoja titulo={titulo} onClose={onClose} bloqueada={guardando}>
      {sello?.estado === 'POR_CONFIRMAR' && (
        <div className="cp-msg cp-msg--aviso">La oficina anotó este sello. Compáralo con el que ves: si coincide, confírmalo; si no, corrígelo.</div>
      )}
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />

      <Campo id="sello-tipo" etiqueta="Tipo de sello" obligatorio>
        <div className="cp-opciones" role="group" aria-label="Tipo de sello" id="sello-tipo" tabIndex={-1}>
          {tipos.map((t) => (
            <button key={t} type="button" className="cp-opcion" aria-pressed={tipo === t} onClick={() => control.poner({ tipo: t })}>{t}</button>
          ))}
          <button type="button" className="cp-opcion" aria-pressed={tipo === MARCA_OTRO} onClick={() => control.poner({ tipo: MARCA_OTRO })}>Otro</button>
        </div>
      </Campo>
      {tipo === MARCA_OTRO && (
        <Campo id="sello-otro" etiqueta="¿Qué tipo de sello es?" obligatorio>
          <CampoTextoDictado id="sello-otro" value={otro} onChange={(t) => control.poner({ otro: t })} maxLength={MAX_TIPO_SELLO} placeholder="Ej: Precinto de seguridad" />
        </Campo>
      )}
      <Campo id="sello-numero" etiqueta="Número o código (opcional)">
        <input id="sello-numero" value={numero} onChange={(e) => control.poner({ numero: e.target.value })} maxLength={MAX_NUMERO_SELLO} placeholder="Ej: 123456" autoComplete="off" autoCapitalize="characters" />
      </Campo>
      {contenedores.length > 0 && (
        <Campo id="sello-contenedor" etiqueta="Contenedor donde va el sello" obligatorio>
          <Selector id="sello-contenedor" value={contenedor} onChange={(e) => control.poner({ contenedor: e.target.value })}>
            <option value="">Elegir contenedor…</option>
            {contenedores.map((c, i) => <option key={i} value={String(i)}>{i + 1} · {c.numero || 'sin número'}</option>)}
          </Selector>
        </Campo>
      )}
      <FotoEnHoja etiqueta="Foto del sello (opcional)" foto={foto} urlActual={urlFotoActual} onFoto={poner} onError={onError} texto="Tomar foto del sello" />
      {sello?.fotoUuid && !foto && !urlFotoActual && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Este sello ya tiene una foto guardada.</p>}

      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando || falta.length > 0} onClick={() => { void guardar(); }}>
        {guardando ? 'Guardando...' : boton}
      </button>
      {falta.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para guardar falta: {falta.join(' y ')}.</p>}

      {sello && !quitando && (
        <button type="button" className="cp-btn cp-btn--peligro" disabled={guardando} onClick={() => setQuitando(true)}>Quitar este sello</button>
      )}
      {sello && quitando && (
        <div className="cp-msg cp-msg--error" role="alert">
          ¿Quitar el sello {sello.tipo} {sello.numero}?
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" disabled={guardando} onClick={() => { void quitar(); }}>Sí, quitarlo</button>
            <button type="button" disabled={guardando} onClick={() => setQuitando(false)}>No</button>
          </div>
        </div>
      )}
    </Hoja>
  );
}

// ───────────────────────────── Hoja: contenedor ─────────────────────────────

/** La carga (contenedor u hacienda) y, con ella, los campos propios que llena el custodio dentro de esa hoja. */
export type GuardarConCampos = (operaciones: OperacionCarga[], cambios: CambioGuia[]) => Promise<boolean>;

export function HojaContenedor({ vista, indice, onClose, onGuardar }: {
  vista: VistaViaje;
  indice: number;
  onClose: () => void;
  onGuardar: GuardarConCampos;
}) {
  const actual = (vista.guia.contenedores ?? [])[indice];
  const control = useBorrador(`contenedor-${indice}`, {
    numero: actual?.numero ?? '',
    choferNombre: actual?.choferNombre ?? '',
    placaCabezal: actual?.placaCabezal ?? '',
    guia: actual?.guia ?? '',
    lote: actual?.lote ?? '',
  });
  const { numero, choferNombre, placaCabezal, guia, lote } = control.valor;
  const { campos, valores } = camposDeContenedor(vista.viaje.tipo, vista.viaje.campos ?? [], vista.guia, indice);
  const propios = useBorrador<{ tocados: Record<string, ValorCampo> }>(`contenedor-${indice}-campos`, { tocados: {} });
  const tocados = propios.valor.tocados;
  const valorDe = (c: CampoGuia): ValorCampo => (String(c.id) in tocados ? tocados[String(c.id)] : valores[String(c.id)] ?? null);
  const [guardando, setGuardando] = useState(false);
  const falta = [
    ...(numero.trim() ? [] : ['el número del contenedor']),
    ...campos.filter((c) => c.obligatorio && vacio(valorDe(c))).map((c) => c.nombre.toLowerCase()),
  ];

  async function guardar() {
    if (falta.length) return;
    setGuardando(true);
    try {
      const ok = await onGuardar([{
        op: 'CONTENEDOR', indice,
        numero: numero.trim(), choferNombre: choferNombre.trim(), placaCabezal: placaCabezal.trim(), guia: guia.trim(), lote: lote.trim(),
      }], cambiosDeCampos('CONTENEDOR', indice, campos, tocados));
      if (ok) { control.terminar(); propios.terminar(); }
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Hoja titulo={actual ? `Contenedor ${indice + 1}` : 'Agregar contenedor'} onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="cont-numero" etiqueta="Número de contenedor" obligatorio aviso={avisoContenedor(numero)}>
        <input id="cont-numero" value={numero} onChange={(e) => control.poner({ numero: e.target.value })} maxLength={60} placeholder="Ej: MSCU1234565" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
      </Campo>
      <Campo id="cont-chofer" etiqueta="Chofer del cabezal">
        <CampoTextoDictado id="cont-chofer" value={choferNombre} onChange={(t) => control.poner({ choferNombre: t })} maxLength={120} placeholder="Ej: Juan Pérez" />
      </Campo>
      <Campo id="cont-placa" etiqueta="Placa del cabezal" aviso={avisoPlaca(placaCabezal)}>
        <input id="cont-placa" value={placaCabezal} onChange={(e) => control.poner({ placaCabezal: e.target.value })} maxLength={30} placeholder="Ej: GBA-1234" autoComplete="off" autoCapitalize="characters" />
      </Campo>
      <Campo id="cont-guia" etiqueta="Guía">
        <input id="cont-guia" value={guia} onChange={(e) => control.poner({ guia: e.target.value })} maxLength={60} placeholder="Ej: 123456" autoComplete="off" />
      </Campo>
      <Campo id="cont-lote" etiqueta="Lote">
        <input id="cont-lote" value={lote} onChange={(e) => control.poner({ lote: e.target.value })} maxLength={60} placeholder="Ej: L-2045" autoComplete="off" />
      </Campo>
      {campos.map((c) => (
        <Entrada key={c.id} campo={c} valor={valorDe(c) ?? undefined} onChange={(v) => propios.poner({ tocados: { ...tocados, [String(c.id)]: v } })} />
      ))}
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando || falta.length > 0} onClick={() => { void guardar(); }}>
        {guardando ? 'Guardando...' : actual ? 'Guardar cambios' : 'Agregar contenedor'}
      </button>
      {falta.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para guardar falta: {falta.join(' y ')}.</p>}
    </Hoja>
  );
}

// ───────────────────────────── Hoja: hacienda ─────────────────────────────

/** El cambio de guía de cada campo que la persona tocó dentro de la hoja (se guarda junto con la carga). */
function cambiosDeCampos(bloque: 'HACIENDA' | 'CONTENEDOR', indice: number, campos: CampoGuia[], tocados: Record<string, ValorCampo>): CambioGuia[] {
  const cambios: CambioGuia[] = [];
  for (const c of campos) {
    if (!(String(c.id) in tocados)) continue;
    let valor: ValorCampo = tocados[String(c.id)];
    if (c.tipo === 'NUMERO' && typeof valor === 'string') { const x = Number(valor); valor = Number.isFinite(x) ? x : valor; }
    cambios.push({ bloque, indice, campoId: String(c.id), valor: vacio(valor) ? null : valor });
  }
  return cambios;
}

export function HojaHacienda({ vista, indice, onClose, onGuardar }: {
  vista: VistaViaje;
  indice: number;
  onClose: () => void;
  onGuardar: GuardarConCampos;
}) {
  const actual = (vista.guia.haciendas ?? [])[indice];
  const control = useBorrador(`hacienda-${indice}`, {
    nombre: actual?.nombre ?? '',
    guia: actual?.guia ?? '',
    sacos: actual?.sacos ? String(actual.sacos) : '',
  });
  const { nombre, guia, sacos } = control.valor;
  const { campos, valores } = camposDeHacienda(vista.viaje.tipo, vista.viaje.campos ?? [], vista.guia, indice);
  // Solo se guarda como borrador lo que la persona tocó; lo demás se lee de la guía actual.
  const propios = useBorrador<{ tocados: Record<string, ValorCampo> }>(`hacienda-${indice}-campos`, { tocados: {} });
  const tocados = propios.valor.tocados;
  const valorDe = (c: CampoGuia): ValorCampo => (String(c.id) in tocados ? tocados[String(c.id)] : valores[String(c.id)] ?? null);
  const [guardando, setGuardando] = useState(false);
  const falta = [
    ...(nombre.trim() ? [] : ['el nombre de la hacienda']),
    ...campos.filter((c) => c.obligatorio && vacio(valorDe(c))).map((c) => c.nombre.toLowerCase()),
  ];

  async function guardar() {
    if (falta.length) return;
    setGuardando(true);
    try {
      const n = sacos.trim() ? Number(sacos) : null;
      const ok = await onGuardar([{ op: 'HACIENDA', indice, nombre: nombre.trim(), guia: guia.trim(), sacos: n && n > 0 ? Math.floor(n) : null }], cambiosDeCampos('HACIENDA', indice, campos, tocados));
      if (ok) { control.terminar(); propios.terminar(); }
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Hoja titulo={actual ? `Hacienda ${indice + 1}` : 'Agregar hacienda'} onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="hac-nombre" etiqueta="Nombre de la hacienda" obligatorio>
        <CampoTextoDictado id="hac-nombre" value={nombre} onChange={(t) => control.poner({ nombre: t })} maxLength={150} placeholder="Ej: Hacienda La Esperanza" />
      </Campo>
      <Campo id="hac-guia" etiqueta="Guía">
        <input id="hac-guia" value={guia} onChange={(e) => control.poner({ guia: e.target.value })} maxLength={60} placeholder="Ej: 123456" autoComplete="off" />
      </Campo>
      <Campo id="hac-sacos" etiqueta="Cantidad de sacos">
        <input id="hac-sacos" value={sacos} onChange={(e) => control.poner({ sacos: e.target.value.replace(/\D/g, '').slice(0, 8) })} inputMode="numeric" placeholder="Ej: 250" autoComplete="off" />
      </Campo>
      {campos.map((c) => (
        <Entrada key={c.id} campo={c} valor={valorDe(c) ?? undefined} onChange={(v) => propios.poner({ tocados: { ...tocados, [String(c.id)]: v } })} />
      ))}
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando || falta.length > 0} onClick={() => { void guardar(); }}>
        {guardando ? 'Guardando...' : actual ? 'Guardar cambios' : 'Agregar hacienda'}
      </button>
      {falta.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para guardar falta: {falta.join(' y ')}.</p>}
    </Hoja>
  );
}
