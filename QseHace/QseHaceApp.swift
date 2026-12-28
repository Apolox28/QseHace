import SwiftUI

@main
struct QseHaceApp: App {
    @StateObject private var agenda = Agenda()
    @StateObject private var almacen = Almacen()
    @Environment(\.scenePhase) private var fase
    @AppStorage(Ajuste.color) private var tono = Tono.rojo
    @AppStorage(Ajuste.apariencia) private var apariencia = Apariencia.automatica

    init() { Novedades.registrar() }

    var body: some Scene {
        WindowGroup {
            TabView {
                ListaView().tabItem { Label("Panoramas", systemImage: "sparkles") }
                LugaresView().tabItem { Label("Lugares", systemImage: "building.2") }
                AgendaView().tabItem { Label("Mi agenda", systemImage: "calendar") }
                    .badge(agenda.proximos.count)
                AjustesView().tabItem { Label("Ajustes", systemImage: "slider.horizontal.3") }
            }
            .accentColor(tono.color)
            .tint(tono.color)
            .preferredColorScheme(apariencia.esquema)
            .environmentObject(agenda)
            .environmentObject(almacen)
        }
        .onChange(of: fase) { if $0 == .background { Novedades.programar() } }
    }
}
