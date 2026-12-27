import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tramos, comunaDe, regionDe, horas, texto, categoriaDe, finDe, punto, describir } from "./util.mjs";
import { validarExtraido } from "./fuentes.mjs";
import { limpiar, urlSegura } from "./recolector.mjs";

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
  assert.equal(comunaDe("Avenida Concepción 120"), null);
  assert.equal(comunaDe("Online"), null);
  assert.equal(regionDe("Región del Libertador General Bernardo O'Higgins"), "O'Higgins");
  assert.equal(regionDe("region-de-los-rios"), "Los Ríos");
});

test("texto, horas y categorías", () => {
  assert.equal(texto("<p>F&#250;tbol&nbsp;&amp; m&aacute;s</p>"), "Fútbol & más");
  assert.deepEqual(horas("9:30 a 19:00"), ["09:30", "19:00"]);
  assert.equal(categoriaDe("Rock Chileno", "Festival X"), "Música");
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

test("lo que extrae Claude se valida", () => {
  const lote = [{ url: "https://instagram.com/p/1" }];
  const e = { texto: 0, titulo: "T", descripcion: "", inicio: "2027-01-02", fin: "2027-01-02", hora: "20:00", lugar: "GAM", comuna: "Santiago", gratis: null, precio: 5000, categoria: "Música" };
  assert.equal(validarExtraido(e, lote, HOY).region, "Metropolitana");
  assert.equal(validarExtraido(e, lote, HOY).gratis, false);
  for (const malo of [{ texto: 9 }, { inicio: "mañana" }, { fin: "2027-01-01" }, { comuna: "Narnia" }, { inicio: "2029-01-01", fin: "2029-01-01" }]) {
    assert.equal(validarExtraido({ ...e, ...malo }, lote, HOY), null);
  }
});
