import { RegistroFechasContext, useFechasInvalidas } from '../../../components/common/fechasInvalidas';
import { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { createContrato, updateContrato, getEntidadesPublicas } from '../../../services/contratacion-publica.service';
import type { CPContrato, CPEntidadPublica } from '../../../types/contratacion-publica';
import BuscadorSelect from '../../../components/common/BuscadorSelect';
import AyudaTermino from '../../../components/common/AyudaTermino';
import DateInput from '../../../components/common/DateInput';
import EntidadFormModal from '../../../components/entidades/EntidadFormModal';
import { useSinHistoricas } from '../../../components/entidades/useSinHistoricas';
import { useModuloContratos } from '../../../hooks/useModuloContratos';
import { useDescartarCambios } from '../../../hooks/useDescartarCambios';

/**
 * Crear o editar un contrato de seguridad, en ventana. Antes era una página aparte
 * (`/operaciones/contratos/nuevo` y `/:id/editar`); esas direcciones ahora abren esta ventana
 * sobre la lista o el detalle.
 */
export default function ContratoFormModal({
  contrato,
  onClose,
  onSaved,
}: {
  /** null = contrato nuevo. */
  contrato: CPContrato | null;
  onClose: () => void;
  /** Recibe el contrato guardado (con su id) para que quien llama decida a dónde ir o qué recargar. */
  onSaved: (guardado: CPContrato) => void;
}) {
  const fechasMalas = useFechasInvalidas();
  // «+ Nueva entidad»: crear una entidad sin salir del contrato, con el permiso del módulo desde donde se trabaja.
  const puedeCrearEntidad = useModuloContratos().puedeEditar;
  const [creandoEntidad, setCreandoEntidad] = useState(false);
  const [entidades, setEntidades] = useState<CPEntidadPublica[]>([]);
  const [errorEntidades, setErrorEntidades] = useState(false);
  const [cargandoEntidades, setCargandoEntidades] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  const [entidadId, setEntidadId] = useState(contrato ? String(contrato.entidadId) : '');
  const [numero, setNumero] = useState(contrato?.numero ?? '');
  const [objeto, setObjeto] = useState(contrato?.objeto ?? '');
  const [referenciaProceso, setReferenciaProceso] = useState(contrato?.referenciaProceso ?? '');
  const [fechaInicio, setFechaInicio] = useState(contrato ? contrato.fechaInicio.slice(0, 10) : '');
  const [fechaFin, setFechaFin] = useState(contrato ? contrato.fechaFin.slice(0, 10) : '');
  const [valorTotal, setValorTotal] = useState(contrato?.valorTotal != null ? String(contrato.valorTotal) : '');
  const [tipoCompra, setTipoCompra] = useState(contrato?.tipoCompra ?? '');
  const [diaCorte, setDiaCorte] = useState(contrato?.diaCorte != null ? String(contrato.diaCorte) : '');
  const dia = (v?: string | null) => (v ? v.slice(0, 10) : '');
  const [fechaEmision, setFechaEmision] = useState(dia(contrato?.fechaEmisionOrden));
  const [fechaAceptacion, setFechaAceptacion] = useState(dia(contrato?.fechaAceptacionOrden));
  const [fechaSuscripcion, setFechaSuscripcion] = useState(dia(contrato?.fechaSuscripcionOrden));
  const [plazoDias, setPlazoDias] = useState(contrato?.plazoDias != null ? String(contrato.plazoDias) : '');
  const [administradorNombre, setAdministradorNombre] = useState(contrato?.administradorNombre ?? '');
  const [administradorCargo, setAdministradorCargo] = useState(contrato?.administradorCargo ?? '');

  const { visibles: entidadesVisibles, casilla: casillaInactivas } = useSinHistoricas(entidades, entidadId);

  const cargarEntidades = () => {
    setCargandoEntidades(true);
    setErrorEntidades(false);
    getEntidadesPublicas()
      .then(setEntidades)
      .catch(() => setErrorEntidades(true))
      .finally(() => setCargandoEntidades(false));
  };

  useEffect(() => {
    cargarEntidades();
  }, []);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!entidadId || !numero.trim() || !objeto.trim() || !fechaInicio || !fechaFin) {
      setError('Completa entidad, número, objeto y las fechas de vigencia.');
      return;
    }
    const corte = diaCorte.trim() ? Number(diaCorte) : null;
    if (corte !== null && (!Number.isInteger(corte) || corte < 1 || corte > 31)) {
      setError('El día de corte tiene que ser un número del 1 al 31.');
      return;
    }
    const plazo = plazoDias.trim() ? Number(plazoDias) : null;
    if (plazo !== null && (!Number.isInteger(plazo) || plazo < 1)) {
      setError('El plazo tiene que ser un número de días entero mayor que 0.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        entidadId: Number(entidadId),
        numero: numero.trim(),
        objeto: objeto.trim(),
        referenciaProceso: referenciaProceso.trim() || undefined,
        fechaInicio,
        fechaFin,
        valorTotal: valorTotal.trim() ? Number(valorTotal) : undefined,
        // Texto vacío = borrar el dato (undefined dejaría el anterior).
        tipoCompra: tipoCompra.trim(),
        diaCorte: corte,
        fechaEmisionOrden: fechaEmision || null,
        fechaAceptacionOrden: fechaAceptacion || null,
        fechaSuscripcionOrden: fechaSuscripcion || null,
        plazoDias: plazo,
        administradorNombre: administradorNombre.trim(),
        administradorCargo: administradorCargo.trim(),
      };
      const guardado = contrato ? await updateContrato(contrato.id, payload) : await createContrato(payload);
      onSaved(guardado);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo guardar el contrato.');
    } finally {
      setSaving(false);
    }
  };

  // Cancelar, la X y el clic fuera preguntan «¿Descartar?» si ya se escribió algo.
  const { cerrar, dialogo } = useDescartarCambios(
    { entidadId, numero, objeto, referenciaProceso, fechaInicio, fechaFin, valorTotal, tipoCompra, diaCorte, fechaEmision, fechaAceptacion, fechaSuscripcion, plazoDias, administradorNombre, administradorCargo },
    onClose,
  );

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <>
    <div className="modal-overlay" onClick={cerrar}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{contrato ? 'Editar contrato' : 'Nuevo contrato'}</h3>
          <button type="button" className="modal-close" onClick={cerrar} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}

            <div className="form-group">
              <label>Entidad *</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                  <BuscadorSelect
                    id="contrato-entidad"
                    value={entidadId ? Number(entidadId) : ''}
                    options={entidadesVisibles.map((e) => ({ value: e.id, label: e.nombre, detalle: e.ruc ? `RUC ${e.ruc}` : 'Sin RUC' }))}
                    onChange={(v) => setEntidadId(v === '' ? '' : String(v))}
                    placeholder="Busca por nombre o RUC…"
                    sinOpciones="Todavía no hay entidades: crea una con «+ Nueva entidad»"
                  />
                </div>
                {puedeCrearEntidad && (
                  <button type="button" className="btn-secondary" onClick={() => setCreandoEntidad(true)} style={{ whiteSpace: 'nowrap' }} data-testid="nueva-entidad-btn">
                    + Nueva entidad
                  </button>
                )}
              </div>
              {casillaInactivas}
              {errorEntidades && (
                <div className="form-error" role="alert" style={{ marginTop: 6, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span>No se pudieron cargar las entidades. Reintenta.</span>
                  <button type="button" className="btn-secondary" onClick={cargarEntidades} disabled={cargandoEntidades}>
                    {cargandoEntidades ? 'Cargando...' : 'Reintentar'}
                  </button>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 220px' }}>
                <label>Número de contrato / orden de compra *</label>
                <input type="text" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Ej: CO-2026-045" required />
              </div>
              <div className="form-group" style={{ flex: '1 1 220px' }}>
                <label>Referencia del proceso</label>
                <input type="text" value={referenciaProceso} onChange={(e) => setReferenciaProceso(e.target.value)} placeholder="Ej: código SERCOP" />
              </div>
            </div>

            <div className="form-group">
              <label>Objeto del servicio *</label>
              <textarea value={objeto} onChange={(e) => setObjeto(e.target.value)} rows={2} placeholder="Descripción del servicio de seguridad contratado" required />
            </div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Fecha de inicio *</label>
                <DateInput value={fechaInicio} onChange={setFechaInicio} required />
              </div>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Fecha de fin *</label>
                <DateInput value={fechaFin} onChange={setFechaFin} min={fechaInicio || undefined} required />
              </div>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Valor total (opcional)</label>
                <input type="number" step="0.01" min="0" value={valorTotal} onChange={(e) => setValorTotal(e.target.value)} placeholder="0.00" />
              </div>
            </div>

            <p style={{ fontSize: '0.8rem', color: '#718096', margin: '4px 0 8px' }}>
              Para el informe mensual (opcional): cómo se compró y quién administra el contrato en la entidad.
            </p>
            <div className="form-group">
              <label>Tipo de compra</label>
              <input type="text" value={tipoCompra} onChange={(e) => setTipoCompra(e.target.value)} placeholder="Ej: Compra por catálogo electrónico" />
            </div>
            <div className="form-group">
              <label>Día en que empieza el ciclo mensual</label>
              <input type="number" min={1} max={31} value={diaCorte} onChange={(e) => setDiaCorte(e.target.value)} placeholder="Ej: 24 (vacío = mes calendario)" style={{ maxWidth: 260 }} />
              <small style={{ color: '#718096' }}>
                Con 24, el ciclo de septiembre va del 24 de agosto al 23 de septiembre y se llama «septiembre» (por el mes en que termina).
                Se ve en las solicitudes, los avisos, el revisor y el informe. Una entidad con contratos de cortes distintos sigue por mes calendario.
              </small>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Emisión de la orden<AyudaTermino termino="Emisión" texto="El día en que la entidad emitió la orden de compra o el contrato." /></label>
                <DateInput value={fechaEmision} onChange={setFechaEmision} />
              </div>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Aceptación<AyudaTermino termino="Aceptación" texto="El día en que Gemeseg aceptó la orden (por ejemplo, en el portal de compras públicas)." /></label>
                <DateInput value={fechaAceptacion} onChange={setFechaAceptacion} />
              </div>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Suscripción<AyudaTermino termino="Suscripción" texto="El día en que se firmó el contrato." /></label>
                <DateInput value={fechaSuscripcion} onChange={setFechaSuscripcion} />
              </div>
              <div className="form-group" style={{ flex: '1 1 120px' }}>
                <label>Plazo (días)</label>
                <input type="number" min={1} value={plazoDias} onChange={(e) => setPlazoDias(e.target.value)} placeholder="Ej: 365" />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 260px' }}>
                <label>Administrador del contrato</label>
                <input type="text" value={administradorNombre} onChange={(e) => setAdministradorNombre(e.target.value)} placeholder="Ej: Ing. Geovanny Alzamora A." />
              </div>
              <div className="form-group" style={{ flex: '1 1 200px' }}>
                <label>Cargo</label>
                <input type="text" value={administradorCargo} onChange={(e) => setAdministradorCargo(e.target.value)} placeholder="Ej: Administrador del contrato" />
              </div>
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={cerrar}>Cancelar</button>
            <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || saving}>
              {saving ? 'Guardando...' : contrato ? 'Guardar cambios' : 'Crear contrato'}
            </button>
          </div>
        </form>
      </div>
      {creandoEntidad && (
        <EntidadFormModal
          entidad={null}
          encima
          onClose={() => setCreandoEntidad(false)}
          onSaved={(g) => {
            // La entidad nueva entra a la lista y queda elegida en el contrato.
            setEntidades((prev) => (prev.some((x) => x.id === g.id) ? prev : [...prev, g].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))));
            setEntidadId(String(g.id));
            setCreandoEntidad(false);
          }}
        />
      )}
    </div>
    {dialogo}
    </>
    </RegistroFechasContext.Provider>
  );
}
