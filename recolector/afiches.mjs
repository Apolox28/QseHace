// Lee el texto de los afiches con leer_afiches.py y recuerda lo leído en datos/afiches.json: cada imagen se lee una sola vez.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { hoyEnChile, normal, sumarDias } from "./util.mjs";

const ARCHIVO = new URL("../datos/afiches.json", import.meta.url);
const DIAS_MEMORIA = 60;
// A unos 2 segundos por imagen, media hora por corrida; lo que quede se lee en la siguiente.
let cupo = +(process.env.MAX_AFICHES ?? 900);

const FECHA_U_HORA = /\d{1,2}[:.]\d\d|\d{1,2}\s*(?:hrs?|horas|h|[ap]m)\b|\d{1,2}\s*(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)/i;

/** Afiche claro: se lee bien y anuncia algo con fecha u hora. Una foto con un logo o un aviso de descuento no lo es. */
export function esAfiche({ ancho, alto, lineas }) {
  const claras = lineas.filter(([, seguridad]) => seguridad >= 0.85);
  return Math.min(ancho, alto) >= 500 && claras.length >= 3 && claras.length / lineas.length >= 0.7 && FECHA_U_HORA.test(claras.map(([t]) => t).join(" ")) && !claras.some(([t]) => /^\d+\s?%/.test(t));
}

const RELLENO = /present|entrada|preventa|general|gratis|gratuit|acceso|tributo|estreno|corporaci|municipal|fundaci|ministerio|cultural|teatro a mil|teatroamil|programaci|cartelera|www|\.c(?:l|om)\b|@|\$|direcci|hor[as]{2}|m[uú]sica$|^(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)s?$/i;

/** El nombre de la actividad es lo más grande del afiche que no sea fecha, lugar ni auspicio. */
export function tituloDelAfiche({ lineas }, lugar) {
  const sirven = lineas.filter(([t, c, , , w, h]) => c >= 0.92 && w > h && !FECHA_U_HORA.test(t) && !RELLENO.test(t) && t.replace(/[^\p{L}]/gu, "").length >= 3 && !normal(lugar).includes(normal(t)));
  const mayor = sirven.reduce((a, b) => (b[5] > (a?.[5] ?? 0) ? b : a), null);
  if (!mayor) return null;
  // "DUNA:" / "PARTE TRES": las líneas vecinas de parecido tamaño son el mismo nombre.
  const grandes = sirven.filter((l) => l[5] >= mayor[5] * 0.6).sort((a, b) => a[3] - b[3] || a[2] - b[2]);
  let [desde, hasta] = [grandes.indexOf(mayor), grandes.indexOf(mayor)];
  const juntas = (a, b) => b[3] - (a[3] + a[5]) < mayor[5] * 0.9;
  while (desde > 0 && juntas(grandes[desde - 1], grandes[desde])) desde--;
  while (hasta < grandes.length - 1 && juntas(grandes[hasta], grandes[hasta + 1])) hasta++;
  const titulo = grandes.slice(desde, hasta + 1).map(([t]) => t).join(" ").trim();
  return titulo.length >= 4 && titulo.length <= 80 ? titulo : null;
}

let guardado;
/** Lo escrito en la imagen de un panorama, si ya se leyó. */
export function textoDelAfiche(e) {
  guardado ??= existsSync(ARCHIVO) ? JSON.parse(readFileSync(ARCHIVO, "utf8")) : {};
  return (guardado[e.url] ?? guardado[e.imagen])?.lineas.map(([t]) => t).join(" ") ?? "";
}

/** Lo leído de cada imagen, por clave. Si falta el lector o una imagen falla, sigue con lo que ya se sabía. */
export async function leerAfiches(imagenes) {
  const hoy = hoyEnChile();
  const memoria = existsSync(ARCHIVO) ? JSON.parse(readFileSync(ARCHIVO, "utf8")) : {};
  const faltan = imagenes.filter((x) => !memoria[x.clave]).slice(0, cupo);
  cupo -= faltan.length;
  for (const { clave } of imagenes) if (memoria[clave]) memoria[clave].visto = hoy;
  if (faltan.length) {
    await new Promise((listo) => {
      const lector = spawn("python3", [new URL("leer_afiches.py", import.meta.url).pathname], { stdio: ["pipe", "pipe", "inherit"] });
      lector.on("error", (e) => (console.error(`::warning::No se leyeron afiches: ${e.message}`), listo()));
      lector.on("close", (codigo) => (codigo && console.error(`::warning::El lector de afiches terminó con error ${codigo}`), listo()));
      lector.stdin.on("error", () => {}); // Si el lector no parte, "close" ya lo informa.
      createInterface({ input: lector.stdout }).on("line", (l) => {
        const { clave, ...lectura } = JSON.parse(l);
        memoria[clave] = { ...lectura, visto: hoy };
      });
      lector.stdin.end(JSON.stringify(faltan));
    });
    const limite = sumarDias(hoy, -DIAS_MEMORIA);
    const temporal = new URL(ARCHIVO.href + ".tmp");
    writeFileSync(temporal, JSON.stringify(Object.fromEntries(Object.entries(memoria).filter(([, v]) => v.visto >= limite))));
    renameSync(temporal, ARCHIVO);
  }
  guardado = memoria;
  console.log(`  Afiches: ${faltan.filter((x) => memoria[x.clave]).length} leídos ahora, ${imagenes.filter((x) => memoria[x.clave]).length} de ${imagenes.length} conocidos`);
  return new Map(imagenes.filter((x) => memoria[x.clave]).map((x) => [x.clave, memoria[x.clave]]));
}
