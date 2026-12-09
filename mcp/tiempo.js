// Manejo de fechas en hora de Colombia (UTC-5, sin horario de verano).
// Formato guardado en la base: 'AAAA-MM-DD HH:MM'. La variable AHORA fija la hora en pruebas.
const OFFSET_MS = -5 * 36e5;

const aTexto = (ms) => new Date(ms + OFFSET_MS).toISOString().slice(0, 16).replace("T", " ");

export const aMs = (texto) => Date.parse(texto.replace(" ", "T") + ":00-05:00");

export function ahora() {
  return process.env.AHORA || aTexto(Date.now());
}

export const sumarHoras = (texto, horas) => aTexto(aMs(texto) + horas * 36e5);

export const horasEntre = (desde, hasta) => (aMs(hasta) - aMs(desde)) / 36e5;
