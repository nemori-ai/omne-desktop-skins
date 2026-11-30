# omne-desktop-skins

OMNE 桌面端的皮肤与皮肤商城。安装 **Dream 皮肤商城**插件后，在「资产 → 皮肤」里就能浏览上千套 Dream 主题，一眼看到每套穿上后的样子，点一下就装好。仓库同时保留一套套独立的 OMNE **skin** 扩展与生成、校验它们的工具。

![「资产 → 皮肤」里的 Dream 皮肤商城](docs/images/gallery-grid.png)

## Dream 皮肤商城

- **完整目录**：DreamSkin 官方社区的全部主题（写这段时为 1,001 套），加上仓库钉住的 Codex Dream Skin 预设。目录从官方接口全量同步，不是写死的清单；同步好的快照留在本地，再次打开立刻显示。
- **不点就能看**：每张卡片是主题的画面，上面叠着按它的配色画的 OMNE 侧栏与输入框。画面还没到时先显示同一套配色的示意。
- **找得到**：按名称、作者或关键词搜索，按明暗、主色和「只看可安装」组合筛选。
- **看得清**：点开一套，右侧展开大图预览、配色、作者、许可与来源。预览不安装也不换肤。
- **装得上**：点「安装」就是一套普通的 skin 资产，在下方原生的「在用的皮肤」里切换、移除。从没选过外观时，OMNE 会自动穿上第一套；已经选好的外观不会被改动。

![点开一套：右侧预览面板](docs/images/gallery-preview.png)

### 安装

1. 从 [Releases](https://github.com/nemori-ai/omne-desktop-skins/releases) 下载 `skin-gallery-v*.zip` 并解压，或在仓库里运行 `npm run --silent gallery:build`（输出一个可安装的目录）。
2. 在 OMNE 的「资产 → Plugin → 新建」里以目录方式安装，名称 `skin-gallery`；或让 OMNE 里的 agent 用 `OmneExtensions publish`（category `plugin`）发布这个目录。
3. 打开「资产 → 皮肤」。升级：用同一个名字装新版。不要了：在「资产 → Plugin」里禁用或移除 `skin-gallery`，已装的皮肤和当前选择都不变。

用户不需要 Python，也不需要改 OMNE。最低已验证的宿主、接口前置条件与已知限制见 [GALLERY.md](GALLERY.md)。

### 缩略图与缓存

**目录**：插件服务端在自己那侧拉完官方目录的全部分页，精简成一份目录快照（约 400 KB），存进插件的租户存储。客户端也在内存里留一份：

- 切到别的类别再切回来，商城立刻画出，不发请求；搜索词、筛选和「显示更多」的数量保持原样。
- 重启后先显示存着的快照。快照超过 10 分钟就在后台刷新，旧目录照常可用；新目录整份到手后才替换，卡片顺序不会在加载过程中跳动。刷新失败就继续显示旧目录并提示重试。
- 只有第一次需要等几秒。也可以点「刷新目录」立即刷新。

**缩略图**：

社区主题的画面不进插件包，用到哪张取哪张。

1. 只给滚到眼前的卡片取图。
2. 先按每批 8 张，从插件自己的存储里读缩略图。存储按租户隔离，重启仍在。
3. 存储里没有的，插件服务端从官方接口取原图（最多同时 2 张），客户端缩成约 400px 的 WebP（不超过 64 KB），显示并写回存储。下次直接读小图。
4. 一个版本 ID 对应的画面不会变，所以缓存不会过期。内存里只留最近 200 张。全部主题都缓存下来也在 50 MB 以内，只存在你自己的租户里，不对外分发。

预览面板里的大图在本次运行里缓存最近 12 张，重复点开不再下载。

安装时另取完整的主题包，按官方元数据校验大小与 SHA-256，在内存里解包，用下文的同一份映射转成 skin。插件从不执行主题里的 CSS 或代码。

### 哪些能装

社区许可由发布者自填，没人独立核实过。商城按声明分成三类：

| 标记 | 含义 |
| --- | --- |
| 可安装 | MIT、CC BY 4.0 等允许使用与改动的许可 |
| 非商业自用 / 仅个人使用 | 可以装给自己用，请勿再分发 |
| 仅预览 | 版权所有、读不出的许可，或 DreamSkin 的旧格式：能找到、能看，不提供安装 |

`npm run gallery:audit` 拿线上官方目录逐条对账，输出总数、各类数量和版本集合的指纹。

## 仓库里的皮肤

每套是一个 OMNE **skin** 扩展（`"kind":"skin"` 的 plugin，只有 client 一侧的成员）。一个租户可以同时持有几套，界面同一时刻只穿一套，在「资产 → 皮肤」切换。

| 皮肤 | 说明 | 素材许可 |
| --- | --- | --- |
| [deepseek-skin](skins/deepseek-skin) | 深海女仆工坊：DeepSeek 鲸鱼娘女仆、宫殿大厅昼夜、深海蓝与金 | CC BY-NC-SA 4.0 |
| [dream-gothic-void-crusade](skins/dream-gothic-void-crusade) | Codex Dream Skin「Gothic Void Crusade」：虚空中的哥特大教堂，烛金与深红（生成） | MIT（seansong-ideogram） |
| [dream-red-white](skins/dream-red-white) | Codex Dream Skin 默认主题：玫瑰红光穹与白色未来城（生成） | MIT（Codex Dream Skin Studio contributors） |

## 目录

```
omne-desktop-skins/
├── gallery/                  Dream 皮肤商城插件的源码
│   ├── plugin.json           清单：assets.category 的 skin 插槽 + 服务端协议 skin-gallery/v1
│   ├── client/               商城界面、目录与缩略图、转换、经 assets/v1 安装
│   └── server/protocol.js    从官方源取目录与画面、校验解包、缩略图缓存
├── skins/
│   └── <skin>/
│       ├── package/          ← 发布的目录，只放 .js .css .json 与图片
│       │   ├── plugin.json   清单：name 与目录同名
│       │   ├── credits.json  素材署名与许可（随包走）
│       │   ├── draw/*.js     画法模块（按需）
│       │   └── art/*         图片（按需；不进 git，由 npm run art 从钉住的上游生成）
│       ├── tools/            生成素材的脚本（按需，不进包）
│       ├── README.md
│       └── NOTICE.md         素材来源与许可
├── sources/codex-dream-skin.json    上游仓库主题的登记表：提交、每个文件的 sha256 与权利来源、没收录的及原因
├── sources/dreamskin-community.json 社区主题索引（生成，只有元数据）：许可允许再分发的全部收录
├── skills/skin-gallery/      给 agent 的 Skill：按偏好找主题、看图、批量转换并装进「资产 → 皮肤」
├── templates/skin/           npm run new 的模板
├── templates/dream/          Dream 主题共用的背景画法（导入器和商城都把主题常量注入它）
├── contract/omne-contract.json  OMNE 界面契约快照（令牌、部件、图标、共享件）
├── docs/images/              README 的截图（由桌面回归生成）
├── scripts/                  validate / new-skin / sync-contract / import-dream-skin / fetch-art / *-gallery
└── tests/                    node --test 单测，以及商城的桌面回归
```

`package/` 之外的文件（README、NOTICE、工具脚本）不进包：OMNE 的包只接受 `.js .css .json .png .jpg .webp .avif .svg`，
多一个 `README.md` 或 `.DS_Store` 整个发布就会被拒。商城的源码目录 `gallery/` 也不是安装目录，要用 `gallery:build` 的输出。

## 常用命令

```sh
npm run art                           # 从钉住的上游生成各皮肤的 package/art/（新 checkout 先跑）
npm run check                         # validate + 单测
npm run validate -- deepseek-skin     # 只查一套
npm run new -- ocean-skin "一句话说它长什么样"
npm run sync-contract -- --source ../omne-harness-lite   # OMNE 升级后刷新契约快照

npm run --silent gallery:build        # 构建可安装的商城插件，打印输出目录
npm run gallery:audit                 # 拿线上官方目录对账（不下载画面）
npm run gallery:e2e -- ../omne-harness-lite [--shots docs/images]  # 隔离桌面回归，可顺便重拍 README 截图

npm run dream -- --upstream /tmp/Codex-Dream-Skin        # 按登记表重新生成 dream-* 皮肤
npm run dream -- ver_xxxxxxxx                            # 把一个 DreamSkin 社区主题转成本地皮肤（local-skins/）
npm run dream -- --find 暗 蓝 猫                         # 按偏好找社区主题
npm run dream -- --sheet ver_a ver_b …                   # 它们的画面拼成一张带编号的预览图
npm run dream -- ver_a ver_b …                          # 一批转换；local-skins/batch.json 列出要发布的目录
```

不需要 `npm install`：脚本只用 Node 自带模块（Node ≥ 20）。生成素材需要 git、Python 3 与 Pillow。桌面回归用宿主的 Playwright 与已构建的 test 配置（在宿主的 `apps/desktop` 里 `npm run build:test`），每次新开本地服务、账号与用户数据目录，跑完即删，不碰你的日常环境。

**仓库里没有素材**：`skins/*/package/art/` 不进 git。新 checkout 先跑 `npm run art`，它把每套皮肤的上游按钉住的提交
取到 `.cache/upstream/`（只取用到的路径），再生成 `package/art/`；结果与发布的版本逐字节一致。没取素材时 `npm run check` 会失败并提示这一步。

## Codex Dream Skin 主题：一份映射，全部兼容

[Codex Dream Skin](https://github.com/Fei-Away/Codex-Dream-Skin) 的主题包都是同一个格式：`theme.json`（十个调色键、
`appearance`、`art.focusX/focusY/safeArea`、口号）加一张背景图。所以这里不逐个手写皮肤，而是一份映射加一份画法：

- `scripts/lib/dream-palette.mjs`：十色 → `--omne-*` 令牌与几处 `shell.part-style`。主题只为它的画面画了一种模式；
  另一种模式由强调色推导，统一写成 `light-dark()`。两种模式里正文、次要字、淡字和动作色在页面与面板上都 ≥ 4.5:1。
  链接、按钮、选中与焦点用的「动作色」取主题强调色；它会被当成琥珀（只表示「等你回答」）、失败的红或成功的绿时，
  色相转开至多 30°（红转成玫红），转不开就退到主题的墨色（金退成羊皮纸色），主题强调色只留在装饰上。
- `templates/dream/draw/dream.js`：`session.backdrop` 的画法。背景按焦点 cover；纱在阅读栏最浓（读 `session.composer`
  的实际位置），停靠的右侧栏垫底；画面与当前模式不符时纱更重，变成淡印；空页右下角是主题口号。
- `scripts/import-dream-skin.mjs`：生成整套皮肤（清单、credits、画法、WebP 背景、README、NOTICE、LICENSE），生成后
  用宿主规则校验。生成的文件不要手改：改映射或模板，再重新生成。

仓库里**只收录权利清楚可再分发的主题**，登记在 `sources/codex-dream-skin.json`（含每个文件的 sha256）。上游仓库里
的「桥本有菜」预设（真人肖像，上游 NOTICE 明确排除在 MIT 之外）和 `docs/images` 里的同人图不收录。

DreamSkin 社区（`api.dreamskin.cc`）有约一千个主题，许可由发布者自填、未经核实，侵权会被平台下架，合计约 2.3 GiB，
所以**图片不拷进仓库**。声明的许可允许再分发与修改的（MIT、CC BY 4.0、CC BY-NC 4.0、CC BY-NC-SA 4.0 及其组合，
归一规则在 `scripts/lib/licences.mjs`）全部收录进 `sources/dreamskin-community.json`：只有元数据（名字、作者、许可、包的
sha256），素材在用的时候从官方接口下载、校验、转换。当前收录 605 / 999；其余的（版权所有、仅限个人使用、
Pixabay、NoDerivatives、读不出是哪个许可的）按类计数写在索引的 `left` 里。

```sh
npm run dream -- --sync-catalogue                  # 重新生成索引（社区主题增减、改许可后）
npm run dream -- --all [--licence CC-BY-4.0]        # 把索引里的全部（或某一种许可的）转成皮肤，已转过且未变的跳过
```

单个主题、任意许可，给自己用：

```sh
npm run dream -- --search 赛博                     # 按名字、作者、许可找
npm run dream -- 'dreamskin://apply?version=ver_…' # 或直接给 ver_…；从官方接口下载，按元数据的 sha256 校验
npm run dream -- ./my-theme.zip                    # 手上的主题包或解压目录
npm run dream -- --check-catalogue                 # 把全部社区主题的调色过一遍映射与宿主规则（不下载图片）
```

转换结果写到 `local-skins/<name>/`（git 忽略），NOTICE 与 credits 里写着发布者、声明的许可和来源包的 sha256，
仅供自用；在 OMNE 里用 `OmneExtensions publish`（dir = `local-skins/<name>/package` 的绝对路径）穿上。需要 Python 3 与 Pillow。

## 给 agent 用：按偏好批量安装

不想自己挑，也可以把这个仓库的地址交给 OMNE 里的 agent，说出想要什么（「装 5 套暗色蓝调的」「有猫的」「这几个 dreamskin 链接」），它按
[`skills/skin-gallery/SKILL.md`](skills/skin-gallery/SKILL.md) 做完整套流程，装好的皮肤出现在「资产 → 皮肤」，穿哪套由人自己选：

1. `npm run dream -- --find <偏好…>`：按亮 / 暗、强调色色系、名字里的词、许可筛选线上目录（约一千个），下载多的在前；
   中英文都认（规则在 `scripts/lib/catalogue.mjs`）。
2. `npm run dream -- --sheet <ver_…> …`：把候选的画面拼成 `local-skins/sheet.jpg`，agent 用眼睛挑，也可以拿给人看。
3. `npm run dream -- <ver_…> …`：一批下载、按 sha256 校验、转换、用宿主规则自查；一个失败不影响其余，
   `local-skins/batch.json` 列出每套的包目录与许可。
4. 对每个包：`OmneExtensions impact` → `publish` → `show`。

每套转换出来的皮肤改的地方与 `deepseek-skin`（仓库里最完整的一套）一一对应，测试里有这一条：

| 位置 | deepseek-skin | 转换出来的 dream-* |
| --- | --- | --- |
| 整个应用的令牌 | 深海蓝与金 | 主题十色，另一模式由强调色推导；圆角与阴影同 deepseek |
| 侧栏 | 深蓝带 + 角花 | 主题色的一条带，底部淡入一条主题画面，靠下的导航与底栏垫一层同色的纱 |
| 选中的导航与会话行 | 缎带 | 动作色浅底加左侧色条 |
| 「新建会话」 | 奶白胶囊 | 动作色胶囊 |
| 对话头、输入区、发送钮 | 金边、蕾丝、蝴蝶结 | 强调色细线、半透明玻璃底 |
| 对话页背景 | 宫殿昼夜 + 两位女仆 | 主题背景图，纱在阅读栏最浓，空页右下角是口号 |
| Agent 的形象、随身入口 | Q 版鲸鱼娘（按忙闲换表情） | 从画面里最有内容的地方裁出的圆形徽章，干活时起伏 |

## validate 查什么

OMNE 客户端装皮肤时是「全有或全无」：任何一个成员被拒，整套皮肤都不生效。而发布时服务端只看清单与文件，
令牌名、部件名、样式值要等客户端连上才查。`scripts/validate.mjs` 把客户端的规则（抄自 omne-harness-lite，
见 `scripts/lib/rules.mjs` 里标注的源文件）和契约快照放在本地先跑一遍：

- 清单：schema、name、summary、`kind: skin`、没有 server 侧、成员不写 id/rank、同一位置不重复；
- 包：文件类型、图片文件头与扩展名一致、`file(...)` 和模块指向的文件都在；
- 令牌：只能是界面已有的 `--omne-*`，部件要开放 tokens 层；
- 样式：状态只有 base / hover / focus-visible / active / selected / open / disabled；值只能含 `A-Za-z0-9 #%.,()+*/_-`，
  函数只能是 `var calc min max clamp` 与颜色函数（含 `light-dark`、`color-mix`）——**没有** `url()`、`linear-gradient()`、
  `blur()`，图片用 `file(art/x.webp)`；
- 画法：用一个最小的假 React 把每个画法按典型 props 画一遍，查导出是否存在、是否抛错、最外层是否带 part、
  用到的图片是否在包里。

下面几条宿主不拒，本仓库拒（`scripts/lib/legibility.mjs`，规则与自带的值在 `scripts/lib/rules.mjs`）：

- 颜色，亮色、暗色各查一遍：正文、次要字、淡字、强调色和琥珀、红、绿三种事实色在皮肤铺下的每一种底上 ≥ 4.5:1，
  焦点色 ≥ 3:1，按钮字、气泡字、提示字在各自的底上 ≥ 4.5:1；强调色与焦点色不能被当成琥珀（只表示「等你回答」）、
  失败的红或成功的绿：两边都有色相时色相差 ≥ 30°，有一边几乎无彩时 OKLab ΔE ≥ 0.1；
- 尺寸：部件样式里大于 2px 的长度要写成 `calc(var(--omne-size) * Npx)`，跟着字号档一起变（细线、`999px` 胶囊和阴影除外）；
- 够不着的地方：只在没登录时画的部件（登录门 `shell.gate` 和它里面的，契约快照里 `when` 为「没登录时」）不放成员，
  皮肤只给登录了的租户穿。

它不能代替人眼：发布后仍要在桌面端穿上皮肤，亮色、暗色各看一遍。

## 发布到 OMNE

在 OMNE 里让 agent 用 `OmneExtensions` 做，或者自己在「资产 → 皮肤」里操作：

1. `npm run check` 全绿。
2. `OmneExtensions impact`：category `skin`，dir 为 `skins/<skin>/package` 的**绝对路径**。
3. `OmneExtensions publish`（同一个 dir，name = 皮肤名），然后 `OmneExtensions show` 看每个成员是否生效。
4. 在「资产」页穿上它，切换亮 / 暗检查；不要了就 `disable`（保留）或 `remove`。

## 许可

沿用参考项目 [dsh-deep-whale](https://github.com/Small-tailqwq/dsh-deep-whale) 的协议组合：

- **代码**：MIT。根目录与每个皮肤目录各有一份 `LICENSE`，开头的「Licensing scope」写明 MIT 只覆盖代码（脚本、清单、画法模块、测试），美术素材不在其内。
- **美术素材**：按各皮肤自己的 `LICENSE-ARTWORK` 与 `NOTICE.md`。`deepseek-skin` 的素材是 **CC BY-NC-SA 4.0**：保留完整署名链、**不可商用**、改动后的素材以相同协议共享。`package/credits.json` 在包里带着同一条署名链。

仓库里的截图（`docs/images/`）只含仓库自带、MIT 许可的 Codex Dream Skin 预设画面；社区主题在截图里显示为配色示意，不把它们的画面放进仓库。

## 致谢

`deepseek-skin` 的全部美术素材来自 [Small-tailqwq/dsh-deep-whale](https://github.com/Small-tailqwq/dsh-deep-whale)
的 `maid-atelier`（深海女仆工坊）皮肤，提交 `a9e2884`。我们只做了裁切、缩放与转 WebP，没有新增美术。署名链：

| 创作 | 作者 | 主页 |
| --- | --- | --- |
| 一创：鲸鱼娘角色形象原作 | 上善 | [Pixiv](https://www.pixiv.net/users/62155430) · [Bilibili（上善无形）](https://b23.tv/8h5L4xz) |
| 二创：加入 DeepSeek 元素的女仆鲸鱼娘 | ZipZipPipe | [Pixiv](https://www.pixiv.net/users/18604994) · [Bilibili（ZipZipPipe）](https://b23.tv/Pnw6nG8) |
| 三创：maid-atelier 皮肤素材 | Small-tailqwq | [GitHub](https://github.com/Small-tailqwq/dsh-deep-whale) |

素材协议：[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)。感谢以上作者。
本仓库皮肤的问题请在本仓库反馈，不要去打扰原作者。

`dream-*` 皮肤的主题与素材来自 [Fei-Away/Codex-Dream-Skin](https://github.com/Fei-Away/Codex-Dream-Skin)（MIT，
Copyright (c) 2026 Codex Dream Skin Studio contributors），提交 `6fc42df`；每套皮肤带着上游 MIT 全文（`LICENSE-ARTWORK`）
与署名（`NOTICE.md`、`package/credits.json`）：

| 皮肤 | 素材作者 | 依据 |
| --- | --- | --- |
| dream-gothic-void-crusade | [seansong-ideogram](https://github.com/seansong-ideogram) | 经 [PR #134](https://github.com/Fei-Away/Codex-Dream-Skin/pull/134) 贡献给该 MIT 项目，是其安装包的可再分发默认素材 |
| dream-red-white | Codex Dream Skin Studio contributors | 为该仓库生成的原创抽象图（无角色），在其 MIT 许可内 |

Codex Dream Skin 与 DreamSkin 是独立的第三方项目，与 OpenAI 无隶属、授权或背书关系；这些皮肤及其名字同样不代表任何
OpenAI / Codex 关系。感谢上游作者与社区创作者。
