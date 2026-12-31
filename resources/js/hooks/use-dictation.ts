import { useEffect, useRef, useState, type RefObject } from 'react';

import { useVoice, voiceSupported } from '@/hooks/use-voice';

// Minimal shape of the native SpeechRecognition API (not in the TS DOM lib; Chrome/Safari incl. iOS).
// isFinal: the browser won't change that part any more; the rest (interim) is its live guess.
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

// iPadOS reports itself as a Mac, so a Mac with touch counts too.
export const IOS =
    typeof navigator !== 'undefined' &&
    (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

// iPhone records instead of using Web Speech (see below), so there it needs MediaRecorder.
export const dictationSupported = (): boolean =>
    IOS ? voiceSupported() : typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

// Dictating shopping items: live words while you talk, and done when you stop or pause. Used by New item's own mic
// (item-sheet.tsx) and by the full-screen capture (capture.tsx).
//
// iPhone/iPad: record and transcribe on the server (the "Just say it" recorder, Whisper) instead of Web Speech.
// There webkitSpeechRecognition started, held the mic (orange dot) and never returned a word or an error, in the
// Home Screen app at least (WebKit bug 225298: not available in Home Screen web apps) and with continuous mode
// (reported deaf on iOS in Safari too). The recorder works in both. Words arrive every ~4s instead of live, and
// Whisper detects the language itself. Free, but it needs AI points left (409 'out').
export function useDictation({
    onText,
    onDone,
    onDenied,
}: {
    onText: (text: string, interim: string) => void; // everything heard so far, and its tail that may still change
    onDone: (text: string) => void; // stopped, or a pause after talking; '' = nothing was heard
    onDenied: () => void; // the microphone was refused, now or earlier
}): {
    listening: boolean;
    finishing: boolean; // the last words are being read (iPhone)
    error: string | null; // the recognizer's code: 'no-speech', 'audio-capture', 'network', 'out'...
    level: RefObject<number> | undefined; // loudness 0-1 where we record ourselves; elsewhere the wave opens its own stream
    start: (lang: string) => void; // inside the tap: iOS and the browsers only open the mic from one
    stop: () => void; // and drop it
    finish: () => void; // stop and hand over what was said
} {
    const cb = useRef({ onText, onDone, onDenied });
    cb.current = { onText, onDone, onDenied };
    const [listening, setListening] = useState(false);
    const [finishing, setFinishing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const rec = useRef<{ stop: () => void } | null>(null);
    const heard = useRef(''); // the latest words (the recognizers' callbacks outlive renders)
    const silence = useRef<ReturnType<typeof setTimeout>>(undefined); // "pause and I'll wrap up"
    const level = useRef(0); // read by the waveform every frame (no re-render per level)
    const lastLoud = useRef(0);
    const busy = useRef(false);

    const recorder = useVoice(
        (text) => {
            heard.current = text;
            cb.current.onText(text, '');
        },
        (now) => {
            level.current = now;
            const at = performance.now();
            if (now > 0.08) lastLoud.current = at;
            // The same wrap-up as Web Speech's 2s silence timer: quiet for 2.5s after words came in.
            else if (heard.current.trim() && at - lastLoud.current > 2500) finish();
        },
    );

    const stop = () => {
        clearTimeout(silence.current);
        busy.current = false; // words still being read belong to nobody now
        setFinishing(false);
        const r = rec.current;
        rec.current = null; // first: its own onend must not see itself as still running
        r?.stop();
        setListening(false);
    };
    const finish = () => {
        if (!IOS) {
            stop();
            return cb.current.onDone(heard.current.trim());
        }
        if (busy.current) return;
        busy.current = true;
        setFinishing(true);
        void recorder.stop().then(() => {
            // Closed, or started again, while the last words were read: nobody is waiting for them any more.
            if (!busy.current) return;
            busy.current = false;
            setFinishing(false);
            rec.current = null;
            setListening(false);
            cb.current.onDone(heard.current.trim());
        });
    };
    // A refused mic, no points left, or the reader down.
    useEffect(() => {
        if (!recorder.error) return;
        rec.current = null;
        setListening(false);
        if (recorder.error === 'denied') cb.current.onDenied();
        else setError(recorder.error);
    }, [recorder.error]);

    // Web Speech can't detect the spoken language, it needs a BCP-47 code up front (Shopping settings, per device).
    const start = (lang: string) => {
        stop(); // Redo / a new language: one recognizer at a time
        setError(null);
        heard.current = '';
        if (IOS) {
            lastLoud.current = performance.now();
            void recorder.start(); // inside the tap: getUserMedia and the AudioContext need the gesture
            rec.current = { stop: recorder.cancel };
            setListening(true);
            return;
        }
        const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
        const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
        if (!SR) return;
        const r = new SR();
        r.continuous = true;
        r.interimResults = true;
        r.lang = lang;
        r.onresult = (e) => {
            if (rec.current !== r) return;
            let done = '';
            let live = '';
            for (let i = 0; i < e.results.length; i++) {
                if (e.results[i].isFinal) done += e.results[i][0].transcript;
                else live += e.results[i][0].transcript;
            }
            heard.current = done + live;
            cb.current.onText(done + live, live);
            clearTimeout(silence.current);
            silence.current = setTimeout(finish, 2000);
        };
        // Only the current recognizer may flip the state: a stopped one ends AFTER its replacement started.
        r.onend = () => {
            // Chrome on Android ends by itself after a sentence, even in continuous mode: that's a pause too.
            if (rec.current !== r) return;
            if (heard.current.trim()) finish();
            else setListening(false);
        };
        r.onerror = (e) => {
            // 'aborted' is our own stop() (Redo, language change, close): not an error.
            if (rec.current !== r || e.error === 'aborted') return;
            stop();
            if (e.error === 'not-allowed' || e.error === 'service-not-allowed') cb.current.onDenied();
            else setError(e.error);
        };
        r.start();
        rec.current = r;
        setListening(true);
    };
    // Leaving the page mid-sentence releases the microphone (useVoice does the same for the recorder).
    useEffect(
        () => () => {
            clearTimeout(silence.current);
            busy.current = false;
            const r = rec.current;
            rec.current = null;
            r?.stop();
        },
        [],
    );

    return { listening, finishing, error, level: IOS ? level : undefined, start, stop, finish };
}
