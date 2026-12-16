import { useRef, useState } from 'react';
import { ArrowUp, Square } from 'lucide-react';

interface ChatComposerProps {
  streaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

export function ChatComposer({ streaming, onSend, onStop }: ChatComposerProps) {
  const [input, setInput] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function submit() {
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    onSend(trimmed);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="shrink-0 px-4 pb-4 pt-2 sm:px-8">
      <div className="mx-auto max-w-[780px]">
        <div
          className="rounded-2xl border p-2.5 transition focus-within:ring-2"
          style={{
            background: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            boxShadow: 'var(--shadow-card)',
            ['--tw-ring-color' as string]: 'var(--accent-ring)',
          }}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
            }}
            onKeyDown={handleKeyDown}
            placeholder="告诉 Milo 你的日程、待办，或者想让它记住的事..."
            className="w-full resize-none bg-transparent px-2 py-1.5 text-[14.5px] leading-relaxed outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <div className="mt-1.5 flex items-center justify-between px-1">
            <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Enter 发送 · Shift+Enter 换行 · 超长粘贴自动归档索引
            </span>
            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-medium text-white cursor-pointer"
                style={{ background: 'var(--crimson)' }}
              >
                <Square className="w-3 h-3 fill-current" />
                停止
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!input.trim()}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white transition disabled:opacity-35 cursor-pointer"
                style={{ background: 'var(--accent)' }}
                aria-label="发送消息"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
