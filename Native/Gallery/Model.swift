import Foundation

struct Problem: LocalizedError {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

let dayFormat: DateFormatter = {
  let f = DateFormatter()
  f.locale = Locale(identifier: "en_US_POSIX")
  f.dateFormat = "yyyy-MM-dd"
  return f
}()

struct Person: Codable, Identifiable {
  var id = UUID().uuidString, name = ""
  var homePhotoUrl: String?, detailPhotoUrl: String?
  var galleryEnabled: Bool? = false
  var galleryPhotos: [String]? = []
}
struct GroupRecord: Codable, Identifiable {
  var id = UUID().uuidString, name = ""
  var order: Double?
}
struct Category: Codable, Identifiable {
  var id = UUID().uuidString, name = ""
  var groupId: String
  var order: Double?
}
struct Item: Codable, Identifiable {
  var id = UUID().uuidString, personId = "", categoryId = "", label = "", quantity = 1, unit = "件"
  var date: String? = dayFormat.string(from: Date())
  var isGift: Bool? = false, isOwnedNow: Bool? = true
  var photoUrls: [String]? = []
  var order: Double? = 0
}
struct Library: Codable {
  var people = [Person](), groups = [GroupRecord](), categories = [Category](), items = [Item]()
  var collapsedSubcategories: [String: Bool]? = [:], collapsedSettingsGroups: [String: Bool]? = [:]
  var groupOrderByPerson: [String: [String]]? = [:]
  var categoryOrderByPerson: [String: [String: [String]]]? = [:]
  var summary: String { "\(people.count) 位体育生 · \(items.count) 条 YW" }
  func encoded() throws -> Data {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .withoutEscapingSlashes
    return try encoder.encode(self)
  }
  static func read(_ bytes: Data) throws -> Self {
    var value = try JSONDecoder().decode(Self.self, from: bytes)
    try value.normalize()
    return value
  }
  mutating func normalize() throws {
    func ids<T: Identifiable>(_ list: [T]) throws -> Set<String> where T.ID == String {
      let result = Set(list.map(\.id))
      guard result.count == list.count, !result.contains("") else { throw Problem("编号重复或为空。") }
      return result
    }
    let p = try ids(people)
    let g = try ids(groups)
    let c = try ids(categories)
    _ = try ids(items)
    guard categories.allSatisfy({ g.contains($0.groupId) }) else { throw Problem("小品类缺少对应大品类。") }
    for i in items.indices {
      let row = items[i]
      let date = row.date ?? dayFormat.string(from: Date())
      guard p.contains(row.personId), c.contains(row.categoryId), row.quantity > 0,
        let parsed = dayFormat.date(from: date), dayFormat.string(from: parsed) == date
      else { throw Problem("请检查「\(row.label)」的日期、数量或所属分类。") }
      items[i].date = date
      items[i].isGift = row.isGift ?? false
      items[i].isOwnedNow = row.isOwnedNow ?? true
      items[i].photoUrls = row.photoUrls ?? []
      items[i].order = row.order ?? 0
    }
    func ordered(_ old: [String]?, _ valid: [String]) -> [String] {
      var remaining = Set(valid)
      return ((old ?? []) + valid).filter { remaining.remove($0) != nil }
    }
    groupOrderByPerson = (groupOrderByPerson ?? [:]).filter { p.contains($0.key) }
    categoryOrderByPerson = (categoryOrderByPerson ?? [:]).filter { p.contains($0.key) }
    collapsedSettingsGroups = (collapsedSettingsGroups ?? [:]).filter { g.contains($0.key) }
    collapsedSubcategories = (collapsedSubcategories ?? [:]).filter { pair in
      p.contains { id in
        pair.key.hasPrefix(id + ":") && c.contains(String(pair.key.dropFirst(id.count + 1)))
      }
    }
    for i in people.indices {
      let person = people[i]
      people[i].galleryEnabled = person.galleryEnabled ?? false
      people[i].galleryPhotos = person.galleryPhotos ?? []
      let id = person.id
      let previous = categoryOrderByPerson?[id]
      let order = ordered(groupOrderByPerson?[id], groups.map(\.id))
      groupOrderByPerson?[id] = order
      var mapping = [String: [String]]()
      for group in groups {
        mapping[group.id] = ordered(
          previous?[group.id], categories.filter { $0.groupId == group.id }.map(\.id))
      }
      categoryOrderByPerson?[id] = mapping
    }
  }
  func rows(_ person: String, _ category: String) -> [Item] {
    items.filter { $0.personId == person && $0.categoryId == category }.sorted {
      if $0.date != $1.date { return ($0.date ?? "") > ($1.date ?? "") }
      if $0.order != $1.order { return ($0.order ?? 0) < ($1.order ?? 0) }
      return $0.label.localizedStandardCompare($1.label) == .orderedAscending
    }
  }
}

extension Library {
  mutating func move(_ item: Item, by offset: Int) {
    var scope = rows(item.personId, item.categoryId).filter {
      $0.date == item.date && $0.photoUrls?.isEmpty == item.photoUrls?.isEmpty
    }
    guard let i = scope.firstIndex(where: { $0.id == item.id }), scope.indices.contains(i + offset)
    else { return }
    scope.swapAt(i, i + offset)
    let ranks = Dictionary(uniqueKeysWithValues: scope.enumerated().map { ($1.id, Double($0)) })
    for index in items.indices {
      if let rank = ranks[items[index].id] { items[index].order = rank }
    }
  }
}
