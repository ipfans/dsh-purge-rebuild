# 发布 @ipfans/dsh-purge-rebuild

本分支基于 [YuJunZhiXue/dsh-purge](https://github.com/YuJunZhiXue/dsh-purge)，原作者为小杨（YuJunZhiXue）。保留原有 LICENSE 和署名。当前 LICENSE 明文限制修改、改名和公开再分发；公开发布前需确认有适用授权，配置工作流不改变该许可。

## 发布方式

本包包含宿主策略补丁与安全演练技能，按 [npm Dual-Use Content Policy](https://docs.npmjs.com/policies/dual-use/) 在 `package.json` 声明 `contentPolicy.class: dual-use`，并将根目录 `DISCLOSURE` 纳入 npm 包。后续版本与插件更新均须保留声明。

npm 允许本地交互式 2FA 发布；CI 使用 OIDC 时必须先 `npm stage publish`，再由维护者完成 2FA 批准。GitHub Release 发布与 npm 版本获批是两个状态。

## 一次性创建 npm 包

npm 要求配置 Trusted Publisher 的包已经存在。仓库代码不能替代 npm 账号的首次创建、2FA 或包设置操作。

在有 `@ipfans` 发布权限的账号下，从已审查的发布提交运行：

```sh
npm login --registry=https://registry.npmjs.org
npm test
npm pack --dry-run
npm publish --access public --registry=https://registry.npmjs.org
```

首次发布在维护者本地完成交互式认证，GitHub Actions 不需要 `NPM_TOKEN` / `NODE_AUTH_TOKEN` secret。上传返回成功后还需确认 `npm view` 能读取预期版本；`0.0.0-stage` 只是占位包，不能作为插件使用。

## 配置 Trusted Publisher

打开 npm 包 `@ipfans/dsh-purge-rebuild` 的 **Settings → Trusted publishing → GitHub Actions**，填写：

| 字段 | 值 |
| --- | --- |
| Organization or user | `ipfans` |
| Repository | `dsh-purge-rebuild` |
| Workflow filename | `release.yml` |
| Environment name | 留空（工作流未指定 environment） |
| Allowed actions | 允许 `npm stage publish`；本工作流不使用直接 `npm publish` |

工作流文件名只填 `release.yml`，不包含 `.github/workflows/`。也可使用 npm 11.15+ 配置：

```sh
npm trust github @ipfans/dsh-purge-rebuild --file=release.yml --repo=ipfans/dsh-purge-rebuild --allow-stage-publish
```

新建信任关系须在两天内完成首次验证；过期则删除并重建配置。已有配置时先 `npm trust list @ipfans/dsh-purge-rebuild` 核对，避免重复创建。

依据：[npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)、[npm staged publishing](https://docs.npmjs.com/staged-publishing/)。本流程使用 GitHub 托管 runner、Node 24、npm 11.15+，发布 job 具有 `id-token: write`，暂存包包含 provenance。

## 后续版本

若版本已公开发布，工作流确认 npm 包完整性与该 tag 的打包结果一致后，跳过重复上传并创建 GitHub Release。内容不一致会失败，不能覆盖。

后续每次发布必须先修改 `package.json` 的版本，并将 `release-notes.md` 第一行更新为 `# <版本>`，提交后再推送对应 tag，例如：

```sh
# 示例：准备好 1.1.73 的代码和发行说明后
git tag v1.1.73
git push origin v1.1.73
```

`.github/workflows/release.yml` 会：

1. 在 Linux、Windows、macOS 的 Node 24 上运行回归测试。
2. 校验 tag、包名、repository URL 和发行说明，检查模块导入和 npm 打包内容。
3. 版本尚未公开时用 OIDC 执行 `npm stage publish`；已公开时校验完整性。正式版本使用 `latest`，含预发布后缀的版本使用 `next`，批准后生效。
4. 创建 GitHub Release 并上传源码 zip。

维护者从 Actions 日志取得 Stage ID，或仅查询本包：

```sh
npm stage list @ipfans/dsh-purge-rebuild
npm stage view <stage-id>
npm stage approve <stage-id>
npm view @ipfans/dsh-purge-rebuild version
```

核对版本与包内容后再批准，最后一步须能读取预期版本。若查询为空但 npm 页面仍是占位包，不要把上传成功当作发布完成，也不要反复上传同一版本；需检查 npm 的处理状态。

手动运行 Release 时同样必须选择对应 tag。已公开或暂存的版本号均不能覆盖。若 npm 已暂存而 GitHub Release 步骤失败，先完成批准，再重跑；完整性校验通过后只补齐 GitHub Release。

普通 push / PR 的 `test.yml` 另测 Node 18 和 24。测试使用临时目录与模拟进程，不会修改或重启本机 Harness。

## 安装与迁移

首次 npm 发布完成后：

```sh
dsh plugin --profile web add @ipfans/dsh-purge-rebuild
```

桌面 profile 若由 Electron 独占管理，使用桌面插件安装入口；旧 CLI 的 `profile "desktop" is managed exclusively by the Electron application` 不能靠改包名解决。也可完全退出桌面端，备份实际 profile 的 `package.json` 后手动配置：

```json
{
  "dependencies": {
    "@ipfans/dsh-purge-rebuild": "^1.1.73"
  },
  "dsh": {
    "profile": {
      "bundles": ["@ipfans/dsh-purge-rebuild"]
    }
  }
}
```

将这两项合并进已有配置，保留其他依赖和 bundles。迁移旧版时，把原 `dsh-purge` bundle **原位替换**为新包名，依赖键也一并替换，不要同时加载两份；已安装时也不要 remove/add 来改变顺序。发布前可用 `"file:../../plugins/dsh-purge"` 指向本地仓库。然后在该 profile 运行 `pnpm install`，重启并应用。

npm 包名改变，CLI 命令仍为 `dsh-purge`，既有数据目录和界面插件 ID 保持不变。

## 0.2.1 / 0.2.2 / 0.2.3 / 0.3.0 修复与验证边界

- #132 / #142：补丁 #40 支持 `requiredContexts` 形状，保留 required 上下文过滤；无法识别的现存目标会报兼容错误并阻止重启，显示补丁号和路径。
- 0.2.2：补丁 #40 额外保留宿主在瀑布前计算的 `tools`；0.2.2 拆出的 `dsh-tools/lib/pipeline.js`、`dsh-tool-executor-ptc`、`dsh-deliverable-file-references` 已加入补丁目标。
- 0.2.2：沙箱升级改用 `SandboxEscalationError`，重复工具提醒删掉 `block` 分支，`agent-loop` 的 assemble 参数与缩进调整；对应补丁均保留旧形状并新增 0.2.2 形状。
- 0.2.2 移除了 rewind 前端实现，可选补丁 #56 在 0.2.2 上显示 `skipped`，不影响其它补丁。
- 0.2.3：assemble 改为 `presentation` + `systemUpdates` 返回结构，补丁 #40 在 complete 段替换后接回注入段，同时保留 `tools`、required contexts 和 `systemUpdates`。
- 0.2.3：system prompt 的 head 投影移入 `dsh-system-prompt` admission/commit 流，`agent-loop` 不再有 `inHistory`；补丁 #55 保留旧形状，新宿主显示 `skipped`。
- 0.2.3-alpha.4 / 0.3.0：沙箱升级请求多带执行环境（0.2.3-alpha.4 叫 `environment`，0.3.0 改名 `host`），`reason` / `displayReason` 都按它分支。补丁 #14 按变量名捕获，两种命名都能在"没有审批服务 / agent"时直接放行；旧形状从 0.2.3-alpha.4 起不再命中。
- 0.3.0：官方 `@deepseek-ai/dsh-client-ui-rewind`、`ctx.rewind` 与 `rewind` Remote 已移除。本插件的会话回退走 `sessionController.fork` / `ctx.sessions`，不依赖它们；可选补丁 #56 / #77 自 0.2.2 起就是 `skipped`。
- 0.3.0：`{{cwd}}` 提示词变量不再注册（改由 `dsh-working-directory-context` 提供必需上下文）。插件只在宿主注册 `cwd` 时生成目录后缀，行为不变。
- 0.3.0-rc.2：`dsh-agent-loop` 的 Config 把 `agents` 从 `z.never()`（配了就抛错）改成已废弃、忽略并告警的 `z.any()`，constructor 改为解构 `{ agents, maxParallelToolCalls }`。插件不写 `agents` 行、补丁也不碰这段，无需适配。
- 0.3.0-rc.2：`dsh-app-boot` 拆分了实现（`lib/index.js` 约 12.5k 行降到 5.9k 行，新增 `migrate-cua`）。补丁 #78 的 `loadOverlayPatches` 仍在该文件原位，继续命中。
- 0.3.0-rc.2：`dsh-web-app` 新增 `cua.patch.yml`（computer-use 行），插件不改这个文件；`cordis.patch.yml` 与 presets 未变。桌面主进程与宿主包内都不再有 `DSH_PROFILE`，"cannot determine the boot profile" 也随之消失，补丁 #82 的兜底目标不存在，显示 `skipped`。
- 0.3.0-rc.3：`dsh-web-app` 与 `dsh-sdk-preset` 的 `chat.patch.yml` 增加 `optional-working-directory-context`（`required: false`）和 `tool-registry-native`（`allow: [web_search, web_fetch]`）；`dsh-working-directory-context` 新增 `required` 配置，`dsh-tool-registry-native` 新增 `allow` 名单。插件不改 chat 预设，也不写这两个配置，补丁不受影响。
- 0.3.0-rc.3：自动电脑操作默认开启，CUA 投屏增加虚拟指针并修复窗口捕获/按键释放；相关包不在插件补丁目标内。升级指引 `v0.3.0-rc.2` 的 4 项（聊天工具与目录上下文、内置 `computer-use` 技能、CUA 默认开启、旧构建产物清理）均不涉及插件补丁目标或配置写入；`0.3.0-rc.4` 没有新的升级指引项。
- 0.3.0-rc.4：`dsh-tool-bash` 允许省略 `description` 参数（参数校验与 schema `required` 组织调整）。补丁 #33 / #48 的文本锚点仍在。相对 rc.2，补丁目标中只有 `dsh-base/package.json`（版本号）和 `dsh-tool-bash/lib/index.js` 有变化。
- 红队预设：删除 `@deepseek-ai/dsh-tool-subagent-control/list-agents` 行（0.2.2 起该子路径已移除，`list_agents` 由根入口注册）和 `toolFilter`（0.2.1 起 `dsh-tool-subagent` 配了就抛错）。两者都会让那一行永远起不来、整份预设被标 broken；已有用户预设在启动时自愈删除这两处，其余内容保留。子智能体的叶子约束改由 `maxDepth: 1` 与提示词兜底。
- 支持矩阵：`0.2.1-rc.2`–`0.2.1-rc.5`、`0.2.2-alpha.2`–`0.2.2-alpha.3`、`0.2.2-rc.1`–`0.2.2-rc.5`、`0.2.3-alpha.1`–`0.2.3-alpha.4`、`0.3.0-alpha.1`–`0.3.0-rc.4`。矩阵在临时 npm 安装上跑补丁匹配、应用与 `node --check`，并核对红队预设每一行可解析，不修改本机 Harness。`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4` 已在 1.1.78 重跑（含二次应用：第二次不再有任何改动；58 个目标文件里的 47 个 JS 文件 `node --check` 通过；红队预设 32 行可解析），`0.3.0-rc.1` 沿用 1.1.77 结果，`0.2.1-rc.2`、`0.2.2-rc.5`、`0.2.3-alpha.2`–`0.2.3-alpha.4`、`0.3.0-alpha.1` 沿用 1.1.76 结果。
- 桌面专属补丁（#45 / #46 / #82 / #83 / #84）只作用于官方桌面客户端的 shell 文件，npm 包里没有，矩阵覆盖不到。0.3.0-rc.2 与 0.3.0-rc.4 按 `app.asar` 解包的 `lib/main.js` 单独匹配过：#45 / #83 / #84 命中，整份打过补丁的文件通过 `node --check`；#46 因 #45 的插入已自带 ASCII 处理、#82 因上述 `DSH_PROFILE` 消失而 `skipped`，两者都不需要新形状。官方 Web / 桌面客户端的实机安装、应用与重启验证尚未进行。
- #114 / #136：只在宿主注册 `cwd` 时生成目录后缀，静态配置不再依赖它；用户自定义模板原样保留。
- #142：换包 helper 负责停止进程和重启；宿主不再用固定延时抢先退出。PowerShell 先停止父进程，记录启动、退出、挪包重试和错误。清理识别遗留的 `app.dshpurge-failed-*`；Windows runtime junction 使用安装目录的绝对目标，不再受宿主 cwd 影响。
- `resources/runtime` 被清空的来源尚未复现。清理回归测试确认符号链接/junction 的共享目标保留；本修改不自动下载或重建官方 runtime。实际目录已缺失时，需要先修复官方安装。

本地回归不能替代 Windows/macOS 官方客户端的实机验收，也不代表矩阵之外的宿主构建可用。
