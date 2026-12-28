import Foundation

@MainActor
final class Almacen: ObservableObject {
    /// Archivo que GitHub Actions renueva cada día.
    static let origen = URL(string: "https://raw.githubusercontent.com/Apolox28/QseHace/main/datos/eventos.json")!

    @Published private(set) var publicacion: Publicacion?
    @Published private(set) var aviso: String?

    private let copia = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("eventos.json")

    /// Lo último descargado o, en el primer uso, los datos incluidos en la app.
    private func leerLocales() async {
        let locales = [copia, Bundle.main.url(forResource: "eventos", withExtension: "json")].compactMap { $0 }
        publicacion = await Task.detached(priority: .userInitiated) {
            locales.compactMap { try? Publicacion.leer(Data(contentsOf: $0)) }.max { $0.generado < $1.generado }
        }.value
    }

    func actualizar() async {
        if publicacion == nil { await leerLocales() }
        do {
            let pedido = URLRequest(url: Self.origen, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 30)
            let (datos, respuesta) = try await URLSession.shared.data(for: pedido)
            guard (respuesta as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            let copia = copia
            let nueva = try await Task.detached(priority: .userInitiated) {
                let leida = try Publicacion.leer(datos)
                try? datos.write(to: copia, options: .atomic)
                return leida
            }.value
            if nueva.generado != publicacion?.generado { publicacion = nueva }
            aviso = nil
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch {
            aviso = "No se pudo actualizar. Desliza hacia abajo para reintentar."
        }
    }
}
