---
name: yingce
description: Use the Yingce Codex plugin to inspect and edit projects, stories, scenes, shots, prompts, and assets in a running local Yingce desktop app.
---

# 映册本机连接

先调用 `yingce_status` 确认映册桌面应用已启动，再用 `yingce_methods` 查看当前版本支持的操作。`yingce_call` 只接受 `system.events` 和 `studio.*` 方法，参数必须符合 `yingce_methods` 返回的签名。

读取项目时调用 `studio.load`。写入前根据现有项目、条目和关联关系确定准确参数；删除项目或条目前向用户说明会影响哪些记录。素材导入使用本机绝对路径，文件必须存在于运行映册的同一台电脑。不要展示、复制或发布 `automation.json` 中的令牌。

若连接失败，先提示用户启动映册桌面应用；可设置 `YINGCE_AUTOMATION_FILE` 指向应用生成的 `automation.json`，用于非默认安装或测试目录。插件只通过 `127.0.0.1` 访问本机接口，不调用云服务。

## 漫画生成任务

用户从映册的「整合到待办」加入任务后，任务仅保存在当前故事项目的待办区。用户主动要求处理时，先用 `studio.list-generation-jobs` 找到当前项目的待办任务，再调用 `studio.read-generation-job`，参数为任务 ID。返回的 `prompt` 是已展开世界书、剧情、人物、场景和分镜的最终内容；`references` 中的 `path` 是可直接读取的本机参考图副本。生成前实际查看这些图，再用当前会话可用的图片生成能力制作漫画。完成后，将生成图片保存到本机，调用 `studio.complete-generation-job`，参数依次为任务 ID、图片的绝对路径。映册会导入漫画书并关联原场景。同一任务重复完成只返回原结果，不会重复导入。

如果还没有任务，可以调用 `studio.compose-generation` 预览整合结果；它不创建任务。`studio.create-generation-job` 需要选择项目、场和资料 ID，详细参数见 `yingce_methods`。创建任务只保存提示词和参考图到待办区，不复制提示词、不打开 ChatGPT，也不自动开始生成。用户主动要求处理时才读取和执行待办任务。

用户要求删除尚未完成的待办时，先确认任务 ID，再调用 `studio.delete-generation-job`。这会删除该任务的提示词和参考图副本，不删除故事条目或原始素材；已完成任务不能用此方法删除。
