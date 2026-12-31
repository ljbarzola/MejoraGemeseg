import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import FormModal from '../../components/common/FormModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import SoloAdminDialog from '../../components/common/SoloAdminDialog';
import SelectorEtiquetas from '../../components/common/SelectorEtiquetas';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import { Prioridad } from '../../components/central/Etiquetas';
import AvisoSoloLectura from './SoloLectura';
import { borrarCatalogo, borrarCodigo, getConfigCentral, guardarCatalogo, guardarCodigo, guardarTiempos } from '../../services/central.service';
import { mensajeDeError } from '../../components/custodias/ClienteSelect';
import { getUsers } from '../../services/user.service';
import { usePermisosCentral } from '../../hooks/usePermisosCentral';
import { ETIQUETA_CATALOGO, ETIQUETA_FUNCION, ETIQUETA_PRIORIDAD, PRIORIDADES } from '../../utils/central';
import type { CodigoCentral, ConfigCentral, FuncionCodigo, ItemCatalogo, TipoCatalogo } from '../../types/central';

const siNo = (v: boolean) => (v ? 'Sí' : 'No');
const TIPOS: TipoCatalogo[] = ['RESOLUCION', 'CATEGORIA', 'RESULTADO_LLAMADA'];
const EJEMPLO_ITEM: Record<TipoCatalogo, string> = {
  RESOLUCION: 'Ej: Falsa alarma', CATEGORIA: 'Ej: Error del usuario', RESULTADO_LLAMADA: 'Ej: No contesta',
};

function CodigoModal({ codigo, onClose, onGuardado }: { codigo: CodigoCentral | null; onClose: () => void; onGuardado: () => void }) {
  const [f, setF] = useState<Omit<CodigoCentral, 'id'>>(codigo ?? { codigo: '', nombre: '', funcion: 'NORMAL', prioridad: 3, suena: false, requiereAtencion: true });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const faltan = [
    ...(!f.codigo.trim() ? [{ id: 'co-codigo', etiqueta: 'Código' }] : []),
    ...(!f.nombre.trim() ? [{ id: 'co-nombre', etiqueta: 'Nombre' }] : []),
  ];

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      const { codigo: c, nombre, funcion, prioridad, suena, requiereAtencion } = f;
      await guardarCodigo({ codigo: c, nombre, funcion, prioridad, suena, requiereAtencion }, codigo?.id);
      onGuardado();
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo guardar el código.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title={codigo ? 'Editar código' : 'Nuevo código'} onClose={onClose} onSubmit={guardar} saving={guardando} error={error} faltan={faltan} alineado>
      <div className="central-rejilla central-rejilla--codigo">
        <div className="form-group"><label htmlFor="co-codigo">Código *</label>
          <input id="co-codigo" value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value.toUpperCase() })} placeholder="Ej: ROB" maxLength={20} /></div>
        <div className="form-group"><label htmlFor="co-nombre">Nombre *</label>
          <input id="co-nombre" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} placeholder="Ej: Robo" maxLength={80} /></div>
      </div>
      <div className="central-rejilla central-rejilla--2">
        <div className="form-group"><label htmlFor="co-funcion">Qué es</label>
          <select id="co-funcion" value={f.funcion} onChange={(e) => {
            const funcion = e.target.value as FuncionCodigo;
            setF({ ...f, funcion, ...(funcion === 'NORMAL' ? {} : { requiereAtencion: false, suena: false }) });
          }}>
            {Object.entries(ETIQUETA_FUNCION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>
        <div className="form-group"><label htmlFor="co-prioridad">Prioridad</label>
          <select id="co-prioridad" value={f.prioridad} onChange={(e) => setF({ ...f, prioridad: Number(e.target.value) })}>
            {PRIORIDADES.map((p) => <option key={p} value={p}>{ETIQUETA_PRIORIDAD[p]}</option>)}
          </select></div>
      </div>
      <label className="central-casilla">
        <input type="checkbox" checked={f.requiereAtencion} onChange={(e) => setF({ ...f, requiereAtencion: e.target.checked, suena: e.target.checked && f.suena })} />
        Requiere atención (entra a la bandeja)
      </label>
      <label className="central-casilla">
        <input type="checkbox" checked={f.suena} disabled={!f.requiereAtencion} onChange={(e) => setF({ ...f, suena: e.target.checked })} />
        Hace sonar la sirena
      </label>
    </FormModal>
  );
}

function ItemModal({ tipo, item, onClose, onGuardado }: { tipo: TipoCatalogo; item: ItemCatalogo | null; onClose: () => void; onGuardado: () => void }) {
  const [nombre, setNombre] = useState(item?.nombre ?? '');
  const [activo, setActivo] = useState(item?.activo ?? true);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      await guardarCatalogo({ tipo, nombre, activo }, item?.id);
      onGuardado();
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo guardar.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title={`${item ? 'Editar' : 'Agregar'} · ${ETIQUETA_CATALOGO[tipo]}`} onClose={onClose} onSubmit={guardar} saving={guardando}
      error={error} faltan={nombre.trim() ? [] : [{ id: 'it-nombre', etiqueta: 'Nombre' }]}>
      <div className="form-group"><label htmlFor="it-nombre">Nombre *</label>
        <input id="it-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={EJEMPLO_ITEM[tipo]} maxLength={80} /></div>
      <label className="central-casilla"><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Se puede elegir</label>
    </FormModal>
  );
}

function Tiempos({ config, puedeEscribir, esAdmin, onSinPermiso, onGuardado }: { config: ConfigCentral; puedeEscribir: boolean; esAdmin: boolean; onSinPermiso: () => void; onGuardado: () => void }) {
  const [demorado, setDemorado] = useState(String(config.minutosDemorado));
  const [aviso, setAviso] = useState(String(config.minutosAvisoSupervisor));
  const [supervisores, setSupervisores] = useState<number[]>(config.supervisores);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Dos personas pueden llamarse igual: a esas se les añade el correo, y se elige siempre por id.
  const repetidos = new Set(config.usuarios.map((u) => u.fullName).filter((n, i, todos) => todos.indexOf(n) !== i));
  const hayRepetidos = repetidos.size > 0;
  const [correos, setCorreos] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    if (!hayRepetidos) return;
    getUsers().then((us) => setCorreos(new Map(us.map((u) => [u.id, u.email])))).catch((e) => console.error(e));
  }, [hayRepetidos]);
  const nombre = (id: number) => {
    const u = config.usuarios.find((x) => x.id === id);
    if (!u) return `Usuario ${id}`;
    return repetidos.has(u.fullName) ? `${u.fullName} (${correos.get(id) ?? `usuario ${id}`})` : u.fullName;
  };
  const valido = (t: string) => Number.isInteger(Number(t)) && Number(t) >= 1 && Number(t) <= 1440;

  async function guardar() {
    if (!puedeEscribir) return onSinPermiso();
    setError('');
    setOk('');
    if (!valido(demorado) || !valido(aviso)) return setError('Los minutos van de 1 a 1440, sin decimales.');
    setGuardando(true);
    try {
      await guardarTiempos({ minutosDemorado: Number(demorado), minutosAvisoSupervisor: Number(aviso), supervisores });
      setOk('Guardado.');
      onGuardado();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo guardar.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="admin-section central-tiempos">
      <ErrorBanner mensaje={error} />
      <div className="central-rejilla central-rejilla--2">
        <div className="form-group"><label htmlFor="ti-demorado">Demorado después de (min)</label>
          <input id="ti-demorado" type="number" disabled={!puedeEscribir} min={1} max={1440} value={demorado} onChange={(e) => setDemorado(e.target.value)} />
          <small className="central-nota">Evento sin cerrar que lleva más de este tiempo.</small></div>
        <div className="form-group"><label htmlFor="ti-aviso">Avisar al supervisor a los (min)</label>
          <input id="ti-aviso" type="number" disabled={!puedeEscribir} min={1} max={1440} value={aviso} onChange={(e) => setAviso(e.target.value)} />
          <small className="central-nota">Si nadie lo ha tomado: notificación en la app.</small></div>
      </div>
      <div className="form-group" role="group" aria-labelledby="ti-supervisores">
        <label id="ti-supervisores">Supervisores</label>
        {esAdmin ? <SelectorEtiquetas value={supervisores.map(nombre)} options={config.usuarios.map((u) => nombre(u.id))}
          onAdd={(n) => { const u = config.usuarios.find((x) => nombre(x.id) === n); if (u) setSupervisores([...supervisores, u.id]); }}
          onRemove={(n) => setSupervisores(supervisores.filter((id) => nombre(id) !== n))}
          placeholder="Ej: Ana" vacio="Sin elegir: se avisa a los administradores y gerentes que ven la Central." />
          : <p className="campo-lectura">{supervisores.map(nombre).join(', ') || 'Ninguno elegido'}</p>}
        <small className="central-nota">Reciben el aviso y pueden cambiar cuentas, equipos y configuración. Esta lista solo la cambia un administrador.</small>
      </div>
      <p className="central-nota">El aviso se calcula cuando alguien de la Central tiene la app abierta: con todas cerradas no se envía.</p>
      <div className="central-guardar">
        {ok && <span className="central-ok" role="status">{ok}</span>}
        <button type="button" className="auth-btn" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </div>
  );
}

export default function ConfiguracionPage() {
  const { puedeConfigurar: puedeEscribir, esAdmin } = usePermisosCentral();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'listas' ? 'listas' : params.get('tab') === 'tiempos' ? 'tiempos' : 'codigos';
  const [config, setConfig] = useState<ConfigCentral | null>(null);
  const [error, setError] = useState('');
  const [codigo, setCodigo] = useState<CodigoCentral | null | undefined>(undefined);
  const [item, setItem] = useState<{ tipo: TipoCatalogo; item: ItemCatalogo | null } | null>(null);
  const [borrar, setBorrar] = useState<{ nombre: string; hacer: () => Promise<unknown> } | null>(null);
  const [sinPermiso, setSinPermiso] = useState(false);

  const cargar = useCallback(() => {
    getConfigCentral().then((c) => { setConfig(c); setError(''); }).catch((e) => { console.error(e); setError('No se pudo cargar la configuración.'); });
  }, []);
  useEffect(cargar, [cargar]);

  const intentar = (f: () => void) => (puedeEscribir ? f() : setSinPermiso(true));

  async function confirmarBorrado() {
    if (!borrar) return;
    try {
      await borrar.hacer();
      setBorrar(null);
      cargar();
    } catch (e) {
      console.error(e);
      setBorrar(null);
      setError(mensajeDeError(e, 'No se pudo eliminar.'));
    }
  }

  const botones = (editar: () => void, eliminar: () => void, nombre: string) => (
    <div className="acciones-iconos">
      <button type="button" className="btn-secondary icon-btn" onClick={() => intentar(editar)} title="Editar" aria-label={`Editar ${nombre}`}><Pencil size={15} /></button>
      <button type="button" className="btn-secondary icon-btn" onClick={() => intentar(eliminar)} title="Eliminar" aria-label={`Eliminar ${nombre}`}><Trash2 size={15} color="#c53030" /></button>
    </div>
  );

  const colCodigos: ColumnaCentral<CodigoCentral>[] = [
    { key: 'codigo', label: 'Código', ancho: 110, filtro: { tipo: 'texto', getValue: (c) => c.codigo }, render: (c) => <strong>{c.codigo}</strong> },
    { key: 'nombre', label: 'Nombre', ancho: 280, filtro: { tipo: 'texto', getValue: (c) => c.nombre }, render: (c) => c.nombre },
    { key: 'funcion', label: 'Qué es', ancho: 160, filtro: { tipo: 'valores', getValues: (c) => ETIQUETA_FUNCION[c.funcion] }, render: (c) => ETIQUETA_FUNCION[c.funcion] },
    {
      key: 'prioridad', label: 'Prioridad', ancho: 120,
      filtro: { tipo: 'valores', orden: ['1', '2', '3', '4'], getValues: (c) => ({ valor: String(c.prioridad), etiqueta: ETIQUETA_PRIORIDAD[c.prioridad] }) },
      render: (c) => <Prioridad valor={c.prioridad} />,
    },
    { key: 'suena', label: 'Suena', ancho: 100, filtro: { tipo: 'valores', getValues: (c) => siNo(c.suena) }, render: (c) => siNo(c.suena) },
    { key: 'atencion', label: 'Requiere atención', ancho: 170, filtro: { tipo: 'valores', getValues: (c) => siNo(c.requiereAtencion) }, render: (c) => siNo(c.requiereAtencion) },
  ];
  const colItems: ColumnaCentral<ItemCatalogo>[] = [
    { key: 'nombre', label: 'Nombre', ancho: 420, filtro: { tipo: 'texto', getValue: (c) => c.nombre }, render: (c) => c.nombre },
    { key: 'activo', label: 'Se puede elegir', ancho: 170, filtro: { tipo: 'valores', getValues: (c) => siNo(c.activo) }, render: (c) => siNo(c.activo) },
  ];

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Configuración" description="Los códigos, las listas y los tiempos de tu empresa." />
      <AvisoSoloLectura configurar />
      <PageTabs label="Secciones de configuración" value={tab} onChange={(t) => setParams({ tab: t })}
        tabs={[{ key: 'codigos', label: 'Códigos de alarma' }, { key: 'listas', label: 'Listas' }, { key: 'tiempos', label: 'Tiempos y supervisores' }]} />
      <ErrorBanner mensaje={error} />
      {!config ? !error && <div className="loading-state">Cargando...</div> : tab === 'codigos' ? (
        <>
          <div className="central-cab-bloque">
            <p>Lo que manda cada equipo. Un código que no esté aquí nunca se descarta: entra a la bandeja como desconocido.</p>
            <button type="button" className="auth-btn" onClick={() => intentar(() => setCodigo(null))}><Plus size={16} /> Nuevo código</button>
          </div>
          <TablaCentral clave="central-codigos" filas={config.codigos} columnas={colCodigos} idFila={(c) => c.id}
            anchoAcciones="col-acciones--dos" buscar={(c) => `${c.codigo} ${c.nombre}`} ejemploBusqueda="Ej: ROB o Robo" vacio="Todavía no hay códigos."
            acciones={(c) => botones(() => setCodigo(c), () => setBorrar({ nombre: `el código ${c.codigo}`, hacer: () => borrarCodigo(c.id) }), c.codigo)} />
        </>
      ) : tab === 'listas' ? (
        TIPOS.map((tipo) => (
          <section key={tipo} className="central-lista">
            <div className="central-cab-bloque">
              <h3>{ETIQUETA_CATALOGO[tipo]}</h3>
              <button type="button" className="btn-secondary" onClick={() => intentar(() => setItem({ tipo, item: null }))}><Plus size={15} /> Agregar</button>
            </div>
            <TablaCentral clave={`central-lista-${tipo.toLowerCase().replace(/_/g, '-')}`} filas={config.catalogos.filter((c) => c.tipo === tipo)} columnas={colItems}
              idFila={(c) => c.id} anchoAcciones="col-acciones--dos" buscar={(c) => c.nombre} ejemploBusqueda={EJEMPLO_ITEM[tipo]} vacio="La lista está vacía."
              acciones={(c) => botones(() => setItem({ tipo, item: c }), () => setBorrar({ nombre: `«${c.nombre}»`, hacer: () => borrarCatalogo(c.id) }), c.nombre)} />
          </section>
        ))
      ) : (
        <Tiempos config={config} puedeEscribir={puedeEscribir} esAdmin={esAdmin} onSinPermiso={() => setSinPermiso(true)} onGuardado={cargar} />
      )}

      {codigo !== undefined && <CodigoModal codigo={codigo} onClose={() => setCodigo(undefined)} onGuardado={cargar} />}
      {item && <ItemModal tipo={item.tipo} item={item.item} onClose={() => setItem(null)} onGuardado={cargar} />}
      {borrar && (
        <ConfirmDialog title="Eliminar" danger confirmLabel="Eliminar" onCancel={() => setBorrar(null)} onConfirm={confirmarBorrado}
          message={`¿Eliminar ${borrar.nombre}? Los eventos ya registrados no cambian.`} />
      )}
      {sinPermiso && <SoloAdminDialog accion="te nombre supervisor de la Central, o que un supervisor haga el cambio" onClose={() => setSinPermiso(false)} />}
    </div>
  );
}
