export interface TurnoResumen { tipoTurno: string; etiqueta: string; puestos: number; guardias: number; contratos: number }

const COLOR_TURNO: Record<string, string> = { '8H': '#2b6cb0', '12H': '#d97706', '24H': '#276749', OTRO: '#718096' };

/**
 * Puestos y guardias requeridos por tipo de turno (8, 12 y 24 horas) de los contratos activos (2026-12-09).
 * Lo usan el Dashboard de Contratación Pública y el Resumen de Operaciones; las cifras vienen del servidor.
 */
export default function PuestosPorTurno({ tipos, puestos, guardias }: { tipos: TurnoResumen[]; puestos: number; guardias: number }) {
  if (puestos === 0) {
    return <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>Todavía no hay puestos en contratos activos. Se crean dentro de cada contrato (pestaña Puestos) y ahí se elige si son de 8, 12 o 24 horas.</p>;
  }
  return (
    <div>
      <div className="puestos-turno-tiles">
        {tipos.map((t) => (
          <div key={t.tipoTurno} className="puestos-turno-tile" style={{ borderTopColor: COLOR_TURNO[t.tipoTurno] ?? COLOR_TURNO.OTRO, ['--kpi' as string]: COLOR_TURNO[t.tipoTurno] ?? COLOR_TURNO.OTRO }}>
            <div className="puestos-turno-tile__titulo">{t.etiqueta}</div>
            <div className="puestos-turno-tile__valor">{t.puestos}<span> puesto{t.puestos === 1 ? '' : 's'}</span></div>
            <div className="puestos-turno-tile__detalle">{t.guardias} guardia{t.guardias === 1 ? '' : 's'} requerido{t.guardias === 1 ? '' : 's'}</div>
          </div>
        ))}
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
