import { useCallback, useEffect, useRef, useState } from 'react';
import type { ObjectDetector } from '@mediapipe/tasks-vision';
import { medirMovimiento, type Sensibilidad } from '../../utils/movimiento';

/**
 * Fuente de «Probar cámara»: la cámara, un video subido (se trata igual que la cámara) o una imagen.
 * Hace el movimiento (comparando cuadros, sin IA), el detector local de MediaPipe (qué hay) y arma la «alarma»
 * (4 fotos seguidas, o 1 si es una imagen) para que un modelo diga qué está pasando.
 * Todo ocurre en el navegador: ninguna imagen ni video sale de aquí hasta que se pide el análisis.
 */

export type Procesador = 'CPU' | 'GPU';
export type Fuente = 'camara' | 'video' | 'imagen';
export interface Alarma { numero: number; hora: string; fotos: string[]; vio: string[]; origen: string }

const FOTOS_POR_ALARMA = 4;
const ENTRE_FOTOS_MS = 700;
const CADA_MS = 200;
const ANCHO_FOTO = 512;
const ALTO_MAXIMO_FOTO = 768;
/** Los primeros segundos no cuentan: la cámara todavía ajusta la luz; un video necesita mucho menos. */
const CALENTAMIENTO_MS = { camara: 2000, video: 300 };

const NOMBRES: Record<string, string> = {
  person: 'persona', car: 'carro', motorcycle: 'moto', bicycle: 'bicicleta', truck: 'camión', bus: 'bus', dog: 'perro', cat: 'gato',
  bird: 'ave', chair: 'silla', couch: 'sofá', bed: 'cama', 'dining table': 'mesa', 'cell phone': 'celular', laptop: 'laptop',
  tv: 'pantalla', keyboard: 'teclado', mouse: 'mouse', book: 'libro', bottle: 'botella', cup: 'taza', backpack: 'mochila',
  handbag: 'cartera', suitcase: 'maleta', knife: 'cuchillo', scissors: 'tijeras', clock: 'reloj', 'potted plant': 'planta',
  umbrella: 'paraguas', tie: 'corbata', refrigerator: 'refrigeradora', horse: 'caballo', cow: 'vaca', sheep: 'oveja', bear: 'oso',
  elephant: 'elefante', zebra: 'cebra', giraffe: 'jirafa', bench: 'banca', 'traffic light': 'semáforo', 'stop sign': 'señal de pare',
  'fire hydrant': 'hidrante', boat: 'bote', train: 'tren', airplane: 'avión', 'sports ball': 'balón', skateboard: 'patineta',
  'baseball bat': 'bate', vase: 'florero', toilet: 'inodoro', sink: 'lavabo', oven: 'horno', microwave: 'microondas',
};

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Foto JPEG reducida de lo que se ve en el video o en la imagen. */
function fotografiar(origen: HTMLVideoElement | HTMLImageElement) {
  const ancho = origen instanceof HTMLVideoElement ? origen.videoWidth : origen.naturalWidth;
  const alto = origen instanceof HTMLVideoElement ? origen.videoHeight : origen.naturalHeight;
  const escala = Math.min(ANCHO_FOTO / ancho, ALTO_MAXIMO_FOTO / alto);
  const c = document.createElement('canvas');
  c.width = Math.round(ancho * escala);
  c.height = Math.round(alto * escala);
  c.getContext('2d')!.drawImage(origen, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}

export function useCamaraPrueba() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const imagenRef = useRef<HTMLImageElement>(null);
  const marcoRef = useRef<HTMLCanvasElement>(null);
  const detector = useRef<ObjectDetector | null>(null);
  const flujo = useRef<MediaStream | null>(null);
  const direccion = useRef(''); // URL local del archivo abierto
  const actual = useRef<Fuente | null>(null);
  const turno = useRef(0); // cambia al cambiar de fuente: descarta capturas a medias
  const anterior = useRef<Uint8ClampedArray | null>(null);
  const armada = useRef(true);
  const ocupada = useRef(false);
  const desde = useRef(0);
  const cuenta = useRef(0);
  const ultimoVisto = useRef<string[]>([]);
  const origen = useRef(''); // nombre del archivo o «Cámara», para el historial de pruebas
  const sensibilidadActual = useRef<Sensibilidad>('media');

  const [fuente, setFuente] = useState<Fuente | null>(null);
  const [archivo, setArchivo] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [procesador, setProcesador] = useState<Procesador>('CPU');
  const [sensibilidad, setSensibilidad] = useState<Sensibilidad>('media');
  const [movimiento, setMovimiento] = useState({ parte: 0, hay: false });
  const [vio, setVio] = useState<string[]>([]);
  const [msDetector, setMsDetector] = useState(0);
  const [capturando, setCapturando] = useState(false);
  const [vigilando, setVigilando] = useState(true);
  const [alarma, setAlarma] = useState<Alarma | null>(null);
  const [video, setVideo] = useState({ reproduciendo: false, segundo: 0, duracion: 0 });

  useEffect(() => { sensibilidadActual.current = sensibilidad; }, [sensibilidad]);

  const nuevaAlarma = useCallback((fotos: string[], vistos: string[]) => {
    cuenta.current++;
    setAlarma({ numero: cuenta.current, hora: new Date().toLocaleTimeString('es-EC'), fotos, vio: vistos, origen: origen.current });
  }, []);

  /** Corre el detector sobre lo que se está viendo y pinta los recuadros. */
  const detectar = useCallback((origen: HTMLVideoElement | HTMLImageElement) => {
    const marco = marcoRef.current;
    if (!detector.current || !marco) return null;
    const inicio = performance.now();
    const { detections } = detector.current.detectForVideo(origen, inicio);
    const ms = performance.now() - inicio;

    marco.width = origen instanceof HTMLVideoElement ? origen.videoWidth : origen.naturalWidth;
    marco.height = origen instanceof HTMLVideoElement ? origen.videoHeight : origen.naturalHeight;
    const g = marco.getContext('2d')!;
    const grosor = Math.max(1, marco.width / 640);
    g.lineWidth = 3 * grosor;
    g.font = `600 ${Math.round(18 * grosor)}px sans-serif`;
    const nombres: string[] = [];
    for (const d of detections) {
      const c = d.categories[0];
      const nombre = NOMBRES[c.categoryName] ?? c.categoryName;
      nombres.push(nombre);
      const b = d.boundingBox!;
      g.strokeStyle = g.fillStyle = c.categoryName === 'person' ? '#e53e3e' : '#3182ce';
      g.strokeRect(b.originX, b.originY, b.width, b.height);
      g.fillText(`${nombre} ${Math.round(c.score * 100)}%`, b.originX + 4, Math.max(18 * grosor, b.originY - 6));
    }
    ultimoVisto.current = nombres;
    setVio(nombres);
    return ms;
  }, []);

  const capturar = useCallback(async () => {
    const v = videoRef.current;
    if (!v || ocupada.current || (actual.current !== 'camara' && actual.current !== 'video')) return;
    const mio = turno.current;
    ocupada.current = true;
    armada.current = false;
    setVigilando(false);
    setCapturando(true);
    // Con el video en pausa las 4 fotos saldrían iguales: se deja correr mientras se toman.
    if (actual.current === 'video' && v.paused && !v.ended) await v.play().catch(() => {});
    const fotos: string[] = [];
    const vistos = new Set<string>();
    for (let i = 0; i < FOTOS_POR_ALARMA && turno.current === mio; i++) {
      if (i) await esperar(ENTRE_FOTOS_MS);
      if (turno.current !== mio) break;
      fotos.push(fotografiar(v));
      ultimoVisto.current.forEach((n) => vistos.add(n));
    }
    if (turno.current !== mio) return;
    ocupada.current = false;
    setCapturando(false);
    // El video se detiene en la alarma para preguntar sin que se pase lo que sigue.
    if (actual.current === 'video') v.pause();
    nuevaAlarma(fotos, [...vistos]);
  }, [nuevaAlarma]);

  const vigilar = useCallback(() => {
    armada.current = true;
    anterior.current = null;
    desde.current = performance.now() + CALENTAMIENTO_MS[actual.current === 'video' ? 'video' : 'camara'];
    setVigilando(true);
    if (actual.current === 'video') void videoRef.current?.play().catch(() => {});
  }, []);

  const apagar = useCallback(() => {
    turno.current++;
    actual.current = null;
    ocupada.current = false;
    flujo.current?.getTracks().forEach((t) => t.stop());
    flujo.current = null;
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.srcObject = null;
      v.removeAttribute('src');
      v.load();
    }
    if (direccion.current) URL.revokeObjectURL(direccion.current);
    direccion.current = '';
    imagenRef.current?.removeAttribute('src');
    anterior.current = null;
    ultimoVisto.current = [];
    setFuente(null);
    setArchivo('');
    setCapturando(false);
    setMovimiento({ parte: 0, hay: false });
    setVio([]);
    setMsDetector(0);
    setVideo({ reproduciendo: false, segundo: 0, duracion: 0 });
    marcoRef.current?.getContext('2d')?.clearRect(0, 0, marcoRef.current.width, marcoRef.current.height);
  }, []);

  const encender = useCallback(async () => {
    apagar();
    setError('');
    setCargando(true);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
      flujo.current = s;
      const v = videoRef.current!;
      v.srcObject = s;
      await v.play();
      actual.current = 'camara';
      origen.current = 'Cámara';
      setFuente('camara');
      vigilar();
    } catch (e) {
      console.error(e);
      setError('No se pudo abrir la cámara. Revisa que el navegador tenga permiso y que otro programa no la esté usando.');
    } finally {
      setCargando(false);
    }
  }, [apagar, vigilar]);

  const abrirArchivo = useCallback(async (f: File) => {
    apagar();
    setError('');
    setCargando(true);
    const mio = turno.current;
    const esImagen = f.type.startsWith('image/');
    origen.current = f.name;
    try {
      direccion.current = URL.createObjectURL(f);
      if (esImagen) {
        const img = imagenRef.current!;
        img.src = direccion.current;
        await img.decode();
        // Recién abierta la página el detector puede tardar unos segundos en estar listo.
        for (let i = 0; i < 50 && !detector.current; i++) await esperar(100);
        if (turno.current !== mio) return;
        actual.current = 'imagen';
        setFuente('imagen');
        setArchivo(f.name);
        ultimoVisto.current = [];
        const ms = detectar(img);
        if (ms !== null) setMsDetector(Math.round(ms));
        setVigilando(false);
        nuevaAlarma([fotografiar(img)], [...new Set(ultimoVisto.current)]);
      } else {
        const v = videoRef.current!;
        v.src = direccion.current;
        await v.play();
        if (turno.current !== mio) return;
        if (!v.videoWidth) throw new Error('El video no trae imagen');
        actual.current = 'video';
        setFuente('video');
        setArchivo(f.name);
        vigilar();
      }
    } catch (e) {
      console.error(e);
      if (turno.current !== mio) return;
      apagar();
      setError(esImagen ? 'No se pudo abrir la imagen. Usa un archivo JPG o PNG.' : 'No se pudo abrir el video. Usa un archivo MP4 o WebM.');
    } finally {
      setCargando(false);
    }
  }, [apagar, detectar, nuevaAlarma, vigilar]);

  const alternarVideo = useCallback(() => {
    const v = videoRef.current;
    if (!v || actual.current !== 'video') return;
    if (v.paused) { anterior.current = null; void v.play().catch(() => {}); } else v.pause();
  }, []);

  const irA = useCallback((segundo: number) => {
    const v = videoRef.current;
    if (!v || actual.current !== 'video') return;
    anterior.current = null; // saltar no es movimiento
    v.currentTime = segundo;
    setVideo((e) => ({ ...e, segundo }));
  }, []);

  // El detector se arma al entrar y cada vez que se cambia de procesador.
  useEffect(() => {
    let vigente = true;
    (async () => {
      try {
        const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
        const archivos = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        const nuevo = await ObjectDetector.createFromOptions(archivos, {
          baseOptions: { modelAssetPath: '/mediapipe/efficientdet_lite0.tflite', delegate: procesador },
          runningMode: 'VIDEO',
          scoreThreshold: 0.4,
          maxResults: 8,
        });
        if (!vigente) { nuevo.close(); return; }
        detector.current?.close();
        detector.current = nuevo;
      } catch (e) {
        console.error(e);
        if (vigente) setError('No se pudo cargar el detector. La cámara y los modelos funcionan igual.');
      }
    })();
    return () => { vigente = false; };
  }, [procesador]);

  useEffect(() => () => { apagar(); detector.current?.close(); detector.current = null; }, [apagar]);

  useEffect(() => {
    if (fuente !== 'camara' && fuente !== 'video') return;
    const chico = document.createElement('canvas');
    chico.width = 64;
    chico.height = 48;
    const pintor = chico.getContext('2d', { willReadFrequently: true })!;
    const tiempos: number[] = [];
    const t = window.setInterval(() => {
      const v = videoRef.current;
      if (!v) return;
      if (fuente === 'video') setVideo({ reproduciendo: !v.paused && !v.ended, segundo: v.currentTime, duracion: Number.isFinite(v.duration) ? v.duration : 0 });
      if (v.readyState < 2) return;

      // Movimiento: cuántos puntos de una miniatura en grises cambiaron desde el cuadro anterior.
      pintor.drawImage(v, 0, 0, 64, 48);
      const { data } = pintor.getImageData(0, 0, 64, 48);
      const gris = new Uint8ClampedArray(64 * 48);
      for (let i = 0; i < gris.length; i++) gris[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
      const medida = anterior.current ? medirMovimiento(anterior.current, gris, sensibilidadActual.current) : { parte: 0, hay: false };
      anterior.current = gris;
      setMovimiento(medida);

      const ms = detectar(v);
      if (ms !== null) {
        tiempos.push(ms);
        if (tiempos.length > 10) tiempos.shift();
        setMsDetector(Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length));
      }

      if (armada.current && !v.paused && performance.now() > desde.current && medida.hay) void capturar();
    }, CADA_MS);
    return () => window.clearInterval(t);
  }, [fuente, capturar, detectar]);

  return {
    videoRef, imagenRef, marcoRef, fuente, archivo, cargando, error, encender, abrirArchivo, apagar,
    procesador, setProcesador, sensibilidad, setSensibilidad,
    movimiento: movimiento.parte, hayMovimiento: movimiento.hay, vio, msDetector,
    capturando, vigilando, vigilar, capturar, alarma,
    video, alternarVideo, irA,
  };
}
