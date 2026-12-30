import { api } from './auth.service';

/**
 * Clientes de Custodias (`/custodias-clientes`): los que se agregaron a mano, los que ya tienen viajes de custodia y
 * los que llegaron de Ventas al ganar una custodia. Es el mismo registro del Directorio, pero aquí solo se ven y se
 * editan los datos de contacto: nada comercial.
 */

export type OrigenClienteCustodias = 'MANUAL' | 'VENTAS' | 'VIAJE';

export interface ValorContactoCliente {
  label: string;
  value: string;
}

export interface ContactoClienteCustodias {
  id: number;
  name: string;
  role: string | null;
  phones: ValorContactoCliente[];
  emails: ValorContactoCliente[];
}

export interface ClienteCustodias {
  id: number;
  nombre: string;
  ruc: string | null;
  contactoPrincipal: { nombre: string; cargo: string | null } | null;
  telefonos: string[];
  correos: string[];
  direccion: string | null;
  /** El teléfono, correo y dirección del propio cliente (los que se editan; los de sus contactos van en `contactos`). */
  telefono: string | null;
  correo: string | null;
  contactos: ContactoClienteCustodias[];
  origen: OrigenClienteCustodias;
  quitado: boolean;
  viajes: number;
  ultimoViaje: string | null;
}

export interface ViajeDeCliente {
  id: number;
  numeroGuia: string;
  estado: string;
  tipoCustodia: string;
  fechaHoraSalida: string | null;
  fechaHoraLlegada: string | null;
  ciudadSalida?: string | null;
  ciudadLlegada?: string | null;
  direccionSalida: string;
  direccionLlegada: string;
}

export interface AgregarClienteDatos {
  /** Un cliente que ya existe en el Directorio… */
  salesClientId?: number;
  /** …o uno nuevo «solo datos». */
  nombre?: string;
  ruc?: string;
  telefono?: string;
  correo?: string;
  direccion?: string;
}

export interface ContactoAEditar {
  /** Con `id` se edita la persona; sin `id` se agrega. */
  id?: number;
  name: string;
  role?: string;
  phones: ValorContactoCliente[];
  emails: ValorContactoCliente[];
}

export interface EditarContactoDatos {
  /** Corregir el RUC o la cédula (solo se revisa si cambia). */
  ruc?: string;
  telefono?: string;
  correo?: string;
  direccion?: string;
  contactos?: ContactoAEditar[];
}

export const getClientesCustodias = () =>
  api.get('/custodias-clientes').then((r) => r.data as ClienteCustodias[]);

export const getViajesDeCliente = (salesClientId: number) =>
  api.get(`/custodias-clientes/${salesClientId}/viajes`).then((r) => r.data as ViajeDeCliente[]);

/** Agrega un cliente a la lista. `yaExistia` es true cuando el «nuevo» ya estaba en el Directorio y se usó ese. */
export const agregarClienteCustodias = (datos: AgregarClienteDatos) =>
  api.post('/custodias-clientes', datos).then((r) => r.data as ClienteCustodias & { yaExistia: boolean });

export const editarContactoClienteCustodias = (salesClientId: number, datos: EditarContactoDatos) =>
  api.patch(`/custodias-clientes/${salesClientId}`, datos).then((r) => r.data as ClienteCustodias);

export const quitarClienteCustodias = (salesClientId: number) =>
  api.post(`/custodias-clientes/${salesClientId}/quitar`).then((r) => r.data as ClienteCustodias);

export const restaurarClienteCustodias = (salesClientId: number) =>
  api.post(`/custodias-clientes/${salesClientId}/restaurar`).then((r) => r.data as ClienteCustodias);
