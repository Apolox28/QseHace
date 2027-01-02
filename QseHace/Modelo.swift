import Foundation

struct Panorama: Codable, Identifiable, Hashable {
    let id: String
    let titulo: String
    let descripcion: String
    /// Días de Chile como AAAA-MM-DD: se comparan como texto, sin zonas horarias.
    let inicio: String
    let fin: String
    let horas: [String]
    let lugar: String
    let direccion: String
    let comuna: String?
    let region: String?
    /// nil cuando la fuente no informa si se paga.
    let gratis: Bool?
    let precio: Int?
    let categoria: String
    let imagen: URL?
    let lat: Double?
    let lon: Double?
    let url: URL
    let fuente: String
    /// Cuándo apareció por primera vez; nil si ya estaba al empezar a anotarlo.
    var agregado: Date?
    /// La imagen es un afiche que se lee bien: se muestra entero, sin recortar.
    var afiche: Bool?
    /// Nombre del festival del que es parte.
    var festival: String?
}

struct Publicacion: Codable {
    let generado: Date
    let eventos: [Panorama]
    /// Todos los lugares conocidos, también los que hoy no anuncian nada.
    var lugares: [String]?
    /// La foto de perfil de cada lugar.
    var logos: [String: URL]?

    /// Lo que representa a un lugar: su logo y, si falta o ya no se puede ver, una foto de lo que hace; un afiche, solo a falta de foto.
    func imagenes(_ lugar: String, suyos: [Panorama]) -> [URL] {
        [logos?[lugar] ?? logos?[Grupo.cadena(lugar)], suyos.first { $0.imagen != nil && $0.afiche != true }?.imagen, suyos.first { $0.imagen != nil }?.imagen].compactMap { $0 }
    }

    static func leer(_ datos: Data) throws -> Publicacion {
        let lector = JSONDecoder()
        lector.dateDecodingStrategy = .iso8601
        return try lector.decode(Publicacion.self, from: datos)
    }
}

struct Territorio: Decodable {
    struct Grupo: Decodable, Hashable {
        let nombre: String
        let comunas: [String]
    }
    let regiones: [Grupo]
    let ciudades: [Grupo]

    static let chile: Territorio = {
        let url = Bundle.main.url(forResource: "comunas", withExtension: "json")!
        return try! JSONDecoder().decode(Territorio.self, from: Data(contentsOf: url))
    }()
}

extension String {
    /// Sin distinguir tildes ni eñes: "vina" encuentra "Viña" en cualquier idioma del teléfono.
    func contiene(_ otro: String) -> Bool {
        range(of: otro, options: [.caseInsensitive, .diacriticInsensitive]) != nil
    }
}

enum Zona: Codable, Hashable {
    case todoChile
    case region(String)
    case ciudad(String)
    case comuna(String)
    case espacio(String)

    var nombre: String {
        switch self {
        case .todoChile: return "Todo Chile"
        case .region(let n), .ciudad(let n), .comuna(let n), .espacio(let n): return n
        }
    }

    func incluye(_ p: Panorama, ciudades: [Territorio.Grupo]) -> Bool {
        switch self {
        case .todoChile: return true
        case .region(let n): return p.region == n
        case .comuna(let n): return p.comuna == n
        case .espacio(let n): return p.lugar == n
        case .ciudad(let n):
            guard let comuna = p.comuna else { return false }
            return ciudades.first { $0.nombre == n }?.comunas.contains(comuna) ?? false
        }
    }
}

enum Precio: String, CaseIterable {
    case todo = "Todo", gratis = "Gratis", pago = "Pago"
}

enum Cuando: Hashable {
    case todos, hoy, manana, finde
    case fecha(Date)
}

enum Dia {
    static let calendario: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "America/Santiago")!
        c.locale = Locale(identifier: "es_CL")
        return c
    }()

    private static func formato(_ patron: String) -> DateFormatter {
        let f = DateFormatter()
        f.calendar = calendario
        f.timeZone = calendario.timeZone
        // en_US_POSIX fija los dígitos; es_CL, los nombres de los días.
        f.locale = Locale(identifier: patron == "yyyy-MM-dd" ? "en_US_POSIX" : "es_CL")
        // En septiembre un día parte a la 01:00 por el cambio de hora; estricto, no se podría leer.
        f.isLenient = true
        f.dateFormat = patron
        return f
    }
    private static let iso = formato("yyyy-MM-dd")
    private static let largo = formato("EEEE d 'de' MMMM")
    private static let corto = formato("d MMM")

    static func clave(_ fecha: Date) -> String { iso.string(from: fecha) }
    static func fecha(_ clave: String) -> Date? { iso.date(from: clave) }

    static func sumar(_ dias: Int, a fecha: Date) -> Date {
        calendario.date(byAdding: .day, value: dias, to: fecha)!
    }

    /// Viernes a domingo; si ya empezó, lo que queda de él.
    static func finde(desde ahora: Date) -> ClosedRange<String> {
        let dia = calendario.component(.weekday, from: ahora) // 1 = domingo, 6 = viernes
        let hastaDomingo = (8 - dia) % 7
        let hastaViernes = max(0, hastaDomingo - 2)
        return clave(sumar(hastaViernes, a: ahora))...clave(sumar(hastaDomingo, a: ahora))
    }

    static func titulo(_ clave: String, ahora: Date) -> String {
        guard let fecha = iso.date(from: clave) else { return clave }
        let nombre = largo.string(from: fecha)
        if clave == Dia.clave(ahora) { return "Hoy, \(nombre)" }
        if clave == Dia.clave(sumar(1, a: ahora)) { return "Mañana, \(nombre)" }
        if clave == Dia.clave(sumar(-1, a: ahora)) { return "Ayer, \(nombre)" }
        return nombre.prefix(1).uppercased() + nombre.dropFirst()
    }

    static func hora(_ fecha: Date) -> String {
        let c = calendario.dateComponents([.hour, .minute], from: fecha)
        return String(format: "%02d:%02d", c.hour!, c.minute!)
    }

    static func breve(_ clave: String) -> String {
        iso.date(from: clave).map { corto.string(from: $0) } ?? clave
    }
}

struct Filtro: Hashable {
    var zona = Zona.todoChile
    var precio = Precio.todo
    var cuando = Cuando.todos
    /// Vacío es todos los tipos.
    var categorias: Set<String> = []
    var busqueda = ""
    /// Tipos que el usuario apagó en Ajustes; elegir uno a mano lo muestra igual.
    var ocultas: Set<String> = []
    var seguidos: Set<String> = []

    struct Seccion: Identifiable {
        /// El día.
        let id: String
        let grupos: [Grupo]
        var panoramas: [Panorama] { grupos.flatMap(\.funciones) }
    }

    /// Una sección por día, partiendo por hoy. Lo que ya empezó y sigue vigente aparece hoy, y lo que hoy ya terminó va al final.
    func secciones(_ todos: [Panorama], ciudades: [Territorio.Grupo], ahora: Date) -> [Seccion] {
        let hoy = Dia.clave(ahora)
        let rango: ClosedRange<String>
        switch cuando {
        case .todos: rango = hoy..."9999-12-31"
        case .hoy: rango = hoy...hoy
        case .manana:
            let manana = Dia.clave(Dia.sumar(1, a: ahora))
            rango = manana...manana
        case .finde: rango = Dia.finde(desde: ahora)
        case .fecha(let f): rango = Dia.clave(f)...Dia.clave(f)
        }
        let visibles = todos.filter { p in
            p.fin >= rango.lowerBound && p.inicio <= rango.upperBound && pasa(p, ciudades: ciudades)
        }
        let grupos = Grupo.juntar(visibles, por: .dia(desde: rango.lowerBound), ahora: ahora, nuevosDesde: Dia.sumar(-3, a: ahora))
        return Dictionary(grouping: grupos) { max($0.proxima.inicio, rango.lowerBound) }
            .map { Seccion(id: $0.key, grupos: $0.value.sorted { orden($0) < orden($1) }) }
            .sorted { $0.id < $1.id }
    }

    /// Los festivales que vienen, aunque falten semanas: no dependen del día elegido.
    func destacados(_ todos: [Panorama], ciudades: [Territorio.Grupo], ahora: Date) -> [Grupo] {
        let hoy = Dia.clave(ahora)
        return Grupo.juntar(todos.filter { $0.festival != nil && $0.fin >= hoy && pasa($0, ciudades: ciudades) }, por: .completo, ahora: ahora)
            .filter { !$0.yaFue }
            .sorted { ($0.proxima.inicio, $0.nombre) < ($1.proxima.inicio, $1.nombre) }
    }

    /// Todo menos la fecha.
    private func pasa(_ p: Panorama, ciudades: [Territorio.Grupo]) -> Bool {
        guard zona.incluye(p, ciudades: ciudades) || seguidos.contains(p.lugar),
              categorias.isEmpty ? !ocultas.contains(p.categoria) : categorias.contains(p.categoria) else { return false }
        switch precio {
        case .todo: break
        case .gratis: if p.gratis != true { return false }
        case .pago: if p.gratis != false { return false }
        }
        let texto = busqueda.trimmingCharacters(in: .whitespaces)
        return texto.isEmpty || [p.titulo, p.lugar, p.comuna ?? "", p.descripcion, p.festival ?? ""]
            .contains { $0.contiene(texto) }
    }

    /// Primero lo de los lugares seguidos y lo que solo ocurre ese día, luego lo que dura más, después la cartelera de cine y al final lo que ya fue.
    private func orden(_ g: Grupo) -> (Int, String, String) {
        let p = g.proxima
        return (g.yaFue ? 3 : !g.lugares.isDisjoint(with: seguidos) ? -1 : p.categoria == "Cine" ? 2 : p.inicio == p.fin ? 0 : 1, p.horas.first ?? "99", g.nombre)
    }
}
