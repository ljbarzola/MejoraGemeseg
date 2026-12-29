import { useCallback, useEffect, useState } from 'react';
import {
  etiquetaFuente,
  getAnaliticaAceptacion,
  getAnaliticaEmbudo,
  type AnaliticaAceptacion,
  type AnaliticaEmbudo,
  type GrupoAceptacion,
  type ResumenMuestra,
} from '../../../services/ventas.service';
import DashboardMarketing from './DashboardMarketing';
import { useNavigate } from 'react-router-dom';
import { useCanalesLead } from '../../../hooks/useCanalesLead';
import { BarraH, Cargando, Contador, Muestra, SinDatos, Tarjeta, formatoDia, KpiFila } from './DashboardBits';

const dias = (v: number | null) => (v === null ? '—' : `${v} ${v === 1 ? 'día' : 'días'}`);

function Velocidad({ titulo, detalle, m }: { titulo: string; detalle: string; m: ResumenMuestra }) {
  return (
    <div className="dash-kpi" style={{ ['--kpi' as string]: '#1e4fa3' }}>
      <span className="dash-kpi-t">{titulo}</span>
      <span className="dash-kpi-v">{dias(m.mediana)}</span>
      <span className="dash-kpi-d">
        {m.p75 !== null && <>El 75% en {dias(m.p75)} o menos · </>}
        <Muestra n={m.n} pocas={m.pocasMuestras} />
      </span>
      <span className="dash-kpi-d">{detalle}</span>
    </div>
  );
}

function TablaAceptacion({ titulo, filas, hint, etiqueta, onVer }: {
  titulo: string; filas: GrupoAceptacion[]; hint?: string;
  etiqueta?: (nombre: string) => string;
  /** Abre las oportunidades detrás del número. */
  onVer: (fila: GrupoAceptacion, estado: 'aceptadas' | 'perdidas') => void;
}) {
  const numero = (f: GrupoAceptacion, n: number, estado: 'aceptadas' | 'perdidas') => {
    return n > 0 ? (
      <button type="button" className="enlace-tabla" title="Ver estas oportunidades" style={{ border: 'none', background: 'none', padding: '0 6px 0 0', cursor: 'pointer', font: 'inherit', fontWeight: 700 }} onClick={() => onVer(f, estado)}>{n}</button>
    ) : n;
  };
  return (
    <Tarjeta titulo={titulo} hint={hint ?? 'De las oportunidades que llegaron en el periodo y ya se cerraron, cuántas se ganaron y cuántas se perdieron.'}>
      {filas.length === 0 ? (
        <SinDatos texto="Ninguna oportunidad que llegó en el periodo se ha cerrado." />
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table">
            <thead>
              <tr><th>Grupo</th><th>Ganadas</th><th>Perdidas</th><th>Aceptación</th></tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id ?? 'sin'}>
                  {/* El nombre baja de línea si no cabe (2026-12-29): cortado en una sola línea empujaba la tabla 14 px más ancha que la tarjeta y salía una barra de desplazamiento horizontal. */}
                  <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{etiqueta ? etiqueta(f.nombre) : f.nombre}</td>
                  <td>{numero(f, f.ganadas, 'aceptadas')}</td>
                  <td>{numero(f, f.perdidas, 'perdidas')}</td>
                  <td>
                    <strong>{f.tasa}%</strong> <Muestra n={f.n} pocas={f.pocasMuestras} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}

// Embudo, velocidad y qué funciona. Todo sale del historial de cambios de etapa
// de las oportunidades (existe desde el 30/09/2026): por eso cada cifra dice en
// cuántas oportunidades se midió. Todo se cuenta sobre las oportunidades que LLEGARON en el periodo (columna «Llegó»).
export default function DashboardEmbudo({ alcance, desde, hasta, segmento }: { alcance: string; desde: string; hasta: string; segmento: Record<string, string> }) {
  const [embudo, setEmbudo] = useState<AnaliticaEmbudo | null>(null);
  const [aceptacion, setAceptacion] = useState<AnaliticaAceptacion | null>(null);
  const [error, setError] = useState(false);
  const { canales } = useCanalesLead();
  const navigate = useNavigate();

  const cargar = useCallback(async () => {
    setError(false);
    try {
      const [e, a] = await Promise.all([
        getAnaliticaEmbudo({ alcance, desde, hasta }),
        getAnaliticaAceptacion({ alcance, desde, hasta }),
      ]);
      setEmbudo(e);
      setAceptacion(a);
    } catch {
      setError(true);
    }
  }, [alcance, desde, hasta]);
  useEffect(() => { cargar(); }, [cargar]);

  if (!embudo || !aceptacion) return <Cargando error={error} onReintentar={cargar} />;
  const maxAlcanzaron = Math.max(1, ...embudo.conversion.map((c) => c.alcanzaron));
  // Cada número abre esas mismas oportunidades: mismo periodo, alcance y filtros de segmento.
  const ver = (columna: 'fuente' | 'servicio' | 'responsable' | 'referidor') => (f: GrupoAceptacion, estado: 'aceptadas' | 'perdidas') => {
    navigate(`/ventas/oportunidades?${new URLSearchParams({ ...segmento, responsable: alcance, [columna]: f.id ?? 'none', estado, desde, hasta, sinHistorico: '1' })}`);
  };

  return (
    <div className="dash-pila">
      <div>
        <DashboardMarketing desde={desde} hasta={hasta} />
      </div>

      <div>
        <p className="dash-seccion">Qué tan rápido trabajamos <span style={{ fontWeight: 400, color: '#718096', fontSize: '0.78rem' }}>· en las oportunidades que llegaron en el periodo</span></p>
      <KpiFila>
        <Velocidad titulo="Tiempo de respuesta" detalle="De llegar a la primera revisión" m={embudo.velocidad.respuestaDias} />
        <Velocidad titulo="Tiempo de cotización" detalle="De llegar a cotizar" m={embudo.velocidad.cotizacionDias} />
        <Velocidad titulo="Duración del ciclo" detalle="De llegar a aceptar" m={embudo.velocidad.cicloDias} />
        <Contador titulo="Medido en" valor={`${embudo.cobertura.medidas} de ${embudo.cobertura.de}`} color="#718096"
          detalle={`El historial de etapas existe desde el ${formatoDia(embudo.cobertura.historialDesde)}; lo anterior no se puede medir`} />
      </KpiFila>
      </div>

      <div className="dash-grid dash-grid--2">
        <Tarjeta titulo="Conversión entre etapas" hint="De las oportunidades que llegaron en el periodo, cuántas llegaron a cada etapa y cuántas pasaron a la siguiente">
          {embudo.oportunidades === 0 ? (
            <SinDatos texto="No llegaron oportunidades en este periodo." />
          ) : (
            embudo.conversion.map((c) => (
              <BarraH
                key={c.etapa} etiqueta={c.etiqueta} valor={c.alcanzaron} max={maxAlcanzaron}
                detalle={c.tasa === null ? `${c.alcanzaron}` : `${c.alcanzaron} · ${c.tasa}% pasó a la siguiente`}
              />
            ))
          )}
        </Tarjeta>

        <Tarjeta titulo="Tiempo en cada etapa" hint="Mediana de días entre entrar a una etapa y salir de ella, en las oportunidades que llegaron en el periodo">
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead><tr><th>Etapa</th><th>Mediana</th><th>El 75%</th><th>Casos</th></tr></thead>
              <tbody>
                {embudo.tiempoPorEtapa.map((t) => (
                  <tr key={t.etapa}>
                    <td>{t.etiqueta}</td>
                    <td>{dias(t.mediana)}</td>
                    <td>{dias(t.p75)}</td>
                    <td><Muestra n={t.n} pocas={t.pocasMuestras} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>
      </div>

      {/* Dos columnas apiladas (2026-12-29, «sin huecos»): las tablas miden según sus filas; en una rejilla por filas la corta
          (fuente) dejaba un hueco grande al lado de la larga (servicio) y «responsable» quedaba sola con media fila vacía. */}
      <div className="dash-cols dash-cols--mitades">
        <div className="dash-col">
          <TablaAceptacion
            titulo="Aceptación por fuente" filas={aceptacion.porFuente}
            etiqueta={(n) => etiquetaFuente(n, canales)}
            onVer={ver('fuente')}
          />
          {aceptacion.porResponsable.length > 0 && <TablaAceptacion titulo="Aceptación por responsable" filas={aceptacion.porResponsable} onVer={ver('responsable')} />}
        </div>
        <div className="dash-col">
          <TablaAceptacion titulo="Aceptación por servicio" filas={aceptacion.porServicio} onVer={ver('servicio')} />
          {aceptacion.porReferidor.length > 0 && <TablaAceptacion titulo="Aceptación por referidor" filas={aceptacion.porReferidor} onVer={ver('referidor')} />}
        </div>
      </div>
    </div>
  );
}
