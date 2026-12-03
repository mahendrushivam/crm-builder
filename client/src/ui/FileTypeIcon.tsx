import { fileKind, type FileKind } from '../lib/format';

const STYLES: Record<FileKind, { label: string; color: string }> = {
  pdf: { label: 'PDF', color: '#d4380d' },
  doc: { label: 'DOC', color: '#1d4ed8' },
  xls: { label: 'XLS', color: '#15803d' },
  ppt: { label: 'PPT', color: '#c2410c' },
  image: { label: 'IMG', color: '#7e22ce' },
  text: { label: 'TXT', color: '#4e5969' },
  file: { label: 'FILE', color: '#4e5969' },
};

export interface FileTypeIconProps {
  mimeType: string;
  size?: 'default' | 'small';
}

/** Document tile showing the file type (PDF, DOC, …). Decorative: the type is also conveyed as text. */
export function FileTypeIcon({ mimeType, size = 'default' }: FileTypeIconProps) {
  const { label, color } = STYLES[fileKind(mimeType)];
  const dimensions = size === 'small' ? 'h-8 w-7 text-[8px]' : 'h-10 w-8 text-[9px]';
  return (
    <span
      aria-hidden="true"
      data-kind={label}
      className={`relative inline-flex flex-none items-end justify-center rounded-[5px] pb-1 font-bold text-white ${dimensions}`}
      style={{ backgroundColor: color }}
    >
      <span className="absolute right-0 top-0 h-2 w-2 rounded-bl bg-white/50" />
      {label}
    </span>
  );
}
