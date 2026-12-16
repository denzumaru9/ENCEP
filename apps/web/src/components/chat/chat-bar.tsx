'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useAgentStore } from '@/store/agent-store';
import { voiceConfig } from '@/lib/voice-config';
import { useVoice } from '@/hooks/use-voice';
import { useTts } from '@/hooks/use-tts';
import { VoiceBar } from './voice-bar';
import { MarkdownMessage } from './markdown-message';
import { SessionSwitcher } from './session-switcher';

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface ChatBarProps {
  onSend: (message: string, targetAgent?: string) => void;
  onSummarize: (text: string) => Promise<string>;
  onSwitchSession: (sessionId: string) => void;
  onCreateSession: (projectName: string) => void;
}

export function ChatBar({ onSend, onSummarize, onSwitchSession, onCreateSession }: ChatBarProps) {
  const messages = useAgentStore((s) => s.messages);
  const [value, setValue] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // ── Voice state ───────────────────────────────────────────
  const [isVoiceMode, setIsVoiceMode] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [ttsAudioCtx, setTtsAudioCtx] = useState<AudioContext | null>(null);
  const lastMsgCountRef = useRef(messages.length);

  const voice = useVoice({
    onTranscript: useCallback(
      (text: string, isFinal: boolean) => {
        setVoiceTranscript(text);
        if (isFinal && text.trim()) {
          onSend(text.trim());
          setVoiceTranscript('');
          setPanelOpen(true);
        }
      },
      [onSend],
    ),
    onError: useCallback((err: string) => {
      setVoiceError(err);
      setIsVoiceMode(false);
    }, []),
  });

  const tts = useTts({
    audioContext: ttsAudioCtx,
  });

  // ── Exit voice mode ────────────────────────────────────────
  const exitVoiceMode = useCallback(() => {
    voice.stop();
    tts.stop();
    if (ttsAudioCtx) {
      ttsAudioCtx.close();
    }
    setTtsAudioCtx(null);
    setIsVoiceMode(false);
    setVoiceTranscript('');
    setVoiceError(null);
  }, [voice, tts, ttsAudioCtx]);

  // ── Enter voice mode ──────────────────────────────────────
  const enterVoiceMode = useCallback(async () => {
    const ctx = new AudioContext();
    setTtsAudioCtx(ctx);
    setIsVoiceMode(true);
    setVoiceError(null);
  }, []);

  // ── Tap mic to speak (while in voice mode) ────────────────
  const tapToSpeak = useCallback(async () => {
    if (voice.isListening || tts.isSpeaking) return; // already busy
    setVoiceTranscript('');
    await voice.start();
  }, [voice, tts.isSpeaking]);

  // ── Welcome message when voice mode activates ─────────────
  useEffect(() => {
    if (isVoiceMode && ttsAudioCtx && voiceConfig.ttsEnabled) {
      tts.speak('ENCEP siap mendengarkan. Silakan mulai berbicara.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVoiceMode, ttsAudioCtx]);

  // ── Auto-listen after welcome TTS finishes ────────────────
  const hasPlayedWelcome = useRef(false);
  useEffect(() => {
    if (isVoiceMode && !tts.isSpeaking && !voice.isListening && !hasPlayedWelcome.current) {
      hasPlayedWelcome.current = true;
      voice.start();
    }
    if (!isVoiceMode) {
      hasPlayedWelcome.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tts.isSpeaking, isVoiceMode]);

  // ── TTS trigger for new agent messages ────────────────────
  useEffect(() => {
    if (!isVoiceMode || !voiceConfig.ttsEnabled) return;
    if (messages.length > lastMsgCountRef.current) {
      const newMsg = messages[messages.length - 1];
      if (newMsg.sender === 'agent' && !tts.isSpeaking) {
        // Summarize via CEA's summarizer subagent, then speak
        onSummarize(newMsg.content).then((summary) => {
          tts.speak(summary);
        });
      }
    }
    lastMsgCountRef.current = messages.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length]);

  // ── Existing effects ──────────────────────────────────────
  // Auto-scroll messages
  useEffect(() => {
    if (panelOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, panelOpen]);

  // Open panel when there are new messages
  useEffect(() => {
    if (messages.length > 0) {
      setPanelOpen(true);
    }
  }, [messages.length]);

  const resetTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, []);

  useEffect(() => {
    resetTextareaHeight();
  }, [value, resetTextareaHeight]);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = value.trim();
      if (!trimmed) return;
      onSend(trimmed);
      setValue('');
      setPanelOpen(true);
    },
    [value, onSend],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSubmit(e);
      }
    },
    [handleSubmit],
  );


  return (
    <div className="flex flex-col h-full">
      <div className="flex-shrink-0">
        <SessionSwitcher onSwitch={onSwitchSession} onCreate={onCreateSession} />
      </div>

      {/* Messages panel — inline above input, scrolls within its own container */}
      {panelOpen && messages.length > 0 && (
        <div className="flex-1 min-h-0 bg-encep-surface/95 backdrop-blur-sm border-t border-encep-border flex flex-col overflow-hidden">
          {/* Panel header */}
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-encep-border flex-shrink-0">
            <span className="text-[10px] text-encep-muted uppercase tracking-wider font-semibold">
              Messages ({messages.length})
            </span>
            <button
              onClick={() => setPanelOpen(false)}
              className="text-encep-muted hover:text-encep-text text-xs px-1"
            >
              &times;
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`flex max-w-[88%] flex-col gap-1 ${msg.sender === 'user' ? 'items-end text-right' : 'items-start text-left'}`}>
                  <span className={`font-mono text-[10px] tracking-[0.16em] ${msg.sender === 'user' ? 'text-encep-muted' : 'text-encep-green'}`}>
                    {msg.sender === 'user' ? 'KAMU' : msg.sender === 'system' ? 'SISTEM' : 'ENCEP'}
                  </span>
                  <div className={`text-[13px] leading-6 ${msg.sender === 'system' ? 'text-encep-muted' : 'text-encep-text'}`}>
                    {msg.sender === 'user' ? msg.content : <MarkdownMessage content={msg.content} />}
                  </div>
                  <span className="font-mono text-[9px] text-encep-muted">{formatTime(msg.timestamp)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom command bar */}
      <div className="bg-encep-surface border-t border-encep-border px-4 py-2">
        <form onSubmit={handleSubmit} className="mx-auto flex max-w-5xl items-end gap-2 rounded-full border border-encep-border bg-encep-surface px-3 py-1.5 focus-within:border-encep-green">
          {/* Voice bar OR text input */}
          {isVoiceMode ? (
            <>
              <VoiceBar
                isListening={voice.isListening}
                isSpeaking={tts.isSpeaking}
                transcript={voiceTranscript}
                onStop={exitVoiceMode}
              />

              {/* Tap-to-speak mic button (visible when idle in voice mode) */}
              {!voice.isListening && !tts.isSpeaking && (
                <button
                  type="button"
                  onClick={tapToSpeak}
                  className="flex-shrink-0 p-2 text-green-400 hover:text-green-300 transition-colors"
                  title="Tap to speak"
                >
                  <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
                    <path d="M8 1a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0v-4A2.5 2.5 0 0 0 8 1Z"
                      stroke="currentColor" strokeWidth="1.3" fill="currentColor" fillOpacity="0.15" />
                    <path d="M4 7v.5a4 4 0 0 0 8 0V7M8 12.5V14M6 14h4"
                      stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </>
          ) : (
            <>
              {/* Message input */}
              <textarea
                ref={textareaRef}
                value={value}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onFocus={() => { if (messages.length > 0) setPanelOpen(true); }}
                placeholder="Kirim pesan ke ENCEP..."
                rows={1}
                className="min-w-0 flex-1 bg-transparent px-2 py-2 text-sm text-encep-text placeholder:text-encep-muted focus:outline-none resize-none overflow-y-auto"
                style={{ maxHeight: 150 }}
              />

              {/* Toggle messages */}
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPanelOpen((prev) => !prev)}
                  className="text-encep-muted hover:text-encep-text p-2 transition-colors"
                  title={panelOpen ? 'Hide messages' : 'Show messages'}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M2 4h12M2 8h8M2 12h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              )}

              {/* Mic button — enter voice mode */}
              {voiceConfig.enabled && (
                <button
                  type="button"
                  onClick={enterVoiceMode}
                  className="rounded-full p-2 text-encep-muted transition-colors hover:text-encep-green"
                  title="Voice mode"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M8 1a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0v-4A2.5 2.5 0 0 0 8 1Z"
                      stroke="currentColor" strokeWidth="1.3" />
                    <path d="M4 7v.5a4 4 0 0 0 8 0V7M8 12.5V14M6 14h4"
                      stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                </button>
              )}

              {/* Send */}
              <button
                type="submit"
                disabled={!value.trim()}
                className="flex-shrink-0 rounded-full p-2 text-encep-green transition-opacity hover:text-encep-text disabled:cursor-not-allowed disabled:opacity-30"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M9 14V4M5 8l4-4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </>
          )}
        </form>

        {/* Voice error */}
        {voiceError && (
          <div className="text-[10px] text-red-400 px-1 pt-1">{voiceError}</div>
        )}
      </div>
    </div>
  );
}
