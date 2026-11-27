# 映册 Codex 插件

连接正在运行的映册桌面工作台，查看和编辑项目、剧情、分镜、提示词与素材。插件只访问本机 `127.0.0.1`；它不包含账号、令牌或用户数据。需要 Node.js 22+。

安装：

```sh
codex plugin marketplace add https://gitee.com/caocaoca3/ad-video.git
codex plugin add yingce@personal
```

然后重开一个 Codex 任务并启动映册。可询问“查看我的映册项目”。

如果映册使用非默认数据目录，设置 `YINGCE_AUTOMATION_FILE` 为应用运行时创建的 `automation.json` 绝对路径。应用退出后该文件会被删除。

工具：`yingce_status` 检查连接，`yingce_methods` 列出接口，`yingce_call` 调用 `system.events` 或 `studio.*`。写操作直接修改本机映册数据，请在调用前核对项目和条目 ID。

本地 CLI：`node plugins/yingce/scripts/client.mjs status`、`node plugins/yingce/scripts/client.mjs methods`、`node plugins/yingce/scripts/client.mjs call studio.load`。可附加 `--endpoint <路径>`。
