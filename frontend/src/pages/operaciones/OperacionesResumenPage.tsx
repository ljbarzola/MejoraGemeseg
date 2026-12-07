import { useEffect, useMemo, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, ShieldCheck } from 'lucide-react';
import PageTabs from '../../components/common/PageTabs';
import { getOpcionesBitacora } from '../../services/bitacoras.service';
import type { FiltrosBitacoras, OpcionPuestoBitacora } from '../../types/bitacoras';
import OperacionesPageHeader from '../../components/operaciones/OperacionesPageHeader';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import DateInput from '../../components/common/DateInput';
import FilterField from '../../components/common/FilterField';
import BitacorasResumen from './bitacoras/BitacorasResumen';
import PuestosHoy from './PuestosHoy';
import AvisoHorasCodigos from '../../components/operaciones/AvisoHorasCodigos';

/**
 * Resumen de Operaciones, la primera pantalla del módulo. Dos pestañas: «Hoy» (solo lo de hoy: quién debe
 * estar en cada puesto, si se cumple la cobertura y qué bitácoras faltan por subir) y «Bitácoras» (lo que
 * dejan las hojas de guardianía en un período y cómo cuadran con el horario: novedades, rondas, ingresos,
 * hallazgos abiertos). Las cifras de los viajes de custodia viven ahora en Custodias › Resumen (`/custodias`);
 * el enlace viejo `?vista=custodias` lleva allá.
 */
export default function OperacionesResumenPage() {
  const [params, setParams] = useSearchParams();
  const pedida = params.get('vista');
  const vista: 'hoy' | 'bitacoras' = pedida === 'bitacoras' ? 'bitacoras' : 'hoy';
  const [opciones, setOpciones] = useState<OpcionPuestoBitacora[]>([]);
  const [filtros, setFiltros] = useState<FiltrosBitacoras>({});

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
        description="Hoy: quién debe estar en cada puesto y qué hojas faltan por subir. Bitácoras: lo que dejan las hojas en un período (novedades, rondas, ingresos y hallazgos abiertos)."
      />

      <PageTabs
        label="Resumen de Operaciones"
        tabs={[
          { key: 'hoy' as const, label: 'Hoy', icon: ShieldCheck },
          { key: 'bitacoras' as const, label: 'Bitácoras', icon: ClipboardList },
        ]}
        value={vista}
        onChange={(key) => setParams(key === 'hoy' ? {} : { vista: key }, { replace: true })}
      />

      {vista === 'hoy' && (
      <>
      <AvisoHorasCodigos />

      <PuestosHoy />
      </>
      )}

      {vista === 'bitacoras' && (
      <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <select
            className="filter-select"
            value={filtros.puestoId ?? ''}
            onChange={(e) => setFiltros((f) => ({ ...f, puestoId: e.target.value }))}
            aria-label="Puesto"
          >
            <option value="">Todos los puestos</option>
            {puestosFiltro.map((p) => <option key={p.id} value={p.id}>{p.texto}</option>)}
          </select>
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
    </div>
  );
}
