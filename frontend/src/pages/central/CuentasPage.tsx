import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Pencil, Plus } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import CuentaFormModal from '../../components/central/CuentaFormModal';
import AvisoSoloLectura from './SoloLectura';
import { getCuentas } from '../../services/central.service';
import { usePermisosCentral } from '../../hooks/usePermisosCentral';
import { ETIQUETA_CUENTA } from '../../utils/central';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { CuentaCentral } from '../../types/central';
import '../../styles/central-cuentas.css';

type Filtro = 'todas' | 'sin-prueba' | 'prueba' | 'baja';
/** Filtros rápidos de la lista. «Sin señal de prueba» (el «Fallo TST» de SoftGuard) lo decide el servidor. */
const FILTROS: { key: Filtro; label: string; vacio: string; incluye: (c: CuentaCentral) => boolean }[] = [
  { key: 'todas', label: 'Todas', vacio: 'Todavía no hay cuentas. Crea la primera con «Nueva cuenta».', incluye: () => true },
  { key: 'sin-prueba', label: 'Sin señal de prueba', vacio: 'Ninguna cuenta está sin señal de prueba.', incluye: (c) => !!c.sinSenalPrueba },
  { key: 'prueba', label: 'En prueba', vacio: 'No hay cuentas en prueba.', incluye: (c) => c.estado === 'PRUEBA' },
  { key: 'baja', label: 'De baja', vacio: 'No hay cuentas de baja.', incluye: (c) => c.estado === 'BAJA' },
];

const instalados = (c: CuentaCentral) => c.equipos.filter((e) => e.estado === 'INSTALADO');
/** Lo contratado hoy (vigente o por vencer). */
const servicios = (c: CuentaCentral) => [...new Set((c.contratos ?? []).filter((k) => k.estado === 'VIGENTE' || k.estado === 'POR_VENCER').flatMap((k) => k.servicios))];

export default function CuentasPage() {
  const { puedeConfigurar: puedeEscribir } = usePermisosCentral();
  const [cuentas, setCuentas] = useState<CuentaCentral[] | null>(null);
  const [error, setError] = useState(false);
  // undefined = cerrada; null = nueva.
  const [ficha, setFicha] = useState<CuentaCentral | null | undefined>(undefined);
  const [clave, setClave] = useState<Filtro>('todas');
  const filtro = FILTROS.find((x) => x.key === clave) ?? FILTROS[0];

  const cargar = useCallback(() => {
    getCuentas().then((d) => { setCuentas(d); setError(false); }).catch((e) => { console.error(e); setError(true); });
  }, []);
  useEffect(cargar, [cargar]);

  const filas = useMemo(() => (cuentas ?? []).filter(filtro.incluye), [cuentas, filtro]);
  const totales = useMemo(() => FILTROS.map((x) => (cuentas ?? []).filter(x.incluye).length), [cuentas]);

  const columnas = useMemo<ColumnaCentral<CuentaCentral>[]>(() => [
    { key: 'numero', label: 'Cuenta', ancho: 116, filtro: { tipo: 'texto', getValue: (c) => c.numero }, render: (c) => <strong>{c.numero}</strong> },
    { key: 'nombre', label: 'Nombre', ancho: 150, filtro: { tipo: 'texto', getValue: (c) => c.nombre }, render: (c) => c.nombre },
    {
      key: 'estado', label: 'Estado', ancho: 148,
      filtro: { tipo: 'valores', getValues: (c) => ETIQUETA_CUENTA[c.estado] },
      render: (c) => (
        <div className="central-estado-cuenta">
          <span className={`status-badge central-cuenta--${c.estado.toLowerCase()}`}>{ETIQUETA_CUENTA[c.estado]}</span>
          {c.estado === 'PRUEBA' && (c.pruebaHasta
            ? <span>En prueba hasta {fechaHoraEC(c.pruebaHasta)}</span>
            : <span className="central-estado-cuenta--sin-fin">Sin fecha de fin</span>)}
        </div>
      ),
    },
    {
      key: 'contactos', label: 'Contactos', ancho: 148,
      filtro: { tipo: 'numero', getValue: (c) => c.contactos.length },
      render: (c) => (c.contactos.length || <span className="central-rojo">Ninguno</span>),
    },
    {
      key: 'equipos', label: 'Equipos', ancho: 122,
      filtro: { tipo: 'numero', getValue: (c) => instalados(c).length },
      render: (c) => {
        const camaras = instalados(c).filter((e) => e.tipo === 'CAMARA').length;
        return instalados(c).length
          ? <div className="central-doble"><strong>{instalados(c).length}</strong>{camaras > 0 && <span>{camaras} {camaras === 1 ? 'cámara' : 'cámaras'}</span>}</div>
          : <span className="central-vacio">Ninguno</span>;
      },
    },
    {
      key: 'servicios', label: 'Servicios', ancho: 145,
      filtro: { tipo: 'valores', vacio: 'Sin servicios', getValues: servicios },
      render: (c) => servicios(c).join(', ') || <span className="central-vacio">Sin servicios</span>,
    },
    {
      key: 'horario', label: 'Horario', ancho: 125,
      filtro: { tipo: 'valores', vacio: 'Sin horario', getValues: (c) => (c.horaApertura || c.horaCierre ? `${c.horaApertura ?? '—'} a ${c.horaCierre ?? '—'}` : null) },
      render: (c) => (c.horaApertura || c.horaCierre ? `${c.horaApertura ?? '—'} a ${c.horaCierre ?? '—'}` : <span className="central-vacio">Sin horario</span>),
    },
    {
      key: 'prueba', label: 'Última prueba', ancho: 175, oculta: true,
      filtro: { tipo: 'fecha', getValue: (c) => c.ultimaPrueba },
      render: (c) => (c.ultimaPrueba ? fechaHoraEC(c.ultimaPrueba) : <span className="central-vacio">Ninguna</span>),
    },
    {
      key: 'cliente', label: 'Cliente', ancho: 130,
      filtro: { tipo: 'valores', vacio: 'Sin enlazar', getValues: (c) => c.clienteNombre },
      render: (c) => c.clienteNombre ?? <span className="central-vacio">Sin enlazar</span>,
    },
  ], []);

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Cuentas"
        description="Cada lugar monitoreado: equipos y cámaras, servicios, zonas, a quién llamar y horario."
        actions={puedeEscribir ? <button type="button" className="auth-btn" onClick={() => setFicha(null)}><Plus size={16} /> Nueva cuenta</button> : undefined} />
      <AvisoSoloLectura configurar />
      <ErrorBanner mensaje={error ? 'No se pudieron cargar las cuentas.' : ''} />
      {!cuentas ? !error && <div className="loading-state">Cargando...</div> : (
        <>
          <PageTabs label="Filtros rápidos de cuentas" value={filtro.key} onChange={setClave}
            tabs={FILTROS.map((x, i) => ({ key: x.key, label: <>{x.label} <span className="central-tab-cuenta">{totales[i]}</span></> }))} />
          <TablaCentral clave="central-cuentas" filas={filas} columnas={columnas} idFila={(c) => c.id}
            buscar={(c) => `${c.numero} ${c.nombre} ${c.direccion ?? ''} ${c.clienteNombre ?? ''}`}
            ejemploBusqueda="Ej: 9001 o Farmacia" vacio={cuentas.length === 0 ? (puedeEscribir ? FILTROS[0].vacio : 'Todavía no hay cuentas.') : filtro.vacio}
            anchoAcciones=""
            onFila={(c) => setFicha(c)}
            acciones={(c) => (
              <button type="button" className="btn-secondary icon-btn" onClick={() => setFicha(c)}
                title={puedeEscribir ? 'Editar' : 'Ver la ficha'} aria-label={`${puedeEscribir ? 'Editar' : 'Ver'} la cuenta ${c.numero}`}>
                {puedeEscribir ? <Pencil size={15} /> : <Eye size={15} />}
              </button>
            )} />
        </>
      )}
      {ficha !== undefined && <CuentaFormModal cuenta={ficha} soloLectura={!puedeEscribir} onClose={() => setFicha(undefined)} onGuardada={cargar} />}
    </div>
  );
}
