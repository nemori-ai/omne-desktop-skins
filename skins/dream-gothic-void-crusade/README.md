# dream-gothic-void-crusade · Gothic Void Crusade

Gothic Void Crusade：烛金与深红的哥特大教堂浮于虚空，为专注而设的庄严地平线（Codex Dream Skin 主题移植）。

移植自 [Codex Dream Skin](https://github.com/Fei-Away/Codex-Dream-Skin) 的主题 `macos/presets/preset-gothic-void-crusade`（提交 `6fc42df`）。

| 位置 | 层 | 效果 |
| --- | --- | --- |
| 整个应用 `shell.app` | `shell.tokens` | 主题十色映射成 `--omne-*` 令牌；画面为暗色而作，另一模式由强调色推导，写成 `light-dark()` |
| 侧栏 `shell.sidebar` | `shell.tokens` + `shell.part-style` | 侧栏是主题色的一条带，底部淡入一条主题画面（`art/sidebar.webp`），靠下的导航与底栏垫一层同色的纱；选中的导航与会话行是动作色浅底加左侧色条；「新建会话」是动作色胶囊 |
| 对话头、输入区、发送钮 | `shell.part-style` | 强调色细线、半透明玻璃底、圆角 |
| 动作色 | `shell.tokens` | 链接、按钮、选中与焦点用的颜色：主题强调色，两种模式都在底上读得出；它会被当成琥珀、失败的红或成功的绿时，色相转开（至多 30°），转不开就退到主题的墨色，强调色只留作装饰 |
| Agent 的形象 `shell.piece figure`、随身入口 `session.companion.figure` | 画法 | 从主题画面焦点处裁出的圆形徽章（`art/figure.webp`），强调色描边，干活时轻轻起伏 |
| 对话页背景 `session.backdrop` | `shell.part-render` | 主题背景图（2048×1152 WebP，焦点 0.76 / 0.45）；纱在阅读栏最浓，停靠的右侧栏垫底；空页右下角是主题口号 |

生成：`scripts/import-dream-skin.mjs`（映射 `scripts/lib/dream-palette.mjs`，画法模板 `templates/dream/draw/dream.js`）。不要手改生成的文件，改映射或模板后重新生成。

素材来源与许可见 [NOTICE.md](NOTICE.md)。
