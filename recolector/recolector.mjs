// Reúne los panoramas de todas las fuentes en datos/eventos.json.
// Uso: node recolector.mjs [fuente ...]   MAX_PAGINAS=2 limita la lectura para probar.
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { hash, normal, describir, hoyEnChile } from "./util.mjs";
import * as fuentes from "./fuentes.mjs";
import { esAfiche, leerAfiches, textoDelAfiche } from "./afiches.mjs";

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
  Pindoor: fuentes.pindoor,
  "Fiestas costumbristas": fuentes.fiestasCostumbristas,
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
const NO_ES = /^(?:\d+\s?% (?:de )?(?:dcto|descuento)|gift ?cards?|horarios? de|abonad[oa]s?|abono|membres[ií]a)(?!\p{L})|\babonos \d|campaña de abona|lista de espera/iu;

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

const deRedes = (e) => e.fuente === "Redes y prensa";

/** Lo mismo anunciado en dos sitios: igual día y comuna, horario compatible y casi el mismo nombre. */
export function esElMismo(a, b) {
  if (a.fuente === b.fuente || a.inicio !== b.inicio || a.comuna !== b.comuna) return false;
  // La red social suele dar la hora de apertura y la boletería la del show: si el texto nombra lo que se vende ahí ese día, es lo mismo.
  if (deRedes(a) !== deRedes(b) && normal(a.lugar) === normal(b.lugar)) {
    const [red, web] = deRedes(a) ? [a, b] : [b, a];
    const nombre = palabras(web.titulo);
    const escrito = palabras(red.titulo + " " + red.descripcion);
    const hallados = [...nombre].filter((p) => escrito.has(p)).length;
    if (hallados >= 2 && hallados / nombre.size >= 0.4) return true;
  }
  // En la misma sala, una fuente da la apertura de puertas y otra el comienzo del show.
  const margen = normal(a.lugar) === normal(b.lugar) ? 120 : 0;
  const minutos = (h) => h.slice(0, 2) * 60 + +h.slice(3);
  if (a.horas.length && b.horas.length && !a.horas.some((h) => b.horas.some((i) => Math.abs(minutos(h) - minutos(i)) <= margen))) return false;
  const [x, y] = [palabras(a.titulo), palabras(b.titulo)];
  const comunes = [...x].filter((p) => y.has(p)).length;
  const menor = Math.min(x.size, y.size);
  if (comunes >= 2 && comunes === menor) return true;
  // El afiche de la sala y su cartelera: "Replay" a las 19:45 es la película que se da ahí a esa hora.
  const deCine = (e) => (e.categoria === "Cine" || (/^cine\b/i.test(e.lugar) && e.horas.length === 1)) && !/cinemark|cin[eé]polis|cineplanet|hoyts/i.test(e.lugar);
  const comparten = a.horas.some((h) => b.horas.includes(h));
  const enSala = normal(a.lugar) === normal(b.lugar) && comparten;
  if (enSala && deCine(a) && deCine(b)) return true;
  const [red, web] = deRedes(a) ? [a, b] : [b, a];
  if (enSala && deRedes(red) && !deRedes(web)) {
    const nombre = palabras(web.titulo);
    const escrito = palabras(red.titulo + " " + red.descripcion + " " + textoDelAfiche(red));
    if (nombre.size && [...nombre].filter((p) => escrito.has(p)).length / nombre.size >= 0.6) return true;
  }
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
    // El nombre de la boletería dice qué es; el de una red social puede ser solo un saludo.
    if (deRedes(otro) && !deRedes(e)) Object.assign(otro, { id: e.id, titulo: e.titulo, url: e.url, fuente: e.fuente, gratis: e.gratis ?? otro.gratis, precio: e.precio ?? otro.precio });
    if (!otro.horas.length) otro.horas = e.horas;
    if (e.descripcion.length > otro.descripcion.length) otro.descripcion = e.descripcion;
    if (e.afiche && !otro.afiche) Object.assign(otro, { imagen: e.imagen, afiche: true });
    otro.imagen ??= e.imagen;
    otro.gratis ??= e.gratis;
    otro.precio ??= otro.gratis ? null : e.precio;
    if (otro.lat === null) Object.assign(otro, { lat: e.lat, lon: e.lon });
    return false;
  });
}

// El mismo lugar con otro nombre: sin esto, seguir "GAM" no avisaría de lo publicado como "Centro Cultural Gabriela Mistral".
const ALIAS = [
  [/gabriela mistral|^(?:centro (?:cultural )?)?gam$/, "GAM"],
  [/^trotamundos(?: (?:valparaiso|valpo))?$/, "Trotamundos", "Valparaíso"],
  [/^(?:club )?(?:el )?huevo$/, "El Huevo", "Valparaíso"],
  [/^insomnia/, "Insomnia Teatro Condell", "Valparaíso"],
  [/matucana 100/, "Matucana 100"],
  [/^cine arte(?: (?:de )?vina del mar)?$/, "Cine Arte Viña del Mar", "Viña del Mar"],
];
const lugarUnico = (lugar, comuna) =>
  ALIAS.find(([re, , solo]) => re.test(normal(lugar)) && (!solo || solo === comuna))?.[1] ?? lugar.replaceAll("|", "·");
const minusculas = (s) => s.match(/\p{Ll}/gu)?.length ?? 0;

/** "Oda al bolero" y "Oda al bolero: memoria, amor y nostalgia"; los nombres parecidos solo se unen si uno viene de una red social. */
function mismoNombre(a, b) {
  const [x, y] = [normal(a.titulo), normal(b.titulo)];
  if (x === y) return true;
  if (!deRedes(a) && !deRedes(b)) return false;
  if (a.horas.length && b.horas.length && !a.horas.some((h) => b.horas.includes(h))) return false;
  const [corto, largo] = x.length < y.length ? [x, y] : [y, x];
  if (corto.length >= 8 && largo.startsWith(corto + " ")) return true;
  const [p, q] = [palabras(a.titulo), palabras(b.titulo)];
  // Tres publicaciones sobre el mismo concierto: el nombre de una aparece en el texto de la otra.
  const nombra = (corto, e) => { const escrito = palabras(e.titulo + " " + e.descripcion); return corto.size && [...corto].filter((w) => escrito.has(w)).length / corto.size >= 0.75; };
  if (deRedes(a) && deRedes(b) && a.inicio === b.inicio && a.fin === b.fin && (nombra(p, b) || nombra(q, a))) return true;
  return Math.min(p.size, q.size) >= 2 && ([...p].every((w) => q.has(w)) || [...q].every((w) => p.has(w)));
}

/** La misma exposición anunciada tres veces: queda la que abarca a las otras, salvo que la boletería diga fechas más precisas que una red social. */
function sinContenidos(eventos) {
  const grupos = Map.groupBy(eventos, (e) => normal(e.lugar) + e.comuna);
  const sobra = new Set();
  for (const grupo of grupos.values())
    for (const a of grupo)
      for (const b of grupo) {
        if (a === b || sobra.has(a) || sobra.has(b) || a.inicio > b.inicio || a.fin < b.fin || !mismoNombre(a, b)) continue;
        const [queda, sale] = deRedes(a) && !deRedes(b) ? [b, a] : [a, b];
        if (!queda.horas.length) queda.horas = sale.horas;
        if (sale.afiche && !queda.afiche) Object.assign(queda, { imagen: sale.imagen, afiche: true });
        queda.imagen ??= sale.imagen;
        if (/^[¡¿]/.test(queda.titulo) && !/^[¡¿]/.test(sale.titulo)) queda.titulo = sale.titulo;
        sobra.add(sale);
      }
  return eventos.filter((e) => !sobra.has(e));
}

/** Suma lo recién leído a lo que ya se sabía: lo anterior sigue hasta que pasa su fecha, aunque la fuente deje de mostrarlo. */
export function sumar(previos, nuevos, hoy, ahora) {
  // Si la misma página se volvió a leer manda lo nuevo: pudo cambiar de fecha.
  const leidas = new Set(nuevos.map((e) => urlSegura(e.url)));
  const clave = (e) => [e.url, normal(e.titulo), normal(e.lugar)].join("|");
  const conocidos = new Map(limpiar(previos, "").map((e) => [clave(e), e.agregado ?? null]));
  return limpiar([...nuevos, ...previos.filter((e) => !leidas.has(e.url))], hoy)
    .map((e) => ({ ...e, agregado: conocidos.has(clave(e)) ? conocidos.get(clave(e)) : ahora }));
}

const FESTIVALES = Object.entries(JSON.parse(readFileSync(new URL("festivales.json", import.meta.url), "utf8"))).map(([nombre, patron]) => [nombre, new RegExp(patron)]);

/**
 * Anota de qué festival es cada actividad. Los conocidos están en festivales.json; los demás se descubren solos:
 * el mismo "Festival X" o "X 2027" encabezando tres actividades distintas.
 */
export function marcarFestivales(eventos) {
  const candidatos = new Map();
  for (const e of eventos) {
    delete e.festival;
    const conocido = FESTIVALES.find(([, patron]) => patron.test(normal(e.titulo)));
    if (conocido) {
      e.festival = conocido[0];
      continue;
    }
    for (const trozo of e.titulo.split(/\s*[|:·]\s*|\s[–-]\s|\. /).slice(0, 3)) {
      const nombre = trozo.trim().replace(/^(?:inauguraci[oó]n|clausura|cierre)(?: del?)? /i, "");
      if (nombre.length > 60 || !/^\p{L}.*(?:festival \p{L}|\p{L} festival)|^festival \p{L}|^\p{L}.{3,40} 20\d\d$/iu.test(nombre) || /\b(?:tour|gira|temporada|abono|cartelera|verano|taller|año nuevo|navidad|preventa|campamento|colonias?)\b|(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre) 20/i.test(nombre)) continue;
      const grupo = candidatos.get(normal(nombre)) ?? candidatos.set(normal(nombre), { nombre, suyos: [] }).get(normal(nombre));
      grupo.suyos.push(e);
      break;
    }
  }
  for (const { nombre, suyos } of candidatos.values())
    if (new Set(suyos.map((e) => normal(e.titulo) + e.lugar)).size >= 3) for (const e of suyos) e.festival = nombre;
  return eventos;
}

/** "CHICARICA EN TEATRO MONTEALEGRE DE VALPARAÍSO": el lugar ya se muestra aparte. */
export function sinLugar(titulo, lugar) {
  const sala = normal(lugar).split(" ").slice(0, 2).join(" ");
  if (sala.length < 5) return titulo;
  for (const m of titulo.matchAll(/\s+(?:en(?: el| la)?|[-–|@])\s+/giu)) if (m.index >= 5 && normal(titulo.slice(m.index + m[0].length)).startsWith(sala)) return titulo.slice(0, m.index);
  return titulo;
}

/** "Vam 2027" a secas no dice quién toca: los nombres están en la descripción, como "Alma Pájara (Valparaíso, Chile)". */
export function conArtistas(titulo, descripcion) {
  const festival = titulo.match(/^(?!festival).{2,30}? 20\d\d(?= en |\s*\||$)/iu)?.[0];
  const nombres = festival ? [...descripcion.replace(/^.*?SHOWCASES /s, "").matchAll(/(?:^|[.!] )(\p{Lu}[^.()!]{2,40}) \([^()]*(?:Chile|Argentina|Espa[nñ]a|M[eé]xico|Per[uú]|Colombia|Uruguay|Brasil|Ecuador|Bolivia)\)/gu)].map((m) => m[1].trim()) : [];
  return nombres.length ? `${[...new Set(nombres)].slice(0, 3).join(" + ")} | ${festival}` : titulo;
}

const DIAS_HISTORIAL = 90;

/** Lo que ya pasó, de lo más reciente a lo más antiguo. */
export function archivar(historial, previos, hoy) {
  const desde = new Date(Date.parse(hoy) - DIAS_HISTORIAL * 864e5).toISOString().slice(0, 10);
  const idos = previos.map((e) => ({ ...e, descripcion: e.descripcion.slice(0, 300) }));
  return [...new Map([...historial, ...idos].filter((e) => e.fin < hoy && e.fin >= desde).map((e) => [e.id, e])).values()]
    .sort((a, b) => b.fin.localeCompare(a.fin) || a.titulo.localeCompare(b.titulo));
}

/** Quita lo vencido y une el mismo panorama repetido, juntando sus horarios. */
export function limpiar(eventos, hoy) {
  const unicos = new Map();
  // "TEATRO DEL PUENTE" y "Teatro del Puente": gana el que no grita.
  const nombres = new Map();
  for (const e of eventos) {
    const lugar = lugarUnico(e.lugar, e.comuna);
    if (minusculas(lugar) > minusculas(nombres.get(normal(lugar)) ?? "")) nombres.set(normal(lugar), lugar);
  }
  for (const original of eventos) {
    const lugar = lugarUnico(original.lugar, original.comuna);
    const e = { ...original, titulo: conArtistas(original.titulo, original.descripcion), lugar: nombres.get(normal(lugar)) ?? lugar };
    const url = urlSegura(e.url);
    if (!e.titulo || e.fin < hoy || !url || NO_ES.test(e.titulo)) continue;
    const id = hash([normal(e.titulo), e.inicio, normal(e.lugar || e.comuna || "")].join("|"));
    const previo = unicos.get(id);
    if (previo) previo.horas = [...new Set([...previo.horas, ...e.horas])].sort();
    else {
      // "2027El abono" y "canciones.Entradas": textos que la fuente publicó pegados.
      const descripcion = describir(e).replace(/(\d|\p{Ll}{3}|[.!?:])(?=[\p{Lu}¡¿]\p{Ll})/gu, "$1 ");
      if (e.gratis === null || e.gratis === undefined) Object.assign(e, fuentes.precioEscrito(`${e.descripcion} ${textoDelAfiche(e)}`));
      // Las boleterías solo venden: sin precio a la vista, igual es pagado.
      if (e.gratis === null && ["TelónTicket", "PuntoTicket", "TicketPro"].includes(e.fuente)) e.gratis = false;
      // Algunas fichas ponen la fecha donde va la dirección.
      const direccion = /\d{1,2}:\d{2}\s*hrs/.test(e.direccion) ? [e.lugar, e.comuna].filter(Boolean).join(", ") : e.direccion;
      unicos.set(id, { ...e, id, url, titulo: tituloLimpio(sinLugar(e.titulo, e.lugar)), descripcion, direccion, imagen: urlSegura(e.imagen) });
    }
  }
  return sinContenidos(sinRepetidos([...unicos.values()])).sort((a, b) => a.inicio.localeCompare(b.inicio) || a.titulo.localeCompare(b.titulo));
}

/** Una imagen que ya no se puede ver se cambia por otra del mismo panorama o del mismo lugar; nadie queda con un hueco. */
async function completarImagenes(eventos) {
  const sirve = new Map();
  const urls = [...new Set(eventos.map((e) => e.imagen).filter(Boolean))];
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (let url; (url = urls.pop()); )
      sirve.set(url, await fetch(url, { signal: AbortSignal.timeout(20000) }).then(async (r) => (await r.body?.cancel(), ![403, 404, 410].includes(r.status)), () => true));
  }));
  // La imagen de relleno de una boletería no es la del panorama.
  const deRelleno = (e) => /^\W*(?:passline|portaltickets|portaldisc)\W*$/i.test(textoDelAfiche(e).trim());
  for (const e of eventos) if (e.imagen && (!sirve.get(e.imagen) || deRelleno(e))) Object.assign(e, { imagen: null, afiche: false });
  const porNombre = new Map(eventos.filter((e) => e.imagen).map((e) => [normal(e.titulo) + e.comuna, e]));
  for (const e of eventos) {
    const otro = e.imagen ? null : porNombre.get(normal(e.titulo) + e.comuna);
    if (otro) Object.assign(e, { imagen: otro.imagen, afiche: otro.afiche });
  }
  console.log(`  Imágenes: ${[...sirve.values()].filter((x) => !x).length} no se podían ver, ${eventos.filter((e) => !e.imagen).length} panoramas sin imagen`);
}

async function principal() {
  const archivo = new URL("../datos/eventos.json", import.meta.url);
  const hoy = hoyEnChile();
  const pasados = new URL("../datos/historial.json", import.meta.url);
  const leerEventos = (a) => (existsSync(a) ? JSON.parse(readFileSync(a, "utf8")).eventos : []);
  const previos = leerEventos(archivo);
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

  const leidos = listas.flatMap((l) => l.eventos);
  // Las imágenes de las boleterías también pueden ser afiches; las de Instagram ya se leyeron.
  const imagenes = [...new Set(leidos.filter((e) => e.afiche === undefined && !e.url.includes("instagram.com") && urlSegura(e.imagen)).map((e) => e.imagen))];
  const lecturas = await leerAfiches(imagenes.map((i) => ({ clave: i, imagen: i })));
  for (const e of leidos) if (lecturas.has(e.imagen)) e.afiche = esAfiche(lecturas.get(e.imagen));

  const generado = new Date().toISOString().slice(0, 19) + "Z";
  const eventos = sumar(previos, leidos, hoy, generado);
  const historial = archivar(leerEventos(pasados), previos, hoy);
  for (const e of [...eventos, ...historial]) e.imagen = fuentes.IMAGENES_AL_DIA.get(e.url) ?? e.imagen;
  await completarImagenes(eventos);
  marcarFestivales(eventos);
  // Para poder seguir también los lugares que hoy no tienen nada anunciado.
  const lugares = [...new Set([...eventos.map((e) => e.lugar), ...fuentes.SEDES.map((s) => lugarUnico(s.split(",")[0], s.split(", ").pop()))])].filter(Boolean).sort((a, b) => a.localeCompare(b));
  // El logo de un lugar es la foto de su cuenta; los de cuentas que hoy no tocaba leer se conservan.
  const logos = existsSync(archivo) ? (JSON.parse(readFileSync(archivo, "utf8")).logos ?? {}) : {};
  for (const { sede, url } of fuentes.LOGOS.values()) if (sede && urlSegura(url)) logos[lugarUnico(sede.split(",")[0], sede.split(", ").pop())] = url;
  const cinemark = ["cinemark_chile", "cinemarkchile", "cinemark.chile"].map((c) => fuentes.LOGOS.get(c)?.url).find(urlSegura);
  if (cinemark) logos.Cinemark = cinemark;
  // Primero el historial: si algo falla entremedio, lo pasado no se pierde.
  for (const [destino, datos] of [[pasados, { generado, eventos: historial }], [archivo, { generado, lugares, logos, eventos }]]) {
    const temporal = new URL(destino.href + ".tmp");
    writeFileSync(temporal, JSON.stringify(datos));
    renameSync(temporal, destino);
  }
  console.log(`Total: ${eventos.length} panoramas desde ${hoy}, ${eventos.filter((e) => e.agregado === generado).length} nuevos, ${historial.length} en el historial`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await principal();
