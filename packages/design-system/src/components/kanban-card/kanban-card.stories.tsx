// 운영 목록의 고객 요약과 다음 동작을 보여주는 UI의 표시와 동작을 확인합니다.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { KanbanCard } from './kanban-card';
const meta = {
  title: 'Components/KanbanCard',
  component: KanbanCard,
  parameters: {
    design: {
      type: 'figma',
      url: 'https://www.figma.com/design/cDXVLqZAaWwZeyIo5pqnNl/Manspick-OS?node-id=1-3',
    },
  },
  args: {
    href: '#customer',
    title: '김맨즈',
    packageLabel: '하이브리드',
    status: '예약금 입금 대기',
    dateLabel: '11. 14 (토) 14:00',
    assignee: '담당 디렉터',
    nextAction: '예약금 확인',
  },
  decorators: [
    (Story) => (
      <div style={{ width: 232 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof KanbanCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const WithSurvey: Story = {
  args: { surveyLabel: '설문 완료' },

  play: async ({ canvas }) => {
    const date = canvas.getByText('11. 14 (토) 14:00');
    const director = canvas.getByText('담당 디렉터');
    const survey = canvas.getByText('설문 완료');
    await expect(date.nextElementSibling).toBe(director);
    await expect(director.nextElementSibling).toBe(survey);
    await expect(survey.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      director.getBoundingClientRect().bottom,
    );
  },
};
export const ReadOnly: Story = {
  args: { href: undefined, nextAction: undefined },

  play: async ({ canvas }) => {
    await expect(canvas.getByText('김맨즈')).toBeVisible();
    await expect(canvas.queryByRole('link')).not.toBeInTheDocument();
  },
};
