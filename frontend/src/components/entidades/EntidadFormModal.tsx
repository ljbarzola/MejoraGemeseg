import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { PROVINCIAS, sectoresDe } from '../../utils/entidadClasificacion';
import { createEntidadPublica, getCamposEntidad, getEntidadesPublicas, updateEntidadPublica } from '../../services/contratacion-publica.service';
import type { CPEntidadCampo, CPEntidadGuardada, CPEntidadPublica } from '../../types/contratacion-publica';
import { mensajeError } from '../../utils/entregasCp';
import { avisoRuc } from '../../utils/validacionDatos';
import { useDescartarCambios } from '../../hooks/useDescartarCambios';

const claveCampo = (id: number) => `campo:${id}`;

/**
 * Ventana para crear (o editar) una entidad: la misma en Contratación Pública, en Operaciones → Entidades y en
 * «+ Nueva entidad» del formulario de contrato. Pide los «Datos adicionales» que la empresa configuró y marca en
 * rojo lo que falta. `onSaved` recibe la entidad guardada (con su id) para que quien llama la deje elegida o recargue.
 */
export default function EntidadFormModal({
  entidad,
  onClose,
  onSaved,
  /** Por encima de otra ventana (por ejemplo, desde «Nuevo contrato»). */
  encima = false,
}: {
  /** null = entidad nueva. */
  entidad: CPEntidadPublica | null;
  onClose: () => void;
  onSaved: (guardada: CPEntidadGuardada) => void;
  encima?: boolean;
}) {
  const [campos, setCampos] = useState<CPEntidadCampo[]>([]);
  const [cargandoCampos, setCargandoCampos] = useState(true);
  const [nombre, setNombre] = useState(entidad?.nombre ?? '');
  const [ruc, setRuc] = useState(entidad?.ruc ?? '');
  const [tipo, setTipo] = useState<'PUBLICA' | 'PRIVADA'>(entidad?.tipo ?? 'PUBLICA');
  const [direccion, setDireccion] = useState(entidad?.direccion ?? '');
  const [sector, setSector] = useState(entidad?.sector ?? '');
  const [provincia, setProvincia] = useState(entidad?.provincia ?? '');
  const [canton, setCanton] = useState(entidad?.canton ?? '');
  const [extra, setExtra] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(entidad?.camposExtra || {}).map(([k, v]) => [k, String(v)])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Errores por campo (clave 'nombre' o 'campo:<id>'): se marcan en rojo (UX §2).
  const [errores, setErrores] = useState<Record<string, string>>({});
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getCamposEntidad()
      .then(setCampos)
      .catch(() => setCampos([]))
      .finally(() => setCargandoCampos(false));
  }, []);

  // Las entidades que ya existen (con archivadas), para avisar «ya existe» mientras se escribe el RUC.
  const [existentes, setExistentes] = useState<CPEntidadPublica[]>([]);
  useEffect(() => {
    getEntidadesPublicas(true).then(setExistentes).catch((err) => { console.error(err); setExistentes([]); });
  }, []);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const activos = campos.filter((c) => c.activo);
  // Mientras escribe: aviso suave si el RUC tiene 13 números pero no cuadra (no bloquea; hay RUC nuevos que no cumplen la regla).
  const rucLimpio = ruc.trim().replace(/[\s\-.]/g, '');
  const rucRepetido = /^\d{13}$/.test(rucLimpio) ? existentes.find((e) => e.id !== entidad?.id && (e.ruc ?? '').replace(/[\s\-.]/g, '') === rucLimpio) : undefined;
  const avisoRucEscrito = /^\d{13}$/.test(ruc.trim().replace(/[\s\-.]/g, '')) ? avisoRuc(ruc) : null;
  // Un RUC ya guardado mal no bloquea el resto de la edición: solo se marca (nada se corrige solo).
  const rucGuardadoMal = !!entidad && !!ruc.trim() && ruc.trim() === (entidad.ruc ?? '').trim() && !/^\d{13}$/.test(rucLimpio);
  const limpiar = (clave: string) =>
    setErrores((prev) => {
      if (!prev[clave]) return prev;
      const copia = { ...prev };
      delete copia[clave];
      return copia;
    });

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    // Se marca exactamente qué falta, se desplaza hasta el primero y se le da el foco.
    const faltantes: Record<string, string> = {};
    if (!nombre.trim()) faltantes.nombre = 'El nombre es obligatorio.';
    // El RUC es opcional, pero si se escribe tiene que ser de 13 números («123» ya no pasa).
    if (ruc.trim() && !rucGuardadoMal && !/^\d{13}$/.test(ruc.trim().replace(/[\s\-.]/g, ''))) faltantes.ruc = 'Un RUC tiene 13 números, sin letras. Revísalo o déjalo en blanco.';
    else if (rucRepetido && rucLimpio !== (entidad?.ruc ?? '').replace(/[\s\-.]/g, '')) faltantes.ruc = `Ya existe la entidad «${rucRepetido.nombre}»${rucRepetido.archivada ? ' (archivada)' : ''} con ese RUC. Búscala en la lista en lugar de crearla otra vez.`;
    for (const c of activos) {
      if (c.obligatorio && !(extra[String(c.id)] ?? '').trim()) faltantes[claveCampo(c.id)] = `«${c.nombre}» es obligatorio.`;
    }
    setErrores(faltantes);
    const primero = Object.keys(faltantes)[0];
    if (primero) {
      const el = document.getElementById(`ent-campo-${primero}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el as HTMLElement | null)?.focus();
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        nombre: nombre.trim(),
        ruc: ruc.trim() || undefined,
        tipo,
        direccion: direccion.trim() || undefined,
        // Vacío viaja como '' para que el servidor lo deje sin dato.
        sector,
        provincia,
        canton: canton.trim(),
        // Un campo vacío viaja como null para que el servidor lo borre.
        camposExtra: Object.fromEntries(activos.map((c) => [String(c.id), (extra[String(c.id)] ?? '').trim() || null])),
      };
      const guardada = entidad ? await updateEntidadPublica(entidad.id, payload) : await createEntidadPublica(payload);
      onSaved(guardada);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la entidad.'));
    } finally {
      setSaving(false);
    }
  };

  // Cancelar, la X y el clic fuera preguntan «¿Descartar?» si ya se escribió algo.
  const { cerrar, dialogo } = useDescartarCambios({ nombre, ruc, tipo, direccion, sector, provincia, canton, extra }, onClose);

  return (
    <>
    <div className="modal-overlay" style={encima ? { zIndex: 1100 } : undefined} onClick={(e) => { e.stopPropagation(); cerrar(); }}>
      <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={entidad ? 'Editar entidad' : 'Nueva entidad'}>
        <div className="modal-header">
          <h3>{entidad ? 'Editar entidad' : 'Nueva entidad'}</h3>
          <button type="button" className="modal-close" onClick={cerrar} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
        <form onSubmit={guardar} noValidate>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            {!entidad && (
              <p data-testid="entidad-nace-inactiva" style={{ margin: '0 0 12px', fontSize: '0.82rem', color: '#4a5568', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px' }}>
                La entidad nueva queda <strong>Inactiva</strong> hasta que tenga un contrato u orden vigente; ahí pasa a <strong>Activa</strong> sola. Al guardarla te decimos dónde quedó.
              </p>
            )}
            <div className="form-group">
              <label>Nombre *</label>
              <input
                id="ent-campo-nombre"
                type="text"
                autoFocus
                className={errores.nombre ? 'input-error' : undefined}
                value={nombre}
                onChange={(e) => { setNombre(e.target.value); limpiar('nombre'); }}
                placeholder="Ej: Municipio de Guayaquil"
              />
              {errores.nombre && <span className="field-error">{errores.nombre}</span>}
            </div>
            <div className="form-group">
              <label>Tipo</label>
              <select
                value={tipo}
                onChange={(e) => {
                  const t = e.target.value as 'PUBLICA' | 'PRIVADA';
                  setTipo(t);
                  // Un sector de pública no vale para una privada (y al revés): se deja sin sector.
                  if (sector && !sectoresDe(t).includes(sector)) setSector('');
                }}
              >
                <option value="PUBLICA">Pública (entidad del Estado)</option>
                <option value="PRIVADA">Privada (cliente privado)</option>
              </select>
            </div>
            <div className="form-group">
              <label>Sector</label>
              <select value={sector} onChange={(e) => setSector(e.target.value)}>
                <option value="">Sin sector</option>
                {sectoresDe(tipo).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Provincia</label>
                <select value={provincia} onChange={(e) => setProvincia(e.target.value)}>
                  <option value="">Sin provincia</option>
                  {PROVINCIAS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label>Cantón</label>
                <input type="text" maxLength={80} value={canton} onChange={(e) => setCanton(e.target.value)} placeholder="Ej: Quito" />
              </div>
            </div>
            <div className="form-group">
              <label>RUC</label>
              <input
                id="ent-campo-ruc"
                type="text"
                inputMode="numeric"
                className={errores.ruc ? 'input-error' : undefined}
                value={ruc}
                onChange={(e) => { setRuc(e.target.value); limpiar('ruc'); }}
                placeholder="Ej: 0960000000001"
              />
              {errores.ruc && <span className="field-error">{errores.ruc}</span>}
              {!errores.ruc && rucGuardadoMal && <span className="field-aviso" style={{ color: '#975a16', fontSize: '0.8rem' }}>Este RUC está guardado con un largo incorrecto ({rucLimpio.length} números en vez de 13). Corrígelo cuando tengas el dato; mientras tanto puedes guardar lo demás.</span>}
              {!errores.ruc && rucRepetido && <span className="field-error" data-testid="ruc-repetido">Ya existe la entidad «{rucRepetido.nombre}»{rucRepetido.archivada ? ' (archivada)' : ''} con ese RUC.</span>}
              {!errores.ruc && !rucRepetido && avisoRucEscrito && <span className="field-aviso" style={{ color: '#975a16', fontSize: '0.8rem' }}>{avisoRucEscrito}</span>}
            </div>
            <div className="form-group">
              <label>Dirección</label>
              <input type="text" value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="Dirección de la entidad" />
            </div>

            {activos.length > 0 && (
              <div style={{ border: '1px solid #dfe3ea', borderRadius: 14, background: '#f8fafc', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontWeight: 800, color: 'var(--azul-oscuro)' }}>Datos adicionales</div>
                {activos.map((c) => {
                  const id = String(c.id);
                  const clave = claveCampo(c.id);
                  const valor = extra[id] ?? '';
                  const cambiar = (v: string) => {
                    setExtra((prev) => ({ ...prev, [id]: v }));
                    limpiar(clave);
                  };
                  const opciones = c.opciones || [];
                  return (
                    <div className="form-group" key={c.id}>
                      <label>{c.nombre}{c.obligatorio ? ' *' : ''}</label>
                      {c.tipo === 'LISTA' ? (
                        <select id={`ent-campo-${clave}`} className={errores[clave] ? 'input-error' : undefined} value={valor} onChange={(e) => cambiar(e.target.value)}>
                          <option value="">— Sin definir —</option>
                          {valor && !opciones.includes(valor) && <option value={valor}>{valor}</option>}
                          {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : (
                        <input
                          id={`ent-campo-${clave}`}
                          className={errores[clave] ? 'input-error' : undefined}
                          type={c.tipo === 'NUMERO' ? 'number' : c.tipo === 'FECHA' ? 'date' : 'text'}
                          step={c.tipo === 'NUMERO' ? 'any' : undefined}
                          value={valor}
                          onChange={(e) => cambiar(e.target.value)}
                        />
                      )}
                      {errores[clave] && <span className="field-error">{errores[clave]}</span>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={cerrar}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving || cargandoCampos}>
              {saving ? 'Guardando...' : entidad ? 'Guardar Cambios' : 'Crear Entidad'}
            </button>
          </div>
        </form>
      </div>
    </div>
    {dialogo}
    </>
  );
}
