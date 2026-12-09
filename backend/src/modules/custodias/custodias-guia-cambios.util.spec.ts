import { cambiosDeGuia } from './custodias-guia-cambios.util';

describe('cambiosDeGuia', () => {
  const nombres: Record<string, string> = { '7': 'Peso', '9': 'Sello plástico' };
  const nombreDe = (id: string) => nombres[id] ?? null;

  it('detecta el n.º de guía del cliente y los campos generales', () => {
    const r = cambiosDeGuia(
      { numeroGuiaCliente: '', campos: { '7': 10 } },
      { numeroGuiaCliente: 'GR-001', campos: { '7': 12 } },
      nombreDe,
    );
    expect(r).toEqual([
      { campo: 'N.º de guía del cliente', antes: '', despues: 'GR-001' },
      { campo: 'Peso', antes: '10', despues: '12' },
    ]);
  });

  it('no repite lo que no cambió y no cuenta los campos-sello', () => {
    const g = { campos: { '7': 'x' }, etiquetas: { '9': { nombre: 'Sello plástico', tipo: 'TEXTO', bloque: 'CONTENEDOR', enPdf: true, esSello: true, orden: 1 } } };
    expect(cambiosDeGuia(g, { ...g }, nombreDe)).toEqual([]);
    const c1 = { ...g, contenedores: [{ numero: 'A', choferNombre: '', choferCedula: '', placaCabezal: '', guia: '', lote: '', campos: { '9': '1' } }] };
    const c2 = { ...g, contenedores: [{ ...c1.contenedores[0], campos: { '9': '2', '7': 'a' } }] };
    expect(cambiosDeGuia(c1, c2, nombreDe)).toEqual([{ campo: 'Peso (contenedor 1)', antes: '', despues: 'a' }]);
  });
});
