import { useEffect, useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import MiniEvolucion from '../../components/evolucion/MiniEvolucion';
import { getResumenEvolucion, type ResumenEvolucion } from '../../services/evolucion.service';
import { getUser } from '../../services/auth.service';
import { useEmpresaGerencia } from '../../components/evolucion/EmpresaGerencia';
import '../../styles/evolucion.css';

/** Gerencia → Dashboard: una mini-línea por módulo principal, con enlace a su detalle y a su módulo. Solo aparecen los módulos con acceso. */
export default function GerenciaDashboardPage() {
  const [datos, setDatos] = useState<ResumenEvolucion[] | null>(null);
  const [error, setError] = useState('');
  const { listo, empresaId, selector } = useEmpresaGerencia();

  useEffect(() => {
    if (!listo) return;
    let vigente = true;
    setDatos(null);
    setError('');
    getResumenEvolucion()
      .then((d) => { if (vigente) setDatos(d); })
      .catch((e) => {
        if (!vigente) return;
        setError(getUser()?.companyId ? 'No se pudo cargar la evolución. Inténtalo de nuevo.' : (e?.response?.data?.message as string) || 'Elige una empresa para ver la evolución.');
        setDatos([]);
      });
    return () => { vigente = false; };
  }, [listo, empresaId]);

  return (
    <div className="page-container">
      <PageHeader eyebrow="Gerencia" title="Dashboard" description="Cómo va creciendo cada módulo, mes a mes. Toca una tarjeta para ver todos los gráficos de ese módulo, con 6, 12 o 24 meses y la comparación con el año anterior." actions={selector} />
      <ErrorBanner mensaje={error} />
      {datos === null ? (
        <div className="evo-vacio">Cargando…</div>
      ) : datos.length === 0 ? (
        !error && <div className="evo-vacio">Todavía no tienes módulos con gráficos de evolución disponibles.</div>
      ) : (
        <div className="evo-mini-grid">{datos.map((d) => <MiniEvolucion key={`${d.modulo}.${d.clave}`} datos={d} />)}</div>
      )}
    </div>
  );
}
