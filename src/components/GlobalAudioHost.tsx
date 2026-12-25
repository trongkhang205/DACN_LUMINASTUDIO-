"use client";

import React, { useCallback } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { useGlobalAudio } from "@/context/GlobalAudioContext";

const AudioPlayer = dynamic(
  () => import("@/components/AudioPlayer").then((mod) => mod.AudioPlayer),
  { ssr: false }
);

// ═══ [V20-GlobalAudio] Host toàn cục đặt trong layout.tsx — giữ 1 thực thể <AudioPlayer /> duy nhất không bao giờ bị unmount khi chuyển trang ═══
export function GlobalAudioHost() {
  const router = useRouter();
  const {
    activeTrack,
    viewingTrack,
    presentationMode,
    switchToViewingTrack,
    reportPlaybackState,
    dismissAudioSession,
  } = useGlobalAudio();

  const handleEnded = useCallback(() => {
    if (!activeTrack) return;
    if (presentationMode === "full" && activeTrack.onEndedInReader) {
      activeTrack.onEndedInReader();
      return;
    }
    if (activeTrack.nextChapterUrl) {
      const nextUrl = activeTrack.nextChapterUrl;
      toast.info(`Đã nghe xong ${activeTrack.title}`, {
        duration: 8000,
        action: {
          label: "Nghe chương tiếp",
          onClick: () => router.push(nextUrl),
        },
      });
    } else {
      toast.success(`Đã hoàn tất nghe ${activeTrack.title}`);
    }
  }, [activeTrack, presentationMode, router]);

  if (!activeTrack || presentationMode === "hidden") {
    return null;
  }

  const viewingOtherChapter =
    presentationMode === "mini" &&
    viewingTrack &&
    viewingTrack.chapterId !== activeTrack.chapterId
      ? {
          title: viewingTrack.title,
          onSwitch: () => switchToViewingTrack(true),
        }
      : null;

  return (
    <AudioPlayer
      chapterId={activeTrack.chapterId}
      nextChapterId={activeTrack.nextChapterId}
      title={activeTrack.title}
      novelTitle={activeTrack.novelTitle}
      coverImage={activeTrack.coverImage}
      content={activeTrack.content}
      language={activeTrack.language}
      isTranslating={activeTrack.isTranslating}
      presentationMode={presentationMode}
      chapterUrl={activeTrack.chapterUrl}
      viewingOtherChapter={viewingOtherChapter}
      onPlaybackChange={reportPlaybackState}
      onDismiss={dismissAudioSession}
      onEnded={handleEnded}
      onPrev={
        activeTrack.prevChapterUrl
          ? () => router.push(activeTrack.prevChapterUrl!)
          : undefined
      }
      onNext={
        activeTrack.nextChapterUrl
          ? () => router.push(activeTrack.nextChapterUrl!)
          : undefined
      }
    />
  );
}
