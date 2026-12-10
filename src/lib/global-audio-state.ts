// ═══ [V20-GlobalAudio] Pure state transitions for Global Audio Mini-Player (100% unit-testable) ═══

export interface GlobalAudioTrack {
  chapterId: string;
  novelId: string;
  chapterUrl: string;
  prevChapterUrl?: string;
  nextChapterUrl?: string;
  nextChapterId?: string;
  title: string;
  novelTitle?: string;
  coverImage?: string;
  content: string;
  language: string;
  isTranslating?: boolean;
  onEndedInReader?: () => void;
}

export type AudioPresentationMode = "hidden" | "full" | "mini";

/**
 * Quyết định chế độ hiển thị của GlobalAudioHost dựa trên đường dẫn hiện tại và phiên nghe:
 * - Không có activeTrack -> "hidden"
 * - Đang đứng đúng trang chương của activeTrack -> "full" (Full Dock + Karaoke)
 * - Đang ở trang khác (/, /ranking, /search, /novel/..., hoặc ngó chương B):
 *     + Nếu người dùng đã thực sự bắt đầu nghe (hasStartedSession || isPlaying) -> "mini" (Mini-Player nổi)
 *     + Nếu người dùng chưa từng bấm Play -> "hidden" (không làm phiền khi rời trang!)
 */
export function resolveGlobalAudioPresentation(params: {
  activeTrack: GlobalAudioTrack | null;
  pathname: string;
  isPlaying: boolean;
  hasStartedSession: boolean;
}): AudioPresentationMode {
  const { activeTrack, pathname, isPlaying, hasStartedSession } = params;
  if (!activeTrack) return "hidden";
  const normalizedPath = (pathname || "").replace(/\/+$/, "");
  const normalizedTrackUrl = (activeTrack.chapterUrl || "").replace(/\/+$/, "");
  if (normalizedPath && normalizedPath === normalizedTrackUrl) {
    return "full";
  }
  if (isPlaying || hasStartedSession) {
    return "mini";
  }
  return "hidden";
}

/**
 * Quyết định khi người dùng mở một chương tiểu thuyết mới (`incoming`):
 * - Nếu chưa có activeTrack, hoặc chưa nghe (not playing & not started), hoặc cùng chapterId:
 *   cập nhật activeTrack = incoming ngay.
 * - Nếu đang có phiên nghe chương A khác -> giữ nguyên activeTrack (chương A tiếp tục phát không bị ngắt).
 */
export function resolveActiveTrackOnChapterVisit(params: {
  activeTrack: GlobalAudioTrack | null;
  incoming: GlobalAudioTrack;
  isPlaying: boolean;
  hasStartedSession: boolean;
}): GlobalAudioTrack {
  const { activeTrack, incoming, isPlaying, hasStartedSession } = params;
  if (!activeTrack) return incoming;
  if (activeTrack.chapterId === incoming.chapterId) return incoming;
  if (!isPlaying && !hasStartedSession) return incoming;
  return activeTrack;
}
