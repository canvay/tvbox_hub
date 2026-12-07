# 09: 直播源管理

**What to build:** 管理员维护直播频道分组（对应 txt 的 `#genre#`）与频道（可挂多个播放地址容错切换），支持 txt 格式导入导出，启停频道与分组；启用的内容进入配置输出的 lives 部分。本票完成后：直播源自己可控，与社区 txt 格式互通。

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] 分组、频道、多地址的维护 UI 完整可用（spec 故事 23、24）
- [ ] txt 格式导入导出（共享包序列化/解析纯函数；spec 故事 25）
- [ ] 频道与分组可启停（spec 故事 26）
- [ ] 启用的分组/频道进入 `repo.json` 的 lives
- [ ] txt 解析/序列化与 lives 输出有 seam 测试覆盖
