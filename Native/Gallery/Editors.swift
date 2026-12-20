import SwiftUI

extension Binding {
  func fallback<T>(_ value: T) -> Binding<T> where Value == T? {
    Binding<T>(get: { wrappedValue ?? value }, set: { wrappedValue = $0 })
  }
}
struct Editor<Content: View>: View {
  @Environment(Store.self) var store
  @Environment(\.dismiss) var dismiss
  let title: String, valid: Bool, exists: Bool, warning: String
  let save: (inout Library) -> Void, remove: (inout Library) -> Void
  @ViewBuilder let content: () -> Content
  @LocalState private var deleting = false
  var body: some View {
    NavigationStack {
      Form {
        content()
        if exists { Button("删除", role: .destructive) { deleting = true } }
      }.formStyle(.grouped).navigationTitle(title)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
          ToolbarItem(placement: .confirmationAction) {
            Button("保存") { if store.change(save) { dismiss() } }.disabled(!valid)
          }
        }
        .alert(warning, isPresented: $deleting) {
          Button("删除", role: .destructive) { if store.change(remove) { dismiss() } }
          Button("取消", role: .cancel) {}
        }
        .alert(
          "保存失败",
          isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })
        ) {
          Button("好") { store.error = nil }
        } message: {
          Text(store.error ?? "")
        }
    }.presentationSizing(.page)
  }
}
struct PersonEditor: View {
  @Environment(Store.self) var store
  @LocalState var person: Person
  func photo(_ field: WritableKeyPath<Person, String?>) -> Binding<[String]> {
    Binding(
      get: { person[keyPath: field].map { [$0] } ?? [] }, set: { person[keyPath: field] = $0.first }
    )
  }
  var body: some View {
    let exists = store.library.people.contains { $0.id == person.id }
    Editor(
      title: exists ? "编辑体育生" : "添加体育生",
      valid: !person.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, exists: exists,
      warning: "删除这位体育生及其所有 YW 和照片？",
      save: { lib in
        if let i = lib.people.firstIndex(where: { $0.id == person.id }) {
          lib.people[i] = person
        } else {
          lib.people.append(person)
        }
      },
      remove: { lib in
        lib.people.removeAll { $0.id == person.id }
        lib.items.removeAll { $0.personId == person.id }
      }
    ) {
      TextField("姓名", text: $person.name)
      PhotoField(title: "主页封面", ratio: 0.8, single: true, urls: photo(\.homePhotoUrl))
      PhotoField(title: "个人头像", single: true, urls: photo(\.detailPhotoUrl))
      Toggle("显示画廊", isOn: $person.galleryEnabled.fallback(false))
      PhotoField(title: "画廊", ratio: 0.8, urls: $person.galleryPhotos.fallback([]))
    }
  }
}
struct ItemEditor: View {
  @Environment(Store.self) var store
  @LocalState var item: Item
  @LocalState private var group = ""
  var body: some View {
    let lib = store.library
    let exists = lib.items.contains { $0.id == item.id }
    let cats = lib.categories.filter { $0.groupId == group }
    let valid =
      cats.contains { $0.id == item.categoryId }
      && !item.label.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && item.quantity > 0
    Editor(
      title: exists ? "编辑 YW" : "添加 YW", valid: valid, exists: exists, warning: "删除这条 YW 和所有附图？",
      save: { db in
        if let i = db.items.firstIndex(where: { $0.id == item.id }) {
          db.items[i] = item
        } else {
          db.items.append(item)
        }
      }, remove: { $0.items.removeAll { $0.id == item.id } }
    ) {
      if lib.categories.isEmpty { Text("请先在「品类」添加大品类和小品类。") }
      Section("归属") {
        Picker("体育生", selection: $item.personId) {
          ForEach(lib.people) { Text($0.name).tag($0.id) }
        }
        Picker(
          "大品类",
          selection: Binding(
            get: { group },
            set: { next in
              group = next
              item.categoryId = lib.categories.first { $0.groupId == next }?.id ?? ""
            })
        ) { ForEach(lib.groups) { Text($0.name).tag($0.id) } }
        Picker("小品类", selection: $item.categoryId) { ForEach(cats) { Text($0.name).tag($0.id) } }
      }
      Section("明细") {
        TextField("名称", text: $item.label)
        TextField("数量", value: $item.quantity, format: .number)
        TextField("单位", text: $item.unit)
        DatePicker(
          "日期",
          selection: Binding(
            get: { dayFormat.date(from: item.date ?? "") ?? Date() },
            set: { item.date = dayFormat.string(from: $0) }), displayedComponents: .date)
        Toggle("赠送", isOn: $item.isGift.fallback(false))
        Toggle("现存", isOn: $item.isOwnedNow.fallback(true))
      }
      PhotoField(title: "YW 图片", urls: $item.photoUrls.fallback([]))
    }.onAppear { group = lib.categories.first { $0.id == item.categoryId }?.groupId ?? "" }
  }
}
struct Management: View {
  @Environment(Store.self) var store
  @LocalState private var name = ""
  @LocalState private var category = ""
  @LocalState private var group = ""
  @LocalState private var person = ""
  @LocalState private var pending: String?
  @LocalState private var deletingGroup = false
  var body: some View {
    let lib = store.library
    NavigationStack {
      Form {
        Section("新建大品类") {
          TextField("大品类名称", text: $name)
          Button("添加大品类") {
            let value = GroupRecord(name: name)
            if store.change({ $0.groups.append(value) }) {
              group = value.id
              name = ""
            }
          }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        if !lib.groups.isEmpty {
          Section("新建小品类") {
            Picker("所属大品类", selection: $group) { ForEach(lib.groups) { Text($0.name).tag($0.id) } }
            TextField("小品类名称", text: $category)
            Button("添加小品类") {
              if store.change({ $0.categories.append(Category(name: category, groupId: group)) }) {
                category = ""
              }
            }.disabled(
              category.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || group.isEmpty)
          }
        }
        if !lib.people.isEmpty {
          Picker("调整此人的显示顺序", selection: $person) {
            ForEach(lib.people) { Text($0.name).tag($0.id) }
          }
        }
        ForEach(lib.groupOrderByPerson?[person] ?? lib.groups.map(\.id), id: \.self) { gid in
          Section {
            DisclosureGroup(
              isExpanded: Binding(
                get: { lib.collapsedSettingsGroups?[gid] != true },
                set: { open in store.change { $0.collapsedSettingsGroups?[gid] = open ? nil : true }
                })
            ) {
              ForEach(
                lib.categoryOrderByPerson?[person]?[gid]
                  ?? lib.categories.filter { $0.groupId == gid }.map(\.id), id: \.self
              ) { cid in
                row(lib.categories.first { $0.id == cid }?.name ?? "", cid, gid)
              }
            } label: {
              row(lib.groups.first { $0.id == gid }?.name ?? "", gid, nil)
            }
          }
        }
      }.formStyle(.grouped).navigationTitle("品类")
        .onChange(of: lib.groups.map(\.id), initial: true) { _, ids in
          if !ids.contains(group) { group = ids.first ?? "" }
        }
        .onChange(of: lib.people.map(\.id), initial: true) { _, ids in
          if !ids.contains(person) { person = ids.first ?? "" }
        }
        .alert(
          "删除此品类及其在所有体育生下的关联 YW 和照片？",
          isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } })
        ) {
          Button("删除", role: .destructive) { deletePending() }
          Button("取消", role: .cancel) {}
        }
    }
  }
  func row(_ label: String, _ id: String, _ parent: String?) -> some View {
    HStack {
      Text(label)
      Spacer()
      Menu("操作", systemImage: "ellipsis.circle") {
        if !person.isEmpty {
          Button("上移") { move(id, parent, -1) }
          Button("下移") { move(id, parent, 1) }
        }
        Button("删除", role: .destructive) {
          deletingGroup = parent == nil
          pending = id
        }
      }.labelStyle(.iconOnly)
    }
  }
  func move(_ id: String, _ parent: String?, _ delta: Int) {
    store.change { db in
      var order =
        parent.flatMap { db.categoryOrderByPerson?[person]?[$0] } ?? db.groupOrderByPerson?[person]
        ?? []
      guard let i = order.firstIndex(of: id), order.indices.contains(i + delta) else { return }
      order.swapAt(i, i + delta)
      if let parent {
        db.categoryOrderByPerson?[person]?[parent] = order
      } else {
        db.groupOrderByPerson?[person] = order
      }
    }
  }
  func deletePending() {
    guard let pending else { return }
    store.change { db in
      let ids = Set(
        db.categories.filter { deletingGroup ? $0.groupId == pending : $0.id == pending }.map(\.id))
      db.items.removeAll { ids.contains($0.categoryId) }
      db.categories.removeAll { ids.contains($0.id) }
      if deletingGroup { db.groups.removeAll { $0.id == pending } }
    }
  }
}
