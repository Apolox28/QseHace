// Reúne los panoramas de todas las fuentes en datos/eventos.json.
// Uso: node recolector.mjs [fuente ...]   MAX_PAGINAS=2 limita la lectura para probar.
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { hash, normal, describir, hoyEnChile, sumarDias } from "./util.mjs";
import * as fuentes from "./fuentes.mjs";

const FUENTES = {
  "Chile Cultura": fuentes.chileCultura,
  PuntoTicket: fuentes.puntoTicket,
  Ticketplus: fuentes.ticketplus,
  PortalTickets: fuentes.portalTickets,
  Cinemark: fuentes.cinemark,
  "Cines independientes": fuentes.cinesVetra,
  Eventbrite: fuentes.eventbrite,
  "Redes y prensa": fuentes.redesYPrensa,
};

/** Solo https y con todo escapado: una URL que iOS 15 no entienda invalidaría el archivo entero en la app. */
export function urlSegura(s) {
  if (!URL.canParse(s ?? "")) return null;
  const u = new URL(s);
  return u.protocol === "https:" ? u.href.replace(/%(?![0-9a-f]{2})|[|[\]^\\`{}"<>]/gi, encodeURIComponent) : null;
}

/** Quita lo vencido y une el mismo panorama repetido, juntando sus horarios. */
export function limpiar(eventos, hoy) {
  const unicos = new Map();
  for (const e of eventos) {
    const url = urlSegura(e.url);
    if (!e.titulo || e.fin < hoy || !url) continue;
    const id = hash([normal(e.titulo), e.inicio, normal(e.lugar || e.comuna || "")].join("|"));
    const previo = unicos.get(id);
    if (previo) previo.horas = [...new Set([...previo.horas, ...e.horas])].sort();
    else unicos.set(id, { ...e, id, url, descripcion: describir(e), imagen: urlSegura(e.imagen) });
  }
  return [...unicos.values()].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.titulo.localeCompare(b.titulo));
}

async function principal() {
  const archivo = new URL("../datos/eventos.json", import.meta.url);
  const estado = new URL("../datos/vistos.json", import.meta.url);
  const hoy = hoyEnChile();
  const previos = existsSync(archivo) ? JSON.parse(readFileSync(archivo, "utf8")).eventos : [];
  const vistos = existsSync(estado) ? JSON.parse(readFileSync(estado, "utf8")) : {};
  const pedidas = process.argv.slice(2);
  const maxPaginas = +process.env.MAX_PAGINAS || undefined;

  // En paralelo: cada fuente es un sitio distinto y respeta su propia pausa.
  const listas = await Promise.all(
    Object.entries(FUENTES).map(async ([fuente, leer]) => {
      const suyos = previos.filter((e) => e.fuente === fuente);
      if (pedidas.length && !pedidas.includes(fuente)) return { eventos: suyos, ok: true };
      try {
        const eventos = (await leer({ previos: suyos, hoy, vistos, maxPaginas })).map((e) => ({ ...e, fuente }));
        if (!eventos.length && suyos.length) throw new Error("no entregó nada; ¿cambió el sitio?");
        console.log(`${fuente}: ${eventos.length}`);
        return { eventos, ok: true };
      } catch (e) {
        // Una fuente caída conserva lo que ya se sabía de ella.
        console.error(`::warning::${fuente} falló: ${e.message}`);
        return { eventos: suyos, ok: false };
      }
    }),
  );
  if (!listas.some((l) => l.ok)) throw new Error("fallaron todas las fuentes");

  const eventos = limpiar(listas.flatMap((l) => l.eventos), hoy);
  const guardar = (url, datos) => {
    const temporal = new URL(url.href + ".tmp");
    writeFileSync(temporal, JSON.stringify(datos));
    renameSync(temporal, url);
  };
  guardar(archivo, { generado: new Date().toISOString().slice(0, 19) + "Z", eventos });
  guardar(estado, Object.fromEntries(Object.entries(vistos).filter(([, dia]) => dia >= sumarDias(hoy, -60))));
  console.log(`Total: ${eventos.length} panoramas desde ${hoy}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await principal();
