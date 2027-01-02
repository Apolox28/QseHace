import SwiftUI
import XCTest
@testable import QseHace

/// Dibuja cada pantalla con los datos incluidos y la guarda en /tmp/capturas, para revisarla sin tener un Mac.
@MainActor
final class CapturasTests: XCTestCase {
    private let carpeta = URL(fileURLWithPath: "/tmp/capturas")

    private func capturar<V: View>(_ nombre: String, _ vista: V, alto: CGFloat = 844, ancho: CGFloat = 390,
                                   oscuro: Bool = false, espera: TimeInterval = 6) async throws {
        let escena = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let ventana = UIWindow(windowScene: escena)
        ventana.frame = CGRect(x: 0, y: 0, width: ancho, height: alto)
        ventana.overrideUserInterfaceStyle = oscuro ? .dark : .light
        ventana.rootViewController = UIHostingController(rootView: vista)
        ventana.isHidden = false
        try await Task.sleep(nanoseconds: UInt64(espera * 1e9))
        let imagen = UIGraphicsImageRenderer(bounds: ventana.bounds).image { _ in
            ventana.drawHierarchy(in: ventana.bounds, afterScreenUpdates: true)
        }
        ventana.isHidden = true
        try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        try XCTUnwrap(imagen.pngData()).write(to: carpeta.appendingPathComponent(nombre + ".png"))
    }

    func testPantallas() async throws {
        let url = try XCTUnwrap(Bundle.main.url(forResource: "eventos", withExtension: "json"))
        let hoy = Dia.clave(Date())
        let eventos = try Publicacion.leer(Data(contentsOf: url)).eventos.filter { $0.fin >= hoy }
        try XCTSkipIf(eventos.isEmpty, "los datos incluidos ya vencieron")
        let agenda = Agenda()
        let almacen = Almacen()
        let previos = Set(agenda.guardados.map(\.id))

        let conMapa = eventos.first { $0.lat != nil && $0.imagen != nil && $0.descripcion.count > 200 } ?? eventos[0]
        let deInstagram = eventos.first { $0.url.host?.contains("instagram") == true && $0.inicio != $0.fin } ?? eventos[0]
        let conAfiche = eventos.first { $0.afiche == true && $0.url.host?.contains("instagram") == true } ?? eventos[0]
        let sinImagen = eventos.first { $0.imagen == nil } ?? eventos[0]
        func detalle(_ p: Panorama) -> some View {
            NavigationView { DetalleView(panorama: p) }.navigationViewStyle(.stack).environmentObject(agenda)
        }

        // Sin región guardada la lista abre la bienvenida. Al terminar se borra, para que 0-app la muestre de verdad.
        try await capturar("12-bienvenida", BienvenidaView { _ in }, espera: 2)
        UserDefaults.standard.set(try JSONEncoder().encode(Zona.region("Valparaíso")), forKey: "zona")
        defer { UserDefaults.standard.removeObject(forKey: "zona") }
        try await capturar("1-lista", ListaView().environmentObject(agenda).environmentObject(almacen), alto: 1500, espera: 10)
        try await capturar("2-lista-oscura", ListaView().environmentObject(agenda).environmentObject(almacen), oscuro: true)
        try await capturar("3-detalle", detalle(conMapa), alto: 1500, espera: 10)
        try await capturar("16-afiche", detalle(conAfiche), alto: 1300, espera: 10)
        try await capturar("4-detalle-instagram", detalle(deInstagram), alto: 1500, oscuro: true)
        try await capturar("5-detalle-pantalla-chica-letra-grande",
                           detalle(sinImagen).environment(\.sizeCategory, .accessibilityLarge), alto: 1600, ancho: 320)
        UserDefaults.standard.set("Insomnia Teatro Condell|GAM|Trotamundos|Cine Arte Viña del Mar", forKey: Ajuste.seguidos)
        defer { UserDefaults.standard.removeObject(forKey: Ajuste.seguidos) }
        try await capturar("17-lista-siguiendo", ListaView().environmentObject(agenda).environmentObject(almacen), alto: 1300, espera: 10)
        let festival = Filtro().destacados(eventos, ciudades: [], ahora: Date()).first { $0.nombre.contains("VAM") }
        let cartelera = Grupo.juntar(eventos, por: .dia(desde: hoy), ahora: Date()).first { $0.cartelera && $0.variosTitulos && ($0.nombre.contains("Insomnia") || $0.nombre.contains("Cine Arte")) }
        let funciones = Grupo.juntar(eventos, por: .completo, ahora: Date()).filter { !$0.variosTitulos && $0.lugares.count == 1 && $0.portada.imagen != nil }.max { $0.funciones.count < $1.funciones.count }
        for (nombre, grupo) in [("18-festival", festival), ("19-funciones", funciones), ("20-cartelera", cartelera)] {
            guard let grupo = grupo else { continue }
            try await capturar(nombre, NavigationView { GrupoView(grupo: grupo) }.navigationViewStyle(.stack).environmentObject(agenda), alto: 1300, espera: 8)
        }
        try await capturar("13-lugares", LugaresView().environmentObject(agenda).environmentObject(almacen))
        try await capturar("14-un-lugar", NavigationView { LugarView(lugar: "Trotamundos") }.navigationViewStyle(.stack)
            .environmentObject(agenda).environmentObject(almacen))
        try await capturar("15-historial", NavigationView { HistorialView(zona: .region("Metropolitana"), vigentes: eventos) }.navigationViewStyle(.stack)
            .environmentObject(agenda), espera: 10)
        try await capturar("6-agenda-vacia", AgendaView().environmentObject(agenda), espera: 2)

        // El permiso para avisar queda pendiente en el simulador: se guarda sin esperar la respuesta.
        for p in [conMapa, deInstagram, sinImagen] { Task { _ = await agenda.agregar(p, dia: max(p.inicio, hoy)) } }
        try await capturar("7-agenda", AgendaView().environmentObject(agenda))
        for g in agenda.guardados where !previos.contains(g.id) { agenda.quitar(g.id) }

        try await capturar("8-zona", ZonaView(zona: .constant(.ciudad("Gran Valparaíso")), espacios: ["GAM"]), espera: 2)
        try await capturar("10-ajustes", AjustesView().environmentObject(agenda).accentColor(Tono.azul.color).tint(Tono.azul.color), alto: 1500, espera: 2)
        UserDefaults.standard.set(true, forKey: Ajuste.compacta)
        try await capturar("11-lista-compacta", ListaView().environmentObject(agenda).environmentObject(almacen).accentColor(Tono.morado.color).tint(Tono.morado.color), espera: 8)
        UserDefaults.standard.removeObject(forKey: Ajuste.compacta)
        try await capturar("9-elegir-dia", ElegirDiaView(titulo: "Elegir día", boton: "Ver qué hay ese día", rango: Date()...Dia.sumar(730, a: Date()),
                                                        inicial: Dia.fecha("2027-02-28")) { _ in }, espera: 2)
    }
}
