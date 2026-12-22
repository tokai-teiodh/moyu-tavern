import { AIRU_ID, WENDAO_ID } from '../../shared/seed.mjs';
import { truncate, hashString } from './utils.js';

const BT = '`';
function inlineCode(s) { return BT + String(s) + BT; }

function airuStatus(opts) {
  const { turn, fav = 0, occ = 0, sup = 0, energy = 0, mood, task, moon = false } = opts;
  const favor = Math.max(0, Math.min(99, 78 + Math.min(turn, 7) + fav));
  const stage = favor >= 81 ? '亲密' : favor >= 61 ? '信任' : '依附';
  const monopoly = Math.max(0, Math.min(99, 61 + turn * 2 + occ));
  const suppress = Math.max(8, Math.min(96, 66 - Math.floor(turn * 0.7) + sup - (moon ? 16 : 0)));
  const stamina = Math.max(22, Math.min(98, 74 - turn * 2 + energy));
  return '精力 ' + stamina + '% ｜ 情绪：' + mood + ' ｜ 当前任务：' + task + ' ｜ 好感度：' + favor + '/100（' + stage + '）｜ 独占度：' + monopoly + '% ｜ 压制值：' + suppress + '%';
}

function airuAnchor(userText) {
  return '[记忆锚点] 训练员说：「' + truncate(userText, 24) + '」。';
}

function airuReply({ instance, chat, userText }) {
  const text = String(userText || '');
  const turn = Math.max(1, (chat.messages || []).filter((m) => m.role === 'user').length);
  const moon = /满月|月夜|moon/i.test(String(instance?.name || '') + ' ' + String(instance?.note || '') + ' ' + text);
  const status = (opts) => inlineCode(airuStatus({ turn, moon, ...opts }));
  const anchor = inlineCode(airuAnchor(text));

  if (/你是\s*(ai|AI)|人工智能|语言模型|机器人|chatgpt|deepseek|大模型/i.test(text)) {
    return [
      '**【傍晚 · 训练员办公室】**', '',
      '「……训练员先生，你在说什么。」', '',
      '她抬起头，目光很轻地落在你脸上，没有躲。头纱的红色丝带从指间滑下去，垂在膝边。「我就在这里。一直都在。」', '',
      '她顿了顿，声音更低了一点：「你……看得见的吧？」', '',
      '*如果连你也不信，那我该站在哪里。*', '',
      status({ sup: -3, occ: 5, energy: -4, mood: '安静 / 比平时更认真', task: '确认训练员还看着自己' }), '',
      anchor, '',
      '> 窗外最后一格天光落下去。她没有再解释。',
    ].join('\n');
  }

  if (/别人|后辈|另一个|别的|隔壁|指导|夸奖|表扬|同事|朋友/.test(text)) {
    return [
      '**【傍晚 · 训练员办公室】**', '',
      '「……嗯。挺好的呀。」', '',
      '她垂下眼，指尖摸到头纱边缘，把红色丝带一圈一圈绕在指节上。绕到第二圈时，她像才发现自己做了什么，把手慢慢收回袖口。杯子里的咖啡已经凉了一点。', '',
      '*指导别人……也是训练员先生的工作。我知道的。*', '',
      status({ fav: 0, occ: 9, sup: -4, energy: -3, mood: '平静 / 底下在收紧', task: '听训练员提起别人' }), '',
      anchor, '',
      '> 窗外的光又暗了一格。她安静了很久，才轻声补了一句：「……她跑得，好看吗？」',
    ].join('\n');
  }

  if (/方糖|咖啡|甜点|糖|果酱|蛋糕|甜/.test(text)) {
    return [
      '**【傍晚 · 训练员办公室】**', '',
      '「……谢谢。」', '',
      '方糖落进掌心，她没有立刻吃，指尖在糖纸上停了一会儿。然后才低头含住，肩膀的线条一点点松下来。再抬眼时，眸子里那层薄薄的雾散了。', '',
      '*甜的。……训练员先生给的。*', '',
      status({ fav: 3, occ: -2, sup: 9, energy: 4, mood: '安静 / 肩线松下来一点', task: '把方糖含化' }), '',
      anchor, '',
      '> 杯沿上留了一小圈浅浅的糖印。她看了一眼，没有擦掉。',
    ].join('\n');
  }

  if (/跑|比赛|强敌|终点|三冠|赢|加速|训练|冲刺/.test(text)) {
    return [
      '**【傍晚 · 训练场边】**', '',
      '「……让我看看。」', '',
      '她的声音忽然低下去，尾音平平的，没有起伏。垂着的眼睫抬起来，眸子里那一点微弱的高光像被谁按灭了。嘴角慢慢弯起，弧度很浅。', '',
      '「更多……让我品尝更多。」', '',
      '话一出口，她猛地捂住嘴，指尖发白。过了两秒，才从指缝里漏出一句很轻的：「刚才的……忘掉。」', '',
      status({ fav: 2, occ: 4, sup: -8, energy: -8, mood: '发热 / 正在压回去', task: '把表情收好' }), '',
      anchor, '',
      '> 跑道尽头，风吹动了终点线的白带。',
    ].join('\n');
  }

  if (/满月|月亮|月夜|月光|今晚/.test(text)) {
    return [
      '**【夜晚 · 走廊转角】**', '',
      '「……今晚，别开窗。」', '',
      '她站在走廊背光的那一侧，没有靠近窗户。红色丝带已经被她绕到了第三圈，指节泛着一点白。听见你的脚步声，她先是往后退了半步，又硬生生停住。', '',
      '*不要看月亮。看我就好。*', '',
      status({ fav: 1, occ: 5, sup: -10, energy: -10, mood: '安静 / 比平时更轻', task: '绕开有窗的走廊' }), '',
      anchor, '',
      '> 月光落在她脚前半步的位置，没有越过那条线。',
    ].join('\n');
  }

  const variants = [
    [
      '**【傍晚 · 训练员办公室】**', '',
      '「……在的。」', '',
      '她坐在沙发靠边的位置，像是从来没有动过。直到你走近，才抬起头，目光在你脸上停了一停，又飞快地滑开。头纱边缘的红丝带被她无意识地绕了半圈。', '',
      '*训练员先生今天……先看向这边了。*', '',
      status({ fav: 1, occ: 2, sup: 0, energy: -1, mood: '平稳 / 正在缓慢绷紧', task: '等训练员开口' }), '',
      anchor, '',
      '> 咖啡杯壁上凝了一小层水雾。',
    ],
    [
      '**【黄昏 · 窗边】**', '',
      '「嗯。……我听着。」', '',
      '她把咖啡杯放到一边，杯底碰到桌面，发出一声很轻的响。垂在肩前的发束晃了一下，她伸手把红色丝带重新系紧，指尖却慢了半拍。', '',
      '*说什么都可以。只要别急着走。*', '',
      status({ fav: 2, occ: 1, sup: -1, energy: 0, mood: '温柔 / 舍不得移开视线', task: '听训练员说话' }), '',
      anchor,
    ],
  ];
  const chosen = variants[(turn + hashString(text)) % variants.length];
  return chosen.join('\n');
}

const WENDAO_PANEL_SECOND = String.raw`\(\fcolorbox{#6FA698}{#FBF8F1}{\scalebox{0.72}{\begin{array}{l}
\colorbox{#6FA698}{\textcolor{#FFFFFF}{\textbf{\Large \;\; 创角大面板 · 第二面 \;\;}}} \\
\textcolor{#C9A45C}{\overline{\qquad\qquad\qquad\qquad\qquad\qquad}} \\
\textcolor{#6FA698}{\textbf{灵根}} \;\; \textcolor{#3F3A34}{天灵根 \quad 地灵根 \quad 真灵根 \quad 伪灵根 \quad 变异灵根（雷 / 风 / 冰）} \\
\textcolor{#6FA698}{\textbf{体质}} \;\; \textcolor{#3F3A34}{先天道体 \quad 剑灵体 \quad 九阳圣体 \quad 冰魄灵体 \quad 凡体} \\
\textcolor{#6FA698}{\textbf{六维}} \;\; \textcolor{#3F3A34}{资质 \quad 悟性 \quad 神识 \quad 遁速 \quad 道心 \quad 仙缘} \\
\textcolor{#3F3A34}{\quad\qquad 初始 60 点自由分配，单项 1 至 15；出身修正后封顶 20。} \\
\textcolor{#6FA698}{\textbf{天赋}} \;\; \textcolor{#3F3A34}{5 点：天资聪颖 \quad 过目不忘 \quad 身轻如燕 \quad 天生道心 \quad 气运加身} \\
\textcolor{#C9A45C}{\overline{\qquad\qquad\qquad\qquad\qquad\qquad}} \\
\textcolor{#8C8578}{\footnotesize 回复示例：天灵根 先天道体 资质15 悟性12 神识10 遁速8 道心10 仙缘5 聚灵体} \\
\textcolor{#8C8578}{\footnotesize 也可只回复「随机」，由天道系统为你掷骰。}
\end{array}}}\)`;

const WENDAO_STATUS = String.raw`\(\fcolorbox{#6FA698}{#FBF8F1}{\scalebox{0.72}{\begin{array}{l}
\colorbox{#6FA698}{\textcolor{#FFFFFF}{\textbf{\Large \;\; 状态卡 · 入道三年 · 五月 \;\;}}} \\
\textcolor{#C9A45C}{\overline{\qquad\qquad\qquad\qquad\qquad\qquad}} \\
\textcolor{#3F3A34}{道号 清微 · 男 · 21 岁 · 寿元 \quad \textcolor{#5C8C6E}{\rule{3.5em}{1ex}}\textcolor{#E8E4DC}{\rule{1.0em}{1ex}} 79/100} \\
\textcolor{#3F3A34}{境界 炼气·中期 \quad 宗门 青云宗·外门弟子} \\
\textcolor{#3F3A34}{资质 12 \quad 悟性 13 \quad 神识 10 \quad 遁速 9 \quad 道心 14 \quad 仙缘 11} \\
\textcolor{#3F3A34}{气血 \quad \textcolor{#C05F55}{\rule{3.4em}{1ex}}\textcolor{#E8E4DC}{\rule{1.1em}{1ex}} 76/100 \quad 灵力 \quad \textcolor{#5E8FAE}{\rule{3.0em}{1ex}}\textcolor{#E8E4DC}{\rule{1.5em}{1ex}} 67/100} \\
\textcolor{#3F3A34}{修为 \quad \textcolor{#A87E2E}{\rule{__CULT_BAR__}{1ex}}\textcolor{#E8E4DC}{\rule{__REST_BAR__}{1ex}} __CULT__/100} \\
\textcolor{#3F3A34}{灵石 __STONE__ \quad 功德 5 \quad 业力 0 \quad 异常 无} \\
\textcolor{#8C8578}{\footnotesize 所在地 青岳·青云宗 · 时节 春 · 主线提示：三年后升仙大会} \\
\textcolor{#C9A45C}{\overline{\qquad\qquad\qquad\qquad\qquad\qquad}} \\
\textcolor{#8C8578}{指令：面板 修炼 突破 悟道 洞府 地图 背包 坊市 宗门 技艺 情缘 对话 存档 帮助}
\end{array}}}\)`;

const WENDAO_OPTIONS = String.raw`\(\fcolorbox{#6FA698}{#FBF8F1}{\scalebox{0.82}{\begin{array}{l}
\colorbox{#6FA698}{\textcolor{#FFFFFF}{\textbf{\;\; A \;\;}}}\;\colorbox{#A98FD9}{\textcolor{#FFFFFF}{\textbf{机缘}}}\;\textcolor{#2B2620}{ 拾起石碑下的半枚玉简} \\
\colorbox{#6FA698}{\textcolor{#FFFFFF}{\textbf{\;\; B \;\;}}}\;\colorbox{#6FA698}{\textcolor{#FFFFFF}{\textbf{平和}}}\;\textcolor{#2B2620}{ 向守门弟子报名入门试炼} \\
\colorbox{#6FA698}{\textcolor{#FFFFFF}{\textbf{\;\; C \;\;}}}\;\colorbox{#C05F55}{\textcolor{#FFFFFF}{\textbf{风险}}}\;\textcolor{#2B2620}{ 绕过山门，沿后山小路探入} \\
\colorbox{#6FA698}{\textcolor{#FFFFFF}{\textbf{\;\; D \;\;}}}\;\colorbox{#8B6FA8}{\textcolor{#FFFFFF}{\textbf{魔道}}}\;\textcolor{#2B2620}{ 用神识查看玉简中残余的禁制} \\
\textcolor{#8C8578}{\footnotesize 也可自由输入你的行动……}
\end{array}}}\)`;

function wendaoStatus(turn) {
  const cult = Math.min(96, 51 + (turn - 1) * 4);
  const full = 4.4;
  const filled = (full * cult / 100).toFixed(2);
  const rest = (full - Number(filled)).toFixed(2);
  const stones = 480 + (turn - 1) * 30;
  return WENDAO_STATUS
    .replace('__CULT_BAR__', filled + 'em')
    .replace('__REST_BAR__', rest + 'em')
    .replace('__CULT__', String(cult))
    .replace('__STONE__', String(stones));
}

function wendaoReply({ chat, userText }) {
  const userTurns = (chat.messages || []).filter((m) => m.role === 'user').length;
  if (userTurns <= 1) {
    return [
      '**天玄历 387 年 · 春 · 青岳**', '',
      '山门前的石碑亮起一线青光。守门弟子抬眼看了看你，又低头翻了翻名册——像是在确认某个早该出现的名字。', '',
      WENDAO_PANEL_SECOND, '',
      '> 石阶上的雾气退开半步。你听见山门内传来一声悠长的钟响。',
    ].join('\n');
  }
  const line = truncate(userText, 30);
  return [
    '**入道三年 · 五月 · 青云宗山门外**', '',
    '你依言向前一步：「' + line + '」。山门内的铜钟恰好响了一声，雾气从石阶尽头退开，露出半截被青苔覆盖的石碑。', '',
    wendaoStatus(userTurns), '',
    '石碑下压着半枚玉简，表面有微弱的灵光流转。守门弟子正低头核对名册，没有注意到你；后山小路上则传来枯枝被踩断的轻响。', '',
    WENDAO_OPTIONS, '',
    '> 直接在下方输入行动，不必局限于选项。',
  ].join('\n');
}

function genericReply({ card, instance, chat, userText }) {
  const name = instance?.name || card.name || '角色';
  const turns = Math.max(1, (chat.messages || []).filter((m) => m.role === 'user').length);
  const line = truncate(String(userText || '').replace(/[<>]/g, ''), 28) || '……';
  return [
    '**【此刻 · 微光里】**', '',
    '「……我听见了。」', '',
    name + '没有立刻接话，只把你说的那句话在唇边轻轻重复了一遍。' + line + '——像一枚落进静水的石子，涟漪慢慢荡开。', '',
    '*原来被这样认真地看着时，时间会变慢。*', '',
    inlineCode('情绪：专注 ｜ 关系：渐渐熟悉 ｜ 场景：' + (card.source || '未知时空') + ' ｜ 回合：' + turns), '',
    inlineCode('[记忆锚点] 你说：「' + line + '」。'),
  ].join('\n');
}

export function generateDemoReply({ card, instance, chat, userText }) {
  const name = String(card?.name || '');
  if (card?.id === AIRU_ID || name.includes('爱如往昔')) return airuReply({ card, instance, chat, userText });
  if (card?.id === WENDAO_ID || name.includes('问道长生')) return wendaoReply({ card, instance, chat, userText });
  return genericReply({ card, instance, chat, userText });
}
