import { Loader2, Mic, Plus, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { TaskToast, type TasksApi } from '@/components/tasks/tasks';
import { useVoice, voiceSupported } from '@/hooks/use-voice';
import { useT } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// The bar at the bottom of a list and a person (T2), where the thumb is: Add a task, and the mic. Those pages have no tab
// bar (Back is the way out), so it's fixed to the bottom at every width, over the content column. Saying a task fills the
// bar in as you talk; tapping the mic again opens New task with those words as its name.
export function AddBar({ api, placeholder, onAdd }: { api: TasksApi; placeholder: string; onAdd: (title?: string) => void }) {
    const t = useT();
    const heard = useRef('');
    const [words, setWords] = useState('');
    const [busy, setBusy] = useState(false); // reading the last words
    const hear = (text: string) => {
        heard.current = text;
        setWords(text);
    };
    const voice = useVoice(hear);
    const { setToast } = api;
    useEffect(() => {
        if (voice.error) setToast({ error: t(voice.error === 'denied' ? 'tasks.mic_off' : 'tasks.voice_failed') });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per error
    }, [voice.error]);
    const talk = async () => {
        if (busy) return;
        if (!voice.listening) {
            hear('');
            return voice.start();
        }
        setBusy(true);
        await voice.stop(); // reads the whole recording once more, so the last words are in
        setBusy(false);
        if (heard.current.trim()) onAdd(heard.current.trim());
        hear('');
    };
    const talking = voice.listening || busy;
    return (
        <div className="fixed inset-x-0 bottom-0 z-30 md:left-(--sidebar-width)">
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pb-[max(2rem,calc(1rem+env(safe-area-inset-bottom)))]">
                <TaskToast api={api} />
                <div className="bg-surface-card flex h-14 items-center gap-2 rounded-full border pr-[7px] pl-[17px] shadow-[var(--shadow-fw-md)]">
                    <button
                        type="button"
                        onClick={() => onAdd()}
                        disabled={talking}
                        className="text-muted-foreground flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-base font-medium"
                    >
                        <Plus className="text-primary size-5 shrink-0" />
                        <span role={talking ? 'status' : undefined} className={cn('truncate', words && 'text-primary')}>
                            {talking ? words || t('shopping.listening') : placeholder}
                        </span>
                    </button>
                    {voiceSupported() && (
                        <button
                            type="button"
                            onClick={() => void talk()}
                            aria-pressed={voice.listening}
                            aria-label={t(voice.listening ? 'common.done' : 'tasks.dictate')}
                            className={cn(
                                'flex size-10 shrink-0 items-center justify-center rounded-full',
                                talking ? 'bg-accent-strong text-accent-strong-foreground' : 'bg-primary text-accent-strong',
                            )}
                        >
                            {busy ? (
                                <Loader2 className="size-[18px] animate-spin" />
                            ) : voice.listening ? (
                                <Square className="size-4 fill-current" />
                            ) : (
                                <Mic className="size-[18px]" />
                            )}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
