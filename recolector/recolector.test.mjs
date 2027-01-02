import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tramos, comunaDe, comunaAlFinal, regionDe, horas, texto, categoriaDe, finDe, punto, describir } from "./util.mjs";
import { leerTexto, leerFicha } from "./fuentes.mjs";
import { esAfiche } from "./afiches.mjs";
import { limpiar, sumar, archivar, urlSegura, tituloLimpio, esElMismo } from "./recolector.mjs";

const HOY = "2026-12-27";
const dia = (d) => ({ inicio: d, fin: d });

test("comunas: están las 346 y las ciudades solo usan comunas reales", () => {
  const { regiones, ciudades } = JSON.parse(readFileSync(new URL("../datos/comunas.json", import.meta.url)));
  const todas = regiones.flatMap((r) => r.comunas);
  assert.equal(regiones.length, 16);
  assert.equal(new Set(todas).size, 346);
  for (const c of ciudades.flatMap((x) => x.comunas)) assert.ok(todas.includes(c), c);
});

test("fechas: rangos, días sueltos y cambio de año", () => {
  assert.deepEqual(tramos("06 de enero 2027 - 31 de enero 2027", HOY), [{ inicio: "2027-01-06", fin: "2027-01-31" }]);
  assert.deepEqual(tramos("27 de diciembre al 3 de enero", HOY), [{ inicio: "2026-12-27", fin: "2027-01-03" }]);
  assert.deepEqual(tramos("9 y 11 de enero 2027", HOY), [dia("2027-01-09"), dia("2027-01-11")]);
  assert.deepEqual(tramos("viernes 8 al domingo 10 de enero", HOY), [{ inicio: "2027-01-08", fin: "2027-01-10" }]);
  assert.deepEqual(tramos("Jueves 14 Enero", HOY), [dia("2027-01-14")]);
  assert.deepEqual(tramos("20 DIC", HOY), [dia("2026-12-20")]);
  assert.deepEqual(tramos("sin fecha", HOY), []);
});

test("lugares", () => {
  assert.equal(comunaDe("Avenida Francisco Bilbao 8651, La Reina, Chile").comuna, "La Reina");
  assert.equal(comunaDe("Teatro Caupolicán - Santiago Centro").comuna, "Santiago");
  assert.equal(comunaDe("Plaza Vergara S/N, Viña del Mar, Región de Valparaíso").comuna, "Viña del Mar");
  assert.equal(comunaDe("Loreto 460, 8420000 Recoleta").comuna, "Recoleta");
  assert.equal(comunaDe("Sporting Club de Viña del Mar").comuna, "Viña del Mar");
  assert.equal(comunaDe("Imperial 0561, 5550265 Puerto Varas, Los Lagos, Chile").comuna, "Puerto Varas");
  assert.equal(comunaAlFinal("21K Puerto Montt").comuna, "Puerto Montt");
  assert.equal(comunaDe("Avenida Concepción 120"), null);
  assert.equal(comunaDe("Online"), null);
  assert.equal(regionDe("Región del Libertador General Bernardo O'Higgins"), "O'Higgins");
  assert.equal(regionDe("region-de-los-rios"), "Los Ríos");
});

test("texto, horas y categorías", () => {
  assert.equal(texto("<p>F&#250;tbol&nbsp;&amp; m&aacute;s</p>"), "Fútbol & más");
  assert.deepEqual(horas("9:30 a 19:00"), ["09:30", "19:00"]);
  assert.equal(categoriaDe("Rock Chileno", "Festival X"), "Música");
  assert.equal(categoriaDe("Climbing Tour 1ª Fecha"), "Deportes");
  assert.equal(categoriaDe("Rockódromo 2027"), "Festivales");
});

test("limpiar: descarta vencidos y enlaces inseguros, une repetidos", () => {
  const e = { titulo: "Obra", descripcion: "", categoria: "Teatro y danza", inicio: HOY, fin: HOY, lugar: "GAM", horas: ["20:00"], url: "https://a.cl", imagen: "http://a.cl/x" };
  const r = limpiar([e, { ...e, titulo: "OBRA", horas: ["18:00"] }, { ...e, fin: "2026-12-26" }, { ...e, lugar: "B", url: "javascript:x" }], HOY);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].horas, ["18:00", "20:00"]);
  assert.equal(r[0].imagen, null);
  assert.equal(urlSegura("https://a.cl/ñ x|1%.jpg?a=[b]"), "https://a.cl/%C3%B1%20x%7C1%25.jpg?a=%5Bb%5D");
});

test("término, coordenadas y descripción", () => {
  assert.equal(finDe("2026-12-31T22:00-03:00", "2027-01-01T07:00-03:00"), "2026-12-31");
  assert.equal(finDe("2026-12-31T22:00", "2027-01-02T07:00"), "2027-01-02");
  assert.equal(finDe("2026-12-31", "2027-01-01"), "2027-01-01");
  assert.equal(finDe("2026-12-31"), "2026-12-31");
  assert.deepEqual(punto("-33.4", "-70.6"), { lat: -33.4, lon: -70.6 });
  assert.deepEqual(punto(undefined, undefined), { lat: null, lon: null });
  assert.deepEqual(punto(40, -3), { lat: null, lon: null });
  const e = { titulo: "X", lugar: "Ramblas", comuna: "Providencia", direccion: "Montt 370", categoria: "Música" };
  const larga = "Una banda de rock de Santiago que repasa sus veinte años de canciones propias.";
  assert.equal(describir({ ...e, descripcion: larga }), larga);
  const armada = describir({ ...e, descripcion: "Compra tus entradas para X en PuntoTicket.com" }, "Rock");
  assert.match(armada, /^Rock en Ramblas, Providencia\. El organizador/);
  assert.equal(describir({ ...e, descripcion: armada }), armada);
});

test("publicaciones de Instagram, leídas con reglas", () => {
  const t = (cuerpo, sede = "Casa Prisma, Valparaíso") => leerTexto({ url: "https://instagram.com/p/1", publicado: "2026-12-26", cuerpo, sede }, HOY);
  const [a] = t("🔥 VIERNES 8 DE ENERO 🔥\nNoche de Cumbia con Los Vecinos\n⏰ 21 hrs\n🎟️ Preventa $5.000 / Puerta $8.000\n#valpo #cumbia");
  assert.equal(a.titulo, "Noche de Cumbia con Los Vecinos");
  assert.deepEqual([a.inicio, a.horas, a.precio, a.gratis, a.comuna, a.lugar, a.categoria], ["2027-01-08", ["21:00"], 5000, false, "Valparaíso", "Casa Prisma", "Música"]);
  const [b] = t("Obra Hamlet\nMañana, 8:30 pm. Entrada liberada\n📍 Teatro Pompeya, Villa Alemana");
  assert.deepEqual([b.inicio, b.horas, b.gratis, b.lugar, b.comuna], ["2026-12-27", ["20:30"], true, "Teatro Pompeya", "Villa Alemana"]);
  const mes = t("Cartelera de enero\n02/01 Cine club: Machuca 19:00\n09/01 Taller de grabado 11:00\n15/01 Tango en vivo 20:30\n22/01 Jazz al patio 21:00");
  assert.deepEqual(mes.map((e) => [e.inicio, e.titulo, e.horas[0]]).slice(0, 2), [["2027-01-02", "Cine club: Machuca", "19:00"], ["2027-01-09", "Taller de grabado", "11:00"]]);
  assert.equal(mes.length, 4);
  const [c] = t("¡Nos vemos pronto! Te esperamos con música\n🎹 PIOTR PAWLAK • RECITAL DE PIANO\n🗓️ 26 de enero | 20:00 hrs\n📍 Teatro CA660. Rosario Norte 660, Las Condes, Santiago.");
  assert.deepEqual([c.titulo, c.inicio, c.lugar, c.comuna], ["PIOTR PAWLAK • RECITAL DE PIANO", "2027-01-26", "Teatro CA660", "Las Condes"]);
  const [d] = t("Exposición de grabados porteños\nAbierta hasta el 5 de marzo");
  assert.deepEqual([d.inicio, d.fin], ["2026-12-26", "2027-03-05"]);
  assert.equal(t("Tocata este domingo a las 19:00 hrs, entrada liberada")[0].inicio, "2026-12-27");
  for (const nada of ["Sorteo de entradas para el 8 de enero", "Concierto increíble el 3 de diciembre", "Entradas: 18 mayores y 2 marionetas"]) assert.deepEqual(t(nada), []);
  assert.deepEqual(t("Concierto el 8 de enero, 20:00 hrs", ""), []); // Sin lugar conocido no se publica.
});

test("cuentas: cada sede termina en una comuna real", () => {
  for (const [cuenta, sede] of Object.entries(JSON.parse(readFileSync(new URL("cuentas.json", import.meta.url))))) {
    assert.match(cuenta, /^[\w.]+$/);
    if (sede) assert.ok(comunaDe(sede), sede);
  }
});

test("fichas de espacios culturales", () => {
  const f = (cuerpo, extra) => leerFicha({ titulo: "Obra", cuerpo, publicado: "2026-12-16", sede: "GAM, Santiago", ...extra }, HOY);
  assert.deepEqual(f("Enero 22, 2027 | 19:30 hrs Enero 23, 2027 | 19:30 hrs").map((e) => [e.inicio, e.horas]), [["2027-01-22", ["19:30"]], ["2027-01-23", ["19:30"]]]);
  assert.equal(f("9 de agosto - 20:00 horas Comprar")[0].inicio, "2027-08-09");
  assert.deepEqual(f("INICIO: 10.10.2026 TÉRMINO: 31.01.2027")[0].fin, "2027-01-31");
  assert.equal(f("INICIO: 10.10.2026 TÉRMINO: 31.01.2027")[0].inicio, "2026-10-10");
  assert.equal(f("Mié 30 Dic · 19:30 hrs · Sala Diego Rivera")[0].inicio, "2026-12-30");
  assert.deepEqual(f("5 de mayo de 2024, 20:00 hrs"), []);
  const [d] = f("Lugar: Templo Mayor Dirección: Jaime Guzmán 3300 Comuna: Providencia Fecha: 10/01/2027 Horario: 19:00 Valor: Inscripción gratuita Fuente: x", { sede: "" });
  assert.deepEqual([d.lugar, d.comuna, d.inicio, d.gratis], ["Templo Mayor", "Providencia", "2027-01-10", true]);
});

test("títulos legibles", () => {
  assert.equal(tituloLimpio("TRIBUTO A GUNS N' ROSES EN EL AVERNO, CONCEPCIÓN"), "Tributo a Guns N' Roses en el Averno, Concepción");
  assert.equal(tituloLimpio("XV FESTIVAL DJ DE LA UC"), "XV Festival DJ de la UC");
  assert.equal(tituloLimpio("La exposición “Valparaíso 1839-2026:"), "La exposición Valparaíso 1839-2026");
  assert.equal(tituloLimpio("Teatro La Risa"), "Teatro La Risa");
});

test("repetidos entre fuentes: se unen sin juntar cosas distintas", () => {
  const e = (fuente, titulo, extra) => ({ fuente, titulo, descripcion: "", categoria: "Otros", inicio: "2027-01-31", fin: "2027-01-31", horas: [], lugar: "Centro Cultural CA660", comuna: "Las Condes", url: "https://a.cl", imagen: null, gratis: null, precio: null, lat: null, lon: null, ...extra });
  const r = limpiar([e("Ticketplus", "Mucho ruido y pocas nueces | Teatro La Risa"), e("Redes y prensa", "Teatro La Risa presenta MUCHO RUIDO Y POCAS NUECES", { lugar: "CorpArtes", horas: ["18:00"], precio: 9000, gratis: false })], HOY);
  assert.deepEqual(r.map((x) => [x.fuente, x.horas, x.precio]), [["Ticketplus", ["18:00"], 9000]]);
  assert.equal(limpiar([e("Ticketplus", "Jazz Club", { horas: ["20:00"] }), e("PortalTickets", "Jazz Club", { horas: ["23:00"], lugar: "Otro" })], HOY).length, 2);
  assert.equal(limpiar([e("Ticketplus", "Abono temporada 2027")], HOY).length, 0);
});

test("lo nuevo se suma, lo pasado va al historial y los lugares tienen un solo nombre", () => {
  const e = (titulo, url, otros) => ({ titulo, url, descripcion: "", inicio: "2026-12-30", fin: "2026-12-30", horas: [], lugar: "Sala A1 - Centro Cultural Gabriela Mistral", direccion: "", comuna: "Santiago", gratis: null, precio: null, imagen: null, lat: null, lon: null, fuente: "x", ...otros });
  const viejo = { inicio: "2026-12-20", fin: "2026-12-20" };
  const previos = limpiar([e("Sigue", "https://a.cl/1"), e("Cambia", "https://a.cl/2"), e("Pasó", "https://a.cl/3", viejo)], "2026-12-01");
  const r = sumar(previos, [e("Cambia", "https://a.cl/2", { inicio: "2027-02-28", fin: "2027-02-28" }), e("Nuevo", "https://a.cl/4")], "2026-12-27", "AHORA");
  assert.deepEqual(r.map((x) => [x.titulo, x.inicio, x.agregado]), [["Nuevo", "2026-12-30", "AHORA"], ["Sigue", "2026-12-30", null], ["Cambia", "2027-02-28", null]]);
  assert.equal(r[0].lugar, "GAM");
  const h = archivar([], previos, "2026-12-27");
  assert.deepEqual(h.map((x) => x.titulo), ["Pasó"]);
  assert.equal(archivar(h, previos, "2026-12-28").length, 1);
  assert.equal(archivar(h, [], "2027-06-01").length, 0);
});

test("lo anunciado varias veces queda una sola vez", () => {
  const e = (inicio, fin, fuente, horas = []) => ({ titulo: "La jaula", url: "https://a.cl/" + inicio + fuente.length, descripcion: "", inicio, fin, horas, lugar: "Museo", direccion: "", comuna: "Santiago", gratis: null, precio: null, imagen: null, lat: null, lon: null, fuente });
  const fechas = (...l) => limpiar(l, "2026-12-01").map((x) => [x.inicio, x.fin, x.horas]);
  assert.deepEqual(fechas(e("2026-12-08", "2027-04-11", "Redes y prensa", ["17:00"]), e("2026-12-02", "2027-04-11", "Redes y prensa")), [["2026-12-02", "2027-04-11", ["17:00"]]]);
  assert.deepEqual(fechas(e("2026-12-22", "2027-01-28", "Redes y prensa"), e("2027-01-28", "2027-01-28", "TelónTicket", ["20:00"])), [["2027-01-28", "2027-01-28", ["20:00"]]]);
  assert.equal(fechas(e("2027-01-08", "2027-01-08", "x"), e("2027-01-09", "2027-01-09", "x")).length, 2);
});

test("una palabra al final no anula la invitación", () => {
  const leer = (cuerpo) => leerTexto({ url: "https://www.instagram.com/p/x/", publicado: "2026-12-22", sede: "MAC, Santiago", cuerpo }, "2026-12-28").length;
  const obra = "Guardapelo en el hall del museo\nFunción el 8 de enero, 19:00 horas. ".padEnd(220, "Danza. ");
  assert.equal(leer(obra + "Agradecemos a la convocatoria del Ministerio."), 1);
  assert.equal(leer("¡CONVOCATORIA ABIERTA! " + obra), 0);
  assert.equal(leer(obra + "Función suspendida."), 0);
});

test("días sueltos separados por guiones", () => {
  const leer = (cuerpo) => leerTexto({ url: "https://www.instagram.com/p/x/", publicado: "2026-12-22", sede: "NAVE, Santiago", cuerpo }, "2026-12-28").map((e) => [e.inicio, e.fin]);
  assert.deepEqual(leer("Coro de gárgaras\n8-12-15-19 de enero, 10:00 hrs. Entrada gratis"), ["08", "12", "15", "19"].map((d) => ["2027-01-" + d, "2027-01-" + d]));
  assert.deepEqual(leer("Coro de gárgaras\n8-12 de enero, 10:00 hrs. Entrada gratis"), [["2027-01-08", "2027-01-12"]]);
});

test("lo que solo está escrito en el afiche", () => {
  // [texto, seguridad, x, y, ancho, alto], como lo entrega leer_afiches.py.
  const lectura = { ancho: 1080, alto: 1350, lineas: [["TRIBUTO A", 0.97, 100, 400, 300, 40], ["GUNS N'ROSES", 0.99, 50, 460, 700, 90], ["EL AVERNO", 0.99, 50, 580, 600, 70], ["MARTES 29 DIC · 20:30 h", 0.98, 50, 680, 600, 50], ["PREVENTA $4000", 0.97, 50, 760, 500, 40]] };
  const leer = (cuerpo, l = lectura) => leerTexto({ url: "https://www.instagram.com/p/x/", publicado: "2026-12-22", sede: "El Averno, Concepción", cuerpo, lectura: l }, "2026-12-28").map((e) => [e.titulo, e.inicio, e.horas, e.precio, e.afiche]);
  assert.deepEqual(leer("¡Se viene una noche tremenda!"), [["GUNS N'ROSES", "2026-12-29", ["20:30"], 4000, true]]);
  const l = (s, y) => [s, 0.98, 50, y, 400, 40];
  assert.deepEqual(leer("Estreno", { ...lectura, lineas: [["DUNA:", 0.99, 50, 0, 600, 90], l("MAR 29 DIC", 200), l("18:00 hrs", 210), l("MIE 30 DIC", 300), l("15:00 hrs", 310)] }).map((e) => [e[1], e[2]]), [["2026-12-29", ["18:00"]], ["2026-12-30", ["15:00"]]]);
  // El texto manda; el afiche solo completa la hora.
  assert.deepEqual(leer("Rock en vivo\nEste 30 de diciembre, te esperamos"), [["Rock en vivo", "2026-12-30", ["20:30"], null, true]]);
  assert.deepEqual(leer("Rock en vivo el 30 de diciembre", { ...lectura, lineas: [...lectura.lineas, ["¡SUSPENDIDO!", 0.99, 0, 0, 500, 90]] }), []);
  assert.equal(esAfiche({ ...lectura, lineas: [["museo artequin", 0.99, 0, 0, 100, 20]] }), false);
});

test("la cartelera y el afiche de la misma función quedan en una sola ficha", () => {
  const e = (x) => ({ descripcion: "", inicio: "2026-12-30", fin: "2026-12-30", horas: ["19:45"], lugar: "Cine Arte Viña del Mar", direccion: "", comuna: "Viña del Mar", region: "Valparaíso", gratis: null, precio: null, categoria: "Cine", imagen: "https://a.cl/x.jpg", lat: null, lon: null, ...x });
  const ficha = (l) => limpiar(l, "2026-12-29").map((x) => [x.titulo, x.imagen, x.afiche]);
  const afiche = e({ titulo: "Replay", url: "https://www.instagram.com/p/1/", fuente: "Redes y prensa", imagen: "https://a.cl/afiche.jpg", afiche: true });
  const cartelera = e({ titulo: "Eternal Sunshine of the Spotless Mind", url: "https://cinearte.cl/", fuente: "Cines independientes" });
  assert.deepEqual(ficha([cartelera, afiche]), [["Eternal Sunshine of the Spotless Mind", "https://a.cl/afiche.jpg", true]]);
  assert.deepEqual(ficha([afiche, cartelera]), [["Eternal Sunshine of the Spotless Mind", "https://a.cl/afiche.jpg", true]]);
  assert.equal(ficha([cartelera, { ...afiche, horas: ["17:00"] }]).length, 2);
  // En un multicine, a la misma hora se dan películas distintas.
  assert.equal(ficha([{ ...cartelera, lugar: "Cinemark Marina" }, { ...afiche, lugar: "Cinemark Marina" }]).length, 2);
  const expo = (titulo) => e({ titulo, url: "https://www.instagram.com/p/" + titulo.length + "/", fuente: "Redes y prensa", categoria: "Arte y museos", horas: [] });
  assert.equal(ficha([expo("Oda al bolero"), expo("Oda al bolero: memoria, amor y nostalgia"), expo("Otra muestra distinta")]).length, 2);
});

test("festivales, carteleras y precios escritos", async () => {
  const { marcarFestivales, conArtistas, sinLugar } = await import("./recolector.mjs");
  const { precioEscrito, leerFiesta } = await import("./fuentes.mjs");
  const e = (titulo, lugar = "GAM") => ({ titulo, lugar });
  const lista = marcarFestivales([e("Nano Stern | Inauguración Vam 2027"), e("Side Show Norte 2027: A"), e("Side Show Norte 2027: B"), e("Side Show Norte 2027: C"), e("Gira 2027 - Uno"), e("Hamlet")]);
  assert.deepEqual(lista.map((x) => x.festival), ["Festival VAM", ...Array(3).fill("Side Show Norte 2027"), undefined, undefined]);
  assert.equal(conArtistas("Vam 2027 en Viña Stage | Jueves", "SHOWCASES Tom D (Chile). Rock. Luna Roja (Lima, Perú). Pop."), "Tom D + Luna Roja | Vam 2027");
  assert.equal(conArtistas("Hamlet", "Ana (Chile)."), "Hamlet");
  assert.equal(sinLugar("CHICARICA EN TEATRO MONTEALEGRE DE VALPARAISO", "Teatro Montealegre"), "CHICARICA");
  assert.deepEqual(precioEscrito("Entradas en passline"), { gratis: false, precio: null });
  assert.deepEqual(precioEscrito("Ingreso liberado"), { gratis: true, precio: null });
  assert.deepEqual(precioEscrito("Te esperamos"), { gratis: null, precio: null });
  const html = "<li>9 de enero, 10:00: Trilla a Yegua Suelta, sede El Peley.</li><li>10 de enero: Festival del Lago.</li><li>7 de febrero, 16:00: Fiesta del Vino, plaza.</li>";
  const f = leerFiesta({ titulo: "Verano Quillón 2027: calendario", html, publicado: "2026-12-31" }, "2027-01-01");
  assert.deepEqual(f.map((x) => [x.inicio, x.horas[0], x.titulo, x.lugar]), [["2027-01-09", "10:00", "Trilla a Yegua Suelta", "sede El Peley"], ["2027-01-10", undefined, "Festival del Lago", "Quillón"], ["2027-02-07", "16:00", "Fiesta del Vino", "plaza"]]);
});

test("la apertura de puertas y el comienzo del show son el mismo panorama; dos obras de la misma sala, no", () => {
  const e = (fuente, titulo, hora) => ({ fuente, titulo, descripcion: "", inicio: "2027-01-15", comuna: "Valparaíso", lugar: "Trotamundos", categoria: "Música", horas: [hora] });
  assert.ok(esElMismo(e("Espacios culturales", "Bronko Yotte — VAM 2027 en Valparaíso", "22:00"), e("Pindoor", "Bronko Yotte VAM 2027", "21:00")));
  assert.ok(!esElMismo(e("Espacios culturales", "Bronko Yotte", "22:00"), e("Pindoor", "Sonora de Llegar", "21:00")));
  assert.ok(!esElMismo(e("Espacios culturales", "Bronko Yotte", "22:00"), e("Pindoor", "Bronko Yotte", "16:00")));
});
