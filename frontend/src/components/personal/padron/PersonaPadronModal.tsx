import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Briefcase, GraduationCap, User } from 'lucide-react';
import FormModal, { type FaltaFormulario } from '../../common/FormModal';
import DateInput from '../../common/DateInput';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import {
  crearPersonaPadron, editarPersonaPadron, getCargos, getPeriodosPersona, ponerCedulaPadron,
  ESTADOS_CIVILES, SEXOS,
  type CargoPersonal, type PeriodosPersona, type PersonaPadron,
} from '../../../services/padron.service';
import {
  getGuardiaFicha, getPersonalFieldDefinitions, setGuardiaFicha, type PersonalFieldDefinition,
} from '../../../services/entidades.service';
import {
  CAMPOS_FICHA_RETIRADOS, ENTRENAMIENTO_COLOR, ENTRENAMIENTO_ETIQUETA, diaLegible, duracionLegible, estadoEntrenamiento, sumarMesesDia,
} from './fechas';
import PuestosPersonaBloque from './PuestosPersonaBloque';
import HistorialPuestosBloque from './HistorialPuestosBloque';
import { moduloDeLaRuta } from '../../../services/auth.service';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useToast } from '../../../contexts/ToastContext';
import { EVENTO_PERSONA_ACTUALIZADA } from '../../custodias/EmpleadoSelect';
import AvisoCampo from '../../custodias/AvisoCampo';
import { avisoCedula } from '../../../utils/validacionDatos';
import './ficha-persona.css';

/** Misma regla que la ficha personal: las claves internas (ID-…, TEMP-…, SC-…) no son una cédula. */
const esClaveInterna = (clave: string) => /^(ID|TEMP|SC)-/i.test(clave.trim());

/** Campos de la ficha que se muestran agrupados como «Contacto de emergencia». */
const CLAVES_EMERGENCIA = ['contacto_emergencia_nombre', 'contacto_emergencia_telefono'];
const ETIQUETA_EMERGENCIA: Record<string, string> = { contacto_emergencia_nombre: 'Nombre', contacto_emergencia_telefono: 'Teléfono' };

/** Tarjeta con título e ícono, igual a las de la «Ficha personal» (GuardiaFichaModal). */
function SeccionCard({ icon, title, subtitle, children }: { icon: ReactNode; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #dfe3ea', borderRadius: '14px', padding: '16px 18px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: subtitle ? '2px' : '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '26px', height: '26px', borderRadius: '8px', background: 'var(--azul-oscuro)', color: '#fff', flexShrink: 0 }}>
          {icon}
        </div>
        <strong style={{ fontSize: '0.9rem', color: 'var(--azul-oscuro)' }}>{title}</strong>
      </div>
      {subtitle && <p style={{ margin: '0 0 12px 34px', fontSize: '0.78rem', color: '#718096' }}>{subtitle}</p>}
      <div className="ficha-grid">
        {children}
      </div>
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
  const correoRequerido = fieldDefs.some((f) => f.key === 'email' && f.required);
  // Informativo (nunca bloquea): campos marcados «requerido» en la configuración de la ficha que aún no tienen valor.
  const requeridosSinCompletar = fieldDefs.filter((f) => f.required && !(f.key === 'fecha_ingreso' ? fechaIngreso : (campos[f.key] ?? '').trim())).length;
  const poner = (key: string, valor: string) => setCampos((prev) => ({ ...prev, [key]: valor }));

  // Cédula que se escribe en la edición (solo si aún no tiene): mismas reglas del antiguo «Poner cédula».
  const poneCedula = edicion && !persona!.cedula && !cedulaPuesta;
  const problemaCedula = !poneCedula || !cedula ? null
    : /^(ID|TEMP|SC)-/i.test(cedula) ? 'No puede empezar con «ID-», «TEMP-» ni «SC-»: son claves internas, no un documento.'
    : cedula.length < 5 ? `Faltan ${5 - cedula.length} caracteres: debe tener al menos 5.` : null;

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
      return (
        <div className="form-group" key={f.id}>
          <label htmlFor={id} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input id={id} type="checkbox" checked={campos[f.key] === 'true'} onChange={(e) => poner(f.key, String(e.target.checked))} style={{ width: '16px', height: '16px' }} />
            {rotulo}
          </label>
        </div>
      );
    }
    return (
      <div className="form-group" key={f.id}>
        <label htmlFor={id}>{rotulo}</label>
        {f.type === 'DATE' ? (
          <DateInput id={id} value={campos[f.key] ?? ''} onChange={(v) => poner(f.key, v)} min="1900-01-01" />
        ) : (
          <input
            id={id}
            type={f.type === 'NUMBER' ? 'number' : f.key === 'telefono' ? 'tel' : 'text'}
            value={campos[f.key] ?? ''}
            maxLength={f.key === 'telefono' ? 30 : undefined}
            onChange={(e) => poner(f.key, e.target.value)}
            autoComplete="off"
          />
        )}
      </div>
    );
  };

  return (
    <FormModal
      title={edicion ? `Ficha de ${persona!.nombre}` : 'Nueva persona'}
      descripcion={edicion
        ? `${persona!.activo ? 'En servicio' : 'Ya salió'}. Aquí están sus datos personales y laborales (los mismos del alta). ${requeridosSinCompletar > 0 ? `Faltan ${requeridosSinCompletar} campo(s) marcados como requeridos. ` : ''}${persona!.cedula ? 'La cédula ya puesta no se cambia.' : 'Aún no tiene cédula: puedes escribirla aquí.'}`
        : 'Agrega a una persona de seguridad al listado. Operaciones la verá en su propio listado.'}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={edicion ? 'Guardar cambios' : 'Agregar al listado'}
      saving={saving}
      error={error}
      tamano="lg"
      faltan={faltan}
      alineado
      soloLectura={soloLectura}
    >
      <fieldset disabled={soloLectura} style={{ display: 'contents', border: 0, padding: 0, margin: 0 }}>
      {!fichaDisponible && (
        <p style={{ margin: 0, fontSize: '0.8rem', color: '#975a16' }}>
          No se pudo leer su ficha personal; se guardarán solo los datos del listado y la ficha quedará como está.
        </p>
      )}

      <SeccionCard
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
            value={edicion && persona!.cedula ? persona!.cedula : cedula}
            // Cédula, pasaporte u otro documento: letras, números y guion, en mayúsculas.
            onChange={(e) => setCedula(e.target.value.replace(/[^A-Za-z0-9-]/g, '').slice(0, 20).toUpperCase())}
            placeholder="Cédula, pasaporte u otro documento"
            disabled={!!creada || (edicion && (!!persona!.cedula || cedulaPuesta))}
            aria-invalid={!!problemaCedula}
          />
          {problemaCedula && <span style={{ fontSize: '0.75rem', color: '#c53030' }}>{problemaCedula}</span>}
          {poneCedula && cedula && !problemaCedula && <AvisoCampo aviso={avisoCedula(cedula)} />}
        </div>
        <div className="form-group">
          <label htmlFor="persona-ficha-email">
            Correo de contacto{correoRequerido && <span style={{ color: '#c53030', marginLeft: '4px' }}>*</span>}
          </label>
          <input id="persona-ficha-email" type="email" inputMode="email" value={campos.email ?? ''} maxLength={120} onChange={(e) => poner('email', e.target.value)} autoComplete="off" />
        </div>
        <div className="form-group">
          <label htmlFor="persona-sexo">Sexo</label>
          <select id="persona-sexo" value={sexo} onChange={(e) => setSexo(e.target.value as typeof sexo)}>
            <option value="">Sin dato</option>
            {SEXOS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="persona-estado-civil">Estado civil</label>
          <select id="persona-estado-civil" value={estadoCivil} onChange={(e) => setEstadoCivil(e.target.value as typeof estadoCivil)}>
            <option value="">Sin dato</option>
            {ESTADOS_CIVILES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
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
      </SeccionCard>

      <SeccionCard
        icon={<GraduationCap size={14} />}
        title="Entrenamiento"
        subtitle="El vencimiento se calcula solo a 24 meses del último entrenamiento. Si no hubo reentrenamiento, puedes escribir el vencimiento a mano."
      >
        <div className="form-group">
          <label htmlFor="persona-ultimo-entrenamiento">Último entrenamiento</label>
          <DateInput id="persona-ultimo-entrenamiento" value={ultimoEntrenamiento} onChange={cambiarUltimoEntrenamiento} min="2000-01-01" max="2100-12-31" />
        </div>
        <div className="form-group">
          <label htmlFor="persona-entrenamiento-vence">Vence</label>
          <DateInput id="persona-entrenamiento-vence" value={entrenamientoVence} onChange={setEntrenamientoVence} min="2000-01-01" max="2100-12-31" />
          <span>
            <span className="status-badge" style={{ background: ENTRENAMIENTO_COLOR[estadoEntr].bg, color: ENTRENAMIENTO_COLOR[estadoEntr].fg }}>{ENTRENAMIENTO_ETIQUETA[estadoEntr]}</span>
          </span>
        </div>
        <div className="form-group">
          <label htmlFor="persona-nivel-i" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input id="persona-nivel-i" type="checkbox" checked={nivelI === true} onChange={(e) => setNivelI(e.target.checked)} style={{ width: '16px', height: '16px' }} />
            Nivel I completo
          </label>
        </div>
        <div className="form-group">
          <label htmlFor="persona-nivel-ii" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input id="persona-nivel-ii" type="checkbox" checked={nivelII === true} onChange={(e) => setNivelII(e.target.checked)} style={{ width: '16px', height: '16px' }} />
            Nivel II completo
          </label>
        </div>
      </SeccionCard>

      <SeccionCard icon={<Briefcase size={14} />} title="Datos laborales" subtitle="Cargo y fecha de ingreso son obligatorios. Los demás se usan para autocompletar la generación de contratos.">
        <div className="form-group">
          <label htmlFor="persona-cargo">Cargo *</label>
          <select id="persona-cargo" value={cargo} onChange={(e) => setCargo(e.target.value)} disabled={cargandoCargos}>
            <option value="">{cargandoCargos ? 'Cargando cargos…' : 'Selecciona un cargo…'}</option>
            {cargoActualFueraDeLista && <option value={cargo}>{cargo}</option>}
            {cargosSeguridad.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="persona-ingreso">Fecha de ingreso *</label>
          <DateInput id="persona-ingreso" value={fechaIngreso} onChange={setFechaIngreso} max="2100-12-31" min="1950-01-01" onInvalidoChange={setFechaInvalida} />
        </div>
        <div className="form-group ficha-ancho">
          <label htmlFor="persona-es-custodio" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            <input id="persona-es-custodio" type="checkbox" checked={esCustodio} onChange={(e) => setEsCustodio(e.target.checked)} style={{ width: '16px', height: '16px' }} />
            Es custodio
          </label>
          <span style={{ fontSize: '0.75rem', color: '#718096' }}>Aparece primero al armar un viaje y es lo que muestra por defecto el listado de Guardias de Custodias. El cargo sigue siendo el mismo.</span>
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
      </SeccionCard>
      </fieldset>
    </FormModal>
  );
}
