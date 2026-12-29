import { useEffect, useMemo, useState } from 'react';
import SelectorPropio from '../../components/common/SelectorPropio';
import { Navigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, Layers, ShieldCheck, Timer, UserX } from 'lucide-react';
import PageTabs from '../../components/common/PageTabs';
import { getOpcionesBitacora } from '../../services/bitacoras.service';
import type { FiltrosBitacoras, OpcionPuestoBitacora } from '../../types/bitacoras';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import OperacionesPageHeader from '../../components/operaciones/OperacionesPageHeader';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import DateInput from '../../components/common/DateInput';
import FilterField from '../../components/common/FilterField';
import BitacorasResumen from './bitacoras/BitacorasResumen';
import PuestosHoy from './PuestosHoy';
import AvisoHorasCodigos from '../../components/operaciones/AvisoHorasCodigos';
import AvisoDatosPendientes from '../../components/datos-pendientes/AvisoDatosPendientes';
import PuntualidadVista from './puntualidad/PuntualidadVista';
import PuestosTurnoVista from './PuestosTurnoVista';
import FaltasVista from './FaltasVista';
import FactorSupervisores from '../../components/operaciones/FactorSupervisores';

type Vista = 'hoy' | 'faltas' | 'bitacoras' | 'puntualidad' | 'puestos';

/**
 * Resumen de Operaciones, la primera pantalla del módulo. Tres pestañas: «Hoy» (solo lo de hoy: quién debe
 * estar en cada puesto, si se cumple la cobertura, qué bitácoras faltan por subir y, en los puestos con la app del
 * guardia, la llegada/salida y la última novedad), «Bitácoras» (lo que dejan las hojas de guardianía en un período y
 * cómo cuadran con el horario) «Puestos» (`?vista=puestos`: puestos y guardias requeridos por tipo de turno, 8/12/24 h) y «Puntualidad» (`?vista=puntualidad`: resumen por guardia en un rango; sus ajustes viven en Configuración › App del guardia › Llegada). Las cifras
 * de los viajes de custodia viven en Custodias › Resumen (`/custodias`); el enlace viejo `?vista=custodias` lleva allá.
 */
export default function OperacionesResumenPage() {
  const [params, setParams] = useSearchParams();
  const pedida = params.get('vista');
  const vista: Vista = pedida === 'faltas' || pedida === 'bitacoras' || pedida === 'puntualidad' || pedida === 'puestos' ? pedida : 'hoy';
  const [opciones, setOpciones] = useState<OpcionPuestoBitacora[]>([]);
  // Los filtros de «Bitácoras» se recuerdan: al abrir una hoja y volver, siguen puestos.
  const [filtros, setFiltros] = useEstadoRecordado<FiltrosBitacoras>('bitacoras-resumen', {});

  useEffect(() => {
    getOpcionesBitacora().then(setOpciones).catch(() => setOpciones([]));
  }, []);

  // Puestos para filtrar, con la entidad al lado para no confundir «Garita norte» de dos contratos.
  const puestosFiltro = useMemo(
    () => opciones.flatMap((o) => o.puestos.map((p) => ({ id: p.id, texto: `${o.entidadNombre} — ${p.nombre}` }))),
    [opciones],
  );
  const hayFiltros = Object.values(filtros).some(Boolean);

  // Enlace viejo: el resumen de los viajes se movió al menú Custodias.
  if (pedida === 'custodias') return <Navigate to="/custodias" replace />;

  return (
    <div className="page-container">
      <OperacionesPageHeader
        pantalla="resumen"
        title="Resumen"
        description="Hoy: cómo está cada puesto ahora. Faltas: quién no llegó y quién lo cubrió. Bitácoras: lo que dejan las hojas en un período. Puntualidad: quién llegó a tiempo, tarde o no llegó. Puestos: cuántos puestos hay de 8, 12 y 24 horas y el factor de supervisores."
      />

      <PageTabs<Vista>
        label="Resumen de Operaciones"
        tabs={[
          { key: 'hoy', label: 'Hoy', icon: ShieldCheck },
          { key: 'faltas', label: 'Faltas', icon: UserX },
          { key: 'bitacoras', label: 'Bitácoras', icon: ClipboardList },
          { key: 'puntualidad', label: 'Puntualidad', icon: Timer },
          { key: 'puestos', label: 'Puestos', icon: Layers },
        ]}
        value={vista}
        onChange={(key) => setParams(key === 'hoy' ? {} : { vista: key }, { replace: true })}
      />

      {vista === 'hoy' && (
      <>
      <AvisoHorasCodigos />
      <AvisoDatosPendientes area="OPERACIONES" />

      <FactorSupervisores compacto />

      <PuestosHoy />
      </>
      )}

      {vista === 'faltas' && <FaltasVista />}

      {vista === 'bitacoras' && (
      <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <div style={{ minWidth: 260 }}>
            <SelectorPropio value={String(filtros.puestoId ?? '')} onChange={(v) => setFiltros((f) => ({ ...f, puestoId: v }))} vacio="Todos los puestos" placeholder="Todos los puestos" options={puestosFiltro.map((p) => ({ value: String(p.id), label: p.texto }))} />
          </div>
          <FilterField label="Desde">
            <div className="filtro-fecha-dateinput">
              <DateInput className="filtro-fecha-dia" value={filtros.desde ?? ''} onChange={(v) => setFiltros((f) => ({ ...f, desde: v }))} max={filtros.hasta || undefined} />
            </div>
          </FilterField>
          <FilterField label="Hasta">
            <div className="filtro-fecha-dateinput">
              <DateInput className="filtro-fecha-dia" value={filtros.hasta ?? ''} onChange={(v) => setFiltros((f) => ({ ...f, hasta: v }))} min={filtros.desde || undefined} />
            </div>
          </FilterField>
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={() => setFiltros({})} disabled={!hayFiltros} />
        </div>
      </div>

      <BitacorasResumen filtros={filtros} />
      </>
      )}

      {vista === 'puntualidad' && <PuntualidadVista />}

      {vista === 'puestos' && <PuestosTurnoVista />}
    </div>
  );
}
