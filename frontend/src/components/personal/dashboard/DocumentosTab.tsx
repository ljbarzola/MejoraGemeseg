import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getComplianceOverview } from '../../../services/entidades.service';
import type { DashboardRrhh } from '../../../services/padron.service';
import { BarraH, Contador, KpiFila, SinDatos, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { BarraApilada } from '../../ventas/dashboard/DashboardGraficos';
import { botonPeq, fechaHora, num1, plural } from './util';
import { FILTRO_GUARDIAS, estadoGuardias } from './enlacesGuardias';
import './rrhh-dashboard.css';

const resumenDetalles = { cursor: 'pointer', fontWeight: 600, fontSize: '0.88rem', color: 'var(--azul-oscuro)', padding: '4px 0' } as const;

/**
 * Pestaña «Documentación digital» (2026-12-10, piezas del Dashboard de Contratación pública): la franja de cifras,
 * cómo está la documentación del personal activo, los documentos clave que faltan y las listas de quiénes.
 */
interface Vencimientos { vencidos: number; porVencer: number; personas: number; revisadas: number; porRequisito: { nombre: string; vencidos: number; porVencer: number }[] }

/** Documentos vencidos o por vencer (lo que se conservó de la pestaña «Atención»): sale de Cumplimiento por entidad. */
function useVencimientos(): { v: Vencimientos | null; error: boolean } {
  const [v, setV] = useState<Vencimientos | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    getComplianceOverview()
      .then((items) => {
        if (!vivo) return;
        const mapa = new Map<string, { nombre: string; vencidos: number; porVencer: number }>();
        let personas = 0;
        for (const it of items) {
          if (it.requisitosVencidos.length || it.requisitosPorVencer.length) personas++;
          for (const [lista, campo] of [[it.requisitosVencidos, 'vencidos'], [it.requisitosPorVencer, 'porVencer']] as const) {
            for (const r of lista) {
              const k = r.requisito.nombre;
              const fila = mapa.get(k) ?? { nombre: k, vencidos: 0, porVencer: 0 };
              fila[campo]++;
              mapa.set(k, fila);
            }
          }
        }
        const porRequisito = [...mapa.values()].sort((a, b) => b.vencidos + b.porVencer - (a.vencidos + a.porVencer));
        setV({ vencidos: porRequisito.reduce((s, x) => s + x.vencidos, 0), porVencer: porRequisito.reduce((s, x) => s + x.porVencer, 0), personas, revisadas: items.length, porRequisito });
      })
      .catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, []);
  return { v, error };
}

/** Una sola línea que dice sobre cuántas personas se calculó. */
function Cobertura({ revisadas, activos }: { revisadas: number; activos: number }) {
  return (
    <p style={{ margin: '6px 0 0', fontSize: 12.5, color: '#4a5568' }}>
      Revisados {revisadas} de {activos} guardias.
    </p>
  );
}

export default function DocumentosTab({ data }: { data: DashboardRrhh }) {
  const navigate = useNavigate();
  const { v: venc, error: errorVenc } = useVencimientos();
  const totalVenc = venc ? venc.vencidos + venc.porVencer : 0;
  const maxVenc = Math.max(1, ...(venc?.porRequisito ?? []).map((x) => x.vencidos + x.porVencer));
  const doc = data.documentacion;
  const conFaltantes = doc.personasConFaltantes.length;
  const completas = Math.max(0, doc.conCarpeta - conFaltantes);
  const pct = doc.leida ? doc.porcentajeConCarpeta : null;
  const maxFalta = Math.max(1, ...doc.faltantesPorTipo.map((f) => f.faltan));
  // Con pocas personas revisadas, «0 vencidos» no es una buena noticia: queda en gris y dice cuántas se revisaron.
  const pocaCobertura = !!venc && venc.revisadas < doc.activos * 0.8;
  const verGuardias = (filtros: Parameters<typeof estadoGuardias>[0]) => navigate('/rrhh/guardias', estadoGuardias(filtros));
  const faltantes = doc.faltantesPorTipo.map((f) => f.etiqueta);
  const verVencidos = () => navigate('/rrhh/cumplimiento', { state: { filtroAlertas: ['VENCIDO', 'POR_VENCER'] } });

  return (
    <div className="dash-pila">
      {!doc.leida && (
        <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#975a16', borderRadius: 10, padding: '12px 16px', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 260px' }}>Aún no se ha leído Drive. Sincroniza en Guardias para ver las cifras de carpetas.</span>
          <button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/rrhh/guardias')}>Ir a Guardias</button>
        </div>
      )}

      <KpiFila className="rd-kpis6">
        <Contador titulo="Personal en servicio" valor={doc.activos} color="#2b6cb0" detalle="Guardias y supervisores" />
        <Contador
          titulo="Avance documental" valor={pct === null ? '—' : `${num1(pct)}%`}
          color={pct === null ? '#718096' : pct >= 80 ? '#2f855a' : pct >= 50 ? '#b7791f' : '#c53030'}
          detalle={pct === null ? 'Sin lectura de Drive aún' : `${doc.conCarpeta} de ${doc.activos} en servicio con carpeta`}
        />
        <Contador titulo="Carpeta completa" valor={doc.leida ? completas : '—'} color={completas > 0 ? '#2f855a' : '#718096'} detalle="Cédula, contrato y certificados" onClick={doc.leida && completas > 0 ? () => verGuardias(FILTRO_GUARDIAS.conCarpetaCompleta) : undefined} />
        <Contador titulo="Con faltantes" valor={doc.leida ? conFaltantes : '—'} color={conFaltantes > 0 ? '#b7791f' : '#718096'} detalle="Les falta algún documento" onClick={doc.leida && conFaltantes > 0 ? () => verGuardias(FILTRO_GUARDIAS.conFaltantes(faltantes)) : undefined} />
        <Contador titulo="Sin carpeta" valor={doc.leida ? doc.sinCarpeta : '—'} color={doc.leida && doc.sinCarpeta > 0 ? '#c53030' : '#718096'} detalle="No se encontró su carpeta" onClick={doc.leida && doc.sinCarpeta > 0 ? () => verGuardias(FILTRO_GUARDIAS.sinCarpeta) : undefined} />
        <Contador
          titulo="Vencidos o por vencer" valor={venc ? totalVenc : '—'}
          color={!venc ? '#718096' : venc.vencidos > 0 ? '#c53030' : venc.porVencer > 0 ? '#b7791f' : pocaCobertura ? '#718096' : '#2f855a'}
          detalle={venc ? `${venc.vencidos} vencidos · ${venc.porVencer} por vencer${pocaCobertura ? ` · Revisados ${venc.revisadas} de ${doc.activos}` : ''}` : errorVenc ? 'No se pudo leer Cumplimiento' : 'Cargando…'}
          onClick={totalVenc > 0 ? verVencidos : () => navigate('/rrhh/cumplimiento')}
        />
      </KpiFila>

      <div className="dash-grid dash-grid--3">
        <Tarjeta titulo="Cómo está la documentación" hint={doc.leida ? `Según su carpeta en Drive. Última lectura: ${fechaHora(doc.ultimaLectura)}.` : 'Según su carpeta en Drive.'}>
          {!doc.leida ? (
            <SinDatos texto="Se verá cuando se lea Drive por primera vez." />
          ) : (
            <BarraApilada
              vacio="Sin personal en servicio."
              partes={[
                { key: 'ok', etiqueta: 'Carpeta completa', valor: completas, color: '#2f855a' },
                { key: 'falta', etiqueta: 'Carpeta con documentos faltantes', valor: conFaltantes, color: '#d97706' },
                { key: 'sin', etiqueta: 'Sin carpeta', valor: doc.sinCarpeta, color: '#c53030' },
              ]}
            />
          )}
        </Tarjeta>

        <Tarjeta titulo="Documentos clave que faltan" hint="Entre quienes tienen carpeta, cuántos no tienen cada documento.">
          {!doc.leida ? (
            <SinDatos texto="Se verá cuando se lea Drive por primera vez." />
          ) : doc.conCarpeta === 0 ? (
            <SinDatos texto="Ninguna persona tiene carpeta todavía." />
          ) : (
            <>
              {[...doc.faltantesPorTipo].sort((a, b) => b.faltan - a.faltan).map((f) => {
                const barra = (
                  <BarraH
                    etiqueta={f.etiqueta}
                    valor={f.faltan}
                    max={maxFalta}
                    color={f.faltan > 0 ? '#d97706' : '#2f855a'}
                    detalle={f.faltan === 0 ? 'Nadie lo debe' : `Lo debe${f.faltan === 1 ? '' : 'n'} ${plural(f.faltan, 'persona', 'personas')} de ${doc.conCarpeta} ›`}
                  />
                );
                return f.faltan > 0
                  ? <button key={f.tipo} type="button" className="rd-fila-ver" title="Ver quiénes son en Guardias" onClick={() => verGuardias(FILTRO_GUARDIAS.conFaltantes([f.etiqueta]))}>{barra}</button>
                  : <div key={f.tipo}>{barra}</div>;
              })}
            </>
          )}
        </Tarjeta>

        <Tarjeta
          titulo="Documentos vencidos o por vencer"
          hint="Requisitos con fecha de vencimiento de cada entidad."
          accion={<button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/rrhh/cumplimiento')}>Cumplimiento →</button>}
        >
          {!venc ? (
            <SinDatos texto={errorVenc ? 'No se pudo leer Cumplimiento. Recarga la página.' : 'Cargando…'} />
          ) : venc.revisadas === 0 ? (
            <SinDatos texto="Ningún guardia está asignado a una entidad con requisitos." />
          ) : totalVenc === 0 ? (
            // Solo se dice «todo bien» en verde si se revisó a casi todos; si no, queda en ámbar con la cobertura.
            venc.revisadas >= doc.activos * 0.8 ? (
              <>
                <p style={{ margin: 0, fontSize: 13, color: '#2f855a', fontWeight: 600 }}>Ningún documento vencido ni por vencer.</p>
                <Cobertura revisadas={venc.revisadas} activos={doc.activos} />
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: 13, color: '#4a5568', fontWeight: 600 }}>Sin vencidos entre los revisados.</p>
                <Cobertura revisadas={venc.revisadas} activos={doc.activos} />
              </>
            )
          ) : (
            <>
              <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#4a5568' }}>
                <strong style={{ color: '#c53030' }}>{venc.vencidos}</strong> vencidos · <strong style={{ color: '#b7791f' }}>{venc.porVencer}</strong> por vencer · {plural(venc.personas, 'guardia afectado', 'guardias afectados')}
              </p>
              {venc.porRequisito.slice(0, 6).map((x) => (
                <button key={x.nombre} type="button" className="rd-fila-ver" title="Ver quiénes son en Cumplimiento"
                  onClick={() => navigate('/rrhh/cumplimiento', { state: { filtroAlertas: ['VENCIDO', 'POR_VENCER'], buscar: x.nombre } })}>
                  <BarraH etiqueta={x.nombre} valor={x.vencidos + x.porVencer} max={maxVenc} color={x.vencidos > 0 ? '#c53030' : '#d97706'} detalle={`${x.vencidos} vencidos · ${x.porVencer} por vencer ›`} />
                </button>
              ))}
              <Cobertura revisadas={venc.revisadas} activos={doc.activos} />
            </>
          )}
        </Tarjeta>
      </div>

      <div className="dash-grid dash-grid--2">
        <Tarjeta titulo={`Sin carpeta (${doc.sinCarpeta})`} hint="Personal en servicio al que no se le encontró carpeta en Drive.">
          {!doc.leida ? (
            <SinDatos texto="Se verá cuando se lea Drive por primera vez." />
          ) : doc.personasSinCarpeta.length === 0 ? (
            <SinDatos texto="Todas las personas activas tienen carpeta." />
          ) : (
            <details>
              <summary style={resumenDetalles}>Ver {plural(doc.personasSinCarpeta.length, 'nombre', 'nombres')}</summary>
              <button type="button" className="btn-secondary" style={{ ...botonPeq, marginTop: 6 }} onClick={() => verGuardias(FILTRO_GUARDIAS.sinCarpeta)}>Abrir en Guardias →</button>
              <ul style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
                {doc.personasSinCarpeta.map((p) => <li key={p.id}>{p.nombre}</li>)}
              </ul>
            </details>
          )}
        </Tarjeta>
        <Tarjeta titulo={`Con documentos faltantes (${conFaltantes})`} hint="Tienen carpeta, pero le falta cédula, contrato o certificados.">
          {!doc.leida ? (
            <SinDatos texto="Se verá cuando se lea Drive por primera vez." />
          ) : conFaltantes === 0 ? (
            <SinDatos texto="Nadie con carpeta tiene documentos faltantes." />
          ) : (
            <details>
              <summary style={resumenDetalles}>Ver {plural(conFaltantes, 'persona', 'personas')}</summary>
              <button type="button" className="btn-secondary" style={{ ...botonPeq, marginTop: 6 }} onClick={() => verGuardias(FILTRO_GUARDIAS.conFaltantes(faltantes))}>Abrir en Guardias →</button>
              <ul style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
                {doc.personasConFaltantes.map((p) => <li key={p.id}><strong>{p.nombre}</strong>: falta {p.faltan.join(', ')}</li>)}
              </ul>
            </details>
          )}
        </Tarjeta>
      </div>
    </div>
  );
}
