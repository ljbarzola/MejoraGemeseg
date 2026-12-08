import type { CategoriaNovedad, ItemChecklist, TipoPanico, TurnoDelGuardia } from '../../types/guardia';

/** Lo que la pantalla del turno le pide a la página (que arma el registro, lo pone en la cola y lo intenta enviar). */
export interface AccionesGuardia {
  marcarLlegada: (t: TurnoDelGuardia) => Promise<void>;
  leerConsigna: (t: TurnoDelGuardia, consignaId: number, titulo: string) => Promise<void>;
  recibirTurno: (t: TurnoDelGuardia, entregaId: number, conObservacion: boolean, texto: string, checklist?: ItemChecklist[] | null) => Promise<void>;
  novedad: (t: TurnoDelGuardia, d: { categoria: CategoriaNovedad; texto: string; foto: Blob | null }) => Promise<void>;
  ronda: (t: TurnoDelGuardia, d: { codigoPunto: string; texto: string; foto: Blob | null }) => Promise<void>;
  visitaEntrada: (t: TurnoDelGuardia, d: { nombre: string; documento: string; destino: string; autorizadoPor: string }) => Promise<void>;
  vehiculoEntrada: (t: TurnoDelGuardia, d: { placa: string; conductor: string; motivo: string }) => Promise<void>;
  salidaVisita: (t: TurnoDelGuardia, tipo: 'VISITA_SALIDA' | 'VEHICULO_SALIDA', entradaUuid: string | null, registroId: number | null, nombre: string) => Promise<void>;
  /** `texto` es el «Algo más» (o el texto libre si el puesto no tiene lista); `checklist` es null sin lista de relevo. */
  entregar: (t: TurnoDelGuardia, d: { texto: string; checklist: ItemChecklist[] | null }) => Promise<void>;
  panico: (t: TurnoDelGuardia | null, tipo: TipoPanico) => void;
  salir: () => void;
  reintentar: () => void;
  recargar: () => void;
}
