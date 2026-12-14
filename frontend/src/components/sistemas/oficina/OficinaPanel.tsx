import { useCallback, useEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { KpiFila, Contador } from '../../ventas/dashboard/DashboardBits';
import OficinaAgentes from './OficinaAgentes';
import FichaAgente, { usd } from './FichaAgente';
import PreciosModelosModal from './PreciosModelosModal';
import { ESTADOS } from './Personita';
import { getOficinaAgentes } from '../../../services/agent.service';
import type { OficinaAgentes as DatosOficina } from '../../../types/agent';

const CLAVE_OCULTAR = 'oficina-agentes:ocultar-libres';
const SONDEO_MS = 10_000;

const leerOcultar = () => {
  try { return localStorage.getItem(CLAVE_OCULTAR) === '1'; } catch { return false; }
};

/**
 * Pestaña «Oficina» de Sistemas → Agentes: qué hace ahora cada agente de IA, por área. Solo lectura.
 * Se actualiza sola cada 10 s mientras la pestaña está abierta (en pausa si el navegador está en otra pestaña);
 * si una carga falla se conservan los últimos datos.
 */
export default function OficinaPanel() {
  const [datos, setDatos] = useState<DatosOficina | null>(null);
  const [errorInicial, setErrorInicial] = useState<'permiso' | 'red' | null>(null);
  const [fallaSondeo, setFallaSondeo] = useState(false);
  const [seleccionada, setSeleccionada] = useState<string | null>(null);
  const [ocultarLibres, setOcultarLibres] = useState(leerOcultar);
  const [verPrecios, setVerPrecios] = useState(false);
  const [ayuda, setAyuda] = useState(false);
  const enVuelo = useRef(false);
  const tengoDatos = useRef(false);

  const cargar = useCallback(async () => {
    if (enVuelo.current) return;
    enVuelo.current = true;
    try {
      const d = await getOficinaAgentes();
      tengoDatos.current = true;
      setDatos(d);
      setErrorInicial(null);
      setFallaSondeo(false);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (!tengoDatos.current) setErrorInicial(status === 403 ? 'permiso' : 'red');
      else setFallaSondeo(true); // se conserva la oficina que ya se veía
    } finally {
      enVuelo.current = false;
    }
  }, []);

  useEffect(() => {
    cargar();
    const id = window.setInterval(() => { if (!document.hidden) cargar(); }, SONDEO_MS);
    // Al volver a la pestaña del navegador se refresca de inmediato, sin esperar al siguiente turno.
    const alVolver = () => { if (!document.hidden) cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', alVolver); };
  }, [cargar]);

  function cambiarOcultar(v: boolean) {
    setOcultarLibres(v);
    try { localStorage.setItem(CLAVE_OCULTAR, v ? '1' : '0'); } catch { /* sin almacenamiento: solo dura esta visita */ }
  }

  if (!datos) {
    return errorInicial ? (
      <div>
        <p style={{ margin: 0, color: '#718096' }}>
          {errorInicial === 'permiso' ? 'No tienes permiso para ver la oficina de agentes.' : 'No se pudo cargar la oficina de agentes.'}
        </p>
        {errorInicial === 'red' && (
          <button type="button" className="btn-secondary" onClick={() => { setErrorInicial(null); cargar(); }} style={{ marginTop: 10, padding: '8px 16px', fontSize: '0.9rem' }}>Reintentar</button>
        )}
      </div>
    ) : (
      <div className="loading-state">Cargando la oficina…</div>
    );
  }

  const puedeEditar = datos.puedeEditarPrecios;
  const { resumen } = datos;
  const sinPrecio = resumen.costoMesUsd === null && resumen.modelosSinPrecio.length > 0;
  const agenteSel = seleccionada ? datos.agentes.find((a) => a.clave === seleccionada) ?? null : null;
  const hayLibresOcultos = ocultarLibres && datos.agentes.some((a) => a.estado === 'libre');

  return (
    <div>
      <KpiFila className="dash-kpis--cuatro">
        <Contador titulo="Trabajando ahora" valor={resumen.trabajando} color={ESTADOS.trabajando.color} detalle="Con una llamada en curso" />
        <Contador titulo="Te esperan" valor={resumen.esperando} color={ESTADOS.espera.color} detalle="Piden tu decisión" />
        <Contador titulo="Fallaron hoy" valor={resumen.fallaronHoy} color={ESTADOS.fallo.color} detalle={resumen.fallaronHoy > 0 ? 'Revisa su ficha' : 'Sin fallos hoy'} />
        <Contador
          titulo="Costo estimado 30 días"
          valor={resumen.costoMesUsd !== null ? usd(resumen.costoMesUsd) : '—'}
          color="#2a78d6"
          detalle={sinPrecio ? `Falta precio de ${resumen.modelosSinPrecio.length} ${resumen.modelosSinPrecio.length === 1 ? 'modelo' : 'modelos'}` : 'Estimado con precios de lista'}
          onClick={sinPrecio && puedeEditar ? () => setVerPrecios(true) : undefined}
        />
      </KpiFila>

      <div className="of-barra">
        <label className="casilla">
          <input type="checkbox" checked={ocultarLibres} onChange={(e) => cambiarOcultar(e.target.checked)} />
          Ocultar libres
        </label>
        <div className="of-barra-der">
          <div className="of-leyenda" aria-label="Significado de los colores">
            {(['trabajando', 'espera', 'fallo', 'libre'] as const).map((e) => (
              <span key={e}><i style={{ background: ESTADOS[e].color }} />{ESTADOS[e].texto}</span>
            ))}
          </div>
          <button type="button" className="btn-secondary btn-icon-toolbar" onClick={() => setAyuda(true)} title="Cómo se lee la oficina" aria-label="Cómo se lee la oficina">
            <HelpCircle size={18} />
          </button>
          {puedeEditar && <button type="button" className="btn-secondary" onClick={() => setVerPrecios(true)}>Precios por modelo</button>}
        </div>
      </div>

      {fallaSondeo && <div className="form-error of-aviso" role="status">No se pudo actualizar; reintentando.</div>}
      {!datos.puedeVerContenido && (
        <p className="of-precios-nota">Ves el estado y las cifras de cada agente; el contenido de las conversaciones no se muestra en tu perfil.</p>
      )}
      {hayLibresOcultos && <p className="of-precios-nota">Los agentes libres están ocultos. Quita la casilla para verlos.</p>}

      <div className="of-cuerpo">
        <OficinaAgentes
          agentes={datos.agentes}
          areas={datos.areas}
          seleccionada={seleccionada}
          ocultarLibres={ocultarLibres}
          onElegir={(clave) => setSeleccionada((s) => (s === clave ? null : clave))}
        />
        <FichaAgente agente={agenteSel} />
      </div>

      {verPrecios && <PreciosModelosModal onClose={() => setVerPrecios(false)} onGuardado={cargar} />}

      {ayuda && (
        <div className="modal-overlay" onClick={() => setAyuda(false)}>
          <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Cómo se lee la oficina">
            <div className="modal-header"><h3>Cómo se lee la oficina</h3></div>
            <div className="modal-body" style={{ lineHeight: 1.55 }}>
              <ul style={{ paddingLeft: 20, margin: 0 }}>
                <li>Cada sala es un área de la empresa y cada persona sentada es un agente de IA o una función que usa IA.</li>
                <li><strong style={{ color: ESTADOS.trabajando.color }}>Verde, trabajando:</strong> tiene una llamada en curso ahora mismo; teclea y su pantalla corre código.</li>
                <li><strong style={{ color: ESTADOS.espera.color }}>Ámbar, te espera:</strong> levanta la mano; dejó algo que necesita tu decisión (por ejemplo, propuestas de Mejora continua).</li>
                <li><strong style={{ color: ESTADOS.fallo.color }}>Rojo, falló:</strong> pantalla roja; su última llamada de las últimas 24 horas terminó con error y no ha vuelto a salir bien.</li>
                <li><strong style={{ color: ESTADOS.libre.color }}>Gris, libre:</strong> está dormido en su silla; no está haciendo nada ahora.</li>
                <li>Haz clic en un agente para ver su ficha: qué hace, cuántas llamadas lleva y el costo estimado de los últimos 30 días.</li>
                <li>El costo es un estimado con los precios de lista que carga Sistemas; no es una factura. La oficina se actualiza sola cada 10 segundos.</li>
              </ul>
            </div>
            <div className="modal-actions"><button type="button" className="auth-btn" onClick={() => setAyuda(false)}>Entendido</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
