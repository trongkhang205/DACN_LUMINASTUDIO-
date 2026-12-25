export interface PlaybackSessionState {
  sessionId: number;
  chapterId: string;
  voiceId: string;
  playing: boolean;
  positionMs: number;
}

export function createPlaybackSession(chapterId: string, voiceId: string): PlaybackSessionState {
  return { sessionId: 1, chapterId, voiceId, playing: false, positionMs: 0 };
}

export function startPlaybackSession(state: PlaybackSessionState): PlaybackSessionState {
  return { ...state, sessionId: state.sessionId + 1, playing: true };
}

export function stopPlaybackSession(state: PlaybackSessionState): PlaybackSessionState {
  return { ...state, sessionId: state.sessionId + 1, playing: false };
}

export function switchVoiceDuringPlayback(
  state: PlaybackSessionState,
  nextVoiceId: string
): PlaybackSessionState {
  return {
    ...state,
    sessionId: state.sessionId + 1,
    voiceId: nextVoiceId,
    // Keep playing flag & current position so audio hot-swaps seamlessly without leaking old session
  };
}

export function switchChapterAndSeek(
  state: PlaybackSessionState,
  nextChapterId: string,
  seekMs = 0
): PlaybackSessionState {
  return {
    ...state,
    sessionId: state.sessionId + 1,
    chapterId: nextChapterId,
    positionMs: Math.max(0, Math.floor(seekMs)),
  };
}

export function isSessionCurrent(state: PlaybackSessionState, tokenSessionId: number): boolean {
  return state.playing && state.sessionId === tokenSessionId;
}
