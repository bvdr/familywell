import { router } from '@inertiajs/react';
import { Check, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { downscale } from '@/components/add-just-say-it';
import { type ItemsApi } from '@/components/shopping/items';
import { IOS, VoiceListening } from '@/components/shopping/voice-listening';
import { VoiceMicIntro } from '@/components/shopping/voice-mic-intro';
import { VoiceReview } from '@/components/shopping/voice-review';
import { syncThemeColor } from '@/hooks/use-appearance';
import { useVoice, voiceSupported } from '@/hooks/use-voice';
import { useT } from '@/lib/i18n';
import { xsrf } from '@/lib/save';
import { bumpQuantity, getVoiceLang, groupByAisle, normalizeItemName, setVoiceLang, type Aisle } from '@/lib/shopping';

type Parsed = { name: string; quantity: string; department: string; note: string; on_list?: boolean }; // on_list: server says an active item with this name is already on the list

// Minimal shape of the native SpeechRecognition API (not in the TS DOM lib; Chrome/Safari incl. iOS).
// isFinal: the browser won't change that part any more; the rest (interim) is its live guess, drawn dimmed.
type SpeechResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type SpeechRec = {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onresult: (e: SpeechResultEvent) => void;
    onend: () => void;
    onerror: (e: { error: string }) => void;
    start: () => void;
    stop: () => void;
};
type SpeechCtor = new () => SpeechRec;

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
    const [listening, setListening] = useState(false);
    // The recognizer's last error code (e.g. 'no-speech', 'audio-capture', 'network'), shown on the listening screen.
    // Before, every error but a refusal was swallowed, so a failing recognizer looked like a frozen "Listening" screen.
    const [voiceError, setVoiceError] = useState<string | null>(null);
    // "Type" on the listening screen: the same overlay with the textarea instead (what was said so far kept).
    const [typing, setTyping] = useState(false);
    // S3a over the listening screen: 'intro' before the first-ever listen, 'denied' after the mic was refused.
    const [micIntro, setMicIntro] = useState<'intro' | 'denied' | null>(null);
    // Dictation language: the Shopping settings choice (per device), also switchable from the listening screen's EN pill.
    const [voiceLang, setLang] = useState(getVoiceLang);
    // S3b "Pause for 2 seconds and I'll wrap up": reset on every result, fires Done after 2s without one.
    const silenceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [parsing, setParsing] = useState(false);
    const [parsed, setParsed] = useState<Parsed[]>([]);
    const recRef = useRef<{ stop: () => void } | null>(null);
    // Web Speech API is a native browser feature (Chrome/Safari incl. iOS); when absent we fall back to typing.
    // The phone's status bar takes <meta theme-color> (iOS and Android): paint it ink while the full-screen ink voice
    // screens (mic intro, listening) are up, so the top isn't a light strip above them; back to the page colour after.
    const inkScreen = voiceOpen && stage !== 'review' && (micIntro !== null || (stage === 'voice' && !typing));
    useEffect(() => {
        if (!inkScreen) return;
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#121100'); // --color-ink
        return syncThemeColor;
    }, [inkScreen]);
    // iPhone records instead of using Web Speech (see the recorder below), so there it needs MediaRecorder.
    const speechSupported = IOS
        ? voiceSupported()
        : typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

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
    const stopListening = () => {
        clearTimeout(silenceRef.current);
        recRef.current?.stop();
        recRef.current = null;
        setListening(false);
    };
    const closeVoice = () => {
        stopListening();
        setVoiceOpen(false);
    };

    // iPhone/iPad: record and transcribe on the server (the "Just say it" recorder, Whisper) instead of Web Speech.
    // There webkitSpeechRecognition started, held the mic (orange dot) and never returned a word or an error, in the
    // Home Screen app at least (WebKit bug 225298: not available in Home Screen web apps) and with continuous mode
    // (reported deaf on iOS in Safari too). The recorder works in both. Words arrive every ~4s instead of live, and
    // Whisper detects the language itself. Free, but it needs AI points left (409 'out').
    const heardRef = useRef(''); // the latest words from the recorder (its callbacks outlive renders)
    const levelRef = useRef(0); // its loudness, read by the waveform every frame (no re-render per level)
    const lastLoudRef = useRef(0);
    const finishingRef = useRef(false);
    const recorder = useVoice(
        (text) => {
            heardRef.current = text;
            setTranscript(text);
        },
        (level) => {
            levelRef.current = level;
            const now = performance.now();
            if (level > 0.08) lastLoudRef.current = now;
            // The same "pause and I'll wrap up" as Web Speech's 2s silence timer: quiet for 2.5s after words came in.
            else if (heardRef.current.trim() && now - lastLoudRef.current > 2500) void finishRecording();
        },
    );
    // Stop, get the final words for the whole recording, then sort them (or open typing when nothing was said).
    const finishRecording = async () => {
        if (finishingRef.current) return;
        finishingRef.current = true;
        clearTimeout(silenceRef.current);
        setParsing(true); // the Done spinner while the last words are read
        await recorder.stop();
        recRef.current = null;
        setListening(false);
        finishingRef.current = false;
        setParsing(false);
        if (heardRef.current.trim()) void runParseRef.current(heardRef.current);
        else setTyping(true);
    };
    // A refused mic: the intro's denied state; no points left or the reader down: the message on the listening screen.
    useEffect(() => {
        if (!recorder.error) return;
        recRef.current = null;
        setListening(false);
        if (recorder.error === 'denied') setMicIntro('denied');
        else setVoiceError(recorder.error);
    }, [recorder.error]);

    // Start dictation in a specific language. The Web Speech API can't auto-detect the spoken language,
    // it needs a BCP-47 code up front, so the user picks via the chips (default Romanian, remembered).
    const startListening = (lang: string) => {
        if (IOS) {
            stopListening();
            setVoiceError(null);
            heardRef.current = '';
            lastLoudRef.current = performance.now();
            void recorder.start(); // inside the tap: getUserMedia and the AudioContext need the gesture
            recRef.current = { stop: recorder.cancel };
            setListening(true);
            return;
        }
        const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
        const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
        if (!SR) return;
        stopListening(); // Redo / a new language: one recognizer at a time
        setVoiceError(null);
        const rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = lang;
        rec.onresult = (e: SpeechResultEvent) => {
            let done = '';
            let live = '';
            for (let i = 0; i < e.results.length; i++) {
                if (e.results[i].isFinal) done += e.results[i][0].transcript;
                else live += e.results[i][0].transcript;
            }
            setTranscript(done + live);
            setInterim(live);
            clearTimeout(silenceRef.current);
            // Through a ref: this closure is from the render that started listening, and runParse reads `mode`.
            silenceRef.current = setTimeout(() => runParseRef.current(done + live), 2000);
        };
        // Only the current recognizer may flip the state: a stopped one ends AFTER its replacement started.
        rec.onend = () => {
            if (recRef.current === rec) setListening(false);
        };
        // Mic or speech recognition refused (now or earlier): the intro's denied state, with the way back and Type.
        rec.onerror = (e) => {
            // 'aborted' is our own stop() (Redo, language change, close): not an error.
            if (recRef.current !== rec || e.error === 'aborted') return;
            stopListening();
            if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setMicIntro('denied');
            else setVoiceError(e.error);
        };
        rec.start();
        recRef.current = rec;
        setListening(true);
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

    // Offline fallback (used only if the AI parse can't be reached): split a run-on list on commas,
    // semicolons, newlines and conjunctions in the languages our users actually speak (en "and/then",
    // ro "și/şi", es "y", de "und", it/pt "e"). No aisle guessing (all 'other'). It can't separate
    // space-only lists ("milk eggs") the way the AI can, but it beats leaving the whole line as one item.
    const naiveParse = (text: string): Parsed[] =>
        text
            // Drop a leading command verb ("buy", "get", "cumpără", ...) so it isn't glued to the first item.
            .replace(/^\s*(buy|get|grab|need|cump[ăa]r[ăa]|ia)\b[:,]?\s*/i, '')
            .split(/[,;\n]|\band\b|\bthen\b|\bplus\b|&|\bși\b|\bşi\b|\by\b|\bund\b|\be\b/giu)
            .map((s) => s.replace(/^\s*(a few|some|a|an|the|ni[șs]te|un|o)\s+/i, '').trim())
            .filter(Boolean)
            .map((name) => ({ name, quantity: '', department: 'other', note: '' }));

    // `said` lets the silence timer pass the text it heard (its closure's `transcript` is stale).
    const runParse = async (said: string = transcript, as: CaptureMode = mode) => {
        stopListening();
        const text = said.trim();
        if (!text) return;
        setParsing(true);
        try {
            // Relative URL (route(..., false)): a same-origin fetch must hit the exact origin the user is
            // on, or the session cookie isn't sent and the AI parse silently fails to the naive split.
            // Paste hits the always-available line splitter (AI-sorted when configured); voice hits the
            // AI-only parse, which 404s without a key and drops us to the naive split.
            const res = await fetch(route(as === 'paste' ? 'shopping.items.paste' : 'shopping.items.parse', undefined, false), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf(), Accept: 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ [as === 'paste' ? 'text' : 'transcript']: text, list_id: listId, store }),
            });
            // The server sends null for an empty quantity/note; Parsed (and the review's stepper) wants strings.
            const items: Parsed[] = res.ok
                ? ((await res.json()).items as Parsed[]).map((x) => ({ ...x, quantity: x.quantity ?? '', note: x.note ?? '' }))
                : naiveParse(text);
            setParsed((prev) => [...prev, ...items]);
        } catch {
            setParsed((prev) => [...prev, ...naiveParse(text)]);
        } finally {
            setParsing(false);
            setStage('review');
        }
    };
    const runParseRef = useRef(runParse);
    runParseRef.current = runParse;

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

    // A photo of a list (paper, a recipe, a chat): the reader behind "Just say it" splits it into items. Hosted only, so
    // the camera button shows only where that reader is set up. Their aisles are filled in when they're saved.
    const readPhoto = async (file: File | undefined) => {
        if (!file) return;
        setPhotoError(null);
        setMode('photo');
        setStage('photo');
        if (!voiceOpen) setParsed([]);
        setVoiceOpen(true);
        setParsing(true);
        try {
            const res = await fetch('/add/read', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-XSRF-TOKEN': xsrf() },
                credentials: 'same-origin',
                body: JSON.stringify({ text: '', images: [await downscale(file)], path: window.location.pathname }),
            });
            if (!res.ok) return setPhotoError(t(res.status === 409 ? 'shopping.photo_out_of_points' : 'shopping.photo_failed'));
            const cards = ((await res.json()).items ?? []) as { kind: string; fields: Record<string, { value: unknown }> }[];
            const read = cards
                .filter((c) => c.kind === 'shopping_item')
                .flatMap(
                    (c) => (Array.isArray(c.fields.items?.value) ? c.fields.items.value : []) as (string | { name?: string; quantity?: string })[],
                )
                .map((x) => (typeof x === 'string' ? { name: x } : x))
                .filter((x) => x.name?.trim())
                .map((x) => ({ name: x.name!.trim(), quantity: x.quantity ?? '', department: 'other', note: '' }));
            if (!read.length) return setPhotoError(t('shopping.photo_nothing'));
            const here = new Set(items.filter((i) => i.listId === listId && !isBought(i)).map((i) => normalizeItemName(i.name)));
            setParsed((prev) => [...prev, ...read.map((x) => ({ ...x, on_list: here.has(normalizeItemName(x.name)) }))]);
            setStage('review');
        } catch {
            setPhotoError(t('shopping.photo_failed'));
        } finally {
            setParsing(false);
        }
    };

    const overlay = (
        <>
            <input
                ref={photoRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                    void readPhoto(e.target.files?.[0]);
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
                                listening={listening}
                                parsing={parsing}
                                lang={voiceLang}
                                onLang={(code) => {
                                    setVoiceLang(code);
                                    setLang(code);
                                    startListening(code);
                                }}
                                onClose={closeVoice}
                                onStart={() => startListening(voiceLang)}
                                // Nothing heard yet: Done still does something useful, it stops and opens typing.
                                onDone={() => {
                                    if (IOS) return void finishRecording(); // its words may still be on the way
                                    if (transcript.trim()) return runParse();
                                    stopListening();
                                    setTyping(true);
                                }}
                                error={voiceError}
                                level={IOS ? levelRef : undefined}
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
