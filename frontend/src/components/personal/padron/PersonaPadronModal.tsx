import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Briefcase, ExternalLink, FileText, FolderOpen, GraduationCap, User } from 'lucide-react';
import FormModal, { type FaltaFormulario } from '../../common/FormModal';
import ConfirmDialog from '../../common/ConfirmDialog';
import DateInput from '../../common/DateInput';
import Selector from '../../common/Selector';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import {
  crearPersonaPadron, editarPersonaPadron, getCargos, getPeriodosPersona, ponerCedulaPadron,
  ESTADOS_CIVILES, SEXOS, TIPO_DOCUMENTO_ETIQUETA,
  type CargoPersonal, type PeriodosPersona, type PersonaPadron,
} from '../../../services/padron.service';
import {
  getGuardiaFicha, getPersonalFieldDefinitions, setGuardiaFicha, type PersonalFieldDefinition,
} from '../../../services/entidades.service';
import {
  CAMPOS_FICHA_RETIRADOS, ENTRENAMIENTO_COLOR, ENTRENAMIENTO_ETIQUETA, diaLegible, duracionLegible, estadoEntrenamiento, hoyEcuador, sumarMesesDia,
} from './fechas';
import PuestosPersonaBloque from './PuestosPersonaBloque';
import HistorialPuestosBloque from './HistorialPuestosBloque';
import { moduloDeLaRuta } from '../../../services/auth.service';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useToast } from '../../../contexts/ToastContext';
import { EVENTO_PERSONA_ACTUALIZADA } from '../../custodias/EmpleadoSelect';
import AvisoCampo from '../../custodias/AvisoCampo';
import { avisoCedula, avisoCorreo, avisoTelefono } from '../../../utils/validacionDatos';
import './ficha-persona.css';

/** Misma regla que la ficha personal: las claves internas (ID-…, TEMP-…, SC-…) no son una cédula. */
const esClaveInterna = (clave: string) => /^(ID|TEMP|SC)-/i.test(clave.trim());

/** Campos de la ficha que se muestran agrupados como «Contacto de emergencia». */
const CLAVES_EMERGENCIA = ['contacto_emergencia_nombre', 'contacto_emergencia_telefono'];
const ETIQUETA_EMERGENCIA: Record<string, string> = { contacto_emergencia_nombre: 'Nombre', contacto_emergencia_telefono: 'Teléfono' };

/** Sección de la ficha con ancla (para la barra de secciones), ícono y título. */
function FichaSeccion({ id, icon, title, subtitle, children, rejilla = true }: { id: string; icon: ReactNode; title: string; subtitle?: string; children: ReactNode; rejilla?: boolean }) {
  return (
    <section id={id} className="ficha-sec" aria-labelledby={`${id}-t`}>
      <header>
        <span className="ficha-sec-ico" aria-hidden>{icon}</span>
        <h5 id={`${id}-t`}>{title}</h5>
      </header>
      {subtitle && <p className="ficha-sec-sub">{subtitle}</p>}
      {rejilla ? <div className="ficha-grid">{children}</div> : children}
    </section>
  );
}

const SECCIONES = [
  { id: 'ficha-sec-personales', texto: 'Datos personales' },
  { id: 'ficha-sec-laborales', texto: 'Laborales' },
  { id: 'ficha-sec-formacion', texto: 'Formación y entrenamientos' },
  { id: 'ficha-sec-documentos', texto: 'Documentos' },
];

/** Sí / No / Sin dato como botones de una sola elección (en vez de la casilla del navegador, que no distingue «No» de «sin dato»). */
function TresEstados({ valor, onChange, etiqueta, sinDato = true }: { valor: boolean | null; onChange: (v: boolean | null) => void; etiqueta: string; sinDato?: boolean }) {
  const opciones: { v: boolean | null; t: string }[] = [{ v: true, t: 'Sí' }, { v: false, t: 'No' }, ...(sinDato ? [{ v: null, t: 'Sin dato' }] : [])];
  return (
    <div className="ficha-seg" role="radiogroup" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button key={o.t} type="button" role="radio" aria-checked={valor === o.v} className={valor === o.v ? `activo activo--${o.t === 'Sí' ? 'si' : o.t === 'No' ? 'no' : 'nd'}` : ''} onClick={() => onChange(o.v)}>{o.t}</button>
      ))}
    </div>
  );
}

/**
 * «Nueva persona» y «Editar datos» del listado de Guardias (RRHH). Guardias es solo personal de seguridad: no se elige
 * tipo ni área (el área sale del cargo, que se edita en Configuración → «Cargos y áreas»).
 * Dos tarjetas, con los mismos campos y valores de la «Ficha personal» del guardia (los de siempre más los campos
 * personalizados de «Campos de la ficha personal»): al guardar, la persona va al padrón y los datos de ficha a su
 * ficha (por la clave de la persona). En edición la cédula no se toca (se pone con «Poner cédula»).
 * Los errores del servidor salen dentro de la ventana (FormModal los trae a la vista).
 */
/** Datos con los que se abre el alta ya llenos (p. ej. desde un aviso de datos pendientes). Solo el alta; la persona los revisa y guarda. */
export interface InicialPersona {
  apellidos?: string; nombres?: string; cedula?: string; cargo?: string; fechaIngreso?: string; sexo?: string;
  lugarResidencia?: string; ultimoEntrenamiento?: string; entrenamientoVence?: string; nivelI?: boolean | null; nivelII?: boolean | null;
  bachiller?: boolean | null; nivelIFecha?: string; nivelIIFecha?: string;
  telefono?: string; correo?: string;
}

export default function PersonaPadronModal({
  persona, onClose, onGuardado, esCustodioInicial = false, onPuestosCambiados, inicial,
}: {
  /** Alta con datos ya llenos (se ignora al editar). */
  inicial?: InicialPersona | null;
  /** Si viene, es edición; si no, alta. */
  persona?: PersonaPadron | null;
  onClose: () => void;
  onGuardado: (r: { nombre: string; edicion: boolean; id?: number; cedula?: string | null }) => void;
  /** Alta: la casilla «Es custodio» empieza marcada (Custodias → «Nueva persona»); se puede desmarcar. */
  esCustodioInicial?: boolean;
  onPuestosCambiados?: () => void;
}) {
  const edicion = !!persona;
  const { showToast } = useToast();
  // Módulo desde el que se abre (por la ruta, igual que la cabecera X-Modulo): manda SU permiso de escritura. Sin módulo conocido se
  // trata como RRHH. Contratación Pública solo consulta. Poner o quitar puestos: solo RRHH y Operaciones.
  const { canWrite } = usePerm();
  const modulo = moduloDeLaRuta(window.location.pathname) ?? 'RRHH';
  const soloLectura = modulo === 'CONTRATACION_PUBLICA' || !canWrite(modulo);
  const puedeEditarPuestos = !soloLectura && (modulo === 'RRHH' || modulo === 'OPERACIONES');
  const [esCustodio, setEsCustodio] = useState(persona?.esCustodio ?? esCustodioInicial);
  const [apellidos, setApellidos] = useState(persona?.apellidos ?? inicial?.apellidos ?? '');
  const [nombres, setNombres] = useState(persona?.nombres ?? inicial?.nombres ?? '');
  // Cédula: en el alta se escribe; en la edición solo se puede escribir si la persona aún no tiene (como en la ficha de siempre).
  const [cedula, setCedula] = useState(persona ? '' : (inicial?.cedula ?? ''));
  // La cédula escrita en la edición se pone una sola vez (si luego falla otro paso, al reintentar no se repite).
  const [cedulaPuesta, setCedulaPuesta] = useState(false);
  const [cargo, setCargo] = useState(persona?.cargo ?? inicial?.cargo ?? '');
  const [fechaIngreso, setFechaIngreso] = useState(persona?.fechaIngreso?.slice(0, 10) ?? inicial?.fechaIngreso ?? '');
  const [notas, setNotas] = useState(persona?.notas ?? '');
  // Datos personales y entrenamiento del listado (headcount de RRHH): viven en la persona, no en los campos de la ficha.
  const [sexo, setSexo] = useState(persona?.sexo ?? inicial?.sexo ?? '');
  const [estadoCivil, setEstadoCivil] = useState(persona?.estadoCivil ?? '');
  const [lugarResidencia, setLugarResidencia] = useState(persona?.lugarResidencia ?? inicial?.lugarResidencia ?? '');
  const [ultimoEntrenamiento, setUltimoEntrenamiento] = useState(persona?.ultimoEntrenamiento ?? inicial?.ultimoEntrenamiento ?? '');
  const [entrenamientoVence, setEntrenamientoVence] = useState(persona?.entrenamientoVence ?? inicial?.entrenamientoVence ?? '');
  const [nivelI, setNivelI] = useState<boolean | null>(persona?.nivelI ?? inicial?.nivelI ?? null);
  const [nivelII, setNivelII] = useState<boolean | null>(persona?.nivelII ?? inicial?.nivelII ?? null);
  const [bachiller, setBachiller] = useState<boolean | null>(persona?.bachiller ?? inicial?.bachiller ?? null);
  const [nivelIFecha, setNivelIFecha] = useState(persona?.nivelIFecha ?? inicial?.nivelIFecha ?? '');
  const [nivelIIFecha, setNivelIIFecha] = useState(persona?.nivelIIFecha ?? inicial?.nivelIIFecha ?? '');
  const [periodos, setPeriodos] = useState<PeriodosPersona | null>(null);
  const [periodosError, setPeriodosError] = useState(false);
  // Campos de la ficha por su `key` (telefono, email, direccion, horario, … y los personalizados). Todo texto.
  const [campos, setCampos] = useState<Record<string, string>>(() => ({
    ...((persona ? persona.telefono : inicial?.telefono) ? { telefono: (persona ? persona.telefono : inicial?.telefono) as string } : {}),
    ...((persona ? persona.correo : inicial?.correo) ? { email: (persona ? persona.correo : inicial?.correo) as string } : {}),
  }));
  const [fieldDefs, setFieldDefs] = useState<PersonalFieldDefinition[]>([]);
  // Sube cada vez que se asigna o quita un puesto: recarga el «Historial de puestos».
  const [refrescoHistorial, setRefrescoHistorial] = useState(0);
  const [fichaLista, setFichaLista] = useState(false);
  const [fichaDisponible, setFichaDisponible] = useState(true);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [cargos, setCargos] = useState<CargoPersonal[]>([]);
  const [cargandoCargos, setCargandoCargos] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Si la persona ya se agregó pero falló guardar su ficha, al reintentar solo se repite la ficha (sin duplicarla).
  const [creada, setCreada] = useState<{ id: number; clave: string } | null>(null);

  useEffect(() => {
    getCargos()
      .then((c) => setCargos(Array.isArray(c) ? c : []))
      .catch(() => setError('No se pudo cargar la lista de cargos. Cierra la ventana e inténtalo de nuevo.'))
      .finally(() => setCargandoCargos(false));
  }, []);

  // Definiciones de campos (las de «Campos de la ficha personal») y, al editar, lo ya guardado en la ficha.
  useEffect(() => {
    let vivo = true;
    (async () => {
      let defs: PersonalFieldDefinition[] = [];
      try {
        defs = await getPersonalFieldDefinitions('GUARDIA');
      } catch {
        if (vivo) setError('No se pudieron cargar los campos de la ficha. Cierra la ventana e inténtalo de nuevo.');
      }
      if (!vivo) return;
      setFieldDefs(defs.filter((d) => !CAMPOS_FICHA_RETIRADOS.includes(d.key)));
      if (persona) {
        try {
          const f = await getGuardiaFicha(persona.clave);
          if (!vivo) return;
          const guardados = f?.camposPersonalizados ?? {};
          setCampos((prev) => {
            const sig: Record<string, string> = { ...guardados };
            if (!sig.telefono && prev.telefono) sig.telefono = prev.telefono;
            if (!sig.email && prev.email) sig.email = prev.email;
            return sig;
          });
          if (guardados.apellidos?.trim() && guardados.nombres?.trim()) {
            setApellidos(guardados.apellidos);
            setNombres(guardados.nombres);
          }
        } catch {
          // Sin la ficha cargada no se escribe encima de ella: se guardan solo los datos del listado.
          if (vivo) setFichaDisponible(false);
        }
      }
      if (vivo) setFichaLista(true);
    })();
    return () => { vivo = false; };
  }, [persona]);

  // «Periodos en la empresa»: cada ingreso y salida (un reingreso suma uno nuevo y conserva la salida anterior).
  useEffect(() => {
    if (!persona) return;
    let vivo = true;
    getPeriodosPersona(persona.id)
      .then((p) => vivo && setPeriodos(p))
      .catch(() => vivo && setPeriodosError(true));
    return () => { vivo = false; };
  }, [persona]);

  // Solo personal de seguridad. Un cargo que ya tenía la persona y que se desactivó sigue apareciendo para no perderlo.
  const cargosSeguridad = useMemo(() => cargos.filter((c) => c.activo && c.area === 'SEGURIDAD'), [cargos]);
  const cargoActualFueraDeLista = !!cargo && !cargosSeguridad.some((c) => c.nombre.toLowerCase() === cargo.toLowerCase());

  // La fecha de ingreso y el teléfono/correo se piden una sola vez, arriba; el resto sale de la configuración de la ficha.
  const camposPersonales = fieldDefs.filter((f) => f.category === 'PERSONAL' && f.key !== 'email' && !CLAVES_EMERGENCIA.includes(f.key));
  // El contacto de emergencia va junto, bajo su subtítulo, con etiquetas cortas («Nombre» y «Teléfono»).
  const camposEmergencia = CLAVES_EMERGENCIA.map((k) => fieldDefs.find((f) => f.category === 'PERSONAL' && f.key === k)).filter((f): f is PersonalFieldDefinition => !!f);
  const camposLaborales = fieldDefs.filter((f) => f.category === 'LABORAL' && f.key !== 'fecha_ingreso');
  // Los que RRHH crea en «Entrenamientos» salen en la sección «Formación y entrenamientos».
  const camposEntrenamiento = fieldDefs.filter((f) => f.category === 'ENTRENAMIENTO');
  const correoRequerido = fieldDefs.some((f) => f.key === 'email' && f.required);
  // Informativo (nunca bloquea): campos marcados «requerido» en la configuración de la ficha que aún no tienen valor.
  const requeridosSinCompletar = fieldDefs.filter((f) => f.required && !(f.key === 'fecha_ingreso' ? fechaIngreso : (campos[f.key] ?? '').trim())).length;
  const poner = (key: string, valor: string) => setCampos((prev) => ({ ...prev, [key]: valor }));

  // Cédula que se escribe en la edición (solo si aún no tiene): mismas reglas del antiguo «Poner cédula».
  const poneCedula = edicion && !persona!.cedula && !cedulaPuesta;
  // Se escribe en el alta (hasta que la persona ya se agregó) y, en la edición, solo si aún no tiene.
  const escribeCedula = (!edicion && !creada) || poneCedula;
  // Lo que el servidor rechazaría: se avisa al salir del campo (no solo al guardar) y mientras tanto «Agregar» queda en espera.
  // Una cédula de 10 números con el último dígito mal es un error; otro largo o un pasaporte son solo un aviso ámbar (avisoCedula).
  const problemaCedula = !escribeCedula || !cedula ? null
    : /^(ID|TEMP|SC)-/i.test(cedula) ? 'No puede empezar con «ID-», «TEMP-» ni «SC-»: son claves internas, no un documento.'
    : cedula.length < 5 ? `Faltan ${5 - cedula.length} caracteres: debe tener al menos 5.`
    : /^\d{10}$/.test(cedula) ? avisoCedula(cedula) : null;
  // El mensaje del campo sale al salir de él (o al pulsar «Revisar: Cédula»); escribir de nuevo lo oculta hasta la próxima salida.
  const [cedulaRevisada, setCedulaRevisada] = useState(false);
  const mostrarProblemaCedula = cedulaRevisada && !!problemaCedula;
  // Correo y teléfono: igual que la cédula, el mensaje sale al salir del campo y queda marcado en el propio campo (nunca impide guardar).
  const [camposRevisados, setCamposRevisados] = useState<Record<string, boolean>>({});
  const revisar = (k: string, v: boolean) => setCamposRevisados((p) => (p[k] === v ? p : { ...p, [k]: v }));
  const avisoDeCampo = (k: string, valor: string): string | null => {
    if (!camposRevisados[k]) return null;
    return k === 'email' ? avisoCorreo(valor) : k === 'telefono' ? avisoTelefono(valor) : null;
  };

  // ¿Hay algo escrito que se perdería? Se compara con lo que había al terminar de cargar la ficha.
  const foto = () => JSON.stringify([esCustodio, apellidos, nombres, cedula, cargo, fechaIngreso, notas, sexo, estadoCivil, lugarResidencia, ultimoEntrenamiento, entrenamientoVence, nivelI, nivelII, bachiller, nivelIFecha, nivelIIFecha, campos]);
  const fotoInicial = useRef<string | null>(null);
  useEffect(() => { if (fichaLista) fotoInicial.current = foto(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fichaLista]);
  const [confirmandoDescartar, setConfirmandoDescartar] = useState(false);
  const hayCambios = fotoInicial.current !== null && foto() !== fotoInicial.current;
  // Esc, la X y «Cancelar» pasan por aquí: con datos sin guardar preguntan antes de cerrar (con el diálogo propio de la app).
  const intentarCerrar = () => { if (hayCambios && !saving) setConfirmandoDescartar(true); else onClose(); };
  useEffect(() => {
    if (!confirmandoDescartar) return;
    // Esc dentro de la pregunta solo la cierra (no debe llegar a la ficha, que volvería a preguntar).
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setConfirmandoDescartar(false); } };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [confirmandoDescartar]);

  const faltan: FaltaFormulario[] = [];
  if (problemaCedula) faltan.push({ id: 'persona-cedula', etiqueta: 'Cédula o documento', tipo: 'revisar' });
  if (!apellidos.trim()) faltan.push({ id: 'persona-apellidos', etiqueta: 'Apellidos' });
  if (!nombres.trim()) faltan.push({ id: 'persona-nombres', etiqueta: 'Nombres' });
  if (cargandoCargos || !cargo) faltan.push({ id: 'persona-cargo', etiqueta: 'Cargo' });
  if (!fechaIngreso && !fechaInvalida && !(edicion && !persona?.fechaIngreso)) faltan.push({ id: 'persona-ingreso', etiqueta: 'Fecha de ingreso' });
  if (fechaInvalida) faltan.push({ id: 'persona-ingreso', etiqueta: 'Fecha de ingreso', tipo: 'revisar' });
  if (!fichaLista) faltan.push({ id: 'persona-apellidos', etiqueta: 'Cargando datos…', tipo: 'revisar' });

  // Al elegir el último entrenamiento, el vencimiento se llena solo (+24 meses); si no hubo reentrenamiento se puede escribir a mano.
  const cambiarUltimoEntrenamiento = (v: string) => {
    setUltimoEntrenamiento(v);
    if (v) setEntrenamientoVence(sumarMesesDia(v, 24));
  };
  const estadoEntr = estadoEntrenamiento(entrenamientoVence || null);

  async function guardarFicha(clave: string) {
    await setGuardiaFicha(clave, {
      camposPersonalizados: {
        ...campos,
        apellidos: apellidos.trim(),
        nombres: nombres.trim(),
        ...(fechaIngreso ? { fecha_ingreso: fechaIngreso } : {}),
      },
      // Igual que la «Ficha personal»: la cédula solo va si es una de verdad (las claves internas no lo son).
      // La cédula de quien aún no la tiene se pone con ponerCedulaPadron (mueve lo de Operaciones y no cambia la clave de la ficha).
      cedulaIngresada: esClaveInterna(clave) ? '' : clave,
    });
  }

  async function guardar() {
    setError('');
    if (fechaIngreso && fechaIngreso > '2100-12-31') {
      setError('La fecha de ingreso no puede ser posterior a 2100.');
      return;
    }
    const nombre = `${apellidos.trim()} ${nombres.trim()}`.replace(/\s+/g, ' ');
    const telefono = (campos.telefono ?? '').trim();
    const correo = (campos.email ?? '').trim();
    const datosPadron = {
      cargo: cargo || null,
      esCustodio,
      telefono: telefono || null,
      correo: correo || null,
      sexo: sexo || null,
      estadoCivil: estadoCivil || null,
      lugarResidencia: lugarResidencia.trim() || null,
      ultimoEntrenamiento: ultimoEntrenamiento || null,
      entrenamientoVence: entrenamientoVence || null,
      nivelI,
      nivelII,
      bachiller,
      // Nivel I y II no vencen; su fecha es opcional y solo vale si el nivel está hecho.
      nivelIFecha: nivelI === true ? (nivelIFecha || null) : null,
      nivelIIFecha: nivelII === true ? (nivelIIFecha || null) : null,
      ...(fechaIngreso ? { fechaIngreso } : {}),
    };
    setSaving(true);
    let idGuardado: number | undefined = persona?.id;
    try {
      if (persona) {
        if (poneCedula && cedula.trim()) {
          const r = await ponerCedulaPadron(persona.id, cedula.trim());
          setCedulaPuesta(true);
          window.dispatchEvent(new CustomEvent(EVENTO_PERSONA_ACTUALIZADA, { detail: { name: r.nombre, cedula: r.cedula ?? cedula.trim(), nombreAnterior: persona.nombre } }));
        }
        await editarPersonaPadron(persona.id, { nombre, ...datosPadron, notas: notas.trim() || null });
        if (fichaDisponible) await guardarFicha(persona.clave);
      } else {
        let alta = creada;
        if (alta) {
          // Reintento: la persona ya está en el listado; se actualiza con lo que se haya corregido y se repite la ficha.
          await editarPersonaPadron(alta.id, { nombre, ...datosPadron });
        } else {
          const r = await crearPersonaPadron({ nombre, cedula: cedula.trim() || null, ...datosPadron, fechaIngreso: fechaIngreso || null });
          alta = { id: r.id, clave: r.clave };
          setCreada(alta);
        }
        idGuardado = alta.id;
        try {
          await guardarFicha(alta.clave);
        } catch (err) {
          setError(`${nombre} ya se agregó al listado, pero no se pudieron guardar los datos de su ficha. ${mensajeDeError(err, 'Pulsa «Agregar al listado» para reintentar.')}`);
          return;
        }
      }
      onGuardado({ nombre, edicion, id: idGuardado, cedula: persona?.cedula ?? (cedula.trim() || null) });
    } catch (err) {
      setError(mensajeDeError(err, edicion ? 'No se pudieron guardar los cambios. Inténtalo de nuevo.' : 'No se pudo agregar a la persona. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  const renderCampo = (f: PersonalFieldDefinition, etiqueta?: string) => {
    const id = `persona-ficha-${f.key}`;
    const rotulo = <>{etiqueta ?? f.label}{f.required && <span style={{ color: '#c53030', marginLeft: '4px' }}>*</span>}</>;
    if (f.type === 'BOOLEAN') {
      const v = campos[f.key] === 'true' ? true : campos[f.key] === 'false' ? false : null;
      return (
        <div className="form-group" key={f.id}>
          <label id={`${id}-l`}>{rotulo}</label>
          <TresEstados valor={v} etiqueta={f.label} onChange={(n) => poner(f.key, n === null ? '' : String(n))} />
        </div>
      );
    }
    return (
      <div className="form-group" key={f.id}>
        <label htmlFor={id}>{rotulo}</label>
        {f.type === 'DATE' ? (
          <DateInput id={id} value={campos[f.key] ?? ''} onChange={(v) => poner(f.key, v)} min="1900-01-01" />
        ) : f.type === 'LIST' ? (
          <Selector id={id} value={campos[f.key] ?? ''} onChange={(e) => poner(f.key, e.target.value)}>
            <option value="">Sin dato</option>
            {campos[f.key] && !(f.options ?? []).includes(campos[f.key]) && <option value={campos[f.key]}>{campos[f.key]}</option>}
            {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
          </Selector>
        ) : (
          <input
            id={id}
            type={f.type === 'NUMBER' ? 'number' : f.key === 'telefono' ? 'tel' : 'text'}
            value={campos[f.key] ?? ''}
            maxLength={f.key === 'telefono' ? 30 : undefined}
            onChange={(e) => { revisar(f.key, false); poner(f.key, e.target.value); }}
            onBlur={() => revisar(f.key, true)}
            aria-invalid={!!avisoDeCampo(f.key, campos[f.key] ?? '')}
            aria-describedby={avisoDeCampo(f.key, campos[f.key] ?? '') ? `${id}-error` : undefined}
            autoComplete="off"
          />
        )}
        {avisoDeCampo(f.key, campos[f.key] ?? '') && <span id={`${id}-error`} role="alert" className="ficha-error-campo">{avisoDeCampo(f.key, campos[f.key] ?? '')}</span>}
      </div>
    );
  };

  // ───────────── Cabecera: quién es y qué requiere atención ─────────────
  const nombreVivo = `${apellidos} ${nombres}`.replace(/\s+/g, ' ').trim();
  const iniciales = (`${nombres.trim()[0] ?? ''}${apellidos.trim()[0] ?? ''}` || '?').toUpperCase();
  const cedulaVista = edicion && persona!.cedula ? persona!.cedula : cedula;
  const hoy = hoyEcuador();
  const venceOk = /^\d{4}-\d{2}-\d{2}$/.test(entrenamientoVence) ? entrenamientoVence : '';
  const textoPlazo = !venceOk ? 'Sin fecha de reentrenamiento'
    : estadoEntr === 'VENCIDO' ? `Venció hace ${duracionLegible(venceOk, hoy)}`
      : `Faltan ${duracionLegible(hoy, venceOk)}`;
  // Cuánto del plazo de 24 meses ya pasó (solo si hay última fecha y vencimiento).
  const progreso = (() => {
    if (!ultimoEntrenamiento || !venceOk) return null;
    const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
    const total = d(venceOk) - d(ultimoEntrenamiento);
    if (!(total > 0)) return null;
    return Math.max(0, Math.min(100, Math.round(((d(hoy) - d(ultimoEntrenamiento)) / total) * 100)));
  })();
  const alertas: { texto: string; bg: string; fg: string }[] = [];
  if (estadoEntr === 'VENCIDO' || estadoEntr === 'POR_VENCER') alertas.push({ texto: `Reentrenamiento ${ENTRENAMIENTO_ETIQUETA[estadoEntr].toLowerCase()}`, ...ENTRENAMIENTO_COLOR[estadoEntr] });
  if (edicion && !persona!.cedula) alertas.push({ texto: 'Sin cédula', bg: '#fed7d7', fg: '#c53030' });
  if (requeridosSinCompletar > 0) alertas.push({ texto: `${requeridosSinCompletar} ${requeridosSinCompletar === 1 ? 'dato requerido' : 'datos requeridos'} sin completar`, bg: '#fefcbf', fg: '#975a16' });
  if (edicion && persona!.carpeta.estado === 'SIN_CARPETA') alertas.push({ texto: 'Sin carpeta en Drive', bg: '#fefcbf', fg: '#975a16' });

  const [seccionActiva, setSeccionActiva] = useState(SECCIONES[0].id);
  const cabeceraRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const cuerpo = cabeceraRef.current?.closest('.modal-body');
    if (!cuerpo || typeof IntersectionObserver === 'undefined') return;
    const visibles = new Set<string>();
    const obs = new IntersectionObserver((entradas) => {
      for (const e of entradas) { if (e.isIntersecting) visibles.add(e.target.id); else visibles.delete(e.target.id); }
      const primera = SECCIONES.find((s) => visibles.has(s.id));
      if (primera) setSeccionActiva(primera.id);
    }, { root: cuerpo, rootMargin: '-60px 0px -55% 0px', threshold: 0 });
    SECCIONES.forEach((s) => { const el = document.getElementById(s.id); if (el) obs.observe(el); });
    return () => obs.disconnect();
  }, [fichaLista]);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // En el celular las pestañas se deslizan: la activa se acerca sola (solo dentro de la barra, sin mover la ficha).
    const nav = navRef.current;
    const boton = nav?.querySelector<HTMLElement>('button.activa');
    if (!nav || !boton || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollTo({ left: boton.offsetLeft - (nav.clientWidth - boton.offsetWidth) / 2, behavior: 'smooth' });
  }, [seccionActiva]);
  const irA = (id: string) => { setSeccionActiva(id); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  const carpeta = persona?.carpeta;
  // ¿Hay algo escrito que se perdería al cerrar? (2026-12-22: antes se cerraba sin preguntar). Se compara con lo que traía la ficha.
  const hayCambios = apellidos.trim() !== (persona?.apellidos ?? inicial?.apellidos ?? '').trim()
    || nombres.trim() !== (persona?.nombres ?? inicial?.nombres ?? '').trim()
    || cedula.trim() !== (persona ? '' : (inicial?.cedula ?? '')).trim()
    || cargo !== (persona?.cargo ?? inicial?.cargo ?? '')
    || fechaIngreso !== (persona?.fechaIngreso?.slice(0, 10) ?? inicial?.fechaIngreso ?? '')
    || notas.trim() !== (persona?.notas ?? '').trim()
    || sexo !== (persona?.sexo ?? inicial?.sexo ?? '')
    || estadoCivil !== (persona?.estadoCivil ?? '')
    || lugarResidencia.trim() !== (persona?.lugarResidencia ?? inicial?.lugarResidencia ?? '').trim()
    || (!persona && Object.entries(campos).some(([k, v]) => (v ?? '').trim() !== ((k === 'telefono' ? inicial?.telefono : k === 'email' ? inicial?.correo : '') ?? '').trim()));

  return (
    <>
    <FormModal
      title={edicion ? 'Ficha de la persona' : 'Nueva persona'}
      onClose={intentarCerrar}
      onIrACampo={(id) => { if (id === 'persona-cedula') setCedulaRevisada(true); }}
      onSubmit={guardar}
      submitLabel={edicion ? 'Guardar cambios' : 'Agregar al listado'}
      saving={saving}
      error={error}
      tamano="lg"
      faltan={faltan}
      alineado
      soloLectura={soloLectura}
      conCambios={!soloLectura && hayCambios}
    >
      <fieldset disabled={soloLectura} style={{ display: 'contents', border: 0, padding: 0, margin: 0 }}>
      <div className="ficha-cabecera" ref={cabeceraRef}>
        <div className="ficha-avatar" aria-hidden>{iniciales}</div>
        <div className="ficha-cabecera-datos">
          <h4>{nombreVivo || 'Persona nueva'}</h4>
          <p>
            <span className="ficha-cedula">{cedulaVista || 'Sin cédula todavía'}</span>
            {cargo && <span className="ficha-cargo">{cargo}</span>}
            {edicion && (
              <span className="status-badge" style={persona!.activo ? { background: '#c6f6d5', color: '#276749' } : { background: '#edf2f7', color: '#718096' }}>
                {persona!.activo ? 'En servicio' : 'Ya salió'}
              </span>
            )}
          </p>
        </div>
        {alertas.length > 0 && (
          <div className="ficha-alertas" role="status" aria-label="Qué requiere atención">
            {alertas.map((a) => (
              <span key={a.texto} className="status-badge" style={{ background: a.bg, color: a.fg }}><AlertTriangle size={11} aria-hidden /> {a.texto}</span>
            ))}
          </div>
        )}
      </div>

      <nav className="ficha-nav" ref={navRef} aria-label="Secciones de la ficha">
        {SECCIONES.map((s) => (
          <button key={s.id} type="button" className={seccionActiva === s.id ? 'activa' : ''} aria-current={seccionActiva === s.id ? 'true' : undefined} onClick={() => irA(s.id)}>{s.texto}</button>
        ))}
      </nav>

      {!fichaDisponible && (
        <p style={{ margin: 0, fontSize: '0.8rem', color: '#975a16' }}>
          No se pudo leer su ficha personal; se guardarán solo los datos del listado y la ficha quedará como está.
        </p>
      )}

      <FichaSeccion
        id="ficha-sec-personales"
        icon={<User size={14} />}
        title="Datos personales"
        subtitle={edicion ? undefined : 'La cédula se puede escribir después, abriendo su ficha. El correo de contacto es el que usa Cumplimiento para los recordatorios.'}
      >
        <div className="form-group">
          <label htmlFor="persona-apellidos">Apellidos *</label>
          <input id="persona-apellidos" type="text" value={apellidos} maxLength={80} onChange={(e) => setApellidos(e.target.value)} placeholder="Ej. Mendoza Torres" autoComplete="off" />
        </div>
        <div className="form-group">
          <label htmlFor="persona-nombres">Nombres *</label>
          <input id="persona-nombres" type="text" value={nombres} maxLength={80} onChange={(e) => setNombres(e.target.value)} placeholder="Ej. Carlos Andrés" autoComplete="off" />
        </div>
        <div className="form-group">
          <label htmlFor="persona-cedula">Cédula o documento</label>
          <input
            id="persona-cedula" type="text" maxLength={20} autoComplete="off"
            value={cedulaVista}
            // Cédula, pasaporte u otro documento: letras, números y guion, en mayúsculas.
            onChange={(e) => { setCedulaRevisada(false); setCedula(e.target.value.replace(/[^A-Za-z0-9-]/g, '').slice(0, 20).toUpperCase()); }}
            onBlur={() => setCedulaRevisada(true)}
            placeholder="Cédula, pasaporte u otro documento"
            disabled={!!creada || (edicion && (!!persona!.cedula || cedulaPuesta))}
            aria-invalid={mostrarProblemaCedula}
            aria-describedby={mostrarProblemaCedula ? 'persona-cedula-error' : undefined}
          />
          {mostrarProblemaCedula && <span id="persona-cedula-error" role="alert" className="ficha-error-campo">{problemaCedula}</span>}
          {escribeCedula && cedula && !problemaCedula && <AvisoCampo aviso={avisoCedula(cedula)} />}
        </div>
        <div className="form-group">
          <label htmlFor="persona-ficha-email">
            Correo de contacto{correoRequerido && <span style={{ color: '#c53030', marginLeft: '4px' }}>*</span>}
          </label>
          <input
            id="persona-ficha-email" type="email" inputMode="email" value={campos.email ?? ''} maxLength={120} autoComplete="off"
            onChange={(e) => { revisar('email', false); poner('email', e.target.value); }}
            onBlur={() => revisar('email', true)}
            aria-invalid={!!avisoDeCampo('email', campos.email ?? '')}
            aria-describedby={avisoDeCampo('email', campos.email ?? '') ? 'persona-ficha-email-error' : undefined}
          />
          {avisoDeCampo('email', campos.email ?? '') && <span id="persona-ficha-email-error" role="alert" className="ficha-error-campo">{avisoDeCampo('email', campos.email ?? '')}</span>}
        </div>
        <div className="form-group">
          <label htmlFor="persona-sexo">Sexo</label>
          <Selector id="persona-sexo" value={sexo} onChange={(e) => setSexo(e.target.value as typeof sexo)}>
            <option value="">Sin dato</option>
            {SEXOS.map((s) => <option key={s} value={s}>{s}</option>)}
          </Selector>
        </div>
        <div className="form-group">
          <label htmlFor="persona-estado-civil">Estado civil</label>
          <Selector id="persona-estado-civil" value={estadoCivil} onChange={(e) => setEstadoCivil(e.target.value as typeof estadoCivil)}>
            <option value="">Sin dato</option>
            {ESTADOS_CIVILES.map((s) => <option key={s} value={s}>{s}</option>)}
          </Selector>
        </div>
        <div className="form-group">
          <label htmlFor="persona-residencia">Lugar de residencia</label>
          <input id="persona-residencia" type="text" value={lugarResidencia} maxLength={120} onChange={(e) => setLugarResidencia(e.target.value)} placeholder="Ciudad o sector" autoComplete="off" />
        </div>
        {camposPersonales.map((f) => renderCampo(f))}
        {camposEmergencia.length > 0 && (
          <>
            <p className="ficha-subtitulo">Contacto de emergencia</p>
            {camposEmergencia.map((f) => renderCampo(f, ETIQUETA_EMERGENCIA[f.key]))}
          </>
        )}
      </FichaSeccion>

      <FichaSeccion id="ficha-sec-laborales" icon={<Briefcase size={14} />} title="Laborales" subtitle="Cargo y fecha de ingreso son obligatorios. Los demás se usan para autocompletar la generación de contratos.">
        <div className="form-group">
          <label htmlFor="persona-cargo">Cargo *</label>
          <Selector id="persona-cargo" value={cargo} onChange={(e) => setCargo(e.target.value)} disabled={cargandoCargos}>
            <option value="">{cargandoCargos ? 'Cargando cargos…' : 'Selecciona un cargo…'}</option>
            {cargoActualFueraDeLista && <option value={cargo}>{cargo}</option>}
            {cargosSeguridad.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
          </Selector>
        </div>
        <div className="form-group">
          <label htmlFor="persona-ingreso">Fecha de ingreso *</label>
          <DateInput id="persona-ingreso" value={fechaIngreso} onChange={setFechaIngreso} max="2100-12-31" min="1950-01-01" onInvalidoChange={setFechaInvalida} />
        </div>
        <div className="form-group">
          <label id="persona-es-custodio-l">Es custodio</label>
          <TresEstados valor={esCustodio} etiqueta="Es custodio" sinDato={false} onChange={(n) => setEsCustodio(n === true)} />
          <span style={{ fontSize: '0.72rem', color: '#718096', lineHeight: 1.3 }}>Aparece primero al armar un viaje.</span>
        </div>
        {persona ? (
          // Entidad, contrato y puesto: se ponen y quitan aquí mismo (RRHH y Operaciones); se guardan al momento.
          <PuestosPersonaBloque
            persona={persona}
            puedeEditar={puedeEditarPuestos}
            onCambio={(_actualizada, mensaje) => { showToast(mensaje, 'success'); setRefrescoHistorial((n) => n + 1); onPuestosCambiados?.(); }}
          />
        ) : (
          <p className="ficha-asignacion-vacia"><strong>Puestos:</strong> Agrega primero a la persona; después, desde su ficha, podrás asignarle un puesto.</p>
        )}
        {persona && (
          <div className="form-group ficha-ancho" data-testid="periodos-empresa">
            <label>Periodos en la empresa</label>
            {periodosError ? (
              <span style={{ fontSize: '0.8rem', color: '#975a16' }}>No se pudieron cargar los periodos. Cierra y vuelve a abrir la ficha.</span>
            ) : !periodos ? (
              <span style={{ fontSize: '0.8rem', color: '#718096' }}>Cargando periodos…</span>
            ) : (
              <>
                <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', fontSize: '0.85rem', color: '#2d3748', marginBottom: '6px' }}>
                  <span><strong>Primer ingreso:</strong> {diaLegible(periodos.primerIngreso)}</span>
                  <span><strong>Antigüedad:</strong> {periodos.ingresoActual ? `${duracionLegible(periodos.ingresoActual)} (desde ${diaLegible(periodos.ingresoActual)})` : 'ya no está en la empresa'}</span>
                </div>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {periodos.periodos.map((p) => (
                    <li key={p.id} style={{ fontSize: '0.82rem', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '6px 10px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600 }}>{diaLegible(p.fechaIngreso)} → {p.fechaSalida ? diaLegible(p.fechaSalida) : 'hoy'}</span>
                      <span style={{ color: '#718096' }}>{duracionLegible(p.fechaIngreso, p.fechaSalida)}</span>
                      {p.actual ? <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Actual</span> : <span className="status-badge" style={{ background: '#edf2f7', color: '#718096' }}>{p.motivo ?? 'Sin motivo registrado'}</span>}
                      {p.cargo && <span style={{ color: '#718096' }}>{p.cargo}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {persona && <HistorialPuestosBloque personaId={persona.id} refresco={refrescoHistorial} puedeEditar={puedeEditarPuestos} fechaIngreso={persona.fechaIngreso} />}
        {persona?.provinciaPropia && !(persona.puestos?.length) && (
          <div className="form-group">
            <label htmlFor="persona-provincia">Provincia (anotada antes)</label>
            <input id="persona-provincia" type="text" value={persona.provinciaPropia} disabled readOnly />
          </div>
        )}
        {camposLaborales.map((f) => renderCampo(f))}
        {edicion && (
          <div className="form-group ficha-ancho">
            <label htmlFor="persona-notas">Notas</label>
            <textarea id="persona-notas" rows={2} value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} placeholder="Opcional" />
          </div>
        )}
      </FichaSeccion>

      <FichaSeccion
        id="ficha-sec-formacion"
        icon={<GraduationCap size={14} />}
        title="Formación y entrenamientos"
        subtitle="Bachiller y Nivel I y II no vencen. El reentrenamiento vence a los 24 meses de su última fecha."
        rejilla={false}
      >
        <div className="ficha-formacion">
          <div className="ficha-bloque">
            <span className="ficha-bloque-t">Bachiller</span>
            <TresEstados valor={bachiller} etiqueta="Bachiller" onChange={setBachiller} />
            <span className="ficha-bloque-f ficha-bloque-n">Es un dato fijo: no tiene fecha ni vence.</span>
          </div>
          <div className="ficha-bloque">
            <span className="ficha-bloque-t">Nivel I</span>
            <TresEstados valor={nivelI} etiqueta="Nivel I" onChange={(n) => { setNivelI(n); if (n !== true) setNivelIFecha(''); }} />
            <label htmlFor="persona-nivel-i-fecha" className="ficha-bloque-f">Fecha (opcional)</label>
            <DateInput id="persona-nivel-i-fecha" value={nivelIFecha} onChange={(v) => { setNivelIFecha(v); if (v) setNivelI(true); }} min="1990-01-01" max="2100-12-31" />
          </div>
          <div className="ficha-bloque">
            <span className="ficha-bloque-t">Nivel II</span>
            <TresEstados valor={nivelII} etiqueta="Nivel II" onChange={(n) => { setNivelII(n); if (n !== true) setNivelIIFecha(''); }} />
            <label htmlFor="persona-nivel-ii-fecha" className="ficha-bloque-f">Fecha (opcional)</label>
            <DateInput id="persona-nivel-ii-fecha" value={nivelIIFecha} onChange={(v) => { setNivelIIFecha(v); if (v) setNivelII(true); }} min="1990-01-01" max="2100-12-31" />
          </div>
        </div>

        <div className={`ficha-reent ficha-reent--${estadoEntr.toLowerCase()}`} data-testid="bloque-reentrenamiento">
          <div className="ficha-reent-fechas">
            <div className="form-group">
              <label htmlFor="persona-ultimo-entrenamiento">Reentrenamiento: última fecha</label>
              <DateInput id="persona-ultimo-entrenamiento" value={ultimoEntrenamiento} onChange={cambiarUltimoEntrenamiento} min="2000-01-01" max="2100-12-31" />
            </div>
            <div className="form-group">
              <label htmlFor="persona-entrenamiento-vence">Vence</label>
              <DateInput id="persona-entrenamiento-vence" value={entrenamientoVence} onChange={setEntrenamientoVence} min="2000-01-01" max="2100-12-31" />
            </div>
          </div>
          <div className="ficha-reent-estado" aria-live="polite">
            <span className="status-badge" style={{ background: ENTRENAMIENTO_COLOR[estadoEntr].bg, color: ENTRENAMIENTO_COLOR[estadoEntr].fg }}>{ENTRENAMIENTO_ETIQUETA[estadoEntr]}</span>
            <strong>{textoPlazo}</strong>
            {progreso !== null ? (
              <div className="ficha-barra" role="img" aria-label={`Han pasado ${progreso}% de los 24 meses`}>
                <i style={{ width: `${progreso}%` }} />
              </div>
            ) : (
              <span className="ficha-reent-ayuda">Escribe la última fecha y el vencimiento se calcula solo. Sin reentrenamiento previo, puedes escribir el vencimiento a mano.</span>
            )}
          </div>
        </div>

        {camposEntrenamiento.length > 0 && (
          <>
            <p className="ficha-subtitulo" style={{ margin: '4px 0 6px' }}>Otros entrenamientos</p>
            <div className="ficha-grid">{camposEntrenamiento.map((f) => renderCampo(f))}</div>
          </>
        )}
      </FichaSeccion>

      <FichaSeccion id="ficha-sec-documentos" icon={<FolderOpen size={14} />} title="Documentos" subtitle="Lo que se ve en su carpeta de Drive. Solo se leen los nombres de los archivos; desde aquí no se sube ni se cambia nada." rejilla={false}>
        {!carpeta ? (
          <p className="ficha-asignacion-vacia">Agrega primero a la persona; sus documentos aparecerán cuando tenga carpeta en Drive.</p>
        ) : carpeta.estado === 'ENCONTRADA' ? (
          <div className="ficha-docs">
            <div className="ficha-docs-cab">
              <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Con carpeta</span>
              <span>{carpeta.documentos.length} {carpeta.documentos.length === 1 ? 'documento' : 'documentos'}</span>
              {carpeta.url && /^https:\/\//i.test(carpeta.url) && (
                <a className="enlace-tabla" href={carpeta.url} target="_blank" rel="noreferrer">Abrir en Drive <ExternalLink size={12} aria-hidden /></a>
              )}
            </div>
            {carpeta.faltantes.length > 0 && <p className="ficha-docs-falta"><AlertTriangle size={13} aria-hidden /> Falta: {carpeta.faltantes.join(', ')}</p>}
            {carpeta.documentos.length > 0 && (
              <ul>
                {carpeta.documentos.map((d) => (
                  <li key={d.id}><FileText size={14} aria-hidden /><span title={d.nombre}>{d.nombre}</span><em>{TIPO_DOCUMENTO_ETIQUETA[d.tipo] ?? d.tipo}</em></li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="ficha-asignacion-vacia">
            {carpeta.estado === 'SIN_CARPETA'
              ? 'En la última lectura no se encontró una carpeta de esta persona en Drive.'
              : 'Todavía no se ha leído Drive para esta persona. Usa «Sincronizar Drive» en el listado.'}
          </p>
        )}
      </FichaSeccion>
      </fieldset>
    </FormModal>
    {confirmandoDescartar && (
      <ConfirmDialog
        title={edicion ? '¿Descartar los cambios?' : '¿Descartar lo escrito?'}
        message={edicion ? 'Cambiaste datos de esta ficha y todavía no los guardaste. Si cierras ahora, se pierden.' : 'Escribiste datos de esta persona y todavía no la agregaste al listado. Si cierras ahora, se pierden.'}
        confirmLabel="Descartar"
        cancelLabel="Seguir editando"
        danger
        onConfirm={() => { setConfirmandoDescartar(false); onClose(); }}
        onCancel={() => setConfirmandoDescartar(false)}
      />
    )}
    </>
  );
}
