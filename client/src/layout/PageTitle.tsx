import { useState, type ReactNode } from 'react';
import { CurrentPageTitleContext, PageTitleContext } from './pageTitleContext';

export function PageTitleProvider({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState<string | null>(null);
  return (
    <PageTitleContext.Provider value={setTitle}>
      <CurrentPageTitleContext.Provider value={title}>{children}</CurrentPageTitleContext.Provider>
    </PageTitleContext.Provider>
  );
}
