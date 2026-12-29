import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp, ClipboardCheck, X } from 'lucide-react';
import './aviso-datos-pendientes.css';
import PersonaFichaModal from '../personal/padron/PersonaFichaModal';
import type { InicialPersona } from '../personal/padron/PersonaPadronModal';
import { mensajeDeError } from '../custodias/ClienteSelect';
import { usePerm } from '../../contexts/PermissionsContext';
import { useToast } from '../../contexts/ToastContext';
import { getDatosPendientes, marcarDatoPendiente, type AreaPendiente, type DatoPendiente } from '../../services/datos-pendientes.service';
import { usePuedeIr } from '../../hooks/usePuedeIr';

/**
 * Aviso de datos pendientes del área (2026-12-16): cosas que SOLO puede completar el área (Operaciones: el puesto de una persona;
 * RRHH: si siguen activas o cuándo salieron; Contratación Pública: datos de una orden). Mismo estilo que el aviso de las horas de
 * los códigos de turno. Cada área ve solo los suyos (el servidor valida el permiso). Desaparece solo cuando el dato queda en la
 * plataforma; también se puede marcar como resuelto a mano. Hasta 3 avisos se listan en la misma franja; con más, la franja
 * resume y «Ver los avisos» abre una ventana con la lista completa agrupada por tipo.
 * Acceso rápido por aviso: la ficha de la persona, «Nueva persona» ya llena con lo del Excel si todavía no está en la plataforma, o
 * la pantalla guardada en el aviso (p. ej. el contrato).
 */
const MAX_EN_LINEA = 3;
const MIN_PARA_BUSCAR = 8;

const GRUPO: Record<string, { titulo: (n: number) => string; corto: string }> = {
  PUESTO_SIN_DEFINIR: { titulo: (n) => `Falta asignar el puesto de ${n} persona${n === 1 ? '' : 's'}`, corto: 'sin puesto' },
  PUESTO_A_CONFIRMAR: { titulo: (n) => `Confirmar el puesto de ${n} persona${n === 1 ? '' : 's'}`, corto: 'puesto por confirmar' },
  PUESTOS_POR_REVISAR: { titulo: (n) => `Revisar los puestos de ${n} contrato${n === 1 ? '' : 's'}`, corto: 'contrato con puestos por revisar' },
  ESTADO_POR_CONFIRMAR: { titulo: (n) => `Confirmar el estado de ${n} persona${n === 1 ? '' : 's'}`, corto: 'estado por confirmar' },
  SALIDA_POR_CONFIRMAR: { titulo: (n) => `Confirmar la salida de ${n} persona${n === 1 ? '' : 's'}`, corto: 'salida por confirmar' },
  ORDEN_REPETIDA: { titulo: (n) => `${n} contrato${n === 1 ? '' : 's'} con número de orden repetido`, corto: 'orden repetida' },
  ORDEN_SIN_FECHAS: { titulo: (n) => `${n} orden${n === 1 ? '' : 'es'} sin fechas reales`, corto: 'orden sin fechas' },
  NOMBRE_DISTINTO: { titulo: (n) => `${n} persona${n === 1 ? '' : 's'} con el nombre por confirmar`, corto: 'nombre por confirmar' },
  FECHA_INGRESO_DISTINTA: { titulo: (n) => `${n} persona${n === 1 ? '' : 's'} con la fecha de ingreso por confirmar`, corto: 'fecha de ingreso por confirmar' },
  ESTADO_DISTINTO: { titulo: (n) => `${n} persona${n === 1 ? '' : 's'} con el estado por confirmar`, corto: 'estado por confirmar' },
  POSIBLE_DUPLICADO: { titulo: (n) => `${n} posible${n === 1 ? '' : 's'} persona${n === 1 ? '' : 's'} repetida${n === 1 ? '' : 's'}`, corto: 'posible repetida' },
  ENLAZADO_POR_NOMBRE: { titulo: (n) => `${n} persona${n === 1 ? '' : 's'} enlazada${n === 1 ? '' : 's'} solo por el nombre`, corto: 'enlazada por nombre' },
};
/** Tipos de RRHH que traen las cargas, con su título (plural según la cantidad). */
const COMUN: Record<string, [string, string, string]> = {
  CORREO_INVALIDO: ['correo mal escrito', 'correos mal escritos', 'correo mal escrito'],
  FECHA_INGRESO_SOSPECHOSA: ['fecha de ingreso sospechosa', 'fechas de ingreso sospechosas', 'fecha de ingreso sospechosa'],
  CEDULA_CON_OTRA_PERSONA: ['cédula repetida con otra persona', 'cédulas repetidas con otra persona', 'cédula repetida'],
  SALIDA_ANTES_DE_INGRESO: ['salida anterior al ingreso', 'salidas anteriores al ingreso', 'salida anterior al ingreso'],
  NOMBRE_INCOMPLETO: ['nombre incompleto', 'nombres incompletos', 'nombre incompleto'],
  NOMBRE_ORDEN: ['nombre en otro orden', 'nombres en otro orden', 'nombre en otro orden'],
  NOMBRE_ESCRITO_DISTINTO: ['nombre escrito de dos formas', 'nombres escritos de dos formas', 'nombre escrito distinto'],
  SALIDA_SIN_REGISTRAR: ['salida sin registrar', 'salidas sin registrar', 'salida sin registrar'],
  SALIDA_NO_COINCIDE: ['salida con dos fechas', 'salidas con dos fechas', 'salida con dos fechas'],
  DATOS_CONTRADICTORIOS: ['dato contradictorio', 'datos contradictorios', 'dato contradictorio'],
  DATOS_POSIBLEMENTE_MEZCLADOS: ['persona con datos posiblemente mezclados', 'personas con datos posiblemente mezclados', 'datos posiblemente mezclados'],
  FALTA_EN_REPORTES: ['persona que falta en los reportes', 'personas que faltan en los reportes', 'falta en reportes'],
  DATOS_INCOMPLETOS: ['persona con datos incompletos', 'personas con datos incompletos', 'datos incompletos'],
  ACTIVO_SIN_LISTADO: ['persona activa que no figura en el listado', 'personas activas que no figuran en el listado', 'activa sin listado'],
  ESTADO_INCORRECTO: ['estado incorrecto', 'estados incorrectos', 'estado incorrecto'],
  REENTRENAMIENTO_DESACTUALIZADO: ['reentrenamiento desactualizado', 'reentrenamientos desactualizados', 'reentrenamiento desactualizado'],
  DATOS_INVALIDOS: ['dato inválido', 'datos inválidos', 'dato inválido'],
  FALTA_CEDULA: ['persona sin cédula', 'personas sin cédula', 'sin cédula'],
  CAMPOS_POCO_CLAROS: ['campo poco claro', 'campos poco claros', 'campo poco claro'],
  DATOS_COPIADOS: ['dato copiado de otro grupo', 'datos copiados de otro grupo', 'dato copiado'],
  PROYECTO_SIN_PUESTO_CONCRETO: ['persona sin puesto concreto', 'personas sin puesto concreto', 'sin puesto concreto'],
  TIPO_PROYECTO_INCOHERENTE: ['tipo de proyecto incoherente', 'tipos de proyecto incoherentes', 'tipo de proyecto incoherente'],
  SIN_FECHA_INGRESO: ['persona sin fecha de ingreso', 'personas sin fecha de ingreso', 'sin fecha de ingreso'],
  ESTADO_VACIO: ['persona sin estado', 'personas sin estado', 'sin estado'],
  CARGO_VACIO: ['persona sin cargo', 'personas sin cargo', 'sin cargo'],
  PROYECTO_POR_CONFIRMAR: ['proyecto por confirmar', 'proyectos por confirmar', 'proyecto por confirmar'],
};
for (const [t, [uno, varios, corto]] of Object.entries(COMUN)) {
  GRUPO[t] = { titulo: (n) => `${n} ${n === 1 ? uno : varios}`, corto };
}
const ORDEN = Object.keys(GRUPO);

/**
 * Importancia de cada tipo (2026-12-18). Alta = el dato puede estar mal de verdad o frena el trabajo (cédula repetida o ausente,
 * fechas imposibles, personas mezcladas o repetidas, estado incorrecto, puesto sin definir). Media = hay que confirmar algo, pero la
 * persona sigue operando. Baja = forma de escribir (nombre en otro orden, correo mal escrito). Lo que no está aquí cuenta como media.
 * La tabla completa está en .agents/modules/recursos-humanos.md.
 */
type Importancia = 'ALTA' | 'MEDIA' | 'BAJA';
const IMPORTANCIA: Record<string, Importancia> = {
  CEDULA_CON_OTRA_PERSONA: 'ALTA', FALTA_CEDULA: 'ALTA', SALIDA_ANTES_DE_INGRESO: 'ALTA', DATOS_CONTRADICTORIOS: 'ALTA',
  DATOS_POSIBLEMENTE_MEZCLADOS: 'ALTA', POSIBLE_DUPLICADO: 'ALTA', ESTADO_INCORRECTO: 'ALTA', ACTIVO_SIN_LISTADO: 'ALTA',
  PUESTO_SIN_DEFINIR: 'ALTA', ORDEN_REPETIDA: 'ALTA',
  NOMBRE_ORDEN: 'BAJA', NOMBRE_ESCRITO_DISTINTO: 'BAJA', NOMBRE_DISTINTO: 'BAJA', NOMBRE_INCOMPLETO: 'BAJA',
  CORREO_INVALIDO: 'BAJA', CAMPOS_POCO_CLAROS: 'BAJA',
};
const importanciaDe = (tipo: string): Importancia => IMPORTANCIA[tipo] ?? 'MEDIA';
const NIVELES: { k: Importancia; texto: string }[] = [{ k: 'ALTA', texto: 'alta' }, { k: 'MEDIA', texto: 'media' }, { k: 'BAJA', texto: 'baja' }];
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Un tipo que no está en la lista (lo trae una carga) se muestra con su propio nombre: «NOMBRE_DISTINTO_ENTRE_HOJAS» → «Nombre distinto entre hojas». */
const legible = (tipo: string) => { const t = tipo.replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const grupoDe = (tipo: string) => GRUPO[tipo] ?? { titulo: (n: number) => `${legible(tipo)} (${n})`, corto: legible(tipo).toLowerCase() };
const ES_CONTRATO = (tipo: string) => tipo.startsWith('ORDEN_') || tipo === 'PUESTOS_POR_REVISAR';

const nombrePropio = (s: string) => s.toLowerCase().replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase());
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const diaIso = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(texto(v)) ? texto(v).slice(0, 10) : undefined);
const sino = (v: unknown) => (/^s[ií]?$/i.test(texto(v)) ? true : /^no$/i.test(texto(v)) ? false : null);

/** Los datos de origen guardados en el aviso, listos para llenar «Nueva persona» (quien la crea los revisa antes de guardar). */
export function inicialDesdeDatos(d: DatoPendiente): InicialPersona {
  const x = d.datos;
  const celular = texto(x['Contacto']).split('/')[0].replace(/\D/g, '');
  const correo = texto(x['Correo']).replace(/\s+/g, '');
  return {
    apellidos: nombrePropio(texto(x['apellidos'])), nombres: nombrePropio(texto(x['nombres'])), cedula: d.cedula ?? undefined,
    cargo: /guardia/i.test(texto(x['Cargo'])) ? 'Guardia' : undefined, fechaIngreso: diaIso(x['Fecha Ingreso']),
    sexo: texto(x['Sexo']) || undefined, lugarResidencia: texto(x['Lugar de residencia']) || undefined,
    ultimoEntrenamiento: diaIso(x['Último entrenamiento']), entrenamientoVence: diaIso(x['Vencimiento entrenamiento']),
    nivelI: sino(x['Nivel 1']), nivelII: sino(x['Nivel 2']),
    telefono: celular ? (celular.startsWith('0') ? celular : `0${celular}`) : undefined,
    correo: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo) ? correo : undefined,
  };
}

const botonEnlace = { background: 'none', border: 'none', padding: 0, color: '#9c4221', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontSize: 'inherit' } as const;

export default function AvisoDatosPendientes({ area }: { area: AreaPendiente }) {
  const puedeIr = usePuedeIr();
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const { showToast } = useToast();
  const puedeEscribir = canWrite(area);
  const [items, setItems] = useState<DatoPendiente[]>([]);
  const [marcando, setMarcando] = useState<number | null>(null);
  const [ficha, setFicha] = useState<DatoPendiente | null>(null);
  const [lista, setLista] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  // Resumen cerrado por defecto; al pulsar un tipo, la lista de avisos se abre ya filtrada por él.
  const [desplegado, setDesplegado] = useState(false);
  const [tipoFiltro, setTipoFiltro] = useState<{ etiqueta: string; tipos: string[] } | null>(null);

  const cargar = useCallback(() => {
    getDatosPendientes(area).then((r) => setItems(Array.isArray(r) ? r : [])).catch(() => setItems([]));
  }, [area]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => {
    if (!lista) return;
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') setLista(false); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [lista]);
  useEffect(() => { if (items.length === 0) setLista(false); }, [items.length]);

  async function marcar(d: DatoPendiente) {
    setMarcando(d.id);
    try {
      await marcarDatoPendiente(area, d.id, true);
      setItems((prev) => prev.filter((x) => x.id !== d.id));
    } catch (err) {
      showToast(mensajeDeError(err, 'No se pudo marcar como resuelto. Inténtalo de nuevo.'), 'error');
    } finally {
      setMarcando(null);
    }
  }

  const grupos = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const porTipo = tipoFiltro ? items.filter((i) => tipoFiltro.tipos.includes(i.tipo)) : items;
    const visibles = q ? porTipo.filter((i) => `${i.nombre} ${i.detalle} ${i.cedula ?? ''}`.toLowerCase().includes(q)) : porTipo;
    const tipos = [...ORDEN, ...Array.from(new Set(items.map((i) => i.tipo))).filter((t) => !ORDEN.includes(t))];
    return tipos.map((t) => ({ tipo: t, filas: visibles.filter((i) => i.tipo === t), total: items.filter((i) => i.tipo === t).length })).filter((g) => g.filas.length > 0);
  }, [items, busqueda, tipoFiltro]);

  // Resumen por importancia; dentro de cada una, los tipos con su cantidad. Los tipos con el mismo nombre se juntan en uno
  // («estado por confirmar» llegaba por dos tipos distintos).
  const porImportancia = useMemo(() => NIVELES.map((nv) => {
    const mapa = new Map<string, { etiqueta: string; tipos: string[]; n: number }>();
    for (const i of items) {
      if (importanciaDe(i.tipo) !== nv.k) continue;
      const etiqueta = mayuscula(grupoDe(i.tipo).corto);
      const g = mapa.get(etiqueta) ?? { etiqueta, tipos: [], n: 0 };
      if (!g.tipos.includes(i.tipo)) g.tipos.push(i.tipo);
      g.n += 1;
      mapa.set(etiqueta, g);
    }
    const tipos = [...mapa.values()].sort((a, b) => b.n - a.n || a.etiqueta.localeCompare(b.etiqueta, 'es'));
    return { ...nv, total: tipos.reduce((s, t) => s + t.n, 0), tipos };
  }), [items]);

  if (items.length === 0) return null;

  const acciones = (d: DatoPendiente) => {
    // Si el aviso apunta a un módulo que no puede ver, se trata como si no tuviera destino.
    const destino = d.destino && puedeIr(d.destino) ? d.destino : null;
    const hayAcceso = !!destino || !!d.personaId || !!d.cedula;
    return (
      <>
        {hayAcceso && (
          <button
            type="button"
            style={botonEnlace}
            onClick={() => {
              if (destino) { setLista(false); navigate(destino); } else setFicha(d);
            }}
          >
            {destino ? (ES_CONTRATO(d.tipo) ? 'Abrir contrato →' : 'Abrir →') : d.personaId ? 'Abrir ficha →' : 'Dar de alta →'}
          </button>
        )}
        {puedeEscribir && (
          <>
            {hayAcceso && ' · '}
            <button type="button" disabled={marcando === d.id} onClick={() => marcar(d)} style={{ ...botonEnlace, fontWeight: 600 }}>
              {marcando === d.id ? 'Marcando…' : 'Marcar resuelto'}
            </button>
          </>
        )}
      </>
    );
  };

  const hayAlta = (porImportancia[0]?.total ?? 0) > 0;
  const abrirLista = (f: { etiqueta: string; tipos: string[] } | null) => { setBusqueda(''); setTipoFiltro(f); setLista(true); };
  const enLinea = items.length <= MAX_EN_LINEA;

  return (
    <>
      <div role="note" className={`dp-aviso${hayAlta ? ' dp-aviso--alta' : ''}`}>
        <div className="dp-aviso-fila">
        <ClipboardCheck size={16} aria-hidden="true" className="dp-aviso-ico" />
        <div style={{ minWidth: 0, flex: 1 }}>
          {enLinea ? (
            grupos.map((g) => (
              <div key={g.tipo} style={{ marginBottom: 4 }}>
                <strong>{grupoDe(g.tipo).titulo(g.total)}</strong>
                <ul style={{ listStyle: 'none', margin: '2px 0 0', padding: 0 }}>
                  {g.filas.map((d) => (
                    <li key={d.id} style={{ overflowWrap: 'anywhere' }}>
                      {d.nombre && <><strong style={{ fontWeight: 600 }}>{ES_CONTRATO(d.tipo) ? d.nombre : nombrePropio(d.nombre)}</strong>: </>}{d.detalle} {acciones(d)}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          ) : (
            <div className="dp-aviso-resumen">
              <strong>{items.length} datos por revisar</strong>
              <span className="dp-aviso-niveles">
                {porImportancia.filter((p) => p.total > 0).map((p) => (
                  <span key={p.k} className={`dp-nivel dp-nivel--${p.k.toLowerCase()}`}><i aria-hidden />{p.total} importancia {p.texto}</span>
                ))}
              </span>
            </div>
          )}
        </div>
        {!enLinea && (
          <div className="dp-aviso-acciones">
            <button type="button" className="dp-enlace" onClick={() => abrirLista(null)}>Ver los avisos →</button>
            <button type="button" className="dp-desplegar" aria-expanded={desplegado} aria-controls="dp-detalle" onClick={() => setDesplegado((v) => !v)}>
              {desplegado ? 'Ocultar tipos' : 'Ver por tipo'} {desplegado ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            </button>
          </div>
        )}
        </div>
        {!enLinea && desplegado && (
          <div id="dp-detalle" className="dp-detalle">
            {porImportancia.filter((p) => p.total > 0).map((p) => (
              <section key={p.k} className={`dp-col dp-col--${p.k.toLowerCase()}`} aria-label={`Importancia ${p.texto}`}>
                <h6><i aria-hidden />Importancia {p.texto} <span>{p.total}</span></h6>
                <ul>
                  {p.tipos.map((t) => (
                    <li key={t.etiqueta}>
                      <button type="button" onClick={() => abrirLista({ etiqueta: t.etiqueta, tipos: t.tipos })} title={`Ver los avisos de «${t.etiqueta.toLowerCase()}»`}>
                        {t.etiqueta} <b>{t.n}</b>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {lista && (
        <div className="modal-overlay" onClick={() => setLista(false)}>
          <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Avisos pendientes" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Avisos pendientes</h3>
              <button type="button" className="modal-close" onClick={() => setLista(false)} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>
                Datos que faltan o no cuadran y que solo tu área puede completar. Cada aviso desaparece solo cuando el dato queda corregido en la plataforma; también puedes marcarlo como resuelto.
              </p>
              {items.length > MIN_PARA_BUSCAR && (
                <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por nombre, cédula o dato" aria-label="Buscar avisos" />
              )}
              {tipoFiltro && (
                <p style={{ margin: 0, fontSize: '0.82rem', color: '#475569' }}>
                  Solo «{tipoFiltro.etiqueta.toLowerCase()}». <button type="button" style={botonEnlace} onClick={() => setTipoFiltro(null)}>Ver todos los avisos</button>
                </p>
              )}
              {grupos.length === 0 && <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>Ningún aviso coincide con la búsqueda.</p>}
              {grupos.map((g) => (
                <div key={g.tipo}>
                  <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--azul-oscuro)', margin: '4px 0 6px' }}>{grupoDe(g.tipo).titulo(g.total)}</div>
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {g.filas.map((d) => (
                      <li key={d.id} style={{ padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 10, background: '#f7fafc', fontSize: '0.82rem', color: '#4a5568', overflowWrap: 'anywhere' }}>
                        {d.nombre && <div style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{ES_CONTRATO(d.tipo) ? d.nombre : nombrePropio(d.nombre)}</div>}
                        <div>{d.detalle}</div>
                        <div style={{ marginTop: 4 }}>{acciones(d)}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setLista(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {ficha && (
        <PersonaFichaModal
          id={ficha.personaId ?? undefined}
          inicial={ficha.personaId ? null : inicialDesdeDatos(ficha)}
          onClose={() => { setFicha(null); cargar(); }}
          onPuestosCambiados={cargar}
          onGuardado={({ nombre, edicion }) => { setFicha(null); showToast(edicion ? 'Cambios guardados.' : `${nombre} se agregó a la lista.`, 'success'); cargar(); }}
        />
      )}
    </>
  );
}
