import { spawn } from 'child_process';

export interface Energia {
  vatios: number;
  wh: number;
}

/**
 * Lee los vatios de la tarjeta gráfica (con su propio sensor) mientras dura una consulta. Solo la tarjeta: el
 * procesador y el resto de la laptop no tienen sensor que se pueda leer así. Sin tarjeta NVIDIA devuelve null.
 */
export function medirEnergia(): () => Energia | null {
  const inicio = Date.now();
  const lecturas: number[] = [];
  const proceso = spawn(
    'nvidia-smi',
    [
      '-i',
      '0',
      '--query-gpu=power.draw',
      '--format=csv,noheader,nounits',
      '-lms',
      '250',
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  proceso.on('error', () => {});
  proceso.stdout.on('data', (trozo: Buffer) => {
    for (const linea of trozo.toString().split('\n')) {
      const vatios = Number(linea.trim());
      if (vatios > 0) lecturas.push(vatios);
    }
  });
  return () => {
    proceso.kill();
    if (!lecturas.length) return null;
    const vatios = lecturas.reduce((t, v) => t + v, 0) / lecturas.length;
    return { vatios, wh: (vatios * (Date.now() - inicio)) / 3_600_000 };
  };
}
