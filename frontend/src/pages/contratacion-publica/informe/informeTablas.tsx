import type { ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import type { CurAtrasadoEco, FilaActivaEco, FilaProyeccionEco, OrdenEco } from '../../../services/contratacion-publica.service';
import { ETQ_ARMA, ETQ_ESTADO, ETQ_REGION, Estado, dia, dinCelda, horasTxt } from './informeComun';
import { dinero } from '../../../components/ventas/dashboard/DashboardBits';

// Columnas de las tablas del informe (formato de las demás tablas: filtro y orden en la cabecera de cada columna).

export const COLUMNAS_ORDENES = [
  { key: 'entidad', label: 'Entidad' }, { key: 'numero', label: 'Orden' }, { key: 'region', label: 'Región' }, { key: 'lugar', label: 'Lugar' },
  { key: 'puestos', label: 'Puestos' }, { key: 'horas', label: 'Servicio' }, { key: 'armamento', label: 'Armamento' },
  { key: 'armaLetal', label: 'Arma letal' }, { key: 'armaMovil', label: 'Arma móvil' }, { key: 'armaFogueo', label: 'Arma de fogueo' },
  { key: 'armaTraumatica', label: 'Arma traumática' }, { key: 'sinArma', label: 'Sin arma' }, { key: 'decomiso', label: 'Decomiso' },
  { key: 'valorTotal', label: 'Monto total sin IVA' }, { key: 'valorMensual', label: 'Valor mensual' }, { key: 'facturaMensualArea', label: 'Factura mensual (área)' },
  { key: 'inicio', label: 'Inicio' }, { key: 'fin', label: 'Fin' }, { key: 'duracion', label: 'Duración (meses)' },
  { key: 'cur', label: 'CUR devengados / pendientes' }, { key: 'variacionEmision', label: 'Variación emisión CUR' }, { key: 'variacionDesembolso', label: 'Variación desembolso' },
  { key: 'estado', label: 'Estado' }, { key: 'estadoArea', label: 'Estado según el área' }, { key: 'supervisor', label: 'Supervisor' }, { key: 'observacion', label: 'Observación' },
];
export const ORDENES_VISIBLES = ['numero', 'region', 'puestos', 'horas', 'valorMensual', 'inicio', 'fin', 'cur', 'estado'];

const filtroRegion = { tipo: 'valores' as const, getValues: (f: { region: string | null }) => { const r = f.region ?? 'SIN_REGION'; return { valor: r, etiqueta: ETQ_REGION[r] ?? r }; }, orden: ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'] };
const filtroHoras = { tipo: 'valores' as const, getValues: (f: { horas: number | null }) => ({ valor: String(f.horas ?? 'OTRO'), etiqueta: f.horas ? `${f.horas} horas` : 'Sin dato' }) };
const filtroEstado = { tipo: 'valores' as const, getValues: (f: { estado: string }) => ({ valor: f.estado, etiqueta: ETQ_ESTADO[f.estado] ?? f.estado }), orden: Object.keys(ETQ_ESTADO) };
const num = (n: number | null | undefined) => (n == null ? '—' : n);

export const COLS_ACTIVAS: ColumnaTabla<FilaActivaEco>[] = [
  { key: 'region', etiqueta: 'Región', filtro: filtroRegion, celda: (f) => ETQ_REGION[f.region ?? 'SIN_REGION'] },
  { key: 'lugar', etiqueta: 'Lugar', filtro: { tipo: 'valores', getValues: (f) => (f.lugar ? { valor: f.lugar, etiqueta: f.lugar } : null), vacio: 'Sin lugar' }, celda: (f) => f.lugar ?? '—' },
  { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => <span className="truncate" title={f.entidad}>{f.entidad}</span>, ancho: 150 },
  { key: 'numero', etiqueta: 'Orden', filtro: { tipo: 'texto', getValue: (f) => f.numero }, celda: (f) => <span style={{ whiteSpace: 'nowrap' }}>{f.numero}</span> },
  { key: 'puestos', etiqueta: 'Puestos', filtro: { tipo: 'numero', getValue: (f) => f.puestos }, celda: (f) => f.puestos, derecha: true },
  { key: 'horas', etiqueta: 'Servicio', filtro: filtroHoras, celda: (f) => horasTxt(f.horas) },
  { key: 'dias', etiqueta: 'Días del mes', filtro: { tipo: 'numero', getValue: (f) => f.dias }, celda: (f) => <span className={f.parcial ? 'cp3-parcial' : undefined} title={f.parcial ? 'La orden empieza o termina a mitad de mes: se cobra por los días' : undefined}>{f.dias}/{f.diasMes}</span>, derecha: true },
  { key: 'mensual', etiqueta: 'Mes completo', filtro: { tipo: 'numero', getValue: (f) => f.mensual }, celda: (f) => dinero(f.mensual), derecha: true },
  { key: 'prorrateado', etiqueta: '$ del mes', filtro: { tipo: 'numero', getValue: (f) => f.prorrateado }, celda: (f) => <strong>{dinero(f.prorrateado)}</strong>, derecha: true },
  { key: 'pct', etiqueta: '% del mes', filtro: { tipo: 'numero', getValue: (f) => f.pct, formato: (n) => `${n}%` }, celda: (f) => `${f.pct}%`, derecha: true },
];

export const COLS_PROYECCION: ColumnaTabla<FilaProyeccionEco>[] = [
  { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => <span className="truncate" title={f.entidad}>{f.entidad}</span>, ancho: 150 },
  { key: 'numero', etiqueta: 'Orden', filtro: { tipo: 'texto', getValue: (f) => f.numero }, celda: (f) => <span style={{ whiteSpace: 'nowrap' }}>{f.numero}</span> },
  { key: 'estado', etiqueta: 'Estado', filtro: filtroEstado, celda: (f) => <Estado e={f.estado} /> },
  { key: 'puestos', etiqueta: 'Puestos', filtro: { tipo: 'numero', getValue: (f) => f.puestos }, celda: (f) => f.puestos, derecha: true },
  { key: 'fin', etiqueta: 'Vigencia', filtro: { tipo: 'fecha', getValue: (f) => f.inicio, getFin: (f) => f.fin, soloDia: true }, celda: (f) => <span style={{ whiteSpace: 'nowrap' }}>{`${dia(f.inicio)} – ${dia(f.fin)}`}</span> },
  { key: 'dias', etiqueta: 'Días', filtro: { tipo: 'numero', getValue: (f) => f.dias }, celda: (f) => <span className={f.parcial ? 'cp3-parcial' : undefined}>{f.dias}/{f.diasMes}</span>, derecha: true },
  { key: 'mensual', etiqueta: 'Mes completo', filtro: { tipo: 'numero', getValue: (f) => f.mensual }, celda: (f) => dinero(f.mensual), derecha: true },
  { key: 'prorrateado', etiqueta: 'Por días reales', filtro: { tipo: 'numero', getValue: (f) => f.prorrateado }, celda: (f) => <strong>{dinero(f.prorrateado)}</strong>, derecha: true },
  { key: 'ajuste', etiqueta: 'Diferencia', filtro: { tipo: 'numero', getValue: (f) => f.ajuste }, celda: (f) => <span style={{ color: f.ajuste < 0 ? '#c53030' : undefined }}>{dinero(f.ajuste)}</span>, derecha: true },
];

export const COLS_CUR: ColumnaTabla<CurAtrasadoEco>[] = [
  { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => <span className="truncate" title={f.entidad}>{f.entidad}</span>, ancho: 150 },
  { key: 'numero', etiqueta: 'Orden', filtro: { tipo: 'texto', getValue: (f) => f.numero }, celda: (f) => <span style={{ whiteSpace: 'nowrap' }}>{f.numero}</span> },
  { key: 'estado', etiqueta: 'Estado', filtro: filtroEstado, celda: (f) => <Estado e={f.estado} /> },
  { key: 'cumplidos', etiqueta: 'Meses cumplidos', filtro: { tipo: 'numero', getValue: (f) => f.mesesCumplidos }, celda: (f) => f.mesesCumplidos, derecha: true },
  { key: 'devengados', etiqueta: 'CUR devengados', filtro: { tipo: 'numero', getValue: (f) => f.curDevengado }, celda: (f) => f.curDevengado, derecha: true },
  { key: 'atrasados', etiqueta: 'Meses sin CUR', filtro: { tipo: 'numero', getValue: (f) => f.atrasados }, celda: (f) => <strong>{f.atrasados}</strong>, derecha: true },
  { key: 'valor', etiqueta: 'Valor por cobrar', filtro: { tipo: 'numero', getValue: (f) => f.valor }, celda: (f) => <strong>{dinero(f.valor)}</strong>, derecha: true },
  { key: 'observacion', etiqueta: 'Observación del área', filtro: { tipo: 'texto', getValue: (f) => f.observacion }, celda: (f) => <span className="truncate" title={f.observacion ?? ''}>{f.observacion ?? '—'}</span>, ancho: 200 },
];

const filtroNumOpc = (get: (f: OrdenEco) => number | null | undefined) => ({ tipo: 'numero' as const, getValue: (f: OrdenEco) => get(f) ?? null });

export const COLS_ORDENES: ColumnaTabla<OrdenEco>[] = [
  { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => <span className="truncate" title={f.entidad}>{f.entidad}</span>, ancho: 150 },
  { key: 'numero', etiqueta: 'Orden', filtro: { tipo: 'texto', getValue: (f) => f.numero }, celda: (f) => <span className="truncate" style={{ maxWidth: 170 }} title={f.numero}>{f.numero}</span> },
  { key: 'region', etiqueta: 'Región', filtro: filtroRegion, celda: (f) => ETQ_REGION[f.region ?? 'SIN_REGION'] },
  { key: 'lugar', etiqueta: 'Lugar', filtro: { tipo: 'valores', getValues: (f) => (f.lugar ? { valor: f.lugar, etiqueta: f.lugar } : null), vacio: 'Sin lugar' }, celda: (f) => f.lugar ?? '—' },
  { key: 'puestos', etiqueta: 'Puestos', filtro: { tipo: 'numero', getValue: (f) => f.puestos }, celda: (f) => f.puestos, derecha: true },
  { key: 'horas', etiqueta: 'Servicio', filtro: filtroHoras, celda: (f) => horasTxt(f.horas) },
  { key: 'armamento', etiqueta: 'Armamento', filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.armamento ?? 'OTRO', etiqueta: ETQ_ARMA[f.armamento ?? ''] ?? 'Sin dato' }) }, celda: (f) => ETQ_ARMA[f.armamento ?? ''] ?? '—' },
  { key: 'armaLetal', etiqueta: 'Arma letal', filtro: filtroNumOpc((f) => f.armasPorTipo?.letal), celda: (f) => num(f.armasPorTipo?.letal), derecha: true },
  { key: 'armaMovil', etiqueta: 'Arma móvil', filtro: filtroNumOpc((f) => f.armasPorTipo?.movil), celda: (f) => num(f.armasPorTipo?.movil), derecha: true },
  { key: 'armaFogueo', etiqueta: 'Arma de fogueo', filtro: filtroNumOpc((f) => f.armasPorTipo?.fogueo), celda: (f) => num(f.armasPorTipo?.fogueo), derecha: true },
  { key: 'armaTraumatica', etiqueta: 'Arma traumática', filtro: filtroNumOpc((f) => f.armasPorTipo?.traumatica), celda: (f) => num(f.armasPorTipo?.traumatica), derecha: true },
  { key: 'sinArma', etiqueta: 'Sin arma', filtro: filtroNumOpc((f) => f.armasPorTipo?.sinArma), celda: (f) => num(f.armasPorTipo?.sinArma), derecha: true },
  { key: 'decomiso', etiqueta: 'Decomiso', filtro: filtroNumOpc((f) => f.armasPorTipo?.decomiso), celda: (f) => num(f.armasPorTipo?.decomiso), derecha: true },
  { key: 'valorTotal', etiqueta: 'Monto total sin IVA', filtro: { tipo: 'numero', getValue: (f) => f.valorTotal }, celda: (f) => dinCelda(f.valorTotal), derecha: true },
  { key: 'valorMensual', etiqueta: 'Valor mensual', filtro: { tipo: 'numero', getValue: (f) => f.valorMensual }, celda: (f) => dinCelda(f.valorMensual), derecha: true },
  { key: 'facturaMensualArea', etiqueta: 'Factura mensual (área)', filtro: filtroNumOpc((f) => f.facturaMensualArea), celda: (f) => dinCelda(f.facturaMensualArea), derecha: true },
  { key: 'inicio', etiqueta: 'Inicio', filtro: { tipo: 'fecha', getValue: (f) => f.inicio, soloDia: true }, celda: (f) => dia(f.inicio) },
  { key: 'fin', etiqueta: 'Fin', filtro: { tipo: 'fecha', getValue: (f) => f.fin, soloDia: true }, celda: (f) => <span style={f.alerta ? { color: '#c53030', fontWeight: 700 } : undefined} title={f.alerta ? 'Termina en menos de 30 días' : undefined}>{dia(f.fin)}</span> },
  { key: 'duracion', etiqueta: 'Duración (meses)', filtro: { tipo: 'numero', getValue: (f) => f.duracionMeses }, celda: (f) => f.duracionMeses ?? '—', derecha: true },
  { key: 'cur', etiqueta: 'CUR devengados / pendientes', filtro: { tipo: 'numero', getValue: (f) => f.curDevengado }, celda: (f) => (f.curDevengado == null ? '—' : `${f.curDevengado} / ${f.curPendiente ?? '—'}`) },
  { key: 'variacionEmision', etiqueta: 'Variación emisión CUR', filtro: filtroNumOpc((f) => f.variacionEmisionCur), celda: (f) => num(f.variacionEmisionCur), derecha: true },
  { key: 'variacionDesembolso', etiqueta: 'Variación desembolso', filtro: filtroNumOpc((f) => f.variacionDesembolso), celda: (f) => num(f.variacionDesembolso), derecha: true },
  { key: 'estado', etiqueta: 'Estado', filtro: filtroEstado, celda: (f) => <Estado e={f.estado} /> },
  { key: 'estadoArea', etiqueta: 'Estado según el área', filtro: { tipo: 'valores', getValues: (f) => (f.estadoArea ? { valor: f.estadoArea, etiqueta: f.estadoArea } : null), vacio: 'Sin dato' }, celda: (f) => <span className="truncate" title={f.estadoArea ?? ''}>{f.estadoArea ?? '—'}</span> },
  { key: 'supervisor', etiqueta: 'Supervisor', filtro: { tipo: 'valores', getValues: (f) => (f.supervisor ? { valor: f.supervisor, etiqueta: f.supervisor } : null), vacio: 'Sin supervisor' }, celda: (f) => f.supervisor ?? '—' },
  { key: 'observacion', etiqueta: 'Observación', filtro: { tipo: 'texto', getValue: (f) => f.observacion }, celda: (f) => <span className="truncate" title={f.observacion ?? ''}>{f.observacion ?? '—'}</span>, ancho: 200 },
];
