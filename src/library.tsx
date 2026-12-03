import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'
import type { Tone } from './core/types'
import { Button as ButtonControl, ConfigProvider, Tag } from 'antd'
import 'antd/dist/reset.css'

const classes = (primary: boolean, existing?: string) => ['app-button', primary ? 'primary' : 'secondary', existing ?? ''].join(' ')
type ButtonProps = Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'onClick' | 'disabled' | 'aria-label' | 'className' | 'title'> & {
  primary?: boolean
  'data-testid'?: string
  children: ReactNode
}

export function Button({ primary = false, className, type = 'button', children, ...props }: ButtonProps) {
  return <ButtonControl {...props} type={primary ? "primary" : "default"} htmlType={type} autoInsertSpace={false} className={classes(primary, className)}>{children}</ButtonControl>
}

export function StatusPill({ tone = 'neutral', children, ...rest }: { tone?: Tone; children: ReactNode } & HTMLAttributes<HTMLSpanElement>) {
  return <Tag className={"pill " + tone} {...rest}>{children}</Tag>
}

export function LibraryRoot({ children }: { children: ReactNode }) {
  return <ConfigProvider>{children}</ConfigProvider>
}
