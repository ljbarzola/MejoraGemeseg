import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PuestosJornadaTabla from './PuestosJornadaTabla';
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

  // La jornada elegida vive en la dirección (?jornada=12H): al abrir un contrato y volver, la lista sigue abierta.
  const [params, setParams] = useSearchParams();
  const jornada = params.get('jornada');
  const listaRef = useRef<HTMLDivElement>(null);
  const elegido = datos?.tipos.find((t) => t.tipoTurno === jornada);
  const hayElegido = !!elegido;
  useEffect(() => {
    if (hayElegido) listaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [hayElegido, jornada]);
  const elegir = (tipo: string) => setParams(tipo === jornada ? { vista: 'puestos' } : { vista: 'puestos', jornada: tipo }, { replace: true });

  if (!datos) return <Cargando error={error} onReintentar={cargar} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Ancho completo (2026-12-29): con 760 px de tope quedaba un tercio vacío a la derecha, sobre la tarjeta de supervisores que sí usa todo el ancho. */}
      <div>
      <Tarjeta
        titulo="Por jornada del puesto"
        hint="Puestos de los contratos vigentes hoy (los mismos de «Hoy») según la jornada que se eligió en cada puesto, y su plantilla de guardias. En el Dashboard de Contratación Pública el reparto es «por horas contratadas en la orden», por eso puede dar otras cifras."
        accion={<button type="button" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem', whiteSpace: 'nowrap' }} onClick={() => navigate('/operaciones/contratos')}>Contratos →</button>}
      >
        <PuestosPorTurno tipos={datos.tipos} puestos={datos.puestos} guardias={datos.guardias} elegido={jornada} onElegir={elegir} />
        <p style={{ margin: '10px 0 0', fontSize: 12.5, color: '#718096' }}>
          {datos.contratosConPuestos} de {datos.contratos} contrato(s) vigente(s) hoy tienen puestos cargados.
        </p>
        {(datos.puestosPorIniciar ?? 0) > 0 && (
          <p data-testid="puestos-por-iniciar" style={{ margin: '6px 0 0', fontSize: 12.5, color: '#718096' }}>
            No se cuentan {datos.puestosPorIniciar} {datos.puestosPorIniciar === 1 ? 'puesto' : 'puestos'} de contratos que empiezan más adelante: entran aquí el día que empiece su contrato.
          </p>
        )}
      </Tarjeta>
      </div>
      {elegido && (
        <div ref={listaRef}>
          <PuestosJornadaTabla titulo={elegido.etiqueta} puestos={(datos.lista ?? []).filter((p) => p.jornada === elegido.tipoTurno)} />
        </div>
      )}
      <FactorSupervisores />
    </div>
  );
}
