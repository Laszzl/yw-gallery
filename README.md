# YW Gallery

用于管理体育生、品类、YW 和个人画廊的中文单页应用。无需安装依赖或构建。

双击 `index.html` 可以离线使用。也可以在项目目录运行 `python3 -m http.server 8766 --bind 127.0.0.1`，访问 [本地页面](http://127.0.0.1:8766/)。

## 数据与备份

不同浏览器、访问协议和端口可能使用独立存储。切换前请在设置中导出 JSON，确认备份可用后再迁移。导入会替换目标页面的整个图库。图片包含在备份内，请妥善保管。

双击打开时先尝试 localStorage，同时写入 IndexedDB。大图库可能只保存在 IndexedDB。服务器模式优先使用 IndexedDB。云端备份需要已有账号，上传和恢复均需手动确认。

## 开发

- `index.html` 定义模板与脚本顺序，`app.js` 最后启动。
- `styles.css` 按级联顺序导入组件、设备和系统偏好样式。
- `js/render*.js` 共用 YW.render，业务数据操作集中在 `js/data.js`。
- `js/storage.js` 处理本机读写，`js/backup.js` 统一处理恢复，`js/cloud.js` 负责云端通信。

参阅 [开发规范](AGENTS.md) 和 [测试说明](tests/README.md)。已部署的数据库迁移请勿重复运行。
