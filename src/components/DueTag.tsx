import { Tag } from 'antd';
import { daysFromToday, formatDate } from '../utils';

/** 截止日期标签：逾期红色、今天橙色、3 天内蓝色，其余灰色 */
export default function DueTag({ date, done }: { date: string | null | undefined; done?: boolean }) {
  const d = daysFromToday(date);
  if (d === null) return null;
  if (done) return <Tag>{formatDate(date)}</Tag>;
  if (d < 0) return <Tag color="red">逾期 {-d} 天</Tag>;
  if (d === 0) return <Tag color="orange">今天到期</Tag>;
  if (d <= 3) return <Tag color="blue">{d} 天后到期</Tag>;
  return <Tag>{formatDate(date)}</Tag>;
}
