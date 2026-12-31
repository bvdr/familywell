import { Camera, Loader2, Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';

import { NameField } from '@/components/module-ui';
import { readPhoto, readText, type Parsed } from '@/components/shopping/read-items';
import { useVoiceLevel } from '@/components/shopping/voice-listening';
import { dictationSupported, useDictation } from '@/hooks/use-dictation';
import { useT } from '@/lib/i18n';
import { getVoiceLang } from '@/lib/shopping';
import { cn } from '@/lib/utils';

// The wave as the design draws it (X4fsV): each bar's full height in px, scaled by the voice (useVoiceLevel). The last
// six are faint: what is still to come.
const WAVE = [
    4, 15, 26, 29, 22, 5, 20, 31, 30, 20, 6, 12, 14, 9, 4, 5, 10, 19, 25, 21, 9, 17, 30, 33, 25, 9, 13, 20, 17, 10, 5, 5, 11, 18, 19, 11, 12, 27, 34,
    28, 14, 12, 23, 25,
];

const ROUND = 'flex size-9 shrink-0 items-center justify-center rounded-full relative before:absolute before:-inset-y-1 before:-inset-x-[3px]';

/** What came in by voice or photo. `said` = the words themselves (voice only). */
export type Heard = { items: Parsed[]; said: string | null };

// New item's name field (design ED0YB): type it, photograph a list, or say it. While listening the field itself turns into
// a live wave with the words as they are heard (X4fsV); stop or a pause hands them over, split into items.
export function ItemField({
    photos,
    listId,
    store,
    onHeard,
    onBusy,
    ...field
}: Omit<ComponentProps<typeof NameField>, 'label' | 'actions' | 'placeholder'> & {
    photos: boolean; // reading a photo needs the AI reader; without it there is no camera
    listId: number | null; // what the items are for: the server sorts them into that shop's aisles
    store: string | null;
    onHeard: (heard: Heard) => void;
    onBusy: (busy: boolean) => void; // listening or reading: the rest of the sheet waits
}) {
    const t = useT();
    const photoRef = useRef<HTMLInputElement>(null);
    const [text, setText] = useState('');
    const [reading, setReading] = useState<'voice' | 'photo' | null>(null);
    const [problem, setProblem] = useState<string | null>(null); // a string key
    // The sheet can close while the server is still reading: its answer must not land in the next New item.
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => void (here.current = false);
    }, []);

    const dictation = useDictation({
        onText: (words) => setText(words),
        onDone: async (words) => {
            if (!words) return setProblem('shopping.voice_no_speech');
            setReading('voice');
            // Something typed before the mic was tapped is part of the list, not thrown away.
            const said = [field.value.trim(), words].filter(Boolean).join(', ');
            const items = await readText(said, 'voice', listId, store);
            if (!here.current) return;
            setReading(null);
            onHeard({ items, said });
        },
        onDenied: () => setProblem('shopping.mic_blocked'),
    });
    const voice = dictation.listening || dictation.finishing || reading === 'voice';
    const busy = voice || reading !== null;
    const tellBusy = useRef(onBusy);
    tellBusy.current = onBusy;
    useEffect(() => tellBusy.current(busy), [busy]);

    const bars = useRef<(HTMLSpanElement | null)[]>([]);
    const live = useVoiceLevel(dictation.listening, bars, dictation.level);

    const listen = () => {
        setProblem(null);
        setText('');
        dictation.start(getVoiceLang());
    };
    const openPhoto = async (file: File | undefined) => {
        if (!file) return;
        setProblem(null);
        setReading('photo');
        const read = await readPhoto(file);
        if (!here.current) return;
        setReading(null);
        if (read.items) onHeard({ items: read.items, said: null });
        else setProblem(read.error);
    };
    const failed =
        problem ??
        (dictation.error && !voice
            ? dictation.error === 'no-speech'
                ? 'shopping.voice_no_speech'
                : dictation.error === 'out'
                  ? 'shopping.photo_out_of_points'
                  : 'shopping.voice_error'
            : null);

    if (voice)
        return (
            <div className="flex flex-col gap-1.5" role="status">
                <span className="text-primary text-[13px] leading-4 font-semibold">{t('shopping.listening_now')}</span>
                <div className="bg-surface-card border-primary flex min-h-[120px] flex-col gap-3 rounded-[14px] border-2 px-3.5 pt-3 pb-2.5">
                    {/* The newest words stay in view when it gets long. */}
                    <div className="flex max-h-[92px] min-h-[46px] flex-1 flex-col justify-end overflow-hidden">
                        <p className="text-primary my-auto w-full text-[17px] leading-[23px] break-words">{text}</p>
                    </div>
                    <div className="flex items-center gap-3">
                        <span aria-hidden className="flex h-9 min-w-0 flex-1 items-center justify-between">
                            {WAVE.map((h, i) => (
                                <span
                                    key={i}
                                    ref={(el) => void (bars.current[i] = el)}
                                    className={cn('w-[3px] rounded-[2px]', i < WAVE.length - 6 ? 'bg-primary' : 'bg-border')}
                                    style={{
                                        height: h,
                                        // No loudness to read here: the bars breathe instead (as in VoiceListening).
                                        animation:
                                            live || !dictation.listening ? undefined : `voice-bar 1.1s ease-in-out ${(i % 9) * -0.13}s infinite`,
                                    }}
                                />
                            ))}
                        </span>
                        <button
                            type="button"
                            onClick={dictation.finish}
                            disabled={!dictation.listening || dictation.finishing}
                            aria-label={t('shopping.stop_listening')}
                            className={cn(ROUND, 'bg-accent-strong text-accent-strong-foreground border-accent-strong-foreground border-2')}
                        >
                            {dictation.listening && !dictation.finishing ? (
                                <Square className="size-3.5" />
                            ) : (
                                <Loader2 className="size-4 animate-spin" />
                            )}
                        </button>
                    </div>
                </div>
                <p className="text-muted-foreground text-[13px] leading-4">
                    {t(dictation.listening && !dictation.finishing ? 'shopping.listening_hint' : 'shopping.sorting')}
                </p>
            </div>
        );
    const mic = dictationSupported();
    return (
        <div className="flex flex-col gap-1.5">
            <NameField
                {...field}
                label={t('shopping.item_label')}
                placeholder={t(mic ? 'shopping.type_or_say' : 'shopping.item_label')}
                actions={
                    (photos || mic) && (
                        <>
                            {photos && (
                                <button
                                    type="button"
                                    onClick={() => photoRef.current?.click()}
                                    disabled={busy}
                                    aria-label={t('shopping.add_by_photo')}
                                    className={cn(ROUND, 'bg-surface text-primary')}
                                >
                                    {reading === 'photo' ? <Loader2 className="size-[18px] animate-spin" /> : <Camera className="size-[18px]" />}
                                </button>
                            )}
                            {mic && (
                                <button
                                    type="button"
                                    onClick={listen}
                                    disabled={busy}
                                    aria-label={t('shopping.add_by_voice')}
                                    className={cn(ROUND, 'bg-primary text-accent-strong')}
                                >
                                    <Mic className="size-[18px]" />
                                </button>
                            )}
                        </>
                    )
                }
            />
            {(failed || reading === 'photo') && (
                <p role={failed ? 'alert' : 'status'} className="text-muted-foreground text-[13px] leading-[18px]">
                    {t(failed ?? 'shopping.reading_photo')}
                </p>
            )}
            <input
                ref={photoRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    void openPhoto(e.target.files?.[0]);
                    e.target.value = ''; // the same photo again still counts as a change
                }}
            />
        </div>
    );
}
