import SwiftUI

/// Lo que ya pasó: lo de la zona elegida, lo de todo Chile o lo que el usuario guardó en su agenda.
struct HistorialView: View {
    let zona: Zona
    @StateObject private var almacen = Almacen("historial")
    @EnvironmentObject private var agenda: Agenda
    @State private var cuales = Cuales.zona
    @State private var busqueda = ""
    @State private var secciones: [Filtro.Seccion]?

    private enum Cuales: String { case zona, chile, agenda }

    private struct Pedido: Hashable {
        let cuales: Cuales
        let busqueda: String
        let generado: Date?
        let guardados: Int
    }

    private var pedido: Pedido {
        Pedido(cuales: cuales, busqueda: busqueda, generado: almacen.publicacion?.generado, guardados: agenda.pasados.count)
    }

    private func calcular() async {
        let texto = busqueda.trimmingCharacters(in: .whitespaces)
        if !texto.isEmpty { try? await Task.sleep(nanoseconds: 200_000_000) }
        guard !Task.isCancelled, cuales == .agenda || almacen.publicacion != nil else { return }
        let lista: [(dia: String, panorama: Panorama)] = cuales == .agenda ? agenda.pasados.map { ($0.dia, $0.panorama) }
            : (almacen.publicacion?.eventos ?? []).map { ($0.fin, $0) }
        let zona = cuales == .zona ? zona : .todoChile
        let nuevas = await Task.detached(priority: .userInitiated) {
            Self.agrupar(lista, zona: zona, texto: texto)
        }.value
        if !Task.isCancelled { secciones = nuevas }
    }

    /// Una sección por día, partiendo por lo más reciente.
    nonisolated static func agrupar(_ lista: [(dia: String, panorama: Panorama)], zona: Zona, texto: String) -> [Filtro.Seccion] {
        let visibles = lista.filter { _, p in
            zona.incluye(p, ciudades: Territorio.chile.ciudades)
                && (texto.isEmpty || [p.titulo, p.lugar, p.comuna ?? ""].contains { $0.contiene(texto) })
        }
        return Dictionary(grouping: visibles) { $0.dia }
            .map { dia, lista in Filtro.Seccion(id: dia, panoramas: lista.map { $0.panorama }) }
            .sorted { $0.id > $1.id }
    }

    var body: some View {
        List {
            Picker("Mostrar", selection: $cuales) {
                Text(zona == .todoChile ? "Todo Chile" : zona.nombre).tag(Cuales.zona)
                if zona != .todoChile { Text("Todo Chile").tag(Cuales.chile) }
                Text("Mi agenda").tag(Cuales.agenda)
            }
            .pickerStyle(.segmented)
            .filaLimpia()
            if cuales != .agenda, let aviso = almacen.aviso {
                Label(aviso, systemImage: "wifi.slash").font(.footnote).foregroundColor(.secondary).filaLimpia()
            }
            ForEach(secciones ?? []) { seccion in
                Section {
                    ForEach(seccion.panoramas) { p in
                        TarjetaView(panorama: p, compacta: true)
                            .background(NavigationLink("") { DetalleView(panorama: p) }.opacity(0))
                            .filaLimpia()
                    }
                } header: {
                    Text(Dia.titulo(seccion.id, ahora: Date()))
                        .font(.title3.bold()).foregroundColor(.primary).textCase(nil)
                }
            }
            if secciones == nil, almacen.aviso == nil {
                ProgressView("Cargando historial").frame(maxWidth: .infinity, minHeight: 240).filaLimpia()
            } else if secciones?.isEmpty == true {
                Text(cuales == .agenda ? "Aquí quedará lo que guardes en tu agenda, cuando pase su fecha."
                     : "No hay panoramas pasados que mostrar.")
                    .foregroundColor(.secondary).filaLimpia()
            }
        }
        .listStyle(.plain)
        .navigationTitle("Historial")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $busqueda, prompt: "Actividad, lugar o comuna")
        .refreshable { await almacen.actualizar() }
        .task { await almacen.actualizar() }
        .task(id: pedido) { await calcular() }
    }
}
