import { useEffect, useRef, useState } from 'react';
import { Input, type InputRef } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { PATHS } from './navigation';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Header search. Enter searches guidelines; ⌘K / Ctrl+K focuses it from anywhere. */
export function GlobalSearch() {
  const navigate = useNavigate();
  const inputRef = useRef<InputRef>(null);
  const [value, setValue] = useState('');

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function submit() {
    const term = value.trim();
    navigate(term ? `${PATHS.guidelines}?search=${encodeURIComponent(term)}` : PATHS.guidelines);
    inputRef.current?.blur();
  }

  return (
    <Input
      ref={inputRef}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onPressEnter={submit}
      allowClear
      aria-label="Search guidelines"
      placeholder="Search guidelines…"
      prefix={<SearchOutlined className="text-gray-500" />}
      suffix={
        <kbd
          className="rounded border border-gray-200 bg-white px-1 text-[11px] text-gray-600"
          aria-hidden="true"
        >
          {isMac ? '⌘K' : 'Ctrl K'}
        </kbd>
      }
      className="!w-[320px] max-w-full"
    />
  );
}
