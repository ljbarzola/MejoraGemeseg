import { useState } from 'react';
import { X, ArrowDown, HelpCircle } from 'lucide-react';

// Panel «Cómo funciona» de Operaciones. Es el mismo en todas las pantallas del módulo (igual que el de
// Ventas y el de Contratación Pública): cuenta el recorrido completo y marca «Estás aquí» en la
// pantalla desde la que se abrió.

export type PantallaOperaciones = 'resumen' | 'entidades' | 'contratos' | 'horarios' | 'bitacoras' | 'inventario' | 'guardias' | 'configuracion';

interface Paso {
  clave: PantallaOperaciones;
  pantalla: string;
  texto: string;
}

const RECORRIDO: Paso[] = [
  {
    clave: 'entidades',
    pantalla: '1. Entidades',
    texto:
      'Los clientes e instituciones con los que hay contratos de seguridad (públicos o privados). Aquí las ves y creas con «Nueva Entidad»; también puedes crear una al armar un contrato, con «+ Nueva entidad» junto al selector, y queda elegida sola. Corregir los datos de una entidad pública, archivarla o ver su carpeta de Drive se hace en Contratación Pública.',
  },
  {
    clave: 'contratos',
    pantalla: '2. Contratos',
    texto:
      'Los contratos de seguridad con cada entidad: número, objeto, vigencia y estado. Dentro de cada contrato están sus puestos de servicio (con los guardias asignados), adendas, adjuntos y horarios. Un contrato se puede renovar.',
  },
  {
    clave: 'horarios',
    pantalla: '3. Horarios',
    texto:
      'El horario de guardias de un contrato para un rango de fechas: una grilla guardia × día con los códigos de turno. Puede generar solo el patrón de rotación (por ejemplo 2 días, 2 noches, 2 libres). Pasa de Borrador a Enviado y Aprobado, y al enviarlo se valida que cada puesto tenga la cantidad mínima de guardias.',
  },
  {
    clave: 'bitacoras',
    pantalla: '4. Bitácoras',
    texto:
      'Subes la foto de la hoja que llenan los guardias en cada puesto. El agente la transcribe sin conocer el horario y el sistema la compara con el horario del puesto: avisa si quien aparece no es quien debía estar, o si faltan guardias u horas. Cuando falta alguien, propone quién del puesto estaba libre ese día. Si una hoja sale con errores, llega una notificación en la app. Además lee el cambio de turno (guardia saliente y entrante) y, en los contratos públicos, la dotación que la hoja dice que hay en el puesto, separada entre lo que entrega Gemeseg y lo que es del cliente (tachos de basura, tablero, llaves); tú corriges de quién es cada artículo y la app lo recuerda para las próximas hojas. Lo que Gemeseg manda al puesto sale de Inventario, y el resto se puede escribir antes de la primera hoja desde Contratos (icono «Dotación del puesto» en la fila del puesto); lo que la hoja trae y el puesto no tiene registrado sale marcado «Nuevo», y dices si es de Gemeseg o del cliente o la entidad (queda registrado en el puesto). Cada hoja avisa si falta algo o no coincide con Inventario. «Hoja en blanco» deja revisar la entidad, el contrato, el puesto y la dotación antes de descargar o imprimir el PDF (con dotación en contratos públicos, o estándar). En los puestos que usan la app del guardia la bitácora se arma sola cada día con lo que registran los guardias (sale como «App del guardia», sin foto) y pasa por la misma revisión. El Resumen tiene las pestañas «Hoy», «Bitácoras» (que cuenta rondas, ingresos, vehículos e ingresos anotados sin autorización) y «Puntualidad».',
  },
  {
    clave: 'inventario',
    pantalla: '5. Inventario',
    texto:
      'Uniformes (por talla), implementos y municiones con su kardex: registras entradas, entregas a un guardia o a un puesto, devoluciones, bajas y ajustes, y el saldo se calcula solo. Avisa con una notificación en la app cuando un artículo llega al mínimo y dice cuánto reponer. Las armas se llevan por número de serie: categoría (letal, traumática, de fogueo o letal móvil), municiones, ciudad, para qué se usa, quién la tiene, su historial y cuándo vence el permiso (no se asigna con el permiso vencido); las que quedaron con una duda al cargarlas salen como «Por corregir». «Quién tiene qué» muestra lo entregado y aún no devuelto. «Por contrato» lista cada contrato con cuántas armas, chalecos y munición tiene en sus puestos; al abrir uno ves su pestaña «Armas y equipo» (con los datos del contrato arriba), y desde el contrato el botón «Ver en Inventario» te trae de vuelta. Debajo de la lista, «Fuera de los contratos» muestra lo que no se ha podido atar a un puesto de la aplicación y lo que está guardado en el rastrillo. «Importar desde Excel» carga el archivo de inventario de Operaciones: primero muestra qué se cargaría y solo guarda al confirmar y enlaza con los puestos que ya existan con ese nombre (es temporal, hasta que todo se registre aquí).',
  },
  {
    clave: 'guardias',
    pantalla: '6. Guardias',
    texto:
      'El listado de los guardias (las fichas las mantiene Recursos Humanos). Abre mostrando solo a los activos; el filtro de «Estado» permite ver a los inactivos, pero ese estado lo cambia RRHH al registrar la salida. Con el calendario de cada fila corriges la fecha de ingreso, que también ve RRHH. Si alguien aparece «Sin cédula», aquí o al elegirlo en un viaje de Custodias puedes ponerle su cédula, y se actualiza en horarios, bitácoras, inventario y pagos.',
  },
  {
    clave: 'resumen',
    pantalla: '7. Resumen',
    texto:
      'Arriba, «Hoy en los puestos»: quién debe estar hoy en cada puesto según el horario, si la cobertura mínima se cumple y qué días de la última semana no tienen bitácora subida (los que piden atención salen primero, y desde ahí se sube la hoja). Si alguien no llegó, «No llegó» lo registra al instante y propone quién lo cubre; «Buscar reemplazo», junto a «Registrar falta», abre un panel lateral con los guardias libres (o con un turno compatible), su turno de hoy y las horas que ya tienen en la semana, y «Asignar como cobertura» deja cubierto el puesto. El botón «Libres hoy (N)» de la barra abre el mismo panel solo para consultar. En los puestos que usan la app del guardia también se ve a qué hora llegó y salió cada uno, la última novedad, las rondas y «Bitácora del día» con todo lo que registraron. La pestaña «Puntualidad» muestra quién llegó a tiempo, tarde o no llegó (hoy, por guardia en un rango, y sus ajustes). En la pestaña «Bitácoras», lo que dejan las bitácoras: qué porcentaje de las hojas cuadra con el horario, la novedad que más se repite, qué días y en qué puestos hubo más, y los hallazgos que siguen abiertos. Cada mañana te llega una sola notificación en la app con lo que tiene pendiente Operaciones (si no hay nada, no llega), y en el chat puedes preguntarle al Agente de Operaciones, que solo consulta y no cambia nada.',
  },
  {
    clave: 'configuracion',
    pantalla: '8. Configuración',
    texto:
      'Lo que se ajusta una vez y se usa en el resto: los códigos de turno (D, N, L), el horario de cada turno (de qué hora a qué hora) y la «App del guardia»: los celulares vinculados, el PIN de cada guardia, qué puestos tienen visitas, vehículos y rondas (con los QR de los puntos para imprimir) y las consignas que el guardia debe leer.',
  },
];

function Panel({ actual, onClose }: { actual: PantallaOperaciones; onClose: () => void }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md rrhh-help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Cómo funciona Operaciones</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body rrhh-help-body">
          <p className="rrhh-help-intro">
            Estas son las pantallas del módulo y para qué sirve cada una. Los contratos y sus horarios dicen quién debe estar en cada
            puesto; las bitácoras comprueban lo que de verdad pasó.
            Los viajes de custodia no están aquí: tienen su propio menú, «Custodias».
          </p>

          <div className="rrhh-help-timeline">
            {RECORRIDO.map((p, i) => (
              <div className="rrhh-help-timeline-step" key={p.clave}>
                <div className="rrhh-help-item open">
                  <div className="rrhh-help-item-header" style={{ cursor: 'default' }}>
                    <span className="rrhh-help-item-title">
                      {p.pantalla}
                      {p.clave === actual && <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 600, color: 'var(--naranja, #dd6b20)' }}>· Estás aquí</span>}
                    </span>
                  </div>
                  <div className="rrhh-help-item-body" style={{ maxHeight: 'none' }}>
                    <div className="rrhh-help-item-body-inner">
                      <p>{p.texto}</p>
                    </div>
                  </div>
                </div>
                {i < RECORRIDO.length - 1 && (
                  <div className="rrhh-help-connector" aria-hidden="true">
                    <ArrowDown size={16} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}

// Botón + panel. Se pone dentro de `.header-actions` de cada pantalla (siempre el primero).
export default function OperacionesComoFunciona({ pantalla }: { pantalla: PantallaOperaciones }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn-secondary"
        onClick={() => setAbierto(true)}
        title="Para qué sirve cada pantalla de Operaciones"
        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
      >
        <HelpCircle size={15} /> Cómo funciona
      </button>
      {abierto && <Panel actual={pantalla} onClose={() => setAbierto(false)} />}
    </>
  );
}
