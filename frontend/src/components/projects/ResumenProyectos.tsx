import { Tarjeta } from '../ventas/dashboard/DashboardBits';
import { Dona } from '../ventas/dashboard/DashboardGraficos';
import type { ResumenProyectosData } from '../../services/project.service';

/**
 * Cabecera de «Proyectos» (2026-12-29): proyectos por estado y tareas de esos proyectos por estado, en una fila.
 * Antes vivía en Administración → «Panel de proyectos» (solo ADMIN); ahora cada quien ve las cifras de los proyectos
 * que ve en la lista (el servidor usa la misma regla). La leyenda de proyectos FILTRA la lista y reemplaza a las
 * pastillas de estado; la de tareas solo informa.
 */

const ETIQUETAS: Record<string, string> = {
  ACTIVE: 'Activo',
  ON_HOLD: 'En pausa',
  COMPLETED: 'Completado',
  CANCELLED: 'Cancelado',
  TODO: 'Por hacer',
  IN_PROGRESS: 'En progreso',
  IN_REVIEW: 'En revisión',
  DONE: 'Completado',
};

// Paleta de estado de la app; orden fijo para que dona y leyenda se lean igual aunque un estado tenga 0.
const ORDEN_PROYECTOS = [
  { status: 'ACTIVE', color: '#1e4fa3' },
  { status: 'ON_HOLD', color: '#a86b12' },
  { status: 'COMPLETED', color: '#1f7a4d' },
  { status: 'CANCELLED', color: '#c0392b' },
];
const ORDEN_TAREAS = [
  { status: 'TODO', color: '#94a3b8' },
  { status: 'IN_PROGRESS', color: '#1e4fa3' },
  { status: 'IN_REVIEW', color: '#a86b12' },
  { status: 'DONE', color: '#1f7a4d' },
];

function segmentos(orden: { status: string; color: string }[], datos: { status: string; count: number }[]) {
  const cuenta = (st: string) => datos.find((d) => d.status === st)?.count ?? 0;
  const extra = datos.filter((d) => !orden.some((o) => o.status === d.status));
  return [
    ...orden.map((o) => ({ key: o.status, etiqueta: ETIQUETAS[o.status] || o.status, valor: cuenta(o.status), color: o.color })),
    ...extra.map((d) => ({ key: d.status, etiqueta: ETIQUETAS[d.status] || d.status, valor: d.count, color: '#64748b' })),
  ];
}

export default function ResumenProyectos({
  datos, estado, onEstado,
}: {
  datos: ResumenProyectosData;
  /** Estado por el que se filtra la lista ('' = todos). */
  estado: string;
  /** Pulsar un estado lo aplica; pulsar el elegido lo quita. */
  onEstado: (estado: string) => void;
}) {
  const n = datos.totalProjects;
  return (
    <div className="dash-grid dash-grid--2 resumen-proyectos">
      <Tarjeta
        titulo="Proyectos por estado"
        hint={estado ? `Viendo solo «${ETIQUETAS[estado] ?? estado}» · pulsa de nuevo para ver todos` : `${n} ${n === 1 ? 'proyecto' : 'proyectos'} · pulsa un estado para filtrar la lista`}
      >
        <Dona
          segmentos={segmentos(ORDEN_PROYECTOS, datos.byStatus).map((s) => ({
            ...s,
            activo: estado === s.key,
            onClick: () => onEstado(estado === s.key ? '' : s.key),
          }))}
          centroValor={n}
          centroTitulo={n === 1 ? 'proyecto' : 'proyectos'}
          aria="Proyectos por estado"
          vacio="Todavía no hay proyectos"
        />
      </Tarjeta>
      <Tarjeta titulo="Tareas de estos proyectos" hint={`${datos.tasks.completed} de ${datos.tasks.total} completadas`}>
        <Dona
          segmentos={segmentos(ORDEN_TAREAS, datos.tasks.byStatus)}
          centroValor={`${datos.tasks.completionRate}%`}
          centroTitulo="completado"
          aria={`Tareas por estado: ${datos.tasks.completionRate}% completado`}
          vacio="Todavía no hay tareas"
        />
      </Tarjeta>
    </div>
  );
}
