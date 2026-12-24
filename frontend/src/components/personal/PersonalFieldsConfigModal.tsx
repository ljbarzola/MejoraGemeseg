import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  X, Plus, Pencil, Trash2, Check, Settings2, Lock, GripVertical, ChevronUp, ChevronDown, Eye, EyeOff, FolderOpen, PanelRightOpen, PanelRightClose,
} from 'lucide-react';
import {
  getPersonalFieldDefinitions, createPersonalFieldDefinition, updatePersonalFieldDefinition, deletePersonalFieldDefinition,
  reordenarPersonalFieldDefinitions, getUsoPersonalFieldDefinition, getPersonalFichaOcultos, setPersonalFichaOculto,
  type PersonalFieldDefinition, type PersonalFieldType, type PersonalFieldScope, type PersonalFieldCategory,
} from '../../services/entidades.service';
import ConfirmDialog from '../common/ConfirmDialog';
import Selector from '../common/Selector';
import DocumentosRequeridosModal from './DocumentosRequeridosModal';
import { CAMPOS_FICHA_RETIRADOS } from './padron/fechas';
import {
  FICHA_POR_GRUPO, TIPO_ETIQUETA, camposDeSeccion, clavesFijas, etiquetaEnFicha, seccionesDeGrupo,
  type CampoSistema, type GrupoFicha, type PestanaFicha,
} from './fichaCampos';
import { useToast } from '../../contexts/ToastContext';
import { limpiarCambiosEn } from '../../utils/cierreDeModales';
import './personalFieldsConfig.css';

/** «Alta, Media, Baja» → ["Alta","Media","Baja"] (sin vacíos ni repetidas). */
const opcionesDeTexto = (t: string): string[] => [...new Set(t.split(/[,;\n]/).map((x) => x.trim().slice(0, 60)).filter(Boolean))].slice(0, 30);

const TIPOS: PersonalFieldType[] = ['TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'LIST'];
const TIPO_LARGO: Record<PersonalFieldType, string> = { TEXT: 'Texto', NUMBER: 'Número', DATE: 'Fecha', BOOLEAN: 'Sí / No', LIST: 'Lista de opciones' };

/** Orden de las secciones al guardar el orden completo (el mismo de la ficha). */
const ORDEN_CATEGORIAS: PersonalFieldCategory[] = ['PERSONAL', 'EMERGENCIA', 'LABORAL', 'ENTRENAMIENTO'];

interface Props {
  scope?: PersonalFieldScope;
  onClose: () => void;
  onChanged: () => void;
  /** Pestaña con la que se abre (id de FICHA_POR_GRUPO, p. ej. «documentos»). */
  pestanaInicial?: string;
}

interface Borrador { label: string; type: PersonalFieldType; options: string; required: boolean; category: PersonalFieldCategory }

/**
 * «Configurar campos» (2026-12-24): espejo de la ficha. Mismas pestañas y secciones, en el mismo orden; en cada sección
 * los datos propios de la ficha (candado) y los campos de la empresa, que se editan, se mueven de sección, se ordenan
 * arrastrando (o con las flechas en el celular) y se quitan avisando cuántas fichas tienen dato. Todo se guarda al momento
 * y la ficha lee el mismo orden y la misma sección (ver fichaCampos.ts).
 */
export default function PersonalFieldsConfigModal({ scope = 'GUARDIA', onClose, onChanged, pestanaInicial }: Props) {
  const { showToast } = useToast();
  const pestanas = FICHA_POR_GRUPO[scope];
  const [pestana, setPestana] = useState<string>(pestanas.some((p) => p.id === pestanaInicial) ? pestanaInicial! : pestanas[0].id);
  const [fields, setFields] = useState<PersonalFieldDefinition[]>([]);
  const [ocultos, setOcultos] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);
  const [previa, setPrevia] = useState(false);

  // Edición en línea: un solo formulario abierto a la vez (editar uno o agregar en una sección).
  const [editando, setEditando] = useState<number | null>(null);
  const [agregandoEn, setAgregandoEn] = useState<PersonalFieldCategory | null>(null);
  const [borrador, setBorrador] = useState<Borrador>({ label: '', type: 'TEXT', options: '', required: false, category: 'PERSONAL' });
  const [guardando, setGuardando] = useState(false);
  const [confirmarTipo, setConfirmarTipo] = useState<PersonalFieldDefinition | null>(null);
  const [quitando, setQuitando] = useState<{ def: PersonalFieldDefinition; conDato: number | null } | null>(null);

  // Arrastrar: qué campo se mueve y dónde caería (sección + posición).
  const [arrastrado, setArrastrado] = useState<number | null>(null);
  const [destino, setDestino] = useState<{ categoria: PersonalFieldCategory; indice: number } | null>(null);

  // Todo se guarda al momento: tras cada guardado la ventana queda «sin cambios» y cerrarla no pregunta «¿Descartar?».
  // (Esc y el clic afuera los maneja el cierre común de la app; con un formulario a medio escribir sí pregunta.)
  const ventanaRef = useRef<HTMLDivElement>(null);
  const guardado = () => limpiarCambiosEn(ventanaRef.current);

  const cargar = () => {
    setLoading(true);
    Promise.all([getPersonalFieldDefinitions(scope), getPersonalFichaOcultos(scope).catch(() => [] as string[])])
      .then(([defs, oc]) => { setFields(defs); setOcultos(oc); })
      .catch(() => setError('No se pudieron cargar los campos. Cierra la ventana y vuelve a abrirla.'))
      .finally(() => setLoading(false));
  };
  useEffect(cargar, [scope]);

  const mensaje = (err: unknown, porDefecto: string) => {
    const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
    return typeof m === 'string' && m.length < 200 ? m : porDefecto;
  };

  // Los «retirados» (Horario, Puesto formal) ya no salen en la ficha: tampoco aquí.
  const visibles = useMemo(() => fields.filter((f) => scope !== 'GUARDIA' || !CAMPOS_FICHA_RETIRADOS.includes(f.key)), [fields, scope]);
  const deSeccion = (c: PersonalFieldCategory) => camposDeSeccion(visibles, scope, c);
  const secciones = seccionesDeGrupo(scope);
  const actual: PestanaFicha = pestanas.find((p) => p.id === pestana) ?? pestanas[0];

  const cerrarFormulario = () => { setEditando(null); setAgregandoEn(null); setError(''); guardado(); };

  const abrirAgregar = (categoria: PersonalFieldCategory) => {
    setEditando(null);
    setError('');
    setAgregandoEn(categoria);
    setBorrador({ label: '', type: 'TEXT', options: '', required: false, category: categoria });
  };
  const abrirEditar = (f: PersonalFieldDefinition) => {
    setAgregandoEn(null);
    setError('');
    setEditando(f.id);
    setBorrador({ label: f.label, type: f.type, options: (f.options ?? []).join(', '), required: !!f.required, category: f.category });
  };

  const validar = (): string | null => {
    if (!borrador.label.trim()) return 'Escribe el nombre del campo.';
    if (borrador.type === 'LIST' && opcionesDeTexto(borrador.options).length === 0) return 'Escribe al menos una opción para la lista, separadas por coma.';
    return null;
  };

  const crear = async () => {
    const v = validar();
    if (v) { setError(v); return; }
    setGuardando(true);
    setError('');
    try {
      await createPersonalFieldDefinition({
        label: borrador.label.trim(), type: borrador.type, scope, category: borrador.category, required: borrador.required,
        ...(borrador.type === 'LIST' ? { options: opcionesDeTexto(borrador.options) } : {}),
      });
      showToast(`«${borrador.label.trim()}» se agregó a la ficha.`, 'success');
      setAgregandoEn(null);
      guardado();
      cargar();
      onChanged();
    } catch (err) {
      setError(mensaje(err, 'No se pudo agregar el campo. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  };

  /** Guarda la edición. Si cambia de sección, el campo va al final de la sección nueva (igual que en la ficha). */
  const guardarEdicion = async (f: PersonalFieldDefinition, confirmado = false) => {
    const v = validar();
    if (v) { setError(v); return; }
    if (borrador.type !== f.type && !confirmado) { setConfirmarTipo(f); return; }
    setConfirmarTipo(null);
    setGuardando(true);
    setError('');
    try {
      const cambiaSeccion = borrador.category !== f.category;
      await updatePersonalFieldDefinition(f.id, {
        label: borrador.label.trim(), type: borrador.type, required: borrador.required,
        ...(borrador.type === 'LIST' ? { options: opcionesDeTexto(borrador.options) } : {}),
      });
      if (cambiaSeccion) await mover(f.id, borrador.category, deSeccion(borrador.category).length, false);
      setEditando(null);
      guardado();
      showToast(cambiaSeccion ? `«${borrador.label.trim()}» se movió a ${secciones.find((s) => s.categoria === borrador.category)?.titulo}.` : 'Cambios guardados.', 'success');
      cargar();
      onChanged();
    } catch (err) {
      setError(mensaje(err, 'No se pudo guardar el campo. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  };

  /** Mueve un campo a `categoria` en la posición `indice` y guarda el orden completo del grupo. */
  async function mover(id: number, categoria: PersonalFieldCategory, indice: number, avisar = true) {
    const campo = fields.find((f) => f.id === id);
    if (!campo) return;
    const fijas = clavesFijas(scope);
    const porCategoria = new Map<PersonalFieldCategory, PersonalFieldDefinition[]>();
    const ordenados = [...fields].sort((a, b) => a.order - b.order || a.id - b.id);
    for (const c of ORDEN_CATEGORIAS) porCategoria.set(c, []);
    for (const f of ordenados) {
      if (f.id === id) continue;
      if (!porCategoria.has(f.category)) porCategoria.set(f.category, []);
      porCategoria.get(f.category)!.push(f);
    }
    // La posición cuenta solo los campos que se ven en la lista; los fijos y retirados conservan su lugar relativo.
    const lista = porCategoria.get(categoria)!;
    const enVista = lista.filter((f) => !fijas.includes(f.key) && (scope !== 'GUARDIA' || !CAMPOS_FICHA_RETIRADOS.includes(f.key)));
    const ancla = enVista[indice];
    const pos = ancla ? lista.indexOf(ancla) : lista.length;
    lista.splice(pos, 0, { ...campo, category: categoria });
    const nuevo = [...porCategoria.values()].flat();
    const antes = fields;
    setFields(nuevo.map((f, i) => ({ ...f, order: i })));
    try {
      const guardados = await reordenarPersonalFieldDefinitions(scope, nuevo.map((f) => ({ id: f.id, category: f.category })));
      setFields(guardados);
      guardado();
      onChanged();
      if (avisar && campo.category !== categoria) showToast(`«${campo.label}» se movió a ${secciones.find((s) => s.categoria === categoria)?.titulo}.`, 'success');
    } catch (err) {
      setFields(antes);
      setError(mensaje(err, 'No se pudo guardar el nuevo orden. Inténtalo de nuevo.'));
      throw err;
    }
  }
  const moverSeguro = (id: number, categoria: PersonalFieldCategory, indice: number) => { mover(id, categoria, indice).catch(() => {}); };

  const pedirQuitar = async (def: PersonalFieldDefinition) => {
    setError('');
    setQuitando({ def, conDato: null });
    try {
      const { conDato } = await getUsoPersonalFieldDefinition(def.id);
      setQuitando((q) => (q && q.def.id === def.id ? { def, conDato } : q));
    } catch {
      setQuitando((q) => (q && q.def.id === def.id ? { def, conDato: -1 } : q));
    }
  };
  const quitar = async () => {
    if (!quitando) return;
    const { def } = quitando;
    setQuitando(null);
    try {
      await deletePersonalFieldDefinition(def.id);
      showToast(`«${def.label}» ya no se muestra en la ficha.`, 'success');
      guardado();
      cargar();
      onChanged();
    } catch (err) {
      setError(mensaje(err, 'No se pudo quitar el campo. Inténtalo de nuevo.'));
    }
  };

  const cambiarOculto = async (c: CampoSistema) => {
    const oculto = !ocultos.includes(c.clave);
    setError('');
    try {
      setOcultos(await setPersonalFichaOculto(scope, c.clave, oculto));
      guardado();
      showToast(oculto ? `«${c.etiqueta}» ya no se pide en la ficha. Lo guardado se conserva.` : `«${c.etiqueta}» vuelve a verse en la ficha.`, 'success');
      onChanged();
    } catch (err) {
      setError(mensaje(err, 'No se pudo cambiar. Inténtalo de nuevo.'));
    }
  };

  const cambiarRequeridoFijo = async (claveCampo: string) => {
    const def = fields.find((f) => f.key === claveCampo);
    if (!def) return;
    setError('');
    try {
      await updatePersonalFieldDefinition(def.id, { required: !def.required });
      setFields((prev) => prev.map((f) => (f.id === def.id ? { ...f, required: !def.required } : f)));
      guardado();
      onChanged();
    } catch (err) {
      setError(mensaje(err, 'No se pudo guardar. Inténtalo de nuevo.'));
    }
  };

  // ───────────── Arrastrar y soltar (escritorio) ─────────────
  const alArrastrarSobre = (e: DragEvent<HTMLElement>, categoria: PersonalFieldCategory, indice: number) => {
    if (arrastrado === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = e.currentTarget.getBoundingClientRect();
    const i = e.clientY > r.top + r.height / 2 ? indice + 1 : indice;
    if (!destino || destino.categoria !== categoria || destino.indice !== i) setDestino({ categoria, indice: i });
  };
  const alSoltar = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    // La fila está dentro de la lista: sin esto el mismo soltar se guardaba dos veces.
    e.stopPropagation();
    const id = arrastrado;
    const d = destino;
    setArrastrado(null);
    setDestino(null);
    if (id === null || !d) return;
    const campo = fields.find((f) => f.id === id)!;
    const lista = deSeccion(d.categoria);
    const desde = lista.findIndex((f) => f.id === id);
    // Al bajar dentro de la misma sección, el hueco que deja el campo corre la posición en uno.
    const indice = desde >= 0 && desde < d.indice ? d.indice - 1 : d.indice;
    if (campo.category === d.categoria && desde === indice) return;
    moverSeguro(id, d.categoria, indice);
  };

  // ───────────── Piezas ─────────────
  const formulario = (f: PersonalFieldDefinition | null) => (
    <div className={`cfc-form${f ? '' : ' cfc-form--nuevo'}`} role="group" aria-label={f ? `Editar ${f.label}` : 'Campo nuevo'}>
      <div className="form-group cfc-form-nombre">
        <label htmlFor="cfc-nombre">Nombre del campo</label>
        <input
          id="cfc-nombre" type="text" value={borrador.label} maxLength={60} autoFocus placeholder="Ej. Talla de uniforme"
          onChange={(e) => setBorrador({ ...borrador, label: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (f) guardarEdicion(f); else crear(); } if (e.key === 'Escape') { e.stopPropagation(); cerrarFormulario(); } }}
        />
      </div>
      <div className="form-group">
        <label htmlFor="cfc-tipo">Tipo de dato</label>
        <Selector id="cfc-tipo" value={borrador.type} onChange={(e) => setBorrador({ ...borrador, type: e.target.value as PersonalFieldType })}>
          {TIPOS.map((t) => <option key={t} value={t}>{TIPO_LARGO[t]}</option>)}
        </Selector>
      </div>
      {f && (
        <div className="form-group">
          <label htmlFor="cfc-seccion">Sección</label>
          <Selector id="cfc-seccion" value={borrador.category} onChange={(e) => setBorrador({ ...borrador, category: e.target.value as PersonalFieldCategory })}>
            {secciones.map((s) => <option key={s.categoria} value={s.categoria}>{s.titulo}</option>)}
          </Selector>
        </div>
      )}
      {borrador.type === 'LIST' && (
        <div className="form-group cfc-form-ancho">
          <label htmlFor="cfc-opciones">Opciones, separadas por coma</label>
          <input id="cfc-opciones" type="text" value={borrador.options} placeholder="Ej. S, M, L, XL" onChange={(e) => setBorrador({ ...borrador, options: e.target.value })} />
        </div>
      )}
      <label className="cfc-check">
        <input type="checkbox" checked={borrador.required} onChange={(e) => setBorrador({ ...borrador, required: e.target.checked })} />
        <span>Requerido <em>(sale con asterisco y cuenta como dato pendiente; nunca impide guardar)</em></span>
      </label>
      <div className="cfc-form-botones">
        <button type="button" className="btn-secondary" onClick={cerrarFormulario} disabled={guardando}>Cancelar</button>
        <button type="button" className="auth-btn" onClick={() => (f ? guardarEdicion(f) : crear())} disabled={guardando || !borrador.label.trim()}>
          {f ? <><Check size={15} aria-hidden /> {guardando ? 'Guardando…' : 'Guardar'}</> : <><Plus size={15} aria-hidden /> {guardando ? 'Agregando…' : 'Agregar a la ficha'}</>}
        </button>
      </div>
    </div>
  );

  /** Une en una sola fila los datos seguidos que comparten `fila` (Apellidos, Nombres y Cédula). */
  const filasSistema = (lista: CampoSistema[]) => {
    const salida: CampoSistema[][] = [];
    for (const c of lista) {
      const ultimo = salida[salida.length - 1];
      if (c.fila && ultimo && ultimo[0].fila === c.fila) ultimo.push(c);
      else salida.push([c]);
    }
    return salida.map((g) => (g.length === 1 ? filaSistema(g[0]) : filaSistemaJunta(g)));
  };
  const filaSistemaJunta = (g: CampoSistema[]) => (
    <li key={g.map((c) => c.clave).join('-')} className="cfc-fila cfc-fila--sistema">
      <span className="cfc-candado" title="Datos propios de la ficha: no se mueven ni se borran" aria-hidden><Lock size={13} /></span>
      <div className="cfc-fila-texto">
        <span className="cfc-nombre">
          {g.map((c, i) => (
            <span key={c.clave}>{c.etiqueta}{c.obligatorio && <span className="cfc-ast" aria-label="obligatorio">*</span>}{i < g.length - 2 ? ', ' : i === g.length - 2 ? ' y ' : ''}</span>
          ))}
        </span>
        {g[0].nota && <span className="cfc-nota">{g[0].nota}</span>}
      </div>
      <span className="cfc-tipo">{g[0].tipo}</span>
    </li>
  );

  const filaSistema = (c: CampoSistema) => {
    const oculto = ocultos.includes(c.clave);
    const def = c.claveCampo ? fields.find((f) => f.key === c.claveCampo) : undefined;
    const obligatorio = c.obligatorio;
    return (
      <li key={c.clave} className={`cfc-fila cfc-fila--sistema${oculto ? ' cfc-fila--oculta' : ''}`}>
        <span className="cfc-candado" title="Dato propio de la ficha: no se mueve ni se borra" aria-hidden><Lock size={13} /></span>
        <div className="cfc-fila-texto">
          <span className="cfc-nombre">{c.etiqueta}{(obligatorio || def?.required) && <span className="cfc-ast" aria-label="obligatorio">*</span>}</span>
          {c.nota && <span className="cfc-nota">{oculto ? 'Oculto en la ficha. Lo ya guardado se conserva.' : c.nota}</span>}
        </div>
        <span className="cfc-tipo">{c.tipo}</span>
        <div className="cfc-acciones">
          {def && !obligatorio && (
            <label className="cfc-chip-check" title="Sale con asterisco y cuenta como dato pendiente">
              <input type="checkbox" checked={!!def.required} onChange={() => cambiarRequeridoFijo(def.key)} /> Requerido
            </label>
          )}
          {c.ocultable && (
            <button type="button" className={`cfc-btn-ojo${oculto ? ' cfc-btn-ojo--oculto' : ''}`} onClick={() => cambiarOculto(c)} aria-pressed={!oculto} title={oculto ? 'Volver a mostrarlo en la ficha' : 'Ocultarlo de la ficha'}>
              {oculto ? <><EyeOff size={14} aria-hidden /> <span>Oculto</span></> : <><Eye size={14} aria-hidden /> <span>Visible</span></>}
            </button>
          )}
        </div>
      </li>
    );
  };

  const filaCampo = (f: PersonalFieldDefinition, i: number, lista: PersonalFieldDefinition[], g: GrupoFicha) => {
    if (editando === f.id) return <li key={f.id} className="cfc-fila cfc-fila--edicion">{formulario(f)}</li>;
    const cat = g.categoria!;
    const marca = destino && destino.categoria === cat ? (destino.indice === i ? ' cfc-fila--soltar-antes' : destino.indice === i + 1 && i === lista.length - 1 ? ' cfc-fila--soltar-despues' : '') : '';
    const etiqueta = etiquetaEnFicha(f);
    return (
      <li
        key={f.id}
        className={`cfc-fila cfc-fila--campo${arrastrado === f.id ? ' cfc-fila--arrastrando' : ''}${marca}`}
        draggable
        onDragStart={(e) => { setArrastrado(f.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(f.id)); }}
        onDragEnd={() => { setArrastrado(null); setDestino(null); }}
        onDragOver={(e) => alArrastrarSobre(e, cat, i)}
        onDrop={alSoltar}
        data-testid={`campo-${f.key}`}
      >
        <span className="cfc-asa" title="Arrastra para cambiar el orden o la sección" aria-hidden><GripVertical size={16} /></span>
        <div className="cfc-fila-texto">
          <span className="cfc-nombre">{etiqueta}{f.required && <span className="cfc-ast" aria-label="requerido">*</span>}</span>
          <span className="cfc-tipo-movil">{TIPO_ETIQUETA[f.type]}</span>
          {(f.type === 'LIST' && !!f.options?.length) || etiqueta !== f.label ? (
            <span className="cfc-nota">
              {etiqueta !== f.label && <>En la lista y al importar: «{f.label}». </>}
              {f.type === 'LIST' && !!f.options?.length && <>Opciones: {f.options.slice(0, 4).join(', ')}{f.options.length > 4 ? `… (${f.options.length})` : ''}</>}
            </span>
          ) : null}
        </div>
        <span className="cfc-tipo">{TIPO_ETIQUETA[f.type]}</span>
        <div className="cfc-acciones">
          <button type="button" className="cfc-btn-icono cfc-flecha" onClick={() => moverSeguro(f.id, cat, i - 1)} disabled={i === 0} aria-label={`Subir ${f.label}`} title="Subir"><ChevronUp size={16} /></button>
          <button type="button" className="cfc-btn-icono cfc-flecha" onClick={() => moverSeguro(f.id, cat, i + 1)} disabled={i === lista.length - 1} aria-label={`Bajar ${f.label}`} title="Bajar"><ChevronDown size={16} /></button>
          <button type="button" className="cfc-btn-icono" onClick={() => abrirEditar(f)} aria-label={`Editar ${f.label}`} title="Editar o mover de sección"><Pencil size={15} /></button>
          <button type="button" className="cfc-btn-icono cfc-btn-icono--peligro" onClick={() => pedirQuitar(f)} aria-label={`Quitar ${f.label}`} title="Quitar de la ficha"><Trash2 size={15} /></button>
        </div>
      </li>
    );
  };

  const grupo = (g: GrupoFicha) => {
    const lista = g.categoria ? deSeccion(g.categoria) : [];
    const antes = g.antes ?? [];
    const despues = g.despues ?? [];
    const cat = g.categoria;
    return (
      <section key={g.id} className={`cfc-grupo${g.subseccion ? ' cfc-grupo--sub' : ''}`} aria-labelledby={`cfc-g-${g.id}`}>
        <header className="cfc-grupo-cab">
          <h4 id={`cfc-g-${g.id}`}>{g.titulo}</h4>
          <span className="cfc-grupo-cuenta">{antes.length + despues.length > 0 ? `${antes.length + despues.length} de la ficha · ` : ''}{lista.length} {lista.length === 1 ? 'propio' : 'propios'}</span>
        </header>
        {g.ayuda && <p className="cfc-grupo-ayuda">{g.ayuda}</p>}
        <ul className="cfc-lista">
          {filasSistema(antes)}
        </ul>
        {cat && (
          <ul
            className={`cfc-lista cfc-lista--propios${arrastrado !== null ? ' cfc-lista--arrastre' : ''}${destino?.categoria === cat && lista.length === 0 ? ' cfc-lista--soltar' : ''}`}
            onDragOver={(e) => { if (lista.length === 0) alArrastrarSobre(e, cat, 0); else if (arrastrado !== null) e.preventDefault(); }}
            onDrop={alSoltar}
            aria-label={`Campos propios de ${g.titulo}`}
          >
            {lista.length === 0 && agregandoEn !== cat && (
              <li className="cfc-vacio">{arrastrado !== null ? 'Suelta aquí para moverlo a esta sección' : 'Todavía no hay campos propios en esta sección.'}</li>
            )}
            {lista.map((f, i) => filaCampo(f, i, lista, g))}
            {agregandoEn === cat && <li className="cfc-fila cfc-fila--edicion">{formulario(null)}</li>}
          </ul>
        )}
        {despues.length > 0 && <ul className="cfc-lista">{filasSistema(despues)}</ul>}
        {cat && agregandoEn !== cat && (
          <button type="button" className="cfc-agregar" onClick={() => abrirAgregar(cat)}>
            <Plus size={15} aria-hidden /> Agregar campo{g.subseccion ? ` en ${g.titulo}` : ''}
          </button>
        )}
      </section>
    );
  };

  // Vista previa: cómo se ve la pestaña en la ficha (solo etiquetas y cajas, sin datos).
  const previaGrupo = (g: GrupoFicha) => {
    const items: { k: string; t: string; ancho?: boolean; ast?: boolean }[] = [];
    for (const c of g.antes ?? []) if (!ocultos.includes(c.clave)) items.push({ k: c.clave, t: c.etiqueta, ancho: c.tipo === 'Bloque', ast: c.obligatorio || (c.claveCampo ? !!fields.find((f) => f.key === c.claveCampo)?.required : false) });
    const propios = g.categoria ? deSeccion(g.categoria) : [];
    if (g.categoria === 'ENTRENAMIENTO' && propios.length) items.push({ k: 'sub-otros', t: '__sub__Otros entrenamientos' });
    for (const f of propios) items.push({ k: String(f.id), t: etiquetaEnFicha(f), ast: f.required });
    for (const c of g.despues ?? []) if (!ocultos.includes(c.clave)) items.push({ k: c.clave, t: c.etiqueta, ancho: true });
    return (
      <div key={g.id} className={g.subseccion ? 'cfc-previa-sub' : 'cfc-previa-sec'}>
        {g.subseccion ? <p className="cfc-previa-subt">{g.titulo}</p> : <p className="cfc-previa-t"><span aria-hidden />{g.titulo}</p>}
        <div className="cfc-previa-grid">
          {items.length === 0 && <span className="cfc-previa-vacio">Sin campos</span>}
          {items.map((it) => it.t.startsWith('__sub__') ? (
            <p key={it.k} className="cfc-previa-subt">{it.t.slice(7)}</p>
          ) : (
            <div key={it.k} className={`cfc-previa-campo${it.ancho ? ' cfc-previa-campo--ancho' : ''}`}>
              <span>{it.t}{it.ast && <b>*</b>}</span><i />
            </div>
          ))}
        </div>
      </div>
    );
  };

  const nombreGrupo = scope === 'PERSONAL_ADMIN' ? 'cada persona del personal administrativo' : 'cada guardia';
  const tienePrevia = actual.grupos.length > 0;

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div ref={ventanaRef} className="modal modal-ventas-lg cfc" role="dialog" aria-modal="true" aria-labelledby="cfc-titulo" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <div style={{ minWidth: 0 }}>
              <h3 id="cfc-titulo" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Settings2 size={17} aria-hidden /> Configurar campos de la ficha</h3>
              <p className="cfc-sub">{scope === 'PERSONAL_ADMIN' ? 'Personal administrativo' : 'Guardias'}</p>
            </div>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
          </div>
          <div className="modal-body cfc-cuerpo-modal">
            <p className="cfc-intro">
              Mismas pestañas y mismo orden que la ficha de {nombreGrupo}. Lo que cambies se guarda al momento.
              <span className="cfc-leyenda"><Lock size={12} aria-hidden /> dato de la ficha · <GripVertical size={12} aria-hidden /> campo de la empresa: arrástralo para ordenarlo o pásalo a otra sección</span>
            </p>

            {error && <div ref={errorRef} className="form-error" role="alert">{error}</div>}

            <div className="cfc-barra">
              <nav className="ficha-nav cfc-nav" role="tablist" aria-label="Pestañas de la ficha">
                {pestanas.map((p) => (
                  <button key={p.id} type="button" role="tab" aria-selected={pestana === p.id} className={pestana === p.id ? 'activa' : ''} onClick={() => { cerrarFormulario(); setPestana(p.id); }}>
                    {p.titulo}
                  </button>
                ))}
              </nav>
              {tienePrevia && (
                <button type="button" className="btn-secondary cfc-btn-previa" aria-pressed={previa} onClick={() => setPrevia((v) => !v)}>
                  {previa ? <PanelRightClose size={15} aria-hidden /> : <PanelRightOpen size={15} aria-hidden />} <span>{previa ? 'Ocultar vista previa' : 'Vista previa'}</span>
                </button>
              )}
            </div>

            {loading ? (
              <div className="loading-state">Cargando campos…</div>
            ) : actual.soloInfo === 'documentos-requeridos' ? (
              <DocumentosRequeridosModal embedded onClose={onClose} />
            ) : actual.soloInfo ? (
              <div className="cfc-info"><FolderOpen size={18} aria-hidden /><p>{actual.soloInfo}</p></div>
            ) : (
              <div className={`cfc-cuerpo${previa ? ' cfc-cuerpo--previa' : ''}`}>
                <div className="cfc-grupos">{actual.grupos.map(grupo)}</div>
                {previa && (
                  <aside className="cfc-previa" aria-label="Vista previa de la ficha">
                    <p className="cfc-previa-cab">Así se ve en la ficha</p>
                    {actual.grupos.map(previaGrupo)}
                  </aside>
                )}
              </div>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>

      {confirmarTipo && (
        <ConfirmDialog
          title="Cambiar el tipo de dato"
          message={`«${confirmarTipo.label}» pasará de ${TIPO_LARGO[confirmarTipo.type]} a ${TIPO_LARGO[borrador.type]}. Lo que ya está escrito en las fichas no se borra ni se convierte: se mostrará con el tipo nuevo, así que revisa que siga teniendo sentido.`}
          confirmLabel={guardando ? 'Guardando…' : 'Sí, cambiar'}
          onConfirm={() => guardarEdicion(confirmarTipo, true)}
          onCancel={() => setConfirmarTipo(null)}
        />
      )}
      {quitando && (
        <ConfirmDialog
          title="Quitar campo de la ficha"
          danger={!!quitando.conDato && quitando.conDato > 0}
          message={
            quitando.conDato === null ? 'Revisando cuántas fichas tienen este dato…'
              : (
                <>
                  {quitando.conDato > 0 ? (
                    <p style={{ margin: '0 0 8px' }}><strong>«{quitando.def.label}» tiene datos en {quitando.conDato} {quitando.conDato === 1 ? 'ficha' : 'fichas'}.</strong></p>
                  ) : quitando.conDato === 0 ? (
                    <p style={{ margin: '0 0 8px' }}>Ninguna ficha tiene datos en «{quitando.def.label}».</p>
                  ) : (
                    <p style={{ margin: '0 0 8px' }}>No se pudo revisar cuántas fichas tienen este dato.</p>
                  )}
                  <p style={{ margin: 0 }}>Dejará de verse en la ficha, en la lista y al importar. Lo ya escrito no se borra: si vuelves a crear un campo con el mismo nombre, reaparece.</p>
                </>
              )
          }
          confirmLabel={quitando.conDato === null ? 'Revisando…' : 'Sí, quitar'}
          onConfirm={() => { if (quitando.conDato !== null) quitar(); }}
          onCancel={() => setQuitando(null)}
        />
      )}
    </>
  );
}
