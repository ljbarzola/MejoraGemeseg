import { api } from './auth.service';
import type {
  Bandeja, CodigoCentral, ConfigCentral, ContratoCuenta, CuentaCentral, CuentaDatos, DetalleEvento, EntradaBitacora, ItemCatalogo, ResultadoVarios, ResumenCentral,
  SenalCentral, Supervision,
} from '../types/central';

const datos = <T>(p: Promise<{ data: unknown }>) => p.then((r) => r.data as T);
/** Las lecturas de la Central no esperan para siempre: una colgada tras un corte de red dejaría la sirena muda. */
const leer = (url: string, params?: Record<string, unknown>) => api.get(url, { params, timeout: 10_000 });

export const getBandeja = () => datos<Bandeja>(leer('/central/bandeja'));
export const getResumenCentral = (dias: number) => datos<ResumenCentral>(leer('/central/resumen', { dias }));
export const getSupervision = () => datos<Supervision>(leer('/central/supervision'));
export const getEvento = (id: number) => datos<DetalleEvento>(leer(`/central/eventos/${id}`));
export const tomarEvento = (id: number) => datos<DetalleEvento>(api.post(`/central/eventos/${id}/tomar`));
export const registrarLlamada = (id: number, body: { contacto: string; telefono?: string; resultadoId: number; nota?: string }) =>
  datos<DetalleEvento>(api.post(`/central/eventos/${id}/llamadas`, body));
export const ponerEnEspera = (id: number, motivo?: string) => datos<DetalleEvento>(api.post(`/central/eventos/${id}/espera`, { motivo }));
export const soltarEvento = (id: number, motivo?: string) => datos<DetalleEvento>(api.post(`/central/eventos/${id}/soltar`, { motivo }));
export const cerrarEvento = (id: number, body: { resolucionId: number; categoriaId: number; observacion?: string }) =>
  datos<DetalleEvento>(api.post(`/central/eventos/${id}/cerrar`, body));

export const recategorizarEvento = (id: number, body: { resolucionId: number; categoriaId: number; motivo: string }) =>
  datos<DetalleEvento>(api.post(`/central/eventos/${id}/recategorizar`, body));
export const comentarEvento = (id: number, comentario: string) =>
  datos<DetalleEvento>(api.post(`/central/eventos/${id}/comentarios`, { comentario }));

export const tomarVarios = (ids: number[]) => datos<ResultadoVarios>(api.post('/central/eventos-varios/tomar', { ids }));
export const cerrarVarios = (body: { ids: number[]; resolucionId: number; categoriaId: number; observacion?: string }) =>
  datos<ResultadoVarios>(api.post('/central/eventos-varios/cerrar', body));

export const getSenales = () => datos<SenalCentral[]>(leer('/central/senales'));
export const generarEjemplo = (body: { cuenta: string; codigo: string; zona?: string }) => datos(api.post('/central/senales/ejemplo', body));

export const getCuentas = () => datos<CuentaCentral[]>(leer('/central/cuentas'));
export const getBitacoraCuenta = (id: number) => datos<EntradaBitacora[]>(leer(`/central/cuentas/${id}/bitacora`));
export const getClientesDirectorio = () => datos<{ id: number; name: string }[]>(leer('/central/clientes'));
export const getContratosCliente = (id: number) => datos<ContratoCuenta[]>(leer(`/central/clientes/${id}/contratos`));
export const guardarCuenta = (body: CuentaDatos, id?: number) => datos(id ? api.put(`/central/cuentas/${id}`, body) : api.post('/central/cuentas', body));

export const getConfigCentral = () => datos<ConfigCentral>(leer('/central/config'));
export const guardarCodigo = (body: Omit<CodigoCentral, 'id'>, id?: number) => datos(id ? api.put(`/central/codigos/${id}`, body) : api.post('/central/codigos', body));
export const borrarCodigo = (id: number) => datos(api.delete(`/central/codigos/${id}`));
export const guardarCatalogo = (body: Omit<ItemCatalogo, 'id'>, id?: number) => datos(id ? api.put(`/central/catalogos/${id}`, body) : api.post('/central/catalogos', body));
export const borrarCatalogo = (id: number) => datos(api.delete(`/central/catalogos/${id}`));
export const guardarTiempos = (body: { minutosDemorado: number; minutosAvisoSupervisor: number; supervisores: number[] }) => datos(api.put('/central/tiempos', body));
