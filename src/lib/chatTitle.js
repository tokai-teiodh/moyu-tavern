// 对话名称的统一显示规则：群聊用群名；单聊默认用实例名，手动改名后优先用自定义名称。
export function isGroupChatTitle(chat) {
  return Boolean(chat && Array.isArray(chat.groupCardIds) && chat.groupCardIds.length > 1);
}

export function chatDisplayTitle(chat, instance, card) {
  if (!chat) return '';
  if (isGroupChatTitle(chat)) return String(chat.title || '群聊');
  if (chat.titleCustom && String(chat.title || '').trim()) return String(chat.title);
  return String((instance && instance.name) || (card && card.name) || chat.title || '未知角色');
}
