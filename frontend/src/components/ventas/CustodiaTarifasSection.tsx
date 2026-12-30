import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import NumInput from './cotizador/NumInput';
import { useToast } from '../../contexts/ToastContext';
import { getUser } from '../../services/auth.service';
import { usePermissions } from '../../hooks/usePermissions';
import {
  getHistorialTarifas, getTarifasEditables, guardarTarifasCustodia,
  type CambioTarifaCustodia, type OrigenTarifas,
} from '../../services/cotizador-custodia.service';
import { TIPOS_CUSTODIA, type ExtraCustodia, type TarifasCustodia, type TipoCustodia } from '../../utils/cotizador/custodia';
import '../../styles/custodia.css';
import './tarifas-movil.css';

const mensajeDe = (err: any, porDefecto: string) => {
  const m = err?.response?.data?.message;
  return (Array.isArray(m) ? m[0] : m) || porDefecto;
};

const dinero = (n: number, dec = 2) => `$${n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: dec })}`;
const hoyEcuador = () => new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
const cuando = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const nuevoId = () => `extra-${Math.random().toString(36).slice(2, 8)}`;

const HISTORIAL_VACIO: CambioTarifaCustodia[] = [];

// Costos con los que el Cotizador calcula una custodia (Ventas y Contabilidad → «Tarifas de custodia»). Es UNA sola
// configuración que se edita desde Ventas (administrador o gerente) y desde Contabilidad (quien tiene escritura).
export default function CustodiaTarifasSection({ puedeEditar, origen = 'ventas' }: { puedeEditar: boolean; origen?: OrigenTarifas }) {
  const { showToast } = useToast();
  const { canWrite, tieneModulo } = usePermissions();
  const rol = getUser()?.role ?? '';
  const puede = puedeEditar && (origen === 'contabilidad' || rol === 'ADMIN' || rol === 'MANAGER');
  const [t, setT] = useState<TarifasCustodia | null>(null);
  const [original, setOriginal] = useState<TarifasCustodia | null>(null);
  const [historial, setHistorial] = useState<CambioTarifaCustodia[]>(HISTORIAL_VACIO);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cargarHistorial = useCallback(() => {
    getHistorialTarifas(origen)
      .then(setHistorial)
      .catch((err) => { console.error(err); setError(mensajeDe(err, 'No se pudo cargar el historial de cambios.')); });
  }, [origen]);

  useEffect(() => {
    getTarifasEditables(origen)
      .then((d) => { setT(d); setOriginal(d); })
      .catch((err) => { console.error(err); setError(mensajeDe(err, 'No se pudieron cargar las tarifas.')); });
    cargarHistorial();
  }, [origen, cargarHistorial]);

  const hoy = hoyEcuador();
  const vigente = (tipo: string) =>
    (t?.pagos ?? []).filter((p) => p.tipo === tipo && p.vigenteDesde <= hoy).sort((a, b) => b.vigenteDesde.localeCompare(a.vigenteDesde))[0];
  const verPagos = origen === 'contabilidad' || (tieneModulo('CUSTODIAS') && canWrite('CONTABILIDAD'));

  const cfh = useColumnFilters<CambioTarifaCustodia>(historial, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', getValue: (c) => c.fecha },
    { key: 'usuario', etiqueta: 'Quién', tipo: 'valores', getValues: (c) => ({ valor: c.usuario, etiqueta: c.usuario }) },
    { key: 'origen', etiqueta: 'Desde', tipo: 'valores', getValues: (c) => ({ valor: c.origen, etiqueta: c.origen }) },
    { key: 'campo', etiqueta: 'Concepto', tipo: 'valores', getValues: (c) => ({ valor: c.campo, etiqueta: c.campo }) },
  ]);

  if (!t || !original) return error ? <ErrorBanner mensaje={error} /> : <p style={{ color: '#888', fontSize: 13 }}>Cargando...</p>;

  const cambiarExtra = (id: string, p: Partial<ExtraCustodia>) =>
    setT({ ...t, extras: t.extras.map((e) => (e.id === id ? { ...e, ...p } : e)) });

  const guardar = async () => {
    const cambios = Object.fromEntries(
      (Object.keys(t) as (keyof TarifasCustodia)[])
        .filter((k) => k !== 'pagos' && JSON.stringify(t[k]) !== JSON.stringify(original[k]))
        .map((k) => [k, t[k]]),
    ) as Partial<TarifasCustodia>;
    if (Object.keys(cambios).length === 0) { showToast('No hay cambios que guardar.', 'success'); return; }
    setGuardando(true);
    setError('');
    try {
      const d = await guardarTarifasCustodia(origen, cambios);
      setT(d);
      setOriginal(d);
      cargarHistorial();
      showToast('Tarifas de custodia guardadas.', 'success');
    } catch (err) {
      console.error(err);
      setError(mensajeDe(err, 'No se pudieron guardar las tarifas. Intenta de nuevo.'));
    } finally {
      setGuardando(false);
    }
  };

  // El último cambio de cada valor se ve al pasar el cursor; la lista completa está en el historial.
  const ultimo = (campo: string) => {
    const u = historial.find((c) => c.campo === campo);
    return u ? `Último cambio: ${u.usuario}, ${cuando(u.fecha)}, desde ${u.origen}` : undefined;
  };
  const num = (clave: keyof TarifasCustodia, etiqueta: string, nota?: ReactNode, max?: number) => (
    <div className="tcm-fila" title={ultimo(etiqueta)}>
      <span className="tcm-nombre">{etiqueta}{nota && <small>{nota}</small>}</span>
      <NumInput value={t[clave] as number} min={0} max={max} disabled={!puede} ariaLabel={etiqueta} onCommit={(n) => setT({ ...t, [clave]: n ?? 0 })} />
    </div>
  );
  const porKm = t.rendimientoKmGalon > 0 ? t.combustibleGalon / t.rendimientoKmGalon : 0;
  const pagos = (Object.keys(TIPOS_CUSTODIA) as TipoCustodia[]).map((tipo) => {
    const v = vigente(tipo);
    return `${TIPOS_CUSTODIA[tipo]} ${v ? dinero(v.valorPorPersona) : 'sin definir'}`;
  });

  return (
    <div className="cfg-custodia">
      <ErrorBanner mensaje={error} />
      {!puede && (
        <p className="cfg-aviso-lectura" role="note">
          <strong>Solo lectura.</strong> Estas tarifas son costos internos: las cambia un administrador o gerente en Ventas, o quien tiene permiso de editar en Contabilidad.
        </p>
      )}
      {origen === 'contabilidad' ? (
        <div className="tarifas-intro">
          <div>
            <h2>Costos del cotizador</h2>
            <p>Los usan el cotizador de Ventas y el borrador de precio. Las cotizaciones ya guardadas no cambian.</p>
          </div>
        </div>
      ) : (
        <p className="tcm-pagos">
          Personal, por persona y viaje: {pagos.join(', ')}. Se cambia en Contabilidad.
          {verPagos && <> <Link to="/contabilidad/configuracion?pestana=tarifas">Cambiar</Link></>}
        </p>
      )}

      <div className="tcm-grupos">
        <fieldset className="tcm-grupo">
          <legend>Vehículo y combustible</legend>
          {num('combustibleGalon', 'Combustible ($/galón)')}
          {num('rendimientoKmGalon', 'Rendimiento (km/galón)', `= ${dinero(porKm, 4)} por km, ida y regreso`)}
          {num('mantenimientoKm', 'Mantenimiento propio ($/km)')}
          {num('depreciacionKm', 'Depreciación propia ($/km)')}
          {num('alquilerDia', 'Alquiler del vehículo ($/día)')}
          {num('seguroAlquilerDia', 'Seguro del alquiler ($/día)')}
          {num('cargoKmAlquilado', 'Cargo por km alquilado ($/km)')}
          {num('esperaVehiculoHora', 'Espera del vehículo ($/hora)')}
        </fieldset>

        <fieldset className="tcm-grupo">
          <legend>Viáticos y costos fijos</legend>
          {num('comida', 'Alimentación por comida ($)')}
          {num('hospedaje', 'Hospedaje por noche ($)')}
          {num('seguroOperacion', 'Seguro de la operación ($)')}
          {num('administracionFija', 'Administración fija ($)')}
          {num('equipos', 'Equipos y comunicaciones ($)')}
          {num('imprevistosPct', 'Imprevistos (%)', undefined, 100)}
          {num('recargoPct', 'Recargo de ganancia (%)', 'Sobre el costo total; se puede cambiar en cada cálculo.', 300)}
          {num('minAgentes', 'Mínimo de custodios', 'Sin contar choferes.', 20)}
        </fieldset>

        <fieldset className="tcm-grupo">
          <legend>Personal por región</legend>
          <p className="tcm-nota">Se usa solo si el tipo de custodia no tiene tarifa de pago.</p>
          <div className="tcm-fila tcm-con-accion" title={ultimo('Adicional por chofer ($/viaje)')}>
            <span className="tcm-nombre">Adicional por chofer ($/viaje)</span>
            <NumInput value={t.adicionalChofer} min={0} disabled={!puede} ariaLabel="Adicional por chofer ($/viaje)" onCommit={(n) => setT({ ...t, adicionalChofer: n ?? 0 })} />
            <span className="tcm-hueco" />
          </div>
          {t.regiones.map((r, i) => {
            const cambiar = (p: Partial<typeof r>) => setT({ ...t, regiones: t.regiones.map((x, k) => (k === i ? { ...x, ...p } : x)) });
            return (
              <div className="tcm-fila tcm-con-accion" key={i} title={ultimo(`Región ${r.nombre} ($/viaje)`)}>
                <input className="tcm-region" value={r.nombre} disabled={!puede} maxLength={40} aria-label="Nombre de la región" onChange={(e) => cambiar({ nombre: e.target.value })} />
                <NumInput value={r.agente} min={0} disabled={!puede} ariaLabel={`Tarifa por persona en ${r.nombre || 'la región'}`} onCommit={(n) => cambiar({ agente: n ?? 0 })} />
                {puede ? (
                  <button type="button" className="btn-secondary icon-btn" title="Quitar región" aria-label={`Quitar la región ${r.nombre}`} disabled={t.regiones.length <= 1} onClick={() => setT({ ...t, regiones: t.regiones.filter((_, k) => k !== i) })}>
                    <Trash2 size={15} />
                  </button>
                ) : <span className="tcm-hueco" />}
              </div>
            );
          })}
          {puede && (
            <button type="button" className="btn-secondary tcm-agregar" onClick={() => setT({ ...t, regiones: [...t.regiones, { nombre: '', agente: 0 }] })}>
              <Plus size={14} /> Agregar región
            </button>
          )}
        </fieldset>
      </div>

      <fieldset className="tcm-grupo tcm-extras">
        <legend>Extras opcionales</legend>
        <p className="tcm-nota">Se marcan en cada cotización solo si aplican. En los de monto fijo, allí se pone cuántas unidades (noches, horas, km) y el valor es por cada una.</p>
        {t.extras.length > 0 && (
          <div className="tcm-extra tcm-extra-cab" aria-hidden="true">
            <span>Nombre</span>
            <span>Tipo</span>
            <span>Valor</span>
            <span>Unidad</span>
          </div>
        )}
        {t.extras.map((x) => (
          <div className="tcm-extra" key={x.id}>
            <input className="tcm-x-nombre" value={x.nombre} disabled={!puede} maxLength={80} aria-label="Nombre del extra" onChange={(e) => cambiarExtra(x.id, { nombre: e.target.value })} />
            <select className="tcm-x-tipo" value={x.modo} disabled={!puede} aria-label="Tipo de extra" onChange={(e) => cambiarExtra(x.id, { modo: e.target.value as ExtraCustodia['modo'] })}>
              <option value="FIJO">Fijo ($)</option>
              <option value="PORCENTAJE">Porcentaje (%)</option>
            </select>
            <span className="tcm-x-valor">
              <NumInput value={x.valor} min={0} max={x.modo === 'PORCENTAJE' ? 100 : undefined} disabled={!puede} ariaLabel={`Valor de ${x.nombre}`} onCommit={(n) => cambiarExtra(x.id, { valor: n ?? 0 })} />
            </span>
            <label className={`tcm-x-unidad${x.modo === 'PORCENTAJE' ? ' tcm-x-no-aplica' : ''}`}>
              <span>Unidad</span>
              <input value={x.modo === 'PORCENTAJE' ? '' : x.unidad} disabled={!puede || x.modo === 'PORCENTAJE'} maxLength={30} placeholder={x.modo === 'PORCENTAJE' ? 'No aplica' : 'noche, hora, km'} onChange={(e) => cambiarExtra(x.id, { unidad: e.target.value })} />
            </label>
            {puede ? (
              <button type="button" className="btn-secondary icon-btn tcm-x-quitar" title="Quitar extra" aria-label={`Quitar ${x.nombre}`} onClick={() => setT({ ...t, extras: t.extras.filter((e) => e.id !== x.id) })}>
                <Trash2 size={15} />
              </button>
            ) : <span />}
          </div>
        ))}
        {puede && (
          <button type="button" className="btn-secondary tcm-agregar" onClick={() => setT({ ...t, extras: [...t.extras, { id: nuevoId(), nombre: '', modo: 'FIJO', valor: 0, unidad: '' }] })}>
            <Plus size={14} /> Agregar extra
          </button>
        )}
      </fieldset>

      {puede && (
        <div className="cfg-guardar">
          <button type="button" className="auth-btn" disabled={guardando} onClick={guardar}>
            {guardando ? 'Guardando...' : 'Guardar tarifas'}
          </button>
        </div>
      )}

      <details className="tarifas-plegado">
      <summary>Historial de cambios de costos ({historial.length})</summary>
      <ChipsFiltros cf={cfh} />
      {historial.length === 0 ? (
        <div className="empty-state"><div>Todavía nadie ha cambiado estas tarifas.</div></div>
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table tabla-compacta">
            <thead>
              <tr>
                <th>Fecha <ColumnFilter cf={cfh} col="fecha" orden={cfh.ordenDe('fecha')} /></th>
                <th>Quién <ColumnFilter cf={cfh} col="usuario" orden={cfh.ordenDe('usuario')} /></th>
                <th>Desde <ColumnFilter cf={cfh} col="origen" orden={cfh.ordenDe('origen')} /></th>
                <th>Concepto <ColumnFilter cf={cfh} col="campo" orden={cfh.ordenDe('campo')} /></th>
                <th>Antes</th>
                <th>Después</th>
              </tr>
            </thead>
            <tbody>
              {cfh.filas.length === 0 && <FilaSinResultados columnas={6} mensaje="No hay cambios con esos filtros." onLimpiar={cfh.limpiar} />}
              {cfh.filas.map((c, i) => (
                <tr className="tcm-cambio" key={`${c.fecha}-${c.campo}-${i}`}>
                  <td>{cuando(c.fecha)}</td>
                  <td>{c.usuario}</td>
                  <td>{c.origen}</td>
                  <td>{c.campo}</td>
                  <td>{c.antes.replace('.', ',')}</td>
                  <td><strong>{c.despues.replace('.', ',')}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </details>
    </div>
  );
}
