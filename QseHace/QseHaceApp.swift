import SwiftUI

@main
struct QseHaceApp: App {
    @StateObject private var agenda = Agenda()
    @AppStorage(Ajuste.color) private var tono = Tono.rojo
    @AppStorage(Ajuste.apariencia) private var apariencia = Apariencia.automatica

    var body: some Scene {
        WindowGroup {
            TabView {
                ListaView().tabItem { Label("Panoramas", systemImage: "sparkles") }
                AgendaView().tabItem { Label("Mi agenda", systemImage: "calendar") }
                    .badge(agenda.guardados.count)
                AjustesView().tabItem { Label("Ajustes", systemImage: "slider.horizontal.3") }
            }
            .accentColor(tono.color)
            .tint(tono.color)
            .preferredColorScheme(apariencia.esquema)
            .environmentObject(agenda)
        }
    }
}
