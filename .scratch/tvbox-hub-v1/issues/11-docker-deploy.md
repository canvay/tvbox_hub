# 11: Docker 部署

**What to build:** docker compose 一键启动完整 v1：单 Docker 镜像（arm64，Apple Silicon Mac mini）托管服务端与后台构建产物，SQLite 落持久化 volume；README 注明自用定位与合规免责。本票完成后：Mac mini 上一条命令部署，重建容器不丢数据。

**Blocked by:** 06, 09, 10, 17

**Status:** ready-for-agent

- [ ] 单镜像构建（arm64），托管后台产物与服务端
- [ ] docker-compose.yml 一键起，SQLite volume 持久化（spec 故事 30、31）
- [ ] 重建容器数据不丢失（compose 验证流程）
- [ ] README 中文，含自用免责与合规说明、部署步骤、TVBox 填入指引
