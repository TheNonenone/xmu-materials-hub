/**
 * SQLite JSON1 片段：把一条资料的可能学院展开成行/判断成员。
 * 新数据读 colleges（JSON 数组）；迁移前的旧行/部分写入回退到单值 college。
 * 只供服务端 SQL 拼接常量使用，绝不拼接用户输入（用户值全部走 bind）。
 */
export const SUBMISSION_COLLEGES_JSON = "COALESCE(NULLIF(s.colleges, ''), json_array(COALESCE(s.college, '')))";

/** EXISTS：该资料的可能学院中是否有满足 `predicate`（使用别名 jc）的成员。 */
export function collegeMemberExistsSql(predicate: string, outerAlias = 's'): string {
  const expr = SUBMISSION_COLLEGES_JSON.replace(/\bs\./g, `${outerAlias}.`);
  return `EXISTS (SELECT 1 FROM json_each(${expr}) jc WHERE ${predicate})`;
}
