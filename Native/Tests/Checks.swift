import Foundation

final class Mock: URLProtocol {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func stopLoading() {}
  override func startLoading() {
    let url = request.url!
    var code = 200
    let reply: String
    if url.path != "/auth/v1/token" {
      precondition(request.value(forHTTPHeaderField: "Authorization") == "Bearer fake")
    }
    switch url.path {
    case "/auth/v1/token":
      reply = #"{"access_token":"fake","user":{"id":"00000000-0000-0000-0000-000000000001"}}"#
    case "/rest/v1/config": reply = #"[{"value":"rev1"}]"#
    case "/rest/v1/rpc/yw_load":
      reply =
        #"{"revision":"rev1","data":{"people":[{"id":"p","name":"测试"}],"groups":[],"categories":[],"items":[]}}"#
    case "/rest/v1/rpc/yw_save":
      code = 409
      reply = #"{"message":"YW_CONFLICT"}"#
    case "/auth/v1/logout": reply = "{}"
    default: fatalError()
    }
    client?.urlProtocol(
      self,
      didReceive: HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: nil)!,
      cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(reply.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }
}

@main struct Checks {
  @MainActor static func main() async throws {
    let json =
      #"{"people":[{"id":"p","name":"测试","galleryPhotos":["data:image/jpeg;base64,AA=="]}],"groups":[{"id":"g","name":"大"}],"categories":[{"id":"c","groupId":"g","name":"小"}],"items":[{"id":"i","personId":"p","categoryId":"c","quantity":1,"label":"记录","unit":"件","date":"2024-02-29"}],"groupOrderByPerson":{"p":["old","g","g"]}}"#
    let value = try Library.read(Data(json.utf8))
    precondition(value.groupOrderByPerson?["p"] == ["g"] && value.items.first?.isOwnedNow == true)
    let copy = try Library.read(Backup(value).bytes)
    precondition(copy.people.first?.galleryPhotos == value.people.first?.galleryPhotos)
    for (match, with) in [
      ("2024-02-29", "2023-02-29"), ("quantity\":1", "quantity\":0"),
      ("personId\":\"p", "personId\":\"z"), ("galleryPhotos\":[", "galleryPhotos\":[true,"),
      ("people\":[", "people\":[{\"id\":\"p\",\"name\":\"1\"},"),
    ] {
      precondition(
        (try? Library.read(Data(json.replacingOccurrences(of: match, with: with).utf8))) == nil)
    }
    let url = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: url) }
    let store = Store(location: url)
    precondition(store.change { $0 = value })
    precondition(Store(location: url).library.items.count == 1)
    precondition(!store.change { $0.categories = [] } && store.library.categories.count == 1)
    let bad = Store(location: url.appending(path: "bad"))
    precondition(!bad.change { $0 = value } && bad.library.people.isEmpty)
    print("PASS JSON、非法备份、排序、重载、写入失败保护")
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [Mock.self]
    let cloud = Cloud(session: URLSession(configuration: config))
    try await cloud.login("test@example.org", "fake")
    let revision = try await cloud.revision()
    let data = try await cloud.download()
    precondition(revision == "rev1" && data.people.count == 1)
    do {
      try await cloud.upload(value, revision)
      fatalError()
    } catch { precondition(error.localizedDescription.contains("版本")) }
    try await cloud.logout()
    precondition(cloud.email == nil)
    print("PASS 模拟登录、版本检查、云端恢复、并发冲突、退出")
  }
}
