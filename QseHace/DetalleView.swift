import MapKit
import SwiftUI

struct DetalleView: View {
    let panorama: Panorama
    @EnvironmentObject private var agenda: Agenda
    @Environment(\.openURL) private var abrir
    @State private var punto: Punto?
    @State private var eligiendoDia = false
    @State private var sinPermiso = false

    private struct Punto: Identifiable {
        let id = 0
        let coordenada: CLLocationCoordinate2D
    }

    private var yaPaso: Bool { panorama.termino(Date()) }
    private var guardado: Guardado? { agenda.guardados.first { $0.id == panorama.id } }
    private var donde: String { panorama.direccion.isEmpty ? panorama.lugar : panorama.direccion }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                PortadaView(panorama: panorama, completa: panorama.afiche == true, lado: 1100)
                    .frame(height: panorama.afiche == true ? 480 : 260)
                VStack(alignment: .leading, spacing: 20) {
                    datos
                    acciones
                    VStack(alignment: .leading, spacing: 8) {
                        Text("De qué trata").font(.title3.bold())
                        Text(panorama.descripcion).textSelection(.enabled)
                    }
                    if !donde.isEmpty { ubicacion }
                    Text("Fuente: \(deInstagram ? "Instagram" : panorama.fuente). Confirma fecha y precio antes de ir.")
                        .font(.footnote).foregroundColor(.secondary)
                }
                .padding(.horizontal)
            }
            .padding(.bottom, 32)
        }
        .navigationBarTitleDisplayMode(.inline)
        .task { await ubicar() }
        .sheet(isPresented: $eligiendoDia) {
            ElegirDiaView(rango: panorama.diasPorVenir) { dia in agendar(dia) }
        }
        .alert("Guardado sin recordatorio", isPresented: $sinPermiso) {
            Button("Abrir Ajustes") { abrir(URL(string: UIApplication.openSettingsURLString)!) }
            Button("Ahora no", role: .cancel) {}
        } message: {
            Text("Está en tu agenda, pero las notificaciones de QseHace están desactivadas.")
        }
    }

    private var datos: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(panorama.titulo).font(.title2.bold())
            Label(fechas, systemImage: "calendar")
            if !panorama.horas.isEmpty {
                Label(panorama.horas.joined(separator: ", "), systemImage: "clock")
            }
            Label(panorama.textoPrecio.map { $0 == "Pago" ? "Entrada pagada" : $0 } ?? "Entrada: consulta en su página", systemImage: "ticket")
                .foregroundColor(panorama.gratis == true ? .gratis : .primary)
            if !panorama.lugar.isEmpty {
                HStack {
                    Label(panorama.lugar, systemImage: "building.2")
                    Spacer()
                    SeguirBoton(lugar: panorama.lugar).buttonStyle(.bordered)
                }
            }
        }
    }

    private var acciones: some View {
        VStack(spacing: 10) {
            Link(destination: panorama.url) {
                Label(enlace.texto, systemImage: enlace.icono)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)

            if guardado != nil || !yaPaso {
                Button {
                    if guardado != nil {
                        agenda.quitar(panorama.id)
                    } else if panorama.inicio == panorama.fin {
                        agendar(panorama.inicio)
                    } else {
                        eligiendoDia = true
                    }
                } label: {
                    Label(guardado.map { "En tu agenda el \(Dia.breve($0.dia)). Quitar" } ?? "Agregar a mi agenda y recordarme",
                          systemImage: guardado == nil ? "bell.badge" : "checkmark.circle.fill")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            }
        }
        .controlSize(.large)
    }

    private var ubicacion: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Dónde es").font(.title3.bold())
            Text(donde).foregroundColor(.secondary)
            if let punto = punto {
                Map(coordinateRegion: .constant(MKCoordinateRegion(center: punto.coordenada, latitudinalMeters: 900,
                                                                   longitudinalMeters: 900)),
                    interactionModes: [], annotationItems: [punto]) { MapMarker(coordinate: $0.coordenada, tint: .accentColor) }
                    .frame(height: 200)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                    .accessibilityLabel("Mapa de \(donde)")
            }
            Button(action: comoLlegar) {
                Label("Cómo llegar", systemImage: "arrow.triangle.turn.up.right.diamond.fill").frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
        }
    }

    private var deInstagram: Bool { panorama.url.host?.hasSuffix("instagram.com") == true }

    private var enlace: (texto: String, icono: String) {
        if deInstagram { return ("Ver en Instagram", "safari") }
        return panorama.gratis == false && !yaPaso ? ("Comprar entradas", "ticket") : ("Más información", "safari")
    }

    private var fechas: String {
        let inicio = Dia.titulo(panorama.inicio, ahora: Date())
        return panorama.inicio == panorama.fin ? inicio : "\(inicio) al \(Dia.breve(panorama.fin))"
    }

    private func agendar(_ dia: String) {
        Task { sinPermiso = await !agenda.agregar(panorama, dia: dia) }
    }

    /// Usa las coordenadas de la fuente; si no las trae, busca la dirección.
    private func ubicar() async {
        guard punto == nil else { return }
        if let lat = panorama.lat, let lon = panorama.lon {
            punto = Punto(coordenada: CLLocationCoordinate2D(latitude: lat, longitude: lon))
        } else if !donde.isEmpty,
                  let lugar = try? await CLGeocoder().geocodeAddressString(donde + ", Chile").first?.location {
            punto = Punto(coordenada: lugar.coordinate)
        }
    }

    /// Abre Mapas de Apple con la ruta desde la ubicación actual.
    private func comoLlegar() {
        if let punto = punto {
            let destino = MKMapItem(placemark: MKPlacemark(coordinate: punto.coordenada))
            destino.name = panorama.lugar.isEmpty ? panorama.titulo : panorama.lugar
            destino.openInMaps(launchOptions: [MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeDefault])
        } else {
            var enlace = URLComponents(string: "https://maps.apple.com/")!
            enlace.queryItems = [URLQueryItem(name: "daddr", value: donde + ", Chile")]
            abrir(enlace.url!)
        }
    }
}

extension Panorama {
    var diasPorVenir: ClosedRange<Date> {
        let desde = max(Dia.fecha(inicio) ?? Date(), Date())
        return desde...max(Dia.fecha(fin) ?? desde, desde)
    }
}

/// Un calendario para elegir un día.
struct ElegirDiaView: View {
    var titulo = "¿Qué día vas?"
    var boton = "Agregar a mi agenda"
    let rango: ClosedRange<Date>
    var inicial: Date?
    let alElegir: (String) -> Void
    @State private var dia = Date()
    @Environment(\.dismiss) private var cerrar

    var body: some View {
        NavigationView {
            VStack {
                DatePicker("Día", selection: $dia, in: rango, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                    .enChile()
                Button {
                    alElegir(Dia.clave(dia))
                    cerrar()
                } label: {
                    Text(boton).frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                Spacer()
            }
            .padding()
            .navigationTitle(titulo)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Cancelar") { cerrar() } }
        }
        .navigationViewStyle(.stack)
        .onAppear { dia = inicial ?? rango.lowerBound }
    }
}
