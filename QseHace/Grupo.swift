import SwiftUI

/// Lo mismo en varios días, horarios o salas ocupa un solo lugar en la lista; adentro están sus funciones.
struct Grupo: Identifiable, Hashable {
    let nombre: String
    /// De la más próxima a la más lejana.
    let funciones: [Panorama]
    /// Las que ya pasaron, por id.
    let terminadas: Set<String>
    var nuevo = false
    /// Las películas de un cine en un día.
    var cartelera = false

    /// Cómo se junta: en la lista, por día; en los destacados, el festival entero; en un lugar, sin esconder nada tras una cartelera.
    enum Por { case dia(desde: String), completo, lugar(desde: String) }

    /// Los cines de una misma cadena comparten casi toda la cartelera: van en una sola tarjeta.
    static func cadena(_ lugar: String) -> String { lugar.hasPrefix("Cinemark") ? "Cinemark" : lugar }

    var id: String { funciones[0].id + nombre }
    var yaFue: Bool { terminadas.count == funciones.count }
    /// La que viene o, si ya pasaron todas, la última.
    var proxima: Panorama { funciones.first { !terminadas.contains($0.id) } ?? funciones[funciones.count - 1] }
    /// Manda el afiche; si no hay, la imagen de la web o de Instagram.
    var portada: Panorama { funciones.first { $0.afiche == true && $0.imagen != nil } ?? funciones.first { $0.imagen != nil } ?? proxima }
    /// Hasta cuatro imágenes distintas.
    var imagenes: [Panorama] {
        var vistas = Set<URL>()
        return Array(funciones.filter { $0.imagen.map { vistas.insert($0).inserted } ?? false }.prefix(4))
    }
    var variosTitulos: Bool { Set(funciones.map(\.titulo)).count > 1 }
    var lugares: Set<String> { Set(funciones.map(\.lugar)) }

    var textoLugar: String {
        if lugares.count > 1 { return "En \(lugares.count) \(cartelera ? "cines" : "lugares")" }
        // Si la tarjeta ya se llama como el lugar, no se repite.
        return [proxima.lugar == nombre ? nil : proxima.lugar, proxima.comuna].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
    }

    var textoFunciones: String? {
        if cartelera, variosTitulos { return "\(Set(funciones.map(\.titulo)).count) películas" }
        return funciones.count == 1 ? nil : "\(funciones.count) \(variosTitulos ? "actividades" : "funciones")"
    }

    /// nil cuando la fuente no dice si se paga.
    var textoPrecio: String? {
        if funciones.allSatisfy({ $0.gratis == true }) { return "Gratis" }
        if let menor = funciones.compactMap(\.precio).min() {
            return "$" + menor.formatted(.number.locale(Locale(identifier: "es_CL")))
        }
        return proxima.gratis == false ? "Pago" : nil
    }

    func textoCuando(conDia: Bool, ahora: Date = Date()) -> String? {
        if cartelera, variosTitulos { return conDia ? "Cartelera · " + Dia.breve(proxima.inicio) : "Cartelera del día" }
        let p = proxima, fin = funciones.map(\.fin).max()!
        if p.inicio != fin { return "\(Dia.breve(p.inicio)) al \(Dia.breve(fin))" }
        let hora = Dia.hora(ahora)
        let todas = Set(funciones.filter { $0.inicio == p.inicio }.flatMap(\.horas)).sorted()
        let quedan = p.inicio == Dia.clave(ahora) ? todas.filter { $0 >= hora } : todas
        let horas = quedan.isEmpty ? todas : quedan
        let texto = horas.prefix(2).joined(separator: ", ") + (horas.count > 2 ? " +\(horas.count - 2)" : "")
        let partes = [conDia ? Dia.breve(p.inicio) : "", texto].filter { !$0.isEmpty }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    /// Junta lo mismo en el mismo lugar, una película en varios cines y las actividades de un festival. Respeta el orden de llegada.
    /// Sin `ahora` nada se marca como terminado: así lo usa el historial.
    static func juntar(_ lista: [Panorama], por: Por, ahora: Date?, nuevosDesde: Date? = nil) -> [Grupo] {
        var claves: [String] = []
        var grupos: [String: [Panorama]] = [:]
        for p in lista {
            let clave = Self.clave(p, por)
            if grupos[clave] == nil { claves.append(clave) }
            grupos[clave, default: []].append(p)
        }
        return claves.map { clave in
            let funciones = grupos[clave]!.sorted { ($0.inicio, $0.horas.first ?? "99") < ($1.inicio, $1.horas.first ?? "99") }
            let terminadas = ahora.map { ahora in Set(funciones.filter { $0.termino(ahora) }.map(\.id)) } ?? []
            let distintos = Set(funciones.map(\.titulo)).count > 1
            let cartelera = clave.hasPrefix("cine|")
            let lugares = Set(funciones.map(\.lugar))
            return Grupo(nombre: clave.hasPrefix("festival|") ? funciones[0].festival! : cartelera && distintos ? (lugares.count == 1 ? funciones[0].lugar : cadena(funciones[0].lugar)) : funciones[0].titulo,
                         funciones: funciones, terminadas: terminadas,
                         nuevo: nuevosDesde.map { desde in funciones.contains { ($0.agregado ?? .distantPast) > desde } } ?? false,
                         cartelera: cartelera)
        }
    }

    private static func clave(_ p: Panorama, _ por: Por) -> String {
        func simple(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil) }
        let propia = simple(p.titulo) + "|" + simple(p.lugar)
        switch por {
        case .completo: return p.festival.map { "festival|" + $0 } ?? propia
        case .lugar(let desde): return p.categoria == "Cine" ? propia + "|" + max(p.inicio, desde) : propia
        case .dia(let desde):
            let dia = "|" + max(p.inicio, desde)
            if let festival = p.festival { return "festival|" + festival + dia }
            return p.categoria == "Cine" ? "cine|" + cadena(p.lugar) + dia : propia
        }
    }
}

extension Panorama {
    /// Una película ya no se alcanza a ver una hora después de su última función; lo demás puede durar tres.
    func termino(_ ahora: Date) -> Bool {
        let hoy = Dia.clave(ahora)
        guard fin == hoy, let ultima = horas.max() else { return fin < hoy }
        let partes = ultima.split(separator: ":").compactMap { Int($0) }
        let hora = Dia.calendario.dateComponents([.hour, .minute], from: ahora)
        guard partes.count == 2 else { return false }
        return partes[0] * 60 + partes[1] + (categoria == "Cine" ? 60 : 180) < hora.hour! * 60 + hora.minute!
    }

    /// "La clausura del amor" en vez de "Festival Teatro a Mil 2027: La clausura del amor".
    var tituloEnFestival: String {
        guard let festival = festival else { return titulo }
        guard let r = titulo.range(of: festival, options: [.caseInsensitive, .diacriticInsensitive]),
              let corte = titulo[r.upperBound...].range(of: #"^[\s\d]*[:.|–-]+\s*(?=\S)"#, options: .regularExpression) else {
            // "Nano Stern | Inauguración Vam 2027"
            return titulo.components(separatedBy: " | ")[0]
        }
        return String(titulo[corte.upperBound...])
    }

    static func color(_ categoria: String) -> Color {
        switch categoria {
        case "Cine": return Color(red: 0.13, green: 0.32, blue: 0.66)
        case "Música": return Color(red: 0.50, green: 0.27, blue: 0.78)
        case "Festivales": return Color(red: 0.78, green: 0.33, blue: 0.02)
        case "Deportes": return Color(red: 0.13, green: 0.49, blue: 0.28)
        case "Familia": return Color(red: 0.80, green: 0.20, blue: 0.47)
        case "Teatro y danza": return Color(red: 0.72, green: 0.13, blue: 0.20)
        case "Talleres y charlas": return Color(red: 0.50, green: 0.36, blue: 0.20)
        case "Arte y museos": return Color(red: 0.00, green: 0.46, blue: 0.50)
        default: return Color(red: 0.34, green: 0.36, blue: 0.42)
        }
    }
}

/// Portada con lo que distingue a un panorama de otro: tipo, precio y cuántas funciones tiene.
struct TarjetaView: View {
    let grupo: Grupo
    var compacta = false
    /// Para listas que no están separadas por día.
    var conDia = false

    var body: some View {
        Group {
            if compacta {
                HStack(spacing: 12) {
                    PortadaView(panorama: grupo.portada, icono: 30)
                        .frame(width: 84, height: 84)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    VStack(alignment: .leading, spacing: 3) {
                        textos
                        Text([grupo.yaFue ? "Ya fue" : nil, grupo.textoPrecio, grupo.textoFunciones].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption.weight(.medium)).foregroundColor(.secondary).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    portada
                        .aspectRatio(0.8, contentMode: .fit)
                        .overlay(alignment: .topTrailing) { estado.padding(8) }
                        .overlay(alignment: .bottomLeading) {
                            if let texto = grupo.textoFunciones { Etiqueta(texto: texto, icono: "square.stack.fill", fondo: .black.opacity(0.78)).padding(8) }
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                    textos
                }
                .padding(.bottom, 8)
            }
        }
        .opacity(grupo.yaFue ? 0.45 : 1)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    /// Una cartelera muestra cuatro de sus películas: así no se confunde con una sola.
    @ViewBuilder private var portada: some View {
        let imagenes = grupo.imagenes
        if grupo.cartelera, imagenes.count == 4 {
            VStack(spacing: 2) {
                ForEach([0, 2], id: \.self) { i in
                    HStack(spacing: 2) {
                        PortadaView(panorama: imagenes[i], icono: 20, lado: 350)
                        PortadaView(panorama: imagenes[i + 1], icono: 20, lado: 350)
                    }
                }
            }
        } else {
            PortadaView(panorama: grupo.portada, icono: 44, completa: grupo.portada.afiche == true)
        }
    }

    private var tipo: some View {
        Image(systemName: grupo.proxima.icono).font(.system(size: 10, weight: .bold)).foregroundColor(.white)
            .frame(width: 20, height: 20)
            .background(Circle().fill(Panorama.color(grupo.proxima.categoria)))
            .accessibilityLabel(grupo.proxima.categoria)
    }

    @ViewBuilder private var estado: some View {
        if grupo.yaFue {
            Etiqueta(texto: "Ya fue", icono: nil, fondo: .black.opacity(0.78))
        } else if let precio = grupo.textoPrecio {
            Etiqueta(texto: precio, icono: nil, fondo: precio == "Gratis" ? Color(red: 0, green: 0.42, blue: 0.2) : .black.opacity(0.78))
        } else if grupo.nuevo {
            Etiqueta(texto: "Nuevo", icono: nil, fondo: Color(red: 0.72, green: 0.13, blue: 0.20))
        }
    }

    @ViewBuilder private var textos: some View {
        // El tipo va junto a la fecha y no sobre la imagen: así no tapa el afiche.
        HStack(spacing: 5) {
            tipo
            if let cuando = grupo.textoCuando(conDia: conDia) {
                Text(cuando).font(.caption.weight(.semibold)).foregroundColor(.accentColor).lineLimit(1)
            }
        }
        Text(grupo.nombre).font(.subheadline.bold()).lineLimit(2).multilineTextAlignment(.leading)
        Text(grupo.textoLugar).font(.caption).foregroundColor(.secondary).lineLimit(1)
    }
}

private struct Etiqueta: View {
    let texto: String
    let icono: String?
    let fondo: Color

    var body: some View {
        HStack(spacing: 4) {
            if let icono = icono { Image(systemName: icono) }
            Text(texto).lineLimit(1)
        }
        .font(.caption2.bold()).foregroundColor(.white)
        .padding(.horizontal, 8).padding(.vertical, 5)
        .background(Capsule().fill(fondo))
    }
}

/// Filas de una List con varias tarjetas cada una. Una List, y no una cuadrícula, porque en iOS 15 solo ella se actualiza deslizando.
struct TarjetasView: View {
    let grupos: [Grupo]
    var conDia = false
    let abrir: (Grupo) -> Void
    @AppStorage(Ajuste.compacta) private var compacta = false
    @Environment(\.sizeCategory) private var letra
    @Environment(\.horizontalSizeClass) private var ancho

    var body: some View {
        let enLista = compacta || letra.isAccessibilityCategory
        let columnas = enLista ? 1 : ancho == .regular ? 4 : 2
        let filas = stride(from: 0, to: grupos.count, by: columnas).map { Array(grupos[$0..<min($0 + columnas, grupos.count)]) }
        ForEach(filas, id: \.[0].id) { fila in
            HStack(alignment: .top, spacing: 12) {
                ForEach(fila) { g in
                    Button { abrir(g) } label: { TarjetaView(grupo: g, compacta: enLista, conDia: conDia) }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                }
                ForEach(fila.count..<columnas, id: \.self) { _ in Color.clear.frame(maxWidth: .infinity, maxHeight: 1) }
            }
            // Sin esto, un toque en la fila abriría todas sus tarjetas.
            .buttonStyle(.plain)
            .filaLimpia()
        }
    }
}

/// Un festival en grande: su afiche, cuándo es y cuánto falta.
struct DestacadoView: View {
    let grupo: Grupo
    let ahora: Date

    private var falta: String {
        let hoy = Dia.clave(ahora)
        guard grupo.proxima.inicio > hoy, let a = Dia.fecha(hoy), let b = Dia.fecha(grupo.proxima.inicio) else { return "Ahora" }
        let dias = Dia.calendario.dateComponents([.day], from: a, to: b).day ?? 0
        return dias == 1 ? "Mañana" : "En \(dias) días"
    }

    var body: some View {
        HStack(spacing: 14) {
            PortadaView(panorama: grupo.portada, icono: 36, completa: grupo.portada.afiche == true)
                .frame(width: 112, height: 140)
                .clipShape(RoundedRectangle(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 6) {
                Etiqueta(texto: falta, icono: "sparkles", fondo: Color(red: 0.72, green: 0.13, blue: 0.20))
                Text(grupo.nombre).font(.headline).lineLimit(3).multilineTextAlignment(.leading)
                Text([grupo.textoCuando(conDia: true, ahora: ahora), grupo.textoFunciones, grupo.textoLugar]
                    .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption).lineLimit(3).multilineTextAlignment(.leading)
            }
            Spacer(minLength: 0)
        }
        .foregroundColor(.white)
        .padding(14)
        .frame(width: 310, height: 168)
        .background(
            PortadaView(panorama: grupo.portada, icono: 0).blur(radius: 22, opaque: true).overlay(Color.black.opacity(0.55))
        )
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// Todas las funciones de un panorama; con una sola, se va directo a su ficha.
struct GrupoView: View {
    let grupo: Grupo

    var body: some View {
        if grupo.funciones.count == 1 {
            DetalleView(panorama: grupo.funciones[0])
        } else {
            // Una cartelera es de un solo día: se ordena por cine. Lo demás, por día.
            let porCine = grupo.cartelera && grupo.lugares.count > 1
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    PortadaView(panorama: grupo.portada, completa: grupo.portada.afiche == true, lado: 1100)
                        .frame(height: grupo.portada.afiche == true ? 420 : 240)
                    VStack(alignment: .leading, spacing: 8) {
                        Text(grupo.nombre).font(.title2.bold())
                        if porCine { Label(Dia.titulo(max(grupo.proxima.inicio, Dia.clave(Date())), ahora: Date()), systemImage: "calendar") }
                        if !grupo.textoLugar.isEmpty { Label(grupo.textoLugar, systemImage: "building.2") }
                        if !grupo.variosTitulos { Text(grupo.portada.descripcion).lineLimit(5).foregroundColor(.secondary) }
                    }
                    .padding(.horizontal)
                    ForEach(Set(grupo.funciones.map { porCine ? $0.lugar : $0.inicio }).sorted(), id: \.self) { bloque in
                        Text(porCine ? bloque : Dia.titulo(bloque, ahora: Date())).font(.headline).padding(.horizontal).padding(.top, 8)
                        ForEach(grupo.funciones.filter { (porCine ? $0.lugar : $0.inicio) == bloque }) { p in
                            NavigationLink { DetalleView(panorama: p) } label: { fila(p) }.buttonStyle(.plain)
                        }
                    }
                }
                .padding(.bottom, 32)
            }
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func fila(_ p: Panorama) -> some View {
        let pasada = grupo.terminadas.contains(p.id)
        let detalle = [grupo.variosTitulos && !p.horas.isEmpty ? p.horas.joined(separator: ", ") : nil,
                       grupo.lugares.count > 1 && !grupo.cartelera ? p.lugar : nil, pasada ? "Ya fue" : p.textoPrecio].compactMap { $0 }
        return HStack(spacing: 12) {
            if grupo.variosTitulos {
                PortadaView(panorama: p, icono: 22).frame(width: 60, height: 60).clipShape(RoundedRectangle(cornerRadius: 10))
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(grupo.variosTitulos ? p.tituloEnFestival : p.textoHorario ?? "Horario por confirmar").font(.subheadline.bold())
                Text(detalle.joined(separator: " · ")).font(.footnote).foregroundColor(.secondary)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.footnote.bold()).foregroundColor(.secondary)
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
        .padding(.horizontal)
        .opacity(pasada ? 0.45 : 1)
        .contentShape(Rectangle())
    }
}

/// Abre un grupo desde el estado y no desde la fila: si la lista se actualiza mientras se lee, no se cierra.
private struct AbreGrupo: ViewModifier {
    @Binding var grupo: Grupo?
    /// Sigue visible mientras se anima el regreso.
    @State private var ultimo: Grupo?

    func body(content: Content) -> some View {
        content
            .background(NavigationLink(isActive: Binding(get: { grupo != nil }, set: { if !$0 { grupo = nil } })) {
                if let g = grupo ?? ultimo { GrupoView(grupo: g) }
            } label: { EmptyView() }.hidden())
            .onChange(of: grupo) { if let g = $0 { ultimo = g } }
    }
}

extension View {
    func abre(_ grupo: Binding<Grupo?>) -> some View { modifier(AbreGrupo(grupo: grupo)) }
}
