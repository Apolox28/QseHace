import fs from "node:fs";
const lee=a=>fs.readFileSync(a,"utf8").replace(/\r\n/g,"\n");
let s=lee("recolector/fuentes.mjs");
const entre=(ini,fin,y)=>{const i=s.indexOf(ini),j=fin?s.indexOf(fin,i):s.length;if(i<0||j<0)throw Error("no está "+ini);s=s.slice(0,i)+y+s.slice(j)};
entre("const NO_ES_PANORAMA","const INVITA",String.raw`const NO_ES_PANORAMA = /sorte(?:o|amos|aremos)|concurso (?:abierto|en redes)|convocatoria|postula|ganador|trabaja con nosotros|cancelad|suspendid|agradecemos|as[ií] (?:fue|se vivi|vivimos)|revive/i;
`);
entre("/** 28/12 y","const sinAdornos",String.raw`/** 28/12, "hoy", "mañana", "este sábado" y "21 de este mes" a una fecha que tramos() entienda, contando desde la publicación. */
function conFechas(s, publicado) {
  const nombre = (iso) => ${"`${+iso.slice(8)} de ${MESES[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`"};
  const dia = (d) => ["do", "lu", "ma", "mi", "ju", "vi", "s"].findIndex((x) => normal(d).startsWith(x));
  return s
    .replace(/(?<![\d/.$-])(\d{1,2})([/.-])(\d{1,2})(?:\2(20)?(\d\d))?(?![\d/]|\s*(?:hrs?|h|[ap]\.?m)\b)/gi, (todo, d, sep, m, _, a) =>
      // "20.30" es una hora; con punto o guion solo se acepta la fecha si trae año.
      +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 && (sep === "/" || a) ? ${"`${d} de ${MESES[m - 1]}${a ? \" 20\" + a : \"\"}`"} : todo)
    .replace(/(\d{1,2}) de este mes/gi, (_, d) => ${"`${d} de ${MESES[+publicado.slice(5, 7) - 1]}`"})
    .replace(new RegExp(${"`(?<!\\\\p{L})hoy(?: (?:${DIA}))?(?!\\\\p{L})(?! \\\\d)`"}, "giu"), nombre(publicado))
    .replace(new RegExp(${"`(?<!\\\\p{L}|la |de la |por la |en la )mañana(?: (?:${DIA}))?(?!\\\\p{L})(?! \\\\d)`"}, "giu"), nombre(sumarDias(publicado, 1)))
    .replace(new RegExp(${"`(?<!\\\\p{L})este (${DIA})(?!\\\\p{L})(?! \\\\d)`"}, "giu"), (_, d) => nombre(sumarDias(publicado, (dia(d) - new Date(publicado + "T12:00:00Z").getUTCDay() + 7) % 7)))
    // Una muestra "hasta el 5 de marzo" ya está abierta; un descuento o una inscripción "hasta el" no es el panorama.
    .replace(new RegExp(${"`hasta el (?:(?:${DIA}) )?(\\\\d{1,2} (?:de )?(?:${MESES.join(\"|\")})\\\\p{L}*(?: (?:de )?20\\\\d\\\\d)?)`"}, "giu"), (todo, f, i, entero) => {
      const antes = entero.slice(Math.max(0, i - 45), i);
      if (/inscri|descuento|preventa|dcto|promoci|compra|cupos|%/i.test(antes)) return "";
      return /\d[^\n]*$/.test(antes) ? todo : ${"`${nombre(publicado)} hasta el ${f}`"};
    });
}

`);
entre("/** La primera línea que dice","/**\n * De una publicación",String.raw`const ETIQUETA = /^[^\p{L}\d]*(?:cu[aá]ndo|d[oó]nde|lugar|direcci[oó]n|fechas?|horas?|horarios?|entradas?|valor(?:es)?|precios?|tickets?|preventa|general|m[aá]s info|informaci[oó]n|link|reserva|duraci[oó]n|funciones)(?!\p{L})|^\s*(?:📍|🎟|🎫|💸|💰|🔗|👉)|https?:|www\./iu;
const RELLENO = new RegExp(${"`${DIA}|\\\\b(?:hoy|mañana|este|esta|estos|atenci[oó]n|nuevo|[uú]ltim[oa]s?|cupos|entradas?|hrs?|horas?|d[ií]as|cartelera|programaci[oó]n|funciones|de|del|al|el|la|los|las|a las|desde|${MESES.join(\"|\")})\\\\p{L}*`"}, "giu");

/** El nombre dentro de una línea, o nada si solo trae fecha, hora o un saludo. */
function nombreEn(linea) {
  if (ETIQUETA.test(linea)) return null;
  const t = sinAdornos(linea).replace(/^[^\p{L}\d¡¿“"«(]+|[\s|•·:*_\-–—,(]+$/gu, "").replace(/^[\d\s.)-]+(?=[\p{L}¡¿“"«])/u, (n) => (/\d/.test(n) && n.length > 4 ? n : n.replace(/^\d{1,2}[.)-]\s*/, "")));
  if (t.replace(RELLENO, "").replace(/[^\p{L}]/gu, "").length < 5) return null;
  if (t.length <= 90) return t;
  return (t.match(/^.{12,90}?[.!?:](?=\s)/)?.[0] ?? t.slice(0, 88).replace(/\s+\S*$/, "") + "…").replace(/:$/, "").trim();
}

/** Lo que va justo sobre la fecha ("RECITAL DE PIANO / 26 de enero"), lo que va entre comillas o la primera línea con sentido. */
function tituloDe(lineas, tieneFecha) {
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

`);
entre("  const escrito = cuerpo.match","  const precios = [",String.raw`  const escrito = cuerpo.match(/(?:📍|(?:lugar|direcci[oó]n|d[oó]nde|ubicaci[oó]n)\s*:)\s*([^\n]{4,140})/iu)?.[1];
  const direccion = escrito && sinAdornos(escrito).replace(/^(?:lugar|direcci[oó]n|d[oó]nde|en)\s*:?\s+/i, "").split(/(?<=\p{Ll}{3})\.\s*$/u)[0];
  const [aqui, sede] = [comunaDe(direccion), comunaDe(t.sede)];
  const lugar = aqui ?? sede;
  if (!lugar) return []; // Sin comuna reconocible no se puede filtrar por zona.
  const enSede = sede && (!aqui || aqui.comuna === sede.comuna);

`);
s=s.replace('    lugar: (enSede ? t.sede : direccion).split(",")[0].trim(),\n    direccion: enSede ? t.sede : direccion,','    lugar: (enSede ? t.sede : direccion).split(/[,|(·•]|\\.\\s/)[0].trim(),\n    direccion: aqui ? direccion : t.sede,');
entre("  const fechas = vigentes(cuerpo);","/** Se relee todo",String.raw`  const conFecha = (l) => tramos(conFechas(l, t.publicado), t.publicado).length > 0;
  const fechas = vigentes(cuerpo);
  if (fechas.length > 3) {
    // Cartelera del mes: cada línea con fecha es una actividad, con su nombre ahí o en la línea siguiente.
    const items = lineas.flatMap((l, i) => {
      const cuando = vigentes(l);
      if (!cuando.length || l.length > 160) return [];
      const sinFecha = conFechas(l, t.publicado).replace(new RegExp(${"`(?:\\\\b(?:del?|al?|el|hasta el)\\\\s+)?\\\\d{1,2}(?:\\\\s*(?:y|al?|-|–|,)\\\\s*\\\\d{1,2})*\\\\s+(?:de\\\\s+)?(?:${MESES.join(\"|\")})\\\\p{L}*(?:\\\\s+(?:de\\\\s+)?20\\\\d\\\\d)?|(?:a las\\\\s+)?\\\\d{1,2}[:.]\\\\d\\\\d(?:\\\\s*(?:hrs?|h)\\\\b)?|\\\\d{1,2}\\\\s*(?:hrs?|h)\\\\b|(?:${DIA})`"}, "giu"), " ");
      const siguiente = lineas[i + 1] ?? "";
      const titulo = sinFecha.split(/[|•]| [-–] /).map(nombreEn).find(Boolean) ?? (conFecha(siguiente) ? null : nombreEn(siguiente));
      return titulo && !/,\s*,/.test(titulo) ? cuando.map((f) => armar(titulo, f, horasDe(conFechas(l, t.publicado)))) : [];
    });
    if (new Set(items.map((e) => e.titulo)).size >= 3) return items;
  }
  const titulo = tituloDe(lineas, conFecha);
  return titulo ? fechas.slice(0, 12).map((f) => armar(titulo, f, horasDe(conFechas(cuerpo, t.publicado)).slice(0, 4))) : [];
}

`);
s=s.replace("  const salida = textos.flatMap((t) => leerTexto(t, hoy));",`  // Varias publicaciones anuncian lo mismo: queda la más reciente para cada lugar, día y hora.
  const vistos = new Set();
  const salida = textos.flatMap((t) => leerTexto(t, hoy)).filter((e) => {
    const clave = [e.lugar, e.inicio, e.horas[0] ?? normal(e.titulo)].join("|");
    return !vistos.has(clave) && vistos.add(clave);
  });`).replace("describir, hash, sumarDias, MESES }","describir, hash, normal, sumarDias, MESES }");
fs.writeFileSync("recolector/fuentes.mjs",s);
let u=lee("recolector/util.mjs");const x="  for (const p of partes) if (REGION_DE.has(p)) return REGION_DE.get(p);";if(!u.includes(x))throw Error("comunaDe");
u=u.replace(x,`  const halladas = partes.map((p) => REGION_DE.get(p)).filter(Boolean);
  // "Las Condes, Santiago": Santiago ahí es la ciudad, no la comuna.
  if (halladas.length) return (halladas[0].comuna === "Santiago" && halladas.find((h) => h.region === halladas[0].region && h.comuna !== "Santiago")) || halladas[0];`);fs.writeFileSync("recolector/util.mjs",u);
let c=lee("recolector/cuentas.json").replace("Casa Prisma, Valparaíso","Casa Prisma, Miramar 113, Valparaíso").replace(/\n  "(labodeguitadenicanor|culturas_cl|escuelasderock|culturastgo)": "[^"]*",/g,"");fs.writeFileSync("recolector/cuentas.json",c);JSON.parse(c);
let t=lee("recolector/recolector.test.mjs").replace('  for (const nada of ["Sorteo',`  const [c] = t("¡Nos vemos pronto! Te esperamos con música\\n🎹 PIOTR PAWLAK • RECITAL DE PIANO\\n🗓️ 26 de enero | 20:00 hrs\\n📍 Teatro CA660. Rosario Norte 660, Las Condes, Santiago.");
  assert.deepEqual([c.titulo, c.inicio, c.lugar, c.comuna], ["PIOTR PAWLAK • RECITAL DE PIANO", "2027-01-26", "Teatro CA660", "Las Condes"]);
  const [d] = t("Exposición de grabados porteños\\nAbierta hasta el 5 de marzo");
  assert.deepEqual([d.inicio, d.fin], ["2026-12-26", "2027-03-05"]);
  assert.equal(t("Tocata este domingo a las 19:00 hrs, entrada liberada")[0].inicio, "2026-12-27");
  for (const nada of ["Sorteo`);fs.writeFileSync("recolector/recolector.test.mjs",t);
