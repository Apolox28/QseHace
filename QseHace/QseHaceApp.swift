import SwiftUI

@main
struct QseHaceApp: App {
    @StateObject private var agenda = Agenda()

    var body: some Scene {
        WindowGroup {
            TabView {
                ListaView().tabItem { Label("Panoramas", systemImage: "sparkles") }
                AgendaView().tabItem { Label("Mi agenda", systemImage: "calendar") }
                    .badge(agenda.guardados.count)
            }
            .environmentObject(agenda)
        }
    }
}
