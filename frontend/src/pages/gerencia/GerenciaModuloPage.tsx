import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import GraficoEvolucion from '../../components/evolucion/GraficoEvolucion';
import { MODULOS_EVOLUCION } from '../../components/evolucion/modulos';
import { useEmpresaGerencia } from '../../components/evolucion/EmpresaGerencia';
import { getCatalogoEvolucion, type CatalogoEvolucion } from '../../services/evolucion.service';
import '../../styles/evolucion.css';
import EnlaceModulo from '../../components/common/EnlaceModulo';

/** Todos los gráficos mensuales de un módulo (`/gerencia/:modulo`), solo los que esta persona puede ver. */
export default function GerenciaModuloPage() {
  const { modulo = '' } = useParams();
  const navigate = useNavigate();
  const info = MODULOS_EVOLUCION[modulo];
  const [lista, setLista] = useState<CatalogoEvolucion[] | null>(null);
  const [error, setError] = useState('');
  const { listo, empresaId, selector } = useEmpresaGerencia();

  useEffect(() => {
    if (!listo) return;
    let vigente = true;
    getCatalogoEvolucion()
      .then((c) => { if (vigente) setLista(c.filter((x) => x.modulo === modulo)); })
      .catch(() => { if (vigente) { setError('No se pudo cargar la lista de gráficos. Inténtalo de nuevo.'); setLista([]); } });
    return () => { vigente = false; };
  }, [modulo, listo]);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Gerencia · Dashboard" title={info?.label ?? 'Módulo'} onVolver={() => navigate('/gerencia')}
        description="Cada gráfico se puede ver a 6, 12 o 24 meses, comparar con el mes anterior y el mismo mes del año anterior, y exportar."
        actions={<>{selector}{info && <EnlaceModulo to={info.ruta} className="btn-secondary">Abrir {info.label}</EnlaceModulo>}</>}
      />
      <ErrorBanner mensaje={error} />
      {lista === null ? (
        <div className="evo-vacio">Cargando…</div>
      ) : lista.length === 0 ? (
        !error && <div className="evo-vacio">No hay gráficos de evolución disponibles para este módulo con tu acceso.</div>
      ) : (
        <div className="dash-grid dash-grid--2">
          {lista.map((g) => <GraficoEvolucion key={`${empresaId}.${g.clave}`} modulo={g.modulo} clave={g.clave} titulo={g.titulo} />)}
        </div>
      )}
    </div>
  );
}
