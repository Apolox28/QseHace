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
                    HStack {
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

struct LugarView: View {
    let lugar: String
    @EnvironmentObject private var almacen: Almacen

    var body: some View {
        let suyos = (almacen.publicacion?.eventos ?? []).filter { $0.lugar == lugar && $0.fin >= Dia.clave(Date()) }
        List {
            ForEach(suyos) { p in
                TarjetaView(panorama: p, compacta: true, conDia: true)
                    .background(NavigationLink("") { DetalleView(panorama: p) }.opacity(0))
                    .filaLimpia()
            }
            if suyos.isEmpty {
                Text("No hay nada anunciado por ahora. Si lo sigues, te avisaremos cuando publique algo.")
                    .foregroundColor(.secondary).filaLimpia()
            }
        }
        .listStyle(.plain)
        .navigationTitle(lugar)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { SeguirBoton(lugar: lugar) }
    }
}
