# Curious Expedition Achievement Helper 0.5.0

2026-11-14 布局更新：每页 5 行 × 5 列（25 件）。常规字体随窗口范围使用 14–17px，名称完整换行、网格行高随内容增长；面板最大高度为视口的 94%，不足时滚动。窄屏保留五列并提供横向滚动，不压缩文字到不可读大小。保留英文在上、中文在下的名称结构。此次没有启用尚待验证的暂停或新主题功能。

Windows 本地 MOD，支持游戏 v3.0.9 的已核实原版，以及本项目旧版 v0.4.1。非纯创意工坊包。需要 Node.js 18 或更高版本；无 npm 依赖。发布目录不包含游戏原版资源，不包含个人存档。

## 安装

退出游戏，在本目录打开终端，执行（路径按实际安装位置修改）：

```powershell
node manage.js check "C:\Program Files (x86)\Steam\steamapps\common\The Curious Expedition"
node manage.js install "C:\Program Files (x86)\Steam\steamapps\common\The Curious Expedition"
```

游戏位于受保护目录且出现权限错误时，用管理员终端执行。安装前检查完整归档 SHA-256，未知版本拒绝覆盖；原文件保存到游戏目录 `tce-helper-backups`。无需预先验证 Steam 完整性。

启动游戏，在主菜单 Mods 页面开启 MOD 总开关，勾选 `Achievement Helper / 成就辅助 (F8)`，返回主菜单。登陆并开始探索后按 F8 打开，启动时不会自动弹窗。取消勾选或关闭 MOD 总开关后，面板不再响应 F8。取物、金币、事件辅助沿用原有操作及容量检查。

## 存档与停用

已添加物品、金币、已应用地点变化不会因取消勾选撤销。为兼容旧版生成的本地腐化祭坛，保留仅针对 `tceLocalCorruptedShrine` 标记的返回保护；停用后不新增事件修改。建议在完成该地点事件并返回正常探索后卸载。实际游戏载入验证尚待完成，不保证所有旧存档组合均已覆盖。

## 卸载

```powershell
node manage.js uninstall "C:\Program Files (x86)\Steam\steamapps\common\The Curious Expedition"
```

卸载恢复安装前归档，保留 MOD 目录和备份。如果从旧版本升级，恢复的是旧版本，而不是原版；需要彻底恢复原版时使用 Steam 验证游戏文件完整性。若游戏更新或其他工具修改了归档，卸载器拒绝覆盖。当前安装器不自动覆盖已有 MOD 目录；重新安装前请将保留目录移走保存。

## 发布范围与检查

仅发布本目录，不发布上级目录中的 originals、work、backups 或存档。当前为候选版本。安装器有严格哈希白名单，其他发行版本须另行适配。缺失独立脚本时加载器跳过，不阻止游戏启动。

## English

Windows mod for Curious Expedition (Steam App ID 358130). Requires Node.js 18+ and a supported original game archive or the previous local helper v0.4.1. Run `node manage.js check "GAME DIRECTORY"`, then `node manage.js install "GAME DIRECTORY"` with the game closed. The installer backs up the original archive and rejects unknown hashes. Enable the mod in the game's Mods menu and press F8 during an expedition.

The panel displays 25 items per page in five rows and five columns. Names wrap, rows grow to fit text, and small windows can scroll. Left-click adds one item; right-click adds ten, subject to inventory capacity. Gold and event assistance change normal gameplay: items bypass acquisition, and event assistance modifies generated locations. Changes may persist in saves after disabling the panel. No save files or original game assets are distributed.

Run `node manage.js uninstall "GAME DIRECTORY"` to restore the pre-install archive. If upgrading from the old helper, this restores that helper, not the clean game. Backups and the separate mod directory are retained. Move the retained mod directory aside before reinstalling. Syntax and simulated checks pass; actual in-game layout, save compatibility and pause behavior are not fully verified. The HTML theme preview is a proposal, not the installed theme.

开发验证：`node test.js <原版app.asar路径> <旧版app.asar路径>`。测试检查归档条目保持、补丁后语法、禁用时 F8 不被消费。真实游戏 UI、启停及存档往返仍需游戏内测试。
