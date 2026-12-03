import { createContext, useContext, useEffect } from 'react';

export const PageTitleContext = createContext<(title: string | null) => void>(() => {});
export const CurrentPageTitleContext = createContext<string | null>(null);

/**
 * Sets the browser tab title ("Guidelines · CRM Builder") and the last breadcrumb.
 * Pages call this once; pass null while data is loading.
 */
export function usePageTitle(title: string | null) {
  const setTitle = useContext(PageTitleContext);
  useEffect(() => {
    setTitle(title);
    document.title = title ? `${title} · CRM Builder` : 'CRM Builder';
    return () => setTitle(null);
  }, [title, setTitle]);
}

export function useCurrentPageTitle(): string | null {
  return useContext(CurrentPageTitleContext);
}
