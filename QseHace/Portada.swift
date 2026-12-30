import ImageIO
import SwiftUI

private let sesionDeImagenes: URLSession = {
    let c = URLSessionConfiguration.default
    c.urlCache = URLCache(memoryCapacity: 4 << 20, diskCapacity: 400 << 20)
    c.requestCachePolicy = .returnCacheDataElseLoad
    c.timeoutIntervalForRequest = 60
    return URLSession(configuration: c)
}()

/// Baja cada imagen una vez, la achica fuera del hilo principal y la recuerda: así la lista no se traba.
@MainActor
enum Imagenes {
    private static let memoria: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.totalCostLimit = 120 << 20
        return c
    }()
    private static var enCurso: [String: Task<UIImage, Error>] = [:]

    private static func clave(_ url: URL, _ lado: Int) -> String { "\(lado)|\(url.absoluteString)" }

    static func lista(_ url: URL, lado: Int) -> UIImage? { memoria.object(forKey: clave(url, lado) as NSString) }

    static func cargar(_ url: URL, lado: Int) async throws -> UIImage {
        if let imagen = lista(url, lado: lado) { return imagen }
        let clave = Self.clave(url, lado)
        if let tarea = enCurso[clave] { return try await tarea.value }
        // Tarea aparte: si la tarjeta sale de pantalla a mitad de camino, la descarga termina igual y queda lista al volver.
        let tarea = Task.detached(priority: .userInitiated) { try await bajar(url, lado: lado) }
        enCurso[clave] = tarea
        defer { enCurso[clave] = nil }
        let imagen = try await tarea.value
        memoria.setObject(imagen, forKey: clave as NSString, cost: Int(imagen.size.width * imagen.size.height) * 4)
        return imagen
    }

    private nonisolated static func bajar(_ url: URL, lado: Int) async throws -> UIImage {
        for espera in [1, 3] as [UInt64] {
            do { return try await intentar(URLRequest(url: url), lado: lado) } catch { try await Task.sleep(nanoseconds: espera * 1_000_000_000) }
        }
        return try await intentar(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData), lado: lado)
    }

    private nonisolated static func intentar(_ pedido: URLRequest, lado: Int) async throws -> UIImage {
        let (datos, _) = try await sesionDeImagenes.data(for: pedido)
        let opciones = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                        kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: lado] as CFDictionary
        guard let origen = CGImageSourceCreateWithData(datos as CFData, nil),
              let chica = CGImageSourceCreateThumbnailAtIndex(origen, 0, opciones) else { throw URLError(.cannotDecodeContentData) }
        return UIImage(cgImage: chica)
    }
}

/// Imagen de la actividad; si no hay o no carga, una portada según su tipo.
struct PortadaView: View {
    private static let enLista = 700
    let panorama: Panorama
    var icono: CGFloat = 56
    /// El afiche entero sobre su propia imagen difuminada, en vez de recortarlo.
    var completa = false
    /// Píxeles del lado mayor.
    var lado = PortadaView.enLista
    @State private var bajada: (url: URL, imagen: UIImage)?

    var body: some View {
        let imagen = panorama.imagen.flatMap { url in
            bajada?.url == url ? bajada?.imagen : Imagenes.lista(url, lado: lado) ?? Imagenes.lista(url, lado: Self.enLista)
        }
        // El color fija el tamaño y la imagen lo llena, sea afiche vertical o foto apaisada.
        Panorama.color(panorama.categoria)
            .overlay {
                if let imagen = imagen {
                    if completa {
                        ZStack {
                            Image(uiImage: imagen).resizable().scaledToFill().blur(radius: 24, opaque: true)
                                .overlay(Color.black.opacity(0.25))
                            Image(uiImage: imagen).resizable().scaledToFit()
                        }
                    } else {
                        Image(uiImage: imagen).resizable().scaledToFill()
                    }
                } else {
                    // También mientras carga: nunca queda un hueco gris.
                    LinearGradient(colors: [.clear, .black.opacity(0.35)], startPoint: .top, endPoint: .bottom)
                        .overlay(Image(systemName: panorama.icono).font(.system(size: icono)).foregroundColor(.white.opacity(0.85)))
                }
            }
            .clipped()
            // clipped() no recorta los toques: una imagen alta taparía los botones de abajo.
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .task(id: panorama.imagen) {
                guard let url = panorama.imagen, bajada?.url != url else { return }
                if Imagenes.lista(url, lado: lado) == nil {
                    // Al pasar rápido no se pide lo que ni se alcanza a ver: así lo visible no espera en la fila.
                    try? await Task.sleep(nanoseconds: 120_000_000)
                    guard !Task.isCancelled else { return }
                }
                if let lista = try? await Imagenes.cargar(url, lado: lado) { bajada = (url, lista) }
            }
    }
}
