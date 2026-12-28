import AyudaTermino from '../../../components/common/AyudaTermino';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import SelectorSupervisores from '../../../components/operaciones/SelectorSupervisores';
import { getPersonasSupervisor } from '../../../services/supervision.service';
import type { PersonaSupervisor } from '../../../types/supervision';
import { getEconomiaContrato, guardarEconomiaContrato, type ArmasAsignadas } from '../../../services/contratacion-publica.service';
import { PROVINCIAS } from '../../../utils/entidadClasificacion';
import './contratoEconomia.css';

// «Datos de la orden» (2026-12-15): lo que el informe mensual de Gerencia necesita de cada orden de compra y que el contrato
// no tenía: dónde se presta el servicio, cuántos puestos y de cuántas horas, armamento, duración y CUR emitidos.

const REGIONES: [string, string][] = [['COSTA', 'Costa'], ['SIERRA', 'Sierra'], ['AMAZONIA', 'Amazonía'], ['INSULAR', 'Insular']];
const ARMAMENTO: [string, string][] = [['LETAL', 'Con arma letal'], ['FOGUEO', 'Con arma de fogueo'], ['TRAUMATICO', 'Con arma traumática'], ['SIN_ARMA', 'Sin arma'], ['MOVIL', 'Arma móvil']];
const REGION_DE_PROVINCIA: Record<string, string> = {
  Esmeraldas: 'COSTA', Manabí: 'COSTA', Guayas: 'COSTA', 'Los Ríos': 'COSTA', 'Santa Elena': 'COSTA', 'El Oro': 'COSTA',
  Carchi: 'SIERRA', Imbabura: 'SIERRA', Pichincha: 'SIERRA', Cotopaxi: 'SIERRA', Tungurahua: 'SIERRA', Chimborazo: 'SIERRA', Bolívar: 'SIERRA', Cañar: 'SIERRA', Azuay: 'SIERRA', Loja: 'SIERRA', 'Santo Domingo de los Tsáchilas': 'SIERRA',
  Sucumbíos: 'AMAZONIA', Napo: 'AMAZONIA', Orellana: 'AMAZONIA', Pastaza: 'AMAZONIA', 'Morona Santiago': 'AMAZONIA', 'Zamora Chinchipe': 'AMAZONIA', Galápagos: 'INSULAR',
};

const TIPOS_ARMA: [string, string][] = [['REVOLVER', 'Revólver'], ['PISTOLA', 'Pistola'], ['ESCOPETA', 'Escopeta'], ['OTRA', 'Otra']];
const CLASES_ARMA: [string, string][] = [['LETAL', 'Letal'], ['LETAL_MOVIL', 'Letal móvil'], ['FOGUEO', 'Fogueo'], ['TRAUMATICA', 'Traumática'], ['SIN_CLASE', 'Sin clasificar']];

/** Armas que Operaciones tiene asignadas a los puestos de la orden, solo lectura. */
function ArmasDeLaOrden({ a }: { a: ArmasAsignadas | null }) {
  const fila = (titulo: string, pares: [string, string][], datos: Record<string, number>) => {
    const con = pares.filter(([k]) => (datos[k] ?? 0) > 0);
    return (
      <div className="orden-armas-fila">
        <span className="orden-armas-titulo">{titulo}</span>
        {con.length === 0 ? <span className="orden-armas-nada">—</span> : con.map(([k, l]) => <span key={k} className="orden-armas-chip">{l} <strong>{datos[k]}</strong></span>)}
      </div>
    );
  };
  return (
    <div className="orden-armas" aria-label="Armas de la orden">
      <div className="orden-armas-cab">
        <strong>Armas de la orden</strong>
        <span>{a && a.total > 0 ? `${a.total} ${a.total === 1 ? 'arma asignada' : 'armas asignadas'} en ${a.puestosConArma} de ${a.puestos} ${a.puestos === 1 ? 'puesto' : 'puestos'}` : 'Sin armas asignadas todavía'}</span>
      </div>
      {a && a.total > 0 && (<>{fila('Por tipo', TIPOS_ARMA, a.porTipo)}{fila('Por clase', CLASES_ARMA, a.porClase)}</>)}
      <p className="orden-armas-ayuda">Salen del inventario de Operaciones: para cambiarlas, asígnalas o retíralas allá.</p>
    </div>
  );
}

export default function ContratoEconomiaModal({ contratoId, numero, onClose, onSaved }: { contratoId: number; numero: string; onClose: () => void; onSaved: () => void }) {
  const [cargando, setCargando] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const [lugar, setLugar] = useState('');
  const [provincia, setProvincia] = useState('');
  const [region, setRegion] = useState('');
  const [puestos, setPuestos] = useState('');
  const [horas, setHoras] = useState('');
  const [armamento, setArmamento] = useState('');
  const [duracion, setDuracion] = useState('');
  const [cur, setCur] = useState('');
  const [supervisor, setSupervisor] = useState('');
  // El supervisor se elige del padrón (uno o dos). Lo que venía escrito del Excel se muestra aparte y se conserva si no se elige a nadie.
  const [personas, setPersonas] = useState<PersonaSupervisor[]>([]);
  const [elegidos, setElegidos] = useState<number[] | null>(null);
  useEffect(() => {
    getPersonasSupervisor().then(setPersonas).catch((err) => { console.error(err); setPersonas([]); });
  }, []);
  const partes = supervisor.split(' - ').map((p) => p.trim()).filter(Boolean);
  const reconocidos = partes.map((p) => personas.find((x) => x.nombre === p)?.id).filter((x): x is number => x != null);
  const ids = elegidos ?? (reconocidos.length === partes.length ? reconocidos : []);
  const anotado = elegidos === null && partes.length > reconocidos.length ? supervisor : '';
  const elegirSupervisores = (nuevos: number[]) => {
    setElegidos(nuevos);
    setSupervisor(nuevos.map((i) => personas.find((x) => x.id === i)?.nombre).filter(Boolean).join(' - '));
  };
  const [observacion, setObservacion] = useState('');
  const [baja, setBaja] = useState(false);
  // Armas de la orden: solo lectura, salen del inventario de Operaciones (2026-12-18). Ya no se escriben a mano.
  const [asignadas, setAsignadas] = useState<ArmasAsignadas | null>(null);
  // Columnas del Excel del área (v2): factura mensual, variaciones del CUR y estado que anotó el área.
  const [facturaMensual, setFacturaMensual] = useState('');
  const [varEmision, setVarEmision] = useState('');
  const [varDesembolso, setVarDesembolso] = useState('');
  const [estadoArea, setEstadoArea] = useState('');

  useEffect(() => {
    getEconomiaContrato(contratoId)
      .then((e) => {
        setLugar(e.lugarServicio ?? ''); setProvincia(e.provincia ?? ''); setRegion(e.region ?? '');
        setPuestos(e.puestosContratados != null ? String(e.puestosContratados) : ''); setHoras(e.horasServicio != null ? String(e.horasServicio) : '');
        setArmamento(e.armamento ?? ''); setDuracion(e.duracionMeses != null ? String(e.duracionMeses) : ''); setCur(e.curDevengado != null ? String(e.curDevengado) : '');
        setSupervisor(e.supervisor ?? ''); setObservacion(e.observacion ?? ''); setBaja(e.baja);
        setAsignadas(e.armasAsignadas ?? null);
        // El Excel trae decimales largos (26302.0156): se redondea a centavos para que el campo no marque error.
        const d2 = (v: number | null) => (v != null ? String(Math.round(v * 100) / 100) : '');
        setFacturaMensual(d2(e.facturaMensualArea)); setVarEmision(d2(e.variacionEmisionCur)); setVarDesembolso(d2(e.variacionDesembolso)); setEstadoArea(e.estadoArea ?? '');
      })
      .catch((err) => { console.error(err); setError('No se pudieron cargar los datos de la orden. Cierra la ventana e inténtalo de nuevo.'); })
      .finally(() => setCargando(false));
  }, [contratoId]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const elegirProvincia = (p: string) => {
    setProvincia(p);
    // La región se propone sola desde la provincia; se puede cambiar.
    if (p && REGION_DE_PROVINCIA[p]) setRegion(REGION_DE_PROVINCIA[p]);
  };

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setError('');
    try {
      await guardarEconomiaContrato(contratoId, {
        lugarServicio: lugar.trim() || null, provincia: provincia || null, region: region || null,
        puestosContratados: puestos.trim() ? Number(puestos) : null, horasServicio: horas.trim() ? Number(horas) : null,
        armamento: armamento || null, duracionMeses: duracion.trim() ? Number(duracion) : null, curDevengado: cur.trim() ? Number(cur) : null,
        supervisor: supervisor.trim() || null, observacion: observacion.trim() || null, baja,
        facturaMensualArea: facturaMensual.trim() ? Number(facturaMensual) : null,
        variacionEmisionCur: varEmision.trim() ? Number(varEmision) : null,
        variacionDesembolso: varDesembolso.trim() ? Number(varDesembolso) : null,
        estadoArea: estadoArea.trim() || null,
      });
      onSaved();
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.message || 'No se pudieron guardar los datos de la orden.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Datos de la orden · {numero}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ fontSize: '0.82rem', color: '#718096', margin: '0 0 10px' }}>
              Estos datos alimentan el informe mensual del Dashboard (por región, por horas del servicio, puestos contratados y CUR). Todos son opcionales.
            </p>
            {cargando ? <div className="loading-state">Cargando...</div> : (
              <>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: '1 1 170px' }}>
                    <label>Lugar del servicio</label>
                    <input type="text" value={lugar} onChange={(e) => setLugar(e.target.value)} placeholder="Ej: Quinindé" maxLength={80} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 170px' }}>
                    <label>Provincia</label>
                    <select value={provincia} onChange={(e) => elegirProvincia(e.target.value)}>
                      <option value="">-- Sin provincia --</option>
                      {PROVINCIAS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label>Región</label>
                    <select value={region} onChange={(e) => setRegion(e.target.value)}>
                      <option value="">-- Sin región --</option>
                      {REGIONES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label>Puestos contratados</label>
                    <input type="number" min={0} value={puestos} onChange={(e) => setPuestos(e.target.value)} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label>Horas del servicio</label>
                    <input type="number" min={1} max={24} value={horas} onChange={(e) => setHoras(e.target.value)} placeholder="24, 12, 10 u 8" />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 200px' }}>
                    <label>Armamento</label>
                    <select value={armamento} onChange={(e) => setArmamento(e.target.value)}>
                      <option value="">-- Sin dato --</option>
                      {ARMAMENTO.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label>Duración (meses)</label>
                    <input type="number" min={1} value={duracion} onChange={(e) => setDuracion(e.target.value)} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label>CUR devengados<AyudaTermino termino="CUR" texto="Comprobante único de registro: el número con el que la entidad pública registra en su sistema financiero lo que le debe a Gemeseg por cada mes de servicio. Sin CUR, la entidad todavía no puede pagar ese mes." /></label>
                    <input type="number" min={0} value={cur} onChange={(e) => setCur(e.target.value)} />
                    <small style={{ color: '#718096' }}>Dato anterior. El CUR de cada mes se registra en la pestaña «Cobros» de la orden.</small>
                  </div>
                  <div className="form-group" style={{ flex: '1 1 200px' }}>
                    <label htmlFor="orden-supervisor">Supervisor</label>
                    <SelectorSupervisores id="orden-supervisor" value={ids} onChange={elegirSupervisores} personas={personas} provincia={provincia || undefined} />
                    {anotado && <small style={{ color: '#718096' }}>Anotado en el Excel: {anotado}</small>}
                  </div>
                </div>
                <ArmasDeLaOrden a={asignadas} />
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label>Factura mensual (USD)</label>
                    <input type="number" min={0} step="0.01" value={facturaMensual} onChange={(e) => setFacturaMensual(e.target.value)} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label title="Número que el área anota; su regla está por confirmar">Variación emisión CUR</label>
                    <input type="number" step="0.01" value={varEmision} onChange={(e) => setVarEmision(e.target.value)} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label title="Número que el área anota; su regla está por confirmar">Variación desembolso</label>
                    <input type="number" step="0.01" value={varDesembolso} onChange={(e) => setVarDesembolso(e.target.value)} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 200px' }}>
                    <label>Estado según el área</label>
                    <input type="text" value={estadoArea} onChange={(e) => setEstadoArea(e.target.value)} maxLength={80} placeholder="Ej: PRÓXIMO A INICIAR" />
                  </div>
                </div>
                <div className="form-group">
                  <label>Observación del área</label>
                  <textarea value={observacion} onChange={(e) => setObservacion(e.target.value)} rows={2} maxLength={500} placeholder="Ej: PENDIENTE FACTURA DE NOVIEMBRE" />
                </div>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.9rem' }}>
                  <input type="checkbox" checked={baja} onChange={(e) => setBaja(e.target.checked)} />
                  Dar de baja por mutuo acuerdo (la orden deja de contar en el informe)
                </label>
              </>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={saving || cargando}>{saving ? 'Guardando...' : 'Guardar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
