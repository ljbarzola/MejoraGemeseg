import { useEffect, useRef, useState } from 'react';
import { X, Trash2, UserPlus, Plus } from 'lucide-react';
import {
  createPuesto,
  updatePuesto,
  asignarGuardiaPuesto,
  getCoincidenciasGuardia,
  removeGuardiaPuesto,
  getGuardiasAsignados,
} from '../../../services/contratacion-publica.service';
import type { CPPuestoServicio, TipoTurnoPuesto, TurnoPuesto } from '../../../types/contratacion-publica';
import { turnosSugeridos, revisarCoherenciaPuesto } from './turnosPuesto';
import { masDoceHoras } from '../../../utils/horasTurno';
import AyudaTermino from '../../../components/common/AyudaTermino';
import './turnos-puesto.css';
import SelectorPropio from '../../../components/common/SelectorPropio';
import DotacionContratoModal from '../../../components/operaciones/DotacionContrato';
import SelectorSupervisores from '../../../components/operaciones/SelectorSupervisores';
import { fijarSupervisoresDePuesto, getPersonasSupervisor, getSupervisoresDePuesto } from '../../../services/supervision.service';
import type { PersonaSupervisor } from '../../../types/supervision';
import { useDescartarCambios } from '../../../hooks/useDescartarCambios';
import { TIPOS_TURNO_PUESTO } from '../../../types/contratacion-publica';
import EmpleadoSelect from '../../../components/custodias/EmpleadoSelect';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import PersonaFichaModal from '../../../components/personal/padron/PersonaFichaModal';
import NombreFichaEnlace from '../../../components/personal/padron/NombreFichaEnlace';
import { cedulaMostrable } from '../../../utils/postulacionValidacion';

const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Pone los dos puntos sola mientras se escribe: «0700» → «07:00». */
const horaEscrita = (v: string): string | null => {
  const d = v.replace(/\D/g, '').slice(0, 4);
  if (!d) return null;
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};

const TIPO_TURNO_LABEL: Record<TipoTurnoPuesto, string> = { '8H': '8 horas', '12H': '12 horas', '24H': '24 horas' };

/**
 * Crear/editar un puesto de servicio de un contrato, más la asignación de
 * guardias tomados del listado propio de Operaciones y Custodias (GET
 * /operaciones/guardias-listado/opciones, vía EmpleadoSelect con
 * source="OPERACIONES") — sin duplicar ese catálogo, solo se guarda un
 * snapshot cédula+nombre por puesto (ver plan).
 */
export default function PuestoFormModal({
  contratoId,
  puesto,
  onClose,
  onSaved,
  onGuardado,
  enfocarGuardias = false,
}: {
  contratoId: number;
  puesto: CPPuestoServicio | null;
  onClose: () => void;
  /** Cambió algo en segundo plano (se asignó o quitó un guardia): quien llama recarga su lista. */
  onSaved: () => void;
  /** Se guardó el puesto (nuevo o editado): quien llama cierra la ventana, avisa y decide qué sigue. */
  onGuardado: (puesto: CPPuestoServicio, nuevo: boolean) => void;
  /** Abre ya bajado hasta «Guardias asignados» (botón «Asignar guardias» de la fila). */
  enfocarGuardias?: boolean;
}) {
  const [current, setCurrent] = useState<CPPuestoServicio | null>(puesto);
  const [nombre, setNombre] = useState(puesto?.nombre || '');
  const [tipoTurno, setTipoTurno] = useState<TipoTurnoPuesto>((puesto?.tipoTurno as TipoTurnoPuesto) || '8H');
  const [cantidadGuardias, setCantidadGuardias] = useState(puesto?.cantidadGuardias || 1);
  const [guardiasSimultaneosRequeridos, setGuardiasSimultaneosRequeridos] = useState(
    puesto?.guardiasSimultaneosRequeridos || 1,
  );
  // Turnos del puesto (2026-11-16): cuáles hay y cuántos guardias en cada uno. El mínimo por día sale de la suma.
  const [turnos, setTurnos] = useState<TurnoPuesto[]>(() => puesto?.turnos?.length ? puesto.turnos : puesto ? [] : turnosSugeridos('8H'));
  const minimoPorTurnos = turnos.reduce((n, t) => n + (t.guardias || 0), 0);
  const cambiarTurno = (i: number, cambio: Partial<TurnoPuesto>) => setTurnos((ts) => {
    const nuevos = ts.map((t, j) => (j === i ? { ...t, ...cambio } : t));
    // 12 h y 24 h son Día y Noche de 12 h: al escribir la hora de entrada del Día, el resto se acomoda solo (08:00 → Día 08–20, Noche 20–08).
    const medio = i === 0 && cambio.horaInicio ? masDoceHoras(cambio.horaInicio) : null;
    if (medio && nuevos.length === 2 && (tipoTurno === '12H' || tipoTurno === '24H')) {
      nuevos[0] = { ...nuevos[0], horaFin: medio };
      nuevos[1] = { ...nuevos[1], horaInicio: medio, horaFin: nuevos[0].horaInicio ?? null };
    }
    return nuevos;
  });
  const [canton, setCanton] = useState(puesto?.canton || '');
  const [edificio, setEdificio] = useState(puesto?.edificio || '');
  const [ubicacion, setUbicacion] = useState(puesto?.ubicacion || '');
  // Uno o dos supervisores, elegidos del padrón (supervisores primero, después guardias). Se guardan con el puesto.
  const [personas, setPersonas] = useState<PersonaSupervisor[]>([]);
  const [supervisores, setSupervisores] = useState<number[]>([]);
  // null = todavía no se sabe lo guardado (cargando o sin acceso): en ese caso no se toca.
  const [supervisoresGuardados, setSupervisoresGuardados] = useState<number[] | null>(puesto ? null : []);
  const [errorSupervisores, setErrorSupervisores] = useState('');
  // Lo que trae el Excel sin enlazar: se ve en gris hasta que se reemplace o se quite.
  const [sinEnlazar, setSinEnlazar] = useState<string[]>([]);
  const [sinEnlazarGuardados, setSinEnlazarGuardados] = useState<string[]>([]);
  const [verRequerido, setVerRequerido] = useState(false);
  useEffect(() => {
    let vigente = true;
    Promise.all([getPersonasSupervisor(), puesto ? getSupervisoresDePuesto(puesto.id) : Promise.resolve({ asignados: [], sinEnlazar: [] as string[] })])
      .then(([lista, actuales]) => {
        if (!vigente) return;
        const ids = actuales.asignados.map((a) => a.guardiaId);
        setSinEnlazar(actuales.sinEnlazar);
        setSinEnlazarGuardados(actuales.sinEnlazar);
        setPersonas(lista);
        setSupervisores(ids);
        setSupervisoresGuardados(ids);
      })
      .catch((err) => { console.error(err); if (vigente) setErrorSupervisores('No se pudo cargar la lista de supervisores.'); });
    return () => { vigente = false; };
  }, [puesto]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // El cuerpo de la ventana tiene scroll: si el aviso sale arriba y la persona ya bajó, no lo vería.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const [nuevoGuardia, setNuevoGuardia] = useState({ nombre: '', cedula: '' });
  // Clic en el nombre de un guardia asignado: abre su ficha.
  const [fichaClave, setFichaClave] = useState<string | null>(null);
  const [assignError, setAssignError] = useState('');
  const [assigning, setAssigning] = useState(false);
  // Los guardias se asignan y se quitan al momento (no esperan al botón «Guardar»): se avisa con claridad y el botón de abajo pasa a «Cerrar».
  const [avisoGuardia, setAvisoGuardia] = useState('');
  // true = el guardia también está en otro puesto: el aviso va en ámbar (hay que revisar), no en verde.
  const [avisoAmbar, setAvisoAmbar] = useState(false);
  const [cambioGuardias, setCambioGuardias] = useState(false);
  const [confirmandoQuitar, setConfirmandoQuitar] = useState<number | null>(null);
  // Dónde más está asignado cada guardia: al elegir uno que ya trabaja en otro puesto se avisa.
  const [enOtrosPuestos, setEnOtrosPuestos] = useState<{ cedula: string; puestoId: number; puesto: string; contrato: string }[]>([]);
  useEffect(() => {
    if (!puesto) return;
    getGuardiasAsignados(puesto.id).then(setEnOtrosPuestos).catch((err) => { console.error(err); setEnOtrosPuestos([]); });
  }, [puesto]);
  const yaEn = nuevoGuardia.cedula ? enOtrosPuestos.filter((x) => x.cedula === nuevoGuardia.cedula) : [];
  const seccionGuardias = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (enfocarGuardias) setTimeout(() => seccionGuardias.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }, [enfocarGuardias]);
  // Un puesto nuevo no muestra avisos de coherencia hasta que se toque la jornada, la plantilla o los turnos (los valores de partida no son un error).
  const firmaCoherencia = JSON.stringify([tipoTurno, cantidadGuardias, turnos]);
  const firmaInicial = useRef(firmaCoherencia);
  const avisosCoherencia = puesto || firmaCoherencia !== firmaInicial.current
    ? revisarCoherenciaPuesto({ tipoTurno, plantilla: cantidadGuardias, turnos })
    : [];
  // Cancelar, la X, Esc y el clic fuera preguntan «¿Descartar?» si ya se escribió algo.
  const { cerrar, dialogo: dialogoDescartar } = useDescartarCambios({ nombre, tipoTurno, cantidadGuardias, guardiasSimultaneosRequeridos, turnos, canton, edificio, ubicacion, supervisores: supervisores.join() === (supervisoresGuardados ?? supervisores).join() ? '' : supervisores.join(), sinEnlazar: sinEnlazar.length === sinEnlazarGuardados.length ? '' : sinEnlazar.join() }, onClose);

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!nombre.trim()) {
      setError('El nombre del puesto es obligatorio.');
      return;
    }
    if (turnos.some((t) => !t.nombre.trim())) {
      setError('Cada turno necesita un nombre (por ejemplo «Día» o «Noche»).');
      return;
    }
    if (turnos.some((t) => (t.horaInicio && !HORA_VALIDA.test(t.horaInicio)) || (t.horaFin && !HORA_VALIDA.test(t.horaFin)))) {
      setError('Las horas de los turnos van en formato de 24 horas, por ejemplo 07:00 o 19:00.');
      return;
    }
    setSaving(true);
    setError('');
    const turnosLimpios = turnos.map((t) => ({ ...t, nombre: t.nombre.trim(), horaInicio: t.horaInicio || null, horaFin: t.horaFin || null }));
    try {
      if (current) {
        const updated = await updatePuesto(current.id, {
          nombre: nombre.trim(),
          tipoTurno,
          cantidadGuardias,
          guardiasSimultaneosRequeridos: turnos.length ? minimoPorTurnos : guardiasSimultaneosRequeridos,
          turnos: turnosLimpios,
          canton: canton.trim(),
          edificio: edificio.trim(),
          ubicacion: ubicacion.trim(),
        });
        await guardarSupervisores(current.id);
        onGuardado({ ...current, ...updated }, false);
      } else {
        const created = await createPuesto({
          contratoId,
          nombre: nombre.trim(),
          tipoTurno,
          cantidadGuardias,
          guardiasSimultaneosRequeridos: turnos.length ? minimoPorTurnos : guardiasSimultaneosRequeridos,
          turnos: turnosLimpios,
          canton: canton.trim() || undefined,
          edificio: edificio.trim() || undefined,
          ubicacion: ubicacion.trim() || undefined,
        });
        // El puesto ya quedó creado: si los supervisores fallan no se repite el alta.
        await guardarSupervisores(created.id).catch((err) => console.error(err));
        onGuardado(created, true);
      }
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.message || 'No se pudo guardar el puesto.');
    } finally {
      setSaving(false);
    }
  };

  async function guardarSupervisores(puestoId: number) {
    if (supervisoresGuardados === null || (supervisores.join() === supervisoresGuardados.join() && sinEnlazar.join() === sinEnlazarGuardados.join())) return;
    await fijarSupervisoresDePuesto(puestoId, supervisores, sinEnlazar);
    setSupervisoresGuardados(supervisores);
    setSinEnlazarGuardados(sinEnlazar);
  }

  const handleAsignar = async () => {
    if (!current) return;
    if (!nuevoGuardia.cedula || !nuevoGuardia.nombre) {
      setAssignError('Selecciona un guardia del listado (con cédula).');
      return;
    }
    setAssigning(true);
    setAssignError('');
    setAvisoGuardia('');
    try {
      const nueva = await asignarGuardiaPuesto(current.id, { cedula: nuevoGuardia.cedula, nombreGuardia: nuevoGuardia.nombre });
      setCurrent({ ...current, guardias: [...(current.guardias || []), nueva] });
      const tambien = enOtrosPuestos.filter((x) => x.cedula === nuevoGuardia.cedula);
      const base = `Asignado: ${nuevoGuardia.nombre}. Ya quedó guardado; no hace falta pulsar «Guardar cambios» para esto.`;
      setAvisoAmbar(tambien.length > 0);
      if (tambien.length === 0) setAvisoGuardia(base);
      else {
        // ¿Los horarios que ya existen lo cruzan de verdad? Si todavía no hay horario, se dice.
        let detalle = 'Revísalo al armar el horario: no puede estar en los dos a la misma hora.';
        try {
          const r = await getCoincidenciasGuardia(current.id, nuevoGuardia.cedula);
          detalle = r.coincidencias.length === 0
            ? 'En los horarios que ya existen no se cruzan (si aún no hay horario de este puesto, revísalo al armarlo).'
            : `Y sí se cruzan en los horarios ya armados: ${r.coincidencias.slice(0, 4).map((c) => `${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)} con «${c.puesto}»`).join(', ')}${r.coincidencias.length > 4 ? ' y más' : ''}.`;
        } catch (err) { console.error(err); }
        setAvisoGuardia(`${base} Ojo: también está en ${tambien.map((x) => `«${x.puesto}»`).join(' y ')}. ${detalle}`);
      }
      setCambioGuardias(true);
      setNuevoGuardia({ nombre: '', cedula: '' });
      onSaved();
    } catch (err: any) {
      setAssignError(err.response?.data?.message || 'No se pudo asignar el guardia.');
    } finally {
      setAssigning(false);
    }
  };

  const confirmarQuitarGuardia = async () => {
    const guardiaId = confirmandoQuitar;
    setConfirmandoQuitar(null);
    if (!current || guardiaId == null) return;
    try {
      await removeGuardiaPuesto(current.id, guardiaId);
      setCurrent({ ...current, guardias: (current.guardias || []).filter((g) => g.id !== guardiaId) });
      setAvisoAmbar(false); setAvisoGuardia('Guardia quitado del puesto. Ya quedó guardado.');
      setCambioGuardias(true);
      onSaved();
    } catch (err: any) {
      setAssignError(err.response?.data?.message || 'No se pudo quitar el guardia.');
    }
  };

  const asignados = current?.guardias || [];

  // El diálogo de confirmar es HERMANO del fondo de esta ventana, no hijo: si fuera hijo en el DOM, un clic en
  // su fondo oscuro burbujearía hasta el `onClick={onClose}` de abajo y cerraría también esta ventana.
  return (
    <>
    <div className="modal-overlay" onClick={cerrar}>
      <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{current ? 'Editar Puesto de Servicio' : 'Nuevo Puesto de Servicio'}</h3>
          <button type="button" className="modal-close" onClick={cerrar} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <form id="puesto-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {error && <div className="form-error" ref={errorRef}>{error}</div>}
            <div className="form-group">
              <label>Nombre del puesto *</label>
              <input type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Garita norte" required />
            </div>
            <div className="form-group">
              <label htmlFor="puesto-supervisores">Supervisores</label>
              {errorSupervisores
                ? <small style={{ color: '#718096' }}>{errorSupervisores}</small>
                : <SelectorSupervisores id="puesto-supervisores" value={supervisores} onChange={setSupervisores} personas={personas} sinEnlazar={sinEnlazar} onSinEnlazar={setSinEnlazar} disabled={supervisoresGuardados === null} />}
              {current && (
                <button type="button" className="btn-secondary" style={{ marginTop: 8, alignSelf: 'flex-start' }} onClick={() => setVerRequerido(true)}>Dotación del contrato</button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Jornada *</label>
                <SelectorPropio
                  value={tipoTurno}
                  onChange={(v) => { const j = v as TipoTurnoPuesto; setTipoTurno(j); if (!current) setTurnos(turnosSugeridos(j)); }}
                  options={TIPOS_TURNO_PUESTO.map((t) => ({ value: t, label: TIPO_TURNO_LABEL[t] }))}
                />
                <small style={{ color: '#718096', display: 'block', marginTop: 4 }}>
                  {tipoTurno === '24H' ? '24 horas: se cubre con Día y Noche; piden al menos 2 guardias por día.' : tipoTurno === '12H' ? '12 horas: un solo turno de 12 h al día (si también hace falta la noche, agrega el turno Noche).' : '8 horas: turnos de 8 h (Mañana, Tarde y Noche).'}
                </small>
              </div>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label htmlFor="puesto-plantilla">Plantilla de guardias<AyudaTermino termino="Plantilla" texto="Las personas que forman el equipo de este puesto: las que se turnan entre trabajar y descansar. Un puesto con 2 guardias por día (uno de día y otro de noche) suele necesitar una plantilla de 4 o más, para cubrir los descansos." /></label>
                <input id="puesto-plantilla" type="number" min={1} value={cantidadGuardias} onChange={(e) => setCantidadGuardias(Math.max(1, Number(e.target.value)))} title="Cuántas personas forman el equipo del puesto (las que rotan entre sus turnos y descansos). No es lo mismo que los guardias por día." style={{ minWidth: 80 }} />
                <small style={{ color: '#718096' }}>Equipo total del puesto, con los que descansan.</small>
              </div>
              {turnos.length === 0 && (
                <div className="form-group" style={{ flex: '1 1 220px' }}>
                  <label>Guardias por día (mínimo)</label>
                  <input
                    type="number"
                    min={1}
                    value={guardiasSimultaneosRequeridos}
                    onChange={(e) => setGuardiasSimultaneosRequeridos(Math.max(1, Number(e.target.value)))}
                    title="Mínimo de guardias que deben estar trabajando cada día. Si defines los turnos, se calcula solo."
                  />
                </div>
              )}
            </div>

            <div className="form-group turnos-puesto">
              <label>Turnos del puesto</label>
              <p style={{ fontSize: '0.8rem', color: '#718096', margin: '0 0 8px' }}>
                Qué turnos tiene el puesto y cuántos guardias van en cada uno. {turnos.length > 0 && <>Mínimo por día: <strong>{minimoPorTurnos}</strong> guardia{minimoPorTurnos === 1 ? '' : 's'}.</>}
              </p>
              {turnos.length > 0 && (
                <div className="tp-rejilla">
                  <div className="tp-cabecera" aria-hidden="true">
                    <span>Turno</span>
                    <span className="tp-cab-centro">Desde</span>
                    <span />
                    <span className="tp-cab-centro">Hasta</span>
                    <span className="tp-cab-guardias">Guardias</span>
                    <span />
                  </div>
                  {turnos.map((t, i) => {
                    // Cruza la medianoche (19:00 a 07:00): se avisa discretamente bajo la hora de fin.
                    const cruza = !!t.horaInicio && !!t.horaFin && HORA_VALIDA.test(t.horaInicio) && HORA_VALIDA.test(t.horaFin) && t.horaFin <= t.horaInicio;
                    return (
                      <div key={i} className={`tp-fila${cruza ? ' tp-cruza' : ''}`}>
                        <input className="tp-campo tp-nombre" type="text" value={t.nombre} onChange={(e) => cambiarTurno(i, { nombre: e.target.value })} placeholder="Día, Noche…" aria-label="Nombre del turno" />
                        <input className="tp-campo tp-hora tp-hora-desde" type="text" inputMode="numeric" maxLength={5} placeholder="07:00" value={t.horaInicio ?? ''} onChange={(e) => cambiarTurno(i, { horaInicio: horaEscrita(e.target.value) })} aria-label="Desde (HH:MM)" title="Desde, en formato de 24 horas (HH:MM)" />
                        <span className="tp-a">a</span>
                        <div className="tp-hasta">
                          <input className="tp-campo tp-hora" type="text" inputMode="numeric" maxLength={5} placeholder="19:00" value={t.horaFin ?? ''} onChange={(e) => cambiarTurno(i, { horaFin: horaEscrita(e.target.value) })} aria-label="Hasta (HH:MM)" title="Hasta, en formato de 24 horas (HH:MM)" />
                          {cruza && <span className="tp-siguiente">(día siguiente)</span>}
                        </div>
                        <input className="tp-campo tp-cantidad tp-cantidad-celda" type="number" min={1} max={50} value={t.guardias} onChange={(e) => cambiarTurno(i, { guardias: Math.max(1, Number(e.target.value)) })} aria-label="Guardias en este turno" title="Guardias en este turno" />
                        <span className="tp-unidad">guardia{t.guardias === 1 ? '' : 's'}</span>
                        <button type="button" className="btn-secondary icon-btn tp-quitar" title="Quitar turno" aria-label="Quitar turno" onClick={() => setTurnos((ts) => ts.filter((_, j) => j !== i))}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {turnos.length < 6 && (
                <button type="button" className="btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={() => setTurnos((ts) => [...ts, { nombre: '', horaInicio: null, horaFin: null, guardias: 1 }])}>
                  <Plus size={14} /> Agregar turno
                </button>
              )}
            </div>
            {avisosCoherencia.length > 0 && (
              <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 8, padding: '8px 12px', fontSize: '0.82rem', margin: '4px 0 8px' }}>
                {avisosCoherencia.map((a) => <div key={a}>{a}</div>)}
                <div style={{ marginTop: 4, color: '#9c4221' }}>Puedes guardar igual; es solo un aviso.</div>
              </div>
            )}
            <p style={{ fontSize: '0.8rem', color: '#718096', margin: '4px 0 8px' }}>
              Dónde queda el puesto (opcional): aparece en la tabla «Lugar del servicio» del informe mensual.
            </p>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 160px' }}>
                <label>Cantón</label>
                <input type="text" value={canton} onChange={(e) => setCanton(e.target.value)} placeholder="Ej: Alausí" />
              </div>
              <div className="form-group" style={{ flex: '1 1 220px' }}>
                <label>Edificio / oficinas / pisos</label>
                <input type="text" value={edificio} onChange={(e) => setEdificio(e.target.value)} placeholder="Ej: Hospital Móvil No. 2" />
              </div>
              <div className="form-group" style={{ flex: '1 1 220px' }}>
                <label>Ubicación</label>
                <input type="text" value={ubicacion} onChange={(e) => setUbicacion(e.target.value)} placeholder="Ej: Q5V2+RG Alausí" />
              </div>
            </div>
          </form>

          {current && (
            <div ref={seccionGuardias} style={{ marginTop: '22px', borderTop: '1px solid #e2e8f0', paddingTop: '18px' }}>
              <h4 style={{ margin: '0 0 10px', fontSize: '0.9rem', color: 'var(--azul-oscuro)' }}>
                Guardias asignados ({asignados.length})
              </h4>

              <p style={{ fontSize: '0.8rem', color: '#718096', margin: '0 0 10px' }}>Los guardias se asignan y se quitan al momento; no esperan al botón «Guardar cambios».</p>
              {assignError && <div className="form-error">{assignError}</div>}
              {avisoGuardia && <div role="status" style={{ background: avisoAmbar ? '#fffaf0' : '#f0fff4', border: avisoAmbar ? '1px solid #fbd38d' : '1px solid #9ae6b4', color: avisoAmbar ? '#7b341e' : '#22543d', borderRadius: 8, padding: '8px 12px', fontSize: '0.84rem', marginBottom: 10 }}>{avisoGuardia}</div>}

              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', marginBottom: '14px', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 260px' }}>
                  <EmpleadoSelect
                    label="Guardia"
                    value={nuevoGuardia}
                    onChange={setNuevoGuardia}
                    excludeCedulas={asignados.map((g) => g.cedula)}
                    source="OPERACIONES"
                  />
                </div>
                <button type="button" className="auth-btn" onClick={handleAsignar} disabled={assigning} style={{ display: 'flex', alignItems: 'center', gap: '6px', height: '42px' }}>
                  <UserPlus size={16} /> Asignar
                </button>
              </div>
              {yaEn.length > 0 && (
                <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 8, padding: '8px 12px', fontSize: '0.82rem', margin: '-4px 0 12px' }}>
                  {nuevoGuardia.nombre} ya está asignado en {yaEn.map((x) => `«${x.puesto}» (contrato ${x.contrato})`).join(' y ')}. Puedes asignarlo aquí también (puede ser un doble turno real), pero en el horario revisa que no esté en los dos puestos el mismo día y a la misma hora.
                </div>
              )}

              {asignados.length > 0 && asignados.length !== cantidadGuardias && (
                <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 8, padding: '8px 12px', fontSize: '0.82rem', margin: '0 0 10px' }}>
                  La plantilla del puesto es de {cantidadGuardias} {cantidadGuardias === 1 ? 'guardia' : 'guardias'} y hay {asignados.length} {asignados.length === 1 ? 'asignado' : 'asignados'}. {asignados.length < cantidadGuardias ? 'Faltan por asignar o baja la plantilla.' : 'Sube la plantilla o quita a alguien si no es lo que quieres.'}
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {asignados.length === 0 ? (
                  <p style={{ fontSize: '0.82rem', color: '#718096', margin: 0 }}>Todavía no hay guardias asignados a este puesto.</p>
                ) : asignados.map((g) => (
                  <div key={g.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.85rem' }}><NombreFichaEnlace onClick={() => setFichaClave(g.cedula)}>{g.nombreGuardia}</NombreFichaEnlace></div>
                      <div style={{ fontSize: '0.72rem', color: '#718096' }}>{cedulaMostrable(g.cedula) ? `Cédula: ${cedulaMostrable(g.cedula)}` : 'Sin cédula'}</div>
                      {enOtrosPuestos.some((x) => x.cedula === g.cedula) && (
                        <div style={{ fontSize: '0.72rem', color: '#975a16', fontWeight: 600 }}>También está en {enOtrosPuestos.filter((x) => x.cedula === g.cedula).map((x) => `«${x.puesto}»`).join(' y ')}</div>
                      )}
                    </div>
                    <div className="acciones-iconos">
                      <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Quitar guardia" aria-label="Quitar guardia" onClick={() => setConfirmandoQuitar(g.id)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={cerrar}>{cambioGuardias ? 'Cerrar' : 'Cancelar'}</button>
          <button type="submit" form="puesto-form" className="auth-btn" disabled={saving}>
            {saving ? 'Guardando...' : current ? 'Guardar Cambios' : 'Crear Puesto'}
          </button>
        </div>
      </div>
    </div>
      {dialogoDescartar}
      {verRequerido && current && <DotacionContratoModal contratoId={contratoId} puestoInicial={current.id} onClose={() => setVerRequerido(false)} />}

      {fichaClave && <PersonaFichaModal clave={fichaClave} onClose={() => setFichaClave(null)} />}

      {confirmandoQuitar != null && (
        <ConfirmDialog
          title="Quitar guardia"
          message="¿Quitar a este guardia del puesto?"
          confirmLabel="Quitar"
          danger
          onConfirm={confirmarQuitarGuardia}
          onCancel={() => setConfirmandoQuitar(null)}
        />
      )}
    </>
  );
}
