import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Circle, Clock, Hourglass, Timer } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import PageTabs from '../../components/common/PageTabs';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import { getResumenCentral } from '../../services/central.service';
import { COLOR_PRIORIDAD, duracion, ETIQUETA_CUENTA, ETIQUETA_PRIORIDAD } from '../../utils/central';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { BajaEnviando, ResumenCentral, SinPrueba } from '../../types/central';

export default function ResumenPage() {
  const navigate = useNavigate();
  const [dias, setDias] = useState('7');
  const [datos, setDatos] = useState<ResumenCentral | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    // Una respuesta lenta (de otro periodo, o más vieja que la que ya se ve) se descarta.
    let vigente = true;
    let pedido = 0;
    let aplicado = 0;
    const leer = () => {
      const n = ++pedido;
      const llegaTarde = () => !vigente || n < aplicado;
      getResumenCentral(Number(dias))
        .then((d) => { if (llegaTarde()) return; aplicado = n; setDatos(d); setError(false); })
        .catch((e) => { console.error(e); if (llegaTarde()) return; aplicado = n; setError(true); });
    };
    leer();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') leer(); }, 15_000);
    return () => { vigente = false; window.clearInterval(t); };
  }, [dias]);

  const pasos = datos ? [
    { hecho: datos.pasos.codigos > 0, texto: 'Crear los códigos de alarma', ir: '/central/configuracion?tab=codigos' },
    { hecho: datos.pasos.resoluciones > 0 && datos.pasos.categorias > 0 && datos.pasos.resultados > 0, texto: 'Llenar las listas: resoluciones, categorizaciones y resultados de llamada', ir: '/central/configuracion?tab=listas' },
    { hecho: datos.pasos.cuentas > 0, texto: 'Registrar la primera cuenta', ir: '/central/cuentas' },
  ] : [];

  const columnas: ColumnaCentral<SinPrueba>[] = [
    { key: 'numero', label: 'Cuenta', ancho: 100, filtro: { tipo: 'texto', getValue: (c) => c.numero }, render: (c) => <strong>{c.numero}</strong> },
    { key: 'nombre', label: 'Nombre', ancho: 280, filtro: { tipo: 'texto', getValue: (c) => c.nombre }, render: (c) => c.nombre },
    { key: 'estado', label: 'Estado', ancho: 110, filtro: { tipo: 'valores', getValues: (c) => ETIQUETA_CUENTA[c.estado] }, render: (c) => ETIQUETA_CUENTA[c.estado] },
    { key: 'cada', label: 'Debe llegar cada', ancho: 160, filtro: { tipo: 'numero', getValue: (c) => c.pruebaCadaHoras }, render: (c) => `${c.pruebaCadaHoras} h` },
    { key: 'ultima', label: 'Última señal de prueba', ancho: 200, filtro: { tipo: 'fecha', getValue: (c) => c.ultimaPrueba }, render: (c) => (c.ultimaPrueba ? fechaHoraEC(c.ultimaPrueba) : <span className="central-rojo">Nunca</span>) },
  ];

  const columnasBaja: ColumnaCentral<BajaEnviando>[] = [
    { key: 'numero', label: 'Cuenta', ancho: 100, filtro: { tipo: 'texto', getValue: (c) => c.numero }, render: (c) => <strong>{c.numero}</strong> },
    { key: 'nombre', label: 'Nombre', ancho: 280, filtro: { tipo: 'texto', getValue: (c) => c.nombre }, render: (c) => c.nombre },
    { key: 'senales', label: 'Señales en el periodo', ancho: 200, filtro: { tipo: 'numero', getValue: (c) => c.senales }, render: (c) => c.senales },
    { key: 'ultima', label: 'Última señal', ancho: 200, filtro: { tipo: 'fecha', getValue: (c) => c.ultima }, render: (c) => fechaHoraEC(c.ultima) },
  ];

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Resumen" description="Lo que está pendiente ahora y qué tan rápido se está atendiendo." />
      <ErrorBanner mensaje={error && !datos ? 'No se pudo cargar el resumen.' : ''} />
      {error && datos && <p className="central-solo-lectura" role="status">No se pudo actualizar. Se muestra lo último que llegó.</p>}
      {!datos ? !error && <div className="loading-state">Cargando...</div> : (
        <>
          {pasos.some((p) => !p.hecho) && (
            <div className="admin-section central-pasos">
              <h3>Primeros pasos</h3>
              <ul>
                {pasos.map((p) => (
                  <li key={p.texto}>
                    {p.hecho ? <CheckCircle2 size={17} color="#2f855a" aria-label="Hecho" /> : <Circle size={17} color="#a0aec0" aria-label="Pendiente" />}
                    <span>{p.texto}</span>
                    {!p.hecho && <button type="button" className="btn-secondary central-btn-chico" onClick={() => navigate(p.ir)}>Ir</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <h3 className="central-seccion">Pendientes por prioridad</h3>
          <div className="central-kpis">
            {datos.pendientes.map((p) => (
              <button type="button" key={p.prioridad} className="central-kpi central-kpi--boton" style={{ borderLeftColor: COLOR_PRIORIDAD[p.prioridad].fondo === '#c53030' ? '#c53030' : COLOR_PRIORIDAD[p.prioridad].color }}
                onClick={() => navigate(`/central/consola?prioridad=${p.prioridad}`)} title="Ver en la Consola">
                <span className="central-kpi-valor">{p.total}</span>
                <span><strong>{ETIQUETA_PRIORIDAD[p.prioridad]}</strong><br />{p.sinTomar} sin tomar</span>
              </button>
            ))}
            <button type="button" className="central-kpi central-kpi--boton" onClick={() => navigate('/central/consola?demorados=1')} title="Ver en la Consola">
              <Hourglass size={24} color="#c53030" aria-hidden="true" />
              <span className="central-kpi-valor">{datos.demorados}</span>
              <span><strong>Demorados</strong><br />más de {datos.minutosDemorado} min</span>
            </button>
          </div>

          <div className="central-periodo">
            <h3 className="central-seccion">Tiempos de atención</h3>
            <PageTabs label="Periodo" value={dias} onChange={setDias} tabs={[{ key: '1', label: 'Últimas 24 h' }, { key: '7', label: '7 días' }, { key: '30', label: '30 días' }]} />
          </div>
          <div className="central-kpis">
            <div className="central-kpi"><Timer size={24} color="#2c5282" aria-hidden="true" /><span className="central-kpi-valor">{duracion(datos.segundosHastaTomar)}</span><span>Promedio hasta tomar</span></div>
            <div className="central-kpi"><Clock size={24} color="#2c5282" aria-hidden="true" /><span className="central-kpi-valor">{duracion(datos.segundosHastaCerrar)}</span><span>Promedio hasta cerrar</span></div>
            <div className="central-kpi"><span className="central-kpi-valor">{datos.eventosDelPeriodo}</span><span>Eventos en el periodo</span></div>
          </div>

          <h3 className="central-seccion">Cuentas sin señal de prueba ({datos.sinPrueba.length})</h3>
          <TablaCentral clave="central-sin-prueba" filas={datos.sinPrueba} columnas={columnas} idFila={(c) => c.id}
            buscar={(c) => `${c.numero} ${c.nombre}`} ejemploBusqueda="Ej: 9001 o Taller"
            vacio="Todas las cuentas con señal de prueba la mandaron a tiempo." />

          {datos.bajaEnviando.length > 0 && (
            <>
              <h3 className="central-seccion">Cuentas de baja que siguen enviando señales ({datos.bajaEnviando.length})</h3>
              <p className="central-vacio">No suenan ni entran a la bandeja. Si el cliente sigue activo, corrige su estado en Cuentas; si no, hay que retirar o desprogramar el equipo.</p>
              <TablaCentral clave="central-baja-enviando" filas={datos.bajaEnviando} columnas={columnasBaja} idFila={(c) => c.id}
                buscar={(c) => `${c.numero} ${c.nombre}`} ejemploBusqueda="Ej: 9009 o Local" vacio="Ninguna." />
            </>
          )}
        </>
      )}
    </div>
  );
}
