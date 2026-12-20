import SwiftUI
import UniformTypeIdentifiers

struct Backup: FileDocument {
  static let readableContentTypes: [UTType] = [.json]
  let bytes: Data
  init(_ library: Library) throws { bytes = try library.encoded() }
  init(configuration: ReadConfiguration) throws {
    guard let data = configuration.file.regularFileContents else { throw Problem("无法读取文件") }
    bytes = data
  }
  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
    FileWrapper(regularFileWithContents: bytes)
  }
}

@MainActor @Observable final class Store {
  private(set) var library = Library()
  let location: URL
  var error: String?
  var locked = false
  init(location: URL = URL.applicationSupportDirectory.appending(path: "YWGallery/library.json")) {
    self.location = location
    do { library = try Library.read(Data(contentsOf: location)) } catch CocoaError
      .fileReadNoSuchFile
    {} catch {
      locked = true
      self.error = "无法读取本机图库，已暂停写入。\n\(error.localizedDescription)"
    }
  }
  @discardableResult func change(_ edit: (inout Library) -> Void) -> Bool {
    guard !locked else {
      error = "本机图库无法读取，已暂停写入。"
      return false
    }
    var next = library
    edit(&next)
    do {
      try next.normalize()
      try FileManager.default.createDirectory(
        at: location.deletingLastPathComponent(), withIntermediateDirectories: true)
      try next.encoded().write(to: location, options: .atomic)
      library = next
      return true
    } catch {
      self.error = error.localizedDescription
      return false
    }
  }
}

@MainActor @Observable final class Cloud {
  private struct Auth: Decodable {
    struct User: Decodable { let id: UUID }
    let access_token: String, user: User
  }
  private struct Revision: Decodable { let value: String }
  private struct Snapshot: Decodable { let revision: String?, data: Library? }
  private struct Payload: Encodable { let payload: Library, expected_revision: String }
  private var auth: Auth?
  private(set) var email: String?
  private let session: URLSession
  init(session: URLSession = .init(configuration: .ephemeral)) { self.session = session }

  private func request(_ path: String, _ body: Data? = nil, login: Bool = false) async throws
    -> Data
  {
    var req = URLRequest(url: URL(string: "https://hcwxzkhywopikmnytlty.supabase.co" + path)!)
    req.httpMethod = body == nil ? "GET" : "POST"
    req.httpBody = body
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.setValue("sb_publishable_4cKZTWPJ2QuRewuPmLaoXA_wTWVlqZ0", forHTTPHeaderField: "apikey")
    if !login {
      guard let auth else { throw Problem("请先登录。") }
      req.setValue("Bearer " + auth.access_token, forHTTPHeaderField: "Authorization")
    }
    let (bytes, response) = try await session.data(for: req)
    let code = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(code) else {
      if String(decoding: bytes, as: UTF8.self).contains("YW_CONFLICT") {
        throw Problem("云端版本已更新，请先核对其他设备的备份。")
      }
      if login { throw Problem("登录失败，请检查账号和密码。") }
      if code == 401 {
        auth = nil
        email = nil
        throw Problem("登录已过期。")
      }
      throw Problem("云端操作失败（\(code)），请检查网络及备份大小。")
    }
    return bytes
  }
  func login(_ address: String, _ password: String) async throws {
    let bytes = try await request(
      "/auth/v1/token?grant_type=password",
      JSONEncoder().encode(["email": address, "password": password]), login: true)
    let result = try JSONDecoder().decode(Auth.self, from: bytes)
    guard !result.access_token.isEmpty else { throw Problem("无法确认账号。") }
    auth = result
    email = address
  }
  func logout() async throws {
    defer {
      auth = nil
      email = nil
    }
    _ = try await request("/auth/v1/logout?scope=local", Data("{}".utf8))
  }
  func revision() async throws -> String {
    guard let auth else { throw Problem("请先登录。") }
    let bytes = try await request(
      "/rest/v1/config?select=value&key=eq." + auth.user.id.uuidString.lowercased() + "%3Arevision")
    let rows = try JSONDecoder().decode([Revision].self, from: bytes)
    guard rows.count <= 1 else { throw Problem("无法确认云端版本。") }
    return rows.first?.value ?? ""
  }
  func upload(_ library: Library, _ revision: String) async throws {
    guard !library.people.isEmpty || !library.groups.isEmpty else { throw Problem("图库为空，已停止上传。") }
    let body = try JSONEncoder().encode(Payload(payload: library, expected_revision: revision))
    let bytes = try await request("/rest/v1/rpc/yw_save", body)
    guard let result = try? JSONDecoder().decode(String.self, from: bytes), !result.isEmpty else {
      throw Problem("无法确认上传结果。")
    }
  }
  func download() async throws -> Library {
    let bytes = try await request("/rest/v1/rpc/yw_load", Data("{}".utf8))
    let result = try JSONDecoder().decode(Snapshot.self, from: bytes)
    guard var library = result.data, result.revision?.isEmpty == false else {
      throw Problem("没有云端备份。")
    }
    try library.normalize()
    return library
  }
}

// Use the property wrapper on Command Line Tools without SwiftUIMacros.
typealias LocalState<Value> = SwiftUI.State<Value>
