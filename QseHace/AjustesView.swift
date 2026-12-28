import SwiftUI

/// Nombres de lo que el usuario puede personalizar; se guarda en el teléfono.
enum Ajuste {
    static let color = "color", apariencia = "apariencia", compacta = "compacta"
    static let alAbrir = "alAbrir", soloGratis = "soloGratis", ocultas = "ocultas"
    static let avisoAntes = "avisoAntes", horaAntes = "horaAntes", horasPrevias = "horasPrevias"
    static let seguidos = "seguidos"

    static let categorias = ["Música", "Teatro y danza", "Cine", "Festivales", "Arte y museos",
                             "Talleres y charlas", "Familia", "Deportes", "Otros"]

    static func lista(_ guardado: String) -> Set<String> {
        Set(guardado.split(separator: "|").map(String.init))
    }

    static func alternar(_ valor: String, en guardado: String) -> String {
        lista(guardado).symmetricDifference([valor]).sorted().joined(separator: "|")
    }

    static var seguidosGuardados: Set<String> { lista(UserDefaults.standard.string(forKey: seguidos) ?? "") }
}

/// Tonos medios: el texto blanco encima y el tono sobre negro se leen bien los dos.
enum Tono: String, CaseIterable {
    case rojo = "Rojo", azul = "Azul", verde = "Verde", morado = "Morado", naranjo = "Naranjo", rosado = "Rosado"

    var color: Color {
        switch self {
        case .rojo: return Color("AccentColor")
        case .azul: return Color(red: 0.12, green: 0.44, blue: 0.85)
        case .verde: return Color(red: 0.13, green: 0.51, blue: 0.30)
        case .morado: return Color(red: 0.52, green: 0.33, blue: 0.80)
        case .naranjo: return Color(red: 0.76, green: 0.34, blue: 0.05)
        case .rosado: return Color(red: 0.82, green: 0.20, blue: 0.45)
        }
    }
}

enum Apariencia: String, CaseIterable {
    case automatica = "Automática", clara = "Clara", oscura = "Oscura"

    var esquema: ColorScheme? {
        switch self {
        case .automatica: return nil
        case .clara: return .light
        case .oscura: return .dark
        }
    }
}

enum AlAbrir: String, CaseIterable {
    case todos = "Todos los días", hoy = "Solo hoy", finde = "Fin de semana"

    var cuando: Cuando {
        switch self {
        case .todos: return .todos
        case .hoy: return .hoy
        case .finde: return .finde
        }
    }
}

struct AjustesView: View {
    @EnvironmentObject private var agenda: Agenda
    @AppStorage(Ajuste.color) private var tono = Tono.rojo
    @AppStorage(Ajuste.apariencia) private var apariencia = Apariencia.automatica
    @AppStorage(Ajuste.compacta) private var compacta = false
    @AppStorage(Ajuste.alAbrir) private var alAbrir = AlAbrir.todos
    @AppStorage(Ajuste.soloGratis) private var soloGratis = false
    @AppStorage(Ajuste.ocultas) private var ocultas = ""
    @AppStorage(Ajuste.avisoAntes) private var avisoAntes = true
    @AppStorage(Ajuste.horaAntes) private var horaAntes = 19
    @AppStorage(Ajuste.horasPrevias) private var horasPrevias = 2

    var body: some View {
        NavigationView {
            Form {
                Section("Color") {
                    HStack {
                        ForEach(Tono.allCases, id: \.self) { opcion in
                            Button { tono = opcion } label: {
                                Circle().fill(opcion.color).frame(width: 34, height: 34)
                                    .overlay(Image(systemName: "checkmark").font(.headline).foregroundColor(.white)
                                        .opacity(opcion == tono ? 1 : 0))
                                    .frame(maxWidth: .infinity, minHeight: 44)
                                    .contentShape(Rectangle())
                            }
                            .accessibilityLabel(opcion.rawValue)
                            .accessibilityAddTraits(opcion == tono ? .isSelected : [])
                        }
                    }
                    .buttonStyle(.plain)
                }
                Section("Aspecto") {
                    Picker("Apariencia", selection: $apariencia) {
                        ForEach(Apariencia.allCases, id: \.self) { Text($0.rawValue) }
                    }
                    .pickerStyle(.segmented)
                    Toggle("Lista compacta", isOn: $compacta)
                }
                Section {
                    Picker("Mostrar", selection: $alAbrir) {
                        ForEach(AlAbrir.allCases, id: \.self) { Text($0.rawValue) }
                    }
                    .pickerStyle(.segmented)
                    Toggle("Solo gratis", isOn: $soloGratis)
                } header: {
                    Text("Al abrir la app")
                } footer: {
                    Text("Se aplica la próxima vez que abras QseHace.")
                }
                Section {
                    ForEach(Ajuste.categorias, id: \.self) { categoria in
                        Toggle(categoria, isOn: Binding(
                            get: { !Ajuste.lista(ocultas).contains(categoria) },
                            set: { _ in ocultas = Ajuste.alternar(categoria, en: ocultas) }))
                    }
                } header: {
                    Text("Qué me interesa")
                } footer: {
                    Text("Lo que apagues no aparece en la lista.")
                }
                Section("Recordatorios") {
                    Toggle("Avisar el día anterior", isOn: $avisoAntes)
                    if avisoAntes {
                        Picker("Hora del aviso", selection: $horaAntes) {
                            ForEach(8...22, id: \.self) { Text("\($0):00") }
                        }
                        .pickerStyle(.menu)
                    }
                    Picker("El mismo día", selection: $horasPrevias) {
                        ForEach([1, 2, 3, 5], id: \.self) { Text($0 == 1 ? "1 hora antes" : "\($0) horas antes") }
                    }
                    .pickerStyle(.menu)
                }
            }
            .navigationTitle("Ajustes")
        }
        .navigationViewStyle(.stack)
        // Lo que ya está en la agenda también cambia de hora.
        .onChange(of: [avisoAntes ? horaAntes : -1, horasPrevias]) { _ in Task { await agenda.reprogramar() } }
    }
}
