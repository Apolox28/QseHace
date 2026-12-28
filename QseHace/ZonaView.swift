import SwiftUI

struct ZonaView: View {
    @Binding var zona: Zona
    let espacios: [String]
    @State private var busqueda = ""
    @Environment(\.dismiss) private var cerrar

    private func coincide(_ nombre: String) -> Bool {
        busqueda.isEmpty || nombre.contiene(busqueda)
    }

    var body: some View {
        let chile = Territorio.chile
        NavigationView {
            List {
                if busqueda.isEmpty { opcion(.todoChile) }
                grupo("Regiones", chile.regiones.map { .region($0.nombre) })
                grupo("Ciudades", chile.ciudades.map { .ciudad($0.nombre) })
                ForEach(chile.regiones, id: \.self) { region in
                    grupo("Comunas de \(region.nombre)", region.comunas.map { .comuna($0) })
                }
                grupo("Espacios con actividades", espacios.map { .espacio($0) })
            }
            .searchable(text: $busqueda, placement: .navigationBarDrawer(displayMode: .always),
                        prompt: "Región, ciudad, comuna o espacio")
            .navigationTitle("¿Dónde?")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Cerrar") { cerrar() } }
        }
        .navigationViewStyle(.stack)
    }

    @ViewBuilder private func grupo(_ titulo: String, _ zonas: [Zona]) -> some View {
        let visibles = zonas.filter { coincide($0.nombre) }
        if !visibles.isEmpty {
            Section(titulo) { ForEach(visibles, id: \.self) { opcion($0) } }
        }
    }

    private func opcion(_ opcion: Zona) -> some View {
        Button {
            zona = opcion
            cerrar()
        } label: {
            HStack {
                Text(opcion.nombre).foregroundColor(.primary)
                Spacer()
                if opcion == zona { Image(systemName: "checkmark").foregroundColor(.accentColor) }
            }
        }
        .accessibilityAddTraits(opcion == zona ? .isSelected : [])
    }
}

/// Solo la primera vez que se abre la app.
struct BienvenidaView: View {
    let elegir: (Zona) -> Void

    var body: some View {
        NavigationView {
            List {
                Section {
                    ForEach(Territorio.chile.regiones, id: \.self) { region in
                        Button { elegir(.region(region.nombre)) } label: {
                            Text(region.nombre).foregroundColor(.primary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                } header: {
                    Text("Así verás lo que hay cerca de ti. Puedes cambiarla cuando quieras.")
                        .font(.subheadline).textCase(nil)
                }
            }
            .navigationTitle("Elige tu región")
            .toolbar { Button("Ver todo Chile") { elegir(.todoChile) } }
        }
        .navigationViewStyle(.stack)
    }
}
