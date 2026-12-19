// 결제 흐름 단계 표시의 완료·현재·남은 단계 모양과 읽기 순서를 확인합니다.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { FlowStepper } from './flow-stepper';

const meta = {
  title: 'Patterns/FlowStepper',
  component: FlowStepper,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Figma FlowStepper(570:475)를 옮겼습니다. 완료 단계는 체크 점, 현재 단계는 빛나는 점과 굵은 이름, 남은 단계는 점선 원입니다. 화면 이동·결제 로직은 포함하지 않습니다.',
      },
    },
  },
  args: { steps: ['패키지', '로그인', '결제'], current: 2 },
} satisfies Meta<typeof FlowStepper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LoginStep: Story = {
  name: '로그인 단계 (2 / 3)',

  render: (args) => (
    <div style={{ maxWidth: 390 }}>
      <FlowStepper {...args} />
    </div>
  ),

  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: '결제 진행 단계' })).toBeVisible();
    await expect(canvas.getByText('결제까지 1단계 남았어요')).toBeVisible();
    const items = canvas.getAllByRole('listitem');
    await expect(items[1]).toHaveAttribute('aria-current', 'step');
    await expect(items[0]).toHaveTextContent('패키지 완료');
  },
};
