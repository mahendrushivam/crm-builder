import { Button as AntButton, type ButtonProps as AntButtonProps } from 'antd';

export type ButtonProps = AntButtonProps;

export function Button({ type = 'primary', ...props }: ButtonProps) {
  return <AntButton type={type} {...props} />;
}
