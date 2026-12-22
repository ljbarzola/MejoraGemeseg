import { api } from '../../../services/auth.service';

/** Lotes con precio provisional y sin liquidar (el servidor ya los filtra): la «Exposición abierta» y la lista de «Nueva fijación». */
export const getLotesPorFijar = () => api.get('/cacao/price-fixings/por-fijar').then((r) => r.data);
