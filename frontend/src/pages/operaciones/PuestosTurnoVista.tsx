import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Cargando, Tarjeta } from '../../components/ventas/dashboard/DashboardBits';
import FactorSupervisores from '../../components/operaciones/FactorSupervisores';
import PuestosPorTurno from '../../components/contratacion-publica/PuestosPorTurno';
import { getPuestosPorTurno } from '../../services/contratacion-publica.service';

type Datos = Awaited<ReturnType<typeof getPuestosPorTurno>>;

/**
 * Pestaña «Puestos» del Resumen de Operaciones (2026-12-09): cuántos puestos de 8, 12 y 24 horas hay en los contratos
 * activos y cuántos guardias requieren. Es una pestaña aparte para no cargar la pantalla «Hoy».
 */
export default function PuestosTurnoVista() {
  const navigate = useNavigate();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState(false);

  const cargar = useCallback(() => {
    setError(false);
    getPuestosPorTurno().then(setDatos).catch(() => setError(true));
  }, []);
  useEffect(cargar, [cargar]);

  if (!datos) return <Cargando error={error} onReintentar={cargar} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ maxWidth: 760 }}>
      <Tarjeta
        titulo="Puestos por tipo de turno"
        hint="Puestos de servicio de los contratos activos según su jornada, y los guardias que requieren. El tipo de turno se elige al crear o editar cada puesto."
        accion={<button type="button" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem', whiteSpace: 'nowrap' }} onClick={() => navigate('/operaciones/contratos')}>Contratos →</button>}
      >
        <PuestosPorTurno tipos={datos.tipos} puestos={datos.puestos} guardias={datos.guardias} />
        <p style={{ margin: '10px 0 0', fontSize: 12.5, color: '#718096' }}>
          {datos.contratosConPuestos} de {datos.contratos} contrato(s) activo(s) tienen puestos cargados.
        </p>
      </Tarjeta>
      </div>
      <FactorSupervisores />
    </div>
  );
}
