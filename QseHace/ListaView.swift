import SwiftUI

struct ListaView: View {
    @StateObject private var almacen = Almacen()
    @State private var filtro = Filtro()
    @State private var eligiendoZona = false
    @State private var ahora = Date()
    @AppStorage("zona") private var zonaGuardada = Data()
    @Environment(\.scenePhase) private var fase

    private var eventos: [Panorama] { almacen.publicacion?.eventos ?? [] }

    var body: some View {
        let secciones = filtro.secciones(eventos, ciudades: Territorio.chile.ciudades, ahora: ahora)
        NavigationView {
            List {
                filtros.filaLimpia()
                if let aviso = almacen.aviso {
                    Label(aviso, systemImage: "wifi.slash")
                        .font(.footnote).foregroundColor(.secondary).filaLimpia()
                }
                ForEach(secciones) { seccion in
                    Section {
                        ForEach(seccion.panoramas) { p in
                            TarjetaView(panorama: p)
                                .background(NavigationLink("") { DetalleView(panorama: p) }.opacity(0))
                                .filaLimpia()
                        }
                    } header: {
                        Text(Dia.titulo(seccion.id, ahora: ahora))
                            .font(.title3.bold()).foregroundColor(.primary).textCase(nil)
                    }
                }
                if secciones.isEmpty {
                    Text("No hay panoramas con estos filtros. Prueba otra fecha o una zona más amplia.")
                        .foregroundColor(.secondary).filaLimpia()
                } else if let generado = almacen.publicacion?.generado {
                    Text("Actualizado \(generado.formatted(.relative(presentation: .named).locale(Locale(identifier: "es_CL"))))")
                        .font(.footnote).foregroundColor(.secondary).filaLimpia()
                }
            }
            .listStyle(.plain)
            .navigationTitle("QseHace")
            .searchable(text: $filtro.busqueda, prompt: "Actividad, lugar o comuna")
            .refreshable { await almacen.actualizar() }
            .sheet(isPresented: $eligiendoZona) {
                ZonaView(zona: $filtro.zona, espacios: Set(eventos.map(\.lugar)).subtracting([""]).sorted())
            }
        }
        .navigationViewStyle(.stack)
        .onAppear {
            filtro.zona = (try? JSONDecoder().decode(Zona.self, from: zonaGuardada)) ?? .todoChile
        }
        .onChange(of: filtro.zona) { zonaGuardada = (try? JSONEncoder().encode($0)) ?? Data() }
        // Al abrir la app o volver a ella: "hoy" puede haber cambiado y haber datos nuevos.
        .task(id: fase) {
            guard fase == .active else { return }
            ahora = Date()
            await almacen.actualizar()
        }
    }

    private var filtros: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    chip("Todos", .todos)
                    chip("Hoy", .hoy)
                    chip("Mañana", .manana)
                    chip("Fin de semana", .finde)
                    chip("Fecha", .fecha(fechaElegida))
                }
            }
            if case .fecha = filtro.cuando {
                DatePicker("Fecha", selection: Binding(get: { fechaElegida }, set: { filtro.cuando = .fecha($0) }),
                           in: ahora..., displayedComponents: .date)
                    .enChile()
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    Button { eligiendoZona = true } label: {
                        Pastilla(texto: filtro.zona.nombre, icono: "mappin.and.ellipse", activa: filtro.zona != .todoChile)
                    }
                    .accessibilityLabel("Zona: \(filtro.zona.nombre)")
                    Menu {
                        Picker("Precio", selection: $filtro.precio) {
                            ForEach(Precio.allCases, id: \.self) { Text($0.rawValue) }
                        }
                    } label: {
                        Pastilla(texto: filtro.precio == .todo ? "Gratis y pago" : filtro.precio.rawValue,
                                 icono: "ticket", activa: filtro.precio != .todo)
                    }
                    Menu {
                        Picker("Tipo", selection: $filtro.categoria) {
                            Text("Todos los tipos").tag(String?.none)
                            ForEach(Set(eventos.map(\.categoria)).sorted(), id: \.self) { Text($0).tag(String?.some($0)) }
                        }
                    } label: {
                        Pastilla(texto: filtro.categoria ?? "Todos los tipos", icono: "square.grid.2x2",
                                 activa: filtro.categoria != nil)
                    }
                }
            }
        }
        // Varios botones en una fila de List: sin esto, un toque los activaría todos.
        .buttonStyle(.plain)
    }

    private var fechaElegida: Date {
        if case .fecha(let f) = filtro.cuando { return max(f, ahora) }
        return ahora
    }

    private func chip(_ nombre: String, _ valor: Cuando) -> some View {
        let activo: Bool
        if case .fecha = valor, case .fecha = filtro.cuando { activo = true } else { activo = filtro.cuando == valor }
        return Button { filtro.cuando = valor } label: { Pastilla(texto: nombre, icono: nil, activa: activo) }
            .accessibilityAddTraits(activo ? .isSelected : [])
    }
}

private struct Pastilla: View {
    let texto: String
    let icono: String?
    let activa: Bool

    var body: some View {
        HStack(spacing: 6) {
            if let icono = icono { Image(systemName: icono) }
            Text(texto).lineLimit(1)
        }
        .font(.subheadline.weight(activa ? .semibold : .regular))
        .padding(.horizontal, 14)
        .frame(minHeight: 44)
        .background(Capsule().fill(activa ? Color.accentColor : Color(.secondarySystemFill)))
        .foregroundColor(activa ? .white : .primary)
        .contentShape(Capsule())
    }
}

/// Portada grande, título y lo justo para decidir.
struct TarjetaView: View {
    let panorama: Panorama

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            PortadaView(panorama: panorama)
                .frame(height: 190)
                .clipShape(RoundedRectangle(cornerRadius: 14))
            Text(panorama.titulo).font(.headline).lineLimit(2)
            Text([panorama.lugar, panorama.comuna].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", "))
                .font(.subheadline).foregroundColor(.secondary).lineLimit(1)
            Text([panorama.textoPrecio, panorama.textoHorario].compactMap { $0 }.joined(separator: " · "))
                .font(.subheadline.weight(.medium))
                .foregroundColor(panorama.gratis == true ? .gratis : .primary)
                .lineLimit(1)
        }
        .padding(.bottom, 10)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// Imagen de la actividad; si no hay o no carga, una portada según su tipo.
struct PortadaView: View {
    let panorama: Panorama

    var body: some View {
        // El color fija el tamaño y la imagen lo llena, sea afiche vertical o foto apaisada.
        Color(.secondarySystemFill)
            .overlay(
                AsyncImage(url: panorama.imagen) { fase in
                    if let imagen = fase.image {
                        imagen.resizable().scaledToFill()
                    } else if panorama.imagen == nil || fase.error != nil {
                        ZStack {
                            Color.accentColor
                            Image(systemName: panorama.icono).font(.system(size: 56)).foregroundColor(.white)
                        }
                    } else {
                        ProgressView()
                    }
                }
            )
            .clipped()
            // clipped() no recorta los toques: una imagen alta taparía los botones de abajo.
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

extension View {
    func filaLimpia() -> some View {
        listRowSeparator(.hidden).listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
    }

    /// Los selectores de fecha muestran días de Chile aunque el teléfono esté en otra zona.
    func enChile() -> some View {
        environment(\.calendar, Dia.calendario)
            .environment(\.timeZone, Dia.calendario.timeZone)
            .environment(\.locale, Locale(identifier: "es_CL"))
    }
}

extension Color {
    /// El verde del sistema no contrasta lo suficiente como texto sobre blanco.
    static let gratis = Color(UIColor {
        $0.userInterfaceStyle == .dark ? .systemGreen : UIColor(red: 0, green: 0.42, blue: 0.2, alpha: 1)
    })
}

extension Panorama {
    var icono: String {
        switch categoria {
        case "Cine": return "film"
        case "Música": return "music.note"
        case "Festivales": return "music.mic"
        case "Deportes": return "sportscourt"
        case "Familia": return "person.2"
        case "Teatro y danza": return "theatermasks"
        case "Talleres y charlas": return "text.book.closed"
        case "Arte y museos": return "paintpalette"
        default: return "star"
        }
    }

    var textoPrecio: String {
        if gratis == true { return "Gratis" }
        if let precio = precio {
            return "Desde $" + precio.formatted(.number.locale(Locale(identifier: "es_CL")))
        }
        return gratis == false ? "Pago" : "Precio por confirmar"
    }

    /// Hasta cuándo dura o a qué hora es; nil si la fuente no lo dice.
    var textoHorario: String? {
        if inicio != fin { return "\(Dia.breve(inicio)) al \(Dia.breve(fin))" }
        return horas.isEmpty ? nil : horas.joined(separator: ", ")
    }
}
