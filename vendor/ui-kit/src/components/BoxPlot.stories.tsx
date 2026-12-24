import type { Meta, StoryObj } from '@storybook/react-vite';
import { BoxPlot, BoxPlotAxis, BoxPlotLegend, type BoxPlotSpread } from './BoxPlot';

const meta: Meta = { title: 'Data/BoxPlot' };
export default meta;
type Story = StoryObj;

const SPREAD: BoxPlotSpread = {
  n: 486, min: 10, q1: 55, median: 65, mean: 65.8, q3: 80, max: 100,
  whiskerLow: 20, whiskerHigh: 100, outliers: [{ value: 10, count: 1 }, { value: 15, count: 1 }],
};
/** Most passages share one result: the box is compressed into a line. */
const FLAT: BoxPlotSpread = {
  n: 486, min: 50, q1: 75, median: 75, mean: 76, q3: 75, max: 100,
  whiskerLow: 75, whiskerHigh: 75, outliers: [{ value: 50, count: 20 }, { value: 100, count: 66 }],
};

export const Single: Story = {
  render: () => (
    <>
      <BoxPlotLegend thresholdLabel="порог темы" />
      <BoxPlotAxis />
      <BoxPlot title="Право и комплаенс" series={[{ id: 'all', spread: SPREAD }]} threshold={70} />
      <BoxPlot title="Делопроизводство" series={[{ id: 'all', spread: FLAT }]} threshold={70} />
    </>
  ),
};

export const Points: Story = {
  render: () => (
    <BoxPlot
      title="Право и комплаенс" max={20} unit="" showRange threshold={14}
      series={[{ id: 'all', spread: { ...SPREAD, min: 2, q1: 11, median: 13, mean: 13.2, q3: 16, max: 20, whiskerLow: 4, whiskerHigh: 20, outliers: [] } }]}
    />
  ),
};

export const NotEnoughData: Story = {
  render: () => (
    <>
      <BoxPlot title="Право" series={[{ id: 'all', spread: { ...SPREAD, n: 7 } }]} threshold={70} />
      <BoxPlot title="Охрана труда" series={[{ id: 'all', spread: null }]} emptyLabel="вопросы темы не выдавались" />
    </>
  ),
};

const GROUPS = [
  { id: 'retail', label: 'Розница', spread: SPREAD },
  { id: 'sales', label: 'Отдел продаж', spread: { ...SPREAD, n: 58, q1: 45, median: 55, q3: 68 } },
  { id: 'logistics', label: 'Логистика', spread: FLAT },
  { id: 'office', label: 'Бэк-офис', spread: { ...SPREAD, n: 7 } },
];

export const FourGroups: Story = {
  render: () => (
    <>
      <BoxPlotLegend groups={GROUPS} />
      <BoxPlot title="Итог по тесту" series={GROUPS} threshold={70} />
    </>
  ),
};
