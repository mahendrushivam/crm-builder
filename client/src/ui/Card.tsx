import { Card as AntCard, type CardProps as AntCardProps } from 'antd';

export type CardProps = AntCardProps;

export function Card({ className, ...props }: CardProps) {
  return <AntCard className={['shadow-sm', className].filter(Boolean).join(' ')} {...props} />;
}
