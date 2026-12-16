import type { MiloDb } from '@milo/db';
import {
  PROFILE_SECTION_LABELS,
  formatLocalDateTime,
} from '@milo/shared';

export function exportMemoryMarkdown(db: MiloDb, timezone = 'Asia/Shanghai'): string {
  const nowStr = formatLocalDateTime(Date.now(), timezone);
  const sections = db.profile.getAllSections();
  const activeMemories = db.memories.list({ status: 'active', limit: 500 });
  const supersededMemories = db.memories.list({ status: 'superseded', limit: 200 });

  const lines: string[] = [
    '# Milo 个人记忆快照',
    '',
    `> 导出时间：${nowStr} (${timezone})`,
    `> 活跃记忆：${activeMemories.length} 条 | 历史演进记忆：${supersededMemories.length} 条`,
    '',
    '---',
    '',
    '## 一、核心用户画像（L1 Profile）',
    '',
  ];

  if (sections.length === 0) {
    lines.push('（暂无核心画像条目）', '');
  } else {
    for (const sec of sections) {
      lines.push(`### ${PROFILE_SECTION_LABELS[sec.section]} (v${sec.version})`);
      for (const entry of sec.entries) {
        lines.push(`- **${entry.key}**：${entry.value}`);
      }
      lines.push('');
    }
  }

  lines.push('---', '', '## 二、活跃长期记忆（L2 Active Memories）', '');
  if (activeMemories.length === 0) {
    lines.push('（暂无活跃记忆）', '');
  } else {
    for (const m of activeMemories) {
      const trust = m.trust_level === 'user_explicit' ? '用户确认' : m.trust_level === 'inferred' ? '对话推断' : '外部来源';
      lines.push(
        `- **[${m.category}]** ${m.content}  _(可信度: ${trust} | 重要度: ${Math.round(m.importance * 100)}% | 生效于: ${formatLocalDateTime(m.valid_from, timezone)})_`,
      );
    }
    lines.push('');
  }

  if (supersededMemories.length > 0) {
    lines.push('---', '', '## 三、已替代的历史记忆（Bi-Temporal History）', '');
    for (const m of supersededMemories) {
      lines.push(
        `- ~~[${m.category}] ${m.content}~~ _(有效区间: ${formatLocalDateTime(m.valid_from, timezone)} → ${m.valid_until ? formatLocalDateTime(m.valid_until, timezone) : '?'})_`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}
