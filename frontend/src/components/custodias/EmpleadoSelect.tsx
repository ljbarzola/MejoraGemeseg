import { useState, useEffect, useLayoutEffect, useRef, Fragment } from 'react';
import { Check, Plus } from 'lucide-react';
import { createPortal } from 'react-dom';
import { getAvailableCustodios } from '../../services/custodia.service';
import { getGuardias } from '../../services/entidades.service';
import { getOpcionesGuardias } from '../../services/guardiasListado.service';
import PersonaRapidaModal from './PersonaRapidaModal';
import { getPersonaPadron } from '../../services/padron.service';
import PonerCedulaModal from './PonerCedulaModal';
import { cedulaMostrable } from '../../utils/postulacionValidacion';
import { usePerm } from '../../contexts/PermissionsContext';

interface Empleado {
  name: string;
  cedula: string;
  /** Solo el padrón de RRHH: la cédula de verdad cuando `cedula` es la clave interna («ID-…»). */
  cedulaReal?: string | null;
  status?: string;
  /** Aún no tiene cédula o documento cargado en RRHH (la cédula llega vacía). */
  sinCedula?: boolean;
  /** Tiene marcada «Es custodio» en su ficha (solo lo informa el selector de viajes). */
  esCustodio?: boolean;
}

// Cada selector carga su propia lista al abrirse, así que una persona creada en uno no la vería el de al lado
// (Chofer, Custodio 1 y Custodio 2 comparten el mismo formulario). Al crearla se avisa a todos con este evento.
const EVENTO_PERSONA_CREADA = 'empleado-select:persona-creada';

// Mismo recurso cuando a alguien «Sin cédula» se le pone su cédula (desde un selector o desde Guardias de Operaciones).
export const EVENTO_PERSONA_ACTUALIZADA = 'empleado-select:persona-actualizada';
export interface PersonaActualizada { nombreAnterior: string; name: string; cedula: string }

function unirPersona(lista: Empleado[], p: Empleado): Empleado[] {
  return lista.some((x) => x.name === p.name && x.cedula === p.cedula) ? lista : [...lista, p];
}

// Los nombres de RRHH vienen en mayúsculas ("HIDALGO ZAMBRANO EITHER SMITH"): se leen mejor como nombre propio.
function nombrePropio(nombre: string): string {
  return nombre.toLowerCase().replace(/(^|\s)(\S)/g, (_m, sp: string, c: string) => sp + c.toUpperCase());
}

function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  return ((palabras[0]?.[0] ?? '') + (palabras[1]?.[0] ?? '')).toUpperCase();
}

/** Lo que se ve como cédula: la real si la hay (RRHH guarda a la persona con una clave interna) o, si no, el documento tal cual. */
const documentoDe = (e: Empleado) => cedulaMostrable(e.cedulaReal) || cedulaMostrable(e.cedula);

const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();

/** Marca en el texto lo que la persona escribió (sin distinguir mayúsculas ni tildes). */
function Resaltado({ texto, termino }: { texto: string; termino: string }) {
  const t = termino.trim();
  if (!t) return <>{texto}</>;
  const i = sinTildes(texto).indexOf(sinTildes(t));
  if (i < 0) return <>{texto}</>;
  return (
    <Fragment>
      {texto.slice(0, i)}
      <mark style={{ background: '#fde68a', color: 'inherit', borderRadius: 3, padding: '0 1px' }}>{texto.slice(i, i + t.length)}</mark>
      {texto.slice(i + t.length)}
    </Fragment>
  );
}

interface Props {
  label: string;
  /** Cargo con el que nace quien se crea con «Créalo aquí» (por defecto «Custodio»; el chofer lleva «Chofer»). */
  cargoNuevo?: string;
  /** Avisa lo que se va escribiendo en el buscador (para preguntar antes de descartar un texto a medias). */
  onTexto?: (texto: string) => void;
  value: { nombre: string; cedula: string };
  onChange: (val: { nombre: string; cedula: string }) => void;
  excludeCedulas?: string[];
  /** Nombres ya elegidos en otros campos: sirve para no repetir a quien aún no tiene cédula (no se puede excluir por ella). */
  excludeNombres?: string[];
  required?: boolean;
  /**
   * De dónde sale la lista de guardias (2026-12-08). Operaciones y Custodias tienen su PROPIO listado base (sin Drive ni
   * padrón de RRHH): 'OPERACIONES' lo pide a /operaciones/guardias-listado/opciones y 'CUSTODIAS' (por defecto) a
   * /custodias/available-custodios, que lee ese mismo listado. 'RRHH' sigue siendo el padrón de RRHH
   * (GET /personal/guardias) y solo lo usan las pantallas de RRHH. Cada endpoint está detrás de la sección de su módulo.
   */
  source?: 'CUSTODIAS' | 'RRHH' | 'OPERACIONES';
  /**
   * Modo del formulario del viaje (2026-11-17): solo se puede ELEGIR de la lista (escribir únicamente la filtra,
   * nunca guarda un nombre suelto sin cédula) o CREAR a la persona con el botón «No existe, créalo aquí».
   * Sin esto el selector funciona como siempre: acepta el texto escrito.
   */
  permitirCrear?: boolean;
  /** `id` del cuadro de texto: permite llevar el foco a este campo cuando el formulario marca un error. */
  inputId?: string;
  /**
   * Solo se puede ELEGIR de la lista (2026-12-15, Asignar arma): escribir filtra pero nunca guarda un texto suelto, Enter elige la
   * opción resaltada y no se ofrece crear a la persona. Es el modo de `permitirCrear` sin el botón «Créalo aquí».
   */
  soloElegir?: boolean;
}

export default function EmpleadoSelect({ label, cargoNuevo, onTexto, value, onChange, excludeCedulas = [], excludeNombres = [], required, source = 'CUSTODIAS', permitirCrear = false, inputId, soloElegir = false }: Props) {
  // Elegir de la lista sin aceptar texto suelto: lo piden «Créalo aquí» (permitirCrear) y «solo elegir».
  const soloLista = permitirCrear || soloElegir;
  // «Poner cédula» escribe en Operaciones: solo se ofrece a quien puede escribir ahí (RRHH no lo necesita, tiene su ficha).
  // «Poner cédula» escribe con el permiso del módulo desde donde se usa el selector (Operaciones o Custodias).
  const { canWrite } = usePerm();
  const puedePonerCedula = canWrite(source === 'OPERACIONES' ? 'OPERACIONES' : 'CUSTODIAS');
  // Los nombres del listado de Operaciones/Custodias se muestran tal cual (igual que en la lista); solo el padrón de RRHH, que viene en mayúsculas, se pasa a nombre propio.
  const verNombre = (n: string) => (source === 'RRHH' ? nombrePropio(n) : n);
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [search, setSearch] = useState(value.nombre || '');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [creando, setCreando] = useState(false);
  const [poniendoCedula, setPoniendoCedula] = useState<Empleado | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  // La lista se pinta en <body> con posición fija (2026-12-22): dentro de una ventana con scroll se cortaba y tapaba «Cancelar».
  const cajaRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number; alto: number } | null>(null);
  const [activo, setActivo] = useState(0);
  const [navegado, setNavegado] = useState(false);
  const [tecleado, setTecleado] = useState(false);

  useEffect(() => {
    setSearch(value.nombre || '');
  }, [value.nombre]);

  useEffect(() => {
    setLoading(true);
    const cargar = source === 'RRHH' ? getGuardias() : source === 'OPERACIONES' ? getOpcionesGuardias() : getAvailableCustodios();
    cargar
      .then((data: any) => {
        if (Array.isArray(data)) {
          setEmpleados(data);
        } else if (data && Array.isArray(data.value)) {
          setEmpleados(data.value);
        }
      })
      .catch(() => setEmpleados([]))
      .finally(() => setLoading(false));
  }, [source]);

  useEffect(() => {
    const alCrearOtro = (ev: Event) => {
      const p = (ev as CustomEvent<Empleado>).detail;
      if (p) setEmpleados((prev) => unirPersona(prev, p));
    };
    window.addEventListener(EVENTO_PERSONA_CREADA, alCrearOtro);
    return () => window.removeEventListener(EVENTO_PERSONA_CREADA, alCrearOtro);
  }, []);

  // Alguien «Sin cédula» recibió su cédula en otro selector u otra pantalla: se actualiza aquí la lista y, si es la
  // persona elegida, también lo elegido (así el formulario ya lleva su cédula).
  useEffect(() => {
    const alActualizar = (ev: Event) => {
      const p = (ev as CustomEvent<PersonaActualizada>).detail;
      if (!p) return;
      setEmpleados((prev) =>
        prev.map((x) => (x.name === p.nombreAnterior && !x.cedula ? { ...x, name: p.name, cedula: p.cedula, sinCedula: false } : x)),
      );
      if (value.nombre === p.nombreAnterior && !value.cedula) onChange({ nombre: p.name, cedula: p.cedula });
    };
    window.addEventListener(EVENTO_PERSONA_ACTUALIZADA, alActualizar);
    return () => window.removeEventListener(EVENTO_PERSONA_ACTUALIZADA, alActualizar);
  }, [value.nombre, value.cedula, onChange]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node) && !panelRef.current?.contains(e.target as Node)) {
        setOpen(false);
        // Escribir solo filtra: si no se eligió a nadie, el cuadro vuelve a mostrar a quien estaba elegido.
        if (soloLista) setSearch(value.nombre || '');
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [soloLista, value.nombre]);

  // If search matches current selection exactly, show all non-excluded employees on focus
  // Sin permitirCrear, escribir también actualiza value.nombre (texto suelto), así que el texto siempre «coincide» con lo
  // elegido: por eso solo cuenta como selección exacta si la persona todavía no ha tecleado en este cuadro.
  const isExactSelection = value.nombre && search.trim().toLowerCase() === value.nombre.trim().toLowerCase() && (soloLista || !tecleado);
  
  const coincidentes = empleados.filter((e) => {
    if (e.cedula && excludeCedulas.includes(e.cedula)) return false;
    if (excludeNombres.some((n) => n && n.trim().toLowerCase() === e.name.trim().toLowerCase())) return false;
    if (!search.trim() || isExactSelection) return true;
    const term = sinTildes(search.trim());
    // También se encuentra por una clave con guiones o espacios («EJ-GUARDIA-001» o «EJGUARDIA001»): se compara sin esos signos.
    const termClave = term.replace(/[^a-z0-9]/g, '');
    return (
      sinTildes(e.name).includes(term) ||
      (documentoDe(e) !== '' &&
        (documentoDe(e).toLowerCase().includes(term) || (termClave.length >= 3 && documentoDe(e).toLowerCase().replace(/[^a-z0-9]/g, '').includes(termClave))))
    );
  });

  // Primero los marcados «Es custodio» y después el resto (una persona recién creada entra al final de la lista local).
  const filtered = source === 'CUSTODIAS' ? [...coincidentes.filter((e) => e.esCustodio), ...coincidentes.filter((e) => !e.esCustodio)] : coincidentes;
  // Solo el selector de viajes (CUSTODIAS) informa «Es custodio»; si nadie está marcado no hay grupos que separar.
  const nCustodios = filtered.filter((e) => e.esCustodio).length;
  const agrupar = source === 'CUSTODIAS' && nCustodios > 0;

  // Dónde va la lista: debajo del cuadro si cabe y, si no, arriba; nunca más alta que el espacio libre.
  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    const colocar = () => {
      const r = cajaRef.current?.getBoundingClientRect();
      if (!r) return;
      // Dentro de una ventana, la lista no pasa de su cabecera ni de su pie (ahí se ven los avisos y los botones).
      const ventana = cajaRef.current?.closest('.modal');
      const piso = ventana?.querySelector('.modal-actions')?.getBoundingClientRect().top ?? window.innerHeight;
      const techo = ventana?.querySelector('.modal-header')?.getBoundingClientRect().bottom ?? 0;
      const libreAbajo = Math.min(piso, window.innerHeight) - r.bottom - 12;
      const libreArriba = r.top - Math.max(techo, 0) - 12;
      const arriba = libreAbajo < 220 && libreArriba > libreAbajo;
      const libre = arriba ? libreArriba : libreAbajo;
      // Cabecera y pie de la lista suman unos 80 px; el resto es la lista que se desplaza.
      const alto = Math.max(110, Math.min(248, libre - 80));
      setPos(arriba
        ? { bottom: window.innerHeight - r.top + 6, left: r.left, width: r.width, alto }
        : { top: r.bottom + 6, left: r.left, width: r.width, alto });
    };
    colocar();
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, true);
    return () => { window.removeEventListener('resize', colocar); window.removeEventListener('scroll', colocar, true); };
  }, [open, filtered.length]);

  // La fila resaltada vuelve a la primera cuando cambia lo escrito, y se mantiene a la vista al moverse con el teclado.
  useEffect(() => { setActivo(0); setNavegado(false); }, [search, open]);
  useEffect(() => {
    listaRef.current?.querySelector('[data-activo="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activo]);

  function alTeclear(ev: React.KeyboardEvent<HTMLInputElement>) {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!open) { setOpen(true); return; }
      setNavegado(true);
      setActivo((i) => Math.max(0, Math.min(filtered.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1))));
    } else if (ev.key === 'Enter' && open && filtered[activo] && (soloLista || navegado)) {
      ev.preventDefault();
      select(filtered[activo]);
    } else if (ev.key === 'Escape' && open) {
      // Cierra solo la lista, no la ventana del formulario.
      ev.stopPropagation();
      ev.nativeEvent.stopImmediatePropagation();
      setOpen(false);
      if (soloLista) setSearch(value.nombre || '');
    }
  }

  function select(emp: Empleado) {
    onChange({ nombre: emp.name, cedula: emp.cedula });
    setSearch(emp.name);
    setTecleado(false);
    setOpen(false);
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value;
    setSearch(v);
    onTexto?.(v);
    setTecleado(true);
    setOpen(true);
    if (!soloLista) onChange({ nombre: v, cedula: '' });
  }

  // La persona recién creada (con la ficha única, la misma de RRHH) entra a la lista local y queda elegida. Se pide al servidor tal
  // como quedó guardada para usar su nombre y su cédula exactos.
  async function alCrearConFicha(r: { nombre: string; id?: number; cedula?: string | null }) {
    let creada = { name: r.nombre, cedula: r.cedula ?? '', sinCedula: !r.cedula, esCustodio: source === 'CUSTODIAS' };
    if (r.id !== undefined) {
      try {
        const p = await getPersonaPadron({ id: r.id });
        creada = { name: p.nombre, cedula: p.cedula ?? '', sinCedula: !p.cedula, esCustodio: p.esCustodio };
      } catch { /* se usa lo que devolvió el formulario */ }
    }
    alCrear(creada);
  }

  function alCrear(p: { name: string; cedula: string; sinCedula?: boolean; esCustodio?: boolean }) {
    const nueva: Empleado = { name: p.name, cedula: p.cedula, sinCedula: p.sinCedula, esCustodio: p.esCustodio, status: 'Inscrito' };
    setEmpleados((prev) => unirPersona(prev, nueva));
    window.dispatchEvent(new CustomEvent(EVENTO_PERSONA_CREADA, { detail: nueva }));
    setCreando(false);
    select({ name: p.name, cedula: p.cedula });
  }

  // A la persona «Sin cédula» se le pone su cédula; se avisa a todos los selectores para que recarguen su lista.
  function alPonerCedula(p: PersonaActualizada) {
    setPoniendoCedula(null);
    window.dispatchEvent(new CustomEvent<PersonaActualizada>(EVENTO_PERSONA_ACTUALIZADA, { detail: p }));
  }

  function handleClear() {
    setSearch('');
    setTecleado(false);
    onChange({ nombre: '', cedula: '' });
    setOpen(true);
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
        {label} {required && '*'}
      </label>

      <div ref={cajaRef} style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          id={inputId}
          type="text"
          value={search}
          onChange={handleInputChange}
          onFocus={() => setOpen(true)}
          onKeyDown={alTeclear}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={loading ? 'Cargando guardias...' : permitirCrear || soloElegir ? 'Escribe el nombre o la cédula' : `Seleccionar${label ? ` ${label.toLowerCase()}` : ''}…`}
          style={{
            width: '100%',
            padding: '10px 32px 10px 12px',
            border: '2px solid #e2e8f0',
            borderRadius: '10px',
            fontSize: '0.88rem',
            background: search ? '#f8fafc' : '#fff',
            fontWeight: search ? 600 : 400,
          }}
        />

        {search ? (
          <button
            type="button"
            onClick={handleClear}
            style={{
              position: 'absolute',
              right: '10px',
              background: 'none',
              border: 'none',
              color: '#a0aec0',
              cursor: 'pointer',
              fontSize: '1rem',
              lineHeight: 1,
            }}
            title="Limpiar selección"
          >
            ✕
          </button>
        ) : (
          <span
            onClick={() => setOpen(!open)}
            style={{
              position: 'absolute',
              right: '12px',
              fontSize: '0.65rem',
              color: '#a0aec0',
              cursor: 'pointer',
              pointerEvents: 'none',
            }}
          >
            ▼
          </span>
        )}
      </div>

      {open && createPortal(
        <div
          ref={panelRef}
          style={{
            position: 'fixed',
            top: pos?.top,
            bottom: pos?.bottom,
            left: pos?.left ?? -9999,
            width: pos?.width,
            visibility: pos ? 'visible' : 'hidden',
            background: '#fff',
            border: '1px solid #cbd5e1',
            borderRadius: '12px',
            boxShadow: '0 12px 28px rgba(15,23,42,0.16)',
            zIndex: 100000,
            overflow: 'hidden',
          }}
        >
          {filtered.length > 0 && (
            <div style={{ padding: '6px 14px', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#94a3b8', background: '#f8fafc', borderBottom: '1px solid #eef2f7' }}>
              {filtered.length} {filtered.length === 1 ? 'persona' : 'personas'}
            </div>
          )}
          <div ref={listaRef} role="listbox" style={{ maxHeight: `${pos?.alto ?? 248}px`, overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <div style={{ padding: '16px 12px', fontSize: '0.82rem', color: '#718096', textAlign: 'center' }}>
                {loading
                  ? 'Cargando lista de guardias...'
                  : soloLista
                    ? 'No se encontró a nadie con ese nombre o cédula.'
                    : 'No se encontraron guardias. Puedes escribir un nombre manualmente.'}
              </div>
            ) : (
              filtered.map((e, idx) => {
                // Con personal marcado «Es custodio», la lista se parte en dos grupos con su etiqueta; nunca se bloquea elegir a nadie.
                const encabezado = agrupar && (idx === 0 || !!filtered[idx - 1].esCustodio !== !!e.esCustodio)
                  ? (e.esCustodio ? `Custodios (${nCustodios})` : `Otro personal (${filtered.length - nCustodios})`)
                  : null;
                const documento = documentoDe(e);
                const elegido = !!value.nombre && value.nombre.trim().toLowerCase() === e.name.trim().toLowerCase();
                const resaltada = idx === activo;
                return (
                  <Fragment key={`${e.cedula}|${e.name}`}>
                  {encabezado && (
                    <div data-testid="empleado-grupo" style={{ padding: '5px 14px', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: e.esCustodio ? '#1e3a5f' : '#94a3b8', background: e.esCustodio ? '#e8f0fb' : '#f8fafc', borderTop: idx === 0 ? 'none' : '1px solid #e2e8f0', borderBottom: '1px solid #eef2f7' }}>
                      {encabezado}
                    </div>
                  )}
                  <div
                    role="option"
                    aria-selected={elegido}
                    data-activo={resaltada ? 'true' : undefined}
                    onClick={() => select(e)}
                    onMouseEnter={() => setActivo(idx)}
                    style={{
                      padding: '8px 14px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      background: resaltada ? '#eff4fb' : '#fff',
                      borderLeft: `3px solid ${resaltada ? '#1e3a5f' : 'transparent'}`,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{ flex: '0 0 30px', height: '30px', borderRadius: '50%', background: elegido ? '#1e3a5f' : '#e2e8f0', color: elegido ? '#fff' : '#475569', fontSize: '0.7rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      {iniciales(e.name)}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div title={verNombre(e.name)} style={{ fontWeight: 600, fontSize: '0.86rem', color: '#100F31', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <Resaltado texto={verNombre(e.name)} termino={isExactSelection ? '' : search} />
                      </div>
                      <div style={{ fontSize: '0.72rem', color: documento ? '#64748b' : '#a0aec0', fontStyle: documento ? 'normal' : 'italic' }}>
                        {documento ? <>Cédula <Resaltado texto={documento} termino={isExactSelection ? '' : search} /></> : 'Sin cédula'}
                      </div>
                    </div>
                    {!documento && puedePonerCedula && (
                      <button
                        type="button"
                        className="enlace-tabla"
                        // No elige a la persona: solo abre la ventana para ponerle la cédula.
                        onClick={(ev) => { ev.stopPropagation(); setOpen(false); setPoniendoCedula(e); }}
                        title={`Poner la cédula de ${verNombre(e.name)}`}
                        style={{ flex: '0 0 auto', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, padding: '3px 9px', fontSize: '0.72rem', fontWeight: 700, color: '#1e3a5f', cursor: 'pointer' }}
                      >
                        Poner cédula
                      </button>
                    )}
                    {elegido && <Check size={16} color="#1e3a5f" aria-label="Elegido" />}
                    {source === 'RRHH' && !permitirCrear && e.status && (
                      <span style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: '8px', background: '#e2e8f0', color: '#2d3748', fontWeight: 600 }}>
                        {e.status}
                      </span>
                    )}
                  </div>
                  </Fragment>
                );
              })
            )}
          </div>
          {permitirCrear && (
            <button
              type="button"
              className="enlace-tabla"
              onClick={() => { setOpen(false); setCreando(true); }}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: '#f8fafc', border: 'none', borderTop: '1px solid #e2e8f0', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700, color: '#1e3a5f', padding: '10px 12px' }}
            >
              <Plus size={14} /> ¿No existe? Créalo aquí
            </button>
          )}
        </div>,
        document.body,
      )}

      {poniendoCedula && createPortal(
        <div onSubmit={(e) => e.stopPropagation()}>
          <PonerCedulaModal
            nombre={poniendoCedula.name}
            onClose={() => setPoniendoCedula(null)}
            onGuardada={alPonerCedula}
          />
        </div>,
        document.body,
      )}

      {creando && createPortal(
        // Los eventos de React suben por el árbol aunque la ventana se pinte en <body>: sin esto, Enter dentro de «Crear
        // persona» también enviaba el formulario del viaje que está debajo.
        <div onSubmit={(e) => e.stopPropagation()}>
          {/* Alta rápida (nombre, cédula y teléfono): lo escrito en el buscador llega ya puesto; la ficha completa se llena después en RRHH. */}
          <PersonaRapidaModal
            nombreInicial={search.trim()}
            esCustodio={source === 'CUSTODIAS'}
            cargoNombre={cargoNuevo}
            onClose={() => setCreando(false)}
            onGuardado={(r) => void alCrearConFicha(r)}
          />
        </div>,
        document.body,
      )}
    </div>
  );
}
