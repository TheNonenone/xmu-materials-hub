// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import CollegeMultiPicker from '../web/src/CollegeMultiPicker';
import { Field } from '../web/src/ui';

function Harness() {
  const [values, setValues] = useState<string[]>([]);
  return (
    <div>
      <Field label="学院" group>
        <CollegeMultiPicker values={values} onChange={setValues} ariaLabel="学院" />
      </Field>
      <output data-testid="values">{values.join('|')}</output>
    </div>
  );
}

afterEach(() => cleanup());

describe('学院多选控件', () => {
  it('在 group 字段中可连续添加多个学院，点击分组标题或输入框不会误删已选学院', () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: '学院' }) as HTMLInputElement;
    input.focus();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '信息' } });
    fireEvent.click(screen.getByRole('option', { name: '信息学院' }));
    expect(screen.getByTestId('values').textContent).toBe('信息学院');
    // 点击 Field 的标题文字（不是按钮）不应触发任何移除。
    fireEvent.click(screen.getByText('学院'));
    expect(screen.getByTestId('values').textContent).toBe('信息学院');
    // 输入框节点和焦点保持，用户可立即继续输入下一个学院。
    expect(document.activeElement).toBe(input);
    expect(input.isConnected).toBe(true);
    fireEvent.change(input, { target: { value: '数学' } });
    fireEvent.click(screen.getByRole('option', { name: '数学科学学院' }));
    expect(screen.getByTestId('values').textContent).toBe('信息学院|数学科学学院');
    fireEvent.click(screen.getByRole('button', { name: '移除学院 信息学院' }));
    expect(screen.getByTestId('values').textContent).toBe('数学科学学院');
  });

  it('输入框失焦时菜单不消失，仍可点选；点击页面其他位置后关闭', () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: '学院' }) as HTMLInputElement;
    input.focus();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '物理' } });
    expect(screen.getByRole('option', { name: '物理科学与技术学院' })).toBeTruthy();
    // 触屏/切换焦点时浏览器可能在 click 之前先触发 blur；此时选项必须仍然存在。
    fireEvent.blur(input);
    const option = screen.getByRole('option', { name: '物理科学与技术学院' });
    fireEvent.click(option);
    expect(screen.getByTestId('values').textContent).toBe('物理科学与技术学院');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('option')).toBeNull();
  });
});
