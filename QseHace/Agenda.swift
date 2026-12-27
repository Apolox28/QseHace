import SwiftUI
import UserNotifications

/// Guarda el panorama entero: la lista descargada elimina lo que vence.
struct Guardado: Codable, Identifiable {
    let panorama: Panorama
    let dia: String
    var id: String { panorama.id }

    struct Aviso: Equatable {
        let id: String
        let fecha: Date
        let texto: String
    }

    /// Uno el día anterior a las 19:00 y otro el mismo día: dos horas antes, o a las 9:00
    /// si no se sabe la hora o hay varias funciones.
    func avisos(ahora: Date) -> [Aviso] {
        guard let fecha = Dia.fecha(dia) else { return [] }
        func alas(_ hora: Int, _ minuto: Int = 0) -> Date {
            Dia.calendario.date(bySettingHour: hora, minute: minuto, second: 0, of: fecha)!
        }
        let lugar = panorama.lugar.isEmpty ? "" : " en \(panorama.lugar)"
        var mismoDia = alas(9)
        var texto = "Es hoy\(lugar)."
        if panorama.horas.count == 1 {
            let partes = panorama.horas[0].split(separator: ":").compactMap { Int($0) }
            if partes.count == 2 {
                mismoDia = alas(partes[0], partes[1]).addingTimeInterval(-2 * 3600)
                texto = "Es hoy a las \(panorama.horas[0])\(lugar)."
            }
        }
        return [
            Aviso(id: id + "-antes", fecha: Dia.sumar(-1, a: alas(19)), texto: "Es mañana\(lugar)."),
            Aviso(id: id + "-dia", fecha: mismoDia, texto: texto),
        ].filter { $0.fecha > ahora }
    }
}

@MainActor
final class Agenda: ObservableObject {
    @Published private(set) var guardados: [Guardado] {
        didSet { UserDefaults.standard.set(try? JSONEncoder().encode(guardados), forKey: "agenda") }
    }

    init() {
        let datos = UserDefaults.standard.data(forKey: "agenda") ?? Data()
        guardados = (try? JSONDecoder().decode([Guardado].self, from: datos)) ?? []
    }

    /// Devuelve false si quedó guardado pero sin permiso para avisar.
    // shortcut: iOS admite 64 avisos pendientes (32 panoramas); si alguien guarda más, programar solo los próximos.
    func agregar(_ panorama: Panorama, dia: String) async -> Bool {
        let nuevo = Guardado(panorama: panorama, dia: dia)
        guardados = (guardados.filter { $0.id != nuevo.id } + [nuevo]).sorted { $0.dia < $1.dia }
        let centro = UNUserNotificationCenter.current()
        guard (try? await centro.requestAuthorization(options: [.alert, .sound])) == true else { return false }
        // Pudo quitarlo mientras respondía al permiso.
        guard guardados.contains(where: { $0.id == nuevo.id }) else { return true }
        for aviso in nuevo.avisos(ahora: Date()) {
            let contenido = UNMutableNotificationContent()
            contenido.title = panorama.titulo
            contenido.body = aviso.texto
            contenido.sound = .default
            let cuando = Dia.calendario.dateComponents([.timeZone, .year, .month, .day, .hour, .minute], from: aviso.fecha)
            let disparo = UNCalendarNotificationTrigger(dateMatching: cuando, repeats: false)
            try? await centro.add(UNNotificationRequest(identifier: aviso.id, content: contenido, trigger: disparo))
        }
        return true
    }

    func quitar(_ id: String) {
        guardados.removeAll { $0.id == id }
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id + "-antes", id + "-dia"])
    }

    func quitarPasados() {
        let hoy = Dia.clave(Date())
        if guardados.contains(where: { $0.dia < hoy }) { guardados.removeAll { $0.dia < hoy } }
    }
}

struct AgendaView: View {
    @EnvironmentObject private var agenda: Agenda

    var body: some View {
        NavigationView {
            List {
                ForEach(agenda.guardados) { g in
                    NavigationLink { DetalleView(panorama: g.panorama) } label: {
                        HStack(spacing: 12) {
                            PortadaView(panorama: g.panorama)
                                .frame(width: 72, height: 72)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            VStack(alignment: .leading, spacing: 3) {
                                Text(Dia.titulo(g.dia, ahora: Date()))
                                    .font(.subheadline.weight(.semibold)).foregroundColor(.accentColor)
                                Text(g.panorama.titulo).font(.headline).lineLimit(2)
                                Text(([g.panorama.lugar] + g.panorama.horas.prefix(1)).filter { !$0.isEmpty }.joined(separator: " · "))
                                    .font(.subheadline).foregroundColor(.secondary).lineLimit(1)
                            }
                        }
                    }
                }
                .onDelete { filas in filas.map { agenda.guardados[$0].id }.forEach(agenda.quitar) }
                if agenda.guardados.isEmpty {
                    Text("Aún no guardas nada. Entra a un panorama y toca \"Agregar a mi agenda\": te avisaremos el día anterior y el mismo día.")
                        .foregroundColor(.secondary)
                        .listRowSeparator(.hidden)
                }
            }
            .listStyle(.plain)
            .navigationTitle("Mi agenda")
        }
        .navigationViewStyle(.stack)
        .onAppear { agenda.quitarPasados() }
    }
}
