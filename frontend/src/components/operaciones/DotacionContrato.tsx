import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { History, Pencil, Plus, Trash2, Undo2, X } from 'lucide-react';
import SelectorPropio from '../common/SelectorPropio';
import ConfirmDialog from '../common/ConfirmDialog';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import { type ColumnaTabla } from '../contratacion-publica/TablaFiltrable';
import TablaFiltrableColumnas from '../contratacion-publica/TablaFiltrableColumnas';
import { usePerm } from '../../contexts/PermissionsContext';
import {
  agregarDotacion, corregirArmaDotacion, crearArmaDotacion, deshacerAsignacionDotacion, deshacerDevolucionDotacion, editarDotacion, elegirArmaDotacion,
  getDotacion, getHistorialDotacion, getRastrilloCP, quitarArmaDotacion, quitarFilaDotacion,
} from '../../services/inventario.service';
import type { ArmaRastrillo, ArticuloDotacion, DotacionContrato, FilaDotacion, MovimientoDotacion } from '../../types/inventario';
import { InsigniaPermiso } from '../../pages/operaciones/inventario/EstadoArmaInsignias';
import { mensajeError } from '../../pages/operaciones/inventario/inventarioUi';
import './dotacionContrato.css';

export const ARTICULO_LABEL: Record<ArticuloDotacion, string> = { ARMA: 'Arma', CHALECO: 'Chaleco', MUNICION: 'Municiones' };
const CATEGORIAS = [{ value: 'LETAL', label: 'Letal' }, { value: 'NO_LETAL', label: 'No letal' }, { value: 'LETAL_MOVIL', label: 'Letal móvil' }, { value: 'TRAUMATICA', label: 'Traumática' }, { value: 'FOGUEO', label: 'De fogueo' }];
const CLASES = [{ value: 'PISTOLA', label: 'Pistola' }, { value: 'REVOLVER', label: 'Revólver' }, { value: 'ESCOPETA', label: 'Escopeta' }, { value: 'OTRA', label: 'Otra' }];
export const textoClase = (c: string | null) => CATEGORIAS.find((x) => x.value === c)?.label ?? 'Cualquier clase';
export const textoTipo = (c: string | null) => CLASES.find((x) => x.value === c)?.label ?? 'Cualquier tipo';

const raya = <span style={{ color: '#a0aec0' }}>—</span>;
const TODO = 'Todo el contrato';
const fecha = (iso: string) => iso.split('-').reverse().join('/');
/** Segundos que se ofrece «Deshacer» después de mover el rastrillo. */
const SEGUNDOS_DESHACER = 10;
/** Misma regla que el servidor: «No letal» admite traumática o de fogueo; un arma sin clase anotada no se descarta. */
const sirve = (f: FilaDotacion, a: ArmaRastrillo) =>
  (!f.categoria || !a.categoria || (f.categoria === 'NO_LETAL' ? a.categoria === 'TRAUMATICA' || a.categoria === 'FOGUEO' : a.categoria === f.categoria)) && (!f.clase || f.clase === a.clase);
/** «la pistola TAURUS 9MM serie X». */
const nombreArma = (a: { clase: string | null; marca?: string | null; calibre?: string | null; serie: string }) =>
  `${({ PISTOLA: 'la pistola', REVOLVER: 'el revólver', ESCOPETA: 'la escopeta' } as Record<string, string>)[a.clase ?? ''] ?? 'el arma'}${a.marca ? ` ${a.marca}` : ''}${a.calibre ? ` ${a.calibre}` : ''} serie ${a.serie}`;
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Accion =
  | { tipo: 'asignar' | 'datos-chaleco' | 'corregir-arma' | 'editar'; fila: FilaDotacion }
  | { tipo: 'agregar' }
  | { tipo: 'historial' };
type Confirmacion = { tipo: 'devolver' | 'quitar'; fila: FilaDotacion };
type Deshacer = { texto: string; fn: () => Promise<DotacionContrato>; hasta: number };

/** Error dentro de una ventana: se desplaza hasta él para que no pase inadvertido. */
function Aviso({ texto }: { texto: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (texto) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [texto]);
  return texto ? <div ref={ref} className="form-error" role="alert">{texto}</div> : null;
}

function Ventana({ titulo, onClose, children, pie, ancha, mediana }: { titulo: string; onClose: () => void; children: ReactNode; pie?: ReactNode; ancha?: boolean; mediana?: boolean }) {
  return (
    <div className="modal-overlay" onClick={(e) => { e.stopPropagation(); onClose(); }} style={{ zIndex: ancha ? 1100 : 1200 }}>
      <div className={`modal ${ancha ? 'dotc-modal' : mediana ? 'dotc-sub dotc-sub--md' : 'dotc-sub'}`} role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{titulo}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {pie && <div className="modal-actions">{pie}</div>}
      </div>
    </div>
  );
}

/**
 * «Dotación del contrato»: un solo listado, una fila por artículo que exige el contrato.
 * - Contratación Pública u Operaciones: agregan, editan y quitan filas sin nada asignado; asignan un arma (del rastrillo o nueva) y
 *   completan o corrigen los datos de chalecos y armas. Todo queda en el historial.
 * - Solo Operaciones: devolver un arma al rastrillo y quitar una fila que tiene arma (movimientos físicos de la armería).
 * Lo que mueve el rastrillo pide confirmación y ofrece «Deshacer» durante unos segundos.
 */
export default function DotacionContratoModal({ contratoId, puestoInicial = null, onClose }: { contratoId: number; puestoInicial?: number | null; onClose: (huboCambios: boolean) => void }) {
  const { canWrite } = usePerm();
  const puedeEditar = canWrite('CONTRATACION_PUBLICA') || canWrite('OPERACIONES');
  const esOperaciones = canWrite('OPERACIONES');
  const [datos, setDatos] = useState<DotacionContrato | null>(null);
  const [error, setError] = useState('');
  const [accion, setAccion] = useState<Accion | null>(null);
  const [confirmar, setConfirmar] = useState<Confirmacion | null>(null);
  const [deshacer, setDeshacer] = useState<Deshacer | null>(null);
  const [ahora, setAhora] = useState(Date.now());
  const [soloPuesto, setSoloPuesto] = useState(puestoInicial != null);
  const cambio = useRef(false);

  useEffect(() => {
    getDotacion(contratoId)
      .then(setDatos)
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudo cargar la dotación del contrato.')); });
  }, [contratoId]);

  // Cuenta atrás del aviso «Deshacer».
  useEffect(() => {
    if (!deshacer) return;
    const t = setInterval(() => {
      const n = Date.now();
      setAhora(n);
      if (n >= deshacer.hasta) setDeshacer(null);
    }, 500);
    return () => clearInterval(t);
  }, [deshacer]);

  /** Ejecuta una acción; el servidor devuelve el listado ya actualizado. Devuelve el texto del error, o '' si salió bien. */
  const hacer = useCallback(async (fn: () => Promise<DotacionContrato>, respaldo: string): Promise<string> => {
    setError('');
    try {
      setDatos(await fn());
      cambio.current = true;
      return '';
    } catch (err) {
      console.error(err);
      return mensajeError(err, respaldo);
    }
  }, []);
  const ofrecerDeshacer = (texto: string, fn: () => Promise<DotacionContrato>) => { setAhora(Date.now()); setDeshacer({ texto, fn, hasta: Date.now() + SEGUNDOS_DESHACER * 1000 }); };

  const filas = (datos?.filas ?? []).filter((f) => !soloPuesto || f.puestoId === puestoInicial || f.puestoId == null);
  const lugar = (f: FilaDotacion, puestoId?: number | null) => datos?.puestos.find((p) => p.id === (puestoId ?? f.puestoId))?.nombre ?? f.puestoNombre ?? TODO;

  const serie = (f: FilaDotacion) => {
    if (f.articulo === 'MUNICION') return raya;
    if (f.serie) return <span className="dotc-numero">{f.serie}</span>;
    return <span className="dotc-sin">{f.articulo === 'ARMA' ? 'Sin arma asignada' : 'Sin datos'}</span>;
  };

  const menu = (f: FilaDotacion): RowAction[] => {
    const requisito = f.origen === 'REQUISITO';
    const acciones: RowAction[] = [];
    if (f.articulo === 'ARMA' && f.arma) {
      acciones.push({ label: 'Corregir datos del arma', icon: <Pencil size={14} />, hint: 'Marca, modelo, calibre o caducidad', onClick: () => setAccion({ tipo: 'corregir-arma', fila: f }) });
      if (esOperaciones) {
        acciones.push({ label: 'Devolver al rastrillo', icon: <Undo2 size={14} />, separadorAntes: true, onClick: () => setConfirmar({ tipo: 'devolver', fila: f }) });
        acciones.push({ label: 'Quitar fila', icon: <Trash2 size={14} />, danger: true, hint: 'El arma vuelve al rastrillo', onClick: () => setConfirmar({ tipo: 'quitar', fila: f }) });
      } else {
        acciones.push({ label: 'Devolver al rastrillo', icon: <Undo2 size={14} />, separadorAntes: true, disabled: true, hint: 'Para devolver el arma al rastrillo, pídeselo a Operaciones', onClick: () => undefined });
      }
      return acciones;
    }
    if (f.articulo === 'CHALECO') acciones.push({ label: f.serie || f.marca ? 'Corregir datos' : 'Completar datos', icon: <Pencil size={14} />, hint: 'Serie, marca, modelo y caducidad', onClick: () => setAccion({ tipo: 'datos-chaleco', fila: f }) });
    if (requisito) {
      acciones.push({ label: 'Editar', icon: <Pencil size={14} />, hint: 'Puesto, artículo, clase o tipo', onClick: () => setAccion({ tipo: 'editar', fila: f }) });
      acciones.push({ label: 'Quitar', icon: <Trash2 size={14} />, danger: true, separadorAntes: true, onClick: () => setConfirmar({ tipo: 'quitar', fila: f }) });
    }
    return acciones;
  };

  const celdaAcciones = (f: FilaDotacion) => {
    const siguiente = f.articulo === 'ARMA' && !f.arma
      ? <button type="button" className="btn-secondary dotc-mini" onClick={() => setAccion({ tipo: 'asignar', fila: f })}>Asignar arma</button>
      : f.articulo === 'CHALECO' && !f.serie && !f.marca
        ? <button type="button" className="btn-secondary dotc-mini" onClick={() => setAccion({ tipo: 'datos-chaleco', fila: f })}>Completar datos</button>
        : null;
    const acciones = menu(f);
    return (
      <span className="dotc-acciones">
        <span className="dotc-acciones-btn">{siguiente}</span>
        {acciones.length > 0 && <RowActionsMenu actions={acciones} />}
      </span>
    );
  };

  const columnas: ColumnaTabla<FilaDotacion>[] = [
    { key: 'puesto', etiqueta: 'Puesto', ancho: 170, filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.puestoNombre ?? TODO, etiqueta: f.puestoNombre ?? TODO }) }, celda: (f) => f.puestoNombre ?? TODO },
    { key: 'articulo', etiqueta: 'Artículo', ancho: 112, filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.articulo, etiqueta: ARTICULO_LABEL[f.articulo] }) }, celda: (f) => (f.articulo === 'MUNICION' ? `${f.cantidad} municiones` : ARTICULO_LABEL[f.articulo]) },
    { key: 'clase', etiqueta: 'Clase', ancho: 112, filtro: { tipo: 'valores', getValues: (f) => (f.articulo === 'ARMA' ? { valor: f.categoria ?? '', etiqueta: textoClase(f.categoria) } : null), vacio: 'No aplica' }, celda: (f) => (f.articulo === 'ARMA' ? textoClase(f.categoria) : raya) },
    { key: 'tipo', etiqueta: 'Tipo', ancho: 112, filtro: { tipo: 'valores', getValues: (f) => (f.articulo === 'ARMA' ? { valor: f.clase ?? '', etiqueta: textoTipo(f.clase) } : null), vacio: 'No aplica' }, celda: (f) => (f.articulo === 'ARMA' ? textoTipo(f.clase) : raya) },
    { key: 'serie', etiqueta: 'Serie', ancho: 170, filtro: { tipo: 'texto', getValue: (f) => f.serie ?? (f.articulo === 'ARMA' ? 'Sin arma asignada' : 'Sin datos') }, celda: serie },
    {
      key: 'caducidad', etiqueta: 'Caducidad', ancho: 140,
      filtro: { tipo: 'texto', getValue: (f) => { const v = f.arma?.permisoVence ?? f.vence; return v ? fecha(v) : ''; } },
      celda: (f) => (f.arma ? <InsigniaPermiso permiso={f.arma.permiso} dias={f.arma.diasParaVencer} vence={f.arma.permisoVence} /> : f.vence ? fecha(f.vence) : raya),
    },
    { key: 'marca', etiqueta: 'Marca', ancho: 110, filtro: { tipo: 'valores', vacio: 'Sin marca', getValues: (f) => (f.marca ? { valor: f.marca, etiqueta: f.marca } : null) }, celda: (f) => f.marca ?? (f.detalle ? <span style={{ fontSize: '0.78rem', color: '#718096' }}>{f.detalle}</span> : raya) },
    { key: 'modelo', etiqueta: 'Modelo', ancho: 110, filtro: { tipo: 'valores', vacio: 'Sin modelo', getValues: (f) => (f.modelo ? { valor: f.modelo, etiqueta: f.modelo } : null) }, celda: (f) => f.modelo ?? raya },
    { key: 'calibre', etiqueta: 'Calibre', ancho: 96, filtro: { tipo: 'valores', vacio: 'Sin calibre', getValues: (f) => (f.arma?.calibre ? { valor: f.arma.calibre, etiqueta: f.arma.calibre } : null) }, celda: (f) => f.arma?.calibre ?? raya },
    { key: 'municiones', etiqueta: 'Municiones', ancho: 118, derecha: true, filtro: { tipo: 'numero', getValue: (f) => (f.articulo === 'MUNICION' ? f.cantidad : f.arma?.municiones ?? null) }, celda: (f) => (f.articulo === 'MUNICION' ? f.cantidad : f.arma?.municiones ?? raya) },
    ...(puedeEditar ? [{ key: 'acciones', etiqueta: 'Acciones', ancho: 190, sinFiltro: true, filtro: { tipo: 'texto' as const, getValue: () => '' }, celda: celdaAcciones }] : []),
  ];

  const cerrar = () => onClose(cambio.current);
  const nombrePuesto = datos?.puestos.find((p) => p.id === puestoInicial)?.nombre;
  const segundos = deshacer ? Math.max(0, Math.ceil((deshacer.hasta - ahora) / 1000)) : 0;

  const devolver = async (f: FilaDotacion) => {
    const a = f.arma!;
    const puestoId = f.puestoId;
    const quitarFila = confirmar?.tipo === 'quitar';
    setConfirmar(null);
    const e = await hacer(() => (quitarFila ? quitarFilaDotacion(f.id) : quitarArmaDotacion(f.id)), 'No se pudo devolver el arma.');
    if (e) return setError(e);
    if (puestoId != null)
      ofrecerDeshacer(`${nombreArma(a)} volvió al rastrillo.`, () => deshacerDevolucionDotacion({ armaId: a.id, puestoId, filaId: quitarFila ? null : f.id }));
  };

  return (
    <Ventana ancha titulo={`Dotación del contrato${datos ? ` · ${datos.numero}` : ''}`} onClose={cerrar} pie={<button type="button" className="btn-secondary" onClick={cerrar}>Cerrar</button>}>
      <Aviso texto={error} />
      {!datos && !error && <div className="loading-state">Cargando...</div>}
      {datos && (
        <>
          <div className="dotc-cabecera">
            <p>
              {datos.entidad}
              {soloPuesto && nombrePuesto ? ` · ${nombrePuesto}` : ''}
              {soloPuesto && <button type="button" className="cp3-link" onClick={() => setSoloPuesto(false)}>Ver todo el contrato</button>}
            </p>
            <div className="dotc-cabecera-botones">
              <button type="button" className="btn-secondary dotc-boton" onClick={() => setAccion({ tipo: 'historial' })}><History size={14} /> Historial</button>
              {puedeEditar && <button type="button" className="auth-btn dotc-boton" onClick={() => setAccion({ tipo: 'agregar' })}><Plus size={14} /> Agregar</button>}
            </div>
          </div>
          {deshacer && (
            <div className="dotc-deshacer" role="status">
              <span>{mayuscula(deshacer.texto)}</span>
              <button type="button" className="btn-secondary dotc-mini" onClick={async () => {
                const d = deshacer;
                setDeshacer(null);
                const e = await hacer(d.fn, 'No se pudo deshacer.');
                if (e) setError(e);
              }}><Undo2 size={13} /> Deshacer ({segundos} s)</button>
            </div>
          )}
          <TablaFiltrableColumnas
            claveColumnas="dotacion-contrato-v2"
            ocultas={['marca', 'modelo', 'calibre']}
            siempre={puedeEditar ? 'acciones' : undefined}
            filas={filas}
            columnas={columnas}
            clave={(f) => f.id}
            titulo="Dotación del contrato"
            vacio={puedeEditar ? 'Todavía no hay nada anotado. Usa «Agregar» para anotar lo que exige el contrato.' : 'Todavía no hay nada anotado para este contrato.'}
          />
        </>
      )}

      {accion?.tipo === 'agregar' && datos && (
        <FormArticulo datos={datos} puestoInicial={soloPuesto ? puestoInicial : null} onClose={() => setAccion(null)}
          onGuardar={async (d) => { const e = await hacer(() => agregarDotacion({ ...d, contratoId }), 'No se pudo agregar.'); if (!e) setAccion(null); return e; }} />
      )}
      {accion?.tipo === 'editar' && datos && (
        <FormArticulo datos={datos} fila={accion.fila} puestoInicial={accion.fila.puestoId} onClose={() => setAccion(null)}
          onGuardar={async (d) => {
            const e = await hacer(() => editarDotacion(accion.fila.id, { puestoId: d.puestoId, articulo: d.articulo, categoria: d.categoria, clase: d.clase, ...(d.articulo === 'MUNICION' ? { cantidad: d.cantidad } : {}) }), 'No se pudo guardar.');
            if (!e) setAccion(null);
            return e;
          }} />
      )}
      {accion?.tipo === 'asignar' && datos && (
        <AsignarArma datos={datos} fila={accion.fila} onClose={() => setAccion(null)}
          onElegir={async (arma, puestoId) => {
            const filaId = accion.fila.id;
            const e = await hacer(() => elegirArmaDotacion(filaId, arma.id, puestoId), 'No se pudo asignar el arma.');
            if (e) return e;
            setAccion(null);
            ofrecerDeshacer(`se asignó ${nombreArma(arma)} a ${lugar(accion.fila, puestoId)}.`, () => deshacerAsignacionDotacion(filaId, arma.id));
            return '';
          }}
          onCrear={async (d) => {
            const filaId = accion.fila.id;
            let armaId: number | null = null;
            const e = await hacer(async () => { const r = await crearArmaDotacion(filaId, d); armaId = r.filas.find((x) => x.id === filaId)?.arma?.id ?? null; return r; }, 'No se pudo registrar el arma.');
            if (e) return e;
            setAccion(null);
            const id = armaId;
            if (id != null) ofrecerDeshacer(`se registró ${nombreArma(d)} en ${lugar(accion.fila, d.puestoId)}.`, () => deshacerAsignacionDotacion(filaId, id));
            return '';
          }} />
      )}
      {accion?.tipo === 'datos-chaleco' && (
        <DatosChaleco fila={accion.fila} onClose={() => setAccion(null)}
          onGuardar={async (d) => { const e = await hacer(() => editarDotacion(accion.fila.id, d), 'No se pudo guardar.'); if (!e) setAccion(null); return e; }} />
      )}
      {accion?.tipo === 'corregir-arma' && (
        <CorregirArma fila={accion.fila} onClose={() => setAccion(null)}
          onGuardar={async (d) => { const e = await hacer(() => corregirArmaDotacion(accion.fila.id, d), 'No se pudo guardar.'); if (!e) setAccion(null); return e; }} />
      )}
      {accion?.tipo === 'historial' && <Historial contratoId={contratoId} onClose={() => setAccion(null)} />}

      {confirmar && confirmar.fila.arma && (
        <ConfirmDialog
          title={confirmar.tipo === 'quitar' ? 'Quitar fila' : 'Devolver al rastrillo'}
          message={confirmar.tipo === 'quitar'
            ? `Se quita esta fila del contrato y ${nombreArma(confirmar.fila.arma)} vuelve al rastrillo como libre.`
            : `${mayuscula(nombreArma(confirmar.fila.arma))} sale de ${lugar(confirmar.fila)} y vuelve al rastrillo como libre. La fila queda sin arma.`}
          confirmLabel={confirmar.tipo === 'quitar' ? 'Quitar fila' : 'Devolver al rastrillo'}
          danger={confirmar.tipo === 'quitar'}
          onCancel={() => setConfirmar(null)}
          onConfirm={() => void devolver(confirmar.fila)}
        />
      )}
      {confirmar && !confirmar.fila.arma && (
        <ConfirmDialog
          title="Quitar fila"
          message={`Se quita «${confirmar.fila.articulo === 'MUNICION' ? `${confirmar.fila.cantidad} municiones` : ARTICULO_LABEL[confirmar.fila.articulo]}» de ${lugar(confirmar.fila)}. No toca el rastrillo.`}
          confirmLabel="Quitar"
          danger
          onCancel={() => setConfirmar(null)}
          onConfirm={async () => { const f = confirmar.fila; setConfirmar(null); const e = await hacer(() => quitarFilaDotacion(f.id), 'No se pudo quitar la fila.'); if (e) setError(e); }}
        />
      )}
    </Ventana>
  );
}

type DatosArticulo = { puestoId: number | null; articulo: ArticuloDotacion; categoria: string | null; clase: string | null; cantidad: number };

/** Agregar lo que exige el contrato o editar una fila sin nada asignado: el mismo formulario corto. */
function FormArticulo({ datos, fila, puestoInicial, onGuardar, onClose }: { datos: DotacionContrato; fila?: FilaDotacion; puestoInicial: number | null; onGuardar: (d: DatosArticulo) => Promise<string>; onClose: () => void }) {
  const editando = !!fila;
  const [puesto, setPuesto] = useState(puestoInicial == null ? '' : String(puestoInicial));
  const [articulo, setArticulo] = useState<ArticuloDotacion>(fila?.articulo ?? 'ARMA');
  const [categoria, setCategoria] = useState(fila?.categoria ?? '');
  const [clase, setClase] = useState(fila?.clase ?? '');
  const [cantidad, setCantidad] = useState(fila ? String(fila.cantidad) : '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const pideCantidad = !editando || articulo === 'MUNICION';

  const guardar = async () => {
    const n = pideCantidad ? Number(cantidad) : 1;
    if (!Number.isInteger(n) || n < 1) return setError(articulo === 'MUNICION' ? 'Escribe cuántas municiones (1 o más).' : 'Escribe cuántos hacen falta (1 o más).');
    setGuardando(true);
    setError(await onGuardar({ puestoId: puesto ? Number(puesto) : null, articulo, categoria: articulo === 'ARMA' ? categoria || null : null, clase: articulo === 'ARMA' ? clase || null : null, cantidad: n }));
    setGuardando(false);
  };
  const ayuda = articulo === 'MUNICION' ? 'Se anota como una sola fila con la cantidad total.'
    : `Se crea una fila por cada ${articulo === 'ARMA' ? 'arma' : 'chaleco'}. Después se ${articulo === 'ARMA' ? 'le asigna el arma' : 'completan sus datos'}, ahora o más tarde.`;

  return (
    <Ventana titulo={editando ? 'Editar artículo' : 'Agregar lo que exige el contrato'} onClose={onClose} pie={(
      <>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button type="button" className="auth-btn" disabled={guardando} onClick={() => void guardar()}>{guardando ? 'Guardando...' : editando ? 'Guardar' : 'Agregar'}</button>
      </>
    )}>
      <Aviso texto={error} />
      <div className="form-group"><label>Puesto</label><SelectorPropio value={puesto} onChange={setPuesto} vacio={TODO} placeholder={TODO} options={datos.puestos.map((p) => ({ value: String(p.id), label: p.nombre }))} /></div>
      <div className="form-group"><label>Artículo</label><SelectorPropio value={articulo} onChange={(v) => setArticulo(v as ArticuloDotacion)} options={Object.entries(ARTICULO_LABEL).map(([value, label]) => ({ value, label }))} /></div>
      {articulo === 'ARMA' && (
        <div className="dotc-dos">
          <div className="form-group"><label>Clase</label><SelectorPropio value={categoria} onChange={setCategoria} vacio="Cualquier clase" placeholder="Cualquier clase" options={CATEGORIAS} /></div>
          <div className="form-group"><label>Tipo</label><SelectorPropio value={clase} onChange={setClase} vacio="Cualquier tipo" placeholder="Cualquier tipo" options={CLASES} /></div>
        </div>
      )}
      {pideCantidad && (
        <div className="form-group dotc-cant">
          <label htmlFor="dotc-cantidad">{articulo === 'MUNICION' ? 'Cantidad de municiones' : 'Cantidad'}</label>
          <input id="dotc-cantidad" type="number" min={1} inputMode="numeric" value={cantidad} placeholder={articulo === 'MUNICION' ? 'Ej.: 200' : 'Ej.: 3'} onChange={(e) => setCantidad(e.target.value)} />
        </div>
      )}
      {!editando && <p className="dotc-nota">{ayuda}</p>}
    </Ventana>
  );
}

/** En una fila «para todo el contrato» hay que decir en qué puesto queda el arma. */
function usePuestoDeFila(datos: DotacionContrato, fila: FilaDotacion) {
  const [puesto, setPuesto] = useState(fila.puestoId != null ? String(fila.puestoId) : datos.puestos.length === 1 ? String(datos.puestos[0].id) : '');
  const selector = fila.puestoId != null ? null : datos.puestos.length === 0 ? (
    <p className="form-error">Este contrato no tiene puestos. Crea uno para poder entregar armas.</p>
  ) : (
    <div className="form-group"><label>Puesto donde queda</label><SelectorPropio value={puesto} onChange={setPuesto} placeholder="Elige el puesto" options={datos.puestos.map((p) => ({ value: String(p.id), label: p.nombre }))} /></div>
  );
  const puestoId = puesto ? Number(puesto) : null;
  return { puestoId, nombre: datos.puestos.find((p) => p.id === puestoId)?.nombre ?? '', selector };
}
const pedido = (f: FilaDotacion) => `Esta fila pide: ${textoTipo(f.clase).toLowerCase()}, ${textoClase(f.categoria).toLowerCase()}.`;

type ArmaNueva = Parameters<typeof crearArmaDotacion>[1];

/** «Asignar arma»: del rastrillo o un arma nueva. Antes de guardar, un resumen claro de lo que va a pasar. */
function AsignarArma({ datos, fila, onElegir, onCrear, onClose }: {
  datos: DotacionContrato; fila: FilaDotacion; onElegir: (a: ArmaRastrillo, puestoId: number) => Promise<string>; onCrear: (d: ArmaNueva) => Promise<string>; onClose: () => void;
}) {
  const [modo, setModo] = useState<'rastrillo' | 'nueva'>('rastrillo');
  const [paso, setPaso] = useState<'elegir' | 'resumen'>('elegir');
  const [armas, setArmas] = useState<ArmaRastrillo[] | null>(null);
  const [q, setQ] = useState('');
  const [elegida, setElegida] = useState<ArmaRastrillo | null>(null);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const { puestoId, nombre, selector } = usePuestoDeFila(datos, fila);
  const [serie, setSerie] = useState('');
  const [clase, setClase] = useState(fila.clase ?? 'PISTOLA');
  const [categoria, setCategoria] = useState(fila.categoria && fila.categoria !== 'NO_LETAL' ? fila.categoria : '');
  const [marca, setMarca] = useState('');
  const [modelo, setModelo] = useState('');
  const [calibre, setCalibre] = useState('');
  const [vence, setVence] = useState('');

  useEffect(() => {
    getRastrilloCP()
      .then(setArmas)
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudo cargar el rastrillo.')); setArmas([]); });
  }, []);

  const texto = q.trim().toLowerCase();
  const lista = (armas ?? []).filter((a) => a.operativa && a.permiso !== 'VENCIDO' && sirve(fila, a))
    .filter((a) => !texto || `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''} ${textoTipo(a.clase)} ${a.calibre ?? ''}`.toLowerCase().includes(texto));
  const destino = fila.puestoNombre ?? nombre;
  const nueva: ArmaNueva | null = puestoId != null && serie.trim()
    ? { puestoId, serie: serie.trim(), clase, categoria: categoria || null, marca: marca.trim() || null, modelo: modelo.trim() || null, calibre: calibre.trim() || null, permisoVence: vence || null, municiones: null }
    : null;

  const revisar = () => {
    setError('');
    if (puestoId == null) return setError('Elige el puesto donde queda el arma.');
    if (modo === 'rastrillo' && !elegida) return setError('Elige un arma de la lista.');
    if (modo === 'nueva' && !serie.trim()) return setError('Escribe el número de serie.');
    setPaso('resumen');
  };
  const confirmar = async () => {
    if (puestoId == null) return;
    setGuardando(true);
    const e = modo === 'rastrillo' && elegida ? await onElegir(elegida, puestoId) : nueva ? await onCrear(nueva) : '';
    setGuardando(false);
    if (e) setError(e);
  };
  const campo = (id: string, etiqueta: string, valor: string, cambiar: (v: string) => void, placeholder: string, type = 'text') => (
    <div className="form-group"><label htmlFor={id}>{etiqueta}</label><input id={id} type={type} value={valor} placeholder={placeholder} onChange={(e) => cambiar(e.target.value)} /></div>
  );

  if (paso === 'resumen') {
    const arma = modo === 'rastrillo' ? elegida : nueva;
    return (
      <Ventana titulo="Confirmar asignación" onClose={onClose} pie={(
        <>
          <button type="button" className="btn-secondary" onClick={() => { setError(''); setPaso('elegir'); }}>Volver</button>
          <button type="button" className="auth-btn" disabled={guardando} onClick={() => void confirmar()}>{guardando ? 'Guardando...' : 'Confirmar'}</button>
        </>
      )}>
        <Aviso texto={error} />
        {arma && (
          <div className="dotc-resumen">
            <p>
              {modo === 'rastrillo' ? 'Vas a asignar ' : 'Vas a registrar '}<strong>{nombreArma(arma)}</strong>{modo === 'rastrillo' ? ' a ' : ' y asignarla a '}<strong>{destino}</strong>.
            </p>
            <p className="dotc-nota">{modo === 'rastrillo' ? 'Saldrá del rastrillo y quedará entregada en ese puesto.' : 'Quedará en el inventario de armas como entregada en ese puesto.'} Tendrás unos segundos para deshacerlo y quedará en el historial.</p>
          </div>
        )}
      </Ventana>
    );
  }

  return (
    <Ventana mediana titulo="Asignar arma" onClose={onClose} pie={(
      <>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button type="button" className="auth-btn" onClick={revisar}>Continuar</button>
      </>
    )}>
      <Aviso texto={error} />
      <p className="dotc-nota">{pedido(fila)}</p>
      <div className="dotc-pestanas" role="tablist">
        <button type="button" role="tab" aria-selected={modo === 'rastrillo'} className={modo === 'rastrillo' ? 'activa' : ''} onClick={() => { setModo('rastrillo'); setError(''); }}>Del rastrillo</button>
        <button type="button" role="tab" aria-selected={modo === 'nueva'} className={modo === 'nueva' ? 'activa' : ''} onClick={() => { setModo('nueva'); setError(''); }}>Es un arma nueva</button>
      </div>
      {selector}
      {modo === 'rastrillo' ? (
        <>
          <input className="dotc-buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por serie, marca o calibre. Ej.: TAURUS" aria-label="Buscar arma libre" autoFocus />
          {armas === null ? <div className="loading-state">Cargando...</div> : lista.length === 0 ? (
            <p className="dotc-nota">No hay armas libres que sirvan para esta fila{texto ? ' con esa búsqueda' : ''}. Si el arma no está en el inventario, usa «Es un arma nueva».</p>
          ) : (
            <ul className="dotc-armas" role="listbox" aria-label="Armas libres">
              {lista.map((a) => (
                <li key={a.id}>
                  <button type="button" role="option" aria-selected={elegida?.id === a.id} className={elegida?.id === a.id ? 'elegida' : ''} onClick={() => setElegida(a)}>
                    <span className="dotc-radio" aria-hidden="true" />
                    <span><strong className="dotc-numero">{a.serie}</strong><small>{[textoTipo(a.clase), a.marca, a.modelo, a.calibre].filter(Boolean).join(' · ')}{a.permisoVence ? ` · permiso hasta ${fecha(a.permisoVence)}` : ' · sin fecha de permiso'}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="dotc-nota">Úsalo solo si el arma todavía no está en el inventario de Operaciones.</p>
          <div className="dotc-rejilla">
            {campo('dotc-serie', 'Serie', serie, setSerie, 'Ej.: TCP12345')}
            <div className="form-group"><label>Tipo</label><SelectorPropio value={clase} onChange={setClase} options={fila.clase ? CLASES.filter((c) => c.value === fila.clase) : CLASES} /></div>
            <div className="form-group"><label>Clase</label><SelectorPropio value={categoria} onChange={setCategoria} vacio="Sin indicar" placeholder="Sin indicar"
              options={CATEGORIAS.filter((c) => c.value !== 'NO_LETAL' && (!fila.categoria || (fila.categoria === 'NO_LETAL' ? c.value === 'TRAUMATICA' || c.value === 'FOGUEO' : c.value === fila.categoria)))} /></div>
            {campo('dotc-marca', 'Marca', marca, setMarca, 'Ej.: TAURUS')}
            {campo('dotc-modelo', 'Modelo', modelo, setModelo, 'Ej.: PT 92')}
            {campo('dotc-calibre', 'Calibre', calibre, setCalibre, 'Ej.: 9MM')}
            {campo('dotc-vence', 'Caducidad del permiso', vence, setVence, '', 'date')}
          </div>
        </>
      )}
    </Ventana>
  );
}

/** Completar o corregir los datos de un chaleco: CP u Operaciones, venga la fila de quien venga. */
function DatosChaleco({ fila, onGuardar, onClose }: { fila: FilaDotacion; onGuardar: (d: { serie: string | null; marca: string | null; modelo: string | null; vence: string | null }) => Promise<string>; onClose: () => void }) {
  const [serie, setSerie] = useState(fila.serie ?? '');
  const [marca, setMarca] = useState(fila.marca ?? '');
  const [modelo, setModelo] = useState(fila.modelo ?? '');
  const [vence, setVence] = useState(fila.vence ?? '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const corrigiendo = !!(fila.serie || fila.marca || fila.modelo || fila.vence);

  const guardar = async () => {
    setGuardando(true);
    setError(await onGuardar({ serie: serie.trim() || null, marca: marca.trim() || null, modelo: modelo.trim() || null, vence: vence || null }));
    setGuardando(false);
  };
  return (
    <Ventana titulo={corrigiendo ? 'Corregir datos del chaleco' : 'Completar datos del chaleco'} onClose={onClose} pie={(
      <>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button type="button" className="auth-btn" disabled={guardando} onClick={() => void guardar()}>{guardando ? 'Guardando...' : 'Guardar'}</button>
      </>
    )}>
      <Aviso texto={error} />
      <p className="dotc-nota">{fila.puestoNombre ?? TODO}. Llena lo que tengas; lo demás se puede completar después.</p>
      <div className="dotc-dos">
        <div className="form-group"><label htmlFor="dotc-ch-serie">Serie</label><input id="dotc-ch-serie" value={serie} placeholder="Ej.: CH-00123" onChange={(e) => setSerie(e.target.value)} autoFocus /></div>
        <div className="form-group"><label htmlFor="dotc-ch-vence">Caducidad</label><input id="dotc-ch-vence" type="date" value={vence} onChange={(e) => setVence(e.target.value)} /></div>
        <div className="form-group"><label htmlFor="dotc-ch-marca">Marca</label><input id="dotc-ch-marca" value={marca} placeholder="Ej.: Point Blank" onChange={(e) => setMarca(e.target.value)} /></div>
        <div className="form-group"><label htmlFor="dotc-ch-modelo">Modelo</label><input id="dotc-ch-modelo" value={modelo} placeholder="Ej.: Nivel III-A" onChange={(e) => setModelo(e.target.value)} /></div>
      </div>
      {corrigiendo && <p className="dotc-nota">El cambio queda en el historial con el dato anterior.</p>}
    </Ventana>
  );
}

/** Corregir los datos de un arma ya asignada. La serie no se cambia aquí: sería otra arma. */
function CorregirArma({ fila, onGuardar, onClose }: { fila: FilaDotacion; onGuardar: (d: { marca: string | null; modelo: string | null; calibre: string | null; permisoVence: string | null }) => Promise<string>; onClose: () => void }) {
  const a = fila.arma!;
  const [marca, setMarca] = useState(a.marca ?? '');
  const [modelo, setModelo] = useState(a.modelo ?? '');
  const [calibre, setCalibre] = useState(a.calibre ?? '');
  const [vence, setVence] = useState(a.permisoVence ?? '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setGuardando(true);
    setError(await onGuardar({ marca: marca.trim() || null, modelo: modelo.trim() || null, calibre: calibre.trim() || null, permisoVence: vence || null }));
    setGuardando(false);
  };
  return (
    <Ventana titulo="Corregir datos del arma" onClose={onClose} pie={(
      <>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button type="button" className="auth-btn" disabled={guardando} onClick={() => void guardar()}>{guardando ? 'Guardando...' : 'Guardar'}</button>
      </>
    )}>
      <Aviso texto={error} />
      <p className="dotc-nota">Serie <strong className="dotc-numero">{a.serie}</strong> · {fila.puestoNombre ?? TODO}. La serie no se cambia aquí: si es otra arma, Operaciones la devuelve y se asigna la correcta.</p>
      <div className="dotc-dos">
        <div className="form-group"><label htmlFor="dotc-ar-marca">Marca</label><input id="dotc-ar-marca" value={marca} placeholder="Ej.: TAURUS" onChange={(e) => setMarca(e.target.value)} /></div>
        <div className="form-group"><label htmlFor="dotc-ar-modelo">Modelo</label><input id="dotc-ar-modelo" value={modelo} placeholder="Ej.: PT 92" onChange={(e) => setModelo(e.target.value)} /></div>
        <div className="form-group"><label htmlFor="dotc-ar-calibre">Calibre</label><input id="dotc-ar-calibre" value={calibre} placeholder="Ej.: 9MM" onChange={(e) => setCalibre(e.target.value)} /></div>
        <div className="form-group"><label htmlFor="dotc-ar-vence">Caducidad del permiso</label><input id="dotc-ar-vence" type="date" value={vence} onChange={(e) => setVence(e.target.value)} /></div>
      </div>
      <p className="dotc-nota">El cambio queda en el historial del arma con el dato anterior.</p>
    </Ventana>
  );
}

const TIPO_MOV: Record<string, string> = {
  ASIGNACION: 'Asignada', DEVOLUCION: 'Devuelta al rastrillo', TRASLADO: 'Traslado', EDICION: 'Corrección', DATOS: 'Datos del chaleco',
  AGREGAR: 'Fila agregada', QUITAR: 'Fila quitada', DESHACER: 'Deshecho',
};
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Historial del listado: quién, cuándo, qué serie y de dónde a dónde. */
function Historial({ contratoId, onClose }: { contratoId: number; onClose: () => void }) {
  const [movs, setMovs] = useState<MovimientoDotacion[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    getHistorialDotacion(contratoId)
      .then(setMovs)
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudo cargar el historial.')); setMovs([]); });
  }, [contratoId]);
  return (
    <Ventana mediana titulo="Historial de la dotación" onClose={onClose} pie={<button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>}>
      <Aviso texto={error} />
      {movs === null ? <div className="loading-state">Cargando...</div> : movs.length === 0 ? (
        <p className="dotc-nota">Todavía no hay movimientos en este contrato.</p>
      ) : (
        <ul className="dotc-historial">
          {movs.map((m) => (
            <li key={m.clave}>
              <div className="dotc-historial-cab">
                <strong>{TIPO_MOV[m.tipo] ?? m.tipo}</strong>
                {m.serie && <span className="dotc-numero">Serie {m.serie}</span>}
                <span className="dotc-historial-fecha">{fechaHora(m.fecha)}</span>
              </div>
              <div className="dotc-historial-det">{[m.puestoNombre, m.detalle].filter(Boolean).join(' · ')}</div>
              <div className="dotc-historial-quien">Por {m.porNombre}</div>
            </li>
          ))}
        </ul>
      )}
    </Ventana>
  );
}
