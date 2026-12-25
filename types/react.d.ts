/**
 * Small hand-written typings for the parts of React this app uses. Keeps the dependency
 * list to what runs in the browser plus the build tools.
 */
declare module 'react' {
  export type Key = string | number;
  export interface ReactElement { type: unknown; props: unknown; key: Key | null }
  export type ReactNode = ReactElement | string | number | boolean | null | undefined | readonly ReactNode[];
  export interface RefObject<T> { current: T }
  export type SetState<S> = (value: S | ((prev: S) => S)) => void;
  export function useState<S>(initial: S | (() => S)): [S, SetState<S>];
  export function useRef<T>(initial: T): RefObject<T>;
  export function useEffect(fn: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useLayoutEffect(fn: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useDeferredValue<T>(value: T): T;
  export function useMemo<T>(fn: () => T, deps: readonly unknown[]): T;
  export function useCallback<T>(fn: T, deps: readonly unknown[]): T;
  export function useId(): string;
  export function useSyncExternalStore<T>(subscribe: (fn: () => void) => () => void, get: () => T): T;
  export const Fragment: (props: { children?: ReactNode; key?: Key }) => ReactElement;
  export class Component<P = object, S = object> {
    constructor(props: P);
    props: P & { children?: ReactNode };
    state: S;
    setState(s: Partial<S>): void;
    render(): ReactNode;
  }
}
declare module 'react/jsx-runtime' {
  import type { Key, ReactElement } from 'react';
  export namespace JSX {
    type Element = ReactElement;
    interface ElementClass { render(): unknown }
    interface ElementAttributesProperty { props: object }
    interface ElementChildrenAttribute { children: object }
    interface IntrinsicAttributes { key?: Key | null }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    interface IntrinsicElements { [tag: string]: any }
  }
  export const jsx: unknown;
  export const jsxs: unknown;
  export const Fragment: unknown;
}
declare module 'react-dom/client' {
  import type { ReactNode } from 'react';
  export function createRoot(el: Element, options?: object): { render(node: ReactNode): void };
}
declare module 'react-dom' {
  import type { ReactElement, ReactNode } from 'react';
  export function createPortal(node: ReactNode, el: Element): ReactElement;
  export function flushSync(fn: () => void): void;
}
declare const __VERSION__: string;
declare module '*.css';
