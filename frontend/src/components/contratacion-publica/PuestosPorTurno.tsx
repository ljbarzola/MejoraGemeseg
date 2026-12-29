export interface TurnoResumen { tipoTurno: string; etiqueta: string; puestos: number; guardias: number; contratos: number }

const COLOR_TURNO: Record<string, string> = { '8H': '#2b6cb0', '12H': '#d97706', '24H': '#276749', OTRO: '#718096' };

/**
 * Puestos y guardias requeridos por tipo de turno (8, 12 y 24 horas) de los contratos activos (2026-12-09).
 * Lo usan el Dashboard de Contratación Pública y el Resumen de Operaciones; las cifras vienen del servidor.
 */
export default function PuestosPorTurno({ tipos, puestos, guardias, elegido, onElegir }: {
  tipos: TurnoResumen[];
  puestos: number;
  guardias: number;
  /** Con `onElegir`, cada tarjeta es un botón que abre la lista de sus puestos. */
  elegido?: string | null;
  onElegir?: (tipoTurno: string) => void;
}) {
  if (puestos === 0) {
    return <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>Todavía no hay puestos en contratos activos. Se crean dentro de cada contrato (pestaña Puestos) y ahí se elige si son de 8, 12 o 24 horas.</p>;
  }
  return (
    <div>
      <div className="puestos-turno-tiles">
        {tipos.map((t) => {
          const estilo = { borderTopColor: COLOR_TURNO[t.tipoTurno] ?? COLOR_TURNO.OTRO, ['--kpi' as string]: COLOR_TURNO[t.tipoTurno] ?? COLOR_TURNO.OTRO };
          const dentro = (
            <>
              <span className="puestos-turno-tile__titulo">{t.etiqueta}</span>
              <span className="puestos-turno-tile__valor">{t.puestos}<span> puesto{t.puestos === 1 ? '' : 's'}</span></span>
              <span className="puestos-turno-tile__detalle">{t.guardias} guardia{t.guardias === 1 ? '' : 's'} requerido{t.guardias === 1 ? '' : 's'}</span>
              {onElegir && t.puestos > 0 && <span className="puestos-turno-tile__ver">{elegido === t.tipoTurno ? 'Ocultar la lista' : 'Ver los puestos →'}</span>}
            </>
          );
          return onElegir && t.puestos > 0 ? (
            <button key={t.tipoTurno} type="button" className="puestos-turno-tile puestos-turno-tile--boton" style={estilo} aria-pressed={elegido === t.tipoTurno} onClick={() => onElegir(t.tipoTurno)}>{dentro}</button>
          ) : (
            <div key={t.tipoTurno} className="puestos-turno-tile" style={estilo}>{dentro}</div>
          );
        })}
      </div>
      <div className="puestos-turno-barra" role="img" aria-label={`Reparto de ${puestos} puestos por tipo de turno`}>
        {tipos.filter((t) => t.puestos > 0).map((t) => (
          <span key={t.tipoTurno} title={`${t.etiqueta}: ${t.puestos} de ${puestos} puestos`} style={{ width: `${(t.puestos / puestos) * 100}%`, background: COLOR_TURNO[t.tipoTurno] ?? COLOR_TURNO.OTRO }} />
        ))}
      </div>
      <p className="puestos-turno-total"><strong>{puestos}</strong> puestos · <strong>{guardias}</strong> guardias requeridos en total</p>
    </div>
  );
}
