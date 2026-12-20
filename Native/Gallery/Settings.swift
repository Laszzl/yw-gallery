import SwiftUI
import UniformTypeIdentifiers

struct SettingsPage: View {
  @Environment(Store.self) var store
  @Environment(Cloud.self) var cloud
  @LocalState private var address = ""
  @LocalState private var password = ""
  @LocalState private var exporting = false
  @LocalState private var importing = false
  @LocalState private var document: Backup?
  @LocalState private var candidate: Library?
  @LocalState private var version: String?
  @LocalState private var status = ""
  @LocalState private var busy = false
  var body: some View {
    NavigationStack {
      Form {
        Section("本机图库") {
          Text(store.library.summary).font(.headline)
          Button("导出 JSON 备份", systemImage: "square.and.arrow.up") {
            do {
              document = try Backup(store.library)
              exporting = true
            } catch { store.error = error.localizedDescription }
          }
          Button("从文件恢复", systemImage: "square.and.arrow.down") { importing = true }
          Text("在系统文件窗口中选择 iCloud 云盘或本机文件夹。备份包含全部照片，请妥善保管。").font(.footnote).foregroundStyle(
            .secondary)
        }
        Section("Supabase 云端备份") {
          if let account = cloud.email {
            Text(account)
            Button("上传本机图库") {
              run {
                guard !store.library.people.isEmpty || !store.library.groups.isEmpty else {
                  throw Problem("图库为空。")
                }
                version = try await cloud.revision()
              }
            }
            Button("从云端恢复") { run { candidate = try await cloud.download() } }
            Button("退出登录") {
              run {
                try await cloud.logout()
                status = "已退出，本机图库仍保留。"
              }
            }
          } else {
            TextField("邮箱", text: $address).textContentType(.emailAddress)
              #if os(iOS)
                .textInputAutocapitalization(.never).keyboardType(.emailAddress)
              #endif
            SecureField("密码", text: $password).textContentType(.password)
            Button("登录") {
              run {
                defer { password = "" }
                try await cloud.login(
                  address.trimmingCharacters(in: .whitespacesAndNewlines), password)
                status = "已登录，尚未传输图库。"
              }
            }.disabled(address.isEmpty || password.isEmpty)
          }
          Text("使用已有账号。仅在本次运行期间保持登录，切换页面不会自动同步。").font(.footnote).foregroundStyle(.secondary)
        }
        if busy { ProgressView("正在处理…") }
        if !status.isEmpty { Text(status) }
      }.formStyle(.grouped).disabled(busy || store.locked).navigationTitle("设置")
        .fileExporter(
          isPresented: $exporting, document: document, contentType: .json,
          defaultFilename: "yw_backup_" + dayFormat.string(from: Date())
        ) { result in
          document = nil
          switch result {
          case .success: status = "已导出备份。"
          case .failure(let error): store.error = error.localizedDescription
          }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.json]) { result in
          run {
            let url = try result.get()
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            candidate = try Library.read(Data(contentsOf: url))
          }
        }
        .alert(
          "替换本机图库？",
          isPresented: Binding(get: { candidate != nil }, set: { if !$0 { candidate = nil } }),
          presenting: candidate
        ) { next in
          Button("恢复", role: .destructive) {
            if store.change({ $0 = next }) { status = "已恢复本机图库。" }
          }
          Button("取消", role: .cancel) {}
        } message: { next in
          Text("备份包含 " + next.summary + "。本机原有数据将被覆盖，无法撤销。")
        }
        .alert(
          "上传至 " + (cloud.email ?? "") + "？",
          isPresented: Binding(get: { version != nil }, set: { if !$0 { version = nil } }),
          presenting: version
        ) { revision in
          Button("上传", role: .destructive) {
            let snapshot = store.library
            run {
              try await cloud.upload(snapshot, revision)
              status = "已上传 " + snapshot.summary
            }
          }
          Button("取消", role: .cancel) {}
        } message: { _ in
          Text(store.library.summary + "。将替换账号的云端备份，包括全部图片。")
        }
    }
  }
  func run(_ action: @escaping @MainActor () async throws -> Void) {
    guard !busy else { return }
    busy = true
    status = ""
    Task { @MainActor in
      defer { busy = false }
      do { try await action() } catch { store.error = error.localizedDescription }
    }
  }
}
