import ImageIO
import SwiftUI

/// Baja cada imagen una vez, la achica fuera del hilo principal y la recuerda: así la lista no se traba.
enum Imagenes {
    static let memoria: NSCache<NSURL, UIImage> = {
        let c = NSCache<NSURL, UIImage>()
        c.totalCostLimit = 80 << 20
        return c
    }()

    private static let sesion: URLSession = {
        let c = URLSessionConfiguration.default
        c.urlCache = URLCache(memoryCapacity: 4 << 20, diskCapacity: 200 << 20)
        c.requestCachePolicy = .returnCacheDataElseLoad
        c.timeoutIntervalForRequest = 20
        return URLSession(configuration: c)
    }()

    static func cargar(_ url: URL) async throws -> UIImage {
        let (datos, _) = try await sesion.data(from: url)
        let opciones = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                        kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: 1100] as CFDictionary
        guard let origen = CGImageSourceCreateWithData(datos as CFData, nil),
              let chica = CGImageSourceCreateThumbnailAtIndex(origen, 0, opciones) else { throw URLError(.cannotDecodeContentData) }
        let imagen = UIImage(cgImage: chica)
        memoria.setObject(imagen, forKey: url as NSURL, cost: chica.bytesPerRow * chica.height)
        return imagen
    }
}

/// Imagen de la actividad; si no hay o no carga, una portada según su tipo.
struct PortadaView: View {
    let panorama: Panorama
    var icono: CGFloat = 56
    /// El afiche entero sobre su propia imagen difuminada, en vez de recortarlo.
    var completa = false
    @State private var bajada: UIImage?
    @State private var fallo = false

    var body: some View {
        let imagen = bajada ?? panorama.imagen.flatMap { Imagenes.memoria.object(forKey: $0 as NSURL) }
        // El color fija el tamaño y la imagen lo llena, sea afiche vertical o foto apaisada.
        Color(.secondarySystemFill)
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
                } else if panorama.imagen == nil || fallo {
                    ZStack {
                        Color.accentColor
                        Image(systemName: panorama.icono).font(.system(size: icono)).foregroundColor(.white)
                    }
                }
            }
            .clipped()
            // clipped() no recorta los toques: una imagen alta taparía los botones de abajo.
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .task(id: panorama.imagen) {
                guard imagen == nil, let url = panorama.imagen else { return }
                do { bajada = try await Imagenes.cargar(url) } catch { fallo = !Task.isCancelled }
            }
    }
}
