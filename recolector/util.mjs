import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const { regiones } = JSON.parse(readFileSync(new URL("../datos/comunas.json", import.meta.url), "utf8"));

export const normal = (s) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Ntilde: "Ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", uuml: "ü", ndash: "–", mdash: "—", hellip: "…", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", iquest: "¿", iexcl: "¡", deg: "°" };

/** HTML a texto plano. */
export const texto = (html = "") =>
  html
    .replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (todo, hex, dec, nombre) => {
      const n = hex ? parseInt(hex, 16) : dec ? +dec : 0;
      return n ? (n <= 0x10ffff ? String.fromCodePoint(n) : "") : (ENTIDADES[nombre] ?? todo);
    })
    .replace(/\s+/g, " ")
    .trim();

/** Todos los objetos schema.org que la página declara. */
export function jsonld(html) {
  const salida = [];
  for (const [, crudo] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      salida.push(JSON.parse(crudo));
    } catch {
      // Un bloque mal formado no invalida los demás de la página.
    }
  }
  return salida.flat();
}

const REGION_DE = new Map(regiones.flatMap((r) => r.comunas.map((c) => [normal(c), { comuna: c, region: r.nombre }])));
REGION_DE.set("santiago centro", REGION_DE.get("santiago"));
REGION_DE.set("calera", REGION_DE.get("la calera"));
REGION_DE.set("llaillay", REGION_DE.get("llay llay"));
REGION_DE.set("puerto natales", REGION_DE.get("natales"));

/** La comuna nombrada en medio de una frase: "Machalí Criollo 2027". Gana la de nombre más largo. */
export function comunaEnFrase(s) {
  const t = ` ${normal(s)} `;
  const clave = [...REGION_DE.keys()].filter((c) => t.includes(` ${c} `)).sort((a, b) => b.length - a.length)[0];
  return REGION_DE.get(clave) ?? null;
}

/** Busca la comuna en una dirección separada por comas o guiones, partiendo por el final. */
export function comunaDe(direccion = "") {
  const partes = (direccion ?? "").split(/,|\s[-–|]\s|\n/).reverse().map((p) => normal(p.replace(/\b\d{7}\b/g, "")));
  const halladas = partes.map((p) => REGION_DE.get(p)).filter(Boolean);
  // "Puerto Varas, Los Lagos": al final va la región, que se llama igual que una comuna.
  if (halladas.length > 1 && ["Los Lagos", "Aysén", "Valparaíso", "Coquimbo", "Antofagasta"].includes(halladas[0].comuna) && halladas[1] !== halladas[0]) return halladas[1];
  // "Las Condes, Santiago": Santiago ahí es la ciudad, no la comuna.
  if (halladas.length) return (halladas[0].comuna === "Santiago" && halladas.find((h) => h.region === halladas[0].region && h.comuna !== "Santiago")) || halladas[0];
  // "Teatro Municipal de Valparaíso", pero no "Avenida Concepción 120".
  for (const p of partes) {
    for (let i = p.indexOf(" de "); i >= 0; i = p.indexOf(" de ", i + 1)) {
      const hallada = REGION_DE.get(p.slice(i + 4));
      if (hallada) return hallada;
    }
  }
  return null;
}

/** "Faro de La Serena" y "21K Puerto Montt" terminan en su comuna. */
export function comunaAlFinal(s = "") {
  const palabras = normal(s).split(" ");
  for (let i = Math.max(0, palabras.length - 4); i < palabras.length; i++) {
    const hallada = REGION_DE.get(palabras.slice(i).join(" "));
    if (hallada) return hallada;
  }
  return null;
}

const CLAVES_REGION = [["arica", 0], ["tarapaca", 1], ["antofagasta", 2], ["atacama", 3], ["coquimbo", 4], ["valparaiso", 5], ["metropolitana", 6], ["higgins", 7], ["maule", 8], ["nuble", 9], ["bio", 10], ["araucania", 11], ["rios", 12], ["lagos", 13], ["aysen", 14], ["magallanes", 15]];
export function regionDe(nombre = "") {
  const n = normal(nombre);
  const clave = CLAVES_REGION.find(([k]) => n.includes(k));
  return clave ? regiones[clave[1]].nombre : null;
}

/** Fecha de hoy en Chile, AAAA-MM-DD. */
export const hoyEnChile = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "America/Santiago" });

export const sumarDias = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

export const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
// Meses completos o su abreviatura: "2 marionetas" y "18 mayores" no son fechas.
const RE_FECHA = /(?<!\d)((?:\d{1,2}\s*(?:,|y|e|al?|hasta el|[-–])\s*)*\d{1,2})\s+(?:de\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|mayo?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sept?(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)(?![\p{L}])\.?(?:\s*(?:del?\s+)?(20\d\d))?/giu;
const RANGO = /^\s*(?:al?|hasta(?:\s+el)?|[-–])\s*$/i;

/** "27 y 29 de enero" son dos fechas sueltas; "27 al 29 de enero", un rango. */
export function tramos(frase, hoy) {
  const salida = [];
  let finAnterior = -1;
  // Sin día de la semana, "viernes 8 - sábado 9 de enero" se lee como rango.
  const s = frase.replace(/\b(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/gi, "");
  for (const m of s.matchAll(RE_FECHA)) {
    const mes = String(MESES.indexOf(m[2].slice(0, 3).toLowerCase()) + 1).padStart(2, "0");
    const iso = (dia) => {
      const resto = `-${mes}-${dia.padStart(2, "0")}`;
      if (m[3]) return m[3] + resto;
      const anio = +hoy.slice(0, 4);
      // Sin año: una fecha de hace más de seis meses es del año que viene.
      return (Date.parse(anio + resto) < Date.parse(hoy) - 180 * 864e5 ? anio + 1 : anio) + resto;
    };
    const dias = m[1].split(/(\D+)/);
    for (let i = 0; i < dias.length; i += 2) {
      const f = iso(dias[i]);
      if (Number.isNaN(Date.parse(f))) continue;
      const nexo = i ? dias[i - 1] : finAnterior >= 0 ? s.slice(finAnterior, m.index) : "";
      if (salida.length && RANGO.test(nexo)) salida.at(-1).fin = f;
      else salida.push({ inicio: f, fin: f });
    }
    finAnterior = m.index + m[0].length;
  }
  return salida.filter((t) => t.fin >= t.inicio);
}

export const horas = (s = "") =>
  [...s.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g)].map((m) => `${m[1].padStart(2, "0")}:${m[2]}`);

/** Una fiesta que termina a las 5 de la mañana es del día en que parte, no de dos días. */
export function finDe(inicio, fin = inicio) {
  const dia = fin.slice(0, 10);
  return fin.slice(11, 13) && fin.slice(11, 13) < "10" && dia === sumarDias(inicio.slice(0, 10), 1) ? inicio.slice(0, 10) : dia;
}

/** Coordenadas dentro de Chile (con sus islas), o nada. */
export function punto(lat, lon) {
  const p = { lat: +lat, lon: +lon };
  return p.lat < -17 && p.lat > -57 && p.lon < -66 && p.lon > -110 ? p : { lat: null, lon: null };
}

/** Si la fuente no explica la actividad, se arma una frase solo con datos conocidos. */
export function describir(e, tipo = e.categoria === "Otros" ? "Actividad" : e.categoria) {
  const d = e.descripcion.replace(/compra (aquí )?tus? entradas?[^.]*?(puntoticket\.com|$)/i, "").trim();
  const repiteDireccion = e.direccion && d.includes(e.direccion) && d.length < e.titulo.length + e.direccion.length + 30;
  if (d.length >= 60 && !repiteDireccion) return d;
  const donde = [e.lugar, e.comuna].filter(Boolean).join(", ");
  return [`${tipo}${donde ? " en " + donde : ""}.`, repiteDireccion ? "" : d, "El organizador no publicó más detalles; revisa el enlace."].filter(Boolean).join(" ");
}

const CATEGORIAS = [
  ["Festivales", /festival|rockodromo|\bferia|carnaval|fiesta costumbrista|vendimia/],
  ["Cine", /\bcine|pelicula|documental|cortometraje|audiovisual/],
  ["Deportes", /deport|\btrail\b|\bmtb\b|mountain|marat(h?on)|\brun\b|\brunning\b|\d+k\b|climbing|escalada|boulder|skyrace|triat|ciclis|futbol|basquet|tenis|running|corrida|lucha libre|automovil/],
  ["Familia", /famili|infantil|\bnin[oa]s?\b|primera infancia/],
  ["Teatro y danza", /teatr|danza|ballet|circo|comedia|humor|stand ?up|opera|magia/],
  ["Talleres y charlas", /taller|curso|charla|libro|literatura|seminario|conferencia|conversatorio|laboratorio/],
  ["Arte y museos", /expo|\barte|museo|patrimoni|galeria|fotograf|visita guiada|recorrido/],
  ["Música", /music|concierto|recital|rock|\bpop\b|jazz|cumbia|sinfoni|orquesta|electro|techno|urbano|fiesta|\bcoro\b|\btour\b|metal|punk|\brap\b|hip hop|reggae|salsa|samba|tango|milonga|bolero|balada|ranchera|vallenato|romantico|cantautor|folk|indie|soul|funk|clasica|hardcore|afrobeat|regional mexicano|en vivo|\bdj\b/],
];
export function categoriaDe(...pistas) {
  // La categoría de la fuente manda; el título solo desempata.
  for (const p of pistas) {
    const n = normal(p ?? "");
    const c = CATEGORIAS.find(([, re]) => re.test(n));
    if (c) return c[0];
  }
  return "Otros";
}
