import SwiftUI

struct ListaView: View {
    @EnvironmentObject private var almacen: Almacen
    @State private var filtro = Filtro()
    @State private var eligiendoZona = false
    @State private var eligiendoDia = false
    @State private var ahora = Date()
    @State private var abierto: Grupo?
    @State private var enHistorial = false
    /// Se calculan aparte: filtrar miles de panoramas en cada dibujo trabaría la lista.
    @State private var secciones: [Filtro.Seccion]?
    @State private var destacados: [Grupo] = []
    @State private var lugarAbierto: String?
    @AppStorage(Ajuste.ocultas) private var ocultas = ""
    @AppStorage(Ajuste.seguidos) private var seguidos = ""
    @AppStorage(Ajuste.alAbrir) private var alAbrir = AlAbrir.todos
    @AppStorage(Ajuste.soloGratis) private var soloGratis = false
    @AppStorage("zona") private var zonaGuardada = Data()
    @Environment(\.scenePhase) private var fase

    /// La primera vez no hay zona guardada, y eso abre la elección de región.
    private func guardar(_ zona: Zona) { zonaGuardada = (try? JSONEncoder().encode(zona)) ?? Data() }

    private var eventos: [Panorama] { almacen.publicacion?.eventos ?? [] }

    private struct Pedido: Hashable {
        let filtro: Filtro
        let ahora: Date
        let generado: Date?
    }

    private var pedido: Pedido {
        var f = filtro
        f.ocultas = Ajuste.lista(ocultas)
        f.seguidos = Ajuste.lista(seguidos)
        return Pedido(filtro: f, ahora: ahora, generado: almacen.publicacion?.generado)
    }

    private func calcular(_ pedido: Pedido) async {
        guard pedido.generado != nil else { return }
        // Mientras escribe se espera una pausa; cada letra cancela el cálculo anterior.
        if !pedido.filtro.busqueda.isEmpty { try? await Task.sleep(nanoseconds: 200_000_000) }
        guard !Task.isCancelled else { return }
        let todos = eventos
        let (nuevas, festivales) = await Task.detached(priority: .userInitiated) {
            (pedido.filtro.secciones(todos, ciudades: Territorio.chile.ciudades, ahora: pedido.ahora),
             pedido.filtro.destacados(todos, ciudades: Territorio.chile.ciudades, ahora: pedido.ahora))
        }.value
        guard !Task.isCancelled else { return }
        secciones = nuevas
        destacados = festivales
    }

    var body: some View {
        NavigationView {
            List {
                filtros.filaLimpia()
                if let aviso = almacen.aviso {
                    Label(aviso, systemImage: "wifi.slash")
                        .font(.footnote).foregroundColor(.secondary).filaLimpia()
                }
                if filtro.busqueda.isEmpty, !misLugares.isEmpty {
                    franja("Tus lugares") {
                        ForEach(misLugares, id: \.self) { lugar in
                            Button { lugarAbierto = lugar } label: {
                                VStack(alignment: .leading, spacing: 8) {
                                    LogoView(urls: almacen.publicacion?.imagenes(lugar, suyos: eventos.filter { $0.lugar == lugar }) ?? [])
                                        .frame(width: 132, height: 132)
                                    // El nombre entero, en las líneas que necesite.
                                    Text(lugar).font(.subheadline.bold()).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                                }
                                .frame(width: 132, alignment: .leading)
                            }
                        }
                    }
                }
                if !destacados.isEmpty {
                    franja("No te los pierdas") {
                        ForEach(destacados) { g in Button { abierto = g } label: { DestacadoView(grupo: g, ahora: ahora) } }
                    }
                }
                ForEach(secciones ?? []) { seccion in
                    Section {
                        TarjetasView(grupos: seccion.grupos) { abierto = $0 }
                    } header: {
                        HStack {
                            Text(Dia.titulo(seccion.id, ahora: ahora)).font(.title3.bold()).foregroundColor(.primary)
                            Spacer()
                            Text("\(seccion.grupos.count)").font(.subheadline.bold()).foregroundColor(.secondary)
                                .accessibilityLabel("\(seccion.grupos.count) panoramas")
                        }
                        .textCase(nil)
                    }
                }
                if secciones == nil {
                    ProgressView("Cargando panoramas").frame(maxWidth: .infinity, minHeight: 240).filaLimpia()
                } else if secciones?.isEmpty == true {
                    Text("No hay panoramas con estos filtros. Prueba otra fecha o una zona más amplia.")
                        .foregroundColor(.secondary).filaLimpia()
                } else if let generado = almacen.publicacion?.generado {
                    Text("Actualizado \(generado.formatted(.relative(presentation: .named).locale(Locale(identifier: "es_CL"))))")
                        .font(.footnote).foregroundColor(.secondary).filaLimpia()
                }
            }
            .listStyle(.plain)
            .navigationTitle("QseHace")
            .toolbar {
                Button { enHistorial = true } label: {
                    Label("Historial", systemImage: "clock.arrow.circlepath")
                }
            }
            .abre($abierto)
            // Un enlace dentro de la barra se cierra solo cuando la lista se actualiza.
            .background(NavigationLink(isActive: Binding(get: { lugarAbierto != nil }, set: { if !$0 { lugarAbierto = nil } })) {
                if let lugar = lugarAbierto { LugarView(lugar: lugar) }
            } label: { EmptyView() }.hidden())
            .background(NavigationLink(isActive: $enHistorial) { HistorialView(zona: filtro.zona, vigentes: eventos) } label: { EmptyView() }.hidden())
            .searchable(text: $filtro.busqueda, prompt: "Actividad, lugar o comuna")
            .refreshable { await almacen.actualizar() }
            .sheet(isPresented: $eligiendoZona) {
                ZonaView(zona: $filtro.zona, espacios: Set(eventos.map(\.lugar)).subtracting([""]).sorted())
            }
        }
        .navigationViewStyle(.stack)
        .sheet(isPresented: $eligiendoDia) {
            ElegirDiaView(titulo: "Elegir día", boton: "Ver qué hay ese día", rango: ahora...Dia.sumar(730, a: ahora),
                          inicial: fechaElegida) { dia in filtro.cuando = .fecha(Dia.fecha(dia) ?? ahora) }
        }
        .onAppear {
            filtro.zona = (try? JSONDecoder().decode(Zona.self, from: zonaGuardada)) ?? .todoChile
            guard secciones == nil else { return } // Solo al abrir la app, no al volver a esta pestaña.
            filtro.cuando = alAbrir.cuando
            if soloGratis { filtro.precio = .gratis }
        }
        .task(id: pedido) { await calcular(pedido) }
        .onChange(of: filtro.zona) { guardar($0) }
        .fullScreenCover(isPresented: .constant(zonaGuardada.isEmpty)) {
            // Se guarda aquí también: elegir "todo Chile" no cambia el filtro y onChange no avisaría.
            BienvenidaView { filtro.zona = $0; guardar($0) }
        }
        // Al abrir la app o volver a ella: "hoy" puede haber cambiado y haber datos nuevos.
        .task(id: fase) {
            if almacen.publicacion == nil { await almacen.leerLocales() }
            guard fase == .active else { return }
            ahora = Date()
            await almacen.actualizar()
            if let generado = almacen.publicacion?.generado { Novedades.marcarVisto(generado) }
        }
    }

    private var misLugares: [String] { Ajuste.lista(seguidos).sorted { $0.localizedStandardCompare($1) == .orderedAscending } }

    /// Una fila que se desliza hacia el lado.
    private func franja<C: View>(_ titulo: String, @ViewBuilder _ contenido: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(titulo).font(.title3.bold()).padding(.horizontal, 16)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 12) { contenido() }.padding(.horizontal, 16)
            }
        }
        .padding(.vertical, 8)
        .buttonStyle(.plain)
        .listRowSeparator(.hidden).listRowInsets(EdgeInsets())
    }

    private var filtros: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    Button { eligiendoDia = true } label: {
                        Pastilla(texto: diaElegido.map { Dia.breve(Dia.clave($0)) } ?? "Elegir día", icono: "calendar", activa: diaElegido != nil)
                    }
                    .accessibilityAddTraits(diaElegido != nil ? .isSelected : [])
                    chip("Todos", .todos)
                    chip("Hoy", .hoy)
                    chip("Mañana", .manana)
                    chip("Fin de semana", .finde)
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    ForEach(Ajuste.categorias, id: \.self) { categoria in
                        let activa = filtro.categorias.contains(categoria)
                        Button { filtro.categorias.formSymmetricDifference([categoria]) } label: {
                            Pastilla(texto: categoria, icono: Panorama.icono(categoria), activa: activa, tono: Panorama.color(categoria))
                        }
                        .accessibilityAddTraits(activa ? .isSelected : [])
                    }
                }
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
                }
            }
        }
        // Varios botones en una fila de List: sin esto, un toque los activaría todos.
        .buttonStyle(.plain)
    }

    private var diaElegido: Date? {
        if case .fecha(let f) = filtro.cuando { return f }
        return nil
    }
    private var fechaElegida: Date { max(diaElegido ?? ahora, ahora) }

    private func chip(_ nombre: String, _ valor: Cuando) -> some View {
        let activo = filtro.cuando == valor
        return Button { filtro.cuando = valor } label: { Pastilla(texto: nombre, icono: nil, activa: activo) }
            .accessibilityAddTraits(activo ? .isSelected : [])
    }
}

private struct Pastilla: View {
    let texto: String
    let icono: String?
    let activa: Bool
    /// Color propio de cada tipo, el mismo de sus tarjetas.
    var tono: Color?

    var body: some View {
        HStack(spacing: 6) {
            if let icono = icono { Image(systemName: icono) }
            Text(texto).lineLimit(1)
        }
        .font(.subheadline.weight(activa ? .semibold : .regular))
        .padding(.horizontal, 14)
        .frame(minHeight: 44)
        .background(Capsule().fill(activa ? tono ?? .accentColor : tono?.opacity(0.18) ?? Color(.secondarySystemFill)))
        .foregroundColor(activa ? .white : .primary)
        .contentShape(Capsule())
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
    var icono: String { Self.icono(categoria) }

    static func icono(_ categoria: String) -> String {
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

    /// nil cuando nadie informa el valor.
    var textoPrecio: String? {
        if gratis == true { return "Gratis" }
        if let precio = precio {
            return "Desde $" + precio.formatted(.number.locale(Locale(identifier: "es_CL")))
        }
        return gratis == false ? "Pago" : nil
    }

    /// Hasta cuándo dura o a qué hora es; nil si la fuente no lo dice.
    var textoHorario: String? {
        if inicio != fin { return "\(Dia.breve(inicio)) al \(Dia.breve(fin))" }
        return horas.isEmpty ? nil : horas.joined(separator: ", ")
    }
}
