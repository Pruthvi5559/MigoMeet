import { useEffect, useState } from "react";

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

// Turns this browser's own microphone into text, and only while enabled. Each
// finished sentence is handed over once and not kept here.
export function useListening(enabled, onText) {
  const [blocked, block] = useState(false);
  const running = !!(enabled && Recognition && !blocked);
  useEffect(() => {
    if (!running) return;
    let alive = true,
      timer;
    const engine = new Recognition();
    engine.continuous = true;
    engine.lang = navigator.language;
    engine.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++)
        if (event.results[i].isFinal) onText(event.results[i][0].transcript);
    };
    engine.onerror = ({ error }) => {
      if (["not-allowed", "service-not-allowed", "audio-capture"].includes(error)) block(true);
    };
    // Browsers end a session after a pause. Start again while still enabled.
    engine.onend = () => {
      if (alive) timer = setTimeout(() => alive && engine.start(), 400);
    };
    engine.start();
    return () => {
      alive = false;
      clearTimeout(timer);
      engine.abort();
    };
  }, [running, onText]);
  return { supported: !!Recognition, running, blocked, retry: () => block(false) };
}
