import { recursosDelViaje } from './custodias-recursos.util';

describe('recursos asignados del viaje (M-090)', () => {
  const viaje = {
    choferName: 'Ana Chofer', choferCedula: '111',
    custodio1Name: 'Luis Uno', custodio1Cedula: '222',
    custodio2Name: 'Mara Dos', custodio2Cedula: '333',
    custodio3Name: '', custodio3Cedula: '',
    patrulla: '12', placa: 'GEM-102',
  };
  it('no repite al custodio de cabina entre los tripulantes', () => {
    const r = recursosDelViaje(viaje, {
      supervisor: 'Sup Uno',
      contenedores: [{ numero: 'ABCU1', choferNombre: '', choferCedula: '', placaCabezal: '', guia: '', lote: '', cabina: { custodio: 'custodio2', placa: 'XYZ-1', tipoVehiculo: 'Camioneta' } }],
    });
    expect(r.tripulantes.map((p) => p.nombre)).toEqual(['Luis Uno']);
    expect(r.cabinas[0].custodio?.nombre).toBe('Mara Dos');
    expect(r.supervisor).toBe('Sup Uno');
    expect(r.vehiculo).toBe('Patrulla 12 · Placa GEM-102');
    expect(r.chofer?.nombre).toBe('Ana Chofer');
  });
  it('sin guía deja todos como tripulantes', () => {
    const r = recursosDelViaje(viaje, null);
    expect(r.tripulantes).toHaveLength(2);
    expect(r.cabinas).toHaveLength(0);
    expect(r.supervisor).toBe('');
  });
});
