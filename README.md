# QseHace

Panoramas gratis y pagados en todo Chile, renovados cada día. App para iOS 15 o superior.

- `recolector/`: programa Node que reúne los panoramas y escribe `datos/eventos.json`.
- `datos/`: lo recolectado y la lista de regiones, ciudades y comunas. Cada renovación suma lo nuevo a `eventos.json`; lo que pasa de fecha va a `historial.json` por 90 días. `afiches.json` recuerda el texto leído de cada imagen.
- `QseHace/`: la app SwiftUI, que descarga `datos/eventos.json` cada vez que se abre. "Mi agenda" y sus recordatorios viven solo en el teléfono.
- `.github/workflows/`: `recolectar.yml` renueva los datos cada madrugada; `compilar.yml` prueba la app y genera un IPA sin firmar.

## Fuentes

| Fuente | Cómo se lee | Necesita clave |
|---|---|---|
| Chile Cultura, Ticketplus, PuntoTicket, PortalTickets, Eventbrite, Cinemark, Cine Arte de Viña, Eventrid, Welcu, TicketPro, TelónTicket y los espacios culturales de `recolector/sitios.json` | Páginas públicas permitidas por su `robots.txt` | No |
| Instagram (unas 90 cuentas culturales) | API oficial Business Discovery | `INSTAGRAM_TOKEN`, `INSTAGRAM_USER_ID` |
| Prensa (La Tercera Finde, Chile es Tuyo, Ministerio de las Culturas y otras) | RSS y notas | No |

Nada depende de servicios de inteligencia artificial ni de pago: Instagram y la prensa se leen con reglas (`leerTexto`). Solo entienden lo escrito en el texto; una fecha que aparece únicamente dentro del afiche se pierde.

Para agregar una cuenta de Instagram, súmala en `recolector/cuentas.json` como `"cuenta": "Lugar, Comuna"`. Debe ser una cuenta profesional.

## Puesta en marcha

1. Sube el proyecto a un repositorio **público** `Apolox28/QseHace` (la app lee los datos desde ahí; si cambia el nombre, ajusta `Almacen.origen`).
2. En *Settings > Secrets and variables > Actions* agrega las claves de la tabla. Sin ellas funcionan igual las fuentes de la primera fila.
3. En *Actions*, ejecuta "Renovar panoramas". La primera vez tarda más de una hora, porque Chile Cultura pide 10 segundos entre páginas; después solo se leen las fichas nuevas.
4. Abre `QseHace.xcodeproj` con Xcode 16 o superior, elige tu equipo de firma y ejecuta.

## En tu computador

```
cd recolector
npm test
npm start
```

`node recolector.mjs Cinemark` corre una sola fuente; `MAX_PAGINAS=2` limita la lectura para probar.
