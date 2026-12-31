import { router } from '@inertiajs/react';
import { Check, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { type ItemsApi } from '@/components/shopping/items';
import { naiveParse, readPhoto, readText, type Parsed } from '@/components/shopping/read-items';
import { VoiceListening } from '@/components/shopping/voice-listening';
import { VoiceMicIntro } from '@/components/shopping/voice-mic-intro';
import { VoiceReview } from '@/components/shopping/voice-review';
import { syncThemeColor } from '@/hooks/use-appearance';
import { dictationSupported, useDictation } from '@/hooks/use-dictation';
import { useT } from '@/lib/i18n';
import { bumpQuantity, getVoiceLang, groupByAisle, normalizeItemName, setVoiceLang, type Aisle } from '@/lib/shopping';

// The mic intro (design S3a) shows once per device: after "Allow microphone" the browser remembers the answer itself.
// try/catch: storage can throw (private mode); then the intro just shows again next time.
const MIC_INTRO_KEY = 'familywell:micIntroSeen';
const micIntroSeen = () => {
    try {
        return localStorage.getItem(MIC_INTRO_KEY) === '1';
    } catch {
        return false;
    }
};
const markMicIntroSeen = () => {
    try {
        localStorage.setItem(MIC_INTRO_KEY, '1');
    } catch {
        /* shows again next time */
    }
};

export type CaptureMode = 'voice' | 'paste' | 'photo';

// Adding several items at once, for a list or a shop: say them, photograph a list, or paste one, then check what was read
// and add it. A full-screen overlay (portal) opened by open(); inside the tap, as iOS needs for the microphone.
export function useCapture({
    api,
    aisles,
    name,
    listId,
    store,
}: {
    api: ItemsApi;
    aisles: Aisle[];
    name: string; // "Adding to …"
    listId: number | null;
    store: string | null; // the shop these are for; null = the list's own
}): { open: (from: CaptureMode, text?: string) => void; overlay: ReactNode } {
    const t = useT();
    const { items, isBought, saveItem } = api;
    const [voiceOpen, setVoiceOpen] = useState(false);
    const [stage, setStage] = useState<'voice' | 'paste' | 'photo' | 'review'>('voice');
    // Which input the review screen came from, so Redo / "add more" go back to the same one.
    const [mode, setMode] = useState<CaptureMode>('voice');
    const photoRef = useRef<HTMLInputElement>(null);
    const [photoError, setPhotoError] = useState<string | null>(null);
    const [transcript, setTranscript] = useState('');
    // The tail of `transcript` the browser may still rewrite (interim results): the listening screen dims it.
    const [interim, setInterim] = useState('');
    // "Type" on the listening screen: the same overlay with the textarea instead (what was said so far kept).
    const [typing, setTyping] = useState(false);
    // S3a over the listening screen: 'intro' before the first-ever listen, 'denied' after the mic was refused.
    const [micIntro, setMicIntro] = useState<'intro' | 'denied' | null>(null);
    // Dictation language: the Shopping settings choice (per device), also switchable from the listening screen's EN pill.
    const [voiceLang, setLang] = useState(getVoiceLang);
    const [parsing, setParsing] = useState(false);
    const [parsed, setParsed] = useState<Parsed[]>([]);
    // The phone's status bar takes <meta theme-color> (iOS and Android): paint it ink while the full-screen ink voice
    // screens (mic intro, listening) are up, so the top isn't a light strip above them; back to the page colour after.
    const inkScreen = voiceOpen && stage !== 'review' && (micIntro !== null || (stage === 'voice' && !typing));
    useEffect(() => {
        if (!inkScreen) return;
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#121100'); // --color-ink
        return syncThemeColor;
    }, [inkScreen]);
    const speechSupported = dictationSupported(); // when not, we fall back to typing
    const dictation = useDictation({
        onText: (text, live) => {
            setTranscript(text);
            setInterim(live);
        },
        // Sort what was said; nothing heard still does something useful: it opens typing.
        onDone: (text) => (text ? void runParse(text) : setTyping(true)),
        onDenied: () => setMicIntro('denied'), // the intro's denied state, with the way back and Type
    });
    const { start: startListening, stop: stopListening } = dictation;

    const openVoice = (from: CaptureMode, text?: string) => {
        // The camera / photo picker first; the overlay comes up once there's a photo to read.
        if (from === 'photo') return photoRef.current?.click();
        setTranscript(text ?? '');
        setInterim('');
        setTyping(false);
        setMicIntro(null);
        setParsed([]);
        setMode(from);
        setStage(from);
        setVoiceOpen(true);
        if (text) return void runParse(text, 'paste'); // lines pasted into New item: straight to the review
        if (from !== 'voice' || !speechSupported) return;
        // The first time on this device: the intro first; its Allow tap starts listening (and the system prompts).
        if (!micIntroSeen()) setMicIntro('intro');
        // Straight into listening (design S3b), inside this tap: iOS only starts recognition from a user gesture.
        else startListening(voiceLang);
    };
    const closeVoice = () => {
        stopListening();
        setVoiceOpen(false);
    };

    // The review's "already on this list" row: the active item it matches (same normalized name as the server's check).
    const reviewDup = (it: Parsed) =>
        it.on_list ? items.find((i) => i.listId === listId && !isBought(i) && normalizeItemName(i.name) === normalizeItemName(it.name)) : undefined;
    // From the review: Redo / "Add more by voice" go back to the input they came from, listening again (design S3 -> S3b).
    const backToInput = () => {
        if (mode === 'photo') return photoRef.current?.click();
        setTranscript('');
        setInterim('');
        setTyping(false);
        setStage(mode);
        if (mode === 'voice' && speechSupported) startListening(voiceLang);
    };

    const runParse = async (said: string = transcript, as: CaptureMode = mode) => {
        stopListening();
        const text = said.trim();
        if (!text) return;
        setParsing(true);
        const read = await readText(text, as === 'paste' ? 'paste' : 'voice', listId, store);
        setParsed((prev) => [...prev, ...read]);
        setParsing(false);
        setStage('review');
    };

    // `addingAll` guards against a double-tap posting the batch twice (the reported voice-dictation
    // duplication): a ref, not state, so a second synchronous tap sees the flag immediately, before
    // React re-renders the disabled button.
    const addingAll = useRef(false);
    const [addingAllState, setAddingAllState] = useState(false);
    const addAll = () => {
        if (parsed.length === 0 || addingAll.current) return;
        addingAll.current = true;
        setAddingAllState(true);
        router.post(
            route('shopping.items.add-many'),
            { items: parsed, list_id: listId, store },
            {
                preserveScroll: true,
                onSuccess: closeVoice,
                onFinish: () => {
                    addingAll.current = false;
                    setAddingAllState(false);
                },
            },
        );
    };

    const openPhoto = async (file: File | undefined) => {
        if (!file) return;
        setPhotoError(null);
        setMode('photo');
        setStage('photo');
        if (!voiceOpen) setParsed([]);
        setVoiceOpen(true);
        setParsing(true);
        const read = await readPhoto(file);
        setParsing(false);
        if (!read.items) return setPhotoError(t(read.error));
        const here = new Set(items.filter((i) => i.listId === listId && !isBought(i)).map((i) => normalizeItemName(i.name)));
        setParsed((prev) => [...prev, ...read.items.map((x) => ({ ...x, on_list: here.has(normalizeItemName(x.name)) }))]);
        setStage('review');
    };

    const overlay = (
        <>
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
            {voiceOpen &&
                createPortal(
                    <div
                        // The review is a sheet over the dimmed list (design S3); the other stages fill the screen.
                        className={`fixed inset-0 z-[60] flex flex-col ${stage === 'review' ? 'bg-ink/60' : 'bg-primary text-primary-foreground'}`}
                    >
                        {micIntro ? (
                            <VoiceMicIntro
                                denied={micIntro === 'denied'}
                                onAllow={() => {
                                    markMicIntroSeen();
                                    setMicIntro(null);
                                    startListening(voiceLang); // still inside the tap, as iOS requires
                                }}
                                onType={() => {
                                    setMicIntro(null);
                                    setTyping(true);
                                }}
                                onClose={closeVoice}
                            />
                        ) : stage === 'voice' && speechSupported && !typing ? (
                            <VoiceListening
                                listName={name}
                                finalText={transcript.slice(0, transcript.length - interim.length)}
                                interim={interim}
                                // Items heard so far, from the offline splitter on the settled text only (the AI sort
                                // runs on Done). Capitalised like list items.
                                chips={naiveParse(transcript.slice(0, transcript.length - interim.length)).map(
                                    (p) => p.name.charAt(0).toLocaleUpperCase() + p.name.slice(1),
                                )}
                                listening={dictation.listening}
                                parsing={parsing || dictation.finishing}
                                lang={voiceLang}
                                onLang={(code) => {
                                    setVoiceLang(code);
                                    setLang(code);
                                    startListening(code);
                                }}
                                onClose={closeVoice}
                                onStart={() => startListening(voiceLang)}
                                onDone={dictation.finish}
                                error={dictation.error}
                                level={dictation.level}
                                onRedo={() => {
                                    setTranscript('');
                                    setInterim('');
                                    startListening(voiceLang);
                                }}
                                onType={() => {
                                    stopListening();
                                    setInterim('');
                                    setTyping(true);
                                }}
                            />
                        ) : stage === 'photo' ? (
                            <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center" role="status">
                                {parsing ? <Loader2 className="size-8 animate-spin" /> : <p className="text-base">{photoError}</p>}
                                {parsing && <p className="text-base">{t('shopping.reading_photo')}</p>}
                                <span className="flex gap-3">
                                    {!parsing && (
                                        <button
                                            type="button"
                                            onClick={() => photoRef.current?.click()}
                                            className="bg-accent-strong text-accent-strong-foreground min-h-11 rounded-full px-5 text-base font-bold"
                                        >
                                            {t('shopping.another_photo')}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={closeVoice}
                                        className="border-primary-foreground/30 min-h-11 rounded-full border px-5 text-base font-semibold"
                                    >
                                        {t('common.cancel')}
                                    </button>
                                </span>
                            </div>
                        ) : stage !== 'review' ? (
                            <>
                                <div className="flex justify-end px-5 pt-[calc(1rem+env(safe-area-inset-top))]">
                                    <button
                                        type="button"
                                        onClick={closeVoice}
                                        aria-label={t('shopping.close')}
                                        className="hover:bg-primary-foreground/10 flex size-9 items-center justify-center rounded-lg"
                                    >
                                        <X className="size-5" />
                                    </button>
                                </div>
                                <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
                                    {/* Paste, Type (from the listening screen) and browsers without speech: a textarea. Listening
                                        itself is VoiceListening above. */}
                                    <p className="text-primary-foreground/70 text-sm">
                                        {t(stage === 'paste' ? 'shopping.paste_prompt' : 'shopping.type_prompt')}
                                    </p>
                                    <textarea
                                        autoFocus
                                        value={transcript}
                                        onChange={(e) => setTranscript(e.target.value)}
                                        placeholder={t(stage === 'paste' ? 'shopping.paste_placeholder' : 'shopping.voice_placeholder')}
                                        className={`border-primary-foreground/20 placeholder:text-primary-foreground/50 w-full rounded-xl border bg-transparent p-3 text-base outline-none ${stage === 'paste' ? 'min-h-56' : 'min-h-28'}`}
                                    />
                                </div>
                                <div className="px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
                                    <button
                                        type="button"
                                        onClick={() => runParse()}
                                        disabled={!transcript.trim() || parsing}
                                        className="bg-primary-foreground text-primary flex w-full items-center justify-center gap-2 rounded-xl py-3.5 font-medium disabled:opacity-50"
                                    >
                                        {parsing ? <Loader2 className="size-5 animate-spin" /> : <Check className="size-5" />}
                                        {parsing ? t('shopping.sorting') : t('shopping.done_button')}
                                    </button>
                                </div>
                            </>
                        ) : (
                            <VoiceReview
                                heading={t(mode === 'voice' ? 'shopping.heard_heading' : 'shopping.pasted_heading')}
                                transcript={mode === 'voice' && transcript ? transcript : null}
                                groups={groupByAisle(
                                    parsed.map((it, idx) => ({ it, idx, department: it.department })),
                                    aisles,
                                    t('shopping.other'),
                                ).map((g) => ({ slug: g.aisle.slug, name: g.aisle.name, entries: g.items }))}
                                count={parsed.length}
                                mode={mode}
                                adding={addingAllState}
                                existing={(it) => {
                                    const cur = reviewDup(it);
                                    return cur ? { quantity: cur.quantity || null, bump: bumpQuantity(cur.quantity) } : null;
                                }}
                                onName={(idx, name) => setParsed((p) => p.map((x, i) => (i === idx ? { ...x, name } : x)))}
                                onQuantity={(idx, quantity) => setParsed((p) => p.map((x, i) => (i === idx ? { ...x, quantity } : x)))}
                                onRemove={(idx) => setParsed((p) => p.filter((_, i) => i !== idx))}
                                onBump={(idx) => {
                                    // One-tap fix (design S3): +1 on the row already on the list, and this one isn't added.
                                    const cur = reviewDup(parsed[idx]);
                                    const next = cur ? bumpQuantity(cur.quantity) : null;
                                    if (cur && next !== null) saveItem(cur.id, { quantity: next }, { quantity: next });
                                    setParsed((p) => p.filter((_, i) => i !== idx));
                                }}
                                onClose={closeVoice}
                                onAddMore={backToInput}
                                onRedo={() => {
                                    setParsed([]);
                                    backToInput();
                                }}
                                onAdd={addAll}
                            />
                        )}
                    </div>,
                    document.body,
                )}
        </>
    );
    return { open: openVoice, overlay };
}
