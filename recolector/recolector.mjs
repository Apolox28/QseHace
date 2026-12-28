// Reúne los panoramas de todas las fuentes en datos/eventos.json.
// Uso: node recolector.mjs [fuente ...]   MAX_PAGINAS=2 limita la lectura para probar.
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { hash, normal, describir, hoyEnChile } from "./util.mjs";
import * as fuentes from "./fuentes.mjs";

const FUENTES = {
  "Chile Cultura": fuentes.chileCultura,
  PuntoTicket: fuentes.puntoTicket,
  Ticketplus: fuentes.ticketplus,
  PortalTickets: fuentes.portalTickets,
  Cinemark: fuentes.cinemark,
  "Cines independientes": fuentes.cinesVetra,
  Eventbrite: fuentes.eventbrite,
  Eventrid: fuentes.eventrid,
  Welcu: fuentes.welcu,
  TicketPro: fuentes.ticketPro,
  "TelónTicket": fuentes.telonTicket,
  "Espacios culturales": fuentes.espaciosCulturales,
  "Redes y prensa": fuentes.redesYPrensa,
};

/** Solo https y con todo escapado: una URL que iOS 15 no entienda invalidaría el archivo entero en la app. */
export function urlSegura(s) {
  if (!URL.canParse(s ?? "")) return null;
  const u = new URL(s);
  return u.protocol === "https:" ? u.href.replace(/%(?![0-9a-f]{2})|[|[\]^\\`{}"<>]/gi, encodeURIComponent) : null;
}

// Abonos y listas de espera se venden, pero no son un panorama.
const NO_ES = /^(?:abonad[oa]s?|abono|membres[ií]a)(?!\p{L})|\babonos \d|campaña de abona|lista de espera/iu;

const MENORES = new Set("a al con de del e el en la las lo los o para por que se sin su un una y".split(" "));
const SIGLAS = new Set("UC UV UCV UDEC USACH VIP EP ABBA GAM CEINA LGBT IA AI UK USA".split(" "));

/** Título legible: sin cierres colgando y sin GRITAR. */
export function tituloLimpio(s) {
  let t = s.replace(/[\s:,|–-]+$/, "").trim();
  if (/^[^”]*“[^”]*$/.test(t)) t = t.replace("“", "");
  if (/\p{Ll}/u.test(t)) return t;
  return t.replace(/[\p{L}\p{M}]+/gu, (p, i) => {
    const baja = p.toLowerCase();
    if (i && MENORES.has(baja) && !/[:.¿¡“"«]\s*$/.test(t.slice(0, i))) return baja;
    // DJ, BTS, XV: siglas y números romanos.
    if (SIGLAS.has(p) || (p.length <= 5 && (!/[AEIOUYÁÉÍÓÚ]/.test(p) || /^[IVX]{2,}$/.test(p)))) return p;
    return /['’]$/.test(t.slice(0, i)) && p.length === 1 ? baja : p[0] + baja.slice(1);
  });
}

const COMUNES = new Set("teatro centro cultural sala municipal santiago chile show vivo tour festival concierto presenta enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre lunes martes miercoles jueves viernes sabado domingo entradas gira obra".split(" "));
const palabras = (s) => new Set(normal(s ?? "").split(" ").filter((p) => p.length > 3 && !COMUNES.has(p) && !/^20\d\d$/.test(p)));

/** Lo mismo anunciado en dos sitios: igual día y comuna, horario compatible y casi el mismo nombre. */
export function esElMismo(a, b) {
  if (a.fuente === b.fuente || a.inicio !== b.inicio || a.comuna !== b.comuna) return false;
  if (a.horas.length && b.horas.length && !a.horas.some((h) => b.horas.includes(h))) return false;
  const [x, y] = [palabras(a.titulo), palabras(b.titulo)];
  const comunes = [...x].filter((p) => y.has(p)).length;
  const menor = Math.min(x.size, y.size);
  if (comunes >= 2 && comunes === menor) return true;
  const sala = palabras(b.lugar);
  const mismoLugar = normal(a.lugar) === normal(b.lugar) || [...palabras(a.lugar)].some((p) => sala.has(p));
  return mismoLugar && menor > 0 && comunes / menor >= 0.6;
}

/** Deja una sola ficha, la de la primera fuente, completada con lo que solo sabe la otra. */
function sinRepetidos(eventos) {
  const grupos = new Map();
  return eventos.filter((e) => {
    const clave = e.inicio + e.comuna;
    const grupo = grupos.get(clave) ?? grupos.set(clave, []).get(clave);
    const otro = grupo.find((g) => esElMismo(g, e));
    if (!otro) return grupo.push(e);
    if (!otro.horas.length) otro.horas = e.horas;
    otro.imagen ??= e.imagen;
    otro.gratis ??= e.gratis;
    otro.precio ??= otro.gratis ? null : e.precio;
    if (otro.lat === null) Object.assign(otro, { lat: e.lat, lon: e.lon });
    return false;
  });
}

/** Quita lo vencido y une el mismo panorama repetido, juntando sus horarios. */
export function limpiar(eventos, hoy) {
  const unicos = new Map();
  for (const e of eventos) {
    const url = urlSegura(e.url);
    if (!e.titulo || e.fin < hoy || !url || NO_ES.test(e.titulo)) continue;
    const id = hash([normal(e.titulo), e.inicio, normal(e.lugar || e.comuna || "")].join("|"));
    const previo = unicos.get(id);
    if (previo) previo.horas = [...new Set([...previo.horas, ...e.horas])].sort();
    else {
      // "2027El abono" y "canciones.Entradas": textos que la fuente publicó pegados.
      const descripcion = describir(e).replace(/(\d|\p{Ll}{3}|[.!?:])(?=[\p{Lu}¡¿]\p{Ll})/gu, "$1 ");
      // Algunas fichas ponen la fecha donde va la dirección.
      const direccion = /\d{1,2}:\d{2}\s*hrs/.test(e.direccion) ? [e.lugar, e.comuna].filter(Boolean).join(", ") : e.direccion;
      unicos.set(id, { ...e, id, url, titulo: tituloLimpio(e.titulo), descripcion, direccion, imagen: urlSegura(e.imagen) });
    }
  }
  return sinRepetidos([...unicos.values()]).sort((a, b) => a.inicio.localeCompare(b.inicio) || a.titulo.localeCompare(b.titulo));
}

async function principal() {
  const archivo = new URL("../datos/eventos.json", import.meta.url);
  const hoy = hoyEnChile();
  const previos = existsSync(archivo) ? JSON.parse(readFileSync(archivo, "utf8")).eventos : [];
  const pedidas = process.argv.slice(2);
  const maxPaginas = +process.env.MAX_PAGINAS || undefined;

  // En paralelo: cada fuente es un sitio distinto y respeta su propia pausa.
  const listas = await Promise.all(
    Object.entries(FUENTES).map(async ([fuente, leer]) => {
      const suyos = previos.filter((e) => e.fuente === fuente);
      if (pedidas.length && !pedidas.includes(fuente)) return { eventos: suyos, ok: true };
      try {
        const eventos = (await leer({ previos: suyos, hoy, maxPaginas })).map((e) => ({ ...e, fuente }));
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
  const temporal = new URL(archivo.href + ".tmp");
  writeFileSync(temporal, JSON.stringify({ generado: new Date().toISOString().slice(0, 19) + "Z", eventos }));
  renameSync(temporal, archivo);
  console.log(`Total: ${eventos.length} panoramas desde ${hoy}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await principal();
