import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

func thumbnail(_ data: Data, _ size: Int) -> CGImage? {
  guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
  return CGImageSourceCreateThumbnailAtIndex(
    source, 0,
    [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: size,
    ] as CFDictionary)
}
struct Cover: View {
  let url: String?
  var ratio: CGFloat = 1
  var size = 540
  @LocalState private var image: CGImage?
  var body: some View {
    Rectangle().fill(.pink.opacity(0.09)).aspectRatio(ratio, contentMode: .fit)
      .overlay {
        if let image {
          Image(decorative: image, scale: 1).resizable().scaledToFill()
        } else {
          Image(systemName: "photo").font(.title).foregroundStyle(.pink)
        }
      }.clipShape(RoundedRectangle(cornerRadius: 14))
      .task(id: url) {
        image = nil
        guard let url else { return }
        let side = size
        let result = await Task.detached(priority: .utility) { () -> CGImage? in
          guard let part = url.split(separator: ",", maxSplits: 1).last,
            let data = Data(base64Encoded: String(part))
          else { return nil }
          return thumbnail(data, side)
        }.value
        if !Task.isCancelled { image = result }
      }
  }
}
struct PreviewPhoto: Identifiable {
  let id = UUID()
  let url: String
}
struct PhotoViewer: View {
  @Environment(\.dismiss) var dismiss
  let photo: PreviewPhoto
  @LocalState private var zoom = 1.0
  var body: some View {
    NavigationStack {
      GeometryReader { geo in
        ScrollView([.horizontal, .vertical]) {
          if let part = photo.url.split(separator: ",").last,
            let data = Data(base64Encoded: String(part)), let image = thumbnail(data, 4096)
          {
            Image(decorative: image, scale: 1).resizable().scaledToFit()
              .frame(width: geo.size.width * zoom, height: geo.size.height * zoom)
              .onTapGesture(count: 2) { zoom = zoom == 1 ? 2 : 1 }
          }
        }
      }.toolbar { Button("完成") { dismiss() } }
    }.presentationSizing(.page)
  }
}
struct Source: Identifiable {
  let id = UUID()
  let image: CGImage
}
struct PhotoField: View {
  let title: String
  var ratio: CGFloat = 1
  var single = false
  @Binding var urls: [String]
  @LocalState private var picker: PhotosPickerItem?
  @LocalState private var source: Source?
  @LocalState private var preview: PreviewPhoto?
  @LocalState private var remove: Int?
  @LocalState private var failed = false
  var body: some View {
    Section(title) {
      if !urls.isEmpty {
        ScrollView(.horizontal) {
          HStack {
            ForEach(urls.indices, id: \.self) { i in
              VStack {
                Button {
                  preview = PreviewPhoto(url: urls[i])
                } label: {
                  Cover(url: urls[i], ratio: ratio).frame(width: 110)
                }.buttonStyle(.plain).accessibilityLabel("查看大图")
                Menu("管理") {
                  if i > 0 { Button("向前移") { urls.swapAt(i, i - 1) } }
                  if i + 1 < urls.count { Button("向后移") { urls.swapAt(i, i + 1) } }
                  Button("删除照片", role: .destructive) { remove = i }
                }
              }
            }
          }
        }
      }
      PhotosPicker(selection: $picker, matching: .images) {
        Label(single && !urls.isEmpty ? "更换照片" : "添加照片", systemImage: "photo.badge.plus")
      }
    }
    .onChange(of: picker) { _, value in
      guard let value else { return }
      Task {
        defer { picker = nil }
        guard let bytes = try? await value.loadTransferable(type: Data.self),
          let image = thumbnail(bytes, 3072)
        else {
          failed = true
          return
        }
        source = Source(image: image)
      }
    }
    .sheet(item: $source) { s in
      Crop(image: s.image, ratio: ratio) { url in
        if single { urls = [url] } else { urls.append(url) }
      }
    }
    .sheet(item: $preview) { PhotoViewer(photo: $0) }
    .alert("无法读取照片", isPresented: $failed) {}
    .alert(
      "删除这张照片？", isPresented: Binding(get: { remove != nil }, set: { if !$0 { remove = nil } })
    ) {
      Button("删除", role: .destructive) {
        if let remove, urls.indices.contains(remove) { urls.remove(at: remove) }
      }
      Button("取消", role: .cancel) {}
    }
  }
}
struct Crop: View {
  @Environment(\.dismiss) var dismiss
  let image: CGImage, ratio: CGFloat, save: (String) -> Void
  @LocalState private var zoom: CGFloat = 1
  @LocalState private var x: CGFloat = 0.5
  @LocalState private var y: CGFloat = 0.5
  @LocalState private var failed = false
  var rect: CGRect {
    let w = CGFloat(image.width)
    let h = CGFloat(image.height)
    let width = min(w, h * ratio) / zoom
    return CGRect(
      x: (w - width) * x, y: (h - width / ratio) * y, width: width, height: width / ratio)
  }
  var body: some View {
    NavigationStack {
      VStack {
        if let cut = image.cropping(to: rect) {
          Image(decorative: cut, scale: 1).resizable().scaledToFit().frame(maxHeight: 390)
        }
        Slider(value: $zoom, in: 1...4) { Text("缩放") }
        Slider(value: $x) { Text("水平位置") }
        Slider(value: $y) { Text("垂直位置") }
      }.padding().navigationTitle("裁剪照片")
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
          ToolbarItem(placement: .confirmationAction) { Button("使用照片") { commit() } }
        }
        .alert("照片编码失败", isPresented: $failed) {}
    }.presentationSizing(.page)
  }
  func commit() {
    let bytes = NSMutableData()
    guard let image = image.cropping(to: rect),
      let output = CGImageDestinationCreateWithData(
        bytes, UTType.jpeg.identifier as CFString, 1, nil)
    else {
      failed = true
      return
    }
    CGImageDestinationAddImage(
      output, image, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
    guard CGImageDestinationFinalize(output) else {
      failed = true
      return
    }
    save("data:image/jpeg;base64," + bytes.base64EncodedString(options: []))
    dismiss()
  }
}
