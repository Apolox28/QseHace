import XCTest
@testable import QseHace

final class FiltroTests: XCTestCase {
    private let ciudades = [Territorio.Grupo(nombre: "Gran Valparaíso", comunas: ["Valparaíso", "Viña del Mar"])]
    /// Domingo 27 de diciembre de 2026, 23:30 en Chile (ya es lunes en UTC).
    private let ahora = ISO8601DateFormatter().date(from: "2026-12-28T02:30:00Z")!

    private func p(_ id: String, _ inicio: String, _ fin: String? = nil, comuna: String = "Santiago",
                   gratis: Bool? = false, categoria: String = "Música", horas: [String] = [], lugar: String = "GAM",
                   agregado: Date? = nil) -> Panorama {
        Panorama(id: id, titulo: id, descripcion: "", inicio: inicio, fin: fin ?? inicio, horas: horas, lugar: lugar,
                 direccion: "", comuna: comuna, region: "Metropolitana", gratis: gratis, precio: nil,
                 categoria: categoria, imagen: nil, lat: nil, lon: nil, url: URL(string: "https://a.cl")!, fuente: "x", agregado: agregado)
    }

    private func ids(_ lista: [Panorama], _ cambiar: (inout Filtro) -> Void = { _ in }) -> [[String]] {
        var f = Filtro()
        cambiar(&f)
        return f.secciones(lista, ciudades: ciudades, ahora: ahora).map { $0.panoramas.map(\.id) }
    }

    func testHoyVaPrimeroYLoVencidoNoAparece() {
        let lista = [p("manana", "2026-12-28"), p("cine", "2026-12-27", categoria: "Cine"),
                     p("expo", "2026-11-01", "2027-01-30"), p("hoy", "2026-12-27"), p("ayer", "2026-12-26")]
        XCTAssertEqual(ids(lista), [["hoy", "expo", "cine"], ["manana"]])
    }

    func testTiposOcultosEnAjustes() {
        let musica = p("m", "2026-12-28")
        var f = Filtro()
        f.ocultas = [musica.categoria]
        let ahora = Dia.fecha("2026-12-27")!
        XCTAssertTrue(f.secciones([musica], ciudades: [], ahora: ahora).isEmpty)
        f.categorias = [musica.categoria]
        XCTAssertEqual(f.secciones([musica], ciudades: [], ahora: ahora).count, 1)
        XCTAssertEqual(Ajuste.lista("Cine|Otros"), ["Cine", "Otros"])
    }

    func testVariosTiposALaVez() {
        let lista = [p("m", "2026-12-28"), p("c", "2026-12-28", categoria: "Cine"), p("d", "2026-12-28", categoria: "Deportes")]
        XCTAssertEqual(ids(lista) { $0.categorias = ["Música", "Cine"] }, [["m", "c"]])
    }

    func testLugaresSeguidos() {
        let lista = [p("a", "2026-12-27"), p("z", "2026-12-27", lugar: "Insomnia"),
                     p("nuevo", "2027-01-20", comuna: "Valparaíso", lugar: "Insomnia", agregado: Dia.sumar(-1, a: ahora)),
                     p("antiguo", "2027-01-20", lugar: "Insomnia", agregado: Dia.sumar(-9, a: ahora))]
        XCTAssertEqual(ids(lista) { $0.seguidos = ["Insomnia"] }, [["z", "a"], ["antiguo", "nuevo"]])
        XCTAssertEqual(ids(lista) { $0.seguidos = ["Insomnia"]; $0.zona = .comuna("Santiago") }, [["z", "a"], ["antiguo", "nuevo"]])
        XCTAssertEqual(ids(lista) { $0.seguidos = ["Insomnia"]; $0.cuando = .hoy }, [["z", "a"]])
        XCTAssertEqual(Novedades.nuevas(lista, seguidos: ["Insomnia"], desde: Dia.sumar(-2, a: ahora)).mapValues { $0.map(\.id) },
                       ["Insomnia": ["nuevo"]])
        XCTAssertEqual(Ajuste.alternar("GAM", en: "GAM|Insomnia"), "Insomnia")
        XCTAssertEqual(Ajuste.alternar("GAM", en: ""), "GAM")
    }

    func testHistorialPartePorLoMasReciente() {
        let lista = [p("a", "2026-12-20"), p("b", "2026-12-26"), p("c", "2026-12-26", comuna: "Valparaíso")].map { (dia: $0.fin, panorama: $0) }
        XCTAssertEqual(HistorialView.agrupar(lista, zona: .todoChile, texto: "").map { $0.panoramas.map(\.id) }, [["b", "c"], ["a"]])
        XCTAssertEqual(HistorialView.agrupar(lista, zona: .comuna("Valparaíso"), texto: "").map { $0.panoramas.map(\.id) }, [["c"]])
    }

    func testRecordatoriosPersonalizados() {
        let g = Guardado(panorama: p("x", "2026-12-28", horas: ["20:00"]), dia: "2026-12-28")
        let avisos = g.avisos(ahora: Dia.fecha("2026-12-27")!, diaAntes: false, horasPrevias: 3)
        XCTAssertEqual(avisos.map { Dia.calendario.component(.hour, from: $0.fecha) }, [17])
    }

    func testLoQueYaTerminoHoyVaAlFinal() {
        // Son las 23:30: lo de las 20:00 ya pasó; lo de las 21:00 puede seguir y mañana no se ve afectado.
        let lista = [p("tarde", "2026-12-27", horas: ["15:00", "20:00"]), p("noche", "2026-12-27", horas: ["15:00", "21:00"]),
                     p("manana", "2026-12-28", horas: ["10:00"]), p("sin hora", "2026-12-27")]
        XCTAssertEqual(ids(lista), [["noche", "sin hora", "tarde"], ["manana"]])
        let hoy = Filtro().secciones(lista, ciudades: ciudades, ahora: ahora)[0]
        XCTAssertEqual(hoy.grupos.map(\.yaFue), [false, false, true])
        XCTAssertEqual(HistorialView.pasados(archivo: [lista[0], p("ayer", "2026-12-26")], vigentes: lista, ahora: ahora).map { $0.panorama.id }, ["tarde", "ayer"])
    }

    func testFuncionesDeLoMismoVanJuntas() {
        func f(_ id: String, _ titulo: String, _ dia: String, _ hora: String, categoria: String = "Teatro y danza", lugar: String = "GAM", festival: String? = nil) -> Panorama {
            Panorama(id: id, titulo: titulo, descripcion: "", inicio: dia, fin: dia, horas: [hora], lugar: lugar, direccion: "",
                     comuna: "Santiago", region: "Metropolitana", gratis: false, precio: nil, categoria: categoria, imagen: nil,
                     lat: nil, lon: nil, url: URL(string: "https://a.cl")!, fuente: "x", festival: festival)
        }
        let lista = [
            f("3", "Hermanas", "2026-12-29", "20:00"), f("1", "Hermanas", "2026-12-27", "19:00"), f("2", "HERMANAS", "2026-12-28", "20:00"),
            f("otra sala", "Hermanas", "2026-12-28", "20:00", lugar: "Teatro Mori"),
            f("c1", "Duna", "2026-12-28", "20:00", categoria: "Cine", lugar: "Cine Uno"), f("c2", "Dracula", "2026-12-28", "21:00", categoria: "Cine", lugar: "Cine Uno"), f("c3", "Duna", "2026-12-29", "21:00", categoria: "Cine", lugar: "Cine Uno"),
            f("k1", "Duna", "2026-12-28", "20:00", categoria: "Cine", lugar: "Cinemark Uno"), f("k2", "Duna", "2026-12-28", "21:00", categoria: "Cine", lugar: "Cinemark Dos"),
            f("t1", "Festival Teatro a Mil 2027: Lear", "2027-01-05", "20:00", festival: "Festival Teatro a Mil"), f("t2", "Festival Teatro a Mil 2027. Wuñelfe", "2027-01-06", "20:00", lugar: "Teatro Mori", festival: "Festival Teatro a Mil"),
        ]
        let grupos = Grupo.juntar(lista, por: .dia(desde: "2026-12-27"), ahora: ahora)
        XCTAssertEqual(grupos.map { $0.funciones.map(\.id) }, [["1", "2", "3"], ["otra sala"], ["c1", "c2"], ["c3"], ["k1", "k2"], ["t1"], ["t2"]])
        XCTAssertEqual(grupos[0].terminadas, ["1"])
        XCTAssertEqual(grupos[0].proxima.id, "2")
        XCTAssertEqual(grupos.map(\.nombre), ["Hermanas", "Hermanas", "Cine Uno", "Duna", "Duna", "Festival Teatro a Mil", "Festival Teatro a Mil"])
        XCTAssertEqual(grupos[2].textoFunciones, "2 películas")
        XCTAssertEqual(grupos[4].textoLugar, "En 2 cines")
        // Arriba va el festival completo, aunque se mire solo un día.
        var filtro = Filtro()
        filtro.cuando = .hoy
        let destacados = filtro.destacados(lista, ciudades: [], ahora: ahora)
        XCTAssertEqual(destacados.map { $0.funciones.map(\.id) }, [["t1", "t2"]])
        XCTAssertEqual(destacados[0].funciones.map(\.tituloEnFestival), ["Lear", "Wuñelfe"])
        // En la página del lugar se ven las películas, no una cartelera cerrada.
        XCTAssertEqual(Grupo.juntar(lista.filter { $0.lugar == "Cine Uno" }, por: .lugar(desde: "2026-12-27"), ahora: ahora).map(\.nombre), ["Duna", "Dracula", "Duna"])
    }

    func testFiltrosDeFecha() {
        let lista = [p("dom", "2026-12-27"), p("lun", "2026-12-28"), p("expo", "2026-12-01", "2026-12-28")]
        XCTAssertEqual(ids(lista) { $0.cuando = .hoy }, [["dom", "expo"]])
        XCTAssertEqual(ids(lista) { $0.cuando = .manana }, [["lun", "expo"]])
        XCTAssertEqual(ids(lista) { $0.cuando = .fecha(Dia.sumar(1, a: self.ahora)) }, [["lun", "expo"]])
        XCTAssertEqual(ids(lista) { $0.cuando = .finde }, [["dom", "expo"]])
    }

    func testFinDeSemana() {
        XCTAssertEqual(Dia.finde(desde: Dia.sumar(1, a: ahora)), "2027-01-01"..."2027-01-03") // lunes
        XCTAssertEqual(Dia.finde(desde: Dia.sumar(6, a: ahora)), "2027-01-02"..."2027-01-03") // sábado
        XCTAssertEqual(Dia.finde(desde: ahora), "2026-12-27"..."2026-12-27") // domingo
    }

    func testPrecioZonaYBusqueda() {
        let lista = [p("gratis", "2026-12-27", comuna: "Viña del Mar", gratis: true), p("pago", "2026-12-27"),
                     p("sin dato", "2026-12-27", gratis: nil)]
        XCTAssertEqual(ids(lista) { $0.precio = .gratis }, [["gratis"]])
        XCTAssertEqual(ids(lista) { $0.precio = .pago }, [["pago"]])
        XCTAssertEqual(ids(lista) { $0.zona = .ciudad("Gran Valparaíso") }, [["gratis"]])
        XCTAssertEqual(ids(lista) { $0.zona = .comuna("Santiago") }, [["pago", "sin dato"]])
        XCTAssertEqual(ids(lista) { $0.busqueda = "vina " }, [["gratis"]])
    }

    func testRecordatorios() {
        func avisos(_ horas: [String], _ dia: String = "2027-01-02") -> [String] {
            Guardado(panorama: p("a", dia, horas: horas), dia: dia).avisos(ahora: ahora)
                .map { ISO8601DateFormatter().string(from: $0.fecha) }
        }
        // En verano, Chile está a tres horas de UTC.
        XCTAssertEqual(avisos(["20:00"]), ["2027-01-01T22:00:00Z", "2027-01-02T21:00:00Z"])
        XCTAssertEqual(avisos([]), ["2027-01-01T22:00:00Z", "2027-01-02T12:00:00Z"])
        XCTAssertEqual(avisos(["15:00", "20:00"]), ["2027-01-01T22:00:00Z", "2027-01-02T12:00:00Z"])
        XCTAssertEqual(avisos(["23:45"], "2026-12-27"), [], "no se programan avisos en el pasado")
    }

    func testDatosIncluidosSeLeen() throws {
        let url = try XCTUnwrap(Bundle.main.url(forResource: "eventos", withExtension: "json"))
        XCTAssertFalse(try Publicacion.leer(Data(contentsOf: url)).eventos.isEmpty)
        XCTAssertEqual(Territorio.chile.regiones.count, 16)
    }
}
