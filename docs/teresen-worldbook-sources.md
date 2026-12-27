# 特雷森学院扩展世界书 · 参考来源与整理说明

## 交付物

- `docs/teresen-worldbook-extra.json`：14 条可直接追加到「特雷森学院」大世界书的条目，字段结构与现有条目一致。
- `order`：90、100……220；`teresen_e1`「学园总览」为唯一常驻条目，其余均用关键词触发。
- 未改动 `shared/seed.mjs`、角色私设或其它文件，未执行 git commit。

## 整理边界

只补学园公共设定与同人通用场景，不复写「爱如往昔」私设。头纱红丝带、方糖协议、红色果酱与纺锤蕾丝、满月压制值、目光雷达、三冠牝马与奔跑等仍由角色世界书负责；本文件没有新增或改写这些设定。

赛事名称、学制、宿舍与课程以官方及百科的通行说法为准；节日、训练员室礼节、宿舍作息等没有唯一官方细则的部分，按同人常见写法处理，保持笼统，便于后续扩展。

## 设定校对

- [赛马娘官方门户 · 主线第 2 部](https://umamusume.jp/contents/game/mainstory/part2/)：经典年、资深年与牝马三冠（樱花赏、奥克斯、秋华赏）等赛事用语。
- [萌娘百科 · 特雷森学园](https://mzh.moegirl.org.cn/%E7%89%B9%E9%9B%B7%E6%A3%AE%E5%AD%A6%E5%9B%AD)：正式名称、URA 运营、中等部/高等部、栗东寮/美浦寮、赛事讲座与胜利舞台等课程信息。
- [pixiv 百科事典 · トレセン学園](https://dic.pixiv.net/a/%E3%83%88%E3%83%AC%E3%82%BB%E3%83%B3%E5%AD%A6%E5%9C%92)：校舍、学寮、学生寮及校园设施。
- [Wikipedia · ウマ娘 プリティーダービー](https://ja.wikipedia.org/wiki/%E3%82%A6%E3%83%9E%E5%A8%98_%E3%83%97%E3%83%AA%E3%83%86%E3%82%A3%E3%83%BC%E3%83%80%E3%83%BC%E3%83%93%E3%83%BC)：中高一贯制、美浦寮与栗东寮等基础设定。
- [Game8 · List of All Races](https://game8.co/games/Umamusume-Pretty-Derby/archives/536131)：赛事等级与经典年/资深年赛程分类对照。

## 开源项目与开放格式参考

- [quantumxiaol/umamusume-agent-stage](https://github.com/quantumxiaol/umamusume-agent-stage)：开源的特雷森学园互动舞台项目。参考其把校园拆成教室、寮、训练场等可交互地点，并单独描述宿舍区的结构方式；未采用其房间数量等二创细节。
- [UmaERA / EraUma](https://gitgud.io/umaera/erauma)：开源赛马娘文本游戏项目。参考其把学生会、夏季合宿、宿舍与比赛场景写成可触发片段的组织方式；未复制其文案。
- [Character Tavern · Uma Musume RPG (Enhanced and Expanded)](https://character-tavern.com/character/emmelie3000/uma_musume_rpg_enhanced_and_expanded)：使用开放 SillyTavern 卡片/世界书格式的同人角色卡。参考其常量条目加关键词条目的分层方式；本文件所有条目文本均为新写。

以上页面与项目仅用于核对设定、观察条目组织方式，没有直接复制其正文、代码或 JSON 数据。
