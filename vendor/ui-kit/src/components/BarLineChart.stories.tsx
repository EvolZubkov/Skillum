import type { Meta, StoryObj } from '@storybook/react-vite';
import { BarLineChart, type BarLinePoint } from './BarLineChart';

const meta: Meta = { title: 'Data/BarLineChart' };
export default meta;
type Story = StoryObj;

const point = (axisLabel: string, bar: number, line: number | null): BarLinePoint => ({
  id: axisLabel, label: axisLabel, axisLabel, bar, line,
  details: [['Прохождений', String(bar)], ['Успешных', line === null ? 'мало данных' : `${line} %`]],
});
const MONTHS = [
  point('фев 2026', 22, 71), point('мар', 54, 74), point('апр', 61, 76), point('май', 78, 72),
  point('июн', 92, 80), point('июл', 0, null), point('авг', 7, null), point('сен', 103, 82),
];

export const BarsAndLine: Story = {
  render: () => (
    <BarLineChart title="Динамика" barName="прохождений, шкала слева" lineName="доля успешных, шкала справа" points={MONTHS} />
  ),
};

export const BarsOnly: Story = {
  render: () => <BarLineChart title="Динамика" barName="прохождений" points={MONTHS.map(m => ({ ...m, line: null }))} />,
};
