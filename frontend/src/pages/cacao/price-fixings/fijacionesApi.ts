import { api } from '../../../services/auth.service';

/** Lotes con precio provisional y sin liquidar (el servidor ya los filtra): la «Exposición abierta» y la lista de «Nueva fijación». */
export const getLotesPorFijar = () => api.get('/cacao/price-fixings/por-fijar').then((r) => r.data);

/** Lotes que no se pueden fijar, con el motivo (liquidado, sin precio, ya fijado…): se explican al buscarlos en «Nueva fijación». */
export const getLotesNoFijables = (): Promise<{ id: number; code: string; motivo: string }[]> =>
  api.get('/cacao/price-fixings/por-fijar/excluidos').then((r) => r.data);
