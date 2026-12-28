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

    /// Uno el día anterior y otro el mismo día: unas horas antes, o a las 9:00
    /// si no se sabe la hora o hay varias funciones.
    func avisos(ahora: Date, diaAntes: Bool = true, horaAntes: Int = 19, horasPrevias: Int = 2) -> [Aviso] {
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
                mismoDia = alas(partes[0], partes[1]).addingTimeInterval(Double(-horasPrevias) * 3600)
                texto = "Es hoy a las \(panorama.horas[0])\(lugar)."
            }
        }
        let antes = Aviso(id: id + "-antes", fecha: Dia.sumar(-1, a: alas(horaAntes)), texto: "Es mañana\(lugar).")
        return ((diaAntes ? [antes] : []) + [Aviso(id: id + "-dia", fecha: mismoDia, texto: texto)]).filter { $0.fecha > ahora }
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
        await programar(nuevo)
        return true
    }

    /// Vuelve a programar todo cuando cambian los horarios en Ajustes.
    func reprogramar() async {
        for g in guardados {
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [g.id + "-antes", g.id + "-dia"])
            await programar(g)
        }
    }

    private func programar(_ guardado: Guardado) async {
        let ajustes = UserDefaults.standard
        let avisos = guardado.avisos(ahora: Date(), diaAntes: ajustes.object(forKey: Ajuste.avisoAntes) as? Bool ?? true,
                                     horaAntes: ajustes.object(forKey: Ajuste.horaAntes) as? Int ?? 19,
                                     horasPrevias: ajustes.object(forKey: Ajuste.horasPrevias) as? Int ?? 2)
        for aviso in avisos {
            let contenido = UNMutableNotificationContent()
            contenido.title = guardado.panorama.titulo
            contenido.body = aviso.texto
            contenido.sound = .default
            let cuando = Dia.calendario.dateComponents([.timeZone, .year, .month, .day, .hour, .minute], from: aviso.fecha)
            let disparo = UNCalendarNotificationTrigger(dateMatching: cuando, repeats: false)
            try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: aviso.id, content: contenido, trigger: disparo))
        }
    }

    func quitar(_ id: String) {
        guardados.removeAll { $0.id == id }
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id + "-antes", id + "-dia"])
    }

    var proximos: [Guardado] { guardados.filter { $0.dia >= Dia.clave(Date()) } }
    /// Lo que ya pasó queda en el historial.
    var pasados: [Guardado] { guardados.filter { $0.dia < Dia.clave(Date()) } }
}

struct AgendaView: View {
    @EnvironmentObject private var agenda: Agenda

    var body: some View {
        let proximos = agenda.proximos
        NavigationView {
            List {
                ForEach(proximos) { g in
                    NavigationLink { DetalleView(panorama: g.panorama) } label: {
                        HStack(spacing: 12) {
                            PortadaView(panorama: g.panorama, icono: 28)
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
                .onDelete { filas in filas.map { proximos[$0].id }.forEach(agenda.quitar) }
                if proximos.isEmpty {
                    Text("Aún no guardas nada. Entra a un panorama y toca \"Agregar a mi agenda\": te avisaremos el día anterior y el mismo día.")
                        .foregroundColor(.secondary)
                        .listRowSeparator(.hidden)
                }
            }
            .listStyle(.plain)
            .navigationTitle("Mi agenda")
        }
        .navigationViewStyle(.stack)
    }
}
