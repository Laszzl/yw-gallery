import SwiftUI

@main struct GalleryApp: App {
  @LocalState private var store = Store()
  @LocalState private var cloud = Cloud()
  var body: some Scene {
    #if os(macOS)
      Window("原味", id: "gallery") { root.frame(minWidth: 740, minHeight: 560) }
    #else
      WindowGroup { root }
    #endif
  }
  private var root: some View {
    Root().environment(store).environment(cloud).tint(.pink)
      .environment(\.locale, Locale(identifier: "zh_CN"))

  }
}

enum Page: Hashable { case home, recent, manage, settings, search }
struct Root: View {
  @Environment(Store.self) var store
  @LocalState private var page = Page.home
  @LocalState private var query = ""
  var body: some View {
    TabView(selection: $page) {
      Tab("资料库", systemImage: "square.grid.2x2.fill", value: Page.home) { LibraryPage() }
      Tab("最近记录", systemImage: "clock.fill", value: Page.recent) { Results(search: nil) }
      Tab("品类", systemImage: "square.stack.fill", value: Page.manage) { Management() }
      Tab("设置", systemImage: "gearshape.fill", value: Page.settings) { SettingsPage() }
      Tab(value: Page.search, role: .search) {
        Results(search: query).searchable(text: $query, prompt: "体育生、品类或 YW")
      }
    }
    .tabViewStyle(.sidebarAdaptable)
    .alert(
      "图库提示",
      isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })
    ) {
      Button("好") { store.error = nil }
    } message: {
      Text(store.error ?? "")
    }
  }
}

struct LibraryPage: View {
  @Environment(Store.self) var store
  @LocalState private var person: Person?
  var body: some View {
    NavigationStack {
      ScrollView {
        LazyVGrid(
          columns: [GridItem(.adaptive(minimum: 145, maximum: 240), spacing: 18)],
          alignment: .leading, spacing: 24
        ) {
          ForEach(store.library.people) { p in
            NavigationLink(value: p.id) {
              VStack(alignment: .leading, spacing: 6) {
                Cover(url: p.homePhotoUrl, ratio: 0.8)
                Text(p.name).font(.headline).lineLimit(1)
                Text("\(store.library.items.filter{$0.personId==p.id}.count) 条 YW").foregroundStyle(
                  .secondary
                ).font(.subheadline)
              }.contentShape(Rectangle())
            }.buttonStyle(.plain)
          }
        }.padding(20)
      }
      .overlay {
        if store.library.people.isEmpty {
          ContentUnavailableView {
            Label("原味", systemImage: "photo.stack.fill")
          } description: {
            Text("添加第一位体育生，或在设置里恢复图库。")
          } actions: {
            Button("添加体育生") { person = Person() }.buttonStyle(.glassProminent)
          }
        }
      }
      .navigationTitle("资料库")
      .navigationDestination(for: String.self) { Detail(id: $0) }
      .toolbar { Button("添加体育生", systemImage: "person.badge.plus") { person = Person() } }
      .sheet(item: $person) { PersonEditor(person: $0) }
    }
  }
}
struct Results: View {
  @Environment(Store.self) var store
  let search: String?
  @LocalState private var selected: Item?
  var body: some View {
    let lib = store.library
    let term = search ?? ""
    let people = lib.people.filter {
      !term.isEmpty && $0.name.localizedCaseInsensitiveContains(term)
    }
    let groups = lib.groups.filter { $0.name.localizedCaseInsensitiveContains(term) }
    let cats = lib.categories.filter { cat in
      cat.name.localizedCaseInsensitiveContains(term) || groups.contains { $0.id == cat.groupId }
    }
    let rows = lib.items.filter { item in
      term.isEmpty || item.label.localizedCaseInsensitiveContains(term)
        || people.contains { $0.id == item.personId } || cats.contains { $0.id == item.categoryId }
    }.sorted { ($0.date ?? "") > ($1.date ?? "") }
    NavigationStack {
      List {
        ForEach(people) { p in NavigationLink(p.name) { Detail(id: p.id) } }
        ForEach(rows) { row in
          Button {
            selected = row
          } label: {
            HStack {
              Cover(url: row.photoUrls?.first).frame(width: 54)
              VStack(alignment: .leading) {
                Text(row.label).font(.headline)
                Text(
                  (lib.people.first { $0.id == row.personId }?.name ?? "") + " · "
                    + (row.date ?? "")
                ).foregroundStyle(.secondary)
              }
            }
          }.buttonStyle(.plain)
        }
      }
      .overlay {
        if rows.isEmpty && people.isEmpty { ContentUnavailableView("暂无记录", systemImage: "tray") }
      }
      .navigationTitle(search == nil ? "最近记录" : "搜索")
      .sheet(item: $selected) { ItemEditor(item: $0) }
    }
  }
}
struct Detail: View {
  @Environment(Store.self) var store
  let id: String
  @LocalState private var editing = false
  @LocalState private var selected: Item?
  @LocalState private var preview: PreviewPhoto?
  var body: some View {
    let lib = store.library
    if let p = lib.people.first(where: { $0.id == id }) {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 22) {
          HStack(spacing: 16) {
            Cover(url: p.detailPhotoUrl ?? p.homePhotoUrl).frame(width: 88).clipShape(Circle())
            VStack(alignment: .leading) {
              Text(p.name).font(.title.bold())
              Button("编辑资料") { editing = true }.buttonStyle(.glass)
            }
          }
          if p.galleryEnabled == true, let photos = p.galleryPhotos, !photos.isEmpty {
            Text("画廊").font(.title2.bold())
            ScrollView(.horizontal) {
              LazyHStack {
                ForEach(photos.indices, id: \.self) { i in
                  Button {
                    preview = PreviewPhoto(url: photos[i])
                  } label: {
                    Cover(url: photos[i], ratio: 0.8).frame(width: 158)
                  }.buttonStyle(.plain).accessibilityLabel("查看照片")
                }
              }
            }
          }
          if !lib.items.contains(where: { $0.personId == id }) {
            ContentUnavailableView(
              "还没有 YW", systemImage: "square.stack", description: Text("先在品类中建立分类，再点右上角加号。"))
          }
          ForEach(lib.groupOrderByPerson?[id] ?? [], id: \.self) { gid in
            let cats = lib.categories.filter { $0.groupId == gid }
            if lib.items.contains(where: { row in
              row.personId == id && cats.contains { $0.id == row.categoryId }
            }) {
              Text(lib.groups.first { $0.id == gid }?.name ?? "").font(.title.bold())
              ForEach(lib.categoryOrderByPerson?[id]?[gid] ?? [], id: \.self) { cid in
                let rows = lib.rows(id, cid)
                if !rows.isEmpty {
                  ItemSection(person: id, category: cid, rows: rows, selected: $selected)
                }
              }
            }
          }
        }.padding(20)
      }
      .navigationTitle("个人图库")
      .toolbar {
        Button("添加 YW", systemImage: "plus") {
          selected = Item(personId: id, categoryId: lib.categories.first?.id ?? "")
        }
      }
      .sheet(isPresented: $editing) { PersonEditor(person: p) }
      .sheet(item: $selected) { ItemEditor(item: $0) }
      .sheet(item: $preview) { PhotoViewer(photo: $0) }
    } else {
      Text("该体育生已删除")
    }
  }
}
struct ItemSection: View {
  @Environment(Store.self) var store
  let person: String, category: String, rows: [Item]
  @Binding var selected: Item?
  var body: some View {
    let key = person + ":" + category
    let images = rows.filter { $0.photoUrls?.isEmpty == false }
    DisclosureGroup(
      isExpanded: Binding(
        get: { store.library.collapsedSubcategories?[key] != true },
        set: { open in store.change { $0.collapsedSubcategories?[key] = open ? nil : true } })
    ) {
      if !images.isEmpty {
        ScrollView(.horizontal) {
          LazyHStack(spacing: 16) {
            ForEach(images) { item in
              Button {
                selected = item
              } label: {
                VStack(alignment: .leading) {
                  ItemPhotos(photos: item.photoUrls ?? [])
                  caption(item)
                }.frame(width: 156)
              }.buttonStyle(.plain).contextMenu { ordering(item) }
            }
          }.padding(.vertical, 8)
        }
      }
      ForEach(rows.filter { $0.photoUrls?.isEmpty != false }) { item in
        Button {
          selected = item
        } label: {
          caption(item).frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 6)
            .contentShape(Rectangle())
        }.buttonStyle(.plain).contextMenu { ordering(item) }
      }
    } label: {
      Text(store.library.categories.first { $0.id == category }?.name ?? "").font(.headline)
    }
  }
  @ViewBuilder func ordering(_ item: Item) -> some View {
    Button("前移", systemImage: "arrow.left") { store.change { $0.move(item, by: -1) } }
    Button("后移", systemImage: "arrow.right") { store.change { $0.move(item, by: 1) } }
  }
  func caption(_ row: Item) -> some View {
    VStack(alignment: .leading) {
      Text("\(row.label) · \(row.quantity)\(row.unit)").font(.headline).lineLimit(2)
      Text(
        (row.date ?? "") + (row.isGift == true ? " 赠送" : "")
          + (row.isOwnedNow == false ? " 非现存" : "")
      ).font(.caption).foregroundStyle(.secondary)
    }
  }
}

struct ItemPhotos: View {
  let photos: [String]
  var body: some View {
    if photos.count < 2 {
      Cover(url: photos.first)
    } else {
      ScrollView(.horizontal) {
        LazyHStack(spacing: 0) {
          ForEach(photos.indices, id: \.self) { i in
            Cover(url: photos[i]).frame(width: 156)
              .overlay(alignment: .bottomTrailing) {
                Text("\(i+1)/\(photos.count)").font(.caption.bold()).padding(6).glassEffect()
                  .padding(6)
              }
          }
        }
      }.scrollIndicators(.hidden).scrollTargetBehavior(.paging).frame(width: 156, height: 156)
    }
  }
}
