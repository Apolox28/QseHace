import BackgroundTasks
import SwiftUI
import UserNotifications

/// Busca de vez en cuando, con la app cerrada, si los lugares seguidos publicaron algo.
enum Novedades {
    /// El mismo nombre está en Info.plist.
    private static let tarea = "com.qsehace.app.novedades"
    private static let visto = "visto"

    /// Hay que llamarla antes de que la app termine de abrirse.
    static func registrar() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: tarea, using: nil) { tarea in
            Novedades.programar()
            let trabajo = Task {
                await Novedades.buscar()
                tarea.setTaskCompleted(success: !Task.isCancelled)
            }
            tarea.expirationHandler = { trabajo.cancel() }
        }
    }

    /// iOS decide la hora exacta, según cuánto se use la app.
    static func programar() {
        guard !Ajuste.seguidosGuardados.isEmpty else { return }
        let pedido = BGAppRefreshTaskRequest(identifier: tarea)
        pedido.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 3600)
        try? BGTaskScheduler.shared.submit(pedido)
    }

    static func marcarVisto(_ generado: Date) { UserDefaults.standard.set(generado, forKey: visto) }

    static func nuevas(_ eventos: [Panorama], seguidos: Set<String>, desde: Date) -> [String: [Panorama]] {
        Dictionary(grouping: eventos.filter { seguidos.contains($0.lugar) && ($0.agregado ?? .distantPast) > desde }) { $0.lugar }
    }

    @MainActor private static func buscar() async {
        let almacen = Almacen()
        await almacen.actualizar()
        guard !Task.isCancelled, almacen.aviso == nil, let publicacion = almacen.publicacion else { return }
        // Sin una visita anterior no se sabe qué es nuevo.
        let desde = UserDefaults.standard.object(forKey: visto) as? Date ?? publicacion.generado
        for (lugar, panoramas) in nuevas(publicacion.eventos, seguidos: Ajuste.seguidosGuardados, desde: desde) {
            let contenido = UNMutableNotificationContent()
            contenido.title = panoramas.count == 1 ? "Nuevo en \(lugar)" : "\(panoramas.count) panoramas nuevos en \(lugar)"
            contenido.body = panoramas.prefix(3).map(\.titulo).joined(separator: " · ")
            contenido.sound = .default
            try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "nuevo-" + lugar, content: contenido, trigger: nil))
        }
        marcarVisto(publicacion.generado)
    }
}

struct SeguirBoton: View {
    let lugar: String
    var soloIcono = false
    @AppStorage(Ajuste.seguidos) private var seguidos = ""

    private var sigue: Bool { Ajuste.lista(seguidos).contains(lugar) }

    var body: some View {
        Button {
            seguidos = Ajuste.alternar(lugar, en: seguidos)
            guard sigue else { return }
            Task { _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) }
        } label: {
            if soloIcono {
                Image(systemName: sigue ? "bell.fill" : "bell").frame(width: 44, height: 44).contentShape(Rectangle())
            } else {
                Label(sigue ? "Siguiendo" : "Seguir", systemImage: sigue ? "bell.fill" : "bell")
            }
        }
        .accessibilityLabel("\(sigue ? "Dejar de seguir" : "Seguir") \(lugar)")
    }
}

struct LugaresView: View {
    @EnvironmentObject private var almacen: Almacen
    @AppStorage(Ajuste.seguidos) private var seguidos = ""
    @AppStorage("zona") private var zonaGuardada = Data()
    @State private var busqueda = ""

    var body: some View {
        let eventos = almacen.publicacion?.eventos ?? []
        let porLugar = Dictionary(grouping: eventos) { $0.lugar }
        let sigo = Ajuste.lista(seguidos)
        let zona = (try? JSONDecoder().decode(Zona.self, from: zonaGuardada)) ?? .todoChile
        let cerca = Set(eventos.filter { zona.incluye($0, ciudades: Territorio.chile.ciudades) }.map(\.lugar))
        let otros = Set(almacen.publicacion?.lugares ?? []).union(porLugar.keys).subtracting(sigo).subtracting(["", "-"])
        NavigationView {
            List {
                if sigo.isEmpty {
                    Text("Toca la campana de un lugar para seguirlo. Lo suyo aparecerá primero y te avisaremos cuando publique algo nuevo.")
                        .font(.subheadline).foregroundColor(.secondary)
                }
                grupo("Sigues", sigo, porLugar)
                grupo(zona.nombre, otros.intersection(cerca), porLugar)
                grupo("Más lugares", otros.subtracting(cerca), porLugar)
            }
            .listStyle(.plain)
            .searchable(text: $busqueda, placement: .navigationBarDrawer(displayMode: .always), prompt: "Buscar un lugar")
            .navigationTitle("Lugares")
        }
        .navigationViewStyle(.stack)
    }

    @ViewBuilder private func grupo(_ titulo: String, _ lugares: Set<String>, _ porLugar: [String: [Panorama]]) -> some View {
        let visibles = lugares.filter { busqueda.isEmpty || $0.contiene(busqueda) }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        if !visibles.isEmpty {
            Section(titulo) {
                ForEach(visibles, id: \.self) { lugar in
                    let suyos = porLugar[lugar] ?? []
                    HStack(spacing: 12) {
                        LogoView(lugar: lugar, url: almacen.publicacion?.logo(lugar)).frame(width: 44, height: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(lugar)
                            Text([suyos.first?.comuna, suyos.isEmpty ? "Nada anunciado por ahora" : suyos.count == 1 ? "1 panorama" : "\(suyos.count) panoramas"]
                                .compactMap { $0 }.joined(separator: " · "))
                                .font(.subheadline).foregroundColor(.secondary)
                        }
                        Spacer()
                        SeguirBoton(lugar: lugar, soloIcono: true).buttonStyle(.borderless)
                    }
                    .background(NavigationLink("") { LugarView(lugar: lugar) }.opacity(0))
                }
            }
        }
    }
}

/// El logo de un lugar o, si no se conoce, sus iniciales.
struct LogoView: View {
    let lugar: String
    let url: URL?
    @State private var imagen: UIImage?

    private var iniciales: String {
        let palabras = lugar.split(separator: " ").filter { $0.count > 2 || lugar.count < 5 }
        return palabras.prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
    }

    /// Siempre el mismo para cada lugar.
    private var tono: Color {
        Panorama.color(Ajuste.categorias[lugar.unicodeScalars.reduce(0) { $0 + Int($1.value) } % Ajuste.categorias.count])
    }

    var body: some View {
        Circle().fill(tono)
            .overlay {
                if let imagen = imagen ?? url.flatMap({ Imagenes.lista($0, lado: 350) }) {
                    Image(uiImage: imagen).resizable().scaledToFill()
                } else {
                    Text(iniciales).font(.headline.bold()).foregroundColor(.white)
                }
            }
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(Color.primary.opacity(0.12)))
            .accessibilityHidden(true)
            .task(id: url) { if let url = url { imagen = try? await Imagenes.cargar(url, lado: 350) } }
    }
}

/// Todo lo que viene en un lugar, día por día.
struct LugarView: View {
    let lugar: String
    @EnvironmentObject private var almacen: Almacen
    @State private var abierto: Grupo?

    var body: some View {
        let hoy = Dia.clave(Date())
        let suyos = (almacen.publicacion?.eventos ?? []).filter { $0.lugar == lugar && $0.fin >= hoy }
        let dias = Dictionary(grouping: Grupo.juntar(suyos, por: .lugar(desde: hoy), ahora: Date())) { max($0.proxima.inicio, hoy) }
        List {
            HStack(spacing: 14) {
                LogoView(lugar: lugar, url: almacen.publicacion?.logo(lugar)).frame(width: 72, height: 72)
                VStack(alignment: .leading, spacing: 2) {
                    Text(lugar).font(.title2.bold())
                    Text([suyos.first?.comuna, suyos.isEmpty ? nil : suyos.count == 1 ? "1 panorama" : "\(suyos.count) panoramas"]
                        .compactMap { $0 }.joined(separator: " · ")).font(.subheadline).foregroundColor(.secondary)
                }
            }
            .filaLimpia()
            ForEach(dias.keys.sorted(), id: \.self) { dia in
                Section {
                    TarjetasView(grupos: dias[dia]!) { abierto = $0 }
                } header: {
                    Text(Dia.titulo(dia, ahora: Date())).font(.title3.bold()).foregroundColor(.primary).textCase(nil)
                }
            }
            if suyos.isEmpty {
                Text("No hay nada anunciado por ahora. Si lo sigues, te avisaremos cuando publique algo.")
                    .foregroundColor(.secondary).filaLimpia()
            }
        }
        .listStyle(.plain)
        .abre($abierto)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { SeguirBoton(lugar: lugar) }
    }
}
