import { TARIFAS_CUSTODIA_POR_DEFECTO as T, limpiarTarifas } from './cotizador-custodia.util';
import { diferenciasTarifas } from './tarifas-custodia-historial.util';

describe('diferenciasTarifas', () => {
  it('sin cambios no anota nada', () => {
    expect(diferenciasTarifas(T, limpiarTarifas(T))).toEqual([]);
  });

  it('anota el galón, una región nueva, una quitada y un extra cambiado', () => {
    const despues = limpiarTarifas(
      {
        combustibleGalon: 3.5,
        regiones: [{ nombre: 'Costa', agente: 40 }, { nombre: 'Oriente', agente: 50 }],
        extras: T.extras.map((x) => (x.id === 'pernocta' ? { ...x, valor: 15 } : x)),
      },
      T,
    );
    expect(diferenciasTarifas(T, despues)).toEqual([
      { campo: 'Combustible ($/galón)', antes: '3.17', despues: '3.5' },
      { campo: 'Región Costa ($/viaje)', antes: '25', despues: '40' },
      { campo: 'Región Oriente ($/viaje)', antes: '—', despues: '50' },
      { campo: 'Región Sierra ($/viaje)', antes: '45', despues: '—' },
      { campo: 'Extra «Relevo / pernocta»', antes: '0 $ por jornada', despues: '15 $ por jornada' },
    ]);
  });
});
