import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import FormModal from '../common/FormModal';
import ConfirmDialog from '../common/ConfirmDialog';
import BuscadorSelect from '../common/BuscadorSelect';
import BitacoraCuenta from './BitacoraCuenta';
import EquiposEditor from './EquiposEditor';
import ServiciosContratados from './ServiciosContratados';
import { getClientesDirectorio, getContratosCliente, guardarCuenta } from '../../services/central.service';
import { mensajeDeError } from '../custodias/ClienteSelect';
import { DIAS_SEMANA, enlaceCamaraValido } from '../../utils/central';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { Contacto, ContratoCuenta, CuentaCentral, CuentaDatos, EstadoCuenta, Zona } from '../../types/central';
import '../../styles/central.css';
import '../../styles/central-cuentas.css';

/** Duraciones rápidas de una prueba, en horas. */
const DURACIONES = [{ horas: 1, texto: '1 hora' }, { horas: 4, texto: '4 horas' }, { horas: 24, texto: '24 horas' }, { horas: 168, texto: '7 días' }];
/** El campo de fecha y hora se lee como hora de Ecuador, esté donde esté la computadora. */
const instanteEC = (t: string) => Date.parse(`${t}:00-05:00`);

const VACIA: CuentaDatos = {
  numero: '', nombre: '', direccion: '', lat: null, lng: null, palabraClave: '', notas: '', estado: 'ACTIVA',
  horaApertura: '', horaCierre: '', dias: [1, 2, 3, 4, 5], toleranciaMin: 15, pruebaCadaHoras: null,
  zonas: [], contactos: [], usuariosPanel: [], equipos: [], salesClientId: null, pruebaHasta: null,
};

const aDatos = (c: CuentaCentral): CuentaDatos => ({
  numero: c.numero, nombre: c.nombre, direccion: c.direccion ?? '', lat: c.lat, lng: c.lng, palabraClave: c.palabraClave ?? '',
  notas: c.notas ?? '', estado: c.estado, horaApertura: c.horaApertura ?? '', horaCierre: c.horaCierre ?? '', dias: c.dias,
  toleranciaMin: c.toleranciaMin, pruebaCadaHoras: c.pruebaCadaHoras, zonas: c.zonas, contactos: c.contactos,
  usuariosPanel: c.usuariosPanel, equipos: c.equipos, salesClientId: c.salesClientId, pruebaHasta: c.pruebaHasta,
});

/** Filas «número + nombre» (zonas y usuarios del panel), con los nombres de columna una sola vez (UX §30). */
function Filas({ titulo, ejemplo, filas, onCambio, soloLectura }: {
  titulo: string;
  ejemplo: string;
  filas: Zona[];
  onCambio: (f: Zona[]) => void;
  soloLectura: boolean;
}) {
  const cambiar = (i: number, parte: Partial<Zona>) => onCambio(filas.map((f, j) => (j === i ? { ...f, ...parte } : f)));
  return (
    <fieldset className="central-bloque central-fieldset" disabled={soloLectura}>
      <h4>{titulo}</h4>
      {filas.length > 0 && <div className="central-filas central-filas--2 central-filas-cab"><span>N.º</span><span>Nombre</span><span /></div>}
      {filas.map((f, i) => (
        <div key={i} className="central-filas central-filas--2 form-group">
          <input value={f.numero} onChange={(e) => cambiar(i, { numero: e.target.value })} aria-label={`Número, fila ${i + 1}`} placeholder="Ej: 001" maxLength={10} />
          <input value={f.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} aria-label={`Nombre, fila ${i + 1}`} placeholder={ejemplo} maxLength={80} />
          <button type="button" className="btn-secondary icon-btn" onClick={() => onCambio(filas.filter((_, j) => j !== i))} title="Quitar" aria-label="Quitar fila">
            <Trash2 size={14} color="#c53030" />
          </button>
        </div>
      ))}
      {filas.length === 0 && <p className="central-vacio">Ninguno todavía.</p>}
      {!soloLectura && (
        <button type="button" className="btn-secondary central-agregar" onClick={() => onCambio([...filas, { numero: '', nombre: '' }])}>
          <Plus size={14} /> Agregar
        </button>
      )}
    </fieldset>
  );
}

export default function CuentaFormModal({ cuenta, soloLectura, onClose, onGuardada }: {
  cuenta: CuentaCentral | null;
  soloLectura: boolean;
  onClose: () => void;
  onGuardada: () => void;
}) {
  const [f, setF] = useState<CuentaDatos>(cuenta ? aDatos(cuenta) : VACIA);
  const [lat, setLat] = useState(cuenta?.lat?.toString() ?? '');
  const [lng, setLng] = useState(cuenta?.lng?.toString() ?? '');
  const [clientes, setClientes] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Se escriben como texto para poder avisar de un valor inválido en vez de corregirlo en silencio.
  const [tolerancia, setTolerancia] = useState(String(cuenta?.toleranciaMin ?? VACIA.toleranciaMin));
  const [pruebaCada, setPruebaCada] = useState(cuenta?.pruebaCadaHoras?.toString() ?? '');

  useEffect(() => { getClientesDirectorio().then(setClientes).catch((e) => console.error(e)); }, []);

  const clienteId = f.salesClientId;
  const [contratos, setContratos] = useState<{ cliente: number; lista: ContratoCuenta[] } | null>(null);
  const [errorContratos, setErrorContratos] = useState(false);
  useEffect(() => {
    if (!clienteId) return;
    let vigente = true;
    getContratosCliente(clienteId)
      .then((lista) => { if (vigente) { setContratos({ cliente: clienteId, lista }); setErrorContratos(false); } })
      .catch((e) => { console.error(e); if (vigente) setErrorContratos(true); });
    return () => { vigente = false; };
  }, [clienteId]);

  const [abiertaEn] = useState(() => Date.now());
  // '' = dejar la prueba como está; un número de horas o 'fecha'.
  const [duracion, setDuracion] = useState('');
  const [finFecha, setFinFecha] = useState('');
  const seguiaEnPrueba = cuenta?.estado === 'PRUEBA' && (!cuenta.pruebaHasta || Date.parse(cuenta.pruebaHasta) > abiertaEn);
  const finActual = seguiaEnPrueba && cuenta?.pruebaHasta ? `Hasta ${fechaHoraEC(cuenta.pruebaHasta)}` : 'Sin fecha de fin';
  const finElegido = (): string | null => {
    if (duracion === 'fecha') return new Date(instanteEC(finFecha)).toISOString();
    if (duracion) return new Date(Date.now() + Number(duracion) * 3_600_000).toISOString();
    return seguiaEnPrueba ? (cuenta?.pruebaHasta ?? null) : null;
  };

  const entre = (t: string, min: number, max: number) => /^\s*\d+\s*$/.test(t) && Number(t) >= min && Number(t) <= max;
  const errorTolerancia = entre(tolerancia, 0, 240) ? '' : 'Un número de 0 a 240.';
  const errorPrueba = !pruebaCada.trim() || entre(pruebaCada, 1, 720) ? '' : 'De 1 a 720, o vacío.';

  const actual = JSON.stringify([f, lat, lng, tolerancia, pruebaCada, duracion, finFecha]);
  const [inicial] = useState(actual);
  const [confirmando, setConfirmando] = useState(false);
  const confirmacion = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!confirmando) return;
    const antes = document.activeElement as HTMLElement | null;
    // El foco va a «Seguir editando»: así Enter no guarda ni descarta por accidente.
    confirmacion.current?.querySelector('button')?.focus();
    return () => antes?.focus();
  }, [confirmando]);
  /** Escape, la X, Cancelar y el fondo: con cambios sin guardar primero se pregunta. */
  const pedirCierre = () => {
    if (confirmando) setConfirmando(false);
    else if (!soloLectura && actual !== inicial) setConfirmando(true);
    else onClose();
  };

  const set = <K extends keyof CuentaDatos>(k: K, v: CuentaDatos[K]) => setF((p) => ({ ...p, [k]: v }));
  const numeroDe = (t: string) => (t.trim() === '' ? null : Number(t.trim().replace(',', '.')));
  const coordMala = (t: string, max: number) => t.trim() !== '' && !(Math.abs(numeroDe(t) ?? NaN) <= max);

  const faltan = [
    ...(!f.numero.trim() ? [{ id: 'cc-numero', etiqueta: 'Número' }] : []),
    ...(!f.nombre.trim() ? [{ id: 'cc-nombre', etiqueta: 'Nombre' }] : []),
    ...(f.estado === 'PRUEBA' && !duracion && !seguiaEnPrueba ? [{ id: 'cc-fin', etiqueta: 'Hasta cuándo queda en prueba' }] : []),
    ...(f.estado === 'PRUEBA' && duracion === 'fecha' && !(instanteEC(finFecha) > abiertaEn) ? [{ id: 'cc-fin-fecha', etiqueta: 'Fecha y hora de fin', tipo: 'revisar' as const }] : []),
    ...(errorTolerancia ? [{ id: 'cc-tol', etiqueta: 'Tolerancia', tipo: 'revisar' as const }] : []),
    ...(errorPrueba ? [{ id: 'cc-prueba', etiqueta: 'Prueba cada', tipo: 'revisar' as const }] : []),
    ...(coordMala(lat, 90) || (!lat.trim() && lng.trim()) ? [{ id: 'cc-lat', etiqueta: 'Latitud', tipo: 'revisar' as const }] : []),
    ...(coordMala(lng, 180) || (!lng.trim() && lat.trim()) ? [{ id: 'cc-lng', etiqueta: 'Longitud', tipo: 'revisar' as const }] : []),
    ...(f.contactos.some((c) => !c.nombre.trim() || !c.telefono.trim()) ? [{ id: 'cc-contactos', etiqueta: 'Nombre y teléfono de cada contacto' }] : []),
    ...([...f.zonas, ...f.usuariosPanel].some((z) => !z.numero.trim() || !z.nombre.trim()) ? [{ id: 'cc-filas', etiqueta: 'Filas de zonas o usuarios' }] : []),
    ...(f.equipos.some((e) => !enlaceCamaraValido(e.enlace)) ? [{ id: 'cc-equipos', etiqueta: 'Enlace de cámara', tipo: 'revisar' as const }] : []),
  ];

  const mover = (i: number, d: number) => {
    const c = [...f.contactos];
    [c[i], c[i + d]] = [c[i + d], c[i]];
    set('contactos', c);
  };
  const cambiarContacto = (i: number, parte: Partial<Contacto>) => set('contactos', f.contactos.map((c, j) => (j === i ? { ...c, ...parte } : c)));

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      await guardarCuenta({
        ...f,
        equipos: f.equipos.map((e) => ({
          tipo: e.tipo, estado: e.estado, marca: e.marca?.trim() || undefined, ubicacion: e.ubicacion?.trim() || undefined,
          zona: e.zona || undefined, enlace: e.enlace?.trim() || undefined,
        })),
        toleranciaMin: Number(tolerancia),
        pruebaCadaHoras: pruebaCada.trim() ? Number(pruebaCada) : null,
        lat: numeroDe(lat),
        lng: numeroDe(lng),
        horaApertura: f.horaApertura || null,
        horaCierre: f.horaCierre || null,
        pruebaHasta: f.estado === 'PRUEBA' ? finElegido() : null,
      }, cuenta?.id);
      onGuardada();
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo guardar la cuenta. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
    <FormModal title={cuenta ? `Cuenta ${cuenta.numero}` : 'Nueva cuenta'} onClose={pedirCierre} onSubmit={guardar} saving={guardando}
      error={error} faltan={soloLectura ? [] : faltan} tamano="xl" alineado soloLectura={soloLectura}>
      <fieldset className="central-bloque central-fieldset" disabled={soloLectura}>
        <h4>Datos de la cuenta</h4>
        <div className="central-rejilla central-rejilla--3">
          <div className="form-group"><label htmlFor="cc-numero">Número de cuenta *</label>
            <input id="cc-numero" value={f.numero} onChange={(e) => set('numero', e.target.value)} placeholder="Ej: 1024" maxLength={20} /></div>
          <div className="form-group"><label htmlFor="cc-nombre">Nombre *</label>
            <input id="cc-nombre" value={f.nombre} onChange={(e) => set('nombre', e.target.value)} placeholder="Ej: Farmacia Central" maxLength={120} /></div>
          <div className="form-group"><label htmlFor="cc-estado">Estado</label>
            <select id="cc-estado" value={f.estado} onChange={(e) => set('estado', e.target.value as EstadoCuenta)}>
              <option value="ACTIVA">Activa</option>
              <option value="PRUEBA">En prueba (no suena)</option>
              <option value="BAJA">De baja (no suena)</option>
            </select></div>
        </div>
        {f.estado === 'PRUEBA' && (
          <div className="central-rejilla central-rejilla--3">
            <div className="form-group"><label htmlFor="cc-fin">En prueba hasta{seguiaEnPrueba ? '' : ' *'}</label>
              {soloLectura
                ? <p className="campo-lectura" id="cc-fin">{finActual}</p>
                : (
                  <select id="cc-fin" value={duracion} onChange={(e) => setDuracion(e.target.value)}>
                    <option value="">{seguiaEnPrueba ? `Como está: ${finActual.toLowerCase()}` : 'Elige cuánto dura'}</option>
                    {DURACIONES.map((d) => <option key={d.horas} value={d.horas}>{d.texto}</option>)}
                    <option value="fecha">Fecha y hora…</option>
                  </select>
                )}
            </div>
            {!soloLectura && duracion === 'fecha' && (
              <div className="form-group"><label htmlFor="cc-fin-fecha">Fecha y hora de fin (Ecuador) *</label>
                <input id="cc-fin-fecha" type="datetime-local" value={finFecha} onChange={(e) => setFinFecha(e.target.value)} /></div>
            )}
          </div>
        )}
        <div className="form-group"><label id="cc-cliente-etiqueta" htmlFor={soloLectura ? undefined : 'cc-cliente'}>Cliente del Directorio</label>
          {soloLectura
            ? <p className="campo-lectura" aria-labelledby="cc-cliente-etiqueta">{cuenta?.clienteNombre ?? 'Sin enlazar'}</p>
            : <BuscadorSelect id="cc-cliente" value={f.salesClientId ?? ''} options={clientes.map((c) => ({ value: c.id, label: c.name }))}
                onChange={(v) => set('salesClientId', v === '' ? null : Number(v))} vacio="Sin enlazar" placeholder="Ej: Farmacia" sinOpciones="No hay clientes en el Directorio." />}
        </div>
        <div className="central-rejilla central-rejilla--direccion">
          <div className="form-group"><label htmlFor="cc-direccion">Dirección</label>
            <input id="cc-direccion" value={f.direccion ?? ''} onChange={(e) => set('direccion', e.target.value)} placeholder="Ej: Av. Principal 123 y Calle 4" maxLength={200} /></div>
          <div className="form-group"><label htmlFor="cc-lat">Latitud</label>
            <input id="cc-lat" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="Ej: -2.1700" inputMode="decimal" /></div>
          <div className="form-group"><label htmlFor="cc-lng">Longitud</label>
            <input id="cc-lng" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="Ej: -79.9000" inputMode="decimal" /></div>
        </div>
        <div className="central-rejilla central-rejilla--clave">
          <div className="form-group"><label htmlFor="cc-clave">Palabra clave</label>
            <input id="cc-clave" value={f.palabraClave ?? ''} onChange={(e) => set('palabraClave', e.target.value)} placeholder="Ej: girasol" maxLength={60} /></div>
          <div className="form-group"><label htmlFor="cc-notas">Notas para el operador</label>
            <input id="cc-notas" value={f.notas ?? ''} onChange={(e) => set('notas', e.target.value)} placeholder="Ej: hay un perro en el patio" maxLength={1000} /></div>
        </div>
      </fieldset>

      <fieldset className="central-bloque central-fieldset" disabled={soloLectura}>
        <h4>Horario y señal de prueba</h4>
        <div className="central-rejilla central-rejilla--4">
          <div className="form-group"><label htmlFor="cc-apertura">Hora de apertura</label>
            <input id="cc-apertura" type="time" value={f.horaApertura ?? ''} onChange={(e) => set('horaApertura', e.target.value)} /></div>
          <div className="form-group"><label htmlFor="cc-cierre">Hora de cierre</label>
            <input id="cc-cierre" type="time" value={f.horaCierre ?? ''} onChange={(e) => set('horaCierre', e.target.value)} /></div>
          <div className="form-group"><label htmlFor="cc-tol">Tolerancia (min)</label>
            <input id="cc-tol" inputMode="numeric" value={tolerancia} onChange={(e) => setTolerancia(e.target.value)}
              aria-invalid={!!errorTolerancia} aria-describedby={errorTolerancia ? 'cc-tol-error' : undefined} />
            {errorTolerancia && <small id="cc-tol-error" className="central-rojo" role="alert">{errorTolerancia}</small>}</div>
          <div className="form-group"><label htmlFor="cc-prueba" title="Cada cuántas horas debe llegar la señal de prueba">Prueba cada (horas)</label>
            <input id="cc-prueba" inputMode="numeric" value={pruebaCada} placeholder="Ej: 24" onChange={(e) => setPruebaCada(e.target.value)}
              aria-invalid={!!errorPrueba} aria-describedby={errorPrueba ? 'cc-prueba-error' : undefined} />
            {errorPrueba && <small id="cc-prueba-error" className="central-rojo" role="alert">{errorPrueba}</small>}</div>
        </div>
        <div className="central-dias" role="group" aria-label="Días con horario">
          {DIAS_SEMANA.map((d, i) => (
            <label key={d} className="central-casilla">
              <input type="checkbox" checked={f.dias.includes(i)} onChange={(e) => set('dias', e.target.checked ? [...f.dias, i] : f.dias.filter((x) => x !== i))} /> {d}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="central-bloque central-fieldset" disabled={soloLectura} id="cc-contactos">
        <h4>Contactos, en orden de llamada</h4>
        {f.contactos.length > 0 && <div className="central-filas central-filas--contacto central-filas-cab"><span>Orden</span><span>Nombre</span><span>Teléfono</span><span>Relación</span><span /></div>}
        {f.contactos.map((c, i) => (
          <div key={i} className="central-filas central-filas--contacto form-group">
            <span className="central-orden-botones">
              <strong>{i + 1}</strong>
              <button type="button" className="btn-secondary icon-btn" disabled={i === 0} onClick={() => mover(i, -1)} title="Subir" aria-label="Subir en el orden"><ArrowUp size={13} /></button>
              <button type="button" className="btn-secondary icon-btn" disabled={i === f.contactos.length - 1} onClick={() => mover(i, 1)} title="Bajar" aria-label="Bajar en el orden"><ArrowDown size={13} /></button>
            </span>
            <div className="central-celda"><span>Nombre</span>
              <input value={c.nombre} onChange={(e) => cambiarContacto(i, { nombre: e.target.value })} aria-label={`Nombre del contacto ${i + 1}`} placeholder="Ej: María Pérez" maxLength={100} /></div>
            <div className="central-celda"><span>Teléfono</span>
              <input value={c.telefono} onChange={(e) => cambiarContacto(i, { telefono: e.target.value })} aria-label={`Teléfono del contacto ${i + 1}`} placeholder="Ej: 0991234567" maxLength={30} /></div>
            <div className="central-celda"><span>Relación</span>
              <input value={c.relacion ?? ''} onChange={(e) => cambiarContacto(i, { relacion: e.target.value })} aria-label={`Relación del contacto ${i + 1}`} placeholder="Ej: Propietario" maxLength={60} /></div>
            <button type="button" className="btn-secondary icon-btn" onClick={() => set('contactos', f.contactos.filter((_, j) => j !== i))} title="Quitar" aria-label="Quitar contacto">
              <Trash2 size={14} color="#c53030" />
            </button>
          </div>
        ))}
        {f.contactos.length === 0 && <p className="central-vacio">Sin contactos: el operador no tendrá a quién llamar.</p>}
        {!soloLectura && (
          <button type="button" className="btn-secondary central-agregar" onClick={() => set('contactos', [...f.contactos, { nombre: '', telefono: '', relacion: '' }])}>
            <Plus size={14} /> Agregar contacto
          </button>
        )}
      </fieldset>

      <section className="central-bloque central-fieldset">
        <h4>Servicios contratados</h4>
        {clienteId && contratos?.cliente !== clienteId
          ? <p className="central-vacio">{errorContratos ? 'No se pudieron cargar los servicios.' : 'Cargando...'}</p>
          : <ServiciosContratados contratos={clienteId ? contratos?.lista ?? [] : []} conCliente={!!clienteId} />}
        <p className="central-nota">Se leen de Ventas → Contratos y son de todo el cliente, no solo de esta cuenta.</p>
      </section>

      <EquiposEditor equipos={f.equipos} zonas={f.zonas} onCambio={(v) => set('equipos', v)} soloLectura={soloLectura} />

      <div className="central-rejilla central-rejilla--2" id="cc-filas">
        <Filas titulo="Zonas" ejemplo="Ej: Puerta principal" filas={f.zonas} onCambio={(v) => set('zonas', v)} soloLectura={soloLectura} />
        <Filas titulo="Usuarios del panel" ejemplo="Ej: Encargado" filas={f.usuariosPanel} onCambio={(v) => set('usuariosPanel', v)} soloLectura={soloLectura} />
      </div>

      {cuenta && <BitacoraCuenta cuentaId={cuenta.id} />}
    </FormModal>
    {confirmando && (
      <div ref={confirmacion} role="alertdialog" aria-modal="true" aria-label="¿Salir sin guardar?">
        <ConfirmDialog title="¿Salir sin guardar?" message="Los cambios de esta cuenta se perderán."
          confirmLabel="Descartar cambios" cancelLabel="Seguir editando" danger onConfirm={onClose} onCancel={() => setConfirmando(false)} />
      </div>
    )}
    </>
  );
}
