import { readFileSync } from "node:fs";
import { texto, jsonld, comunaDe, comunaAlFinal, comunaEnFrase, regionDe, tramos, horas, categoriaDe, finDe, punto, describir, hash, normal, sumarDias, MESES } from "./util.mjs";
import { esAfiche, leerAfiches, tituloDelAfiche } from "./afiches.mjs";

const AGENTE = "Mozilla/5.0 (compatible; QseHace/1.0)";
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export async function bajar(url, pausa = 1000) {
  await dormir(pausa);
  const r = await fetch(url, { headers: { "User-Agent": AGENTE }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} en ${url}`);
  return r.text();
}

const uno = (html, re) => texto(html.match(re)?.[1]);

/**
 * Reutiliza las fichas ya leídas mientras su tarjeta del listado no cambie; así cada día
 * solo se visitan las nuevas. Una ficha que falla se salta: se reintenta al día siguiente.
 */
async function conFichas(tarjetas, previos, leerFicha) {
  const porFirma = Map.groupBy(previos, (e) => e.firma);
  const salida = [];
  let fallas = 0;
  let seguidas = 0;
  for (const t of tarjetas) {
    const firma = hash(t.url + t.resumen);
    if (porFirma.has(firma)) {
      salida.push(...porFirma.get(firma));
      continue;
    }
    // Un sitio que no responde no puede retener la recolección; lo ya leído se conserva.
    if (seguidas >= 3) continue;
    try {
      salida.push(...(await leerFicha(t)).map((e) => ({ ...e, url: t.url, firma })));
      seguidas = 0;
    } catch (e) {
      fallas++;
      console.warn(`  ficha omitida: ${e.message}`);
      seguidas++;
    }
  }
  if (fallas && !salida.length) throw new Error(`fallaron las ${fallas} fichas`);
  return salida;
}

// ---------- Chile Cultura (Ministerio de las Culturas): todo el país ----------

export async function chileCultura({ previos, maxPaginas = 60 }) {
  const base = "https://chilecultura.gob.cl";
  const PAUSA = 10000; // Crawl-delay de su robots.txt
  const tarjetas = [];
  for (let p = 1; p <= maxPaginas; p++) {
    const html = await bajar(`${base}/actividades/?page=${p}`, PAUSA);
    for (const [a] of html.matchAll(/<article class="cc-card[\s\S]*?<\/article>/g)) {
      const ruta = a.match(/href="(\/actividades\/\d+\/[^"]*)"/)?.[1];
      if (ruta) tarjetas.push({ url: base + ruta, resumen: texto(a), badge: uno(a, /class="badge">([^<]*)/) });
    }
    if (!html.includes(`page=${p + 1}`)) break;
  }
  return conFichas(tarjetas, previos, async (t) => {
    const html = await bajar(t.url, PAUSA);
    const ev = jsonld(html).find((j) => j["@type"] === "Event");
    if (!ev?.startDate) return [];
    const campo = (nombre) => uno(html, new RegExp(`<dt>${nombre}</dt>\\s*<dd>([\\s\\S]*?)</dd>`));
    const direccion = uno(html, /<address>([\s\S]*?)<\/address>/).replace(/\.$/, "");
    const entrada = campo("Entrada");
    const lugar = comunaDe(direccion);
    return [{
      titulo: texto(ev.name),
      descripcion: texto(ev.description),
      inicio: ev.startDate.slice(0, 10),
      fin: (ev.endDate ?? ev.startDate).slice(0, 10),
      horas: horas(campo("Hora")),
      lugar: ev.location?.name || campo("Lugar"),
      direccion,
      comuna: lugar?.comuna ?? null,
      region: lugar?.region ?? regionDe(campo("Región")),
      gratis: /gra(tis|tuit)/i.test(entrada) ? true : entrada ? false : null,
      precio: null,
      categoria: categoriaDe(t.badge, ev.name),
      imagen: ev.image || null,
      ...punto(html.match(/data-lat='([^']+)'/)?.[1], html.match(/data-lon='([^']+)'/)?.[1]),
    }];
  });
}

// ---------- Ticketplus: conciertos, fiestas y teatro en regiones ----------

const REGIONES_TICKETPLUS = ["region-metropolitana", "region-de-tarapaca", "region-de-antofagasta", "region-de-atacama", "region-de-coquimbo", "region-de-valparaiso", "region-del-libertador-general-bernardo-o-higgins", "region-del-maule", "region-de-nuble", "region-del-bio-bio", "region-de-la-araucania", "region-de-los-lagos", "region-de-aysen", "region-de-magallanes-y-de-la-antartica-chilena", "region-de-los-rios", "region-de-arica-y-parinacota"];

export async function ticketplus({ previos, hoy, maxPaginas = 16 }) {
  const tarjetas = new Map();
  for (const slug of REGIONES_TICKETPLUS.slice(0, maxPaginas)) {
    const html = await bajar(`https://ticketplus.cl/states/${slug}`);
    for (const a of html.split(/data-event-id="/).slice(1)) {
      const ruta = a.match(/href="(\/events\/[^"?]+)"/)?.[1];
      const titulo = uno(a, /<h3[^>]*>([\s\S]*?)<\/h3>/);
      const fecha = uno(a, /class="date-home -text[^>]*>([\s\S]*?)<\/p>/);
      const precio = uno(a, /label-price"[^>]*>([\s\S]*?)<\/p>/);
      if (ruta && titulo && fecha) {
        tarjetas.set(ruta, { url: "https://ticketplus.cl" + ruta, resumen: [titulo, fecha, precio].join("|"), titulo, fecha, precio, sala: uno(a, /class="company[^>]*>([\s\S]*?)<\/p>/), slug });
      }
    }
  }
  return conFichas([...tarjetas.values()], previos, async (t) => {
    const html = await bajar(t.url);
    const meta = (p) => uno(html, new RegExp(`property="og:${p}" content="([^"]*)"`));
    const detalle = [...html.matchAll(/property="og:description" content="([^"]*)"/g)].map((m) => texto(m[1])).find((d) => /\d{1,2}:\d{2} hrs/.test(d)) ?? "";
    const cuando = detalle.match(/\d{1,2} [A-Z]{3} - \d{1,2}:\d{2} hrs/)?.[0] ?? t.fecha;
    const ev = jsonld(html).find((j) => /Event$/.test(j["@type"]) && j.startDate);
    const direccion = uno(html, /<p class="size-md m-b-0 line-height-20">([\s\S]*?)<\/p>/);
    const lugar = comunaDe(direccion) ?? comunaDe(ev?.location?.address?.addressLocality);
    const fechas = ev ? [{ inicio: ev.startDate.slice(0, 10), fin: finDe(ev.startDate, ev.endDate) }] : tramos(cuando, hoy).slice(0, 1);
    const monto = meta("product:price:amount") || t.precio.replace(/\D/g, "");
    return fechas.map((f) => ({
      titulo: t.titulo,
      descripcion: texto(ev?.description),
      ...f,
      horas: horas(cuando),
      lugar: t.sala || direccion.split(",")[0],
      direccion,
      comuna: lugar?.comuna ?? null,
      region: lugar?.region ?? regionDe(t.slug),
      gratis: monto === "" ? null : +monto === 0,
      precio: +monto || null,
      categoria: categoriaDe(t.titulo, meta("product:category")),
      imagen: meta("image") || null,
      ...punto(ev?.location?.geo?.latitude, ev?.location?.geo?.longitude),
    }));
  });
}

// ---------- PuntoTicket: grandes conciertos y festivales ----------

export async function puntoTicket({ previos, hoy, maxPaginas }) {
  const listado = await bajar("https://www.puntoticket.com/todos");
  const tarjetas = listado.split(/<article id="event_/).slice(1, maxPaginas && maxPaginas + 1).flatMap((a) => {
    const [, sala, genero] = a.match(/class="descripcion">\s*<strong>([\s\S]*?)<\/strong>([\s\S]*?)<\/p>/) ?? [];
    const ruta = a.match(/href="([^"]+)"/)?.[1];
    if (!sala || !ruta) return [];
    return [{
      url: new URL(ruta, "https://www.puntoticket.com").href,
      resumen: texto(a),
      titulo: uno(a, /<h3[^>]*>([\s\S]*?)<\/h3>/),
      fechas: tramos(uno(a, /class="fecha">([\s\S]*?)<\/p>/), hoy),
      donde: texto(sala),
      genero: texto(genero).replace(/^\/\s*/, ""),
      imagen: a.match(/<img src="(https:[^"]+)"/)?.[1] ?? null,
    }];
  });
  return conFichas(tarjetas, previos, async (t) => {
    const html = await bajar(t.url);
    const ev = jsonld(html).find((j) => /Event$/.test(j["@type"]));
    // Las páginas de campaña solo cuentan de qué trata en su metadescripción.
    const resena = uno(html, /<meta name="description" content="([^"]*)"/).replace(/\s*Compra (en|tu|aqu)[^.]*\.?(com|cl)?\s*$/i, "");
    const propia = texto(ev?.description);
    const sitio = ev?.location;
    const calle = texto(sitio?.address?.streetAddress);
    const lugar = comunaDe(t.donde) ?? comunaDe(sitio?.address?.addressLocality);
    return t.fechas.map((f) => {
      const e = {
        titulo: t.titulo,
        descripcion: propia.length < 60 && resena.length > 60 ? resena : propia,
        ...f,
        horas: horas(ev?.startDate?.slice(11, 16)).filter((h) => h !== "00:00"),
        lugar: t.donde.replace(/\s[-–]\s[^-–]*$/, ""),
        direccion: calle && lugar && !comunaDe(calle) ? `${calle}, ${lugar.comuna}` : calle || t.donde,
        comuna: lugar?.comuna ?? null,
        region: lugar?.region ?? null,
        gratis: false,
        precio: ev?.offers?.lowPrice || null,
        categoria: categoriaDe(t.genero, t.titulo),
        imagen: ev?.image || t.imagen,
        ...punto(sitio?.geo?.latitude, sitio?.geo?.longitude),
      };
      return { ...e, descripcion: describir(e, t.genero || undefined) };
    });
  });
}

// ---------- Eventbrite ----------

export async function eventbrite() {
  const leer = async (ruta, zona = "chile") => jsonld(await bajar(`https://www.eventbrite.cl/d/${encodeURI(zona)}/${ruta}/`)).flatMap((j) => j.itemListElement ?? []).map((x) => x.item);
  const gratis = await leer("free--events");
  const urlsGratis = new Set(gratis.map((e) => e.url));
  const pagados = [];
  for (const zona of ["chile", "chile--santiago", "chile--valparaiso", "chile--viña-del-mar", "chile--concepción", "chile--antofagasta", "chile--la-serena", "chile--temuco", "chile--puerto-montt"]) pagados.push(...(await leer("events", zona)));
  const unicos = new Map([...gratis, ...pagados].filter((e) => e?.url).map((e) => [e.url, e]));
  return [...unicos.values()].flatMap((e) => {
    const d = e?.location?.address;
    const lugar = comunaDe(d?.addressLocality);
    // Eventbrite rellena con eventos en línea o de otros países.
    if (!lugar || d.addressCountry !== "CL" || !e.startDate) return [];
    return [{
      titulo: texto(e.name),
      descripcion: texto(e.description),
      inicio: e.startDate.slice(0, 10),
      fin: (e.endDate ?? e.startDate).slice(0, 10),
      horas: [],
      lugar: e.location.name ?? "",
      direccion: [d.streetAddress, lugar.comuna].filter(Boolean).join(", "),
      ...lugar,
      gratis: urlsGratis.has(e.url) ? true : null,
      precio: null,
      categoria: categoriaDe(e.name, e.description),
      imagen: e.image ?? null,
      ...punto(e.location.geo?.latitude, e.location.geo?.longitude),
      url: e.url,
    }];
  });
}

// ---------- Cinemark: cartelera por cine ----------

// Cines cuya dirección publicada no nombra la comuna.
const COMUNA_CINE = { "2000": "Lo Barnechea", "1216": "San Miguel" };

export async function cinemark({ maxPaginas = 99 }) {
  let cines = [];
  // Su página a veces responde sin la lista de cines.
  for (let intento = 1; intento <= 4 && !cines.length; intento++) {
    const plano = (await bajar("https://www.cinemark.cl/cines", intento * 2000)).replace(/\\"/g, '"');
    cines = [...plano.matchAll(/"slug":"(cinemark-[^"]+)","name":"([^"]+)","address":"([^"]*)"[^{}]*?"googleMapsUrl":"([^"]*)"/g)];
  }
  if (!cines.length) throw new Error("no aparecieron cines");
  const sinopsis = new Map();
  const leerSinopsis = async (enlace) => {
    const pelicula = enlace?.match(/\/pelicula\/[^/]+/)?.[0];
    if (!pelicula) return "";
    if (!sinopsis.has(pelicula)) {
      // Sin sinopsis la cartelera igual sirve.
      const html = await bajar("https://www.cinemark.cl" + pelicula).catch(() => "");
      const crudo = html.match(/\\"caption\\":\\"((?:(?!\\")[\s\S])*)\\"/)?.[1] ?? "";
      sinopsis.set(pelicula, texto(crudo.replace(/\\+[nrt]/g, " ").replace(/\\+u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\/g, "")));
    }
    return sinopsis.get(pelicula);
  };
  const salida = [];
  for (const [, slug, nombre, direccion, mapa] of cines.slice(0, maxPaginas)) {
    const url = `https://www.cinemark.cl/cartelera/${slug}`;
    const sala = jsonld(await bajar(url)).find((j) => j["@type"] === "MovieTheater");
    const lugar = comunaDe(direccion) ?? comunaDe(COMUNA_CINE[direccion.match(/Local (\d+)$/)?.[1]]);
    const dias = Map.groupBy(sala?.event ?? [], (f) => f.workPresented.name + "|" + f.startDate.slice(0, 10));
    for (const funciones of dias.values()) {
      const f = funciones[0];
      const dia = f.startDate.slice(0, 10);
      salida.push({
        titulo: texto(f.workPresented.name),
        descripcion: await leerSinopsis(f.offers?.url),
        inicio: dia,
        fin: dia,
        // La hora publicada ya es la local, aunque el sufijo diga otra zona.
        horas: [...new Set(funciones.map((x) => x.startDate.slice(11, 16)))].sort(),
        lugar: nombre,
        direccion,
        comuna: lugar?.comuna ?? null,
        region: lugar?.region ?? null,
        gratis: false,
        precio: null,
        categoria: "Cine",
        imagen: f.workPresented.image ?? null,
        ...punto(mapa.match(/!3d(-[\d.]+)/)?.[1], mapa.match(/!2d(-[\d.]+)/)?.[1]),
        url,
      });
    }
  }
  return salida;
}

// ---------- PortalTickets: salas chicas, bares y casas culturales ----------

export async function portalTickets({ previos, hoy, maxPaginas }) {
  const base = "https://www.portaldisc.com";
  const gratis = new Set([...(await bajar(`${base}/eventos/gratuitos`)).matchAll(/href="(\/evento\/[^"]+)"/g)].map((m) => m[1]));
  const listado = await bajar(`${base}/lista_eventos`);
  const tarjetas = listado.split('<div class="album"').slice(1, maxPaginas && maxPaginas + 1).flatMap((a) => {
    const ruta = a.match(/href="(\/evento\/[^"]+)"/)?.[1];
    const [titulo, fecha, donde] = [...a.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => texto(m[1]));
    return ruta && donde ? [{ url: base + ruta, resumen: [titulo, fecha, donde, gratis.has(ruta)].join("|"), titulo, fecha, donde, gratis: gratis.has(ruta), imagen: a.match(/<img[^>]*src="(https:[^"]+)"/)?.[1] ?? null }] : [];
  });
  return conFichas(tarjetas, previos, async (t) => {
    const html = await bajar(t.url);
    const campo = (n) => uno(html, new RegExp(`<h5>${n}:</h5>\\s*<p>([\\s\\S]*?)</p>`)).replace(/\s*\(\+\)$/, "");
    const direccion = campo("Lugar") || t.donde;
    const lugar = comunaDe(t.donde) ?? comunaDe(direccion);
    const precios = [...texto(html.match(/id="tickets_compra"[\s\S]*?<\/table>/)?.[0]).matchAll(/\$\s?([\d.]+)/g)].map((m) => +m[1].replace(/\./g, "")).filter(Boolean);
    const descripcion = uno(html, /<h4>Descripción<\/h4>([\s\S]*?)(?:<h4|<a [^>]*regala|Si quieres que te avisemos)/i);
    // El aviso fijo "los niños deben tener ticket" no los vuelve panoramas familiares.
    const categoria = categoriaDe(t.titulo, descripcion.replace(/niñ[oa]s?|famili\p{L}*/giu, ""));
    return tramos(t.fecha, hoy).map((f) => ({
      titulo: t.titulo,
      descripcion,
      ...f,
      horas: horas(t.fecha).length ? horas(t.fecha) : horas(campo("Fecha")),
      lugar: t.donde.replace(/,[^,]*$/, ""),
      direccion,
      comuna: lugar?.comuna ?? null,
      region: lugar?.region ?? null,
      gratis: t.gratis,
      precio: !t.gratis && precios.length ? Math.min(...precios) : null,
      categoria,
      imagen: t.imagen,
      ...punto(),
    }));
  });
}

// ---------- Cines independientes que venden con Vetra ----------

const CINES_VETRA = [{ sitio: "https://cinearte.vetra.cl/", direccion: "Plaza Vergara 142, Viña del Mar" }];

export async function cinesVetra() {
  const salida = [];
  for (const { sitio, direccion } of CINES_VETRA) {
    const crudo = (await bajar(sitio)).match(/window\.CARTELERA = (\{[\s\S]*?\});?\s*<\/script>/)?.[1];
    if (!crudo) throw new Error(`sin cartelera en ${sitio}`);
    const { casa, peliculas, funciones } = JSON.parse(crudo);
    const [lat, lon] = casa.mapas?.google?.match(/query=([-\d.]+),([-\d.]+)/)?.slice(1) ?? [];
    for (const f of funciones) {
      const p = peliculas[f.peli];
      if (!p) continue;
      const precios = f.entradas.map((e) => e.precio);
      const precio = precios.length ? Math.min(...precios) : null;
      // limpiar() junta en un solo panorama las funciones del mismo día.
      salida.push({
        titulo: p.titulo,
        descripcion: texto(p.sinopsis ?? ""),
        inicio: f.fecha,
        fin: f.fecha,
        horas: horas(f.hora),
        lugar: casa.nombre,
        direccion,
        ...comunaDe(direccion),
        gratis: precio === null ? null : precio === 0,
        precio: precio || null,
        categoria: "Cine",
        imagen: p.foto ?? null,
        ...punto(lat, lon),
        url: sitio,
      });
    }
  }
  return salida;
}

// ---------- TelónTicket: cartelera de teatro de todo el país ----------

export async function telonTicket({ previos, hoy, maxPaginas }) {
  const PAUSA = 10000; // Crawl-delay de su robots.txt
  const listado = await bajar("https://telonticket.cl/");
  const tarjetas = listado.split(/<div class='filter_item/).slice(1, maxPaginas && maxPaginas + 1).flatMap((a) => {
    const url = a.match(/href="(https:\/\/telonticket\.cl\/obra\/[^"#?]+)"/)?.[1];
    const titulo = texto(a.match(/data-title="([^"]*)"/)?.[1]);
    return url && titulo ? [{ url, titulo, resumen: titulo + uno(a, /upcomming_date_only_only">([\s\S]*?)<\/div>/), genero: a.match(/data-category="([^"]*)"/)?.[1] ?? "", imagen: a.match(/data-bg-image="([^"]+)"/)?.[1] ?? null }] : [];
  });
  return conFichas(tarjetas, previos, async (t) => {
    const html = await bajar(t.url, PAUSA);
    const ev = jsonld(html).find((j) => j["@type"] === "Event" && j.endDate);
    const [, fecha, hora, donde, resto] = texto(html.slice(html.search(/<h1/))).match(/Fecha del evento: (.*?) Hora del evento: (.*?) Ubicación del evento: (.*?, Chile) (.*)/) ?? [];
    if (!fecha) return [];
    const descripcion = resto.split(/ (?:Comprar entradas )?Organizador:/)[0];
    const lugar = comunaDe(donde.replace(/\.,/g, ",").replace(/, Santiago, Región Metropolitana, Chile$/, "")) ?? comunaDe(donde);
    const f = ev ? { inicio: ev.startDate.slice(0, 10), fin: ev.endDate.slice(0, 10) } : tramos(fecha, hoy)[0];
    return f ? [{ titulo: t.titulo, descripcion, ...f, horas: horasDe(hora), lugar: donde.split(",")[0], direccion: donde.replace(/, (?:Región[^,]*, )?Chile$/, ""), comuna: lugar?.comuna ?? null, region: lugar?.region ?? null, ...precioDe(descripcion), categoria: categoriaDe(t.genero, "teatro"), imagen: t.imagen, ...punto() }] : [];
  });
}

// ---------- TicketPro: humor y espectáculos en regiones ----------

export async function ticketPro({ previos, hoy, maxPaginas }) {
  const base = "https://www.ticketpro.cl";
  const rutas = [...new Set([...(await bajar(base)).matchAll(/href="(\/evento\/\d+\/[^"]+)"/g)].map((m) => m[1]))].slice(0, maxPaginas);
  return conFichas(rutas.map((r) => ({ url: base + r, resumen: r })), previos, async (t) => {
    const html = await bajar(t.url);
    const todo = texto(html);
    const nombre = uno(html, /<title>([\s\S]*?)<\/title>/).replace(/^Ticketpro - /, "");
    const cabecera = todo.slice(todo.lastIndexOf("Login / Registro") + 16);
    const [, donde, fecha] = cabecera.slice(cabecera.indexOf(nombre) + nombre.length).match(/^ (.{3,120}?) (\d{1,2} \p{L}+ 20\d\d \d{1,2}:\d{2})/u) ?? [];
    if (!fecha) return []; // Portadas de gira: no dicen lugar ni fecha en un solo sitio.
    const cuerpo = todo.slice(todo.indexOf(" × ") + 3).split(/ Localidades y Precios /);
    const precios = [...(cuerpo[1] ?? "").split("Carro de Compras")[0].matchAll(/\$ ?([\d.]+)/g)].map((m) => +m[1].replace(/\./g, "")).filter(Boolean);
    const titulo = nombre.replace(/ - (?:[^-]* - )?\d{1,2} (?:DE )?\p{L}+.*$/iu, "");
    const lugar = comunaDe(donde) ?? comunaAlFinal(titulo) ?? comunaAlFinal(donde) ?? comunaDe(cuerpo[0].match(/#?\d+, ([\p{L} ]{4,25}?)(?= {2}|\*|\.|$)/u)?.[1]);
    return tramos(fecha, hoy).map((f) => ({ titulo, descripcion: cuerpo[0].slice(0, 1500), ...f, horas: horas(fecha), lugar: donde.split(",")[0], direccion: donde, comuna: lugar?.comuna ?? null, region: lugar?.region ?? null, gratis: precios.length ? false : null, precio: precios.length ? Math.min(...precios) : null, categoria: categoriaDe(titulo, cuerpo[0].replace(/festival\p{L}*/giu, "")), imagen: html.match(/og:image"[^>]*content="([^"]+)/)?.[1] ?? null, ...punto() }));
  });
}

// ---------- Eventrid y Welcu: corridas, fiestas, ferias y conciertos ----------

// Recintos que Eventrid nombra sin su comuna.
const SALAS = { "teatro teleton": "Santiago", blondie: "Santiago", "teatro cousino": "Santiago", "espacio riesco": "Huechuraba" };
const EN_LINEA = /streaming|online|en l[ií]nea|webinar|\bvod\b|virtual/i;

export async function eventrid({ previos, maxPaginas }) {
  const base = "https://www.eventrid.cl";
  const rutas = [...new Set([...(await bajar(base + "/eventos")).matchAll(/href="(\/eventos\/[^"/]+\/[^"]+)"/g)].map((m) => m[1]))].slice(0, maxPaginas);
  return conFichas(rutas.map((r) => ({ url: base + r, resumen: r })), previos, async (t) => {
    const ev = jsonld(await bajar(t.url)).find((j) => /Event$/.test(j["@type"]) && j.startDate);
    if (!ev || EN_LINEA.test(ev.name)) return [];
    const [titulo, sala, calle] = [texto(ev.name), texto(ev.location?.name), texto(ev.location?.address?.streetAddress)];
    const lugar = comunaDe(calle.replace(/, Chile$/, "")) ?? comunaDe(sala) ?? comunaAlFinal(sala) ?? comunaDe(SALAS[normal(sala)]) ?? comunaAlFinal(titulo.replace(/\s*20\d\d$/, ""));
    const precio = ev.offers?.lowPrice ?? null;
    // Sus coordenadas suelen ser las del organizador, no las del evento.
    return lugar ? [{ titulo, descripcion: texto(ev.description), inicio: ev.startDate.slice(0, 10), fin: finDe(ev.startDate, ev.endDate), horas: horas(ev.startDate.slice(11, 16)), lugar: sala.split(",")[0], direccion: calle || sala, ...lugar, gratis: precio === null ? null : precio === 0, precio: precio || null, categoria: categoriaDe(titulo), imagen: ev.image ?? null, ...punto() }] : [];
  });
}

export async function welcu({ previos, hoy, maxPaginas }) {
  const listado = await bajar("https://welcu.com/es/directory/country/cl");
  const tarjetas = listado.split('class="eventItem"').slice(1, maxPaginas && maxPaginas + 1).flatMap((a) => {
    const [url, titulo, cuando, precio] = [a.match(/href="(https:\/\/welcu\.com\/[^"?]+)/)?.[1], uno(a, /eventItem-name">([\s\S]*?)<\/span>/), uno(a, /eventItem-time">([\s\S]*?)<\/span>/), uno(a, /eventItem-price">([\s\S]*?)<\/span>/)];
    return url && titulo && !EN_LINEA.test(titulo + url) ? [{ url, titulo, cuando, precio, resumen: [titulo, cuando, precio].join("|"), imagen: a.match(/<img src="([^"]+)"/)?.[1] ?? null }] : [];
  });
  return conFichas(tarjetas, previos, async (t) => {
    const html = await bajar(t.url);
    const [ciudad, f] = [comunaDe(t.cuando.replace(/^[^,]*,/, "")), tramos(t.cuando, hoy)[0]];
    // Los cursos "abiertos" todo el año no son un panorama con fecha.
    if (!ciudad || !f || Date.parse(f.fin) - Date.parse(f.inicio) > 120 * 864e5) return [];
    const cabecera = texto(html).split(t.titulo).find((x) => /^ .{4,160}?, Chile /.test(x)) ?? "";
    const sitio = cabecera.match(/^ (.{4,160}?), Chile /)?.[1] ?? "";
    const direccion = !sitio || /de 20\d\d/.test(sitio) ? ciudad.comuna : sitio;
    const monto = +t.precio.replace(/\D/g, "");
    const descripcion = uno(html, /og:description" content="([^"]*)"/);
    return [{ titulo: t.titulo, descripcion, ...f, horas: horasDe(cabecera.slice(0, 260).match(/de (\d{1,2}:\d\d [ap]m) a/)?.[1] ?? "").slice(0, 1), lugar: direccion.split(",")[0], direccion, ...ciudad, gratis: /grat/i.test(t.precio) ? true : monto ? false : null, precio: monto || null, categoria: categoriaDe(t.titulo, descripcion), imagen: t.imagen, ...punto() }];
  });
}

// ---------- Sitios de espacios culturales hechos en WordPress ----------

// Dirección de sus fichas en WordPress: "Lugar, Comuna". Vacío si cada ficha dice dónde es.
const SITIOS = JSON.parse(readFileSync(new URL("sitios.json", import.meta.url), "utf8"));

/** De la ficha de un espacio cultural a panoramas: la fecha va cerca del título; si no, en el texto. */
export function leerFicha({ titulo, cuerpo, publicado, sede, imagen }, hoy) {
  if (/convocatoria|postula|licitaci[oó]n|suspendid|cancelad/i.test(titulo)) return [];
  const limpio = conFechas(cuerpo.replace(new RegExp(`(\\d{1,2})-(${MESES.join("|")})(\\p{L}*)-(20\\d\\d)`, "giu"), "$1 de $2$3 $4").replace(/INICIO:? ([\d./-]+) T[ÉE]RMINO:? /i, "$1 al ").replace(new RegExp(`(${MESES.join("|")})(\\p{L}*) (\\d{1,2}), (20\\d\\d)`, "giu"), "$3 de $1$2 $4"), publicado);
  const vigentes = (s) => tramos(s, publicado).map((f) => {
    // "9 de agosto" sin año, publicado en diciembre, es del año siguiente.
    const mas = (d) => +d.slice(0, 4) + 1 + d.slice(4);
    return f.fin < publicado && !/20\d\d/.test(s) ? { inicio: mas(f.inicio), fin: mas(f.fin) } : f;
  }).filter((f) => f.fin >= hoy && f.inicio <= sumarDias(hoy, 400));
  const cerca = limpio.slice(0, 700);
  const fechas = tramos(cerca, publicado).length ? vigentes(cerca) : vigentes(limpio.slice(0, 5000));
  const campo = (n) => cuerpo.match(new RegExp(`${n}:? ([^:]{3,120}?) (?:Lugar|Dirección|Comuna|Fecha|Horario|Hora|Valor|Más información|Fuente)\\b`))?.[1] ?? "";
  const propio = [campo("Lugar"), campo("Dirección"), campo("Comuna")].filter(Boolean).join(", ");
  const direccion = sede || propio;
  const lugar = comunaDe(direccion);
  if (!lugar) return [];
  // "4 h" es la duración, no las 4 de la mañana.
  const horarios = horasDe(cerca.match(/Hora:? (\d{1,2}:\d\d)/)?.[1] ?? cerca).filter((h) => h >= "08:00").slice(0, 4);
  const valor = precioDe(cuerpo);
  // "Gratis para estudiantes" no es gratis para todos.
  if (valor.gratis && /entrada general|estudiantes|preferencial|comprar/i.test(cuerpo)) valor.gratis = null;
  const unicas = [...new Map(fechas.map((f) => [f.inicio + f.fin, f])).values()].slice(0, 12);
  return unicas.map((f) => ({ titulo, descripcion: cuerpo.slice(0, 1500), ...f, horas: horarios, lugar: direccion.split(",")[0], direccion, ...lugar, ...valor, categoria: categoriaDe(titulo, cuerpo.slice(0, 600)), imagen: imagen ?? null, ...punto() }));
}

/** Los sitios con el calendario "The Events Calendar" entregan fecha y lugar ya ordenados. */
const deTribe = (eventos, sede) => eventos.map((e) => {
  const descripcion = texto(e.description);
  const titulo = texto(e.title);
  // Una agenda regional dice el recinto en cada ficha; un teatro, siempre el mismo.
  const donde = sede || [e.venue?.venue, e.venue?.address, e.venue?.city].filter(Boolean).map(texto).join(", ");
  return { titulo, descripcion: descripcion.slice(0, 1500), inicio: e.start_date.slice(0, 10), fin: finDe(e.start_date, e.end_date), horas: e.all_day ? [] : horas(e.start_date.slice(11, 16)), lugar: texto(e.venue?.venue) || donde.split(",")[0], direccion: donde, ...comunaDe(donde), ...precioDe(texto(e.cost) || descripcion), categoria: categoriaDe(titulo, (e.categories ?? []).map((x) => x.name).join(" "), descripcion.slice(0, 600), sede && "teatro"), imagen: e.image?.url ?? null, ...punto(), url: e.url };
});

export async function espaciosCulturales({ previos, hoy, maxPaginas }) {
  const listas = await Promise.all(Object.entries(SITIOS).map(async ([api, sede]) => {
    const origen = new URL(api).origin;
    const suyos = previos.filter((e) => e.url.startsWith(origen));
    try {
      if (api.includes("/tribe/")) {
        const todos = [];
        for (let pagina = 1, total = 1; pagina <= Math.min(total, 10); pagina++) {
          const j = JSON.parse(await bajar(`${api}?per_page=50&start_date=${hoy}&page=${pagina}`));
          todos.push(...j.events);
          total = j.total_pages;
        }
        const eventos = deTribe(todos, sede).filter((e) => e.comuna);
        console.log(`  ${origen}: ${eventos.length} de ${todos.length}`);
        return eventos;
      }
      const entradas = JSON.parse(await bajar(`${api}?per_page=${maxPaginas ?? 25}&after=${sumarDias(hoy, -200)}T00:00:00&_embed=wp:featuredmedia`));
      const tarjetas = entradas.map((x) => ({ url: x.link, resumen: x.modified, titulo: texto(x.title.rendered), publicado: x.date.slice(0, 10), sede, imagen: x._embedded?.["wp:featuredmedia"]?.[0]?.source_url }));
      const eventos = await conFichas(tarjetas, suyos, async (t) => {
        const html = await bajar(t.url);
        const desde = html.search(/<h1/);
        const todo = texto((desde > 0 ? html.slice(desde) : html).replace(/<(nav|footer|header|form)\b[\s\S]*?<\/\1>/g, " "));
        // El título se repite en la ruta "Inicio » Cartelera » Título": el texto parte después de la última.
        const i = todo.slice(0, 500 + t.titulo.length).toLowerCase().includes("»") ? todo.toLowerCase().lastIndexOf(t.titulo.toLowerCase(), 500) : todo.indexOf(t.titulo);
        const cuerpo = todo.slice(i < 0 ? 0 : i + t.titulo.length).split(/Eventos relacionados|Actividades relacionadas|También te puede|Te puede interesar|Suscríbete|Otras actividades|Comments are closed/)[0].replace(/(?:¡?Copiado al cortapapeles!|-->|Compartir|Inicio »[^»]*»)\s*/g, "").trim();
        return leerFicha({ ...t, cuerpo, imagen: t.imagen ?? html.match(/og:image"\s+content="([^"]+)/)?.[1] }, hoy);
      });
      console.log(`  ${origen}: ${eventos.length} de ${entradas.length}`);
      return eventos;
    } catch (e) {
      console.warn(`  ${origen} omitido: ${e.message}`);
      return suyos;
    }
  }));
  return listas.flat();
}

// ---------- Pindoor: agenda de Valparaíso, con bares y salas que no están en otra parte ----------

export async function pindoor({ previos, maxPaginas = 300 }) {
  const mapa = await bajar("https://pindoor.cl/sitemap.xml");
  const urls = [...new Set([...mapa.matchAll(/<loc>(https:\/\/pindoor\.cl\/panoramas\/[a-z0-9-]+-\d+)<\/loc>/g)].map((m) => m[1]))].slice(0, maxPaginas);
  return conFichas(urls.map((url) => ({ url, resumen: "" })), previos, async ({ url }) => {
    const e = jsonld(await bajar(url)).find((x) => x["@type"] === "Event");
    if (!e || /cancel|postpon/i.test(e.eventStatus ?? "")) return [];
    const lugar = comunaDe(e.location?.address?.addressLocality);
    if (!lugar) return [];
    const sala = texto(e.location.name);
    const descripcion = texto(e.description);
    const gratis = e.isAccessibleForFree ?? null;
    return [{
      titulo: texto(e.name), descripcion, inicio: e.startDate.slice(0, 10), fin: finDe(e.startDate, e.endDate), horas: horas(e.startDate.slice(11, 16)),
      lugar: sala, direccion: `${sala}, ${lugar.comuna}`, ...lugar, gratis, precio: gratis ? null : precioDe(descripcion).precio,
      categoria: categoriaDe(texto(e.name), sala, "concierto"), imagen: [e.image].flat()[0] ?? null, ...punto(),
    }];
  });
}

// ---------- Fiestas costumbristas: festivales y fiestas de verano de todo Chile ----------

/** Una nota es de una fiesta ("Machalí Criollo 2027: fechas y lugar") o el calendario de una comuna, con una actividad por línea. */
export function leerFiesta({ titulo, html, imagen, publicado }, hoy) {
  const cuerpo = texto(html.replace(/<nav[\s\S]*?<\/nav>/g, " "));
  const lugar = comunaEnFrase(titulo.replace(/regi[oó]n de(?:l| la| los)? .*/i, "")) ?? comunaDe(cuerpo.match(/comuna de ([\p{Lu}][\p{L}’' ]+?)(?=[,.;]| en | y |$)/u)?.[1]);
  if (!lugar || /postulaci[oó]n(?:es)? abierta|suspendid|cancelad/i.test(titulo)) return [];
  const vigente = (f) => f.fin >= hoy && f.inicio <= sumarDias(hoy, 400);
  const armar = (nombre, f, sala, hs, descripcion) => ({ titulo: nombre, descripcion: descripcion.slice(0, 1500), ...f, horas: hs, lugar: sala || lugar.comuna, direccion: [sala, lugar.comuna].filter(Boolean).join(", "), ...lugar, ...precioDe(descripcion), categoria: categoriaDe(nombre, "festival"), imagen: imagen ?? null, ...punto() });
  const lineas = [...html.matchAll(/<(li|p|tr)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => texto(m[2])).filter((l) => l.length < 220);
  const items = lineas.flatMap((l) => {
    const m = l.match(new RegExp(`^((?:(?:${DIA})\\s+)?\\d{1,2}[^:]{0,40}?(?:${MESES.join("|")})[^:,]{0,25}(?:,?\\s*(?:desde )?(?:las )?\\d{1,2}[:.]\\d\\d[^:]{0,20})?):\\s+(.{5,})$`, "iu"));
    if (!m || /cierre de|postulaci/i.test(m[2])) return [];
    const [nombre, ...resto] = m[2].replace(/\.$/, "").split(/, | en (?=[\p{Lu}])/u);
    return nombre.length < 5 || /^dos nuevas/.test(nombre) ? [] : tramos(m[1], publicado).filter(vigente).map((f) => armar(nombre[0].toUpperCase() + nombre.slice(1), f, resto.filter((r) => !/\d{1,2}[:.]\d\d|fecha|confirm/i.test(r)).join(", ").slice(0, 80), horas(m[1]), `${m[2]} ${titulo}`));
  });
  if (items.length >= 3) return items;
  if (/calendario|panoramas/i.test(titulo)) return items;
  const sala = cuerpo.match(/Lugar(?:es)?: ([^.:]{4,80}?)\./)?.[1]?.split(",")[0] ?? "";
  const fechas = tramos(cuerpo.match(/Fechas?: ([^.]{6,160})\./)?.[1] ?? cuerpo.slice(0, 500), publicado).filter(vigente);
  return fechas.slice(0, 3).map((f) => armar(titulo.split(":")[0], f, /pendiente|confirm/i.test(sala) ? "" : sala, [], cuerpo.split("Indice Toggle")[0])).map((e) => ({ ...e, ...precioEscrito(cuerpo) }));
}

export async function fiestasCostumbristas({ previos, hoy, maxPaginas = 3 }) {
  const notas = [];
  for (let n = 1; n <= maxPaginas; n++) {
    const pagina = JSON.parse(await bajar(`https://www.fiestascostumbristas.cl/wp-json/wp/v2/posts?per_page=100&page=${n}&after=${sumarDias(hoy, -150)}T00:00:00&_embed=wp:featuredmedia`));
    notas.push(...pagina);
    if (pagina.length < 100) break;
  }
  return notas.flatMap((x) => leerFiesta({ titulo: texto(x.title.rendered), html: x.content.rendered, publicado: x.date.slice(0, 10), imagen: x._embedded?.["wp:featuredmedia"]?.[0]?.source_url }, hoy).map((e) => ({ ...e, url: x.link })));
}

// ---------- Instagram y prensa: texto libre, leído con reglas ----------

// Cuenta: "Lugar, Comuna". Vacío si no tiene sede fija: ahí el lugar debe venir en la publicación.
const CUENTAS = JSON.parse(readFileSync(new URL("cuentas.json", import.meta.url), "utf8"));
/** Lugares que se pueden seguir aunque hoy no anuncien nada. */
export const SEDES = [...Object.values(CUENTAS), ...Object.values(SITIOS)].filter(Boolean);
const PRENSA = ["https://www.cultura.gob.cl/feed/", "https://www.santiagocultura.cl/feed/", "https://www.chileestuyo.cl/feed/", "https://g5noticias.cl/feed/", "https://www.cclm.cl/feed/", "https://radio.uchile.cl/feed/", "https://www.futuro.cl/feed", "https://encuentrov.cl/feed/", "https://www.rocklegacy.cl/feed/", "https://zumbido.cl/feed/", "https://disfrutasantiago.cl/feed/", "https://www.latercera.com/arc/outboundfeeds/rss/category/finde/?outputType=xml"];

/** API oficial (Business Discovery): lee publicaciones de cuentas profesionales públicas. */
const CUENTAS_POR_CORRIDA = 185;

/** La foto de perfil de cada cuenta leída: el logo del lugar. */
export const LOGOS = new Map();

async function publicacionesInstagram() {
  const { INSTAGRAM_TOKEN: token, INSTAGRAM_USER_ID: id } = process.env;
  if (!token || !id) {
    console.warn("  Instagram omitido: faltan INSTAGRAM_TOKEN e INSTAGRAM_USER_ID");
    return [];
  }
  const salida = [];
  // Meta permite unas 200 consultas por hora. Cada corrida (dos al día) sigue donde quedó la anterior, y así se leen todas las cuentas.
  const cuentas = Object.entries(CUENTAS);
  const desde = (Math.floor(Date.now() / 432e5) * CUENTAS_POR_CORRIDA) % cuentas.length;
  // La miniatura de los videos: si Meta deja de entregarla, se sigue sin ella.
  let miniatura = ",thumbnail_url";
  const turno = [...cuentas.slice(desde), ...cuentas.slice(0, desde)].slice(0, CUENTAS_POR_CORRIDA);
  for (let i = 0; i < turno.length; i++) {
    const [cuenta, sede] = turno[i];
    const campos = `business_discovery.username(${cuenta}){name,profile_picture_url,media.limit(30){caption,permalink,timestamp,media_type,media_url${miniatura}}}`;
    try {
      await dormir(500);
      // Sin el token en los mensajes de error: los registros de Actions son públicos.
      const r = await fetch(`https://graph.facebook.com/${id}?fields=${encodeURIComponent(campos)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
      const j = await r.json();
      if (!r.ok && miniatura && j.error?.code === 100 && /thumbnail_url/.test(j.error.message)) {
        miniatura = "";
        i--;
        continue;
      }
      if (!r.ok) {
        console.warn(`  @${cuenta}: ${j.error?.error_user_title ?? ""} (código ${j.error?.code})`);
        if ([4, 190].includes(j.error?.code)) break; // Límite de consultas o clave vencida: las demás fallarían igual.
        continue;
      }
      LOGOS.set(cuenta, { sede, nombre: j.business_discovery?.name ?? "", url: j.business_discovery?.profile_picture_url });
      for (const m of j.business_discovery?.media?.data ?? []) {
        if (m.caption) salida.push({ cuenta, url: m.permalink, publicado: m.timestamp.slice(0, 10), cuerpo: m.caption, sede, imagen: (m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url) ?? null, perfil: j.business_discovery.profile_picture_url });
      }
    } catch (e) {
      console.warn(`  @${cuenta}: ${e.name}`);
    }
  }
  return salida;
}

async function articulos() {
  const salida = [];
  for (const feed of PRENSA) {
    try {
      const xml = (await bajar(feed)).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
      for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const etiqueta = (n) => item.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`))?.[1] ?? "";
        const url = texto(etiqueta("link"));
        let cuerpo = texto(etiqueta("content:encoded"));
        // Feeds que solo traen un resumen: se lee la nota.
        if (cuerpo.length < 600) {
          const pagina = await bajar(url);
          const nota = texto(pagina.match(/<(article|main)\b[\s\S]*?<\/\1>/)?.[0]);
          cuerpo = nota.length < 600 ? texto(pagina) : nota;
        }
        salida.push({ url, publicado: new Date(etiqueta("pubDate")).toISOString().slice(0, 10), cuerpo: `${texto(etiqueta("title"))}\n${cuerpo}`, imagen: item.match(/https:\/\/[^"'\s<>]+\.(?:jpe?g|png|webp)/i)?.[0] });
      }
    } catch (e) {
      console.warn(`  prensa omitida: ${feed}: ${e.message}`);
    }
  }
  return salida;
}

const DIA = "lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo";
const NO_ES_PANORAMA = /sorte(?:o|amos|aremos)|concurso (?:abierto|en redes)|convocatoria|postula|ganador|boleter[ií]a estar[aá] abierta|se realiz[oó]|trabaja con nosotros|cancelad|suspendid|agradecemos|as[ií] (?:fue|se vivi|vivimos)|revive/i;
const INVITA = /entrada|ticket|gratis|gratuit|liberad|inscri|funci[oó]n|concierto|en vivo|taller|exposici[oó]n|estreno|obra|festival|te esperamos|ven a|cartelera|masterclass|\bshow\b|m[uú]sica|celebraremos|\bhrs?\b/i;

/** "20 hrs", "8 PM" y "20:30" a HH:MM. */
const horasDe = (s) => {
  s = s.replace(/(?:horario de )?(?:atenci[oó]n|boleter[ií]a)[^\n.]{0,40}\d{1,2}[:.]\d\d\s*(?:hrs?|horas|h)?\s*(?:a|-|–)\s*(?:las\s*)?\d{1,2}[:.]\d\d/gi, "");
  const h = (n, pm) => String(+n + (pm && +n < 12 ? 12 : 0)).padStart(2, "0");
  return [...new Set(horas(s
    .replace(/(?<![\d:.$])(\d{1,2})(?:[:.](\d\d))?\s*([ap])\.?\s?m\b\.?/gi, (_, n, m, x) => `${h(n, /p/i.test(x))}:${m ?? "00"}`)
    .replace(/(?<![\d:.$])(\d{1,2})\s*(?:hrs?|horas|h)\b/gi, (_, n) => `${h(n)}:00`)))]
    // "$3.0" mal leído o un cierre de madrugada: a esa hora no empieza nada.
    .filter((x) => x < "01:00" || x >= "07:00").sort();
};

/** 28/12, "hoy", "mañana", "este sábado" y "21 de este mes" a una fecha que tramos() entienda, contando desde la publicación. */
function conFechas(s, publicado) {
  const nombre = (iso) => `${+iso.slice(8)} de ${MESES[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
  const dia = (d) => ["do", "lu", "ma", "mi", "ju", "vi", "s"].findIndex((x) => normal(d).startsWith(x));
  return s
    // "8-12-15-19 de enero" son cuatro días sueltos, no el 8 de diciembre de 2015.
    .replace(new RegExp(`(?<![\\d/.$-])\\d{1,2}(?:\\s*[-–]\\s*\\d{1,2}){2,}(?=\\s+(?:de\\s+)?(?:${MESES.join("|")}))`, "gi"), (dias) => dias.replace(/\s*[-–]\s*/g, ", "))
    .replace(/(?<![\d/.$-])(\d{1,2})([/.-])(\d{1,2})(?:\2(20)?(\d\d))?(?![\d/]|\s*(?:hrs?|h|[ap]\.?m)\b)/gi, (todo, d, sep, m, _, a) =>
      // "20.30" es una hora; con punto o guion solo se acepta la fecha si trae año.
      +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 && (sep === "/" || a) ? `${d} de ${MESES[m - 1]}${a ? " 20" + a : ""}` : todo)
    .replace(/(\d{1,2}) de este mes/gi, (_, d) => `${d} de ${MESES[+publicado.slice(5, 7) - 1]}`)
    .replace(new RegExp(`(?<!\\p{L})hoy(?: (?:${DIA}))?(?!\\p{L})(?! \\d)`, "giu"), nombre(publicado))
    .replace(new RegExp(`(?<!\\p{L}|la |de la |por la |en la )mañana(?: (?:${DIA}))?(?!\\p{L})(?! \\d)`, "giu"), nombre(sumarDias(publicado, 1)))
    .replace(new RegExp(`(?<!\\p{L})este (${DIA})(?!\\p{L})(?! \\d)`, "giu"), (_, d) => nombre(sumarDias(publicado, (dia(d) - new Date(publicado + "T12:00:00Z").getUTCDay() + 7) % 7)))
    // Una muestra "hasta el 5 de marzo" ya está abierta; un descuento o una inscripción "hasta el" no es el panorama.
    .replace(new RegExp(`hasta el (?:(?:${DIA}) )?(\\d{1,2} (?:de )?(?:${MESES.join("|")})\\p{L}*(?: (?:de )?20\\d\\d)?)`, "giu"), (todo, f, i, entero) => {
      const antes = entero.slice(Math.max(0, i - 45), i);
      if (/inscri|descuento|preventa|dcto|promoci|compra|cupos|%/i.test(antes)) return "";
      return /\d[^\n]*$/.test(antes) ? todo : `${nombre(publicado)} hasta el ${f}`;
    });
}

const LIBRE = /(?<!estacionamiento |niñ[oa]s )(?<!\p{L})(?:gratis|gratuit[oa]s?|(?:entradas?|ingreso|acceso) (?:es )?(?:liberad[oa]|libre)s?|(?:concierto|funci[oó]n|actividad|evento)(?:es)? liberad[oa]s?|libre acceso|abierto a (?:todo p[uú]blico|la comunidad)|sin costo|costo cero|aporte voluntario|a la gorra)(?!\p{L})/iu;
const DE_PAGO = /(?<!\p{L})(?:entradas? (?:(?:disponibles?|ya|est[aá]n) )*(?:en|a la venta|por|v[ií]a|desde)|tickets?|preventa|boleter[ií]as?|venta de entradas|a la venta|compra (?:tu|tus|aqu[ií])|passline|puntoticket|portaltickets|ticketplus|ticketmaster|portaldisc|eventrid|valor(?:es)?:|adhesi[oó]n:|2x1)(?!\p{L})/iu;
/** Lo que dice el texto (o el afiche) cuando la fuente no informa el precio; nunca se inventa un monto. */
export function precioEscrito(s) {
  const p = precioDe(s);
  return p.gratis === null && DE_PAGO.test(s) ? { gratis: false, precio: null } : p;
}
const precioDe = (s) => {
  const precios = [...s.matchAll(/\$\s?(\d{1,3}(?:\.\d{3})+|\d{3,6})(?!\d)/g)].map((m) => +m[1].replace(/\./g, "")).filter((n) => n >= 500);
  return { gratis: precios.length ? false : LIBRE.test(s) ? true : null, precio: precios.length ? Math.min(...precios) : null };
};

const sinAdornos = (s) => s.replace(/#[\p{L}\d_]+/gu, "").replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}]/gu, " ").replace(/[ \t]+/g, " ").trim();

const ETIQUETA = /^[^\p{L}\d]*(?:cu[aá]ndo|d[oó]nde|lugar|direcci[oó]n|fechas?|horas?|horarios?|entradas?|valor(?:es)?|precios?|tickets?|preventa|general|m[aá]s info|informaci[oó]n|link|reserva|duraci[oó]n|funciones|idioma|edad|elenco|compa[nñ][ií]a|coordenadas|las clases|una colaboraci[oó]n|(?:primer|segundo|tercer) (?:lugar|premio)|[¿¡]?de qu[eé] trata)(?!\p{L})|^\s*(?:📍|🎟|🎫|💸|💰|🔗|👉)|https?:|www\./iu;
const RELLENO = new RegExp(`${DIA}|\\b(?:hoy|mañana|este|esta|estos|atenci[oó]n|nuevo|[uú]ltim[oa]s?|cupos|entradas?|hrs?|horas?|d[ií]as|cartelera|programaci[oó]n|funciones|de|del|al|el|la|los|las|a las|desde|${MESES.join("|")})\\p{L}*`, "giu");

/** El nombre dentro de una línea, o nada si solo trae fecha, hora o un saludo. */
// "Desliza y entérate" o "¿Nos juntamos a bailar?" no dicen qué hay: el nombre está más abajo o en el afiche.
const SALUDO = /^[^\p{L}]*(?:si (?:quieres|tienes)|les informamos|con el cariño|durante las (?:fiestas|vacaciones)|es temporada|se (?:nos va|acerca)|despid|anoche|lleg[oó] el (?:primer|descuento)|no necesitas|invitamos a|la municipalidad|este (?:proyecto|[uú]ltimo)|cu[aá]nt[ao]s|bienvenid|con (?:el|la) |desliza|repost|te enteraste|mi gente|qu[eé] (?:manera|ganas|lind|buen|mejor)|nos (?:juntamos|vemos|encontramos|vamos)|sorpresa|[uú]ltim[oa]s? (?:funci|cupos|entradas|semana|d[ií]as)|se viene|se graba|ya (?:viene|llega|est|tenemos|falta|comen)|llegamos|hol[aie]|atenci|amig[oa@]|familia|vecin|comunidad|feliz|comen[cz]|empez|partimos|arranc|prep[aá]r|no (?:te|se) (?:lo )?pierdan?|te (?:esperamos|invitamos|contamos)|l[oae]s (?:esperamos|invitamos)|agenda(?:te)?(?!\p{L} cultural)|save the date|anota|s[uú]mate|ven (?:a|y)|quedan|falta|seguimos|cerramos|este (?:verano|fin|s[aá]bado|viernes)|primera meta|una historia|una colaboraci|qui[eé]n|sab[ií]as|list[oa]s|sold out|agotad|porque)|\?\s*$/iu;

function nombreEn(linea) {
  if (ETIQUETA.test(linea)) return null;
  const t = sinAdornos(linea).replace(/^[^\p{L}\d¡¿“"«(]+|[\s|•·:*_\-–—,(]+$/gu, "").replace(/^[\d\s.)-]+(?=[\p{L}¡¿“"«])/u, (n) => (/\d/.test(n) && n.length > 4 ? n : n.replace(/^\d{1,2}[.)-]\s*/, "")));
  if (/^[¡¿]?(?:gran )?(?:estreno|cine|teatro|concierto|taller|m[uú]sica|danza)s?[!.]?$/i.test(t)) return null;
  if (t.replace(RELLENO, "").replace(/[^\p{L}]/gu, "").length < 5) return null;
  if (t.length <= 90) return t;
  return (t.match(/^.{12,90}?[.!?:](?=\s)/)?.[0] ?? t.slice(0, 88).replace(/\s+\S*$/, "") + "…").replace(/:$/, "").trim();
}

/** Lo que va justo sobre la fecha ("RECITAL DE PIANO / 26 de enero"), lo que va entre comillas o la primera línea con sentido. */
function tituloDe(todas, tieneFecha, estricto) {
  // "Sonata otoñal (1978), dirigida por…": el nombre de la película va antes del año.
  const pelicula = todas.slice(0, 5).map((l) => l.match(/^[^\p{L}\d¡¿]*(.{2,60}?)["”»]?\s*\((?:[^()]{2,40}, )?(?:19|20)\d\d\)/u)?.[1]).find(Boolean);
  if (pelicula) return pelicula.replace(/^(?:estreno|hoy|preestreno):\s*["“«]?/i, "").trim();
  const lineas = estricto ? todas.slice(0, 5).filter((l) => !SALUDO.test(l)) : todas;
  const i = lineas.findIndex((l) => l.length <= 70 && tieneFecha(l));
  const previa = i > 0 && lineas[i - 1].length <= 80 && !/[.:!?…]\s*$/.test(sinAdornos(lineas[i - 1])) ? nombreEn(lineas[i - 1]) : null;
  if (previa) return previa;
  const citado = lineas.slice(0, 3).join(" ").match(/[“"«]([^”"»\n]{5,70})[”"»]/)?.[1];
  if (citado && /^[\p{Lu}¡¿\d]/u.test(citado)) return citado.trim().replace(/[.,]$/, "");
  for (const l of lineas) {
    const t = nombreEn(l);
    if (t) return t;
  }
  return null;
}

/** De una publicación o nota a panoramas. Manda el texto; si no trae la fecha o la hora, se buscan en el afiche. */
export function leerTexto(t, hoy) {
  const afiche = t.lectura && esAfiche(t.lectura);
  const escrito = t.lectura?.lineas.filter(([s, c]) => c >= 0.8 && /[\p{L}\d]/u.test(s)).map(([s]) => s).join(" ") ?? "";
  if (/suspendid|cancelad/i.test(escrito)) return [];
  const nombre = afiche ? tituloDelAfiche(t.lectura, t.sede ?? "") : null;
  const eventos = leerCuerpo({ ...t, nombre }, hoy).map((e) => ({ ...e, afiche }));
  if (!afiche) return eventos;
  // "13.01" es una fecha si el afiche trae la hora aparte.
  const conBarra = (s) => s.replace(/(?<![\d.:$])(\d\d)\.(0[1-9]|1[0-2])(?![\d.]|\s*h)/g, "$1/$2");
  const texto = conBarra(escrito);
  const horas = horasDe(conFechas(texto, t.publicado));
  if (eventos.length) return new Set(eventos.map((e) => e.inicio)).size === 1 && horas.length === 1 ? eventos.map((e) => (e.horas.length ? e : { ...e, horas })) : eventos;
  // Sin hora suele ser un saludo, un aviso de cierre o un resumen de la semana.
  if (!horas.length || /cerrad|horarios? de|bolete[rn][ií]as?|feliz/i.test(texto)) return [];
  const [base] = leerCuerpo({ ...t, nombre, cuerpo: `${t.cuerpo}\nEntradas: ${texto}` }, hoy);
  if (!base) return [];
  const citado = t.cuerpo.slice(0, 250).match(/[“"«]([^”"»\n]{5,70})[”"»]/)?.[1];
  const titulo = citado ?? tituloDelAfiche(t.lectura, base.lugar) ?? base.titulo;
  const fechas = tramos(conFechas(texto, t.publicado), t.publicado).filter((f) => f.fin >= hoy && f.inicio <= sumarDias(hoy, 400));
  // "MAR 15 DIC / 18:00 / VIE 18 DIC / 15:00": cada fecha se queda con las horas que la siguen.
  const deCadaFecha = new Map();
  let actual = null;
  for (const [linea] of t.lectura.lineas) {
    const s = conFechas(conBarra(linea), t.publicado);
    actual = tramos(s, t.publicado)[0]?.inicio ?? actual;
    if (actual) deCadaFecha.set(actual, [...(deCadaFecha.get(actual) ?? []), ...horasDe(s)]);
  }
  const horasEl = (dia) => (horas.length === 1 ? horas : fechas.length === 1 ? horas.slice(0, 4) : [...new Set(deCadaFecha.get(dia) ?? [])].sort().slice(0, 4));
  return fechas.slice(0, 6).map((f) => ({ ...base, titulo, ...f, horas: horasEl(f.inicio), afiche, categoria: categoriaDe(titulo, base.descripcion + " " + texto) }));
}

function leerCuerpo(t, hoy) {
  const cuerpo = t.cuerpo.normalize("NFKC"); // Las letras "decoradas" de Instagram vuelven a ser letras.
  // Solo el comienzo: "agradecemos a…" o "convocatoria" al final de una invitación no la anulan.
  if (NO_ES_PANORAMA.test(cuerpo.slice(0, 200)) || /cancelad|suspendid|postula|haremos una pausa/i.test(cuerpo) || !INVITA.test(cuerpo)) return [];
  const lineas = cuerpo.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const vigentes = (s) => tramos(conFechas(s, t.publicado), t.publicado).filter((f) => f.fin >= hoy && f.inicio <= sumarDias(hoy, 400));

  const escrito = cuerpo.match(/(?:📍|(?:lugar|direcci[oó]n|d[oó]nde|ubicaci[oó]n)\s*:)\s*([^\n]{4,140})/iu)?.[1];
  const direccion = escrito && sinAdornos(escrito).replace(/^(?:lugar|direcci[oó]n|d[oó]nde|en)\s*:?\s+/i, "").split(/(?<=\p{Ll}{3})\.\s*$/u)[0];
  const [aqui, sede] = [comunaDe(direccion), comunaDe(t.sede)];
  const lugar = aqui ?? sede;
  if (!lugar) return []; // Sin comuna reconocible no se puede filtrar por zona.
  const enSede = sede && (!aqui || aqui.comuna === sede.comuna);

  const descripcion = sinAdornos(cuerpo.replace(/\n+/g, " ")).slice(0, 1500);
  const base = {
    descripcion,
    lugar: (enSede ? t.sede : direccion).split(/[,|(·•]|(?<!\b(?:Avda?|Pdte|Sta|Sto|Gral|Dr))\.\s/iu)[0].trim(),
    direccion: aqui ? direccion : t.sede,
    ...lugar,
    ...precioDe(cuerpo),
    imagen: t.imagen ?? t.perfil ?? null,
    ...punto(),
    url: t.url,
  };
  const armar = (titulo, f, hs) => ({ titulo, ...base, ...f, horas: hs, categoria: categoriaDe(titulo, descripcion) });

  const conFecha = (l) => tramos(conFechas(l, t.publicado), t.publicado).length > 0;
  const fechas = vigentes(cuerpo);
  if (fechas.length > 3) {
    // Cartelera del mes: cada línea con fecha es una actividad, con su nombre ahí o en la línea siguiente.
    const items = lineas.flatMap((l, i) => {
      const cuando = vigentes(l);
      if (!cuando.length || l.length > 160) return [];
      const sinFecha = conFechas(l, t.publicado).replace(new RegExp(`(?:\\b(?:del?|al?|el|hasta el)\\s+)?\\d{1,2}(?:\\s*(?:y|al?|-|–|,)\\s*\\d{1,2})*\\s+(?:de\\s+)?(?:${MESES.join("|")})\\p{L}*(?:\\s+(?:de\\s+)?20\\d\\d)?|(?:a las\\s+)?\\d{1,2}[:.]\\d\\d(?:\\s*(?:hrs?|h)\\b)?|\\d{1,2}\\s*(?:hrs?|h)\\b|(?:${DIA})`, "giu"), " ");
      const siguiente = lineas[i + 1] ?? "";
      const titulo = sinFecha.split(/[|•]| [-–] /).map(nombreEn).find(Boolean) ?? (conFecha(siguiente) ? null : nombreEn(siguiente));
      return titulo && !/,\s*,/.test(titulo) ? cuando.map((f) => armar(titulo, f, horasDe(conFechas(l, t.publicado)))) : [];
    });
    if (new Set(items.map((e) => e.titulo)).size >= 3) return items;
  }
  // El nombre del lugar solo no dice qué hay ahí.
  const utiles = lineas.filter((l) => !normal(base.lugar + " " + lugar.comuna).includes(normal(sinAdornos(l)) || "-"));
  const titulo = tituloDe(utiles, conFecha, true) ?? t.nombre ?? tituloDe(utiles, conFecha);
  return titulo && !normal(base.lugar).includes(normal(titulo)) ? fechas.slice(0, 12).map((f) => armar(titulo, f, horasDe(conFechas(cuerpo, t.publicado)).slice(0, 4))) : [];
}

/** Se relee todo cada día (así las fotos de Instagram, que caducan, se renuevan); lo que ya no sale se conserva hasta vencer. */
export const IMAGENES_AL_DIA = new Map();

export async function redesYPrensa({ previos, hoy }) {
  const textos = [...(await publicacionesInstagram()), ...(await articulos())].filter((t) => t.publicado >= sumarDias(hoy, -60));
  const conImagen = textos.filter((t) => t.cuenta && t.imagen && t.publicado >= sumarDias(hoy, -35)).sort((a, b) => b.publicado.localeCompare(a.publicado));
  const lecturas = await leerAfiches(conImagen.map((t) => ({ clave: t.url, imagen: t.imagen })));
  for (const t of textos) t.lectura = lecturas.get(t.url);
  // Varias publicaciones anuncian lo mismo: queda la más reciente para cada lugar, día y hora, con el afiche si alguna lo trae.
  const vistos = new Map();
  const salida = textos.flatMap((t) => leerTexto(t, hoy)).filter((e) => {
    const clave = [e.lugar, e.inicio, e.horas[0] ?? normal(e.titulo)].join("|");
    const otro = vistos.get(clave);
    if (!otro) return vistos.set(clave, e);
    if (e.afiche && !otro.afiche) Object.assign(otro, { imagen: e.imagen, afiche: true });
    return false;
  });
  console.log(`  ${textos.length} textos leídos`);
  // Para saber qué cuentas aportan: publicaciones recientes leídas > panoramas vigentes.
  const porCuenta = Object.entries(Object.groupBy(textos.filter((t) => t.cuenta), (t) => t.cuenta));
  console.log(`  Instagram, ${porCuenta.length} cuentas: ${porCuenta.map(([c, suyos]) => `@${c} (${LOGOS.get(c)?.nombre}) ${suyos.length}>${salida.filter((e) => suyos.some((t) => t.url === e.url)).length}`).join(", ")}`);
  const releidos = new Set(textos.map((t) => t.url));
  // Las direcciones de imagen de Instagram vencen a los pocos días: se renuevan aunque el panorama ya esté archivado.
  for (const t of textos) if (t.cuenta) IMAGENES_AL_DIA.set(t.url, t.imagen ?? t.perfil ?? null);
  return [...previos.filter((e) => !releidos.has(e.url)), ...salida];
}
