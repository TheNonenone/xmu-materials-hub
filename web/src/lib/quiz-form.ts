/** 题库编辑里删除某个选项时，同步修正“正确答案”的下标。 */
export function removeOptionAt(
  options: string[],
  correctIndex: number,
  index: number,
): { options: string[]; correctIndex: number } {
  if (options.length <= 2 || index < 0 || index >= options.length) {
    return { options, correctIndex };
  }
  const next = options.filter((_, i) => i !== index);
  let correct = correctIndex;
  if (correctIndex === index) {
    correct = Math.max(0, index - 1);
  } else if (correctIndex > index) {
    correct = correctIndex - 1;
  }
  if (correct < 0 || correct >= next.length) correct = next.length - 1;
  return { options: next, correctIndex: correct };
}
