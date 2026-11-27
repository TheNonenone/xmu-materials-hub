/** 贡献者徽章：按「已发布上传数」与「收到的点赞数」计算，纯函数便于前后端共用。 */

export interface BadgeInfo {
  key: 'none' | 'new' | 'carrier' | 'keeper' | 'endless';
  name: string;
  hint: string;
}

export const BADGES: BadgeInfo[] = [
  { key: 'endless', name: '无尽灯', hint: '上传 ≥50 或获赞 ≥300' },
  { key: 'keeper', name: '掌灯', hint: '上传 ≥20 或获赞 ≥100' },
  { key: 'carrier', name: '传灯人', hint: '上传 ≥5 或获赞 ≥20' },
  { key: 'new', name: '新灯', hint: '上传 ≥1 或获赞 ≥1' },
  { key: 'none', name: '路人', hint: '还没有上传' },
];

export function badgeFor(uploads: number, likes: number): BadgeInfo {
  if (uploads >= 50 || likes >= 300) return BADGES[0]!;
  if (uploads >= 20 || likes >= 100) return BADGES[1]!;
  if (uploads >= 5 || likes >= 20) return BADGES[2]!;
  if (uploads >= 1 || likes >= 1) return BADGES[3]!;
  return BADGES[4]!;
}
